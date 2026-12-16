import type { DownloadItem } from '$lib/types';
import { cfg } from '$lib/server/core/config';
import { HttpError, errMsg } from '$lib/server/core/http';

/** qBittorrent Web API v2 client (works with qBittorrent 4.1+ and 5.x). */

let cookie: string | null = null;
let loginPromise: Promise<void> | null = null;
let useLegacyPause: boolean | null = null;
const ensuredCategories = new Set<string>();

function base(): string {
	const u = cfg().qbit.url;
	if (!u) throw new HttpError('qBittorrent is not configured (QBIT_URL)', 503);
	return u;
}

async function rawFetch(path: string, init: RequestInit = {}, withCookie = true): Promise<Response> {
	const b = base();
	const headers = new Headers(init.headers);
	// qBittorrent's CSRF protection compares Referer/Origin with the Host header.
	headers.set('Referer', `${b}/`);
	if (withCookie && cookie) headers.set('Cookie', cookie);
	try {
		return await fetch(b + path, { ...init, headers, signal: AbortSignal.timeout(20_000) });
	} catch (e) {
		throw new HttpError(`Cannot reach qBittorrent at ${b}: ${errMsg(e)}`, 502);
	}
}

function login(): Promise<void> {
	loginPromise ??= (async () => {
		const { username, password } = cfg().qbit;
		const res = await rawFetch(
			'/api/v2/auth/login',
			{
				method: 'POST',
				headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
				body: new URLSearchParams({ username, password })
			},
			false
		);
		const text = (await res.text()).trim();
		if (res.status === 403) {
			throw new HttpError('qBittorrent temporarily banned this client after failed logins', 502);
		}
		if (!res.ok || text === 'Fails.') {
			throw new HttpError('qBittorrent login failed – check QBIT_USERNAME / QBIT_PASSWORD', 502);
		}
		// Cookie name is "SID" on 4.x and may be port-specific on 5.x – keep whatever we get.
		cookie = res.headers
			.getSetCookie()
			.map((c) => c.split(';')[0])
			.filter(Boolean)
			.join('; ');
	})().finally(() => {
		loginPromise = null;
	});
	return loginPromise;
}

async function api(path: string, init: RequestInit = {}): Promise<Response> {
	if (cookie === null && cfg().qbit.username) await login();
	let res = await rawFetch(path, init);
	if (res.status === 401 || res.status === 403) {
		cookie = null;
		await login();
		res = await rawFetch(path, init);
		if (res.status === 401 || res.status === 403) {
			throw new HttpError('qBittorrent refused the request (not authenticated)', 502);
		}
	}
	return res;
}

async function ensureOk(res: Response, what: string): Promise<Response> {
	if (!res.ok) {
		const text = (await res.text().catch(() => '')).trim().slice(0, 200);
		throw new HttpError(`qBittorrent ${what} failed (${res.status})${text ? `: ${text}` : ''}`, 502);
	}
	return res;
}

export async function version(): Promise<string> {
	const res = await ensureOk(await api('/api/v2/app/version'), 'version check');
	return (await res.text()).trim();
}

export async function freeSpaceOnDisk(): Promise<number> {
	const res = await ensureOk(await api('/api/v2/sync/maindata'), 'disk space check');
	const data = (await res.json()) as { server_state?: { free_space_on_disk?: unknown } };
	const freeSpace = data.server_state?.free_space_on_disk;
	if (typeof freeSpace !== 'number' || !Number.isFinite(freeSpace) || freeSpace < 0) {
		throw new HttpError('qBittorrent did not report available disk space', 502);
	}
	return freeSpace;
}

export async function ensureCategory(name: string, savePath: string): Promise<void> {
	if (!name || ensuredCategories.has(name)) return;
	// 409 means it already exists – that's fine.
	await api('/api/v2/torrents/createCategory', {
		method: 'POST',
		body: new URLSearchParams({ category: name, savePath })
	});
	ensuredCategories.add(name);
}

export async function addTorrent(opts: {
	file?: Uint8Array<ArrayBuffer>;
	urls?: string;
	filename: string;
	savePath?: string;
	downloadPath?: string;
	category?: string;
	tags?: string[];
	paused?: boolean;
}): Promise<void> {
	const fd = new FormData();
	if (opts.file) fd.append('torrents', new Blob([opts.file], { type: 'application/x-bittorrent' }), opts.filename);
	if (opts.urls) fd.append('urls', opts.urls);
	if (!opts.file && !opts.urls) throw new HttpError('A torrent file or magnet URL is required', 400);
	if (opts.savePath) {
		fd.append('savepath', opts.savePath);
		fd.append('autoTMM', 'false');
	}
	if (opts.downloadPath) {
		fd.append('useDownloadPath', 'true');
		fd.append('downloadPath', opts.downloadPath);
	}
	if (opts.category) fd.append('category', opts.category);
	if (opts.tags?.length) fd.append('tags', opts.tags.join(','));
	const paused = opts.paused ? 'true' : 'false';
	fd.append('paused', paused); // qBittorrent 4.x
	fd.append('stopped', paused); // qBittorrent 5.x

	const res = await api('/api/v2/torrents/add', { method: 'POST', body: fd });
	const text = (await res.text()).trim();
	if (res.status === 415) throw new HttpError('qBittorrent says the torrent file is invalid', 502);
	if (!res.ok || text === 'Fails.') {
		throw new HttpError(
			`qBittorrent rejected the torrent${text && text !== 'Fails.' ? `: ${text.slice(0, 200)}` : ''}`,
			502
		);
	}
}

export async function torrents(filter: { tag?: string; hashes?: string[] } = {}): Promise<DownloadItem[]> {
	const q = new URLSearchParams({ sort: 'added_on', reverse: 'true' });
	if (filter.tag) q.set('tag', filter.tag);
	if (filter.hashes?.length) q.set('hashes', filter.hashes.join('|'));
	const res = await ensureOk(await api(`/api/v2/torrents/info?${q}`), 'torrent list');
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const list = (await res.json()) as any[];
	return list.map((t) => ({
		hash: String(t.hash),
		name: String(t.name ?? ''),
		progress: Number(t.progress ?? 0),
		state: String(t.state ?? 'unknown'),
		dlspeed: Number(t.dlspeed ?? 0),
		upspeed: Number(t.upspeed ?? 0),
		eta: Number(t.eta ?? 0),
		size: Number(t.size || t.total_size || 0),
		savePath: String(t.save_path ?? ''),
		category: String(t.category ?? ''),
		tags: String(t.tags ?? '')
			.split(',')
			.map((s) => s.trim())
			.filter(Boolean),
		addedOn: Number(t.added_on ?? 0) * 1000,
		completionOn: Number(t.completion_on) > 0 ? Number(t.completion_on) * 1000 : null,
		seeds: Number(t.num_seeds ?? 0),
		leechs: Number(t.num_leechs ?? 0),
		ratio: Number(t.ratio ?? 0)
	}));
}

let majorVersion: number | null = null;

/**
 * List sub-folder names of a directory on the qBittorrent host (qBittorrent 5.0+,
 * `app/getDirectoryContent`). Written defensively: accepts names, absolute paths or objects.
 */
export async function listDirectories(dirPath: string): Promise<string[]> {
	majorVersion ??= Number((await version()).match(/(\d+)/)?.[1] ?? 0);
	if (majorVersion < 5) {
		throw new HttpError(
			'Browsing folders through qBittorrent needs qBittorrent 5.0+. Mount the folder and set LIBRARY_MOUNT instead.',
			501
		);
	}
	const params = new URLSearchParams({ dirPath, mode: 'dirs' });
	let res = await api('/api/v2/app/getDirectoryContent', { method: 'POST', body: params });
	if (res.status === 405) res = await api(`/api/v2/app/getDirectoryContent?${params}`);
	if (res.status === 404) throw new HttpError('Folder not found', 404);
	if (res.status === 400) throw new HttpError('Invalid folder path', 400);
	await ensureOk(res, 'directory listing');
	const list = (await res.json()) as unknown[];
	if (!Array.isArray(list)) return [];
	return list
		.map((e) => (typeof e === 'string' ? e : String((e as { name?: unknown } | null)?.name ?? '')))
		.map((e) => e.split(/[\\/]/).filter(Boolean).pop() ?? '')
		.filter(Boolean);
}

/** Remove torrents from qBittorrent, optionally deleting their downloaded files too. */
export async function remove(hashes: string[], deleteFiles: boolean): Promise<void> {
	const body = new URLSearchParams({ hashes: hashes.join('|'), deleteFiles: String(deleteFiles) });
	await ensureOk(await api('/api/v2/torrents/delete', { method: 'POST', body }), 'remove');
}

/** Pause/resume; qBittorrent 5 renamed these endpoints to stop/start. */
export async function control(action: 'pause' | 'resume', hashes: string[]): Promise<void> {
	const body = new URLSearchParams({ hashes: hashes.join('|') });
	if (useLegacyPause !== true) {
		const res = await api(`/api/v2/torrents/${action === 'pause' ? 'stop' : 'start'}`, { method: 'POST', body });
		if (res.status !== 404) {
			await ensureOk(res, action);
			useLegacyPause = false;
			return;
		}
		useLegacyPause = true;
	}
	await ensureOk(await api(`/api/v2/torrents/${action}`, { method: 'POST', body }), action);
}

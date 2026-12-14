import { ApiError, api } from '$lib/api';
import type { AddResult, MediaType, TorrentInfo } from '$lib/types';

/**
 * Browser-side download actions – the only place the UI talks to qBittorrent (through the
 * server's /api/qbit/* routes, which call $lib/server/actions/downloads).
 *
 *   addTorrent       send one torrent
 *   addTorrents      send several, one at a time, reporting progress
 *   pauseTorrents / resumeTorrents / removeTorrents
 *
 * Components keep their own UI state (spinners, toasts); these functions only do the work.
 */

export interface AddOptions {
	mediaType?: MediaType | null;
	tmdbId?: number | null;
	/** folder picked in the save dialog, relative to LIBRARY_ROOT */
	location?: { path: string; subfolder: string | null };
}

/** "Already in qBittorrent" isn't an error: it comes back as a result with `duplicate: true`. */
export async function addTorrent(t: Pick<TorrentInfo, 'id' | 'name' | 'added'>, opts: AddOptions = {}): Promise<AddResult> {
	try {
		return await api<AddResult>('/api/qbit/add', {
			json: {
				torrentId: t.id,
				mediaType: opts.mediaType ?? undefined,
				tmdbId: opts.tmdbId ?? undefined,
				location: opts.location
			}
		});
	} catch (e) {
		if (e instanceof ApiError && e.status === 409)
			return { hash: t.added?.hash ?? null, savePath: null, name: t.name, duplicate: true };
		throw e;
	}
}

export interface AddManyResult {
	/** torrent id → result, for every torrent that is now in qBittorrent (new or duplicate) */
	results: Map<number, AddResult>;
	sent: number;
	duplicates: number;
	errors: string[];
	/** save path of the first one actually sent */
	savePath: string | null;
}

/**
 * Send several torrents one after another (each add fetches a .torrent and talks to
 * qBittorrent, so in parallel would only queue up anyway).
 */
export async function addTorrents(
	list: Pick<TorrentInfo, 'id' | 'name' | 'added'>[],
	opts: AddOptions = {},
	onProgress?: (done: number, t: Pick<TorrentInfo, 'id'>) => void
): Promise<AddManyResult> {
	const out: AddManyResult = { results: new Map(), sent: 0, duplicates: 0, errors: [], savePath: null };
	let done = 0;
	for (const t of list) {
		onProgress?.(done, t);
		try {
			const r = await addTorrent(t, opts);
			out.results.set(t.id, r);
			if (r.duplicate) out.duplicates++;
			else {
				out.sent++;
				out.savePath ??= r.savePath;
			}
		} catch (e) {
			out.errors.push(`${t.name}: ${e instanceof Error ? e.message : String(e)}`);
		}
		done++;
	}
	onProgress?.(done, { id: -1 });
	return out;
}

const control = (action: 'pause' | 'resume' | 'remove', hashes: string[], extra: object = {}) =>
	api('/api/qbit/action', { json: { action, hashes, ...extra } });

export const pauseTorrents = (hashes: string[]) => control('pause', hashes);
export const resumeTorrents = (hashes: string[]) => control('resume', hashes);
/** `deleteFiles` also deletes the downloaded files from disk. */
export const removeTorrents = (hashes: string[], deleteFiles: boolean) => control('remove', hashes, { deleteFiles });

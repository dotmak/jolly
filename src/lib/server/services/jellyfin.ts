import type { MediaItem, MediaType } from '$lib/types';
import { moviesOnDisk } from '$lib/server/actions/disk';
import { cfg, configured } from '$lib/server/core/config';
import { errMsg } from '$lib/server/core/http';

/** Jellyfin index checks complement mounted-library checks and trigger refreshes after downloads. */

interface Bucket {
	imdb: Set<string>;
	tmdb: Set<string>;
}
interface LibraryIndex {
	at: number;
	movie: Bucket;
	tv: Bucket;
}

let index: LibraryIndex | null = null;
let loading: Promise<LibraryIndex> | null = null;

function headers() {
	const key = cfg().jellyfin.apiKey;
	return { Authorization: `MediaBrowser Token="${key}"`, 'X-Emby-Token': key, Accept: 'application/json' };
}

async function jf(path: string, init: RequestInit = {}): Promise<Response> {
	return fetch(cfg().jellyfin.url + path, {
		...init,
		headers: { ...headers(), ...init.headers },
		signal: AbortSignal.timeout(20_000)
	});
}

async function load(): Promise<LibraryIndex> {
	const q = 'Recursive=true&IncludeItemTypes=Movie,Series&Fields=ProviderIds&EnableImages=false&EnableUserData=false';
	let res = await jf(`/Items?${q}`);
	if (!res.ok) {
		// Older servers require a user-scoped query.
		const users = (await (await jf('/Users')).json()) as { Id: string; Policy?: { IsAdministrator?: boolean } }[];
		const user = users.find((u) => u.Policy?.IsAdministrator) ?? users[0];
		if (!user) throw new Error('no Jellyfin users found');
		res = await jf(`/Users/${user.Id}/Items?${q}`);
	}
	if (!res.ok) throw new Error(`Jellyfin returned ${res.status}`);
	const data = (await res.json()) as { Items?: { Type: string; ProviderIds?: Record<string, string> }[] };
	const next: LibraryIndex = {
		at: Date.now(),
		movie: { imdb: new Set(), tmdb: new Set() },
		tv: { imdb: new Set(), tmdb: new Set() }
	};
	for (const item of data.Items ?? []) {
		const bucket = item.Type === 'Series' ? next.tv : next.movie;
		for (const [k, v] of Object.entries(item.ProviderIds ?? {})) {
			if (k.toLowerCase() === 'imdb' && v) bucket.imdb.add(v);
			if (k.toLowerCase() === 'tmdb' && v) bucket.tmdb.add(String(v));
		}
	}
	return next;
}

async function libraryIndex(): Promise<LibraryIndex | null> {
	if (!configured().jellyfin) return null;
	if (index && Date.now() - index.at < 10 * 60_000) return index;
	loading ??= load().finally(() => {
		loading = null;
	});
	try {
		index = await loading;
	} catch (e) {
		console.warn(`[jellyfin] could not load library: ${errMsg(e)}`);
		if (index) index.at = Date.now() - 5 * 60_000; // retry in ~5 minutes
	}
	return index;
}

export async function markInLibrary(
	items: Pick<MediaItem, 'id' | 'type' | 'title' | 'year' | 'imdb' | 'inLibrary'>[]
) {
	const movieHits = await moviesOnDisk(
		items.filter((item) => item.type === 'movie').map(({ id, title, year }) => ({ id, title, year }))
	);
	const idx = await libraryIndex();
	for (const it of items) {
		const b = idx?.[it.type];
		it.inLibrary =
			movieHits.has(it.id) ||
			!!b && (b.tmdb.has(String(it.id)) || (!!it.imdb && b.imdb.has(it.imdb)));
	}
}

export async function markOne<T extends MediaItem>(item: T): Promise<T> {
	await markInLibrary([item]);
	return item;
}

export async function refreshLibrary(): Promise<void> {
	if (!configured().jellyfin) return;
	try {
		const res = await jf('/Library/Refresh', { method: 'POST' });
		if (!res.ok) throw new Error(`HTTP ${res.status}`);
		index = null;
	} catch (e) {
		console.warn(`[jellyfin] library refresh failed: ${errMsg(e)}`);
	}
}

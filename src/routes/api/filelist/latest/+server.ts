import type { LatestGroup, LatestResponse, MediaItem } from '$lib/types';
import { configured } from '$lib/server/core/config';
import * as fl from '$lib/server/services/filelist';
import { mapLimit, route } from '$lib/server/core/http';
import { markInLibrary } from '$lib/server/services/jellyfin';
import * as tmdb from '$lib/server/services/tmdb';

export const GET = route(async ({ url }): Promise<LatestResponse> => {
	const kind = url.searchParams.get('kind') === 'movie' ? 'movie' : 'tv';
	const result = await fl.latest(kind, { refresh: url.searchParams.get('refresh') === '1' });
	const torrents = fl.toPublic(result.torrents);

	// Group torrents by title (IMDb id), newest first.
	const groups = new Map<string, LatestGroup>();
	for (const t of torrents) {
		const key = t.imdb ?? `t${t.id}`;
		let g = groups.get(key);
		if (!g) groups.set(key, (g = { key, imdb: t.imdb, media: null, torrents: [] }));
		g.torrents.push(t);
	}
	const list = [...groups.values()];

	if (configured().tmdb) {
		await mapLimit(list, 6, async (g) => {
			if (g.imdb) g.media = await tmdb.findByImdb(g.imdb).catch(() => null);
		});
		await markInLibrary(list.map((g) => g.media).filter((m): m is MediaItem => !!m));
	}

	return { groups: list, fetchedAt: result.fetchedAt, warning: result.warning, rate: fl.rateStatus() };
});

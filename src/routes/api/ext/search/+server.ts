import type { MediaType, SearchResponse, SearchResult } from '$lib/types';
import * as ext from '$lib/server/services/ext';
import { HttpError, intParam, normImdb, route } from '$lib/server/core/http';

export const GET = route(async ({ url }): Promise<SearchResponse> => {
	const p = url.searchParams;
	const imdb = normImdb(p.get('imdb'));
	const q = p.get('q')?.trim().slice(0, 200);
	const season = intParam(p.get('season'));
	const refresh = p.get('refresh') === '1';
	const kind = (['movie', 'tv'].includes(p.get('kind') ?? '') ? p.get('kind') : 'all') as MediaType | 'all';

	let result: SearchResult;
	if (imdb) result = await ext.searchImdb(imdb, { season, refresh, kind, allPages: true });
	else if (q) result = await ext.searchName(q, kind, { refresh, allPages: true });
	else throw new HttpError('imdb or q is required', 400);

	return {
		torrents: ext.toPublic(result.torrents),
		fetchedAt: result.fetchedAt,
		cached: result.cached,
		stale: result.stale,
		warning: result.warning,
		availability: imdb && !season ? ext.summarize(result.torrents, result.fetchedAt, 'search') : null,
	};
});

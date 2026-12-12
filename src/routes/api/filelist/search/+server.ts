import type { MediaType, SearchResponse, SearchResult } from '$lib/types';
import * as fl from '$lib/server/services/filelist';
import { HttpError, intParam, normImdb, route } from '$lib/server/core/http';

export const GET = route(async ({ url }): Promise<SearchResponse> => {
	const p = url.searchParams;
	const imdb = normImdb(p.get('imdb'));
	const q = p.get('q')?.trim().slice(0, 200);
	const season = intParam(p.get('season'));
	const refresh = p.get('refresh') === '1';
	const kind = (['movie', 'tv'].includes(p.get('kind') ?? '') ? p.get('kind') : 'all') as MediaType | 'all';

	let result: SearchResult;
	if (imdb) result = await fl.searchImdb(imdb, { season, refresh });
	else if (q) result = await fl.searchName(q, kind, refresh);
	else throw new HttpError('imdb or q is required', 400);

	return {
		torrents: fl.toPublic(result.torrents),
		fetchedAt: result.fetchedAt,
		cached: result.cached,
		stale: result.stale,
		warning: result.warning,
		availability: imdb && !season ? fl.summarize(result.torrents, result.fetchedAt, 'search') : null,
		rate: fl.rateStatus()
	};
});

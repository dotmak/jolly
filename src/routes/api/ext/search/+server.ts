import type { MediaType, SearchResponse } from '$lib/types';
import * as ext from '$lib/server/services/ext';
import { HttpError, intParam, normImdb, route } from '$lib/server/core/http';

export const GET = route(async ({ url }): Promise<SearchResponse> => {
	const p = url.searchParams;
	const imdb = normImdb(p.get('imdb'));
	const q = p.get('q')?.trim().slice(0, 200);
	const season = intParam(p.get('season'));
	const episode = intParam(p.get('episode'));
	const refresh = p.get('refresh') === '1';
	const kind = (['movie', 'tv'].includes(p.get('kind') ?? '') ? p.get('kind') : 'all') as MediaType | 'all';
	if (!imdb && !q) throw new HttpError('imdb or q is required', 400);
	if (episode && (!season || kind !== 'tv'))
		throw new HttpError('episode searches require a selected TV season', 400);

	const options = {
		season,
		episode,
		refresh,
		sortBySize: true,
		maxResults: 50,
		excludePacks: kind === 'tv' && episode !== undefined,
	};
	const result = imdb
		? await ext.searchImdb(imdb, { ...options, kind })
		: await ext.searchName(q!, kind, options);

	return {
		torrents: ext.toPublic(result.torrents),
		fetchedAt: result.fetchedAt,
		cached: result.cached,
		stale: result.stale,
		warning: result.warning,
		availability: null,
	};
});

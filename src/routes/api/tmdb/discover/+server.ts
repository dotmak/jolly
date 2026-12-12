import type { SortKey } from '$lib/types';
import { intParam, route } from '$lib/server/http';
import { markInLibrary } from '$lib/server/jellyfin';
import * as tmdb from '$lib/server/tmdb';

const SORTS: SortKey[] = ['all', 'popular', 'airing', 'new', 'top', 'trending'];

export const GET = route(async ({ url }) => {
	const p = url.searchParams;
	const sort = SORTS.includes(p.get('sort') as SortKey) ? (p.get('sort') as SortKey) : 'popular';
	const providers = (p.get('providers') ?? '')
		.split(',')
		.map(Number)
		.filter((n) => Number.isInteger(n) && n > 0);
	const result = await tmdb.discover({
		type: p.get('type') === 'movie' ? 'movie' : 'tv',
		sort,
		providers,
		page: Math.min(intParam(p.get('page')) ?? 1, 500),
		genre: intParam(p.get('genre'))
	});
	await markInLibrary(result.results);
	return result;
});

import type { DiscoverType, SortKey } from '$lib/types';
import * as catalog from '$lib/server/actions/catalog';
import { intParam, route } from '$lib/server/core/http';
import { markInLibrary } from '$lib/server/services/jellyfin';
import * as tmdb from '$lib/server/services/tmdb';

const SORTS: SortKey[] = ['all', 'popular', 'airing', 'new', 'top', 'trending'];
const TYPES: DiscoverType[] = ['tv', 'movie', 'all'];

export const GET = route(async ({ url }) => {
	const p = url.searchParams;
	const sort = SORTS.includes(p.get('sort') as SortKey) ? (p.get('sort') as SortKey) : 'popular';
	const type = TYPES.includes(p.get('type') as DiscoverType) ? (p.get('type') as DiscoverType) : 'tv';
	const providers = (p.get('providers') ?? '')
		.split(',')
		.map(Number)
		.filter((n) => Number.isInteger(n) && n > 0);
	const minRating = Math.min(Math.max(Number(p.get('minRating')) || 0, 0), 9);
	const page = Math.min(intParam(p.get('page')) ?? 1, 500);
	const genre = intParam(p.get('genre'));

	// "All" = titles already known to be on FileList – built from cached data, no FileList calls.
	const result =
		sort === 'all'
			? await catalog.query({ type, providers, genre, minRating, page })
			: await tmdb.discover({ type, sort, providers, page, genre, minRating });
	await markInLibrary(result.results);
	return result;
});

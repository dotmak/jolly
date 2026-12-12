import { HttpError, intParam, route } from '$lib/server/core/http';
import { markInLibrary } from '$lib/server/services/jellyfin';
import * as tmdb from '$lib/server/services/tmdb';

export const GET = route(async ({ url }) => {
	const q = url.searchParams.get('q')?.trim();
	if (!q) throw new HttpError('q is required', 400);
	const result = await tmdb.search(q.slice(0, 200), intParam(url.searchParams.get('page')) ?? 1);
	await markInLibrary(result.results);
	return result;
});

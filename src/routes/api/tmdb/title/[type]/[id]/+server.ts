import { HttpError, intParam, route } from '$lib/server/core/http';
import { markOne } from '$lib/server/services/jellyfin';
import * as tmdb from '$lib/server/services/tmdb';

export const GET = route(async ({ params }) => {
	const type = params.type;
	const id = intParam(params.id ?? null);
	if ((type !== 'movie' && type !== 'tv') || !id) throw new HttpError('Invalid title', 400);
	return markOne(await tmdb.details(type, id));
});

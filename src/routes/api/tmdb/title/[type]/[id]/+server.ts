import { HttpError, intParam, route } from '$lib/server/http';
import { markOne } from '$lib/server/jellyfin';
import * as tmdb from '$lib/server/tmdb';

export const GET = route(async ({ params }) => {
	const type = params.type;
	const id = intParam(params.id ?? null);
	if ((type !== 'movie' && type !== 'tv') || !id) throw new HttpError('Invalid title', 400);
	return markOne(await tmdb.details(type, id));
});

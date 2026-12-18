import type { FavoriteRequest, MediaType } from '$lib/types';
import * as favorites from '$lib/server/actions/favorites';
import { HttpError, route } from '$lib/server/core/http';

function request(value: unknown): FavoriteRequest {
	if (!value || typeof value !== 'object') throw new HttpError('A title is required', 400);
	const body = value as { type?: unknown; tmdbId?: unknown };
	const type = body.type;
	const tmdbId = Number(body.tmdbId);
	if ((type !== 'movie' && type !== 'tv') || !Number.isSafeInteger(tmdbId) || tmdbId < 1)
		throw new HttpError('A valid title type and TMDB id are required', 400);
	return { type: type as MediaType, tmdbId };
}

export const GET = route(async () => ({ favorites: await favorites.list() }));

export const POST = route(async ({ request: req }) =>
	favorites.add(request(await req.json()))
);

export const DELETE = route(async ({ request: req }) => {
	favorites.remove(request(await req.json()));
	return { removed: true };
});

import { HttpError, intParam, route } from '$lib/server/core/http';
import { owned } from '$lib/server/actions/owned';

/** Seasons/episodes of a title already sent to qBittorrent, with live progress. */
export const GET = route(async ({ params }) => {
	const type = params.type;
	const id = intParam(params.id ?? null);
	if ((type !== 'movie' && type !== 'tv') || !id) throw new HttpError('Invalid title', 400);
	return owned(type, id);
});

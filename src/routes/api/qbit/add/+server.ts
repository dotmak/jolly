import { sendToQbit } from '$lib/server/downloads';
import { HttpError, route } from '$lib/server/http';

export const POST = route(async ({ request }) => {
	const body = await request.json().catch(() => ({}));
	const torrentId = Number(body?.torrentId);
	if (!Number.isInteger(torrentId) || torrentId <= 0) throw new HttpError('torrentId is required', 400);
	const tmdbId = Number(body?.tmdbId);
	const loc = body?.location;
	return sendToQbit({
		torrentId,
		mediaType: body?.mediaType === 'tv' || body?.mediaType === 'movie' ? body.mediaType : undefined,
		tmdbId: Number.isInteger(tmdbId) && tmdbId > 0 ? tmdbId : undefined,
		location:
			loc && typeof loc.path === 'string'
				? { path: loc.path, subfolder: typeof loc.subfolder === 'string' ? loc.subfolder : null }
				: undefined
	});
});

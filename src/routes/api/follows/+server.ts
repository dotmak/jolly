import * as follows from '$lib/server/actions/follows';
import { HttpError, route } from '$lib/server/core/http';
import type { FollowRequest } from '$lib/types';

export const GET = route(async () => ({ follows: await follows.list() }));

export const POST = route(async ({ request }) => {
	const body = (await request.json().catch(() => ({}))) as Partial<FollowRequest>;
	const tmdbId = Number(body.tmdbId);
	if (!Number.isInteger(tmdbId) || tmdbId <= 0) throw new HttpError('tmdbId is required', 400);
	return follows.add({
		tmdbId,
		resolution: body.resolution as FollowRequest['resolution'],
		from: body.from === 'season' ? 'season' : 'next',
		location: body.location ?? null
	});
});

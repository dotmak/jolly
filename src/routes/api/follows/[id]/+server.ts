import * as follows from '$lib/server/actions/follows';
import { HttpError, route } from '$lib/server/core/http';

const id = (raw: string | undefined) => {
	const n = Number(raw);
	if (!Number.isInteger(n) || n <= 0) throw new HttpError('Invalid id', 400);
	return n;
};

export const GET = route(async ({ params }) => ({ follow: await follows.get(id(params.id)) }));

export const PATCH = route(async ({ params, request }) => {
	const body = await request.json().catch(() => ({}));
	return follows.update(id(params.id), {
		resolution: body?.resolution,
		paused: typeof body?.paused === 'boolean' ? body.paused : undefined
	});
});

export const DELETE = route(async ({ params }) => {
	follows.remove(id(params.id));
	return { ok: true };
});

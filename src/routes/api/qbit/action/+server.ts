import { HttpError, route } from '$lib/server/http';
import * as qbit from '$lib/server/qbit';

export const POST = route(async ({ request }) => {
	const body = await request.json().catch(() => ({}));
	const action = body?.action;
	const hashes: string[] = Array.isArray(body?.hashes)
		? body.hashes.filter((h: unknown) => typeof h === 'string' && /^[a-f0-9]{40,64}$/i.test(h))
		: [];
	if ((action !== 'pause' && action !== 'resume') || !hashes.length) {
		throw new HttpError('action (pause|resume) and hashes are required', 400);
	}
	await qbit.control(action, hashes);
	return { ok: true };
});

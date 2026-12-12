import { pauseTorrents, removeTorrents, resumeTorrents } from '$lib/server/actions/downloads';
import { HttpError, route } from '$lib/server/core/http';

const ACTIONS = ['pause', 'resume', 'remove'] as const;
type Action = (typeof ACTIONS)[number];

/** Pause, resume or remove torrents in qBittorrent. */
export const POST = route(async ({ request }) => {
	const body = await request.json().catch(() => ({}));
	const action = body?.action as Action;
	const hashes: string[] = Array.isArray(body?.hashes)
		? body.hashes.filter((h: unknown) => typeof h === 'string' && /^[a-f0-9]{40,64}$/i.test(h))
		: [];
	if (!ACTIONS.includes(action) || !hashes.length) {
		throw new HttpError('action (pause|resume|remove) and hashes are required', 400);
	}
	if (action === 'remove') await removeTorrents(hashes, body?.deleteFiles === true);
	else if (action === 'pause') await pauseTorrents(hashes);
	else await resumeTorrents(hashes);
	return { ok: true };
});

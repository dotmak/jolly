import { db } from '$lib/server/db';
import { forgetDisk } from '$lib/server/disk';
import { HttpError, route } from '$lib/server/http';
import * as qbit from '$lib/server/qbit';

const ACTIONS = ['pause', 'resume', 'remove'] as const;
type Action = (typeof ACTIONS)[number];

export const POST = route(async ({ request }) => {
	const body = await request.json().catch(() => ({}));
	const action = body?.action as Action;
	const hashes: string[] = Array.isArray(body?.hashes)
		? body.hashes.filter((h: unknown) => typeof h === 'string' && /^[a-f0-9]{40,64}$/i.test(h))
		: [];
	if (!ACTIONS.includes(action) || !hashes.length) {
		throw new HttpError('action (pause|resume|remove) and hashes are required', 400);
	}
	if (action === 'remove') {
		const deleteFiles = body?.deleteFiles === true;
		await qbit.remove(hashes, deleteFiles);
		if (deleteFiles) {
			// The files are gone, so the title page no longer shows these as downloaded. The history
			// row stays, so Following won't download the same episodes again.
			const mark = db().prepare('UPDATE downloads SET files_deleted_at = ? WHERE lower(hash) = ?');
			for (const h of hashes) mark.run(Date.now(), h.toLowerCase());
			forgetDisk(); // re-read the library folder next time
		}
	} else {
		await qbit.control(action, hashes);
	}
	return { ok: true };
});

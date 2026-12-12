import * as follows from '$lib/server/follows';
import { route } from '$lib/server/http';

/** "Check now": look for new episodes of every followed series (may spend FileList searches, within the automatic budget). */
export const POST = route(async () => {
	const sent = await follows.checkAll({ allowSearch: true });
	return { sent, follows: await follows.list() };
});

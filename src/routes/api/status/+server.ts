import type { AppStatus } from '$lib/types';
import { cfg, configured } from '$lib/server/config';
import { rateStatus } from '$lib/server/filelist';
import { route } from '$lib/server/http';
import { libraryMode } from '$lib/server/library';

export const GET = route(({ locals }): AppStatus => {
	const c = cfg();
	const on = configured();
	return {
		user: locals.user,
		authDisabled: c.auth.disabled,
		configured: on,
		rate: on.filelist ? rateStatus() : null,
		region: c.tmdb.region,
		preferredResolution: c.preferredResolution,
		library: { mode: libraryMode(), root: c.library.root || null }
	};
});

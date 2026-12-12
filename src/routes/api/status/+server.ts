import type { AppStatus } from '$lib/types';
import { cfg, configured } from '$lib/server/core/config';
import { rateStatus } from '$lib/server/services/filelist';
import { route } from '$lib/server/core/http';
import { libraryMode } from '$lib/server/actions/library';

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

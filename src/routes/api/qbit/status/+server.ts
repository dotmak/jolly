import { configured } from '$lib/server/core/config';
import { route } from '$lib/server/core/http';
import * as qbit from '$lib/server/services/qbit';

export const GET = route(async () => {
	if (!configured().qbit) return { ok: false, error: 'QBIT_URL is not configured' };
	try {
		return { ok: true, version: await qbit.version() };
	} catch (e) {
		return { ok: false, error: e instanceof Error ? e.message : String(e) };
	}
});

import { configured } from '$lib/server/core/config';
import { route } from '$lib/server/core/http';
import * as qbit from '$lib/server/services/qbit';

export const GET = route(async () => {
	if (!configured().qbit) return { ok: false, error: 'QBIT_URL is not configured' };
	try {
		const [version, freeSpaceOnDisk] = await Promise.all([qbit.version(), qbit.freeSpaceOnDisk()]);
		return { ok: true, version, freeSpaceOnDisk };
	} catch (e) {
		return { ok: false, error: e instanceof Error ? e.message : String(e) };
	}
});

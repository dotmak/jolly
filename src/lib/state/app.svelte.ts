import { api } from '$lib/api';
import type { AppStatus } from '$lib/types';

interface QbitStatus {
	ok: boolean;
	version?: string;
	freeSpaceOnDisk?: number;
	error?: string;
}

export const app = $state<{ status: AppStatus | null; qbit: QbitStatus | null }>({
	status: null,
	qbit: null
});

export async function refreshStatus() {
	try {
		app.status = await api<AppStatus>('/api/status');
	} catch {
		/* keep last known */
	}
}

export async function refreshQbit() {
	try {
		app.qbit = await api<QbitStatus>('/api/qbit/status');
	} catch (e) {
		app.qbit = { ok: false, error: e instanceof Error ? e.message : String(e) };
	}
}


import { api } from '$lib/api';
import type { AppSettings } from '$lib/types';

/** App settings stored on the server (Settings page). `null` until loaded. */
export const settings = $state<{ value: AppSettings | null }>({ value: null });

let loading: Promise<AppSettings> | null = null;

export function loadSettings(): Promise<AppSettings> {
	loading ??= api<AppSettings>('/api/settings')
		.then((s) => (settings.value = s))
		.finally(() => (loading = null));
	return loading;
}

export async function saveSettings(patch: { nyaa?: Partial<AppSettings['nyaa']> }): Promise<AppSettings> {
	const s = await api<AppSettings>('/api/settings', { method: 'PUT', json: patch });
	settings.value = s;
	return s;
}

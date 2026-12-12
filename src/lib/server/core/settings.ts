import type { AppSettings } from '$lib/types';
import { kvGet, kvSet } from '$lib/server/core/db';

const KEY = 'settings:v1';

export const DEFAULTS: AppSettings = {
	nyaa: { enabled: false, category: '1_2', filter: 1, autoSearch: true }
};

export function getSettings(): AppSettings {
	const s = kvGet<Partial<AppSettings>>(KEY) ?? {};
	return { ...DEFAULTS, ...s, nyaa: { ...DEFAULTS.nyaa, ...s.nyaa } };
}

const CATEGORIES = ['1_2', '1_3', '1_4', '1_0'] as const;

/** Merge a partial update, validating every field. */
export function updateSettings(patch: unknown): AppSettings {
	const cur = getSettings();
	const p = (patch ?? {}) as { nyaa?: Partial<AppSettings['nyaa']> };
	const n = p.nyaa ?? {};
	const next: AppSettings = {
		...cur,
		nyaa: {
			enabled: typeof n.enabled === 'boolean' ? n.enabled : cur.nyaa.enabled,
			category: CATEGORIES.includes(n.category as never) ? n.category! : cur.nyaa.category,
			filter: n.filter === 0 || n.filter === 1 || n.filter === 2 ? n.filter : cur.nyaa.filter,
			autoSearch: typeof n.autoSearch === 'boolean' ? n.autoSearch : cur.nyaa.autoSearch
		}
	};
	kvSet(KEY, next);
	return next;
}

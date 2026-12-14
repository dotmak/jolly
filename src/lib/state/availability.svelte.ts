import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { api } from '$lib/api';
import type { Availability } from '$lib/types';

type Resp = { results: Record<string, Availability> };

export const availability = new SvelteMap<string, Availability>();
export const checking = new SvelteSet<string>();

/** IMDb ids already live-checked this session (so we never loop on "not found"). */
const liveTried = new Set<string>();
export async function loadCached(imdbs: string[]): Promise<void> {
	const need = [...new Set(imdbs)].filter((i) => !availability.has(i));
	for (let i = 0; i < need.length; i += 50) {
		const chunk = need.slice(i, i + 50);
		try {
			const r = await api<Resp>(`/api/ext/availability?imdb=${chunk.join(',')}`);
			for (const [k, v] of Object.entries(r.results)) availability.set(k, v);
		} catch {
			return;
		}
	}
}

let pending: string[] = [];
let running = false;

/**
 * Search EXT.to (1 API call each) for titles whose availability is still unknown.
 * Each call replaces the waiting list – e.g. with the posters currently on screen – but a
 * request already in flight is always allowed to finish: aborting it in the browser
 * wouldn't stop the server's EXT.to call, it would just waste it.
 * `signal` is kept for API compatibility; aborting only drops this call's waiting titles.
 */
export async function checkLive(imdbs: string[], signal?: AbortSignal): Promise<void> {
	const mine = [...new Set(imdbs)].filter((i) => {
		const a = availability.get(i);
		return (!a || a.state === 'unknown') && !liveTried.has(i);
	});
	pending = mine;
	signal?.addEventListener('abort', () => {
		if (pending === mine) pending = [];
	});
	if (running) return;
	running = true;
	try {
		while (pending.length) {
			const imdb = pending.shift()!;
			if (liveTried.has(imdb)) continue;
			liveTried.add(imdb);
			checking.add(imdb);
			try {
				const r = await api<Resp>(`/api/ext/availability?imdb=${imdb}&live=1`);
				const a = r.results[imdb];
				if (a) availability.set(imdb, a);
			} catch {
				liveTried.delete(imdb);
				break;
			} finally {
				checking.delete(imdb);
			}
		}
	} finally {
		running = false;
	}
}

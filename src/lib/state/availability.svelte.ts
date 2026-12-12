import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { api } from '$lib/api';
import type { Availability, RateStatus } from '$lib/types';
import { updateRate } from './app.svelte';
import { toast } from './toast.svelte';

type Resp = { results: Record<string, Availability>; rate: RateStatus | null };

export const availability = new SvelteMap<string, Availability>();
export const checking = new SvelteSet<string>();

/** IMDb ids already live-checked this session (so we never loop on "not found"). */
const liveTried = new Set<string>();
let budgetWarned = false;

export async function loadCached(imdbs: string[]): Promise<void> {
	const need = [...new Set(imdbs)].filter((i) => !availability.has(i));
	for (let i = 0; i < need.length; i += 50) {
		const chunk = need.slice(i, i + 50);
		try {
			const r = await api<Resp>(`/api/filelist/availability?imdb=${chunk.join(',')}`);
			for (const [k, v] of Object.entries(r.results)) availability.set(k, v);
			updateRate(r.rate);
		} catch {
			return;
		}
	}
}

/** While set, automatic checks wait (the server said the automatic budget is used up). */
let pausedUntil = 0;
const PAUSE_MS = 5 * 60_000;

let pending: string[] = [];
let running = false;

/**
 * Search FileList (1 API call each) for titles whose availability is still unknown.
 * Each call replaces the waiting list – e.g. with the posters currently on screen – but a
 * request already in flight is always allowed to finish: aborting it in the browser
 * wouldn't stop the server's FileList call, it would just waste it.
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
		while (pending.length && Date.now() >= pausedUntil) {
			const imdb = pending.shift()!;
			if (liveTried.has(imdb)) continue;
			liveTried.add(imdb);
			checking.add(imdb);
			try {
				const r = await api<Resp>(`/api/filelist/availability?imdb=${imdb}&live=1`);
				const a = r.results[imdb];
				if (a) availability.set(imdb, a);
				updateRate(r.rate);
				if (a?.reason === 'budget') {
					liveTried.delete(imdb);
					pausedUntil = Date.now() + PAUSE_MS;
					pending = [];
					if (!budgetWarned) {
						budgetWarned = true;
						toast(
							'Automatic FileList checks reached their hourly share – paused. Opening a title still searches it.',
							'info',
							7000
						);
					}
				}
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

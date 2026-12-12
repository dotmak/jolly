import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { api, isAbort } from '$lib/api';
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

/** Search FileList for titles whose availability is still unknown, two at a time. */
export async function checkLive(imdbs: string[], signal: AbortSignal): Promise<void> {
	const queue = [...new Set(imdbs)].filter((i) => {
		const a = availability.get(i);
		return (!a || a.state === 'unknown') && !liveTried.has(i);
	});
	let stop = false;
	const worker = async () => {
		while (queue.length && !signal.aborted && !stop) {
			const imdb = queue.shift()!;
			liveTried.add(imdb);
			checking.add(imdb);
			try {
				const r = await api<Resp>(`/api/filelist/availability?imdb=${imdb}&live=1`, { signal });
				const a = r.results[imdb];
				if (a) availability.set(imdb, a);
				updateRate(r.rate);
				if (a?.reason === 'budget') {
					liveTried.delete(imdb);
					stop = true;
					if (!budgetWarned) {
						budgetWarned = true;
						toast('FileList API budget is low – automatic availability checks paused.', 'info', 7000);
					}
				}
			} catch (e) {
				if (isAbort(e)) liveTried.delete(imdb);
			} finally {
				checking.delete(imdb);
			}
		}
	};
	await Promise.all([worker(), worker()]);
}

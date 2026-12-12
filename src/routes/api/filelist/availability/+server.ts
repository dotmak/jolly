import type { Availability } from '$lib/types';
import { configured } from '$lib/server/core/config';
import * as fl from '$lib/server/services/filelist';
import { normImdb, route } from '$lib/server/core/http';

/** ?imdb=tt1,tt2 → cached availability. Add &live=1 to search FileList for unknown ones (max 5). */
export const GET = route(async ({ url }) => {
	const ids = [
		...new Set(
			(url.searchParams.get('imdb') ?? '')
				.split(',')
				.map(normImdb)
				.filter((x): x is string => !!x)
		)
	].slice(0, 100);
	const live = url.searchParams.get('live') === '1';
	const results: Record<string, Availability> = {};
	if (!configured().filelist) return { results, rate: null };

	if (live) {
		for (const id of ids.slice(0, 5)) results[id] = await fl.availabilityLive(id);
	} else {
		for (const id of ids) results[id] = fl.availabilityFromCache(id);
	}
	return { results, rate: fl.rateStatus() };
});

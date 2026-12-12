import { intParam, route } from '$lib/server/core/http';
import { browse } from '$lib/server/actions/library';

/**
 * ?path=Media/TV%20Series  → list that folder (relative to LIBRARY_ROOT, "" = root)
 * no path + ?type=tv        → start at the remembered/default folder for that type
 * &tmdbId=123               → also find an existing folder for that title + suggest a new name
 */
export const GET = route(({ url }) => {
	const p = url.searchParams;
	const type = p.get('type');
	return browse({
		path: p.has('path') ? (p.get('path') ?? '') : null,
		type: type === 'tv' || type === 'movie' ? type : undefined,
		tmdbId: intParam(p.get('tmdbId'))
	});
});

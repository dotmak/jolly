import { toPublic } from '$lib/server/filelist';
import { HttpError, intParam, route } from '$lib/server/http';
import * as nyaa from '$lib/server/nyaa';
import * as tmdb from '$lib/server/tmdb';

/** ?q=text, or ?type=tv&id=123 to search by the title's romaji / English name. */
export const GET = route(async ({ url }) => {
	const p = url.searchParams;
	let query = p.get('q')?.trim() ?? '';
	if (!query) {
		const id = intParam(p.get('id'));
		const type = p.get('type') === 'movie' ? 'movie' : 'tv';
		if (!id) throw new HttpError('q or type+id is required', 400);
		query = await tmdb.searchName(type, id);
	}
	const r = await nyaa.search(query);
	return { query, torrents: toPublic(r.torrents), fetchedAt: r.fetchedAt };
});

import { route } from '$lib/server/core/http';
import * as tmdb from '$lib/server/services/tmdb';

export const GET = route(({ url }) => {
	const t = url.searchParams.get('type');
	return tmdb.genres(t === 'movie' || t === 'all' ? t : 'tv');
});

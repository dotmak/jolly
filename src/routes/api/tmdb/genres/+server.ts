import { route } from '$lib/server/http';
import * as tmdb from '$lib/server/tmdb';

export const GET = route(({ url }) => tmdb.genres(url.searchParams.get('type') === 'movie' ? 'movie' : 'tv'));

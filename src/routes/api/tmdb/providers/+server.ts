import { route } from '$lib/server/http';
import * as tmdb from '$lib/server/tmdb';

export const GET = route(() => tmdb.providers());

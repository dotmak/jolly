import { route } from '$lib/server/core/http';
import * as tmdb from '$lib/server/services/tmdb';

export const GET = route(() => tmdb.providers());

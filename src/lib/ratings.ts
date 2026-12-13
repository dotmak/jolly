import type { MediaItem } from '$lib/types';

/**
 * Which rating to show and filter by: IMDb first, TMDB as the fallback (titles without an IMDb
 * id, or too new to have enough IMDb votes). Shared by the server (rating filter) and the UI.
 */

/** Below this many votes a rating says little. */
export const MIN_IMDB_VOTES = 50;
export const MIN_TMDB_VOTES = 50;

export interface MainRating {
	source: 'imdb' | 'tmdb';
	value: number;
	votes: number;
}

type Rated = Pick<MediaItem, 'rating' | 'votes' | 'imdbRating' | 'imdbVotes'>;

export function mainRating(it: Rated): MainRating | null {
	if (it.imdbRating && (it.imdbVotes ?? 0) >= MIN_IMDB_VOTES)
		return { source: 'imdb', value: it.imdbRating, votes: it.imdbVotes ?? 0 };
	if (it.rating > 0 && it.votes >= MIN_TMDB_VOTES) return { source: 'tmdb', value: it.rating, votes: it.votes };
	return null;
}

/** Passes a "minimum rating" filter (0 = no filter). */
export const meetsRating = (it: Rated, min: number) => !min || (mainRating(it)?.value ?? 0) >= min;

/** 1234 → "1.2k", 1234567 → "1.2M" */
export function shortCount(n: number): string {
	if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
	if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1)}k`;
	return String(n);
}

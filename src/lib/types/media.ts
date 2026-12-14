/** Titles from TMDB: movies, series, seasons, episodes, streaming platforms. */

export type MediaType = 'movie' | 'tv';

export type DiscoverType = MediaType | 'all';

export type SortKey = 'all' | 'popular' | 'airing' | 'new' | 'top' | 'trending';

export interface MediaItem {
	id: number;
	type: MediaType;
	title: string;
	year: number | null;
	overview: string;
	poster: string | null;
	backdrop: string | null;
	rating: number;
	votes: number;
	/** where `rating` comes from: IMDb for movies and series */
	ratingSource?: 'imdb' | 'tmdb';
	imdb: string | null;
	inLibrary?: boolean;
	/** TMDB popularity (used to merge series + movies) */
	popularity?: number;
}

export interface Paged<T> {
	page: number;
	totalPages: number;
	/** total number of matching titles, when known */
	totalResults?: number;
	results: T[];
}

export interface Provider {
	id: number;
	name: string;
	logo: string | null;
}

export interface Genre {
	id: number;
	name: string;
}

export interface Season {
	number: number;
	name: string;
	episodes: number;
	airDate: string | null;
}

export interface EpisodeRef {
	season: number;
	episode: number;
	name: string;
	airDate: string | null;
}

export interface TitleDetails extends MediaItem {
	tagline: string;
	genres: string[];
	runtime: number | null;
	status: string;
	seasons: Season[];
	providers: Provider[];
	networks: string[];
	lastEpisode: EpisodeRef | null;
	nextEpisode: EpisodeRef | null;
	/** ISO 639-1, e.g. 'ja' */
	originalLanguage: string | null;
}

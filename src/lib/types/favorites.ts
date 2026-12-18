import type { MediaType } from './media';

export interface Favorite {
	type: MediaType;
	tmdbId: number;
	title: string;
	year: number | null;
	poster: string | null;
	savedAt: number;
	inLibrary?: boolean;
}

export interface FavoriteRequest {
	type: MediaType;
	tmdbId: number;
}

import { SvelteMap, SvelteSet } from 'svelte/reactivity';
import { api } from '$lib/api';
import type { Favorite, FavoriteRequest, MediaItem } from '$lib/types';

export const favorites = new SvelteMap<string, Favorite>();
export const favoriteBusy = new SvelteSet<string>();
export const favoritesState = $state({ loaded: false });

let loading: Promise<void> | null = null;

export const favoriteKey = (type: Favorite['type'], tmdbId: number) => `${type}:${tmdbId}`;

export function isFavorite(type: Favorite['type'], tmdbId: number): boolean {
	return favorites.has(favoriteKey(type, tmdbId));
}

export async function loadFavorites(): Promise<void> {
	if (favoritesState.loaded) return;
	if (loading) return loading;
	loading = api<{ favorites: Favorite[] }>('/api/favorites')
		.then((result) => {
			favorites.clear();
			for (const item of result.favorites) favorites.set(favoriteKey(item.type, item.tmdbId), item);
			favoritesState.loaded = true;
		})
		.finally(() => {
			loading = null;
		});
	return loading;
}

export async function toggleFavorite(item: Pick<MediaItem, 'type' | 'id'>): Promise<void> {
	const key = favoriteKey(item.type, item.id);
	if (favoriteBusy.has(key)) return;
	if (!favoritesState.loaded) await loadFavorites();
	favoriteBusy.add(key);
	try {
		const request: FavoriteRequest = { type: item.type, tmdbId: item.id };
		if (favorites.has(key)) {
			await api('/api/favorites', { method: 'DELETE', json: request });
			favorites.delete(key);
		} else {
			const favorite = await api<Favorite>('/api/favorites', { json: request });
			favorites.set(key, favorite);
		}
	} finally {
		favoriteBusy.delete(key);
	}
}

import type { MediaType, SearchResponse, SearchResult, TitleDetails } from '$lib/types';
import * as ext from '$lib/server/services/ext';
import * as tmdb from '$lib/server/services/tmdb';
import { HttpError, intParam, normImdb, route } from '$lib/server/core/http';

function airedEpisodesForSeason(details: TitleDetails, requestedSeason: number): number[] {
	const season = details.seasons.find((item) => item.number === requestedSeason);
	if (!season) return [];

	const today = new Date().toISOString().slice(0, 10);
	if (season.airDate && season.airDate > today) return [];

	let count = season.episodes;
	if (details.lastEpisode?.season === requestedSeason)
		count = Math.min(count, details.lastEpisode.episode);
	else if (details.nextEpisode?.season === requestedSeason)
		count = Math.min(count, details.nextEpisode.episode - 1);
	return Array.from({ length: Math.max(0, count) }, (_, index) => index + 1);
}

function combine(results: SearchResult[]): SearchResult {
	const torrents = new Map<number, SearchResult['torrents'][number]>();
	for (const result of results) for (const torrent of result.torrents) torrents.set(torrent.id, torrent);
	return {
		torrents: [...torrents.values()],
		fetchedAt: results.length ? Math.max(...results.map((result) => result.fetchedAt)) : Date.now(),
		cached: results.length > 0 && results.every((result) => result.cached),
		stale: results.some((result) => result.stale),
		warning: results.find((result) => result.warning)?.warning,
	};
}

function requestedEpisodes(value: string | null): number[] {
	if (!value) return [];
	const episodes = value.split(',').map((part) => Number(part));
	if (episodes.some((episode) => !Number.isInteger(episode) || episode < 1 || episode > 999))
		throw new HttpError('episodes must be a comma-separated list of positive episode numbers', 400);
	return [...new Set(episodes)];
}

export const GET = route(async ({ url }): Promise<SearchResponse> => {
	const p = url.searchParams;
	const imdb = normImdb(p.get('imdb'));
	const q = p.get('q')?.trim().slice(0, 200);
	const season = intParam(p.get('season'));
	const episodes = requestedEpisodes(p.get('episodes'));
	const tmdbId = intParam(p.get('tmdbId'));
	const refresh = p.get('refresh') === '1';
	const kind = (['movie', 'tv'].includes(p.get('kind') ?? '') ? p.get('kind') : 'all') as MediaType | 'all';
	if (!imdb && !q) throw new HttpError('imdb or q is required', 400);
	if (episodes.length && (!season || kind !== 'tv'))
		throw new HttpError('episodes can only be searched for a selected TV season', 400);

	let result: SearchResult;
	if (kind === 'tv' && season && episodes.length) {
		const results = await Promise.all(episodes.map((episode) =>
			imdb
				? ext.searchImdb(imdb, { season, episode, refresh, kind, sortBySize: true, maxResults: 50, excludePacks: true })
				: ext.searchName(q ?? '', kind, { season, episode, refresh, sortBySize: true, maxResults: 50, excludePacks: true })
		));
		result = combine(results);
	} else if (kind === 'tv' && season && tmdbId && (imdb || q)) {
		const details = await tmdb.details('tv', tmdbId);
		const airedEpisodes = airedEpisodesForSeason(details, season);
		const episodeSelection = { season, episodes: airedEpisodes, perEpisode: 3 };
		result = imdb
			? await ext.searchImdb(imdb, { season, refresh, kind, sortBySize: true, excludePacks: true, episodeSelection })
			: await ext.searchName(q ?? '', kind, { season, refresh, sortBySize: true, excludePacks: true, episodeSelection });
	} else if (imdb) {
		result = await ext.searchImdb(imdb, { season, refresh, kind, sortBySize: true, maxResults: 50, excludePacks: kind === 'tv' });
	} else if (q) {
		result = await ext.searchName(q, kind, { season, refresh, sortBySize: true, maxResults: 50, excludePacks: kind === 'tv' });
	} else throw new HttpError('imdb or q is required', 400);

	return {
		torrents: ext.toPublic(result.torrents),
		fetchedAt: result.fetchedAt,
		cached: result.cached,
		stale: result.stale,
		warning: result.warning,
		availability: null,
	};
});

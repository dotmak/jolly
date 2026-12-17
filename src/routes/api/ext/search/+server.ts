import type { MediaType, SearchResponse, SearchResult, TitleDetails } from '$lib/types';
import * as ext from '$lib/server/services/ext';
import * as tmdb from '$lib/server/services/tmdb';
import { HttpError, intParam, normImdb, route } from '$lib/server/core/http';

function airedEpisodeSelections(details: TitleDetails, requestedSeason?: number) {
	const today = new Date().toISOString().slice(0, 10);
	return details.seasons.flatMap((season) => {
		if (requestedSeason && season.number !== requestedSeason) return [];
		if (season.airDate && season.airDate > today) return [];

		let count = season.episodes;
		if (details.lastEpisode?.season === season.number)
			count = Math.min(count, details.lastEpisode.episode);
		else if (details.nextEpisode?.season === season.number)
			count = Math.min(count, details.nextEpisode.episode - 1);
		count = Math.max(0, count);

		return count ? [{ season: season.number, episodes: Array.from({ length: count }, (_, i) => i + 1) }] : [];
	});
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

export const GET = route(async ({ url }): Promise<SearchResponse> => {
	const p = url.searchParams;
	const imdb = normImdb(p.get('imdb'));
	const q = p.get('q')?.trim().slice(0, 200);
	const season = intParam(p.get('season'));
	const tmdbId = intParam(p.get('tmdbId'));
	const refresh = p.get('refresh') === '1';
	const kind = (['movie', 'tv'].includes(p.get('kind') ?? '') ? p.get('kind') : 'all') as MediaType | 'all';

	let result: SearchResult;
	if (kind === 'tv' && tmdbId && (imdb || q)) {
		const details = await tmdb.details('tv', tmdbId);
		const selections = airedEpisodeSelections(details, season);
		const results = await Promise.all(selections.map(({ season: seasonNumber, episodes }) => {
			const episodeSelection = { season: seasonNumber, episodes, perEpisode: 10 };
			return imdb
				? ext.searchImdb(imdb, { season: seasonNumber, refresh, kind, sortBySize: true, episodeSelection })
				: ext.searchName(q ?? '', kind, { season: seasonNumber, refresh, sortBySize: true, episodeSelection });
		}));
		result = combine(results);
	} else if (imdb) {
		result = await ext.searchImdb(imdb, { season, refresh, kind, sortBySize: true, maxResults: 50 });
	} else if (q) {
		result = await ext.searchName(q, kind, { refresh, sortBySize: true, maxResults: 50 });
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

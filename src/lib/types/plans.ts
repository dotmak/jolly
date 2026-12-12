import type { Resolution, TorrentInfo } from './torrents';

/** Download plans for series: every episode of an airing season, or the whole series at one quality. */

export interface EpisodeGroup {
	season: number;
	resolution: Resolution;
	/** best torrent per episode, ordered by episode */
	torrents: TorrentInfo[];
	/** episode numbers covered */
	episodes: number[];
}

export interface SeriesPart {
	season: number;
	/** last season this part covers (multi-season packs) */
	seasonEnd: number;
	kind: 'pack' | 'episodes';
	episodes: number[];
	/** episodes TMDB lists for the season (0 = unknown) */
	total: number;
	airing: boolean;
}

export interface SeriesPlan {
	/** one quality, or null for the "best available" mix */
	resolution: Resolution | null;
	torrents: TorrentInfo[];
	parts: (SeriesPart & { resolution: Resolution })[];
	/** seasons with nothing to download (at this quality) */
	missing: number[];
	/** seasons skipped because they're already downloaded */
	have: number[];
	/** airing seasons included in the plan */
	airing: number[];
}

/** What's already downloaded: complete seasons, and single episodes per season. */
export interface Have {
	seasons: Set<number>;
	episodes: Map<number, Set<number>>;
}

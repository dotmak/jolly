import type { EpisodeRef } from './media';
import type { Resolution } from './torrents';

/** Following: series that download new episodes automatically. */

/** A followed series: aired episodes are sent to qBittorrent automatically, once, in one quality. */
export interface FollowInfo {
	tmdbId: number;
	imdb: string | null;
	title: string;
	year: number | null;
	poster: string | null;
	resolution: Resolution;
	/** first episode that is downloaded automatically */
	from: { season: number; episode: number };
	location: { path: string; subfolder: string | null } | null;
	paused: boolean;
	createdAt: number;
	checkedAt: number | null;
	searchedAt: number | null;
	lastError: string | null;
	status: string;
	lastEpisode: EpisodeRef | null;
	nextEpisode: EpisodeRef | null;
	/** episodes (from the start point on) already sent to qBittorrent, newest first */
	sent: { season: number; episode: number; name: string; addedAt: number }[];
	/** aired episodes not found on FileList yet */
	missing: { season: number; episode: number }[];
}

export interface FollowRequest {
	tmdbId: number;
	resolution: Resolution;
	/** 'next' = only episodes that air from now on; 'season' = also the current season's episodes already out */
	from: 'next' | 'season';
	location?: { path: string; subfolder: string | null } | null;
}

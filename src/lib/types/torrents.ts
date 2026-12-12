import type { MediaItem } from './media';

/** Torrents and release names: parsed release info, search results, FileList availability and API budget. */

export type Resolution = '2160p' | '1080p' | '720p' | 'SD';

export interface ReleaseInfo {
	resolution: Resolution | null;
	source: string | null;
	codec: string | null;
	hdr: string | null;
	audio: string | null;
	streaming: string | null;
	group: string | null;
	season: number | null;
	seasonEnd: number | null;
	episode: number | null;
	episodeEnd: number | null;
	pack: boolean;
	ro: boolean;
}

export interface TorrentInfo {
	id: number;
	name: string;
	imdb: string | null;
	category: string;
	size: number;
	seeders: number;
	leechers: number;
	completed: number;
	files: number;
	freeleech: boolean;
	doubleup: boolean;
	internal: boolean;
	uploadedAt: number | null;
	description: string;
	release: ReleaseInfo;
	added: { hash: string | null; addedAt: number } | null;
	/** where the torrent comes from (default FileList) */
	source?: 'filelist' | 'nyaa';
	/** nyaa.si "trusted" uploader */
	trusted?: boolean;
}

/** Torrent as stored server-side. `downloadLink` may contain the FileList passkey and never leaves the server. */
export interface StoredTorrent extends Omit<TorrentInfo, 'added'> {
	downloadLink: string | null;
}

export interface SearchResult {
	torrents: StoredTorrent[];
	fetchedAt: number;
	cached: boolean;
	stale?: boolean;
	warning?: string;
}

export interface Availability {
	state: 'yes' | 'no' | 'unknown';
	count: number;
	best: Resolution | null;
	freeleech: boolean;
	checkedAt: number | null;
	source: 'search' | 'index' | null;
	reason?: string;
}

export interface RateStatus {
	limit: number;
	used: number;
	remaining: number;
	reserve: number;
	/** automatic availability checks stop once `used` reaches this */
	autoLimit: number;
	resetAt: number | null;
	blockedUntil: number | null;
	blockReason: string | null;
}

export interface SearchResponse {
	torrents: TorrentInfo[];
	fetchedAt: number;
	cached: boolean;
	stale?: boolean;
	warning?: string;
	availability: Availability | null;
	rate: RateStatus;
}

export interface LatestGroup {
	key: string;
	imdb: string | null;
	media: MediaItem | null;
	torrents: TorrentInfo[];
}

export interface LatestResponse {
	groups: LatestGroup[];
	fetchedAt: number;
	warning?: string;
	rate: RateStatus;
}

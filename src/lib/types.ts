export type MediaType = 'movie' | 'tv';
export type DiscoverType = MediaType | 'all';
export type SortKey = 'all' | 'popular' | 'airing' | 'new' | 'top' | 'trending';
export type Resolution = '2160p' | '1080p' | '720p' | 'SD';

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

export interface FolderEntry {
	name: string;
	/** path relative to LIBRARY_ROOT, "/"-separated ("" = root) */
	path: string;
}

export interface BrowseResult {
	path: string;
	/** absolute path as qBittorrent sees it, e.g. T:\\Media\\TV Series */
	display: string;
	crumbs: FolderEntry[];
	folders: FolderEntry[];
	/** existing sub-folder that already belongs to this title */
	match: FolderEntry | null;
	/** the current folder itself belongs to this title */
	here: boolean;
	/** suggested new folder name, e.g. "Dune (2021) [tmdbid-438631]" */
	newFolder: string | null;
}

export interface AppStatus {
	user: string | null;
	authDisabled: boolean;
	configured: { tmdb: boolean; filelist: boolean; qbit: boolean; jellyfin: boolean };
	rate: RateStatus | null;
	region: string;
	preferredResolution: Resolution;
	library: { mode: 'fs' | 'qbit' | null; root: string | null };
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

/** What this app has sent to qBittorrent for one title, per season (from the download history). */
export interface OwnedSeason {
	season: number;
	/** episodes TMDB lists for the season (0 = unknown) */
	total: number;
	/** episodes aired so far (= total for finished seasons) */
	aired: number;
	/** a season pack was sent, or every aired episode */
	full: boolean;
	/** single episodes present: sent by Jolly or found as files on disk */
	episodes: number[];
	/** of those, the ones found as files in the library folder (incl. downloads from before Jolly) */
	onDisk: number[];
	/** lowest download progress (0–1) among its torrents still in qBittorrent; null = none left there */
	progress: number | null;
}

export interface Owned {
	seasons: OwnedSeason[];
	/** movies: progress like above (null progress = sent, but no longer in qBittorrent); null = never sent */
	movie: { progress: number | null } | null;
}

export interface DownloadItem {
	hash: string;
	name: string;
	progress: number;
	state: string;
	dlspeed: number;
	upspeed: number;
	eta: number;
	size: number;
	savePath: string;
	category: string;
	tags: string[];
	addedOn: number;
	completionOn: number | null;
	seeds: number;
	leechs: number;
	ratio: number;
}

export interface AddResult {
	hash: string | null;
	savePath: string | null;
	name: string;
	duplicate?: boolean;
}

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

/** Settings changed in the app (stored in the database), as opposed to .env configuration. */
export interface AppSettings {
	nyaa: {
		enabled: boolean;
		/** nyaa.si category: 1_2 English-translated anime, 1_4 raw, 1_3 non-English, 1_0 all anime */
		category: '1_2' | '1_3' | '1_4' | '1_0';
		/** 0 = no filter, 1 = no remakes, 2 = trusted only */
		filter: 0 | 1 | 2;
		/** search automatically when opening a Japanese animated title */
		autoSearch: boolean;
	};
}

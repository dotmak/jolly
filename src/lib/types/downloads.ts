/** qBittorrent and the library: downloads, what you already have, the folder picker. */
import type { MediaType } from './media';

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
	/** title it was sent for, when Jolly sent it (lets the UI suggest folders) */
	tmdbId?: number | null;
	mediaType?: MediaType | null;
}

export interface AddResult {
	hash: string | null;
	savePath: string | null;
	name: string;
	duplicate?: boolean;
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
	/** its torrents still in qBittorrent, with their current folder (for “Move”) */
	torrents: { hash: string; name: string; savePath: string }[];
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

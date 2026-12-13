import type { AddResult, MediaType, TorrentInfo } from '$lib/types';

export interface SaveRequest {
	/** one torrent, or a batch (e.g. every episode of an airing season) saved to the same folder */
	torrents: TorrentInfo[];
	mediaType: MediaType;
	tmdbId: number | null;
	/** only choose a folder (auto-downloads of a followed series, or moving torrents); nothing is sent */
	pickOnly?: { title: string; move?: { count: number } };
}

/** Results per torrent id; torrents that failed are missing. */
export type SaveOutcome = Map<number, AddResult>;

export interface PickedFolder {
	path: string;
	subfolder: string | null;
	display: string;
}

/** Folder used by the most recent successful send from the dialog (so a batch can also follow the series there). */
export const lastSent: { folder: { path: string; subfolder: string | null } | null } = { folder: null };

/** Single, app-wide "Download to…" dialog. `requestSave` resolves with the results, or null if cancelled. */
export const saveDialog = $state<{ req: SaveRequest | null }>({ req: null });

let resolver: ((r: SaveOutcome | PickedFolder | null) => void) | null = null;

function open(req: SaveRequest) {
	resolver?.(null);
	saveDialog.req = req;
	return new Promise<SaveOutcome | PickedFolder | null>((resolve) => (resolver = resolve));
}

export function requestSave(req: Omit<SaveRequest, 'pickOnly'>): Promise<SaveOutcome | null> {
	return open(req) as Promise<SaveOutcome | null>;
}

/** Ask for a folder without downloading anything. */
export function requestFolder(opts: {
	mediaType: MediaType;
	tmdbId: number | null;
	title: string;
	/** picking a destination for torrents already in qBittorrent */
	move?: { count: number };
}): Promise<PickedFolder | null> {
	return open({
		torrents: [],
		mediaType: opts.mediaType,
		tmdbId: opts.tmdbId,
		pickOnly: { title: opts.title, move: opts.move }
	}) as Promise<PickedFolder | null>;
}

export function finishSave(result: SaveOutcome | PickedFolder | null) {
	saveDialog.req = null;
	const r = resolver;
	resolver = null;
	r?.(result);
}

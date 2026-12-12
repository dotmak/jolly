import type { AddResult, MediaType, TorrentInfo } from '$lib/types';

export interface SaveRequest {
	torrent: TorrentInfo;
	mediaType: MediaType;
	tmdbId: number | null;
}

/** Single, app-wide "Download to…" dialog. `requestSave` resolves with the result or null if cancelled. */
export const saveDialog = $state<{ req: SaveRequest | null }>({ req: null });

let resolver: ((r: AddResult | null) => void) | null = null;

export function requestSave(req: SaveRequest): Promise<AddResult | null> {
	resolver?.(null);
	saveDialog.req = req;
	return new Promise((resolve) => (resolver = resolve));
}

export function finishSave(result: AddResult | null) {
	saveDialog.req = null;
	const r = resolver;
	resolver = null;
	r?.(result);
}

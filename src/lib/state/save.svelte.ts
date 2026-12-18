import type { AddResult, MediaType, TorrentInfo } from '$lib/types';

export interface SaveRequest {
	torrents: TorrentInfo[];
	mediaType: MediaType;
	tmdbId: number | null;
}

export type SaveOutcome = Map<number, AddResult>;

/** Single, app-wide "Download to…" dialog. `requestSave` resolves with the results, or null if cancelled. */
export const saveDialog = $state<{ req: SaveRequest | null }>({ req: null });

let resolver: ((result: SaveOutcome | null) => void) | null = null;

function open(request: SaveRequest): Promise<SaveOutcome | null> {
	resolver?.(null);
	saveDialog.req = request;
	return new Promise((resolve) => (resolver = resolve));
}

export function requestSave(request: SaveRequest): Promise<SaveOutcome | null> {
	return open(request);
}

export function finishSave(result: SaveOutcome | null): void {
	saveDialog.req = null;
	const resolve = resolver;
	resolver = null;
	resolve?.(result);
}

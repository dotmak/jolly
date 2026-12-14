import type { MediaItem, SearchResponse } from '$lib/types';

/** Search page state lives in a module so it survives switching tabs. */
export const search = $state<{
	q: string;
	ran: string;
	items: MediaItem[];
	page: number;
	totalPages: number;
	ext: SearchResponse | null;
	extQuery: string;
}>({ q: '', ran: '', items: [], page: 0, totalPages: 0, ext: null, extQuery: '' });

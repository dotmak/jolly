import { pushState, replaceState } from '$app/navigation';
import { page } from '$app/state';
import type { MediaType } from './types';

/** Open the title drawer using shallow routing, so the browser back button closes it. */
export function openTitle(type: MediaType, id: number) {
	const state = { title: { type, id } };
	if (page.state.title) replaceState('', state);
	else pushState('', state);
}

export function closeTitle() {
	if (page.state.title) history.back();
}

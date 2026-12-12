import { browser } from '$app/environment';
import type { MediaType, SortKey } from '$lib/types';

export interface Prefs {
	type: MediaType;
	sort: Record<MediaType, SortKey>;
	genre: Record<MediaType, number | null>;
	/** null = use the server's DEFAULT_PROVIDERS, [] = all platforms */
	providers: number[] | null;
	onlyAvailable: boolean;
	autoCheck: boolean;
	latestKind: MediaType;
}

const KEY = 'media-discovery:prefs:v1';

const defaults: Prefs = {
	type: 'tv',
	sort: { tv: 'popular', movie: 'popular' },
	genre: { tv: null, movie: null },
	providers: null,
	onlyAvailable: false,
	autoCheck: true,
	latestKind: 'tv'
};

function load(): Prefs {
	if (!browser) return structuredClone(defaults);
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		return { ...structuredClone(defaults), ...saved };
	} catch {
		return structuredClone(defaults);
	}
}

export const prefs = $state<Prefs>(load());

if (browser) {
	$effect.root(() => {
		$effect(() => {
			localStorage.setItem(KEY, JSON.stringify(prefs));
		});
	});
}

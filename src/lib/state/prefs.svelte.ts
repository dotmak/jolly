import { browser } from '$app/environment';
import type { DiscoverType, MediaType, SortKey } from '$lib/types';

export interface Prefs {
	type: DiscoverType;
	sort: Record<DiscoverType, SortKey>;
	genre: Record<DiscoverType, number | null>;
	/** minimum rating on Discover (IMDb, TMDB as fallback); 0 = any */
	minRating: number;
	/** null = use the server's DEFAULT_PROVIDERS, [] = all platforms */
	providers: number[] | null;
	onlyAvailable: boolean;
	autoCheck: boolean;
	latestKind: MediaType;
	/** bumped when a default changes and saved values should be reset once */
	rev: number;
}

/**
 * rev 2: "Only on FileList" and "Auto-check FileList" default to off – show everything and
 * search FileList when a title is opened. Devices that saved them as on get reset once.
 */
const REV = 2;

const KEY = 'media-discovery:prefs:v1';

const defaults: Prefs = {
	type: 'tv',
	sort: { tv: 'popular', movie: 'popular', all: 'popular' },
	genre: { tv: null, movie: null, all: null },
	minRating: 0,
	providers: null,
	onlyAvailable: false,
	autoCheck: false,
	latestKind: 'tv',
	rev: REV
};

function load(): Prefs {
	if (!browser) return structuredClone(defaults);
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		const d = structuredClone(defaults);
		if ((saved.rev ?? 1) < 2) {
			delete saved.onlyAvailable;
			delete saved.autoCheck;
		}
		// nested records: keep defaults for keys added since the prefs were saved
		return {
			...d,
			...saved,
			sort: { ...d.sort, ...saved.sort },
			genre: { ...d.genre, ...saved.genre },
			rev: REV
		};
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

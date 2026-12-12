import { env } from '$env/dynamic/private';
import type { Resolution } from '$lib/types';

const str = (key: string, fallback = '') => (env[key] ?? '').trim() || fallback;
const int = (key: string, fallback: number) => {
	const v = Number.parseInt(str(key), 10);
	return Number.isFinite(v) ? v : fallback;
};
const bool = (key: string, fallback: boolean) => {
	const v = str(key).toLowerCase();
	return v ? ['1', 'true', 'yes', 'on'].includes(v) : fallback;
};
const list = (key: string, fallback: string) =>
	str(key, fallback)
		.split(',')
		.map((x) => x.trim())
		.filter(Boolean);
const ints = (key: string, fallback: string) =>
	list(key, fallback)
		.map(Number)
		.filter((n) => Number.isInteger(n) && n > 0);
const url = (key: string, fallback = '') => str(key, fallback).replace(/\/+$/, '');

function build() {
	const resolution = str('PREFERRED_RESOLUTION', '1080p') as Resolution;
	return {
		dataDir: str('DATA_DIR', './data'),
		auth: {
			username: str('APP_USERNAME', 'admin'),
			password: str('APP_PASSWORD'),
			disabled: bool('AUTH_DISABLED', false),
			sessionSecret: str('SESSION_SECRET'),
			sessionDays: int('SESSION_DAYS', 30),
			/** auto | true | false */
			cookieSecure: str('COOKIE_SECURE', 'auto').toLowerCase(),
			origin: str('ORIGIN')
		},
		tmdb: {
			apiKey: str('TMDB_API_KEY'),
			region: str('TMDB_REGION', 'RO').toUpperCase(),
			language: str('TMDB_LANGUAGE', 'en-US'),
			baseUrl: url('TMDB_BASE_URL', 'https://api.themoviedb.org/3'),
			imageBaseUrl: url('TMDB_IMAGE_BASE_URL', 'https://image.tmdb.org/t/p'),
			defaultProviders: list(
				'DEFAULT_PROVIDERS',
				'Netflix,Amazon Prime Video,Apple TV,Apple TV Plus,Apple TV+,Disney Plus,Hulu,HBO Max,Max,Crunchyroll'
			)
		},
		filelist: {
			baseUrl: url('FILELIST_BASE_URL', 'https://filelist.io'),
			username: str('FILELIST_USERNAME'),
			passkey: str('FILELIST_PASSKEY'),
			hourlyLimit: int('FILELIST_HOURLY_LIMIT', 150),
			reserve: int('FILELIST_RESERVE', 25),
			/** max calls per hour automatic availability checks may use (manual searches still get the rest) */
			autoLimit: int('FILELIST_AUTO_LIMIT', 50),
			/** how long an availability result is trusted before automatic checks search it again */
			availabilityHours: int('FILELIST_AVAILABILITY_HOURS', 72),
			cacheHours: int('FILELIST_CACHE_HOURS', 12),
			pollMinutes: int('FILELIST_POLL_MINUTES', 30),
			movieCategories: ints('FILELIST_MOVIE_CATEGORIES', '1,2,3,4,6,19,20,26'),
			tvCategories: ints('FILELIST_TV_CATEGORIES', '21,23,24,27')
		},
		qbit: {
			url: url('QBIT_URL'),
			username: str('QBIT_USERNAME'),
			password: str('QBIT_PASSWORD'),
			categoryMovies: str('QBIT_CATEGORY_MOVIES', 'movies'),
			categoryTv: str('QBIT_CATEGORY_TV', 'tv'),
			savePathMovies: str('QBIT_SAVE_PATH_MOVIES'),
			savePathTv: str('QBIT_SAVE_PATH_TV'),
			incompletePath: str('QBIT_INCOMPLETE_PATH'),
			tag: str('QBIT_TAG', 'media-discovery'),
			organize: bool('QBIT_ORGANIZE_FOLDERS', true),
			startPaused: bool('QBIT_START_PAUSED', false)
		},
		library: {
			/** folder download locations are picked from, as qBittorrent sees it (e.g. T:\\) */
			root: str('LIBRARY_ROOT'),
			/** where this app can read that folder; empty = list folders via qBittorrent 5+ */
			mount: str('LIBRARY_MOUNT')
		},
		jellyfin: {
			url: url('JELLYFIN_URL'),
			apiKey: str('JELLYFIN_API_KEY'),
			refreshOnComplete: bool('JELLYFIN_REFRESH_ON_COMPLETE', true)
		},
		preferredResolution: (['2160p', '1080p', '720p', 'SD'].includes(resolution)
			? resolution
			: '1080p') as Resolution
	};
}

export type Config = ReturnType<typeof build>;

let cached: Config | null = null;

/** Lazily read configuration so nothing touches env during `vite build`. */
export function cfg(): Config {
	return (cached ??= build());
}

export function configured() {
	const c = cfg();
	return {
		tmdb: !!c.tmdb.apiKey,
		filelist: !!(c.filelist.username && c.filelist.passkey),
		qbit: !!c.qbit.url,
		jellyfin: !!(c.jellyfin.url && c.jellyfin.apiKey)
	};
}

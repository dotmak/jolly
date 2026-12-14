import type { Resolution } from './torrents';

/** The app itself: status shown in the header, and the Settings page. */

export interface AppStatus {
	user: string | null;
	authDisabled: boolean;
	configured: { tmdb: boolean; ext: boolean; qbit: boolean; jellyfin: boolean };
	region: string;
	preferredResolution: Resolution;
	library: { mode: 'fs' | 'qbit' | null; root: string | null };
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

declare global {
	namespace App {
		interface Locals {
			user: string | null;
		}
		interface PageState {
			title?: { type: 'movie' | 'tv'; id: number };
		}
	}
}

export {};

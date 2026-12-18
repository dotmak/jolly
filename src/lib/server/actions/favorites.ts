import type { Favorite, FavoriteRequest } from '$lib/types';
import { db } from '$lib/server/core/db';
import { markInLibrary } from '$lib/server/services/jellyfin';
import * as tmdb from '$lib/server/services/tmdb';

interface Row {
	media_type: Favorite['type'];
	tmdb_id: number;
	title: string;
	year: number | null;
	poster: string | null;
	saved_at: number;
}

function map(row: Row): Favorite {
	return {
		type: row.media_type,
		tmdbId: Number(row.tmdb_id),
		title: row.title,
		year: row.year === null ? null : Number(row.year),
		poster: row.poster,
		savedAt: Number(row.saved_at),
	};
}

export async function list(): Promise<Favorite[]> {
	const rows = db()
		.prepare('SELECT * FROM favorites ORDER BY saved_at DESC, title COLLATE NOCASE')
		.all() as unknown as Row[];
	const items = rows.map(map);
	const libraryItems = items.map((item) => ({
		id: item.tmdbId,
		type: item.type,
		title: item.title,
		year: item.year,
		imdb: null as string | null,
		inLibrary: false
	}));
	await markInLibrary(libraryItems);
	return items.map((item, index) => ({ ...item, inLibrary: libraryItems[index].inLibrary }));
}

export async function add(request: FavoriteRequest): Promise<Favorite> {
	const title = await tmdb.details(request.type, request.tmdbId);
	await markInLibrary([title]);
	const savedAt = Date.now();
	db()
		.prepare(
			`INSERT OR IGNORE INTO favorites (media_type, tmdb_id, title, year, poster, saved_at)
			 VALUES (?, ?, ?, ?, ?, ?)`
		)
		.run(title.type, title.id, title.title, title.year, title.poster, savedAt);
	const row = db()
		.prepare('SELECT * FROM favorites WHERE media_type = ? AND tmdb_id = ?')
		.get(title.type, title.id) as unknown as Row;
	return { ...map(row), inLibrary: title.inLibrary };
}

export function remove(request: FavoriteRequest): void {
	db()
		.prepare('DELETE FROM favorites WHERE media_type = ? AND tmdb_id = ?')
		.run(request.type, request.tmdbId);
}

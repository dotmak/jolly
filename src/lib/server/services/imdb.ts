import { gunzipSync } from 'node:zlib';
import type { MediaItem } from '$lib/types';
import { db, kvGet, kvSet } from '$lib/server/core/db';
import { errMsg } from '$lib/server/core/http';

/**
 * IMDb ratings from the official IMDb datasets (https://datasets.imdbws.com/).
 * title.ratings.tsv.gz (~7 MB) is downloaded once a day and stored in SQLite, so every
 * lookup is local and free. Used for movie ratings (series keep their TMDB rating).
 */
const URL_RATINGS = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const UPDATED_KEY = 'imdb:ratings:updated';
const DAY = 86400_000;
const CHUNK = 50_000;

let running: Promise<void> | null = null;

export function ratingsUpdatedAt(): number | null {
	return kvGet<number>(UPDATED_KEY) ?? null;
}

/** Download the dataset if it is missing or older than a day. */
export function refreshRatings(force = false): Promise<void> {
	if (running) return running;
	const last = ratingsUpdatedAt();
	if (!force && last && Date.now() - last < DAY) return Promise.resolve();
	running = download().finally(() => (running = null));
	return running;
}

async function download(): Promise<void> {
	const t0 = Date.now();
	const res = await fetch(URL_RATINGS, { signal: AbortSignal.timeout(120_000) });
	if (!res.ok) throw new Error(`IMDb dataset download failed (${res.status})`);
	const text = gunzipSync(Buffer.from(await res.arrayBuffer())).toString('utf8');
	const lines = text.split('\n');

	const d = db();
	d.exec('DROP TABLE IF EXISTS imdb_ratings_new; CREATE TABLE imdb_ratings_new (tconst TEXT PRIMARY KEY, rating REAL NOT NULL, votes INTEGER NOT NULL) WITHOUT ROWID');
	const ins = d.prepare('INSERT OR REPLACE INTO imdb_ratings_new (tconst, rating, votes) VALUES (?, ?, ?)');
	let n = 0;
	// Insert in chunks and yield between them so the server keeps answering requests.
	for (let i = 1; i < lines.length; i += CHUNK) {
		d.exec('BEGIN');
		try {
			for (const line of lines.slice(i, i + CHUNK)) {
				const [id, r, v] = line.split('\t');
				if (!id || !r) continue;
				const rating = Number(r);
				const votes = Number.parseInt(v, 10);
				if (!Number.isFinite(rating)) continue;
				ins.run(id, rating, Number.isFinite(votes) ? votes : 0);
				n++;
			}
			d.exec('COMMIT');
		} catch (e) {
			d.exec('ROLLBACK');
			throw e;
		}
		await new Promise((r) => setImmediate(r));
	}
	if (n < 1000) throw new Error(`IMDb dataset looks empty (${n} rows)`);
	d.exec('BEGIN');
	d.exec('DROP TABLE IF EXISTS imdb_ratings; ALTER TABLE imdb_ratings_new RENAME TO imdb_ratings');
	d.exec('COMMIT');
	stmt = null;
	kvSet(UPDATED_KEY, Date.now());
	console.log(`[imdb] loaded ${n.toLocaleString()} ratings in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

let stmt: ReturnType<ReturnType<typeof db>['prepare']> | null = null;

export function imdbRating(tconst: string | null | undefined): { rating: number; votes: number } | null {
	if (!tconst) return null;
	try {
		stmt ??= db().prepare('SELECT rating, votes FROM imdb_ratings WHERE tconst = ?');
		const row = stmt.get(tconst) as { rating: number; votes: number } | undefined;
		return row ? { rating: row.rating, votes: row.votes } : null;
	} catch {
		// table not created yet (first download still running)
		stmt = null;
		return null;
	}
}

/** Replace the TMDB rating of movies and series with their IMDb rating (in place). */
export function applyImdbRatings<T extends MediaItem>(items: T[]): T[] {
	for (const it of items) {
		const r = imdbRating(it.imdb);
		// Titles only ever show the IMDb rating – never fall back to TMDB's score.
		it.rating = r?.rating ?? 0;
		it.votes = r?.votes ?? 0;
		it.ratingSource = 'imdb';
	}
	return items;
}

/** Wait for the first dataset download (only blocks before ratings were ever loaded). */
export async function ensureRatings(): Promise<void> {
	if (ratingsUpdatedAt()) return;
	await refreshRatings().catch((e) => console.warn(`[imdb] ratings download failed: ${errMsg(e)}`));
}

export function startRatingsJob(): void {
	const run = () => refreshRatings().catch((e) => console.warn(`[imdb] ratings update failed: ${errMsg(e)}`));
	setTimeout(run, 5_000).unref();
	setInterval(run, 6 * 3600_000).unref();
}

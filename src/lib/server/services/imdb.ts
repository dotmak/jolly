import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import type { MediaItem } from '$lib/types';
import { db, kvGet, kvSet } from '$lib/server/core/db';

/**
 * IMDb ratings, from IMDb's own free daily dataset (title.ratings.tsv.gz, ~7 MB,
 * https://developer.imdb.com/non-commercial-datasets/). Downloaded at most once a day into
 * SQLite, so looking a rating up is a local query: no API key, no rate limit.
 */

const URL_RATINGS = 'https://datasets.imdbws.com/title.ratings.tsv.gz';
const REFRESH_MS = 20 * 3600_000;
/** Ratings with fewer votes than this aren't kept: too noisy to show, and it halves the table. */
const MIN_STORED_VOTES = 5;

const KEY_AT = 'imdb:ratings:at';
const KEY_ETAG = 'imdb:ratings:etag';

function ensureTable(): void {
	db().exec(
		'CREATE TABLE IF NOT EXISTS imdb_ratings (imdb TEXT PRIMARY KEY, rating REAL NOT NULL, votes INTEGER NOT NULL) WITHOUT ROWID'
	);
}

let running: Promise<number> | null = null;

/** Download the dataset if the copy we have is older than ~a day. Resolves with rows stored (0 = unchanged). */
export function refreshRatings(opts: { force?: boolean } = {}): Promise<number> {
	running ??= doRefresh(opts.force ?? false).finally(() => (running = null));
	return running;
}

async function doRefresh(force: boolean): Promise<number> {
	ensureTable();
	const at = kvGet<number>(KEY_AT);
	if (!force && at && Date.now() - at < REFRESH_MS) return 0;

	const etag = kvGet<string>(KEY_ETAG);
	const res = await fetch(URL_RATINGS, {
		headers: { 'user-agent': 'Jolly/1.0', ...(etag && !force ? { 'if-none-match': etag } : {}) },
		signal: AbortSignal.timeout(120_000)
	});
	if (res.status === 304) {
		kvSet(KEY_AT, Date.now());
		return 0;
	}
	if (!res.ok || !res.body) throw new Error(`IMDb ratings download failed: HTTP ${res.status}`);

	const lines = createInterface({
		input: Readable.fromWeb(res.body as import('node:stream/web').ReadableStream).pipe(createGunzip()),
		crlfDelay: Infinity
	});

	const d = db();
	const insert = d.prepare('INSERT OR REPLACE INTO imdb_ratings (imdb, rating, votes) VALUES (?, ?, ?)');
	let count = 0;
	let header = true;
	d.exec('BEGIN');
	try {
		d.exec('DELETE FROM imdb_ratings');
		for await (const line of lines) {
			if (header) {
				header = false;
				continue;
			}
			const [id, rating, votes] = line.split('\t');
			const v = Number(votes);
			const r = Number(rating);
			if (!id?.startsWith('tt') || !(v >= MIN_STORED_VOTES) || !(r > 0)) continue;
			insert.run(id, r, v);
			count++;
		}
		if (count < 10_000) throw new Error(`IMDb ratings file looks incomplete (${count} rows)`);
		d.exec('COMMIT');
	} catch (e) {
		d.exec('ROLLBACK');
		throw e;
	}
	kvSet(KEY_AT, Date.now());
	const newTag = res.headers.get('etag');
	if (newTag) kvSet(KEY_ETAG, newTag);
	return count;
}

/** IMDb rating + votes for each id we know. */
export function ratingsFor(ids: (string | null | undefined)[]): Map<string, { rating: number; votes: number }> {
	const out = new Map<string, { rating: number; votes: number }>();
	const want = [...new Set(ids.filter((x): x is string => !!x))];
	if (!want.length) return out;
	ensureTable();
	const get = db().prepare('SELECT rating, votes FROM imdb_ratings WHERE imdb = ?');
	for (const id of want) {
		const r = get.get(id) as { rating: number; votes: number } | undefined;
		if (r) out.set(id, { rating: r.rating, votes: r.votes });
	}
	return out;
}

/** Fill in imdbRating / imdbVotes on titles that have an IMDb id. Returns the same array. */
export function withImdbRatings<T extends Pick<MediaItem, 'imdb' | 'imdbRating' | 'imdbVotes'>>(items: T[]): T[] {
	const map = ratingsFor(items.map((i) => i.imdb));
	for (const it of items) {
		const r = it.imdb ? map.get(it.imdb) : undefined;
		it.imdbRating = r?.rating ?? null;
		it.imdbVotes = r?.votes ?? null;
	}
	return items;
}

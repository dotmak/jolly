import type { DiscoverType, MediaItem, Paged } from '$lib/types';
import { db } from '$lib/server/core/db';
import { mapLimit } from '$lib/server/core/http';
import { withImdbRatings } from '$lib/server/services/imdb';
import { meetsRating } from '$lib/ratings';
import * as tmdb from '$lib/server/services/tmdb';

/**
 * "All" on the Discover page: every title this app has seen on FileList – from the free
 * "latest torrents" poll and from earlier searches – matched to TMDB (poster, rating,
 * genres, streaming platforms). It never calls the FileList API; it simply grows as the
 * poll and normal use discover more titles. New IMDb ids are matched in small batches so
 * TMDB isn't hammered and the page stays fast.
 */

const DAY = 24 * 3600_000;
const PAGE_SIZE = 40;
/** IMDb ids matched per request / background run. */
const BATCH = 40;

interface Entry {
	item: MediaItem;
	genres: number[];
	providers: number[];
}

/** IMDb ids known to be on FileList that aren't in the catalog yet (or failed long enough ago to retry). */
function pendingIds(): string[] {
	const d = db();
	const known = d
		.prepare(
			`SELECT imdb FROM fl_torrents WHERE imdb IS NOT NULL
			 UNION
			 SELECT substr(key, 6) FROM fl_search WHERE key GLOB 'imdb:tt*' AND key NOT GLOB 'imdb:tt*:s*' AND results != '[]'`
		)
		.all() as { imdb: string }[];
	const done = new Map(
		(d.prepare('SELECT imdb, data, resolved_at FROM catalog').all() as {
			imdb: string;
			data: string | null;
			resolved_at: number;
		}[]).map((r) => [r.imdb, r])
	);
	const retryBefore = Date.now() - 7 * DAY;
	return known
		.map((r) => r.imdb)
		.filter((id) => {
			const c = done.get(id);
			return !c || (c.data === null && c.resolved_at < retryBefore);
		});
}

let running: Promise<number> | null = null;

/** Match up to `max` new FileList titles to TMDB. Returns how many are still waiting. */
export function grow(max = BATCH): Promise<number> {
	if (running) return running;
	running = (async () => {
		const pending = pendingIds();
		const now = Date.now();
		const save = db().prepare(
			`INSERT INTO catalog (imdb, data, first_seen, resolved_at) VALUES (?, ?, ?, ?)
			 ON CONFLICT(imdb) DO UPDATE SET data = excluded.data, resolved_at = excluded.resolved_at`
		);
		await mapLimit(pending.slice(0, max), 4, async (imdb) => {
			let entry: Entry | null = null;
			try {
				const r = await tmdb.findRichByImdb(imdb);
				if (r) {
					const providers = await tmdb.watchProviderIds(r.item.type, r.item.id).catch(() => []);
					entry = { item: r.item, genres: r.genres, providers };
				}
			} catch {
				return; // TMDB hiccup – try again next time
			}
			save.run(imdb, entry ? JSON.stringify(entry) : null, now, now);
		});
		return Math.max(0, pending.length - max);
	})().finally(() => (running = null));
	return running;
}

export async function query(opts: {
	type: DiscoverType;
	providers: number[];
	genre?: number;
	minRating?: number;
	page: number;
}): Promise<Paged<MediaItem> & { pending: number }> {
	// Add a few new titles on each visit, so the list fills in gradually without a long wait.
	const pending = await grow(BATCH);

	const rows = db()
		.prepare('SELECT data FROM catalog WHERE data IS NOT NULL')
		.all() as { data: string }[];
	const providers = new Set(opts.providers);
	const seen = new Set<string>();
	let list: MediaItem[] = [];
	for (const r of rows) {
		const e = JSON.parse(r.data) as Entry;
		const it = e.item;
		const k = `${it.type}:${it.id}`;
		if (seen.has(k)) continue; // several IMDb ids can map to one show
		if (opts.type !== 'all' && it.type !== opts.type) continue;
		if (providers.size && !e.providers.some((p) => providers.has(p))) continue;
		if (opts.genre && !e.genres.includes(opts.genre)) continue;
		seen.add(k);
		list.push(it);
	}
	withImdbRatings(list);
	if (opts.minRating) list = list.filter((it) => meetsRating(it, opts.minRating!));
	list.sort((a, b) => (b.popularity ?? 0) - (a.popularity ?? 0));

	const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
	const page = Math.min(Math.max(1, opts.page), totalPages);
	const results = list.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
	return { page, totalPages, totalResults: list.length, results, pending };
}

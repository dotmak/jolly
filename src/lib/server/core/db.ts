import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { cfg } from '$lib/server/core/config';

let instance: DatabaseSync | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS kv (
	key TEXT PRIMARY KEY,
	value TEXT NOT NULL,
	expires_at INTEGER
);

-- cached search results (key = imdb:tt123 / imdb:tt123:s2 / name:tv:foo)
CREATE TABLE IF NOT EXISTS ext_search (
	key TEXT PRIMARY KEY,
	results TEXT NOT NULL,
	fetched_at INTEGER NOT NULL
);

-- every torrent found through EXT.to or nyaa.si, including its private server-side link
CREATE TABLE IF NOT EXISTS ext_torrents (
	id INTEGER PRIMARY KEY,
	imdb TEXT,
	data TEXT NOT NULL,
	seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ext_torrents_imdb ON ext_torrents(imdb);

-- torrents sent to qBittorrent from this app
CREATE TABLE IF NOT EXISTS downloads (
	torrent_id INTEGER PRIMARY KEY,
	hash TEXT,
	name TEXT NOT NULL,
	imdb TEXT,
	tmdb_id INTEGER,
	media_type TEXT,
	save_path TEXT,
	added_at INTEGER NOT NULL,
	notified INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS downloads_hash ON downloads(hash);

-- titles the user has saved for quick access
CREATE TABLE IF NOT EXISTS favorites (
	media_type TEXT NOT NULL CHECK (media_type IN ('movie', 'tv')),
	tmdb_id INTEGER NOT NULL,
	title TEXT NOT NULL,
	year INTEGER,
	poster TEXT,
	saved_at INTEGER NOT NULL,
	PRIMARY KEY (media_type, tmdb_id)
);
CREATE INDEX IF NOT EXISTS favorites_saved_at ON favorites(saved_at DESC);
-- "All" on Discover: every title seen on EXT.to, matched to TMDB once (no EXT.to calls)
CREATE TABLE IF NOT EXISTS catalog (
	imdb TEXT PRIMARY KEY,
	data TEXT,
	first_seen INTEGER NOT NULL,
	resolved_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS downloads_tmdb ON downloads(tmdb_id);
CREATE INDEX IF NOT EXISTS downloads_imdb ON downloads(imdb);
`;

export function db(): DatabaseSync {
	if (instance) return instance;
	const dir = resolve(cfg().dataDir);
	mkdirSync(dir, { recursive: true });
	const d = new DatabaseSync(join(dir, 'media-discovery.db'));
	d.exec(SCHEMA);
	migrate(d);
	instance = d;
	return d;
}

/** Columns added after the first release (CREATE TABLE IF NOT EXISTS won't add them). */
function migrate(d: DatabaseSync): void {
	const has = (table: string, col: string) =>
		(d.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).some((c) => c.name === col);
	const hasTable = (table: string) =>
		!!d.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
	// set when the torrent was removed from qBittorrent together with its files
	if (!has('downloads', 'files_deleted_at')) d.exec('ALTER TABLE downloads ADD COLUMN files_deleted_at INTEGER');
	// Drop the superseded provider's cache tables and refresh the EXT.to catalog once.
	const switched = d.prepare('SELECT 1 FROM kv WHERE key = ?').get('migration:ext-clean-v2');
	if (!switched) {
		d.exec("DELETE FROM ext_search; DELETE FROM ext_torrents; DELETE FROM catalog; DELETE FROM kv WHERE key LIKE 'fl:%'");
		d.prepare('INSERT INTO kv (key, value, expires_at) VALUES (?, ?, NULL)').run('migration:ext-clean-v2', 'true');
	}
	const completeSearch = d.prepare('SELECT 1 FROM kv WHERE key = ?').get('migration:ext-full-results-v1');
	if (!completeSearch) {
		d.exec('DELETE FROM ext_search');
		d.prepare('INSERT INTO kv (key, value, expires_at) VALUES (?, ?, NULL)').run('migration:ext-full-results-v1', 'true');
	}
	if (hasTable('follows')) {
		d.exec('BEGIN');
		try {
			d.exec(`
				INSERT OR IGNORE INTO favorites (media_type, tmdb_id, title, year, poster, saved_at)
				SELECT 'tv', tmdb_id, title, year, poster, created_at FROM follows;
				DROP TABLE follows;
			`);
			d.exec('COMMIT');
		} catch (e) {
			d.exec('ROLLBACK');
			throw e;
		}
	}
	d.exec('DROP TABLE IF EXISTS fl_calls; DROP TABLE IF EXISTS fl_search; DROP TABLE IF EXISTS fl_torrents');
}

export function kvGet<T>(key: string): T | undefined {
	const row = db().prepare('SELECT value, expires_at FROM kv WHERE key = ?').get(key) as
		| { value: string; expires_at: number | null }
		| undefined;
	if (!row) return undefined;
	if (row.expires_at !== null && row.expires_at < Date.now()) return undefined;
	return JSON.parse(row.value) as T;
}

export function kvSet(key: string, value: unknown, ttlMs?: number): void {
	db()
		.prepare(
			`INSERT INTO kv (key, value, expires_at) VALUES (?, ?, ?)
			 ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at`
		)
		.run(key, JSON.stringify(value ?? null), ttlMs ? Date.now() + ttlMs : null);
}

export function kvDelete(key: string): void {
	db().prepare('DELETE FROM kv WHERE key = ?').run(key);
}

const inflight = new Map<string, Promise<unknown>>();

/** Read-through cache backed by SQLite, with de-duplication of concurrent loads. */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
	const hit = kvGet<T>(key);
	if (hit !== undefined) return hit;
	const pending = inflight.get(key);
	if (pending) return pending as Promise<T>;
	const p = load()
		.then((value) => {
			kvSet(key, value, ttlMs);
			return value;
		})
		.finally(() => inflight.delete(key));
	inflight.set(key, p);
	return p;
}

export function cleanup(): void {
	const now = Date.now();
	const d = db();
	d.prepare('DELETE FROM kv WHERE expires_at IS NOT NULL AND expires_at < ?').run(now);
	d.prepare('DELETE FROM ext_torrents WHERE seen_at < ?').run(now - 60 * 86400_000);
	d.prepare('DELETE FROM ext_search WHERE fetched_at < ?').run(now - 14 * 86400_000);
}

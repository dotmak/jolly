import { parseRelease } from '$lib/release';
import { cached, db } from '$lib/server/core/db';
import type { StoredTorrent } from '$lib/server/services/filelist';
import { HttpError, errMsg, sleep } from '$lib/server/core/http';
import { getSettings } from '$lib/server/core/settings';

/**
 * nyaa.si – public anime tracker, searched through its RSS feed (no account needed).
 * Results are cached for 30 minutes and requests are spaced out to be polite.
 * Torrents are stored next to FileList's with an id offset, so the normal
 * "send to qBittorrent" flow works unchanged (the .torrent link needs no passkey).
 */

const BASE = 'https://nyaa.si';
const UA = 'Jolly/1.0';
/** Nyaa torrent #123 is stored as id 10000000123 so it can't collide with FileList ids. */
export const NYAA_ID_OFFSET = 10_000_000_000;
const MIN_GAP_MS = 2000;
const TTL = 30 * 60_000;

let lastCall = 0;
let queue: Promise<unknown> = Promise.resolve();

const decode = (s: string) =>
	s
		.replace(/^<!\[CDATA\[|\]\]>$/g, '')
		.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
		.replace(/&quot;/g, '"')
		.replace(/&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&')
		.trim();

const tag = (xml: string, name: string) => {
	const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`));
	return m ? decode(m[1]) : '';
};

const UNITS: Record<string, number> = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3, TiB: 1024 ** 4 };
function parseSize(s: string): number {
	const m = s.match(/([\d.]+)\s*(B|KiB|MiB|GiB|TiB)/);
	return m ? Math.round(Number(m[1]) * UNITS[m[2]]) : 0;
}

function parseItem(xml: string): StoredTorrent | null {
	const name = tag(xml, 'title');
	const nyaaId = Number(tag(xml, 'guid').match(/\/view\/(\d+)/)?.[1]);
	if (!name || !Number.isInteger(nyaaId) || nyaaId <= 0) return null;
	const category = tag(xml, 'nyaa:category') || 'Anime';
	const t = Date.parse(tag(xml, 'pubDate'));
	return {
		id: NYAA_ID_OFFSET + nyaaId,
		name,
		imdb: null,
		category,
		size: parseSize(tag(xml, 'nyaa:size')),
		seeders: Number(tag(xml, 'nyaa:seeders')) || 0,
		leechers: Number(tag(xml, 'nyaa:leechers')) || 0,
		completed: Number(tag(xml, 'nyaa:downloads')) || 0,
		files: 0,
		freeleech: false,
		doubleup: false,
		internal: false,
		trusted: tag(xml, 'nyaa:trusted') === 'Yes',
		source: 'nyaa',
		uploadedAt: Number.isFinite(t) ? t : null,
		description: '',
		release: parseRelease(name, 'anime'),
		// The server fetches this link, so never trust a URL from the feed: always nyaa.si itself.
		downloadLink: `${BASE}/download/${nyaaId}.torrent`
	};
}

async function fetchRss(url: URL): Promise<string> {
	const run = queue.then(async () => {
		const wait = lastCall + MIN_GAP_MS - Date.now();
		if (wait > 0) await sleep(wait);
		try {
			const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20_000) });
			if (!res.ok) throw new HttpError(`nyaa.si returned ${res.status}`, 502);
			return await res.text();
		} catch (e) {
			if (e instanceof HttpError) throw e;
			throw new HttpError(`Could not reach nyaa.si: ${errMsg(e)}`, 502);
		} finally {
			lastCall = Date.now();
		}
	});
	queue = run.catch(() => undefined);
	return run;
}

export async function search(query: string): Promise<{ torrents: StoredTorrent[]; fetchedAt: number }> {
	const s = getSettings().nyaa;
	if (!s.enabled) throw new HttpError('nyaa.si is turned off – enable it on the Settings page', 400);
	const q = query.trim().slice(0, 200);
	if (!q) throw new HttpError('Search text is required', 400);
	const url = new URL(BASE);
	url.searchParams.set('page', 'rss');
	url.searchParams.set('q', q);
	url.searchParams.set('c', s.category);
	url.searchParams.set('f', String(s.filter));
	return cached(`nyaa:${url.search}`, TTL, async () => {
		const xml = await fetchRss(url);
		const torrents = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)]
			.map((m) => parseItem(m[1]))
			.filter((t): t is StoredTorrent => t !== null);
		save(torrents);
		return { torrents, fetchedAt: Date.now() };
	});
}

/** Store so /api/qbit/add can find them by id (same table as FileList torrents, imdb = null). */
function save(list: StoredTorrent[]) {
	if (!list.length) return;
	const d = db();
	const stmt = d.prepare(
		`INSERT INTO fl_torrents (id, imdb, data, seen_at) VALUES (?, NULL, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET data = excluded.data, seen_at = excluded.seen_at`
	);
	const now = Date.now();
	d.exec('BEGIN');
	try {
		for (const t of list) stmt.run(t.id, JSON.stringify(t), now);
		d.exec('COMMIT');
	} catch (e) {
		d.exec('ROLLBACK');
		throw e;
	}
}

import { better, parseRelease } from '$lib/release';
import type { FollowInfo, FollowRequest, Resolution, StoredTorrent, TitleDetails } from '$lib/types';
import { configured } from '$lib/server/core/config';
import { db } from '$lib/server/core/db';
import { sendToQbit } from '$lib/server/actions/downloads';
import * as fl from '$lib/server/services/filelist';
import { HttpError, errMsg } from '$lib/server/core/http';
import { diskEpisodes } from '$lib/server/actions/disk';
import * as tmdb from '$lib/server/services/tmdb';

/**
 * Auto-download for followed series.
 *
 * Every check compares the episodes TMDB says have aired (from the follow's start point up to
 * the last aired episode) with what this app has already sent to qBittorrent for that series —
 * manual downloads and "Download all" included, in any quality, packs too — so each episode is
 * only ever downloaded once. Missing episodes are matched against FileList torrents we already
 * know about (the free "latest" poll + earlier searches). Only if that fails does it spend one
 * IMDb search per series, throttled, and only within the automatic-checks budget.
 */

const HOUR = 3600_000;
const RESOLUTIONS: Resolution[] = ['2160p', '1080p', '720p', 'SD'];

interface Row {
	tmdb_id: number;
	imdb: string | null;
	title: string;
	year: number | null;
	poster: string | null;
	resolution: string;
	from_season: number;
	from_episode: number;
	location: string | null;
	paused: number;
	created_at: number;
	checked_at: number | null;
	searched_at: number | null;
	last_error: string | null;
}

type Ep = { season: number; episode: number };
const key = (s: number, e: number) => `${s}:${e}`;
const atOrAfter = (a: Ep, b: Ep) => a.season > b.season || (a.season === b.season && a.episode >= b.episode);

function rows(): Row[] {
	return db().prepare('SELECT * FROM follows ORDER BY title COLLATE NOCASE').all() as unknown as Row[];
}

function row(tmdbId: number): Row | null {
	return (db().prepare('SELECT * FROM follows WHERE tmdb_id = ?').get(tmdbId) as unknown as Row) ?? null;
}

function setFields(tmdbId: number, fields: Partial<Row>) {
	const cols = Object.keys(fields);
	if (!cols.length) return;
	db()
		.prepare(`UPDATE follows SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE tmdb_id = ?`)
		.run(...cols.map((c) => fields[c as keyof Row] as never), tmdbId);
}

// ---------------------------------------------------------------------------
// What has aired / what we already have
// ---------------------------------------------------------------------------

/**
 * TMDB's newest episode that is out. TMDB only moves an episode from "next" to "last aired" some
 * time after its air date (and we cache details for hours), while simulcasts are on FileList the
 * same day. So the "next" episode counts as out once its air date has come; the 12 h lead covers
 * releases that land the evening before (air dates are often in the broadcaster's time zone).
 */
function latestOut(d: TitleDetails): TitleDetails['lastEpisode'] {
	const next = d.nextEpisode;
	const airs = next?.airDate ? Date.parse(next.airDate) : NaN;
	if (next && airs <= Date.now() + 12 * HOUR) return next;
	return d.lastEpisode;
}

/** Aired episodes from the follow's start point up to the newest one out. */
function airedSince(r: Row, d: TitleDetails): Ep[] {
	const last = latestOut(d);
	if (!last) return [];
	const out: Ep[] = [];
	for (let s = r.from_season; s <= last.season && out.length < 500; s++) {
		const count = s === last.season ? last.episode : (d.seasons.find((x) => x.number === s)?.episodes ?? 0);
		for (let e = s === r.from_season ? r.from_episode : 1; e <= count; e++) out.push({ season: s, episode: e });
	}
	return out;
}

interface Covered {
	episodes: Map<string, { name: string; addedAt: number }>;
	seasons: Set<number>;
}

/** Episodes already sent to qBittorrent by this app for this series (any quality, any way). */
function covered(r: Row): Covered {
	const list = db()
		.prepare('SELECT name, added_at FROM downloads WHERE tmdb_id = ? OR (imdb IS NOT NULL AND imdb = ?)')
		.all(r.tmdb_id, r.imdb ?? '') as { name: string; added_at: number }[];
	const c: Covered = { episodes: new Map(), seasons: new Set() };
	for (const d of list) {
		const rel = parseRelease(d.name);
		if (rel.season === null) continue;
		if (rel.episode !== null) {
			for (let e = rel.episode; e <= (rel.episodeEnd ?? rel.episode); e++)
				c.episodes.set(key(rel.season, e), { name: d.name, addedAt: Number(d.added_at) });
		} else {
			for (let s = rel.season; s <= (rel.seasonEnd ?? rel.season); s++) c.seasons.add(s);
		}
	}
	return c;
}

const isCovered = (c: Covered, ep: Ep) => c.seasons.has(ep.season) || c.episodes.has(key(ep.season, ep.episode));
const inLibrary = (lib: Map<number, Set<number>> | null, ep: Ep) => !!lib?.get(ep.season)?.has(ep.episode);
const seriesRef = (r: Row, d: TitleDetails) => ({
	id: r.tmdb_id,
	title: d.title,
	year: d.year,
	imdb: r.imdb,
	seasonCount: d.seasons.filter((s) => s.number > 0).length
});

/** FileList torrents we already know for this series at the wanted quality, single/multi-episode only. */
function knownTorrents(imdb: string, resolution: Resolution): StoredTorrent[] {
	const list = db().prepare('SELECT data FROM fl_torrents WHERE imdb = ?').all(imdb) as { data: string }[];
	return list
		.map((x) => JSON.parse(x.data) as StoredTorrent)
		.filter(
			(t) =>
				t.release.resolution === resolution &&
				t.release.season !== null &&
				t.release.episode !== null &&
				t.release.seasonEnd === null &&
				t.release.source !== 'CAM'
		);
}

// ---------------------------------------------------------------------------
// Checking
// ---------------------------------------------------------------------------

/** Send the best known release for each missing episode. Returns how many were sent. */
async function grab(r: Row, missing: Ep[]): Promise<number> {
	if (!r.imdb || !missing.length) return 0;
	const res = r.resolution as Resolution;
	const want = new Set(missing.map((m) => key(m.season, m.episode)));
	const best = new Map<string, StoredTorrent>();
	for (const t of knownTorrents(r.imdb, res)) {
		const rel = t.release;
		for (let e = rel.episode!; e <= (rel.episodeEnd ?? rel.episode!); e++) {
			const k = key(rel.season!, e);
			if (!want.has(k)) continue;
			const cur = best.get(k);
			if (!cur || better(t, cur, res)) best.set(k, t);
		}
	}
	const picks = [...new Map([...best.values()].map((t) => [t.id, t])).values()];
	picks.sort((a, b) => a.release.season! - b.release.season! || a.release.episode! - b.release.episode!);

	const location = r.location ? (JSON.parse(r.location) as { path: string; subfolder: string | null }) : undefined;
	let sent = 0;
	for (const t of picks) {
		try {
			await sendToQbit({ torrentId: t.id, mediaType: 'tv', tmdbId: r.tmdb_id, location });
			sent++;
			console.log(`[follow] ${r.title}: sent ${t.name}`);
		} catch (e) {
			if (e instanceof HttpError && e.status === 409) continue; // already in qBittorrent – recorded as sent
			throw e;
		}
	}
	return sent;
}

/** Whether to spend a FileList search on this series now. */
function searchDue(r: Row, d: TitleDetails, missing: Ep[]): boolean {
	if (!r.imdb || !missing.length) return false;
	const out = latestOut(d);
	const lastAir = out?.airDate ? Date.parse(out.airDate) : 0;
	// New episodes usually show up within hours: search every 2 h for a fresh episode, otherwise twice a day.
	const interval = Date.now() - lastAir < 4 * 24 * HOUR ? 2 * HOUR : 12 * HOUR;
	if (r.searched_at && Date.now() - r.searched_at < interval) return false;
	const st = fl.rateStatus();
	return !st.blockedUntil && st.remaining > st.reserve && st.used < st.autoLimit;
}

export async function checkFollow(tmdbId: number, opts: { allowSearch?: boolean } = {}): Promise<number> {
	const r = row(tmdbId);
	if (!r || r.paused) return 0;
	let sent = 0;
	try {
		const d = await tmdb.details('tv', r.tmdb_id);
		if (d.imdb && d.imdb !== r.imdb) setFields(r.tmdb_id, { imdb: (r.imdb = d.imdb) });
		// Episode files already on disk (e.g. downloaded before Jolly) are never fetched again.
		const lib = await diskEpisodes(seriesRef(r, d));
		const pending = () => {
			const c = covered(r);
			return airedSince(r, d).filter((ep) => !isCovered(c, ep) && !inLibrary(lib, ep));
		};

		sent += await grab(r, pending());
		const still = pending();
		if (opts.allowSearch !== false && searchDue(r, d, still)) {
			setFields(r.tmdb_id, { searched_at: Date.now() });
			// Searches without a season return the newest ~100 torrents for the title; ask per season when older.
			const seasons = [...new Set(still.map((m) => m.season))];
			const latest = latestOut(d)?.season;
			for (const s of seasons.slice(-2)) {
				await fl.searchImdb(r.imdb!, { season: s === latest && seasons.length === 1 ? undefined : s, refresh: true });
			}
			sent += await grab(r, pending());
		}
		setFields(r.tmdb_id, { checked_at: Date.now(), last_error: null });
	} catch (e) {
		setFields(r.tmdb_id, { checked_at: Date.now(), last_error: errMsg(e) });
		console.warn(`[follow] ${r.title}: ${errMsg(e)}`);
	}
	return sent;
}

let running: Promise<number> | null = null;

/** Check every followed series (one at a time). Concurrent calls share the same run. */
export function checkAll(opts: { allowSearch?: boolean } = {}): Promise<number> {
	if (running) return running;
	running = (async () => {
		const on = configured();
		if (!on.qbit || !on.filelist || !on.tmdb) return 0;
		let total = 0;
		for (const r of rows()) if (!r.paused) total += await checkFollow(r.tmdb_id, opts);
		return total;
	})().finally(() => (running = null));
	return running;
}

// ---------------------------------------------------------------------------
// CRUD + info for the UI
// ---------------------------------------------------------------------------

export async function info(r: Row): Promise<FollowInfo> {
	const d = await tmdb.details('tv', r.tmdb_id).catch(() => null);
	const c = covered(r);
	const lib = d ? await diskEpisodes(seriesRef(r, d)).catch(() => null) : null;
	const from = { season: r.from_season, episode: r.from_episode };
	const sent = [...c.episodes.entries()]
		.map(([k, v]) => {
			const [season, episode] = k.split(':').map(Number);
			return { season, episode, ...v };
		})
		.filter((x) => atOrAfter(x, from))
		.sort((a, b) => b.season - a.season || b.episode - a.episode);
	return {
		tmdbId: r.tmdb_id,
		imdb: r.imdb,
		title: r.title,
		year: r.year,
		poster: r.poster,
		resolution: r.resolution as Resolution,
		from,
		location: r.location ? JSON.parse(r.location) : null,
		paused: !!r.paused,
		createdAt: Number(r.created_at),
		checkedAt: r.checked_at,
		searchedAt: r.searched_at,
		lastError: r.last_error,
		status: d?.status ?? '',
		lastEpisode: d?.lastEpisode ?? null,
		nextEpisode: d?.nextEpisode ?? null,
		sent,
		missing: d ? airedSince(r, d).filter((ep) => !isCovered(c, ep) && !inLibrary(lib, ep)) : []
	};
}

export async function list(): Promise<FollowInfo[]> {
	return Promise.all(rows().map(info));
}

export async function get(tmdbId: number): Promise<FollowInfo | null> {
	const r = row(tmdbId);
	return r ? info(r) : null;
}

export async function add(req: FollowRequest): Promise<FollowInfo> {
	if (!RESOLUTIONS.includes(req.resolution)) throw new HttpError('Invalid quality', 400);
	const d = await tmdb.details('tv', req.tmdbId);
	if (!d.imdb) throw new HttpError('This series has no IMDb id, which is needed to match FileList releases', 400);

	const last = d.lastEpisode;
	const next = d.nextEpisode;
	let from: Ep;
	if (req.from === 'season') from = { season: next?.season ?? last?.season ?? 1, episode: 1 };
	else if (next) from = { season: next.season, episode: next.episode };
	else if (last) from = { season: last.season, episode: last.episode + 1 };
	else from = { season: 1, episode: 1 };

	const loc = req.location && typeof req.location.path === 'string' ? req.location : null;
	db()
		.prepare(
			`INSERT INTO follows (tmdb_id, imdb, title, year, poster, resolution, from_season, from_episode, location, paused, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
			 ON CONFLICT(tmdb_id) DO UPDATE SET resolution = excluded.resolution, from_season = excluded.from_season,
			   from_episode = excluded.from_episode, location = excluded.location, paused = 0, last_error = NULL`
		)
		.run(
			d.id,
			d.imdb,
			d.title,
			d.year,
			d.poster,
			req.resolution,
			from.season,
			from.episode,
			loc ? JSON.stringify({ path: loc.path, subfolder: loc.subfolder ?? null }) : null,
			Date.now()
		);
	// Grab anything already out (e.g. "this season") right away, from what we already know – no search.
	void checkFollow(d.id, { allowSearch: false });
	return (await get(d.id))!;
}

export async function update(tmdbId: number, patch: { resolution?: Resolution; paused?: boolean }): Promise<FollowInfo> {
	const r = row(tmdbId);
	if (!r) throw new HttpError('Not following this series', 404);
	if (patch.resolution !== undefined) {
		if (!RESOLUTIONS.includes(patch.resolution)) throw new HttpError('Invalid quality', 400);
		setFields(tmdbId, { resolution: patch.resolution });
	}
	if (patch.paused !== undefined) setFields(tmdbId, { paused: patch.paused ? 1 : 0 });
	return (await get(tmdbId))!;
}

export function remove(tmdbId: number): void {
	db().prepare('DELETE FROM follows WHERE tmdb_id = ?').run(tmdbId);
}

import { parseRelease } from '$lib/release';
import type { MediaType, Owned, OwnedSeason } from '$lib/types';
import { configured } from '$lib/server/core/config';
import { db } from '$lib/server/core/db';
import { diskEpisodes } from '$lib/server/actions/disk';
import * as qbit from '$lib/server/services/qbit';
import * as tmdb from '$lib/server/services/tmdb';

type SeasonMap = Map<number, { pack: boolean; eps: Set<number>; onDisk: Set<number>; progress: number | null }>;

const minProgress = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));

/** Seasons/episodes of a series sent to qBittorrent by Jolly, parsed from the download history. */
function fromHistory(
	rows: { hash: string | null; name: string }[],
	single: number | null,
	progressOf: (hash: string | null) => number | null
): SeasonMap {
	const map: SeasonMap = new Map();
	const entry = (s: number) => {
		let e = map.get(s);
		if (!e) map.set(s, (e = { pack: false, eps: new Set(), onDisk: new Set(), progress: null }));
		return e;
	};
	for (const r of rows) {
		const rel = parseRelease(r.name);
		const p = progressOf(r.hash);
		// Anime-style names without a season number only make sense for single-season shows.
		const season = rel.season ?? single;
		if (season === null) continue;
		if (rel.episode !== null && !rel.pack) {
			const e = entry(season);
			const end = Math.min(rel.episodeEnd ?? rel.episode, rel.episode + 200);
			for (let n = rel.episode; n <= end; n++) e.eps.add(n);
			e.progress = minProgress(e.progress, p);
		} else {
			// season pack (or a multi-season / complete pack)
			const end = rel.season === null ? season : Math.min(rel.seasonEnd ?? season, season + 50);
			for (let s = season; s <= end; s++) {
				const e = entry(s);
				e.pack = true;
				e.progress = minProgress(e.progress, p);
			}
		}
	}
	return map;
}

function historyRows(id: number, imdb: string | null) {
	return db()
		.prepare(
			'SELECT hash, name FROM downloads WHERE (tmdb_id = ? OR (imdb IS NOT NULL AND imdb = ?)) AND files_deleted_at IS NULL'
		)
		.all(id, imdb ?? '') as { hash: string | null; name: string }[];
}

/**
 * What's already there for a title: everything Jolly sent to qBittorrent (with live progress),
 * plus – for series – the episode files found in the library folder, which includes anything
 * downloaded before Jolly existed. Local data, one qBittorrent call and a few (cached) folder
 * listings; no FileList API calls.
 */
export async function owned(type: MediaType, id: number): Promise<Owned> {
	const d = await tmdb.details(type, id);
	const rows = historyRows(id, d.imdb);
	const real = d.seasons.filter((s) => s.number > 0);
	const library =
		type === 'tv'
			? await diskEpisodes({ id, title: d.title, year: d.year, imdb: d.imdb, seasonCount: real.length })
			: null;
	if (!rows.length && !library?.size) return { seasons: [], movie: null, torrents: [] };

	// Live progress; torrents removed from qBittorrent (e.g. after finishing) simply have none.
	const live = new Map<string, number>();
	const inQbit: Owned['torrents'] = [];
	const hashes = rows.map((r) => r.hash?.toLowerCase()).filter((h): h is string => !!h);
	if (hashes.length && configured().qbit) {
		try {
			for (const t of await qbit.torrents({ hashes })) {
				live.set(t.hash.toLowerCase(), t.progress);
				inQbit.push({ hash: t.hash, name: t.name, savePath: t.savePath });
			}
		} catch {
			/* qBittorrent unreachable – show history only */
		}
	}
	const progressOf = (hash: string | null) => (hash ? (live.get(hash.toLowerCase()) ?? null) : null);

	if (type === 'movie') {
		return {
			seasons: [],
			movie: { progress: rows.reduce<number | null>((p, r) => minProgress(p, progressOf(r.hash)), null) },
			torrents: inQbit
		};
	}

	const map = fromHistory(rows, real.length === 1 ? real[0].number : null, progressOf);
	for (const [season, eps] of library ?? []) {
		let e = map.get(season);
		if (!e) map.set(season, (e = { pack: false, eps: new Set(), onDisk: new Set(), progress: null }));
		for (const n of eps) e.onDisk.add(n);
	}

	const last = d.lastEpisode;
	const seasons: OwnedSeason[] = [...map.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([season, e]) => {
			const total = d.seasons.find((s) => s.number === season)?.episodes ?? 0;
			const aired = last && last.season === season ? last.episode : last && season > last.season ? 0 : total;
			const episodes = [...new Set([...e.eps, ...e.onDisk])].sort((a, b) => a - b);
			const full = e.pack || (aired > 0 && episodes.filter((n) => n <= aired).length >= aired);
			return { season, total, aired, full, episodes, onDisk: [...e.onDisk].sort((a, b) => a - b), progress: e.progress };
		});
	return { seasons, movie: null, torrents: inQbit };
}

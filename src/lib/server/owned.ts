import { parseRelease } from '$lib/release';
import type { MediaType, Owned, OwnedSeason } from '$lib/types';
import { configured } from './config';
import { db } from './db';
import * as qbit from './qbit';
import * as tmdb from './tmdb';

/**
 * Which seasons/episodes of a title were already sent to qBittorrent by this app (manual
 * downloads, "Download all", "Download series" and Following alike), with live progress from
 * qBittorrent. Local data + one qBittorrent call – no FileList API calls.
 */
export async function owned(type: MediaType, id: number): Promise<Owned> {
	const d = await tmdb.details(type, id);
	const rows = db()
		.prepare(
			'SELECT hash, name FROM downloads WHERE (tmdb_id = ? OR (imdb IS NOT NULL AND imdb = ?)) AND files_deleted_at IS NULL'
		)
		.all(id, d.imdb ?? '') as { hash: string | null; name: string }[];
	if (!rows.length) return { seasons: [], movie: null };

	// Live progress; torrents removed from qBittorrent (e.g. after finishing) simply have none.
	const live = new Map<string, number>();
	const hashes = rows.map((r) => r.hash?.toLowerCase()).filter((h): h is string => !!h);
	if (hashes.length && configured().qbit) {
		try {
			for (const t of await qbit.torrents({ hashes })) live.set(t.hash.toLowerCase(), t.progress);
		} catch {
			/* qBittorrent unreachable – show history only */
		}
	}
	const progressOf = (hash: string | null) => (hash ? (live.get(hash.toLowerCase()) ?? null) : null);
	const minProgress = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));

	if (type === 'movie') {
		return {
			seasons: [],
			movie: { progress: rows.reduce<number | null>((p, r) => minProgress(p, progressOf(r.hash)), null) }
		};
	}

	const real = d.seasons.filter((s) => s.number > 0);
	const single = real.length === 1 ? real[0].number : null;
	const map = new Map<number, { pack: boolean; eps: Set<number>; progress: number | null }>();
	const entry = (s: number) => {
		let e = map.get(s);
		if (!e) map.set(s, (e = { pack: false, eps: new Set(), progress: null }));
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

	const last = d.lastEpisode;
	const seasons: OwnedSeason[] = [...map.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([season, e]) => {
			const total = d.seasons.find((s) => s.number === season)?.episodes ?? 0;
			const aired = last && last.season === season ? last.episode : last && season > last.season ? 0 : total;
			const episodes = [...e.eps].sort((a, b) => a - b);
			const full = e.pack || (aired > 0 && episodes.filter((n) => n <= aired).length >= aired);
			return { season, total, aired, full, episodes, progress: e.progress };
		});
	return { seasons, movie: null };
}

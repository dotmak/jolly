import type { EpisodeRef, Resolution, Season, TorrentInfo } from '$lib/types';
import { RES_RANK, better, scoreTorrent } from './rank';

/**
 * Step 3 – plan: decide what to download for a series – every episode of an airing season
 * at one quality, or the whole series (season packs where they exist, episodes otherwise).
 */

// ---------------------------------------------------------------------------
// Airing seasons: episodes come out one by one, so offer "grab every episode at 1080p" etc.
// ---------------------------------------------------------------------------

/** Seasons that are still airing: the one the next episode belongs to, or the latest one if not all of its episodes are out yet. */
export function airingSeasons(d: {
	seasons: Season[];
	lastEpisode: EpisodeRef | null;
	nextEpisode: EpisodeRef | null;
}): number[] {
	const out = new Set<number>();
	if (d.nextEpisode) out.add(d.nextEpisode.season);
	const last = d.lastEpisode;
	if (last) {
		const total = d.seasons.find((s) => s.number === last.season)?.episodes ?? 0;
		if (last.episode < total) out.add(last.season);
	}
	return [...out].filter((s) => s > 0).sort((a, b) => a - b);
}

export interface EpisodeGroup {
	season: number;
	resolution: Resolution;
	/** best torrent per episode, ordered by episode */
	torrents: TorrentInfo[];
	/** episode numbers covered */
	episodes: number[];
}

/**
 * For each airing season, group single-episode torrents by resolution and keep the best
 * release per episode (seeded first, then the usual score). Packs are left out on purpose.
 */
export function episodeGroups(torrents: TorrentInfo[], seasons: number[], preferred: Resolution): EpisodeGroup[] {
	const groups: EpisodeGroup[] = [];
	for (const season of seasons) {
		const byRes = new Map<Resolution, Map<number, TorrentInfo>>();
		for (const t of torrents) {
			const r = t.release;
			if (r.season !== season || r.seasonEnd !== null || r.episode === null || !r.resolution) continue;
			if (r.source === 'CAM') continue;
			let eps = byRes.get(r.resolution);
			if (!eps) byRes.set(r.resolution, (eps = new Map()));
			const end = Math.min(r.episodeEnd ?? r.episode, r.episode + 30);
			for (let e = r.episode; e <= end; e++) {
				const cur = eps.get(e);
				if (!cur || better(t, cur, preferred)) eps.set(e, t);
			}
		}
		for (const [resolution, eps] of byRes) {
			const episodes = [...eps.keys()].sort((a, b) => a - b);
			const seen = new Set<number>();
			const list: TorrentInfo[] = [];
			for (const e of episodes) {
				const t = eps.get(e)!;
				if (!seen.has(t.id)) {
					seen.add(t.id);
					list.push(t);
				}
			}
			groups.push({ season, resolution, torrents: list, episodes });
		}
	}
	return groups.sort((a, b) => b.season - a.season || RES_RANK[b.resolution] - RES_RANK[a.resolution]);
}

// ---------------------------------------------------------------------------
// Whole series: every season at one resolution – season packs where they exist,
// single episodes otherwise (always episodes for seasons still airing).
// ---------------------------------------------------------------------------

export interface SeriesPart {
	season: number;
	/** last season this part covers (multi-season packs) */
	seasonEnd: number;
	kind: 'pack' | 'episodes';
	episodes: number[];
	/** episodes TMDB lists for the season (0 = unknown) */
	total: number;
	airing: boolean;
}

export interface SeriesPlan {
	/** one quality, or null for the "best available" mix */
	resolution: Resolution | null;
	torrents: TorrentInfo[];
	parts: (SeriesPart & { resolution: Resolution })[];
	/** seasons with nothing to download (at this quality) */
	missing: number[];
	/** seasons skipped because they're already downloaded */
	have: number[];
	/** airing seasons included in the plan */
	airing: number[];
}

/** What's already downloaded: complete seasons, and single episodes per season. */
export interface Have {
	seasons: Set<number>;
	episodes: Map<number, Set<number>>;
}

export function seriesPlans(
	torrents: TorrentInfo[],
	seasons: Season[],
	airing: number[],
	preferred: Resolution,
	have: Have = { seasons: new Set(), episodes: new Map() }
): SeriesPlan[] {
	const fromTorrents = torrents
		.map((t) => t.release.season)
		.filter((s): s is number => s !== null && s > 0 && s < 100);
	const numbers = [...new Set([...seasons.map((s) => s.number).filter((n) => n > 0), ...fromTorrents])].sort(
		(a, b) => a - b
	);
	if (!numbers.length) return [];
	const totalOf = (n: number) => seasons.find((s) => s.number === n)?.episodes ?? 0;
	const isAiring = (n: number) => airing.includes(n);
	const resolutions = [...new Set(torrents.map((t) => t.release.resolution).filter((r): r is Resolution => !!r))].sort(
		(a, b) => RES_RANK[b] - RES_RANK[a]
	);
	const usable = torrents.filter((t) => t.release.resolution && t.release.source !== 'CAM');
	const isPack = (t: TorrentInfo) => {
		const r = t.release;
		if (!r.pack) return false;
		// "Complete" packs without season numbers are only trusted for single-season shows.
		if (r.season === null) return numbers.length === 1 && !isAiring(numbers[0]);
		for (let s = r.season; s <= (r.seasonEnd ?? r.season); s++) if (isAiring(s)) return false;
		return true;
	};

	/** Plan every season, trying the qualities in `order` for each one. */
	function build(order: Resolution[]): SeriesPlan {
		const covered = new Set<number>();
		const parts: SeriesPlan['parts'] = [];
		const picked: TorrentInfo[] = [];
		const missing: number[] = [];
		const haveList: number[] = [];

		for (const s of numbers) {
			if (covered.has(s)) continue;
			if (have.seasons.has(s)) {
				haveList.push(s);
				continue;
			}
			const span = (t: TorrentInfo) => {
				const a = t.release.season ?? s;
				const b = t.release.season === null ? s : (t.release.seasonEnd ?? a);
				return [a, b] as const;
			};
			const overlaps = (t: TorrentInfo, set: Set<number>) => {
				const [a, b] = span(t);
				for (let x = a; x <= b; x++) if (set.has(x)) return true;
				return false;
			};
			let done = false;
			for (const resolution of order) {
				const atRes = usable.filter((t) => t.release.resolution === resolution);
				// Packs: never re-download a season already picked; avoid ones already downloaded too.
				let best: TorrentInfo | null = null;
				let bestSpan = 0;
				for (const avoidHave of [true, false]) {
					for (const t of atRes) {
						if (!isPack(t)) continue;
						const [a, b] = span(t);
						if (s < a || s > b || overlaps(t, covered) || (avoidHave && overlaps(t, have.seasons))) continue;
						const n = b - a + 1;
						// seeded first, then the pack covering more seasons, then the usual score
						let wins: boolean;
						if (!best) wins = true;
						else if ((t.seeders > 0) !== (best.seeders > 0)) wins = t.seeders > 0;
						else if (n !== bestSpan) wins = n > bestSpan;
						else wins = scoreTorrent(t, preferred) > scoreTorrent(best, preferred);
						if (wins) {
							best = t;
							bestSpan = n;
						}
					}
					if (best) break;
				}
				const takePack = (t: TorrentInfo) => {
					const [a, b] = span(t);
					for (let x = a; x <= b; x++) covered.add(x);
					picked.push(t);
					parts.push({ season: a, seasonEnd: b, kind: 'pack', episodes: [], total: totalOf(a), airing: false, resolution });
				};
				if (best && best.seeders > 0) {
					takePack(best);
					done = true;
					break;
				}
				// Single episodes, minus the ones already downloaded.
				const owned = have.episodes.get(s);
				const g = episodeGroups(atRes, [s], preferred).find((x) => x.resolution === resolution);
				const eps = (g?.episodes ?? []).filter((e) => !owned?.has(e));
				if (g && eps.length) {
					const want = new Set(eps);
					const list = g.torrents.filter((t) => {
						const r = t.release;
						for (let e = r.episode!; e <= (r.episodeEnd ?? r.episode!); e++) if (want.has(e)) return true;
						return false;
					});
					covered.add(s);
					picked.push(...list.filter((t) => !picked.includes(t)));
					parts.push({ season: s, seasonEnd: s, kind: 'episodes', episodes: eps, total: totalOf(s), airing: isAiring(s), resolution });
					done = true;
					break;
				}
				if (best) {
					// only an unseeded pack – still better than nothing
					takePack(best);
					done = true;
					break;
				}
			}
			if (!done) missing.push(s);
		}
		return {
			resolution: order.length === 1 ? order[0] : null,
			torrents: picked,
			parts,
			missing,
			have: haveList,
			airing: parts.filter((p) => p.airing).map((p) => p.season)
		};
	}

	const plans = resolutions.map((r) => build([r])).filter((p) => p.torrents.length);

	// "Best available": the preferred quality per season, falling back to lower ones, then higher.
	if (plans.length > 1 && plans.every((p) => p.missing.length)) {
		const order = [
			...resolutions.filter((r) => RES_RANK[r] <= RES_RANK[preferred]),
			...resolutions.filter((r) => RES_RANK[r] > RES_RANK[preferred]).reverse()
		];
		const mix = build(order);
		const best = Math.max(...plans.map((p) => p.parts.length));
		if (new Set(mix.parts.map((p) => p.resolution)).size > 1 && mix.parts.length > best) plans.unshift(mix);
	}
	return plans;
}

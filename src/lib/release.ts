import type { EpisodeRef, ReleaseInfo, Resolution, Season, TorrentInfo } from './types';

/** Parse a scene/P2P release name into structured info. Shared by server and client. */

const RESOLUTIONS: [RegExp, Resolution][] = [
	[/\b(2160p|4k|uhd)\b/i, '2160p'],
	[/\b1080[pi]\b/i, '1080p'],
	[/\b720p\b/i, '720p'],
	[/\b(576p|480p|360p|dvdrip|dvd5|dvd9|xvid|divx|sdtv|pal|ntsc)\b/i, 'SD']
];

const SOURCES: [RegExp, string][] = [
	[/\bremux\b/i, 'Remux'],
	[/\b(blu-?ray|bdrip|brrip|bd25|bd50)\b/i, 'BluRay'],
	[/\bweb-?dl\b/i, 'WEB-DL'],
	[/\bweb-?rip\b/i, 'WEBRip'],
	[/\bweb\b/i, 'WEB'],
	[/\bhdtv\b/i, 'HDTV'],
	[/\b(dvdrip|dvd)\b/i, 'DVD'],
	[/\b(hdcam|cam|telesync|hdts)\b/i, 'CAM']
];

const CODECS: [RegExp, string][] = [
	[/\b(x265|h\.?265|hevc)\b/i, 'HEVC'],
	[/\b(x264|h\.?264|avc)\b/i, 'H.264'],
	[/\bav1\b/i, 'AV1'],
	[/\bxvid\b/i, 'XviD']
];

const AUDIO: [RegExp, string][] = [
	[/\btruehd\b/i, 'TrueHD'],
	[/\bdts[ ._-]?x\b/i, 'DTS:X'],
	[/\bdts[ ._-]?hd\b/i, 'DTS-HD'],
	[/\bdts\b/i, 'DTS'],
	[/\b(ddp|dd\+|e-?ac-?3)/i, 'DD+'],
	[/\b(dd|ac-?3)[ ._]?\d/i, 'DD'],
	[/\baac/i, 'AAC']
];

const STREAMING: Record<string, string> = {
	NF: 'Netflix',
	AMZN: 'Prime Video',
	DSNP: 'Disney+',
	HMAX: 'HBO Max',
	MAX: 'HBO Max',
	ATVP: 'Apple TV+',
	PCOK: 'Peacock',
	PMTP: 'Paramount+',
	HULU: 'Hulu',
	SKST: 'SkyShowtime',
	iT: 'iTunes'
};
const STREAMING_RE = new RegExp(`\\b(${Object.keys(STREAMING).join('|')})\\b`);

const first = (name: string, table: [RegExp, string][]) =>
	table.find(([re]) => re.test(name))?.[1] ?? null;

export function parseRelease(name: string, category = ''): ReleaseInfo {
	let resolution = first(name, RESOLUTIONS) as Resolution | null;
	if (!resolution) {
		if (/4k/i.test(category)) resolution = '2160p';
		else if (/\b(sd|dvd)\b/i.test(category)) resolution = 'SD';
	}

	const hdr: string[] = [];
	if (/\b(dv|dovi|dolby[ ._-]?vision)\b/i.test(name)) hdr.push('DV');
	if (/\bhdr10(\+|plus)/i.test(name)) hdr.push('HDR10+');
	else if (/\bhdr(10)?\b/i.test(name)) hdr.push('HDR');

	let audio = first(name, AUDIO);
	if (/\batmos\b/i.test(name)) audio = audio ? `${audio} Atmos` : 'Atmos';

	const streamingTag = name.match(STREAMING_RE)?.[1];

	let season: number | null = null;
	let seasonEnd: number | null = null;
	let episode: number | null = null;
	let episodeEnd: number | null = null;
	let pack = false;

	const anime = /anime/i.test(category) || /^\[[^\]]+\]/.test(name);
	let m: RegExpMatchArray | null;
	if ((m = name.match(/\bS(\d{1,2})[ ._-]?E(\d{1,3})(?:[ ._-]?-?[ ._-]?E(\d{1,3}))?/i))) {
		season = +m[1];
		episode = +m[2];
		episodeEnd = m[3] ? +m[3] : null;
	} else if ((m = name.match(/\b(\d{1,2})x(\d{2,3})\b/))) {
		season = +m[1];
		episode = +m[2];
	} else if ((m = name.match(/\bS(\d{1,2}) - (\d{1,4})(?:v\d)?\b/i))) {
		// anime: "[Group] Title S2 - 05 (1080p)"
		season = +m[1];
		episode = +m[2];
	} else if (anime && (m = name.match(/ - (\d{1,4})(?:v\d)?(?= *[[(]| *$|\.\w{3}$)/))) {
		// anime, absolute numbering: "[Group] Title - 1105 (1080p)"
		episode = +m[1];
	} else if (anime && /[[( ](\d{1,4}) ?[-~] ?(\d{1,4})[\])]?(?: |$)|\bbatch\b/i.test(name)) {
		// anime batch: "Title (01-12)", "Title [Batch]"
		pack = true;
	} else if ((m = name.match(/\bS(\d{1,2})[ ._]?-[ ._]?S?(\d{1,2})\b/i))) {
		season = +m[1];
		seasonEnd = +m[2];
		pack = true;
	} else if ((m = name.match(/\bS(\d{1,2})(?:v\d)?\b/i) ?? name.match(/\bSeason[ ._-]?(\d{1,2})\b/i))) {
		season = +m[1];
		pack = true;
	} else if (/\b(complete|integral[ae]?)\b/i.test(name)) {
		pack = true;
	}
	if (pack && season === null && (m = name.match(/\b(\d{1,2})(?:st|nd|rd|th) Season\b/i))) season = +m[1];

	const group =
		name.match(/^\[([^\]]{2,30})\]/)?.[1] ??
		name.replace(/\.(mkv|mp4|avi)$/i, '').match(/-([A-Za-z0-9]{2,20})$/)?.[1] ??
		null;
	const ro =
		/(-RO\b|\bRO\b)/.test(category) ||
		/\b(ro[ ._-]?sub(bed|s)?|rosubbed|ro[ ._-]?dub(bed)?|romanian)\b/i.test(name);

	return {
		resolution,
		source: first(name, SOURCES),
		codec: first(name, CODECS),
		hdr: hdr.length ? hdr.join(' ') : null,
		audio,
		streaming: streamingTag ? STREAMING[streamingTag] : null,
		group,
		season,
		seasonEnd,
		episode,
		episodeEnd,
		pack,
		ro
	};
}

export function guessMediaType(t: { category: string; release: ReleaseInfo }): 'movie' | 'tv' {
	if (/serial|tv|anime|desene/i.test(t.category)) return 'tv';
	return t.release.season !== null ? 'tv' : 'movie';
}

export const RES_RANK: Record<Resolution, number> = { '2160p': 4, '1080p': 3, '720p': 2, SD: 1 };

export function bestResolution(list: (Resolution | null)[]): Resolution | null {
	let best: Resolution | null = null;
	for (const r of list) if (r && (!best || RES_RANK[r] > RES_RANK[best])) best = r;
	return best;
}

/** Heuristic "how good a pick is this" score; preferred resolution first, then health. */
export function scoreTorrent(
	t: Pick<TorrentInfo, 'seeders' | 'release' | 'freeleech' | 'internal'>,
	preferred: Resolution
): number {
	const r = t.release.resolution;
	const resScore = r ? 4 - Math.abs(RES_RANK[r] - RES_RANK[preferred]) : 1.5;
	let score = resScore * 100 + Math.log2(t.seeders + 1) * 12;
	if (t.freeleech) score += 15;
	if (t.internal) score += 8;
	if (t.release.source === 'CAM') score -= 300;
	if (t.seeders === 0) score -= 200;
	return score;
}

export function seasonLabel(r: ReleaseInfo): string | null {
	const pad = (n: number) => String(n).padStart(2, '0');
	if (r.season === null) {
		if (r.episode !== null) return `E${pad(r.episode)}${r.episodeEnd ? `-E${pad(r.episodeEnd)}` : ''}`;
		return r.pack ? 'Complete' : null;
	}
	if (r.episode !== null)
		return `S${pad(r.season)}E${pad(r.episode)}${r.episodeEnd ? `-E${pad(r.episodeEnd)}` : ''}`;
	if (r.seasonEnd !== null) return `S${pad(r.season)}-S${pad(r.seasonEnd)} pack`;
	return `S${pad(r.season)} pack`;
}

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

/** Is `a` a better pick than `b` for the same episode? Seeded first, single-episode over multi, then score. */
export function better(
	a: Pick<TorrentInfo, 'seeders' | 'release' | 'freeleech' | 'internal'>,
	b: Pick<TorrentInfo, 'seeders' | 'release' | 'freeleech' | 'internal'>,
	preferred: Resolution
): boolean {
	if ((a.seeders > 0) !== (b.seeders > 0)) return a.seeders > 0;
	// a single-episode release beats a multi-episode one for the same episode
	const spanA = (a.release.episodeEnd ?? a.release.episode ?? 0) - (a.release.episode ?? 0);
	const spanB = (b.release.episodeEnd ?? b.release.episode ?? 0) - (b.release.episode ?? 0);
	if (spanA !== spanB) return spanA < spanB;
	return scoreTorrent(a, preferred) > scoreTorrent(b, preferred);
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

/** [1,2,3,5,7] → "S01–S03, S05, S07" */
export function seasonRanges(list: number[]): string {
	const s = (n: number) => `S${String(n).padStart(2, '0')}`;
	const sorted = [...list].sort((a, b) => a - b);
	const out: string[] = [];
	for (let i = 0; i < sorted.length; i++) {
		let j = i;
		while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
		out.push(i === j ? s(sorted[i]) : `${s(sorted[i])}–${s(sorted[j])}`);
		i = j;
	}
	return out.join(', ');
}

/** "S01–S03 pack, S04, S05 E01–E06" */
export function describeParts(parts: SeriesPart[]): string {
	const s = (n: number) => `S${String(n).padStart(2, '0')}`;
	const out: string[] = [];
	let run: [number, number] | null = null; // consecutive complete seasons
	const flush = () => {
		if (run) out.push(run[1] > run[0] ? `${s(run[0])}–${s(run[1])}` : s(run[0]));
		run = null;
	};
	for (const p of parts) {
		const full = p.kind === 'pack' || (p.total > 0 && p.episodes.length >= p.total && !p.airing);
		if (!full) {
			flush();
			out.push(`${s(p.season)} ${episodeRanges(p.episodes)}`);
		} else if (run && p.season === run[1] + 1) run[1] = p.seasonEnd;
		else {
			flush();
			run = [p.season, p.seasonEnd];
		}
	}
	flush();
	return out.join(', ');
}

/** One quality: "S08–S23". Mixed: "S01–S07 SD · S08–S23 1080p". */
export function describePlan(p: SeriesPlan): string {
	if (p.resolution) return describeParts(p.parts);
	const groups: { resolution: Resolution; parts: SeriesPart[] }[] = [];
	for (const part of p.parts) {
		const last = groups.at(-1);
		if (last && last.resolution === part.resolution) last.parts.push(part);
		else groups.push({ resolution: part.resolution, parts: [part] });
	}
	return groups.map((g) => `${describeParts(g.parts)} ${g.resolution}`).join(' · ');
}

/** [1,2,3,5,7,8] → "E01–E03, E05, E07–E08" */
export function episodeRanges(eps: number[]): string {
	const pad = (n: number) => `E${String(n).padStart(2, '0')}`;
	const parts: string[] = [];
	for (let i = 0; i < eps.length; i++) {
		let j = i;
		while (j + 1 < eps.length && eps[j + 1] === eps[j] + 1) j++;
		parts.push(i === j ? pad(eps[i]) : `${pad(eps[i])}–${pad(eps[j])}`);
		i = j;
	}
	return parts.join(', ');
}

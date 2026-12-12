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

	let m: RegExpMatchArray | null;
	if ((m = name.match(/\bS(\d{1,2})[ ._-]?E(\d{1,3})(?:[ ._-]?-?[ ._-]?E(\d{1,3}))?/i))) {
		season = +m[1];
		episode = +m[2];
		episodeEnd = m[3] ? +m[3] : null;
	} else if ((m = name.match(/\b(\d{1,2})x(\d{2,3})\b/))) {
		season = +m[1];
		episode = +m[2];
	} else if ((m = name.match(/\bS(\d{1,2})[ ._]?-[ ._]?S?(\d{1,2})\b/i))) {
		season = +m[1];
		seasonEnd = +m[2];
		pack = true;
	} else if ((m = name.match(/\bS(\d{1,2})\b/i) ?? name.match(/\bSeason[ ._-]?(\d{1,2})\b/i))) {
		season = +m[1];
		pack = true;
	} else if (/\b(complete|integral[ae]?)\b/i.test(name)) {
		pack = true;
	}

	const group = name.replace(/\.(mkv|mp4|avi)$/i, '').match(/-([A-Za-z0-9]{2,20})$/)?.[1] ?? null;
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
	if (r.season === null) return r.pack ? 'Complete' : null;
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

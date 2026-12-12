import type { ReleaseInfo, Resolution, TorrentInfo } from './types';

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
export function scoreTorrent(t: TorrentInfo, preferred: Resolution): number {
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

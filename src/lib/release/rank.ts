import type { Resolution, TorrentInfo } from '$lib/types';

/** Step 2 – rank: compare torrents to pick the best one (preferred quality, health, freeleech). */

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

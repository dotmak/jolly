import type { ReleaseInfo, Resolution } from '$lib/types';
import type { SeriesPart, SeriesPlan } from './plan';

/** Step 4 – describe: short human labels ("S01E05", "S01–S03, S05", "E01–E03, E05"). */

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

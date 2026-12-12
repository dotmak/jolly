<script lang="ts">
	import { episodeRanges } from '$lib/release';
	import type { Owned, OwnedSeason, TitleDetails } from '$lib/types';

	let { d, owned }: { d: TitleDetails; owned: Owned | null } = $props();

	const bySeason = $derived(new Map((owned?.seasons ?? []).map((s) => [s.season, s])));
	const realSeasons = $derived(d.seasons.filter((s) => s.number > 0).map((s) => s.number));
	const allSeasons = $derived(
		[...new Set([...realSeasons, ...bySeason.keys()])].sort((a, b) => a - b)
	);
	const pct = (p: number) => `${Math.floor(p * 100)}%`;

	function view(n: number): { cls: string; text: string; title: string } {
		const s: OwnedSeason | undefined = bySeason.get(n);
		const label = `S${n}`;
		if (!s) return { cls: 'none', text: label, title: `Season ${n}: not downloaded` };
		const downloading = s.progress !== null && s.progress < 1;
		const fromLib = s.onDisk.length
			? `\nFiles on disk: ${s.onDisk.length === s.episodes.length ? 'all of them' : episodeRanges(s.onDisk)}`
			: '';
		const eps = (s.episodes.length ? `Episodes: ${episodeRanges(s.episodes)}` : 'Season pack') + fromLib;
		if (s.full && !downloading) {
			// still airing: every aired episode is here, more are coming
			const airing = !s.episodes.length ? false : s.total > s.aired;
			return airing
				? { cls: 'done', text: `✓ ${label} ${s.aired}/${s.total}`, title: `Season ${n}: every aired episode downloaded (${s.aired} of ${s.total})\n${eps}` }
				: { cls: 'done', text: `✓ ${label}`, title: `Season ${n}: downloaded\n${eps}` };
		}
		if (downloading)
			return {
				cls: 'busy',
				text: `${label} ${pct(s.progress!)}`,
				title: `Season ${n}: downloading${s.full ? '' : ` (${s.episodes.length}/${s.aired || '?'} episodes)`}\n${eps}`
			};
		const of = s.aired || s.total;
		return {
			cls: 'part',
			text: `${label} ${s.episodes.length}/${of || '?'}`,
			title: `Season ${n}: ${s.episodes.length} of ${of || '?'} aired episodes\n${eps}`
		};
	}
</script>

{#if d.type === 'movie' && owned?.movie}
	{@const p = owned.movie.progress}
	{#if p !== null && p < 1}
		<span class="tag blue" title="Downloading in qBittorrent">Downloading {pct(p)}</span>
	{:else}
		<span class="tag green" title="Sent to qBittorrent by this app">✓ Downloaded</span>
	{/if}
{:else if d.type === 'tv' && owned?.seasons.length}
	<div class="owned" aria-label="Downloaded seasons">
		<span class="lbl" title="Sent from Jolly, or episode files already in your library folder">You have</span>
		{#each allSeasons as n (n)}
			{@const v = view(n)}
			<span class="s {v.cls}" title={v.title}>{v.text}</span>
		{/each}
	</div>
{/if}

<style>
	.owned { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 12px; }
	.lbl { color: var(--muted); font-size: 12.5px; margin-right: 4px; }
	.s {
		padding: 2px 8px;
		border-radius: 999px;
		font-size: 12px;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		border: 1px solid var(--border);
		white-space: nowrap;
	}
	.s.none { color: var(--muted); opacity: 0.55; font-weight: 500; }
	.s.done { color: var(--green); background: var(--green-soft); border-color: transparent; }
	.s.busy { color: var(--blue); background: rgba(96, 165, 250, 0.14); border-color: transparent; }
	.s.part { color: var(--amber); background: rgba(251, 191, 36, 0.14); border-color: transparent; }
</style>

<script lang="ts">
	import { episodeRanges } from '$lib/release';
	import type { Owned, OwnedSeason, TitleDetails } from '$lib/types';

	let { d, owned }: { d: TitleDetails; owned: Owned | null } = $props();

	const bySeason = $derived(new Map((owned?.seasons ?? []).map((s) => [s.season, s])));
	const realSeasons = $derived(d.seasons.filter((s) => s.number > 0).map((s) => s.number));
	const allSeasons = $derived(
		[...new Set([...realSeasons, ...bySeason.keys()])].sort((a, b) => a - b)
	);
	const chip = {
		none: 'border-line font-medium text-muted opacity-55',
		done: 'border-transparent bg-green-soft text-green',
		busy: 'border-transparent bg-blue-soft text-blue',
		part: 'border-transparent bg-amber-soft text-amber'
	} as const;
	const pct = (p: number) => `${Math.floor(p * 100)}%`;

	function view(n: number): { cls: keyof typeof chip; text: string; title: string } {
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
	<div class="mt-3 flex flex-wrap items-center gap-1.25" aria-label="Downloaded seasons">
		<span class="mr-1 text-[12.5px] text-muted" title="Sent from Jolly, or episode files already in your library folder">You have</span>
		{#each allSeasons as n (n)}
			{@const v = view(n)}
			<span
				class="animate-fade-up rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums {chip[v.cls]}" title={v.title}>{v.text}</span>
		{/each}
	</div>
{/if}


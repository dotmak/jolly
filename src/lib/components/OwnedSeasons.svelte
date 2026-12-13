<script lang="ts">
	import { Folder, FolderInput } from '@lucide/svelte';
	import { pickAndMove } from '$lib/actions/downloads';
	import { episodeRanges } from '$lib/release';
	import { app } from '$lib/state/app.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { Owned, OwnedSeason, TitleDetails } from '$lib/types';

	let { d, owned, onmoved }: { d: TitleDetails; owned: Owned | null; onmoved?: () => void } = $props();

	// ---- where the files are, and moving them (torrents still in qBittorrent) ----------------
	const torrents = $derived(owned?.torrents ?? []);
	const folders = $derived([...new Set(torrents.map((t) => t.savePath))]);
	const canMove = $derived(!!app.status?.library.mode && torrents.length > 0);
	/** last two parts of a path: "Movies › VisionQuest (2026) [tmdbid-213375]" */
	const short = (p: string) => p.split(/[\\/]+/).filter(Boolean).slice(-2).join(' › ');
	let moving = $state(false);

	async function move() {
		moving = true;
		try {
			const to = await pickAndMove(
				torrents.map((t) => t.hash),
				{ title: d.title, mediaType: d.type, tmdbId: d.id }
			);
			if (to) {
				toast(`Moving ${d.title} → ${to}`, 'success');
				onmoved?.();
			}
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error', 8000);
		} finally {
			moving = false;
		}
	}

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
	{@render location()}
{:else if d.type === 'tv' && owned?.seasons.length}
	<div class="mt-3 flex flex-wrap items-center gap-1.25" aria-label="Downloaded seasons">
		<span class="mr-1 text-[12.5px] text-muted" title="Sent from Jolly, or episode files already in your library folder">You have</span>
		{#each allSeasons as n (n)}
			{@const v = view(n)}
			<span
				class="animate-fade-up rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums {chip[v.cls]}" title={v.title}>{v.text}</span>
		{/each}
		{@render location()}
	</div>
{/if}

{#snippet location()}
	{#if folders.length}
		<span class="ml-1 inline-flex min-w-0 items-center gap-1 text-xs text-muted" title={folders.join('\n')}>
			<Folder size={13} class="shrink-0" />
			<span class="max-w-80 truncate">{folders.length === 1 ? short(folders[0]) : `${folders.length} folders`}</span>
		</span>
		{#if canMove}
			<button
				class="btn sm ghost h-6.5! px-2! text-xs text-fg-2"
				onclick={move}
				disabled={moving}
				title="Move {torrents.length === 1 ? 'it' : `all ${torrents.length} torrents`} and the files to another folder"
			>
				{#if moving}<span class="spinner size-3!"></span>{:else}<FolderInput size={13} />{/if} Move…
			</button>
		{/if}
	{/if}
{/snippet}


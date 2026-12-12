<script lang="ts">
	import { untrack } from 'svelte';
	import { openTitle } from '$lib/nav';
	import { app } from '$lib/state/app.svelte';
	import { availability, checkLive, checking, loadCached } from '$lib/state/availability.svelte';
	import { prefs } from '$lib/state/prefs.svelte';
	import type { MediaItem } from '$lib/types';
	import PosterCard from './PosterCard.svelte';

	let {
		items,
		loading = false,
		hasMore = false,
		onmore,
		empty = 'Nothing found.',
		filter = true
	}: {
		items: MediaItem[];
		loading?: boolean;
		hasMore?: boolean;
		onmore?: () => void;
		empty?: string;
		/** honour "Only on FileList" (off for Search: you asked for that title, show it with its badge) */
		filter?: boolean;
	} = $props();

	const flOn = $derived(app.status?.configured.filelist ?? false);
	const filtering = $derived(filter && prefs.onlyAvailable && flOn);
	const shown = $derived(
		filtering ? items.filter((i) => i.imdb && availability.get(i.imdb)?.state === 'yes') : items
	);
	const hidden = $derived(items.length - shown.length);
	/** hidden only because they haven't been checked yet (budget pause, still queued, no IMDb id) */
	const unchecked = $derived(
		filtering ? items.filter((i) => !i.imdb || (availability.get(i.imdb)?.state ?? 'unknown') === 'unknown').length : 0
	);
	const busy = $derived(checking.size > 0);

	// 1) Cached availability for everything loaded – free, no FileList calls.
	$effect(() => {
		const imdbs = items.map((i) => i.imdb).filter((x): x is string => !!x);
		if (!flOn || !imdbs.length) return;
		untrack(() => void loadCached(imdbs));
	});

	// 2) Live FileList searches (1 API call each) only for posters actually on screen,
	//    once they've stayed there briefly – scrolling past titles costs nothing.
	//    With "Only on FileList" on, unknown titles are hidden, so check everything loaded instead.
	const visible = new Set<string>();
	let tick = $state(0);
	let io: IntersectionObserver | undefined;

	function observe(el: HTMLElement, imdb: string | null) {
		if (!imdb) return;
		el.dataset.imdb = imdb;
		io?.observe(el);
		return {
			destroy() {
				io?.unobserve(el);
				visible.delete(imdb);
			}
		};
	}

	$effect.pre(() => {
		io = new IntersectionObserver(
			(entries) => {
				for (const e of entries) {
					const id = (e.target as HTMLElement).dataset.imdb!;
					if (e.isIntersecting) visible.add(id);
					else visible.delete(id);
				}
				tick++;
			},
			{ threshold: 0.5 }
		);
		return () => io?.disconnect();
	});

	$effect(() => {
		void tick;
		const auto = prefs.autoCheck;
		const all = filtering;
		const loaded = items.map((i) => i.imdb).filter((x): x is string => !!x);
		// Off by default: badges come from the free cache, and opening a title searches FileList.
		// Turning "Only on FileList" on is an explicit request, so it checks what's loaded.
		if (!flOn || (!auto && !all)) return;
		const ctrl = new AbortController();
		const t = setTimeout(() => {
			const targets = all ? loaded : [...visible];
			if (targets.length) void checkLive(targets, ctrl.signal);
		}, 700);
		return () => {
			clearTimeout(t);
			ctrl.abort();
		};
	});

	// Infinite scroll (disabled while filtering so it can't page through everything).
	let sentinel = $state<HTMLElement>();
	$effect(() => {
		const el = sentinel;
		void loading;
		void items.length;
		if (!el || !onmore || filtering) return;
		const io = new IntersectionObserver(
			(entries) => {
				if (entries[0]?.isIntersecting && hasMore && !loading) onmore?.();
			},
			{ rootMargin: '800px 0px' }
		);
		io.observe(el);
		return () => io.disconnect();
	});
</script>

<div class="grid">
	{#each shown as item (item.type + item.id)}
		<div class="cell" use:observe={item.imdb}>
			<PosterCard
				{item}
				avail={item.imdb ? availability.get(item.imdb) : undefined}
				checking={!!item.imdb && checking.has(item.imdb)}
				onopen={() => openTitle(item.type, item.id)}
			/>
		</div>
	{/each}
	{#if loading}
		{#each Array(12) as _, i (i)}
			<div class="ph">
				<div class="skeleton poster"></div>
				<div class="skeleton line"></div>
			</div>
		{/each}
	{/if}
</div>

{#if !loading && !shown.length}
	<div class="empty">
		{#if !hidden}
			{empty}
		{:else if busy}
			Checking FileList… {hidden} title{hidden === 1 ? '' : 's'} waiting.
		{:else}
			{hidden} title{hidden === 1 ? '' : 's'} hidden by “Only on FileList”{unchecked
				? ` – ${unchecked} not checked yet (automatic checks may be paused for this hour)`
				: ''}.
		{/if}
		{#if hidden}
			<div><button class="btn sm" onclick={() => (prefs.onlyAvailable = false)}>Show all</button></div>
		{/if}
	</div>
{:else if filtering && hidden > 0}
	<p class="hint">
		{hidden} hidden – {hidden - unchecked} not on FileList{unchecked ? `, ${unchecked} not checked yet` : ''}.
		<button class="linkbtn" onclick={() => (prefs.onlyAvailable = false)}>Show all</button>
	</p>
{/if}

{#if hasMore}
	<div bind:this={sentinel} class="more">
		{#if filtering || !loading}
			<button class="btn" onclick={() => onmore?.()} disabled={loading}>Load more</button>
		{/if}
	</div>
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));
		gap: 28px 18px;
	}
	@media (max-width: 600px) {
		.grid { grid-template-columns: repeat(auto-fill, minmax(118px, 1fr)); gap: 18px 12px; }
	}
	.cell { display: flex; flex-direction: column; min-width: 0; }
	.ph { display: flex; flex-direction: column; gap: 8px; }
	.ph .poster { aspect-ratio: 2 / 3; border-radius: var(--radius); }
	.ph .line { height: 14px; width: 70%; border-radius: 4px; }
	.more { display: flex; justify-content: center; padding: 32px 0; min-height: 40px; }
	.hint { text-align: center; color: var(--muted); font-size: 13px; margin: 24px 0 0; }
	.empty .btn { margin-top: 12px; }
	.linkbtn { background: none; border: 0; padding: 0; margin-left: 6px; color: var(--accent); cursor: pointer; font: inherit; }
</style>

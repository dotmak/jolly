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

<div class="grid grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-x-4.5 gap-y-7 max-[600px]:grid-cols-[repeat(auto-fill,minmax(118px,1fr))] max-[600px]:gap-x-3 max-[600px]:gap-y-4.5">
	{#each shown as item (item.type + item.id)}
		<div class="flex min-w-0 animate-fade-up flex-col" use:observe={item.imdb}>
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
			<div class="flex flex-col gap-2">
				<div class="skeleton aspect-2/3 rounded-md"></div>
				<div class="skeleton h-3.5 w-[70%] rounded-[4px]"></div>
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
			<div><button class="btn sm mt-3" onclick={() => (prefs.onlyAvailable = false)}>Show all</button></div>
		{/if}
	</div>
{:else if filtering && hidden > 0}
	<p class="mt-6 text-center text-[13px] text-muted">
		{hidden} hidden – {hidden - unchecked} not on FileList{unchecked ? `, ${unchecked} not checked yet` : ''}.
		<button class="ml-1.5 text-accent hover:underline" onclick={() => (prefs.onlyAvailable = false)}>Show all</button>
	</p>
{/if}

{#if hasMore}
	<div bind:this={sentinel} class="flex min-h-10 justify-center py-8">
		{#if filtering || !loading}
			<button class="btn" onclick={() => onmore?.()} disabled={loading}>Load more</button>
		{/if}
	</div>
{/if}


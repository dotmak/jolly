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
		empty = 'Nothing found.'
	}: {
		items: MediaItem[];
		loading?: boolean;
		hasMore?: boolean;
		onmore?: () => void;
		empty?: string;
	} = $props();

	const flOn = $derived(app.status?.configured.filelist ?? false);
	const filtering = $derived(prefs.onlyAvailable && flOn);
	const shown = $derived(
		filtering ? items.filter((i) => i.imdb && availability.get(i.imdb)?.state === 'yes') : items
	);
	const hidden = $derived(items.length - shown.length);

	// Fill in FileList availability: cached first (free), then live searches within the budget.
	$effect(() => {
		const imdbs = items.map((i) => i.imdb).filter((x): x is string => !!x);
		const enabled = flOn;
		const auto = prefs.autoCheck;
		if (!enabled || !imdbs.length) return;
		const ctrl = new AbortController();
		untrack(() => {
			void (async () => {
				await loadCached(imdbs);
				if (auto && !ctrl.signal.aborted) await checkLive(imdbs, ctrl.signal);
			})();
		});
		return () => ctrl.abort();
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
		<PosterCard
			{item}
			avail={item.imdb ? availability.get(item.imdb) : undefined}
			checking={!!item.imdb && checking.has(item.imdb)}
			onopen={() => openTitle(item.type, item.id)}
		/>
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
		{hidden ? `${hidden} title${hidden === 1 ? '' : 's'} hidden by “Only on FileList”.` : empty}
	</div>
{:else if filtering && hidden > 0}
	<p class="hint">{hidden} hidden – not on FileList or not checked yet.</p>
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
	.ph { display: flex; flex-direction: column; gap: 8px; }
	.ph .poster { aspect-ratio: 2 / 3; border-radius: var(--radius); }
	.ph .line { height: 14px; width: 70%; border-radius: 4px; }
	.more { display: flex; justify-content: center; padding: 32px 0; min-height: 40px; }
	.hint { text-align: center; color: var(--muted); font-size: 13px; margin: 24px 0 0; }
</style>

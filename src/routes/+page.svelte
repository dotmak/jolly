<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { api } from '$lib/api';
	import { ChevronDown } from '@lucide/svelte';
	import MediaGrid from '$lib/components/MediaGrid.svelte';
	import ProviderPicker from '$lib/components/ProviderPicker.svelte';
	import Switch from '$lib/components/Switch.svelte';
	import { app } from '$lib/state/app.svelte';
	import { prefs } from '$lib/state/prefs.svelte';
	import type { DiscoverType, Genre, MediaItem, Paged, Provider, SortKey } from '$lib/types';

	const ALL_LABEL = 'All on EXT.to';
	const SORTS: Record<DiscoverType, { key: SortKey; label: string }[]> = {
		tv: [
			{ key: 'all', label: ALL_LABEL },
			{ key: 'popular', label: 'Popular' },
			{ key: 'airing', label: 'New episodes' },
			{ key: 'new', label: 'New series' },
			{ key: 'top', label: 'Top rated' },
			{ key: 'trending', label: 'Trending' }
		],
		movie: [
			{ key: 'all', label: ALL_LABEL },
			{ key: 'popular', label: 'Popular' },
			{ key: 'new', label: 'New releases' },
			{ key: 'top', label: 'Top rated' },
			{ key: 'trending', label: 'Trending' }
		],
		all: [
			{ key: 'all', label: ALL_LABEL },
			{ key: 'popular', label: 'Popular' },
			{ key: 'new', label: 'New' },
			{ key: 'top', label: 'Top rated' },
			{ key: 'trending', label: 'Trending' }
		]
	};
	const RATINGS = [0, 6, 7, 8];
	const NOUN: Record<DiscoverType, string> = { tv: 'series', movie: 'movies', all: 'titles' };

	let providers = $state<Provider[]>([]);
	let defaults = $state<number[]>([]);
	let ready = $state(false);
	let genres = $state<Record<DiscoverType, Genre[]>>({ tv: [], movie: [], all: [] });

	let items = $state<MediaItem[]>([]);
	let pageNo = $state(0);
	let totalPages = $state(1);
	let totalResults = $state<number | null>(null);
	/** "All on EXT.to": titles still being matched to TMDB in the background */
	let pending = $state(0);
	let loading = $state(false);
	let error = $state<string | null>(null);

	const selected = $derived(prefs.providers ?? defaults);
	// "New episodes" only exists for series
	const sort = $derived(SORTS[prefs.type].some((s) => s.key === prefs.sort[prefs.type]) ? prefs.sort[prefs.type] : 'popular');
	const genre = $derived(prefs.genre[prefs.type]);
	const trending = $derived(sort === 'trending');
	const extOn = $derived(app.status?.configured.ext ?? false);
	const providerNames = $derived(
		providers.filter((p) => selected.includes(p.id)).map((p) => p.name)
	);

	onMount(async () => {
		try {
			const r = await api<{ providers: Provider[]; defaults: number[] }>('/api/tmdb/providers');
			providers = r.providers;
			defaults = r.defaults;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			ready = true;
		}
	});

	$effect(() => {
		const t = prefs.type;
		untrack(() => {
			if (genres[t].length) return;
			api<Genre[]>(`/api/tmdb/genres?type=${t}`)
				.then((g) => (genres[t] = g))
				.catch(() => {});
		});
	});

	let req = 0;
	async function load(reset: boolean) {
		const my = ++req;
		if (reset) {
			items = [];
			pageNo = 0;
			totalPages = 1;
			error = null;
		}
		loading = true;
		try {
			const q = new URLSearchParams({ type: prefs.type, sort, page: String(pageNo + 1) });
			if (!trending && selected.length) q.set('providers', selected.join(','));
			if (!trending && genre) q.set('genre', String(genre));
			if (prefs.minRating) q.set('minRating', String(prefs.minRating));
			const r = await api<Paged<MediaItem> & { pending?: number }>(`/api/tmdb/discover?${q}`);
			if (my !== req) return;
			const seen = new Set(items.map((i) => i.type + i.id));
			items.push(...r.results.filter((i) => !seen.has(i.type + i.id)));
			pending = r.pending ?? 0;
			pageNo = r.page;
			totalPages = r.totalPages;
			totalResults = r.totalResults ?? null;
		} catch (e) {
			if (my === req) error = e instanceof Error ? e.message : String(e);
		} finally {
			if (my === req) loading = false;
		}
	}

	$effect(() => {
		if (!ready) return;
		void [prefs.type, sort, genre, prefs.minRating, selected.join(',')];
		untrack(() => load(true));
	});

	let moreOpen = $state(false);
	const moreCount = $derived((genre ? 1 : 0) + (prefs.providers?.length ? 1 : 0) + (prefs.onlyAvailable ? 1 : 0));
	/** phones: everything in the "Other filters" panel (the genre has its own dropdown there) */
	const otherCount = $derived((prefs.providers?.length ? 1 : 0) + (prefs.onlyAvailable ? 1 : 0));
	/** shared look of the phone dropdowns: equal width, no extra gaps */
	const dd = 'w-full min-w-0 truncate';
	/** the "Other filters" button: same frame as the dropdowns */
	const ddBtn =
		'flex h-9 w-full min-w-0 items-center justify-between gap-1 rounded-sm border border-line-strong bg-elev px-3 text-left text-fg transition-colors outline-none focus-visible:border-accent [@media(pointer:coarse)]:h-10 [@media(pointer:coarse)]:text-[16px]';

	function setType(t: DiscoverType) {
		prefs.type = t;
	}
	function setSort(s: SortKey) {
		prefs.sort[prefs.type] = s;
	}
</script>

<section class="mt-4 mb-5 flex flex-col gap-2.5 max-[700px]:mt-3">
	<div class="flex flex-wrap items-center gap-2.5">
		<div class="seg max-[700px]:w-full max-[700px]:*:flex-1">
			<button class:active={prefs.type === 'tv'} onclick={() => setType('tv')}>Series</button>
			<button class:active={prefs.type === 'movie'} onclick={() => setType('movie')}>Movies</button>
			<button class:active={prefs.type === 'all'} onclick={() => setType('all')}>All</button>
		</div>
		<!-- desktop / TV: sort chips -->
		<div class="flex gap-1.5 overflow-x-auto [scrollbar-width:none] *:shrink-0 max-[700px]:hidden">
			{#each SORTS[prefs.type] as s (s.key)}
				<button class="chip" class:active={sort === s.key} onclick={() => setSort(s.key)}>{s.label}</button>
			{/each}
		</div>
	</div>

	<!-- phones: four dropdowns, two per row, each filling half the width -->
	<div class="hidden grid-cols-2 gap-2 max-[700px]:grid">
		<select class={dd} value={sort} onchange={(e) => setSort(e.currentTarget.value as SortKey)} aria-label="Sort">
			{#each SORTS[prefs.type] as s (s.key)}
				<option value={s.key}>{s.label}</option>
			{/each}
		</select>
		<select class={dd} value={prefs.minRating} onchange={(e) => (prefs.minRating = Number(e.currentTarget.value))} aria-label="Minimum rating">
			{#each RATINGS as r (r)}
				<option value={r}>{r ? `★ ${r}+ rating` : 'Any rating'}</option>
			{/each}
		</select>
		<select
			class={dd}
			value={genre ?? ''}
			onchange={(e) => (prefs.genre[prefs.type] = Number(e.currentTarget.value) || null)}
			disabled={trending}
			aria-label="Genre"
		>
			<option value="">All genres</option>
			{#each genres[prefs.type] as g (g.id)}
				<option value={g.id}>{g.name}</option>
			{/each}
		</select>
		<button class={[ddBtn, (moreOpen || otherCount > 0) && 'border-accent!']} onclick={() => (moreOpen = !moreOpen)} aria-expanded={moreOpen}>
			<span class="min-w-0 truncate">Other filters{otherCount ? ` · ${otherCount}` : ''}</span>
			<ChevronDown size={16} class="shrink-0 text-muted transition-transform duration-200 {moreOpen ? 'rotate-180' : ''}" />
		</button>
	</div>

	<!-- desktop / TV: rating chips + the filters panel toggle -->
	<div class="flex items-center gap-1.5 max-[700px]:hidden">
		<div class="flex min-w-0 flex-1 gap-1.5 overflow-x-auto [scrollbar-width:none] *:shrink-0" role="group" aria-label="Minimum rating">
			{#each RATINGS as r (r)}
				<button class="chip sm" class:active={prefs.minRating === r} onclick={() => (prefs.minRating = r)}>
					{r ? `★ ${r}+` : 'Any'}
				</button>
			{/each}
		</div>
		<button
			class="chip sm shrink-0"
			class:active={moreOpen || moreCount > 0}
			onclick={() => (moreOpen = !moreOpen)}
			aria-expanded={moreOpen}
		>Filters{moreCount ? ` · ${moreCount}` : ''} {moreOpen ? '▴' : '▾'}</button>
	</div>
	{#if moreOpen}
		<div class="flex flex-col gap-3 rounded-lg border border-line bg-surface p-3.5">
			<!-- on phones the genre has its own dropdown above -->
			<select
				class="w-full sm:w-64 max-[700px]:hidden"
				value={genre ?? ''}
				onchange={(e) => (prefs.genre[prefs.type] = Number(e.currentTarget.value) || null)}
				disabled={trending}
				aria-label="Genre"
			>
				<option value="">All genres</option>
				{#each genres[prefs.type] as g (g.id)}
					<option value={g.id}>{g.name}</option>
				{/each}
			</select>
			{#if providers.length}
				<ProviderPicker {providers} featured={defaults} {selected} disabled={trending} onchange={(ids) => (prefs.providers = ids)} />
			{/if}
			<div class="flex flex-wrap gap-x-5 gap-y-2.5">
				<Switch bind:checked={prefs.onlyAvailable} label="Only on EXT.to" disabled={!extOn} />
				<Switch bind:checked={prefs.autoCheck} label="Auto-check EXT.to" disabled={!extOn} />
			</div>
		</div>
	{/if}
</section>

{#if error}
	<div class="error-box mb-5">{error}</div>
{/if}
{#if sort === 'all' && !loading && pending}
	<p class="mb-4 text-[12.5px] text-muted"><b>{pending.toLocaleString()} more being added</b> – reload in a minute.</p>
{/if}

<MediaGrid
	{items}
	{loading}
	hasMore={pageNo < totalPages}
	onmore={() => load(false)}
	empty="No titles match these filters."
/>


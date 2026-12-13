<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { api } from '$lib/api';
	import MediaGrid from '$lib/components/MediaGrid.svelte';
	import ProviderPicker from '$lib/components/ProviderPicker.svelte';
	import Switch from '$lib/components/Switch.svelte';
	import { app } from '$lib/state/app.svelte';
	import { prefs } from '$lib/state/prefs.svelte';
	import type { DiscoverType, Genre, MediaItem, Paged, Provider, SortKey } from '$lib/types';

	const ALL_LABEL = 'All on FileList';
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
	/** "All on FileList": titles still being matched to TMDB in the background */
	let pending = $state(0);
	let loading = $state(false);
	let error = $state<string | null>(null);

	const selected = $derived(prefs.providers ?? defaults);
	// "New episodes" only exists for series
	const sort = $derived(SORTS[prefs.type].some((s) => s.key === prefs.sort[prefs.type]) ? prefs.sort[prefs.type] : 'popular');
	const genre = $derived(prefs.genre[prefs.type]);
	const trending = $derived(sort === 'trending');
	const flOn = $derived(app.status?.configured.filelist ?? false);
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

	function setType(t: DiscoverType) {
		prefs.type = t;
	}
	function setSort(s: SortKey) {
		prefs.sort[prefs.type] = s;
	}
</script>

<div class="page-head">
	<div>
		<h1>Discover</h1>
		<p>
			{#if trending}
				Trending this week across all platforms
			{:else if sort === 'all'}
				{totalResults !== null ? totalResults.toLocaleString() : ''} {NOUN[prefs.type]} seen on FileList
				{#if providerNames.length}· on {providerNames.slice(0, 4).join(', ')}{providerNames.length > 4 ? ` +${providerNames.length - 4}` : ''}{/if}
				· most popular first
			{:else if providerNames.length}
				{SORTS[prefs.type].find((s) => s.key === sort)?.label} on {providerNames.slice(0, 4).join(', ')}{providerNames.length > 4 ? ` +${providerNames.length - 4}` : ''} · {app.status?.region ?? ''}
			{:else}
				{SORTS[prefs.type].find((s) => s.key === sort)?.label} on all platforms
			{/if}
		</p>
	</div>
	<div class="flex flex-wrap gap-5">
		<Switch
			bind:checked={prefs.onlyAvailable}
			label="Only on FileList"
			disabled={!flOn}
			title="Hide titles that aren't on FileList. Checks every loaded title (1 API call each, results kept 3 days), so it shows fewer titles and uses more requests."
		/>
		<Switch
			bind:checked={prefs.autoCheck}
			label="Auto-check FileList"
			disabled={!flOn}
			title="Off: badges show what's already known for free, and opening a title checks FileList. On: also search FileList for titles on screen (1 API call each, results kept 3 days, at most {app.status?.rate?.autoLimit ?? 50} calls per hour)."
		/>
	</div>
</div>

<section class="mb-6.5 flex flex-col gap-3.5 border-b border-line pb-5.5 max-sm:mb-5 max-sm:gap-3 max-sm:pb-4">
	<div class="flex flex-wrap items-center gap-3">
		<div class="seg shrink-0">
			<button class:active={prefs.type === 'tv'} onclick={() => setType('tv')}>Series</button>
			<button class:active={prefs.type === 'movie'} onclick={() => setType('movie')}>Movies</button>
			<button class:active={prefs.type === 'all'} onclick={() => setType('all')}>All</button>
		</div>
		<div class="flex flex-wrap gap-1.5 max-sm:order-last max-sm:-mx-3.5 max-sm:w-[calc(100%+28px)] max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-3.5 max-sm:[scrollbar-width:none]">
			{#each SORTS[prefs.type] as s (s.key)}
				<button class="chip" class:active={sort === s.key} onclick={() => setSort(s.key)}>{s.label}</button>
			{/each}
		</div>
		<span class="flex-1 max-sm:hidden"></span>
		<select
			class="max-sm:h-10.5 max-sm:min-w-0 max-sm:flex-1"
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
	</div>
	<div class="flex flex-wrap items-center gap-3 max-sm:gap-2.5">
		<div class="flex flex-wrap gap-1.5 max-sm:-mx-3.5 max-sm:w-[calc(100%+28px)] max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-3.5 max-sm:[scrollbar-width:none]" role="group" aria-label="Minimum rating">
			{#each RATINGS as r (r)}
				<button
					class="chip sm"
					class:active={prefs.minRating === r}
					onclick={() => (prefs.minRating = r)}
					title="IMDb rating (TMDB for titles IMDb hasn't rated yet)"
				>
					{r ? `IMDb ${r}+` : 'Any rating'}
				</button>
			{/each}
		</div>
	</div>
	{#if providers.length}
		<ProviderPicker {providers} featured={defaults} {selected} disabled={trending} onchange={(ids) => (prefs.providers = ids)} />
	{/if}
</section>

{#if error}
	<div class="error-box mb-5">{error}</div>
{/if}
{#if sort === 'all' && !loading}
	<p class="-mt-2.5 mb-5 text-[12.5px] text-muted">
		Built from FileList uploads the app has already seen (the background poll + your searches), so it costs no FileList API calls and grows over time.
		{#if pending}<b>{pending.toLocaleString()} more being added</b> – reload in a minute.{/if}
	</p>
{/if}

<MediaGrid
	{items}
	{loading}
	hasMore={pageNo < totalPages}
	onmore={() => load(false)}
	empty="No titles match these filters."
/>


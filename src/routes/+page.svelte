<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { api } from '$lib/api';
	import MediaGrid from '$lib/components/MediaGrid.svelte';
	import ProviderPicker from '$lib/components/ProviderPicker.svelte';
	import Switch from '$lib/components/Switch.svelte';
	import { app } from '$lib/state/app.svelte';
	import { prefs } from '$lib/state/prefs.svelte';
	import type { Genre, MediaItem, MediaType, Paged, Provider, SortKey } from '$lib/types';

	const SORTS: Record<MediaType, { key: SortKey; label: string }[]> = {
		tv: [
			{ key: 'all', label: 'All' },
			{ key: 'popular', label: 'Popular' },
			{ key: 'airing', label: 'New episodes' },
			{ key: 'new', label: 'New series' },
			{ key: 'top', label: 'Top rated' },
			{ key: 'trending', label: 'Trending' }
		],
		movie: [
			{ key: 'all', label: 'All' },
			{ key: 'popular', label: 'Popular' },
			{ key: 'new', label: 'New releases' },
			{ key: 'top', label: 'Top rated' },
			{ key: 'trending', label: 'Trending' }
		]
	};

	let providers = $state<Provider[]>([]);
	let defaults = $state<number[]>([]);
	let ready = $state(false);
	let genres = $state<Record<MediaType, Genre[]>>({ tv: [], movie: [] });

	let items = $state<MediaItem[]>([]);
	let pageNo = $state(0);
	let totalPages = $state(1);
	let totalResults = $state<number | null>(null);
	let loading = $state(false);
	let error = $state<string | null>(null);

	const selected = $derived(prefs.providers ?? defaults);
	const sort = $derived(prefs.sort[prefs.type]);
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
			const r = await api<Paged<MediaItem>>(`/api/tmdb/discover?${q}`);
			if (my !== req) return;
			const seen = new Set(items.map((i) => i.id));
			items.push(...r.results.filter((i) => !seen.has(i.id)));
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
		void [prefs.type, sort, genre, selected.join(',')];
		untrack(() => load(true));
	});

	function setType(t: MediaType) {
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
				{totalResults !== null ? `${totalResults.toLocaleString()} ${prefs.type === 'tv' ? 'series' : 'movies'}` : 'Everything'}
				on {providerNames.length ? `${providerNames.slice(0, 4).join(', ')}${providerNames.length > 4 ? ` +${providerNames.length - 4}` : ''}` : 'all platforms'}
				· A–Z · {app.status?.region ?? ''}
			{:else if providerNames.length}
				{SORTS[prefs.type].find((s) => s.key === sort)?.label} on {providerNames.slice(0, 4).join(', ')}{providerNames.length > 4 ? ` +${providerNames.length - 4}` : ''} · {app.status?.region ?? ''}
			{:else}
				{SORTS[prefs.type].find((s) => s.key === sort)?.label} on all platforms
			{/if}
		</p>
	</div>
	<div class="toggles">
		<Switch
			bind:checked={prefs.onlyAvailable}
			label="Only on FileList"
			disabled={!flOn}
			title="Hide titles that are not (yet known to be) on FileList"
		/>
		<Switch
			bind:checked={prefs.autoCheck}
			label="Auto-check FileList"
			disabled={!flOn}
			title="Search FileList for titles on screen (1 API call each, results kept 3 days). Uses at most {app.status?.rate?.autoLimit ?? 50} calls per hour."
		/>
	</div>
</div>

<section class="toolbar">
	<div class="row">
		<div class="seg">
			<button class:active={prefs.type === 'tv'} onclick={() => setType('tv')}>Series</button>
			<button class:active={prefs.type === 'movie'} onclick={() => setType('movie')}>Movies</button>
		</div>
		<div class="sorts">
			{#each SORTS[prefs.type] as s (s.key)}
				<button class="chip" class:active={sort === s.key} onclick={() => setSort(s.key)}>{s.label}</button>
			{/each}
		</div>
		<span class="spacer"></span>
		<select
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
	{#if providers.length}
		<ProviderPicker {providers} featured={defaults} {selected} disabled={trending} onchange={(ids) => (prefs.providers = ids)} />
	{/if}
</section>

{#if error}
	<div class="error-box">{error}</div>
{/if}

<MediaGrid
	{items}
	{loading}
	hasMore={pageNo < totalPages}
	onmore={() => load(false)}
	empty="No titles match these filters."
/>

<style>
	.toggles { display: flex; gap: 20px; flex-wrap: wrap; }
	.toolbar {
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding-bottom: 22px;
		margin-bottom: 26px;
		border-bottom: 1px solid var(--border);
	}
	.row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
	.sorts { display: flex; flex-wrap: wrap; gap: 6px; }
	.spacer { flex: 1; }
	.error-box { margin-bottom: 20px; }
</style>

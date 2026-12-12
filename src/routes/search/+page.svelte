<script lang="ts">
	import { untrack } from 'svelte';
	import { api } from '$lib/api';
	import { Search, X } from '@lucide/svelte';
	import { slide } from 'svelte/transition';
	import MediaGrid from '$lib/components/MediaGrid.svelte';
	import TorrentList from '$lib/components/TorrentList.svelte';
	import { app, updateRate } from '$lib/state/app.svelte';
	import { search } from '$lib/state/search.svelte';
	import type { MediaItem, Paged, SearchResponse } from '$lib/types';

	let loading = $state(false);
	let error = $state<string | null>(null);
	let flLoading = $state(false);
	let flError = $state<string | null>(null);
	const flOn = $derived(app.status?.configured.filelist ?? false);

	let req = 0;
	async function run(term: string, more = false) {
		const my = ++req;
		if (!term) {
			search.items = [];
			search.ran = '';
			return;
		}
		if (!more) {
			search.items = [];
			search.page = 0;
		}
		loading = true;
		error = null;
		try {
			const r = await api<Paged<MediaItem>>(
				`/api/tmdb/search?q=${encodeURIComponent(term)}&page=${search.page + 1}`
			);
			if (my !== req) return;
			const seen = new Set(search.items.map((i) => `${i.type}${i.id}`));
			search.items.push(...r.results.filter((i) => !seen.has(`${i.type}${i.id}`)));
			search.page = r.page;
			search.totalPages = r.totalPages;
			search.ran = term;
		} catch (e) {
			if (my === req) error = e instanceof Error ? e.message : String(e);
		} finally {
			if (my === req) loading = false;
		}
	}

	$effect(() => {
		const term = search.q.trim();
		if (term === untrack(() => search.ran)) return;
		const t = setTimeout(() => run(term), 350);
		return () => clearTimeout(t);
	});

	async function searchFileList() {
		const term = search.q.trim();
		if (!term) return;
		flLoading = true;
		flError = null;
		try {
			search.fl = await api<SearchResponse>(`/api/filelist/search?q=${encodeURIComponent(term)}&kind=all`);
			search.flQuery = term;
			updateRate(search.fl.rate);
		} catch (e) {
			flError = e instanceof Error ? e.message : String(e);
		} finally {
			flLoading = false;
		}
	}
</script>

<div class="page-head">
	<div>
		<h1>Search</h1>
		<p>Find any movie or series, then check FileList for it.</p>
	</div>
</div>

<div
	class="mb-7 flex items-center gap-3 rounded-md border border-line-strong bg-elev pr-1.5 pl-4 text-muted transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[0_0_0_4px_var(--color-accent-soft)] focus-within:text-fg-2"
>
	<Search size={18} />
	<!-- svelte-ignore a11y_autofocus -->
	<input
		type="search"
		class="h-13! flex-1 border-0! bg-transparent! p-0! text-base text-fg"
		placeholder="Title of a movie or series…" bind:value={search.q} autofocus />
	{#if flOn}
		<button class="btn" onclick={searchFileList} disabled={!search.q.trim() || flLoading} title="Raw name search on FileList (uses 1 API call)">
			{#if flLoading}<span class="spinner"></span>{/if}
			Search FileList by name
		</button>
	{/if}
</div>

{#if flError}<div class="error-box mb-5">{flError}</div>{/if}

{#if search.fl}
	<section class="mb-8 rounded-md border border-line bg-surface p-4.5" transition:slide={{ duration: 200 }}>
		<div class="mb-3.5 flex items-center justify-between">
			<h2 class="text-base font-bold">FileList results for “{search.flQuery}”</h2>
			<button class="btn ghost sm" onclick={() => (search.fl = null)}><X size={14} /> Close</button>
		</div>
		<TorrentList torrents={search.fl.torrents} />
	</section>
{/if}

{#if error}<div class="error-box mb-5">{error}</div>{/if}

{#if search.q.trim() || search.items.length}
	<MediaGrid
		items={search.items}
		{loading}
		filter={false}
		hasMore={search.page < search.totalPages}
		onmore={() => run(search.ran, true)}
		empty={search.ran ? `No results for “${search.ran}”.` : ''}
	/>
{:else}
	<div class="empty">Start typing to search TMDB.</div>
{/if}


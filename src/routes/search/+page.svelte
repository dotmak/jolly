<script lang="ts">
	import { untrack } from 'svelte';
	import { api } from '$lib/api';
	import Icon from '$lib/components/Icon.svelte';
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

<div class="searchbar">
	<Icon name="search" size={18} />
	<!-- svelte-ignore a11y_autofocus -->
	<input type="search" placeholder="Title of a movie or series…" bind:value={search.q} autofocus />
	{#if flOn}
		<button class="btn" onclick={searchFileList} disabled={!search.q.trim() || flLoading} title="Raw name search on FileList (uses 1 API call)">
			{#if flLoading}<span class="spinner"></span>{/if}
			Search FileList by name
		</button>
	{/if}
</div>

{#if flError}<div class="error-box">{flError}</div>{/if}

{#if search.fl}
	<section class="raw">
		<div class="raw-head">
			<h2>FileList results for “{search.flQuery}”</h2>
			<button class="btn ghost sm" onclick={() => (search.fl = null)}><Icon name="x" size={14} /> Close</button>
		</div>
		<TorrentList torrents={search.fl.torrents} />
	</section>
{/if}

{#if error}<div class="error-box">{error}</div>{/if}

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

<style>
	.searchbar {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 0 6px 0 16px;
		margin-bottom: 28px;
		border-radius: var(--radius);
		border: 1px solid var(--border-strong);
		background: var(--bg-elev);
		color: var(--muted);
	}
	.searchbar:focus-within { border-color: var(--accent); }
	.searchbar input { flex: 1; border: 0; background: transparent; height: 52px; font-size: 16px; padding: 0; }
	.raw {
		margin-bottom: 32px;
		padding: 18px;
		border-radius: var(--radius);
		background: var(--surface);
		border: 1px solid var(--border);
	}
	.raw-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
	.raw-head h2 { margin: 0; font-size: 16px; }
	.error-box { margin-bottom: 20px; }
</style>

<script lang="ts">
	import { untrack } from 'svelte';
	import { api } from '$lib/api';
	import { ago } from '$lib/format';
	import { RefreshCw } from '@lucide/svelte';
	import TorrentList from '$lib/components/TorrentList.svelte';
	import { openTitle } from '$lib/nav';
	import { app, updateRate } from '$lib/state/app.svelte';
	import { prefs } from '$lib/state/prefs.svelte';
	import type { LatestGroup, LatestResponse } from '$lib/types';

	let data = $state<LatestResponse | null>(null);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let query = $state('');
	const flOn = $derived(app.status?.configured.filelist ?? false);

	let req = 0;
	async function load(refresh = false) {
		const my = ++req;
		loading = true;
		error = null;
		if (!refresh) data = null;
		try {
			const r = await api<LatestResponse>(
				`/api/filelist/latest?kind=${prefs.latestKind}${refresh ? '&refresh=1' : ''}`
			);
			if (my !== req) return;
			data = r;
			updateRate(r.rate);
		} catch (e) {
			if (my === req) error = e instanceof Error ? e.message : String(e);
		} finally {
			if (my === req) loading = false;
		}
	}

	$effect(() => {
		void prefs.latestKind;
		if (!flOn) return;
		untrack(() => load());
	});

	const groups = $derived.by(() => {
		const q = query.trim().toLowerCase();
		const list = data?.groups ?? [];
		if (!q) return list;
		return list.filter(
			(g) =>
				g.media?.title.toLowerCase().includes(q) ||
				g.torrents.some((t) => t.name.toLowerCase().includes(q))
		);
	});

	const titleOf = (g: LatestGroup) => g.media?.title ?? g.torrents[0]?.name ?? 'Unknown';
</script>

<div class="page-head">
	<div>
		<h1>New on FileList</h1>
		<p>
			The latest 100 uploads, grouped by title.
			{#if data}Updated {ago(data.fetchedAt)}.{/if}
		</p>
	</div>
	<div class="flex flex-wrap items-center gap-2.5">
		<div class="seg">
			<button class:active={prefs.latestKind === 'tv'} onclick={() => (prefs.latestKind = 'tv')}>Series</button>
			<button class:active={prefs.latestKind === 'movie'} onclick={() => (prefs.latestKind = 'movie')}>Movies</button>
		</div>
		<input type="search" class="w-45" placeholder="Filter…" bind:value={query} />
		<button class="btn" onclick={() => load(true)} disabled={loading || !flOn} title="Fetch again (uses 1 API call)">
			{#if loading}<span class="spinner"></span>{:else}<RefreshCw size={15} />{/if} Refresh
		</button>
	</div>
</div>

{#if !flOn}
	<div class="empty">Configure FileList credentials to see new uploads.</div>
{:else if error}
	<div class="error-box">{error}</div>
{:else if !data}
	<div class="flex flex-col gap-3.5">
		{#each Array(6) as _, i (i)}<div class="skeleton h-37.5 rounded-md"></div>{/each}
	</div>
{:else}
	{#if data.warning}<div class="mb-3.5 rounded-sm bg-amber-soft px-3.5 py-2.5 text-amber">{data.warning}</div>{/if}
	<div class="flex flex-col gap-3.5">
		{#each groups as g (g.key)}
			<article
				class="grid animate-fade-up grid-cols-[92px_minmax(0,1fr)] gap-4.5 rounded-md border border-line bg-surface p-4 max-[600px]:grid-cols-[64px_minmax(0,1fr)] max-[600px]:gap-3 max-[600px]:p-3"
			>
				{#if g.media}
					<button class="group self-start overflow-hidden rounded-sm" onclick={() => g.media && openTitle(g.media.type, g.media.id)} aria-label="Open {titleOf(g)}">
						{#if g.media.poster}<img
								class="aspect-2/3 w-full object-cover transition-transform duration-300 group-hover:scale-105"
								src={g.media.poster}
								alt=""
								loading="lazy"
							/>{:else}<div class="aspect-2/3 w-full bg-surface-2"></div>{/if}
					</button>
				{:else}
					<div class="aspect-2/3 w-full self-start rounded-sm bg-surface-2"></div>
				{/if}
				<div class="flex min-w-0 flex-col gap-2">
					<header class="flex flex-wrap items-center gap-2.5">
						{#if g.media}
							<button class="text-left text-base font-semibold transition-colors hover:text-accent" onclick={() => g.media && openTitle(g.media.type, g.media.id)}>
								{g.media.title}{#if g.media.year}<span class="ml-[0.3em] font-normal text-muted">({g.media.year})</span>{/if}
							</button>
							{#if g.media.rating > 0}<span class="text-[12.5px] font-semibold text-[#fcd34d]">★ {g.media.rating.toFixed(1)}</span>{/if}
							{#if g.media.inLibrary}<span class="tag blue">In Jellyfin</span>{/if}
						{:else}
							<span class="text-base font-semibold text-fg-2">{g.imdb ? `IMDb ${g.imdb}` : 'No IMDb link'}</span>
						{/if}
						<span class="ml-auto text-[12.5px] text-muted">{g.torrents.length} new</span>
					</header>
					{#if g.media?.overview}<p class="line-clamp-2 text-[13px] text-muted">{g.media.overview}</p>{/if}
					<TorrentList torrents={g.torrents} mediaType={g.media?.type ?? prefs.latestKind} tmdbId={g.media?.id ?? null} compact />
				</div>
			</article>
		{:else}
			<div class="empty">Nothing matches.</div>
		{/each}
	</div>
{/if}


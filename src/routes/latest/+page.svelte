<script lang="ts">
	import { untrack } from 'svelte';
	import { api } from '$lib/api';
	import { ago } from '$lib/format';
	import Icon from '$lib/components/Icon.svelte';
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
	<div class="actions">
		<div class="seg">
			<button class:active={prefs.latestKind === 'tv'} onclick={() => (prefs.latestKind = 'tv')}>Series</button>
			<button class:active={prefs.latestKind === 'movie'} onclick={() => (prefs.latestKind = 'movie')}>Movies</button>
		</div>
		<input type="search" placeholder="Filter…" bind:value={query} />
		<button class="btn" onclick={() => load(true)} disabled={loading || !flOn} title="Fetch again (uses 1 API call)">
			{#if loading}<span class="spinner"></span>{:else}<Icon name="refresh" size={15} />{/if} Refresh
		</button>
	</div>
</div>

{#if !flOn}
	<div class="empty">Configure FileList credentials to see new uploads.</div>
{:else if error}
	<div class="error-box">{error}</div>
{:else if !data}
	<div class="list">
		{#each Array(6) as _, i (i)}<div class="skeleton ph"></div>{/each}
	</div>
{:else}
	{#if data.warning}<div class="warn">{data.warning}</div>{/if}
	<div class="list">
		{#each groups as g (g.key)}
			<article class="group">
				{#if g.media}
					<button class="poster" onclick={() => g.media && openTitle(g.media.type, g.media.id)} aria-label="Open {titleOf(g)}">
						{#if g.media.poster}<img src={g.media.poster} alt="" loading="lazy" />{:else}<div class="noimg"></div>{/if}
					</button>
				{:else}
					<div class="poster"><div class="noimg"></div></div>
				{/if}
				<div class="body">
					<header>
						{#if g.media}
							<button class="title" onclick={() => g.media && openTitle(g.media.type, g.media.id)}>
								{g.media.title}{#if g.media.year}<span class="year">({g.media.year})</span>{/if}
							</button>
							{#if g.media.rating > 0}<span class="rating">★ {g.media.rating.toFixed(1)}</span>{/if}
							{#if g.media.inLibrary}<span class="tag blue">In Jellyfin</span>{/if}
						{:else}
							<span class="title plain">{g.imdb ? `IMDb ${g.imdb}` : 'No IMDb link'}</span>
						{/if}
						<span class="muted count">{g.torrents.length} new</span>
					</header>
					{#if g.media?.overview}<p class="overview">{g.media.overview}</p>{/if}
					<TorrentList torrents={g.torrents} mediaType={g.media?.type ?? prefs.latestKind} tmdbId={g.media?.id ?? null} compact />
				</div>
			</article>
		{:else}
			<div class="empty">Nothing matches.</div>
		{/each}
	</div>
{/if}

<style>
	.actions { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
	.actions input { width: 180px; }
	.list { display: flex; flex-direction: column; gap: 14px; }
	.ph { height: 150px; border-radius: var(--radius); }
	.warn { margin-bottom: 14px; padding: 10px 14px; border-radius: var(--radius-sm); background: var(--amber-soft); color: var(--amber); }
	.group {
		display: grid;
		grid-template-columns: 92px minmax(0, 1fr);
		gap: 18px;
		padding: 16px;
		border-radius: var(--radius);
		background: var(--surface);
		border: 1px solid var(--border);
	}
	.poster { padding: 0; border: 0; background: none; cursor: pointer; align-self: start; }
	.poster img, .noimg { width: 92px; aspect-ratio: 2 / 3; object-fit: cover; border-radius: var(--radius-sm); }
	.noimg { background: var(--surface-2); }
	.body { min-width: 0; display: flex; flex-direction: column; gap: 8px; }
	header { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
	.title { padding: 0; border: 0; background: none; cursor: pointer; font-size: 16px; font-weight: 650; text-align: left; }
	.title:hover { color: var(--accent); }
	.title.plain { cursor: default; color: var(--text-2); }
	.title.plain:hover { color: var(--text-2); }
	.year { color: var(--muted); font-weight: 400; margin-left: 0.3em; }
	.rating { color: #fcd34d; font-size: 12.5px; font-weight: 600; }
	.count { margin-left: auto; font-size: 12.5px; }
	.overview {
		margin: 0;
		color: var(--muted);
		font-size: 13px;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	@media (max-width: 600px) {
		.group { grid-template-columns: 64px minmax(0, 1fr); gap: 12px; padding: 12px; }
		.poster img, .noimg { width: 64px; }
	}
</style>

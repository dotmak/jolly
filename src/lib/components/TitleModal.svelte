<script lang="ts">
	import { untrack } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { ExternalLink, RefreshCw, Search, Star, X } from '@lucide/svelte';
	import { page } from '$app/state';
	import { api, isAbort } from '$lib/api';
	import { ago, date } from '$lib/format';
	import { closeTitle } from '$lib/nav';
	import { airingSeasons } from '$lib/release';
	import { app } from '$lib/state/app.svelte';
	import { availability } from '$lib/state/availability.svelte';
	import { saveDialog } from '$lib/state/save.svelte';
	import { loadSettings, settings } from '$lib/state/settings.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { Owned, SearchResponse, TitleDetails } from '$lib/types';
	import NyaaSection from './NyaaSection.svelte';
	import OwnedSeasons from './OwnedSeasons.svelte';
	import TorrentList from './TorrentList.svelte';
	import { favoriteBusy, favoriteKey, isFavorite, toggleFavorite } from '$lib/state/favorites.svelte';

	const sel = $derived(page.state.title);
	const extOn = $derived(app.status?.configured.ext ?? false);

	let details = $state<TitleDetails | null>(null);
	let detailsError = $state<string | null>(null);
	let result = $state<SearchResponse | null>(null);
	let extLoading = $state(false);
	let extError = $state<string | null>(null);
	let activeSeason = $state<number | null>(null);
	let selectedEpisode = $state<number | null>(null);
	let searchGeneration = 0;
	let nameSearchGeneration = 0;
	let dialog = $state<HTMLElement>();
	const tvSeasons = $derived(details?.seasons.filter((season) => season.number > 0) ?? []);
	const activeSeasonInfo = $derived(tvSeasons.find((season) => season.number === activeSeason) ?? null);

	$effect(() => {
		const s = sel;
		const enabled = extOn;
		if (!s) {
			details = null;
			result = null;
			return;
		}
		const ctrl = new AbortController();
		untrack(() => load(s, enabled, ctrl.signal));
		return () => ctrl.abort();
	});

	// Lock page scroll while open.
	$effect(() => {
		if (!sel) return;
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		dialog?.focus();
		return () => {
			document.body.style.overflow = prev;
		};
	});

	async function load(s: { type: 'movie' | 'tv'; id: number }, enabled: boolean, signal: AbortSignal) {
		details = null;
		detailsError = null;
		result = null;
		extError = null;
		activeSeason = null;
		selectedEpisode = null;
		searchGeneration++;
		nameSearchGeneration++;
		nameLoading = false;
		tab = 'ext';
		tabPicked = false;
		nyaaCount = null;
		try {
			const loaded = await api<TitleDetails>(`/api/tmdb/title/${s.type}/${s.id}`, { signal });
			details = loaded;
			if (loaded.type === 'tv') activeSeason = loaded.seasons.find((season) => season.number > 0)?.number ?? null;
		} catch (e) {
			if (!isAbort(e)) detailsError = e instanceof Error ? e.message : String(e);
			return;
		}
		if (enabled && s.type === 'movie') await loadTorrents({ signal });
	}

	function searchUrl(d: TitleDetails, extra: Record<string, string> = {}) {
		const q = new URLSearchParams(
				d.imdb ? { imdb: d.imdb, kind: d.type } : { q: d.title, kind: d.type }
		);
		if (d.type === 'tv') q.set('tmdbId', String(d.id));
		for (const [k, v] of Object.entries(extra)) q.set(k, v);
		return `/api/ext/search?${q}`;
	}

	async function loadTorrents(opts: { refresh?: boolean; signal?: AbortSignal } = {}) {
		const d = details;
		if (!d) return;
		const generation = ++searchGeneration;
		nameSearchGeneration++;
		nameLoading = false;
		extLoading = true;
		extError = null;
		try {
			const extra: Record<string, string> = {};
			if (opts.refresh) extra.refresh = '1';
			if (activeSeason !== null) {
				extra.season = String(activeSeason);
				if (selectedEpisode !== null) extra.episode = String(selectedEpisode);
			}
			const r = await api<SearchResponse>(searchUrl(d, extra), { signal: opts.signal });
			if (details !== d || generation !== searchGeneration) return;
			result = r;
			if (d.imdb && r.availability) availability.set(d.imdb, r.availability);
			if (r.warning) toast(r.warning, 'info', 7000);
		} catch (e) {
			if (generation === searchGeneration && !isAbort(e)) extError = e instanceof Error ? e.message : String(e);
		} finally {
			if (details === d && generation === searchGeneration) extLoading = false;
		}
	}

	async function toggleTitleFavorite() {
		const d = details;
		if (!d) return;
		try {
			await toggleFavorite(d);
			toast(isFavorite(d.type, d.id) ? 'Added to favorites' : 'Removed from favorites', 'success');
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		}
	}

	function selectSeason(n: number) {
		activeSeason = n;
		selectedEpisode = null;
		result = null;
		extError = null;
	}

	function selectEpisode(n: number | null) {
		selectedEpisode = selectedEpisode === n ? null : n;
		result = null;
		extError = null;
	}

	// ---- tracker tabs (only when more than one tracker is turned on) -----------------------
	const tabbed = $derived(!!settings.value?.nyaa.enabled);
	let tab = $state<'ext' | 'nyaa'>('ext');
	let tabPicked = false;
	$effect(() => {
		if (!settings.value) untrack(() => loadSettings().catch(() => {}));
	});
	let nyaaCount = $state<number | null>(null);

	function pickTab(t: 'ext' | 'nyaa') {
		tab = t;
		tabPicked = true;
	}

	// EXT.to came back empty but nyaa.si found something → show nyaa.si (unless the user chose a tab).
	$effect(() => {
		if (tabbed && !tabPicked && result && !result.torrents.length && nyaaCount) tab = 'nyaa';
	});

	// ---- what's already downloaded (download history + live qBittorrent progress) -----------
	// Local data + one qBittorrent call, so refreshing while the page is open is cheap; it also
	// picks up downloads started from this page.
	let owned = $state<Owned | null>(null);
	$effect(() => {
		const d = details;
		if (!d || !app.status?.configured.qbit) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const load = async () => {
			try {
				const r = await api<Owned>(`/api/owned/${d.type}/${d.id}`);
				if (!stopped) owned = r;
			} catch {
				/* keep the last result */
			}
			if (!stopped) timer = setTimeout(load, 10_000);
		};
		owned = null;
		void load();
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	let nameLoading = $state(false);
	/** Editable name for the EXT.to name search; starts as the title without accents/punctuation. */
	let nameQuery = $state('');
	/** a name search replaced the IMDb results – keep the box so another spelling can be tried */
	let nameSearched = $state(false);
	const plainTitle = (t: string) =>
		t
			.normalize('NFKD')
			.replace(/[̀-ͯ]/g, '')
			.replace(/[:!?'’"]/g, ' ')
			.replace(/\s+/g, ' ')
			.trim();
	$effect(() => {
		const d = details;
		untrack(() => {
			nameQuery = d ? plainTitle(d.title) : '';
			nameSearched = false;
		});
	});

	async function searchByName(e?: SubmitEvent) {
		e?.preventDefault();
		const d = details;
		const name = nameQuery.trim();
		if (!d || !result || !name) return;
		const generation = ++nameSearchGeneration;
		nameLoading = true;
		try {
			const q = new URLSearchParams({ q: name.slice(0, 200), kind: d.type });
			if (d.type === 'tv') q.set('tmdbId', String(d.id));
			if (activeSeason !== null) {
				q.set('season', String(activeSeason));
				if (selectedEpisode !== null) q.set('episode', String(selectedEpisode));
			}
			const r = await api<SearchResponse>(`/api/ext/search?${q}`);
			if (details !== d || !result || generation !== nameSearchGeneration) return;
			result.torrents = r.torrents;
			nameSearched = true;
			if (!r.torrents.length) toast(`Nothing on EXT.to named “${name}” – try another spelling`, 'info');
		} catch (e) {
			if (generation === nameSearchGeneration) toast(e instanceof Error ? e.message : String(e), 'error');
		} finally {
			if (generation === nameSearchGeneration) nameLoading = false;
		}
	}

	const pad = 'px-7 pt-4 pb-7 max-[700px]:px-4 max-[700px]:pt-3.5 max-[700px]:pb-6';
	const count = 'rounded-full bg-surface-2 px-2 py-px text-xs font-semibold text-fg-2';
	const tabCount = 'text-[13px] font-medium text-muted';

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && sel && !saveDialog.req) closeTitle();
	}
</script>

<svelte:window {onkeydown} />

{#if sel}
	<div class="fixed inset-0 z-500 flex items-start justify-center overflow-y-auto px-4 py-[4vh] max-[700px]:p-0">
		<button
			class="fixed inset-0 cursor-default bg-[#04060a]/70 backdrop-blur-xs"
			aria-label="Close"
			onclick={closeTitle}
			transition:fade={{ duration: 150 }}
		></button>
		<div
			class="relative w-[min(1040px,100%)] overflow-hidden rounded-lg border border-line bg-bg shadow-[0_30px_80px_rgb(0_0_0/0.6)] outline-none max-[700px]:min-h-full max-[700px]:rounded-none"
			role="dialog"
			aria-modal="true"
			aria-label={details?.title ?? 'Title'}
			tabindex="-1"
			bind:this={dialog}
			transition:fly={{ y: 16, duration: 200 }}
		>
			<button
				class="absolute top-[calc(14px+env(safe-area-inset-top))] right-3.5 z-2 grid size-9 max-[700px]:fixed max-[700px]:size-10 place-items-center rounded-full bg-bg/70 transition-[background-color,rotate] duration-200 hover:rotate-90 hover:bg-surface-2"
				aria-label="Close"
				onclick={closeTitle}><X size={18} /></button
			>

			{#if detailsError}
				<div class={pad}><div class="error-box">{detailsError}</div></div>
			{:else if !details}
				<div class="relative min-h-75"><div class="skeleton absolute inset-0"></div></div>
				<div class={pad}>
					<div class="skeleton my-2.5 h-4 w-4/5 rounded-[4px]"></div>
					<div class="skeleton my-2.5 h-4 w-[45%] rounded-[4px]"></div>
				</div>
			{:else}
				{@const d = details}
				<header
					class="relative min-h-65 bg-bg bg-cover bg-position-[center_20%] bg-no-repeat"
					style={d.backdrop ? `background-image: url('${d.backdrop}')` : ''}
				>
					<div
						class="absolute inset-0 bg-[linear-gradient(180deg,rgb(10_12_16/0.35)_0%,rgb(10_12_16/0.85)_60%,var(--color-bg)_100%),linear-gradient(90deg,rgb(10_12_16/0.8)_0%,transparent_70%)]"
					></div>
					<div class="relative flex animate-fade-up items-end gap-6 px-7 pt-22.5 pb-2 max-[700px]:gap-3.5 max-[700px]:px-4 max-[700px]:pt-17.5">
						{#if d.poster}<img
								class="aspect-2/3 w-37.5 shrink-0 rounded-md object-cover shadow-pop max-[700px]:w-24"
								src={d.poster}
								alt=""
							/>{/if}
						<div class="flex min-w-0 flex-col gap-2">
							<div class="text-xs font-semibold tracking-[0.08em] text-fg-2 uppercase">
								{d.type === 'tv' ? 'Series' : 'Movie'}
								{#if d.status}· {d.status}{/if}
								{#if d.networks.length}· {d.networks.slice(0, 2).join(', ')}{/if}
							</div>
							<h2 class="text-[30px] leading-tight font-bold tracking-tight max-[700px]:text-[22px]">
								{d.title}
								{#if d.year}<span class="font-normal text-fg-2">({d.year})</span>{/if}
							</h2>
							<div class="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13.5px] text-fg-2">
								{#if d.rating > 0}<span class="inline-flex items-center gap-1.5 font-semibold text-[#fcd34d]"
										>{#if d.ratingSource === 'imdb'}<span class="rounded-[3px] bg-[#f5c518] px-1 text-[11px] font-extrabold text-black">IMDb</span
											>{d.rating.toFixed(1)}<span class="font-normal text-muted">({d.votes.toLocaleString()})</span>{:else}★ {d.rating.toFixed(1)}{/if}</span
									>{/if}
								{#if d.runtime}<span>{d.runtime} min</span>{/if}
								{#if d.type === 'tv' && d.seasons.length}<span
										>{d.seasons.length} season{d.seasons.length === 1 ? '' : 's'}</span
									>{/if}
								{#if d.genres.length}<span>{d.genres.slice(0, 3).join(' · ')}</span>{/if}
								{#if d.inLibrary}<span class="tag blue">In Jellyfin</span>{/if}
								{#if d.type === 'movie'}<OwnedSeasons {d} {owned} />{/if}
							</div>
							{#if d.type === 'tv'}<OwnedSeasons {d} {owned} />{/if}
							{#if d.lastEpisode || d.nextEpisode}
								<div class="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-fg-2 [&_b]:text-fg">
									{#if d.lastEpisode}
										<span>Latest: <b>S{d.lastEpisode.season}E{d.lastEpisode.episode}</b> {date(d.lastEpisode.airDate)}</span>
									{/if}
									{#if d.nextEpisode}
										<span>Next: <b>S{d.nextEpisode.season}E{d.nextEpisode.episode}</b> {date(d.nextEpisode.airDate)}</span>
									{/if}
								</div>
							{/if}
							{#if d.providers.length}
								<div class="flex gap-1.5">
									{#each d.providers as p (p.id)}
										{#if p.logo}<img class="size-7 rounded-sm" src={p.logo} alt={p.name} title={p.name} />{/if}
									{/each}
								</div>
							{/if}
						</div>
					</div>
				</header>

				<div class={pad}>
					{#if d.tagline}<p class="mb-1.5 text-fg-2 italic">{d.tagline}</p>{/if}
					{#if d.overview}<p class="max-w-[75ch] leading-relaxed text-fg-2">{d.overview}</p>{/if}
					<div class="mt-3 -ml-2.5 flex flex-wrap gap-1">
						{#if d.imdb}
							<a class="btn sm ghost text-fg-2" href="https://www.imdb.com/title/{d.imdb}/" target="_blank" rel="noreferrer"
								>IMDb <ExternalLink size={13} /></a
							>
						{/if}
						<a class="btn sm ghost text-fg-2" href="https://www.themoviedb.org/{d.type}/{d.id}" target="_blank" rel="noreferrer"
							>TMDB <ExternalLink size={13} /></a
						>
						<button
							class="btn sm ghost text-fg-2"
							onclick={toggleTitleFavorite}
							disabled={favoriteBusy.has(favoriteKey(d.type, d.id))}
							aria-pressed={isFavorite(d.type, d.id)}
						>
							<Star size={13} fill={isFavorite(d.type, d.id) ? 'currentColor' : 'none'} />
							{isFavorite(d.type, d.id) ? 'Favorited' : 'Favorite'}
						</button>
					</div>

					{#if tabbed}
						<div class="mt-7 mb-4 flex gap-1 border-b border-line" role="tablist" aria-label="Trackers">
							{#each [{ id: 'ext', label: 'EXT.to' }, { id: 'nyaa', label: 'nyaa.si' }] as const as t (t.id)}
								<button
									role="tab"
									class={[
										'-mb-px inline-flex items-center gap-2 rounded-t-[6px] border-b-2 px-4 py-2.5 text-[15px] font-semibold transition-colors focus-visible:-outline-offset-2',
										tab === t.id ? 'border-accent text-fg' : 'border-transparent text-muted hover:text-fg'
									]}
									aria-selected={tab === t.id}
									onclick={() => pickTab(t.id)}
								>
									{t.label}
									{#if t.id === 'ext'}
										{#if extLoading && !result}<span class="spinner"></span>{:else if result}<span class={tabCount}
												>{result.torrents.length}</span
											>{/if}
									{:else if nyaaCount !== null}<span class={tabCount}>{nyaaCount}</span>{/if}
								</button>
							{/each}
						</div>
					{/if}

					<section class={tabbed ? '' : 'mt-6.5'} hidden={tabbed && tab !== 'ext'}>
						<div class="mb-3.5 flex items-center gap-3">
							{#if !tabbed}<h3 class="flex items-center gap-2 text-[17px] font-bold">
									On EXT.to {#if result}<span class={count}>{result.torrents.length}</span>{/if}
								</h3>{/if}
							<span class="text-[12.5px] text-muted">
								{#if d.type === 'movie'}
									Top 50 by size · preferred quality first
								{:else if selectedEpisode !== null}
									Top 50 for the selected episode · preferred quality first · packs excluded
								{:else}
									{#if activeSeason !== null}
										Top 50 for season {activeSeason} · preferred quality first
									{:else}
										Select a season to search
									{/if}
								{/if}
							</span>
							{#if result}
								<span class="text-[12.5px] text-muted">
									{result.cached ? `cached ${ago(result.fetchedAt)}` : 'just checked'}{result.stale ? ' (stale)' : ''}
								</span>
							{/if}
							<span class="flex-1"></span>
							{#if d.type === 'movie' && extOn && result}
								<button
									class="group btn sm"
									onclick={() => loadTorrents({ refresh: true })}
									disabled={extLoading}
									title="Refresh size-ranked EXT.to results"
								>
									<RefreshCw size={14} class={extLoading ? 'animate-spin' : 'transition-transform duration-500 group-hover:rotate-180'} /> Refresh
								</button>
							{/if}
						</div>

						{#if d.type === 'tv'}
							<div class="mb-4 flex flex-col gap-2.5 rounded-sm border border-line bg-elev p-3">
								<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Choose a season">
									<span class="mr-1 text-[12.5px] text-muted">Season</span>
									{#each tvSeasons as s (s.number)}
										<button class="chip sm" class:active={activeSeason === s.number} onclick={() => selectSeason(s.number)}>
											S{s.number}
										</button>
									{/each}
									{#if !tvSeasons.length}<span class="text-[12.5px] text-muted">No seasons available</span>{/if}
								</div>
								{#if activeSeasonInfo}
									<div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by episode">
										<span class="mr-1 text-[12.5px] text-muted">Episode</span>
										<button class="chip sm" class:active={selectedEpisode === null} onclick={() => selectEpisode(null)}>All</button>
										{#each Array.from({ length: activeSeasonInfo.episodes }, (_, index) => index + 1) as episode (episode)}
											<button
												class="chip sm"
												class:active={selectedEpisode === episode}
												onclick={() => selectEpisode(episode)}
											>
												E{String(episode).padStart(2, '0')}
											</button>
										{/each}
									</div>
								{/if}
								<div class="flex flex-wrap items-center gap-2">
									<button
										class="btn sm primary"
										onclick={() => loadTorrents({ refresh: !!result })}
										disabled={!extOn || activeSeason === null || extLoading}
									>
										{#if extLoading}<span class="spinner"></span>{:else}<Search size={14} />{/if}
										Search
									</button>
									<span class="text-[12.5px] text-muted">
										Choose a season, optionally choose an episode, then search manually.
									</span>
								</div>
							</div>
						{/if}

						{#if !extOn}
							<div class="rounded-sm border border-dashed border-line-strong bg-elev p-3.5 text-fg-2">
								Start the EXT.to proxy and FlareSolverr containers with <code>docker compose up -d</code> to enable search.
							</div>
						{:else if extLoading && !result}
							<div class="flex items-center gap-2.5 py-4.5 text-fg-2"><span class="spinner"></span> Searching EXT.to…</div>
						{:else if extError}
							<div class="error-box">{extError}</div>
						{:else if result}
							{#if !d.imdb}<p class="text-[12.5px] text-muted">
									No IMDb id for this title – results are a name search and may include other titles.
								</p>{/if}
							<TorrentList
								torrents={result.torrents}
								mediaType={d.type}
								tmdbId={d.id}
								seasons={d.seasons}
								airing={d.type === 'tv' ? airingSeasons(d) : []}
								{owned}
							/>
							{#if d.imdb && (!result.torrents.length || nameSearched)}
								<form class="mt-3 flex flex-col gap-2" onsubmit={searchByName}>
									<span class="text-[12.5px] text-muted">Some uploads aren't tagged with an IMDb id. Search EXT.to by name:</span>
									<div class="flex gap-2">
										<input
											type="search"
											class="h-8! max-w-105 min-w-0 flex-1 text-[13px]"
											bind:value={nameQuery}
											placeholder="Name to search on EXT.to"
											aria-label="Name to search on EXT.to"
										/>
										<button class="btn sm" disabled={nameLoading || !nameQuery.trim()}>
											{#if nameLoading}<span class="spinner"></span>{:else}<Search size={14} />{/if}
											Search
										</button>
									</div>
									<span class="text-[12.5px] text-muted">Results may include other titles.</span>
								</form>
							{/if}
						{:else if d.type === 'tv'}
							<p class="text-[12.5px] text-muted">
								Select a season and press Search to see up to 50 results. You can then choose an episode and search again.
							</p>
						{/if}
					</section>

					<!-- stays mounted while hidden so its results survive switching tabs -->
					<div hidden={tabbed && tab !== 'nyaa'}>
						<NyaaSection {d} {tabbed} bind:count={nyaaCount} />
					</div>
				</div>
			{/if}
		</div>
	</div>
{/if}

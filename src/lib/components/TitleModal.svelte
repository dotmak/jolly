<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import { api, isAbort } from '$lib/api';
	import { ago, date } from '$lib/format';
	import { closeTitle } from '$lib/nav';
	import { airingSeasons } from '$lib/release';
	import { app, updateRate } from '$lib/state/app.svelte';
	import { availability } from '$lib/state/availability.svelte';
	import { saveDialog } from '$lib/state/save.svelte';
	import { loadSettings, settings } from '$lib/state/settings.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { Owned, SearchResponse, TitleDetails } from '$lib/types';
	import FollowPanel from './FollowPanel.svelte';
	import NyaaSection from './NyaaSection.svelte';
	import OwnedSeasons from './OwnedSeasons.svelte';
	import Icon from './Icon.svelte';
	import TorrentList from './TorrentList.svelte';

	const sel = $derived(page.state.title);
	const flOn = $derived(app.status?.configured.filelist ?? false);

	let details = $state<TitleDetails | null>(null);
	let detailsError = $state<string | null>(null);
	let result = $state<SearchResponse | null>(null);
	let flLoading = $state(false);
	let flError = $state<string | null>(null);
	let seasonLoading = $state<number | null>(null);
	let dialog = $state<HTMLElement>();

	$effect(() => {
		const s = sel;
		const enabled = flOn;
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
		flError = null;
		tab = 'filelist';
		tabPicked = false;
		nyaaCount = null;
		try {
			details = await api<TitleDetails>(`/api/tmdb/title/${s.type}/${s.id}`, { signal });
		} catch (e) {
			if (!isAbort(e)) detailsError = e instanceof Error ? e.message : String(e);
			return;
		}
		if (enabled) await loadTorrents({ signal });
	}

	function searchUrl(d: TitleDetails, extra: Record<string, string> = {}) {
		const q = new URLSearchParams(
			d.imdb ? { imdb: d.imdb } : { q: d.title, kind: d.type }
		);
		for (const [k, v] of Object.entries(extra)) q.set(k, v);
		return `/api/filelist/search?${q}`;
	}

	async function loadTorrents(opts: { refresh?: boolean; signal?: AbortSignal } = {}) {
		const d = details;
		if (!d) return;
		flLoading = true;
		flError = null;
		try {
			const r = await api<SearchResponse>(searchUrl(d, opts.refresh ? { refresh: '1' } : {}), {
				signal: opts.signal
			});
			if (details !== d) return;
			result = r;
			updateRate(r.rate);
			if (d.imdb && r.availability) availability.set(d.imdb, r.availability);
			if (r.warning) toast(r.warning, 'info', 7000);
		} catch (e) {
			if (!isAbort(e)) flError = e instanceof Error ? e.message : String(e);
		} finally {
			if (details === d) flLoading = false;
		}
	}

	async function deepSeason(n: number) {
		const d = details;
		if (!d?.imdb || !result) return;
		seasonLoading = n;
		try {
			const r = await api<SearchResponse>(searchUrl(d, { season: String(n) }));
			updateRate(r.rate);
			if (details !== d || !result) return;
			const known = new Set(result.torrents.map((t) => t.id));
			const extra = r.torrents.filter((t) => !known.has(t.id));
			result.torrents = [...result.torrents, ...extra];
			toast(extra.length ? `Found ${extra.length} more torrent(s) for season ${n}` : `Nothing new for season ${n}`, 'info');
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		} finally {
			seasonLoading = null;
		}
	}

	// ---- tracker tabs (only when more than one tracker is turned on) -----------------------
	const tabbed = $derived(!!settings.value?.nyaa.enabled);
	let tab = $state<'filelist' | 'nyaa'>('filelist');
	let tabPicked = false;
	$effect(() => {
		if (!settings.value) untrack(() => loadSettings().catch(() => {}));
	});
	let nyaaCount = $state<number | null>(null);

	function pickTab(t: 'filelist' | 'nyaa') {
		tab = t;
		tabPicked = true;
	}

	// FileList came back empty but nyaa.si found something → show nyaa.si (unless the user chose a tab).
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
	/** Editable name for the FileList name search; starts as the title without accents/punctuation. */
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
		nameLoading = true;
		try {
			const q = new URLSearchParams({ q: name.slice(0, 200), kind: d.type });
			const r = await api<SearchResponse>(`/api/filelist/search?${q}`);
			updateRate(r.rate);
			if (details !== d || !result) return;
			result.torrents = r.torrents;
			nameSearched = true;
			if (!r.torrents.length) toast(`Nothing on FileList named “${name}” – try another spelling`, 'info');
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		} finally {
			nameLoading = false;
		}
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape' && sel && !saveDialog.req) closeTitle();
	}
</script>

<svelte:window {onkeydown} />

{#if sel}
	<div class="overlay">
		<button class="scrim" aria-label="Close" onclick={closeTitle}></button>
		<div class="dialog" role="dialog" aria-modal="true" aria-label={details?.title ?? 'Title'} tabindex="-1" bind:this={dialog}>
			<button class="close" aria-label="Close" onclick={closeTitle}><Icon name="x" size={18} /></button>

			{#if detailsError}
				<div class="pad"><div class="error-box">{detailsError}</div></div>
			{:else if !details}
				<div class="hero loading"><div class="skeleton backdrop"></div></div>
				<div class="pad"><div class="skeleton line"></div><div class="skeleton line short"></div></div>
			{:else}
				{@const d = details}
				<header class="hero" style={d.backdrop ? `--backdrop: url('${d.backdrop}')` : ''}>
					<div class="hero-inner">
						{#if d.poster}<img class="poster" src={d.poster} alt="" />{/if}
						<div class="info">
							<div class="kicker">
								{d.type === 'tv' ? 'Series' : 'Movie'}
								{#if d.status}· {d.status}{/if}
								{#if d.networks.length}· {d.networks.slice(0, 2).join(', ')}{/if}
							</div>
							<h2>{d.title} {#if d.year}<span class="year">({d.year})</span>{/if}</h2>
							<div class="facts">
								{#if d.rating > 0}<span class="rating">★ {d.rating.toFixed(1)}</span>{/if}
								{#if d.runtime}<span>{d.runtime} min</span>{/if}
								{#if d.type === 'tv' && d.seasons.length}<span>{d.seasons.length} season{d.seasons.length === 1 ? '' : 's'}</span>{/if}
								{#if d.genres.length}<span>{d.genres.slice(0, 3).join(' · ')}</span>{/if}
								{#if d.inLibrary}<span class="tag blue">In Jellyfin</span>{/if}
								{#if d.type === 'movie'}<OwnedSeasons {d} {owned} />{/if}
							</div>
							{#if d.type === 'tv'}<OwnedSeasons {d} {owned} />{/if}
							{#if d.lastEpisode || d.nextEpisode}
								<div class="episodes">
									{#if d.lastEpisode}
										<span>Latest: <b>S{d.lastEpisode.season}E{d.lastEpisode.episode}</b> {date(d.lastEpisode.airDate)}</span>
									{/if}
									{#if d.nextEpisode}
										<span>Next: <b>S{d.nextEpisode.season}E{d.nextEpisode.episode}</b> {date(d.nextEpisode.airDate)}</span>
									{/if}
								</div>
							{/if}
							{#if d.providers.length}
								<div class="providers">
									{#each d.providers as p (p.id)}
										{#if p.logo}<img src={p.logo} alt={p.name} title={p.name} />{/if}
									{/each}
								</div>
							{/if}
						</div>
					</div>
				</header>

				<div class="pad">
					{#if d.tagline}<p class="tagline">{d.tagline}</p>{/if}
					{#if d.overview}<p class="overview">{d.overview}</p>{/if}
					<div class="links">
						{#if d.imdb}
							<a class="btn sm ghost" href="https://www.imdb.com/title/{d.imdb}/" target="_blank" rel="noreferrer">IMDb <Icon name="external" size={13} /></a>
						{/if}
						<a class="btn sm ghost" href="https://www.themoviedb.org/{d.type}/{d.id}" target="_blank" rel="noreferrer">TMDB <Icon name="external" size={13} /></a>
					</div>

					{#if d.type === 'tv' && d.imdb && flOn && app.status?.configured.qbit && d.status !== 'Ended' && d.status !== 'Canceled'}
						<FollowPanel {d} />
					{/if}

					{#if tabbed}
						<div class="tabs" role="tablist" aria-label="Trackers">
							<button role="tab" class="tab" class:active={tab === 'filelist'} aria-selected={tab === 'filelist'} onclick={() => pickTab('filelist')}>
								FileList
								{#if flLoading && !result}<span class="spinner"></span>{:else if result}<span class="count">{result.torrents.length}</span>{/if}
							</button>
							<button role="tab" class="tab" class:active={tab === 'nyaa'} aria-selected={tab === 'nyaa'} onclick={() => pickTab('nyaa')}>
								nyaa.si
								{#if nyaaCount !== null}<span class="count">{nyaaCount}</span>{/if}
							</button>
						</div>
					{/if}

					<section class="fl" hidden={tabbed && tab !== 'filelist'}>
						<div class="fl-head">
							{#if !tabbed}<h3>On FileList {#if result}<span class="count">{result.torrents.length}</span>{/if}</h3>{/if}
							{#if result}
								<span class="muted small">
									{result.cached ? `cached ${ago(result.fetchedAt)}` : 'just checked'}{result.stale ? ' (stale)' : ''}
								</span>
							{/if}
							<span class="spacer"></span>
							{#if flOn && result}
								<button class="btn sm" onclick={() => loadTorrents({ refresh: true })} disabled={flLoading} title="Search FileList again (uses 1 API call)">
									<Icon name="refresh" size={14} /> Refresh
								</button>
							{/if}
						</div>

						{#if !flOn}
							<div class="notice">Set <code>FILELIST_USERNAME</code> and <code>FILELIST_PASSKEY</code> to search FileList.</div>
						{:else if flLoading && !result}
							<div class="searching"><span class="spinner"></span> Searching FileList…</div>
						{:else if flError}
							<div class="error-box">{flError}</div>
						{:else if result}
							{#if !d.imdb}<p class="muted small">No IMDb id for this title – results are a name search and may include other titles.</p>{/if}
							<TorrentList
								torrents={result.torrents}
								mediaType={d.type}
								tmdbId={d.id}
								seasons={d.seasons}
								airing={d.type === 'tv' ? airingSeasons(d) : []}
								{owned}
								onseason={d.imdb ? deepSeason : undefined}
								{seasonLoading}
							/>
							{#if d.imdb && (!result.torrents.length || nameSearched)}
								<form class="byname" onsubmit={searchByName}>
									<span class="muted small">Some uploads aren't tagged with an IMDb id. Search FileList by name:</span>
									<div class="byname-row">
										<input
											type="search"
											bind:value={nameQuery}
											placeholder="Name to search on FileList"
											aria-label="Name to search on FileList"
										/>
										<button class="btn sm" disabled={nameLoading || !nameQuery.trim()}>
											{#if nameLoading}<span class="spinner"></span>{:else}<Icon name="search" size={14} />{/if}
											Search
										</button>
									</div>
									<span class="muted small">Uses 1 API call; results may include other titles.</span>
								</form>
							{/if}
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

<style>
	.overlay {
		position: fixed;
		inset: 0;
		z-index: 500;
		display: flex;
		justify-content: center;
		align-items: flex-start;
		padding: 4vh 16px;
		overflow-y: auto;
	}
	.scrim {
		position: fixed;
		inset: 0;
		border: 0;
		background: rgba(4, 6, 10, 0.72);
		backdrop-filter: blur(4px);
		cursor: default;
		animation: fade 0.15s ease-out;
	}
	.dialog {
		position: relative;
		width: min(1040px, 100%);
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6);
		overflow: hidden;
		outline: none;
		animation: rise 0.18s ease-out;
	}
	.close {
		position: absolute;
		top: 14px;
		right: 14px;
		z-index: 2;
		width: 36px;
		height: 36px;
		display: grid;
		place-items: center;
		border-radius: 50%;
		border: 0;
		background: rgba(10, 12, 16, 0.7);
		cursor: pointer;
	}
	.close:hover { background: var(--surface-2); }

	.hero {
		position: relative;
		background-color: var(--bg);
		background-image: var(--backdrop, none);
		background-position: center 20%;
		background-size: cover;
		background-repeat: no-repeat;
		min-height: 260px;
	}
	.hero::before {
		content: '';
		position: absolute;
		inset: 0;
		background: linear-gradient(180deg, rgba(10, 12, 16, 0.35) 0%, rgba(10, 12, 16, 0.85) 60%, var(--bg) 100%),
			linear-gradient(90deg, rgba(10, 12, 16, 0.8) 0%, transparent 70%);
	}
	.hero.loading { min-height: 300px; }
	.hero .backdrop { position: absolute; inset: 0; }
	.hero-inner {
		position: relative;
		display: flex;
		gap: 24px;
		align-items: flex-end;
		padding: 90px 28px 8px;
	}
	.poster {
		width: 150px;
		aspect-ratio: 2 / 3;
		object-fit: cover;
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		flex-shrink: 0;
	}
	.info { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
	.kicker { color: var(--text-2); font-size: 12px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; }
	h2 { margin: 0; font-size: 30px; line-height: 1.15; letter-spacing: -0.01em; }
	.year { color: var(--text-2); font-weight: 400; }
	.facts { display: flex; flex-wrap: wrap; gap: 6px 14px; color: var(--text-2); font-size: 13.5px; align-items: center; }
	.rating { color: #fcd34d; font-weight: 600; }
	.episodes { display: flex; flex-wrap: wrap; gap: 4px 16px; color: var(--text-2); font-size: 13px; }
	.episodes b { color: var(--text); }
	.providers { display: flex; gap: 6px; }
	.providers img { width: 28px; height: 28px; border-radius: 7px; }

	.pad { padding: 16px 28px 28px; }
	.tagline { margin: 0 0 6px; color: var(--text-2); font-style: italic; }
	.overview { margin: 0; color: var(--text-2); max-width: 75ch; line-height: 1.6; }
	.links { display: flex; gap: 4px; margin: 12px 0 0 -10px; }
	.links a { color: var(--text-2); }

	.fl { margin-top: 26px; }
	.tabs + .fl { margin-top: 0; }
	[hidden] { display: none !important; }
	.fl-head { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
	h3 { margin: 0; font-size: 17px; display: flex; align-items: center; gap: 8px; }
	.count { font-size: 12px; font-weight: 600; padding: 1px 8px; border-radius: 999px; background: var(--surface-2); color: var(--text-2); }
	.spacer { flex: 1; }
	.small { font-size: 12.5px; }
	.tabs {
		display: flex;
		gap: 4px;
		margin: 28px 0 16px;
		border-bottom: 1px solid var(--border);
	}
	.tab {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 10px 16px;
		margin-bottom: -1px;
		background: none;
		border: 0;
		border-bottom: 2px solid transparent;
		color: var(--muted);
		font: inherit;
		font-size: 15px;
		font-weight: 600;
		cursor: pointer;
	}
	.tab:hover { color: var(--text); }
	.tab.active { color: var(--text); border-bottom-color: var(--accent); }
	.tab:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; border-radius: 6px 6px 0 0; }
	.tab .count { color: var(--muted); font-weight: 500; font-size: 13px; }
	.byname { display: flex; flex-direction: column; gap: 8px; margin: 12px 0 0; }
	.byname-row { display: flex; gap: 8px; }
	.byname-row input { flex: 1; min-width: 0; max-width: 420px; height: 32px; font-size: 13px; }
	.searching { display: flex; gap: 10px; align-items: center; color: var(--text-2); padding: 18px 0; }
	.notice { padding: 14px; background: var(--bg-elev); border: 1px dashed var(--border-strong); border-radius: var(--radius-sm); color: var(--text-2); }
	.skeleton.line { height: 16px; border-radius: 4px; margin: 10px 0; width: 80%; }
	.skeleton.line.short { width: 45%; }

	@keyframes fade { from { opacity: 0; } }
	@keyframes rise { from { opacity: 0; transform: translateY(12px); } }

	@media (max-width: 700px) {
		.overlay { padding: 0; }
		.dialog { border-radius: 0; min-height: 100%; }
		.hero-inner { padding: 70px 16px 8px; gap: 14px; }
		.poster { width: 96px; }
		h2 { font-size: 22px; }
		.pad { padding: 14px 16px 24px; }
	}
</style>

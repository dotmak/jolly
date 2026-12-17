<script lang="ts">
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { untrack } from 'svelte';
	import { addTorrent, addTorrents } from '$lib/actions/downloads';
	import { api } from '$lib/api';
	import { ago, bytes } from '$lib/format';
	import {
		RES_RANK,
		describePlan,
		episodeGroups,
		episodeRanges,
		guessMediaType,
		scoreTorrent,
		seasonLabel,
		seasonRanges,
		seriesPlans
	} from '$lib/release';
	import { app } from '$lib/state/app.svelte';
	import { follow, follows, followsState, loadFollows } from '$lib/state/follows.svelte';
	import { lastSent, requestSave } from '$lib/state/save.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type {
		DownloadItem,
		EpisodeGroup,
		Have,
		MediaType,
		Owned,
		Resolution,
		Season,
		SeriesPlan,
		TorrentInfo
	} from '$lib/types';
	import { Check, Download, Star } from '@lucide/svelte';
	import { slide } from 'svelte/transition';

	type SortMode = 'best' | 'episode' | 'seeders' | 'newest' | 'size';

	let {
		torrents,
		mediaType = null,
		tmdbId = null,
		seasons = [],
		compact = false,
		onseason,
		onepisodes,
		selectedEpisodes = [],
		seasonLoading = null,
		airing = [],
		owned = null
	}: {
		torrents: TorrentInfo[];
		mediaType?: MediaType | null;
		tmdbId?: number | null;
		seasons?: Season[];
		compact?: boolean;
		onseason?: (n: number | null) => void;
		onepisodes?: (season: number, episodes: number[]) => void;
		selectedEpisodes?: number[];
		seasonLoading?: number | null;
		/** seasons still airing (episodes released one by one) */
		airing?: number[];
		/** what's already downloaded for this title, so "Whole series" skips it */
		owned?: Owned | null;
	} = $props();

	const preferred = $derived<Resolution>(app.status?.preferredResolution ?? '1080p');
	const qbitOn = $derived(app.status?.configured.qbit ?? false);
	const pickLocation = $derived(!!app.status?.library.mode);
	const isTv = $derived(mediaType === 'tv' || (!mediaType && torrents.some((t) => t.release.season !== null)));

	let res = $state<'all' | Resolution>('all');
	let season = $state<'all' | number>('all');
	let sortChoice = $state<SortMode | null>(null);
	let expanded = $state(false);
	const sort = $derived<SortMode>(sortChoice ?? (isTv ? 'episode' : 'best'));

	const inSeason = (t: TorrentInfo, s: number) => {
		const r = t.release;
		if (r.season === null) return r.pack; // complete-series packs match every season
		return s >= r.season && s <= (r.seasonEnd ?? r.season);
	};

	const resCounts = $derived.by(() => {
		const m = new Map<Resolution, number>();
		for (const t of torrents) if (t.release.resolution) m.set(t.release.resolution, (m.get(t.release.resolution) ?? 0) + 1);
		return m;
	});

	const seasonCounts = $derived.by(() => {
		const m = new Map<number, number>();
		for (const t of torrents) {
			const r = t.release;
			if (r.season === null) continue;
			const end = Math.min(r.seasonEnd ?? r.season, r.season + 40);
			for (let s = r.season; s <= end; s++) m.set(s, (m.get(s) ?? 0) + 1);
		}
		return m;
	});

	const seasonList = $derived(
		[...new Set([...seasons.map((s) => s.number), ...seasonCounts.keys()])].sort((a, b) => a - b)
	);

	function chooseSeason(value: number | null) {
		season = value ?? 'all';
		onseason?.(value);
	}

	function toggleEpisode(seasonNumber: number, episode: number, checked: boolean) {
		const next = checked
			? [...new Set([...selectedEpisodes, episode])].sort((a, b) => a - b)
			: selectedEpisodes.filter((item) => item !== episode);
		onepisodes?.(seasonNumber, next);
	}

	const filtered = $derived(
		torrents.filter(
			(t) => (res === 'all' || t.release.resolution === res) && (season === 'all' || inSeason(t, season))
		)
	);

	const sorted = $derived.by(() => {
		const list = [...filtered];
		const score = (t: TorrentInfo) => scoreTorrent(t, preferred);
		const cmp: Record<SortMode, (a: TorrentInfo, b: TorrentInfo) => number> = {
			best: (a, b) => score(b) - score(a),
			seeders: (a, b) => b.seeders - a.seeders,
			newest: (a, b) => (b.uploadedAt ?? 0) - (a.uploadedAt ?? 0),
			size: (a, b) => b.size - a.size,
			episode: (a, b) =>
				(b.release.season ?? -1) - (a.release.season ?? -1) ||
				Number(b.release.pack) - Number(a.release.pack) ||
				(b.release.episode ?? 0) - (a.release.episode ?? 0) ||
				score(b) - score(a)
		};
		return list.sort(cmp[sort]);
	});

	const recommendedId = $derived.by(() => {
		if (isTv && season === 'all') return null;
		let best: TorrentInfo | null = null;
		for (const t of filtered) {
			if (t.seeders === 0) continue;
			if (!best || scoreTorrent(t, preferred) > scoreTorrent(best, preferred)) best = t;
		}
		return best?.id ?? null;
	});

	const limit = $derived(compact ? 4 : 40);
	const visible = $derived(expanded ? sorted : sorted.slice(0, limit));

	// ---- sending to qBittorrent + live progress ---------------------------------------
	const sending = new SvelteSet<number>();
	const sentNow = new SvelteMap<number, string | null>();
	const live = new SvelteMap<string, DownloadItem>();

	const trackedHashes = $derived(
		[
			...new Set(
				[...torrents.map((t) => t.added?.hash), ...sentNow.values()]
					.filter((h): h is string => !!h)
					.map((h) => h.toLowerCase())
			)
		].sort()
	);
	const trackedKey = $derived(trackedHashes.join(','));

	$effect(() => {
		const key = trackedKey;
		if (!key || !qbitOn) return;
		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;
		const tick = async () => {
			try {
				const r = await api<{ torrents: DownloadItem[] }>(`/api/qbit/torrents?hashes=${key}`);
				for (const d of r.torrents) live.set(d.hash.toLowerCase(), d);
			} catch {
				/* ignore */
			}
			if (!stopped) timer = setTimeout(tick, 5000);
		};
		timer = setTimeout(tick, 0);
		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	});

	async function send(t: TorrentInfo) {
		if (pickLocation) {
			// Let the user choose the folder; the dialog performs the add itself.
			const r = await requestSave({ torrents: [t], mediaType: mediaType ?? guessMediaType(t), tmdbId });
			const res = r?.get(t.id);
			if (res) sentNow.set(t.id, res.hash ?? t.added?.hash ?? null);
			return;
		}
		sending.add(t.id);
		try {
			const r = await addTorrent(t, { mediaType, tmdbId });
			sentNow.set(t.id, r.hash);
			if (r.duplicate) toast('Already in qBittorrent', 'info');
			else toast(`Sent to qBittorrent${r.savePath ? ` → ${r.savePath}` : ''}`, 'success');
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error', 9000);
		} finally {
			sending.delete(t.id);
		}
	}

	// ---- airing seasons: every episode at one resolution in one click ---------------------
	const groups = $derived(isTv && airing.length ? episodeGroups(torrents, airing, preferred) : []);
	const isSent = (t: TorrentInfo) => sentNow.has(t.id) || !!t.added;
	let bulkKey = $state<string | null>(null);
	let bulkDone = $state(0);

	async function sendAll(g: EpisodeGroup) {
		const r = await sendBatch(`${g.season}:${g.resolution}`, g.torrents, `S${g.season} (${g.resolution})`);
		if (r && alsoFollow) await followAfter(g.resolution, r.location);
	}

	/**
	 * Send every not-yet-sent torrent of a batch. Returns null if nothing went out,
	 * otherwise the folder picked (pick-location mode) for a follow to reuse.
	 */
	async function sendBatch(
		key: string,
		list: TorrentInfo[],
		label: string
	): Promise<{ location: { path: string; subfolder: string | null } | null } | null> {
		const todo = list.filter((t) => !isSent(t));
		if (!todo.length || bulkKey) return null;
		if (pickLocation) {
			// One folder choice for the whole batch; the dialog sends them all.
			lastSent.folder = null;
			const r = await requestSave({ torrents: todo, mediaType: 'tv', tmdbId });
			for (const [id, res] of r ?? []) sentNow.set(id, res.hash ?? null);
			return r?.size ? { location: lastSent.folder } : null;
		}
		bulkKey = key;
		bulkDone = 0;
		let current: number | null = null;
		const res = await addTorrents(todo, { mediaType: 'tv', tmdbId }, (done, t) => {
			if (current !== null) sending.delete(current);
			bulkDone = done;
			current = t.id >= 0 ? t.id : null;
			if (current !== null) sending.add(current);
		});
		for (const [id, r] of res.results) sentNow.set(id, r.hash);
		bulkKey = null;
		const { sent, duplicates: dupes, errors } = res;
		if (sent || dupes)
			toast(
				`Sent ${sent} torrent${sent === 1 ? '' : 's'} of ${label} to qBittorrent` +
					(dupes ? ` · ${dupes} already there` : ''),
				'success'
			);
		if (errors.length) toast(`${errors.length} failed – ${errors[0]}`, 'error', 9000);
		return sent || dupes ? { location: null } : null;
	}

	// ---- whole series: every season at one quality ----------------------------------------
	const realSeasons = $derived(seasons.filter((s) => s.number > 0));
	/** already downloaded (any quality) – those seasons/episodes are skipped */
	const have = $derived<Have>({
		seasons: new Set((owned?.seasons ?? []).filter((s) => s.full).map((s) => s.season)),
		episodes: new Map((owned?.seasons ?? []).map((s) => [s.season, new Set(s.episodes)]))
	});
	const plans = $derived(
		isTv && tmdbId && realSeasons.length >= 2 ? seriesPlans(torrents, realSeasons, airing, preferred, have) : []
	);
	const planKey = (p: SeriesPlan) => p.resolution ?? 'best';
	const planName = (p: SeriesPlan) => p.resolution ?? 'Best available';
	/** seasons of a plan not sent yet, for the button text */
	const leftSeasons = (p: SeriesPlan) =>
		p.parts
			.filter((part) => {
				const ts = p.torrents.filter((t) => partHas(part, t));
				return ts.some((t) => !isSent(t));
			})
			.flatMap((part) => Array.from({ length: part.seasonEnd - part.season + 1 }, (_, i) => part.season + i));
	const partHas = (part: SeriesPlan['parts'][number], t: TorrentInfo) =>
		t.release.resolution === part.resolution &&
		(t.release.season === null ? part.kind === 'pack' : t.release.season >= part.season && t.release.season <= part.seasonEnd);

	/** plan waiting for the "also follow?" answer (by key – plans are rebuilt as downloads progress) */
	let askFollow = $state<string | null>(null);

	function downloadSeries(p: SeriesPlan) {
		if (p.airing.length && canFollow && !following) askFollow = planKey(p);
		else void runSeries(p, false);
	}

	async function runSeries(p: SeriesPlan, andFollow: boolean) {
		askFollow = null;
		const r = await sendBatch(`series:${planKey(p)}`, p.torrents, `the series (${planName(p)})`);
		// a mixed plan follows in the quality of its airing season
		const res = p.resolution ?? p.parts.find((x) => x.airing)?.resolution ?? preferred;
		if (r && andFollow) await followAfter(res, r.location);
	}

	// ---- "also follow": keep downloading future episodes in the same quality --------------
	let alsoFollow = $state(true);
	const following = $derived(tmdbId ? (follows.get(tmdbId) ?? null) : null);
	const canFollow = $derived(isTv && !!tmdbId && !!app.status?.configured.ext);

	$effect(() => {
		if ((groups.length || plans.some((p) => p.airing.length)) && canFollow && !followsState.loaded)
			untrack(() => loadFollows().catch(() => {}));
	});

	async function followAfter(resolution: Resolution, location: { path: string; subfolder: string | null } | null) {
		if (!canFollow || following) return;
		try {
			// Start at the airing season: episodes just sent count as done, so nothing is downloaded twice.
			await follow({ tmdbId: tmdbId!, resolution, from: 'season', location });
			toast(`Following – new episodes will download automatically in ${resolution}`, 'success', 6000);
		} catch (e) {
			toast(`Couldn't follow the series: ${e instanceof Error ? e.message : String(e)}`, 'error', 8000);
		}
	}

	function dlState(t: TorrentInfo) {
		const added = sentNow.has(t.id) || !!t.added;
		const hash = (sentNow.get(t.id) ?? t.added?.hash ?? '').toLowerCase();
		return { added, dl: hash ? live.get(hash) : undefined };
	}

	const RES_ORDER = (Object.keys(RES_RANK) as Resolution[]).sort((a, b) => RES_RANK[b] - RES_RANK[a]);

	const groupRow = 'flex items-center justify-between gap-3 rounded-sm border py-2 pr-2.5 pl-3';
	const highlight = 'border-accent/55 bg-linear-90 from-accent-soft to-elev to-60%';
	const dashed = 'border-dashed border-line-strong bg-elev';
	const count = 'ml-0.5 text-[11px] text-muted in-[.active]:text-fg-2';
</script>

{#if !compact && plans.length}
	<div class="mb-4 flex flex-col gap-1.5">
		<h4 class="mb-0.5 text-xs font-semibold tracking-wide text-muted uppercase">Whole series</h4>
		{#each plans as p (planKey(p))}
			{@const left = p.torrents.filter((t) => !isSent(t))}
			{@const key = `series:${planKey(p)}`}
			{@const size = left.reduce((s, t) => s + t.size, 0)}
			{@const todo = leftSeasons(p)}
			<div class={[groupRow, p.resolution === preferred || !p.resolution ? highlight : dashed]}>
				<div class="flex min-w-0 flex-wrap items-center gap-1.5 text-[12.5px]">
					<span class="tag accent">{planName(p)}</span>
					<span class="ml-1 font-medium text-fg">{describePlan(p)}</span>
					{#if p.airing.length}<span class="tag blue">{seasonRanges(p.airing)} airing</span>{/if}
					{#if p.have.length}<span class="tag green" title="Already downloaded – skipped">✓ have {seasonRanges(p.have)}</span>{/if}
					{#if p.missing.length}
						<span class="font-mono text-[11.5px] text-muted" title={p.resolution ? `No ${p.resolution} release on EXT.to for these seasons` : 'Not on EXT.to in any quality'}>
							{p.resolution ? `no ${p.resolution} for` : 'not available:'} {seasonRanges(p.missing)}
						</span>
					{/if}
				</div>
				{#if bulkKey === key}
					<button class="btn sm" disabled><span class="spinner"></span> Sending {bulkDone + 1}/{left.length + bulkDone}</button>
				{:else if !left.length}
					<button class="btn sm success" disabled><Check size={14} /> All sent</button>
				{:else}
					<button
						class="btn sm primary"
						onclick={() => downloadSeries(p)}
						disabled={!qbitOn || !!bulkKey}
						title={qbitOn
							? `${left.length} torrent${left.length === 1 ? '' : 's'}: season packs where available, otherwise the best release of each episode`
							: 'qBittorrent is not configured'}
					>
						<Download size={14} />
						Download {todo.length ? seasonRanges(todo) : `${left.length}`}
						<span class="ml-0.5 text-[11.5px] opacity-75">{bytes(size)}</span>
					</button>
				{/if}
			</div>
			{#if askFollow === planKey(p)}
				<div class="rounded-sm border border-accent/45 bg-accent-soft px-3 py-2.5 text-[13px]" transition:slide={{ duration: 180 }}>
					<p class="mb-2 text-fg">
						{seasonRanges(p.airing)} is still airing. Follow the series so new episodes download automatically in {p.resolution ?? p.parts.find((x) => x.airing)?.resolution ?? preferred}?
					</p>
					<div class="flex flex-wrap gap-1.5">
						<button class="btn sm primary" onclick={() => runSeries(p, true)}>Download &amp; follow</button>
						<button class="btn sm" onclick={() => runSeries(p, false)}>Download only</button>
						<button class="btn sm ghost" onclick={() => (askFollow = null)}>Cancel</button>
					</div>
				</div>
			{/if}
		{/each}
	</div>
{/if}

{#if !compact && groups.length}
	<div class="mb-4 flex flex-col gap-1.5">
		{#each groups as g (g.season + g.resolution)}
			{@const left = g.torrents.filter((t) => !isSent(t))}
			{@const key = `${g.season}:${g.resolution}`}
			{@const size = left.reduce((s, t) => s + t.size, 0)}
			<div class={[groupRow, g.resolution === preferred ? highlight : dashed]}>
				<div class="flex min-w-0 flex-wrap items-center gap-1.5 text-[12.5px]">
					<span class="tag blue">S{String(g.season).padStart(2, '0')} airing</span>
					<span class="tag accent">{g.resolution}</span>
					<span class="ml-1 font-medium text-fg">{g.episodes.length} episode{g.episodes.length === 1 ? '' : 's'}</span>
					<span class="font-mono text-[11.5px] text-muted" title={g.torrents.map((t) => t.name).join('\n')}>{episodeRanges(g.episodes)}</span>
				</div>
				{#if bulkKey === key}
					<button class="btn sm" disabled><span class="spinner"></span> Sending {bulkDone + 1}/{left.length + bulkDone}</button>
				{:else if !left.length}
					<button class="btn sm success" disabled><Check size={14} /> All sent</button>
				{:else}
					<button
						class="btn sm primary"
						onclick={() => sendAll(g)}
						disabled={!qbitOn || !!bulkKey}
						title={qbitOn ? `Send the best ${g.resolution} release of each episode not sent yet` : 'qBittorrent is not configured'}
					>
						<Download size={14} />
						{left.length === g.torrents.length ? `Download all ${left.length}` : `Download ${left.length} new`}
						<span class="ml-0.5 text-[11.5px] opacity-75">{bytes(size)}</span>
					</button>
				{/if}
			</div>
		{/each}
		{#if canFollow}
			{#if following}
				<p class="mt-1 animate-fade-up text-[12.5px] text-green">
					<Check size={13} class="inline align-[-2px]" /> Following in {following.resolution}{following.paused ? ' (paused)' : ''} – new episodes download automatically.
					<a class="ml-1 text-accent hover:underline" href="/following">Manage</a>
				</p>
			{:else}
				<label class="mt-1 flex cursor-pointer items-center gap-2 text-[12.5px] text-fg-2">
					<input type="checkbox" class="accent-accent" bind:checked={alsoFollow} />
					Also follow this series – auto-download future episodes in the quality you download now
				</label>
			{/if}
		{/if}
	</div>
{/if}

{#if !compact && torrents.length}
	<div class="mb-3.5 flex flex-col gap-2.5">
		<div class="flex flex-wrap items-center gap-1.5">
			<button class="chip sm" class:active={res === 'all'} onclick={() => (res = 'all')}>All <span class={count}>{torrents.length}</span></button>
			{#each RES_ORDER as r (r)}
				{#if resCounts.get(r)}
					<button class="chip sm" class:active={res === r} onclick={() => (res = r)}>{r} <span class={count}>{resCounts.get(r)}</span></button>
				{/if}
			{/each}
			<span class="flex-1"></span>
			<label class="inline-flex items-center gap-2 text-[12.5px] text-muted">
				Sort
				<select class="h-7.5! text-[12.5px]" bind:value={() => sort, (v) => (sortChoice = v)}>
					{#if isTv}<option value="episode">Season / episode</option>{/if}
					<option value="best">Best match</option>
					<option value="seeders">Seeders</option>
					<option value="newest">Newest</option>
					<option value="size">Size</option>
				</select>
			</label>
		</div>
		{#if isTv && seasonList.length}
			<div class="flex flex-wrap items-center gap-1.5">
				<button class="chip sm" class:active={season === 'all'} disabled={seasonLoading !== null} onclick={() => chooseSeason(null)}>All seasons</button>
				{#each seasonList as s (s)}
					<button
						class="chip sm"
						class:active={season === s}
						class:opacity-50={!seasonCounts.get(s)}
						disabled={seasonLoading !== null}
						onclick={() => chooseSeason(s)}
					>
						S{s}{#if seasonCounts.get(s)}<span class={count}>{seasonCounts.get(s)}</span>{/if}
					</button>
				{/each}
			</div>
			{#if season !== 'all'}
				{@const selectedSeason = seasons.find((item) => item.number === season)}
				{#if selectedSeason?.episodes}
					<div class="flex flex-wrap items-center gap-1.5">
						<span class="mr-1 text-[12px] text-muted">Episodes · select for 50 results each</span>
						{#each Array.from({ length: selectedSeason.episodes }, (_, index) => index + 1) as episode (episode)}
							<label class="chip sm cursor-pointer" class:active={selectedEpisodes.includes(episode)}>
								<input
									type="checkbox"
									class="sr-only"
									checked={selectedEpisodes.includes(episode)}
									disabled={seasonLoading !== null}
									onchange={(event) => toggleEpisode(selectedSeason.number, episode, event.currentTarget.checked)}
								/>
								E{String(episode).padStart(2, '0')}
							</label>
						{/each}
					</div>
				{/if}
			{/if}
		{/if}
	</div>
{/if}

{#if !visible.length}
	<div class="rounded-sm bg-elev p-4.5 text-center text-muted">
		{torrents.length ? 'No torrents match these filters.' : 'No torrents found on EXT.to.'}
	</div>
{/if}

<ul class="flex flex-col gap-1.5">
	{#each visible as t (t.id)}
		{@const r = t.release}
		{@const st = dlState(t)}
		{@const sl = seasonLabel(r)}
		<li
			class={[
				'grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 rounded-sm border transition-colors hover:border-line-strong max-[760px]:grid-cols-[1fr_auto]',
				compact ? 'px-2.5 py-2' : 'px-3 py-2.5',
				t.id === recommendedId ? highlight : 'border-line bg-elev'
			]}
		>
			<div class="flex min-w-0 flex-col gap-1.5 max-[760px]:col-span-full">
				<div class="truncate font-mono text-[12.5px] text-fg max-[760px]:break-all max-[760px]:whitespace-normal" title={t.name}>
					{#if t.id === recommendedId}<span class="mr-1 inline-flex align-[-2px] text-accent" title="Recommended pick"><Star size={13} fill="currentColor" /></span>{/if}
					{t.name}
				</div>
				<div class="flex flex-wrap items-center gap-1">
					{#if r.resolution}<span class="tag accent">{r.resolution}</span>{/if}
					{#if sl}<span class="tag blue">{sl}</span>{/if}
					{#if r.source}<span class="tag" class:red={r.source === 'CAM'}>{r.source}</span>{/if}
					{#if r.codec}<span class="tag">{r.codec}</span>{/if}
					{#if r.hdr}<span class="tag amber">{r.hdr}</span>{/if}
					{#if r.audio}<span class="tag">{r.audio}</span>{/if}
					{#if r.streaming}<span class="tag">{r.streaming}</span>{/if}
					{#if r.ro}<span class="tag teal">RO</span>{/if}
					{#if t.source === 'nyaa'}<span class="tag">Nyaa</span>{/if}
					{#if t.trusted}<span class="tag green">Trusted</span>{/if}
					{#if t.freeleech}<span class="tag green">FREELEECH</span>{/if}
					{#if t.doubleup}<span class="tag blue">2× UP</span>{/if}
					{#if t.internal}<span class="tag accent">INTERNAL</span>{/if}
					{#if !compact}<span class="ml-1 text-[11.5px] text-muted">{t.category}</span>{/if}
				</div>
			</div>
			<div class="grid grid-cols-[72px_92px_64px] items-center text-[12.5px] text-fg-2 tabular-nums max-[760px]:grid-cols-[auto_auto_auto] max-[760px]:gap-3">
				<span class="pr-3.5 text-right max-[760px]:p-0 max-[760px]:text-left">{bytes(t.size)}</span>
				<span class="flex gap-2" title="{t.seeders} seeders · {t.leechers} leechers · {t.completed} snatched">
					<span class={t.seeders === 0 ? 'text-red' : 'text-green'}>▲ {t.seeders}</span>
					<span class="text-muted">▼ {t.leechers}</span>
				</span>
				<span class="text-muted" title={t.uploadedAt ? new Date(t.uploadedAt).toLocaleString() : ''}>{ago(t.uploadedAt)}</span>
			</div>
			<div class="flex min-w-27 justify-end">
				{#if sending.has(t.id)}
					<button class="btn sm" disabled><span class="spinner"></span> Sending</button>
				{:else if st.dl}
					{@const pct = Math.floor(st.dl.progress * 100)}
					<button class="btn sm relative min-w-24 justify-center overflow-hidden" title="{st.dl.state} – click to send again" onclick={() => send(t)}>
						<span class="absolute inset-y-0 left-0 bg-green-soft transition-[width] duration-500" style="width: {pct}%"></span>
						<span class="relative font-semibold text-green">{pct >= 100 ? '✓ Done' : `${pct}%`}</span>
					</button>
				{:else if st.added}
					<button class="btn sm success animate-pop" title="Already sent – click to send again" onclick={() => send(t)}>
						<Check size={14} /> Sent
					</button>
				{:else}
					<button
						class="btn sm primary"
						onclick={() => send(t)}
						disabled={!qbitOn}
						title={qbitOn ? 'Send to qBittorrent' : 'qBittorrent is not configured'}
					>
						<Download size={14} /> Download
					</button>
				{/if}
			</div>
		</li>
	{/each}
</ul>

{#if sorted.length > limit}
	<button class="btn ghost sm mx-auto mt-2 flex" onclick={() => (expanded = !expanded)}>
		{expanded ? 'Show fewer' : `Show all ${sorted.length}`}
	</button>
{/if}

{#if !compact && isTv && season !== 'all' && onseason}
	<p class="mt-3.5 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
		Missing episodes?
		<button class="inline-flex items-center gap-1.5 text-accent hover:underline disabled:cursor-default disabled:opacity-60" disabled={seasonLoading !== null} onclick={() => onseason?.(season as number)}>
			{#if seasonLoading === season}<span class="spinner"></span>{/if}
			Search EXT.to for season {season} specifically
		</button>
		<span class="muted">(searches all available result pages)</span>
	</p>
{/if}


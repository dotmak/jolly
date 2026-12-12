<script lang="ts">
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { untrack } from 'svelte';
	import { ApiError, api } from '$lib/api';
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
		seriesPlans,
		type EpisodeGroup,
		type Have,
		type SeriesPlan
	} from '$lib/release';
	import { app } from '$lib/state/app.svelte';
	import { follow, follows, followsState, loadFollows } from '$lib/state/follows.svelte';
	import { lastSent, requestSave } from '$lib/state/save.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { AddResult, DownloadItem, MediaType, Owned, Resolution, Season, TorrentInfo } from '$lib/types';
	import Icon from './Icon.svelte';

	type SortMode = 'best' | 'episode' | 'seeders' | 'newest' | 'size';

	let {
		torrents,
		mediaType = null,
		tmdbId = null,
		seasons = [],
		compact = false,
		onseason,
		seasonLoading = null,
		airing = [],
		owned = null
	}: {
		torrents: TorrentInfo[];
		mediaType?: MediaType | null;
		tmdbId?: number | null;
		seasons?: Season[];
		compact?: boolean;
		onseason?: (n: number) => void;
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
			const r = await api<AddResult>('/api/qbit/add', {
				json: { torrentId: t.id, mediaType: mediaType ?? undefined, tmdbId: tmdbId ?? undefined }
			});
			sentNow.set(t.id, r.hash);
			toast(`Sent to qBittorrent${r.savePath ? ` → ${r.savePath}` : ''}`, 'success');
		} catch (e) {
			if (e instanceof ApiError && e.status === 409) {
				sentNow.set(t.id, t.added?.hash ?? null);
				toast('Already in qBittorrent', 'info');
			} else {
				toast(e instanceof Error ? e.message : String(e), 'error', 9000);
			}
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
		let sent = 0;
		let dupes = 0;
		const errors: string[] = [];
		for (const t of todo) {
			sending.add(t.id);
			try {
				const r = await api<AddResult>('/api/qbit/add', {
					json: { torrentId: t.id, mediaType: 'tv', tmdbId: tmdbId ?? undefined }
				});
				sentNow.set(t.id, r.hash);
				sent++;
			} catch (e) {
				if (e instanceof ApiError && e.status === 409) {
					sentNow.set(t.id, t.added?.hash ?? null);
					dupes++;
				} else errors.push(e instanceof Error ? e.message : String(e));
			} finally {
				sending.delete(t.id);
				bulkDone++;
			}
		}
		bulkKey = null;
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
	const canFollow = $derived(isTv && !!tmdbId && !!app.status?.configured.filelist);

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
</script>

{#if !compact && plans.length}
	<div class="airing series">
		<h4 class="ahead">Whole series</h4>
		{#each plans as p (planKey(p))}
			{@const left = p.torrents.filter((t) => !isSent(t))}
			{@const key = `series:${planKey(p)}`}
			{@const size = left.reduce((s, t) => s + t.size, 0)}
			{@const todo = leftSeasons(p)}
			<div class="agroup" class:pref={p.resolution === preferred || !p.resolution}>
				<div class="ainfo">
					<span class="tag accent">{planName(p)}</span>
					<span class="eps">{describePlan(p)}</span>
					{#if p.airing.length}<span class="tag blue">{seasonRanges(p.airing)} airing</span>{/if}
					{#if p.have.length}<span class="tag green" title="Already downloaded – skipped">✓ have {seasonRanges(p.have)}</span>{/if}
					{#if p.missing.length}
						<span class="range" title={p.resolution ? `No ${p.resolution} release on FileList for these seasons` : 'Not on FileList in any quality'}>
							{p.resolution ? `no ${p.resolution} for` : 'not available:'} {seasonRanges(p.missing)}
						</span>
					{/if}
				</div>
				{#if bulkKey === key}
					<button class="btn sm" disabled><span class="spinner"></span> Sending {bulkDone + 1}/{left.length + bulkDone}</button>
				{:else if !left.length}
					<button class="btn sm success" disabled><Icon name="check" size={14} /> All sent</button>
				{:else}
					<button
						class="btn sm primary"
						onclick={() => downloadSeries(p)}
						disabled={!qbitOn || !!bulkKey}
						title={qbitOn
							? `${left.length} torrent${left.length === 1 ? '' : 's'}: season packs where available, otherwise the best release of each episode`
							: 'qBittorrent is not configured'}
					>
						<Icon name="download" size={14} />
						Download {todo.length ? seasonRanges(todo) : `${left.length}`}
						<span class="asize">{bytes(size)}</span>
					</button>
				{/if}
			</div>
			{#if askFollow === planKey(p)}
				<div class="ask">
					<p>
						{seasonRanges(p.airing)} is still airing. Follow the series so new episodes download automatically in {p.resolution ?? p.parts.find((x) => x.airing)?.resolution ?? preferred}?
					</p>
					<div class="ask-btns">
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
	<div class="airing">
		{#each groups as g (g.season + g.resolution)}
			{@const left = g.torrents.filter((t) => !isSent(t))}
			{@const key = `${g.season}:${g.resolution}`}
			{@const size = left.reduce((s, t) => s + t.size, 0)}
			<div class="agroup" class:pref={g.resolution === preferred}>
				<div class="ainfo">
					<span class="tag blue">S{String(g.season).padStart(2, '0')} airing</span>
					<span class="tag accent">{g.resolution}</span>
					<span class="eps">{g.episodes.length} episode{g.episodes.length === 1 ? '' : 's'}</span>
					<span class="range" title={g.torrents.map((t) => t.name).join('\n')}>{episodeRanges(g.episodes)}</span>
				</div>
				{#if bulkKey === key}
					<button class="btn sm" disabled><span class="spinner"></span> Sending {bulkDone + 1}/{left.length + bulkDone}</button>
				{:else if !left.length}
					<button class="btn sm success" disabled><Icon name="check" size={14} /> All sent</button>
				{:else}
					<button
						class="btn sm primary"
						onclick={() => sendAll(g)}
						disabled={!qbitOn || !!bulkKey}
						title={qbitOn ? `Send the best ${g.resolution} release of each episode not sent yet` : 'qBittorrent is not configured'}
					>
						<Icon name="download" size={14} />
						{left.length === g.torrents.length ? `Download all ${left.length}` : `Download ${left.length} new`}
						<span class="asize">{bytes(size)}</span>
					</button>
				{/if}
			</div>
		{/each}
		{#if canFollow}
			{#if following}
				<p class="afollow on">
					<Icon name="check" size={13} /> Following in {following.resolution}{following.paused ? ' (paused)' : ''} – new episodes download automatically.
					<a href="/following">Manage</a>
				</p>
			{:else}
				<label class="afollow">
					<input type="checkbox" bind:checked={alsoFollow} />
					Also follow this series – auto-download future episodes in the quality you download now
				</label>
			{/if}
		{/if}
	</div>
{/if}

{#if !compact && torrents.length}
	<div class="filters">
		<div class="row">
			<button class="chip sm" class:active={res === 'all'} onclick={() => (res = 'all')}>All <span class="c">{torrents.length}</span></button>
			{#each RES_ORDER as r (r)}
				{#if resCounts.get(r)}
					<button class="chip sm" class:active={res === r} onclick={() => (res = r)}>{r} <span class="c">{resCounts.get(r)}</span></button>
				{/if}
			{/each}
			<span class="spacer"></span>
			<label class="sort">
				Sort
				<select bind:value={() => sort, (v) => (sortChoice = v)}>
					{#if isTv}<option value="episode">Season / episode</option>{/if}
					<option value="best">Best match</option>
					<option value="seeders">Seeders</option>
					<option value="newest">Newest</option>
					<option value="size">Size</option>
				</select>
			</label>
		</div>
		{#if isTv && seasonList.length}
			<div class="row seasons">
				<button class="chip sm" class:active={season === 'all'} onclick={() => (season = 'all')}>All seasons</button>
				{#each seasonList as s (s)}
					<button
						class="chip sm"
						class:active={season === s}
						class:none={!seasonCounts.get(s)}
						onclick={() => (season = s)}
					>
						S{s}{#if seasonCounts.get(s)}<span class="c">{seasonCounts.get(s)}</span>{/if}
					</button>
				{/each}
			</div>
		{/if}
	</div>
{/if}

{#if !visible.length}
	<div class="none-found">
		{torrents.length ? 'No torrents match these filters.' : 'No torrents found on FileList.'}
	</div>
{/if}

<ul class="list" class:compact>
	{#each visible as t (t.id)}
		{@const r = t.release}
		{@const st = dlState(t)}
		{@const sl = seasonLabel(r)}
		<li class:rec={t.id === recommendedId}>
			<div class="main">
				<div class="name" title={t.name}>
					{#if t.id === recommendedId}<span class="star" title="Recommended pick"><Icon name="star" size={13} /></span>{/if}
					{t.name}
				</div>
				<div class="tags">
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
					{#if !compact}<span class="cat">{t.category}</span>{/if}
				</div>
			</div>
			<div class="stats">
				<span class="size">{bytes(t.size)}</span>
				<span class="peers" title="{t.seeders} seeders · {t.leechers} leechers · {t.completed} snatched">
					<span class="s" class:zero={t.seeders === 0}>▲ {t.seeders}</span>
					<span class="l">▼ {t.leechers}</span>
				</span>
				<span class="age" title={t.uploadedAt ? new Date(t.uploadedAt).toLocaleString() : ''}>{ago(t.uploadedAt)}</span>
			</div>
			<div class="action">
				{#if sending.has(t.id)}
					<button class="btn sm" disabled><span class="spinner"></span> Sending</button>
				{:else if st.dl}
					{@const pct = Math.floor(st.dl.progress * 100)}
					<button class="btn sm progress" title="{st.dl.state} – click to send again" onclick={() => send(t)}>
						<span class="bar" style="width: {pct}%"></span>
						<span class="txt">{pct >= 100 ? '✓ Done' : `${pct}%`}</span>
					</button>
				{:else if st.added}
					<button class="btn sm success" title="Already sent – click to send again" onclick={() => send(t)}>
						<Icon name="check" size={14} /> Sent
					</button>
				{:else}
					<button
						class="btn sm primary"
						onclick={() => send(t)}
						disabled={!qbitOn}
						title={qbitOn ? 'Send to qBittorrent' : 'qBittorrent is not configured'}
					>
						<Icon name="download" size={14} /> Download
					</button>
				{/if}
			</div>
		</li>
	{/each}
</ul>

{#if sorted.length > limit}
	<button class="btn ghost sm showall" onclick={() => (expanded = !expanded)}>
		{expanded ? 'Show fewer' : `Show all ${sorted.length}`}
	</button>
{/if}

{#if !compact && isTv && season !== 'all' && onseason}
	<p class="deep">
		Missing episodes?
		<button class="link" disabled={seasonLoading !== null} onclick={() => onseason?.(season as number)}>
			{#if seasonLoading === season}<span class="spinner"></span>{/if}
			Search FileList for season {season} specifically
		</button>
		<span class="muted">(uses 1 API call)</span>
	</p>
{/if}

<style>
	.airing { display: flex; flex-direction: column; gap: 6px; margin-bottom: 16px; }
	.agroup {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 10px 8px 12px;
		border-radius: var(--radius-sm);
		background: var(--bg-elev);
		border: 1px dashed var(--border-strong);
	}
	.agroup.pref { border-style: solid; border-color: rgba(139, 123, 255, 0.55); background: linear-gradient(90deg, var(--accent-soft), var(--bg-elev) 60%); }
	.ainfo { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; font-size: 12.5px; }
	.eps { color: var(--text); font-weight: 500; margin-left: 4px; }
	.range { color: var(--muted); font-family: var(--mono); font-size: 11.5px; }
	.ahead { margin: 0 0 2px; font-size: 12px; font-weight: 600; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
	.ask {
		padding: 10px 12px;
		border-radius: var(--radius-sm);
		background: var(--accent-soft);
		border: 1px solid rgba(139, 123, 255, 0.45);
		font-size: 13px;
	}
	.ask p { margin: 0 0 8px; color: var(--text); }
	.ask-btns { display: flex; flex-wrap: wrap; gap: 6px; }
	.afollow { display: flex; align-items: center; gap: 8px; margin: 4px 0 0; font-size: 12.5px; color: var(--text-2); cursor: pointer; }
	.afollow input { accent-color: var(--accent); margin: 0; }
	.afollow.on { color: var(--green); cursor: default; }
	.afollow a { color: var(--accent); margin-left: 4px; }
	.asize { opacity: 0.75; font-size: 11.5px; margin-left: 2px; }
	.filters { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; }
	.row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
	.spacer { flex: 1; }
	.c { color: var(--muted); font-size: 11px; margin-left: 2px; }
	.chip.active .c { color: var(--text-2); }
	.chip.none { opacity: 0.5; }
	.sort { display: inline-flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12.5px; }
	.sort select { height: 30px; font-size: 12.5px; }

	.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto auto;
		align-items: center;
		gap: 16px;
		padding: 10px 12px;
		border-radius: var(--radius-sm);
		background: var(--bg-elev);
		border: 1px solid var(--border);
	}
	li.rec { border-color: rgba(139, 123, 255, 0.55); background: linear-gradient(90deg, var(--accent-soft), var(--bg-elev) 60%); }
	.compact li { padding: 8px 10px; }
	.main { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
	.name {
		font-family: var(--mono);
		font-size: 12.5px;
		color: var(--text);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.star { color: var(--accent); display: inline-flex; vertical-align: -2px; margin-right: 4px; }
	.tags { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
	.cat { color: var(--muted); font-size: 11.5px; margin-left: 4px; }
	.stats {
		display: grid;
		grid-template-columns: 72px 92px 64px;
		align-items: center;
		font-size: 12.5px;
		color: var(--text-2);
		font-variant-numeric: tabular-nums;
	}
	.size { text-align: right; padding-right: 14px; }
	.peers { display: flex; gap: 8px; }
	.s { color: var(--green); }
	.s.zero { color: var(--red); }
	.l { color: var(--muted); }
	.age { color: var(--muted); }
	.action { min-width: 108px; display: flex; justify-content: flex-end; }
	.progress { position: relative; overflow: hidden; min-width: 96px; justify-content: center; }
	.progress .bar { position: absolute; inset: 0 auto 0 0; background: var(--green-soft); transition: width 0.4s; }
	.progress .txt { position: relative; color: var(--green); font-weight: 600; }
	.none-found { padding: 18px; text-align: center; color: var(--muted); background: var(--bg-elev); border-radius: var(--radius-sm); }
	.showall { margin: 8px auto 0; display: flex; }
	.deep { margin: 14px 0 0; color: var(--muted); font-size: 13px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
	.link { background: none; border: 0; padding: 0; color: var(--accent); cursor: pointer; display: inline-flex; gap: 6px; align-items: center; }
	.link:disabled { opacity: 0.6; cursor: default; }

	@media (max-width: 760px) {
		li { grid-template-columns: 1fr auto; }
		.main { grid-column: 1 / -1; }
		.name { white-space: normal; word-break: break-all; }
		.stats { grid-template-columns: auto auto auto; gap: 12px; }
		.size { padding: 0; text-align: left; }
	}
</style>

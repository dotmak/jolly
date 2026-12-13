<script lang="ts">
	import { onMount } from 'svelte';
	import { pauseTorrents, pickAndMove, removeTorrents, resumeTorrents } from '$lib/actions/downloads';
	import { api } from '$lib/api';
	import { bytes, eta, speed } from '$lib/format';
	import { FolderInput, Pause, Play, Trash2 } from '@lucide/svelte';
	import { parseRelease } from '$lib/release';
	import { slide } from 'svelte/transition';
	import { app } from '$lib/state/app.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { DownloadItem } from '$lib/types';

	let scope = $state<'app' | 'all'>('app');
	let list = $state<DownloadItem[] | null>(null);
	let error = $state<string | null>(null);
	let busy = $state<string | null>(null);
	const qbitOn = $derived(app.status?.configured.qbit ?? true);

	const STATES: Record<string, [string, string]> = {
		downloading: ['Downloading', 'accent'],
		forcedDL: ['Downloading', 'accent'],
		metaDL: ['Fetching metadata', 'accent'],
		forcedMetaDL: ['Fetching metadata', 'accent'],
		stalledDL: ['Stalled', 'amber'],
		queuedDL: ['Queued', ''],
		checkingDL: ['Checking', ''],
		allocating: ['Allocating', ''],
		pausedDL: ['Paused', ''],
		stoppedDL: ['Paused', ''],
		uploading: ['Seeding', 'green'],
		forcedUP: ['Seeding', 'green'],
		stalledUP: ['Seeding', 'green'],
		queuedUP: ['Queued', 'green'],
		checkingUP: ['Checking', ''],
		pausedUP: ['Completed', 'green'],
		stoppedUP: ['Completed', 'green'],
		checkingResumeData: ['Checking', ''],
		moving: ['Moving', ''],
		error: ['Error', 'red'],
		missingFiles: ['Missing files', 'red']
	};
	const stateOf = (s: string) => STATES[s] ?? [s, ''];
	const BAR: Record<string, string> = {
		accent: 'bg-linear-90 from-accent-2 to-accent',
		green: 'bg-green',
		amber: 'bg-amber',
		red: 'bg-red'
	};
	const isPaused = (s: string) => /^(paused|stopped)/.test(s);

	let req = 0;
	async function refresh() {
		const my = ++req;
		try {
			const r = await api<{ torrents: DownloadItem[] }>(`/api/qbit/torrents?scope=${scope}`);
			if (my !== req) return;
			list = r.torrents;
			error = null;
		} catch (e) {
			if (my === req) error = e instanceof Error ? e.message : String(e);
		}
	}

	onMount(() => {
		let timer: ReturnType<typeof setTimeout>;
		let alive = true;
		const loop = async () => {
			if (!document.hidden) await refresh();
			if (alive) timer = setTimeout(loop, 3000);
		};
		loop();
		return () => {
			alive = false;
			clearTimeout(timer);
		};
	});

	function setScope(s: 'app' | 'all') {
		scope = s;
		list = null;
		refresh();
	}

	async function control(t: DownloadItem) {
		const action = isPaused(t.state) ? 'resume' : 'pause';
		busy = t.hash;
		try {
			await (action === 'pause' ? pauseTorrents : resumeTorrents)([t.hash]);
			await refresh();
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		} finally {
			busy = null;
		}
	}

	// ---- move (one torrent) to another library folder ---------------------------------------
	const canMove = $derived(!!app.status?.library.mode);

	async function move(t: DownloadItem) {
		busy = t.hash;
		try {
			const to = await pickAndMove([t.hash], {
				title: t.name,
				// tv/movie decides which folder the picker opens in; guess from the name if Jolly didn't send it
				mediaType: t.mediaType ?? (parseRelease(t.name).season !== null ? 'tv' : 'movie'),
				tmdbId: t.tmdbId ?? null
			});
			if (to) {
				toast(`Moving “${t.name}” → ${to}`, 'success');
				await refresh();
			}
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error', 8000);
		} finally {
			busy = null;
		}
	}

	// ---- remove (one torrent): asks whether to keep the downloaded files -------------------
	let confirmRemove = $state<string | null>(null);

	async function remove(t: DownloadItem, deleteFiles: boolean) {
		confirmRemove = null;
		busy = t.hash;
		try {
			await removeTorrents([t.hash], deleteFiles);
			toast(deleteFiles ? `Removed “${t.name}” and deleted its files` : `Removed “${t.name}” – files kept`, 'success');
			await refresh();
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		} finally {
			busy = null;
		}
	}

	// ---- pause / resume everything in the current view -----------------------------------
	const running = $derived((list ?? []).filter((t) => !isPaused(t.state)));
	const paused = $derived((list ?? []).filter((t) => isPaused(t.state)));
	let bulk = $state<'pause' | 'resume' | null>(null);

	async function all(action: 'pause' | 'resume') {
		const targets = action === 'pause' ? running : paused;
		if (!targets.length) return;
		bulk = action;
		try {
			await (action === 'pause' ? pauseTorrents : resumeTorrents)(targets.map((t) => t.hash));
			toast(`${action === 'pause' ? 'Paused' : 'Resumed'} ${targets.length} torrent${targets.length === 1 ? '' : 's'}`, 'success');
			await refresh();
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		} finally {
			bulk = null;
		}
	}

	const totals = $derived.by(() => {
		const l = list ?? [];
		return {
			down: l.reduce((a, t) => a + t.dlspeed, 0),
			up: l.reduce((a, t) => a + t.upspeed, 0),
			active: l.filter((t) => t.progress < 1).length
		};
	});
</script>

<div class="page-head">
	<div>
		<h1>Downloads</h1>
		<p>
			{#if list}
				{list.length} torrent{list.length === 1 ? '' : 's'} · {totals.active} downloading · ↓ {speed(totals.down)} · ↑ {speed(totals.up)}
			{:else}
				Live view of qBittorrent
			{/if}
		</p>
	</div>
	<div class="flex flex-wrap items-center gap-2">
		{#if list?.length}
			<button
				class="btn sm"
				onclick={() => all('pause')}
				disabled={!running.length || !!bulk}
				title={scope === 'app' ? 'Pause every torrent sent from Jolly' : 'Pause every torrent in qBittorrent'}
			>
				{#if bulk === 'pause'}<span class="spinner"></span>{:else}<Pause size={14} />{/if}
				Pause all{running.length ? ` (${running.length})` : ''}
			</button>
			<button
				class="btn sm"
				onclick={() => all('resume')}
				disabled={!paused.length || !!bulk}
				title={scope === 'app' ? 'Resume every torrent sent from Jolly' : 'Resume every torrent in qBittorrent'}
			>
				{#if bulk === 'resume'}<span class="spinner"></span>{:else}<Play size={14} />{/if}
				Resume all{paused.length ? ` (${paused.length})` : ''}
			</button>
		{/if}
	<div class="seg">
		<button class:active={scope === 'app'} onclick={() => setScope('app')}>Sent from here</button>
		<button class:active={scope === 'all'} onclick={() => setScope('all')}>All torrents</button>
	</div>
	</div>
</div>

{#if !qbitOn}
	<div class="empty">Set <code>QBIT_URL</code> to connect qBittorrent.</div>
{:else if error}
	<div class="error-box">{error}</div>
{:else if !list}
	<div class="flex flex-col gap-2.5">{#each Array(4) as _, i (i)}<div class="skeleton h-21.5 rounded-md"></div>{/each}</div>
{:else if !list.length}
	<div class="empty">
		{scope === 'app' ? 'Nothing sent from Jolly yet. Find something on Discover and hit Download.' : 'qBittorrent has no torrents.'}
	</div>
{:else}
	<div class="flex flex-col gap-2.5">
		{#each list as t (t.hash)}
			{@const [label, color] = stateOf(t.state)}
			{@const pct = Math.floor(t.progress * 1000) / 10}
			<div class="flex animate-fade-up flex-col gap-2.5 rounded-md border border-line bg-surface px-4 py-3.5" out:slide={{ duration: 200 }}>
				<div class="flex min-w-0 items-center gap-2.5">
					<span class="min-w-0 flex-1 truncate font-mono text-[13px]" title={t.name}>{t.name}</span>
					<span class="tag {color}">{label}</span>
					<button class="btn sm ghost" onclick={() => control(t)} disabled={busy === t.hash} title={isPaused(t.state) ? 'Resume' : 'Pause'}>
						{#if isPaused(t.state)}<Play size={14} />{:else}<Pause size={14} />{/if}
					</button>
					{#if canMove}
						<button class="btn sm ghost" onclick={() => move(t)} disabled={busy === t.hash} title="Move to another folder…">
							<FolderInput size={14} />
						</button>
					{/if}
					<button
						class="btn sm ghost hover:enabled:text-red"
						onclick={() => (confirmRemove = confirmRemove === t.hash ? null : t.hash)}
						disabled={busy === t.hash}
						title="Remove from qBittorrent…"
					>
						<Trash2 size={14} />
					</button>
				</div>
				{#if confirmRemove === t.hash}
					<div
						class="flex flex-wrap items-center justify-between gap-2.5 rounded-sm border border-red/35 bg-red/8 px-3 py-2.5 text-[13px]"
						transition:slide={{ duration: 180 }}
					>
						<span>Remove this torrent from qBittorrent?</span>
						<div class="flex flex-wrap gap-1.5">
							<button class="btn sm" onclick={() => remove(t, false)} title="Stop seeding and remove it from qBittorrent; the video files stay on disk">
								Remove, keep files
							</button>
							<button class="btn sm border-red! bg-red! text-white hover:enabled:brightness-110" onclick={() => remove(t, true)} title="Remove it from qBittorrent and delete the downloaded files from disk">
								<Trash2 size={14} /> Remove and delete files
							</button>
							<button class="btn sm ghost" onclick={() => (confirmRemove = null)}>Cancel</button>
						</div>
					</div>
				{/if}
				<div class="h-1.5 overflow-hidden rounded-full bg-elev">
					<span
						class="block h-full rounded-full transition-[width] duration-500 ease-out {BAR[color] ?? 'bg-muted'}"
						style="width: {pct}%"
					></span>
				</div>
				<div class="flex flex-wrap gap-x-4.5 gap-y-1 text-[12.5px] text-fg-2 tabular-nums">
					<span><b>{pct}%</b> of {bytes(t.size)}</span>
					{#if t.progress < 1}
						<span>↓ {speed(t.dlspeed)}</span>
						<span>ETA {eta(t.eta)}</span>
						<span>{t.seeds} seeds · {t.leechs} peers</span>
					{:else}
						<span>↑ {speed(t.upspeed)}</span>
						<span>ratio {t.ratio.toFixed(2)}</span>
					{/if}
					<span class="ml-auto max-w-[45%] truncate font-mono text-[11.5px] text-muted" title={t.savePath}>{t.savePath}</span>
				</div>
			</div>
		{/each}
	</div>
{/if}


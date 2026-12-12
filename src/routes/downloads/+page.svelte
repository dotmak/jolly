<script lang="ts">
	import { onMount } from 'svelte';
	import { pauseTorrents, removeTorrents, resumeTorrents } from '$lib/actions/downloads';
	import { api } from '$lib/api';
	import { bytes, eta, speed } from '$lib/format';
	import Icon from '$lib/components/Icon.svelte';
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
	<div class="head-actions">
		{#if list?.length}
			<button
				class="btn sm"
				onclick={() => all('pause')}
				disabled={!running.length || !!bulk}
				title={scope === 'app' ? 'Pause every torrent sent from Jolly' : 'Pause every torrent in qBittorrent'}
			>
				{#if bulk === 'pause'}<span class="spinner"></span>{:else}<Icon name="pause" size={14} />{/if}
				Pause all{running.length ? ` (${running.length})` : ''}
			</button>
			<button
				class="btn sm"
				onclick={() => all('resume')}
				disabled={!paused.length || !!bulk}
				title={scope === 'app' ? 'Resume every torrent sent from Jolly' : 'Resume every torrent in qBittorrent'}
			>
				{#if bulk === 'resume'}<span class="spinner"></span>{:else}<Icon name="play" size={14} />{/if}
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
	<div class="rows">{#each Array(4) as _, i (i)}<div class="skeleton ph"></div>{/each}</div>
{:else if !list.length}
	<div class="empty">
		{scope === 'app' ? 'Nothing sent from Jolly yet. Find something on Discover and hit Download.' : 'qBittorrent has no torrents.'}
	</div>
{:else}
	<div class="rows">
		{#each list as t (t.hash)}
			{@const [label, color] = stateOf(t.state)}
			{@const pct = Math.floor(t.progress * 1000) / 10}
			<div class="row">
				<div class="top">
					<span class="name" title={t.name}>{t.name}</span>
					<span class="tag {color}">{label}</span>
					<button class="btn sm ghost" onclick={() => control(t)} disabled={busy === t.hash} title={isPaused(t.state) ? 'Resume' : 'Pause'}>
						<Icon name={isPaused(t.state) ? 'play' : 'pause'} size={14} />
					</button>
					<button
						class="btn sm ghost danger"
						onclick={() => (confirmRemove = confirmRemove === t.hash ? null : t.hash)}
						disabled={busy === t.hash}
						title="Remove from qBittorrent…"
					>
						<Icon name="trash" size={14} />
					</button>
				</div>
				{#if confirmRemove === t.hash}
					<div class="confirm">
						<span>Remove this torrent from qBittorrent?</span>
						<div class="confirm-btns">
							<button class="btn sm" onclick={() => remove(t, false)} title="Stop seeding and remove it from qBittorrent; the video files stay on disk">
								Remove, keep files
							</button>
							<button class="btn sm danger-solid" onclick={() => remove(t, true)} title="Remove it from qBittorrent and delete the downloaded files from disk">
								<Icon name="trash" size={14} /> Remove and delete files
							</button>
							<button class="btn sm ghost" onclick={() => (confirmRemove = null)}>Cancel</button>
						</div>
					</div>
				{/if}
				<div class="bar"><span class={color || 'muted'} style="width: {pct}%"></span></div>
				<div class="meta">
					<span><b>{pct}%</b> of {bytes(t.size)}</span>
					{#if t.progress < 1}
						<span>↓ {speed(t.dlspeed)}</span>
						<span>ETA {eta(t.eta)}</span>
						<span>{t.seeds} seeds · {t.leechs} peers</span>
					{:else}
						<span>↑ {speed(t.upspeed)}</span>
						<span>ratio {t.ratio.toFixed(2)}</span>
					{/if}
					<span class="path" title={t.savePath}>{t.savePath}</span>
				</div>
			</div>
		{/each}
	</div>
{/if}

<style>
	.head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.danger:hover:not(:disabled) { color: var(--red); }
	.danger-solid { background: var(--red); border-color: var(--red); color: #fff; }
	.danger-solid:hover:not(:disabled) { filter: brightness(1.1); }
	.confirm {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		padding: 10px 12px;
		border-radius: var(--radius-sm);
		background: rgba(248, 113, 113, 0.08);
		border: 1px solid rgba(248, 113, 113, 0.35);
		font-size: 13px;
	}
	.confirm-btns { display: flex; flex-wrap: wrap; gap: 6px; }
	.rows { display: flex; flex-direction: column; gap: 10px; }
	.ph { height: 86px; border-radius: var(--radius); }
	.row {
		padding: 14px 16px;
		border-radius: var(--radius);
		background: var(--surface);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.top { display: flex; align-items: center; gap: 10px; min-width: 0; }
	.name { flex: 1; min-width: 0; font-family: var(--mono); font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.bar { height: 6px; border-radius: 999px; background: var(--bg-elev); overflow: hidden; }
	.bar span { display: block; height: 100%; border-radius: 999px; background: var(--muted); transition: width 0.5s; }
	.bar .accent { background: linear-gradient(90deg, var(--accent-2), var(--accent)); }
	.bar .green { background: var(--green); }
	.bar .amber { background: var(--amber); }
	.bar .red { background: var(--red); }
	.meta { display: flex; flex-wrap: wrap; gap: 4px 18px; font-size: 12.5px; color: var(--text-2); font-variant-numeric: tabular-nums; }
	.path { margin-left: auto; color: var(--muted); font-family: var(--mono); font-size: 11.5px; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>

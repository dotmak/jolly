<script lang="ts">
	import { onMount } from 'svelte';
	import Icon from '$lib/components/Icon.svelte';
	import { ago, date } from '$lib/format';
	import { openTitle } from '$lib/nav';
	import { app } from '$lib/state/app.svelte';
	import { checkNow, follows, followsState, loadFollows, patchFollow, unfollow } from '$lib/state/follows.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { FollowInfo, Resolution } from '$lib/types';

	const QUALITIES: Resolution[] = ['2160p', '1080p', '720p', 'SD'];
	let error = $state<string | null>(null);
	let confirmId = $state<number | null>(null);

	const list = $derived(
		[...follows.values()].sort((a, b) => {
			// waiting episodes first, then the soonest next episode, then A–Z
			const w = Number(b.missing.length > 0) - Number(a.missing.length > 0);
			if (w) return w;
			const na = a.nextEpisode?.airDate ?? '9999';
			const nb = b.nextEpisode?.airDate ?? '9999';
			return na.localeCompare(nb) || a.title.localeCompare(b.title);
		})
	);
	const ready = $derived(!!(app.status?.configured.qbit && app.status?.configured.filelist));

	onMount(() => {
		loadFollows().catch((e) => (error = e instanceof Error ? e.message : String(e)));
	});

	async function run(fn: () => Promise<unknown>) {
		try {
			await fn();
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error', 8000);
		}
	}

	async function check() {
		await run(async () => {
			const n = await checkNow();
			toast(n ? `Sent ${n} new episode${n === 1 ? '' : 's'} to qBittorrent` : 'No new episodes found', n ? 'success' : 'info');
		});
	}

	const pad = (n: number) => String(n).padStart(2, '0');
	const ep = (s: number, e: number) => `S${pad(s)}E${pad(e)}`;

	function missingLabel(f: FollowInfo) {
		const m = f.missing;
		if (m.length === 1) return `${ep(m[0].season, m[0].episode)} aired – waiting for a ${f.resolution} release`;
		return `${m.length} aired episodes waiting for a ${f.resolution} release (${ep(m[0].season, m[0].episode)}…)`;
	}
</script>

<div class="page-head">
	<div>
		<h1>Following</h1>
		<p>New episodes of these series are sent to qBittorrent automatically – once each, in the quality you chose.</p>
	</div>
	<button class="btn" onclick={check} disabled={followsState.checking || !list.length || !ready} title="Look for new episodes now (may use a few FileList API calls)">
		{#if followsState.checking}<span class="spinner"></span>{:else}<Icon name="refresh" size={15} />{/if}
		Check now
	</button>
</div>

{#if !ready && app.status}
	<div class="error-box">Auto-download needs both FileList and qBittorrent configured.</div>
{/if}
{#if error}<div class="error-box">{error}</div>{/if}

{#if followsState.loaded && !list.length}
	<div class="empty">
		Not following anything yet. Open a series that is still airing and choose <b>Auto-download new episodes</b>.
	</div>
{/if}

<ul class="list">
	{#each list as f (f.tmdbId)}
		<li class:paused={f.paused}>
			<button class="poster" onclick={() => openTitle('tv', f.tmdbId)} title="Open {f.title}">
				{#if f.poster}<img src={f.poster} alt="" loading="lazy" />{:else}<span>{f.title.slice(0, 1)}</span>{/if}
			</button>
			<div class="body">
				<div class="top">
					<button class="title" onclick={() => openTitle('tv', f.tmdbId)}>{f.title}{#if f.year}<span class="year"> ({f.year})</span>{/if}</button>
					{#if f.paused}<span class="tag">Paused</span>{/if}
					{#if f.status === 'Ended' || f.status === 'Canceled'}<span class="tag amber">{f.status}</span>{/if}
				</div>
				<div class="facts">
					{#if f.nextEpisode}
						<span>Next <b>{ep(f.nextEpisode.season, f.nextEpisode.episode)}</b> {date(f.nextEpisode.airDate)}</span>
					{:else}
						<span>No upcoming episode announced</span>
					{/if}
					<span>From {ep(f.from.season, f.from.episode)}</span>
					{#if f.sent.length}
						<span title={f.sent.map((s) => `${ep(s.season, s.episode)}  ${s.name}`).join('\n')}>
							{f.sent.length} sent · latest <b>{ep(f.sent[0].season, f.sent[0].episode)}</b> {ago(f.sent[0].addedAt)}
						</span>
					{/if}
					{#if f.checkedAt}<span class="dim">checked {ago(f.checkedAt)}</span>{/if}
				</div>
				{#if f.missing.length}<div class="warn">{missingLabel(f)}</div>{/if}
				{#if f.lastError}<div class="err">{f.lastError}</div>{/if}
				{#if f.location}<div class="dim small">Saves to {f.location.path || '/'}{f.location.subfolder ? `/${f.location.subfolder}` : ''}</div>{/if}
			</div>
			<div class="side">
				<div class="qs" role="group" aria-label="Quality">
					{#each QUALITIES as q (q)}
						<button class="chip sm" class:active={f.resolution === q} onclick={() => run(() => patchFollow(f.tmdbId, { resolution: q }))}>{q}</button>
					{/each}
				</div>
				<div class="actions">
					<button class="btn sm ghost" onclick={() => run(() => patchFollow(f.tmdbId, { paused: !f.paused }))}>
						<Icon name={f.paused ? 'play' : 'pause'} size={14} /> {f.paused ? 'Resume' : 'Pause'}
					</button>
					{#if confirmId === f.tmdbId}
						<button class="btn sm danger" onclick={() => run(async () => { await unfollow(f.tmdbId); confirmId = null; })}>Remove?</button>
					{:else}
						<button class="btn sm ghost" onclick={() => (confirmId = f.tmdbId)}><Icon name="x" size={14} /> Remove</button>
					{/if}
				</div>
			</div>
		</li>
	{/each}
</ul>

<style>
	.empty { padding: 28px; text-align: center; color: var(--muted); background: var(--bg-elev); border-radius: var(--radius); }
	.error-box { margin-bottom: 16px; }
	.list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
	li {
		display: grid;
		grid-template-columns: 64px minmax(0, 1fr) auto;
		gap: 16px;
		align-items: center;
		padding: 12px;
		border-radius: var(--radius);
		background: var(--bg-elev);
		border: 1px solid var(--border);
	}
	li.paused { opacity: 0.6; }
	.poster { width: 64px; aspect-ratio: 2 / 3; padding: 0; border: 0; border-radius: var(--radius-sm); overflow: hidden; background: var(--surface); cursor: pointer; color: var(--muted); font-size: 22px; }
	.poster img { width: 100%; height: 100%; object-fit: cover; display: block; }
	.body { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
	.top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
	.title { background: none; border: 0; padding: 0; color: var(--text); font: inherit; font-weight: 600; font-size: 15px; cursor: pointer; text-align: left; }
	.title:hover, .title:focus-visible { color: var(--accent); outline: none; }
	.year { color: var(--muted); font-weight: 400; }
	.facts { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 12.5px; color: var(--text-2); }
	.dim { color: var(--muted); }
	.small { font-size: 12px; }
	.warn { font-size: 12.5px; color: var(--amber); }
	.err { font-size: 12.5px; color: var(--red); }
	.side { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; }
	.qs { display: flex; gap: 4px; }
	.actions { display: flex; gap: 6px; }
	.danger { color: var(--red); border-color: var(--red); }
	@media (max-width: 760px) {
		li { grid-template-columns: 52px minmax(0, 1fr); }
		.poster { width: 52px; }
		.side { grid-column: 1 / -1; align-items: flex-start; }
	}
</style>

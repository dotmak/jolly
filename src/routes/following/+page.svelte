<script lang="ts">
	import { onMount } from 'svelte';
	import { Pause, Play, RefreshCw, X } from '@lucide/svelte';
	import { flip } from 'svelte/animate';
	import { fade } from 'svelte/transition';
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
		{#if followsState.checking}<span class="spinner"></span>{:else}<RefreshCw size={15} />{/if}
		Check now
	</button>
</div>

{#if !ready && app.status}
	<div class="error-box mb-4">Auto-download needs both FileList and qBittorrent configured.</div>
{/if}
{#if error}<div class="error-box mb-4">{error}</div>{/if}

{#if followsState.loaded && !list.length}
	<div class="rounded-md bg-elev p-7 text-center text-muted">
		Not following anything yet. Open a series that is still airing and choose <b>Auto-download new episodes</b>.
	</div>
{/if}

<ul class="flex flex-col gap-2.5">
	{#each list as f (f.tmdbId)}
		<li
			class={[
				'grid grid-cols-[64px_minmax(0,1fr)_auto] items-center gap-4 rounded-md border border-line bg-elev p-3 transition-opacity max-[760px]:grid-cols-[52px_minmax(0,1fr)]',
				f.paused && 'opacity-60'
			]}
			animate:flip={{ duration: 200 }}
			out:fade={{ duration: 150 }}
		>
			<button
				class="group aspect-2/3 w-16 overflow-hidden rounded-sm bg-surface text-[22px] text-muted max-[760px]:w-13"
				onclick={() => openTitle('tv', f.tmdbId)} title="Open {f.title}">
				{#if f.poster}<img
						class="size-full object-cover transition-transform duration-300 group-hover:scale-105"
						src={f.poster}
						alt=""
						loading="lazy"
					/>{:else}<span>{f.title.slice(0, 1)}</span>{/if}
			</button>
			<div class="flex min-w-0 flex-col gap-1.5">
				<div class="flex flex-wrap items-center gap-2">
					<button
						class="text-left text-[15px] font-semibold text-fg transition-colors hover:text-accent focus-visible:text-accent focus-visible:outline-none"
						onclick={() => openTitle('tv', f.tmdbId)}>{f.title}{#if f.year}<span class="font-normal text-muted"> ({f.year})</span>{/if}</button>
					{#if f.paused}<span class="tag">Paused</span>{/if}
					{#if f.status === 'Ended' || f.status === 'Canceled'}<span class="tag amber">{f.status}</span>{/if}
				</div>
				<div class="flex flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] text-fg-2">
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
					{#if f.checkedAt}<span class="text-muted">checked {ago(f.checkedAt)}</span>{/if}
				</div>
				{#if f.missing.length}<div class="text-[12.5px] text-amber">{missingLabel(f)}</div>{/if}
				{#if f.lastError}<div class="text-[12.5px] text-red">{f.lastError}</div>{/if}
				{#if f.location}<div class="text-xs text-muted">Saves to {f.location.path || '/'}{f.location.subfolder ? `/${f.location.subfolder}` : ''}</div>{/if}
			</div>
			<div class="flex flex-col items-end gap-2 max-[760px]:col-span-full max-[760px]:items-start">
				<div class="flex gap-1" role="group" aria-label="Quality">
					{#each QUALITIES as q (q)}
						<button class="chip sm" class:active={f.resolution === q} onclick={() => run(() => patchFollow(f.tmdbId, { resolution: q }))}>{q}</button>
					{/each}
				</div>
				<div class="flex gap-1.5">
					<button class="btn sm ghost" onclick={() => run(() => patchFollow(f.tmdbId, { paused: !f.paused }))}>
						{#if f.paused}<Play size={14} />{:else}<Pause size={14} />{/if} {f.paused ? 'Resume' : 'Pause'}
					</button>
					{#if confirmId === f.tmdbId}
						<button class="btn sm danger animate-pop" onclick={() => run(async () => { await unfollow(f.tmdbId); confirmId = null; })}>Remove?</button>
					{:else}
						<button class="btn sm ghost" onclick={() => (confirmId = f.tmdbId)}><X size={14} /> Remove</button>
					{/if}
				</div>
			</div>
		</li>
	{/each}
</ul>


<script lang="ts">
	import { onMount } from 'svelte';
	import { date } from '$lib/format';
	import { airingSeasons } from '$lib/release';
	import { app } from '$lib/state/app.svelte';
	import { follow, follows, followsState, loadFollows, patchFollow, unfollow } from '$lib/state/follows.svelte';
	import { requestFolder } from '$lib/state/save.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { Resolution, TitleDetails } from '$lib/types';
	import Icon from './Icon.svelte';

	let { d }: { d: TitleDetails } = $props();

	const QUALITIES: Resolution[] = ['2160p', '1080p', '720p', 'SD'];

	const current = $derived(follows.get(d.id) ?? null);
	const pickLocation = $derived(!!app.status?.library.mode);
	const airing = $derived(airingSeasons(d));
	const seasonOut = $derived.by(() => {
		const s = d.lastEpisode && airing.includes(d.lastEpisode.season) ? d.lastEpisode : null;
		return s ? { season: s.season, count: s.episode } : null;
	});

	let open = $state(false);
	let quality = $state<Resolution>('1080p');
	let from = $state<'next' | 'season'>('next');
	let busy = $state(false);

	onMount(() => {
		quality = app.status?.preferredResolution ?? '1080p';
		if (!followsState.loaded) loadFollows().catch(() => {});
	});

	async function save() {
		busy = true;
		try {
			let location = null;
			if (pickLocation) {
				const picked = await requestFolder({ mediaType: 'tv', tmdbId: d.id, title: d.title });
				if (!picked) return;
				location = { path: picked.path, subfolder: picked.subfolder };
			}
			await follow({ tmdbId: d.id, resolution: quality, from, location });
			open = false;
			toast(
				from === 'season' && seasonOut
					? `Following ${d.title} in ${quality} – grabbing the ${seasonOut.count} episode(s) already out`
					: `Following ${d.title} – new episodes download automatically in ${quality}`,
				'success',
				6000
			);
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error', 8000);
		} finally {
			busy = false;
		}
	}

	async function setQuality(q: Resolution) {
		try {
			await patchFollow(d.id, { resolution: q });
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		}
	}

	async function stop() {
		try {
			await unfollow(d.id);
			toast(`Stopped following ${d.title}`, 'info');
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		}
	}

	const pad = (n: number) => String(n).padStart(2, '0');
</script>

<div class="follow" class:on={!!current}>
	{#if current}
		<div class="line">
			<span class="badge"><Icon name="check" size={13} /> Following{current.paused ? ' (paused)' : ''}</span>
			<span class="muted">
				New episodes from S{pad(current.from.season)}E{pad(current.from.episode)} download automatically in
			</span>
			<div class="qs">
				{#each QUALITIES as q (q)}
					<button class="chip sm" class:active={current.resolution === q} onclick={() => setQuality(q)}>{q}</button>
				{/each}
			</div>
			<span class="spacer"></span>
			<a class="btn sm ghost" href="/following">Queue</a>
			<button class="btn sm ghost" onclick={stop}>Unfollow</button>
		</div>
		{#if current.sent.length || current.missing.length || d.nextEpisode}
			<div class="sub muted">
				{#if current.sent.length}{current.sent.length} sent · latest S{pad(current.sent[0].season)}E{pad(current.sent[0].episode)}{/if}
				{#if current.missing.length}<span class="warn">· {current.missing.length} aired, waiting for a {current.resolution} release</span>{/if}
				{#if d.nextEpisode}· next S{pad(d.nextEpisode.season)}E{pad(d.nextEpisode.episode)} {date(d.nextEpisode.airDate)}{/if}
			</div>
		{/if}
	{:else if !open}
		<div class="line">
			<button class="btn sm primary" onclick={() => (open = true)}>
				<Icon name="download" size={14} /> Auto-download new episodes
			</button>
			<span class="muted">Follow this series and each new episode is sent to qBittorrent once, in the quality you pick.</span>
		</div>
	{:else}
		<div class="form">
			<div class="line">
				<span class="lbl">Quality</span>
				<div class="qs">
					{#each QUALITIES as q (q)}
						<button class="chip sm" class:active={quality === q} onclick={() => (quality = q)}>{q}</button>
					{/each}
				</div>
			</div>
			<div class="line">
				<span class="lbl">Start</span>
				<div class="qs">
					<button class="chip sm" class:active={from === 'next'} onclick={() => (from = 'next')}>
						{#if d.nextEpisode}Next episode (S{pad(d.nextEpisode.season)}E{pad(d.nextEpisode.episode)}{d.nextEpisode.airDate ? `, ${date(d.nextEpisode.airDate)}` : ''}){:else}Next episode{/if}
					</button>
					{#if seasonOut}
						<button class="chip sm" class:active={from === 'season'} onclick={() => (from = 'season')}>
							All of season {seasonOut.season} ({seasonOut.count} out)
						</button>
					{/if}
				</div>
			</div>
			<div class="line">
				<button class="btn sm primary" onclick={save} disabled={busy}>
					{#if busy}<span class="spinner"></span>{:else}<Icon name="check" size={14} />{/if}
					{pickLocation ? 'Choose folder & follow' : 'Follow'}
				</button>
				<button class="btn sm ghost" onclick={() => (open = false)} disabled={busy}>Cancel</button>
			</div>
		</div>
	{/if}
</div>

<style>
	.follow {
		margin: 18px 0 4px;
		padding: 12px 14px;
		border-radius: var(--radius-sm);
		background: var(--bg-elev);
		border: 1px solid var(--border);
		display: flex;
		flex-direction: column;
		gap: 8px;
		font-size: 13px;
	}
	.follow.on { border-color: rgba(52, 211, 153, 0.4); }
	.line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
	.form { display: flex; flex-direction: column; gap: 10px; }
	.lbl { width: 56px; color: var(--muted); }
	.qs { display: flex; flex-wrap: wrap; gap: 6px; }
	.spacer { flex: 1; }
	.badge { display: inline-flex; align-items: center; gap: 4px; color: var(--green); font-weight: 600; }
	.muted { color: var(--muted); }
	.sub { font-size: 12.5px; }
	.warn { color: var(--amber); }
</style>

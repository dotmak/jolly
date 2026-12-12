<script lang="ts">
	import { onMount } from 'svelte';
	import { date } from '$lib/format';
	import { airingSeasons } from '$lib/release';
	import { app } from '$lib/state/app.svelte';
	import { follow, follows, followsState, loadFollows, patchFollow, unfollow } from '$lib/state/follows.svelte';
	import { requestFolder } from '$lib/state/save.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { Resolution, TitleDetails } from '$lib/types';
	import { Check, Download } from '@lucide/svelte';
	import { slide } from 'svelte/transition';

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

<div
	class={[
		'mt-4.5 mb-1 flex flex-col gap-2 rounded-sm border bg-elev px-3.5 py-3 text-[13px] transition-colors duration-300',
		current ? 'border-green/40' : 'border-line'
	]}
>
	{#if current}
		<div class="flex flex-wrap items-center gap-2">
			<span class="inline-flex animate-pop items-center gap-1 font-semibold text-green"><Check size={13} /> Following{current.paused ? ' (paused)' : ''}</span>
			<span class="muted">
				New episodes from S{pad(current.from.season)}E{pad(current.from.episode)} download automatically in
			</span>
			<div class="flex flex-wrap gap-1.5">
				{#each QUALITIES as q (q)}
					<button class="chip sm" class:active={current.resolution === q} onclick={() => setQuality(q)}>{q}</button>
				{/each}
			</div>
			<span class="flex-1"></span>
			<a class="btn sm ghost" href="/following">Queue</a>
			<button class="btn sm ghost" onclick={stop}>Unfollow</button>
		</div>
		{#if current.sent.length || current.missing.length || d.nextEpisode}
			<div class="text-[12.5px] text-muted">
				{#if current.sent.length}{current.sent.length} sent · latest S{pad(current.sent[0].season)}E{pad(current.sent[0].episode)}{/if}
				{#if current.missing.length}<span class="text-amber">· {current.missing.length} aired, waiting for a {current.resolution} release</span>{/if}
				{#if d.nextEpisode}· next S{pad(d.nextEpisode.season)}E{pad(d.nextEpisode.episode)} {date(d.nextEpisode.airDate)}{/if}
			</div>
		{/if}
	{:else if !open}
		<div class="flex flex-wrap items-center gap-2">
			<button class="btn sm primary" onclick={() => (open = true)}>
				<Download size={14} /> Auto-download new episodes
			</button>
			<span class="muted">Follow this series and each new episode is sent to qBittorrent once, in the quality you pick.</span>
		</div>
	{:else}
		<div class="flex flex-col gap-2.5" transition:slide={{ duration: 180 }}>
			<div class="flex flex-wrap items-center gap-2">
				<span class="w-14 text-muted">Quality</span>
				<div class="flex flex-wrap gap-1.5">
					{#each QUALITIES as q (q)}
						<button class="chip sm" class:active={quality === q} onclick={() => (quality = q)}>{q}</button>
					{/each}
				</div>
			</div>
			<div class="flex flex-wrap items-center gap-2">
				<span class="w-14 text-muted">Start</span>
				<div class="flex flex-wrap gap-1.5">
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
			<div class="flex flex-wrap items-center gap-2">
				<button class="btn sm primary" onclick={save} disabled={busy}>
					{#if busy}<span class="spinner"></span>{:else}<Check size={14} />{/if}
					{pickLocation ? 'Choose folder & follow' : 'Follow'}
				</button>
				<button class="btn sm ghost" onclick={() => (open = false)} disabled={busy}>Cancel</button>
			</div>
		</div>
	{/if}
</div>


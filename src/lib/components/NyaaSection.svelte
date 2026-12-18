<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '$lib/api';
	import { ago } from '$lib/format';
	import { loadSettings, settings } from '$lib/state/settings.svelte';
	import type { TitleDetails, TorrentInfo } from '$lib/types';
	import { Search } from '@lucide/svelte';
	import TorrentList from './TorrentList.svelte';

	let {
		d,
		tabbed = false,
		count = $bindable<number | null>(null)
	}: {
		d: TitleDetails;
		/** shown as a tab: the tab already names the tracker, so no heading */
		tabbed?: boolean;
		/** number of results once searched, for the tab label */
		count?: number | null;
	} = $props();

	type Resp = { query: string; torrents: TorrentInfo[]; fetchedAt: number };

	const isJapaneseAnimation = $derived(d.originalLanguage === 'ja' && d.genres.includes('Animation'));
	let result = $state<Resp | null>(null);
	let query = $state('');
	let loading = $state(false);
	let error = $state<string | null>(null);
	let started = $state(false);

	onMount(() => {
		void (async () => {
			const s = settings.value ?? (await loadSettings().catch(() => null));
			if (d.type === 'movie' && s?.nyaa.enabled && s.nyaa.autoSearch && isJapaneseAnimation) run();
		})();
	});

	async function run(q?: string) {
		started = true;
		loading = true;
		error = null;
		try {
			const params = q ? new URLSearchParams({ q }) : new URLSearchParams({ type: d.type, id: String(d.id) });
			const r = await api<Resp>(`/api/nyaa/search?${params}`);
			result = r;
			query = r.query;
			count = r.torrents.length;
		} catch (e) {
			error = e instanceof Error ? e.message : String(e);
		} finally {
			loading = false;
		}
	}

	function submit(e: SubmitEvent) {
		e.preventDefault();
		if (query.trim()) run(query.trim());
	}
</script>

{#if settings.value?.nyaa.enabled}
	<section class={tabbed ? '' : 'mt-7'}>
		<div class="mb-3.5 flex flex-wrap items-center gap-2.5">
			{#if !tabbed}<h3 class="text-base font-bold">On nyaa.si {#if result}<span class="ml-1 text-[13px] font-medium text-muted">{result.torrents.length}</span>{/if}</h3>{/if}
			{#if result}<span class="text-[12.5px] text-muted">checked {ago(result.fetchedAt)}</span>{/if}
			<span class="flex-1"></span>
			{#if started}
				<form onsubmit={submit} class="flex gap-1.5">
					<input type="search" class="h-7.5! w-60 max-w-[50vw] text-[12.5px]" bind:value={query} placeholder="Search nyaa.si" aria-label="Search nyaa.si" />
					<button class="btn sm" disabled={loading || !query.trim()}><Search size={14} /> Search</button>
				</form>
			{:else}
				<button class="btn sm" onclick={() => run()}><Search size={14} /> Search nyaa.si</button>
			{/if}
		</div>
		{#if loading && !result}
			<div class="flex items-center gap-2 py-3 text-muted"><span class="spinner"></span> Searching nyaa.si…</div>
		{:else if error}
			<div class="error-box">{error}</div>
		{:else if result}
			<TorrentList torrents={result.torrents} mediaType={d.type} tmdbId={d.id} seasons={d.seasons} />
		{/if}
	</section>
{/if}


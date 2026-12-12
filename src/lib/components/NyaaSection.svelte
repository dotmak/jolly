<script lang="ts">
	import { onMount } from 'svelte';
	import { api } from '$lib/api';
	import { ago } from '$lib/format';
	import { loadSettings, settings } from '$lib/state/settings.svelte';
	import type { TitleDetails, TorrentInfo } from '$lib/types';
	import Icon from './Icon.svelte';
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
			if (s?.nyaa.enabled && s.nyaa.autoSearch && isJapaneseAnimation) run();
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
	<section class="nyaa" class:tabbed>
		<div class="head">
			{#if !tabbed}<h3>On nyaa.si {#if result}<span class="count">{result.torrents.length}</span>{/if}</h3>{/if}
			{#if result}<span class="muted small">checked {ago(result.fetchedAt)}</span>{/if}
			<span class="spacer"></span>
			{#if started}
				<form onsubmit={submit} class="q">
					<input type="search" bind:value={query} placeholder="Search nyaa.si" aria-label="Search nyaa.si" />
					<button class="btn sm" disabled={loading || !query.trim()}><Icon name="search" size={14} /> Search</button>
				</form>
			{:else}
				<button class="btn sm" onclick={() => run()}><Icon name="search" size={14} /> Search nyaa.si</button>
			{/if}
		</div>
		{#if loading && !result}
			<div class="searching"><span class="spinner"></span> Searching nyaa.si…</div>
		{:else if error}
			<div class="error-box">{error}</div>
		{:else if result}
			<TorrentList torrents={result.torrents} mediaType={d.type} tmdbId={d.id} seasons={d.seasons} />
		{/if}
	</section>
{/if}

<style>
	.nyaa { margin-top: 28px; }
	.nyaa.tabbed { margin-top: 0; }
	.head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 14px; }
	h3 { margin: 0; font-size: 16px; }
	.count { color: var(--muted); font-weight: 500; font-size: 13px; margin-left: 4px; }
	.muted { color: var(--muted); }
	.small { font-size: 12.5px; }
	.spacer { flex: 1; }
	.q { display: flex; gap: 6px; }
	.q input { height: 30px; font-size: 12.5px; width: 240px; max-width: 50vw; }
	.searching { display: flex; gap: 8px; align-items: center; color: var(--muted); padding: 12px 0; }
</style>

<script lang="ts">
	import { onMount } from 'svelte';
	import Switch from '$lib/components/Switch.svelte';
	import { app } from '$lib/state/app.svelte';
	import { display, effectiveScale } from '$lib/state/display.svelte';
	import { loadSettings, saveSettings, settings } from '$lib/state/settings.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { AppSettings } from '$lib/types';

	type Nyaa = AppSettings['nyaa'];

	const CATEGORIES: { value: Nyaa['category']; label: string }[] = [
		{ value: '1_2', label: 'English-translated' },
		{ value: '1_4', label: 'Raw' },
		{ value: '1_3', label: 'Non-English' },
		{ value: '1_0', label: 'All anime' }
	];
	const FILTERS: { value: Nyaa['filter']; label: string; hint: string }[] = [
		{ value: 0, label: 'Everything', hint: 'all uploads' },
		{ value: 1, label: 'No remakes', hint: 'skip re-uploads of existing releases' },
		{ value: 2, label: 'Trusted only', hint: 'only uploaders nyaa.si marks as trusted' }
	];

	let error = $state<string | null>(null);
	const s = $derived(settings.value);
	const st = $derived(app.status);

	let vp = $state('');
	function readViewport() {
		const v = window.visualViewport;
		const app = (navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
		vp = `window ${innerWidth}×${innerHeight} · visual ${Math.round(v?.width ?? 0)}×${Math.round(v?.height ?? 0)} (+${Math.round(v?.offsetTop ?? 0)}) · screen ${screen.width}×${screen.height} · ${app ? 'home-screen app' : 'browser tab'}`;
	}

	onMount(() => {
		readViewport();
		addEventListener('resize', readViewport);
		loadSettings().catch((e) => (error = e instanceof Error ? e.message : String(e)));
		return () => removeEventListener('resize', readViewport);
	});

	async function setNyaa(patch: Partial<Nyaa>) {
		try {
			await saveSettings({ nyaa: patch });
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		}
	}
</script>

{#snippet dot(ok: unknown)}
	<span
		class={['inline-block size-2 flex-none rounded-full transition-colors', ok ? 'bg-green shadow-[0_0_8px_var(--color-green)]' : 'bg-red']}
	></span>
{/snippet}

<div class="page-head">
	<div>
		<h1>Settings</h1>
		<p>Changes here are saved right away. Accounts and paths are set in <code>.env</code>.</p>
	</div>
</div>

{#if error}<div class="error-box">{error}</div>{/if}

<section class="mb-4.5 rounded-md border border-line bg-elev px-5 py-4.5">
	<h2 class="mb-3.5 text-base font-bold">Torrent sources</h2>

	<div class="[&+&]:mt-4.5 [&+&]:border-t [&+&]:border-line [&+&]:pt-4.5">
		<div class="flex flex-wrap items-center gap-2.5">
			{@render dot(st?.configured.ext)}
			<h3 class="text-[14.5px] font-bold">EXT.to</h3>
			<span class="text-[13px] text-muted">public source · searched by IMDb id</span>
		</div>
		{#if st?.configured.ext}
			<p class="mt-2 text-[13px] text-muted">Connected. Title searches use IMDb IDs where available.</p>
		{:else}
			<p class="mt-2 text-[13px] text-muted">
				Not configured. Set <code>EXTTORZNAB_URL</code> and <code>EXTTORZNAB_API_KEY</code> in <code>.env</code>. Docker starts the EXT.to proxy and Cloudflare resolver automatically.
			</p>
		{/if}
	</div>

	<div class="[&+&]:mt-4.5 [&+&]:border-t [&+&]:border-line [&+&]:pt-4.5">
		<div class="flex flex-wrap items-center gap-2.5">
			{@render dot(s?.nyaa.enabled)}
			<h3 class="text-[14.5px] font-bold">nyaa.si</h3>
			<span class="text-[13px] text-muted">public anime tracker · no account needed</span>
			<span class="flex-1"></span>
			{#if s}<Switch checked={s.nyaa.enabled} label="Enabled" onchange={(v) => setNyaa({ enabled: v })} />{/if}
		</div>
		{#if s}
			<p class="mt-2 text-[13px] text-muted">
				Adds an “On nyaa.si” section to a title's details, searched by its romaji or English name. Downloads go to qBittorrent like any other.
				Searches are cached for 30 minutes and use a separate source.
			</p>
			<div class={['mt-3.5 flex flex-col gap-3 transition-opacity', !s.nyaa.enabled && 'opacity-50']}>
				<div class="flex flex-wrap items-center gap-2.5">
					<span class="w-23 text-[13px] text-fg-2">Category</span>
					<div class="flex flex-wrap gap-1.5">
						{#each CATEGORIES as c (c.value)}
							<button class="chip sm" class:active={s.nyaa.category === c.value} onclick={() => setNyaa({ category: c.value })}>{c.label}</button>
						{/each}
					</div>
				</div>
				<div class="flex flex-wrap items-center gap-2.5">
					<span class="w-23 text-[13px] text-fg-2">Filter</span>
					<div class="flex flex-wrap gap-1.5">
						{#each FILTERS as f (f.value)}
							<button class="chip sm" class:active={s.nyaa.filter === f.value} title={f.hint} onclick={() => setNyaa({ filter: f.value })}>{f.label}</button>
						{/each}
					</div>
				</div>
				<div class="flex flex-wrap items-center gap-2.5">
					<span class="w-23 shrink-0 text-[13px] text-fg-2">Auto-search</span>
					<Switch
						checked={s.nyaa.autoSearch}
						label="Search Japanese anime movies automatically when opened"
						onchange={(v) => setNyaa({ autoSearch: v })}
					/>
				</div>
			</div>
		{:else if !error}
			<div class="skeleton mt-3 h-3.5 w-3/5 rounded-[4px]"></div>
		{/if}
	</div>
</section>

<section class="mb-4.5 rounded-md border border-line bg-elev px-5 py-4.5">
	<h2 class="mb-3.5 text-base font-bold">Connections</h2>
	<ul class="flex flex-col gap-2 text-[13.5px] [&>li]:flex [&>li]:flex-wrap [&>li]:items-center [&>li]:gap-2">
		<li>{@render dot(st?.configured.tmdb)} TMDB <span class="text-[13px] text-muted">· catalogue, posters, platforms ({st?.region ?? '–'})</span></li>
		<li>{@render dot(st?.configured.qbit)} qBittorrent <span class="text-[13px] text-muted">· downloads</span></li>
		<li>{@render dot(st?.configured.jellyfin)} Jellyfin <span class="text-[13px] text-muted">· optional, “In library” badges + rescans</span></li>
		<li>
			{@render dot(!!st?.library.mode)} Folder picker
			<span class="text-[13px] text-muted">· {st?.library.root ? `LIBRARY_ROOT = ${st.library.root}` : 'off – downloads use qBittorrent’s default paths'}</span>
		</li>
	</ul>
	<p class="mt-3 text-[12.5px] text-muted">These come from <code>.env</code>. After editing it, run <code>docker compose up -d</code>.</p>
</section>

<section class="mb-4.5 rounded-md border border-line bg-elev px-5 py-4.5">
	<h2 class="mb-3.5 text-base font-bold">This device</h2>
	<p class="mt-2 text-[13px] text-muted">
		Display size: <b>{Math.round(effectiveScale(display.setting) * 100)}%</b>
		{display.setting === 'auto' ? '(automatic)' : ''} – change it with the − / + buttons in the header. Saved per device.
	</p>
	<p class="mt-2 text-[12px] break-words text-muted">Screen: {vp}</p>
</section>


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

	onMount(() => {
		loadSettings().catch((e) => (error = e instanceof Error ? e.message : String(e)));
	});

	async function setNyaa(patch: Partial<Nyaa>) {
		try {
			await saveSettings({ nyaa: patch });
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		}
	}
</script>

<div class="page-head">
	<div>
		<h1>Settings</h1>
		<p>Changes here are saved right away. Accounts and paths are set in <code>.env</code>.</p>
	</div>
</div>

{#if error}<div class="error-box">{error}</div>{/if}

<section class="card">
	<h2>Torrent sources</h2>

	<div class="source">
		<div class="src-head">
			<span class="dot" class:ok={st?.configured.filelist}></span>
			<h3>FileList</h3>
			<span class="muted">private tracker · searched by IMDb id</span>
		</div>
		{#if st?.configured.filelist}
			<p class="muted">
				Connected. API budget: {st.rate?.remaining ?? '–'} of {st.rate?.limit ?? '–'} calls left this hour; automatic checks use at most
				{st.rate?.autoLimit ?? '–'}.
			</p>
		{:else}
			<p class="muted">
				Not configured. Set <code>FILELIST_USERNAME</code> and <code>FILELIST_PASSKEY</code> in <code>.env</code> (passkey: filelist.io →
				your username → profile options) and restart.
			</p>
		{/if}
	</div>

	<div class="source">
		<div class="src-head">
			<span class="dot" class:ok={s?.nyaa.enabled}></span>
			<h3>nyaa.si</h3>
			<span class="muted">public anime tracker · no account needed</span>
			<span class="spacer"></span>
			{#if s}<Switch checked={s.nyaa.enabled} label="Enabled" onchange={(v) => setNyaa({ enabled: v })} />{/if}
		</div>
		{#if s}
			<p class="muted">
				Adds an “On nyaa.si” section to a title's details, searched by its romaji or English name. Downloads go to qBittorrent like any other.
				Searches are cached for 30 minutes and never touch the FileList budget.
			</p>
			<div class="opts" class:off={!s.nyaa.enabled}>
				<div class="opt">
					<span class="lbl">Category</span>
					<div class="chips">
						{#each CATEGORIES as c (c.value)}
							<button class="chip sm" class:active={s.nyaa.category === c.value} onclick={() => setNyaa({ category: c.value })}>{c.label}</button>
						{/each}
					</div>
				</div>
				<div class="opt">
					<span class="lbl">Filter</span>
					<div class="chips">
						{#each FILTERS as f (f.value)}
							<button class="chip sm" class:active={s.nyaa.filter === f.value} title={f.hint} onclick={() => setNyaa({ filter: f.value })}>{f.label}</button>
						{/each}
					</div>
				</div>
				<div class="opt">
					<span class="lbl">Auto-search</span>
					<Switch
						checked={s.nyaa.autoSearch}
						label="Search automatically when opening Japanese animation"
						onchange={(v) => setNyaa({ autoSearch: v })}
					/>
				</div>
			</div>
		{:else if !error}
			<div class="skeleton line"></div>
		{/if}
	</div>
</section>

<section class="card">
	<h2>Connections</h2>
	<ul class="conns">
		<li><span class="dot" class:ok={st?.configured.tmdb}></span> TMDB <span class="muted">· catalogue, posters, platforms ({st?.region ?? '–'})</span></li>
		<li><span class="dot" class:ok={st?.configured.qbit}></span> qBittorrent <span class="muted">· downloads</span></li>
		<li><span class="dot" class:ok={st?.configured.jellyfin}></span> Jellyfin <span class="muted">· optional, “In library” badges + rescans</span></li>
		<li>
			<span class="dot" class:ok={!!st?.library.mode}></span> Folder picker
			<span class="muted">· {st?.library.root ? `LIBRARY_ROOT = ${st.library.root}` : 'off – downloads use qBittorrent’s default paths'}</span>
		</li>
	</ul>
	<p class="muted small">These come from <code>.env</code>. After editing it, run <code>docker compose up -d</code>.</p>
</section>

<section class="card">
	<h2>This device</h2>
	<p class="muted">
		Display size: <b>{Math.round(effectiveScale(display.setting) * 100)}%</b>
		{display.setting === 'auto' ? '(automatic)' : ''} – change it with the − / + buttons in the header. Saved per device.
	</p>
</section>

<style>
	.card {
		margin-bottom: 18px;
		padding: 18px 20px;
		border-radius: var(--radius);
		background: var(--bg-elev);
		border: 1px solid var(--border);
	}
	h2 { margin: 0 0 14px; font-size: 16px; }
	h3 { margin: 0; font-size: 14.5px; }
	.source + .source { margin-top: 18px; padding-top: 18px; border-top: 1px solid var(--border); }
	.src-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
	.spacer { flex: 1; }
	.muted { color: var(--muted); font-size: 13px; }
	.small { font-size: 12.5px; margin: 12px 0 0; }
	p.muted { margin: 8px 0 0; }
	.dot { width: 8px; height: 8px; border-radius: 50%; background: var(--red); flex: none; display: inline-block; }
	.dot.ok { background: var(--green); box-shadow: 0 0 8px var(--green); }
	.opts { display: flex; flex-direction: column; gap: 12px; margin-top: 14px; }
	.opts.off { opacity: 0.5; }
	.opt { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
	.lbl { width: 92px; color: var(--text-2); font-size: 13px; }
	.chips { display: flex; flex-wrap: wrap; gap: 6px; }
	.conns { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; font-size: 13.5px; }
	.conns li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
	.skeleton.line { height: 14px; width: 60%; border-radius: 4px; margin-top: 12px; }
</style>

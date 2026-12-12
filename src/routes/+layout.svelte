<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api } from '$lib/api';
	import Icon from '$lib/components/Icon.svelte';
	import RatePill from '$lib/components/RatePill.svelte';
	import SaveDialog from '$lib/components/SaveDialog.svelte';
	import TitleModal from '$lib/components/TitleModal.svelte';
	import Toasts from '$lib/components/Toasts.svelte';
	import { app, refreshQbit, refreshStatus } from '$lib/state/app.svelte';
	import { display, effectiveScale, SCALES } from '$lib/state/display.svelte';

	let { children } = $props();

	const isLogin = $derived(page.url.pathname === '/login');
	const nav = [
		{ href: '/', label: 'Discover', icon: 'compass' },
		{ href: '/search', label: 'Search', icon: 'search' },
		{ href: '/latest', label: 'FileList new', icon: 'inbox' },
		{ href: '/following', label: 'Following', icon: 'bolt' },
		{ href: '/downloads', label: 'Downloads', icon: 'queue' },
		{ href: '/settings', label: 'Settings', icon: 'settings' }
	] as const;

	const scale = $derived(effectiveScale(display.setting));

	/** dir 1 = next smaller size, -1 = next larger (SCALES is ordered largest → smallest). */
	function stepScale(dir: 1 | -1) {
		// nearest step to the current scale (also covers odd values saved by older versions)
		let i = 0;
		SCALES.forEach((s, j) => {
			if (Math.abs(s - scale) < Math.abs(SCALES[i] - scale)) i = j;
		});
		display.setting = SCALES[Math.min(SCALES.length - 1, Math.max(0, i + dir))];
	}

	const missing = $derived.by(() => {
		const c = app.status?.configured;
		if (!c) return [];
		const m: string[] = [];
		if (!c.tmdb) m.push('TMDB_API_KEY (discovery)');
		if (!c.filelist) m.push('FILELIST_USERNAME / FILELIST_PASSKEY (torrent search)');
		if (!c.qbit) m.push('QBIT_URL (downloads)');
		return m;
	});

	onMount(() => {
		if (isLogin) return;
		refreshStatus();
		refreshQbit();
		const a = setInterval(refreshStatus, 30_000);
		const b = setInterval(refreshQbit, 60_000);
		return () => {
			clearInterval(a);
			clearInterval(b);
		};
	});

	async function logout() {
		await api('/api/logout', { method: 'POST' }).catch(() => {});
		location.href = '/login';
	}
</script>

{#if isLogin}
	{@render children()}
{:else}
	<header class="top">
		<div class="container bar">
			<a href="/" class="brand">
				<span class="logo"><Icon name="play" size={14} /></span>
				<span class="name">Media Discovery</span>
			</a>
			<nav>
				{#each nav as n (n.href)}
					<a href={n.href} class:active={page.url.pathname === n.href}>
						<Icon name={n.icon} size={16} /><span>{n.label}</span>
					</a>
				{/each}
			</nav>
			<div class="right">
				<!-- Plain buttons, not a <select>: native dropdowns don't open in many TV browsers. -->
				<div class="scale" role="group" aria-label="Display size (this device only)">
					<button
						class="step"
						onclick={() => stepScale(1)}
						disabled={scale <= SCALES[SCALES.length - 1]}
						title="Smaller (fit more on screen)"
						aria-label="Smaller">−</button
					>
					<button
						class="pct"
						onclick={() => (display.setting = 'auto')}
						title={display.setting === 'auto' ? 'Display size: automatic' : 'Reset display size to automatic'}
						>{Math.round(scale * 100)}%</button
					>
					<button
						class="step"
						onclick={() => stepScale(-1)}
						disabled={scale >= SCALES[0]}
						title="Larger"
						aria-label="Larger">+</button
					>
				</div>
				<RatePill />
				{#if app.qbit}
					<span
						class="qbit"
						class:ok={app.qbit.ok}
						title={app.qbit.ok ? `qBittorrent ${app.qbit.version} connected` : `qBittorrent: ${app.qbit.error}`}
					>
						<span class="dot"></span><span class="label">qBit</span>
					</span>
				{/if}
				{#if app.status && !app.status.authDisabled}
					<button class="btn ghost sm icon" onclick={logout} title="Sign out"><Icon name="logout" size={16} /></button>
				{/if}
			</div>
		</div>
	</header>

	{#if missing.length}
		<div class="container">
			<div class="setup">
				<Icon name="alert" size={16} />
				<span>Not configured yet: {missing.join(' · ')}. Set these in your <code>.env</code> and restart.</span>
			</div>
		</div>
	{/if}

	<main class="container">
		{@render children()}
	</main>

	<TitleModal />
	<SaveDialog />
{/if}

<Toasts />

<style>
	.top {
		position: sticky;
		top: 0;
		z-index: 100;
		background: rgba(10, 12, 16, 0.82);
		backdrop-filter: blur(14px) saturate(1.4);
		border-bottom: 1px solid var(--border);
	}
	.bar { display: flex; align-items: center; gap: 28px; height: 60px; }
	.brand { display: flex; align-items: center; gap: 10px; font-weight: 700; letter-spacing: -0.01em; font-size: 15px; }
	.logo {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 8px;
		background: linear-gradient(135deg, var(--accent), #e879f9);
		color: white;
	}
	nav { display: flex; gap: 4px; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
	nav a {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		height: 36px;
		padding: 0 14px;
		border-radius: var(--radius-sm);
		color: var(--text-2);
		font-weight: 500;
		white-space: nowrap;
		transition: color 0.15s, background 0.15s;
	}
	nav a:hover { color: var(--text); background: var(--surface); }
	nav a.active { color: var(--text); background: var(--surface-2); }
	.right { display: flex; align-items: center; gap: 10px; }
	.qbit {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 12px;
		border-radius: 999px;
		border: 1px solid var(--border);
		background: var(--bg-elev);
		font-size: 12.5px;
		color: var(--text-2);
		cursor: default;
	}
	.qbit .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--red); }
	.qbit.ok .dot { background: var(--green); box-shadow: 0 0 8px var(--green); }
	.icon { padding: 0 8px; }
	.scale {
		display: inline-flex;
		align-items: center;
		height: 30px;
		border: 1px solid var(--border);
		border-radius: 999px;
		background: var(--bg-elev);
		overflow: hidden;
	}
	.scale button {
		height: 100%;
		border: 0;
		background: transparent;
		color: var(--text-2);
		font: inherit;
		font-size: 12.5px;
		cursor: pointer;
	}
	.scale .step { width: 28px; font-size: 16px; line-height: 1; }
	.scale .pct { min-width: 44px; padding: 0 2px; font-variant-numeric: tabular-nums; }
	.scale button:hover:not(:disabled),
	.scale button:focus-visible { color: var(--text); background: var(--surface-2); outline: none; }
	.scale button:disabled { opacity: 0.35; cursor: default; }
	.setup {
		display: flex;
		gap: 10px;
		align-items: center;
		margin-top: 16px;
		padding: 10px 14px;
		border-radius: var(--radius-sm);
		background: var(--amber-soft);
		color: var(--amber);
		font-size: 13px;
	}
	main { padding-bottom: 80px; }

	@media (max-width: 900px) {
		.name, nav a span, .qbit .label { display: none; }
		.bar { gap: 12px; }
		nav a { padding: 0 11px; }
	}
</style>

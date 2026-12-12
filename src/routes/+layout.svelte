<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { api } from '$lib/api';
	import { ArrowDownToLine, Compass, Inbox, LogOut, Play, Search, Settings, TriangleAlert, Zap } from '@lucide/svelte';
	import RatePill from '$lib/components/RatePill.svelte';
	import SaveDialog from '$lib/components/SaveDialog.svelte';
	import TitleModal from '$lib/components/TitleModal.svelte';
	import Toasts from '$lib/components/Toasts.svelte';
	import { app, refreshQbit, refreshStatus } from '$lib/state/app.svelte';
	import { display, effectiveScale, SCALES } from '$lib/state/display.svelte';

	let { children } = $props();

	const isLogin = $derived(page.url.pathname === '/login');
	const nav = [
		{ href: '/', label: 'Discover', icon: Compass },
		{ href: '/search', label: 'Search', icon: Search },
		{ href: '/latest', label: 'FileList new', icon: Inbox },
		{ href: '/following', label: 'Following', icon: Zap },
		{ href: '/downloads', label: 'Downloads', icon: ArrowDownToLine },
		{ href: '/settings', label: 'Settings', icon: Settings }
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
	<header class="sticky top-0 z-100 border-b border-line bg-bg/80 backdrop-blur-md backdrop-saturate-150">
		<div class="container flex h-15 items-center gap-7 max-[900px]:gap-3">
			<a href="/" class="group flex items-center gap-2.5 text-[15px] font-bold tracking-tight">
				<span
					class="grid size-7 place-items-center rounded-lg bg-linear-135 from-accent to-pink text-white transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-110"
					><Play size={14} fill="currentColor" /></span
				>
				<span class="max-[900px]:hidden">Jolly</span>
			</a>
			<nav class="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
				{#each nav as n (n.href)}
					{@const active = page.url.pathname === n.href}
					<a
						href={n.href}
						class={[
							'inline-flex h-9 items-center gap-2 rounded-sm px-3.5 font-medium whitespace-nowrap transition-colors max-[900px]:px-2.75',
							active ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:bg-surface hover:text-fg'
						]}
					>
						<n.icon size={16} /><span class="max-[900px]:hidden">{n.label}</span>
					</a>
				{/each}
			</nav>
			<div class="flex items-center gap-2.5">
				<!-- Plain buttons, not a <select>: native dropdowns don't open in many TV browsers. -->
				<div
					class="inline-flex h-7.5 items-center overflow-hidden rounded-full border border-line bg-elev text-[12.5px] text-fg-2 *:h-full *:transition-colors *:hover:enabled:bg-surface-2 *:hover:enabled:text-fg *:focus-visible:bg-surface-2 *:focus-visible:text-fg *:focus-visible:outline-none *:disabled:cursor-default *:disabled:opacity-35"
					role="group"
					aria-label="Display size (this device only)"
				>
					<button
						class="w-7 text-base leading-none"
						onclick={() => stepScale(1)}
						disabled={scale <= SCALES[SCALES.length - 1]}
						title="Smaller (fit more on screen)"
						aria-label="Smaller">−</button
					>
					<button
						class="min-w-11 px-0.5 tabular-nums"
						onclick={() => (display.setting = 'auto')}
						title={display.setting === 'auto' ? 'Display size: automatic' : 'Reset display size to automatic'}
						>{Math.round(scale * 100)}%</button
					>
					<button
						class="w-7 text-base leading-none"
						onclick={() => stepScale(-1)}
						disabled={scale >= SCALES[0]}
						title="Larger"
						aria-label="Larger">+</button
					>
				</div>
				<RatePill />
				{#if app.qbit}
					<span
						class="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-line bg-elev px-3 text-[12.5px] text-fg-2"
						title={app.qbit.ok ? `qBittorrent ${app.qbit.version} connected` : `qBittorrent: ${app.qbit.error}`}
					>
						<span
							class={['size-1.75 rounded-full transition-colors', app.qbit.ok ? 'bg-green shadow-[0_0_8px_var(--color-green)]' : 'bg-red']}
						></span><span class="max-[900px]:hidden">qBit</span>
					</span>
				{/if}
				{#if app.status && !app.status.authDisabled}
					<button class="btn ghost sm px-2!" onclick={logout} title="Sign out"><LogOut size={16} /></button>
				{/if}
			</div>
		</div>
	</header>

	{#if missing.length}
		<div class="container">
			<div class="mt-4 flex items-center gap-2.5 rounded-sm bg-amber-soft px-3.5 py-2.5 text-[13px] text-amber">
				<TriangleAlert size={16} class="shrink-0" />
				<span>Not configured yet: {missing.join(' · ')}. Set these in your <code>.env</code> and restart.</span>
			</div>
		</div>
	{/if}

	<main class="container pb-20">
		{@render children()}
	</main>

	<TitleModal />
	<SaveDialog />
{/if}

<Toasts />


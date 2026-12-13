<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { fade, fly } from 'svelte/transition';
	import { api } from '$lib/api';
	import { ArrowDownToLine, Compass, Inbox, LogOut, Menu, Play, Search, Settings, TriangleAlert, X, Zap } from '@lucide/svelte';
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

	const current = $derived(nav.find((n) => n.href === page.url.pathname));

	// Phone menu: closes on navigation and Escape; the page behind it doesn't scroll while open.
	let menuOpen = $state(false);
	$effect(() => {
		void page.url.pathname;
		menuOpen = false;
	});
	$effect(() => {
		document.body.style.overflow = menuOpen ? 'hidden' : '';
	});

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

<svelte:window onkeydown={(e) => e.key === 'Escape' && (menuOpen = false)} />

{#snippet scaleControl(big: boolean)}
	<!-- Plain buttons, not a <select>: native dropdowns don't open in many TV browsers. -->
	<div
		class={[
			'inline-flex items-center overflow-hidden rounded-full border border-line bg-elev text-fg-2 *:h-full *:transition-colors *:hover:enabled:bg-surface-2 *:hover:enabled:text-fg *:focus-visible:bg-surface-2 *:focus-visible:text-fg *:focus-visible:outline-none *:disabled:cursor-default *:disabled:opacity-35',
			big ? 'h-10 text-sm' : 'h-7.5 text-[12.5px]'
		]}
		role="group"
		aria-label="Display size (this device only)"
	>
		<button
			class={[big ? 'w-11' : 'w-7', 'text-base leading-none']}
			onclick={() => stepScale(1)}
			disabled={scale <= SCALES[SCALES.length - 1]}
			title="Smaller (fit more on screen)"
			aria-label="Smaller">−</button
		>
		<button
			class={[big ? 'min-w-16' : 'min-w-11', 'px-0.5 tabular-nums']}
			onclick={() => (display.setting = 'auto')}
			title={display.setting === 'auto' ? 'Display size: automatic' : 'Reset display size to automatic'}
			>{Math.round(scale * 100)}%</button
		>
		<button
			class={[big ? 'w-11' : 'w-7', 'text-base leading-none']}
			onclick={() => stepScale(-1)}
			disabled={scale >= SCALES[0]}
			title="Larger"
			aria-label="Larger">+</button
		>
	</div>
{/snippet}

{#snippet qbitDot()}
	{#if app.qbit}
		<span
			class={['size-1.75 shrink-0 rounded-full transition-colors', app.qbit.ok ? 'bg-green shadow-[0_0_8px_var(--color-green)]' : 'bg-red']}
		></span>
	{/if}
{/snippet}

{#if isLogin}
	{@render children()}
{:else}
	<header class="sticky top-0 z-100 border-b border-line bg-bg/80 backdrop-blur-md backdrop-saturate-150">
		<div class="container flex h-15 items-center gap-6 max-[1100px]:gap-3 max-md:h-14">
			<a href="/" class="group flex shrink-0 items-center gap-2.5 text-[15px] font-bold tracking-tight">
				<span
					class="grid size-7 place-items-center rounded-lg bg-linear-135 from-accent to-pink text-white transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-110"
					><Play size={14} fill="currentColor" /></span
				>
				<span class="max-[1100px]:hidden max-md:inline">Jolly</span>
			</a>

			<!-- desktop / TV -->
			<nav class="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] max-md:hidden">
				{#each nav as n (n.href)}
					<a
						href={n.href}
						class={[
							'inline-flex h-9 items-center gap-2 rounded-sm px-3.5 font-medium whitespace-nowrap transition-colors max-[1100px]:px-2.75',
							current?.href === n.href ? 'bg-surface-2 text-fg' : 'text-fg-2 hover:bg-surface hover:text-fg'
						]}
					>
						<n.icon size={16} /><span class="max-[1100px]:hidden">{n.label}</span>
					</a>
				{/each}
			</nav>
			<div class="flex items-center gap-2.5 max-md:hidden">
				{@render scaleControl(false)}
				<RatePill />
				{#if app.qbit}
					<span
						class="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-line bg-elev px-3 text-[12.5px] text-fg-2"
						title={app.qbit.ok ? `qBittorrent ${app.qbit.version} connected` : `qBittorrent: ${app.qbit.error}`}
					>
						{@render qbitDot()}<span class="max-[1300px]:hidden">qBit</span>
					</span>
				{/if}
				{#if app.status && !app.status.authDisabled}
					<button class="btn ghost sm px-2!" onclick={logout} title="Sign out"><LogOut size={16} /></button>
				{/if}
			</div>

			<!-- phone -->
			<div class="flex min-w-0 flex-1 items-center justify-end gap-3 md:hidden">
				{#if current}<span class="truncate text-sm font-medium text-fg-2">{current.label}</span>{/if}
				{@render qbitDot()}
				<button
					class="-mr-2 grid size-11 shrink-0 place-items-center rounded-md text-fg transition-colors active:bg-surface-2"
					onclick={() => (menuOpen = true)}
					aria-label="Open menu"
					aria-expanded={menuOpen}
					aria-controls="mobile-menu"
				>
					<Menu size={22} />
				</button>
			</div>
		</div>
	</header>

	{#if menuOpen}
		<div class="fixed inset-0 z-400 md:hidden">
			<button
				class="absolute inset-0 cursor-default bg-[#04060a]/70 backdrop-blur-xs"
				aria-label="Close menu"
				onclick={() => (menuOpen = false)}
				transition:fade={{ duration: 150 }}
			></button>
			<div
				id="mobile-menu"
				class="absolute inset-y-0 right-0 flex w-[min(320px,86vw)] flex-col overflow-y-auto border-l border-line bg-surface pb-[env(safe-area-inset-bottom)] shadow-pop"
				role="dialog"
				aria-modal="true"
				aria-label="Menu"
				transition:fly={{ x: 320, duration: 220, opacity: 1 }}
			>
				<div class="flex h-14 shrink-0 items-center justify-between border-b border-line pr-2 pl-5">
					<span class="font-bold tracking-tight">Jolly</span>
					<button
						class="grid size-11 place-items-center rounded-md text-fg-2 transition-colors active:bg-surface-2"
						onclick={() => (menuOpen = false)}
						aria-label="Close menu"><X size={22} /></button
					>
				</div>
				<nav class="flex flex-col gap-1 p-3">
					{#each nav as n, i (n.href)}
						<a
							href={n.href}
							class={[
								'flex h-12 animate-fade-up items-center gap-3.5 rounded-md px-3.5 text-[15px] font-medium transition-colors',
								current?.href === n.href ? 'bg-accent-soft text-fg' : 'text-fg-2 active:bg-surface-2'
							]}
							style="animation-delay: {i * 30}ms"
						>
							<n.icon size={19} class={current?.href === n.href ? 'text-accent' : ''} />{n.label}
						</a>
					{/each}
				</nav>
				<div class="mt-auto flex flex-col gap-4 border-t border-line p-5 text-[13px] text-fg-2">
					<div class="flex items-center justify-between gap-3">
						<span>Display size</span>
						{@render scaleControl(true)}
					</div>
					<div class="flex items-center justify-between gap-3"><span>FileList API</span><RatePill /></div>
					{#if app.qbit}
						<div class="flex items-center gap-2">
							{@render qbitDot()}
							{app.qbit.ok ? `qBittorrent ${app.qbit.version} connected` : `qBittorrent: ${app.qbit.error}`}
						</div>
					{/if}
					{#if app.status && !app.status.authDisabled}
						<button class="btn h-11 justify-center" onclick={logout}><LogOut size={16} /> Sign out</button>
					{/if}
				</div>
			</div>
		</div>
	{/if}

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

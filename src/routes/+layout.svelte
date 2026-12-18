<script lang="ts">
	// Phones: while the on-screen keyboard is open the fixed tab bar would ride up on top of it, so hide it.
	// iOS also tends to leave the page panned a few pixels up after the keyboard closes, which makes the bar
	// float above the bottom edge; once the keyboard is gone we snap the viewport back.
	let kbOpen = $state(false);
	$effect(() => {
		const vv = window.visualViewport;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const typing = (el: EventTarget | null) =>
			el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'TEXTAREA' ||
				(el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range'].includes((el as HTMLInputElement).type)));
		/** the visible area is much shorter than the page (and not just pinch-zoomed) = keyboard */
		const squeezed = () => !!vv && vv.scale <= 1.01 && window.innerHeight - vv.height > 150;

		const update = () => {
			const open = typing(document.activeElement) || squeezed();
			if (open) {
				clearTimeout(timer);
				kbOpen = true;
			} else if (kbOpen) {
				// keyboard is closing: wait for its animation, then reset the viewport and show the bar again
				clearTimeout(timer);
				timer = setTimeout(() => {
					if (typing(document.activeElement) || squeezed()) return;
					if (vv && (Math.abs(vv.offsetTop) > 1 || Math.abs(vv.offsetLeft) > 1)) window.scrollTo(window.scrollX, window.scrollY);
					kbOpen = false;
				}, 250);
			}
		};
		const onFocusOut = () => setTimeout(update, 50);

		document.addEventListener('focusin', update);
		document.addEventListener('focusout', onFocusOut);
		vv?.addEventListener('resize', update);
		return () => {
			clearTimeout(timer);
			document.removeEventListener('focusin', update);
			document.removeEventListener('focusout', onFocusOut);
			vv?.removeEventListener('resize', update);
		};
	});

	/*
	 * iOS home-screen app: after a page change or the keyboard closing, WebKit sometimes ends up with a viewport
	 * that is shorter than the screen (by about the status-bar height), which leaves the fixed tab bar floating
	 * above the bottom edge. We measure how much shorter it is compared with the start-up state and move the
	 * bar down by that amount. Does nothing in a normal browser tab.
	 */
	let barShift = $state(0);
	let baseGap: number | null = null;
	const standalone = () =>
		(navigator as Navigator & { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;

	function measureBar() {
		if (!standalone() || kbOpen || !matchMedia('(orientation: portrait)').matches) return;
		const vv = window.visualViewport;
		const visible = Math.min(window.innerHeight, vv ? vv.height + vv.offsetTop : window.innerHeight);
		const gap = screen.height - visible;
		baseGap ??= Math.max(0, gap);
		const extra = gap - baseGap;
		barShift = extra > 8 && extra < 120 ? Math.round(extra) : 0;
	}
	function measureSoon() {
		for (const ms of [0, 250, 800]) setTimeout(measureBar, ms);
	}

	import '../app.css';
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/state';
	import { api } from '$lib/api';
	import { bytes } from '$lib/format';
	import { ArrowDownToLine, Compass, LogOut, Play, Search, Settings, Star, TriangleAlert } from '@lucide/svelte';
	import SaveDialog from '$lib/components/SaveDialog.svelte';
	import TitleModal from '$lib/components/TitleModal.svelte';
	import Toasts from '$lib/components/Toasts.svelte';
	import { app, refreshQbit, refreshStatus } from '$lib/state/app.svelte';
	import { display, effectiveScale, SCALES } from '$lib/state/display.svelte';
	import { loadFavorites } from '$lib/state/favorites.svelte';
	import { toast } from '$lib/state/toast.svelte';

	let { children } = $props();

	$effect(() => {
		const vv = window.visualViewport;
		measureSoon();
		const on = () => measureSoon();
		window.addEventListener('resize', on);
		window.addEventListener('orientationchange', on);
		window.addEventListener('pageshow', on);
		document.addEventListener('visibilitychange', on);
		document.addEventListener('focusout', on);
		vv?.addEventListener('resize', on);
		return () => {
			window.removeEventListener('resize', on);
			window.removeEventListener('orientationchange', on);
			window.removeEventListener('pageshow', on);
			document.removeEventListener('visibilitychange', on);
			document.removeEventListener('focusout', on);
			vv?.removeEventListener('resize', on);
		};
	});
	$effect(() => {
		void page.url.pathname;
		untrack(measureSoon);
	});

	const isLogin = $derived(page.url.pathname === '/login');
	const nav = [
		{ href: '/', label: 'Discover', short: 'Discover', icon: Compass },
		{ href: '/search', label: 'Search', short: 'Search', icon: Search },
		{ href: '/favorites', label: 'Favorites', short: 'Favorites', icon: Star },
		{ href: '/downloads', label: 'Downloads', short: 'Downloads', icon: ArrowDownToLine },
		{ href: '/settings', label: 'Settings', short: 'Settings', icon: Settings }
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
		if (!c.ext) m.push('EXTTORZNAB_URL / EXTTORZNAB_API_KEY (torrent search)');
		if (!c.qbit) m.push('QBIT_URL (downloads)');
		return m;
	});

	onMount(() => {
		if (isLogin) return;
		refreshStatus();
		refreshQbit();
		loadFavorites().catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'));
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
	<div class="flex min-h-dvh flex-col">
	<header class="sticky top-0 z-100 border-b border-line bg-bg/80 pt-[env(safe-area-inset-top)] backdrop-blur-md backdrop-saturate-150 max-[700px]:bg-bg max-[700px]:backdrop-blur-none max-[700px]:pt-[calc(env(safe-area-inset-top)+10px)]">
		<div class="container flex h-15 items-center gap-7 max-[900px]:gap-3 max-[700px]:h-13">
			<a href="/" class="group flex items-center gap-2.5 text-[15px] font-bold tracking-tight">
				<span
					class="grid size-7 place-items-center rounded-lg bg-linear-135 from-accent to-pink text-white transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-110"
					><Play size={14} fill="currentColor" /></span
				>
				<span class="max-[900px]:hidden max-[700px]:inline">Jolly</span>
			</a>
			<nav class="flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none] max-[700px]:hidden">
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
			<span class="hidden flex-1 max-[700px]:block"></span>
			<div class="flex items-center gap-2.5 max-[700px]:gap-1.5">
				<!-- Plain buttons, not a <select>: native dropdowns don't open in many TV browsers. -->
				<div
					class="inline-flex h-7.5 items-center overflow-hidden rounded-full border border-line bg-elev text-[12.5px] max-[700px]:hidden text-fg-2 *:h-full *:transition-colors *:hover:enabled:bg-surface-2 *:hover:enabled:text-fg *:focus-visible:bg-surface-2 *:focus-visible:text-fg *:focus-visible:outline-none *:disabled:cursor-default *:disabled:opacity-35"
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
				{#if app.qbit}
					<span
						class="inline-flex h-7.5 items-center gap-1.5 rounded-full border border-line bg-elev px-3 text-[12.5px] text-fg-2"
						title={app.qbit.ok
							? `qBittorrent ${app.qbit.version} connected${app.qbit.freeSpaceOnDisk !== undefined ? ` · ${bytes(app.qbit.freeSpaceOnDisk)} free` : ''}`
							: `qBittorrent: ${app.qbit.error}`}
					>
						<span
							class={['size-1.75 rounded-full transition-colors', app.qbit.ok ? 'bg-green shadow-[0_0_8px_var(--color-green)]' : 'bg-red']}
						></span><span>QB</span>
						{#if app.qbit.ok && app.qbit.freeSpaceOnDisk !== undefined}
							<span class="text-fg">· {bytes(app.qbit.freeSpaceOnDisk)} free</span>
						{/if}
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

	<main class="container flex-1 pb-20 max-[700px]:pb-[calc(84px+env(safe-area-inset-bottom))]">
		{@render children()}
	</main>

	<!-- Phones: the sections move to a bottom tab bar, within thumb reach. -->
	<nav
		class:!hidden={kbOpen}
		class="fixed inset-x-0 bottom-0 z-100 hidden h-[calc(60px+env(safe-area-inset-bottom))] border-t border-line bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md backdrop-saturate-150 max-[700px]:grid"
		style={`grid-template-columns: repeat(${nav.length}, minmax(0, 1fr));${barShift ? ` transform: translateY(${barShift}px);` : ''}`}
		aria-label="Sections"
	>
		{#each nav as n (n.href)}
			{@const active = page.url.pathname === n.href}
			<a
				href={n.href}
				class={['flex h-15 flex-col items-center justify-center gap-1 text-[10.5px] font-medium transition-colors', active ? 'text-fg' : 'text-muted']}
				aria-current={active ? 'page' : undefined}
			>
				<span class={['grid h-7 w-12 place-items-center rounded-full transition-colors', active && 'bg-accent-soft text-accent-fg']}
					><n.icon size={19} /></span
				>
				<span class="max-w-full truncate px-0.5">{n.short}</span>
			</a>
		{/each}
	</nav>

	<TitleModal />
	<SaveDialog />
	</div>
{/if}

<Toasts />


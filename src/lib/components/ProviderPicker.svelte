<script lang="ts">
	import { fade, fly } from 'svelte/transition';
	import { ChevronDown } from '@lucide/svelte';
	import type { Provider } from '$lib/types';

	let {
		providers,
		featured,
		selected,
		onchange,
		disabled = false
	}: {
		providers: Provider[];
		/** ids always shown as chips (the main platforms) */
		featured: number[];
		selected: number[];
		onchange: (ids: number[]) => void;
		disabled?: boolean;
	} = $props();

	let open = $state(false);
	let query = $state('');
	let root: HTMLDivElement | undefined = $state();
	let input: HTMLInputElement | undefined = $state();

	// Main chips: featured platforms, plus any extra platform the user picked from the dropdown.
	const chips = $derived(providers.filter((p) => featured.includes(p.id) || selected.includes(p.id)));
	const rest = $derived(providers.filter((p) => !featured.includes(p.id)));
	const matches = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return q ? rest.filter((p) => p.name.toLowerCase().includes(q)) : rest;
	});
	const extraCount = $derived(selected.filter((id) => !featured.includes(id)).length);

	function toggle(id: number) {
		onchange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
	}

	function openMenu() {
		open = !open;
		if (open) {
			query = '';
			// not on phones: the keyboard would cover the sheet
			if (!matchMedia('(max-width: 639px)').matches) queueMicrotask(() => input?.focus());
		}
	}

	function onWindowClick(e: MouseEvent) {
		if (open && root && !root.contains(e.target as Node)) open = false;
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
		if (e.key === 'Enter' && matches.length) {
			toggle(matches[0].id);
			query = '';
		}
	}
</script>

<svelte:window onclick={onWindowClick} />

<div class={['flex flex-wrap items-center gap-2 max-sm:-mx-3.5 max-sm:w-[calc(100%+28px)] max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:px-3.5 max-sm:[scrollbar-width:none]', disabled && 'pointer-events-none opacity-45']} bind:this={root}>
	<button class="chip max-sm:-order-2" class:active={selected.length === 0} onclick={() => onchange([])}>
		All platforms
	</button>
	{#each chips as p (p.id)}
		<button class="chip pl-1" class:active={selected.includes(p.id)} onclick={() => toggle(p.id)} title={p.name}>
			{#if p.logo}<img src={p.logo} alt="" loading="lazy" class="size-5.5 rounded-[6px]" />{/if}
			<span>{p.name}</span>
		</button>
	{/each}
	{#if rest.length}
		<div class="relative max-sm:-order-1">
			<button class="chip border-dashed" class:active={open} onclick={openMenu} aria-expanded={open}>
				More{extraCount ? ` (${extraCount})` : ''}
				<ChevronDown size={14} class="transition-transform duration-200 {open ? 'rotate-180' : ''}" />
			</button>
			{#if open}
				<button
					class="fixed inset-0 z-80 cursor-default bg-[#04060a]/60 sm:hidden"
					aria-label="Close"
					onclick={() => (open = false)}
					transition:fade={{ duration: 150 }}
				></button>
				<div
					class="absolute top-[calc(100%+6px)] left-0 z-30 w-[min(300px,calc((100vw-32px)/var(--zoom,1)))] rounded-md border border-line-strong bg-surface p-2 shadow-pop max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-[calc(60px+env(safe-area-inset-bottom))] max-sm:z-85 max-sm:w-auto max-sm:rounded-b-none max-sm:border-x-0 max-sm:p-3"
					role="listbox"
					transition:fly={{ y: -6, duration: 150 }}
				>
					<input
						class="h-8.5! w-full px-2.5! text-[13px] max-sm:h-10.5! max-sm:text-base"
						bind:this={input}
						bind:value={query}
						onkeydown={onKey}
						placeholder="Search {rest.length} platforms…"
						aria-label="Search platforms"
					/>
					<ul class="mt-1.5 max-h-70 overflow-y-auto overscroll-contain max-sm:max-h-[50dvh]">
						{#each matches as p (p.id)}
							<li>
								<label class="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-[13px] text-fg transition-colors hover:bg-accent-soft max-sm:py-2.5 max-sm:text-sm">
									<input type="checkbox" class="accent-accent" checked={selected.includes(p.id)} onchange={() => toggle(p.id)} />
									{#if p.logo}<img src={p.logo} alt="" loading="lazy" class="size-5 rounded-[5px]" />{/if}
									<span>{p.name}</span>
								</label>
							</li>
						{:else}
							<li class="p-2 text-[13px] text-muted">No matches</li>
						{/each}
					</ul>
				</div>
			{/if}
		</div>
	{/if}
</div>


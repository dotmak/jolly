<script lang="ts">
	import { Check, Star } from '@lucide/svelte';
	import type { Availability, MediaItem } from '$lib/types';
	import { favoriteBusy, favoriteKey, isFavorite, toggleFavorite } from '$lib/state/favorites.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import AvailabilityBadge from './AvailabilityBadge.svelte';

	let {
		item,
		avail,
		checking = false,
		onopen
	}: { item: MediaItem; avail?: Availability; checking?: boolean; onopen: () => void } = $props();

	let loaded = $state(false);
	const key = $derived(favoriteKey(item.type, item.id));
	const saved = $derived(isFavorite(item.type, item.id));

	async function toggle(event: MouseEvent) {
		event.stopPropagation();
		try {
			await toggleFavorite(item);
		} catch (e) {
			toast(e instanceof Error ? e.message : String(e), 'error');
		}
	}
</script>

<div class="group flex min-w-0 flex-col gap-2 text-left">
	<div class="relative aspect-2/3">
		<button
			class="absolute inset-0 overflow-hidden rounded-md bg-surface text-left shadow-[0_0_0_1px_var(--color-line)] transition-[translate,box-shadow] duration-200 ease-out group-hover:-translate-y-1 group-hover:shadow-[0_0_0_2px_var(--color-accent),var(--shadow-pop)] group-focus-within:-translate-y-1 group-focus-within:shadow-[0_0_0_2px_var(--color-accent),var(--shadow-pop)]"
			onclick={onopen}
			title={item.title}
		>
			{#if item.poster}
				<img
					src={item.poster}
					alt=""
					loading="lazy"
					onload={() => (loaded = true)}
					class={[
						'size-full object-cover transition-[opacity,scale,filter] duration-500 group-hover:scale-[1.04]',
						loaded ? 'opacity-100' : 'opacity-0',
						avail?.state === 'no' && 'brightness-70 saturate-40'
					]}
				/>
			{:else}
				<div
					class="grid h-full place-items-center bg-linear-160 from-surface-2 to-surface p-3 text-center font-semibold text-muted"
				>
					{item.title}
				</div>
			{/if}
			<div class="pointer-events-none absolute inset-x-2 top-2 flex flex-wrap gap-1">
				{#if !item.inLibrary}<AvailabilityBadge {avail} {checking} />{/if}
			</div>
			{#if item.inLibrary}
				<span
					class="absolute top-2 right-2 grid size-8 place-items-center rounded-full border border-green/70 bg-green text-[#06140f] shadow-sm"
					title="Already in your Jellyfin library"
					aria-label="Already in your Jellyfin library"
				>
					<Check size={17} strokeWidth={3} />
				</span>
			{/if}
			{#if item.rating > 0}<span
					class="absolute right-2 bottom-2 rounded-[6px] bg-bg/75 px-1.75 py-0.5 text-[11.5px] font-semibold text-[#fcd34d] backdrop-blur-sm"
					title={item.ratingSource === 'imdb' ? `IMDb ${item.rating.toFixed(1)} (${item.votes.toLocaleString()} votes)` : 'TMDB rating'}
					>{#if item.ratingSource === 'imdb'}<span class="mr-1 rounded-[3px] bg-[#f5c518] px-1 text-[9.5px] font-extrabold text-black">IMDb</span>{:else}★ {/if}{item.rating.toFixed(1)}</span
				>{/if}
		</button>
		<button
			class="absolute bottom-2 left-2 z-10 grid size-8 place-items-center rounded-full border border-line bg-bg/85 text-fg shadow-sm backdrop-blur-sm transition-colors hover:bg-surface-2"
			onclick={toggle}
			disabled={favoriteBusy.has(key)}
			aria-label={saved ? `Remove ${item.title} from favorites` : `Add ${item.title} to favorites`}
			aria-pressed={saved}
			title={saved ? 'Remove from favorites' : 'Add to favorites'}
		>
			<Star size={16} fill={saved ? 'currentColor' : 'none'} class={saved ? 'text-amber' : 'text-fg-2'} />
		</button>
	</div>
	<div class="flex min-w-0 flex-col px-0.5">
		<button class="truncate text-left font-semibold hover:text-accent" onclick={onopen} title={item.title}>{item.title}</button>
		<span class="text-[12.5px] text-muted">{item.year ?? '—'} · {item.type === 'tv' ? 'Series' : 'Movie'}</span>
	</div>
</div>

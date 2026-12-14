<script lang="ts">
	import type { Availability, MediaItem } from '$lib/types';
	import AvailabilityBadge from './AvailabilityBadge.svelte';

	let {
		item,
		avail,
		checking = false,
		onopen
	}: { item: MediaItem; avail?: Availability; checking?: boolean; onopen: () => void } = $props();

	let loaded = $state(false);
</script>

<button class="group flex min-w-0 flex-col gap-2 text-left" onclick={onopen} title={item.title}>
	<div
		class="relative aspect-2/3 overflow-hidden rounded-md bg-surface shadow-[0_0_0_1px_var(--color-line)] transition-[translate,box-shadow] duration-200 ease-out group-hover:-translate-y-1 group-hover:shadow-[0_0_0_2px_var(--color-accent),var(--shadow-pop)] group-focus-visible:-translate-y-1 group-focus-visible:shadow-[0_0_0_2px_var(--color-accent),var(--shadow-pop)]"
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
		<div class="absolute inset-x-2 top-2 flex flex-wrap gap-1">
			<AvailabilityBadge {avail} {checking} />
			{#if item.inLibrary}<span
					class="inline-flex h-5.5 items-center rounded-[6px] bg-blue/90 px-1.75 text-[11px] font-bold text-[#06142b]"
					title="Already in your Jellyfin library">In library</span
				>{/if}
		</div>
		{#if item.rating > 0}<span
				class="absolute right-2 bottom-2 rounded-[6px] bg-bg/75 px-1.75 py-0.5 text-[11.5px] font-semibold text-[#fcd34d] backdrop-blur-sm"
				title={item.ratingSource === 'imdb' ? `IMDb ${item.rating.toFixed(1)} (${item.votes.toLocaleString()} votes)` : 'TMDB rating'}
				>{#if item.ratingSource === 'imdb'}<span class="mr-1 rounded-[3px] bg-[#f5c518] px-1 text-[9.5px] font-extrabold text-black">IMDb</span>{:else}★ {/if}{item.rating.toFixed(1)}</span
			>{/if}
	</div>
	<div class="flex min-w-0 flex-col px-0.5">
		<span class="truncate font-semibold">{item.title}</span>
		<span class="text-[12.5px] text-muted">{item.year ?? '—'} · {item.type === 'tv' ? 'Series' : 'Movie'}</span>
	</div>
</button>

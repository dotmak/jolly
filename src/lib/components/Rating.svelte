<script lang="ts">
	import { mainRating, shortCount } from '$lib/ratings';
	import type { MediaItem } from '$lib/types';

	/**
	 * poster: one compact badge (IMDb, or TMDB when IMDb has none) for poster corners.
	 * full:   IMDb first, TMDB second, with vote counts – for the title page and lists.
	 */
	let {
		item,
		variant = 'full'
	}: { item: Pick<MediaItem, 'rating' | 'votes' | 'imdb' | 'imdbRating' | 'imdbVotes'>; variant?: 'poster' | 'full' } =
		$props();

	const main = $derived(mainRating(item));
	const hasImdb = $derived(!!item.imdbRating);
	const hasTmdb = $derived(item.rating > 0 && item.votes > 0);
</script>

{#snippet imdbTag(size: string)}
	<span class="rounded-[3px] bg-[#f5c518] px-1 leading-[1.45] font-black tracking-tight text-black {size}">IMDb</span>
{/snippet}

{#if variant === 'poster'}
	{#if main}
		<span
			class="inline-flex items-center gap-1 rounded-[6px] bg-bg/75 px-1.5 py-0.5 text-[11.5px] font-semibold text-fg backdrop-blur-sm"
			title={main.source === 'imdb'
				? `IMDb ${main.value.toFixed(1)} · ${shortCount(main.votes)} votes${hasTmdb ? ` · TMDB ${item.rating.toFixed(1)}` : ''}`
				: `TMDB ${main.value.toFixed(1)} · ${shortCount(main.votes)} votes (no IMDb rating yet)`}
		>
			{#if main.source === 'imdb'}{@render imdbTag('text-[9px]')}{:else}<span class="text-[9px] font-black text-[#01b4e4]">TMDB</span>{/if}
			{main.value.toFixed(1)}
		</span>
	{/if}
{:else}
	<span class="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
		{#if hasImdb}
			<a
				class="inline-flex items-center gap-1.5 font-semibold text-fg hover:underline"
				href={item.imdb ? `https://www.imdb.com/title/${item.imdb}/` : undefined}
				target="_blank"
				rel="noreferrer"
				title="IMDb rating"
			>
				{@render imdbTag('text-[10.5px]')}
				{item.imdbRating!.toFixed(1)}<span class="-ml-1 font-normal text-muted">/10</span>
				{#if item.imdbVotes}<span class="font-normal text-muted">({shortCount(item.imdbVotes)})</span>{/if}
			</a>
		{/if}
		{#if hasTmdb}
			<span class={['inline-flex items-center gap-1.5', hasImdb ? 'text-muted' : 'font-semibold text-fg']} title="TMDB rating">
				<span class="text-[10.5px] font-black text-[#01b4e4]">TMDB</span>
				{item.rating.toFixed(1)}
				{#if !hasImdb}<span class="font-normal text-muted">({shortCount(item.votes)})</span>{/if}
			</span>
		{/if}
	</span>
{/if}

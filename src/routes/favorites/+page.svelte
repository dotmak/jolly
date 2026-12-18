<script lang="ts">
	import { onMount } from 'svelte';
	import PosterCard from '$lib/components/PosterCard.svelte';
	import { openTitle } from '$lib/nav';
	import { favorites, favoritesState, loadFavorites } from '$lib/state/favorites.svelte';
	import type { MediaItem } from '$lib/types';

	let error = $state<string | null>(null);

	const items = $derived(
		[...favorites.values()].map(
			(item): MediaItem => ({
				id: item.tmdbId,
				type: item.type,
				title: item.title,
				year: item.year,
				overview: '',
				poster: item.poster,
				backdrop: null,
				rating: 0,
				votes: 0,
				imdb: null,
				inLibrary: item.inLibrary
			})
		)
	);

	onMount(() => {
		if (!favoritesState.loaded)
			loadFavorites().catch((e) => (error = e instanceof Error ? e.message : String(e)));
	});
</script>

<div class="page-head">
	<div>
		<h1>Favorites</h1>
		<p>Save movies and series here to find them quickly. Favorites never trigger downloads.</p>
	</div>
</div>

{#if error}
	<div class="error-box mb-5">{error}</div>
{:else if !favoritesState.loaded}
	<div class="flex items-center gap-2.5 py-5 text-fg-2"><span class="spinner"></span> Loading favorites…</div>
{:else if !items.length}
	<div class="rounded-md bg-elev p-7 text-center text-muted">
		No favorites yet. Add a movie or series with the star on its poster or title details.
		<div class="mt-3"><a class="btn sm" href="/">Discover titles</a></div>
	</div>
{:else}
	<div class="grid grid-cols-[repeat(auto-fill,minmax(165px,1fr))] gap-x-4.5 gap-y-7 max-[600px]:grid-cols-[repeat(auto-fill,minmax(104px,1fr))] max-[600px]:gap-x-2.5 max-[600px]:gap-y-4">
		{#each items as item (item.type + item.id)}
			<PosterCard {item} onopen={() => openTitle(item.type, item.id)} />
		{/each}
	</div>
{/if}

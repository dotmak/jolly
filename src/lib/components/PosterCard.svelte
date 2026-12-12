<script lang="ts">
	import type { Availability, MediaItem } from '$lib/types';
	import AvailabilityBadge from './AvailabilityBadge.svelte';

	let {
		item,
		avail,
		checking = false,
		onopen
	}: { item: MediaItem; avail?: Availability; checking?: boolean; onopen: () => void } = $props();
</script>

<button class="card" class:dim={avail?.state === 'no'} onclick={onopen} title={item.title}>
	<div class="poster">
		{#if item.poster}
			<img src={item.poster} alt="" loading="lazy" />
		{:else}
			<div class="noposter">{item.title}</div>
		{/if}
		<div class="badges">
			<AvailabilityBadge {avail} {checking} />
			{#if item.inLibrary}<span class="lib" title="Already in your Jellyfin library">In library</span>{/if}
		</div>
		{#if item.rating > 0}<span class="rating">★ {item.rating.toFixed(1)}</span>{/if}
	</div>
	<div class="meta">
		<span class="title">{item.title}</span>
		<span class="sub">{item.year ?? '—'} · {item.type === 'tv' ? 'Series' : 'Movie'}</span>
	</div>
</button>

<style>
	.card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 0;
		border: 0;
		background: none;
		text-align: left;
		cursor: pointer;
		min-width: 0;
	}
	.poster {
		position: relative;
		aspect-ratio: 2 / 3;
		border-radius: var(--radius);
		overflow: hidden;
		background: var(--surface);
		box-shadow: 0 0 0 1px var(--border);
		transition: transform 0.2s ease, box-shadow 0.2s ease;
	}
	.card:hover .poster,
	.card:focus-visible .poster {
		transform: translateY(-4px);
		box-shadow: 0 0 0 2px var(--accent), var(--shadow);
	}
	.card.dim .poster img { filter: saturate(0.4) brightness(0.7); }
	img { width: 100%; height: 100%; object-fit: cover; }
	.noposter {
		display: grid;
		place-items: center;
		height: 100%;
		padding: 12px;
		text-align: center;
		color: var(--muted);
		font-weight: 600;
		background: linear-gradient(160deg, var(--surface-2), var(--surface));
	}
	.badges {
		position: absolute;
		top: 8px;
		left: 8px;
		right: 8px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.lib {
		height: 22px;
		display: inline-flex;
		align-items: center;
		padding: 0 7px;
		border-radius: 6px;
		background: rgba(96, 165, 250, 0.92);
		color: #06142b;
		font-size: 11px;
		font-weight: 700;
	}
	.rating {
		position: absolute;
		right: 8px;
		bottom: 8px;
		padding: 2px 7px;
		border-radius: 6px;
		background: rgba(10, 12, 16, 0.75);
		backdrop-filter: blur(6px);
		font-size: 11.5px;
		font-weight: 600;
		color: #fcd34d;
	}
	.meta { display: flex; flex-direction: column; min-width: 0; padding: 0 2px; }
	.title {
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.sub { color: var(--muted); font-size: 12.5px; }
</style>

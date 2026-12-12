<script lang="ts">
	import type { Availability } from '$lib/types';

	let { avail, checking = false }: { avail?: Availability; checking?: boolean } = $props();

	const base =
		'inline-flex h-5.5 items-center gap-1.25 rounded-[6px] px-2 text-[11px] tracking-wide whitespace-nowrap backdrop-blur-sm';
</script>

{#if checking}
	<span class="{base} bg-bg/75 font-bold text-fg-2" title="Checking FileList…"
		><span class="size-1.5 animate-pulse rounded-full bg-accent"></span>FL</span
	>
{:else if avail?.state === 'yes'}
	<span
		class="{base} animate-pop bg-[#10b981]/90 font-bold text-[#04140d]"
		title="{avail.count}{avail.source === 'index' ? '+' : ''} torrent(s) on FileList{avail.freeleech ? ' · freeleech available' : ''}"
	>
		{avail.best ?? 'FL'}<span class="font-semibold opacity-70">{avail.count}{avail.source === 'index' ? '+' : ''}</span>
		{#if avail.freeleech}<span class="rounded-[3px] bg-[#04140d] px-1 text-[9.5px] text-[#6ee7b7]">FREE</span>{/if}
	</span>
{:else if avail?.state === 'no'}
	<span class="{base} animate-pop bg-bg/75 font-semibold text-fg-2" title="No torrents found on FileList">Not on FL</span>
{/if}

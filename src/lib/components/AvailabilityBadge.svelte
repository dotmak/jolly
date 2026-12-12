<script lang="ts">
	import type { Availability } from '$lib/types';

	let { avail, checking = false }: { avail?: Availability; checking?: boolean } = $props();
</script>

{#if checking}
	<span class="badge checking" title="Checking FileList…"><span class="pulse"></span>FL</span>
{:else if avail?.state === 'yes'}
	<span
		class="badge yes"
		title="{avail.count}{avail.source === 'index' ? '+' : ''} torrent(s) on FileList{avail.freeleech ? ' · freeleech available' : ''}"
	>
		{avail.best ?? 'FL'}<span class="n">{avail.count}{avail.source === 'index' ? '+' : ''}</span>
		{#if avail.freeleech}<span class="free">FREE</span>{/if}
	</span>
{:else if avail?.state === 'no'}
	<span class="badge no" title="No torrents found on FileList">Not on FL</span>
{/if}

<style>
	.badge {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		height: 22px;
		padding: 0 8px;
		border-radius: 6px;
		font-size: 11px;
		font-weight: 700;
		letter-spacing: 0.02em;
		backdrop-filter: blur(8px);
		white-space: nowrap;
	}
	.yes { background: rgba(16, 185, 129, 0.9); color: #04140d; }
	.n { font-weight: 600; opacity: 0.7; }
	.free { background: #04140d; color: #6ee7b7; padding: 0 4px; border-radius: 3px; font-size: 9.5px; }
	.no { background: rgba(10, 12, 16, 0.75); color: var(--text-2); font-weight: 600; }
	.checking { background: rgba(10, 12, 16, 0.75); color: var(--text-2); }
	.pulse {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent);
		animation: pulse 1s ease-in-out infinite;
	}
	@keyframes pulse { 50% { opacity: 0.2; } }
</style>

<script lang="ts">
	import { clock } from '$lib/format';
	import { app } from '$lib/state/app.svelte';

	const rate = $derived(app.status?.rate ?? null);
	const level = $derived(
		!rate
			? 'off'
			: rate.blockedUntil || rate.remaining <= rate.reserve
				? 'red'
				: rate.remaining < rate.limit / 2
					? 'amber'
					: 'green'
	);
	const title = $derived.by(() => {
		if (!rate) return '';
		if (rate.blockedUntil) return `Paused until ${clock(rate.blockedUntil)}: ${rate.blockReason}`;
		const reset = rate.resetAt ? ` · next call frees up at ${clock(rate.resetAt)}` : '';
		return `${rate.used} of ${rate.limit} FileList API calls used in the last hour${reset}. Automatic checks stop after ${rate.autoLimit} calls/hour.`;
	});
</script>

{#if rate}
	<div class="pill {level}" {title}>
		<span class="dot"></span>
		<span class="label">FileList API</span>
		<strong>{rate.blockedUntil ? 'paused' : rate.remaining}</strong>{#if !rate.blockedUntil}<span class="of">/{rate.limit}</span>{/if}
	</div>
{/if}

<style>
	.pill {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		padding: 0 12px;
		border-radius: 999px;
		background: var(--bg-elev);
		border: 1px solid var(--border);
		font-size: 12.5px;
		color: var(--text-2);
		white-space: nowrap;
		cursor: default;
	}
	strong { color: var(--text); font-variant-numeric: tabular-nums; }
	.of { color: var(--muted); margin-left: -4px; }
	.dot { width: 7px; height: 7px; border-radius: 50%; background: var(--muted); }
	.green .dot { background: var(--green); box-shadow: 0 0 8px var(--green); }
	.amber .dot { background: var(--amber); }
	.red .dot { background: var(--red); }
	@media (max-width: 700px) { .label { display: none; } }
</style>

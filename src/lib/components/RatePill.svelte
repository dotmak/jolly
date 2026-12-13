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
	const dot = {
		off: 'bg-muted',
		green: 'bg-green shadow-[0_0_8px_var(--color-green)]',
		amber: 'bg-amber',
		red: 'bg-red'
	} as const;
	const title = $derived.by(() => {
		if (!rate) return '';
		if (rate.blockedUntil) return `Paused until ${clock(rate.blockedUntil)}: ${rate.blockReason}`;
		const reset = rate.resetAt ? ` · next call frees up at ${clock(rate.resetAt)}` : '';
		return `${rate.used} of ${rate.limit} FileList API calls used in the last hour${reset}. Automatic checks stop after ${rate.autoLimit} calls/hour.`;
	});
</script>

{#if rate}
	<div
		class="inline-flex h-7.5 cursor-default items-center gap-1.5 rounded-full border border-line bg-elev px-3 text-[12.5px] whitespace-nowrap text-fg-2"
		{title}
	>
		<span class="size-1.75 rounded-full transition-colors {dot[level]}"></span>
		<span class="max-[1500px]:hidden">FileList API</span>
		<strong class="text-fg tabular-nums">{rate.blockedUntil ? 'paused' : rate.remaining}</strong>{#if !rate.blockedUntil}<span
				class="-ml-1 text-muted">/{rate.limit}</span
			>{/if}
	</div>
{/if}

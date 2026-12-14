<script lang="ts">
	import { flip } from 'svelte/animate';
	import { fly } from 'svelte/transition';
	import { dismiss, toasts } from '$lib/state/toast.svelte';

	const edge = { success: 'border-l-green', error: 'border-l-red', info: 'border-l-accent' } as const;
</script>

<div
	class="fixed right-5 bottom-5 z-1000 flex max-[700px]:inset-x-3 max-[700px]:bottom-[calc(72px+env(safe-area-inset-bottom))] max-[700px]:max-w-none max-w-[min(440px,calc((100vw-40px)/var(--zoom,1)))] flex-col gap-2"
	aria-live="polite"
>
	{#each toasts as t (t.id)}
		<button
			class="rounded-md border border-l-3 border-line-strong bg-surface-2 px-4 py-3 text-left break-words shadow-pop {edge[t.kind]}"
			onclick={() => dismiss(t.id)}
			in:fly={{ y: 12, duration: 200 }}
			out:fly={{ x: 40, duration: 180 }}
			animate:flip={{ duration: 200 }}>{t.text}</button
		>
	{/each}
</div>

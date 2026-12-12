<script lang="ts">
	import { dismiss, toasts } from '$lib/state/toast.svelte';
</script>

<div class="toasts" aria-live="polite">
	{#each toasts as t (t.id)}
		<button class="toast {t.kind}" onclick={() => dismiss(t.id)}>{t.text}</button>
	{/each}
</div>

<style>
	.toasts {
		position: fixed;
		right: 20px;
		bottom: 20px;
		z-index: 1000;
		display: flex;
		flex-direction: column;
		gap: 8px;
		max-width: min(440px, calc((100vw - 40px) / var(--zoom, 1)));
	}
	.toast {
		text-align: left;
		padding: 12px 16px;
		border-radius: var(--radius);
		background: var(--surface-2);
		border: 1px solid var(--border-strong);
		border-left-width: 3px;
		box-shadow: var(--shadow);
		cursor: pointer;
		word-break: break-word;
		animation: slide-in 0.18s ease-out;
	}
	.success { border-left-color: var(--green); }
	.error { border-left-color: var(--red); }
	.info { border-left-color: var(--accent); }
	@keyframes slide-in {
		from { transform: translateY(8px); opacity: 0; }
	}
</style>

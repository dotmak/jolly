<script lang="ts">
	import type { Provider } from '$lib/types';

	let {
		providers,
		selected,
		onchange,
		disabled = false
	}: {
		providers: Provider[];
		selected: number[];
		onchange: (ids: number[]) => void;
		disabled?: boolean;
	} = $props();

	const COLLAPSED = 12;
	let expanded = $state(false);
	const visible = $derived(
		expanded ? providers : providers.filter((p, i) => i < COLLAPSED || selected.includes(p.id))
	);

	function toggle(id: number) {
		onchange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
	}
</script>

<div class="providers" class:disabled>
	<button class="chip" class:active={selected.length === 0} onclick={() => onchange([])}>
		All platforms
	</button>
	{#each visible as p (p.id)}
		<button class="chip prov" class:active={selected.includes(p.id)} onclick={() => toggle(p.id)} title={p.name}>
			{#if p.logo}<img src={p.logo} alt="" loading="lazy" />{/if}
			<span>{p.name}</span>
		</button>
	{/each}
	{#if providers.length > COLLAPSED}
		<button class="chip ghost" onclick={() => (expanded = !expanded)}>
			{expanded ? 'Show less' : `+${providers.length - visible.length} more`}
		</button>
	{/if}
</div>

<style>
	.providers { display: flex; flex-wrap: wrap; gap: 8px; }
	.providers.disabled { opacity: 0.45; pointer-events: none; }
	.prov { padding-left: 4px; }
	.prov img { width: 22px; height: 22px; border-radius: 6px; }
	.ghost { border-style: dashed; }
</style>

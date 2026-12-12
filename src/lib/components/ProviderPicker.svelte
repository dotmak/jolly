<script lang="ts">
	import type { Provider } from '$lib/types';

	let {
		providers,
		featured,
		selected,
		onchange,
		disabled = false
	}: {
		providers: Provider[];
		/** ids always shown as chips (the main platforms) */
		featured: number[];
		selected: number[];
		onchange: (ids: number[]) => void;
		disabled?: boolean;
	} = $props();

	let open = $state(false);
	let query = $state('');
	let root: HTMLDivElement | undefined = $state();
	let input: HTMLInputElement | undefined = $state();

	// Main chips: featured platforms, plus any extra platform the user picked from the dropdown.
	const chips = $derived(providers.filter((p) => featured.includes(p.id) || selected.includes(p.id)));
	const rest = $derived(providers.filter((p) => !featured.includes(p.id)));
	const matches = $derived.by(() => {
		const q = query.trim().toLowerCase();
		return q ? rest.filter((p) => p.name.toLowerCase().includes(q)) : rest;
	});
	const extraCount = $derived(selected.filter((id) => !featured.includes(id)).length);

	function toggle(id: number) {
		onchange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
	}

	function openMenu() {
		open = !open;
		if (open) {
			query = '';
			queueMicrotask(() => input?.focus());
		}
	}

	function onWindowClick(e: MouseEvent) {
		if (open && root && !root.contains(e.target as Node)) open = false;
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') open = false;
		if (e.key === 'Enter' && matches.length) {
			toggle(matches[0].id);
			query = '';
		}
	}
</script>

<svelte:window onclick={onWindowClick} />

<div class="providers" class:disabled bind:this={root}>
	<button class="chip" class:active={selected.length === 0} onclick={() => onchange([])}>
		All platforms
	</button>
	{#each chips as p (p.id)}
		<button class="chip prov" class:active={selected.includes(p.id)} onclick={() => toggle(p.id)} title={p.name}>
			{#if p.logo}<img src={p.logo} alt="" loading="lazy" />{/if}
			<span>{p.name}</span>
		</button>
	{/each}
	{#if rest.length}
		<div class="more">
			<button class="chip ghost" class:active={open} onclick={openMenu} aria-expanded={open}>
				More{extraCount ? ` (${extraCount})` : ''} ▾
			</button>
			{#if open}
				<div class="menu" role="listbox">
					<input
						bind:this={input}
						bind:value={query}
						onkeydown={onKey}
						placeholder="Search {rest.length} platforms…"
						aria-label="Search platforms"
					/>
					<ul>
						{#each matches as p (p.id)}
							<li>
								<label>
									<input type="checkbox" checked={selected.includes(p.id)} onchange={() => toggle(p.id)} />
									{#if p.logo}<img src={p.logo} alt="" loading="lazy" />{/if}
									<span>{p.name}</span>
								</label>
							</li>
						{:else}
							<li class="empty">No matches</li>
						{/each}
					</ul>
				</div>
			{/if}
		</div>
	{/if}
</div>

<style>
	.providers { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
	.providers.disabled { opacity: 0.45; pointer-events: none; }
	.prov { padding-left: 4px; }
	.prov img { width: 22px; height: 22px; border-radius: 6px; }
	.ghost { border-style: dashed; }
	.more { position: relative; }
	.menu {
		position: absolute;
		top: calc(100% + 6px);
		left: 0;
		z-index: 30;
		width: min(300px, calc((100vw - 32px) / var(--zoom, 1)));
		background: var(--surface);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		padding: 8px;
	}
	.menu > input {
		width: 100%;
		box-sizing: border-box;
		height: 34px;
		padding: 0 10px;
		background: var(--bg-elev);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		color: var(--text);
		font: inherit;
		font-size: 13px;
		outline: none;
	}
	.menu > input:focus { border-color: var(--accent); }
	ul { list-style: none; margin: 6px 0 0; padding: 0; max-height: 280px; overflow-y: auto; }
	label {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 6px 8px;
		border-radius: var(--radius-sm);
		font-size: 13px;
		cursor: pointer;
		color: var(--text);
	}
	label:hover { background: var(--accent-soft); }
	label img { width: 20px; height: 20px; border-radius: 5px; }
	label input { accent-color: var(--accent); margin: 0; }
	.empty { padding: 8px; font-size: 13px; color: var(--muted); }
</style>

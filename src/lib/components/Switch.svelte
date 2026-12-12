<script lang="ts">
	let {
		checked = $bindable(false),
		label,
		title = '',
		disabled = false,
		onchange
	}: {
		checked?: boolean;
		label: string;
		title?: string;
		disabled?: boolean;
		onchange?: (checked: boolean) => void;
	} = $props();
</script>

<label class="switch" class:disabled {title}>
	<input type="checkbox" bind:checked {disabled} onchange={() => onchange?.(checked)} />
	<span class="track"><span class="thumb"></span></span>
	<span class="label">{label}</span>
</label>

<style>
	.switch {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		cursor: pointer;
		user-select: none;
		color: var(--text-2);
		font-size: 13px;
		white-space: nowrap;
	}
	.switch.disabled { opacity: 0.5; cursor: not-allowed; }
	input { position: absolute; opacity: 0; pointer-events: none; }
	.track {
		width: 32px;
		height: 18px;
		border-radius: 999px;
		background: var(--surface-2);
		border: 1px solid var(--border-strong);
		position: relative;
		transition: background 0.15s;
	}
	.thumb {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: var(--text-2);
		transition: transform 0.15s, background 0.15s;
	}
	input:checked + .track { background: var(--accent-2); border-color: transparent; }
	input:checked + .track .thumb { transform: translateX(14px); background: white; }
	input:focus-visible + .track { outline: 2px solid var(--accent); outline-offset: 2px; }
	input:checked ~ .label { color: var(--text); }
</style>

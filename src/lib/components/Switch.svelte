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

<label
	class={[
		'inline-flex items-center gap-2 text-[13px] whitespace-nowrap text-fg-2 select-none',
		disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
	]}
	{title}
>
	<input type="checkbox" class="peer sr-only" bind:checked {disabled} onchange={() => onchange?.(checked)} />
	<span
		class="relative h-4.5 w-8 rounded-full border border-line-strong bg-surface-2 transition-colors peer-checked:border-transparent peer-checked:bg-accent-2 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent peer-checked:*:translate-x-3.5 peer-checked:*:bg-white"
		><span class="absolute top-0.5 left-0.5 size-3 rounded-full bg-fg-2 transition-[translate,background-color] duration-200 ease-out"
		></span></span
	>
	<span class="peer-checked:text-fg">{label}</span>
</label>

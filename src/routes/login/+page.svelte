<script lang="ts">
	import { page } from '$app/state';
	import { api } from '$lib/api';
	import { Play } from '@lucide/svelte';

	let username = $state('');
	let password = $state('');
	let error = $state<string | null>(null);
	let busy = $state(false);

	function safeNext(): string {
		const next = page.url.searchParams.get('next') ?? '/';
		// only same-origin paths ("/foo"), never "//host" or "/\host"
		return next.startsWith('/') && !/^\/[\\/]/.test(next) ? next : '/';
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = null;
		try {
			await api('/api/login', { json: { username, password } });
			location.href = safeNext();
		} catch (err) {
			error = err instanceof Error ? err.message : String(err);
		} finally {
			busy = false;
		}
	}
</script>

<div
	class="grid h-screen-zoom place-items-center bg-[radial-gradient(1000px_600px_at_20%_0%,rgb(139_123_255/0.12),transparent_60%),radial-gradient(800px_500px_at_100%_100%,rgb(232_121_249/0.08),transparent_60%)] p-5"
>
	<form
		class="flex w-[min(380px,100%)] animate-fade-up flex-col gap-4 rounded-lg border border-line bg-surface p-8 shadow-pop [&_label]:flex [&_label]:flex-col [&_label]:gap-1.5 [&_label]:text-[13px] [&_label]:text-fg-2"
		onsubmit={submit}
	>
		<div class="mb-2 flex items-center gap-3">
			<span class="grid size-9.5 place-items-center rounded-[11px] bg-linear-135 from-accent to-pink text-white"
				><Play size={18} fill="currentColor" /></span
			>
			<h1 class="text-xl font-bold tracking-tight">Jolly</h1>
		</div>
		<label>
			<span>Username</span>
			<!-- svelte-ignore a11y_autofocus -->
			<input type="text" class="h-10!" bind:value={username} autocomplete="username" autofocus required />
		</label>
		<label>
			<span>Password</span>
			<input type="password" class="h-10!" bind:value={password} autocomplete="current-password" required />
		</label>
		{#if error}<div class="error-box">{error}</div>{/if}
		<button class="btn primary mt-1.5 h-10 justify-center" type="submit" disabled={busy}>
			{#if busy}<span class="spinner"></span>{/if} Sign in
		</button>
	</form>
</div>


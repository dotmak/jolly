<script lang="ts">
	import { page } from '$app/state';
	import { api } from '$lib/api';
	import Icon from '$lib/components/Icon.svelte';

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

<div class="wrap">
	<form class="card" onsubmit={submit}>
		<div class="brand">
			<span class="logo"><Icon name="play" size={18} /></span>
			<h1>Media Discovery</h1>
		</div>
		<label>
			<span>Username</span>
			<!-- svelte-ignore a11y_autofocus -->
			<input type="text" bind:value={username} autocomplete="username" autofocus required />
		</label>
		<label>
			<span>Password</span>
			<input type="password" bind:value={password} autocomplete="current-password" required />
		</label>
		{#if error}<div class="error-box">{error}</div>{/if}
		<button class="btn primary" type="submit" disabled={busy}>
			{#if busy}<span class="spinner"></span>{/if} Sign in
		</button>
	</form>
</div>

<style>
	.wrap {
		min-height: calc(100vh / var(--zoom, 1));
		display: grid;
		place-items: center;
		padding: 20px;
		background:
			radial-gradient(1000px 600px at 20% 0%, rgba(139, 123, 255, 0.12), transparent 60%),
			radial-gradient(800px 500px at 100% 100%, rgba(232, 121, 249, 0.08), transparent 60%);
	}
	.card {
		width: min(380px, 100%);
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 32px;
		border-radius: var(--radius-lg);
		background: var(--surface);
		border: 1px solid var(--border);
		box-shadow: var(--shadow);
	}
	.brand { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
	.logo {
		display: grid;
		place-items: center;
		width: 38px;
		height: 38px;
		border-radius: 11px;
		background: linear-gradient(135deg, var(--accent), #e879f9);
		color: white;
	}
	h1 { margin: 0; font-size: 20px; letter-spacing: -0.01em; }
	label { display: flex; flex-direction: column; gap: 6px; color: var(--text-2); font-size: 13px; }
	input { height: 40px; }
	.btn { height: 40px; justify-content: center; margin-top: 6px; }
</style>

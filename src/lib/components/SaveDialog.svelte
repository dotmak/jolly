<script lang="ts">
	import { untrack } from 'svelte';
	import { ApiError, api } from '$lib/api';
	import { bytes } from '$lib/format';
	import { finishSave, lastSent, saveDialog, type SaveOutcome } from '$lib/state/save.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { AddResult, BrowseResult } from '$lib/types';
	import Icon from './Icon.svelte';

	type Choice = 'existing' | 'new' | 'here';

	const req = $derived(saveDialog.req);

	let browse = $state<BrowseResult | null>(null);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let submitting = $state(false);
	let submitError = $state<string | null>(null);
	let progress = $state(0);
	let choice = $state<Choice>('here');
	let newName = $state('');
	let el = $state<HTMLElement>();
	let seq = 0;

	$effect(() => {
		if (!req) return;
		untrack(() => {
			browse = null;
			error = null;
			submitError = null;
			newName = '';
			void go(null);
		});
	});

	$effect(() => {
		if (req && el) el.focus();
	});

	/** path === null → start at the remembered/default folder for this media type */
	async function go(path: string | null) {
		const r = saveDialog.req;
		if (!r) return;
		const my = ++seq;
		loading = true;
		error = null;
		const q = new URLSearchParams({ type: r.mediaType });
		if (path !== null) q.set('path', path);
		if (r.tmdbId) q.set('tmdbId', String(r.tmdbId));
		try {
			const b = await api<BrowseResult>(`/api/library/browse?${q}`);
			if (my !== seq) return;
			browse = b;
			if (!newName && b.newFolder) newName = b.newFolder;
			choice = b.match ? 'existing' : b.here ? 'here' : newName ? 'new' : 'here';
		} catch (e) {
			if (my === seq) error = e instanceof Error ? e.message : String(e);
		} finally {
			if (my === seq) loading = false;
		}
	}

	const subfolder = $derived(
		choice === 'existing' ? (browse?.match?.name ?? null) : choice === 'new' ? newName.trim() || null : null
	);

	const preview = $derived.by(() => {
		if (!browse) return '';
		const d = browse.display;
		if (!subfolder) return d;
		const sep = /^[A-Za-z]:/.test(d) || d.includes('\\') ? '\\' : '/';
		return d.endsWith(sep) ? d + subfolder : d + sep + subfolder;
	});

	function close() {
		if (!submitting) finishSave(null);
	}

	async function confirm() {
		const r = saveDialog.req;
		if (!r || !browse || submitting) return;
		if (choice === 'new' && !newName.trim()) return;
		if (r.pickOnly) {
			finishSave({ path: browse.path, subfolder, display: preview });
			return;
		}
		submitting = true;
		submitError = null;
		progress = 0;
		const out: SaveOutcome = new Map();
		const errors: string[] = [];
		let dupes = 0;
		let savePath: string | null = null;
		// One at a time: each add downloads a .torrent from FileList and talks to qBittorrent.
		for (const t of r.torrents) {
			try {
				const res = await api<AddResult>('/api/qbit/add', {
					json: {
						torrentId: t.id,
						mediaType: r.mediaType,
						tmdbId: r.tmdbId ?? undefined,
						location: { path: browse.path, subfolder }
					}
				});
				out.set(t.id, res);
				savePath ??= res.savePath;
			} catch (e) {
				if (e instanceof ApiError && e.status === 409) {
					dupes++;
					out.set(t.id, { hash: t.added?.hash ?? null, savePath: null, name: t.name, duplicate: true });
				} else {
					errors.push(`${t.name}: ${e instanceof Error ? e.message : String(e)}`);
				}
			}
			progress++;
		}
		submitting = false;

		const sent = out.size - dupes;
		if (r.torrents.length === 1) {
			if (sent) toast(`Sent to qBittorrent → ${savePath ?? preview}`, 'success');
			else if (dupes) toast('Already in qBittorrent', 'info');
		} else if (out.size) {
			toast(
				`Sent ${sent} torrent${sent === 1 ? '' : 's'} to qBittorrent → ${savePath ?? preview}` +
					(dupes ? ` (${dupes} already there)` : ''),
				'success'
			);
		}
		if (errors.length && !out.size) {
			// Nothing worked – keep the dialog open so another folder can be tried.
			submitError = errors.join('\n');
			return;
		}
		if (errors.length) toast(`${errors.length} failed – ${errors[0]}`, 'error', 9000);
		lastSent.folder = { path: browse.path, subfolder };
		finishSave(out);
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			close();
		} else if (e.key === 'Enter' && (e.target === el || e.target instanceof HTMLInputElement)) {
			e.preventDefault();
			confirm();
		}
	}
</script>

{#if req}
	<div class="layer">
		<button class="scrim" aria-label="Cancel" onclick={close}></button>
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			class="dlg"
			role="dialog"
			aria-modal="true"
			aria-label="Choose download location"
			tabindex="-1"
			bind:this={el}
			{onkeydown}
		>
			<header>
				<h3>{req.pickOnly ? 'Save new episodes to…' : 'Download to…'}</h3>
				<button class="x" aria-label="Cancel" onclick={close}><Icon name="x" size={16} /></button>
			</header>
			{#if req.pickOnly}
				<div class="torrent">
					<span class="tname">New episodes of <b>{req.pickOnly.title}</b> will be saved here</span>
				</div>
			{:else if req.torrents.length === 1}
				<div class="torrent" title={req.torrents[0].name}>
					<span class="tname">{req.torrents[0].name}</span>
					<span class="size">{bytes(req.torrents[0].size)}</span>
				</div>
			{:else}
				<div class="torrent" title={req.torrents.map((t) => t.name).join('\n')}>
					<span class="tname">{req.torrents.length} torrents · {req.torrents[0].name}…</span>
					<span class="size">{bytes(req.torrents.reduce((s, t) => s + t.size, 0))}</span>
				</div>
			{/if}

			<nav class="crumbs" aria-label="Folder path">
				{#each browse?.crumbs ?? [] as c, i (c.path)}
					{#if i > 0}<span class="sep">›</span>{/if}
					<button class:current={c.path === browse?.path} onclick={() => go(c.path)}>{c.name}</button>
				{/each}
				{#if loading}<span class="spinner"></span>{/if}
			</nav>

			<div class="folders">
				{#if error}
					<div class="error-box">{error}</div>
				{:else if browse && !browse.folders.length}
					<div class="none">No sub-folders here</div>
				{:else if browse}
					{#each browse.folders as f (f.path)}
						<button class="folder" class:match={browse.match?.path === f.path} onclick={() => go(f.path)}>
							<Icon name="folder" size={15} />
							<span class="fname">{f.name}</span>
							{#if browse.match?.path === f.path}<span class="tag green">this title</span>{/if}
						</button>
					{/each}
				{:else}
					{#each Array(5) as _, i (i)}<div class="skeleton row"></div>{/each}
				{/if}
			</div>

			{#if browse}
				<div class="sub" role="radiogroup" aria-label="Sub-folder">
					{#if browse.match}
						<label>
							<input type="radio" bind:group={choice} value="existing" />
							<span>Into existing folder <b>{browse.match.name}</b></span>
						</label>
					{/if}
					<label class="newrow">
						<input type="radio" bind:group={choice} value="new" />
						<span>New folder</span>
						<input type="text" bind:value={newName} onfocus={() => (choice = 'new')} placeholder="Folder name" />
					</label>
					<label>
						<input type="radio" bind:group={choice} value="here" />
						<span>Directly in <b>{browse.crumbs[browse.crumbs.length - 1]?.name}</b></span>
					</label>
				</div>
				<div class="preview"><span>Saves to</span><code title={preview}>{preview}</code></div>
			{/if}

			{#if submitError}<div class="error-box">{submitError}</div>{/if}

			<footer>
				<button class="btn ghost" onclick={close} disabled={submitting}>Cancel</button>
				<button
					class="btn primary"
					onclick={confirm}
					disabled={!browse || submitting || (choice === 'new' && !newName.trim())}
				>
					{#if submitting}<span class="spinner"></span>{:else}<Icon name="download" size={15} />{/if}
					{#if req.pickOnly}
						Use this folder
					{:else if submitting && req.torrents.length > 1}
						Sending {progress + 1}/{req.torrents.length}
					{:else}
						Download{req.torrents.length > 1 ? ` all ${req.torrents.length}` : ''} here
					{/if}
				</button>
			</footer>
		</div>
	</div>
{/if}

<style>
	.layer {
		position: fixed;
		inset: 0;
		z-index: 700;
		display: grid;
		place-items: center;
		padding: 16px;
	}
	.scrim {
		position: fixed;
		inset: 0;
		border: 0;
		background: rgba(4, 6, 10, 0.6);
		cursor: default;
	}
	.dlg {
		position: relative;
		width: min(600px, 100%);
		max-height: calc((100vh - 32px) / var(--zoom, 1));
		display: flex;
		flex-direction: column;
		gap: 14px;
		padding: 20px;
		border-radius: var(--radius-lg);
		background: var(--surface);
		border: 1px solid var(--border-strong);
		box-shadow: 0 30px 80px rgba(0, 0, 0, 0.6);
		outline: none;
		animation: pop 0.15s ease-out;
	}
	header { display: flex; align-items: center; justify-content: space-between; }
	h3 { margin: 0; font-size: 17px; }
	.x {
		width: 30px;
		height: 30px;
		display: grid;
		place-items: center;
		border: 0;
		border-radius: 50%;
		background: transparent;
		cursor: pointer;
		color: var(--text-2);
	}
	.x:hover { background: var(--surface-2); color: var(--text); }
	.torrent {
		display: flex;
		gap: 12px;
		align-items: baseline;
		font-family: var(--mono);
		font-size: 12px;
		color: var(--text-2);
		min-width: 0;
	}
	.tname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.size { color: var(--muted); flex-shrink: 0; }

	.crumbs { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-height: 30px; }
	.crumbs button {
		border: 0;
		background: transparent;
		padding: 4px 8px;
		border-radius: 6px;
		color: var(--text-2);
		cursor: pointer;
		font-weight: 500;
	}
	.crumbs button:hover { background: var(--surface-2); color: var(--text); }
	.crumbs button.current { color: var(--text); background: var(--surface-2); }
	.sep { color: var(--muted); }
	.crumbs .spinner { margin-left: 8px; color: var(--muted); }

	.folders {
		display: flex;
		flex-direction: column;
		gap: 2px;
		min-height: 120px;
		max-height: 280px;
		overflow-y: auto;
		padding: 4px;
		border-radius: var(--radius-sm);
		background: var(--bg-elev);
		border: 1px solid var(--border);
	}
	.folder {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 10px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--text);
		text-align: left;
		cursor: pointer;
	}
	.folder:hover { background: var(--surface-2); }
	.folder :global(svg) { color: var(--amber); flex-shrink: 0; }
	.folder.match { background: var(--green-soft); }
	.fname { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	.none { padding: 30px; text-align: center; color: var(--muted); }
	.skeleton.row { height: 34px; border-radius: 6px; margin: 1px 0; }

	.sub { display: flex; flex-direction: column; gap: 8px; }
	.sub label { display: flex; align-items: center; gap: 10px; color: var(--text-2); cursor: pointer; }
	.sub label b { color: var(--text); font-weight: 600; }
	.sub input[type='radio'] { accent-color: var(--accent); margin: 0; }
	.newrow input[type='text'] { flex: 1; min-width: 0; height: 32px; font-size: 13px; }
	.preview {
		display: flex;
		gap: 10px;
		align-items: center;
		padding: 10px 12px;
		border-radius: var(--radius-sm);
		background: var(--bg-elev);
		font-size: 12.5px;
		color: var(--muted);
		min-width: 0;
	}
	.preview code { background: none; padding: 0; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
	footer { display: flex; justify-content: flex-end; gap: 8px; }
	@keyframes pop { from { opacity: 0; transform: scale(0.97); } }
</style>

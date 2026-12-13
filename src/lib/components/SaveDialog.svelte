<script lang="ts">
	import { untrack } from 'svelte';
	import { fade, fly, scale } from 'svelte/transition';
	import { ChevronRight, Download, Folder, FolderInput, X } from '@lucide/svelte';
	import { addTorrents } from '$lib/actions/downloads';
	import { api } from '$lib/api';
	import { bytes } from '$lib/format';
	import { finishSave, lastSent, saveDialog, type SaveOutcome } from '$lib/state/save.svelte';
	import { toast } from '$lib/state/toast.svelte';
	import type { BrowseResult } from '$lib/types';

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
		const res = await addTorrents(
			r.torrents,
			{ mediaType: r.mediaType, tmdbId: r.tmdbId, location: { path: browse.path, subfolder } },
			(done) => (progress = done)
		);
		submitting = false;
		const out: SaveOutcome = res.results;
		const { errors, savePath } = res;
		const dupes = res.duplicates;

		const sent = res.sent;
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

	/** phones: slides up as a bottom sheet; elsewhere: a small zoom */
	function enter(node: Element) {
		return matchMedia('(max-width: 639px)').matches
			? fly(node, { y: 400, opacity: 1, duration: 240 })
			: scale(node, { start: 0.96, duration: 160 });
	}

	const torrentRow = 'flex min-w-0 items-baseline gap-3 font-mono text-xs text-fg-2';
</script>

{#if req}
	<div class="fixed inset-0 z-700 grid place-items-center p-4 max-sm:items-end max-sm:p-0">
		<button
			class="fixed inset-0 cursor-default bg-[#04060a]/60"
			aria-label="Cancel"
			onclick={close}
			transition:fade={{ duration: 150 }}
		></button>
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			class="relative flex max-h-[calc((100dvh-32px)/var(--zoom,1))] w-[min(600px,100%)] flex-col gap-3.5 rounded-lg border border-line-strong bg-surface p-5 shadow-[0_30px_80px_rgb(0_0_0/0.6)] outline-none max-sm:max-h-[calc(92dvh/var(--zoom,1))] max-sm:w-full max-sm:rounded-b-none max-sm:border-x-0 max-sm:border-b-0 max-sm:px-4 max-sm:pt-4 max-sm:pb-[max(16px,env(safe-area-inset-bottom))]"
			role="dialog"
			aria-modal="true"
			aria-label="Choose download location"
			tabindex="-1"
			bind:this={el}
			{onkeydown}
			in:enter
			out:fade={{ duration: 120 }}
		>
			<header class="flex shrink-0 items-center justify-between">
				<h3 class="text-[17px] font-bold">{req.pickOnly?.move ? 'Move to…' : req.pickOnly ? 'Save new episodes to…' : 'Download to…'}</h3>
				<button
					class="grid size-7.5 place-items-center rounded-full text-fg-2 transition-colors hover:bg-surface-2 hover:text-fg"
					aria-label="Cancel"
					onclick={close}><X size={16} /></button
				>
			</header>
			<div class="-mx-1 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-1">
			{#if req.pickOnly?.move}
				<div class={torrentRow} title={req.pickOnly.title}>
					<span class="min-w-0 flex-1 truncate"
						>{req.pickOnly.move.count > 1 ? `${req.pickOnly.move.count} torrents of ` : ''}<b>{req.pickOnly.title}</b> move here with their files</span
					>
				</div>
			{:else if req.pickOnly}
				<div class={torrentRow}>
					<span class="min-w-0 flex-1 truncate">New episodes of <b>{req.pickOnly.title}</b> will be saved here</span>
				</div>
			{:else if req.torrents.length === 1}
				<div class={torrentRow} title={req.torrents[0].name}>
					<span class="min-w-0 flex-1 truncate">{req.torrents[0].name}</span>
					<span class="shrink-0 text-muted">{bytes(req.torrents[0].size)}</span>
				</div>
			{:else}
				<div class={torrentRow} title={req.torrents.map((t) => t.name).join('\n')}>
					<span class="min-w-0 flex-1 truncate">{req.torrents.length} torrents · {req.torrents[0].name}…</span>
					<span class="shrink-0 text-muted">{bytes(req.torrents.reduce((s, t) => s + t.size, 0))}</span>
				</div>
			{/if}

			<nav class="flex min-h-7.5 flex-wrap items-center gap-0.5" aria-label="Folder path">
				{#each browse?.crumbs ?? [] as c, i (c.path)}
					{#if i > 0}<ChevronRight size={14} class="text-muted" />{/if}
					<button
						class={[
							'rounded-[6px] px-2 py-1 font-medium transition-colors hover:bg-surface-2 hover:text-fg',
							c.path === browse?.path ? 'bg-surface-2 text-fg' : 'text-fg-2'
						]}
						onclick={() => go(c.path)}>{c.name}</button
					>
				{/each}
				{#if loading}<span class="spinner ml-2 text-muted"></span>{/if}
			</nav>

			<div class="flex max-h-70 min-h-30 shrink-0 flex-col gap-0.5 overflow-y-auto overscroll-contain rounded-sm border border-line bg-elev p-1 max-sm:max-h-[32dvh]">
				{#if error}
					<div class="error-box">{error}</div>
				{:else if browse && !browse.folders.length}
					<div class="p-7.5 text-center text-muted">No sub-folders here</div>
				{:else if browse}
					{#each browse.folders as f (f.path)}
						{@const match = browse.match?.path === f.path}
						<button
							class={[
								'flex items-center gap-2.5 rounded-[6px] px-2.5 py-2 text-left text-fg transition-colors',
								match ? 'bg-green-soft' : 'hover:bg-surface-2'
							]}
							onclick={() => go(f.path)}
						>
							<Folder size={15} class="shrink-0 text-amber" />
							<span class="min-w-0 flex-1 truncate">{f.name}</span>
							{#if match}<span class="tag green">this title</span>{/if}
						</button>
					{/each}
				{:else}
					{#each Array(5) as _, i (i)}<div class="skeleton my-px h-8.5 rounded-[6px]"></div>{/each}
				{/if}
			</div>

			{#if browse}
				<div
					class="flex flex-col gap-2 [&_b]:font-semibold [&_b]:text-fg [&_label]:flex [&_label]:cursor-pointer [&_label]:items-center [&_label]:gap-2.5 [&_label]:text-fg-2"
					role="radiogroup"
					aria-label="Sub-folder"
				>
					{#if browse.match}
						<label>
							<input type="radio" class="accent-accent" bind:group={choice} value="existing" />
							<span>Into existing folder <b>{browse.match.name}</b></span>
						</label>
					{/if}
					<label>
						<input type="radio" class="accent-accent" bind:group={choice} value="new" />
						<span>New folder</span>
						<input
							type="text"
							class="h-8! min-w-0 flex-1 text-[13px]"
							bind:value={newName}
							onfocus={() => (choice = 'new')}
							placeholder="Folder name"
						/>
					</label>
					<label>
						<input type="radio" class="accent-accent" bind:group={choice} value="here" />
						<span>Directly in <b>{browse.crumbs[browse.crumbs.length - 1]?.name}</b></span>
					</label>
				</div>
				<div class="flex min-w-0 items-center gap-2.5 rounded-sm bg-elev px-3 py-2.5 text-[12.5px] text-muted">
					<span>Saves to</span><code class="truncate bg-transparent! p-0! text-fg" title={preview}>{preview}</code>
				</div>
			{/if}

			{#if submitError}<div class="error-box">{submitError}</div>{/if}
			</div>

			<footer class="flex shrink-0 justify-end gap-2 max-sm:flex-col-reverse max-sm:*:h-11 max-sm:*:justify-center">
				<button class="btn ghost" onclick={close} disabled={submitting}>Cancel</button>
				<button
					class="btn primary"
					onclick={confirm}
					disabled={!browse || submitting || (choice === 'new' && !newName.trim())}
				>
					{#if submitting}<span class="spinner"></span>{:else if req.pickOnly?.move}<FolderInput size={15} />{:else}<Download size={15} />{/if}
					{#if req.pickOnly?.move}
						Move here
					{:else if req.pickOnly}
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

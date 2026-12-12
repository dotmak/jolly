import { readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { BrowseResult, FolderEntry, MediaType } from '$lib/types';
import { cfg } from '$lib/server/core/config';
import { kvGet, kvSet } from '$lib/server/core/db';
import { HttpError } from '$lib/server/core/http';
import * as qbit from '$lib/server/services/qbit';
import * as tmdb from '$lib/server/services/tmdb';

/**
 * Download-location browsing.
 *
 * Two paths describe the same folder:
 *  - LIBRARY_ROOT  – how qBittorrent sees it (e.g. "T:/" on Windows, "/downloads" in a container)
 *  - LIBRARY_MOUNT – how this app can read it (e.g. "/library" inside Docker, or "T:/" natively)
 * The UI only ever deals in paths *relative* to the root ("Media/TV Series"), which keeps
 * the setup swappable and makes it impossible to escape the root.
 * Without LIBRARY_MOUNT, folders are listed through qBittorrent's own API (5.0+).
 */

export type LibraryMode = 'fs' | 'qbit' | null;

export function libraryMode(): LibraryMode {
	const { root, mount } = cfg().library;
	if (!root) return null;
	return mount ? 'fs' : 'qbit';
}

const HIDDEN = /^[$.]|^(system volume information|recovery|found\.\d+|lost\+found)$/i;

/** Split a relative path into safe segments (no "..", drive letters or empty parts). */
export function splitRel(rel: string | null | undefined): string[] {
	const parts = (rel ?? '').split(/[\\/]+/).filter(Boolean);
	for (const p of parts) {
		if (p === '.' || p === '..' || p.includes('\0') || /^[A-Za-z]:$/.test(p)) {
			throw new HttpError('Invalid folder path', 400);
		}
	}
	return parts;
}

const isWindowsPath = (p: string) => /^[A-Za-z]:/.test(p) || p.includes('\\');

/** Relative segments → absolute path as qBittorrent sees it. */
export function toQbitPath(segments: string[]): string {
	const root = cfg().library.root;
	const sep = isWindowsPath(root) ? '\\' : '/';
	const base = root.replace(/[\\/]+$/, '');
	if (!segments.length) return /^[A-Za-z]:$/.test(base) ? `${base}\\` : base || '/';
	return [base, ...segments].join(sep);
}

/** Absolute qBittorrent path → relative path, or null if it's outside the root. */
export function fromQbitPath(p: string): string | null {
	const root = cfg().library.root;
	const norm = (s: string) => s.replace(/[\\/]+/g, '/').replace(/\/+$/, '');
	const ci = isWindowsPath(root);
	const r = ci ? norm(root).toLowerCase() : norm(root);
	const q = norm(p);
	const cmp = ci ? q.toLowerCase() : q;
	if (cmp === r) return '';
	if (cmp.startsWith(`${r}/`)) return q.slice(r.length + 1);
	return null;
}

async function listFs(segments: string[]): Promise<string[]> {
	const mount = path.resolve(cfg().library.mount);
	let realRoot: string;
	let real: string;
	try {
		realRoot = await realpath(mount);
	} catch {
		throw new HttpError(`Library folder "${mount}" is not accessible – check LIBRARY_MOUNT and the Docker volume`, 503);
	}
	try {
		real = await realpath(path.resolve(mount, ...segments));
	} catch {
		throw new HttpError('Folder not found', 404);
	}
	// Re-check after resolving symlinks/junctions so nothing escapes the root.
	const rel = path.relative(realRoot, real);
	if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
		throw new HttpError('Invalid folder path', 400);
	}
	try {
		const entries = await readdir(real, { withFileTypes: true });
		return entries.filter((e) => e.isDirectory()).map((e) => e.name);
	} catch {
		throw new HttpError('Folder is not readable', 403);
	}
}

/**
 * Local (readable) path for relative segments, only in mount mode, and only if it exists and
 * stays inside the root after resolving links. null otherwise.
 */
export async function localPath(segments: string[]): Promise<string | null> {
	if (libraryMode() !== 'fs') return null;
	try {
		const realRoot = await realpath(path.resolve(cfg().library.mount));
		const real = await realpath(path.resolve(realRoot, ...segments));
		const rel = path.relative(realRoot, real);
		if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
		return real;
	} catch {
		return null;
	}
}

/** The folders that hold series: last used, QBIT_SAVE_PATH_TV, or one named like "TV Series". */
export async function tvBaseFolder(): Promise<string> {
	return defaultLocation('tv');
}

export { matchesTitle, normTitle };

export async function listFolders(segments: string[]): Promise<string[]> {
	const mode = libraryMode();
	if (!mode) throw new HttpError('Download-location browsing is not configured (LIBRARY_ROOT)', 503);
	const names = mode === 'fs' ? await listFs(segments) : await qbit.listDirectories(toQbitPath(segments));
	return names
		.filter((n) => !HIDDEN.test(n))
		.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
}

// ---------------------------------------------------------------------------
// Folder naming & matching existing title folders
// ---------------------------------------------------------------------------

/** Make a single, valid folder name on Windows and Linux. */
export function sanitizeSegment(name: string): string {
	let s = name
		.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/[. ]+$/, '')
		.slice(0, 150)
		.trim();
	if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = `${s}_`;
	return s;
}

/** "Title (Year) [tmdbid-123]" – the naming Jellyfin matches exactly. */
export function titleFolderName(title: string, year: number | null, tmdbId: number): string {
	return `${sanitizeSegment(title)}${year ? ` (${year})` : ''} [tmdbid-${tmdbId}]`;
}

const normTitle = (s: string) =>
	s
		.normalize('NFKD')
		.replace(/[\u0300-\u036f]/g, '')
		.toLowerCase()
		.replace(/\[[^\]]*\]|\{[^}]*\}/g, ' ')
		.replace(/\((19|20)\d{2}\)/g, ' ')
		.replace(/&/g, 'and')
		.replace(/[^a-z0-9]+/g, '');

const yearIn = (s: string) => Number(s.match(/\(((?:19|20)\d{2})\)/)?.[1]) || null;

interface TitleRef {
	title: string;
	year: number | null;
	id: number;
}

function matchesTitle(folder: string, t: TitleRef): boolean {
	const tagged = folder.match(/tmdbid[-=](\d+)/i);
	if (tagged) return Number(tagged[1]) === t.id;
	const n = normTitle(folder);
	if (!n || n !== normTitle(t.title)) return false;
	const y = yearIn(folder);
	return !y || !t.year || Math.abs(y - t.year) <= 1;
}

// ---------------------------------------------------------------------------
// Default location per media type
// ---------------------------------------------------------------------------

const GUESS: Record<MediaType, RegExp> = {
	tv: /^(tv|tv[ ._-]?(series|shows?)|series|shows|seriale)$/i,
	movie: /^(movies?|films?|filme)$/i
};

export function rememberLocation(type: MediaType, rel: string): void {
	kvSet(`library:last:${type}`, rel);
}

/** Last used → QBIT_SAVE_PATH_* (if inside the root) → a folder named like "TV Series" → root. */
async function defaultLocation(type: MediaType): Promise<string> {
	const last = kvGet<string>(`library:last:${type}`);
	if (last !== undefined) return last;
	const q = cfg().qbit;
	const configured = type === 'tv' ? q.savePathTv : q.savePathMovies;
	if (configured) {
		const rel = fromQbitPath(configured);
		if (rel !== null) return rel;
	}
	const guessKey = `library:guess:${type}`;
	const cachedGuess = kvGet<string>(guessKey);
	if (cachedGuess !== undefined) return cachedGuess;
	let guess = '';
	try {
		const top = await listFolders([]);
		const hit = top.find((n) => GUESS[type].test(n));
		if (hit) guess = hit;
		else {
			for (const dir of top.slice(0, 25)) {
				const sub = await listFolders([dir]).catch(() => [] as string[]);
				const h = sub.find((n) => GUESS[type].test(n));
				if (h) {
					guess = `${dir}/${h}`;
					break;
				}
			}
		}
	} catch {
		/* fall back to root */
	}
	kvSet(guessKey, guess, 3600_000);
	return guess;
}

// ---------------------------------------------------------------------------
// Public operations
// ---------------------------------------------------------------------------

export async function browse(opts: {
	path: string | null;
	type?: MediaType;
	tmdbId?: number;
}): Promise<BrowseResult> {
	let segments: string[];
	let folders: string[];
	if (opts.path === null && opts.type) {
		segments = splitRel(await defaultLocation(opts.type));
		try {
			folders = await listFolders(segments);
		} catch (e) {
			// remembered folder was deleted/renamed – start at the root instead
			if (!(e instanceof HttpError) || ![400, 403, 404].includes(e.status)) throw e;
			segments = [];
			folders = await listFolders([]);
		}
	} else {
		segments = splitRel(opts.path);
		folders = await listFolders(segments);
	}

	const join = (...s: string[]) => s.join('/');
	let match: FolderEntry | null = null;
	let here = false;
	let newFolder: string | null = null;
	if (opts.tmdbId && opts.type) {
		const d = await tmdb.details(opts.type, opts.tmdbId).catch(() => null);
		if (d) {
			const t = { title: d.title, year: d.year, id: d.id };
			const m = folders.find((f) => matchesTitle(f, t));
			match = m ? { name: m, path: join(...segments, m) } : null;
			here = segments.length > 0 && matchesTitle(segments[segments.length - 1], t);
			if (cfg().qbit.organize) newFolder = titleFolderName(d.title, d.year, d.id);
		}
	}

	return {
		path: join(...segments),
		display: toQbitPath(segments),
		crumbs: [
			{ name: toQbitPath([]), path: '' },
			...segments.map((s, i) => ({ name: s, path: join(...segments.slice(0, i + 1)) }))
		],
		folders: folders.map((f) => ({ name: f, path: join(...segments, f) })),
		match,
		here,
		newFolder
	};
}

/** Validate a location picked in the UI and turn it into a qBittorrent save path. */
export async function resolveLocation(loc: {
	path: string;
	subfolder: string | null;
}): Promise<{ savePath: string; rel: string }> {
	const segments = splitRel(loc.path);
	await listFolders(segments); // must exist and be inside the root
	let sub = '';
	if (loc.subfolder) {
		sub = sanitizeSegment(loc.subfolder);
		if (!sub) throw new HttpError('Invalid folder name', 400);
	}
	return { savePath: toQbitPath(sub ? [...segments, sub] : segments), rel: segments.join('/') };
}

import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { parseRelease } from '$lib/release';
import { db } from '$lib/server/core/db';
import { errMsg } from '$lib/server/core/http';
import * as tmdb from '$lib/server/services/tmdb';
import { fromQbitPath, libraryMode, listFolders, localPath, matchesTitle, normTitle, splitRel, tvBaseFolder } from '$lib/server/actions/library';

/**
 * Episodes of a series that are on disk – including anything downloaded before Jolly existed.
 *
 * Reads the library folder directly (no Jellyfin): finds the series' folders, then reads
 * "SxxEyy" from the video file names. Where it looks:
 *  1. folders Jolly itself saved this series to (download history),
 *  2. inside the TV folder(s): a folder for the series ("Family Guy (1999)", "[tmdbid-1434]")
 *     or release folders/files named after it ("Family.Guy.S05.1080p…").
 * A handful of directory listings per series, cached for 5 minutes. Only works when the library
 * is mounted (LIBRARY_MOUNT); returns null otherwise.
 */

const VIDEO = /\.(mkv|mp4|m4v|avi|ts|m2ts|wmv|mov|webm)$/i;
const SAMPLE = /(^|[ ._-])sample([ ._-]|$)/i;
const MAX_DEPTH = 4;
const MAX_ENTRIES = 5000;
const TTL = 5 * 60_000;

type Episodes = Map<number, Set<number>>;
const cache = new Map<number, { at: number; value: Episodes | null }>();
const inflight = new Map<number, Promise<Episodes | null>>();

export interface SeriesRef {
	id: number;
	title: string;
	year: number | null;
	imdb: string | null;
	/** seasons TMDB lists – used for single-season anime numbering ("- 05") */
	seasonCount: number;
}

/** Release folder/file named after the series, e.g. "Family.Guy.S24.1080p…" or "The Office (2005) S01". */
function releaseOf(name: string, title: string): boolean {
	const n = normTitle(name);
	const t = normTitle(title);
	if (!t || !n.startsWith(t)) return false;
	const rest = n.slice(t.length);
	// what follows the title must look like a season/episode/year, so "You" doesn't match "Young Sheldon"
	return rest === '' || /^(s\d|season|\d{4}|complete|e\d|\d{1,4}$|part|thefinal|final|\d+(st|nd|rd|th)season)/.test(rest);
}

/** Folders next to the TV folder that also hold series, e.g. "Anime" beside "TV Series". */
const SERIES_DIR = /^(tv|tv[ ._-]?(series|shows?)|series|shows|seriale|anime|animes|animation|cartoons?|desene)$/i;

/** Season written on a release folder ("Dragon Ball Super S01 720p…"), for files without one. */
const releaseSeason = (name: string) => {
	const r = parseRelease(name);
	return r.season !== null && r.seasonEnd === null ? r.season : null;
};

type Found = { name: string; seasonHint: number | null };

/** "Season 02", "Season 2", "S02" → 2 */
const seasonFolder = (name: string) => {
	const m = name.match(/^(?:season|staffel|saison|sezonul)[ ._-]*(\d{1,2})$/i) ?? name.match(/^s(\d{1,2})$/i);
	return m ? Number(m[1]) : null;
};

async function walk(
	dir: string,
	depth: number,
	out: Found[],
	budget: { left: number },
	seasonHint: number | null = null
): Promise<void> {
	if (depth > MAX_DEPTH || budget.left <= 0) return;
	let entries;
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch {
		return;
	}
	for (const e of entries) {
		if (--budget.left <= 0) return;
		if (e.isDirectory())
			await walk(path.join(dir, e.name), depth + 1, out, budget, seasonFolder(e.name) ?? releaseSeason(e.name) ?? seasonHint);
		else if (VIDEO.test(e.name) && !SAMPLE.test(e.name)) out.push({ name: e.name, seasonHint });
	}
}

async function scan(s: SeriesRef): Promise<Episodes | null> {
	if (libraryMode() !== 'fs') return null;
	// Folders are often named by another title (romaji for anime: "Shingeki no Kyojin").
	const titles = [s.title, ...(await tmdb.altTitles('tv', s.id).catch(() => [] as string[]))];
	const isSeries = (name: string) => titles.some((title) => matchesTitle(name, { title, year: s.year, id: s.id }));
	const isRelease = (name: string) => titles.some((title) => releaseOf(name, title));
	const targets = new Set<string>(); // relative paths (folders) to read recursively
	const looseFiles: Found[] = []; // video files lying directly in a TV folder

	// 1) Folders Jolly saved this series to
	const saved = db()
		.prepare('SELECT DISTINCT save_path FROM downloads WHERE (tmdb_id = ? OR (imdb IS NOT NULL AND imdb = ?)) AND save_path IS NOT NULL')
		.all(s.id, s.imdb ?? '') as { save_path: string }[];
	const bases = new Set<string>();
	for (const { save_path } of saved) {
		const rel = fromQbitPath(save_path);
		if (rel === null) continue;
		const segs = splitRel(rel);
		// A folder named after the series is scanned whole; otherwise it's a shared folder
		// ("TV Series") – look for the series inside it instead of reading everything.
		if (segs.length && isSeries(segs[segs.length - 1])) targets.add(segs.join('/'));
		else bases.add(segs.join('/'));
	}
	// 2) The TV folder, and its sibling series folders ("Anime" next to "TV Series")
	const tvBase = splitRel(await tvBaseFolder());
	bases.add(tvBase.join('/'));
	if (tvBase.length) {
		const parent = tvBase.slice(0, -1);
		for (const sib of await listFolders(parent).catch(() => [] as string[]))
			if (SERIES_DIR.test(sib)) bases.add([...parent, sib].join('/'));
	}
	for (const t of targets) {
		const segs = splitRel(t);
		if (segs.length > 1) bases.add(segs.slice(0, -1).join('/'));
	}

	for (const base of bases) {
		const segs = splitRel(base);
		const dir = await localPath(segs);
		if (!dir) continue;
		let entries;
		try {
			entries = await readdir(dir, { withFileTypes: true });
		} catch {
			continue;
		}
		for (const e of entries) {
			if (e.isDirectory()) {
				if (isSeries(e.name) || isRelease(e.name)) targets.add([...segs, e.name].join('/'));
			} else if (VIDEO.test(e.name) && isRelease(e.name)) looseFiles.push({ name: e.name, seasonHint: null });
		}
	}
	// Nested matches (a release folder inside the series folder) would be read twice – skip them.
	const list = [...targets].sort();
	const roots = list.filter((t) => !list.some((o) => o !== t && t.startsWith(`${o}/`)));
	const files = [...looseFiles];
	const budget = { left: MAX_ENTRIES };
	for (const t of roots) {
		const segs = splitRel(t);
		const dir = await localPath(segs);
		// the matched folder itself may carry the season ("Dragon Ball Super S01 720p…")
		if (dir) await walk(dir, 0, files, budget, releaseSeason(segs[segs.length - 1] ?? ''));
	}

	const single = s.seasonCount === 1 ? 1 : null;
	const eps: Episodes = new Map();
	for (const f of files) {
		const r = parseRelease(f.name.replace(VIDEO, ''));
		// "Episode 05.mkv" / "05 - Title.mkv" inside a "Season 02" folder
		const episode = r.episode ?? (f.seasonHint !== null ? Number(f.name.match(/(?:^|\D)(?:e|ep|episode)?[ ._-]*(\d{1,3})(?:\D|$)/i)?.[1]) || null : null);
		if (episode === null) continue;
		const season = r.season ?? f.seasonHint ?? single;
		if (season === null || season < 1) continue;
		let set = eps.get(season);
		if (!set) eps.set(season, (set = new Set()));
		const end = r.episode !== null ? Math.min(r.episodeEnd ?? episode, episode + 50) : episode;
		for (let n = episode; n <= end; n++) set.add(n);
	}
	return eps;
}

export async function diskEpisodes(s: SeriesRef): Promise<Episodes | null> {
	const hit = cache.get(s.id);
	if (hit && Date.now() - hit.at < TTL) return hit.value;
	let p = inflight.get(s.id);
	if (!p) {
		p = scan(s)
			.catch((e) => {
				console.warn(`[disk] scanning for ${s.title} failed: ${errMsg(e)}`);
				return hit?.value ?? null;
			})
			.finally(() => inflight.delete(s.id));
		inflight.set(s.id, p);
	}
	const value = await p;
	cache.set(s.id, { at: Date.now(), value });
	return value;
}

interface MovieRef {
	id: number;
	title: string;
	year: number | null;
}

interface MovieFile {
	name: string;
	folders: string[];
}

let movieFilesCache: { at: number; files: MovieFile[] } | null = null;
let movieFilesLoading: Promise<MovieFile[] | null> | null = null;

async function movieFiles(): Promise<MovieFile[] | null> {
	if (libraryMode() !== 'fs') return null;
	if (movieFilesCache && Date.now() - movieFilesCache.at < TTL) return movieFilesCache.files;
	movieFilesLoading ??= (async () => {
		const root = await localPath([]);
		if (!root) return null;
		const files: MovieFile[] = [];
		const budget = { left: MAX_ENTRIES };
		const walkFiles = async (dir: string, depth: number, folders: string[]) => {
			if (depth > MAX_DEPTH || budget.left <= 0) return;
			let entries;
			try {
				entries = await readdir(dir, { withFileTypes: true });
			} catch {
				return;
			}
			for (const entry of entries) {
				if (--budget.left <= 0 || entry.name.startsWith('.') || entry.name.startsWith('$')) continue;
				if (entry.isDirectory()) {
					await walkFiles(path.join(dir, entry.name), depth + 1, [...folders, entry.name]);
				} else if (VIDEO.test(entry.name) && !SAMPLE.test(entry.name)) {
					files.push({ name: entry.name, folders });
				}
			}
		};
		await walkFiles(root, 0, []);
		return files;
	})().finally(() => {
		movieFilesLoading = null;
	});
	const files = await movieFilesLoading;
	if (files) movieFilesCache = { at: Date.now(), files };
	return files;
}

function movieNameMatches(name: string, movie: MovieRef): boolean {
	if (matchesTitle(name, movie)) return true;
	const normalized = normTitle(name.replace(VIDEO, ''));
	const title = normTitle(movie.title);
	if (!title || !normalized.startsWith(title)) return false;
	const suffix = normalized.slice(title.length);
	if (!suffix) return true;
	if (/^(?:19|20)\d{2}/.test(suffix))
		return !movie.year || suffix.startsWith(String(movie.year));
	return /^(?:2160p|1080p|720p|480p|bluray|webdl|web|hdtv|brrip|dvdrip|remux|uhd|4k)/.test(suffix);
}

/** Match movies in the mounted media folder without requiring Jellyfin. */
export async function moviesOnDisk(items: MovieRef[]): Promise<Set<number>> {
	if (!items.length) return new Set();
	const files = await movieFiles();
	if (!files?.length) return new Set();
	const found = new Set<number>();
	for (const movie of items) {
		if (
			files.some(
				(file) =>
					file.folders.some((folder) => movieNameMatches(folder, movie)) ||
					movieNameMatches(file.name, movie)
			)
		)
			found.add(movie.id);
	}
	return found;
}

/** Forget cached results, e.g. after files were deleted. */
export function forgetDisk(tmdbId?: number): void {
	if (tmdbId === undefined) {
		cache.clear();
		movieFilesCache = null;
	} else cache.delete(tmdbId);
}

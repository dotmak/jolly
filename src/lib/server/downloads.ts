import { guessMediaType } from '$lib/release';
import type { AddResult, MediaType } from '$lib/types';
import { infoHash } from './bencode';
import { cfg } from './config';
import { db } from './db';
import { fetchTorrentFile, getStoredTorrent } from './filelist';
import { HttpError } from './http';
import { libraryMode, rememberLocation, resolveLocation, titleFolderName } from './library';
import * as qbit from './qbit';
import * as tmdb from './tmdb';

/** Join paths as qBittorrent sees them – which may be a Windows machine. */
function joinPath(basePath: string, folder: string): string {
	const windows = basePath.includes('\\') || /^[A-Za-z]:/.test(basePath);
	const sep = windows ? '\\' : '/';
	return basePath.replace(/[\\/]+$/, '') + sep + folder;
}

export async function sendToQbit(input: {
	torrentId: number;
	mediaType?: MediaType;
	tmdbId?: number;
	/** location picked in the UI (relative to LIBRARY_ROOT) */
	location?: { path: string; subfolder: string | null };
}): Promise<AddResult> {
	const t = getStoredTorrent(input.torrentId);
	if (!t) throw new HttpError('Unknown torrent – search FileList again and retry', 404);

	const q = cfg().qbit;
	const type = input.mediaType ?? guessMediaType(t);
	const basePath = type === 'tv' ? q.savePathTv : q.savePathMovies;
	const category = type === 'tv' ? q.categoryTv : q.categoryMovies;

	let savePath: string | undefined = basePath || undefined;
	let pickedRel: string | null = null;
	if (input.location && libraryMode()) {
		const loc = await resolveLocation(input.location);
		savePath = loc.savePath;
		pickedRel = loc.rel;
	} else if (basePath && q.organize && input.tmdbId) {
		try {
			const d = await tmdb.details(type, input.tmdbId);
			savePath = joinPath(basePath, titleFolderName(d.title, d.year, d.id));
		} catch {
			/* fall back to the base folder */
		}
	}

	const file = await fetchTorrentFile(t);
	const hash = infoHash(file);

	const record = () =>
		db()
			.prepare(
				`INSERT OR REPLACE INTO downloads (torrent_id, hash, name, imdb, tmdb_id, media_type, save_path, added_at, notified)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
			)
			.run(t.id, hash, t.name, t.imdb, input.tmdbId ?? null, type, savePath ?? null, Date.now());

	if (hash && (await qbit.torrents({ hashes: [hash] })).length) {
		record();
		throw new HttpError('This torrent is already in qBittorrent', 409);
	}

	await qbit.ensureCategory(category, basePath);
	await qbit.addTorrent({
		file,
		filename: `${t.id}.torrent`,
		savePath,
		downloadPath: q.incompletePath || undefined,
		category,
		tags: q.tag ? [q.tag] : [],
		paused: q.startPaused
	});
	record();
	if (pickedRel !== null) rememberLocation(type, pickedRel);
	return { hash, savePath: savePath ?? null, name: t.name };
}

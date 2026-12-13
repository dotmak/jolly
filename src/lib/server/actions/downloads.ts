import { guessMediaType } from '$lib/release';
import type { AddResult, MediaType } from '$lib/types';
import { infoHash } from '$lib/server/services/bencode';
import { cfg } from '$lib/server/core/config';
import { db } from '$lib/server/core/db';
import { fetchTorrentFile, getStoredTorrent } from '$lib/server/services/filelist';
import { HttpError } from '$lib/server/core/http';
import { libraryMode, rememberLocation, resolveLocation, titleFolderName } from '$lib/server/actions/library';
import * as qbit from '$lib/server/services/qbit';
import * as tmdb from '$lib/server/services/tmdb';
import { forgetDisk } from '$lib/server/actions/disk';

/**
 * Downloads: everything Jolly does with torrents in qBittorrent.
 *  - sendToQbit      add a FileList / nyaa.si torrent (records it in the download history)
 *  - pauseTorrents / resumeTorrents
 *  - removeTorrents  remove from qBittorrent, optionally deleting the files
 *  - moveTorrents    move torrents and their files to another library folder
 */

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

	const existing = hash ? await qbit.torrents({ hashes: [hash] }) : [];
	if (existing.length) {
		// Record where it really is, not where it would have gone now.
		savePath = existing[0].savePath || savePath;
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

/**
 * Move torrents to a folder picked in the UI (relative to LIBRARY_ROOT). qBittorrent moves the
 * files itself; the download history follows so 'what you have' and Following keep finding them.
 */
export async function moveTorrents(hashes: string[], location: { path: string; subfolder: string | null }): Promise<string> {
	if (!libraryMode()) throw new HttpError('Moving needs the folder picker (set LIBRARY_ROOT in .env)', 400);
	const { savePath } = await resolveLocation(location);
	await qbit.setLocation(hashes, savePath);
	const update = db().prepare('UPDATE downloads SET save_path = ? WHERE lower(hash) = lower(?)');
	for (const h of hashes) update.run(savePath, h);
	forgetDisk();
	return savePath;
}

export const pauseTorrents = (hashes: string[]) => qbit.control('pause', hashes);
export const resumeTorrents = (hashes: string[]) => qbit.control('resume', hashes);

/**
 * Remove torrents from qBittorrent. With `deleteFiles` the files go too: the title page then
 * stops showing them as downloaded, but the history row stays so Following won't download the
 * same episodes again.
 */
export async function removeTorrents(hashes: string[], deleteFiles: boolean): Promise<void> {
	await qbit.remove(hashes, deleteFiles);
	if (!deleteFiles) return;
	const mark = db().prepare('UPDATE downloads SET files_deleted_at = ? WHERE lower(hash) = ?');
	for (const h of hashes) mark.run(Date.now(), h.toLowerCase());
	forgetDisk(); // re-read the library folder next time
}

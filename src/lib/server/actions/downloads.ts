import { guessMediaType } from '$lib/release';
import type { AddResult, MediaType } from '$lib/types';
import { infoHash } from '$lib/server/services/bencode';
import { cfg } from '$lib/server/core/config';
import { db } from '$lib/server/core/db';
import { fetchTorrentFile, getStoredTorrent, resolveMagnet } from '$lib/server/services/ext';
import { HttpError } from '$lib/server/core/http';
import { libraryMode, rememberLocation, resolveLocation, titleFolderName } from '$lib/server/actions/library';
import * as qbit from '$lib/server/services/qbit';
import * as tmdb from '$lib/server/services/tmdb';
import { forgetDisk } from '$lib/server/actions/disk';

/**
 * Downloads: everything Jolly does with torrents in qBittorrent.
 *  - sendToQbit      add a EXT.to / nyaa.si torrent (records it in the download history)
 *  - pauseTorrents / resumeTorrents
 *  - removeTorrents  remove from qBittorrent, optionally deleting the files
 */

/** Join paths as qBittorrent sees them – which may be a Windows machine. */
function joinPath(basePath: string, folder: string): string {
	const windows = basePath.includes('\\') || /^[A-Za-z]:/.test(basePath);
	const sep = windows ? '\\' : '/';
	return basePath.replace(/[\\/]+$/, '') + sep + folder;
}

function magnetHash(uri: string): string | null {
	const raw = uri.match(/[?&]xt=urn:btih:([^&]+)/i)?.[1];
	if (!raw) return null;
	if (/^[a-f0-9]{40}$/i.test(raw)) return raw.toLowerCase();
	if (!/^[a-z2-7]{32}$/i.test(raw)) return null;
	const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
	let bits = '';
	for (const c of raw.toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
	let hex = '';
	for (let i = 0; i + 8 <= bits.length; i += 8) hex += Number.parseInt(bits.slice(i, i + 8), 2).toString(16).padStart(2, '0');
	return hex.length === 40 ? hex : null;
}

export async function sendToQbit(input: {
	torrentId: number;
	mediaType?: MediaType;
	tmdbId?: number;
	/** location picked in the UI (relative to LIBRARY_ROOT) */
	location?: { path: string; subfolder: string | null };
}): Promise<AddResult> {
	const t = getStoredTorrent(input.torrentId);
	if (!t) throw new HttpError('Unknown torrent – search EXT.to again and retry', 404);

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

	const magnet = t.source === 'ext' ? await resolveMagnet(t) : null;
	const file = magnet ? null : await fetchTorrentFile(t);
	const hash = magnet
		? magnetHash(magnet)
		: infoHash(file!);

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
		...(magnet ? { urls: magnet } : { file: file! }),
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

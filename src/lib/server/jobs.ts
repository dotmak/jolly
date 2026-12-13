import { cfg, configured } from '$lib/server/core/config';
import { cleanup, db } from '$lib/server/core/db';
import { latest, rateStatus } from '$lib/server/services/filelist';
import * as catalog from '$lib/server/actions/catalog';
import * as follows from '$lib/server/actions/follows';
import { errMsg } from '$lib/server/core/http';
import * as imdb from '$lib/server/services/imdb';
import * as jellyfin from '$lib/server/services/jellyfin';
import * as qbit from '$lib/server/services/qbit';

let started = false;

export function startJobs(): void {
	if (started) return;
	started = true;
	const c = cfg();
	const on = configured();

	setInterval(() => {
		try {
			cleanup();
		} catch (e) {
			console.warn(`[jobs] cleanup failed: ${errMsg(e)}`);
		}
	}, 30 * 60_000).unref();

	// IMDb ratings: IMDb's free daily dataset, re-downloaded when ours is a day old.
	const ratings = () =>
		imdb
			.refreshRatings()
			.then((n) => n && console.log(`[jobs] IMDb ratings updated (${n.toLocaleString('en')} titles)`))
			.catch((e) => console.warn(`[jobs] IMDb ratings: ${errMsg(e)}`));
	setTimeout(ratings, 20_000).unref();
	setInterval(ratings, 3 * 3600_000).unref();

	// Poll "latest torrents" so availability badges work without spending search calls.
	if (on.filelist && c.filelist.pollMinutes > 0) {
		const pollMs = c.filelist.pollMinutes * 60_000;
		const poll = async () => {
			for (const kind of ['tv', 'movie'] as const) {
				const st = rateStatus();
				if (st.blockedUntil || st.remaining <= st.reserve) break;
				await latest(kind, { maxAgeMs: pollMs - 60_000 }).catch((e) =>
					console.warn(`[jobs] FileList latest (${kind}) failed: ${errMsg(e)}`)
				);
			}
			// Match newly seen FileList titles to TMDB for "All" (TMDB only, no FileList calls).
			if (on.tmdb) await catalog.grow(200).catch((e) => console.warn(`[jobs] catalog: ${errMsg(e)}`));
		};
		setTimeout(poll, 15_000).unref();
		setInterval(poll, pollMs).unref();
	}

	// Followed series: send newly aired episodes to qBittorrent. Uses the torrents the poll above
	// already fetched; a targeted search per series only when an aired episode is still missing.
	if (on.filelist && on.qbit && on.tmdb) {
		const run = () =>
			follows
				.checkAll({ allowSearch: true })
				.then((n) => n && console.log(`[jobs] auto-download sent ${n} episode(s)`))
				.catch((e) => console.warn(`[jobs] follow check failed: ${errMsg(e)}`));
		setTimeout(run, 60_000).unref();
		setInterval(run, 15 * 60_000).unref();
	}

	// Tell Jellyfin to rescan once something we sent finishes downloading.
	if (on.jellyfin && on.qbit && c.jellyfin.refreshOnComplete) {
		setInterval(() => {
			notifyCompleted().catch((e) => console.warn(`[jobs] completion check failed: ${errMsg(e)}`));
		}, 2 * 60_000).unref();
	}
}

async function notifyCompleted(): Promise<void> {
	const pending = db()
		.prepare('SELECT hash FROM downloads WHERE notified = 0 AND hash IS NOT NULL')
		.all() as { hash: string }[];
	if (!pending.length) return;
	const list = await qbit.torrents({ hashes: pending.map((p) => p.hash) });
	const present = new Set(list.map((t) => t.hash.toLowerCase()));
	const done = list.filter((t) => t.progress >= 1).map((t) => t.hash.toLowerCase());
	const gone = pending.map((p) => p.hash.toLowerCase()).filter((h) => !present.has(h));

	const mark = db().prepare('UPDATE downloads SET notified = 1 WHERE lower(hash) = ?');
	for (const h of gone) mark.run(h);
	if (!done.length) return;
	await jellyfin.refreshLibrary();
	for (const h of done) mark.run(h);
	console.log(`[jobs] ${done.length} download(s) finished – Jellyfin library refresh requested`);
}

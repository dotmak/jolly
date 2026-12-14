import { cfg, configured } from '$lib/server/core/config';
import { cleanup, db } from '$lib/server/core/db';
import * as catalog from '$lib/server/actions/catalog';
import * as follows from '$lib/server/actions/follows';
import { errMsg } from '$lib/server/core/http';
import * as jellyfin from '$lib/server/services/jellyfin';
import * as qbit from '$lib/server/services/qbit';
import { startRatingsJob } from '$lib/server/services/imdb';

let started = false;

export function startJobs(): void {
	if (started) return;
	started = true;
	const c = cfg();
	const on = configured();

	// IMDb ratings for movies: official dataset, refreshed daily.
	startRatingsJob();

	setInterval(() => {
		try {
			cleanup();
		} catch (e) {
			console.warn(`[jobs] cleanup failed: ${errMsg(e)}`);
		}
	}, 30 * 60_000).unref();

	if (on.ext && on.tmdb) {
		const growCatalog = () => catalog.grow(200).catch((e) => console.warn(`[jobs] catalog: ${errMsg(e)}`));
		setTimeout(growCatalog, 15_000).unref();
		setInterval(growCatalog, 30 * 60_000).unref();
	}

	// Followed series: search EXT.to only when an aired episode is still missing.
	if (on.ext && on.qbit && on.tmdb) {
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

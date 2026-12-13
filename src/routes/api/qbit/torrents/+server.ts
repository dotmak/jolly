import { cfg } from '$lib/server/core/config';
import { db } from '$lib/server/core/db';
import { route } from '$lib/server/core/http';
import * as qbit from '$lib/server/services/qbit';

export const GET = route(async ({ url }) => {
	const hashes = (url.searchParams.get('hashes') ?? '')
		.split(',')
		.filter((h) => /^([a-f0-9]{40}|[a-f0-9]{64})$/i.test(h));
	const all = url.searchParams.get('scope') === 'all';
	if (url.searchParams.has('hashes') && !hashes.length) return { torrents: [] };
	const torrents = await qbit.torrents(
		hashes.length ? { hashes } : { tag: all ? undefined : cfg().qbit.tag || undefined }
	);
	// Attach the title each torrent was sent for, from the download history.
	const find = db().prepare('SELECT tmdb_id, media_type FROM downloads WHERE lower(hash) = lower(?) ORDER BY added_at DESC LIMIT 1');
	for (const t of torrents) {
		const r = find.get(t.hash) as { tmdb_id: number | null; media_type: string | null } | undefined;
		t.tmdbId = r?.tmdb_id ?? null;
		t.mediaType = r?.media_type === 'tv' || r?.media_type === 'movie' ? r.media_type : null;
	}
	return { torrents };
});

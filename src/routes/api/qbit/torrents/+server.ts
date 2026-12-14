import { cfg } from '$lib/server/core/config';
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
	return { torrents };
});

import { SvelteMap } from 'svelte/reactivity';
import { api } from '$lib/api';
import type { FollowInfo, FollowRequest, Resolution } from '$lib/types';

/** Followed series by TMDB id. */
export const follows = new SvelteMap<number, FollowInfo>();
export const followsState = $state({ loaded: false, checking: false });

export async function loadFollows(): Promise<void> {
	const r = await api<{ follows: FollowInfo[] }>('/api/follows');
	follows.clear();
	for (const f of r.follows) follows.set(f.tmdbId, f);
	followsState.loaded = true;
}

export async function follow(req: FollowRequest): Promise<FollowInfo> {
	const f = await api<FollowInfo>('/api/follows', { json: req });
	follows.set(f.tmdbId, f);
	return f;
}

export async function patchFollow(tmdbId: number, patch: { resolution?: Resolution; paused?: boolean }) {
	const f = await api<FollowInfo>(`/api/follows/${tmdbId}`, { method: 'PATCH', json: patch });
	follows.set(f.tmdbId, f);
	return f;
}

export async function unfollow(tmdbId: number): Promise<void> {
	await api(`/api/follows/${tmdbId}`, { method: 'DELETE' });
	follows.delete(tmdbId);
}

/** Look for new episodes of every followed series now. Returns how many were sent. */
export async function checkNow(): Promise<number> {
	followsState.checking = true;
	try {
		const r = await api<{ sent: number; follows: FollowInfo[] }>('/api/follows/check', { method: 'POST' });
		follows.clear();
		for (const f of r.follows) follows.set(f.tmdbId, f);
		return r.sent;
	} finally {
		followsState.checking = false;
	}
}

import type {
	Genre,
	MediaItem,
	MediaType,
	Paged,
	Provider,
	SortKey,
	TitleDetails
} from '$lib/types';
import { cfg } from './config';
import { cached } from './db';
import { HttpError, errMsg, mapLimit, normImdb, sleep } from './http';

const HOUR = 3600_000;
const DAY = 24 * HOUR;

type Params = Record<string, string | number | undefined>;

// TMDB responses are large and loosely typed; we only map the fields we use.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Raw = any;

async function get<T = Raw>(path: string, params: Params = {}, ttl = 6 * HOUR): Promise<T> {
	const { apiKey, language, baseUrl } = cfg().tmdb;
	if (!apiKey) throw new HttpError('TMDB_API_KEY is not configured', 503);

	const url = new URL(baseUrl + path);
	url.searchParams.set('language', language);
	for (const [k, v] of Object.entries(params)) {
		if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
	}
	const key = `tmdb:${url.pathname}${url.search}`;

	return cached(key, ttl, async () => {
		// v4 "API Read Access Token" is a JWT; v3 "API Key" is a short hex string.
		const bearer = apiKey.startsWith('eyJ');
		if (!bearer) url.searchParams.set('api_key', apiKey);
		for (let attempt = 0; ; attempt++) {
			let res: Response;
			try {
				res = await fetch(url, {
					headers: {
						Accept: 'application/json',
						...(bearer ? { Authorization: `Bearer ${apiKey}` } : {})
					},
					signal: AbortSignal.timeout(15_000)
				});
			} catch (e) {
				throw new HttpError(`Could not reach TMDB: ${errMsg(e)}`, 502);
			}
			if (res.status === 429 && attempt < 3) {
				await sleep(1000 * (attempt + 1));
				continue;
			}
			if (!res.ok) {
				let msg = `TMDB request failed (${res.status})`;
				try {
					const j = await res.json();
					if (j?.status_message) msg = `TMDB: ${j.status_message}`;
				} catch {
					/* ignore */
				}
				throw new HttpError(msg, res.status === 404 ? 404 : 502);
			}
			return (await res.json()) as T;
		}
	});
}

const img = (path: string | null | undefined, size: string) =>
	path ? `${cfg().tmdb.imageBaseUrl}/${size}${path}` : null;

const yearOf = (d?: string | null) => {
	const y = Number.parseInt(d?.slice(0, 4) ?? '', 10);
	return Number.isFinite(y) ? y : null;
};

const isoDate = (offsetDays: number) =>
	new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

function mapItem(r: Raw, forcedType?: MediaType): MediaItem | null {
	const type: MediaType | undefined = forcedType ?? r?.media_type;
	if (type !== 'movie' && type !== 'tv') return null;
	return {
		id: r.id,
		type,
		title: (type === 'movie' ? (r.title ?? r.original_title) : (r.name ?? r.original_name)) ?? '',
		year: yearOf(type === 'movie' ? r.release_date : r.first_air_date),
		overview: r.overview ?? '',
		poster: img(r.poster_path, 'w342'),
		backdrop: img(r.backdrop_path, 'w1280'),
		rating: Math.round((r.vote_average ?? 0) * 10) / 10,
		votes: r.vote_count ?? 0,
		imdb: null
	};
}

export async function imdbId(type: MediaType, id: number): Promise<string | null> {
	const ext = await get<{ imdb_id?: string | null }>(`/${type}/${id}/external_ids`, {}, 7 * DAY);
	return normImdb(ext.imdb_id);
}

async function attachImdb(items: MediaItem[]): Promise<void> {
	await mapLimit(items, 8, async (it) => {
		it.imdb = await imdbId(it.type, it.id).catch(() => null);
	});
}

function dedupe(items: MediaItem[]): MediaItem[] {
	const seen = new Set<string>();
	return items.filter((i) => {
		const k = `${i.type}:${i.id}`;
		if (seen.has(k)) return false;
		seen.add(k);
		return true;
	});
}

const normName = (s: string) =>
	s
		.toLowerCase()
		.replace(/\+/g, 'plus')
		.replace(/[^a-z0-9]/g, '');

export async function providers(): Promise<{ providers: Provider[]; defaults: number[] }> {
	const { region, defaultProviders } = cfg().tmdb;
	const lists = await Promise.all(
		(['tv', 'movie'] as const).map((t) =>
			get<{ results?: Raw[] }>(`/watch/providers/${t}`, { watch_region: region }, DAY)
		)
	);
	const merged = new Map<number, { p: Provider; priority: number }>();
	for (const list of lists) {
		for (const r of list.results ?? []) {
			const priority = r.display_priorities?.[region] ?? r.display_priority ?? 999;
			const prev = merged.get(r.provider_id);
			if (!prev || priority < prev.priority) {
				merged.set(r.provider_id, {
					p: { id: r.provider_id, name: r.provider_name, logo: img(r.logo_path, 'w92') },
					priority
				});
			}
		}
	}
	const sorted = [...merged.values()].sort((a, b) => a.priority - b.priority).map((x) => x.p);
	const wanted = new Set(defaultProviders.map(normName));
	const defaults = sorted.filter((p) => wanted.has(normName(p.name))).map((p) => p.id);
	return { providers: sorted, defaults };
}

export async function genres(type: MediaType): Promise<Genre[]> {
	const r = await get<{ genres?: Genre[] }>(`/genre/${type}/list`, {}, 30 * DAY);
	return r.genres ?? [];
}

export async function discover(opts: {
	type: MediaType;
	sort: SortKey;
	providers: number[];
	page: number;
	genre?: number;
}): Promise<Paged<MediaItem>> {
	const { type, sort, page } = opts;
	const region = cfg().tmdb.region;
	let data: Raw;

	if (sort === 'trending') {
		data = await get(`/trending/${type}/week`, { page }, 3 * HOUR);
	} else {
		const p: Params = {
			page,
			sort_by: 'popularity.desc',
			include_adult: 'false',
			watch_region: region,
			with_genres: opts.genre
		};
		if (opts.providers.length) {
			p.with_watch_providers = opts.providers.join('|');
			p.with_watch_monetization_types = 'flatrate';
		}
		// News and talk shows are noise for a download list ("All" keeps everything).
		if (type === 'tv' && sort !== 'all') p.without_genres = '10763,10767';

		const today = isoDate(0);
		if (sort === 'all') {
			// The whole catalogue of the selected platforms, A–Z, no other criteria.
			p.sort_by = type === 'tv' ? 'name.asc' : 'title.asc';
		} else if (sort === 'top') {
			p.sort_by = 'vote_average.desc';
			p['vote_count.gte'] = type === 'movie' ? 500 : 200;
		} else if (sort === 'new') {
			if (type === 'movie') {
				p['primary_release_date.gte'] = isoDate(-150);
				p['primary_release_date.lte'] = today;
			} else {
				p['first_air_date.gte'] = isoDate(-180);
				p['first_air_date.lte'] = today;
			}
		} else if (sort === 'airing' && type === 'tv') {
			p['air_date.gte'] = isoDate(-10);
			p['air_date.lte'] = isoDate(1);
		}
		data = await get(`/discover/${type}`, p, 3 * HOUR);
	}

	const items = dedupe(
		(data.results ?? []).map((r: Raw) => mapItem(r, type)).filter(Boolean) as MediaItem[]
	);
	await attachImdb(items);
	return {
		page: data.page ?? page,
		totalPages: Math.min(data.total_pages ?? 1, 500),
		totalResults: data.total_results ?? undefined,
		results: items
	};
}

export async function search(query: string, page = 1): Promise<Paged<MediaItem>> {
	const data = await get('/search/multi', { query, page, include_adult: 'false' }, HOUR);
	const items = dedupe(
		(data.results ?? []).map((r: Raw) => mapItem(r)).filter(Boolean) as MediaItem[]
	);
	await attachImdb(items);
	return { page: data.page ?? page, totalPages: data.total_pages ?? 1, results: items };
}

export async function details(type: MediaType, id: number): Promise<TitleDetails> {
	const region = cfg().tmdb.region;
	const r = await get(`/${type}/${id}`, { append_to_response: 'external_ids,watch/providers' });
	const base = mapItem(r, type)!;
	const wp = r['watch/providers']?.results?.[region];
	const ep = (e: Raw) =>
		e
			? {
					season: e.season_number,
					episode: e.episode_number,
					name: e.name ?? '',
					airDate: e.air_date ?? null
				}
			: null;

	return {
		...base,
		imdb: normImdb(r.external_ids?.imdb_id ?? r.imdb_id),
		backdrop: img(r.backdrop_path, 'w1280'),
		tagline: r.tagline ?? '',
		genres: (r.genres ?? []).map((g: Raw) => g.name),
		runtime: type === 'movie' ? (r.runtime ?? null) : (r.episode_run_time?.[0] ?? null),
		status: r.status ?? '',
		seasons:
			type === 'tv'
				? (r.seasons ?? [])
						.filter((s: Raw) => s.season_number > 0)
						.map((s: Raw) => ({
							number: s.season_number,
							name: s.name,
							episodes: s.episode_count ?? 0,
							airDate: s.air_date ?? null
						}))
				: [],
		providers: (wp?.flatrate ?? []).map((p: Raw) => ({
			id: p.provider_id,
			name: p.provider_name,
			logo: img(p.logo_path, 'w92')
		})),
		networks: type === 'tv' ? (r.networks ?? []).map((n: Raw) => n.name) : [],
		lastEpisode: type === 'tv' ? ep(r.last_episode_to_air) : null,
		nextEpisode: type === 'tv' ? ep(r.next_episode_to_air) : null
	};
}

/** Map an IMDb id (as found on FileList torrents) back to a TMDB title. */
export async function findByImdb(imdb: string): Promise<MediaItem | null> {
	const r = await get(`/find/${imdb}`, { external_source: 'imdb_id' }, 30 * DAY);
	const movie = r.movie_results?.[0];
	if (movie) return { ...mapItem(movie, 'movie')!, imdb };
	const tv = r.tv_results?.[0];
	if (tv) return { ...mapItem(tv, 'tv')!, imdb };
	const episode = r.tv_episode_results?.[0];
	if (episode?.show_id) {
		const d = await details('tv', episode.show_id);
		return {
			id: d.id,
			type: 'tv',
			title: d.title,
			year: d.year,
			overview: d.overview,
			poster: d.poster,
			backdrop: d.backdrop,
			rating: d.rating,
			votes: d.votes,
			imdb: d.imdb
		};
	}
	return null;
}

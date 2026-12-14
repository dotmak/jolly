import type {
	DiscoverType,
	Genre,
	MediaItem,
	MediaType,
	Paged,
	Provider,
	SortKey,
	TitleDetails
} from '$lib/types';
import { cfg } from '$lib/server/core/config';
import { cached } from '$lib/server/core/db';
import { HttpError, errMsg, mapLimit, normImdb, sleep } from '$lib/server/core/http';
import { applyImdbRatings, ensureRatings } from '$lib/server/services/imdb';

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
		popularity: r.popularity ?? undefined,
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
	await ensureRatings();
	applyImdbRatings(items);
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

export async function genres(type: DiscoverType): Promise<Genre[]> {
	const list = async (t: MediaType) =>
		(await get<{ genres?: Genre[] }>(`/genre/${t}/list`, {}, 30 * DAY)).genres ?? [];
	if (type !== 'all') return list(type);
	// Series + movies: only genres both use (Drama, Comedy, Crime, Animation, …).
	const [tv, movie] = await Promise.all([list('tv'), list('movie')]);
	const ids = new Set(movie.map((g) => g.id));
	return tv.filter((g) => ids.has(g.id));
}

/** Smallest vote count for a rating filter to mean something. */
const MIN_VOTES = 50;

export async function discover(opts: {
	type: DiscoverType;
	sort: Exclude<SortKey, 'all'>;
	providers: number[];
	page: number;
	genre?: number;
	minRating?: number;
}): Promise<Paged<MediaItem>> {
	if (opts.type !== 'all') return discoverOne({ ...opts, type: opts.type });
	// Series + movies: one page of each, merged.
	const sort = opts.sort === 'airing' ? 'popular' : opts.sort;
	if (sort === 'trending') return discoverOne({ ...opts, sort, type: 'all' });
	const [tv, movie] = await Promise.all([
		discoverOne({ ...opts, sort, type: 'tv' }),
		discoverOne({ ...opts, sort, type: 'movie' })
	]);
	const results = [...tv.results, ...movie.results];
	const pop = (i: MediaItem) => i.popularity ?? 0;
	if (sort === 'top') results.sort((a, b) => b.rating - a.rating);
	else results.sort((a, b) => pop(b) - pop(a));
	return {
		page: opts.page,
		totalPages: Math.max(tv.totalPages, movie.totalPages),
		totalResults: (tv.totalResults ?? 0) + (movie.totalResults ?? 0) || undefined,
		results
	};
}

async function discoverOne(opts: {
	type: MediaType | 'all';
	sort: Exclude<SortKey, 'all'>;
	providers: number[];
	page: number;
	genre?: number;
	minRating?: number;
}): Promise<Paged<MediaItem>> {
	const { type, sort, page } = opts;
	const region = cfg().tmdb.region;
	const minRating = opts.minRating && opts.minRating > 0 ? opts.minRating : 0;
	let data: Raw;

	if (sort === 'trending' || type === 'all') {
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
		// Movies are rated by IMDb, so their rating filter is applied after the IMDb lookup.
		if (minRating && type !== 'movie') {
			p['vote_average.gte'] = minRating;
			p['vote_count.gte'] = MIN_VOTES;
		}
		// News and talk shows are noise for a download list.
		if (type === 'tv') p.without_genres = '10763,10767';

		const today = isoDate(0);
		if (sort === 'top') {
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

	let items = dedupe(
		(data.results ?? [])
			.map((r: Raw) => mapItem(r, type === 'all' ? undefined : type))
			.filter(Boolean) as MediaItem[]
	);
	// Trending can't filter server-side, so apply the rating filter here.
	await attachImdb(items);
	// Trending can't filter server-side, and movie ratings come from IMDb: filter here.
	if (minRating && (sort === 'trending' || type === 'all' || type === 'movie'))
		items = items.filter((i) => i.rating >= minRating && i.votes >= MIN_VOTES);
	// TMDB ranked "Top rated" movies by its own score; re-rank the page by IMDb.
	if (sort === 'top' && type === 'movie') items.sort((a, b) => b.rating - a.rating);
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
	base.imdb = normImdb(r.external_ids?.imdb_id ?? r.imdb_id);
	await ensureRatings();
	applyImdbRatings([base]);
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
		nextEpisode: type === 'tv' ? ep(r.next_episode_to_air) : null,
		originalLanguage: r.original_language ?? null
	};
}

/** Map an IMDb id (as found on EXT.to torrents) back to a TMDB title. */
export async function findByImdb(imdb: string): Promise<MediaItem | null> {
	const r = await get(`/find/${imdb}`, { external_source: 'imdb_id' }, 30 * DAY);
	const movie = r.movie_results?.[0];
	if (movie) return applyImdbRatings([{ ...mapItem(movie, 'movie')!, imdb }])[0];
	const tv = r.tv_results?.[0];
	if (tv) return applyImdbRatings([{ ...mapItem(tv, 'tv')!, imdb }])[0];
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
			ratingSource: d.ratingSource,
			imdb: d.imdb
		};
	}
	return null;
}

/** Like findByImdb, plus the genre ids and popularity the /find result carries (same cached call). */
export async function findRichByImdb(
	imdb: string
): Promise<{ item: MediaItem; genres: number[] } | null> {
	const r = await get(`/find/${imdb}`, { external_source: 'imdb_id' }, 30 * DAY);
	const raw = r.movie_results?.[0] ?? r.tv_results?.[0];
	if (raw) {
		const item = mapItem(raw, r.movie_results?.[0] ? 'movie' : 'tv');
		return item ? { item: applyImdbRatings([{ ...item, imdb }])[0], genres: raw.genre_ids ?? [] } : null;
	}
	const item = await findByImdb(imdb); // episode → show
	if (!item) return null;
	const d = await get(`/${item.type}/${item.id}`, {}, 7 * DAY).catch(() => null);
	return {
		item: { ...item, popularity: d?.popularity ?? undefined },
		genres: (d?.genres ?? []).map((g: Raw) => g.id)
	};
}

/** Streaming (flatrate) provider ids for a title in the configured region. */
export async function watchProviderIds(type: MediaType, id: number): Promise<number[]> {
	const r = await get(`/${type}/${id}/watch/providers`, {}, 7 * DAY);
	return (r.results?.[cfg().tmdb.region]?.flatrate ?? []).map((p: Raw) => p.provider_id);
}

/** Best name to search anime trackers with: the romaji title if TMDB has one, else the English title. */
/** Other names of a title in Latin script (romaji, other countries' titles), cached 30 days. */
export async function altTitles(type: MediaType, id: number): Promise<string[]> {
	const alt = await get(`/${type}/${id}/alternative_titles`, {}, 30 * DAY).catch(() => null);
	const list: Raw[] = alt?.results ?? alt?.titles ?? [];
	return [...new Set(list.map((t) => String(t.title ?? '')).filter((t) => t && /^[\p{Script=Latin}\p{N}\p{P}\p{Zs}]+$/u.test(t)))];
}

export async function searchName(type: MediaType, id: number): Promise<string> {
	const d = await details(type, id);
	const alt = await get(`/${type}/${id}/alternative_titles`, {}, 30 * DAY).catch(() => null);
	const list: Raw[] = alt?.results ?? alt?.titles ?? [];
	const romaji = list.find((t) => /romaji/i.test(t.type ?? '') && t.title)?.title;
	return (romaji ?? d.title).replace(/[:!?]/g, ' ').replace(/\s+/g, ' ').trim();
}

import type {
  Availability,
  MediaType,
  SearchResult,
  StoredTorrent,
  TorrentInfo,
} from '$lib/types';
import { bestResolution, parseRelease } from '$lib/release';
import { cfg } from '$lib/server/core/config';
import { db } from '$lib/server/core/db';
import { HttpError, errMsg, normImdb, sleep } from '$lib/server/core/http';

const HOUR = 3600_000;
const MIN_GAP_MS = 400; // space upstream requests to avoid bursts
const TORZNAB_PAGE_SIZE = 100;
const EXT_TO_MAX_PAGES = 100;
const UA = 'Jolly/1.0';

interface SearchOptions {
  refresh?: boolean;
  ttl?: number;
  allPages?: boolean;
  sortBySize?: boolean;
  maxResults?: number;
  excludePacks?: boolean;
  episode?: number;
  episodeSelection?: {
    season: number;
    episodes: number[];
    perEpisode: number;
  };
}

// ---------------------------------------------------------------------------
let queue: Promise<unknown> = Promise.resolve();
let lastCall = 0;

/** Serialize upstream requests so concurrent searches do not burst. */
function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    try {
      return await fn();
    } finally {
      lastCall = Date.now();
    }
  });
  queue = run.catch(() => undefined);
  return run;
}

function credentials() {
  const c = cfg().ext;
  if (!c.proxyUrl || !c.apiKey) {
    throw new HttpError(
      'EXT.to search is not configured (EXTTORZNAB_URL / EXTTORZNAB_API_KEY)',
      503,
    );
  }
  return c;
}

const xmlText = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]*>/g, '')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .trim();
const xmlTag = (s: string, name: string) => {
  const m = s.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? xmlText(m[1]) : '';
};
function itemAttr(xml: string, name: string): string {
  const re = new RegExp(`<torznab:attr\\b(?=[^>]*\\bname=["']${name}["'])[^>]*\\bvalue=["']([^"']*)["'][^>]*\\/?>(?:</torznab:attr>)?`, 'i');
  return (xml.match(re)?.[1] ?? '').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
}
function itemImdb(xml: string): string | null {
  const raw = itemAttr(xml, 'imdb') || itemAttr(xml, 'imdbid');
  return normImdb(raw || xml.match(/imdb[-_ ]?(tt\d{5,10})/i)?.[1] || null);
}
function stableId(link: string, guid: string): number {
  const n = Number(link.match(/[?&]id=(\d+)/)?.[1] ?? guid.match(/(\d{5,})/)?.[1]);
  if (Number.isSafeInteger(n) && n > 0) return 20_000_000_000 + n;
  let h = 2166136261;
  for (const c of `${link}|${guid}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return 20_000_000_000 + (h >>> 0);
}

function parseTorznab(xml: string, imdb?: string): unknown[] {
  if (/Cloudflare|challenge|Just a moment/i.test(xml.slice(0, 1000))) {
    throw new HttpError('EXT.to Cloudflare check could not be completed. Check the ext.to proxy and FlareSolverr containers.', 502);
  }
  return [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(([, item]) => {
    const name = xmlTag(item, 'title');
    const link = xmlTag(item, 'link') || xmlTag(item, 'enclosure');
    if (!name || !link) return null;
    const enclosureUrl = item.match(/<enclosure\b[^>]*\burl=["']([^"']+)/i)?.[1];
    const downloadLink = enclosureUrl ? xmlText(enclosureUrl) : link;
    const cat = itemAttr(item, 'category') || '';
    const size = Number(itemAttr(item, 'size') || item.match(/<enclosure\b[^>]*\blength=["'](\d+)/i)?.[1] || 0);
    const seeders = Number(itemAttr(item, 'seeders')) || 0;
    const leechers = Number(itemAttr(item, 'peers')) || 0;
    const date = Date.parse(xmlTag(item, 'pubDate'));
    const desc = xmlTag(item, 'description');
    return {
      id: stableId(downloadLink, xmlTag(item, 'guid')),
      name, imdb: itemImdb(item) || imdb || null,
      category: cat || 'EXT.to', size, seeders, leechers,
      times_completed: Number(itemAttr(item, 'grabs')) || 0,
      files: 0, freeleech: false, doubleup: false, internal: false,
      upload_date: Number.isFinite(date) ? date : null,
      small_description: desc,
      download_link: downloadLink, source: 'ext'
    };
  }).filter(Boolean);
}

async function apiCall(
  params: Record<string, string | number | undefined>,
  opts: Pick<SearchOptions, 'allPages' | 'sortBySize' | 'maxResults' | 'excludePacks' | 'episodeSelection'> = {},
): Promise<StoredTorrent[]> {
  const c = credentials();
  const type = String(params.type ?? 'name');
  const rawQuery = String(params.query ?? '');
  const season = Number(params.season) || 0;
  const episode = Number(params.episode) || 0;
  const hasEpisode = /\bS\d{1,2}[ ._-]?E\d{1,3}\b/i.test(rawQuery);
  const hasSeason = /\bS\d{1,2}\b/i.test(rawQuery);
  const query = type !== 'imdb' && episode && !hasEpisode
    ? `${rawQuery} S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`
    : type !== 'imdb' && season && !hasSeason
      ? `${rawQuery} S${String(season).padStart(2, '0')}`
      : rawQuery;
  const categories = String(params.category ?? '');
  const torrents = new Map<number, StoredTorrent>();
  const seenIds = new Set<number>();
  const seenPages = new Set<string>();
  const selection = opts.episodeSelection;
  if (selection && !selection.episodes.length) return [];
  const pageCount = opts.allPages || selection || (opts.excludePacks && opts.maxResults)
    ? EXT_TO_MAX_PAGES
    : 1;
  let reachedLimit = false;
  const episodeCandidates = new Map<number, Map<number, StoredTorrent>>();
  for (const target of selection?.episodes ?? []) episodeCandidates.set(target, new Map());

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const page = await enqueue(async () => {
      const url = new URL('/api', c.proxyUrl);
      url.searchParams.set('apikey', c.apiKey);
      url.searchParams.set('limit', String(TORZNAB_PAGE_SIZE));
      url.searchParams.set('offset', '0');
      url.searchParams.set('page', String(pageNumber));
      if (opts.sortBySize || selection) {
        url.searchParams.set('sort', 'size');
        url.searchParams.set('order', 'desc');
      }
      if (type === 'imdb') {
        if (params.kind === 'movie' || params.kind === 'tv') {
          url.searchParams.set('t', params.kind === 'movie' ? 'movie' : 'tvsearch');
          url.searchParams.set('imdbid', query);
        } else {
          url.searchParams.set('t', 'search');
          url.searchParams.set('q', query);
        }
        if (season) url.searchParams.set('season', String(season));
        if (episode) url.searchParams.set('ep', String(episode));
      } else {
        url.searchParams.set('t', 'search');
        if (query) url.searchParams.set('q', query);
        if (params.kind !== 'all' && categories) url.searchParams.set('ext_cat', params.kind === 'movie' ? '1' : '2');
      }

      let res: Response;
      try {
        res = await fetch(url, {
          headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
          signal: AbortSignal.timeout(130_000),
        });
      } catch (e) {
        throw new HttpError(`Could not reach the EXT.to proxy at ${c.proxyUrl}: ${errMsg(e)}`, 502);
      }
      const text = await res.text();
      if (!res.ok) throw new HttpError(`EXT.to proxy returned HTTP ${res.status}`, 502);
      if (!text.includes('<rss') && !text.includes('<channel')) throw new HttpError('EXT.to proxy returned an invalid Torznab response', 502);
      return {
        torrents: toList(parseTorznab(text, type === 'imdb' ? query : undefined))
          .sort((a, b) => b.size - a.size),
        count: [...text.matchAll(/<item(?:\s[^>]*)?>/gi)].length,
      };
    });
    if (page.count === 0) break;
    const signature = page.torrents.map((t) => t.id).sort((a, b) => a - b).join(',');
    if (seenPages.has(signature)) break;
    seenPages.add(signature);

    for (const torrent of page.torrents) {
      if (seenIds.has(torrent.id)) continue;
      seenIds.add(torrent.id);
      if (selection) {
        const release = torrent.release;
        const start = release.episode;
        if (release.pack || release.season !== selection.season || start === null) continue;
        const end = release.episodeEnd ?? start;
        const targets = selection.episodes.filter((target) => target >= start && target <= end);
        if (!targets.length) continue;
        torrents.set(torrent.id, torrent);
        for (const target of targets) episodeCandidates.get(target)?.set(torrent.id, torrent);
      } else {
        if (opts.excludePacks && torrent.release.pack) continue;
        if (episode) {
          const release = torrent.release;
          const start = release.episode;
          if (
            release.season !== season ||
            start === null ||
            episode < start ||
            episode > (release.episodeEnd ?? start)
          ) continue;
        }
        torrents.set(torrent.id, torrent);
        if (opts.maxResults && torrents.size >= opts.maxResults) {
          reachedLimit = true;
          break;
        }
      }
    }
    if (selection) {
      const complete = [...episodeCandidates.values()].every((candidates) => candidates.size >= selection.perEpisode);
      if (complete) break;
    } else if (reachedLimit || !opts.allPages && !(opts.excludePacks && opts.maxResults)) {
      break;
    }
  }
  if (selection) {
    const selected = new Map<number, StoredTorrent>();
    for (const candidates of episodeCandidates.values()) {
      for (const torrent of [...candidates.values()]
        .sort((a, b) => b.size - a.size)
        .slice(0, selection.perEpisode))
        selected.set(torrent.id, torrent);
    }
    return [...selected.values()];
  }
  return [...torrents.values()];
}

// ---------------------------------------------------------------------------
// Normalisation & storage
// ---------------------------------------------------------------------------

const truthy = (v: unknown) =>
  v === true || v === 1 || v === '1' || v === 'true';
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Accept epoch timestamps and standard Torznab RFC 822 dates. */
function parseUploadDate(v: unknown): number | null {
  if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
  if (typeof v !== 'string' || !v) return null;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : null;
  }
  const asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return asUtc - tzOffset(asUtc, 'Europe/Bucharest');
}

function tzOffset(ts: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(ts);
  const get = (t: string) =>
    Number(parts.find((p) => p.type === t)?.value ?? 0);
  return (
    Date.UTC(
      get('year'),
      get('month') - 1,
      get('day'),
      get('hour'),
      get('minute'),
      get('second'),
    ) - ts
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function normalize(raw: any): StoredTorrent | null {
  const id = Number(raw?.id);
  if (!Number.isInteger(id) || id <= 0 || !raw?.name) return null;
  const name = String(raw.name);
  const category = String(raw.category ?? '');
  return {
    id,
    name,
    imdb: normImdb(raw.imdb),
    category,
    size: num(raw.size),
    seeders: num(raw.seeders),
    leechers: num(raw.leechers),
    completed: num(raw.times_completed),
    files: num(raw.files),
    freeleech: truthy(raw.freeleech),
    doubleup: truthy(raw.doubleup),
    internal: truthy(raw.internal),
    uploadedAt: parseUploadDate(raw.upload_date),
    description: String(raw.small_description ?? ''),
    release: parseRelease(name, category),
    downloadLink:
      typeof raw.download_link === 'string' ? raw.download_link : null,
    source: raw.source === 'nyaa' ? 'nyaa' : 'ext',
  };
}

function toList(body: unknown): StoredTorrent[] {
  const arr = Array.isArray(body)
    ? body
    : body && typeof body === 'object'
      ? Object.values(body)
      : [];
  return arr.map(normalize).filter((t): t is StoredTorrent => t !== null);
}

function comparePreferredSize(a: StoredTorrent, b: StoredTorrent): number {
  const preferred = cfg().preferredResolution;
  const aPreferred = a.release.resolution === preferred ? 1 : 0;
  const bPreferred = b.release.resolution === preferred ? 1 : 0;
  return bPreferred - aPreferred || b.size - a.size;
}

function saveTorrents(list: StoredTorrent[]) {
  if (!list.length) return;
  const d = db();
  const stmt = d.prepare(
    `INSERT INTO ext_torrents (id, imdb, data, seen_at) VALUES (?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET imdb = excluded.imdb, data = excluded.data, seen_at = excluded.seen_at`,
  );
  const now = Date.now();
  d.exec('BEGIN');
  try {
    for (const t of list) stmt.run(t.id, t.imdb, JSON.stringify(t), now);
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
}

export function getStoredTorrent(id: number): StoredTorrent | null {
  const row = db()
    .prepare('SELECT data FROM ext_torrents WHERE id = ?')
    .get(id) as { data: string } | undefined;
  return row ? (JSON.parse(row.data) as StoredTorrent) : null;
}

/** Strip private fields and attach "already sent to qBittorrent" info. */
export function toPublic(list: StoredTorrent[]): TorrentInfo[] {
  const added = new Map<number, { hash: string | null; addedAt: number }>();
  if (list.length) {
    const ids = list.map((t) => t.id);
    const rows = db()
      .prepare(
        // torrents removed together with their files count as not downloaded any more
        `SELECT torrent_id, hash, added_at FROM downloads WHERE files_deleted_at IS NULL AND torrent_id IN (${ids.map(() => '?').join(',')})`,
      )
      .all(...ids) as {
      torrent_id: number;
      hash: string | null;
      added_at: number;
    }[];
    for (const r of rows)
      added.set(Number(r.torrent_id), {
        hash: r.hash,
        addedAt: Number(r.added_at),
      });
  }
  return list.map(({ downloadLink: _omit, ...t }) => ({
    ...t,
    added: added.get(t.id) ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Search (cached)
// ---------------------------------------------------------------------------

const inflight = new Map<string, Promise<SearchResult>>();

async function searchCached(
  key: string,
  params: Record<string, string | number | undefined>,
  opts: SearchOptions = {},
): Promise<SearchResult> {
  const { refresh = false, ttl = cfg().ext.cacheHours * HOUR } = opts;
  const preferred = cfg().preferredResolution;
  const cacheScope = opts.episodeSelection
    ? `s${opts.episodeSelection.season}-episodes${opts.episodeSelection.episodes.join('.')}-top${opts.episodeSelection.perEpisode}-${preferred}`
    : opts.maxResults
    ? `top${opts.maxResults}${opts.sortBySize ? '-size' : ''}${opts.excludePacks ? '-no-packs' : ''}-${preferred}`
    : opts.allPages
      ? 'all'
      : '';
  const cacheKey = cacheScope ? `${cacheScope}:${key}` : key;
  const row = db()
    .prepare('SELECT results, fetched_at FROM ext_search WHERE key = ?')
    .get(cacheKey) as { results: string; fetched_at: number } | undefined;
  const age = row ? Date.now() - Number(row.fetched_at) : Infinity;
  // Avoid repeated upstream calls when a title is refreshed immediately.
  if (row && (age < 2 * 60_000 || (!refresh && age < ttl))) {
    const torrents = JSON.parse(row.results) as StoredTorrent[];
    // Drop legacy EXT.to cache entries after changing providers.
    if (!torrents.length || torrents.every((t) => t.source === 'ext')) return {
      torrents,
      fetchedAt: Number(row.fetched_at),
      cached: true,
    };
  }

  const pending = inflight.get(cacheKey);
  if (pending) return pending;

  const p = (async (): Promise<SearchResult> => {
    try {
      const fetched = await apiCall(params, opts);
      const torrents = opts.sortBySize ? [...fetched].sort((a, b) => b.size - a.size) : [...fetched];
      if (opts.maxResults) torrents.splice(opts.maxResults);
      if (opts.maxResults) torrents.sort(comparePreferredSize);
      const fetchedAt = Date.now();
      saveTorrents(torrents);
      db()
        .prepare(
          `INSERT INTO ext_search (key, results, fetched_at) VALUES (?, ?, ?)
					 ON CONFLICT(key) DO UPDATE SET results = excluded.results, fetched_at = excluded.fetched_at`,
        )
        .run(cacheKey, JSON.stringify(torrents), fetchedAt);
      return { torrents, fetchedAt, cached: false };
    } catch (e) {
      // Serve stale results rather than nothing when the upstream source is unavailable.
      if (row && (JSON.parse(row.results) as StoredTorrent[]).every((t) => t.source === 'ext')) {
        return {
          torrents: JSON.parse(row.results),
          fetchedAt: Number(row.fetched_at),
          cached: true,
          stale: true,
          warning: e instanceof Error ? e.message : String(e),
        };
      }
      throw e;
    }
  })().finally(() => inflight.delete(cacheKey));
  inflight.set(cacheKey, p);
  return p;
}

export function searchImdb(
  imdb: string,
  opts: SearchOptions & { season?: number; episode?: number; kind?: MediaType | 'all' } = {},
) {
  const selectionKey = opts.episodeSelection
    ? `:episodes${opts.episodeSelection.episodes.join('.')}-top${opts.episodeSelection.perEpisode}`
    : '';
  return searchCached(
    `imdb:${imdb}${opts.season ? `:s${opts.season}` : ''}${opts.episode ? `:e${opts.episode}` : ''}${selectionKey}`,
    {
      action: 'search-torrents',
      type: 'imdb',
      query: imdb,
      season: opts.season,
      episode: opts.episode,
      kind: opts.kind,
    },
    opts,
  );
}

function categoriesFor(kind: MediaType | 'all'): number[] {
  const c = cfg().ext;
  if (kind === 'movie') return c.movieCategories;
  if (kind === 'tv') return c.tvCategories;
  return [...c.movieCategories, ...c.tvCategories];
}

export function searchName(
  query: string,
  kind: MediaType | 'all' = 'all',
  opts: SearchOptions & { season?: number; episode?: number } = {},
) {
  const selectionKey = opts.episodeSelection
    ? `:episodes${opts.episodeSelection.episodes.join('.')}-top${opts.episodeSelection.perEpisode}`
    : '';
  return searchCached(
    `name:${kind}:${query.toLowerCase()}${opts.season ? `:s${opts.season}` : ''}${opts.episode ? `:e${opts.episode}` : ''}${selectionKey}`,
    {
      action: 'search-torrents',
      type: 'name',
      query,
      season: opts.season,
      episode: opts.episode,
      kind,
      category: categoriesFor(kind).join(',') || undefined,
    },
    opts,
  );
}

// ---------------------------------------------------------------------------
// Availability badges
// ---------------------------------------------------------------------------

export function summarize(
  list: Pick<StoredTorrent, 'release' | 'freeleech'>[],
  checkedAt: number | null,
  source: Availability['source'],
): Availability {
  return {
    state: list.length ? 'yes' : 'no',
    count: list.length,
    best: bestResolution(list.map((t) => t.release.resolution)),
    freeleech: list.some((t) => t.freeleech),
    checkedAt,
    source,
  };
}

const UNKNOWN: Availability = {
  state: 'unknown',
  count: 0,
  best: null,
  freeleech: false,
  checkedAt: null,
  source: null,
};

/** Availability from cache only; it does not make an upstream request. */
export function availabilityFromCache(imdb: string): Availability {
  const row = db()
    .prepare('SELECT results, fetched_at FROM ext_search WHERE key = ?')
    .get(`imdb:${imdb}`) as { results: string; fetched_at: number } | undefined;
  if (row)
    return summarize(JSON.parse(row.results), Number(row.fetched_at), 'search');
  const indexed = db()
    .prepare('SELECT data FROM ext_torrents WHERE imdb = ?')
    .all(imdb) as { data: string }[];
  if (indexed.length)
    return summarize(
      indexed.map((r) => JSON.parse(r.data)),
      null,
      'index',
    );
  return UNKNOWN;
}

/**
 * Search EXT.to for automatic badge checks when no fresh availability is cached.
 */
export async function availabilityLive(imdb: string): Promise<Availability> {
  const current = availabilityFromCache(imdb);
  const ttl = cfg().ext.availabilityHours * HOUR;
  const fresh =
    current.source === 'search' && Date.now() - (current.checkedAt ?? 0) < ttl;
  if (fresh || current.source === 'index') return current;

  try {
    // Same cache entry as searchImdb(), but trusted for the longer availability TTL.
    const r = await searchCached(
      `imdb:${imdb}`,
      { action: 'search-torrents', type: 'imdb', query: imdb, kind: 'all' },
      { ttl },
    );
    return summarize(r.torrents, r.fetchedAt, 'search');
  } catch (e) {
    return { ...current, reason: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------------------------------------------------------------------
// .torrent download
// ---------------------------------------------------------------------------

export async function fetchTorrentFile(
  t: StoredTorrent,
): Promise<Uint8Array<ArrayBuffer>> {
  if (t.source === 'ext') {
    throw new HttpError('EXT.to returns magnet links; use resolveMagnet() instead of a torrent file.', 400);
  }
  const site = 'nyaa.si';
  let link = t.downloadLink;
  if (!link) throw new HttpError(`Missing ${site} download link`, 502);
  let res: Response;
  try {
    res = await fetch(link, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(30_000),
    });
  } catch (e) {
    throw new HttpError(
      `Could not download the .torrent from ${site}: ${errMsg(e)}`,
      502,
    );
  }
  if (!res.ok)
    throw new HttpError(
      `${site} refused the .torrent download (${res.status})`,
      502,
    );
  const buf = new Uint8Array(await res.arrayBuffer());
  // Bencoded torrents always start with "d" (a dictionary).
  if (buf[0] !== 0x64) {
    throw new HttpError(`${site} did not return a valid .torrent file`, 502);
  }
  return buf;
}

/** Resolve the EXT Torznab download URL to the magnet redirect without opening a browser. */
export async function resolveMagnet(t: StoredTorrent): Promise<string> {
  if (t.source !== 'ext' || !t.downloadLink) throw new HttpError('Missing EXT.to magnet link', 502);
  if (t.downloadLink.toLowerCase().startsWith('magnet:?')) return t.downloadLink;
  let res: Response;
  try {
    res = await fetch(t.downloadLink, { redirect: 'manual', signal: AbortSignal.timeout(130_000) });
  } catch (e) {
    throw new HttpError(`Could not resolve EXT.to magnet link: ${errMsg(e)}`, 502);
  }
  const location = res.headers.get('location') ?? '';
  if (!location.toLowerCase().startsWith('magnet:?')) {
    throw new HttpError(`EXT.to magnet resolver returned HTTP ${res.status} without a magnet link`, 502);
  }
  return location;
}

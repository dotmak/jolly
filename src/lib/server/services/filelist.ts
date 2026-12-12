import type {
  Availability,
  MediaType,
  RateStatus,
  TorrentInfo,
} from '$lib/types';
import { bestResolution, parseRelease } from '$lib/release';
import { cfg } from '$lib/server/core/config';
import { db, kvGet, kvSet } from '$lib/server/core/db';
import { HttpError, errMsg, normImdb, sleep } from '$lib/server/core/http';

const HOUR = 3600_000;
const MIN_GAP_MS = 400; // spacing between consecutive API calls
const UA = 'Jolly/1.0';

/** Torrent as stored server-side. `downloadLink` contains the passkey and never leaves the server. */
export interface StoredTorrent extends Omit<TorrentInfo, 'added'> {
  downloadLink: string | null;
}

export interface SearchResult {
  torrents: StoredTorrent[];
  fetchedAt: number;
  cached: boolean;
  stale?: boolean;
  warning?: string;
}

// ---------------------------------------------------------------------------
// Rate limiting: every call is recorded in SQLite so the budget survives restarts.
// ---------------------------------------------------------------------------

interface Block {
  until: number;
  reason: string;
}

export function rateStatus(): RateStatus {
  const c = cfg().filelist;
  const row = db()
    .prepare(
      'SELECT COUNT(*) AS n, MIN(ts) AS oldest FROM fl_calls WHERE ts > ?',
    )
    .get(Date.now() - HOUR) as { n: number; oldest: number | null };
  const block = kvGet<Block>('fl:block');
  const blocked = block && block.until > Date.now() ? block : null;
  return {
    limit: c.hourlyLimit,
    used: Number(row.n),
    remaining: Math.max(0, c.hourlyLimit - Number(row.n)),
    reserve: c.reserve,
    autoLimit: Math.max(0, Math.min(c.autoLimit, c.hourlyLimit - c.reserve)),
    resetAt: row.oldest ? Number(row.oldest) + HOUR : null,
    blockedUntil: blocked?.until ?? null,
    blockReason: blocked?.reason ?? null,
  };
}

function block(minutes: number, reason: string) {
  kvSet(
    'fl:block',
    { until: Date.now() + minutes * 60_000, reason } satisfies Block,
    2 * HOUR,
  );
}

const clock = (ts: number) =>
  new Date(ts).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });

let queue: Promise<unknown> = Promise.resolve();
let lastCall = 0;

/** Serialize API calls so concurrent requests can't burst past the limit. */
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
  const c = cfg().filelist;
  if (!c.username || !c.passkey) {
    throw new HttpError(
      'FileList is not configured (FILELIST_USERNAME / FILELIST_PASSKEY)',
      503,
    );
  }
  return c;
}

async function apiCall(
  params: Record<string, string | number | undefined>,
): Promise<unknown> {
  const c = credentials();
  return enqueue(async () => {
    const st = rateStatus();
    if (st.blockedUntil) {
      throw new HttpError(
        `FileList API paused until ${clock(st.blockedUntil)}: ${st.blockReason}`,
        429,
      );
    }
    if (st.remaining <= 0) {
      throw new HttpError(
        `FileList hourly API budget used up (${st.limit}/h). Next call frees up at ${clock(st.resetAt ?? Date.now() + HOUR)}.`,
        429,
      );
    }
    db().prepare('INSERT INTO fl_calls (ts) VALUES (?)').run(Date.now());

    const url = new URL('/api.php', c.baseUrl);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') url.searchParams.set(k, String(v));
    }

    let res: Response;
    try {
      res = await fetch(url, {
        headers: {
          // Header auth keeps the passkey out of URLs and logs.
          Authorization: `Basic ${Buffer.from(`${c.username}:${c.passkey}`).toString('base64')}`,
          Accept: 'application/json',
          'User-Agent': UA,
        },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      throw new HttpError(`Could not reach FileList: ${errMsg(e)}`, 502);
    }

    const text = await res.text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      /* non-JSON */
    }
    const serverMsg =
      body &&
      typeof body === 'object' &&
      !Array.isArray(body) &&
      'error' in body
        ? String((body as { error: unknown }).error)
        : null;

    if (!res.ok) {
      switch (res.status) {
        case 400:
          throw new HttpError(
            `FileList: invalid search/filter${serverMsg ? ` (${serverMsg})` : ''}`,
            400,
          );
        case 401:
        case 403:
          // Don't keep hammering with bad credentials – FileList bans after repeated failures.
          block(10, 'authentication failed');
          throw new HttpError(
            `FileList rejected the credentials${serverMsg ? `: ${serverMsg}` : ''}. Check FILELIST_USERNAME / FILELIST_PASSKEY.`,
            502,
          );
        case 429:
          block(15, 'FileList reported the rate limit was reached');
          throw new HttpError(
            'FileList rate limit reached – pausing API calls for 15 minutes.',
            429,
          );
        case 503:
          throw new HttpError(
            'FileList API is temporarily unavailable (503).',
            503,
          );
        default:
          throw new HttpError(`FileList API error (${res.status})`, 502);
      }
    }
    if (serverMsg) throw new HttpError(`FileList: ${serverMsg}`, 502);
    if (body === null && text.trim()) {
      throw new HttpError(
        'FileList returned an unexpected (non-JSON) response',
        502,
      );
    }
    return body;
  });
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

/** FileList timestamps are "YYYY-MM-DD HH:MM:SS" in Romanian local time. */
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

function saveTorrents(list: StoredTorrent[]) {
  if (!list.length) return;
  const d = db();
  const stmt = d.prepare(
    `INSERT INTO fl_torrents (id, imdb, data, seen_at) VALUES (?, ?, ?, ?)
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
    .prepare('SELECT data FROM fl_torrents WHERE id = ?')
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
  refresh = false,
  ttl = cfg().filelist.cacheHours * HOUR,
): Promise<SearchResult> {
  const row = db()
    .prepare('SELECT results, fetched_at FROM fl_search WHERE key = ?')
    .get(key) as { results: string; fetched_at: number } | undefined;
  const age = row ? Date.now() - Number(row.fetched_at) : Infinity;
  // A "refresh" within 2 minutes of the last fetch is ignored to protect the budget.
  if (row && (age < 2 * 60_000 || (!refresh && age < ttl))) {
    return {
      torrents: JSON.parse(row.results),
      fetchedAt: Number(row.fetched_at),
      cached: true,
    };
  }

  const pending = inflight.get(key);
  if (pending) return pending;

  const p = (async (): Promise<SearchResult> => {
    try {
      const torrents = toList(await apiCall(params));
      const fetchedAt = Date.now();
      saveTorrents(torrents);
      db()
        .prepare(
          `INSERT INTO fl_search (key, results, fetched_at) VALUES (?, ?, ?)
					 ON CONFLICT(key) DO UPDATE SET results = excluded.results, fetched_at = excluded.fetched_at`,
        )
        .run(key, JSON.stringify(torrents), fetchedAt);
      return { torrents, fetchedAt, cached: false };
    } catch (e) {
      // Serve stale results rather than nothing when the budget is exhausted etc.
      if (row) {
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
  })().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function searchImdb(
  imdb: string,
  opts: { season?: number; refresh?: boolean } = {},
) {
  return searchCached(
    `imdb:${imdb}${opts.season ? `:s${opts.season}` : ''}`,
    {
      action: 'search-torrents',
      type: 'imdb',
      query: imdb,
      season: opts.season,
    },
    opts.refresh,
  );
}

function categoriesFor(kind: MediaType | 'all'): number[] {
  const c = cfg().filelist;
  if (kind === 'movie') return c.movieCategories;
  if (kind === 'tv') return c.tvCategories;
  return [...c.movieCategories, ...c.tvCategories];
}

export function searchName(
  query: string,
  kind: MediaType | 'all' = 'all',
  refresh = false,
) {
  return searchCached(
    `name:${kind}:${query.toLowerCase()}`,
    {
      action: 'search-torrents',
      type: 'name',
      query,
      category: categoriesFor(kind).join(',') || undefined,
    },
    refresh,
  );
}

// ---------------------------------------------------------------------------
// Latest torrents (also feeds the local index used for availability badges)
// ---------------------------------------------------------------------------

interface LatestCache {
  torrents: StoredTorrent[];
  fetchedAt: number;
}

export async function latest(
  kind: MediaType,
  opts: { refresh?: boolean; maxAgeMs?: number } = {},
): Promise<LatestCache & { warning?: string }> {
  const key = `fl:latest:${kind}`;
  const hit = kvGet<LatestCache>(key);
  const maxAge = opts.refresh ? 2 * 60_000 : (opts.maxAgeMs ?? 15 * 60_000);
  if (hit && Date.now() - hit.fetchedAt < maxAge) return hit;
  try {
    const torrents = toList(
      await apiCall({
        action: 'latest-torrents',
        limit: 100,
        category: categoriesFor(kind).join(',') || undefined,
      }),
    );
    saveTorrents(torrents);
    const value = { torrents, fetchedAt: Date.now() };
    kvSet(key, value, 7 * 24 * HOUR);
    return value;
  } catch (e) {
    if (hit)
      return { ...hit, warning: e instanceof Error ? e.message : String(e) };
    throw e;
  }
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

/** Availability from cache only – never spends API budget. */
export function availabilityFromCache(imdb: string): Availability {
  const row = db()
    .prepare('SELECT results, fetched_at FROM fl_search WHERE key = ?')
    .get(`imdb:${imdb}`) as { results: string; fetched_at: number } | undefined;
  if (row)
    return summarize(JSON.parse(row.results), Number(row.fetched_at), 'search');
  const indexed = db()
    .prepare('SELECT data FROM fl_torrents WHERE imdb = ?')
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
 * Availability for automatic badge checks. Searches FileList only when nothing is known
 * (or the last search is older than FILELIST_AVAILABILITY_HOURS), and only while the
 * hour's usage is under FILELIST_AUTO_LIMIT, so manual searches keep their budget.
 */
export async function availabilityLive(imdb: string): Promise<Availability> {
  const current = availabilityFromCache(imdb);
  const ttl = cfg().filelist.availabilityHours * HOUR;
  const fresh =
    current.source === 'search' && Date.now() - (current.checkedAt ?? 0) < ttl;
  if (fresh || current.source === 'index') return current;

  const st = rateStatus();
  if (st.blockedUntil || st.remaining <= st.reserve || st.used >= st.autoLimit)
    return { ...current, reason: 'budget' };
  try {
    // Same cache entry as searchImdb(), but trusted for the longer availability TTL.
    const r = await searchCached(
      `imdb:${imdb}`,
      { action: 'search-torrents', type: 'imdb', query: imdb },
      false,
      ttl,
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
  // Other sources (nyaa.si) store a public download link; only FileList needs the passkey.
  const site = t.source === 'nyaa' ? 'nyaa.si' : 'FileList';
  let link = t.downloadLink;
  if (!link) {
    const c = credentials();
    link = `${c.baseUrl}/download.php?id=${t.id}&passkey=${encodeURIComponent(c.passkey)}`;
  }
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
    throw new HttpError(
      site === 'FileList'
        ? 'FileList did not return a valid .torrent file – check your passkey'
        : `${site} did not return a valid .torrent file`,
      502,
    );
  }
  return buf;
}

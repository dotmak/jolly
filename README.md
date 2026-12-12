# Media Discovery

Browse what's popular on Netflix, HBO Max, Disney+ and other platforms, see what's available on **FileList**, and send it to **qBittorrent** with one click, into the folder you choose, ready for **Jellyfin**.

```
TMDB (popular per platform) ─► IMDb id ─► FileList search ─► pick folder ─► qBittorrent ─► Jellyfin library
```

## Features

- **Discover**: popular / new episodes / new releases / top rated / trending titles. You can filter by streaming platform (in your country), genre, and series or movies.
- **FileList availability badges** on every poster: best quality, number of torrents, and whether freeleech is available. There's also an "Only on FileList" filter.
- **Title view**: details, latest and next episode, and every FileList torrent with parsed release info (resolution, source, codec, HDR, audio, platform, season/episode, RO subs, freeleech, internal). Torrents can be filtered by quality and season, and a ★ marks the recommended pick.
- **"Download to…" folder picker**: browse your media drive (e.g. `T:\`) and pick the folder for each download.
  - It remembers the last folder used for movies and for series.
  - It finds the show's or movie's existing folder (`TV Series\The Last of Us (2023)`), so new episodes land next to the old ones.
  - Otherwise it suggests a new `Title (Year) [tmdbid-123]` folder, which Jellyfin matches exactly.
- **One-click send to qBittorrent**: the server fetches the `.torrent`, so your passkey never reaches the browser. Torrents get a category and tag, and live progress is shown in the app.
- **FileList new**: the latest 100 uploads, grouped by title with posters.
- **Downloads**: live qBittorrent view with pause/resume.
- **Jellyfin (optional)**: an "In library" badge, plus a library scan when a download finishes.

### FileList API budget (150 calls/hour)

- Every call is counted in SQLite, so the limit holds across restarts. The header shows how many calls are left.
- Search results are cached (12 h by default). A *Refresh* within 2 minutes of the last fetch is ignored.
- A background poll of *latest torrents* (2 calls every 30 min) fills an index that powers the badges without spending searches.
- Automatic availability checks only search posters that are actually on screen, one at a time, and use at most `FILELIST_AUTO_LIMIT` calls per hour (default 50), so manual searches still work. Their results are trusted for `FILELIST_AVAILABILITY_HOURS` (default 72).
- If FileList returns 429, or rejects your credentials, all calls pause for 15 or 10 minutes, so a wrong passkey can't get your account banned.

## Setup (Windows, qBittorrent installed natively)

1. **Docker Desktop** with the WSL 2 backend.
2. **TMDB key**: get a free API key at <https://www.themoviedb.org/settings/api>.
3. **FileList**: your username and passkey (from your profile page).
4. **qBittorrent**: *Tools → Options → Web UI*:
   - Enable it and **set a username and password**. FileList disables accounts whose auto-download tools are unprotected.
   - Keep *IP address* as `*` and note the port (default 8080).
   - If the app shows qBit as disconnected, allow that port in Windows Firewall.
5. Configure and start:

   ```powershell
   copy .env.example .env
   # edit .env: APP_PASSWORD, TMDB_API_KEY, FILELIST_*, QBIT_PASSWORD (LIBRARY_ROOT=T:/ is preset)
   docker compose up -d --build
   ```

6. Open `http://localhost:3000` (or `http://<pc-ip>:3000` from another device) and sign in.

## Download locations

All paths live in `.env`. `docker-compose.yml` is generic, so moving to another machine means editing `.env` only.

| Setting | Meaning | Windows (now) |
|---|---|---|
| `LIBRARY_ROOT` | Folder you pick download locations from, **as qBittorrent sees it** | `T:/` |
| `LIBRARY_HOST_PATH` | Host folder mounted read-only into the container so the app can list it. Defaults to `LIBRARY_ROOT` | *(unset)* |
| `LIBRARY_MOUNT` | Where the app reads it. Compose sets `/library`. Set it to empty to list folders through qBittorrent 5.0+ instead of a mount | *(set by compose)* |

The browser only works with paths *relative* to the root, and the server rejects anything outside it. Before sending to qBittorrent it turns the relative path back into qBittorrent's form, e.g. `T:\Media\TV Series\The Last of Us (2023)`. The app only ever **reads** folder names; qBittorrent does all the writing.

Tips:
- `QBIT_SAVE_PATH_MOVIES` / `QBIT_SAVE_PATH_TV` (optional) pre-select a folder the first time. Without them the app looks for folders named like *Movies* or *TV Series*.
- Set `QBIT_INCOMPLETE_PATH` (or qBittorrent's *Keep incomplete torrents in*) so Jellyfin doesn't index half-downloaded files.
- Torrents keep seeding from the library folder, which keeps your FileList ratio healthy.

### Moving to a Linux Docker host later

Only `.env` changes. Your remembered folders are relative paths, so they keep working if the folder layout stays the same.

**qBittorrent installed on the host** (media at `/mnt/media`):
```env
QBIT_URL=http://host.docker.internal:8080
LIBRARY_ROOT=/mnt/media
```

**qBittorrent in its own container** (e.g. `linuxserver/qbittorrent` with `/mnt/media` mounted at `/media`):
```env
QBIT_URL=http://<host-ip>:8080        # or http://qbittorrent:8080 on a shared compose network
LIBRARY_ROOT=/media                   # the path inside the qBittorrent container
LIBRARY_HOST_PATH=/mnt/media          # the same folder on the host, mounted into this app
```

**No mount at all** (qBittorrent 5.0+): set `LIBRARY_MOUNT=` (empty) and the app lists folders through qBittorrent's Web API.

### Running without Docker

```bash
npm ci && npm run build
# in .env (or the environment): QBIT_URL=http://localhost:8080, LIBRARY_ROOT=T:/, LIBRARY_MOUNT=T:/
npm start
```

## Networking notes

- In Docker, qBittorrent and Jellyfin on the host are reachable at `host.docker.internal`.
- If qBittorrent's *Host header validation* is on, add `host.docker.internal` to its server domains.
- Expose this app to the internet only behind an HTTPS reverse proxy, and set `ORIGIN=https://your.domain`.

## Development

```bash
npm install
cp .env.example .env   # fill in values; for local dev use QBIT_URL=http://localhost:8080 and LIBRARY_MOUNT=<same as LIBRARY_ROOT>
npm run dev            # http://localhost:5173
npm run check          # type-check
```

Requires Node 22.13+ (uses the built-in `node:sqlite`). Data (cache, API call log, download history, remembered folders) lives in `DATA_DIR` (`./data` locally, the `media-discovery-data` volume in Docker).

**Stack**: SvelteKit 2 + Svelte 5 (runes) with the Node adapter. One container, no external database.

```
src/lib/server/   config, sqlite, auth, tmdb, filelist (rate limiter + cache), qbit, library (folder picker), jellyfin, jobs
src/lib/          shared types, release-name parser, client state, UI components
src/routes/api/   JSON endpoints used by the UI
src/routes/       Discover, Search, FileList new, Downloads, Login
```

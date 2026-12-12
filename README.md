# Media Discovery

Browse what's popular on Netflix, HBO Max, Disney+ and other platforms, see what's available on **FileList**, and send it to **qBittorrent** with one click, into the folder you choose, ready for **Jellyfin**.

```
TMDB (popular per platform) ─► IMDb id ─► FileList search ─► pick folder ─► qBittorrent ─► Jellyfin library
```

## Features

- **Discover**: popular / new episodes / new releases / top rated / trending, for series, movies or both (**All**). You can filter by streaming platform (in your country), genre and minimum rating. The main platforms are chips; every other platform is in a searchable **More** menu.
- **All on FileList**: every title the app has already seen on FileList (from the background poll and your searches), matched to TMDB and filtered like the rest. It costs no FileList API calls and grows over time.
- **FileList availability badges** on every poster: best quality, number of torrents, and whether freeleech is available. There's also an "Only on FileList" filter.
- **Title view**: details, latest and next episode, and every FileList torrent with parsed release info (resolution, source, codec, HDR, audio, platform, season/episode, RO subs, freeleech, internal). Torrents can be filtered by quality and season, and a ★ marks the recommended pick.
- **"Download to…" folder picker**: browse your media drive (e.g. `T:\`) and pick the folder for each download.
  - It remembers the last folder used for movies and for series.
  - It finds the show's or movie's existing folder (`TV Series\The Last of Us (2023)`), so new episodes land next to the old ones.
  - Otherwise it suggests a new `Title (Year) [tmdbid-123]` folder, which Jellyfin matches exactly.
- **One-click send to qBittorrent**: the server fetches the `.torrent`, so your passkey never reaches the browser. Torrents get a category and tag, and live progress is shown in the app.
- **Airing seasons**: for a season that is still airing, episodes are grouped by quality (2160p / 1080p / 720p …) with one **Download all** button per quality. It picks the best release of each episode and skips episodes already sent.
- **Following (auto-download)**: follow a series in one quality and every new episode is sent to qBittorrent automatically, once. "Once" also counts episodes you downloaded by hand, in any quality, and season packs. You can also follow straight from **Download all**. Manage the queue on the *Following* page: change quality, pause, remove, check now.
- **FileList new**: the latest 100 uploads, grouped by title with posters.
- **nyaa.si (optional, for anime)**: turn it on in **Settings**. Titles then get an *On nyaa.si* section, searched automatically for Japanese animation and by button otherwise, using the romaji title. Downloads go to qBittorrent the same way. Anime release names (`[Group] Title - 05 (1080p)`) are parsed for episode, quality and group. Auto-download (Following) uses FileList only.
- **Settings page**: torrent sources (FileList status and budget, nyaa.si category and filter), the status of each connection, and this device's display size.
- **Downloads**: live qBittorrent view with pause/resume.
- **Jellyfin (optional)**: an "In library" badge, plus a library scan when a download finishes.
- **TVs and other devices**: open it from any device on your network. TVs get a smaller UI automatically, and the **− 100% +** control in the header sets the size per device.

### FileList API budget (150 calls/hour)

- Every call is counted in SQLite, so the limit holds across restarts. The header shows how many calls are left.
- Search results are cached (12 h by default). A *Refresh* within 2 minutes of the last fetch is ignored.
- A background poll of *latest torrents* (2 calls every 30 min) fills an index that powers the badges without spending searches.
- Automatic availability checks only search posters that are actually on screen, one at a time, and use at most `FILELIST_AUTO_LIMIT` calls per hour (default 50), so manual searches still work. Their results are trusted for `FILELIST_AVAILABILITY_HOURS` (default 72).
- Following: new episodes are matched against uploads the app has already seen (free). Only if an aired episode is still missing does it spend one search for that series. That happens at most every 2 h while the episode is fresh and every 12 h after that, and counts toward `FILELIST_AUTO_LIMIT`.
- If FileList returns 429, or rejects your credentials, all calls pause for 15 or 10 minutes, so a wrong passkey can't get your account banned.

## Setup

### What you need

| | Where to get it |
|---|---|
| **Docker** | Windows/macOS: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (on Windows with the WSL 2 backend). Linux: Docker Engine + the Compose plugin. |
| **TMDB API key** (free) | <https://www.themoviedb.org/settings/api>. Either the v3 *API Key* or the v4 *Read Access Token* works. |
| **FileList username + passkey** | See [Getting your FileList passkey](#getting-your-filelist-passkey) below. |
| **qBittorrent** with the Web UI on | See [qBittorrent](#qbittorrent) below. |
| **Jellyfin** *(optional)* | An API key from *Dashboard → API Keys*. |

### Getting your FileList passkey

The app uses your FileList **username** and **passkey**, never your password. Both the FileList API and the `.torrent` downloads use the passkey.

1. Log in to <https://filelist.io>.
2. Open your **profile options**: click your username at the top, then go to the profile options / settings page.
3. Find **Passkey**. It's a 32-character string of letters and numbers. Copy it.
4. Put it in `.env`, with your username exactly as you log in:

   ```env
   FILELIST_USERNAME=your_username
   FILELIST_PASSKEY=0123456789abcdef0123456789abcdef
   ```

Keep the passkey private. Anyone who has it can download on your account and affect your ratio. If it leaks, reset it from the same profile options page, update `.env`, and restart (`docker compose up -d`).

If the app shows *"FileList rejected the credentials"*, the username or passkey is wrong. The app pauses FileList calls for 10 minutes after that, so it can't trigger a ban by retrying. Fix `.env` and restart.

### qBittorrent

*Tools → Options → Web UI*:

- Enable it and **set a username and password**. FileList disables accounts whose auto-download tools are unprotected.
- Keep *IP address* as `*` and note the port (default 8080).
- If *Host header validation* is on, add `host.docker.internal` to the server domains.
- If the app shows qBit as disconnected, allow that port in Windows Firewall.

### Clean Docker setup (from scratch)

1. **Get the code.**

   ```bash
   git clone https://github.com/dotmak/media-discovery.git
   cd media-discovery
   ```

2. **Create your settings file.** Everything machine-specific lives in `.env`; `docker-compose.yml` doesn't need editing.

   ```bash
   cp .env.example .env        # Windows PowerShell: copy .env.example .env
   ```

   At minimum, set these in `.env`:

   | Setting | Value |
   |---|---|
   | `APP_PASSWORD` | A real password, not `change-me`. The app refuses to start without one. |
   | `TMDB_API_KEY` | Your TMDB key. |
   | `TMDB_REGION` | Your country (`RO`, `US`, …). Streaming catalogues differ per country. |
   | `FILELIST_USERNAME`, `FILELIST_PASSKEY` | From [your profile options](#getting-your-filelist-passkey). |
   | `QBIT_URL`, `QBIT_USERNAME`, `QBIT_PASSWORD` | qBittorrent on the same PC: keep `http://host.docker.internal:8080`. |
   | `LIBRARY_ROOT` | Your media folder **as qBittorrent sees it**, e.g. `T:/` or `/mnt/media`. See [Download locations](#download-locations). |

3. **Build and start.**

   ```bash
   docker compose up -d --build
   ```

4. **Check it's running.**

   ```bash
   docker compose ps                 # STATUS should become "healthy" after ~15 s
   docker compose logs -f            # "Listening on http://0.0.0.0:3000"; Ctrl+C to stop following
   ```

5. **Open it** at `http://localhost:3000` and sign in with `APP_USERNAME` / `APP_PASSWORD`. The header shows a dot for FileList and qBit. If something isn't configured, a yellow banner names the missing `.env` setting.

6. **Other devices (phone, TV).** Open `http://<pc-ip>:3000` (find the IP with `ipconfig` / `ip a`). On Windows you may first need to allow the port through the firewall, from an **admin** PowerShell:

   ```powershell
   New-NetFirewallRule -DisplayName "Media Discovery (3000)" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
   ```

   Give the PC a fixed IP in your router (a DHCP reservation) so bookmarks keep working.

#### Everyday commands

```bash
docker compose up -d                  # apply .env changes (restart with the new settings)
git pull && docker compose up -d --build   # update to the latest version
docker compose logs -f                # watch the logs
docker compose down                   # stop (your data is kept)
```

#### Your data

The cache, FileList API call log, download history, followed series and remembered folders live in the Docker volume `media-discovery-data`. It survives `down`, rebuilds and updates.

```bash
# back up
docker run --rm -v media-discovery-data:/data -v "$PWD":/backup alpine tar czf /backup/media-discovery-data.tgz -C /data .
# start completely fresh (deletes followed series, history and cache!)
docker compose down -v
```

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
- The app listens on all network interfaces (`HOST_PORT`, default 3000), so anyone on your network can reach the login page. That's why `APP_PASSWORD` matters.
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
src/lib/server/   config, sqlite, auth, tmdb, filelist (rate limiter + cache), qbit, library (folder picker), follows (auto-download), jellyfin, jobs
src/lib/          shared types, release-name parser, client state, UI components
src/routes/api/   JSON endpoints used by the UI
src/routes/       Discover, Search, FileList new, Following, Downloads, Login
```

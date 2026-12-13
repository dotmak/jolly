<p align="center">
  <img src="docs/logo.svg" width="88" alt="Jolly logo">
</p>

<h1 align="center">Jolly</h1>

Browse what's popular on Netflix, HBO Max, Disney+ and other platforms, see what's available on **FileList**, and send it to **qBittorrent** with one click, into the folder you choose, ready for **Jellyfin**.

<p align="center">
  <img src="docs/screenshots/discover.webp" alt="Discover: popular series per platform, with FileList availability badges" width="100%">
</p>

<p align="center">
  <img src="docs/screenshots/title.webp" alt="A title's details: seasons you already have, auto-download, and whole-series download options" width="72%">
  &nbsp;
  <img src="docs/screenshots/mobile-discover.webp" alt="Discover on a phone" width="24%">
</p>

```
TMDB (popular per platform) ─► IMDb id ─► FileList search ─► pick folder ─► qBittorrent ─► Jellyfin library
```

## Features

- **Discover**: popular / new episodes / new releases / top rated / trending, for series, movies or both (**All**). You can filter by streaming platform (in your country), genre and minimum rating. The main platforms are chips; every other platform is in a searchable **More** menu.
- **IMDb ratings first**: ratings and the rating filter use IMDb, from IMDb's free daily dataset (downloaded once a day, no API key). TMDB is used for the rest of the details, as the second rating, and for titles IMDb hasn't rated yet.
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
- By default posters only show what's already known (free), and FileList is searched when you **open a title**. *Auto-check FileList* (off by default) also searches posters on screen, one at a time, using at most `FILELIST_AUTO_LIMIT` calls per hour (default 50), so manual searches still work. Results are trusted for `FILELIST_AVAILABILITY_HOURS` (default 72). *Only on FileList* (also off by default) checks every loaded title so it can hide the rest.
- Following: new episodes are matched against uploads the app has already seen (free). Only if an aired episode is still missing does it spend one search for that series. That happens at most every 2 h while the episode is fresh and every 12 h after that, and counts toward `FILELIST_AUTO_LIMIT`.
- If FileList returns 429, or rejects your credentials, all calls pause for 15 or 10 minutes, so a wrong passkey can't get your account banned.

## Setup (Docker)

### Before you start

You need four things. Each one is explained in [Where to find each value](#where-to-find-each-value).

- [ ] **Docker**. Windows/macOS: install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and start it. Linux: install Docker Engine with the Compose plugin.
- [ ] A **TMDB API key** (free).
- [ ] Your **FileList username + passkey**.
- [ ] **qBittorrent** with its **Web UI turned on** and a password set.

Jellyfin is optional.

### Install in 5 steps

**1. Download the app**

```bash
git clone https://github.com/dotmak/media-discovery.git
cd media-discovery
```

(No git? On GitHub click **Code → Download ZIP**, unzip it, and open a terminal in that folder.)

**2. Create your settings file**

```bash
cp .env.example .env
```

On Windows PowerShell use `copy .env.example .env`.

**3. Fill in the top section of `.env`** (marked `STEP 1`). Open it in any text editor. It should end up looking like this:

```env
APP_USERNAME=admin
APP_PASSWORD=a-password-you-choose
TMDB_API_KEY=eyJhbGciOi...            # your TMDB key
TMDB_REGION=RO                         # your country
FILELIST_USERNAME=your_filelist_name
FILELIST_PASSKEY=0123456789abcdef0123456789abcdef
QBIT_URL=http://host.docker.internal:8080
QBIT_USERNAME=admin
QBIT_PASSWORD=your-qbittorrent-webui-password
LIBRARY_ROOT=T:/                       # your media drive, see below
```

Leave everything below `STEP 1` alone; the defaults are fine.

**4. Start it**

```bash
docker compose up -d --build
```

The first build takes a few minutes. After that it starts on its own whenever Docker starts.

**5. Open it** at **<http://localhost:3000>** and sign in with `APP_USERNAME` / `APP_PASSWORD`.

The header shows a green dot for **FileList** and **qBit** when they're connected. If something is missing, a yellow banner says which setting to fix. Settings (⚙) shows the status of every connection.

**Done.** To use it on a TV or phone, see [Open it on your TV or phone](#open-it-on-your-tv-or-phone).

> **Changed `.env` later?** Run `docker compose up -d` to apply it. `docker compose restart` does *not* re-read `.env`.

---

### Where to find each value

#### TMDB API key

1. Create a free account at <https://www.themoviedb.org/signup>.
2. Go to <https://www.themoviedb.org/settings/api> and request an API key (choose *Developer*, any app name and URL is fine).
3. Copy either the **API Key** or the long **API Read Access Token** into `TMDB_API_KEY`. Both work.

#### FileList username + passkey

The app uses your **passkey**, never your password.

1. Log in to <https://filelist.io>.
2. Click your **username** at the top, then open **profile options**.
3. Copy the **Passkey** (32 letters and numbers) into `FILELIST_PASSKEY`.
4. Put your username exactly as you log in into `FILELIST_USERNAME`.

Keep the passkey private: anyone with it can download on your account. If it leaks, reset it on the same page, update `.env` and run `docker compose up -d`.

#### qBittorrent Web UI

In qBittorrent: **Tools → Options → Web UI**:

1. Tick **Web User Interface (Remote control)**.
2. Leave *IP address* as `*` and *Port* as `8080`.
3. Set a **username and password** (FileList bans unprotected auto-download setups). Put them in `QBIT_USERNAME` / `QBIT_PASSWORD`.
4. Untick **Enable Host header validation**, or add `host.docker.internal` to its list.

`QBIT_URL` depends on where qBittorrent runs:

| qBittorrent runs… | `QBIT_URL` |
|---|---|
| on the same computer as Docker (most common) | `http://host.docker.internal:8080` *(default)* |
| on another computer / NAS | `http://192.168.1.20:8080` *(that machine's IP)* |
| in its own Docker container | see [qBittorrent in its own container](#qbittorrent-in-its-own-container) |

#### Your media folder (`LIBRARY_ROOT`)

This is the drive or folder your movies and series live in, **written the way qBittorrent sees it**. When you click *Download*, the app lets you pick a folder inside it (e.g. `TV Series\Severance (2022)`), and qBittorrent saves there.

| Your setup | `LIBRARY_ROOT` |
|---|---|
| Windows, media on drive T: | `T:/` |
| Windows, media in a folder | `D:/Media` |
| Linux, qBittorrent installed normally | `/mnt/media` |
| Don't want a folder picker | *(leave empty)* – qBittorrent's default folder is used |

The app only **reads** folder names to show them; qBittorrent does all the writing.

> **Windows:** if the folder picker shows nothing, open Docker Desktop → **Settings → Resources → File sharing** and make sure the drive is allowed (only needed on older, non-WSL 2 setups).

#### Jellyfin (optional)

Shows an **In library** badge and refreshes the library when a download finishes. Uncomment in `.env`:

```env
JELLYFIN_URL=http://host.docker.internal:8096
JELLYFIN_API_KEY=...     # Jellyfin: Dashboard → API Keys → +
```

---

### Open it on your TV or phone

Other devices on your home Wi-Fi open **`http://<computer-ip>:3000`**, for example `http://192.168.1.39:3000`.

**1. Find the computer's IP.** Use the address that starts with `192.168.` or `10.`:

| System | Command |
|---|---|
| Windows | `ipconfig` → *IPv4 Address* |
| Linux | `hostname -I` |
| macOS | `ipconfig getifaddr en0` |

**2. Allow it through the firewall.**

- **Windows.** First make sure your network is **Private**: *Settings → Network & internet → Wi-Fi (or Ethernet) → your network → Private*. Then open **PowerShell as administrator** (right-click Start → *Terminal (Admin)*) and paste:

  ```powershell
  New-NetFirewallRule -DisplayName "Jolly" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private -RemoteAddress LocalSubnet
  ```

  This only lets in devices on your own home network. To undo it: `Remove-NetFirewallRule -DisplayName "Jolly"`.

- **Linux.** Nothing to do. Docker opens the port itself. Note that `ufw`/`firewalld` rules don't apply to Docker ports; see [Linux: keep it on the home network only](#linux-keep-it-on-the-home-network-only) if the machine is also reachable from the internet.

- **macOS.** Nothing to do. If the firewall asks whether Docker may accept connections, click **Allow**.

**3. Give the computer a fixed IP** in your router (look for *DHCP reservation* or *static lease*), so the address doesn't change and your TV bookmark keeps working.

**On the TV:** open the address in the TV's browser, sign in once (it's remembered), and bookmark it. TVs get a smaller layout automatically; adjust it with **− 100% +** in the header.

> **Don't** forward port 3000 in your router; that would put the app on the internet. For access away from home, use a VPN such as [Tailscale](https://tailscale.com/) or WireGuard.

---

### Troubleshooting

Start with `docker compose logs --tail 50`. Most problems are named there.

| Problem | Fix |
|---|---|
| Page says *"set APP_PASSWORD"* | `APP_PASSWORD` is empty in `.env`. Set it, then `docker compose up -d`. |
| I changed `.env` but nothing changed | Run `docker compose up -d` (not `restart`). |
| **qBit** dot is red | Web UI on? Username/password right? Host header validation off? qBittorrent on another machine → use its IP in `QBIT_URL`, and allow port 8080 in that machine's firewall. |
| *"FileList rejected the credentials"* | Username or passkey wrong (passkey, not password). Fix `.env` and `docker compose up -d`. The app pauses FileList for 10 min after this, so it can't get you banned. |
| Badges stop appearing for a while | The hourly FileList budget for automatic checks is used up. They resume within the hour; opening a title still searches. |
| Folder picker is empty / not shown | Check `LIBRARY_ROOT`. On Windows, see the *File sharing* note above. |
| Downloads land in the wrong place | `LIBRARY_ROOT` must be the path **qBittorrent** uses, e.g. `T:/`, not a Docker path. |
| TV/phone can't open it | Same Wi-Fi as the computer? Network set to *Private* and firewall rule added (Windows)? Did the computer's IP change? Test `http://<computer-ip>:3000` on the computer itself first. |
| Port 3000 already in use | Set `HOST_PORT=3001` in `.env`, `docker compose up -d`, and open `:3001`. |

### Everyday commands

Run these in the app folder:

```bash
docker compose up -d                        # apply .env changes
git pull && docker compose up -d --build    # update to the latest version
docker compose logs -f                      # watch the logs (Ctrl+C to stop watching)
docker compose ps                           # is it running? (STATUS: healthy)
docker compose down                         # stop it (your data is kept)
```

### Your data

Followed series, download history, cache and remembered folders are kept in the Docker volume `jolly-data`. Updates, rebuilds and `down` keep it.

```bash
# back up to jolly-data.tgz in the current folder
docker run --rm -v jolly-data:/data -v "$PWD":/backup alpine tar czf /backup/jolly-data.tgz -C /data .
# start completely fresh (deletes followed series, history and cache!)
docker compose down -v
```

---

## Advanced

### qBittorrent in its own container

For example `linuxserver/qbittorrent` with the host folder `/mnt/media` mounted at `/media` inside it. qBittorrent sees `/media`, but this app needs the real host folder to list it:

```env
QBIT_URL=http://192.168.1.50:8080    # the host's IP (or http://qbittorrent:8080 on a shared compose network)
LIBRARY_ROOT=/media                  # the path INSIDE the qBittorrent container
LIBRARY_HOST_PATH=/mnt/media         # the same folder on the host
```

With qBittorrent 5.0 or newer you can skip the mount entirely: set `LIBRARY_MOUNT=` (empty) and the app lists folders through qBittorrent's Web API.

### Moving to another machine

Only `.env` changes. Remembered folders are stored relative to `LIBRARY_ROOT`, so they keep working if the folder layout inside it stays the same. Move your data with the backup command above, then restore it on the new machine:

```bash
docker volume create jolly-data
docker run --rm -v jolly-data:/data -v "$PWD":/backup alpine tar xzf /backup/jolly-data.tgz -C /data
```

### Linux: keep it on the home network only

Ports published by Docker skip `ufw` and `firewalld`, so `ufw deny 3000` doesn't block the app. On a machine that's also reachable from the internet, either:

- set `HOST_BIND` in `.env` to the machine's home-network IP (e.g. `HOST_BIND=192.168.1.50`) and run `docker compose up -d`. The app then only answers on that address (`127.0.0.1` = this machine only); or
- drop everything that isn't from your home network in Docker's own chain:

  ```bash
  sudo iptables -I DOCKER-USER -p tcp --dport 3000 ! -s 192.168.1.0/24 -j DROP
  ```

  Make it survive reboots with `netfilter-persistent save` (package `iptables-persistent`) or your distro's equivalent.

### Running without Docker

Requires Node 22.13+.

```bash
npm ci && npm run build
npm start
```

In `.env` use `QBIT_URL=http://localhost:8080` and set `LIBRARY_MOUNT` to the same folder as `LIBRARY_ROOT`. Normal firewall rules apply here, e.g. `sudo ufw allow from 192.168.1.0/24 to any port 3000 proto tcp`.

### Download locations in detail

- The folder browser only handles paths *relative* to `LIBRARY_ROOT`, and the server rejects anything outside it. Before sending to qBittorrent it turns the path back into qBittorrent's form, e.g. `T:\Media\TV Series\The Last of Us (2023)`.
- `QBIT_SAVE_PATH_MOVIES` / `QBIT_SAVE_PATH_TV` pre-select a folder the first time. Without them the app looks for folders named like *Movies* or *TV Series*.
- Set `QBIT_INCOMPLETE_PATH` (or qBittorrent's *Keep incomplete torrents in*) so Jellyfin doesn't index half-downloaded files.
- Torrents keep seeding from the library folder, which keeps your FileList ratio healthy.

### Networking notes

- Inside Docker, programs on the host (qBittorrent, Jellyfin) are reachable at `host.docker.internal`.
- Anyone on your network can reach the login page, which is why `APP_PASSWORD` matters.
- To expose the app to the internet, put it behind an HTTPS reverse proxy and set `ORIGIN=https://your.domain`.

## Development

```bash
npm install
cp .env.example .env   # fill in values; for local dev use QBIT_URL=http://localhost:8080 and LIBRARY_MOUNT=<same as LIBRARY_ROOT>
npm run dev            # http://localhost:5173
npm run check          # type-check
```

Requires Node 22.13+ (uses the built-in `node:sqlite`). Data (cache, API call log, download history, remembered folders) lives in `DATA_DIR` (`./data` locally, the `jolly-data` volume in Docker).

**Stack**: SvelteKit 2 + Svelte 5 (runes) with the Node adapter. One container, no external database.

### Code layout

Code is grouped by role. **Routes and jobs call actions, actions call services, everything uses core.**

```
src/lib/server/
  core/        plumbing every feature uses
               config (.env), db (SQLite + cache), http (route helper, errors), auth (login, sessions), settings
  services/    one file per outside service – how to talk to it, nothing more
               tmdb, filelist (rate limiter + cache), nyaa, qbit, jellyfin, bencode (.torrent hashing)
  actions/     what Jolly does, built on services
               downloads (send, pause, remove), follows (auto-download), owned (what you have),
               disk (episode files on disk), library (folder picker), catalog ("All on FileList")
  jobs.ts      background timers: uploads poll, Following check, finished downloads
src/lib/release/     release names: parse → rank → plan → labels (shared by server and browser)
src/lib/actions/     browser-side actions (downloads: add, pause, resume, remove)
src/lib/types/       shared types, by topic: media, torrents, plans, downloads, follows, app
                     (types used by a single file stay next to that file's code)
src/lib/state/       browser state (preferences, availability badges, follows, toasts…)
src/lib/components/  UI components
src/routes/api/      JSON endpoints – thin: check the input, call an action or service
src/routes/          pages: Discover, Search, FileList new, Following, Downloads, Settings, Login
src/app.css          Tailwind v4 setup: colour/radius tokens (@theme) and the few shared classes
                     (btn, chip, seg, tag, spinner…). Everything else is Tailwind utilities in the markup.
```

Icons come from [Lucide](https://lucide.dev) (`@lucide/svelte`), e.g. `import { Download } from '@lucide/svelte'`.

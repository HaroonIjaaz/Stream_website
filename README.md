# StreamFlow

StreamFlow is a local C++17 media library and multi-source player. A
mutex-guarded C++ backend serves a responsive HTML/CSS/JavaScript client from
`127.0.0.1:8080`; its circular packet buffer, min-heap source router, doubly
linked episode list, linked history stack, hash table, and prefix trie are
implemented in the project rather than delegated to STL container types.
`data/catalog.txt` holds about 500 free titles: open films, public-domain films,
cartoons and series, and official free live TV, sports and radio channels. You
can also add or import more streams.

Project documents: `docs/StreamFlow_DSA.pptx` (animated slides on every
algorithm) and `docs/DSA_EXPLAINED.md` (short text on each structure).

## What the client offers

- Pages for Home, Cartoons, Movies, Series, Live TV, Sports, Music,
  Documentaries, My List and History. Most lists continue with free titles from
  the Internet Archive.
- A player with its own controls, a preview above the seek bar, an episode list,
  automatic change of a failed source, and a theatre view.
- A mini player that keeps playing while you browse, with buttons to close it or
  open it fully.
- Cards that play inside the page when the mouse stays on them for two seconds.
- Rows that can be dragged with the mouse, light and dark themes, and a phone
  layout in which the video stays at the top.

The client is split into `web/app.js` (pages), `player-ui.js` (player controls),
`preview.js` (card and seek previews), `swiper.js` (draggable rows),
`archive.js` (Internet Archive search), `browser-backend.js` (online version, see
below) and `icons.js`.

## Requirements

- Windows 10 or later
- MinGW-w64 g++ with C++17 support
- Microsoft Edge or Google Chrome for app-window launch
- VLC or ffplay is optional and used only for external-player fallback

The backend vendors the single-header `cpp-httplib` v0.18.6 and
`nlohmann/json` v3.11.3 dependencies. HLS.js v1.5.18 and dash.js 5.3.0 are
bundled locally for browser playback.

## Build and run

From the repository root:

```bat
cmd /c build.bat
run.bat
```

`run.bat` can also be double-clicked from File Explorer; it builds the
executable if needed and sets the repository root as the working directory.
Keep the repository's `web/` and `data/` folders beside the launcher.
The server binds only to `http://127.0.0.1:8080`, opens the StreamFlow client in
Edge or Chrome app mode when available, and falls back to the default browser.
Press Ctrl+C in the server console to stop it cleanly. No IDE launch
configuration is committed; if you add one, run the same build with the
repository root as the working directory.

## Online version on Vercel

Vercel hosts files and cannot run the C++ server. `vercel.json` therefore
publishes the `web/` folder together with `data/catalog.txt`, and
`web/browser-backend.js` answers the `/api/v1` requests inside the browser. It
uses the same structures as `src/`, written in JavaScript: hash table, trie,
min-heap, doubly linked list, linked stack and log ring. On `127.0.0.1` the file
does nothing and the C++ server answers.

Differences from the local version:

- History, My List and added titles are stored in each visitor's own browser.
- Films come straight from the Internet Archive and Wikimedia without
  `ChunkStream`, so skipping can take longer.
- The external player button and the packet buffer routes are not available.

Every push to `main` publishes the site again when the Vercel project is
connected to this repository.

## GitHub Pages

The repository's GitHub Pages site is a static project overview published from
`pages/`. GitHub Pages cannot run the C++ HTTP server, so the interactive
StreamFlow client and its `/api/v1` endpoints still require the local server
described above. Publishing it requires a GitHub Pages deployment configured for the
`pages/` folder; no deployment workflow is committed in this repository.
It does not expose a hosted media backend or user library.

## API

All responses use JSON unless serving static assets.

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/v1/catalog` | Filter and sort indexed catalog entries |
| POST | `/api/v1/catalog` | Add a user-owned media item and direct stream URL |
| POST | `/api/v1/catalog/import` | Atomically import a user-provided feed batch |
| GET | `/api/v1/catalog/trending` | Featured user-added entries |
| GET | `/api/v1/search?q=prefix` | Trie-backed title prefix search |
| GET | `/api/v1/media/:id` | Hash-table lookup and episode metadata |
| GET | `/api/v1/stream/:id/sources` | Min-heap mirror order |
| POST | `/api/v1/stream/:id/failover` | Penalize failed mirror and promote next |
| POST | `/api/v1/stream/:id/mount` | Mount a validated HTTP(S) source |
| GET, POST | `/api/v1/buffer/status`, `/api/v1/buffer/tick` | Circular packet-buffer state |
| GET | `/api/v1/playback/series/:id` | Load a series' linked episode chain |
| POST | `/api/v1/playback/step` | Step to previous/next episode |
| GET, POST, DELETE | `/api/v1/history`, `/api/v1/history/push`, `/api/v1/history/pop` | Persistent linked-stack watch history |
| GET, POST | `/api/v1/mylist`, `/api/v1/mylist/toggle` | Persistent bookmarks |
| GET, POST, PATCH | `/api/v1/nodes`, `/api/v1/nodes/ping`, `/api/v1/nodes/:id` | Connector node control room |
| GET | `/api/v1/iptv/epg` | Live channel schedule |
| GET | `/api/v1/telemetry` | Engine, buffer, node and log telemetry |
| POST | `/api/v1/player/open-external` | Strictly validated VLC/ffplay launch |
| GET | `/media/archive/:path`, `/media/wikimedia/:path` | Film data in chunks, see below |
| GET | `/api/v1/debug/dsa-state` | Read-only DSA snapshot for project demos |

Static routes are served from `web/`; paths containing traversal components
are rejected. The server never binds to a LAN interface.

## Your library and supported media

Use **Add media** to import a public HTTPS M3U playlist or JSON feed, or add a
single stream manually. M3U `EXTINF` titles, group/type attributes, episode
labels, and logo URLs are used when present; JSON feeds may be a top-level
array or an object containing `items`/`streams`. Feed requests run in the browser, require provider CORS permission, omit
cookies/browser credentials, reject redirects, and are limited to 5 MB. No
provider web pages or login portals are scraped. Tokens embedded in feed or
media URLs are used as supplied; imported media URLs are stored locally. The
backend does not store feed URLs; the browser caches each feed URL with its
parsed items in IndexedDB for 12 hours. Imports are snapshots rather than live
subscriptions; re-imports skip media URLs already in the library.

The import form includes a curated, non-exhaustive directory of compatible
sources and quick-add feeds for Pluto TV, Samsung TV Plus, IPTV-org
movies/entertainment, and Pakistan channels. It also lists Internet Archive and
Wikimedia Commons direct-media options, plus the Jamendo music and TMDb
metadata integrations. Each entry links to its source and, when available,
the playlist itself. The **Open Cinema & Shorts Pack** preset imports additional verified HLS, DASH,
and MP4 movies and series episodes in one click without external CORS issues. Quick-add
feeds are third-party lists, may vary by region, and do not guarantee playback
rights. M3U parsing yields between batches to keep the UI responsive.
Parsed feed entries are cached in IndexedDB by feed URL for 12 hours. Import
reuses a valid cache; **Refresh Feed** bypasses it and replaces the cached
snapshot. Library grids render 60 cards at a time and append more through an
intersection sentinel. Search and category filters run against the full loaded
catalog before the visible slice is reset, and poster/logo images load lazily.

The local library has no fixed item-count cap across movies, series episodes,
live TV, sports, and music; practical capacity depends on available memory and
disk space. User entries and mounted mirrors are stored in
`data/user_catalog.json`; bookmarks and playback history are stored in
`data/mylist.txt` and `data/history.txt`. These runtime files are ignored by
Git and remain on the machine running StreamFlow.

The URL must point directly to browser-playable media: HLS `.m3u8`, non-DRM
DASH `.mpd`, MP4/WebM, or browser-supported audio. HLS.js and dash.js are
bundled locally; other direct files use native browser playback. A Plex or
other provider watch page is not a media stream URL and may require the
provider's own login/player. For in-app playback, use a direct-play URL from a
Plex server you are authorized to access; StreamFlow can open a provider page
in the browser but does not extract authenticated links or reuse provider
cookies. Browser playback also depends on the source permitting cross-origin
requests when required. VLC or ffplay can be used as an explicit fallback for
supported direct URLs. StreamFlow does not scrape provider pages or extract
protected streams.

## Films from the Internet Archive and Wikimedia

Files of these two hosts pass through the local server
(`src/streaming/ChunkStream`), because both are slow or strict when a browser
asks them directly. A file is split into 64 KB chunks and the server loads up to
8 MB ahead of the viewer. The Internet Archive limits each connection to about
25 KB/s, so 12 connections are used. Wikimedia refuses frequent requests, so one
connection stays open. Chunks are kept in memory only, 48 MB per Archive file and
96 MB per Wikimedia file, for at most three files. If the server cannot open a
file, the browser gets the original address. All other media goes from the
provider straight to the browser.

## Metadata and music integrations

TMDb metadata is integrated into the existing **Movies** and **Series**
categories; there is no separate movie/TV guide section. It can provide
descriptions, posters, and title details after you enter a TMDb API read token
in **Provider settings**. Availability is informational and links to provider
details; it does not supply a playable stream or unlock a title. **Play** is
available only when a matching direct source is already in your library.
Details and availability are loaded on demand, with TMDb/JustWatch attribution.
The integration uses TMDb, not IMDb. IMDb's Graph API requires an approved AWS
Data Exchange subscription and credentials; it is not configured in StreamFlow
([IMDb access requirements](https://data.imdb.com/documentation/api-documentation/getting-access/)).

The **Music** page can search and play Jamendo tracks after you enter a Jamendo
API client ID. The integration requests Creative Commons non-commercial
licensed tracks, streams the provider's audio URL directly, and displays the
track attribution and license. It does not offer downloads. Jamendo's API
credentials and the TMDb token are stored in this browser's local storage and
sent directly to their respective services; they are not sent to the
StreamFlow backend. Only enter credentials you intend to use in this browser.

Both catalog integrations can be disabled or cleared in **Provider settings**.
Direct feeds and streams remain separate from metadata and provider listings.
Torrent/debrid scraping, DRM or paywall bypass, and protected stream extraction
are not supported.

## Team workflow

The DSA workstreams use `feature/packet-buffer`, `feature/source-routing`,
`feature/playback-history`, and `feature/stream-lookup`; the client workstream
uses `feature/web-frontend`. Integrate each branch through review into the
shared hybrid baseline and keep the API schema in sync with the C++ models.

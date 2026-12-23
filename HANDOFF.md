# StreamFlow — clean handoff

This is a standalone source snapshot, not a Git checkout. It contains the C++17 server, browser client, bundled playback libraries, build/run scripts, and core project documentation.

## Build and run

Requirements: Windows, MinGW-w64 g++ with C++17 support, and Edge or Chrome.

```bat
cmd /c build.bat
run.bat
```

The local server binds only to `127.0.0.1:8080`. `README.md` and `SRS.md` contain setup, API, and requirements details.

## Architecture and current behavior

- C++17 backend uses vendored cpp-httplib and nlohmann/json; shared state is mutex-guarded.
- Vanilla HTML/CSS/JavaScript frontend; browser-native media, bundled HLS.js, and bundled dash.js for non-DRM DASH.
- Custom structures: dynamically growing catalog array, chained hash table, prefix trie, array-backed min-heap source router, circular packet buffer, doubly linked episode chain, linked history stack, and a chunk array with a sliding window for Internet Archive and Wikimedia files (`src/streaming/ChunkStream`).
- Library has no fixed item-count cap. Import has a separate 5 MB feed-response safeguard; feeds require browser CORS. Parsed feeds are cached in IndexedDB for 12 hours; grids render 60 at a time. Each media item supports at most 8 mirrors.
- TMDb metadata is integrated into Movies/Series; Jamendo discovery is in Music.
- A Plex/provider watch page is not a direct media URL. The provider's own login/player is required; authorized direct-play URLs may work in-app subject to CORS, authentication, and browser codec support. No protected-stream scraping or extraction is implemented.

## Last validation

- `cmd /c build.bat build\StreamServer.exe` succeeded.
- `node --check web\app.js` and `git diff --check` succeeded.
- Focused C++ capacity/trie check passed with 6,001 items.
- No live browser or third-party provider playback test was performed.

## Deliberately excluded

Git metadata/remotes and GitHub workflow/configuration, machine-specific IDE settings, generated executables/build output, local user catalog/history, and presentation screenshots are not included. `data/catalog.txt` is the clean starter catalog.

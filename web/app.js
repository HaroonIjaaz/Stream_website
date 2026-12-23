(function () {
  "use strict";

  const NAV = [
    { id: "home", label: "Home", icon: "home", group: "" },
    { id: "cartoons", label: "Cartoons", icon: "cartoon" },
    { id: "movies", label: "Movies", icon: "film" },
    { id: "series", label: "Series", icon: "series" },
    { id: "live", label: "Live TV", icon: "live" },
    { id: "sports", label: "Sports", icon: "sports" },
    { id: "music", label: "Music", icon: "music" },
    { id: "documentaries", label: "Documentaries", icon: "documentary" },
    { id: "mylist", label: "My List", icon: "heart", group: "You" },
    { id: "history", label: "History", icon: "history" },
    { id: "add", label: "Add a stream", icon: "plus", group: "Manage" },
    { id: "sources", label: "Source status", icon: "activity" },
    { id: "providers", label: "Provider settings", icon: "sliders" }
  ];

  const isCartoon = (item) => /cartoon|animation|anime|kids/i.test(item.genre);
  const isDocumentary = (item) => /documentar|nature|wildlife/i.test(item.genre);
  // "match" picks library titles for a page. "archive" names the Internet
  // Archive search that keeps the page going after the library ends.
  const CATEGORIES = {
    cartoons: { title: "Cartoons", note: "Animated shorts, films and live kids channels",
      match: isCartoon, archive: "cartoons", more: "More free cartoons" },
    movies: { title: "Movies", note: "Classic films, free to watch",
      match: (item) => item.type === "movie" && !isCartoon(item) && !isDocumentary(item),
      archive: "movies", more: "More free movies", tmdb: "movie" },
    series: { title: "Series", note: "Episodes play one after another",
      match: (item) => item.type === "series", archive: "series", more: "More classic TV", tmdb: "tv" },
    live: { title: "Live TV", note: "Free channels from their broadcasters",
      match: (item) => item.type === "live" || item.type === "sports" && isLiveItem(item) },
    sports: { title: "Sports", note: "Free live sports channels and films",
      match: (item) => item.type === "sports", archive: "sports", more: "More sports films" },
    music: { title: "Music", note: "Live radio, music channels and open albums",
      match: (item) => item.type === "music", archive: "music", more: "Free albums" },
    documentaries: { title: "Documentaries", note: "Live factual channels and archive films",
      match: isDocumentary, archive: "documentaries", more: "From the Prelinger Archives" }
  };
  // Home banner. Each image is a wide still stored in web/posters.
  const HERO_PICKS = [
    { id: "ANI-001", image: "/posters/hero/sprite-fright.jpg" },
    { id: "ANI-004", image: "/posters/hero/coffee-run.jpg" },
    { id: "ANI-002", image: "/posters/hero/spring.jpg" },
    { id: "ANI-008", image: "/posters/hero/caminandes.jpg" },
    { id: "ANI-003", image: "/posters/hero/wing-it.jpg" }
  ];

  const PROVIDER_SETTINGS_KEY = "streamflow_providers_v1";
  const M3U_PARSE_CHUNK_LINES = 1000;
  const MEDIA_GRID_BATCH_SIZE = 60;
  const STARTUP_TIMEOUT_MS = 25000;
  // Set by browser-backend.js where the C++ server is not running.
  const BROWSER_BACKEND = window.SFBackend || null;
  const PROGRESS_KEY = "streamflow_progress_v1";
  const THEME_KEY = "streamflow_theme_v2";
  const SIDEBAR_KEY = "streamflow_sidebar_v1";
  const QUALITY_KEY = "streamflow_quality_v1";
  const SPEED_KEY = "streamflow_speed_v1";
  // KB/s each picture height needs, with room to spare for skipping.
  const SPEED_NEEDED = { 240: 0, 480: 0, 720: 300, 1080: 450 };
  const FEED_CACHE_DATABASE = "streamflow-provider-feeds";
  const FEED_CACHE_STORE = "feeds";
  const FEED_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
  const QUICK_CATALOG_PRESETS = [
    {
      id: "open-cinema",
      label: "Open Cinema & Shorts Pack (Instant)",
      builtinItems: [
        {
          title: "Big Buck Bunny: Dark Truths",
          url: "https://storage.googleapis.com/shaka-demo-assets/bbb-dark-truths-hls/hls.m3u8",
          type: "movie",
          genre: "Animation",
          year: "2008",
          resolution: "1080p",
          description: "HLS showcase edition of Blender Foundation's Big Buck Bunny."
        },
        {
          title: "Sintel (Director's Cut Trailer)",
          url: "https://media.w3.org/2010/05/sintel/trailer.mp4",
          type: "movie",
          genre: "Fantasy",
          year: "2010",
          resolution: "720p",
          description: "Direct MP4 cut of the fantasy short Sintel."
        },
        {
          title: "Blender Shorts S01E01: Bunny Preview",
          url: "https://media.w3.org/2010/05/bunny/trailer.mp4",
          type: "series",
          seriesId: "SER-BLENDER-SHORTS",
          season: 1,
          episode: 1,
          genre: "Anthology",
          year: "2024",
          resolution: "720p",
          description: "Episode 1 of the playable Blender Shorts mini-series."
        },
        {
          title: "Blender Shorts S01E02: Envivio DASH",
          url: "https://dash.akamaized.net/envivio/EnvivioDash3/manifest.mpd",
          type: "series",
          seriesId: "SER-BLENDER-SHORTS",
          season: 1,
          episode: 2,
          genre: "Anthology",
          year: "2024",
          resolution: "1080p",
          description: "Episode 2 streaming adaptive MPEG-DASH via Akamai CDN."
        }
      ],
      sourcePage: "https://studio.blender.org/films/",
      format: "Built-in HLS / DASH / MP4",
      sourceNote: "Verified open-cinema movies and series episodes ready for instant playback."
    },
    {
      id: "verified-live-movies",
      label: "Verified Playable Pack \u00b7 Live TV, Movies & Radio (Instant)",
      builtinItems: [
        { title: "Al Jazeera English (Live)", url: "https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8", type: "live", genre: "News", resolution: "HD", description: "Live English news from Al Jazeera. Verified browser-playable HLS." },
        { title: "DW English (Live)", url: "https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8", type: "live", genre: "News", resolution: "HD", description: "Live English news from Deutsche Welle. Verified browser-playable HLS." },
        { title: "TRT World (Live)", url: "https://tv-trtworld.medya.trt.com.tr/master.m3u8", type: "live", genre: "News", resolution: "HD", description: "Live English news from TRT World. Verified browser-playable HLS." },
        { title: "Bloomberg TV (Live)", url: "https://bloomberg.com/media-manifest/streams/us.m3u8", type: "live", genre: "Business", resolution: "HD", description: "Live business and markets television. Verified browser-playable HLS." },
        { title: "Arirang TV (Live)", url: "https://amdlive-ch01-ctnd-com.akamaized.net/arirang_1ch/smil:arirang_1ch.smil/playlist.m3u8", type: "live", genre: "International", resolution: "HD", description: "Live English-language Korean television. Verified browser-playable HLS." },
        { title: "WION (Live)", url: "https://d7x8z4yuq42qn.cloudfront.net/index_3.m3u8", type: "live", genre: "News", resolution: "HD", description: "Live English world news from WION. Verified browser-playable HLS." },
        { title: "Night of the Living Dead", url: "https://archive.org/download/night-of-the-living-dead-1968/Night%20of%20the%20Living%20Dead%20(1968).mp4", type: "movie", genre: "Horror", year: "1968", description: "George A. Romero's public-domain horror classic, direct MP4 from the Internet Archive." },
        { title: "His Girl Friday", url: "https://archive.org/download/his_girl_friday/his_girl_friday.mp4", type: "movie", genre: "Comedy", year: "1940", description: "Howard Hawks screwball comedy with Cary Grant, direct MP4 from the Internet Archive." },
        { title: "House on Haunted Hill", url: "https://archive.org/download/house_on_haunted_hill_ipod/house_on_haunted_hill.mp4", type: "movie", genre: "Horror", year: "1959", description: "Vincent Price haunted-house classic, direct MP4 from the Internet Archive." },
        { title: "Plan 9 from Outer Space", url: "https://archive.org/download/plan-9-from-outer-space/plan-9-from-outer-space.mp4", type: "movie", genre: "Sci-Fi", year: "1959", description: "Ed Wood's famous sci-fi film, direct MP4 from the Internet Archive." },
        { title: "Nosferatu", url: "https://archive.org/download/nosferatu-1922/Nosferatu%20(1922).mp4", type: "movie", genre: "Horror", year: "1922", description: "F. W. Murnau's silent vampire classic, direct MP4 from the Internet Archive." },
        { title: "The Stranger", url: "https://archive.org/download/the-stranger-1946/The%20Stranger%20(1946).mp4", type: "movie", genre: "Thriller", year: "1946", description: "Orson Welles film noir, direct MP4 from the Internet Archive." },
        { title: "Radio Paradise (Live Radio)", url: "https://stream.radioparadise.com/aac-320", type: "music", genre: "Radio", description: "Listener-supported eclectic music radio, live AAC stream." }
      ],
      sourcePage: "https://archive.org/details/movies",
      format: "Built-in HLS / MP4 / AAC",
      sourceNote: "Every link was checked end-to-end (manifest + media segments + browser CORS) before being added, unlike regional FAST lists such as Pluto TV that are geo-restricted in many countries."
    },
    {
      id: "pluto",
      label: "Pluto TV (Free Movies & TV)",
      url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/plutotv_all.m3u",
      sourcePage: "https://github.com/BuddyChewChew/app-m3u-generator",
      format: "M3U · all listed regions",
      sourceNote: "Community-maintained FAST channel list. These services are geo-restricted and usually will NOT play in Pakistan and many other regions; try the Verified Playable Pack instead."
    },
    {
      id: "samsung",
      label: "Samsung TV Plus (Free Channels)",
      url: "https://raw.githubusercontent.com/BuddyChewChew/app-m3u-generator/main/playlists/samsungtvplus_all.m3u",
      sourcePage: "https://github.com/BuddyChewChew/app-m3u-generator",
      format: "M3U · all listed regions",
      sourceNote: "Community-maintained FAST channel list. These services are geo-restricted and usually will NOT play in Pakistan and many other regions; try the Verified Playable Pack instead."
    },
    {
      id: "iptv-movies",
      label: "IPTV-org Public Movies & Entertainment",
      url: "https://iptv-org.github.io/iptv/categories/movies.m3u",
      additionalUrls: ["https://iptv-org.github.io/iptv/categories/entertainment.m3u"],
      sourcePage: "https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md",
      format: "M3U · Movies + Entertainment",
      sourceNote: "Community-submitted stream links; verify rights and availability for your region."
    },
    {
      id: "iptv-news",
      label: "IPTV-org Public News Channels",
      url: "https://iptv-org.github.io/iptv/categories/news.m3u",
      sourcePage: "https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md",
      format: "M3U \u00b7 News",
      sourceNote: "Community-submitted stream links; some are geo-restricted or block browser playback. Remove any source that fails with the remove button in the player."
    },
    {
      id: "iptv-sports",
      label: "IPTV-org Public Sports Channels",
      url: "https://iptv-org.github.io/iptv/categories/sports.m3u",
      sourcePage: "https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md",
      format: "M3U \u00b7 Sports",
      sourceNote: "Community-submitted stream links; some are geo-restricted or block browser playback. Remove any source that fails with the remove button in the player."
    },
    {
      id: "iptv-pakistan",
      label: "IPTV-org Pakistan Channels",
      url: "https://iptv-org.github.io/iptv/countries/pk.m3u",
      sourcePage: "https://github.com/iptv-org/iptv/blob/master/PLAYLISTS.md",
      format: "M3U · Pakistan",
      sourceNote: "Community-submitted stream links; verify rights and availability for your region."
    }
  ];
  const ADDITIONAL_PUBLIC_SOURCES = [
    {
      label: "Internet Archive · Moving Image Archive",
      sourcePage: "https://archive.org/details/movies",
      format: "Direct MP4 media URL",
      sourceNote: "Use direct files from public-domain or openly licensed item pages; the archive page itself is not a stream."
    },
    {
      label: "Wikimedia Commons · Video",
      sourcePage: "https://commons.wikimedia.org/wiki/Category:Videos",
      format: "Direct browser-supported media URL",
      sourceNote: "Check each file's license and use its direct media URL rather than the file-description page."
    },
    {
      label: "Jamendo",
      sourcePage: "https://developer.jamendo.com/v3.0",
      format: "Creative Commons music API",
      sourceNote: "Use the Music page with a Jamendo client ID; track license and attribution are shown."
    },
    {
      label: "TMDb",
      sourcePage: "https://developer.themoviedb.org/docs",
      format: "Movie/TV metadata only",
      sourceNote: "Provides descriptions, artwork, and provider availability; it does not supply playable streams."
    }
  ];
  const defaultProviderSettings = {
    tmdbEnabled: true,
    tmdbToken: "",
    region: "US",
    jamendoEnabled: true,
    jamendoClientId: ""
  };
  function loadProviderSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(PROVIDER_SETTINGS_KEY) || "{}");
      const region = String(saved.region == null ? "" : saved.region).trim().toUpperCase();
      return {
        tmdbEnabled: typeof saved.tmdbEnabled === "boolean"
          ? saved.tmdbEnabled : defaultProviderSettings.tmdbEnabled,
        tmdbToken: typeof saved.tmdbToken === "string" ? saved.tmdbToken : "",
        region: /^[A-Z]{2}$/.test(region) ? region : defaultProviderSettings.region,
        jamendoEnabled: typeof saved.jamendoEnabled === "boolean"
          ? saved.jamendoEnabled : defaultProviderSettings.jamendoEnabled,
        jamendoClientId: typeof saved.jamendoClientId === "string"
          ? saved.jamendoClientId : ""
      };
    } catch (_) {
      return Object.assign({}, defaultProviderSettings);
    }
  }

  function loadProgress() {
    try {
      const saved = JSON.parse(localStorage.getItem(PROGRESS_KEY) || "{}");
      return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    } catch (_) {
      return {};
    }
  }

  function loadSpeed() {
    try {
      return Object.assign({ rate: 0, at: 0 }, JSON.parse(localStorage.getItem(SPEED_KEY) || "{}"));
    } catch (_) {
      return { rate: 0, at: 0 };
    }
  }

  const state = {
    route: "home",
    genre: "",
    sort: "trending",
    protocol: "",
    dark: (localStorage.getItem(THEME_KEY) ||
      (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")) === "dark",
    catalog: [],
    mediaGridCounter: 0,
    mediaGridData: new Map(),
    mediaGridObserver: null,
    feedCacheDbPromise: null,
    providerAdditionalUrls: [],
    savedIds: new Set(),
    savedRemote: new Map(),
    remoteItems: new Map(),
    progress: loadProgress(),
    searchQuery: "",
    searchScope: "all",
    feed: null,
    feedObserver: null,
    renderToken: 0,
    watchToken: 0,
    playerUi: null,
    tipTimer: null,
    logs: [],
    telemetry: null,
    playerMedia: null,
    playerSources: [],
    selectedSourceId: "",
    hls: null,
    dash: null,
    videoErrorHandler: null,
    mini: false,
    failoverBusy: false,
    failoverCount: 0,
    showStats: false,
    playerTime: 0,
    historyCount: 0,
    seriesEpisodes: [],
    startupTimer: null,
    stallTimer: null,
    confirmAnswer: null,
    stalls: [],
    directOnly: new Set(),
    quality: Number(localStorage.getItem(QUALITY_KEY)) || 0,
    speed: loadSpeed(),
    searchTimer: null,
    telemetryTimer: null,
    providers: loadProviderSettings(),
    tmdbBrowseQuery: "",
    tmdbBrowsePage: 1,
    tmdbBrowseItems: [],
    selectedTitle: null,
    titleReturnRoute: "movies",
    tmdbDetailCache: new Map(),
    tmdbAvailabilityCache: new Map(),
    musicQuery: "",
    musicOffset: 0,
    musicTracks: [],
    musicSkipped: 0
  };

  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));
  const text = (value) => String(value == null ? "" : value);
  const escapeHtml = (value) => text(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  // Seconds -> "3:45" (used for Jamendo track durations).
  const formatTime = (totalSeconds) => {
    const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return minutes + ":" + String(rest).padStart(2, "0");
  };

  function showToast(message, kind) {
    const toast = document.createElement("div");
    toast.className = "toast" + (kind === "error" ? " error" : "");
    toast.innerHTML = '<span class="toast-message">' + escapeHtml(message) +
      '</span><button aria-label="Dismiss">' + icon("close") + '</button>';
    $("#toast-container").appendChild(toast);
    const dismiss = () => {
      if (!toast.isConnected) return;
      toast.classList.add("removing");
      window.setTimeout(() => toast.remove(), 230);
    };
    $("button", toast).addEventListener("click", dismiss);
    window.setTimeout(dismiss, 4600);
  }

  function sectionHead(title, note, route) {
    return '<div class="section-head"><div><h2>' + escapeHtml(title) + '</h2>' +
      (note ? '<p>' + escapeHtml(note) + '</p>' : "") + '</div>' +
      (route ? '<button class="section-link" data-nav="' + route + '">See all' + icon("right") + '</button>' : "") +
      '</div>';
  }

  // Large libraries are drawn in batches; more cards are added on scroll.
  function mediaGrid(items) {
    if (!items || !items.length) {
      return '<div class="empty-state"><strong>Nothing here yet</strong>Change the filter, or add your own stream.' +
        '<button class="button button-primary" data-nav="add">Add a stream</button></div>';
    }
    const gridId = String(++state.mediaGridCounter);
    const visible = Math.min(MEDIA_GRID_BATCH_SIZE, items.length);
    const cards = items.slice(0, visible).map(mediaCard).join("");
    if (items.length <= visible) return '<div class="media-grid">' + cards + '</div>';
    state.mediaGridData.set(gridId, { items: items, visible: visible });
    window.setTimeout(observeMediaGridSentinels, 0);
    return '<div class="media-grid" data-media-grid="' + gridId + '">' + cards + '</div>' +
      '<div class="list-sentinel" data-grid-sentinel="' + gridId + '"><button class="button" data-action="load-more-grid" data-grid-id="' +
      gridId + '">Show more</button></div>';
  }

  function resetMediaGridPagination() {
    if (state.mediaGridObserver) state.mediaGridObserver.disconnect();
    state.mediaGridObserver = null;
    state.mediaGridData.clear();
  }

  function loadMoreMediaGrid(gridId) {
    const gridState = state.mediaGridData.get(String(gridId));
    const grid = $('[data-media-grid="' + gridId + '"]');
    const sentinel = $('[data-grid-sentinel="' + gridId + '"]');
    if (!gridState || !grid) return;
    const end = Math.min(gridState.visible + MEDIA_GRID_BATCH_SIZE, gridState.items.length);
    grid.insertAdjacentHTML("beforeend", gridState.items.slice(gridState.visible, end).map(mediaCard).join(""));
    gridState.visible = end;
    if (end < gridState.items.length) return;
    state.mediaGridData.delete(String(gridId));
    if (sentinel) sentinel.remove();
  }

  function observeMediaGridSentinels() {
    if (!state.mediaGridObserver) {
      state.mediaGridObserver = new IntersectionObserver((entries) => entries.forEach((entry) => {
        if (entry.isIntersecting) loadMoreMediaGrid(entry.target.dataset.gridSentinel);
      }), { root: $("#page-content"), rootMargin: "500px 0px" });
    }
    $$("[data-grid-sentinel]").forEach((sentinel) => state.mediaGridObserver.observe(sentinel));
  }

  // ---------- Skeletons (grey shapes shown until the content arrives) ----------

  const skLine = (width, className) => '<span class="sk sk-line ' + (className || "") + '" style="width:' + width + '"></span>';
  const skCards = (count) => ('<div class="media-card" aria-hidden="true"><span class="sk sk-thumb"></span>' +
    '<div class="card-body"><span class="sk sk-round"></span><div class="card-text">' + skLine("88%") + skLine("52%") +
    '</div></div></div>').repeat(count);
  const skGrid = (count) => '<div class="media-grid">' + skCards(count) + '</div>';
  const skChips = () => '<div class="sk-chips">' + '<span class="sk sk-chip"></span>'.repeat(9) + '</div>';
  const skRow = () => '<div class="section-head">' + skLine("190px", "sk-title") + '</div><div class="sk-row">' + skCards(6) + '</div>';
  const skSideCards = (count) => ('<div class="side-card" aria-hidden="true"><span class="sk sk-thumb"></span><div class="card-text">' +
    skLine("92%") + skLine("56%") + '</div></div>').repeat(count);

  function pageSkeleton(route) {
    let body = skGrid(8);
    if (route === "home") {
      body = skChips() + '<div class="sk sk-hero"></div>' + skRow() + skRow();
    } else if (CATEGORIES[route]) {
      body = skChips() + skGrid(12);
    } else if (route === "history") {
      body = '<div class="history-list">' + ('<div class="history-row"><span class="sk sk-thumb"></span><div>' +
        skLine("60%") + skLine("34%") + skLine("82%") + '</div></div>').repeat(5) + '</div>';
    } else if (route === "sources") {
      body = '<div class="node-grid">' + '<span class="sk sk-box"></span>'.repeat(12) + '</div>';
    } else if (route === "title") {
      body = '<div class="sk sk-hero"></div>' + skRow();
    }
    return '<div role="status" aria-label="Loading">' + (route === "home" ? "" : heading(routeLabel(route))) + body + '</div>';
  }

  // Each render gets a token, so a slow page cannot overwrite a newer one.
  async function renderPage() {
    const token = ++state.renderToken;
    window.SFPreview.stop();
    resetMediaGridPagination();
    if (state.feedObserver) state.feedObserver.disconnect();
    state.feed = null;
    renderNavigation();
    const page = $("#page-content");
    page.scrollTop = 0;
    page.innerHTML = pageSkeleton(state.route);
    try {
      if (state.route === "home") return await renderHome(token);
      if (CATEGORIES[state.route]) return await renderBrowse(token);
      if (state.route === "search") return await renderSearch(token);
      if (state.route === "title") return await renderTitleDetails();
      if (state.route === "providers") return renderProviderSettings();
      if (state.route === "add") return renderAddStream();
      if (state.route === "mylist") return await renderMyList(token);
      if (state.route === "history") return await renderHistory(token);
      if (state.route === "sources") return await renderSources(token);
    } catch (error) {
      if (token !== state.renderToken) return;
      page.innerHTML = '<div class="empty-state"><strong>Could not load this page</strong>' + escapeHtml(error.message) +
        '<button class="button button-primary" data-action="retry-view">Try again</button></div>';
    }
  }

  function setRoute(route) {
    if (route !== "search" && !NAV.some((item) => item.id === route)) return;
    if (watchFull()) leavePlayer();
    if (route !== "search") $("#search-input").value = "";
    state.route = route;
    state.genre = "";
    state.protocol = "";
    state.tmdbBrowseQuery = "";
    state.tmdbBrowsePage = 1;
    state.tmdbBrowseItems = [];
    setDrawer(false);
    renderPage();
  }

  const icon = window.SFIcon;
  const clock = window.SFPlayerUI.clock;
  const pad = (value) => String(value).padStart(2, "0");

  // A stable colour pair per name, used behind logos and initials.
  function tint(seed) {
    let hash = 0;
    for (const char of text(seed)) hash = (hash * 31 + char.codePointAt(0)) % 360;
    return "--logo-a:hsl(" + hash + " 38% 42%);--logo-b:hsl(" + ((hash + 40) % 360) + " 42% 24%)";
  }

  const isLiveItem = (item) => item.type === "live" || text(item.duration).toUpperCase() === "LIVE";
  const seriesName = (item) => text(item.title).replace(/[\s:–-]*\bS\d{1,2}\s*E\d{1,3}\b.*$/i, "").trim() ||
    text(item.seriesId) || text(item.title);
  const channelName = (item) => item.creator || (item.type === "series" && !item.episodeCount
    ? seriesName(item) : item.genre) || routeLabel(item.type);

  function posterAddress(item) {
    let url = text(item.posterUrl).trim();
    if (!url) {
      // Streams added from the Internet Archive can use the item's own picture.
      const source = (item.sources || []).find((entry) => /archive\.org\/download\//.test(entry.url));
      if (source) url = "https://archive.org/services/img/" + source.url.split("/download/")[1].split("/")[0];
    }
    return /^https?:\/\//i.test(url) || /^\/posters\/(?:[a-z0-9_-]+\/)?[a-z0-9._-]+\.(svg|png|jpe?g|webp)$/i.test(url) ? url : "";
  }

  // One entry per series, carrying the number of episodes behind it.
  function groupSeries(items) {
    const groups = new Map();
    const result = [];
    items.forEach((item) => {
      if (item.type !== "series" || !item.seriesId) return result.push(item);
      const known = groups.get(item.seriesId);
      if (!known) {
        const group = Object.assign({}, item, { episodeCount: 1 });
        groups.set(item.seriesId, group);
        return result.push(group);
      }
      const count = known.episodeCount + 1;
      const earlier = item.season * 1000 + item.episode < known.season * 1000 + known.episode;
      if (earlier) Object.assign(known, item);
      known.episodeCount = count;
    });
    return result;
  }

  function badge(item) {
    if (isLiveItem(item)) return '<span class="thumb-badge live">Live</span>';
    if (item.episodeCount > 1) {
      return '<span class="thumb-badge">' + icon("layers") + item.episodeCount + ' episodes</span>';
    }
    const length = item.durationSeconds ? clock(item.durationSeconds) : text(item.duration);
    return length ? '<span class="thumb-badge">' + escapeHtml(length) + '</span>' : "";
  }

  function renderThumb(item, tag) {
    const url = posterAddress(item);
    const remoteLogo = isLiveItem(item) && /^https?:/i.test(url);
    const shape = remoteLogo ? " logo" : item.type === "music" && /^https?:/i.test(url) ? " cover" : "";
    const seen = state.progress[item.id];
    const watched = seen && seen.d ? Math.min(100, seen.t / seen.d * 100) : 0;
    const name = item.episodeCount > 1 ? seriesName(item) : item.title;
    const holder = tag || "button";
    return '<' + holder + ' class="thumb' + shape + (url ? " pending" : "") + '" style="' + tint(channelName(item) + item.title) + '"' +
      (holder === "button" ? ' data-play="' + escapeHtml(item.id) + '" aria-label="Play ' + escapeHtml(name) + '"' : "") + '>' +
      (url ? '<img class="thumb-main" src="' + escapeHtml(url) +
        '" alt="" loading="lazy" draggable="false" referrerpolicy="no-referrer" data-name="' + escapeHtml(name) + '">'
        : '<span class="thumb-blank">' + escapeHtml(name) + '</span>') +
      '<span class="thumb-play">' + icon("play") + '</span>' + badge(item) +
      (watched > 1 ? '<span class="thumb-progress"><i style="width:' + watched.toFixed(1) + '%"></i></span>' : "") +
      '</' + holder + '>';
  }

  function saveButton(item) {
    const saved = state.savedIds.has(item.id);
    const label = saved ? "Remove from My List" : "Save to My List";
    return '<button class="save-button ' + (saved ? "saved" : "") + '" data-save="' + escapeHtml(item.id) +
      '" data-tip="' + label + '" aria-label="' + label + '" aria-pressed="' + saved + '">' +
      icon(saved ? "heartFill" : "heart") + '</button>';
  }

  function cardMeta(item) {
    const facts = [item.year, item.type === "live" ? item.resolution : "",
      Number(item.rating) > 0 ? '<span class="rating">★ ' + Number(item.rating).toFixed(1) + '</span>' : ""]
      .filter(Boolean).map((fact) => fact[0] === "<" ? fact : escapeHtml(fact));
    return '<div class="card-meta">' + escapeHtml(channelName(item)) +
      (facts.length ? '<br>' + facts.join(" · ") : "") + '</div>';
  }

  function mediaCard(item) {
    const name = item.episodeCount > 1 ? seriesName(item) : item.title;
    const channel = channelName(item);
    const thumb = renderThumb(item);
    return '<article class="media-card" data-play="' + escapeHtml(item.id) + '">' +
      (item.episodeCount > 1 ? '<div class="series-stack">' + thumb + '</div>' : thumb) +
      '<div class="card-body"><span class="avatar" style="' + tint(channel) + '" aria-hidden="true">' +
      escapeHtml(channel.charAt(0).toUpperCase()) + '</span><div class="card-text"><h3 class="card-title" title="' +
      escapeHtml(name) + '">' + escapeHtml(name) + '</h3>' + cardMeta(item) + '</div>' +
      saveButton(item) + '</div></article>';
  }

  function swiper(content, className) {
    return '<div class="swiper ' + (className || "") + '">' +
      '<button class="swiper-arrow" data-swipe="prev" aria-label="Scroll back">' + icon("left") + '</button>' +
      '<div class="swiper-track">' + content + '</div>' +
      '<button class="swiper-arrow" data-swipe="next" aria-label="Scroll forward">' + icon("right") + '</button></div>';
  }

  function mediaRow(title, note, items, nav) {
    if (!items.length) return "";
    return '<section>' + sectionHead(title, note, nav) +
      swiper(items.slice(0, 24).map(mediaCard).join("")) + '</section>';
  }

  function chipRow(options, selected, attribute) {
    return swiper(options.map(([value, label]) =>
      '<button class="filter-chip ' + (value === selected ? "active" : "") + '" aria-pressed="' +
      (value === selected) + '" ' + attribute + '="' + escapeHtml(value) + '">' + escapeHtml(label) +
      '</button>').join(""), "chip-swiper");
  }

  function genreChips(items) {
    const counts = new Map();
    items.forEach((item) => {
      if (item.genre) counts.set(item.genre, (counts.get(item.genre) || 0) + 1);
    });
    const genres = Array.from(counts.entries()).sort((left, right) => right[1] - left[1])
      .slice(0, 24).map(([genre]) => [genre, genre]);
    return genres.length > 1 ? chipRow([["", "All"]].concat(genres), state.genre, "data-genre") : "";
  }

  function heading(title, note, tools) {
    return '<div class="page-heading"><div><h1>' + escapeHtml(title) + '</h1>' +
      (note ? '<div class="muted">' + escapeHtml(note) + '</div>' : "") + '</div>' + (tools || "") + '</div>';
  }

  function showPage(html) {
    $("#page-content").innerHTML = html;
    window.SFSwiper.refresh($("#page-content"));
    paintAmbient();
  }

  // The soft colour behind the glass surfaces comes from the artwork on screen:
  // the title being watched, or the first picture of the page.
  function paintAmbient() {
    const watched = watchFull() ? state.playerMedia : null;
    const address = watched ? posterAddress(watched)
      : ($("#page-content .hero-slide > img, #page-content .thumb img") || {}).src || "";
    const key = address + state.dark;
    if (state.ambient === key) return;
    state.ambient = key;
    const canvas = $("#ambient");
    const brush = canvas.getContext("2d");
    brush.clearRect(0, 0, canvas.width, canvas.height);
    if (!address) return;
    const picture = new Image();
    picture.onload = () => {
      if (state.ambient !== key) return;
      brush.filter = "blur(6px) saturate(1.6) brightness(" + (state.dark ? .45 : 1.9) + ")";
      brush.drawImage(picture, -12, -8, canvas.width + 24, canvas.height + 16);
      brush.filter = "none";
    };
    picture.src = address;
  }

  async function loadLibrary() {
    const data = await api("/api/v1/catalog?sort=" + encodeURIComponent(state.sort));
    // A stream the user added earlier can later become a built-in title. Show
    // the built-in card once instead of both, unless the added one is saved.
    const items = data.items || [];
    const builtIn = new Set();
    items.forEach((item) => {
      if (!String(item.id).startsWith("USR-")) (item.sources || []).forEach((source) => builtIn.add(source.url));
    });
    state.catalog = items.filter((item) => !String(item.id).startsWith("USR-") || state.savedIds.has(item.id) ||
      !(item.sources || []).some((source) => builtIn.has(source.url)));
    return state.catalog;
  }

  function categoryItems(route) {
    const category = CATEGORIES[route];
    return category ? state.catalog.filter(category.match) : [];
  }

  // ---------- Internet Archive feed (loads more while scrolling) ----------

  function archiveSection(kind, query, title) {
    state.feed = { kind: kind, query: query || "", page: 0, busy: false };
    return '<section class="content-section" id="archive-section">' +
      sectionHead(title, "Free to watch, streamed from the Internet Archive") +
      '<div class="media-grid" id="archive-grid"></div>' +
      '<div class="list-sentinel" id="archive-sentinel" role="status" aria-label="Loading more">' + skGrid(8) + '</div></section>';
  }

  function watchArchiveSentinel() {
    const sentinel = $("#archive-sentinel");
    if (!sentinel) return;
    if (state.feedObserver) state.feedObserver.disconnect();
    state.feedObserver = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadArchivePage();
    }, { root: $("#page-content"), rootMargin: "700px 0px" });
    state.feedObserver.observe(sentinel);
  }

  async function loadArchivePage() {
    const feed = state.feed;
    const grid = $("#archive-grid");
    const sentinel = $("#archive-sentinel");
    if (!feed || feed.busy || !grid || !sentinel) return;
    feed.busy = true;
    if (!$(".sk", sentinel)) sentinel.innerHTML = skGrid(8);
    try {
      const result = await window.SFArchive.search(feed.kind, feed.query, feed.page + 1);
      if (state.feed !== feed || !grid.isConnected) return;
      feed.page += 1;
      const owned = new Set();
      state.catalog.forEach((item) => (item.sources || []).forEach((source) => {
        const match = text(source.url).match(/archive\.org\/download\/([^/]+)/);
        if (match) owned.add(decodeURIComponent(match[1]));
      }));
      const fresh = result.items.filter((item) => !owned.has(item.identifier));
      fresh.forEach((item) => state.remoteItems.set(item.id, item));
      grid.insertAdjacentHTML("beforeend", fresh.map(mediaCard).join(""));
      if (result.hasMore) return watchArchiveSentinel();
      sentinel.innerHTML = grid.children.length ? "That is everything here." : "No free titles match. Try fewer words.";
      state.feedObserver.disconnect();
    } catch (error) {
      if (state.feed !== feed || !sentinel.isConnected) return;
      sentinel.innerHTML = '<div>' + escapeHtml(error.message) +
        ' <button class="button button-small" data-action="retry-feed">Try again</button></div>';
      state.feedObserver.disconnect();
    } finally {
      feed.busy = false;
    }
  }

  // ---------- Pages ----------

  function heroSlides() {
    return HERO_PICKS.map((pick) => {
      const item = state.catalog.find((entry) => entry.id === pick.id);
      return item && Object.assign({}, item, { heroImage: pick.image });
    }).filter(Boolean);
  }

  function renderHero(items) {
    if (!items.length) return "";
    return '<section class="hero" aria-label="Featured">' + swiper(items.map((item) => {
      const series = item.type === "series";
      return '<article class="hero-slide"><img src="' + escapeHtml(item.heroImage) +
        '" alt="" draggable="false"><div class="hero-copy"><div class="hero-meta">' +
        [item.genre, item.year, series ? "Series" : item.duration].filter(Boolean).map(escapeHtml).join(" · ") +
        '</div><h2>' + escapeHtml(series ? seriesName(item) : item.title) + '</h2><p>' +
        escapeHtml(item.description) + '</p><div class="hero-actions"><button class="button button-primary" data-play="' +
        escapeHtml(item.id) + '">' + icon("play") + 'Watch</button><button class="button" data-save="' +
        escapeHtml(item.id) + '" data-save-label>' + saveLabel(item.id) + '</button></div></div></article>';
    }).join("")) + '</section>';
  }

  function saveLabel(id) {
    const saved = state.savedIds.has(id);
    return icon(saved ? "heartFill" : "heart") + '<span>' + (saved ? "Saved" : "My List") + '</span>';
  }

  async function loadSaved() {
    const saved = await api("/api/v1/mylist");
    state.savedIds = new Set((saved.items || []).map((item) => item.id));
    return saved.items || [];
  }

  async function renderHome(token) {
    await Promise.all([loadLibrary(), loadSaved()]);
    if (token !== state.renderToken) return;
    renderNavigation();
    const chips = genreChips(state.catalog);
    if (state.genre) {
      return showPage(chips + mediaGrid(groupSeries(state.catalog.filter((item) => item.genre === state.genre))));
    }
    const row = (route, note) => mediaRow(CATEGORIES[route].title, note,
      groupSeries(categoryItems(route)).filter((item) => route !== "cartoons" || !isLiveItem(item)), route);
    const kidsLive = state.catalog.filter((item) => item.type === "live" && CATEGORIES.cartoons.match(item));
    showPage(chips + renderHero(heroSlides()) +
      mediaRow("Continue watching", "", watchedItems().filter((item) => !item.finished), "history") +
      row("cartoons", "Popeye, Betty Boop, Superman and more") +
      mediaRow("Kids channels, live now", "", kidsLive, "cartoons") +
      row("series", "Full episodes, played in order") +
      mediaRow("Live TV", "", state.catalog.filter((item) =>
        item.type === "live" && !CATEGORIES.cartoons.match(item)), "live") +
      row("movies", "Classics in the public domain") +
      row("music", "Radio and concerts") +
      row("sports", "") + row("documentaries", "") +
      archiveSection("all", "", "More to explore"));
    watchArchiveSentinel();
  }

  function routeLabel(route) {
    const entry = NAV.find((item) => item.id === route);
    return entry ? entry.label : ({ movie: "Movie", live: "Live TV", search: "Search" }[route] || "StreamFlow");
  }

  function renderBrowseGrid() {
    const region = $("#catalog-grid-region");
    if (!region) return;
    resetMediaGridPagination();
    $$(".filter-chip[data-genre]").forEach((chip) => {
      const active = chip.dataset.genre === state.genre;
      chip.classList.toggle("active", active);
      chip.setAttribute("aria-pressed", String(active));
    });
    const items = groupSeries(categoryItems(state.route).filter((item) => {
      if (state.genre && item.genre !== state.genre) return false;
      return !state.protocol || (item.sources || []).some((source) =>
        text(source.protocol).toLowerCase() === state.protocol);
    }));
    region.innerHTML = mediaGrid(items);
  }

  async function renderBrowse(token) {
    const route = state.route;
    const category = CATEGORIES[route];
    await Promise.all([loadLibrary(), loadSaved()]);
    if (token !== state.renderToken) return;
    renderNavigation();
    const items = categoryItems(route);
    const select = (id, label, options, selected) => '<select class="browse-select" id="' + id +
      '" aria-label="' + label + '">' + options.map(([value, name]) => '<option value="' + value + '" ' +
      (selected === value ? "selected" : "") + '>' + name + '</option>').join("") + '</select>';
    const tools = '<div class="browse-tools">' + select("sort-select", "Sort", [
      ["trending", "Featured first"], ["rating", "Top rated"],
      ["latency", "Fastest source"], ["sources", "Most sources"]], state.sort) +
      select("protocol-select", "Stream format", [["", "Any format"], ["hls", "HLS"], ["dash", "DASH"],
        ["mp4", "MP4"], ["webm", "WebM"], ["audio", "Audio"], ["http", "HTTP"]], state.protocol) + '</div>';
    const metadata = category.tmdb && state.providers.tmdbEnabled && state.providers.tmdbToken.trim();
    showPage(heading(category.title, category.note, tools) + genreChips(items) +
      '<div id="catalog-grid-region"></div>' +
      (route === "music" ? '<div id="jamendo-region"></div>' : "") +
      (metadata ? '<div id="tmdb-catalog-region"></div>' : "") +
      (category.archive ? archiveSection(category.archive, "", category.more) : ""));
    renderBrowseGrid();
    watchArchiveSentinel();
    if (route === "music") renderJamendo();
    if (metadata) {
      state.tmdbBrowsePage = 1;
      state.tmdbBrowseItems = [];
      renderTmdbCategory(category.tmdb, false);
    }
  }

  function libraryMatches(query) {
    const words = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return state.catalog.filter((item) => {
      const haystack = [item.title, item.genre, item.year, item.seriesId, item.type]
        .map(text).join(" ").toLocaleLowerCase();
      return words.every((word) => haystack.includes(word));
    });
  }

  async function renderSearch(token) {
    if (!state.catalog.length) await loadLibrary();
    await loadSaved();
    if (token !== state.renderToken) return;
    const found = groupSeries(libraryMatches(state.searchQuery));
    const scopes = [["all", "All"]].concat(Object.keys(CATEGORIES)
      .filter((route) => CATEGORIES[route].archive).map((route) => [CATEGORIES[route].archive, routeLabel(route)]));
    showPage(heading("Results for “" + state.searchQuery + "”") +
      (found.length ? '<section>' + sectionHead("In your library", found.length + (found.length === 1 ? " title" : " titles")) +
        mediaGrid(found) + '</section>' : "") +
      archiveSection(state.searchScope, state.searchQuery, "Free on the Internet Archive"));
    $("#archive-section .section-head").insertAdjacentHTML("afterend",
      chipRow(scopes, state.searchScope, "data-scope"));
    window.SFSwiper.refresh($("#page-content"));
    watchArchiveSentinel();
  }

  async function renderJamendo() {
    const region = $("#jamendo-region");
    if (!region || !state.providers.jamendoEnabled || !state.providers.jamendoClientId.trim()) return;
    const params = new URLSearchParams({
      client_id: state.providers.jamendoClientId.trim(),
      format: "json",
      limit: "20",
      offset: String(state.musicOffset),
      include: "licenses",
      ccnc: "true",
      groupby: "artist_id",
      order: "popularity_total"
    });
    if (state.musicQuery.trim()) params.set("search", state.musicQuery.trim());
    try {
      const data = await providerRequest("https://api.jamendo.com/v3.0/tracks/?" + params.toString());
      const responseError = data.headers && data.headers.error_message;
      if (responseError) throw new Error(responseError);
      const tracks = (data.results || []).filter((track) =>
        httpsUrl(track.audio, ["jamendo.com"]) && track.license_ccurl);
      state.musicTracks = state.musicOffset ? state.musicTracks.concat(tracks) : tracks;
      const cards = state.musicTracks.map(jamendoTrackCard).filter(Boolean).join("");
      region.innerHTML = '<section class="content-section">' +
        sectionHead("Jamendo tracks", "Creative Commons, non-commercial licenses") +
        '<form id="music-search-form" class="provider-search-form"><input name="query" type="search" value="' +
        escapeHtml(state.musicQuery) + '" placeholder="Search tracks, artists or tags" aria-label="Search tracks">' +
        '<button class="button button-primary">Search</button></form>' +
        (cards ? '<div class="media-grid">' + cards + '</div>' :
          '<div class="empty-state"><strong>No playable tracks found</strong>Try another search, or check your Jamendo client ID.</div>') +
        (data.results && data.results.length === 20
          ? '<div class="provider-more"><button class="button" data-action="music-more">Load more</button></div>' : "") +
        '<p class="provider-attribution">Music and artwork from <a href="https://www.jamendo.com/" target="_blank" rel="noopener noreferrer">Jamendo</a>, ' +
        'streamed from their servers. Each track shows its attribution and license.</p></section>';
    } catch (error) {
      region.innerHTML = '<section class="content-section"><div class="empty-state"><strong>Could not load Jamendo</strong>' +
        escapeHtml(error.message) + '<button class="button button-primary" data-action="retry-view">Try again</button></div></section>';
    }
  }

  async function renderMyList(token) {
    const [items] = await Promise.all([loadSaved(), loadLibrary()]);
    if (token !== state.renderToken) return;
    renderNavigation();
    showPage(heading("My List", items.length ? items.length + (items.length === 1 ? " saved title" : " saved titles") : "") +
      (items.length ? mediaGrid(items) :
        '<div class="empty-state"><strong>Nothing saved yet</strong>Press the heart on any title to keep it here.' +
        '<button class="button button-primary" data-nav="home">Browse titles</button></div>'));
  }

  // ---------- Watch progress ----------
  // Kept in this browser so any title, including Archive ones that are not
  // in the library, can be resumed. The backend keeps the history stack.

  function saveProgress() {
    const ids = Object.keys(state.progress);
    if (ids.length > 80) {
      ids.sort((left, right) => state.progress[left].at - state.progress[right].at)
        .slice(0, ids.length - 80).forEach((id) => delete state.progress[id]);
    }
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(state.progress));
  }

  function rememberProgress() {
    const item = state.playerMedia;
    const video = $("#stream-video");
    if (!item || !video || !(video.currentTime > 5)) return;
    const live = isLiveItem(item) || !Number.isFinite(video.duration);
    state.progress[item.id] = {
      t: live ? 0 : Math.floor(video.currentTime),
      d: live ? 0 : Math.floor(video.duration),
      at: Date.now(),
      media: item.remote ? {
        id: item.id, parentId: item.parentId, identifier: item.identifier, remote: true,
        title: item.title, type: item.type, genre: item.genre, year: item.year, creator: item.creator,
        description: text(item.description).slice(0, 400), posterUrl: item.posterUrl,
        durationSeconds: item.durationSeconds
      } : undefined
    };
    saveProgress();
  }

  function resumePoint(id) {
    const seen = state.progress[id];
    return seen && seen.t > 20 && seen.t < seen.d - 30 ? seen.t : 0;
  }

  function watchedItems() {
    return Object.keys(state.progress).map((id) => {
      const seen = state.progress[id];
      const item = seen.media || state.catalog.find((entry) => entry.id === id);
      if (seen.media) state.remoteItems.set(id, seen.media);
      return item && Object.assign({}, item, {
        watchedAt: seen.at, finished: seen.d > 0 && seen.t >= seen.d - 30
      });
    }).filter(Boolean).sort((left, right) => right.watchedAt - left.watchedAt);
  }

  async function renderHistory(token) {
    const [data] = await Promise.all([api("/api/v1/history"), loadLibrary(), loadSaved()]);
    if (token !== state.renderToken) return;
    state.historyCount = (data.items || []).length;
    const watched = watchedItems();
    const listed = new Set(watched.map((item) => item.id));
    (data.items || []).forEach((entry) => {
      const item = state.catalog.find((media) => media.id === entry.id);
      if (!item || listed.has(item.id)) return;
      listed.add(item.id);
      watched.push(item);
    });
    const when = (item) => item.watchedAt ? new Date(item.watchedAt).toLocaleString(undefined,
      { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";
    showPage(heading("History", "", watched.length
      ? '<button class="button" data-action="clear-history">' + icon("trash") + 'Clear history</button>' : "") +
      (watched.length ? '<div class="history-list">' + watched.map((item) =>
        '<article class="history-row" data-play="' + escapeHtml(item.id) + '">' + renderThumb(item) +
        '<div><h3 class="card-title">' + escapeHtml(item.title) + '</h3><div class="card-meta">' +
        [channelName(item), item.year, when(item)].filter(Boolean).map(escapeHtml).join(" · ") +
        '<br>' + escapeHtml(text(item.description).slice(0, 150)) + '</div></div>' + saveButton(item) +
        '</article>').join("") + '</div>' :
        '<div class="empty-state"><strong>No history yet</strong>Titles you watch show up here, ready to resume.' +
        '<button class="button button-primary" data-nav="home">Find something to watch</button></div>'));
  }

  async function renderSources(token) {
    const [nodeData, telemetry] = await Promise.all([api("/api/v1/nodes"), api("/api/v1/telemetry")]);
    if (token != null && token !== state.renderToken) return;
    state.logs = telemetry.logs || state.logs;
    const nodeCards = (nodeData.nodes || []).map((node) => '<article class="node-row"><span class="node-symbol">' +
      icon("activity") + '</span><div class="node-detail"><strong>' + escapeHtml(node.name) + '</strong><small>' +
      escapeHtml(node.protocol) + ' · ' + escapeHtml(node.url) + '</small></div><span class="node-state ' +
      (node.online ? "" : "offline") + '">' + (node.online ? Number(node.latencyMs) + " ms" : "Offline") +
      '</span><button class="toggle ' + (node.online ? "on" : "") + '" role="switch" aria-checked="' +
      Boolean(node.online) + '" aria-label="Use ' + escapeHtml(node.name) + '" data-node-toggle="' +
      escapeHtml(node.id) + '"></button></article>').join("");
    showPage(heading("Source status", telemetry.nodesOnline + " of " + telemetry.nodesTotal + " sources online",
      '<button class="button button-primary" data-action="ping-nodes">' + icon("refresh") + 'Ping all</button>') +
      '<form id="node-form" class="node-form"><input name="name" required placeholder="Source name" aria-label="Source name">' +
      '<input name="url" required type="url" placeholder="https://example.org/live.m3u8" aria-label="Source URL">' +
      '<select name="protocol" aria-label="Protocol"><option>HLS</option><option>HTTP</option></select>' +
      '<button class="button">Add source</button></form><div class="node-grid">' + nodeCards + '</div>' +
      sectionHead("Engine log", "") + '<div class="console">' + (state.logs.length
        ? state.logs.map((line) => '<div>' + escapeHtml(line) + '</div>').join("") : "No events yet.") + '</div>');
  }

  async function api(path, options) {
    const config = Object.assign({ headers: {} }, options || {});
    if (config.body && typeof config.body !== "string") {
      config.headers["Content-Type"] = "application/json";
      config.body = JSON.stringify(config.body);
    }
    const response = await (BROWSER_BACKEND ? BROWSER_BACKEND.request(path, config) : fetch(path, config));
    let payload;
    try {
      payload = await response.json();
    } catch (error) {
      payload = { error: "The server returned an invalid response." };
    }
    if (!response.ok) throw new Error(payload.error || "Request failed (" + response.status + ")");
    return payload;
  }

  function persistProviderSettings() {
    localStorage.setItem(PROVIDER_SETTINGS_KEY, JSON.stringify(state.providers));
  }

  function httpsUrl(value, allowedHosts) {
    try {
      const url = new URL(value);
      if (url.protocol !== "https:") return "";
      if (allowedHosts && !allowedHosts.some((host) =>
        url.hostname === host || url.hostname.endsWith("." + host))) return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }

  async function providerRequest(url) {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer"
    });
    let payload;
    try {
      payload = await response.json();
    } catch (_) {
      throw new Error("The provider returned an invalid response.");
    }
    if (!response.ok) {
      throw new Error(payload && payload.status_message
        ? payload.status_message : "Provider request failed (" + response.status + ").");
    }
    return payload;
  }

  async function tmdbRequest(path) {
    if (!state.providers.tmdbEnabled) throw new Error("Movie and TV discovery is turned off.");
    if (!state.providers.tmdbToken.trim()) throw new Error("Add a TMDb API read token in Provider settings.");
    const url = new URL("https://api.themoviedb.org/3/" + path.replace(/^\/+/, ""));
    const response = await fetch(url.href, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: "Bearer " + state.providers.tmdbToken.trim()
      },
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer"
    });
    let payload;
    try {
      payload = await response.json();
    } catch (_) {
      throw new Error("TMDb returned an invalid response.");
    }
    if (!response.ok) {
      throw new Error(payload && payload.status_message
        ? payload.status_message : "TMDb request failed (" + response.status + ").");
    }
    return payload;
  }

  function normalizedMediaType(type) {
    if (type === "movie") return "movie";
    if (type === "tv" || type === "series") return "series";
    return "";
  }

  function matchingLibraryItem(title, year, type) {
    const normalizedTitle = text(title).trim().toLocaleLowerCase();
    const normalizedType = normalizedMediaType(type);
    if (!normalizedTitle || !normalizedType) return null;
    return state.catalog.find((item) => {
      if (text(item.title).trim().toLocaleLowerCase() !== normalizedTitle) return false;
      if (item.type !== normalizedType) return false;
      return !year || !item.year || text(item.year).slice(0, 4) === text(year).slice(0, 4);
    }) || null;
  }

  async function cachedTmdbRequest(cache, key, path) {
    if (cache.has(key)) return cache.get(key);
    const request = tmdbRequest(path);
    cache.set(key, request);
    try {
      return await request;
    } catch (error) {
      cache.delete(key);
      throw error;
    }
  }

  function loadTmdbTitleDetails(kind, id) {
    const key = kind + ":" + id;
    return cachedTmdbRequest(
      state.tmdbDetailCache,
      key,
      kind + "/" + encodeURIComponent(id) + "?append_to_response=credits"
    );
  }

  function openTitleDetails(kind, id, title) {
    if (state.route !== "title") state.titleReturnRoute = state.route;
    state.selectedTitle = { kind: kind, id: Number(id), title: text(title) };
    state.route = "title";
    return renderPage();
  }

  function closeTitleDetails() {
    state.selectedTitle = null;
    state.route = state.titleReturnRoute || "movies";
    return renderPage();
  }

  function tmdbPoster(path) {
    if (!path || !/^\/[A-Za-z0-9_./-]+$/.test(path)) return "";
    return "https://image.tmdb.org/t/p/w500" + path;
  }

  function tmdbCard(item, index, categoryType) {
    const type = item.media_type || categoryType;
    if (type !== "movie" && type !== "tv") return "";
    const title = item.title || item.name || "Untitled";
    const year = text(item.release_date || item.first_air_date).slice(0, 4);
    const local = matchingLibraryItem(title, year, type);
    const poster = tmdbPoster(item.poster_path);
    const overview = text(item.overview);
    const detailKind = type === "tv" ? "tv" : "movie";
    const detailAttrs = 'data-title-detail-kind="' + detailKind +
      '" data-title-detail-id="' + Number(item.id) +
      '" data-title-detail-title="' + escapeHtml(title) + '"';
    return '<article class="media-card provider-media-card tmdb-card" ' + detailAttrs +
      ' style="--stagger:' + Math.min(index, 16) + '">' +
      '<div class="tmdb-card-art">' +
      (poster ? '<img class="provider-poster" src="' + escapeHtml(poster) +
        '" alt="" loading="lazy" referrerpolicy="no-referrer">' :
        '<div class="tmdb-no-artwork">No artwork available</div>') +
      '<div class="tmdb-hover-actions">' +
      (local ? '<button class="button button-primary button-small" data-play="' +
        escapeHtml(local.id) + '">Play</button>' :
        '<button class="button button-small" data-nav="add">Add source</button>') +
      '<button class="button button-small" ' + detailAttrs + '>Details</button></div></div>' +
      '<div class="card-body"><div class="card-title-row"><h3 class="card-title">' +
      '<button class="tmdb-title-button" ' + detailAttrs + '>' + escapeHtml(title) + '</button></h3>' +
      (Number(item.vote_average) > 0 ? '<span class="rating">★ ' +
        Number(item.vote_average).toFixed(1) + '</span>' : "") + '</div>' +
      '<div class="card-meta"><span>' + escapeHtml(year) + '</span><span>' +
      (type === "tv" ? "TV series" : "Movie") + '</span></div>' +
      (overview ? '<p class="provider-overview">' + escapeHtml(overview) + '</p>' : "") +
      '</div></article>';
  }

  async function renderTitleDetails() {
    const selected = state.selectedTitle;
    if (!selected || !Number.isFinite(selected.id)) {
      state.route = "movies";
      return renderPage();
    }
    const page = $("#page-content");
    const returnRoute = NAV.find((item) => item.id === state.titleReturnRoute);
    const backLabel = returnRoute ? returnRoute.label : "Movies";
    try {
      const details = await loadTmdbTitleDetails(selected.kind, selected.id);
      const title = details.title || details.name || selected.title;
      const date = details.release_date || details.first_air_date || "";
      const year = text(date).slice(0, 4);
      const isMovie = selected.kind === "movie";
      const local = matchingLibraryItem(title, year, isMovie ? "movie" : "tv");
      const poster = tmdbPoster(details.poster_path);
      const backdrop = tmdbPoster(details.backdrop_path);
      const genres = (details.genres || []).map((genre) => genre.name).filter(Boolean);
      const cast = details.credits && Array.isArray(details.credits.cast)
        ? details.credits.cast.slice(0, 8).map((person) => person.name).filter(Boolean)
        : [];
      const runtime = isMovie
        ? Number(details.runtime || 0)
        : Number((details.episode_run_time || [])[0] || 0);
      const metadata = [
        year,
        isMovie ? (runtime ? runtime + " min" : "") : (runtime ? runtime + " min/episode" : ""),
        Number(details.vote_average) > 0 ? "TMDb " + Number(details.vote_average).toFixed(1) + "/10" : ""
      ].filter(Boolean);
      page.innerHTML = '<div>' +
        '<button class="button title-back-button" data-action="title-back">← Back to ' +
        escapeHtml(backLabel) + '</button>' +
        '<section class="title-detail-hero" style="' +
        (backdrop ? 'background-image:linear-gradient(90deg,var(--bg) 5%,color-mix(in srgb,var(--bg) 85%,transparent) 58%,transparent),url(\'' +
          escapeHtml(backdrop) + '\')' : "") + '">' +
        '<div class="title-detail-art">' + (poster
          ? '<img src="' + escapeHtml(poster) + '" alt="" referrerpolicy="no-referrer">'
          : '<div class="tmdb-no-artwork title-no-artwork">No artwork available</div>') + '</div>' +
        '<div class="title-detail-copy"><div class="muted">' +
        (isMovie ? "Movie" : "TV series") + ' · TMDb</div><h1>' + escapeHtml(title) + '</h1>' +
        '<div class="title-detail-meta">' + metadata.map((value) =>
          '<span>' + escapeHtml(value) + '</span>').join("") + '</div>' +
        (genres.length ? '<div class="title-detail-genres">' + genres.map((genre) =>
          '<span>' + escapeHtml(genre) + '</span>').join("") + '</div>' : "") +
        (details.overview ? '<p class="title-detail-overview">' +
          escapeHtml(details.overview) + '</p>' : '<p class="title-detail-overview">No description is available.</p>') +
        '<div class="title-detail-actions">' +
        (local ? '<button class="button button-primary" data-play="' + escapeHtml(local.id) +
          '">Play your source</button>' :
          '<button class="button button-primary" data-nav="add">Add an authorized source</button>') +
        '<button class="button" data-tmdb-kind="' + selected.kind +
          '" data-tmdb-id="' + selected.id + '" data-tmdb-title="' + escapeHtml(title) +
          '">Where to watch</button></div>' +
        (cast.length ? '<div class="title-detail-cast"><strong>Cast</strong><span>' +
          cast.map(escapeHtml).join(" · ") + '</span></div>' : "") +
        '<p class="provider-attribution">Metadata and provider availability are provided by TMDb. ' +
        'Availability is informational and does not provide playback rights. Play is available only for a matching source in your library.</p>' +
        '</div></section></div>';
    } catch (error) {
      page.innerHTML = '<div><button class="button title-back-button" ' +
        'data-action="title-back">← Back to ' + escapeHtml(backLabel) +
        '</button><div class="empty-state">' +
        '<strong>Could not load title details</strong>' + escapeHtml(error.message) +
        '<br><button class="button button-primary button-small" data-action="retry-view">Try again</button></div></div>';
    }
  }

  async function renderTmdbCategory(type, append) {
    const region = $("#tmdb-catalog-region");
    if (!region) return;
    const requestedRoute = state.route;
    if (!state.providers.tmdbEnabled) {
      region.innerHTML = '<section class="content-section"><div class="section-heading">' +
        '<div><h2>Explore ' + (type === "movie" ? "movies" : "TV shows") +
        '</h2><p>Turn on TMDb in Provider settings to browse matching metadata here.</p></div>' +
        '<button class="button button-small" data-nav="providers">Provider settings</button></div></section>';
      return;
    }
    if (!state.providers.tmdbToken.trim()) {
      region.innerHTML = '<section class="content-section"><div class="section-heading">' +
        '<div><h2>Explore ' + (type === "movie" ? "movies" : "TV shows") +
        '</h2><p>Add a TMDb read token in Provider settings to show descriptions and artwork in this category.</p></div>' +
        '<button class="button button-small" data-nav="providers">Set up metadata</button></div></section>';
      return;
    }
    const page = append ? state.tmdbBrowsePage + 1 : 1;
    const query = state.tmdbBrowseQuery.trim();
    const endpoint = query
      ? "search/" + type + "?query=" + encodeURIComponent(query) +
        "&include_adult=false&page=" + page
      : "trending/" + type + "/week?page=" + page;
    try {
      const data = await tmdbRequest(endpoint);
      if (state.route !== requestedRoute) return;
      const results = (data.results || []).map((item) => Object.assign({}, item, {
        media_type: type === "tv" ? "tv" : "movie"
      }));
      state.tmdbBrowseItems = append
        ? state.tmdbBrowseItems.concat(results)
        : results;
      state.tmdbBrowsePage = page;
      const cards = state.tmdbBrowseItems.map((item, index) =>
        tmdbCard(item, index, type)).join("");
      region.innerHTML = '<section class="content-section tmdb-category-section">' +
        '<div class="section-heading"><div><h2>Explore ' +
        (type === "movie" ? "movies" : "TV shows") +
        '</h2><p>Metadata and artwork from TMDb. Playback uses sources in your library.</p></div></div>' +
        '<form id="tmdb-category-form" class="provider-search-form">' +
        '<input name="query" type="search" value="' + escapeHtml(query) +
        '" placeholder="Search ' + (type === "movie" ? "movies" : "TV shows") +
        '" aria-label="Search titles">' +
        '<button class="button button-primary button-small">Search</button></form>' +
        (cards ? '<div class="media-grid">' + cards + '</div>' :
          '<div class="empty-state"><strong>No titles found</strong><p>Try another search.</p></div>') +
        (data.total_pages > page ? '<div class="provider-more"><button class="button" data-action="tmdb-category-more">Load more</button></div>' : "") +
        '<p class="provider-attribution">This product uses the TMDB API but is not endorsed or certified by TMDB. Provider availability links to the service; it is not a playable stream.</p></section>';
    } catch (error) {
      region.innerHTML = '<section class="content-section"><div class="section-heading"><div><h2>Explore ' +
        (type === "movie" ? "movies" : "TV shows") +
        '</h2><p>Could not load TMDb: ' + escapeHtml(error.message) +
        '</p></div><button class="button button-small" data-action="retry-view">Retry</button></div></section>';
    }
  }

  function jamendoTrackCard(track, index) {
    const audio = httpsUrl(track.audio, ["jamendo.com"]);
    if (!audio || !track.license_ccurl) return "";
    const image = httpsUrl(track.album_image, ["jamendo.com"]);
    const trackUrl = httpsUrl(track.shareurl, ["jamendo.com"]);
    const license = text(track.license_ccurl).replace(/^http:/i, "https:");
    const licenseUrl = httpsUrl(license, ["creativecommons.org"]);
    const attribution = "“" + text(track.name) + "” by " + text(track.artist_name);
    return '<article class="media-card music-track-card" style="--stagger:' +
      Math.min(index, 16) + '">' +
      (image ? '<img class="provider-poster" src="' + escapeHtml(image) +
        '" alt="" loading="lazy" referrerpolicy="no-referrer">' : "") +
      '<div class="card-body"><h3 class="card-title">' + escapeHtml(track.name) +
      '</h3><div class="card-meta"><span>' + escapeHtml(track.artist_name) +
      '</span><span>' + formatTime(Number(track.duration) || 0) + '</span></div>' +
      '<audio class="jamendo-audio" controls preload="none" src="' + escapeHtml(audio) +
      '" aria-label="Play ' + escapeHtml(attribution) + '"></audio>' +
      '<p class="license-attribution">' +
      (trackUrl ? '<a href="' + escapeHtml(trackUrl) +
        '" target="_blank" rel="noopener noreferrer">' + escapeHtml(attribution) + '</a>' :
        escapeHtml(attribution)) +
      (licenseUrl ? ' · <a href="' + escapeHtml(licenseUrl) +
        '" target="_blank" rel="noopener noreferrer">License</a>' : "") +
      '</p></div></article>';
  }

  function renderProviderSettings() {
    const settings = state.providers;
    $("#page-content").innerHTML = '<div><div class="page-heading"><div>' +
      '<h1>Provider settings</h1>' +
      '<div class="muted">Keys are stored in this browser only and are sent directly to the selected provider.</div></div></div>' +
      '<form id="provider-settings-form" class="provider-settings">' +
      '<section class="provider-setting-card"><h2>TMDb · movies and television</h2>' +
      '<label class="provider-toggle"><input name="tmdbEnabled" type="checkbox" ' +
      (settings.tmdbEnabled ? "checked" : "") + '> Enable discovery and title metadata</label>' +
      '<label>API read access token<input name="tmdbToken" type="password" autocomplete="off" value="' +
      escapeHtml(settings.tmdbToken) + '" placeholder="Paste your TMDb API read token"></label>' +
      '<label>Availability region<input name="region" maxlength="2" value="' +
      escapeHtml(settings.region) + '" placeholder="US"></label>' +
      '<p class="provider-attribution">TMDb offers metadata, artwork, and provider availability, not video streams. ' +
      'Availability links to JustWatch/provider information. This product uses the TMDB API but is not endorsed or certified by TMDB.</p></section>' +
      '<section class="provider-setting-card"><h2>Jamendo · music</h2>' +
      '<label class="provider-toggle"><input name="jamendoEnabled" type="checkbox" ' +
      (settings.jamendoEnabled ? "checked" : "") + '> Enable Creative Commons music catalog</label>' +
      '<label>API client ID<input name="jamendoClientId" type="password" autocomplete="off" value="' +
      escapeHtml(settings.jamendoClientId) + '" placeholder="Your Jamendo client ID"></label>' +
      '<p class="provider-attribution">Search and stream available tracks with non-commercial Creative Commons licenses. ' +
      'Track attribution and license are displayed; downloads are not offered.</p></section>' +
      '<section class="provider-setting-card"><h2>Supported stream sources</h2>' +
      '<p>StreamFlow accepts direct media URLs and public M3U/JSON catalog feeds that you are authorized to use. ' +
      'Torrent/debrid scraping, DRM or paywall bypass, and protected stream extraction are not supported. ' +
      'A metadata listing or provider availability result does not grant playback access.</p></section>' +
      '<section class="provider-setting-card"><h2>Library cleanup</h2>' +
      '<p>Imported a huge provider list that does not play in your region ' +
      '(for example Pluto TV)? Remove every imported title at once, or open ' +
      'a title and use the \u00d7 button beside a source to remove just that source.</p>' +
      '<button type="button" class="button" data-action="clear-imported">' +
      'Remove all imported titles</button></section>' +
      '<div class="provider-form-actions"><button class="button button-primary">Save provider settings</button>' +
      '<span class="form-status" role="status"></span></div></form></div>';
  }

  async function showTmdbAvailability(kind, id, title) {
    const modal = $("#provider-info-modal");
    const body = $("#provider-info-content");
    body.innerHTML = '<h2 id="provider-info-title">Streaming availability</h2><p class="muted">' +
      escapeHtml(title) + '</p><div class="empty-state">Loading provider availability…</div>';
    modal.classList.add("open");
    modal.setAttribute("aria-hidden", "false");
    try {
      const region = text(state.providers.region).toUpperCase();
      const data = await cachedTmdbRequest(
        state.tmdbAvailabilityCache,
        kind + ":" + id + ":" + region,
        kind + "/" + encodeURIComponent(id) + "/watch/providers"
      );
      const country = (data.results || {})[region];
      let providers = "";
      if (country) {
        const groups = [
          ["Included with subscription", country.flatrate],
          ["Free", country.free],
          ["Rent", country.rent],
          ["Buy", country.buy]
        ].filter((entry) => Array.isArray(entry[1]) && entry[1].length);
        providers = groups.map((group) => '<section class="availability-group"><h3>' +
          escapeHtml(group[0]) + '</h3><p>' +
          group[1].map((provider) => escapeHtml(provider.provider_name)).join(", ") +
          '</p></section>').join("");
      }
      const external = country && httpsUrl(country.link, ["themoviedb.org", "justwatch.com"]);
      body.innerHTML = '<h2 id="provider-info-title">Streaming availability</h2><p class="muted">' +
        escapeHtml(title) + ' · Region: ' +
        escapeHtml(region) + '</p>' + (providers || '<p>No provider listings were returned for this region.</p>') +
        (external ? '<a class="button button-primary button-small" href="' +
          escapeHtml(external) + '" target="_blank" rel="noopener noreferrer">Open availability details</a>' : "") +
        '<p class="provider-attribution">Availability data provided through TMDb and <a href="https://www.justwatch.com/" target="_blank" rel="noopener noreferrer">JustWatch</a>. ' +
        'These are provider listings, not direct playback URLs. To play in StreamFlow, add a direct source you are authorized to use.</p>';
    } catch (error) {
      body.innerHTML = '<h2 id="provider-info-title">Streaming availability</h2><p>' +
        escapeHtml(title) + '</p><p>' +
        escapeHtml(error.message) + '</p>';
    }
  }

  function closeProviderInfo() {
    const modal = $("#provider-info-modal");
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
  }

  function renderAddStream() {
    state.providerAdditionalUrls = [];
    const publicSourceRows = QUICK_CATALOG_PRESETS.concat(ADDITIONAL_PUBLIC_SOURCES).map((source) => {
      const feedLinks = [source.url].concat(source.additionalUrls || [])
        .filter(Boolean).map((url, index) =>
          '<a href="' + escapeHtml(url) + '" target="_blank" rel="noopener noreferrer">Feed ' +
          (index + 1) + '</a>').join("");
      return '<article class="public-source-row"><div><strong>' +
        escapeHtml(source.label) + '</strong><span>' + escapeHtml(source.format || "M3U · user-provided feed") +
        '</span><small>' + escapeHtml(source.sourceNote || "") + '</small></div>' +
        '<div class="public-source-links"><a href="' + escapeHtml(source.sourcePage || source.url || "#") +
        '" target="_blank" rel="noopener noreferrer">Source</a>' + feedLinks + '</div></article>';
    }).join("");
    $("#page-content").innerHTML = '<div><div class="page-heading"><div>' +
      '<h1>Add a stream</h1>' +
      '<div class="muted">Import a catalog feed, or add a single direct stream.</div></div></div>' +
      '<section class="content-section"><h2>Import provider catalog</h2>' +
      '<p class="form-help">Paste a public HTTPS M3U playlist URL or JSON feed URL. The library has no fixed item-count limit; practical capacity depends on available memory and disk space. Very large imports can take time to parse and save. The provider must allow browser CORS. Parsed feeds are cached in IndexedDB for 12 hours; use Refresh Feed to bypass the cache. Provider web pages and login portals are not supported; cookies and login credentials are not used.</p>' +
      '<form id="provider-form" class="node-form media-form provider-form">' +
      '<label class="form-wide">Provider feed URL<input name="feedUrl" required type="url" placeholder="https://provider.example/catalog.m3u"></label>' +
      '<div class="quick-catalogs form-wide"><strong>Quick-Add Free Public Catalogs</strong>' +
      '<p class="form-help">Preset feeds are third-party channel lists; availability and viewing rights vary by region. Check provider terms and only play streams you are authorized to use.</p>' +
      '<div class="quick-catalog-buttons">' + QUICK_CATALOG_PRESETS.map((preset) =>
        '<button class="button button-small" type="button" data-provider-preset="' +
        escapeHtml(preset.id) + '">' +
        escapeHtml(preset.label) + '</button>').join("") + '</div></div>' +
      '<details class="public-source-directory form-wide" open><summary>Verified public source directory</summary>' +
      '<div class="public-source-list">' + publicSourceRows + '</div>' +
      '<p class="form-help">Also supported: browser-accessible M3U playlists, JSON feeds with title and URL fields, and direct HLS, non-DRM DASH, MP4/WebM, or browser-supported audio URLs. The list is curated, not exhaustive. Public listing does not guarantee that a stream is authorized, available, or playable in your region.</p></details>' +
      '<p class="form-help form-wide">M3U entries are categorized from their group/title metadata; JSON feeds may return an array or an <code>items</code> array with title and URL fields. This imports a snapshot; re-import to check for new entries. Duplicate media URLs are skipped. The backend does not store the feed URL; the browser keeps it with parsed entries in IndexedDB for 12 hours. Imported media URLs are saved locally, and tokens embedded in URLs are used as supplied.</p>' +
      '<div class="form-actions form-wide"><button class="button button-primary" type="submit">Import catalog</button>' +
      '<button class="button" type="button" data-action="refresh-provider-feed">Refresh Feed</button>' +
      '<span class="form-status" role="status" aria-live="polite"></span></div></form></section>' +
      '<section class="content-section"><h2>Add one stream manually</h2>' +
      '<form id="media-form" class="node-form media-form">' +
      '<label>Title<input name="title" required maxlength="160" placeholder="A name for this stream"></label>' +
      '<label>Direct media URL<input name="url" required type="url" placeholder="https://example.org/video.m3u8"></label>' +
      '<p class="form-help">Use a direct media URL: HLS (.m3u8), non-DRM DASH (.mpd), MP4/WebM, or browser-supported audio. Plex and other watch-page links require their own sign-in/player; for in-app playback use an authorized direct-play URL from your server. StreamFlow does not extract protected or login-only streams.</p>' +
      '<label>Type<select name="type"><option value="movie">Movie</option><option value="series">Series episode</option><option value="live">Live TV</option><option value="sports">Sports</option><option value="music">Music</option></select></label>' +
      '<div class="episode-fields" hidden><label>Series name<input name="seriesId" maxlength="160" placeholder="Optional grouping name"></label>' +
      '<label>Season<input name="season" type="number" min="0" max="999" value="1"></label>' +
      '<label>Episode<input name="episode" type="number" min="0" max="999" value="1"></label></div>' +
      '<label>Genre<input name="genre" maxlength="80" placeholder="Optional"></label>' +
      '<label>Year<input name="year" maxlength="20" placeholder="Optional"></label>' +
      '<label>Resolution<input name="resolution" maxlength="32" placeholder="Optional"></label>' +
      '<label>Poster URL<input name="posterUrl" type="url" placeholder="Optional https:// image URL"></label>' +
      '<label>Description<textarea name="description" rows="3" maxlength="4000" placeholder="Optional"></textarea></label>' +
      '<div class="form-actions"><button class="button button-primary" type="submit">Add to my library</button>' +
      '<span class="form-status" role="status" aria-live="polite"></span></div></form></section></div>';
  }

  function safeRemoteUrl(value, httpsOnly) {
    try {
      const url = new URL(String(value || "").trim());
      if ((httpsOnly && url.protocol !== "https:") ||
          (!httpsOnly && url.protocol !== "https:" && url.protocol !== "http:") ||
          url.username || url.password) return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }

  function feedAttribute(line, name) {
    const match = line.match(new RegExp("(?:^|\\s)" + name + '="([^"]*)"', "i"));
    return match ? match[1].trim() : "";
  }

  function inferredMediaType(typeHint, group, title) {
    const value = (String(typeHint || "") + " " + String(group || "") + " " +
      String(title || "")).toLowerCase();
    if (/sport|football|basketball|tennis/.test(value)) return "sports";
    if (/music|concert|radio/.test(value)) return "music";
    if (/series|episode|tv show|television show|season/.test(value) ||
        /\bS\d{1,2}\s*E\d{1,3}\b/i.test(title) ||
        /\b\d{1,2}x\d{1,3}\b/i.test(title)) return "series";
    if (/movie|movies|film|cinema|vod/.test(value)) return "movie";
    return "live";
  }

  function episodeMetadata(title, type, suppliedSeries) {
    const match = String(title || "").match(
      /^(.*?)\s*(?:[-._ ]+)?S(\d{1,2})\s*E(\d{1,3})\b/i) ||
      String(title || "").match(/^(.*?)\s+(\d{1,2})x(\d{1,3})\b/i);
    if (type !== "series") return { seriesId: "", season: 0, episode: 0 };
    if (!match) {
      return { seriesId: String(suppliedSeries || title || "").slice(0, 160), season: 0, episode: 0 };
    }
    return {
      seriesId: String(suppliedSeries || match[1] || title).trim().slice(0, 160),
      season: Number(match[2]),
      episode: Number(match[3])
    };
  }

  function normalizeFeedItem(entry, defaults) {
    const source = entry && typeof entry === "object" ? entry : {};
    const fallback = defaults || {};
    const title = String(source.title || source.name || source["tvg-name"] ||
      fallback.title || "").trim();
    const url = safeRemoteUrl(source.url || source.stream_url ||
      source.streamUrl || source.directUrl || source.link, false);
    if (!title || !url) return null;

    const group = String(source.genre || source.group || source.groupTitle ||
      source["group-title"] || fallback.group || "").trim().slice(0, 80);
    let type = inferredMediaType(source.type || source.kind ||
      source["tvg-type"] || fallback.type, group, title);
    if (type === "live" &&
        /\.(mp4|m4v|mkv|mov|avi|webm|mpg)$/i.test(new URL(url).pathname)) {
      type = "movie";
    }
    const episode = episodeMetadata(title, type,
      source.seriesId || source.series || source.series_name);
    const posterUrl = safeRemoteUrl(source.posterUrl || source.poster ||
      source.logo || source.cover || source["tvg-logo"], false);
    return {
      title: title.slice(0, 160),
      url: url,
      type: type,
      genre: group,
      year: String(source.year || "").slice(0, 20),
      resolution: String(source.resolution || "").slice(0, 32),
      description: String(source.description || source.plot || "").slice(0, 4000),
      posterUrl: posterUrl,
      seriesId: episode.seriesId,
      season: Number.isInteger(Number(source.season)) && source.season != null
        ? Math.max(0, Math.min(999, Number(source.season))) : episode.season,
      episode: Number.isInteger(Number(source.episode)) && source.episode != null
        ? Math.max(0, Math.min(999, Number(source.episode))) : episode.episode
    };
  }

  async function parseM3U(content, onProgress) {
    const lines = content.split(/\r?\n/);
    const firstLine = lines.find((line) => line.trim());
    if (!firstLine || !firstLine.trim().toUpperCase().startsWith("#EXTM3U")) {
      throw new Error("The URL did not return a standard M3U playlist.");
    }
    const items = [];
    let skipped = 0;
    let metadata = null;
    for (let start = 0; start < lines.length; start += M3U_PARSE_CHUNK_LINES) {
      const end = Math.min(start + M3U_PARSE_CHUNK_LINES, lines.length);
      for (let index = start; index < end; index += 1) {
        const line = lines[index].trim();
        if (!line) continue;
        if (line.toUpperCase().startsWith("#EXTINF:")) {
          let quoted = false;
          let comma = -1;
          for (let i = 0; i < line.length; i += 1) {
            if (line[i] === '"') quoted = !quoted;
            else if (line[i] === "," && !quoted) {
              comma = i;
              break;
            }
          }
          const header = comma >= 0 ? line.slice(0, comma) : line;
          metadata = {
            title: comma >= 0 ? line.slice(comma + 1).trim() : feedAttribute(header, "tvg-name"),
            group: feedAttribute(header, "group-title"),
            type: feedAttribute(header, "tvg-type"),
            logo: feedAttribute(header, "tvg-logo"),
            series: feedAttribute(header, "series")
          };
          continue;
        }
        if (line[0] === "#" || !metadata) continue;
        const item = normalizeFeedItem({
          title: metadata.title,
          url: line,
          type: metadata.type,
          genre: metadata.group,
          "tvg-logo": metadata.logo,
          series: metadata.series
        }, metadata);
        if (item) {
          items.push(item);
        } else {
          skipped += 1;
        }
        metadata = null;
      }
      if (end < lines.length) {
        if (onProgress) onProgress(end, lines.length);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }
    return { items: items, skipped: skipped };
  }

  function parseJsonFeed(content) {
    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (_) {
      throw new Error("The provider response is neither an M3U playlist nor valid JSON.");
    }
    const records = Array.isArray(parsed) ? parsed :
      (parsed && (Array.isArray(parsed.items) ? parsed.items :
        (Array.isArray(parsed.streams) ? parsed.streams : null)));
    if (!records) {
      throw new Error("JSON feeds must be an array or contain an items or streams array.");
    }
    let skipped = 0;
    const items = records.map((entry) => normalizeFeedItem(entry, null))
      .filter((entry) => {
        if (entry) return true;
        skipped += 1;
        return false;
      });
    return { items: items, skipped: skipped };
  }

  function normalizeProviderFeedUrl(rawUrl) {
    const url = safeRemoteUrl(rawUrl, true);
    if (!url) throw new Error("Enter a public HTTPS feed URL without embedded credentials.");
    const parsedUrl = new URL(url);
    const host = parsedUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (host === "localhost" || host.indexOf(".") < 0 ||
        /\.(localhost|local|internal|lan|home)$/.test(host) ||
        host.indexOf(":") >= 0 || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
      throw new Error("Use a public HTTPS hostname for the provider feed.");
    }
    return url;
  }

  function openProviderFeedDatabase() {
    if (!window.indexedDB) {
      return Promise.reject(new Error("This browser does not support IndexedDB feed caching."));
    }
    if (!state.feedCacheDbPromise) {
      const requestPromise = new Promise((resolve, reject) => {
        const request = window.indexedDB.open(FEED_CACHE_DATABASE, 1);
        request.onupgradeneeded = () => {
          const database = request.result;
          if (!database.objectStoreNames.contains(FEED_CACHE_STORE)) {
            database.createObjectStore(FEED_CACHE_STORE, { keyPath: "url" });
          }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error(
          "Could not open the local IndexedDB feed cache: " +
          (request.error ? request.error.message : "unknown database error")
        ));
        request.onblocked = () => reject(new Error(
          "The local feed cache is blocked by another open StreamFlow tab. Close other tabs and retry."
        ));
      });
      state.feedCacheDbPromise = requestPromise.catch((error) => {
        state.feedCacheDbPromise = null;
        throw error;
      });
    }
    return state.feedCacheDbPromise;
  }

  async function getCachedProviderFeed(url) {
    const database = await openProviderFeedDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(FEED_CACHE_STORE, "readwrite");
      const store = transaction.objectStore(FEED_CACHE_STORE);
      let cached = null;
      const request = store.get(url);
      request.onsuccess = () => {
        const record = request.result;
        if (record && Array.isArray(record.items) &&
            Number(record.expiresAt) > Date.now()) {
          cached = record;
        } else if (record) {
          store.delete(url);
        }
      };
      transaction.oncomplete = () => resolve(cached);
      transaction.onerror = () => reject(new Error(
        "Could not read the IndexedDB feed cache: " +
        (transaction.error ? transaction.error.message : "unknown database error")
      ));
      transaction.onabort = () => reject(new Error(
        "The IndexedDB feed cache read was interrupted."
      ));
    });
  }

  async function cacheProviderFeed(url, parsed) {
    const database = await openProviderFeedDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(FEED_CACHE_STORE, "readwrite");
      transaction.objectStore(FEED_CACHE_STORE).put({
        url: url,
        items: parsed.items,
        skipped: parsed.skipped,
        cachedAt: Date.now(),
        expiresAt: Date.now() + FEED_CACHE_TTL_MS
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(new Error(
        "Could not save this feed to IndexedDB: " +
        (transaction.error ? transaction.error.message : "storage may be full")
      ));
      transaction.onabort = () => reject(new Error(
        "Saving this feed to IndexedDB was interrupted."
      ));
    });
  }

  async function loadParsedProviderFeed(rawUrl, forceRefresh, onProgress) {
    const url = normalizeProviderFeedUrl(rawUrl);
    if (!forceRefresh) {
      const cached = await getCachedProviderFeed(url);
      if (cached) {
        return {
          items: cached.items,
          skipped: Number(cached.skipped) || 0,
          cacheHit: true
        };
      }
    }
    const content = await fetchProviderFeed(url);
    const cleanContent = content.replace(/^\uFEFF/, "").trim();
    const parsed = cleanContent.toUpperCase().startsWith("#EXTM3U")
      ? await parseM3U(cleanContent, onProgress)
      : parseJsonFeed(cleanContent);
    await cacheProviderFeed(url, parsed);
    return { items: parsed.items, skipped: parsed.skipped, cacheHit: false };
  }

  async function fetchProviderFeed(rawUrl) {
    const url = normalizeProviderFeedUrl(rawUrl);
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(url, {
        mode: "cors",
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        signal: controller.signal
      });
      if (!response.ok) throw new Error("Provider feed returned HTTP " + response.status + ".");
      const declaredLength = Number(response.headers.get("content-length") || 0);
      if (declaredLength > 5 * 1024 * 1024) {
        throw new Error("Provider feed is larger than the 5 MB import limit.");
      }
      if (!response.body || !response.body.getReader) {
        throw new Error("This browser cannot safely read the provider feed.");
      }
      const reader = response.body.getReader();
      const chunks = [];
      let totalBytes = 0;
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        totalBytes += chunk.value.byteLength;
        if (totalBytes > 5 * 1024 * 1024) {
          await reader.cancel();
          throw new Error("Provider feed is larger than the 5 MB import limit.");
        }
        chunks.push(chunk.value);
      }
      return await new Blob(chunks).text();
    } finally {
      window.clearTimeout(timeout);
    }
  }

  async function submitProviderFeed(form, additionalUrls, forceRefresh) {
    const fields = new FormData(form);
    const status = $(".form-status", form);
    const submit = $('button[type="submit"]', form);
    const refresh = $('[data-action="refresh-provider-feed"]', form);
    submit.disabled = true;
    if (refresh) refresh.disabled = true;
    const feedUrls = [fields.get("feedUrl")].concat(additionalUrls || []).filter(Boolean);
    const result = { items: [], skipped: 0, cachedFeeds: 0, refreshedFeeds: 0 };
    try {
      for (let feedIndex = 0; feedIndex < feedUrls.length; feedIndex += 1) {
        status.textContent = (forceRefresh ? "Refreshing" : "Checking local cache for") +
          " catalog " + (feedIndex + 1) + " of " + feedUrls.length + "…";
        const parsed = await loadParsedProviderFeed(feedUrls[feedIndex],
          Boolean(forceRefresh), (line, total) => {
            status.textContent = "Parsing catalog " + (feedIndex + 1) + " of " +
              feedUrls.length + "… " + line.toLocaleString() + " / " +
              total.toLocaleString() + " lines";
          });
        if (parsed.cacheHit) {
          result.cachedFeeds += 1;
          status.textContent = "Using cached catalog " + (feedIndex + 1) +
            " of " + feedUrls.length + "…";
        } else {
          result.refreshedFeeds += 1;
          status.textContent = "Feed " + (feedIndex + 1) + " of " +
            feedUrls.length + " parsed and cached for 12 hours…";
        }
        result.items.push.apply(result.items, parsed.items);
        result.skipped += parsed.skipped;
      }
      if (!result.items.length) {
        throw new Error("No usable direct media URLs were found in this feed.");
      }
      status.textContent = "Importing " + result.items.length + " entries…";
      const imported = await api("/api/v1/catalog/import", {
        method: "POST",
        body: { items: result.items }
      });
      state.route = "home";
      await renderPage();
      if (imported.imported === 0) {
        showToast("No new entries; " + imported.duplicates +
          " were already in your library" +
          (forceRefresh ? ". Feed cache refreshed." : "."));
      } else {
        showToast("Imported " + imported.imported + " media entries" +
          (imported.duplicates ? "; skipped " + imported.duplicates + " duplicates" : "") +
          (result.skipped ? "; skipped " + result.skipped + " unsupported entries" : "") +
          (forceRefresh ? "; feed cache refreshed." : "."));
      }
    } catch (error) {
      status.textContent = error.name === "AbortError"
        ? "Provider feed request timed out after 15 seconds."
        : error.name === "TypeError"
          ? "Your browser could not read this feed. It may lack an Access-Control-Allow-Origin (CORS) header, or be blocked by network/redirect policy. Use a CORS-enabled feed or ask the provider to allow browser access."
        : error.message;
      submit.disabled = false;
      if (refresh) refresh.disabled = false;
    }
  }

  function hasDirectMediaExtension(url) {
    try {
      return /\.(m3u8|mpd|mp4|m4v|webm|ogv|mp3|m4a|aac|ogg|opus|wav)$/i
        .test(new URL(url).pathname);
    } catch (_) {
      return false;
    }
  }

  function isAudioSource(source) {
    if (text(source.protocol).toLowerCase() === "audio") return true;
    try {
      return /\.(mp3|m4a|aac|ogg|opus|wav)$/i.test(new URL(source.url).pathname);
    } catch (_) {
      return false;
    }
  }

  function isPlexWatchPage(url) {
    try {
      const host = new URL(url).hostname.toLowerCase();
      return (host === "plex.tv" || host.endsWith(".plex.tv")) &&
        !hasDirectMediaExtension(url);
    } catch (_) {
      return false;
    }
  }

  function streamFormat(source) {
    const protocol = text(source.protocol).toLowerCase();
    if (protocol === "hls" || /\.m3u8$/i.test(new URL(source.url).pathname)) return "hls";
    if (protocol === "dash" || /\.mpd$/i.test(new URL(source.url).pathname)) return "dash";
    return "native";
  }

  function showPlayerBanner(message, withVlc, withOpenSource) {
    const banner = $("#player-banner");
    if (!banner) return;
    banner.innerHTML = '<span>' + escapeHtml(message) + '</span>' +
      (withOpenSource ? '<button data-action="open-source">Open source page</button>' : "") +
      (withVlc && !BROWSER_BACKEND ? '<button data-action="open-vlc">Open in VLC</button>' : "");
    banner.classList.add("show");
  }

  // Some public test streams (Akamai's bbb_30fps DASH demo) have
  // resolution/bitrate/frame-counter text burned into the video
  // frames themselves. It is not an app overlay, so the only way to
  // hide it is to play a clean mirror of the same title instead.
  function isStatsSource(source) {
    return /bbb_30fps|testpic/i.test(text(source && source.url));
  }

  // Asks before anything is deleted. Resolves to true only for the red
  // button; Cancel, Escape and a click outside all keep everything.
  function askConfirm(title, message, confirmLabel) {
    answerConfirm(false);
    const dialog = $("#confirm-dialog");
    $("#confirm-title").textContent = title;
    $("#confirm-message").textContent = message;
    $("#confirm-accept").textContent = confirmLabel;
    hideTooltip();
    dialog.showModal();
    return new Promise((resolve) => { state.confirmAnswer = resolve; });
  }

  // The browser reports "close" late, so the answer comes from the button
  // itself. Otherwise it could reach a question that was asked in between.
  function answerConfirm(accepted) {
    const resolve = state.confirmAnswer;
    state.confirmAnswer = null;
    if (resolve) resolve(accepted);
  }

  async function removePlayerSource(sourceId) {
    const item = state.playerMedia;
    const source = state.playerSources.find((entry) => entry.id === sourceId);
    if (!item || !source) return;
    if (state.playerSources.length <= 1) {
      return removePlayerTitle();
    }
    if (!await askConfirm("Remove this source?", "“" + source.name + "” will no longer be offered for “" +
        item.title + "”. Its other sources stay.", "Remove source")) return;
    try {
      const result = await api("/api/v1/stream/" + encodeURIComponent(item.id) +
        "/sources/" + encodeURIComponent(sourceId), { method: "DELETE" });
      const wasSelected = state.selectedSourceId === sourceId;
      state.playerSources = result.sources || [];
      renderSourceRail();
      showToast("Source removed.");
      if (wasSelected) {
        const next = state.playerSources.find((entry) => entry.online);
        if (next) mountPlayerSource(next, currentVideoTime());
      }
    } catch (error) { showToast(error.message, "error"); }
  }

  async function removePlayerTitle() {
    const item = state.playerMedia;
    if (!item) return;
    if (!await askConfirm("Remove this title?", "“" + item.title + "” and all its sources will be removed from your library. " +
        "This cannot be undone.", "Remove title")) return;
    try {
      await api("/api/v1/media/" + encodeURIComponent(item.id),
        { method: "DELETE" });
      state.playerMedia = null;
      delete state.progress[item.id];
      saveProgress();
      closePlayer();
      showToast("Removed \"" + item.title + "\" from your library.");
      await renderPage();
    } catch (error) { showToast(error.message, "error"); }
  }

  function setLoading(on) {
    const stage = $("#video-stage");
    if (stage) stage.classList.toggle("loading", on);
  }

  function renderSourceRail() {
    const rail = $("#source-list");
    if (!rail) return;
    const remote = state.playerMedia && state.playerMedia.remote;
    rail.innerHTML = state.playerSources.map((source) => {
      const selected = source.id === state.selectedSourceId;
      return '<div class="source-row ' + (selected ? "selected " : "") + (source.online ? "" : "offline") +
        '"><span class="source-dot"></span><button data-source-select="' + escapeHtml(source.id) + '" ' +
        (source.online ? "" : "disabled") + (selected ? ' aria-current="true"' : "") + '><span class="source-name">' +
        escapeHtml(source.name) + '</span><span class="source-meta">' + escapeHtml(source.protocol) + ' · ' +
        (selected ? "playing" : source.online ? "available" : "not responding") + '</span></button>' +
        (remote ? "<span></span>" : '<button class="icon-button" data-source-remove="' + escapeHtml(source.id) +
          '" data-tip="Remove source" aria-label="Remove source ' + escapeHtml(source.name) + '">' +
          icon("close") + '</button>') + '</div>';
    }).join("") || '<p class="muted">No sources for this title.</p>';
    const count = $("#source-count");
    if (count) count.textContent = "Sources " + state.playerSources.length;
  }

  // Titles to offer after this one: same genre first, then same type.
  function upNext(item) {
    const pool = groupSeries(state.catalog).filter((entry) => entry.id !== item.id &&
      !(item.seriesId && entry.seriesId === item.seriesId) && entry.genre !== "Broadcast");
    const archive = item.remote ? Array.from(state.remoteItems.values()).filter((entry) =>
      !entry.parentId && entry.id !== item.id && entry.id !== item.parentId && entry.genre === item.genre) : [];
    const score = (entry) => (entry.genre === item.genre ? 0 : 2) + (entry.type === item.type ? 0 : 1);
    return archive.slice(0, 10).concat(pool.map((entry, index) => ({ entry: entry, index: index }))
      .sort((left, right) => score(left.entry) - score(right.entry) || left.index - right.index)
      .map((ranked) => ranked.entry)).slice(0, 20);
  }

  function sideCard(item, extra) {
    const name = item.episodeCount > 1 ? seriesName(item) : item.title;
    return '<article class="side-card ' + (extra && extra.current ? "current" : "") + '" data-play="' +
      escapeHtml(item.id) + '"' + (extra && extra.current ? ' aria-current="true"' : "") + '>' +
      (extra ? '<span class="episode-number">' + extra.number + '</span>' : "") + renderThumb(item) +
      '<div class="card-text"><h3 class="card-title">' + escapeHtml(name) + '</h3>' +
      (extra ? "" : cardMeta(item)) + '</div></article>';
  }

  function episodeList() {
    const current = state.playerMedia.id;
    return state.seriesEpisodes.map((episode, index) => {
      const full = episode.remote ? episode : state.catalog.find((item) => item.id === episode.id) || episode;
      const short = text(full.title).replace(/^.*?\bS\d{1,2}\s*E\d{1,3}\b[\s:–-]*/i, "") || "Episode " + (index + 1);
      return sideCard(Object.assign({}, full, { title: short }), { number: index + 1, current: episode.id === current });
    }).join("");
  }

  function neighbour(step) {
    const index = state.seriesEpisodes.findIndex((episode) => episode.id === state.playerMedia.id);
    return index < 0 ? null : state.seriesEpisodes[index + step] || null;
  }

  function renderPlayer() {
    const item = state.playerMedia;
    if (!item) return;
    teardownMedia();
    const selected = state.playerSources.find((source) => source.id === state.selectedSourceId);
    const isAudio = item.type === "music" && !(selected && /hls|dash/i.test(selected.protocol)) ||
      Boolean(selected && isAudioSource(selected));
    const tag = isAudio ? "audio" : "video";
    const poster = posterAddress(item);
    // The still fills the player until the first frame arrives.
    const still = !isAudio && poster && !isLiveItem(item) ? ' poster="' + escapeHtml(poster) + '"' : "";
    const next = upNext(item);
    const following = neighbour(1);
    const previous = neighbour(-1);
    const channel = channelName(item);
    const action = (name, glyph, label) => '<button class="button button-small" data-action="' + name + '">' +
      icon(glyph) + label + '</button>';
    $("#player-card").innerHTML =
      '<div class="video-stage loading" id="video-stage">' +
      (isAudio && poster ? '<div class="audio-art"><img src="' + escapeHtml(poster) +
        '" alt="" referrerpolicy="no-referrer"><img src="' + escapeHtml(poster) +
        '" alt="" referrerpolicy="no-referrer"></div>' : isAudio
        ? '<div class="audio-art"><span class="thumb-blank" style="' + tint(channel + item.title) + '">' + escapeHtml(item.title) + '</span></div>' : "") +
      '<' + tag + ' id="stream-video" playsinline preload="auto"' + still + '></' + tag + '>' +
      '<div class="buffer-overlay"><span class="spinner"></span></div>' +
      '<div id="player-banner" class="player-banner" role="status"></div></div>' + miniBar(item.title, channel) +
      '<div class="watch-info"><h1>' + escapeHtml(item.title) + '</h1><div class="watch-row">' +
      '<div class="watch-origin"><span class="avatar" style="' + tint(channel) + '" aria-hidden="true">' +
      escapeHtml(channel.charAt(0).toUpperCase()) + '</span><div><strong>' + escapeHtml(channel) + '</strong><small>' +
      [item.year, isLiveItem(item) ? "Live" : "", item.resolution].filter(Boolean).map(escapeHtml).join(" · ") +
      '</small></div></div>' + swiper(
      '<button class="button button-small ' + (state.savedIds.has(item.parentId || item.id) ? "saved" : "") +
      '" data-save="' + escapeHtml(item.parentId || item.id) + '" data-save-label>' + saveLabel(item.parentId || item.id) + '</button>' +
      (state.historyCount && !item.remote ? action("history-back", "undo", "Previous title") : "") +
      action("open-source", "external", item.remote ? "Archive page" : "Open link") +
      (BROWSER_BACKEND ? "" : action("open-vlc", "play", "Open in VLC")) +
      (state.playerSources.some(isStatsSource)
        ? action("toggle-stats", "text", state.showStats ? "Hide stats text" : "Show stats text") : "") +
      (String(item.id).startsWith("USR-") ? action("remove-title", "trash", "Remove") : ""), "player-actions") + '</div>' +
      '<div class="watch-about"><strong>' + [item.genre, item.durationSeconds ? clock(item.durationSeconds) : item.duration]
        .filter(Boolean).map(escapeHtml).join(" · ") + '</strong><p>' +
      escapeHtml(item.description || "No description for this title.") + '</p></div></div>' +
      '<aside class="watch-side">' +
      (state.seriesEpisodes.length > 1 ? '<h2 style="margin-bottom:10px">' + (item.type === "music" ? "Tracks" : "Episodes") +
        '</h2><div class="side-list episodes">' + episodeList() + '</div>' : "") +
      '<div class="side-tabs"><button class="filter-chip" data-side="next">Up next</button>' +
      '<button class="filter-chip" data-side="sources" id="source-count">Sources</button></div>' +
      '<div data-side-panel="next" class="side-list">' + next.map((entry) => sideCard(entry)).join("") + '</div>' +
      '<div data-side-panel="sources"><div id="source-list" class="side-list"></div>' +
      (item.remote ? "" : '<form id="mount-form" class="mount-form"><label>Add another direct stream URL' +
        '<input name="url" type="url" required placeholder="https://example.net/video.m3u8"></label>' +
        '<button class="button button-small">Add source</button></form>') + '</div></aside>';
    showSide("next");

    const modal = $("#player-modal");
    showWatchPage(true);
    document.title = item.title + " · StreamFlow";

    state.playerUi = window.SFPlayerUI.mount($("#video-stage"), $("#stream-video"), {
      audio: isAudio,
      live: isLiveItem(item),
      onNext: following ? () => switchEpisode("next") : next.length ? () => playById(next[0].id, true) : null,
      onPrev: previous ? () => switchEpisode("prev") : null,
      onTheatre: (on) => modal.classList.toggle("theatre", on),
      preview: isAudio ? null : window.SFPreview.forSeek(seekPreviewSource(item)),
      isSmall: () => state.mini,
      onMini: toggleMini
    });
    attachVideoEvents();
    renderSourceRail();
    window.SFSwiper.refresh($("#player-card"));
    const current = $(".episodes .current");
    if (current) current.parentElement.scrollTop = current.offsetTop - current.parentElement.offsetTop - 60;
  }

  // The player is closed, full, or "mini": a small box in the corner that
  // keeps playing while the user browses. The video element never moves in
  // the page, only its box changes, so playback does not stop.
  const watchOpen = () => $("#player-modal").classList.contains("open");
  const watchFull = () => watchOpen() && !state.mini;

  // On the full page the sidebar becomes a drawer over the video, and a back
  // button appears next to the menu button.
  function showWatchPage(open) {
    const modal = $("#player-modal");
    const root = $("#sf-app-root");
    const full = open && !state.mini;
    const changed = root.classList.contains("watching") !== full;
    modal.classList.toggle("open", open);
    modal.classList.toggle("mini", open && state.mini);
    modal.setAttribute("aria-hidden", String(!open));
    modal.scrollTop = 0;
    root.classList.toggle("watching", full);
    root.classList.toggle("has-mini", open && state.mini);
    $(".main-shell").inert = full;
    $("#back-button").hidden = !full;
    if (!changed) return;
    setDrawer(false);
    renderNavigation();
    paintAmbient();
    markScrolled();
  }

  // Leaving the player page: a running video shrinks into the corner, and a
  // paused or finished one closes.
  function leavePlayer() {
    const video = $("#stream-video");
    if (!state.playerMedia || !video || video.paused || video.ended) return closePlayer();
    if (document.fullscreenElement) document.exitFullscreen();
    state.mini = true;
    showWatchPage(true);
  }

  // The bars at the top turn to glass only while a page is scrolled under them.
  function markScrolled() {
    const scroller = watchFull() ? $("#player-modal") : $("#page-content");
    $("#sf-app-root").classList.toggle("scrolled", scroller.scrollTop > 6);
  }

  function toggleMini() {
    if (!state.mini) return leavePlayer();
    state.mini = false;
    showWatchPage(true);
  }

  function miniBar(title, note) {
    const button = (action, glyph, label) => '<button class="icon-button" data-action="' + action + '" data-tip="' + label +
      '" aria-label="' + label + '">' + icon(glyph) + '</button>';
    return button("expand-player", "enlarge", "Open full player").replace("icon-button", "icon-button mini-corner mini-expand") +
      button("stop-player", "close", "Close player").replace("icon-button", "icon-button mini-corner mini-close") +
      '<div class="mini-bar"><button class="mini-title" data-action="expand-player" aria-label="Open the full player: ' +
      escapeHtml(title) + '"><strong>' + escapeHtml(title) + '</strong><small>' + escapeHtml(note) + '</small></button>' +
      button("mini-play", "pause", "Play or pause") + '</div>';
  }

  function showWatchSkeleton(title) {
    window.SFPreview.stop();
    teardownMedia();
    $("#player-card").innerHTML = '<div class="video-stage loading"><div class="buffer-overlay"><span class="spinner"></span></div></div>' +
      miniBar(title, "Loading") +
      '<div class="watch-info"><h1>' + escapeHtml(title) + '</h1><div class="watch-row" aria-hidden="true">' +
      '<div class="watch-origin"><span class="sk sk-round"></span><div>' + skLine("130px") + skLine("80px") + '</div></div>' +
      '<div class="player-actions">' + '<span class="sk sk-chip"></span>'.repeat(3) + '</div></div>' +
      '<div class="watch-about" aria-hidden="true">' + skLine("30%") + skLine("94%") + skLine("72%") + '</div></div>' +
      '<aside class="watch-side" aria-hidden="true"><div class="side-tabs">' + '<span class="sk sk-chip"></span>'.repeat(2) +
      '</div><div class="side-list">' + skSideCards(7) + '</div></aside>';
    showWatchPage(true);
  }

  function showSide(name) {
    $$("[data-side]").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.side === name);
      tab.setAttribute("aria-pressed", String(tab.dataset.side === name));
    });
    $$("[data-side-panel]").forEach((panel) => { panel.hidden = panel.dataset.sidePanel !== name; });
  }

  // Records where the current title stopped, here and in the backend stack.
  function leaveCurrentTitle() {
    const item = state.playerMedia;
    if (!item) return Promise.resolve();
    rememberProgress();
    const seconds = currentVideoTime();
    state.playerMedia = null;
    if (item.remote || !(seconds > 5)) return Promise.resolve();
    return api("/api/v1/history/push", {
      method: "POST", body: { id: item.id, progressSeconds: seconds }
    }).then((result) => { state.historyCount = result.count; })
      .catch((error) => showToast(error.message, "error"));
  }

  async function openPlayer(item, rememberPrevious) {
    if (!item || !item.id) return;
    const token = ++state.watchToken;
    if (rememberPrevious === false) rememberProgress();
    else await leaveCurrentTitle();
    showWatchSkeleton(item.title);
    if (!state.catalog.length) await loadLibrary();
    let episodes = [];
    if (item.type === "series" && item.seriesId) {
      try {
        const data = await api("/api/v1/playback/series/" + encodeURIComponent(item.id));
        episodes = data.episodes || [];
        const index = episodes.findIndex((episode) => episode.id === item.id);
        for (let i = 0; i < index; i++) {
          await api("/api/v1/playback/step", { method: "POST", body: { direction: "next" } });
        }
      } catch (error) {
        showToast("Episode navigation is unavailable: " + error.message, "error");
      }
    }
    let sources = item.sources || [];
    try {
      const [sourceData, history] = await Promise.all([
        api("/api/v1/stream/" + encodeURIComponent(item.id) + "/sources"),
        api("/api/v1/history")
      ]);
      sources = sourceData.sources || [];
      state.historyCount = (history.items || []).length;
    } catch (error) {
      showToast("Using catalog sources: " + error.message, "error");
    }
    if (token !== state.watchToken) return;
    startWatching(item, sources, episodes);
  }

  // Archive titles are not in the backend library, so their episodes and
  // sources come straight from the item's file list.
  async function openRemote(media) {
    const token = ++state.watchToken;
    await leaveCurrentTitle();
    if (token !== state.watchToken) return;
    state.playerMedia = null;
    showWatchSkeleton(media.title);
    try {
      const parentId = media.parentId || media.id;
      const parent = state.remoteItems.get(parentId) || Object.assign({}, media, { id: parentId });
      state.remoteItems.set(parentId, parent);
      const found = await window.SFArchive.resolve(parent);
      if (token !== state.watchToken) return;
      const episode = found.episodes.find((entry) => entry.id === media.id) || found.episodes[0];
      startWatching(episode, episode.sources, found.episodes.length > 1 ? found.episodes : []);
    } catch (error) {
      if (token !== state.watchToken) return;
      closePlayer();
      showToast(error.message, "error");
    }
  }

  function startWatching(item, sources, episodes) {
    state.playerMedia = item;
    paintAmbient();
    state.playerSources = sources.map((source) => Object.assign({}, source));
    state.seriesEpisodes = episodes;
    state.playerTime = 0;
    state.failoverCount = 0;
    state.failoverBusy = false;
    state.showStats = false;
    state.stalls = [];
    // A source that failed earlier may work again, so with nothing else left
    // the title still tries its first one.
    if (!state.playerSources.some((source) => source.online)) state.playerSources.forEach((source) => { source.online = true; });
    state.selectedSourceId = (preferredSize() ||
      state.playerSources.find((source) => source.online && !isStatsSource(source)) ||
      state.playerSources.find((source) => source.online) || {}).id || "";
    renderPlayer();
    const source = state.playerSources.find((entry) => entry.id === state.selectedSourceId);
    if (source) return mountPlayerSource(source, resumePoint(item.id));
    setLoading(false);
    showPlayerBanner("No source is responding right now." + (BROWSER_BACKEND ? "" : " You can try it in VLC."), true);
  }

  // ---------- Picture size and buffering ----------
  // Some titles have the same file in several sizes. They share one quality
  // menu. "Auto" picks a size from the last measured download speed and
  // steps down when the video keeps stopping.

  function pictureHeight(source) {
    const match = /^Wikimedia (\d{3,4})p$/.exec(text(source && source.name));
    return match ? Number(match[1]) : 0;
  }

  const pictureSizes = () => state.playerSources.filter((source) => source.online && pictureHeight(source))
    .sort((left, right) => pictureHeight(right) - pictureHeight(left));

  function preferredSize() {
    const sizes = pictureSizes();
    if (!sizes.length) return null;
    const limit = state.quality ||
      Math.max(...Object.keys(SPEED_NEEDED).map(Number).filter((height) => state.speed.rate >= SPEED_NEEDED[height]));
    return sizes.find((source) => pictureHeight(source) <= limit) || sizes[sizes.length - 1];
  }

  function rememberSpeed(rate) {
    state.speed = { rate: Math.round(rate), at: Date.now() };
    localStorage.setItem(SPEED_KEY, JSON.stringify(state.speed));
  }

  // Downloads one more megabyte of the playing file and times it.
  async function measureSpeed(source) {
    if (!pictureHeight(source) || Date.now() - state.speed.at < 30 * 60 * 1000) return;
    state.speed.at = Date.now();
    try {
      const response = await fetch(source.url, { headers: { Range: "bytes=1500000-2499999" }, cache: "no-store" });
      if (response.status !== 206) return;
      const started = performance.now();
      const size = (await response.arrayBuffer()).byteLength;
      const seconds = (performance.now() - started) / 1000;
      if (size > 400000 && seconds > 0.02) rememberSpeed(size / 1024 / seconds);
    } catch (_) {
      // Without a measurement Auto simply stays on the quick 480p start.
    }
  }

  function offerPictureSizes(source) {
    const sizes = pictureSizes();
    if (!pictureHeight(source) || sizes.length < 2) return;
    const levels = [{ value: 0, label: "Auto" + (state.quality ? "" : " (" + pictureHeight(source) + "p)") }]
      .concat(sizes.map((entry) => ({ value: pictureHeight(entry), label: pictureHeight(entry) + "p" })));
    state.playerUi.setQualities(levels, state.quality ? pictureHeight(source) : 0, (value) => {
      state.quality = value;
      localStorage.setItem(QUALITY_KEY, String(value));
      const wanted = preferredSize();
      const current = state.playerSources.find((entry) => entry.id === state.selectedSourceId);
      if (wanted && wanted.id !== state.selectedSourceId) mountPlayerSource(wanted, currentVideoTime());
      else if (current) offerPictureSizes(current);
    });
  }

  function stepDown() {
    const current = state.playerSources.find((source) => source.id === state.selectedSourceId);
    const height = pictureHeight(current);
    const lower = height && !state.quality && pictureSizes().find((source) => pictureHeight(source) < height);
    if (!lower) return;
    state.stalls = [];
    rememberSpeed(Math.max(0, SPEED_NEEDED[height] - 1));
    mountPlayerSource(lower, currentVideoTime() || state.startAt);
    showToast("The connection is slow, so the picture changed to " + pictureHeight(lower) + "p.");
  }

  // Two hosts are read through the local server. The Internet Archive is slower
  // than the video on one connection, so the server uses many. Wikimedia sends
  // the whole file after a skip when a browser asks, so the server asks instead.
  function playbackUrl(source) {
    if (BROWSER_BACKEND || state.directOnly.has(source.url)) return source.url;
    const match = /^https:\/\/(archive\.org\/download|upload\.wikimedia\.org)\/([^?#]+)$/.exec(source.url);
    return match ? (match[1].startsWith("archive") ? "/media/archive/" : "/media/wikimedia/") + match[2] : source.url;
  }

  const isArchiveFile = (url) => /\/media\/archive\/|\/\/archive\.org\/download\//.test(url);

  // The file whose frames appear above the seek bar. The smallest size is
  // enough there and leaves the connection to the film itself.
  function seekPreviewSource(item) {
    if (isLiveItem(item)) return null;
    const sizes = pictureSizes();
    if (sizes.length) return { url: playbackUrl(sizes[sizes.length - 1]) };
    const source = state.playerSources.find((entry) => entry.id === state.selectedSourceId);
    if (!source || streamFormat(source) !== "native" || isPlexWatchPage(source.url)) return null;
    const archive = /^https:\/\/archive\.org\/download\/([^/]+)\/([^?#]+)$/.exec(source.url);
    return archive ? { identifier: decodeURIComponent(archive[1]), fileName: decodeURIComponent(archive[2]) } : { url: source.url };
  }

  // The file a card plays while the mouse rests on it, or null for none.
  async function cardPreviewSource(id) {
    const episode = state.seriesEpisodes.find((entry) => entry.remote && entry.id === id);
    let item = episode || state.catalog.find((entry) => entry.id === id);
    if (!item && state.remoteItems.has(id)) {
      const media = state.remoteItems.get(id);
      const parent = state.remoteItems.get(media.parentId || id) || media;
      const found = await window.SFArchive.resolve(parent);
      item = found.episodes.find((entry) => entry.id === id) || found.episodes[0];
    }
    if (!item) return null;
    const sources = (item.sources || []).filter((source) => source.online !== false);
    const small = sources.filter(pictureHeight).sort((left, right) => pictureHeight(left) - pictureHeight(right))[0];
    const source = small || sources.find((entry) => !isStatsSource(entry));
    if (!source || isAudioSource(source) || isPlexWatchPage(source.url)) return null;
    const format = streamFormat(source);
    if (format === "dash") return null;
    const url = playbackUrl(source);
    const fromArchive = isArchiveFile(url);
    // Two Archive downloads at once would slow down the film being watched.
    const playing = $("#stream-video");
    if (fromArchive && playing && isArchiveFile(playing.currentSrc)) return null;
    return { url: url, hls: format === "hls", startAt: resumePoint(id), skipIntro: !fromArchive && !isLiveItem(item) };
  }

  function attachVideoEvents() {
    const video = $("#stream-video");
    let lastSaved = 0;
    let lastSeek = 0;
    let started = false;
    const ready = () => {
      clearStartupTimer();
      clearTimeout(state.stallTimer);
      setLoading(false);
      $("#player-banner").classList.remove("show");
    };
    const drawMiniButton = () => {
      const control = $('[data-action="mini-play"]');
      if (control) control.innerHTML = icon(video.paused ? "play" : "pause");
    };
    video.addEventListener("play", drawMiniButton);
    video.addEventListener("pause", drawMiniButton);
    video.addEventListener("canplay", ready);
    video.addEventListener("playing", () => {
      ready();
      started = true;
      measureSpeed(state.playerSources.find((source) => source.id === state.selectedSourceId));
    });
    video.addEventListener("loadstart", () => { started = false; });
    video.addEventListener("seeking", () => { lastSeek = Date.now(); });
    video.addEventListener("waiting", () => {
      if (video.paused) return;
      setLoading(true);
      if (!started) return;
      const afterSeek = Date.now() - lastSeek < 1500;
      if (!afterSeek) state.stalls = state.stalls.filter((at) => Date.now() - at < 60000).concat(Date.now());
      clearTimeout(state.stallTimer);
      if (state.stalls.length >= 3) return stepDown();
      state.stallTimer = window.setTimeout(stepDown, afterSeek ? 9000 : 5000);
    });
    video.addEventListener("timeupdate", () => {
      if (Date.now() - lastSaved < 5000) return;
      lastSaved = Date.now();
      rememberProgress();
    });
  }

  function offerHlsQualities(hls) {
    const levels = hls.levels.map((level, index) => ({ value: index, height: level.height, rate: level.bitrate }))
      .sort((left, right) => (right.height || 0) - (left.height || 0) || right.rate - left.rate);
    const seen = new Set();
    const options = levels.map((level) => ({
      value: level.value, label: level.height ? level.height + "p" : Math.round(level.rate / 1000) + " kbps"
    })).filter((level) => !seen.has(level.label) && seen.add(level.label));
    state.playerUi.setQualities([{ value: -1, label: "Auto" }].concat(options), -1,
      (value) => { hls.nextLevel = value; });
  }

  function offerDashQualities(player) {
    try {
      const tracks = player.getRepresentationsByType("video") || [];
      const options = tracks.map((track, index) => ({ value: index, label: track.height + "p" }))
        .sort((left, right) => parseInt(right.label, 10) - parseInt(left.label, 10));
      state.playerUi.setQualities([{ value: -1, label: "Auto" }].concat(options), -1, (value) => {
        player.updateSettings({ streaming: { abr: { autoSwitchBitrate: { video: value === -1 } } } });
        if (value !== -1) player.setRepresentationForTypeById("video", tracks[value].id, true);
      });
    } catch (_) {
      // Quality choice is optional; automatic switching still works.
    }
  }

  function mountPlayerSource(source, resumeAt, isRetry) {
    clearTimeout(state.stallTimer);
    const video = $("#stream-video");
    if (!video) return;
    if (isPlexWatchPage(source.url)) {
      setLoading(false);
      showPlayerBanner(
        "This is a Plex watch page, not a direct media stream. Open it in Plex while signed in, or add an authorized direct-play URL from your Plex server.",
        false,
        true
      );
      return;
    }
    clearStartupTimer();
    stopAdaptivePlayers();
    state.selectedSourceId = source.id;
    state.startAt = resumeAt || 0;
    if (state.videoErrorHandler) video.removeEventListener("error", state.videoErrorHandler);
    state.videoErrorHandler = () => {
      if (state.selectedSourceId !== source.id || !video.getAttribute("src")) return;
      const code = video.error ? video.error.code : 0;
      if (playbackUrl(source) !== source.url) {
        // The local download failed: let the browser fetch it by itself.
        state.directOnly.add(source.url);
        return mountPlayerSource(source, currentVideoTime() || resumeAt);
      }
      if (pictureHeight(source) && !isRetry) {
        // Wikimedia refuses requests for a moment when many arrive together.
        const position = currentVideoTime() || resumeAt;
        setLoading(true);
        state.stallTimer = window.setTimeout(() => mountPlayerSource(source, position, true), 1500);
        return;
      }
      triggerFailover(code === 2
        ? "The connection to this source dropped."
        : code === 3
          ? "This browser could not decode the video."
          : code === 4
            ? "This source did not return a playable file."
            : "This source returned a playback error.");
    };
    video.addEventListener("error", state.videoErrorHandler);
    renderSourceRail();
    setLoading(true);
    $("#player-banner").classList.remove("show");
    video.pause();
    video.removeAttribute("src");
    video.load();
    state.playerUi.setQualities([{ value: -1, label: "Auto" }], -1, null);
    offerPictureSizes(source);
    const url = playbackUrl(source);
    video.addEventListener("loadedmetadata", () => {
      if (resumeAt > 0 && Number.isFinite(video.duration)) {
        try { video.currentTime = Math.min(resumeAt, Math.max(0, video.duration - 1)); } catch (_) {}
      }
      video.play().catch(() => setLoading(false));
    }, { once: true });

    const format = streamFormat(source);
    if (format === "hls" && window.Hls && window.Hls.isSupported()) {
      // A longer buffer rides out short network drops, and the part already
      // watched stays in memory so skipping back is instant.
      const hls = new window.Hls({
        enableWorker: true, maxBufferLength: 60, backBufferLength: 90, capLevelToPlayerSize: true
      });
      state.hls = hls;
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (state.hls === hls && state.playerUi) offerHlsQualities(hls);
      });
      hls.on(window.Hls.Events.ERROR, function (_event, data) {
        if (state.selectedSourceId === source.id && data && data.fatal) {
          triggerFailover(data.type === window.Hls.ErrorTypes.NETWORK_ERROR
            ? "This stream could not be fetched."
            : data.type === window.Hls.ErrorTypes.MEDIA_ERROR
              ? "This browser could not decode the stream."
              : "This stream stopped with an error.");
        }
      });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (format === "hls" && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = url;
      video.load();
    } else if (format === "hls") {
      setLoading(false);
      showPlayerBanner("This browser cannot play HLS. Try another source" + (BROWSER_BACKEND ? "." : " or open it in VLC."), true, true);
      return;
    } else if (format === "dash" && window.dashjs &&
        typeof window.dashjs.MediaPlayer === "function") {
      const player = window.dashjs.MediaPlayer().create();
      state.dash = player;
      player.on(window.dashjs.MediaPlayer.events.STREAM_INITIALIZED, () => {
        if (state.dash === player && state.playerUi) offerDashQualities(player);
      });
      player.initialize(video, url, false);
    } else {
      video.src = url;
      video.load();
    }

    // A large picture that has not started by now gives way to a smaller one.
    if (pictureHeight(source) > 480) state.stallTimer = window.setTimeout(stepDown, 7000);
    state.startupTimer = window.setTimeout(() => {
      if (video.readyState < 2) triggerFailover("This source is taking too long to start.");
    }, STARTUP_TIMEOUT_MS);
  }

  // Backend titles use the server's min-heap; Archive titles just move to
  // the next file because the server does not know about them.
  async function nextSourceAfterFailure() {
    if (!state.playerMedia.remote) {
      const result = await api("/api/v1/stream/" + encodeURIComponent(state.playerMedia.id) +
        "/failover", { method: "POST", body: { sourceId: state.selectedSourceId } });
      state.playerSources = result.sources || [];
      return result.exhausted ? null : result.source;
    }
    const failed = state.playerSources.find((source) => source.id === state.selectedSourceId);
    if (failed) failed.online = false;
    return state.playerSources.find((source) => source.online) || null;
  }

  async function triggerFailover(reason) {
    if (!state.playerMedia || state.failoverBusy) return;
    clearStartupTimer();
    const giveUp = () => {
      setLoading(false);
      renderSourceRail();
      showPlayerBanner(reason + " No other source is available.", true, true);
    };
    if (state.failoverCount >= Math.max(1, state.playerSources.length)) return giveUp();
    const token = state.watchToken;
    state.failoverBusy = true;
    state.failoverCount += 1;
    const resumeAt = currentVideoTime();
    try {
      const source = await nextSourceAfterFailure();
      if (token !== state.watchToken) return;
      state.failoverBusy = false;
      if (!source) return giveUp();
      mountPlayerSource(source, resumeAt);
      showToast(reason + " Switched to " + source.name + ".");
    } catch (error) {
      state.failoverBusy = false;
      setLoading(false);
      showPlayerBanner("Could not switch source: " + error.message, true);
    }
  }

  function stopAdaptivePlayers() {
    if (state.hls) {
      state.hls.destroy();
      state.hls = null;
    }
    if (state.dash) {
      state.dash.reset();
      state.dash = null;
    }
  }

  function teardownMedia() {
    clearStartupTimer();
    clearTimeout(state.stallTimer);
    stopAdaptivePlayers();
    const video = $("#stream-video");
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    if (state.playerUi) state.playerUi.destroy();
    state.playerUi = null;
  }

  async function switchEpisode(direction) {
    const target = state.playerMedia && neighbour(direction === "next" ? 1 : -1);
    if (!target) return;
    if (target.remote) return openRemote(target);
    const token = ++state.watchToken;
    const episodes = state.seriesEpisodes;
    try {
      await leaveCurrentTitle();
      const result = await api("/api/v1/playback/step", {
        method: "POST", body: { direction: direction }
      });
      if (!result.media) throw new Error("The server did not return the selected episode.");
      const sources = await api("/api/v1/stream/" + encodeURIComponent(result.media.id) + "/sources");
      if (token !== state.watchToken) return;
      startWatching(result.media, sources.sources || [], episodes);
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  function closePlayer() {
    state.watchToken += 1;
    leaveCurrentTitle();
    teardownMedia();
    if (document.fullscreenElement) document.exitFullscreen();
    state.mini = false;
    showWatchPage(false);
    $("#player-card").innerHTML = "";
    document.title = "StreamFlow";
  }

  // ---------- My List ----------

  // Saving an Archive title first copies it into the backend library,
  // because My List only stores library IDs.
  async function importRemote(id) {
    const media = state.remoteItems.get(id);
    if (!media) throw new Error("That title is no longer on screen. Search for it again.");
    const found = await window.SFArchive.resolve(media);
    const many = found.episodes.length > 1;
    const items = found.episodes.slice(0, 80).map((episode, index) => ({
      title: (many ? media.title.slice(0, 80) + " S01E" + pad(index + 1) + ": " + episode.title : media.title).slice(0, 160),
      url: episode.sources[0].url,
      type: many ? "series" : media.type,
      genre: media.genre, year: media.year, description: media.description, posterUrl: episode.posterUrl,
      seriesId: many || media.type === "series" ? media.title.slice(0, 160) : "",
      season: 1, episode: index + 1
    }));
    await api("/api/v1/catalog/import", { method: "POST", body: { items: items } });
    await loadLibrary();
    const stored = state.catalog.find((item) => (item.sources || []).some((source) => source.url === items[0].url));
    if (!stored) throw new Error("The title could not be added to your library.");
    return stored.id;
  }

  async function toggleSaved(id) {
    try {
      const remote = state.remoteItems.has(id);
      let libraryId = state.savedRemote.get(id) || id;
      if (remote && !state.savedRemote.has(id)) {
        libraryId = await importRemote(id);
        state.savedRemote.set(id, libraryId);
      }
      const result = await api("/api/v1/mylist/toggle", { method: "POST", body: { id: libraryId } });
      [id, libraryId].forEach((key) => result.saved ? state.savedIds.add(key) : state.savedIds.delete(key));
      if (state.route === "mylist" && !watchFull()) return renderPage();
      renderNavigation();
      $$('[data-save="' + CSS.escape(id) + '"]').forEach((control) => {
        control.classList.toggle("saved", result.saved);
        control.setAttribute("aria-pressed", String(result.saved));
        if (control.dataset.saveLabel != null) return void (control.innerHTML = saveLabel(id));
        control.innerHTML = icon(result.saved ? "heartFill" : "heart");
        control.dataset.tip = result.saved ? "Remove from My List" : "Save to My List";
        control.setAttribute("aria-label", control.dataset.tip);
      });
      showToast(result.saved ? "Saved to My List." : "Removed from My List.");
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  // ---------- Search box, sidebar and tooltips ----------

  async function search(query) {
    const box = $("#search-results");
    const wanted = query.trim();
    if (!wanted) {
      box.hidden = true;
      return;
    }
    let matches = [];
    try {
      // The backend trie finds prefixes; the rest of the library is scanned for words.
      const data = await api("/api/v1/search?q=" + encodeURIComponent(wanted));
      matches = data.items || [];
    } catch (_) {
      matches = [];
    }
    if ($("#search-input").value.trim() !== wanted) return;
    const ids = new Set(matches.map((item) => item.id));
    const items = groupSeries(matches.concat(libraryMatches(wanted).filter((item) => !ids.has(item.id)))).slice(0, 7);
    box.innerHTML = items.map((item) => '<button type="button" class="search-result" data-play="' + escapeHtml(item.id) + '">' +
      (posterAddress(item) ? '<img src="' + escapeHtml(posterAddress(item)) + '" alt="" referrerpolicy="no-referrer">'
        : '<span class="result-blank"></span>') + '<span><strong>' +
      escapeHtml(item.episodeCount > 1 ? seriesName(item) : item.title) + '</strong><small>' +
      [item.genre, item.year].filter(Boolean).map(escapeHtml).join(" · ") + '</small></span></button>').join("") +
      '<button type="submit" class="search-result">' + icon("search") + '<span>Search the free archive for “' +
      escapeHtml(wanted) + '”</span></button>';
    box.hidden = false;
  }

  async function playById(id, rememberPrevious) {
    $("#search-results").hidden = true;
    $("#search-input").blur();
    const episode = state.playerMedia && state.seriesEpisodes.find((entry) => entry.remote && entry.id === id);
    const remote = episode || state.remoteItems.get(id);
    if (remote) return openRemote(remote);
    try {
      await openPlayer(await api("/api/v1/media/" + encodeURIComponent(id)), rememberPrevious);
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  function renderNavigation() {
    const groups = [];
    NAV.forEach((item) => {
      if (item.group != null) groups.push({ caption: item.group, items: [] });
      groups[groups.length - 1].items.push(item);
    });
    const rail = $("#sf-app-root").classList.contains("rail") && !usesDrawer();
    $("#sidebar").classList.toggle("slim", rail);
    const nav = $("#sidebar-nav");
    const scroll = nav.scrollTop;
    nav.innerHTML = groups.map((group) => '<div class="nav-group">' +
      (group.caption ? '<div class="nav-caption">' + escapeHtml(group.caption) + '</div>' : "") +
      group.items.map((item) => {
        const active = state.route === item.id;
        return '<button class="nav-link ' + (active ? "active " : "") + (item.id === "live" ? "on-air" : "") +
          '" data-nav="' + item.id + '"' + (active ? ' aria-current="page"' : "") +
          (rail ? ' data-tip="' + escapeHtml(item.label) + '" data-tip-side="right" aria-label="' + escapeHtml(item.label) + '"' : "") +
          '>' + icon(item.icon) + '<span class="nav-label">' + escapeHtml(item.label) + '</span>' +
          (item.id === "mylist" && state.savedIds.size ? '<span class="nav-count">' + state.savedIds.size + '</span>' : "") +
          '</button>';
      }).join("") + '</div>').join("");
    nav.scrollTop = scroll;
    const engine = $(".engine-card");
    if (rail) engine.dataset.tip = "Engine status";
    else delete engine.dataset.tip;
    engine.dataset.tipSide = "right";
  }

  // On phones, and over a playing video, the sidebar slides in as a drawer.
  const phoneLayout = window.matchMedia("(max-width: 860px)");
  const usesDrawer = () => phoneLayout.matches || $("#sf-app-root").classList.contains("watching");
  const drawerOpen = () => $("#sidebar").classList.contains("open");

  function setDrawer(open) {
    $("#sidebar").classList.toggle("open", open);
    $("#drawer-backdrop").classList.toggle("open", open);
    $("#menu-toggle").setAttribute("aria-expanded",
      String(open || !usesDrawer() && !$("#sf-app-root").classList.contains("rail")));
  }

  function toggleMenu() {
    hideTooltip();
    if (usesDrawer()) return setDrawer(!drawerOpen());
    const rail = $("#sf-app-root").classList.toggle("rail");
    setDrawer(false);
    localStorage.setItem(SIDEBAR_KEY, rail ? "rail" : "full");
    renderNavigation();
    window.setTimeout(() => window.SFSwiper.refresh(), 260);
  }

  function hideTooltip() {
    clearTimeout(state.tipTimer);
    $("#tooltip").hidden = true;
  }

  function showTooltip(anchor) {
    const tip = $("#tooltip");
    // Only the full-screen element is painted in full screen, so move in there.
    (document.fullscreenElement || document.body).appendChild(tip);
    tip.textContent = anchor.dataset.tip;
    tip.hidden = false;
    const box = anchor.getBoundingClientRect();
    const size = tip.getBoundingClientRect();
    const side = anchor.dataset.tipSide || (box.top > window.innerHeight * 0.25 ? "top" : "bottom");
    const gap = 10;
    let left = box.left + (box.width - size.width) / 2;
    let top = side === "top" ? box.top - size.height - gap : box.bottom + gap;
    if (side === "right") {
      left = box.right + gap;
      top = box.top + (box.height - size.height) / 2;
    }
    tip.dataset.side = side;
    tip.style.left = Math.max(8, Math.min(left, window.innerWidth - size.width - 8)) + "px";
    tip.style.top = Math.max(8, top) + "px";
  }

  function setTheme() {
    document.documentElement.classList.toggle("sf-dark", state.dark);
    paintAmbient();
    $("#theme-glyph").innerHTML = icon(state.dark ? "sun" : "moon");
    $('meta[name="theme-color"]').content = state.dark ? "#0f0f12" : "#ffffff";
  }

  async function updateTelemetry() {
    try {
      const stats = await api("/api/v1/telemetry");
      state.logs = stats.logs || state.logs;
      $("#ping-badge").textContent = Math.round(stats.avgRttMs || 0) + " ms";
      $("#source-stat").textContent = stats.nodesOnline + " of " + stats.nodesTotal + " online";
      $("#thread-stat").textContent = stats.threadsPool + (stats.threadsPool === 1 ? " thread" : " threads");
      $(".engine-dot").style.background = "";
    } catch (_) {
      $("#ping-badge").textContent = "Offline";
      $(".engine-dot").style.background = "var(--live)";
    }
  }

  function currentVideoTime() {
    const video = $("#stream-video");
    return video && Number.isFinite(video.currentTime) ? video.currentTime : state.playerTime;
  }

  function clearStartupTimer() {
    if (state.startupTimer) clearTimeout(state.startupTimer);
    state.startupTimer = null;
  }

  async function goBackInHistory() {
    try {
      const entry = await api("/api/v1/history/pop", { method: "POST", body: {} });
      state.historyCount = Math.max(0, state.historyCount - 1);
      const media = await api("/api/v1/media/" + encodeURIComponent(entry.id));
      await openPlayer(media, false);
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  async function openExternalPlayer() {
    const source = state.playerSources.find((entry) => entry.id === state.selectedSourceId);
    if (!source) return showPlayerBanner("Select a stream source before opening an external player.", false);
    try {
      await api("/api/v1/player/open-external", {
        method: "POST", body: { url: source.url }
      });
      showToast("Stream opened in an external player.");
    } catch (error) {
      showPlayerBanner(error.message, true);
      showToast(error.message, "error");
    }
  }

  async function toggleNode(id) {
    const node = await api("/api/v1/nodes").then((data) =>
      (data.nodes || []).find((item) => item.id === id));
    if (!node) return showToast("Node not found.", "error");
    try {
      await api("/api/v1/nodes/" + encodeURIComponent(id), {
        method: "PATCH", body: { online: !node.online }
      });
      await renderSources();
    } catch (error) {
      showToast(error.message, "error");
    }
  }

  async function pingNodes() {
    const button = $("#sync-button");
    button.classList.add("syncing");
    try {
      await api("/api/v1/nodes/ping", { method: "POST", body: {} });
      await updateTelemetry();
      if (state.route === "sources") await renderSources();
      showToast("All sources pinged.");
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      button.classList.remove("syncing");
    }
  }

  async function submitMount(form) {
    const url = new FormData(form).get("url");
    try {
      const result = await api("/api/v1/stream/" +
        encodeURIComponent(state.playerMedia.id) + "/mount", {
          method: "POST", body: { url: String(url), name: "Custom mounted source" }
        });
      state.playerSources = result.sources || [];
      renderSourceRail();
      const mounted = result.source;
      mountPlayerSource(mounted, 0);
      form.reset();
      showToast("Source added.");
    } catch (error) {
      showPlayerBanner(error.message, false);
    }
  }

  async function submitMedia(form) {
    const fields = new FormData(form);
    const type = String(fields.get("type") || "movie");
    const body = {
      title: fields.get("title"),
      url: fields.get("url"),
      type: type,
      genre: fields.get("genre"),
      year: fields.get("year"),
      resolution: fields.get("resolution"),
      posterUrl: fields.get("posterUrl"),
      description: fields.get("description")
    };
    if (type === "series") {
      body.seriesId = fields.get("seriesId");
      body.season = Number(fields.get("season") || 0);
      body.episode = Number(fields.get("episode") || 0);
    }
    const status = $(".form-status", form);
    const submit = $('button[type="submit"]', form);
    submit.disabled = true;
    status.textContent = "Adding…";
    try {
      await api("/api/v1/catalog", { method: "POST", body: body });
      state.route = "home";
      await renderPage();
      showToast("Stream added to your library.");
    } catch (error) {
      status.textContent = error.message;
      submit.disabled = false;
    }
  }

  document.addEventListener("click", async (event) => {
    const target = event.target.closest("button, a, article, .history-row");
    if (!target) return;

    if (target.dataset.nav) {
      event.preventDefault();
      return setRoute(target.dataset.nav);
    }
    if (target.dataset.providerPreset) {
      const preset = QUICK_CATALOG_PRESETS.find((item) =>
        item.id === target.dataset.providerPreset);
      if (!preset) return;
      const form = $("#provider-form");
      if (Array.isArray(preset.builtinItems)) {
        const status = $(".form-status", form);
        status.textContent = "Importing " + preset.builtinItems.length + " verified playable entries…";
        try {
          const imported = await api("/api/v1/catalog/import", {
            method: "POST",
            body: { items: preset.builtinItems }
          });
          state.route = "home";
          await renderPage();
          showToast(imported.imported > 0
            ? "Imported " + imported.imported + " playable movies & series episodes."
            : "All items from this pack are already in your library.");
        } catch (error) {
          status.textContent = error.message;
        }
        return;
      }
      if (!preset.url) return;
      $('input[name="feedUrl"]', form).value = preset.url;
      state.providerAdditionalUrls = preset.additionalUrls || [];
      return submitProviderFeed(form, state.providerAdditionalUrls);
    }
    if (target.dataset.titleDetailKind && target.dataset.titleDetailId) {
      return openTitleDetails(
        target.dataset.titleDetailKind,
        target.dataset.titleDetailId,
        target.dataset.titleDetailTitle || "Selected title"
      );
    }
    if (target.dataset.side) return showSide(target.dataset.side);
    if (target.dataset.scope) {
      state.searchScope = target.dataset.scope;
      return renderPage();
    }
    if (target.dataset.play) {
      state.mini = false;
      return playById(target.dataset.play, true);
    }
    if (target.dataset.tmdbId && target.dataset.tmdbKind) {
      return showTmdbAvailability(
        target.dataset.tmdbKind, target.dataset.tmdbId, target.dataset.tmdbTitle || "Selected title");
    }
    if (target.dataset.save) {
      event.stopPropagation();
      return toggleSaved(target.dataset.save);
    }
    if (target.dataset.genre != null) {
      state.genre = target.dataset.genre;
      return state.route === "home" ? renderPage() : renderBrowseGrid();
    }
    if (target.dataset.sourceRemove) {
      return removePlayerSource(target.dataset.sourceRemove);
    }
    if (target.dataset.sourceSelect) {
      const source = state.playerSources.find((item) => item.id === target.dataset.sourceSelect);
      if (source && source.online) mountPlayerSource(source, currentVideoTime());
      return;
    }
    if (target.dataset.nodeToggle) return toggleNode(target.dataset.nodeToggle);

    const action = target.dataset.action;
    if (!action) return;
    if (action === "close-player") return leavePlayer();
    if (action === "stop-player") return closePlayer();
    if (action === "expand-player") return toggleMini();
    if (action === "mini-play") {
      const video = $("#stream-video");
      if (video && video.paused) video.play().catch(() => {});
      else if (video) video.pause();
      return;
    }
    if (action === "close-provider-info") return closeProviderInfo();
    if (action === "title-back") return closeTitleDetails();
    if (action === "open-source") {
      const source = state.playerSources.find((item) =>
        item.id === state.selectedSourceId);
      if (!source) return showPlayerBanner("Select a source first.", false);
      const page = state.playerMedia.remote
        ? window.SFArchive.itemPage(state.playerMedia.identifier) : source.url;
      window.open(page, "_blank", "noopener,noreferrer");
      return;
    }
    if (action === "refresh-provider-feed") {
      return submitProviderFeed(
        $("#provider-form"), state.providerAdditionalUrls, true);
    }
    if (action === "open-vlc") {
      await openExternalPlayer();
    } else if (action === "history-back") {
      await goBackInHistory();
    } else if (action === "prev-episode") {
      await switchEpisode("prev");
    } else if (action === "next-episode") {
      await switchEpisode("next");
    } else if (action === "ping-nodes") {
      await pingNodes();
    } else if (action === "retry-view") {
      await renderPage();
    } else if (action === "tmdb-category-more") {
      await renderTmdbCategory(state.route === "series" ? "tv" : "movie", true);
    } else if (action === "retry-feed") {
      await loadArchivePage();
    } else if (action === "load-more-grid") {
      loadMoreMediaGrid(target.dataset.gridId);
    } else if (action === "music-more") {
      state.musicOffset += 20;
      await renderJamendo();
    } else if (action === "toggle-stats") {
      state.showStats = !state.showStats;
      const wanted = state.playerSources.find((source) =>
        source.online && isStatsSource(source) === state.showStats);
      if (wanted) {
        const resumeAt = currentVideoTime();
        state.selectedSourceId = wanted.id;
        renderPlayer();
        mountPlayerSource(wanted, resumeAt);
      } else {
        showToast(state.showStats
          ? "No stats-overlay source for this title."
          : "No clean source for this title; the text is part of the video.");
        state.showStats = !state.showStats;
      }
    } else if (action === "remove-title") {
      await removePlayerTitle();
    } else if (action === "clear-imported") {
      if (await askConfirm("Remove all imported titles?", "Every title you added or imported will be removed. " +
          "Built-in titles stay. This cannot be undone.", "Remove all")) {
        try {
          const result = await api("/api/v1/catalog/user", { method: "DELETE" });
          showToast("Removed " + result.removed + " imported titles.");
          state.route = "home";
          await renderPage();
        } catch (error) { showToast(error.message, "error"); }
      }
    } else if (action === "clear-history") {
      const count = $$(".history-row").length;
      if (!await askConfirm("Clear watch history?", (count === 1 ? "1 title" : count + " titles") +
          " and the places where you stopped watching will be removed. This cannot be undone.", "Clear history")) return;
      try {
        await api("/api/v1/history", { method: "DELETE" });
        state.historyCount = 0;
        state.progress = {};
        saveProgress();
        await renderPage();
        showToast("Watch history cleared.");
      } catch (error) { showToast(error.message, "error"); }
    }
  });

  document.addEventListener("change", (event) => {
    if (event.target.id === "sort-select") {
      state.sort = event.target.value;
      renderPage();
    } else if (event.target.id === "protocol-select") {
      state.protocol = event.target.value;
      renderBrowseGrid();
    }
  });

  document.addEventListener("input", (event) => {
    if (event.target.id === "search-input") {
      clearTimeout(state.searchTimer);
      state.searchTimer = window.setTimeout(() => search(event.target.value), 160);
    } else if (event.target.name === "feedUrl" && event.target.form &&
        event.target.form.id === "provider-form") {
      state.providerAdditionalUrls = [];
    }
  });

  document.addEventListener("change", (event) => {
    if (event.target.name === "type" && event.target.form &&
        event.target.form.id === "media-form") {
      const episodeFields = $(".episode-fields", event.target.form);
      episodeFields.hidden = event.target.value !== "series";
    }
  });

  // A thumbnail that fails to load becomes a coloured tile with the title.
  document.addEventListener("error", (event) => {
    const image = event.target;
    if (!image.classList || !image.classList.contains("thumb-main")) return;
    image.parentElement.classList.remove("pending");
    const blank = document.createElement("span");
    blank.className = "thumb-blank";
    blank.textContent = image.dataset.name || "";
    image.parentElement.classList.remove("logo", "cover");
    image.replaceWith(blank);
  }, true);

  // Portrait posters are shown whole over a blurred copy of themselves.
  document.addEventListener("load", (event) => {
    const image = event.target;
    if (!image.classList || !image.classList.contains("thumb-main")) return;
    const holder = image.parentElement;
    holder.classList.remove("pending");
    if (holder.matches(".logo, .cover, .tall") || image.naturalHeight <= image.naturalWidth * 0.9) return;
    const fill = image.cloneNode();
    fill.className = "thumb-fill";
    holder.classList.add("tall");
    holder.prepend(fill);
  }, true);

  document.addEventListener("mouseover", (event) => {
    const anchor = event.target.closest && event.target.closest("[data-tip]");
    hideTooltip();
    if (anchor) state.tipTimer = window.setTimeout(() => {
      if (anchor.isConnected && anchor.matches(":hover")) showTooltip(anchor);
    }, 220);
  });
  document.addEventListener("focusin", (event) => {
    const anchor = event.target.closest && event.target.closest("[data-tip]");
    if (anchor && event.target.matches(":focus-visible")) showTooltip(anchor);
    else hideTooltip();
  });
  document.addEventListener("pointerdown", (event) => {
    hideTooltip();
    if (!event.target.closest("#search-form")) $("#search-results").hidden = true;
    if (!event.target.closest(".topbar-actions")) $("#notification-panel").hidden = true;
  });

  document.addEventListener("submit", (event) => {
    if (event.target.id === "search-form") {
      event.preventDefault();
      const query = $("#search-input").value.trim();
      if (!query) return $("#search-input").focus();
      clearTimeout(state.searchTimer);
      $("#search-results").hidden = true;
      $("#search-input").blur();
      state.searchQuery = query;
      state.searchScope = "all";
      return setRoute("search");
    }
    if (event.target.id === "tmdb-category-form") {
      event.preventDefault();
      state.tmdbBrowseQuery = new FormData(event.target).get("query").trim();
      state.tmdbBrowsePage = 1;
      state.tmdbBrowseItems = [];
      return renderTmdbCategory(state.route === "series" ? "tv" : "movie", false);
    }
    if (event.target.id === "music-search-form") {
      event.preventDefault();
      state.musicQuery = new FormData(event.target).get("query").trim();
      state.musicOffset = 0;
      state.musicTracks = [];
      return renderJamendo();
    }
    if (event.target.id === "provider-settings-form") {
      event.preventDefault();
      const fields = new FormData(event.target);
      const region = text(fields.get("region")).trim().toUpperCase();
      const status = $(".form-status", event.target);
      if (!/^[A-Z]{2}$/.test(region)) {
        status.textContent = "Enter a two-letter region code.";
        return;
      }
      const previousToken = state.providers.tmdbToken;
      state.providers = {
        tmdbEnabled: fields.has("tmdbEnabled"),
        tmdbToken: text(fields.get("tmdbToken")).trim(),
        region: region,
        jamendoEnabled: fields.has("jamendoEnabled"),
        jamendoClientId: text(fields.get("jamendoClientId")).trim()
      };
      if (previousToken !== state.providers.tmdbToken) {
        state.tmdbDetailCache.clear();
        state.tmdbAvailabilityCache.clear();
      }
      persistProviderSettings();
      status.textContent = "Settings saved in this browser.";
      showToast("Provider settings saved.");
      return;
    }
    if (event.target.id === "provider-form") {
      event.preventDefault();
      return submitProviderFeed(event.target, state.providerAdditionalUrls);
    }
    if (event.target.id === "mount-form") {
      event.preventDefault();
      return submitMount(event.target);
    }
    if (event.target.id === "node-form") {
      event.preventDefault();
      const fields = new FormData(event.target);
      api("/api/v1/nodes", {
        method: "POST",
        body: { name: fields.get("name"), url: fields.get("url"), protocol: fields.get("protocol") }
      }).then(async () => {
        event.target.reset();
        await renderSources();
        showToast("Connector registered.");
      }).catch((error) => showToast(error.message, "error"));
    }
    if (event.target.id === "media-form") {
      event.preventDefault();
      return submitMedia(event.target);
    }
  });

  $("#theme-toggle").addEventListener("click", () => {
    state.dark = !state.dark;
    localStorage.setItem(THEME_KEY, state.dark ? "dark" : "light");
    setTheme();
  });
  $("#provider-info-modal").addEventListener("click", (event) => {
    if (event.target === $("#provider-info-modal")) closeProviderInfo();
  });
  $("#menu-toggle").addEventListener("click", toggleMenu);
  $("#drawer-backdrop").addEventListener("click", () => setDrawer(false));
  phoneLayout.addEventListener("change", () => {
    setDrawer(false);
    renderNavigation();
  });
  const confirmDialog = $("#confirm-dialog");
  confirmDialog.addEventListener("click", (event) => {
    if (event.target !== confirmDialog) return;
    answerConfirm(false);
    confirmDialog.close();
  });
  confirmDialog.addEventListener("submit", (event) =>
    answerConfirm(Boolean(event.submitter) && event.submitter.value === "confirm"));
  confirmDialog.addEventListener("cancel", () => answerConfirm(false));
  $("#sync-button").addEventListener("click", pingNodes);
  $("#notifications-button").addEventListener("click", () => {
    const panel = $("#notification-panel");
    panel.hidden = !panel.hidden;
    if (!panel.hidden) {
      panel.innerHTML = '<h3>Recent engine events</h3><div class="console" style="margin-top:10px">' +
        (state.logs.length ? state.logs.slice(-8).map((line) =>
          '<div>' + escapeHtml(line) + '</div>').join("") : "No new events") + '</div>';
    }
  });
  document.addEventListener("keydown", (event) => {
    if ($("#confirm-dialog").open) return;
    if (event.key === "Escape") {
      if (drawerOpen()) {
        setDrawer(false);
        return $("#menu-toggle").focus();
      }
      const open = $$("#search-results, #notification-panel, .pc-menu").filter((panel) => !panel.hidden);
      hideTooltip();
      if (open.length) return open.forEach((panel) => { panel.hidden = true; });
      if ($("#provider-info-modal").classList.contains("open")) return closeProviderInfo();
      if (watchOpen()) return state.mini ? closePlayer() : leavePlayer();
      if (state.route === "title") closeTitleDetails();
    }
    if (event.key === "/" && !["INPUT", "TEXTAREA"].includes(document.activeElement.tagName)) {
      event.preventDefault();
      $("#search-input").focus();
    }
  });

  window.addEventListener("pagehide", rememberProgress);
  $("#page-content").addEventListener("scroll", markScrolled, { passive: true });
  $("#player-modal").addEventListener("scroll", markScrolled, { passive: true });

  $$("[data-icon]").forEach((element) =>
    element.insertAdjacentHTML("afterbegin", icon(element.dataset.icon)));
  if (BROWSER_BACKEND) $(".engine-heading strong").textContent = "Browser engine";
  if (localStorage.getItem(SIDEBAR_KEY) === "rail") $("#sf-app-root").classList.add("rail");
  setDrawer(false);
  window.SFPreview.watchCards(cardPreviewSource);
  setTheme();
  updateTelemetry();
  state.telemetryTimer = window.setInterval(updateTelemetry, 5000);
  renderPage();
})();

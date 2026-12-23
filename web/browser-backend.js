// On a static host such as Vercel the C++ server is not there. This file then
// answers the same /api/v1 requests inside the browser, with the same
// structures as src/: hash table, trie, min-heap, doubly linked list, linked
// stack and a ring for the log. On the local server it does nothing.
//
// History and My List are kept in localStorage and added titles in IndexedDB,
// so every visitor has their own.
(function () {
  "use strict";

  if (["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)) return;

  const BUCKET_COUNT = 5003;
  const LOG_CAPACITY = 48;
  const MAX_SOURCES = 8;
  const MAX_NODES = 4096;
  const OFFLINE_PENALTY_MS = 100000;
  const MEDIA_TYPES = ["movie", "series", "live", "sports", "music"];
  const HISTORY_KEY = "streamflow-web-history";
  const MY_LIST_KEY = "streamflow-web-mylist";

  class ApiError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  // ---------- Structures (see the C++ file named above each one) ----------

  // lookup/StreamLookup.cpp: chained hash table with the djb2 hash.
  class HashTable {
    constructor() { this.buckets = new Array(BUCKET_COUNT).fill(null); }

    bucketOf(key) {
      let hash = 5381;
      for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 33) + key.charCodeAt(i)) >>> 0;
      return hash % BUCKET_COUNT;
    }

    insert(item) {
      const index = this.bucketOf(item.id);
      this.buckets[index] = { key: item.id, item: item, next: this.buckets[index] };
    }

    find(key) {
      for (let entry = this.buckets[this.bucketOf(key)]; entry; entry = entry.next) {
        if (entry.key === key) return entry.item;
      }
      return null;
    }
  }

  // lookup/StreamLookup.cpp: prefix tree over the titles.
  class Trie {
    constructor() { this.root = { children: new Map(), item: null }; }

    static normalize(value) { return value.replace(/[^A-Za-z0-9]/g, "").toLowerCase(); }

    // Letters come before digits, as in the C++ child array.
    static childIndex(letter) { return /[a-z]/.test(letter) ? letter.charCodeAt(0) - 97 : 26 + Number(letter); }

    insert(item) {
      let node = this.root;
      for (const letter of Trie.normalize(item.title)) {
        const index = Trie.childIndex(letter);
        if (!node.children.has(index)) node.children.set(index, { children: new Map(), item: null });
        node = node.children.get(index);
      }
      node.item = item;
    }

    search(prefix) {
      let node = this.root;
      for (const letter of Trie.normalize(prefix)) {
        node = node.children.get(Trie.childIndex(letter));
        if (!node) return [];
      }
      const found = [];
      this.collect(node, found);
      return found;
    }

    // Depth-first: this node, then every child in order.
    collect(node, found) {
      if (node.item) found.push(node.item);
      [...node.children.keys()].sort((left, right) => left - right)
        .forEach((index) => this.collect(node.children.get(index), found));
    }
  }

  // routing/SourceRouter.cpp: array-backed min-heap, fastest source on top.
  class SourceHeap {
    constructor() { this.heap = []; }

    static priority(source) { return source.latencyMs + (source.online ? 0 : OFFLINE_PENALTY_MS); }

    load(sources) {
      this.heap = [];
      sources.forEach((source) => this.add(source));
    }

    add(source) {
      this.heap.push(source);
      this.siftUp(this.heap.length - 1);
    }

    best() { return this.heap.length && this.heap[0].online ? this.heap[0] : null; }

    failBest() {
      if (!this.best()) return null;
      this.heap[0].online = false;
      this.siftDown(0);
      return this.best();
    }

    less(left, right) { return SourceHeap.priority(this.heap[left]) < SourceHeap.priority(this.heap[right]); }

    swap(left, right) { [this.heap[left], this.heap[right]] = [this.heap[right], this.heap[left]]; }

    siftUp(index) {
      while (index > 0) {
        const parent = (index - 1) >> 1;
        if (!this.less(index, parent)) break;
        this.swap(parent, index);
        index = parent;
      }
    }

    siftDown(index) {
      for (;;) {
        let smallest = index;
        [index * 2 + 1, index * 2 + 2].forEach((child) => {
          if (child < this.heap.length && this.less(child, smallest)) smallest = child;
        });
        if (smallest === index) return;
        this.swap(index, smallest);
        index = smallest;
      }
    }

    // Insertion sort: the heap array itself is only partly ordered.
    ranked() {
      const output = this.heap.slice();
      for (let i = 1; i < output.length; i++) {
        const source = output[i];
        let j = i - 1;
        while (j >= 0 && SourceHeap.priority(output[j]) > SourceHeap.priority(source)) {
          output[j + 1] = output[j];
          j--;
        }
        output[j + 1] = source;
      }
      return output;
    }
  }

  // playback/PlaybackManager.cpp: doubly linked list of episodes.
  class EpisodeList {
    constructor() { this.current = null; }

    load(episodes) {
      this.current = null;
      let tail = null;
      episodes.forEach((episode) => {
        const node = { value: episode, previous: tail, next: null };
        if (tail) tail.next = node;
        else this.current = node;
        tail = node;
      });
    }

    step(forward) {
      const target = this.current && (forward ? this.current.next : this.current.previous);
      if (!target) return null;
      this.current = target;
      return target.value;
    }
  }

  // playback/PlaybackManager.cpp: linked stack, last watched on top.
  class HistoryStack {
    constructor() { this.clear(); }

    clear() {
      this.top = null;
      this.size = 0;
    }

    push(entry) {
      this.top = { value: entry, next: this.top };
      this.size++;
    }

    pop() {
      const node = this.top;
      if (!node) return null;
      this.top = node.next;
      this.size--;
      return node.value;
    }

    toArray() {
      const entries = [];
      for (let node = this.top; node; node = node.next) entries.push(node.value);
      return entries;
    }
  }

  // main.cpp: ring of log lines; a new line replaces the oldest one.
  class LogRing {
    constructor() {
      this.lines = new Array(LOG_CAPACITY);
      this.start = 0;
      this.count = 0;
    }

    add(line) {
      this.lines[(this.start + this.count) % LOG_CAPACITY] = line;
      if (this.count === LOG_CAPACITY) this.start = (this.start + 1) % LOG_CAPACITY;
      else this.count++;
    }

    latest(wanted) {
      const count = Math.min(wanted, this.count);
      return Array.from({ length: count }, (_, i) =>
        this.lines[(this.start + this.count - count + i) % LOG_CAPACITY]);
    }
  }

  // ---------- State ----------

  let catalog = [];
  let table = new HashTable();
  let trie = new Trie();
  let myList = [];
  const heap = new SourceHeap();
  const episodeList = new EpisodeList();
  const history = new HistoryStack();
  const logs = new LogRing();
  const nodes = new Map();
  let routedId = "";
  let nodeSequence = 0;
  // Starts at the clock so that two open tabs never give out the same ID.
  let titleSequence = Date.now();
  let started = null;

  const isAdded = (id) => id.startsWith("USR-");

  function addToLibrary(item) {
    catalog.push(item);
    table.insert(item);
    trie.insert(item);
    item.sources.forEach(addNode);
  }

  function keepInLibrary(test) {
    catalog = catalog.filter(test);
    table = new HashTable();
    trie = new Trie();
    catalog.forEach((item) => {
      table.insert(item);
      trie.insert(item);
    });
  }

  function addNode(source) {
    if (!nodes.has(source.id) && nodes.size < MAX_NODES) nodes.set(source.id, Object.assign({}, source));
  }

  function findTitle(id) {
    const item = table.find(id);
    if (!item) throw new ApiError(404, "Media not found");
    return item;
  }

  function routeTo(item) {
    if (routedId === item.id) return;
    heap.load(item.sources);
    routedId = item.id;
  }

  // ---------- Storage in this browser ----------

  const NOT_SAVED = "This browser could not save the change, so it is lost when the page closes.";

  function readList(key) {
    try {
      const list = JSON.parse(localStorage.getItem(key));
      return Array.isArray(list) ? list : [];
    } catch (_) {
      return [];
    }
  }

  function writeList(key, list) {
    try {
      localStorage.setItem(key, JSON.stringify(list));
    } catch (_) {
      throw new ApiError(500, NOT_SAVED);
    }
  }

  function readLists() {
    myList = readList(MY_LIST_KEY);
    history.clear();
    readList(HISTORY_KEY).reverse().forEach((entry) => history.push(entry));
  }

  const saveHistory = () => writeList(HISTORY_KEY, history.toArray());
  const saveMyList = () => writeList(MY_LIST_KEY, myList);

  function openTitles() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("streamflow-web-library", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("titles", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function withTitles(mode, work) {
    const database = await openTitles();
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction("titles", mode);
        const request = work(transaction.objectStore("titles"));
        transaction.oncomplete = () => resolve(request && request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  }

  async function changeTitles(work) {
    try {
      await withTitles("readwrite", work);
    } catch (_) {
      throw new ApiError(500, NOT_SAVED);
    }
  }

  const saveTitles = (items) => changeTitles((store) => { items.forEach((item) => store.put(item)); });

  // ---------- Reading the catalog ----------

  // Same format as catalog/CatalogLoader.cpp reads.
  function parseLine(line) {
    const fields = line.split("|");
    if (fields.length < 14 || !fields[0] || !fields[2]) return null;
    const sources = fields.slice(13).join("|").split(";").map((entry) => entry.split("^"))
      .filter((parts) => parts.length >= 6).slice(0, MAX_SOURCES)
      .map(([id, name, url, protocol, latency, online]) => ({
        id: id, name: name, url: url, protocol: protocol, latencyMs: parseInt(latency, 10), online: online === "1"
      }));
    const rating = fields[5] ? parseFloat(fields[5]) : 0;
    if (!sources.length || Number.isNaN(rating)) return null;
    return {
      id: fields[0], title: fields[2], subtitle: "", type: fields[1], category: fields[1], genre: fields[3],
      year: fields[4], rating: rating, duration: fields[6], resolution: fields[7], posterUrl: fields[8],
      description: fields[9], seriesId: fields[10].trim(), season: parseInt(fields[11], 10) || 0,
      episode: parseInt(fields[12], 10) || 0, featured: rating >= 8.7, sources: sources
    };
  }

  async function start() {
    let text;
    try {
      const response = await fetch("/catalog.txt");
      if (!response.ok) throw new Error();
      text = await response.text();
    } catch (_) {
      throw new ApiError(503, "The library could not be loaded. Check your connection and try again.");
    }
    text.split(/\r?\n/).forEach((line) => {
      const item = line && line[0] !== "#" ? parseLine(line) : null;
      if (item && !table.find(item.id)) addToLibrary(item);
    });
    try {
      (await withTitles("readonly", (store) => store.getAll())).forEach(addToLibrary);
    } catch (_) {
      logs.add("Titles you added could not be read in this browser.");
    }
    readLists();
    // Another tab of the site changed History or My List.
    window.addEventListener("storage", readLists);
    logs.add("Loaded " + catalog.length + " catalog entries into the hash table and trie in this browser.");
  }

  // ---------- Checks ----------

  function isSafeUrl(url) {
    const match = /^https?:\/\/([^/?#]*)/.exec(url);
    return Boolean(match && match[1]) && !match[1].includes("@") && url.length <= 4096 &&
      !/[\u0000-\u0020\u007f"'<>\\]/.test(url);
  }

  function detectProtocol(url) {
    const extension = (/\.([a-z0-9]+)$/.exec(url.toLowerCase().replace(/[?#].*$/, "")) || [])[1];
    return {
      m3u8: "HLS", mpd: "DASH", mp4: "MP4", m4v: "MP4", webm: "WebM", mp3: "Audio", m4a: "Audio",
      aac: "Audio", ogg: "Audio", opus: "Audio", wav: "Audio"
    }[extension] || "HTTP";
  }

  const textOf = (value) => typeof value === "string" ? value.trim() : "";

  function buildTitle(body) {
    const type = (typeof body.type === "string" ? body.type.trim() : "movie").toLowerCase();
    const item = {
      title: textOf(body.title), subtitle: "", type: type, category: type, genre: textOf(body.genre),
      year: textOf(body.year), rating: 0, duration: "", resolution: textOf(body.resolution),
      posterUrl: textOf(body.posterUrl), description: textOf(body.description), seriesId: "", season: 0, episode: 0,
      featured: false
    };
    if (!item.title || item.title.length > 160 || item.genre.length > 80 || item.year.length > 20 ||
        item.resolution.length > 32 || item.description.length > 4000) {
      throw new ApiError(400, "Title is required; metadata exceeds its length limit");
    }
    if (!MEDIA_TYPES.includes(type)) throw new ApiError(400, "Unsupported media type");
    const url = textOf(body.url);
    if (!isSafeUrl(url)) throw new ApiError(400, "A direct http:// or https:// media URL is required");
    if (item.posterUrl && !isSafeUrl(item.posterUrl)) {
      throw new ApiError(400, "Poster URL must use http:// or https://");
    }
    if (type === "series") {
      item.seriesId = textOf(body.seriesId);
      ["season", "episode"].forEach((name) => {
        const value = body[name] === undefined ? 0 : body[name];
        if (!Number.isInteger(value)) throw new ApiError(400, name + " must be an integer");
        if (value < 0 || value > 999) throw new ApiError(400, "season and episode must be between 0 and 999");
        item[name] = value;
      });
    }
    item.sources = [{
      id: "", name: "User supplied source", url: url, protocol: detectProtocol(url), latencyMs: 0, online: true
    }];
    return item;
  }

  function giveId(item) {
    item.id = "USR-" + (++titleSequence);
    item.sources[0].id = item.id + "-SOURCE-1";
    return item;
  }

  // ---------- Answers ----------

  const mediaJson = (item) => Object.assign({}, item, { sourceCount: item.sources.length });
  const episodeJson = (item) => ({
    id: item.id, title: item.title, seriesId: item.seriesId, season: item.season, episode: item.episode
  });
  const episodesOf = (seriesId) => catalog.filter((item) => item.type === "series" && item.seriesId === seriesId)
    .sort((left, right) => left.season - right.season || left.episode - right.episode).map(episodeJson);
  const created = (body) => ({ status: 201, body: body });
  const ok = (body) => ({ status: 200, body: body });

  const bestLatency = (item) => Math.min(OFFLINE_PENALTY_MS,
    ...item.sources.filter((source) => source.online).map((source) => source.latencyMs));
  const SORTS = {
    latency: (left, right) => bestLatency(left) - bestLatency(right),
    sources: (left, right) => right.sources.length - left.sources.length,
    rating: (left, right) => right.rating - left.rating
  };

  // Each route: method, path pattern and handler(ids from the path, body, query).
  const ROUTES = [
    ["GET", /^\/catalog$/, (_ids, _body, query) => {
      const items = catalog.slice().sort(SORTS[query.get("sort")] || SORTS.rating).map(mediaJson);
      return ok({ items: items, total: items.length });
    }],

    ["POST", /^\/catalog$/, async (_ids, body) => {
      const item = giveId(buildTitle(body));
      addToLibrary(item);
      logs.add("Added user stream " + item.title + ".");
      await saveTitles([item]);
      return created(mediaJson(item));
    }],

    ["POST", /^\/catalog\/import$/, async (_ids, body) => {
      if (!Array.isArray(body.items) || !body.items.length) {
        throw new ApiError(400, "items must be a non-empty array of media entries");
      }
      const incoming = body.items.map((entry, index) => {
        try {
          return buildTitle(entry || {});
        } catch (error) {
          throw new ApiError(400, "Imported entry " + (index + 1) + ": " + error.message);
        }
      });
      const known = new Set(catalog.flatMap((item) => item.sources.map((source) => source.url)));
      const added = incoming.filter((item) => {
        const url = item.sources[0].url;
        return !known.has(url) && known.add(url);
      });
      const duplicates = incoming.length - added.length;
      if (!added.length) return ok({ imported: 0, duplicates: duplicates, items: [] });
      added.forEach((item) => addToLibrary(giveId(item)));
      logs.add("Imported " + added.length + " user-provided media entries.");
      await saveTitles(added);
      return created({ imported: added.length, duplicates: duplicates, items: added.map(mediaJson) });
    }],

    ["DELETE", /^\/catalog\/user$/, async () => {
      const before = catalog.length;
      keepInLibrary((item) => !isAdded(item.id));
      const removed = before - catalog.length;
      myList = myList.filter((id) => !isAdded(id));
      routedId = "";
      logs.add("Removed " + removed + " imported library entries.");
      saveMyList();
      await changeTitles((store) => { store.clear(); });
      return ok({ removed: removed });
    }],

    ["GET", /^\/search$/, (_ids, _body, query) => {
      const wanted = query.get("q") || "";
      return ok({ items: wanted ? trie.search(wanted).map(mediaJson) : [], query: wanted });
    }],

    ["GET", /^\/media\/([^/]+)$/, ([id]) => {
      const item = findTitle(id);
      return ok(Object.assign(mediaJson(item), item.seriesId ? { episodes: episodesOf(item.seriesId) } : {}));
    }],

    ["DELETE", /^\/media\/([^/]+)$/, async ([id]) => {
      if (!isAdded(id)) {
        throw new ApiError(403, "Built-in catalog titles cannot be removed. You can still remove individual sources.");
      }
      const title = findTitle(id).title;
      keepInLibrary((item) => item.id !== id);
      myList = myList.filter((entry) => entry !== id);
      if (routedId === id) routedId = "";
      logs.add("Removed " + title + " from the library.");
      saveMyList();
      await changeTitles((store) => { store.delete(id); });
      return ok({ removed: id, title: title });
    }],

    ["GET", /^\/stream\/([^/]+)\/sources$/, ([id]) => {
      routeTo(findTitle(id));
      return ok({ mediaId: id, sources: heap.ranked() });
    }],

    ["POST", /^\/stream\/([^/]+)\/failover$/, ([id], body) => {
      const item = findTitle(id);
      routeTo(item);
      let failed = heap.best();
      let next;
      // The viewer may have picked a source other than the best one.
      const playing = item.sources.find((source) => source.id === body.sourceId);
      if (playing && playing !== failed) {
        failed = playing;
        playing.online = false;
        heap.load(item.sources);
        next = heap.best();
      } else {
        next = heap.failBest();
      }
      if (failed) logs.add("Source failover for " + item.title + ": " + failed.name + " failed.");
      if (next) logs.add("Promoted " + next.name + " (" + next.latencyMs + " ms).");
      return ok({ mediaId: id, exhausted: !next, failed: failed, source: next, sources: heap.ranked() });
    }],

    ["POST", /^\/stream\/([^/]+)\/mount$/, async ([id], body) => {
      const url = typeof body.url === "string" ? body.url : "";
      if (!isSafeUrl(url)) throw new ApiError(400, "Only safe http:// and https:// URLs are allowed");
      const item = findTitle(id);
      if (item.sources.length >= MAX_SOURCES) throw new ApiError(409, "Media source limit reached");
      routeTo(item);
      let number = item.sources.length + 1;
      while (item.sources.some((source) => source.id === "CUSTOM-" + id + "-" + number)) number++;
      const source = {
        id: "CUSTOM-" + id + "-" + number, name: typeof body.name === "string" ? body.name : "Custom mounted source",
        url: url, protocol: detectProtocol(url), latencyMs: 0, online: true
      };
      item.sources.push(source);
      heap.add(source);
      addNode(source);
      logs.add("Mounted a custom source for " + item.title + ".");
      if (isAdded(id)) await saveTitles([item]);
      return created({ source: source, sources: heap.ranked() });
    }],

    ["DELETE", /^\/stream\/([^/]+)\/sources\/([^/]+)$/, async ([id, sourceId]) => {
      const item = findTitle(id);
      if (!item.sources.some((source) => source.id === sourceId)) throw new ApiError(404, "Source not found");
      if (item.sources.length <= 1) {
        throw new ApiError(409, "This is the only source. Remove the whole title instead.");
      }
      item.sources = item.sources.filter((source) => source.id !== sourceId);
      routedId = "";
      routeTo(item);
      logs.add("Removed a source from " + item.title + ".");
      if (isAdded(id)) await saveTitles([item]);
      return ok({ mediaId: id, removedSourceId: sourceId, sources: heap.ranked() });
    }],

    ["GET", /^\/playback\/series\/([^/]+)$/, ([id]) => {
      const item = findTitle(id);
      const seriesId = item.seriesId || item.id;
      const episodes = episodesOf(seriesId);
      episodeList.load(episodes);
      return ok({ seriesId: seriesId, episodes: episodes, current: episodes[0] || null });
    }],

    ["POST", /^\/playback\/step$/, (_ids, body) => {
      if (body.direction !== "prev" && body.direction !== "next") {
        throw new ApiError(400, "direction must be prev or next");
      }
      const episode = episodeList.step(body.direction === "next");
      if (!episode) throw new ApiError(409, "No episode in that direction");
      const item = table.find(episode.id);
      return ok({ episode: episode, media: item ? mediaJson(item) : null });
    }],

    ["GET", /^\/history$/, () => ok({ items: history.toArray() })],

    ["POST", /^\/history\/push$/, (_ids, body) => {
      const item = findTitle(String(body.id));
      const seconds = Number.isFinite(body.progressSeconds) ? Math.max(0, body.progressSeconds) : 0;
      const entry = { id: item.id, title: item.title, progressSeconds: seconds };
      history.push(entry);
      saveHistory();
      return created({ item: entry, count: history.size });
    }],

    ["POST", /^\/history\/pop$/, () => {
      const entry = history.pop();
      if (!entry) throw new ApiError(404, "History is empty");
      saveHistory();
      return ok(entry);
    }],

    ["DELETE", /^\/history$/, () => {
      history.clear();
      saveHistory();
      return ok({ items: [] });
    }],

    ["GET", /^\/mylist$/, () => ok({ items: myList.map((id) => table.find(id)).filter(Boolean).map(mediaJson) })],

    ["POST", /^\/mylist\/toggle$/, (_ids, body) => {
      const id = findTitle(String(body.id)).id;
      const saved = !myList.includes(id);
      myList = saved ? myList.concat(id) : myList.filter((entry) => entry !== id);
      saveMyList();
      return ok({ id: id, saved: saved, count: myList.length });
    }],

    ["GET", /^\/nodes$/, () => ok({ nodes: [...nodes.values()] })],

    ["POST", /^\/nodes$/, (_ids, body) => {
      const url = typeof body.url === "string" ? body.url : "";
      if (!isSafeUrl(url)) throw new ApiError(400, "Only safe http:// and https:// URLs are allowed");
      if (nodes.size >= MAX_NODES) throw new ApiError(409, "Node limit reached");
      const node = {
        id: "NODE-" + (nodeSequence++), name: typeof body.name === "string" ? body.name : "Custom connector", url: url,
        protocol: typeof body.protocol === "string" ? body.protocol : "HLS", latencyMs: 0, online: true
      };
      nodes.set(node.id, node);
      logs.add("Registered connector node " + node.name + ".");
      return created(node);
    }],

    ["PATCH", /^\/nodes\/([^/]+)$/, ([id], body) => {
      const node = nodes.get(id);
      if (!node) throw new ApiError(404, "Node not found");
      if (typeof body.online !== "boolean") throw new ApiError(400, "online must be a boolean");
      node.online = body.online;
      logs.add("Updated connector node " + node.name + ".");
      return ok(node);
    }],

    ["POST", /^\/nodes\/ping$/, () => {
      const all = [...nodes.values()];
      let updated = 0;
      // The C++ server fills in the same example values.
      all.forEach((node, index) => {
        if (!node.online) return;
        node.latencyMs = 11 + index * 19 % 89;
        updated++;
      });
      logs.add("Network sweep completed across " + updated + " online nodes.");
      return ok({ updated: updated, nodes: all });
    }],

    ["GET", /^\/telemetry$/, () => {
      const online = [...nodes.values()].filter((node) => node.online);
      const total = online.reduce((sum, node) => sum + node.latencyMs, 0);
      return ok({
        avgRttMs: online.length ? total / online.length : 0, nodesOnline: online.length, nodesTotal: nodes.size,
        threadsPool: 1, logs: logs.latest(12)
      });
    }]
  ];

  // Takes the same arguments as fetch() and gives back a Response.
  async function request(path, config) {
    const options = config || {};
    const url = new URL(path, location.origin);
    const method = options.method || "GET";
    const route = url.pathname.replace(/^\/api\/v1/, "");
    let answer;
    try {
      started = started || start();
      try {
        await started;
      } catch (error) {
        started = null;    // "Try again" loads the library once more.
        throw error;
      }
      const found = ROUTES.find(([verb, pattern]) => verb === method && pattern.test(route));
      if (!found) throw new ApiError(404, "Route not found");
      const ids = found[1].exec(route).slice(1).map(decodeURIComponent);
      answer = await found[2](ids, options.body ? JSON.parse(options.body) : {}, url.searchParams);
    } catch (error) {
      answer = { status: error.status || 500, body: { error: error.message } };
    }
    return new Response(JSON.stringify(answer.body), {
      status: answer.status, headers: { "Content-Type": "application/json; charset=utf-8" }
    });
  }

  window.SFBackend = { request: request };
})();

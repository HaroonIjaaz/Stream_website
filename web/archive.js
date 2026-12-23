// Internet Archive connector: free films, cartoons, TV and music.
//
// No key or account is needed. Only two public, CORS-enabled endpoints
// are used: advancedsearch.php (find items) and /metadata/<id> (find the
// playable files inside one item). This module only returns data; app.js
// draws it.
//
// Searches are limited to items tagged public domain / Creative Commons,
// or to collections the Archive curates itself. Those tags are set by the
// uploader, so they are a filter and not a legal guarantee.
(function () {
  "use strict";

  const SEARCH_URL = "https://archive.org/advancedsearch.php";
  const ROWS = 24;
  const OPEN_LICENSE = "(licenseurl:*publicdomain* OR licenseurl:*creativecommons*)";
  const NOT_ADULT = " AND NOT subject:(adult OR erotic OR erotica OR nudist OR nudity OR burlesque OR exploitation)" +
    " AND NOT title:(sex OR nude OR nudist OR erotic OR teaserama)";

  const KINDS = {
    cartoons: {
      type: "movie", genre: "Cartoon",
      query: "(collection:classic_cartoons OR (collection:animationandcartoons AND " +
        "licenseurl:*publicdomain* AND year:[1900 TO 1965]))"
    },
    movies: {
      type: "movie", genre: "Classic film",
      query: "(collection:feature_films OR collection:silent_films OR collection:film_noir" +
        " OR collection:scifi_horror OR collection:comedy_films) AND licenseurl:*publicdomain* AND year:[1900 TO 1975]"
    },
    series: {
      type: "series", genre: "Classic TV",
      query: "collection:classic_tv AND licenseurl:*publicdomain* AND NOT year:[1976 TO 2030]"
    },
    sports: {
      type: "sports", genre: "Sports film",
      query: "collection:sports AND " + OPEN_LICENSE
    },
    music: {
      type: "music", genre: "Netlabel",
      query: "collection:netlabels AND licenseurl:*creativecommons*", audio: true
    },
    documentaries: {
      type: "movie", genre: "Documentary",
      query: "collection:prelinger"
    }
  };
  KINDS.all = {
    type: "movie", genre: "Free archive",
    query: "((" + KINDS.cartoons.query + ") OR (" + KINDS.movies.query + ") OR (" +
      KINDS.series.query + ") OR (" + KINDS.documentaries.query + "))"
  };

  const searchCache = new Map();
  const itemCache = new Map();

  function plain(value) {
    const joined = Array.isArray(value) ? value.join(" ") : String(value == null ? "" : value);
    const holder = new DOMParser().parseFromString(joined, "text/html");
    return holder.body.textContent.replace(/\s+/g, " ").trim();
  }

  function seconds(value) {
    if (value == null || value === "") return 0;
    const parts = String(value).split(":").map(Number);
    if (parts.some((part) => !Number.isFinite(part))) return 0;
    return parts.reduce((total, part) => total * 60 + part, 0);
  }

  async function getJson(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 20000);
    try {
      const response = await fetch(url, {
        credentials: "omit", referrerPolicy: "no-referrer", signal: controller.signal
      });
      if (!response.ok) throw new Error("Internet Archive returned HTTP " + response.status + ".");
      return await response.json();
    } catch (error) {
      if (error.name === "AbortError") throw new Error("Internet Archive took too long to answer.");
      if (error.name === "TypeError") throw new Error("Could not reach the Internet Archive. Check your connection.");
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  function thumbnail(identifier) {
    return "https://archive.org/services/img/" + encodeURIComponent(identifier);
  }

  // Words only: quotes, colons and brackets are search operators.
  function safeWords(query) {
    return String(query || "").replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/).filter(Boolean).slice(0, 8);
  }

  function toMedia(doc, kindName) {
    const kind = KINDS[kindName] || KINDS.all;
    const collections = [].concat(doc.collection || []);
    let type = kind.type;
    let genre = kind.genre;
    if (kindName === "all") {
      if (collections.includes("classic_tv")) { type = "series"; genre = KINDS.series.genre; }
      else if (collections.some((name) => /cartoon/i.test(name))) genre = KINDS.cartoons.genre;
      else if (collections.includes("prelinger")) genre = KINDS.documentaries.genre;
      else genre = KINDS.movies.genre;
    }
    return {
      id: "IA-" + doc.identifier,
      identifier: doc.identifier,
      remote: true,
      type: type,
      genre: genre,
      title: plain(doc.title) || doc.identifier,
      creator: plain(doc.creator).slice(0, 80),
      year: String(doc.year || "").slice(0, 4),
      description: plain(doc.description).slice(0, 1200),
      posterUrl: thumbnail(doc.identifier),
      durationSeconds: seconds(doc.runtime),
      sources: [],
      sourceCount: 1
    };
  }

  async function search(kindName, query, page) {
    const kind = KINDS[kindName] || KINDS.all;
    const words = safeWords(query);
    const textQuery = words.length
      ? " AND (title:(" + words.join(" AND ") + ") OR subject:(" + words.join(" AND ") + "))" : "";
    const params = new URLSearchParams({
      q: (kind.audio ? "mediatype:audio" : "mediatype:movies") + " AND (" + kind.query + ")" +
        textQuery + NOT_ADULT,
      rows: String(ROWS), page: String(page || 1), output: "json"
    });
    ["identifier", "title", "year", "creator", "description", "runtime", "collection"]
      .forEach((field) => params.append("fl[]", field));
    params.append("sort[]", "downloads desc");
    const url = SEARCH_URL + "?" + params.toString();
    if (!searchCache.has(url)) {
      searchCache.set(url, getJson(url).catch((error) => {
        searchCache.delete(url);
        throw error;
      }));
    }
    const data = await searchCache.get(url);
    const response = data.response || { docs: [], numFound: 0 };
    return {
      items: (response.docs || []).filter((doc) => doc.identifier)
        .map((doc) => toMedia(doc, kindName)),
      total: Number(response.numFound) || 0,
      hasMore: (page || 1) * ROWS < Number(response.numFound || 0)
    };
  }

  function formatRank(file) {
    const format = String(file.format || "").toLowerCase();
    if (/^h\.264/.test(format)) return 0;
    if (/mpeg4/.test(format) && !/512/.test(format)) return 1;
    if (/512kb/.test(format)) return 2;
    if (/mp3/.test(format)) return 0;
    return 3;
  }

  // One Archive item can hold a single film or a whole season. Files made
  // from the same original are quality variants of one episode.
  function groupFiles(files, extension) {
    const groups = new Map();
    files.filter((file) => extension.test(file.name) && file.private !== "true").forEach((file) => {
      const origin = file.source === "original" ? file.name : (file.original || file.name);
      const key = String(origin).replace(/\.[a-z0-9]+$/i, "").replace(/(_512kb|\.ia|_ipod)$/i, "");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(file);
    });
    return Array.from(groups.entries())
      .sort((left, right) => left[0].localeCompare(right[0], undefined, { numeric: true }));
  }

  function fileUrl(identifier, name) {
    return "https://archive.org/download/" + encodeURIComponent(identifier) + "/" +
      name.split("/").map(encodeURIComponent).join("/");
  }

  function prettyName(name) {
    return name.split("/").pop().replace(/[_.]+/g, " ").replace(/\s+/g, " ").trim();
  }

  // Turns a search result into something the player can open:
  // { sources, episodes } where every episode has its own ranked sources.
  async function resolve(media) {
    const identifier = media.identifier;
    if (!itemCache.has(identifier)) {
      itemCache.set(identifier, getJson("https://archive.org/metadata/" +
        encodeURIComponent(identifier)).catch((error) => {
        itemCache.delete(identifier);
        throw error;
      }));
    }
    const data = await itemCache.get(identifier);
    const files = data.files || [];
    const audio = media.type === "music";
    const groups = groupFiles(files, audio ? /\.mp3$/i : /\.mp4$/i);
    if (!groups.length) {
      throw new Error("This archive item has no file a browser can play.");
    }
    const episodes = groups.map(([key, variants], index) => {
      variants.sort((left, right) => formatRank(left) - formatRank(right));
      const still = files.filter((file) => file.format === "Thumbnail" &&
        file.name.includes(key.split("/").pop()))
        .sort((left, right) => Number(right.size || 0) - Number(left.size || 0))[0];
      return {
        id: groups.length === 1 ? media.id : media.id + "::" + index,
        identifier: identifier,
        parentId: media.id,
        remote: true,
        type: media.type,
        genre: media.genre,
        year: media.year,
        description: media.description,
        creator: media.creator,
        title: groups.length === 1 ? media.title :
          (variants[0].title ? plain(variants[0].title) : prettyName(key)),
        posterUrl: groups.length > 1 && still
          ? fileUrl(identifier, still.name) : media.posterUrl,
        durationSeconds: seconds(variants[0].length),
        sources: variants.slice(0, 3).map((file, order) => ({
          id: "IA-SRC-" + index + "-" + order,
          name: "Internet Archive" + (file.height ? " " + file.height + "p" : "") +
            (order ? " mirror " + order : ""),
          url: fileUrl(identifier, file.name),
          protocol: audio ? "AUDIO" : "MP4",
          latencyMs: 0,
          online: true
        }))
      };
    });
    return { episodes: episodes };
  }

  window.SFArchive = {
    search: search,
    resolve: resolve,
    itemPage: (identifier) => "https://archive.org/details/" + encodeURIComponent(identifier)
  };
})();

// Moving previews: small pictures over the seek bar, and videos that play
// inside a card after the mouse (or a finger) rests on it for two seconds.
//
// SFPreview.forSeek(source) returns { draw(seconds, holder), destroy() }.
// SFPreview.watchCards(findSource) starts the card previews. app.js decides
// which file belongs to a title; this file only shows it.
(function () {
  "use strict";

  const HOLD_MS = 2000;
  const PRELOAD_MS = 700;       // Loading starts early so playback can begin on time.
  const FRAME_STEP = 5;         // Seconds between two seek pictures.
  const FRAME_LIMIT = 150;
  const REST_MS = 130;          // The mouse has to rest this long before a frame loads.
  const MOVE_LIMIT = 12;        // A finger that moves further is scrolling.

  // ---------- Pictures over the seek bar ----------

  // Reads frames from a second, muted copy of the video in its smallest size.
  function videoFrames(url) {
    const video = document.createElement("video");
    const frames = new Map();
    let wanted = -1;
    let loading = -1;
    let holder = null;
    let timer = null;
    video.muted = true;
    video.preload = "auto";
    video.src = url;

    const nearest = (step) => {
      for (let gap = 0; gap <= 4; gap += 1) {
        if (frames.has(step - gap)) return frames.get(step - gap);
        if (frames.has(step + gap)) return frames.get(step + gap);
      }
      return null;
    };
    const show = () => {
      const frame = nearest(wanted);
      if (holder && frame && holder.firstChild !== frame) holder.replaceChildren(frame);
      if (holder) holder.classList.toggle("empty", !frame);
    };
    const load = () => {
      if (loading >= 0 || wanted < 0 || frames.has(wanted) || video.readyState < 1) return;
      loading = wanted;
      video.currentTime = Math.min(loading * FRAME_STEP + 0.1, Math.max(0, video.duration - 0.5));
    };
    video.addEventListener("loadedmetadata", load);
    video.addEventListener("seeked", () => {
      if (loading < 0) return;
      const canvas = document.createElement("canvas");
      canvas.width = 176;
      canvas.height = Math.round(176 * video.videoHeight / (video.videoWidth || 1)) || 99;
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      if (frames.size >= FRAME_LIMIT) frames.delete(frames.keys().next().value);
      frames.set(loading, canvas);
      loading = -1;
      show();
      load();
    });
    return {
      draw: (seconds, target) => {
        holder = target;
        wanted = Math.floor(seconds / FRAME_STEP);
        show();
        clearTimeout(timer);
        timer = setTimeout(load, REST_MS);
      },
      destroy: () => {
        holder = null;
        clearTimeout(timer);
        video.removeAttribute("src");
        video.load();
      }
    };
  }

  // The Internet Archive keeps ready-made stills of every video. The number
  // at the end of each file name is its position in seconds.
  function archiveFrames(identifier, fileName) {
    const image = new Image();
    let stills = [];
    let last = null;
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    const stem = (name) => name.replace(/\.[^.]+$/, "").replace(/(_512kb|\.ia|_archive)$/i, "").toLowerCase();
    fetch("https://archive.org/metadata/" + encodeURIComponent(identifier) + "/files")
      .then((response) => response.json())
      .then((data) => {
        const all = (data.result || []).filter((file) => file.format === "Thumbnail" && /_\d{6}\.jpg$/.test(file.name));
        const own = all.filter((file) => stem(file.original || "") === stem(fileName));
        const single = new Set(all.map((file) => file.original)).size === 1;
        stills = (own.length ? own : single ? all : []).map((file) => ({
          at: Number(file.name.match(/_(\d{6})\.jpg$/)[1]),
          url: "https://archive.org/download/" + encodeURIComponent(identifier) + "/" +
            file.name.split("/").map(encodeURIComponent).join("/")
        })).sort((left, right) => left.at - right.at);
        if (last) draw(last.seconds, last.holder);
      }).catch(() => {});

    function draw(seconds, holder) {
      last = { seconds: seconds, holder: holder };
      if (!stills.length) return holder.classList.add("empty");
      const still = stills.reduce((best, entry) =>
        Math.abs(entry.at - seconds) < Math.abs(best.at - seconds) ? entry : best);
      if (image.src !== still.url) image.src = still.url;
      if (holder.firstChild !== image) holder.replaceChildren(image);
      holder.classList.remove("empty");
    }
    return { draw: draw, destroy: () => { last = null; } };
  }

  function forSeek(source) {
    if (!source) return null;
    let frames = null;    // Nothing is downloaded until the first hover.
    return {
      draw: (seconds, holder) => {
        if (!frames) {
          frames = source.identifier ? archiveFrames(source.identifier, source.fileName) : videoFrames(source.url);
        }
        frames.draw(seconds, holder);
      },
      destroy: () => { if (frames) frames.destroy(); }
    };
  }

  // ---------- Videos inside cards ----------

  let active = null;    // The card that is waiting for, or playing, a preview.
  let findSource = null;
  let blockClickUntil = 0;

  function stop() {
    if (!active) return;
    const old = active;
    active = null;
    clearTimeout(old.loadTimer);
    clearTimeout(old.showTimer);
    if (old.hls) old.hls.destroy();
    if (old.video) {
      old.video.pause();
      old.video.removeAttribute("src");
      old.video.load();
    }
    if (old.layer) old.layer.remove();
    old.thumb.classList.remove("previewing", "preview-waiting");
  }

  function reveal(entry) {
    if (active !== entry || !entry.held || !entry.playing) return;
    entry.thumb.classList.remove("preview-waiting");
    entry.thumb.classList.add("previewing");
  }

  async function load(entry) {
    let source = null;
    try { source = await findSource(entry.id); } catch (_) {}
    if (active !== entry) return;
    if (!source) return stop();
    const layer = document.createElement("span");
    layer.className = "thumb-preview";
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.loop = true;
    const line = document.createElement("i");
    layer.append(video, line);
    entry.layer = layer;
    entry.video = video;
    entry.thumb.append(layer);
    video.addEventListener("playing", () => {
      entry.playing = true;
      reveal(entry);
    });
    video.addEventListener("timeupdate", () => {
      if (Number.isFinite(video.duration)) line.style.width = (video.currentTime / video.duration * 100) + "%";
    });
    video.addEventListener("error", () => { if (active === entry) stop(); });
    video.addEventListener("loadedmetadata", () => {
      const start = source.startAt || (source.skipIntro && video.duration > 120 ? video.duration * 0.08 : 0);
      if (start && Number.isFinite(video.duration)) video.currentTime = start;
      video.play().catch(() => {});
    }, { once: true });
    if (source.hls) {
      if (!window.Hls || !window.Hls.isSupported()) return stop();
      entry.hls = new window.Hls({ startLevel: 0, maxBufferLength: 8, backBufferLength: 0 });
      entry.hls.on(window.Hls.Events.MANIFEST_PARSED, () => { entry.hls.autoLevelCapping = 0; });
      entry.hls.on(window.Hls.Events.ERROR, (_event, data) => {
        if (data.fatal && active === entry) stop();
      });
      entry.hls.loadSource(source.url);
      entry.hls.attachMedia(video);
    } else {
      video.src = source.url;
    }
  }

  function begin(card, touch) {
    const thumb = card.querySelector(".thumb");
    if (!thumb || !card.dataset.play) return;
    stop();
    const entry = { card: card, thumb: thumb, id: card.dataset.play, touch: touch, held: false, playing: false };
    active = entry;
    entry.loadTimer = setTimeout(() => load(entry), PRELOAD_MS);
    entry.showTimer = setTimeout(() => {
      entry.held = true;
      if (!entry.playing) thumb.classList.add("preview-waiting");
      reveal(entry);
    }, HOLD_MS);
  }

  function watchCards(finder) {
    findSource = finder;
    const cardOf = (event) => event.target.closest && event.target.closest(".media-card, .side-card, .history-row");
    const allowed = () => !matchMedia("(prefers-reduced-motion: reduce)").matches &&
      !(navigator.connection && navigator.connection.saveData);
    let finger = null;

    document.addEventListener("pointerover", (event) => {
      if (event.pointerType !== "mouse" || event.buttons) return;
      const card = cardOf(event);
      if (active && !active.touch && active.card !== card) stop();
      if (card && !active && allowed()) begin(card, false);
    });
    document.documentElement.addEventListener("pointerleave", () => { if (active && !active.touch) stop(); });

    document.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse") return stop();
      const card = cardOf(event);
      if (active && active.card !== card) stop();
      if (!card || active || !allowed() || !event.target.closest(".thumb")) return;
      finger = { x: event.clientX, y: event.clientY };
      begin(card, true);
    });
    document.addEventListener("pointermove", (event) => {
      if (!finger || Math.hypot(event.clientX - finger.x, event.clientY - finger.y) < MOVE_LIMIT) return;
      finger = null;
      if (active && active.touch && !active.held) stop();
    });
    const lift = () => {
      if (!finger) return;
      finger = null;
      if (!active || !active.touch) return;
      // A short tap opens the title. After a full hold the preview keeps
      // playing and the lifted finger must not count as a tap.
      if (active.held) blockClickUntil = Date.now() + 500;
      else stop();
    };
    document.addEventListener("pointerup", lift);
    document.addEventListener("pointercancel", lift);
    document.addEventListener("contextmenu", (event) => {
      if (active && active.touch && event.target.closest(".thumb")) event.preventDefault();
    });
    document.addEventListener("click", (event) => {
      if (Date.now() < blockClickUntil) {
        blockClickUntil = 0;
        event.preventDefault();
        event.stopPropagation();
      } else {
        stop();
      }
    }, true);
    document.addEventListener("scroll", () => {
      if (!active) return;
      const box = active.thumb.getBoundingClientRect();
      if (!active.held || box.bottom < 0 || box.top > innerHeight) stop();
    }, { capture: true, passive: true });
    document.addEventListener("visibilitychange", () => { if (document.hidden) stop(); });
  }

  window.SFPreview = { forSeek: forSeek, watchCards: watchCards, stop: stop };
})();

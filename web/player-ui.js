// Custom media player controls.
//
// SFPlayerUI.mount(stage, media, options) draws the control bar over a
// <video> or <audio> element and wires mouse, touch and keyboard. It knows
// nothing about sources or failover; app.js owns those and tells the
// controls about quality levels through setQualities().
(function () {
  "use strict";

  const PREFS_KEY = "streamflow_player_v1";
  const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  const IDLE_MS = 2600;
  const icon = window.SFIcon;

  function loadPrefs() {
    try {
      return Object.assign({ volume: 1, muted: false, theatre: false, autoplay: true },
        JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"));
    } catch (_) {
      return { volume: 1, muted: false, theatre: false, autoplay: true };
    }
  }
  const prefs = loadPrefs();
  function savePrefs() {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }

  function clock(value) {
    const total = Math.max(0, Math.floor(Number(value) || 0));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const seconds = String(total % 60).padStart(2, "0");
    return hours ? hours + ":" + String(minutes).padStart(2, "0") + ":" + seconds
      : minutes + ":" + seconds;
  }

  function controlsMarkup(options) {
    const button = (name, glyph, tip) => '<button type="button" class="pc-button" data-pc="' +
      name + '" data-tip="' + tip + '" aria-label="' + tip + '">' + icon(glyph) + '</button>';
    return '<div class="pc-shade"></div>' +
      '<div class="pc-flash" aria-hidden="true"></div>' +
      '<button type="button" class="pc-big" data-pc="play" aria-label="Play">' + icon("play") + '</button>' +
      '<div class="pc-bar">' +
      '<div class="pc-seek"><input type="range" class="pc-range" data-pc-seek min="0" max="1000" value="0" step="1" aria-label="Seek">' +
      '<span class="pc-seek-tip" hidden><span class="pc-seek-frame empty"></span>' +
      '<span class="pc-seek-time"></span></span></div>' +
      '<div class="pc-row">' +
      (options.onPrev ? button("prev", "prev", "Previous (Shift+P)") : "") +
      button("play", "play", "Play (K)") +
      (options.onNext ? button("next", "next", "Next (Shift+N)") : "") +
      '<span class="pc-skip">' + button("back", "back10", "Back 10 seconds (J)") +
      button("forward", "forward10", "Forward 10 seconds (L)") + '</span>' +
      '<div class="pc-volume">' + button("mute", "volume", "Mute (M)") +
      '<input type="range" class="pc-range" data-pc-volume min="0" max="100" step="1" aria-label="Volume"></div>' +
      '<button type="button" class="pc-live" data-pc="live" hidden><i></i>Live</button>' +
      '<span class="pc-time"><span data-pc-now>0:00</span><span data-pc-total></span></span>' +
      '<span class="pc-space"></span>' +
      '<span hidden data-pc-cc>' + button("captions", "captions", "Subtitles (C)") + '</span>' +
      button("settings", "gear", "Settings") +
      button("mini", "pip", "Mini player (I)") +
      (options.audio ? "" : button("theatre", "theatre", "Theatre mode (T)") +
        button("fullscreen", "expand", "Full screen (F)")) +
      '</div></div><div class="pc-menu" hidden></div>';
  }

  function mount(stage, media, options) {
    const listeners = new AbortController();
    const on = (target, type, handler, extra) =>
      target.addEventListener(type, handler, Object.assign({ signal: listeners.signal }, extra || {}));

    const root = document.createElement("div");
    root.className = "pc" + (options.audio ? " pc-audio" : "");
    root.innerHTML = controlsMarkup(options);
    stage.appendChild(root);

    const find = (selector) => root.querySelector(selector);
    const seek = find("[data-pc-seek]");
    const seekTip = find(".pc-seek-tip");
    const seekFrame = find(".pc-seek-frame");
    const volume = find("[data-pc-volume]");
    const menu = find(".pc-menu");
    const liveButton = find(".pc-live");
    let idleTimer = null;
    let seeking = false;
    let qualities = [];
    let quality = -1;
    let chooseQuality = null;
    let menuView = "main";
    let lastTap = 0;

    const isLive = () => options.live || media.duration === Infinity;
    const liveEdge = () => media.seekable.length ? media.seekable.end(media.seekable.length - 1) : 0;

    function setGlyph(name, glyph, label) {
      root.querySelectorAll('[data-pc="' + name + '"]').forEach((control) => {
        control.innerHTML = icon(glyph);
        if (label) {
          control.setAttribute("aria-label", label);
          if (control.dataset.tip) control.dataset.tip = label;
        }
      });
    }

    function wake() {
      stage.classList.remove("idle");
      clearTimeout(idleTimer);
      if (options.audio) return;
      idleTimer = setTimeout(() => {
        const usingKeyboard = root.querySelector(":focus-visible");
        if (!media.paused && menu.hidden && !seeking && !usingKeyboard) stage.classList.add("idle");
      }, IDLE_MS);
    }

    function flash(glyph) {
      const badge = find(".pc-flash");
      badge.innerHTML = icon(glyph);
      badge.classList.remove("show");
      void badge.offsetWidth;
      badge.classList.add("show");
    }

    function togglePlay(showFlash) {
      if (media.paused) {
        media.play().catch(() => {});
        if (showFlash) flash("play");
      } else {
        media.pause();
        if (showFlash) flash("pause");
      }
    }

    function skip(amount) {
      if (isLive() && !media.seekable.length) return;
      const end = isLive() ? liveEdge() : (media.duration || 0);
      media.currentTime = Math.min(end, Math.max(0, media.currentTime + amount));
      flash(amount < 0 ? "back10" : "forward10");
    }

    function setVolume(value) {
      media.volume = Math.min(1, Math.max(0, value));
      media.muted = media.volume === 0;
    }

    function drawProgress() {
      const live = isLive();
      const total = Number.isFinite(media.duration) ? media.duration : 0;
      root.classList.toggle("is-live", live);
      liveButton.hidden = !live;
      if (live) {
        const behind = liveEdge() - media.currentTime;
        liveButton.classList.toggle("at-edge", behind < 12);
        find("[data-pc-now]").textContent = "";
        find("[data-pc-total]").textContent = "";
        return;
      }
      if (!seeking) seek.value = total ? Math.round(media.currentTime / total * 1000) : 0;
      let loaded = 0;
      for (let i = 0; i < media.buffered.length; i += 1) {
        if (media.buffered.start(i) <= media.currentTime + 0.5) loaded = media.buffered.end(i);
      }
      seek.style.setProperty("--fill", (seek.value / 10) + "%");
      seek.style.setProperty("--loaded", (total ? loaded / total * 100 : 0) + "%");
      const shown = seeking ? seek.value / 1000 * total : media.currentTime;
      seek.setAttribute("aria-valuetext", clock(shown) + " of " + clock(total));
      find("[data-pc-now]").textContent = clock(shown);
      find("[data-pc-total]").textContent = total ? " / " + clock(total) : "";
    }

    function drawVolume() {
      const level = media.muted ? 0 : media.volume;
      volume.value = Math.round(level * 100);
      volume.style.setProperty("--fill", volume.value + "%");
      setGlyph("mute", level === 0 ? "mute" : level < 0.5 ? "volumeLow" : "volume",
        level === 0 ? "Unmute (M)" : "Mute (M)");
    }

    function textTracks() {
      return Array.from(media.textTracks || []).filter((track) =>
        track.kind === "subtitles" || track.kind === "captions");
    }

    function drawCaptions() {
      const tracks = textTracks();
      find("[data-pc-cc]").hidden = !tracks.length;
      const active = tracks.some((track) => track.mode === "showing");
      const control = find('[data-pc="captions"]');
      control.classList.toggle("active", active);
      control.setAttribute("aria-pressed", String(active));
    }

    function toggleCaptions() {
      const tracks = textTracks();
      if (!tracks.length) return;
      const showing = tracks.some((track) => track.mode === "showing");
      tracks.forEach((track, index) => {
        track.mode = !showing && index === 0 ? "showing" : "disabled";
      });
      drawCaptions();
    }

    function menuItem(view, value, label, active) {
      return '<button type="button" role="menuitemradio" aria-checked="' + active +
        '" data-pc-choose="' + view + '" data-value="' + value + '">' +
        '<span class="pc-tick">' + (active ? icon("check") : "") + '</span>' + label + '</button>';
    }

    function drawMenu() {
      const speedLabel = media.playbackRate === 1 ? "Normal" : media.playbackRate + "×";
      const current = qualities.find((level) => level.value === quality);
      if (menuView === "main") {
        menu.innerHTML = (isLive() ? "" :
          '<button type="button" data-pc-view="speed"><span>Playback speed</span><em>' + speedLabel +
          icon("right") + '</em></button>') +
          '<button type="button" data-pc-view="quality" ' + (qualities.length > 1 ? "" : "disabled") +
          '><span>Quality</span><em>' + (current ? current.label : "Auto") +
          (qualities.length > 1 ? icon("right") : "") + '</em></button>' +
          (options.onNext ? '<button type="button" role="menuitemcheckbox" aria-checked="' + prefs.autoplay +
            '" data-pc-autoplay><span>Autoplay next</span><em>' + (prefs.autoplay ? "On" : "Off") +
            '</em></button>' : "") +
          (!options.audio && document.pictureInPictureEnabled
            ? '<button type="button" data-pc="pip"><span>Picture in picture</span></button>' : "");
        return;
      }
      const title = menuView === "speed" ? "Playback speed" : "Quality";
      menu.innerHTML = '<button type="button" class="pc-menu-back" data-pc-view="main">' +
        icon("left") + '<span>' + title + '</span></button>' +
        (menuView === "speed"
          ? SPEEDS.map((speed) => menuItem("speed", speed, speed === 1 ? "Normal" : speed + "×",
            media.playbackRate === speed)).join("")
          : qualities.map((level) => menuItem("quality", level.value, level.label,
            level.value === quality)).join(""));
    }

    function showMenu(show) {
      menu.hidden = !show;
      find('[data-pc="settings"]').setAttribute("aria-expanded", String(show));
      menuView = "main";
      if (show) drawMenu();
      wake();
    }

    function toggleTheatre() {
      prefs.theatre = !prefs.theatre;
      savePrefs();
      options.onTheatre(prefs.theatre);
    }

    function toggleFullscreen() {
      if (document.fullscreenElement) return document.exitFullscreen();
      if (!stage.requestFullscreen) {
        // iPhones only allow the video element itself to fill the screen.
        if (media.webkitEnterFullscreen) media.webkitEnterFullscreen();
        return;
      }
      stage.requestFullscreen().then(() => {
        if (matchMedia("(pointer: coarse)").matches && screen.orientation && screen.orientation.lock) {
          return screen.orientation.lock("landscape");
        }
      }).catch(() => {});
    }

    function togglePip() {
      if (document.pictureInPictureElement) document.exitPictureInPicture();
      else if (media.requestPictureInPicture) media.requestPictureInPicture().catch(() => {});
    }

    const actions = {
      play: () => togglePlay(false),
      back: () => skip(-10),
      forward: () => skip(10),
      mute: () => { media.muted = !media.muted; if (!media.muted && media.volume === 0) media.volume = 0.5; },
      live: () => { media.currentTime = Math.max(0, liveEdge() - 3); media.play().catch(() => {}); },
      captions: toggleCaptions,
      settings: () => showMenu(menu.hidden),
      pip: () => { showMenu(false); togglePip(); },
      mini: () => options.onMini(),
      theatre: toggleTheatre,
      fullscreen: toggleFullscreen,
      next: () => options.onNext && options.onNext(),
      prev: () => options.onPrev && options.onPrev()
    };

    on(root, "click", (event) => {
      const control = event.target.closest("button");
      if (!control) {
        if (event.target.closest(".pc-bar, .pc-menu")) return;
        if (options.isSmall()) return options.onMini();
        if (!menu.hidden) return showMenu(false);
        if (event.pointerType === "touch") {
          // Two quick taps on the left or right third skip ten seconds.
          const box = stage.getBoundingClientRect();
          const place = (event.clientX - box.left) / box.width;
          const again = Date.now() - lastTap < 320;
          lastTap = Date.now();
          if (again && (place < 0.34 || place > 0.66)) return skip(place < 0.5 ? -10 : 10);
          // A single tap shows or hides the controls instead of pausing.
          if (stage.classList.contains("idle") || media.paused) return wake();
          return stage.classList.add("idle");
        }
        return togglePlay(true);
      }
      event.stopPropagation();
      if (control.dataset.pcView) {
        menuView = control.dataset.pcView;
        return drawMenu();
      }
      if (control.dataset.pcAutoplay != null) {
        prefs.autoplay = !prefs.autoplay;
        savePrefs();
        return drawMenu();
      }
      if (control.dataset.pcChoose === "speed") {
        media.playbackRate = Number(control.dataset.value);
        return showMenu(false);
      }
      if (control.dataset.pcChoose === "quality") {
        quality = Number(control.dataset.value);
        if (chooseQuality) chooseQuality(quality);
        return showMenu(false);
      }
      const action = actions[control.dataset.pc];
      if (action) action();
      wake();
    });
    on(root, "dblclick", (event) => {
      if (!options.audio && event.pointerType !== "touch" && Date.now() - lastTap > 700 && !event.target.closest(".pc-bar, .pc-menu, button")) toggleFullscreen();
    });

    // Shows the time, and a picture when there is one, above the seek bar.
    function showSeekTip(ratio) {
      if (!Number.isFinite(media.duration) || isLive()) return;
      seekTip.hidden = false;
      find(".pc-seek-time").textContent = clock(ratio * media.duration);
      if (options.preview) options.preview.draw(ratio * media.duration, seekFrame);
      const half = seekTip.offsetWidth / 2;
      const width = seek.offsetWidth;
      seekTip.style.left = Math.min(width - half, Math.max(half, ratio * width)) + "px";
    }

    on(seek, "input", () => {
      seeking = true;
      drawProgress();
      showSeekTip(seek.value / 1000);
    });
    on(seek, "change", () => {
      if (Number.isFinite(media.duration)) media.currentTime = seek.value / 1000 * media.duration;
      seeking = false;
      drawProgress();
      if (!seek.matches(":hover") || matchMedia("(pointer: coarse)").matches) seekTip.hidden = true;
    });
    on(seek, "pointermove", (event) => {
      const box = seek.getBoundingClientRect();
      showSeekTip(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)));
    });
    on(seek, "pointerleave", () => { seekTip.hidden = true; });
    on(volume, "input", () => setVolume(volume.value / 100));

    on(stage, "pointermove", wake);
    on(stage, "pointerleave", () => {
      if (!media.paused && menu.hidden && !options.audio) stage.classList.add("idle");
    });
    on(root, "focusin", wake);

    on(media, "play", () => { stage.classList.add("playing"); setGlyph("play", "pause", "Pause (K)"); wake(); });
    on(media, "pause", () => { stage.classList.remove("playing"); setGlyph("play", "play", "Play (K)"); wake(); });
    ["timeupdate", "progress", "durationchange", "seeked", "loadedmetadata"].forEach((name) =>
      on(media, name, drawProgress));
    on(media, "volumechange", () => {
      prefs.volume = media.volume;
      prefs.muted = media.muted;
      savePrefs();
      drawVolume();
    });
    on(media, "ended", () => { if (prefs.autoplay && options.onNext) options.onNext(); });
    if (media.textTracks) {
      on(media.textTracks, "addtrack", drawCaptions);
      on(media.textTracks, "change", drawCaptions);
    }
    on(document, "fullscreenchange", () => {
      if (!options.audio) setGlyph("fullscreen", document.fullscreenElement ? "shrink" : "expand",
        document.fullscreenElement ? "Exit full screen (F)" : "Full screen (F)");
    });

    on(document, "keydown", (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector("dialog[open]")) return;
      const target = event.target;
      const typing = target.closest && target.closest("input:not([type=range]), textarea, select, [contenteditable]");
      if (typing) return;
      const key = event.key.toLowerCase();
      // Next to the mini player the other keys belong to the page.
      if (options.isSmall() && !["k", "m", "i"].includes(key)) return;
      // Focused buttons and sliders keep their own Space / arrow behaviour.
      const onControl = target.closest && target.closest("button, a, input");
      if (onControl && [" ", "arrowleft", "arrowright", "arrowup", "arrowdown"].includes(key)) return;
      const shortcuts = {
        " ": () => togglePlay(true), k: () => togglePlay(true),
        j: () => skip(-10), l: () => skip(10),
        arrowleft: () => skip(-10), arrowright: () => skip(10),
        arrowup: () => setVolume(media.volume + 0.05), arrowdown: () => setVolume(media.volume - 0.05),
        m: actions.mute, c: toggleCaptions, i: actions.mini
      };
      if (!options.audio) Object.assign(shortcuts, { f: toggleFullscreen, t: toggleTheatre });
      if (event.shiftKey) {
        if (key === "n" && options.onNext) options.onNext();
        else if (key === "p" && options.onPrev) options.onPrev();
        else return;
        event.preventDefault();
        return;
      }
      if (!shortcuts[key]) return;
      event.preventDefault();
      shortcuts[key]();
      wake();
    });

    media.controls = false;
    media.volume = prefs.volume;
    media.muted = prefs.muted;
    if (!options.audio) options.onTheatre(prefs.theatre);
    drawVolume();
    drawProgress();
    drawCaptions();
    wake();

    return {
      // levels: [{ value, label }] where value -1 means automatic.
      setQualities: (levels, selected, onChoose) => {
        qualities = levels;
        quality = selected;
        chooseQuality = onChoose;
        if (!menu.hidden) drawMenu();
      },
      destroy: () => {
        clearTimeout(idleTimer);
        if (options.preview) options.preview.destroy();
        listeners.abort();
        root.remove();
      }
    };
  }

  window.SFPlayerUI = { mount: mount, clock: clock };
})();

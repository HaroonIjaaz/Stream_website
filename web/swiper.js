// Horizontal "swiper" rows.
//
// Markup:  <div class="swiper"><button data-swipe="prev">..</button>
//            <div class="swiper-track">...cards...</div>
//          <button data-swipe="next">..</button></div>
//
// The track is a normal horizontal scroller, so touch, trackpad and
// keyboard scrolling work natively. This file adds what a mouse needs:
// grab-and-drag with momentum, plus arrow buttons that hide at the ends.
// All listeners are delegated, so rows rendered later work automatically.
(function () {
  "use strict";

  const DRAG_THRESHOLD_PX = 6;
  const FRICTION = 0.94;
  const MIN_VELOCITY = 0.35;
  const MAX_VELOCITY = 60; // A hard flick glides about 1000 px, not the whole row.
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  let drag = null;
  let suppressClickUntil = 0;
  const glides = new WeakMap();

  function stopGlide(track) {
    const frame = glides.get(track);
    if (frame) cancelAnimationFrame(frame);
    glides.delete(track);
  }

  function glide(track, startVelocity) {
    let velocity = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, startVelocity));
    const step = () => {
      const before = track.scrollLeft;
      track.scrollLeft -= velocity;
      velocity *= FRICTION;
      const hitEdge = track.scrollLeft === before && Math.abs(velocity) > 1;
      if (Math.abs(velocity) < MIN_VELOCITY || hitEdge) {
        glides.delete(track);
        return;
      }
      glides.set(track, requestAnimationFrame(step));
    };
    glides.set(track, requestAnimationFrame(step));
  }

  function updateArrows(swiper) {
    const track = swiper.querySelector(".swiper-track");
    if (!track) return;
    const max = track.scrollWidth - track.clientWidth;
    const start = track.scrollLeft <= 4;
    const end = track.scrollLeft >= max - 4;
    swiper.classList.toggle("at-start", start);
    swiper.classList.toggle("at-end", end);
    const prev = swiper.querySelector('[data-swipe="prev"]');
    const next = swiper.querySelector('[data-swipe="next"]');
    if (prev) prev.disabled = start;
    if (next) next.disabled = end;
  }

  document.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse" || event.button !== 0) return;
    const track = event.target.closest(".swiper-track");
    if (!track || event.target.closest("input, select, textarea")) return;
    stopGlide(track);
    drag = {
      track: track,
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: track.scrollLeft,
      lastX: event.clientX,
      lastTime: performance.now(),
      velocity: 0,
      moved: false
    };
  });

  document.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const distance = event.clientX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(distance) < DRAG_THRESHOLD_PX) return;
      drag.moved = true;
      drag.track.classList.add("dragging");
      try { drag.track.setPointerCapture(event.pointerId); } catch (_) {}
    }
    drag.track.scrollLeft = drag.startScroll - distance;
    const now = performance.now();
    const elapsed = Math.max(1, now - drag.lastTime);
    // Pixels per 60 fps frame, smoothed so one jittery event cannot fling the row.
    const instant = ((event.clientX - drag.lastX) / elapsed) * 16.7;
    drag.velocity = drag.velocity * 0.6 + instant * 0.4;
    drag.lastX = event.clientX;
    drag.lastTime = now;
    event.preventDefault();
  });

  function endDrag(event) {
    if (!drag || (event && event.pointerId !== drag.pointerId)) return;
    const finished = drag;
    drag = null;
    if (!finished.moved) return;
    finished.track.classList.remove("dragging");
    // The browser fires a click after the drag; it must not open a card.
    suppressClickUntil = performance.now() + 120;
    const paused = performance.now() - finished.lastTime > 90;
    if (!paused && !reducedMotion.matches) glide(finished.track, finished.velocity);
  }
  document.addEventListener("pointerup", endDrag);
  document.addEventListener("pointercancel", endDrag);

  document.addEventListener("click", (event) => {
    if (performance.now() < suppressClickUntil && event.target.closest(".swiper-track")) {
      event.preventDefault();
      event.stopPropagation();
      suppressClickUntil = 0;
      return;
    }
    const arrow = event.target.closest("[data-swipe]");
    if (!arrow) return;
    event.stopPropagation();
    const track = arrow.closest(".swiper").querySelector(".swiper-track");
    stopGlide(track);
    const direction = arrow.dataset.swipe === "next" ? 1 : -1;
    track.scrollBy({
      left: direction * Math.max(220, track.clientWidth * 0.85),
      behavior: reducedMotion.matches ? "auto" : "smooth"
    });
  }, true);

  // Dragging must scroll the row, not pick up the thumbnail image or link.
  document.addEventListener("dragstart", (event) => {
    if (event.target.closest && event.target.closest(".swiper-track")) event.preventDefault();
  });

  // "scroll" does not bubble, so listen in the capture phase.
  document.addEventListener("scroll", (event) => {
    const track = event.target;
    if (track.classList && track.classList.contains("swiper-track")) {
      updateArrows(track.closest(".swiper"));
    }
  }, true);

  function refresh(root) {
    (root || document).querySelectorAll(".swiper").forEach(updateArrows);
  }
  window.addEventListener("resize", () => refresh());

  window.SFSwiper = { refresh: refresh };
})();

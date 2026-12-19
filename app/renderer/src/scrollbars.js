// Baker's own scroll bar (owner, 2026-12-05: "scroll bar should be placed in the front of the bar and not create more
// space"). The system's bar is hidden on every scroller of Baker's interface (styles.css): a styled bar is a classic one
// in both engines and always takes its width. In its place one thin thumb is drawn over the right edge of whatever area
// is scrolled or pointed at, in front of the content, taking no room.
//
// It shows on any scroll (wheel, keys, a redraw that puts the area back where it was) and fades 800 ms after the last
// one; it flashes when the pointer comes into a scrolling area; it stays while the pointer is near the area's right edge
// (it widens there), on the thumb, or dragging it. Dragging the thumb scrolls. A press beside it does nothing. It is not
// focusable and is hidden from a reader: the area scrolls by wheel and keys as before.
//
// Sizes are in the interface's own pixels (the UX spec, item 7), so they are multiplied by the zoom the area is drawn
// at (--ui). Where it is, is read with viewRect, in the window's pixels whatever the engine.

import { viewRect, zoomOf } from "./view-rect.js";

const INSET = 4, RIGHT = 3, WIDE = 8, EDGE = 12, MIN = 24, REST = 800;

export function initScrollbars() {
  const thumb = document.createElement("div");
  thumb.className = "overlay-thumb";
  thumb.setAttribute("aria-hidden", "true");
  let box = null, hovered = null, near = false, over = false, drag = null, timer = 0, frame = { host: null, x: 0, y: 0, s: 1 }, track = null;

  /** An element that scrolls up and down now: its overflow lets it, and it has more than it shows. */
  const scrolls = (el) => el?.nodeType === 1 && el !== document.body && el !== document.documentElement && el.scrollHeight > el.clientHeight + 1 && /^(auto|scroll|overlay)$/.test(getComputedStyle(el).overflowY);
  const scrollerOf = (el) => { for (let e = el; e && e.nodeType === 1 && e !== document.body; e = e.parentElement) if (scrolls(e)) return e; return null; };
  // The thumb goes in the floating layer the area is in (the side panel, a dialog, a menu's parent), so it is drawn above
  // that layer and under what floats above it; on the page itself, in the body. A dialog that scrolls holds its own: a
  // modal one is drawn above everything outside it.
  const hostOf = (el) => { for (let e = el.localName === "dialog" ? el : el.parentElement; e && e !== document.body; e = e.parentElement) if (e.localName === "dialog" || getComputedStyle(e).position === "fixed") return e; return document.body; };
  // Where a box of the host's own pixels lands in the window (a host may be zoomed, or be the frame for what is fixed in it).
  function measure(host) {
    if (thumb.parentElement !== host) host.append(thumb);
    Object.assign(thumb.style, { left: "0px", top: "0px", width: "100px", height: "1px", transition: "none" });
    const r = viewRect(thumb);
    frame = { host, x: r.left, y: r.top, s: r.width / 100 || 1 };
    Object.assign(thumb.style, { transition: "" });
  }
  const css = (px) => `${px / frame.s}px`;

  function place() {
    if (!box || !box.isConnected || !scrolls(box)) return void (track = null, hide());
    const r = viewRect(box), z = zoomOf(box);
    if (!r.height) return void (track = null, hide());
    // What stays at the top of the area (the Design | Inspect bar, a list's title) is not scrolled: the track starts under it.
    const head = box.firstElementChild && getComputedStyle(box.firstElementChild).position === "sticky" ? viewRect(box.firstElementChild).bottom : r.top;
    const top = head + INSET * z, bottom = r.bottom - INSET * z, len = Math.max(0, bottom - top);
    const range = box.scrollHeight - box.clientHeight, size = Math.min(len, Math.max(MIN * z, (len * box.clientHeight) / box.scrollHeight));
    const at = top + (range > 0 ? (len - size) * Math.min(1, box.scrollTop / range) : 0); // scrollTop can pass an integer range by a fraction (zoom)
    track = { r, z, len, size };
    thumb.style.setProperty("--z", String(z / frame.s));
    Object.assign(thumb.style, { left: css(r.right - (RIGHT + WIDE) * z - frame.x), top: css(at - frame.y), width: css(WIDE * z), height: css(size) });
  }
  function show(el) {
    // Where the host puts it is measured again when the area changes, and always in a dialog (it opens with a scale).
    const host = hostOf(el);
    if (el !== box || frame.host !== host || !thumb.isConnected || host.localName === "dialog") { box = el; measure(host); }
    // While a dialog opens it is scaled, and it is then the frame for what is fixed in it: measured again when it has opened.
    const opening = host.localName === "dialog" ? host.getAnimations?.() || [] : [];
    if (opening.length) Promise.all(opening.map((a) => a.finished)).then(() => { if (box === el && frame.host === host) { measure(host); place(); } }, () => {});
    place();
    if (thumb.classList.contains("on") || track) watch(box); // while the thumb is on, its area is the one watched (a hide kept by the pointer included)
    if (!track) return;
    thumb.classList.add("on");
    clearTimeout(timer);
    if (!near && !over && !drag) timer = setTimeout(hide, REST);
  }
  function hide() { clearTimeout(timer); if (near || over || drag) return; thumb.classList.remove("on"); unwatch(); }

  // While the thumb is on, its area is watched: when the area's size or its content's size changes (a list replaced, a section
  // folded), or the area leaves the page, the thumb is placed again in the next frame, and goes with its own fade once the area
  // fits (S4a W6, L2). An area replaced by another (the dashboard's main area) hands the thumb to what scrolls in its place, in
  // the same layer only. What is observed is the area and its children now: a child that leaves is let go. Nothing is watched
  // while the thumb is off; the observers only ask for a frame, so nothing is read in theirs.
  let watched = null, again = 0;
  const changed = () => { if (!again) again = requestAnimationFrame(replace); };
  const sizes = new ResizeObserver(changed);
  const kids = new MutationObserver((records) => {
    for (const r of records) {
      for (const n of r.removedNodes) if (n.nodeType === 1 && n.parentElement !== watched) sizes.unobserve(n);
      for (const n of r.addedNodes) if (n.nodeType === 1 && n !== thumb && n.parentElement === watched) sizes.observe(n);
    }
    changed();
  });
  function watch(el) {
    if (watched === el) return;
    unwatch();
    watched = el;
    sizes.observe(el);
    for (const c of el.children) if (c !== thumb) sizes.observe(c);
    kids.observe(el, { childList: true });
  }
  function unwatch() { cancelAnimationFrame(again); again = 0; if (!watched) return; sizes.disconnect(); kids.disconnect(); watched = null; }
  function replace() {
    again = 0;
    if (!thumb.classList.contains("on") || drag || !box) return;
    let moved = false;
    if (!box.isConnected && track) { const r = track.r, el = scrollerOf(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)); if (el && hostOf(el) === frame.host) { box = el; moved = true; watch(el); } }
    // Measured as show() measures: when the area is another, and always in a dialog (it may still be opening, scaled).
    if (frame.host?.isConnected && (moved || frame.host.localName === "dialog")) measure(frame.host);
    place();
    if (track) return;
    // It no longer scrolls: the thumb goes now, even under the pointer.
    near = over = false;
    thumb.classList.remove("near");
    hide();
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(hide, REST); };

  // Any scroll of an area: the thumb is that area's, where it now is.
  document.addEventListener("scroll", (e) => { const el = e.target; if (el?.nodeType === 1 && el !== thumb && scrolls(el)) show(el); }, true);
  // The pointer comes into an area that scrolls: a flash, so it is seen that it does.
  document.addEventListener("pointerover", (e) => {
    if (drag || e.target === thumb) return;
    const el = scrollerOf(e.target);
    if (el === hovered) return;
    hovered = el;
    if (near) { near = false; thumb.classList.remove("near"); later(); }
    if (el) show(el);
  }, true);
  // Near the area's right edge the thumb stays and widens, ready to be taken.
  let queued = null;
  document.addEventListener("pointermove", (e) => {
    if (drag) return;
    if (!queued) requestAnimationFrame(() => {
      const { x, y } = queued; queued = null;
      const r = hovered && viewRect(hovered), z = hovered ? zoomOf(hovered) : 1;
      const now = !!r && scrolls(hovered) && x <= r.right && x >= r.right - EDGE * z && y >= r.top && y <= r.bottom;
      if (now === near) return;
      near = now; thumb.classList.toggle("near", now);
      if (now) show(hovered); else later();
    });
    queued = { x: e.clientX, y: e.clientY };
  }, { capture: true, passive: true });
  document.documentElement.addEventListener("pointerleave", () => { hovered = null; if (near) { near = false; thumb.classList.remove("near"); later(); } });

  thumb.addEventListener("pointerenter", () => { over = true; clearTimeout(timer); });
  thumb.addEventListener("pointerleave", () => { over = false; if (!drag) later(); });
  // The thumb is drawn outside its area, so a drag on it is said to the area: a scroll the reader makes by hand, as a wheel's
  // is (a chat that follows its end stops following while the reader holds the thumb away from it; L1, L5). "handscroll"
  // on the area, held true from the press to the release.
  const hand = (el, held) => el.dispatchEvent(new CustomEvent("handscroll", { detail: { held } }));
  thumb.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !box || !track) return;
    e.preventDefault(); e.stopPropagation();
    thumb.setPointerCapture(e.pointerId);
    const room = track.len - track.size;
    drag = { y: e.clientY, from: box.scrollTop, per: room > 0 ? (box.scrollHeight - box.clientHeight) / room : 0, box };
    thumb.classList.add("drag");
    hand(box, true);
    clearTimeout(timer);
  });
  thumb.addEventListener("pointermove", (e) => { if (drag) box.scrollTop = drag.from + (e.clientY - drag.y) * drag.per; });
  const drop = (e) => { if (!drag) return; hand(drag.box, false); drag = null; thumb.classList.remove("drag"); if (thumb.hasPointerCapture?.(e.pointerId)) thumb.releasePointerCapture(e.pointerId); if (!over) later(); };
  thumb.addEventListener("pointerup", drop);
  thumb.addEventListener("pointercancel", drop);
  // A press on the thumb is the thumb's: nothing under it is clicked, nothing loses the focus.
  thumb.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
  addEventListener("resize", () => { if (box && thumb.classList.contains("on")) { measure(frame.host); place(); } });
  return { show };
}

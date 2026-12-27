// The canvas: an infinite pan/zoom surface of frames. Rules measured in Phase 0:
//  1. A frame is a live iframe only on screen at LIVE_Z or closer; otherwise it shows its bitmap.
//  2. Nothing in the world layer depends on zoom: names and selection are drawn in screen space
//     on one overlay canvas.
//  3. While the view moves the world is one promoted layer and no frame switches mode; IDLE_MS
//     after the last change the layer is dropped and modes are re-evaluated.
//  4. Frames never receive pointer input; the stage owns wheel and pointer events. Keyboard focus goes into one frame only
//     while a text in it is edited (owner, 2026-12-05): a press in that text is passed to it as a caret point.
//  5. What the pointer is over (hover) is drawn on the same overlay, and asked about at most once
//     per animation frame, never while the view is being dragged.

import { DEVICE, rectOf } from "./frames.js";
import { iconPaths } from "./icons.js";
import { HELD_SHORT } from "./save-gate.mjs"; // a held place's words (#39 §2)
import { unchecked, damaged } from "./round-check.mjs";
import { THRESHOLD } from "./move.js";
import { DOT, Z_LEAST, handleAt, cornersOf, cursorOf } from "./edge-size.mjs"; // the edges a layer is resized by (B9)
import { pressAt, sameRoom } from "./room-handles.mjs"; // the handles of its padding and gaps (B8)
import { boxRound, edgeLines } from "./getting-around.mjs"; // ⇧2 and the distances round the selected layer (B7)
import { arrowRoute } from "./arrow-route.mjs"; // where an arrow between two frames runs
const RED = "#f24822"; // the distances, and the lines a dragged layer meets
const STUCK_SHORT = "Keeps leaving"; // a stuck place's, when its card doesn't fit (frame-block Addendum 1, A2)
const UNCHECKED_SHORT = "Couldn’t be checked"; // the same, for one Baker couldn't read to the end, held or covered (ux, 2026-12-23)
const DAMAGED_SHORT = "Can’t be read"; // the same, for one held for an instance's change Baker can't read; with code there too, its code (ux, 2026-12-23)
/** The short line of a place whose screen is held, or covered for what was put into it, by why (round-check.mjs); "shut": its file couldn't be read (ux, 2026-12-27). */
const heldShort = (why) => (why === "shut" ? "Couldn’t be read" : unchecked(why) ? UNCHECKED_SHORT : damaged(why) ? DAMAGED_SHORT : HELD_SHORT);
const RELOAD_SHORT = "Keeps reloading"; // the same, for a screen stuck because it keeps reloading itself (frameblock-formleft-design.md, R4)

let W = DEVICE.width, H = DEVICE.height; // the profile's screen size; re-read whenever frames are set
const GAP_X = 80, GAP_Y = 140, LABEL_H = 22;
export const HEADING_H = 96; // a section's heading on the canvas: its text, and the room under it before its frames (world units)
const Z_MIN = 0.02, Z_MAX = 8, LIVE_Z = 0.4, IDLE_MS = 160, RUN_MS = 500; // RUN_MS: a press this soon after another at one point goes on from it

// Where the editor's canvas takes keys (C5; Shell's finding, 2026-12-13): the editor shown, no dialog or focus mode open, no menu
// open (canvasShown), and the keyboard on no field, text, menu or control (canvasKey). Space, ⇧1, ⇧2 and ⌘0 below, and app.js's
// ⌫ and Delete, use it: one test for the canvas's keys.
const OWN = "input, select, textarea, [contenteditable]:not([contenteditable='false']), button, a[href], summary, .menu, [role=button], [role=link], [role=menuitem], [role=option], [role=tab], [role=radio], [role=checkbox], [role=switch]";
export const canvasShown = () => document.body.dataset.view === "editor" && !document.querySelector("dialog[open], #focus, .menu");
export const canvasKey = (e) => canvasShown() && !e.target.closest?.(OWN);

export class Canvas {
  view = { x: 0, y: 0, z: 1 };
  items = [];
  bounds = { w: 0, h: 0 };
  #selection = null; #also = [];
  /** { item, el?, rect?, told? } — rect: the layer's box in frame px, once all that was asked of its frame is in; told: the same box, as soon as it is in; renders: how often its frame had been drawn by then. */
  get selection() { return this.#selection; }
  set selection(sel) { this.#before(); this.#selection = sel; }
  pins = []; // comments from a shared link: { file, x, y, n } — a numbered pin where each was placed (x, y: 0 to 1 across the screen)
  markers = []; // review findings: { item, rect, n, color } — drawn as numbered dots
  hover = null; // what a click would select: { item, rect?, name? } — a frame, or a layer in it (rect in frame px)
  swap = true;
  #moving = false; #idle = 0; #space = false; #drag = null;

  /** What is selected besides the one selection: { item, rect } (rect: a layer's; none: the screen). */
  get also() { return this.#also; }
  set also(list) { this.#before(); this.#also = list; }
  headings = []; // a page's sections: { x, y, text }
  measuring = false; // ⌥ held: the distances between the selection and what the pointer is over are drawn
  marquee = null; // the rectangle being dragged over the empty canvas, in the stage's own points
  #marq = null;
  editing = null; // the text being edited: { item } (its box is the selection's rect); the page says how a press in it goes (onTextPress)
  #textDrag = null; #presses = { n: 0, t: 0, x: 0, y: 0 };
  // A layer moved by a drag (CF1, canvas-cf1-ux.md §1). A press on a screen may become one once it has travelled THRESHOLD px on
  // screen; under it, it is a press and nothing else. Past it the page says what moves (onMoveStart, after the press's own pick):
  // a session { to, end, cancel } or { refused: true } (it said why), or null (nothing moves: a whole screen). The canvas keeps
  // the pointer and passes it on as world deltas, so a pan or a zoom during the drag keeps the layer under the pointer.
  // moving: what the page asks to be drawn meanwhile (a reorder's ghost, its parent and its insertion line), in frame px.
  #move = null;
  #spaceSpent = false; // Space held since a layer's drag ended (CF2)
  guiding = null; // while a layer placed absolutely moves or is resized: { item, lines: [x1, y1, x2, y2] in frame px, tag }, the page's (guides.mjs)
  moving = null;
  onMoveStart = null;
  onMoveHold = null; // told a promise as a drag begins, resolved when what its release wrote is written, or it ended with nothing written
  onMoveRelease = null; // told as a drag is let go where it can be written, before anything is asked
  onMoveFail = null; // a drag's step threw: it was ended, and the page says so
  constructor({ stage, world, overlay, onPick, onView, onHover, onMarquee, onLabelAction, onMenu, onDouble, onTextPress }) {
    Object.assign(this, { stage, world, overlay, onPick, onView, onHover, onMarquee, onLabelAction, onMenu, onDouble, onTextPress });
    this.ctx = overlay.getContext("2d");
    this.#bind();
    new ResizeObserver(() => this.draw()).observe(stage);
  }

  /** rows: [[{ frame, name, bitmapUrl, col?, row? }]]. An item sits where it says (col, row), else at its place in the rows. */
  ghosts = []; // states that are planned and not built: { row, col, name, state: "waiting" | "building" | "failed" | "planned", note } — a place on the canvas, drawn here
  setFrames(rows, ghosts = [], headings = []) {
    W = DEVICE.width; H = DEVICE.height;
    this.world.style.setProperty("--frame-w", `${W}px`);
    this.world.style.setProperty("--frame-h", `${H}px`);
    // A frame kept from before keeps its element, where it is: an iframe taken out of the page and put back is loaded anew.
    const before = new Map(this.items.map((it) => [it.frame, it])), stays = new Set();
    for (const row of rows) for (const item of row) if (before.has(item.frame)) stays.add(item.frame);
    for (const it of this.items) if (!stays.has(it.frame)) it.el.remove();
    for (const child of [...this.world.children]) if (![...stays].some((f) => before.get(f).el === child)) child.remove();
    this.items = [];
    let cols = 0;
    rows.forEach((row, r) => {
      row.forEach((item, c) => {
        const was = before.get(item.frame), reused = !!was && stays.has(item.frame);
        const el = reused ? was.el : document.createElement("div");
        el.className = reused ? was.el.className : item.held ? "frame held ready" : "frame"; // a held place (#39 §2): no frame and no sheen, the overlay draws it
        el.style.removeProperty("--frame-w"); el.style.removeProperty("--frame-h");
        // Its size: its own (a frame of a page, 2026-12-02), else the device's. Its place: said by the item (x, y), by its
        // column and row, or its place in the rows given.
        item.w ||= W; item.h ||= H;
        if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) { item.x = (item.col ?? c) * (W + GAP_X); item.y = (item.row ?? r) * (H + GAP_Y); }
        el.style.left = item.x + "px"; el.style.top = item.y + "px";
        if (item.w !== W || item.h !== H) { el.style.setProperty("--frame-w", item.w + "px"); el.style.setProperty("--frame-h", item.h + "px"); }
        if (reused) { Object.assign(item, { el, bitmap: was.bitmap, hasBitmap: was.hasBitmap }); if (!item.bitmapUrl) this.dropBitmap(item); this.items.push(item); return; }
        Object.assign(item, { el, bitmap: false, hasBitmap: false });
        if (item.bitmapUrl) { // an edited screen has no bitmap: it stays live
          const img = new Image();
          img.alt = ""; img.decoding = "async";
          img.addEventListener("load", () => { item.hasBitmap = !!item.bitmapUrl; if (!this.#moving) this.settle(); });
          img.src = item.bitmapUrl;
          el.append(img);
        }
        // Until the screen has drawn, its place shows a sheen; then the screen fades in (styles.css). Never left waiting.
        item.frame.iframe?.addEventListener("load", () => el.classList.add("ready"), { once: true }); // a held place has none
        this.world.append(el);
        this.items.push(item);
      });
      cols = Math.max(cols, row.length, ...row.map((i) => (i.col ?? 0) + 1));
    });
    // A planned state takes the place it is given.
    let lines = Math.max(rows.length, ...this.items.map((i) => (i.row ?? 0) + 1));
    this.ghosts = ghosts.map((g) => { cols = Math.max(cols, g.col + 1); lines = Math.max(lines, g.row + 1); return { ...g, x: Number.isFinite(g.x) ? g.x : g.col * (W + GAP_X), y: Number.isFinite(g.y) ? g.y : g.row * (H + GAP_Y) }; });
    this.headings = headings; // a page's sections: { x, y, text } at the top-left of each
    // How far the canvas reaches: everything on it, from the origin.
    const ends = [...this.items.map((i) => [i.x + i.w, i.y + i.h]), ...this.ghosts.map((g) => [g.x + W, g.y + H]), ...headings.map((t) => [t.x + 400, t.y + HEADING_H])];
    this.bounds = { w: Math.max(0, ...ends.map((e) => e[0])), h: Math.max(0, ...ends.map((e) => e[1])) };
    this.settle();
    this.#attach();
  }

  /** The screens go into their places after the canvas has painted: those in view first, one a turn. A screen's frame
   *  is read and run as it is put in (WebKit and Chrome alike), so putting them all in at once held a file's or a tab's
   *  first paint until every screen had loaded. */
  #attachRun = 0;
  #attach() {
    const run = ++this.#attachRun, items = this.items;
    const put = (it) => {
      if (!it.frame.iframe || it.frame.iframe.isConnected || !it.el.isConnected) return;
      it.el.append(it.frame.iframe);
      setTimeout(() => it.el.classList.add("ready"), 5000);
    };
    requestAnimationFrame(() => setTimeout(() => {
      if (run !== this.#attachRun) return;
      const v = this.visible(), z = this.view.z, cx = v.cx, cy = v.cy;
      const at = (it) => ({ l: it.x * z + this.view.x, t: it.y * z + this.view.y, r: (it.x + it.w) * z + this.view.x, b: (it.y + it.h) * z + this.view.y });
      const seen = (it) => { const a = at(it); return a.r > v.x && a.l < v.x + v.w && a.b > v.y && a.t < v.y + v.h; };
      const far = (it) => { const a = at(it); return Math.hypot((a.l + a.r) / 2 - cx, (a.t + a.b) / 2 - cy); };
      const queue = items.filter((it) => it.frame.iframe && !it.frame.iframe.isConnected).sort((a, b) => Number(seen(b)) - Number(seen(a)) || far(a) - far(b));
      const next = () => {
        if (run !== this.#attachRun) return;
        const it = queue.shift();
        if (!it) return;
        put(it);
        setTimeout(next, 0);
      };
      next();
    }, 0));
  }

  /** The item's bitmap no longer matches its source. */
  dropBitmap(item) {
    item.bitmapUrl = null; item.hasBitmap = false;
    item.el.querySelector("img")?.remove();
  }

  get size() { return { w: this.stage.clientWidth, h: this.stage.clientHeight }; }

  apply() {
    if (!this.#moving) { this.#moving = true; this.world.style.willChange = "transform"; }
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => { this.#moving = false; this.world.style.willChange = ""; this.settle(); }, IDLE_MS);
    const { x, y, z } = this.view;
    this.world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    // The pointer still, another handle is under it now, or none (B8): it is asked again, with what is hovered there.
    if (this.#pointer && !this.#size && !this.#move && !sameRoom(this.#roomAt(...this.#pointer)?.handle, this.roomHover)) this.pointAgain(false);
    this.draw();
    this.onView?.();
  }

  settle() {
    const { w: vw, h: vh } = this.size, { x, y, z } = this.view;
    this.live = 0;
    for (const it of this.items) {
      const l = x + it.x * z, t = y + it.y * z;
      const onScreen = !(l > vw || t > vh || l + it.w * z < 0 || t + it.h * z < 0);
      const bitmap = this.swap && it.hasBitmap && !(onScreen && z >= LIVE_Z) && !this.keepLive?.(it); // a screen gone into stays live (app.js, §3.1)
      if (bitmap !== it.bitmap) { it.bitmap = bitmap; it.el.classList.toggle("bitmap", bitmap); }
      if (!bitmap) this.live++;
    }
    this.onView?.();
  }

  zoomAt(cx, cy, nz) {
    const v = this.view;
    nz = Math.min(Z_MAX, Math.max(Z_MIN, nz));
    v.x = cx - (cx - v.x) * (nz / v.z);
    v.y = cy - (cy - v.y) * (nz / v.z);
    v.z = nz;
    this.apply();
  }

  /** The panels floating over the stage (the chat, the tools, a sidebar, the zoom bar), shown ones only, as boxes in the
   *  stage's pixels ({ l, t, r, b }): the page says, through cover(). */
  cover = () => [];
  /** Whether a point of the stage (in its pixels) is under one of those panels: their boxes themselves, not the columns
   *  and rows visible() cuts for placing things. A pin in the strip below the tools is not under them. */
  covered(x, y) { return (this.cover() || []).some((b) => x >= b.l && x <= b.r && y >= b.t && y <= b.b); }
  /** What of the stage those panels leave uncovered, 8 px clear of each (L4): the one area that fitting, zooming from the
   *  middle and bringing a name into view all use. Each panel, the largest first, is cut off by the narrower strip that
   *  clears it: a column at its side of what is left, or a row at its top or foot. So the chat and a sidebar take
   *  columns, the tools beside the chat a column too (48 px wide against 110 tall), the zoom bar a row at the foot.
   *  Read from the panels' real boxes, so it holds wherever they sit, hidden, resized or moved. */
  visible() {
    const { w, h } = this.size, room = 8;
    let x0 = 0, y0 = 0, x1 = w, y1 = h;
    const area = (b) => (b.r - b.l) * (b.b - b.t);
    for (const b of (this.cover() || []).filter((b) => b.r > b.l && b.b > b.t).sort((p, q) => area(q) - area(p))) {
      const l = b.l - room, r = b.r + room, t = b.t - room, f = b.b + room;
      if (r <= x0 || l >= x1 || f <= y0 || t >= y1) continue; // already clear of what is left
      const cuts = [[r - x0, () => (x0 = r)], [x1 - l, () => (x1 = l)], [f - y0, () => (y0 = f)], [y1 - t, () => (y1 = t)]];
      cuts.reduce((a, c) => (c[0] < a[0] ? c : a))[1]();
    }
    x0 = Math.max(0, Math.min(w, x0)); x1 = Math.max(x0, Math.min(w, x1)); y0 = Math.max(0, Math.min(h, y0)); y1 = Math.max(y0, Math.min(h, y1));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }

  /** Fit a world rect (default: everything) in what of the stage is visible. */
  fit(rect = { x: 0, y: -LABEL_H, w: this.bounds.w, h: this.bounds.h + LABEL_H }, max = 1) {
    const { x: vx, y: vy, w: vw, h: vh } = this.visible();
    if (!rect.w || !rect.h || !vw || !vh) return;
    const z = Math.min(max, Math.max(Z_MIN, Math.min(vw / rect.w, vh / rect.h) * 0.9));
    this.view = { z, x: vx + (vw - rect.w * z) / 2 - rect.x * z, y: vy + (vh - rect.h * z) / 2 - rect.y * z };
    this.apply();
  }

  focus(item) { this.fit({ x: item.x, y: item.y - LABEL_H, w: item.w, h: item.h + LABEL_H }); }

  /** ⇧2 and “Zoom to selection” (property-canvas-ux-rulings.md B7, 2026-12-24): the selected layer fills 90 % of the free room, up to
   *  400 %; several, the box round them all. A whole screen goes to 100 % at most, as focus() does, and so do several with one among
   *  them. A layer just selected is measured first, and the view is left if it was moved or something else selected meanwhile (C6).
   *  One with no box (not drawn, or no answer from its screen) is looked for in its screen: that is what is shown. */
  async zoomToSelection() {
    const sel = this.selection, all = this.also.length ? [...this.also] : sel ? [sel] : [], from = JSON.stringify(this.view);
    if (!all.length) return;
    let rects = all.map((a) => a.rect || null);
    const missing = all.map((a, i) => !!a.el && !rects[i] && !a.item.frame.stuck);
    if (missing.some(Boolean)) {
      rects = await Promise.all(all.map((a, i) => (missing[i] ? rectOf(a.item.frame, a.el).catch(() => null) : rects[i])));
      if (this.selection?.item !== sel?.item || this.selection?.el !== sel?.el || JSON.stringify(this.view) !== from) return;
    }
    const drawn = rects.map((r) => !!r && (r.width > 0 || r.height > 0));
    this.fit(boxRound(all.map(({ item }, i) => (drawn[i] ? { x: item.x + rects[i].x, y: item.y + rects[i].y, w: Math.max(1, rects[i].width), h: Math.max(1, rects[i].height) } : { x: item.x, y: item.y - LABEL_H, w: item.w, h: item.h + LABEL_H }))), drawn.every(Boolean) ? 4 : 1);
  }

  /** Where a screen is on the stage, its name above it included, in the stage's pixels. */
  placeOf(item) {
    const { x, y, z } = this.view, l = x + item.x * z, t = y + item.y * z;
    return { l, t: t - LABEL_H, r: l + item.w * z, b: t + item.h * z };
  }

  /** Whether a held place's card (#39 §2) fits its box on screen with 8 px on every side: the page measures the card
   *  (item.cardSize, [w, h]) and places it; the overlay draws "Holds code" when it does not fit. One rule for both. */
  /** Whether Space is held for a pan: a card over the canvas lets such a press through to it (#39 §5). */
  get spaceHeld() { return this.#space; }

  heldCardFits(it) {
    const z = this.view.z, [cw, ch] = it.cardSize || [Infinity, Infinity];
    return it.w * z >= cw + 16 && it.h * z >= ch + 16;
  }

  itemAt(cx, cy) {
    const wx = (cx - this.view.x) / this.view.z, wy = (cy - this.view.y) / this.view.z;
    return this.items.find((it) => wx >= it.x && wx <= it.x + it.w && wy >= it.y && wy <= it.y + it.h) || null;
  }

  /** The item whose name (the label above its frame) is under the point: the name stands for the screen as a whole. */
  /** The icons at the right of a frame's name (owner, 2026-12-02, as in Claude's design canvas): Focus, then Download. */
  static LABEL_ICONS = [["focus", new Path2D("M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9")], ["download", new Path2D("M8 2.5v7.5M4.75 6.75L8 10l3.25-3.25M2.5 11.5v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1")]];
  /** Where a name's icons are, in stage pixels; none when the name has too little room. */
  labelIcons(it) {
    const z = this.view.z, w = it.w * z, l = this.view.x + it.x * z, t = this.view.y + it.y * z;
    if (w < 140) return [];
    return Canvas.LABEL_ICONS.map(([action, path], i) => ({ action, path, x: l + w - 16 - (Canvas.LABEL_ICONS.length - 1 - i) * 24, y: t - 21 }));
  }
  /** A name's icon as busy.js takes it: pressed again meanwhile it does nothing; after 180 ms a spinner, the
   *  ring of Baker's buttons, turns in its place until the work is done. */
  busyIcon(item, action) {
    const on = () => this.iconBusy?.item === item && this.iconBusy.action === action;
    const spin = () => { if (!on() || !this.iconBusy.shown) return; this.draw(); requestAnimationFrame(spin); };
    return { busy: on, start: () => { this.iconBusy = { item, action, shown: false }; }, show: () => { if (on()) { this.iconBusy.shown = true; spin(); } }, end: () => { if (on()) { this.iconBusy = null; this.draw(); } } };
  }
  /** The start marker (proto-spec.md step 5, K): the play triangle, filled, 14 px, at the start of the start frame's name, its
   *  box's foot on the name's line (t − 6). Drawn where the name is (40 px of frame and more); the page says which is the start
   *  (isStart). */
  static PLAY = new Path2D(iconPaths("play").d[0]);
  startMarker(it) {
    const z = this.view.z;
    if (it.w * z < 40 || !this.isStart?.(it)) return null;
    return { action: "play", x: this.view.x + it.x * z, y: this.view.y + it.y * z - 20 };
  }
  /** The icon under a point, as { item, action }, or null: 22 × 22 around each, the start marker's too. */
  labelIconAt(cx, cy) {
    const on = (ic) => cx >= ic.x - 4 && cx <= ic.x + 18 && cy >= ic.y - 4 && cy <= ic.y + 18;
    for (const it of this.items) for (const ic of [this.startMarker(it), ...this.labelIcons(it)]) if (ic && on(ic)) return { item: it, action: ic.action };
    return null;
  }
  labelAt(cx, cy) {
    const z = this.view.z;
    return this.items.find((it) => { const l = this.view.x + it.x * z, t = this.view.y + it.y * z; return cx >= l && cx <= l + it.w * z && cy >= t - LABEL_H - 4 && cy < t; }) || null;
  }

  /** A label in the room it has (V2; names spec §2): whole if it fits; else, when its tail (" · Default") takes at most half
   *  the room, the head is cut and the tail kept ("Transfer d… · Default"); else cut at its end ("Transfer deta…"). Cut
   *  between graphemes, so a Vietnamese mark stays with its letter. In the context's current font. */
  #fits = new Map();
  fitLabel(name, head, room) {
    const { ctx } = this, key = `${ctx.font}|${name}|${head}|${Math.floor(room)}`;
    if (this.#fits.has(key)) return this.#fits.get(key);
    const width = (v) => ctx.measureText(v).width;
    const graphemes = (v) => (Intl.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(v)].map((x) => x.segment) : [...v]);
    const cutEnd = (v, max) => { const g = graphemes(v); let lo = 0, hi = g.length; while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (width(g.slice(0, mid).join("").trimEnd() + "…") <= max) lo = mid; else hi = mid - 1; } return g.slice(0, lo).join("").trimEnd() + "…"; };
    let out = name;
    if (width(name) > room) {
      const tail = head && name.startsWith(head) ? name.slice(head.length) : "";
      out = tail && width(tail) <= room / 2 ? cutEnd(head, room - width(tail)) + tail : cutEnd(name, room);
    }
    if (this.#fits.size > 2000) this.#fits.clear();
    this.#fits.set(key, out);
    return out;
  }

  // ── What is drawn round a selected layer while its frame has not told its box (V8, C7; a fault found on main, 2026-12-26) ──
  // Every change draws the frame again and selects the layer again, with no box until the frame answers. While an arrow is held the next
  // press draws the frame again before that answer is in, so the screen was outlined, and not the layer moved, for as long as the hold
  // lasted. Meanwhile the last box the frame told of that layer stands in, for the outline and its size alone: the link handle, the
  // distances, a drag, a press in a text and a zoom go by rect, the frame's own answer, as before. Its corners and edges, and the handles
  // and the hatch of its padding and gaps, are there only with a rect too (or, while a handle’s field is open, as last read), and stand where the outline does (#gone): pressed there.
  //  - The arrows say how far each press takes a layer placed absolutely (went): the box goes with it and stands until the answer, however
  //    long the hold, as long as the frame was drawn again for those presses alone.
  //  - After any other change the layer may be elsewhere: its box then stands STANDS_MS at most, from the first time it is drawn without an
  //    answer, and another change gives it no longer. Only a layer that was selected just before, and is the same element beside the same
  //    neighbour: one moved has nothing standing in. An undo or a redo puts a new element in its place and leaves the selection its old box
  //    until the frame is drawn (app.js putBack), so that box stands on as after any change.
  /** What the Absolute toggle waits for a frame before it goes on without it (frames.js absBoxOf). */
  static STANDS_MS = 250;
  #wait = 0; // the one timer that draws again as a box standing in ends
  #boxes = new WeakMap(); // layer → { item, given, rect, drawn, sure, up, next, until }: drawn, how often its frame had been drawn (frame.renders)
  #just = null; // the layers that were selected as this turn began: a change of selection is several steps (app.js setMany, select)
  #before() {
    if (this.#just) return;
    this.#just = [this.#selection, ...this.#also].map((a) => a?.el).filter(Boolean);
    queueMicrotask(() => { this.#just = null; });
  }
  /** The box to draw round a selected layer: { rect, sure }, or null, when its screen is outlined as if selected whole. */
  #boxOf(a) {
    const given = a?.rect || a?.told, el = a?.el, f = a?.item.frame;
    if (!el) return given ? { rect: given, sure: true } : null;
    let b = this.#boxes.get(el);
    if (given && b?.given !== given) this.#boxes.set(el, (b = { item: a.item, given, rect: given, drawn: a.renders ?? f.renders, sure: true, up: el.parentElement, next: el.previousElementSibling, until: 0 }));
    if (a.rect) return b.sure && b.drawn === f.renders ? b : { rect: a.rect, sure: true }; // b: the same box, or taken on since by an arrow
    if (!b || b.item !== a.item || a.computed || a.silent || a.unread || a.item.held || f.stuck || f.unloaded || this.editing?.item === a.item) return null; // computed, silent: answered, and it has no box
    if (b.sure && b.drawn === f.renders) return b;
    if (this.#just && !this.#just.includes(el)) return this.#boxes.delete(el), null;
    if (el.parentElement !== b.up || el.previousElementSibling !== b.next) return null;
    const now = performance.now();
    if (!b.until) b.until = now + Canvas.STANDS_MS;
    if (now >= b.until) return null;
    this.#wait ||= setTimeout(() => { this.#wait = 0; this.draw(); }, b.until - now + 1);
    return { rect: b.rect, sure: false };
  }
  /** The change just written took a layer { x, y } px on. sure: by just that. */
  went(el, { x, y, sure }) {
    const b = this.#boxes.get(el), n = b?.item.frame.renders;
    if (!b) return;
    b.sure &&= sure && (n === b.drawn || n === b.drawn + 1); // drawn once since, for this change
    if (b.sure) { b.drawn = n; b.until = 0; }
    b.rect = { ...b.rect, x: b.rect.x + x, y: b.rect.y + y }; b.up = el.parentElement; b.next = el.previousElementSibling;
    if (this.selection?.el === el) this.draw();
  }

  /** How far the arrows have taken the selected layer since the box it was measured at, in frame px. */
  #gone() { const r = this.selection?.rect, b = r && this.#boxOf(this.selection)?.rect; return b ? { x: b.x - r.x, y: b.y - r.y } : { x: 0, y: 0 }; }

  /** "346 × 48" for the selected layer, or "" when a whole frame (or nothing) is selected, and while its X and Y (#guideLayer) or a handle's value (#roomLayer) stands there, or a handle's field is open. */
  sizeLabel(r = this.selection?.rect) {
    const size = r ? `${Math.round(r.width * 100) / 100} × ${Math.round(r.height * 100) / 100}` : "";
    if (this.#guideTag() || this.#rooms?.look || this.roomOpen) return "";
    return size && this.sizeSays ? this.sizeSays(size) : size; // while it is resized by an edge: at its min or max, or the token (B9)
  }

  /** A small filled tag with text, its top-left at (x, y), kept inside the stage. */
  #tag(text, x, y, color) {
    const { ctx } = this, { w: vw, h: vh } = this.size;
    ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif";
    const tw = Math.ceil(ctx.measureText(text).width) + 8, th = 16;
    x = Math.max(2, Math.min(vw - tw - 2, x)); y = Math.max(2, Math.min(vh - th - 2, y));
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.roundRect(x, y, tw, th, 3); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.textBaseline = "middle"; ctx.textAlign = "start";
    ctx.fillText(text, x + 4, y + th / 2 + 0.5);
    return { x, y, width: tw, height: th };
  }

  room = null; // { item, el, boxes }: the room of a padding, a margin or a gap of the selected layer, frame px, while its field is in use
  /** It is hatched: filled at 10 %, 1 px lines at 45°, 4 px apart, at 40 %; on the screen's px, the same at every zoom (B4, 2026-12-24). */
  #hatch(boxes, l, t, color) {
    const { ctx } = this, { z } = this.view, { w: vw, h: vh } = this.size;
    for (const b of boxes) {
      const x0 = Math.max(0, l + b.x * z), y0 = Math.max(0, t + b.y * z), x1 = Math.min(vw, l + (b.x + b.width) * z), y1 = Math.min(vh, t + (b.y + b.height) * z);
      if (x1 <= x0 || y1 <= y0) continue;
      ctx.save();
      ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip();
      ctx.globalAlpha = 0.1; ctx.fillStyle = color; ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
      ctx.globalAlpha = 0.4; ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.beginPath();
      const gap = 4 * Math.SQRT2; // 4 px between two lines, measured across them
      for (let k = Math.floor((x0 + y0) / gap) * gap; k < x1 + y1; k += gap) { ctx.moveTo(k - y0, y0); ctx.lineTo(k - y1, y1); }
      ctx.stroke(); ctx.restore();
    }
  }

  draw() {
    const { overlay, ctx } = this, { w: vw, h: vh } = this.size, { x, y, z } = this.view;
    const dpr = devicePixelRatio;
    if (overlay.width !== Math.round(vw * dpr) || overlay.height !== Math.round(vh * dpr)) { overlay.width = Math.round(vw * dpr); overlay.height = Math.round(vh * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    const css = getComputedStyle(this.stage);
    const label = css.getPropertyValue("--text-3"), accent = css.getPropertyValue("--accent"), strong = css.getPropertyValue("--text");
    // A component frame, an instance and what is inside either are outlined in the component colour when pointed at or
    // selected, so they read apart from plain frames and layers (owner, 2026-12-03). The editor says which they are.
    const component = css.getPropertyValue("--component") || accent, tone = (item, el) => (this.isComponent?.(item, el) ? component : accent);
    // While a link is dragged (step 4) the layer hover and its tag are not drawn, and the frame under the pointer is its target.
    if (this.#link && !this.showLinks()) this.#link = null; // the Prototype tab closed meanwhile (a key, a mode): the drag ends, nothing written
    const linking = this.#link?.moved ? this.#link : null, hov = linking || this.#move?.moved || this.#size?.moved ? null : this.hover;
    if (linking) linking.drop = this.#dropAt(...linking.at, linking.from);
    this.#rooms = this.#roomSet(); // the handles of its padding and gaps, and what the one in use shows (B8)
    ctx.font = "12.5px Inter, -apple-system, system-ui, sans-serif";
    ctx.textBaseline = "bottom";
    const w = W * z, h = H * z, sel = this.selection, box = this.#boxOf(sel);
    // Planned states: a dashed place where each will be, with what is happening to it. The one being built stands out.
    for (const g of this.ghosts) {
      const l = x + g.x * z, t = y + g.y * z;
      if (l > vw || t - LABEL_H > vh || l + w < 0 || t + h < 0) continue;
      const busy = g.state === "building", failed = g.state === "failed";
      ctx.save();
      ctx.globalAlpha = busy ? 0.1 + 0.06 * Math.sin(Date.now() / 300) : 0.05;
      ctx.fillStyle = busy ? accent : label; ctx.beginPath(); ctx.roundRect(l, t, w, h, Math.min(12, 24 * z)); ctx.fill();
      ctx.globalAlpha = 1; ctx.setLineDash(busy ? [] : [6, 6]); ctx.lineWidth = busy ? 2 : 1; ctx.strokeStyle = busy ? accent : label; ctx.stroke();
      ctx.setLineDash([]);
      if (w >= 40) {
        ctx.beginPath(); ctx.rect(l, t - LABEL_H, w, LABEL_H + h); ctx.clip();
        ctx.fillStyle = busy ? accent : label; ctx.textAlign = "start"; ctx.textBaseline = "bottom";
        ctx.fillText(busy ? this.fitLabel(`Generating: ${g.name}`, `Generating: ${g.head || ""}`, w) : this.fitLabel(g.name, g.head || "", w), l, t - 6); // as a built frame's: the state kept (names review B)
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        if (w >= 120) ctx.fillText(busy ? "Generating" + ".".repeat(1 + (Math.floor(Date.now() / 400) % 3)) : failed ? "Not built" : g.state === "waiting" ? "Waiting" : "Planned, not built", l + w / 2, t + h / 2);
        if (failed && g.note && w >= 160) ctx.fillText(g.note.length > 60 ? g.note.slice(0, 59) + "…" : g.note, l + w / 2, t + h / 2 + 18);
      }
      ctx.restore();
    }
    // Held places (#39 §2): a screen kept out of the canvas because it holds code, drawn as a planned state's place is, in
    // --proto (a warning that destroys nothing, F13): 5 % fill, a 1 px dashed outline; "Holds code" in the middle while its
    // card does not fit. Its name, hover and selection are a frame's, below. A stuck place (a screen that keeps trying to leave,
    // its frame hidden: frame-block A3) is drawn the same, with "Keeps leaving".
    const proto = css.getPropertyValue("--proto") || label;
    for (const it of this.items) {
      if (!it.held && !it.frame?.stuck) continue;
      const l = x + it.x * z, t = y + it.y * z, hw = it.w * z, hh = it.h * z;
      if (l > vw || t > vh || l + hw < 0 || t + hh < 0) continue;
      ctx.save();
      ctx.beginPath(); ctx.roundRect(l, t, hw, hh, Math.min(12, 24 * z));
      ctx.globalAlpha = 0.05; ctx.fillStyle = proto; ctx.fill();
      ctx.globalAlpha = 1; ctx.setLineDash([6, 6]); ctx.lineWidth = 1; ctx.strokeStyle = proto; ctx.stroke(); ctx.setLineDash([]);
      if (hw >= 120 && !this.heldCardFits(it)) { ctx.fillStyle = proto; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(it.held || it.frame.stuck === "code" ? heldShort(it.held ? it.why : it.frame.why) : it.frame.stuck === "reload" ? RELOAD_SHORT : STUCK_SHORT, l + hw / 2, t + hh / 2); }
      ctx.restore();
    }
    ctx.textAlign = "start"; ctx.textBaseline = "bottom";
    // A page's sections: each heading large, above its frames, as a designer titles a part of a canvas.
    for (const hd of this.headings || []) {
      const fs = 40 * z, l = x + hd.x * z, t = y + hd.y * z;
      if (fs < 6 || t > vh || t + fs < 0 || l > vw) continue;
      ctx.save(); ctx.font = `700 ${fs}px Inter, -apple-system, system-ui, sans-serif`; ctx.textBaseline = "top"; ctx.fillStyle = strong; ctx.fillText(hd.text, l, t); ctx.restore();
    }
    ctx.textAlign = "start"; ctx.textBaseline = "bottom";
    let hoverTag = null; // drawn last, over the selection's lines (ux review of step 4, D)
    // For the checks: the hover's name tag and the selection's outline as last drawn, in the stage's pixels (from its top left).
    this.hoverTag = null; this.selectionBox = null;
    // Names and their icons, then the arrows between frames, then what is pointed at and what is selected (proto-spec.md step 3).
    for (const it of this.items) {
      const l = x + it.x * z, t = y + it.y * z, w = it.w * z, h = it.h * z; // its own size
      if (l > vw || t - LABEL_H > vh || l + w < 0 || t + h < 0) continue;
      const on = sel?.item === it || this.also.some((a) => a.item === it), over = hov?.item === it; // every selected screen's name is blue, not the last one's alone
      if (w >= 40) {
        ctx.save();
        ctx.fillStyle = linking?.drop?.item === it && !linking.drop.own ? accent : on ? tone(it, null) : over ? strong : label; // a frame that is pointed at: its name stands out; a link's target: --accent
        const icons = this.labelIcons(it), mark = this.startMarker(it), from = mark ? l + 18 : l; // the start's name begins after its marker
        const shown = this.fitLabel(it.name, it.head || "", (icons.length ? icons[0].x - 8 : l + w) - from); // the name stops short of its icons
        it.cut = shown !== it.name; // its whole name is the stage's tooltip while the pointer is over it
        ctx.fillText(shown, from, t - 6);
        if (mark) { // --accent, --accent-hover while pointed at (step 5, K)
          ctx.translate(mark.x, mark.y); ctx.scale(14 / 16, 14 / 16);
          ctx.fillStyle = ctx.strokeStyle = this.iconHover?.item === it && this.iconHover.action === "play" ? css.getPropertyValue("--accent-hover") || accent : accent;
          ctx.lineWidth = 1.5; ctx.lineJoin = "round"; ctx.fill(Canvas.PLAY); ctx.stroke(Canvas.PLAY);
        }
        // What the page has to say under a frame (item.below; a component that shows nothing in its preview): 6 px under its foot, as
        // its name reads; not while a layer in it is selected, when Design says it and the size tag may need the place.
        if (it.below && !(sel?.item === it && sel.rect) && !this.also.some((a) => a.item === it && a.rect)) { ctx.fillStyle = label; ctx.textBaseline = "top"; ctx.fillText(this.fitLabel(it.below, "", w), l, t + h + 6); ctx.textBaseline = "bottom"; }
        // Whether a screen keeps to its design system is said in its panel only, not on the canvas (owner, 2026-12-02).
        ctx.restore();
        for (const ic of icons) {
          if (this.iconBusy?.shown && this.iconBusy.item === it && this.iconBusy.action === ic.action) { // busy: a 12 px ring, 1.5 px, its top darker, turning (not under reduce motion)
            const cx = ic.x + 7, cy = ic.y + 7, still = matchMedia("(prefers-reduced-motion: reduce)").matches, a = still ? 0 : ((performance.now() % 900) / 900) * Math.PI * 2;
            ctx.save(); ctx.lineWidth = 1.5;
            ctx.strokeStyle = css.getPropertyValue("--line"); ctx.beginPath(); ctx.arc(cx, cy, 5.25, 0, Math.PI * 2); ctx.stroke();
            ctx.strokeStyle = css.getPropertyValue("--text-2"); ctx.beginPath(); ctx.arc(cx, cy, 5.25, a - Math.PI * 0.75, a - Math.PI * 0.25); ctx.stroke();
            ctx.restore(); continue;
          }
          // An icon that is off (iconOff, the page's: why, or ""): dimmed and no hover, as a disabled control (states.css), at
          // half opacity, as Share's disabled link button (#39 §6).
          const off = !!this.iconOff?.(it, ic.action);
          ctx.save(); ctx.translate(ic.x, ic.y); ctx.scale(14 / 16, 14 / 16); if (off) ctx.globalAlpha = 0.5;
          ctx.strokeStyle = !off && this.iconHover?.item === it && this.iconHover.action === ic.action ? strong : label; ctx.lineWidth = 1.5; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.stroke(ic.path);
          ctx.restore();
        }
      }
    }
    // A component's frame on its system's canvas: a 1 px edge in --line just outside it, over nothing it draws, so a preview of the
    // ground's own colour still shows where its frame ends (ux, 2026-12-24). A file's screens have none.
    for (const it of this.items) {
      if (!it.frame?.screen?.host || it.held || it.frame.stuck) continue; // held or covered: the dashed place above
      const l = Math.round(x + it.x * z), t = Math.round(y + it.y * z), w = Math.round(it.w * z), h = Math.round(it.h * z);
      if (l > vw || t > vh || l + w < 0 || t + h < 0) continue;
      ctx.save();
      ctx.strokeStyle = css.getPropertyValue("--line"); ctx.lineWidth = 1;
      ctx.strokeRect(l - 0.5, t - 0.5, w + 1, h + 1);
      ctx.restore();
    }
    // A design system's main on its canvas (canvas-ds-edit-spec.md §2.1): outlined at rest in the component colour, 1 px, while its
    // frame is in view. The page measures its box (item.mainBox, frame px). No name or icon at rest, at any zoom: the frame's title
    // above already says it, and nothing of Baker's covers the component (the owner's report and ux, 2026-12-24).
    for (const it of this.items) {
      const m = it.mainBox;
      if (!m) continue;
      const l = x + (it.x + m.x) * z, t = y + (it.y + m.y) * z, w = m.width * z, h = m.height * z;
      if (l > vw || t > vh || l + w < 0 || t + h < 0) continue;
      ctx.save();
      ctx.strokeStyle = component; ctx.lineWidth = 1;
      ctx.strokeRect(Math.round(l) + 0.5, Math.round(t) + 0.5, Math.max(0, Math.round(w) - 1), Math.max(0, Math.round(h) - 1));
      ctx.restore();
    }
    ctx.font = "12.5px Inter, -apple-system, system-ui, sans-serif"; ctx.textBaseline = "bottom";
    const arrows = this.#arrows(css);
    for (const it of this.items) {
      const l = x + it.x * z, t = y + it.y * z, w = it.w * z, h = it.h * z;
      if (l > vw || t - LABEL_H > vh || l + w < 0 || t + h < 0) continue;
      const on = sel?.item === it || this.also.some((a) => a.item === it), over = hov?.item === it;
      // Hover: what a click would select. A frame that is not selected gets a thin outline; a layer
      // gets a thin outline and its name. (The selection is drawn after it, and thicker.)
      if (over && !on && !hov.rect) { ctx.strokeStyle = tone(it, null); ctx.lineWidth = 1; ctx.strokeRect(l - 0.5, t - 0.5, w + 1, h + 1); }
      if (over && hov.rect) {
        const r = hov.rect, hx = l + r.x * z, hy = t + r.y * z, c = tone(it, hov.el);
        ctx.strokeStyle = c; ctx.lineWidth = 1;
        ctx.strokeRect(Math.round(hx) + 0.5, Math.round(hy) + 0.5, Math.round(r.width * z), Math.round(r.height * z));
        // Inside the layer's top-left corner when above it would cross the frame's top, onto the screen's name.
        if (hov.name) hoverTag = { name: hov.name, x: hx, y: hy - 18 < Math.max(2, t) ? hy + 2 : hy - 18, c };
      }
      if (on) {
        ctx.strokeStyle = tone(it, null); ctx.lineWidth = box ? 1 : 2;
        ctx.strokeRect(l - 1, t - 1, w + 2, h + 2);
        if (!box) this.selectionBox = { x: l - 1, y: t - 1, width: w + 2, height: h + 2 };
        const hatched = this.#rooms?.look || (this.room?.item === it && this.room.el === sel.el ? this.room : null); // a handle's, before a field's
        if ((sel.rect || this.#rooms?.look) && hatched) { const by = this.#gone(); this.#hatch(hatched.boxes, l + by.x * z, t + by.y * z, tone(it, sel.el)); }
        if (box) {
          const r = box.rect, typing = this.editing?.item === it;
          // A text being edited is the box typed in, no longer one to move: 1 px, and no size (spec-text-edit.md §4).
          ctx.strokeStyle = tone(it, sel.el); ctx.lineWidth = typing ? 1 : 2;
          if (typing) ctx.strokeRect(Math.round(l + r.x * z) + 0.5, Math.round(t + r.y * z) + 0.5, Math.round(r.width * z), Math.round(r.height * z));
          else ctx.strokeRect(l + r.x * z, t + r.y * z, r.width * z, r.height * z);
          this.selectionBox = { x: l + r.x * z, y: t + r.y * z, width: r.width * z, height: r.height * z };
          // Its size, centred under it. While another layer is pointed at, that layer's name has
          // the room: the two tags would sit on each other when the layers touch. None on what Baker selected at a first opening,
          // nor a size that may have changed since (#boxOf).
          if (!hov?.rect && !typing && !sel.first && box.sure) {
            const text = this.sizeLabel(r);
            ctx.save(); ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif";
            const tw = Math.ceil(ctx.measureText(text).width) + 8;
            if (text) this.#tag(text, l + (r.x + r.width / 2) * z - tw / 2, t + (r.y + r.height) * z + 6, tone(it, sel.el));
            ctx.restore(); ctx.font = "12.5px Inter, -apple-system, system-ui, sans-serif"; ctx.textBaseline = "bottom";
          }
        }
      }
    }
    // The rest of a selection of several: each screen, or each layer, outlined like the one selection.
    for (const a of this.also) {
      const l = x + a.item.x * z, t = y + a.item.y * z;
      const r = this.#boxOf(a)?.rect;
      ctx.strokeStyle = tone(a.item, r ? a.el : null); ctx.lineWidth = 2;
      if (r) ctx.strokeRect(l + r.x * z, t + r.y * z, r.width * z, r.height * z);
      else ctx.strokeRect(l - 1, t - 1, w + 2, h + 2);
    }
    this.#moveLayer(accent, tone);
    this.#guideLayer(tone); // the lines it meets, and its X and Y (B10)
    this.#sizeLayer(css, tone); // the corners a layer is resized by (B9)
    this.#roomLayer(css, tone); // the bars its padding and gaps are dragged by (B8)
    this.#linkLayer(arrows, css); // the link handle, or the line being dragged and its target: above the selection (step 4)
    if (hoverTag) { ctx.save(); this.hoverTag = { ...this.#tag(hoverTag.name, hoverTag.x, hoverTag.y, hoverTag.c), over: true }; ctx.restore(); ctx.font = "12.5px Inter, -apple-system, system-ui, sans-serif"; ctx.textBaseline = "bottom"; }
    if (this.marquee) {
      const m = this.marquee, mx = Math.min(m.x0, m.x1), my = Math.min(m.y0, m.y1), mw = Math.abs(m.x1 - m.x0), mh = Math.abs(m.y1 - m.y0);
      ctx.save(); ctx.fillStyle = accent; ctx.globalAlpha = 0.08; ctx.fillRect(mx, my, mw, mh); ctx.globalAlpha = 1; ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.strokeRect(mx + 0.5, my + 0.5, mw, mh); ctx.restore();
    }
    // Review markers: a numbered dot at the top-right corner of each finding's element.
    ctx.textBaseline = "middle"; ctx.textAlign = "center"; ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif";
    for (const m of this.markers) {
      const cx = x + (m.item.x + m.rect.x + m.rect.width) * z, cy = y + (m.item.y + m.rect.y) * z;
      if (cx < -10 || cy < -10 || cx > vw + 10 || cy > vh + 10) continue;
      ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fillStyle = m.color; ctx.fill();
      ctx.fillStyle = "#ffffff"; ctx.fillText(String(m.n), cx, cy + 0.5);
    }
    // Comments: on every copy of the screen that is on the canvas (one per theme).
    for (const p of this.pins) for (const item of this.items) {
      if (item.frame.screen.file !== p.file) continue;
      const cx = x + (item.x + p.x * item.w) * z, cy = y + (item.y + p.y * item.h) * z;
      if (cx < -12 || cy < -12 || cx > vw + 12 || cy > vh + 12) continue;
      if (p.draft) { // the one being written: a bubble whose corner is on the spot, beside the box it is written in
        ctx.beginPath(); ctx.roundRect(cx, cy - 28, 28, 28, [14, 14, 14, 0]);
        ctx.fillStyle = accent; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
        continue;
      }
      ctx.beginPath(); ctx.arc(cx, cy, 9, 0, Math.PI * 2);
      ctx.fillStyle = p.gone ? "#8c8c8c" : "#f24822"; ctx.fill(); // grey: the layer it was on is no longer there
      ctx.lineWidth = 2; ctx.strokeStyle = "#ffffff"; ctx.stroke();
      if (p.lit) { ctx.beginPath(); ctx.arc(cx, cy, 13, 0, Math.PI * 2); ctx.strokeStyle = accent; ctx.stroke(); } // the comment that is open in the sidebar
      ctx.fillStyle = "#ffffff"; ctx.fillText(String(p.n), cx, cy + 0.5);
    }
    ctx.textAlign = "start";
    this.distances = null; // for the checks, as hoverTag: the distances drawn, in the design's pixels
    if (this.measuring) this.#measure();
    this.#aroundSelection();
  }

  // ── The arrows between frames (proto-spec.md step 3), drawn while the Prototype tab is open (showLinks, the page's). Each
  //    link is { item, el, box, target, node, tag, head, title }: box, its layer's [x, y, w, h] in frame px, or null before its
  //    frame has been measured; target, the item it goes to on this page, or null and a node ("back", "page", "missing") with
  //    its tag (head, the part of the tag that is cut first: another page's screen).
  //    All sizes are screen px, the same at every zoom. Nothing here moves: a change is drawn in the next frame.
  links = [];
  showLinks = () => false;
  arrowHover = null; // the link whose arrow is under the pointer
  #arrowGeo = []; // as last drawn, for arrowAt: { link, pts, head, node, tag } in the stage's pixels
  static #glyphs = null;
  static #glyph(name) {
    const g = (Canvas.#glyphs ||= {})[name] ||= (({ box, d }) => ({ s: 12 / box, paths: d.map((p) => new Path2D(p)) }))(iconPaths(name));
    return g;
  }
  static sameLink = (a, b) => !!a && !!b && a.item === b.item && a.el === b.el;
  #arrows(css) {
    this.#arrowGeo = [];
    if (!this.showLinks()) return null;
    const { ctx } = this, { x, y, z } = this.view, accent = css.getPropertyValue("--accent"), panel = css.getPropertyValue("--panel");
    // Emphasised: the selection's links (a selected layer's own, every link of a selected frame), those of the layer or frame
    // pointed at, and the arrow under the pointer. Dimmed: every other, while the selection has a link.
    const of = (l, o) => !!o && o.item === l.item && (!o.el || o.el === l.el);
    const chosen = [this.selection, ...this.also].filter(Boolean), selected = (l) => chosen.some((o) => of(l, o));
    const dimming = this.links.some(selected);
    const look = (l) => (Canvas.sameLink(l, this.arrowHover) || selected(l) || of(l, this.hover) ? 2 : dimming ? 0 : 1); // 2 emphasised, 1 at rest, 0 dimmed
    const box = (it) => ({ l: x + it.x * z, t: y + it.y * z, r: x + (it.x + it.w) * z, b: y + (it.y + it.h) * z });
    const at = (P, t) => { const u = 1 - t; return [0, 1].map((i) => u * u * u * P[0][i] + 3 * u * u * t * P[1][i] + 3 * u * t * t * P[2][i] + t * t * t * P[3][i]); };
    const route = (link) => {
      const it = link.item, f = box(it), hb = link.box && { l: f.l + link.box[0] * z, t: f.t + link.box[1] * z, w: link.box[2] * z, h: link.box[3] * z };
      const tiny = !!hb && hb.w < 4 && hb.h < 4; // both sides under 4: no outline; the dot at its centre
      const from = hb || { l: f.l, t: f.t, w: f.r - f.l, h: f.b - f.t }; // not measured yet: the frame's side centre
      const mid = from.l + from.w / 2, sy = from.t + from.h / 2;
      const g = { link, look: look(link), hb: tiny ? null : hb, measured: !!hb, P: null, head: null, node: null, tag: null, pts: null };
      if (link.target) {
        // One cubic Bézier from the hotspot's side that faces the end to the arrowhead's base, the head square to the end frame's
        // side at its middle; the side decided frame to frame.
        const r = arrowRoute(f, box(link.target), { l: from.l, t: from.t, r: from.l + from.w, b: from.t + from.h }, { tiny, self: link.target === it, z });
        g.P = r.P; g.head = r.head;
        g.pts = [...Array.from({ length: 25 }, (_, i) => at(g.P, i / 24)), [r.head.x, r.head.y]];
      } else {
        // The node's side, in frame px so it never changes on zoom: the hotspot's nearer side, unless a neighbour faces it and
        // none faces the other. A neighbour spans the hotspot's y, its near edge within 160 frame px (two column gaps) of the side.
        const hy = it.y + (link.box ? link.box[1] + link.box[3] / 2 : it.h / 2), hx = link.box ? link.box[0] + link.box[2] / 2 : it.w / 2;
        const gapTo = (side) => {
          let gap = Infinity;
          for (const o of this.items) {
            if (o === it || o.y > hy || o.y + o.h < hy) continue;
            const g0 = side > 0 ? o.x - (it.x + it.w) : it.x - (o.x + o.w);
            if (g0 >= 0 && g0 <= 160) gap = Math.min(gap, g0);
          }
          return gap;
        };
        let d = hx > it.w / 2 ? 1 : -1;
        if (gapTo(d) < Infinity && gapTo(-d) === Infinity) d = -d;
        const gap = gapTo(d), out = gap === Infinity ? 24 : Math.min(24, Math.max(12, (gap * z) / 2));
        const sx = tiny ? mid : d > 0 ? from.l + from.w : from.l, nx = (d > 0 ? f.r : f.l) + d * out;
        g.P = [[sx, sy], [nx - d * 8, sy]];
        g.node = { x: nx, y: sy, d };
        g.pts = [[sx, sy], [nx, sy]];
      }
      g.start = g.P[0];
      return g;
    };
    // The link whose end is being dragged is drawn as the drag line instead (step 4, #linkLayer).
    const held = this.#link?.moved && this.#link.link, drawn = this.links.filter((l) => !(held && l.item === held.item && l.source === held.source)).map(route);
    // Dimmed below, emphasised on top. alpha: the drag line as it fades (step 4).
    const order = [...drawn].sort((a, b) => a.look - b.look);
    const paint = (g, alpha = 1) => {
      const { link, look: lk } = g;
      ctx.save();
      ctx.globalAlpha = (lk === 0 ? 0.35 : 1) * alpha;
      ctx.strokeStyle = accent; ctx.fillStyle = accent; ctx.lineCap = "round"; ctx.lineJoin = "round";
      // The line: the Bézier to the head's base (its round cap goes under the head), or straight to the node's edge.
      ctx.lineWidth = lk === 2 ? 2 : 1.5;
      ctx.setLineDash(link.node === "missing" ? [4, 3] : []);
      ctx.beginPath(); ctx.moveTo(...g.P[0]);
      if (g.P.length === 4) ctx.bezierCurveTo(...g.P[1], ...g.P[2], ...g.P[3]); else ctx.lineTo(...g.P[1]);
      ctx.stroke(); ctx.setLineDash([]);
      // The hotspot: a stroke inside its box, on whole pixels.
      if (g.hb) {
        const L = Math.round(g.hb.l), T = Math.round(g.hb.t), W = Math.round(g.hb.l + g.hb.w) - L, H = Math.round(g.hb.t + g.hb.h) - T, i = lk === 2 ? 1 : 0.5;
        ctx.lineWidth = i * 2; ctx.strokeRect(L + i, T + i, W - 2 * i, H - 2 * i);
      }
      // The start dot: 6 px of --accent in a 1.5 px white ring, on the screen in both themes (as the comment pins' ring); before
      // the frame is measured, hollow: white inside a 1.5 px --accent ring, 6 px in all.
      const [sx, sy] = g.start;
      if (g.measured) { ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(sx, sy, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.fill(); }
      else { ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(sx, sy, 3, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(sx, sy, 1.5, 0, Math.PI * 2); ctx.fill(); }
      // The arrowhead: 8 long, 8 wide at its base, its tip on the frame's edge (a drag line's: at the pointer, along the line).
      if (g.head) {
        const { x: hx, y: hy, d } = g.head, ux = g.head.ux ?? d, uy = g.head.uy ?? 0;
        g.tri = [[hx, hy], [hx - ux * 8 + uy * 4, hy - uy * 8 - ux * 4], [hx - ux * 8 - uy * 4, hy - uy * 8 + ux * 4]];
        ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(...g.tri[0]); ctx.lineTo(...g.tri[1]); ctx.lineTo(...g.tri[2]); ctx.closePath(); ctx.fill();
      }
      // A node, 16 px in a 1.5 px ring of --accent: back is filled, with a white undo; another page a file; a missing screen "!".
      if (g.node) {
        const { x: nx, y: ny } = g.node, back = link.node === "back";
        ctx.fillStyle = accent; ctx.beginPath(); ctx.arc(nx, ny, 8, 0, Math.PI * 2); ctx.fill();
        if (!back) { ctx.fillStyle = panel; ctx.beginPath(); ctx.arc(nx, ny, 6.5, 0, Math.PI * 2); ctx.fill(); }
        if (link.node === "missing") {
          ctx.fillStyle = accent; ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText("!", nx, ny + 0.5);
        } else {
          const gl = Canvas.#glyph(back ? "undo" : "file");
          ctx.save(); ctx.translate(nx - 6, ny - 6); ctx.scale(gl.s, gl.s);
          ctx.strokeStyle = back ? "#ffffff" : accent; ctx.lineWidth = 1.5 / gl.s; ctx.lineCap = "round"; ctx.lineJoin = "round";
          for (const p of gl.paths) ctx.stroke(p);
          ctx.restore();
        }
      }
      ctx.restore();
    };
    for (const g of order) paint(g);
    // A node's tag, on an emphasised arrow only (at rest and dimmed the node alone says the kind; the tooltip says it whole):
    // the canvas's own tag, 4 px past the node's edge, away from the frame, its text at most 160 px, cut as a name is (V2):
    // the screen's label is the head, so " on <page>" stays whole while it takes at most half the room. Drawn last, over every
    // line; a tag not drawn takes no hover (C1).
    for (const g of order) {
      if (g.look !== 2 || !g.node || !g.link.tag) continue;
      const { x: nx, y: ny, d } = g.node;
      ctx.save(); ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif";
      const text = this.fitLabel(g.link.tag, g.link.head || "", 160), tw = Math.ceil(ctx.measureText(text).width) + 8;
      const r = this.#tag(text, d > 0 ? nx + 12 : nx - 12 - tw, ny - 8, accent);
      ctx.restore();
      g.tag = { l: r.x, r: r.x + r.width, t: r.y, b: r.y + r.height };
    }
    this.#arrowGeo = drawn;
    return { route, paint, box };
  }
  /** The link whose arrow is within 6 px of a point of the stage (its line, arrowhead, node, or its tag while drawn), the
   *  nearest; or null. */
  arrowAt(cx, cy) { return this.#arrowHit(cx, cy)?.link || null; }
  /** What a hover and a press both take at a point (C1): the nearest arrow within 6 px, as arrowAt, and whether its own head is
   *  within 6 px, so its end can be dragged (step 4; only an arrow to a frame has one). One rule for both, so a press never takes
   *  another arrow's head than the arrow the hover names (qa, 2026-12-07). Inside the zone of a hovered layer that shows its
   *  handle, none (#inZone). { link, end } or null. */
  #arrowHit(cx, cy) {
    if (!this.links.length || !this.showLinks() || this.#inZone(cx, cy)) return null;
    const seg = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((cx - p[0]) * dx + (cy - p[1]) * dy) / L)) : 0; return Math.hypot(cx - p[0] - t * dx, cy - p[1] - t * dy); };
    const inside = ([a, b, c]) => { const s = (p, q) => (q[0] - p[0]) * (cy - p[1]) - (q[1] - p[1]) * (cx - p[0]), u = s(a, b), v = s(b, c), w = s(c, a); return (u >= 0 && v >= 0 && w >= 0) || (u <= 0 && v <= 0 && w <= 0); };
    let best = null, near = Infinity;
    for (const g of this.#arrowGeo) {
      let d = Infinity;
      for (let i = 1; i < g.pts.length; i++) d = Math.min(d, seg(g.pts[i - 1], g.pts[i]));
      if (g.tri) d = Math.min(d, inside(g.tri) ? 0 : Math.min(seg(g.tri[0], g.tri[1]), seg(g.tri[1], g.tri[2]), seg(g.tri[2], g.tri[0])));
      if (g.node) d = Math.min(d, Math.max(0, Math.hypot(cx - g.node.x, cy - g.node.y) - 8));
      if (g.tag) d = Math.min(d, Math.hypot(Math.max(g.tag.l - cx, 0, cx - g.tag.r), Math.max(g.tag.t - cy, 0, cy - g.tag.b)));
      if (d <= 6 && (d < near || (d === near && g.look >= best.look))) { near = d; best = g; } // a tie goes to the one drawn above
    }
    if (!best) return null;
    const head = best.tri && best.link.target ? (inside(best.tri) ? 0 : Math.min(seg(best.tri[0], best.tri[1]), seg(best.tri[1], best.tri[2]), seg(best.tri[2], best.tri[0]))) : Infinity;
    return { link: best.link, end: head <= 6 };
  }

  // ── Drag from a layer to a frame (proto-spec.md step 4). With the Prototype tab open, the layer a click would select (the
  //    selection, else the layer pointed at: the page's targetAt rule) has a handle at its right side's middle (its left side
  //    within 12 px of the visible stage's right edge), where On tap is offered (linkable, the page's). Dragged 3 px or more,
  //    the handle gives way to the step-3 arrow in its emphasised look: straight to the pointer, or the step-3 route to the
  //    frame under it (another frame of the page; never the layer's own screen). An arrow's end (its head, within 6 px) is
  //    picked up the same way, its start kept. Nothing is selected or hovered meanwhile; wheel and pinch go on, and within
  //    24 px of the visible stage's edge the canvas pans toward it. Esc ends it with nothing written. The drop is the page's
  //    (onLink); here it only ends the line: at once, or, over no frame, faded out (140 ms, --ease-out; at once under
  //    reduced motion). All sizes are screen px, the same at every zoom.
  linkable = () => false; // (item, el): On tap is offered for that layer
  handleHover = false;
  #link = null; // the drag: { from: { item, el, box, rect (a handle's) }, link (an arrow's end) or null, press, at, moved, drop, shift }
  #handleGeo = null; // the handle as last drawn: { x, y, zone } (zone: its hovered layer's box, stage px; #inZone)
  #fade = null; // the line of a drop on no frame, fading: { g, t0 }
  #edge = 0;
  static RELINK = "Drag to another screen to relink, or off to remove";
  /** The layer the handle is on: the selected one (one layer, where On tap is offered), else, with no layer selected, the one
   *  pointed at. { item, el, rect } (rect in frame px) or null. */
  #handleOn() {
    if (!this.showLinks() || this.editing || this.marquee) return null;
    const sel = this.selection;
    if (sel?.el) return !this.also.length && sel.rect && this.linkable(sel.item, sel.el) ? sel : null;
    const hov = this.hover;
    return hov?.el && hov.rect && this.linkable(hov.item, hov.el) ? hov : null;
  }
  /** Where a handle on a layer goes, in the stage's pixels: its right side at mid-height, or its left side when the right one
   *  is within 12 px of the visible stage's right edge (under a panel it could not be seen; departure, see the report). */
  #handlePoint({ item, rect }) {
    const { x, y, z } = this.view, l = x + (item.x + rect.x) * z, r = l + rect.width * z, cy = y + (item.y + rect.y + rect.height / 2) * z, v = this.visible();
    return { x: r > v.x + v.w - 12 ? l : r, y: cy };
  }
  #handleAt(cx, cy) { const g = this.#handleGeo; return !!g && Math.hypot(cx - g.x, cy - g.y) <= 10; } // its hit: a 20 px circle
  /** The hovered layer keeps its handle (proto-spec.md step 4, review of step 4): while its handle is drawn on the layer pointed
   *  at (not on a selection), its zone is its box plus the handle's hit circle, and there arrows take no hover and no press, so
   *  the way to the handle is never cut by an arrow crossing the layer. Entered from outside the layer, an arrow is taken as ever
   *  (no layer is hovered then, so there is no zone). */
  #inZone(cx, cy) {
    const g = this.#handleGeo, b = g?.zone;
    return !!b && ((cx >= b.l && cx <= b.r && cy >= b.t && cy <= b.b) || Math.hypot(cx - g.x, cy - g.y) <= 10);
  }
  /** What a drop at a point of the stage would link to: { item } (another frame of the page), { item, own: true } (a frame of
   *  the layer's own screen), { panel: true } (a panel over the canvas: let go there, nothing is written, as Esc; the spec says
   *  nothing of it, and removing a link there would be a surprise), or null (the empty canvas, a heading, a planned state). */
  #dropAt(cx, cy, from) {
    if (this.covered(cx, cy)) return { panel: true };
    const it = this.itemAt(cx, cy);
    return it ? (it.frame.screen === from.item.frame.screen ? { item: it, own: true } : { item: it }) : null;
  }
  /** The value of a CSS cubic-bezier() easing at t (0 to 1); anything else: linear. */
  static #ease(css, t) {
    const m = /cubic-bezier\(([^)]+)\)/.exec(css || ""), [x1, y1, x2, y2] = m ? m[1].split(",").map(Number) : [];
    if (!m || [x1, y1, x2, y2].some((n) => !Number.isFinite(n))) return t;
    const at = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
    let lo = 0, hi = 1, s = t;
    for (let i = 0; i < 30; i++) { s = (lo + hi) / 2; if (at(x1, x2, s) < t) lo = s; else hi = s; }
    return at(y1, y2, s);
  }
  #linkLayer(arrows, css) {
    this.#handleGeo = null;
    if (!arrows) { this.#fade = null; return; }
    const { ctx } = this, accent = css.getPropertyValue("--accent"), d = this.#link;
    if (this.#fade) { // a drop on no frame: the line fades out, 140 ms, --ease-out (F8)
      const t = (performance.now() - this.#fade.t0) / 140;
      if (t >= 1) this.#fade = null;
      else {
        arrows.paint(this.#fade.g, 1 - Canvas.#ease(css.getPropertyValue("--ease-out"), t));
        const f = this.#fade; f.raf ||= requestAnimationFrame(() => { f.raf = 0; if (this.#fade === f) this.draw(); });
      }
    }
    if (d?.moved) {
      const { x, y, z } = this.view, from = d.from, drop = (d.drop && !d.drop.own && d.drop.item) || null;
      // The target: a 2 px --accent outline 1 px outside its edge, as a selected frame's.
      if (drop) { const l = x + drop.x * z, t = y + drop.y * z; ctx.save(); ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.strokeRect(l - 1, t - 1, drop.w * z + 2, drop.h * z + 2); ctx.restore(); }
      // The line: the step-3 route to the target, else straight from the handle (an arrow's end: its start) to the pointer.
      const pseudo = { item: from.item, el: from.el, box: from.box, target: drop, node: null };
      let g;
      if (drop) g = arrows.route(pseudo);
      else {
        const [px, py] = d.at, s = d.link ? arrows.route(d.link).start : (() => { const p = this.#handlePoint(from); return [p.x, p.y]; })();
        const len = Math.hypot(px - s[0], py - s[1]) || 1, ux = (px - s[0]) / len, uy = (py - s[1]) / len, f = arrows.box(from.item);
        const hb = from.box && { l: f.l + from.box[0] * z, t: f.t + from.box[1] * z, w: from.box[2] * z, h: from.box[3] * z };
        g = { link: pseudo, hb: hb && !(hb.w < 4 && hb.h < 4) ? hb : null, measured: !!from.box, P: [s, [px - ux * 8, py - uy * 8]], head: { x: px, y: py, ux, uy }, node: null, start: s };
      }
      g.look = 2;
      arrows.paint(g);
      d.g = g;
      return;
    }
    if (d && !d.link) return; // pressed: the handle is hidden until the press ends or becomes a drag
    // The handle: a 14 px --accent circle in a 1.5 px white ring (on the screen in both themes, as the start dot), a white "+"
    // 8 px wide, 1.5 px round strokes. Hovered: 16 px, --accent-hover. No animation between states, as canvas hover.
    const on = this.#handleOn();
    if (!on) return;
    const p = this.#handlePoint(on), r = this.handleHover ? 8 : 7, { x: vx, y: vy, z } = this.view;
    const l = vx + (on.item.x + on.rect.x) * z, t = vy + (on.item.y + on.rect.y) * z;
    this.#handleGeo = { ...p, zone: on === this.hover ? { l, t, r: l + on.rect.width * z, b: t + on.rect.height * z } : null };
    ctx.save();
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(p.x, p.y, r + 1.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = this.handleHover ? css.getPropertyValue("--accent-hover") || accent : accent; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(p.x - 4, p.y); ctx.lineTo(p.x + 4, p.y); ctx.moveTo(p.x, p.y - 4); ctx.lineTo(p.x, p.y + 4); ctx.stroke();
    ctx.restore();
  }
  /** The drag ends with nothing written (Esc, a pointer taken away): the line, or the arrow's end, is put back at once. */
  #cancelLink() { if (!this.#link) return; this.#link = null; cancelAnimationFrame(this.#edge); this.#edge = 0; this.draw(); }
  /** Within 24 px of the visible stage's edge the canvas pans toward it, 12 × (depth into the band / 24) px a frame. */
  #edgePan = () => {
    this.#edge = 0;
    // A layer's drag pans the same way (canvas-cf1-ux.md §1.5), once the page has said what moves; a refused one does not.
    const moving = this.#move?.moved && this.#move.session && !this.#move.session.refused ? this.#move : null;
    const sizing = this.#size?.moved && this.#size.session && !this.#size.session.refused ? this.#size : null; // a layer resized by an edge, the same way (B9)
    const d = this.#link?.moved ? this.#link : moving || sizing;
    if (!d) return;
    const v = this.visible(), [cx, cy] = d.at, band = (dist) => (dist < 24 ? (12 * Math.min(24, 24 - dist)) / 24 : 0);
    const dx = band(cx - v.x) - band(v.x + v.w - cx), dy = band(cy - v.y) - band(v.y + v.h - cy);
    if (dx || dy) { this.view.x += dx; this.view.y += dy; this.apply(); if (d === moving) this.#moveTo(); else if (d === sizing) this.#sizeTo(); }
    this.#edge = requestAnimationFrame(this.#edgePan);
  };

  /** Where the pointer is in the world, from a point of the stage. */
  #world(cx, cy) { return [(cx - this.view.x) / this.view.z, (cy - this.view.y) / this.view.z]; }
  /** The drag as the page reads it: the pointer's travel in frame px since the press (dx, dy), where it is in the pressed
   *  screen's frame (x, y), whether ⇧ is held; and, for a drop in another parent (CF2), the screen under the pointer (null over the
   *  empty canvas, a panel or a bar), the zoom, and whether ⌘, ⌃ and Space are held. */
  #moveAt(d) {
    const [wx, wy] = this.#world(...d.at), [cx, cy] = d.at;
    const over = cx < 0 || cy < 0 || cx > this.size.w || cy > this.size.h || this.covered(cx, cy) ? null : this.itemAt(cx, cy);
    return { dx: wx - d.world[0], dy: wy - d.world[1], x: wx - d.item.x, y: wy - d.item.y, shift: d.shift, over, z: this.view.z, meta: d.meta, ctrl: d.ctrl, space: d.space };
  }
  /** A layer's drag is over a place that takes no drop: the not-allowed cursor, on and off as it goes (CF2). */
  showNoDrop(on) { this.stage.classList.toggle("no-move", !!on && !!this.#move?.moved); }
  #moveTo() {
    const d = this.#move;
    if (d?.session && !d.session.refused) this.#ask(d, () => d.session.to(this.#moveAt(d)));
  }
  /** A step of the page's drag. One that throws never leaves a press, ⌘Z or a save waiting: the drag ends there (#fail). → whether it ran. */
  #ask(d, act) { try { act(); return true; } catch (e) { this.#fail(d, e); return false; } }
  /** The drag stopped by a fault, which is reported: what the page drew is put back, what waits goes on, and the page says so. ended: its
   *  own end() threw, which puts back by itself. */
  #fail(d, e, ended = false) {
    queueMicrotask(() => { throw e; });
    if (this.#move === d) this.#endMove(d);
    const s = d.session; d.session = { refused: true };
    if (s && !s.refused && !ended) try { s.cancel(); } catch {}
    d.settle?.(); this.onMoveFail?.(); this.draw();
  }
  /** A press on a screen that may become a layer's drag. */
  #armMove(e, cx, cy) {
    if (e.ctrlKey) return;
    this.#cancelMove(); // one still held (a second pointer): put back first
    this.#move = { item: this.itemAt(cx, cy), press: [cx, cy], at: [cx, cy], world: this.#world(cx, cy), moved: false, shift: false, meta: e.metaKey, ctrl: false, space: false, session: null, done: null, settle: null };
    this.stage.setPointerCapture(e.pointerId);
  }
  /** Released where it can be written: the page writes it, once it knows what is at that point; what waits for the drag goes on then. */
  #release(d) { new Promise((r) => r(d.session.end())).then(() => d.settle?.(), (e) => this.#fail(d, e, true)); }
  /** The drag is over: Space held through its end does nothing until it is pressed again (its repeats would start a pan). */
  #endMove(d) {
    this.#move = null; cancelAnimationFrame(this.#edge); this.#edge = 0; this.stage.classList.remove("no-move");
    this.#spaceSpent = d.space;
  }
  /** The drag ends with nothing written (Esc, a pointer taken away, the window left): the page puts everything back. */
  #cancelMove() {
    const d = this.#move;
    if (!d) return;
    this.#endMove(d);
    if (d.session) { if (!d.session.refused) this.#ask(d, () => d.session.cancel()); d.settle?.(); }
    else d.done = "cancel";
    this.draw();
  }
  /** A reorder's ghost, its receiving parent and its insertion line (canvas-cf1-ux.md §1.2), drawn on the overlay only: the
   *  ghost, the layer's box at the pointer, 1 px --accent over 8 % --accent (the marquee's look); the parent, 1 px in its tone;
   *  the line, 2 px --accent with square ends. Screen px at every zoom. Nothing is animated (§7). */
  #moveLayer(accent, tone) {
    const m = this.moving;
    if (!m || !(this.#move?.moved || m.drop)) return; // m.drop: a row dragged from the Insert card, whose pointer the card keeps (ux §2)
    const { ctx } = this, { x, y, z } = this.view, ox = x + m.item.x * z, oy = y + m.item.y * z;
    ctx.save();
    if (m.parent) { const p = m.parent; ctx.strokeStyle = tone(m.item, m.parentEl); ctx.lineWidth = 1; ctx.strokeRect(Math.round(ox + p.x * z) + 0.5, Math.round(oy + p.y * z) + 0.5, Math.round(p.width * z), Math.round(p.height * z)); }
    if (m.ghost) {
      const g = m.ghost, gx = Math.round(ox + g.x * z), gy = Math.round(oy + g.y * z), gw = Math.round(g.width * z), gh = Math.round(g.height * z);
      ctx.fillStyle = accent; ctx.globalAlpha = 0.08; ctx.fillRect(gx, gy, gw, gh); ctx.globalAlpha = 1;
      ctx.strokeStyle = accent; ctx.lineWidth = 1; ctx.strokeRect(gx + 0.5, gy + 0.5, gw, gh);
    }
    if (m.line) {
      const l = m.line;
      ctx.strokeStyle = accent; ctx.lineWidth = 2; ctx.lineCap = "butt";
      // Whole screen px, as the ghost and the parent: a 2 px line centred on a pixel edge stays sharp.
      ctx.beginPath(); ctx.moveTo(Math.round(ox + l.x1 * z), Math.round(oy + l.y1 * z)); ctx.lineTo(Math.round(ox + l.x2 * z), Math.round(oy + l.y2 * z)); ctx.stroke();
    }
    ctx.restore();
  }

  /** X and Y while a layer moves, in the size tag's place; while it is resized that tag has its W and H, live. "" when there are none. */
  #guideTag() { return (this.#move?.moved && this.guiding?.tag) || ""; }
  /** What a dragged layer lines up to (property-canvas-ux-rulings.md B10): a 1 px line in the distances' red, only while the drag goes on. */
  #guideLayer(tone) {
    const g = this.guiding;
    if (!g || !(this.#move?.moved || this.#size?.moved)) return;
    const { ctx } = this, { x, y, z } = this.view, ox = x + g.item.x * z, oy = y + g.item.y * z, on = (n) => Math.round(n) + 0.5, tag = this.#guideTag(), sel = this.selection;
    ctx.save(); ctx.strokeStyle = RED; ctx.lineWidth = 1;
    for (const [x1, y1, x2, y2] of g.lines) { ctx.beginPath(); ctx.moveTo(on(ox + x1 * z), on(oy + y1 * z)); ctx.lineTo(on(ox + x2 * z), on(oy + y2 * z)); ctx.stroke(); }
    if (tag && sel?.rect) {
      const r = sel.rect;
      ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif";
      this.#tag(tag, ox + (r.x + r.width / 2) * z - (Math.ceil(ctx.measureText(tag).width) + 8) / 2, oy + (r.y + r.height) * z + 6, tone(sel.item, sel.el));
    }
    ctx.restore();
  }

  // ── A layer resized by its edges (property-canvas-ux-rulings.md B9; edge-size.mjs). One selected layer has edges and corners that take
  //    a press, 5 px outside it and 3 inside, corners over edges, before anything under them; with the Prototype tab open they are off,
  //    the link's handle is there. A press that doesn't travel THRESHOLD px is the press it would have been without them (C2). Past it
  //    the page says what is resized (onSizeStart), a session as a move's: { to, end, cancel }, { refused: true }, or null. Presses and
  //    keys made meanwhile wait as they do for a move (onMoveHold, onMoveRelease). Let go anywhere, over a panel too, it is written: the
  //    layer stays in its place, there is nowhere it can't go.
  edges = () => null; // (item, el): the handles of that layer, or null: the page's (edge-size.mjs handlesOf)
  pinned = null; // (item, x, y): a comment's pin is there, whose press it is
  onSizeStart = null; // (item, el, handle)
  onSizeFail = null; // a step threw: the resize was ended, and the page says so
  sizeSays = null; // (size) → the size tag's words during a resize: the page's
  edgeHover = null; // the handle under the pointer
  #sized = false; // a resize was dragged by the press now down, or just let go: its click is still to come
  #spent = 0; // the count of that click: a run of clicks that goes on from it is counted from there
  #size = null; // the press or the drag, a room's handle's too (room, below): { item, el, handle, handles, room, e (the press), press, at, world, moved, shift, alt, ctrl, space, session, done, settle }
  /** The selected layer's box on the stage and its handles, when it has any to drag. */
  #edgeOn() {
    const sel = this.selection, d = this.#size?.moved && !this.#size.room ? this.#size : null, { x, y, z } = this.view;
    if (!sel?.el || !sel.rect || this.also.length || this.editing || this.marquee || z < Z_LEAST || this.showLinks()) return null;
    const handles = d ? d.handles : this.edges(sel.item, sel.el), r = this.#boxOf(sel).rect; // where the outline is; the resize asks the frame itself (app.js startSize)
    return handles && { item: sel.item, el: sel.el, handles, box: { x: x + (sel.item.x + r.x) * z, y: y + (sel.item.y + r.y) * z, width: r.width * z, height: r.height * z } };
  }
  /** The handle at a point of the stage: { item, el, handles, handle }, or null. */
  #edgeAt(cx, cy) {
    const on = this.#edgeOn(), handle = on && handleAt(on.handles, on.box, cx, cy);
    return handle && !this.pinned?.(on.item, (cx - this.view.x) / this.view.z - on.item.x, (cy - this.view.y) / this.view.z - on.item.y) ? { ...on, handle } : null;
  }
  #showEdge(handle) {
    if (handle === this.edgeHover) return;
    this.edgeHover = handle; this.#sizeCursor();
  }
  #sizeCursor() {
    const now = this.edgeHover ? cursorOf(this.edgeHover) : this.roomHover && { "ew-resize": "ew", "ns-resize": "ns" }[this.roomHover.cursor];
    for (const c of ["ew", "ns", "nwse", "nesw"]) this.stage.classList.toggle(`size-${c}`, c === now);
  }
  #sizeLayer(css, tone) {
    const on = this.#edgeOn();
    if (!on) return this.#size?.moved ? undefined : this.#showEdge(null); // let go of, or another tab: its cursor goes too
    if (this.#move?.moved || (this.#size?.moved && this.#size.room)) return;
    const { ctx } = this;
    ctx.save(); ctx.fillStyle = css.getPropertyValue("--panel"); ctx.strokeStyle = tone(on.item, on.el); ctx.lineWidth = 1;
    for (const [x, y] of cornersOf(on.handles, on.box)) { ctx.beginPath(); ctx.roundRect(Math.round(x - DOT / 2) + 0.5, Math.round(y - DOT / 2) + 0.5, DOT - 1, DOT - 1, 1); ctx.fill(); ctx.stroke(); }
    ctx.restore();
  }
  /** Another pointer than the one that resizes: it does nothing meanwhile. */
  #beside(e) { return !!this.#size && e.pointerId !== this.#size.e.pointerId; }
  #armSize(e, cx, cy, { item, el, handle, handles }, room = false) {
    this.#cancelSize(); // one still held (its release was never told): put back first
    this.#size = { item, el, handle, handles, room, e, press: [cx, cy], at: [cx, cy], world: this.#world(cx, cy), moved: false, shift: false, alt: false, ctrl: false, space: false, session: null, done: null, settle: null };
    this.stage.setPointerCapture(e.pointerId);
  }
  /** Past the threshold: the hover goes, and the page says what is resized, once what was pressed before is done. */
  #startSize(d) {
    d.moved = this.#sized = true; if (d.room) this.roomOpen?.leave?.(); // a double press on its handle that became a drag
    this.onHover?.(null); this.hover = this.onSelf = null; this.measuring = this.nudged = false; this.stage.title = ""; this.#endRun(); if (!d.room) this.#showEdge(d.handle); this.draw();
    if (this.#space) { this.#space = false; this.stage.classList.remove("pan"); d.space = true; }
    const started = new Promise((r) => r(d.room ? this.onRoomStart(d.item, d.el, d.handle) : this.onSizeStart(d.item, d.el, d.handle)));
    this.onMoveHold?.(new Promise((r) => { d.settle = r; }));
    started.then((s) => {
      d.session = s || { refused: true };
      if (d.session.refused) return d.done && d.settle();
      if (d.done) { if (!this.#sizeStep(d, () => d.session.to(this.#sizeHand(d)))) return; if (d.done === "end") this.#releaseSize(d); else { this.#sizeStep(d, () => d.session.cancel()); d.settle(); } return; }
      if (this.#size !== d) return;
      this.#sizeTo();
      if (this.#size === d) this.#edge ||= requestAnimationFrame(this.#edgePan);
    }).catch((e) => this.#sizeFail(d, e));
  }
  /** The hand's travel in frame px since the press, the zoom, and ⇧, ⌥ and ⌃. */
  #sizeHand(d) { const [wx, wy] = this.#world(...d.at); return { dx: wx - d.world[0], dy: wy - d.world[1], z: this.view.z, shift: d.shift, alt: d.alt, ctrl: d.ctrl }; }
  #sizeTo() { const d = this.#size; if (d?.session && !d.session.refused) this.#sizeStep(d, () => d.session.to(this.#sizeHand(d))); }
  /** A step of the page's resize. One that throws ends it, so no press, ⌘Z or save is left waiting. → whether it ran. */
  #sizeStep(d, act) { try { act(); return true; } catch (e) { this.#sizeFail(d, e); return false; } }
  #sizeFail(d, e, ended = false) {
    queueMicrotask(() => { throw e; });
    if (this.#size === d) this.#endSize(d);
    const s = d.session; d.session = { refused: true };
    if (s && !s.refused && !ended) try { s.cancel(); } catch {}
    d.settle?.(); d.room ? this.onRoomFail?.() : this.onSizeFail?.(); this.draw();
  }
  #releaseSize(d) { new Promise((r) => r(d.session.end())).then(() => d.settle(), (e) => this.#sizeFail(d, e, true)); }
  #endSize(d) {
    this.#size = null; cancelAnimationFrame(this.#edge); this.#edge = 0; this.#spaceSpent ||= d.space;
    if (d.moved) { this.#pointer = d.at; this.#showRoom(null); } // which handle it is on now is asked with the next hover
  }
  /** The resize ends with nothing written (Esc, a pointer taken away, the window left): the page puts everything back. */
  #cancelSize() {
    const d = this.#size;
    if (!d) return;
    this.#endSize(d);
    if (d.session) { if (!d.session.refused) this.#sizeStep(d, () => d.session.cancel()); d.settle(); }
    else d.done = "cancel";
    this.draw();
  }

  // ── A layer's padding and gaps dragged by their handles (property-canvas-ux-rulings.md B8; room-handles.mjs). A bar in each, drawn while
  //    the pointer is inside the one selected layer. A press takes a corner, an edge, then a handle, then what is under it. Its drag is a
  //    resize's in all but what the page does with it (#size, room): the same threshold, waits, keys, Esc and second pointer.
  rooms = () => null; // (item, el, zoom): its handles, in the stage's px from the screen's corner, or null: the page's (roomHandles)
  roomLook = () => null; // (handle): what the one in use shows, { boxes (hatched, frame px), says (the tag) }: the page's
  onRoomStart = null; // (item, el, handle): as onSizeStart
  onRoomFail = null; // as onSizeFail
  onRoomPress = null; // (item, el, handle): a press on one that didn't move, without ⌥: its number field, or its token list (room-field.js)
  roomOpen = null; // while one is open, wherever the pointer is: { handle (its band stays hatched, with no tag), bare (its own bar isn't drawn: the field is there), read(got): its layer was read again, leave(): it goes, what was typed in it written }
  roomHover = null; // the handle under the pointer
  #rooms = null; // as last drawn: { item, el, ox, oy (the screen's corner, with how far the layer has #gone), handles, lit (the one in use, null while a drag has it gone), at (where its tag is), look }
  #pointer = null; // where the pointer is on the stage, or null
  #tap = null; // a press on a handle that didn't move, until its click
  #run = null; // the run of presses going on, until RUN_MS after the last or the pointer moves off: { x, y, handle: the one its first press was on, or null, end }
  /** A press goes on from the one before it. The handles that came up because of that one take none of the run, and none is lit
   *  meanwhile: a press there is the layer's, one level in (C1, C2, C10). A run begun on a handle is that handle's to its end. */
  #runTo(x, y, handle) {
    const of = this.#inRun([x, y]) ? this.#run.handle : handle || null;
    this.#endRun();
    this.#run = { x, y, handle: of, end: setTimeout(() => { this.#run = null; this.pointAgain(false); }, RUN_MS) };
  }
  #again = false; // the press going on is one of those (pressGoesOn), until the next
  /** A press that goes on, in the same run, from the one that opened a handle's field or list. It does nothing: what is open stays as it is,
   *  with its words and the keyboard (ux, 2026-12-26). The token list asks it before the stage has the press: a press outside closes it. */
  pressGoesOn(e) {
    const s = this.stage.getBoundingClientRect(), x = e.clientX - s.left + this.stage.scrollLeft, y = e.clientY - s.top + this.stage.scrollTop, run = this.#run;
    if (!this.roomOpen || !run || !sameRoom(run.handle, this.roomOpen.handle) || Math.hypot(x - run.x, y - run.y) >= 5) return false;
    return e.button === 0 && !this.#space && !e.ctrlKey && !e.metaKey && !this.#edgeAt(x, y) && !!this.#roomAt(x, y);
  }
  #endRun() { if (this.#run) clearTimeout(this.#run.end); this.#run = null; }
  /** Whether a point is where the run goes on; off it, the run is over. */
  #inRun(p) {
    if (this.#run && !(p && Math.hypot(p[0] - this.#run.x, p[1] - this.#run.y) < 5)) this.#endRun();
    return !!this.#run;
  }
  /** The handles there are to show with the pointer at a point, or null. While one is dragged the pointer may be anywhere. */
  #roomOn(p = this.#pointer) {
    const sel = this.selection, d = this.#size?.moved ? this.#size : null, { x, y, z } = this.view;
    if (!sel?.el || !(sel.rect || this.roomOpen) || this.also.length || this.editing || this.marquee || this.showLinks() || this.#move?.moved || (d && !d.room)) return null; // one open: the page has them as last read until the layer is measured again
    const by = this.#gone(), ox = x + (sel.item.x + by.x) * z, oy = y + (sel.item.y + by.y) * z, r = sel.rect;
    if (!d && !this.roomOpen && (!p || this.measuring || this.nudged || p[0] < ox + r.x * z || p[0] > ox + (r.x + r.width) * z || p[1] < oy + r.y * z || p[1] > oy + (r.y + r.height) * z)) return null;
    const handles = this.rooms(sel.item, sel.el, z);
    return handles?.length ? { item: sel.item, el: sel.el, ox, oy, handles } : null;
  }
  /** The handle at a point of the stage, as #edgeAt; an edge or a corner there was asked first. */
  #roomAt(cx, cy) {
    const on = this.#roomOn([cx, cy]), run = this.#inRun([cx, cy]) && this.#run, handle = on && (run ? on.handles.find((h) => sameRoom(h, run.handle)) : pressAt([cx - on.ox, cy - on.oy], on.handles).handle);
    return handle && !this.pinned?.(on.item, (cx - this.view.x) / this.view.z - on.item.x, (cy - this.view.y) / this.view.z - on.item.y) ? { ...on, handle } : null;
  }
  /** → whether it is another one than before. */
  #showRoom(handle) {
    const same = sameRoom(handle, this.roomHover) && handle?.cursor === this.roomHover?.cursor;
    this.roomHover = handle;
    if (!same) this.#sizeCursor();
    return !same;
  }
  #roomSet() {
    const on = this.#roomOn(), held = this.#size?.room ? this.#size : null, open = !held?.moved && this.roomOpen;
    if (!on) { if (!held) this.#showRoom(null); return null; } // let go of, or none now: its cursor goes too
    const use = (open || held)?.handle || this.roomHover, lit = (use && on.handles.find((h) => sameRoom(h, use))) || null;
    if (open) return { ...on, handles: open.bare ? on.handles.filter((h) => h !== lit) : on.handles, lit, at: lit, look: lit && { ...this.roomLook(lit), says: "" } };
    if (!held?.moved) return { ...on, lit, at: lit, look: lit && this.roomLook(lit) };
    // Its own only. A gap whose layers went to two lines is gone until they are on one again: its value stays, with no bar and no hatch.
    const at = (held.seen = lit || held.seen || held.handle);
    return { ...on, handles: lit ? [lit] : [], lit, at, look: lit ? this.roomLook(lit) : { ...this.roomLook(at), boxes: [] } };
  }
  #roomLayer(css, tone) {
    const on = this.#rooms;
    if (!on) return;
    const { ctx } = this, color = tone(on.item, on.el), r = on.item === this.selection.item && this.selection.rect;
    ctx.save();
    for (const { bar: b } of on.handles) {
      const l = Math.round(on.ox + b.x), t = Math.round(on.oy + b.y);
      ctx.fillStyle = css.getPropertyValue("--panel"); ctx.beginPath(); ctx.roundRect(l - 1, t - 1, b.width + 2, b.height + 2, 2); ctx.fill();
      ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(l, t, b.width, b.height, 1); ctx.fill();
    }
    // Its value where the size stands, under the layer, below the handle it is of.
    if (on.look?.says && r) {
      ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif";
      const b = on.at.bar;
      this.#tag(on.look.says, on.ox + b.x + b.width / 2 - (Math.ceil(ctx.measureText(on.look.says).width) + 8) / 2, on.oy + (r.y + r.height) * this.view.z + 6, color);
    }
    ctx.restore();
  }

  /** ⌥ held: the distances, in the design's pixels, between what is selected and what the pointer is over. One inside the
   *  other: from each edge to the outer one's. Side by side: the gap between them. As in Figma and Claude's artifacts. */
  #measure() {
    const sel = this.selection, hov = this.hover;
    if (!sel || !hov || (hov.item === sel.item && (hov.rect || null) === (sel.rect || null))) return;
    const box = (o) => (o.rect ? { x: o.item.x + o.rect.x, y: o.item.y + o.rect.y, w: o.rect.width, h: o.rect.height } : { x: o.item.x, y: o.item.y, w: o.item.w, h: o.item.h });
    const A = box(sel), B = box(hov), lines = [];
    const inside = (P, Q) => P.x >= Q.x - 0.5 && P.y >= Q.y - 0.5 && P.x + P.w <= Q.x + Q.w + 0.5 && P.y + P.h <= Q.y + Q.h + 0.5;
    if (inside(A, B) || inside(B, A)) {
      const [I, O] = inside(A, B) ? [A, B] : [B, A], cx = I.x + I.w / 2, cy = I.y + I.h / 2;
      lines.push([O.x, cy, I.x, cy], [I.x + I.w, cy, O.x + O.w, cy], [cx, O.y, cx, I.y], [cx, I.y + I.h, cx, O.y + O.h]);
    } else {
      const midY = Math.max(A.y, B.y) < Math.min(A.y + A.h, B.y + B.h) ? (Math.max(A.y, B.y) + Math.min(A.y + A.h, B.y + B.h)) / 2 : A.y + A.h / 2;
      const midX = Math.max(A.x, B.x) < Math.min(A.x + A.w, B.x + B.w) ? (Math.max(A.x, B.x) + Math.min(A.x + A.w, B.x + B.w)) / 2 : A.x + A.w / 2;
      if (B.x >= A.x + A.w) lines.push([A.x + A.w, midY, B.x, midY]); else if (B.x + B.w <= A.x) lines.push([B.x + B.w, midY, A.x, midY]);
      if (B.y >= A.y + A.h) lines.push([midX, A.y + A.h, midX, B.y]); else if (B.y + B.h <= A.y) lines.push([midX, B.y + B.h, midX, A.y]);
    }
    this.#redLines([A, B], lines);
  }
  /** The two boxes outlined and the lines between them, each with its length; one of 0 is left out. */
  #redLines(boxes, lines) {
    const { ctx } = this, { x, y, z } = this.view;
    this.distances = [];
    ctx.save(); ctx.strokeStyle = RED; ctx.lineWidth = 1;
    for (const r of boxes) ctx.strokeRect(x + r.x * z + 0.5, y + r.y * z + 0.5, r.w * z - 1, r.h * z - 1);
    for (const [x1, y1, x2, y2] of lines) {
      const d = Math.round(Math.abs(x2 - x1) + Math.abs(y2 - y1));
      if (!d) continue;
      this.distances.push(d);
      const sx1 = x + x1 * z, sy1 = y + y1 * z, sx2 = x + x2 * z, sy2 = y + y2 * z;
      ctx.beginPath(); ctx.moveTo(sx1, sy1); ctx.lineTo(sx2, sy2); ctx.stroke();
      ctx.font = "600 10px Inter, -apple-system, system-ui, sans-serif";
      const tw = Math.ceil(ctx.measureText(String(d)).width) + 8;
      this.#tag(String(d), (sx1 + sx2) / 2 - tw / 2, (sy1 + sy2) / 2 - 8, RED);
    }
    ctx.restore();
  }

  // ── The distances from the selected layer to what holds it (property-canvas-ux-rulings.md B7; owner, 2026-12-24): its parent, or
  //    its screen for a top layer. Drawn with ⌥ held while the pointer is on that layer, and from an arrow pressed with ⌥ until ⌥ is let
  //    go, wherever the pointer is; not while a layer pointed at has its own (#measure). The page reads the boxes (around). C8: only read.
  around = null; // () => { item, el, box, holder } in frame px, or null: the page's (getting-around.mjs aroundLayer)
  onSelf = null; // the selected layer, while the pointer is on it: a hover there outlines nothing, so hover alone can't say so
  nudged = false; // an arrow was pressed with ⌥, which is still held
  #other = false; // the layer pointed at is asked for again (pointAgain): its distances come back, not these meanwhile
  pointAgain = () => {}; // set in #bind
  /** What the pointer is on was just found out: the selected layer (el), or not (null). */
  over(el) {
    const same = this.onSelf === el && !this.#other;
    this.onSelf = el; this.#other = false;
    if (!same && (this.measuring || this.nudged)) this.draw();
  }
  /** An arrow pressed with ⌥. */
  nudge() { if (!this.nudged) { this.nudged = true; this.draw(); } }
  #aroundSelection() {
    const sel = this.selection;
    if (!sel?.el || this.editing || this.#other || (this.measuring && this.hover) || !(this.nudged || (this.measuring && this.onSelf === sel.el))) return;
    const got = this.around?.();
    if (!got) return;
    const box = (r) => ({ x: sel.item.x + r.x, y: sel.item.y + r.y, w: r.width, h: r.height }), A = box(sel.rect || got.box), P = box(got.holder);
    this.#redLines([A, P], edgeLines(A, P));
  }

  #bind() {
    const { stage } = this;
    // The stage never scrolls: the canvas places everything by its own view, and a point is read from the stage's box. The browser
    // can still scroll it (an element scrolled into view, a frame out of view given the focus), which put every press, hover and
    // right-click off by that much, on another layer (C1, L1; suite44). styles.css clips it where the engine knows overflow: clip;
    // here it is put back on its scroll event, in every engine. A point read before that (the scroll and the press in one turn) is
    // read where it was drawn, the scroll added, and the stage is put back then.
    const unscroll = () => { if (stage.scrollLeft || stage.scrollTop) { stage.scrollLeft = 0; stage.scrollTop = 0; } };
    stage.addEventListener("scroll", unscroll);
    const at = (e) => { const r = stage.getBoundingClientRect(), p = [e.clientX - r.left + stage.scrollLeft, e.clientY - r.top + stage.scrollTop]; unscroll(); return p; };
    // What a press or the pointer takes is the page's (app.js targetAt: Figma's level rule, owner 2026-12-05); ⌘ held, the
    // innermost layer under the pointer ("inner").
    const pick = (e, deep) => {
      const [cx, cy] = at(e), it = this.itemAt(cx, cy), named = it ? null : this.labelAt(cx, cy);
      const icon = !it && this.labelIconAt(cx, cy);
      if (icon) return this.iconOff?.(icon.item, icon.action) ? undefined : this.onLabelAction?.(icon.item, icon.action); // an icon that is off does nothing; its tooltip says why (F7)
      if (named) return this.onPick?.(named, 0, 0, false, true, e.shiftKey); // its name: the screen itself, never a layer in it
      this.onPick?.(it, it ? (cx - this.view.x) / this.view.z - it.x : 0, it ? (cy - this.view.y) / this.view.z - it.y : 0, deep, false, e.shiftKey, e.metaKey);
    };
    stage.addEventListener("wheel", (e) => {
      e.preventDefault();
      const [cx, cy] = at(e);
      // A trackpad pinch sends many small steps; a mouse wheel sends one large one per notch (100 or more), which at the same
      // rate tripled the zoom at a click. Each event is held to a step of about 12%, so a notch is a step and a pinch is as it was.
      if (e.ctrlKey || e.metaKey) this.zoomAt(cx, cy, this.view.z * Math.exp(-Math.max(-12, Math.min(12, e.deltaY)) * 0.01));
      else { this.view.x -= e.deltaX; this.view.y -= e.deltaY; this.apply(); }
      if (this.#size?.moved) this.#sizeTo();
      if (this.#move?.moved) this.#moveTo(); // a layer being dragged: what is under the still pointer is another place now (CF2)
    }, { passive: false });
    // A right-click on a frame, or on its name, opens the frame's menu.
    // Over a frame (not its name), where in it, so the page can select what a press there would first (§8.2 of the create component spec).
    stage.addEventListener("contextmenu", (e) => { const [cx, cy] = at(e), on = this.itemAt(cx, cy), it = on || this.labelAt(cx, cy); if (!this.onMenu) return; e.preventDefault(); this.onMenu(it || null, e.clientX, e.clientY, on ? { x: (cx - this.view.x) / this.view.z - on.x, y: (cy - this.view.y) / this.view.z - on.y } : null); }); // the empty canvas has a menu too
    // A double-click on a screen: the page decides (one level in; a text selected before it, edited); on a name: Focus.
    // On a screen every second press of a run is one (a click's count 2, 4, 6…), so a fast double-double-click goes two levels,
    // as two slower ones do: the browser's dblclick comes at a count of 2 only (ux review, 2026-12-07). Chrome and WebKit both
    // count on click; pointerdown's count is 0.
    // The click that ends a resize is no press on what is under it, nor the first of a double-click there, nor its second: the presses that go
    // on from it in the same run are counted from it (C10). Esc before the release too.
    // A press on a padding's or a gap's handle that didn't move is that handle's, and selects nothing (C1). In a run of clicks begun on the
    // layer, slower than #run takes them, it is the layer's press as ever (C2, C10): the browser's count says.
    stage.addEventListener("click", (e) => {
      const tap = this.#tap; this.#tap = null;
      if (this.#sized) { this.#sized = false; this.#spent = e.detail; return; }
      if (tap && e.detail - 1 <= (e.detail > 1 ? this.#spent : 0)) { this.#spent = e.detail; if (!tap.e.altKey && !this.#again) this.onRoomPress?.(tap.item, tap.el, tap.handle); return; } // ⌥ is for the distances: it opens nothing
      if (tap) pick(tap.e, true);
      if (e.detail <= this.#spent) this.#spent = 0; // another run
      const nth = e.detail - this.#spent;
      if (e.button !== 0 || nth < 2 || nth % 2) return;
      const [cx, cy] = at(e), it = this.itemAt(cx, cy);
      if (this.arrowAt(cx, cy) || this.#handleAt(cx, cy)) return; // an arrow, or the link handle (step 4), wins over the frame under it
      if (it) return void this.onDouble?.(it, (cx - this.view.x) / this.view.z - it.x, (cy - this.view.y) / this.view.z - it.y, e.metaKey, e.shiftKey);
      if (nth !== 2 || this.labelIconAt(cx, cy)) return; // a name: one double-click, Focus once
      const named = this.labelAt(cx, cy); if (named) this.onLabelAction?.(named, "focus");
    });
    // Over the text being edited, a press places the caret (two: a word, three: all of it) and a drag selects; the frame keeps
    // the keyboard focus. Anywhere else it is a press as ever, and the page ends the editing.
    const inText = (cx, cy) => {
      const ed = this.editing, r = this.selection?.rect, it = ed && this.itemAt(cx, cy);
      if (!ed || !r || it !== ed.item || it !== this.selection.item) return null;
      const x = (cx - this.view.x) / this.view.z - it.x, y = (cy - this.view.y) / this.view.z - it.y;
      return x >= r.x - 2 && x <= r.x + r.width + 2 && y >= r.y - 2 && y <= r.y + r.height + 2 ? { item: it, x, y } : null;
    };
    // The focus stays in the frame: on a press in the text, and on a pan while a text is edited (a middle press took it to the
    // page, and the next letters were Baker's keys: qa, 2026-12-05).
    stage.addEventListener("mousedown", (e) => { if (this.#again || this.#textDrag || (this.editing && (e.button === 1 || this.#space))) e.preventDefault(); });
    stage.addEventListener("pointerdown", (e) => {
      if (this.#beside(e)) return;
      this.#sized = false; this.#tap = null; // let go outside the window, a resize has no click
      this.#again = this.pressGoesOn(e);
      if (this.#space || e.button === 1) {
        this.#showEdge(null); if (this.#showRoom(null)) this.draw(); // the hand's cursor, over an edge too
        this.#drag = { x: e.clientX - this.view.x, y: e.clientY - this.view.y };
        stage.setPointerCapture(e.pointerId); stage.classList.add("panning");
      } else if (e.button === 0) {
        const [cx, cy] = at(e), hit = !e.shiftKey && inText(cx, cy);
        if (hit) {
          const p = this.#presses, again = e.timeStamp - p.t < 500 && Math.hypot(cx - p.x, cy - p.y) < 5;
          this.#presses = { n: again ? (p.n % 3) + 1 : 1, t: e.timeStamp, x: cx, y: cy };
          e.preventDefault();
          this.#textDrag = hit.item; stage.setPointerCapture(e.pointerId);
          this.onTextPress?.(hit.item, hit.x, hit.y, ["caret", "word", "all"][this.#presses.n - 1]);
          return;
        }
        // A press on the link handle, or on an arrow's head, may become a drag that links (proto-spec.md step 4): what it is is
        // known when it moves 3 px. Nothing is selected meanwhile; a press on a head that does not move is a press on its arrow.
        // The handle is above the arrows; an arrow is what hover names (#arrowHit), and its end only when its own head is hit.
        const on = this.#handleAt(cx, cy) && this.#handleOn(), near = !on && this.#arrowHit(cx, cy), end = near?.end ? near.link : null;
        if (end || on) {
          const from = end ? { item: end.item, el: end.el, box: end.box } : { item: on.item, el: on.el, rect: on.rect, box: [on.rect.x, on.rect.y, on.rect.width, on.rect.height] };
          this.#link = { from, link: end, press: [cx, cy], at: [cx, cy], moved: false, drop: null, shift: e.shiftKey };
          stage.setPointerCapture(e.pointerId); this.draw();
          return;
        }
        // A press on an arrow selects its link's layer (⇧ adds it); the view stays where it is (proto-spec.md step 3).
        if (near) return void this.onArrow?.(near.link, e.shiftKey);
        // A press on an edge or a corner of the selected layer may resize it (B9); it never reaches a layer's drag. Not with ⌃: the menu.
        const edge = !e.ctrlKey && this.#edgeAt(cx, cy);
        if (edge) return this.#armSize(e, cx, cy, edge);
        // Then the handle of a padding or a gap, over what is in the layer there (B8); with ⌘ it is what is there, the innermost (C2).
        const room = !e.ctrlKey && !e.metaKey && this.#roomAt(cx, cy);
        this.#runTo(cx, cy, room?.handle);
        if (room) return this.#armSize(e, cx, cy, room, true);
        // A press on the empty canvas may become a drag over several screens: what it is is known when it ends.
        if (!this.itemAt(cx, cy) && !this.labelAt(cx, cy)) { this.#marq = { x0: cx, y0: cy, x1: cx, y1: cy, moved: false, add: e.shiftKey }; stage.setPointerCapture(e.pointerId); return; }
        // A press on a screen may become a layer's drag (CF1): not with ⇧ (it adds or takes out, C2), not with ⌃ (it is the
        // right-click, which opens the menu: ⌃ counts only once a drag has begun, CF2), and only once it has moved.
        if (!e.shiftKey && this.onMoveStart && this.itemAt(cx, cy)) this.#armMove(e, cx, cy);
        pick(e, true); // a click takes a layer, by the level rule (⌘: the innermost); a screen is selected by its name (owner, 2026-12-02)
      }
    });
    // Hover: the newest pointer position is asked about once per animation frame.
    let pointed = null, asking = 0;
    const askHover = () => {
      asking = 0;
      if (this.#link || this.#move?.moved || this.#size) return; // a link or a layer being dragged: nothing is pointed at (step 4; CF1 §1.5)
      // Over the link handle (step 4): what is pointed at stays, so the handle stays on it, and the tooltip says what it does.
      const handle = !!pointed && !this.#drag && !this.#space && this.#handleAt(pointed[0], pointed[1]);
      if (handle !== this.handleHover) { this.handleHover = handle; this.draw(); }
      if (handle) { if (this.arrowHover) { this.arrowHover = null; this.draw(); } const say = "Drag to a screen to link"; if (this.stage.title !== say) this.stage.title = say; return; }
      // Over an edge or a corner of the selected layer: its cursor, and nothing under it is pointed at (C1).
      const edge = pointed && !this.#drag && !this.#space ? this.#edgeAt(pointed[0], pointed[1]) : null;
      this.#showEdge(edge?.handle || null);
      // On a padding's or a gap's handle the same; with ⌥ held there is none, the distances have the layer (B8), nor with ⌘.
      this.#pointer = pointed && !this.#drag && !this.#space ? [pointed[0], pointed[1]] : null;
      this.#inRun(this.#pointer);
      const room = this.#pointer && !edge && !pointed[3] && !pointed[4] ? this.#roomAt(...this.#pointer) : null;
      if (this.#showRoom(room?.handle || null) || !!this.#roomOn() !== !!this.#rooms) this.draw();
      // An edge is the layer's own: with ⌥ held its distances go on showing there (B7).
      if (edge) {
        if (this.iconHover) { this.iconHover = null; this.draw(); }
        this.stage.title = ""; this.onHover?.(null); this.over(edge.el);
        if (this.measuring !== pointed[3]) { this.measuring = pointed[3]; this.draw(); }
        return;
      }
      if (room) {
        if (this.iconHover) { this.iconHover = null; this.draw(); }
        this.stage.title = "";
        return this.onHover?.(null);
      }
      const hit = pointed && !this.#drag && !this.#space ? this.#arrowHit(pointed[0], pointed[1]) : null, arrow = hit?.link || null;
      if (!Canvas.sameLink(arrow, this.arrowHover) && (arrow || this.arrowHover)) { this.arrowHover = arrow; this.draw(); }
      if (!pointed || this.#drag || this.#space) return this.onHover?.(null);
      // Over an arrow: it wins over the frame under it, and the stage's tooltip says where it goes.
      if (arrow) { if (this.iconHover) { this.iconHover = null; this.draw(); } const say = hit.end ? Canvas.RELINK : arrow.title; if (this.stage.title !== say) this.stage.title = say; return this.onHover?.(null); } // its head: the end can be dragged (step 4)
      const [cx, cy, deep, measuring, inner, shift] = pointed, it = this.itemAt(cx, cy), named = it ? null : this.labelAt(cx, cy);
      const icon = !it && this.labelIconAt(cx, cy);
      if ((icon?.item || null) !== (this.iconHover?.item || null) || icon?.action !== this.iconHover?.action) { this.iconHover = icon || null; this.stage.title = icon ? this.iconOff?.(icon.item, icon.action) || (icon.action === "focus" ? "Focus: this one alone, to use" : icon.action === "play" ? "Play from the start (⌥⌘↵)" : "Download a picture of it") : ""; this.draw(); } // an icon that is off: why, as its tooltip (F7)
      if (!icon) { const whole = named?.cut ? named.name : ""; if (this.stage.title !== whole) this.stage.title = whole; } // a cut name, whole
      if (this.measuring !== measuring) { this.measuring = measuring; this.draw(); }
      if (named) return this.onHover?.(named, 0, 0, false, true);
      this.onHover?.(it, it ? (cx - this.view.x) / this.view.z - it.x : 0, it ? (cy - this.view.y) / this.view.z - it.y : 0, deep, false, inner, shift);
    };
    stage.addEventListener("pointermove", (e) => {
      if (this.#textDrag) { const [cx, cy] = at(e), it = this.#textDrag; this.onTextPress?.(it, (cx - this.view.x) / this.view.z - it.x, (cy - this.view.y) / this.view.z - it.y, "extend"); return; }
      if (this.editing) { const [cx, cy] = at(e); stage.classList.toggle("typing", !!inText(cx, cy)); }
      if (this.#drag) { this.view.x = e.clientX - this.#drag.x; this.view.y = e.clientY - this.#drag.y; this.apply(); return; }
      if (this.#link) { // a link being dragged (step 4): from 3 px, the line; the hover and its tag go, the selection stays
        const d = this.#link; d.at = at(e);
        if (!d.moved && Math.hypot(d.at[0] - d.press[0], d.at[1] - d.press[1]) >= 3) {
          d.moved = true; this.handleHover = false; this.arrowHover = null; this.stage.title = ""; pointed = null; this.onHover?.(null);
          this.#edge ||= requestAnimationFrame(this.#edgePan);
        }
        if (d.moved) this.draw();
        return;
      }
      if (this.#size) {
        if (this.#beside(e)) return;
        const d = this.#size; d.at = at(e); d.shift = e.shiftKey; d.alt = e.altKey; d.ctrl = e.ctrlKey;
        if (!d.moved && Math.hypot(d.at[0] - d.press[0], d.at[1] - d.press[1]) >= THRESHOLD) { pointed = null; this.#startSize(d); }
        else if (d.moved) this.#sizeTo();
        return;
      }
      if (this.#move) {
        const d = this.#move; d.at = at(e); d.shift = e.shiftKey; d.meta = e.metaKey; d.ctrl = e.ctrlKey;
        if (!d.moved && Math.hypot(d.at[0] - d.press[0], d.at[1] - d.press[1]) >= THRESHOLD) {
          // Past the threshold: the hover and its tag go, and the page says what moves once the press's pick is done.
          d.moved = true; pointed = null; this.onHover?.(null); this.hover = null; this.draw();
          if (this.#space) { this.#space = false; stage.classList.remove("pan"); d.space = true; } // pressed since the press: the drag's
          const started = new Promise((r) => r(this.onMoveStart(d.item)));
          this.onMoveHold?.(new Promise((r) => { d.settle = r; })); // until what the release writes is written: a press or ⌘Z after it waits (CF2)
          started.then((s) => {
            if (!s) s = { refused: false, none: true, to() {}, end() {}, cancel() {} };
            d.session = s;
            if (d.done) { if (s.refused) return d.settle?.(); if (!this.#ask(d, () => s.to(this.#moveAt(d)))) return; if (d.done === "end") this.#release(d); else { this.#ask(d, () => s.cancel()); d.settle?.(); } return; }
            if (this.#move !== d) return;
            if (s.refused) { this.stage.classList.add("no-move"); return; }
            this.#moveTo();
            if (!s.none && this.#move === d) this.#edge ||= requestAnimationFrame(this.#edgePan);
          }).catch((e) => this.#fail(d, e));
        }
        if (d.moved) this.#moveTo();
        return;
      }
      if (this.#marq) {
        const m = this.#marq; [m.x1, m.y1] = at(e);
        if (!m.moved && Math.hypot(m.x1 - m.x0, m.y1 - m.y0) > 4) m.moved = true;
        this.marquee = m.moved ? m : null; this.draw();
        return;
      }
      pointed = [...at(e), true, e.altKey, e.metaKey, e.shiftKey]; // ⌥ held, distances are measured, as in Figma (owner, 2026-12-03); ⌘ held, the innermost layer (2026-12-05); ⇧, what a ⇧-press takes (N6)
      if (this.roomOpen) pointed[3] = false; // ⌥ is the fine step of a handle's field: nothing is measured
      asking ||= requestAnimationFrame(askHover);
    });
    // ⌥ pressed or let go without moving: the measuring follows at once; ⌘, the hover goes to the innermost layer and back; ⇧,
    // the hover shows what a ⇧-press would take (C1, N6).
    const meta = (e) => {
      if (!pointed || (e.key !== "Alt" && e.key !== "Meta" && e.key !== "Shift")) return;
      if (e.key === "Alt") { if (e.type === "keydown") e.preventDefault(); pointed[3] = e.type === "keydown" && !this.roomOpen; } else if (e.key === "Shift") pointed[5] = e.type === "keydown"; else pointed[4] = e.type === "keydown";
      asking ||= requestAnimationFrame(askHover);
    };
    addEventListener("keydown", meta); addEventListener("keyup", meta);
    addEventListener("blur", () => { if (pointed) pointed[4] = pointed[5] = false; if (this.measuring) { this.measuring = false; this.draw(); } });
    // ⌥ let go: the distances go at once. It may be let go where no key is told (another window, a screen's frame, over a panel), so a
    // key or a move without it says so too, and the window left (B7: never stuck on).
    const altGone = () => { if (pointed) pointed[3] = false; if (!this.measuring && !this.nudged) return; this.measuring = this.nudged = false; this.draw(); };
    addEventListener("keyup", (e) => { if (e.key === "Alt") altGone(); });
    addEventListener("keydown", (e) => { if (!e.altKey && e.key !== "Alt") altGone(); }, true);
    addEventListener("pointermove", (e) => { if (!e.altKey) altGone(); }, true);
    addEventListener("blur", altGone);
    // The selection changed or was drawn again while ⌥ is held: what is under the pointer is asked again, though it didn't move.
    this.pointAgain = (other) => { if (!pointed) return; this.#other ||= other; asking ||= requestAnimationFrame(askHover); };
    stage.addEventListener("pointerleave", () => { pointed = null; asking ||= requestAnimationFrame(askHover); });
    stage.addEventListener("pointerup", (e) => {
      if (this.#textDrag) { this.#textDrag = null; return; }
      if (this.#link) {
        const d = this.#link; this.#link = null; cancelAnimationFrame(this.#edge); this.#edge = 0;
        if (!d.moved) { this.draw(); if (d.link) this.onArrow?.(d.link, d.shift); return; } // a press on a head: its arrow's; on the handle: nothing
        d.at = at(e); d.drop = this.#dropAt(...d.at, d.from);
        // Over no frame the line fades out (140 ms, --ease-out); at once under reduced motion, and at once when the page refused
        // the drop (onLink returns false: it says why), so the line never fades over the arrow coming back (ux review of step 4,
        // item 16). Elsewhere it goes at once: the page draws the arrow the drop wrote, or says why nothing was.
        this.draw();
        if (d.drop?.panel) return; // let go over a panel: as Esc
        const wrote = this.onLink?.({ item: d.from.item, el: d.from.el, link: d.link }, d.drop ? (d.drop.own ? "own" : d.drop.item) : null);
        if (!d.drop && wrote !== false && d.g && !matchMedia("(prefers-reduced-motion: reduce)").matches) { this.#fade = { g: d.g, t0: performance.now(), raf: 0 }; this.draw(); }
        return;
      }
      if (this.#size) {
        if (this.#beside(e)) return;
        const d = this.#size; this.#endSize(d);
        if (!d.moved) return void (d.room ? (this.#tap = d) : pick(d.e, true)); // it went nowhere: the press it is without the edge, ⇧ and ⌘ as they were (C2); a room's handle's own (the click says)
        d.at = at(e);
        if (d.room) { pointed = [...d.at, true, e.altKey, e.metaKey, e.shiftKey]; asking ||= requestAnimationFrame(askHover); } // still on its handle, more often than not
        this.onMoveRelease?.();
        if (!d.session) d.done = "end";
        else if (d.session.refused) d.settle();
        else if (this.#sizeStep(d, () => d.session.to(this.#sizeHand(d)))) this.#releaseSize(d);
        return this.draw();
      }
      if (this.#move) {
        // A press under the threshold: nothing moved and nothing is written (C8). A drag: let go over a panel, off the canvas or
        // outside every screen, it is put back as Esc does (canvas-cf1-ux.md §1.4); elsewhere the page writes it.
        const d = this.#move; this.#endMove(d);
        if (d.moved) {
          d.at = at(e);
          const [cx, cy] = d.at, off = cx < 0 || cy < 0 || cx > this.size.w || cy > this.size.h || this.covered(cx, cy) || !this.itemAt(cx, cy);
          if (!off) this.onMoveRelease?.();
          if (!d.session) d.done = off ? "cancel" : "end";
          else if (d.session.refused) d.settle?.();
          else if (this.#ask(d, () => d.session.to(this.#moveAt(d)))) { if (off) { this.#ask(d, () => d.session.cancel()); d.settle?.(); } else this.#release(d); }
          this.draw();
        }
      }
      const m = this.#marq;
      if (m) {
        this.#marq = null; this.marquee = null;
        if (m.moved) {
          // The screens the rectangle touches, in the canvas's own units.
          const z = this.view.z, x0 = (Math.min(m.x0, m.x1) - this.view.x) / z, x1 = (Math.max(m.x0, m.x1) - this.view.x) / z, y0 = (Math.min(m.y0, m.y1) - this.view.y) / z, y1 = (Math.max(m.y0, m.y1) - this.view.y) / z;
          this.onMarquee?.(this.items.filter((it) => it.x < x1 && it.x + it.w > x0 && it.y < y1 && it.y + it.h > y0), m.add);
        } else this.onPick?.(null, 0, 0, false, false, m.add);
        this.draw();
      }
      if (this.#drag && this.editing) this.editing.item.frame.iframe.focus(); // a pan ended: the typing goes on in the text
      const panned = !!this.#drag; this.#drag = null; stage.classList.remove("panning");
      if (panned) { if (pointed) [pointed[0], pointed[1]] = at(e); this.pointAgain(false); } // an edge under it has its cursor back
    });
    // While a link is pressed or dragged, the keyboard is the drag's (C5; step 4: the selection does not change): Esc ends it with
    // nothing written; every other key does nothing, before any listener of the page sees it (Tab, Enter, Delete, letters, ⌘Z…).
    // The one guard for all of them, so no key needs a list of its own. Letting go of a key (keyup) is not taken.
    addEventListener("keydown", (e) => { if (!this.#link) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.key === "Escape") this.#cancelLink(); }, true);
    stage.addEventListener("pointercancel", () => this.#cancelLink());
    // A layer's drag takes the keyboard the same way once it has moved (canvas-cf1-ux.md §1.4): Esc puts it back with nothing
    // written and the selection kept, and does not also step out of the selection (C4, C5); ⇧ keeps it to one axis while held;
    // Space keeps it in its parent, ⌘ takes the innermost layer, ⌃ places it absolutely (CF2), each at once, the pointer still.
    const held = (e) => (e.code === "Space" ? "space" : { Shift: "shift", Meta: "meta", Control: "ctrl" }[e.key]);
    addEventListener("keydown", (e) => {
      const d = this.#move;
      if (!d?.moved || e.isTrusted === false) return; // not a key the page makes again: that was pressed before this drag (app.js, afterDrop)
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === "Escape") this.#cancelMove();
      else if (held(e) && !d[held(e)]) { d[held(e)] = true; this.#moveTo(); }
    }, true);
    addEventListener("keyup", (e) => { const d = this.#move, k = held(e); if (d?.moved && k && d[k]) { d[k] = false; this.#moveTo(); } }, true);
    stage.addEventListener("pointercancel", () => this.#cancelMove());
    addEventListener("blur", () => this.#cancelMove());
    // A resize takes the keyboard the same way (B9): Esc puts it back, ⇧, ⌥ and ⌃ count at once, the pointer still.
    const sizeKey = (e) => (e.code === "Space" ? "space" : { Shift: "shift", Alt: "alt", Control: "ctrl" }[e.key]);
    addEventListener("keydown", (e) => {
      const d = this.#size, k = sizeKey(e);
      if (!d?.moved || e.isTrusted === false) return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.key === "Escape") this.#cancelSize();
      else if (k && !d[k]) { d[k] = true; this.#sizeTo(); }
    }, true);
    addEventListener("keyup", (e) => { const d = this.#size, k = sizeKey(e); if (d?.moved && k && d[k]) { d[k] = false; this.#sizeTo(); } }, true);
    stage.addEventListener("pointercancel", (e) => { if (!this.#beside(e)) this.#cancelSize(); });
    addEventListener("blur", () => this.#cancelSize());
    // The canvas's own keys (Space, ⇧1, ⇧2, ⌘0) are taken only where the editor's canvas would take them (C5; Shell's finding,
    // 2026-12-13), by the test app.js's keys use: the editor shown, no dialog or focus mode open, no menu open, and the keyboard
    // on no field, text, menu or control. A button, a link, a tab or a menu item keeps Space (and the rest) for itself (F1, F7).
    // While a text is edited only ⌘0 is taken: the frame passes it on to the page (frames.js), as it does ⌘= and ⌘−.
    // Letting go of Space (keyup) still ends a pan wherever the keyboard is.
    addEventListener("keydown", (e) => {
      if (!canvasKey(e) || (this.editing && e.code !== "Digit0")) return;
      if (e.code === "Space" && this.#spaceSpent && e.repeat) e.preventDefault(); // still held from a layer's drag: nothing until it is pressed again
      else if (e.code === "Space" && !this.#space) { this.#space = true; stage.classList.add("pan"); this.#showEdge(null); if (this.#showRoom(null)) this.draw(); e.preventDefault(); }
      else if (e.shiftKey && e.code === "Digit1") this.fit();
      else if (e.shiftKey && e.code === "Digit2" && this.selection) this.zoomToSelection();
      else if ((e.metaKey || e.ctrlKey) && e.code === "Digit0") { e.preventDefault(); { const v = this.visible(); this.zoomAt(v.cx, v.cy, 1); } }
    });
    addEventListener("keyup", (e) => { if (e.code === "Space") { const held = this.#space; this.#space = this.#spaceSpent = false; stage.classList.remove("pan"); if (held) this.pointAgain(false); } }); // an edge under it has its cursor back
  }

  /** Scripted pan / zoom for app/measure.mjs. Resolves with rAF frame-time stats in ms. */
  bench(kind, ms = 3000) {
    return new Promise((resolve) => {
      const d = [], { w: vw, h: vh } = this.size;
      if (kind === "pan") { this.view = { x: 0, y: 0, z: 0.5 }; this.apply(); } else this.fit();
      const z0 = this.view.z, panX = this.bounds.w * 0.5 - vw, panY = this.bounds.h * 0.5 - vh;
      setTimeout(() => requestAnimationFrame((t0) => {
        let last = t0;
        const liveAtStart = this.live;
        const tick = (t) => {
          d.push(t - last); last = t;
          const p = Math.min(1, (t - t0) / ms);
          if (kind === "pan") { this.view.x = -panX * p; this.view.y = -panY * p; this.apply(); }
          else this.zoomAt(vw / 2, vh / 2, z0 * Math.pow(1.5 / z0, p));
          if (p < 1) return requestAnimationFrame(tick);
          const s = d.slice().sort((a, b) => a - b), avg = d.reduce((a, b) => a + b) / d.length, r = (n) => Math.round(n * 10) / 10;
          resolve({ kind, swap: this.swap, liveAtStart, frames: d.length, fps: r(1000 / avg), avg: r(avg), p95: r(s[Math.floor(s.length * 0.95)]), max: r(s[s.length - 1]), over20ms: d.filter((v) => v > 20).length });
        };
        requestAnimationFrame(tick);
      }), IDLE_MS + 300);
    });
  }
}

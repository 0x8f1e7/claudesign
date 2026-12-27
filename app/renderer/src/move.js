// Moving a layer on the canvas. A layer in flow moves only by reorder among its siblings, and reorder writes no position
// CSS. A layer set to Absolute position (absolute or fixed) moves freely: a drag or an arrow writes its anchored side in whole px.
//
// This module is plain data only, no document and no frame, so Node can check it (app/check-cf1-node.mjs). The page measures
// (computed styles and boxes from the frame, read only: C8) and writes (edit, one undo step: V8); the rules are here.
// Nothing here knows a design system (D1): a parent's layout is read from its computed style, never from a class.

/** Pointer travel on screen, in CSS px at any zoom, before a press becomes a drag (the link drag's, canvas.js). */
export const THRESHOLD = 3;
/** A run of nudges on one layer is one undo step while each press comes within this of the one before (CF1-c). */
export const RUN_MS = 1000;
/** What the page reads of a parent to know its layout and its content box. */
export const PARENT_PROPS = ["display", "flex-direction", "flex-wrap", "grid-template-columns", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "border-top-width", "border-right-width", "border-bottom-width", "border-left-width"];

// The words, written for the designer (W1), with curly quotes (W4).
export const WORDS = {
  first: (name) => `${name} is already first.`,
  last: (name) => `${name} is already last.`,
  cross: (name, keys) => `${name} moves with ${keys} in this layout.`,
  several: "Select one layer to move it.",
  screen: "Select a layer in the screen to move it.",
  // A drag on a whole screen, said once per open of the file (canvas-next-specs.md §3, B8): Baker lays screens out itself.
  screenDrag: "Screens keep their place on the canvas. Drag a layer inside to move it.",
  root: "The screen’s root can’t be moved.",
  // A held screen selected whole (D8): beside the held words, here rather than in save-gate.mjs, which check-canvas-small-node
  // holds to main's text.
  held: "Layers can’t be moved on this screen. Take the code out to work on it.",
  // A layer inside an instance (C24): INSTANCE_SHAPE's words (app.js), with the way out, for the drag and the arrows alike.
  instance: (name) => `${name} is an instance, so its layers come from ${name}. Change them on ${name}, or Detach it.`,
  token: (axis, name) => `${axis} is the token ${name}. Detach it to move the layer.`,
  unit: (axis, value) => `${axis} was ${value}; it’s now in px.`,
  // A drop that can't be (CF2), said at release, never while passing over it.
  body: (name) => `Drop ${name} inside a layer of this screen.`,
  nest: (name, target) => `${name} can’t go inside ${target}: a web page doesn’t allow it there.`,
  parents: "Select layers in one parent to drag them together.",
  placed: "Select layers placed the same way to drag them together.",
  // A layer that stayed in place while the screen scrolled, dropped into another parent, in its flow or not (ux rulings 2 and 8, 2026-12-24). n: the fixed ones only.
  fixed: (name, n = 1) => (n > 1 ? `${n} layers no longer stay in place when the screen scrolls.` : `${name} no longer stays in place when the screen scrolls.`),
  unsaved: (name) => `${name} can’t go there: Claudesign couldn’t save this screen afterwards.`, // refused by the round check for a reason that isn't nesting
  broke: "The move didn’t finish, so nothing was changed. Try again.",
  brokeAfter: "The move may not be complete. ⌘Z takes it back.",
};

const ARROW_KEYS = { ArrowUp: ["y", -1], ArrowDown: ["y", 1], ArrowLeft: ["x", -1], ArrowRight: ["x", 1] };

/** How many columns a computed grid-template-columns names: its tracks, line names ([a]) left out; none is one. */
export function gridColumns(value) {
  const v = String(value || "").replace(/\[[^\]]*\]/g, " ").trim();
  if (!v || v === "none") return 1;
  let depth = 0, n = 0, inTrack = false;
  for (const c of v) {
    if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    if (/\s/.test(c) && !depth) { inTrack = false; continue; }
    if (!inTrack) { n++; inTrack = true; }
  }
  return Math.max(1, n);
}

/** A parent's layout for its child, from computed styles: { axis, line, keys, reversed }.
 *  axis: "y" when the parent stacks its children (flex column, block, a grid of one column), "x" when it lays them in a row
 *  (flex row, wrapping flex, a grid of more columns, inline children of a block).
 *  line: how the insertion line is drawn: "across" the parent's content box (a horizontal line), "tall" (a vertical line the
 *  content box's height, a flex row that does not wrap), or "beside" (a vertical line the height of the sibling it is beside).
 *  reversed: a flex row-reverse or column-reverse, where the markup's first child is seen last. The arrows, the slot and the
 *  line follow what is seen (ux review of CF1). */
export function layoutOf(parent = {}, child = {}) {
  const d = String(parent.display || "").trim(), dir = String(parent["flex-direction"] || "row"), wrap = /wrap/.test(String(parent["flex-wrap"] || "")) && !/nowrap/.test(String(parent["flex-wrap"] || ""));
  const y = { axis: "y", line: "across", keys: "↑ and ↓" }, x = (line) => ({ axis: "x", line, keys: "← and →" });
  if (/flex/.test(d)) return { ...(dir.startsWith("column") ? y : wrap ? x("beside") : x("tall")), reversed: /-reverse$/.test(dir) };
  if (/grid/.test(d)) return gridColumns(parent["grid-template-columns"]) > 1 ? x("beside") : y;
  return /^inline/.test(String(child.display || "").trim()) ? x("beside") : y;
}

/** What an arrow does in a layout, in the markup: -1 one place earlier, 1 one place later, 0 the cross axis (nothing). ← and ↑
 *  move towards where the row or column is seen to start, so in a reversed layout they move later in the markup. ⇧ changes
 *  nothing. */
export function arrowDir(layout, key) {
  const a = ARROW_KEYS[key];
  return !a || !layout || a[0] !== layout.axis ? 0 : layout.reversed ? -a[1] : a[1];
}
/** Whether an arrow moves towards the seen start (its words are “already first”) or the end (“already last”). */
export const towardsStart = (key) => key === "ArrowUp" || key === "ArrowLeft";

/** Whether a slot is the layer's own (just before or after itself): a release there writes nothing (V11). self: its place, or for
 *  several dragged together theirs, in order: their own slot only when nothing stands between them. */
export const ownSlot = (index, self) => {
  const at = Array.isArray(self) ? self : [self];
  return at.length > 0 && at.every((n, i) => n === at[0] + i) && index >= at[0] && index <= at.at(-1) + 1;
};

const overlapY = (a, b) => Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 0;
const distance = (r, p) => Math.hypot(Math.max(r.x - p.x, 0, p.x - (r.x + r.width)), Math.max(r.y - p.y, 0, p.y - (r.y + r.height)));

/** Where a drop at point p goes among the siblings: { index, line }. rects: the siblings in flow, in the markup's order, the
 *  layer itself among them at `self`; box: the parent's content box. All in frame px. index is the place in that list the layer
 *  goes before (rects.length: after the last). line: { x1, y1, x2, y2 }, or null at the layer's own slot (it is hidden there).
 *  One line: the slot nearest the pointer along the main axis, past a sibling's midpoint is after it. A wrap, a grid or inline
 *  children: the sibling under or nearest the pointer, its leading half before it, its trailing half after. */
export function slotAt(layout, rects, self, p, box) {
  const n = rects.length;
  if (!n) return { index: 0, line: null };
  let index;
  if (layout.line === "beside") {
    let k = 0, near = Infinity;
    rects.forEach((r, i) => { const d = distance(r, p); if (d < near) { near = d; k = i; } });
    index = (p.x < rects[k].x + rects[k].width / 2) !== !!layout.reversed ? k : k + 1;
  } else {
    const at = layout.axis === "y" ? (r) => r.y + r.height / 2 : (r) => r.x + r.width / 2, v = layout.axis === "y" ? p.y : p.x;
    index = rects.filter((r) => (layout.reversed ? at(r) > v : at(r) < v)).length;
  }
  return { index, line: ownSlot(index, self) ? null : lineAt(layout, rects, index, box) };
}

/** The insertion line for a slot: centred in the gap between the two siblings it falls between; before the first, on its
 *  leading edge; after the last, on its trailing edge. Leading and trailing as seen: in a reversed layout the markup's next
 *  sibling is the one seen before the slot. */
export function lineAt(layout, rects, index, box) {
  const [prev, next] = layout.reversed ? [rects[index], rects[index - 1]] : [rects[index - 1], rects[index]];
  if (layout.line === "across") {
    const y = prev && next ? (prev.y + prev.height + next.y) / 2 : next ? next.y : prev.y + prev.height;
    return { x1: box.x, y1: y, x2: box.x + box.width, y2: y };
  }
  if (layout.line === "tall") {
    const x = prev && next ? (prev.x + prev.width + next.x) / 2 : next ? next.x : prev.x + prev.width;
    return { x1: x, y1: box.y, x2: x, y2: box.y + box.height };
  }
  // Beside a sibling: the one after the slot when there is one, else the last; centred with its neighbour on the same row.
  const by = next || prev;
  let x;
  if (next) x = prev && overlapY(prev, next) ? (prev.x + prev.width + next.x) / 2 : next.x;
  else x = prev.x + prev.width;
  return { x1: x, y1: by.y, x2: x, y2: by.y + by.height };
}

/** Whether a nudge continues the run before it (one undo step): the same arrow (⇧ or not), the same layer, within RUN_MS of
 *  the press before, and nothing written since (the history where the run left it). run: { key, el, t, done } or null;
 *  press: { key, el, t, done }. */
export function sameRun(run, press) {
  return !!run && run.key === press.key && run.el === press.el && press.t - run.t <= RUN_MS && press.t >= run.t && run.done === press.done;
}

/** How far a layer goes when it changes places with its neighbour in a column or a row: the two keep the room they had together, so it goes
 *  to the neighbour's far edge (r and other: their boxes; start: towards the start as seen). Not sure: auto margins may share it out anew.
 *  Null where it may land on another line (a wrap, a grid, words) or a box isn't known. */
export function swapWay(layout, r, other, start) {
  if (!r || !other || layout.line === "beside") return null;
  const [a, size] = layout.axis === "y" ? ["y", "height"] : ["x", "width"];
  return { x: 0, y: 0, [a]: start ? other[a] - r[a] : other[a] + other[size] - r[a] - r[size], sure: false };
}

const px = (n) => `${n}px`;
const r2 = (n) => Math.round(n * 100) / 100;
const centre = (n) => `calc(50% ${n < 0 ? "-" : "+"} ${Math.abs(n)}px)`;

/** The Position section's own placement (app.js, placeH / placeV): where a layer is, x from its parent's left, kept under its
 *  constraint how ("start", "end", "both", "center"); now is the constraint in force. pw and w: the parent's and its own width. */
export function sideH(nx, how, now, pw, w) {
  const keep = now === "start" || now === "center" ? "" : "auto";
  if (how === "end") return { right: px(r2(pw - nx - w)), left: "auto" };
  if (how === "both") return { left: px(r2(nx)), right: px(r2(pw - nx - w)), width: "auto" };
  if (how === "center") return { left: centre(r2(Math.abs(nx - pw / 2)) * Math.sign(nx - pw / 2)), right: keep };
  return { left: px(r2(nx)), right: keep };
}
export function sideV(ny, how, now, ph, h) {
  const keep = now === "start" || now === "center" ? "" : "auto";
  if (how === "end") return { bottom: px(r2(ph - ny - h)), top: "auto" };
  if (how === "both") return { top: px(r2(ny)), bottom: px(r2(ph - ny - h)), height: "auto" };
  if (how === "center") return { top: centre(r2(Math.abs(ny - ph / 2)) * Math.sign(ny - ph / 2)), bottom: keep };
  return { top: px(r2(ny)), bottom: keep };
}

/** A drag or a nudge of d px along one axis, from where the layer's anchored sides were (base: { start, end, center } in px),
 *  in whole px, its constraint kept: what release or the key writes. The same declarations sideH and sideV write for that
 *  constraint, but for the size: held by both sides, both go by the same d and no size is written. One of its own (px, %, a token's, a
 *  class's) stays as it is, an auto one comes out as wide as it was, so the far side keeps a fraction the near one lost (2026-12-26: 100px wide between left and right became auto, 380 wide).
 *  sides: ["left", "right", "width"] or ["top", "bottom", "height"]. */
export function shift(base, d, how, sides) {
  const [a, b] = sides;
  if (how === "end") return { [b]: px(Math.round(base.end - d)), [a]: "auto" };
  if (how === "both") return { [a]: px(Math.round(base.start + d)), [b]: px(r2(base.end + base.start - Math.round(base.start + d))) }; // no size: a move writes none
  if (how === "center") return { [a]: centre(Math.round(base.center + d)), [b]: "" };
  return { [a]: px(Math.round(base.start + d)), [b]: "" };
}
export const H_SIDES = ["left", "right", "width"], V_SIDES = ["top", "bottom", "height"];

const TOKEN_IN = /var\(\s*(--[\w-]+)/;
const PX = /^(-?\d*\.?\d+)px$/i;
const CALC = /^calc\(\s*50%\s*([+-])\s*(\d*\.?\d+)px\s*\)$/i;

/** What a free move starts from, or why it can't: { why } or { h, v, units }.
 *  look: the frame's inspect answer (x, y, w, h, pw, ph, cH, cV); inline: the layer's own declarations ({ left: "12px", … });
 *  tokens: the token in force on a side ({ left: "--space-4" }), from the CSS (V3), or none.
 *  h and v: { how, base }: the anchored constraint (a centred left or top is Center, as the panel reads it) and where its sides
 *  are, from the layer's own px when it has them, else from where it is drawn (auto and another unit are drawn px).
 *  units: [[axis, value]] the sides in another unit (%, em, rem, vw…), rewritten in px (said once per layer, F6).
 *  why: a side in force is a token: the layer does not move (V4: Detach is the only way to a raw value). */
export function freePlan({ look, inline = {}, tokens = {} }) {
  const own = (side) => String(inline[side] || "").trim();
  const tokenOf = (side) => (TOKEN_IN.exec(own(side)) || [])[1] || tokens[side] || null;
  const axis = (H) => {
    const [a, b] = H ? ["left", "right"] : ["top", "bottom"], at = H ? look.x : look.y, size = H ? look.w : look.h, room = H ? look.pw : look.ph;
    const how = CALC.test(own(a)) ? "center" : (H ? look.cH : look.cV) || "start";
    const sides = how === "end" ? [b] : how === "both" ? [a, b] : [a];
    const name = H ? "X" : "Y";
    for (const s of sides) { const t = tokenOf(s); if (t) return { why: WORDS.token(name, t.replace(/^--/, "")) }; }
    const units = sides.map(own).filter((v) => v && v !== "auto" && !PX.test(v) && !(how === "center" && CALC.test(v))).map((v) => [name, v]);
    const pxOf = (s) => { const m = PX.exec(own(s)); return m ? Number(m[1]) : null; };
    const c = CALC.exec(own(a));
    const base = { start: pxOf(a) ?? at, end: pxOf(b) ?? room - at - size, center: c ? (c[1] === "-" ? -1 : 1) * Number(c[2]) : at - room / 2 };
    return { how, base, units };
  };
  const h = axis(true);
  if (h.why) return { why: h.why };
  const v = axis(false);
  if (v.why) return { why: v.why };
  return { h: { how: h.how, base: h.base }, v: { how: v.how, base: v.base }, units: [...h.units, ...v.units] };
}

/** What turning on Absolute writes to keep the layer's box (C13, L1): { width?, height? }, the CSS's own sizes (the drawn size less
 *  what padding and border add to a content-box layer). w, h, absW, absH: the box now and as Absolute, measured by the frame once, when
 *  the toggle is pressed (frames.js "absbox", put back as it was; never on inspect, C8). An axis is written only when that box would move by more
 *  than 0.5 px: a width a flex row shrank, a %, a min or max against the new containing block, a fill on either axis. A layer's own
 *  width is always written (CF1, as built). Not measured (an older probe): 6035947's rule, the width of a layer's own or of an
 *  instance that fills its parent, and no height. On an instance's own element a width or height is a size override (C24).
 *  An axis that hugs its content (sizeW, sizeH "hug") keeps hugging, as Figma does: nothing is written
 *  when its box keeps as Absolute; width "max-content" when only that keeps it (mcW, mcH: the box with it, measured in the same
 *  trial: a layer near its parent's edge would wrap); its drawn px only when neither keeps it (it wrapped in flow). */
export const holdsBox = ({ instance = false, sizeW, sizeH, w = 0, h = 0, bx = 0, by = 0, absW = null, absH = null, mcW = null, mcH = null } = {}) => {
  const measured = Number.isFinite(absW) && Number.isFinite(absH), moves = (a, b) => Math.abs(a - b) > 0.5, out = {};
  const content = measured && sizeW === "hug" && moves(absW, w) && Number.isFinite(mcW) && Number.isFinite(mcH) && !moves(mcW, w);
  if (content) out.width = "max-content";
  else if (measured && sizeW === "hug" ? moves(absW, w) : !instance || (measured ? moves(absW, w) : sizeW === "fill")) out.width = Math.max(0, w - bx);
  if (measured && moves(content ? mcH : absH, h)) out.height = Math.max(0, h - by); // a hugging height that moves can't hug: px, as before
  return out;
};

/** The declarations a free move of (dx, dy) whole px writes, from a plan. */
export const freeMove = (plan, dx, dy) => ({ ...shift(plan.h.base, dx, plan.h.how, H_SIDES), ...shift(plan.v.base, dy, plan.v.how, V_SIDES) });
/** How far those declarations take the layer from where the plan found it: [x, y] in px. They are whole px, so a layer at a fraction of one
 *  goes that much more or less, on an axis it isn't moved along too. */
export const freeWay = (plan, dx, dy) => [[plan.h, dx], [plan.v, dy]].map(([{ how, base }, d]) => (how === "end" ? base.end - Math.round(base.end - d) : how === "center" ? Math.round(base.center + d) - base.center : Math.round(base.start + d) - base.start));
/** Whether a layer is as wide that far along (way: px in from where the frame measured it, on x) as it was. One as wide as its content has only the
 *  room between the side it is held by and its parent's far edge: with less, CSS makes it narrower and so taller. In doubt, no: within a px of
 *  that edge (pw is whole px), squeezed already, or placed in another box than its parent. A height has no such rule.
 *  look: the frame's inspect answer; how: freePlan's, on x; margins: [left, right] in px. */
export function keepsWidth(look, how, margins, way) {
  if (!way || how === "both" || look.sizeW !== "hug") return true;
  if (look.position !== "absolute" || look.parentPosition === "static") return false;
  const room = (d) => (how === "end" ? look.x + d - margins[0] : look.pw - look.x - d - look.w - margins[1]);
  return Math.min(room(0), room(way)) >= 1;
}

/** Why the selection can't move, as the designer reads it; "" when it can; null when nothing is said (a drag on a whole screen,
 *  or nothing selected). o: { selected, several, layer, held, drawn, instance, root, key }. drawn: the system's script's words
 *  (C15); held: the held words (D8); instance: the instance's name; key: an arrow, not a drag. */
export function whyNot(o) {
  if (!o.selected) return null;
  if (o.several) return WORDS.several;
  if (!o.layer) return o.held ? o.heldWords : o.key ? WORDS.screen : null;
  if (o.drawn) return o.drawnWords;
  if (o.instance) return WORDS.instance(o.instance);
  if (o.root) return WORDS.root;
  return "";
}

// ── A layer dragged out of its parent ─────────────
// The layer that takes a drop is the innermost one under the pointer that can hold layers, by element, role and computed style,
// never by a class (D1). What follows are the rules; app.js asks the frame and writes.

/** What the drag reads of a layer that may take the drop. */
export const TARGET_PROPS = [...PARENT_PROPS, "position"];
/** The edge band and the smallest layer entered, in screen px at any zoom, along the main axis of the layer's own parent: nearer an
 *  edge, or in a smaller layer, the drop goes beside it. ⌘ passes both. The dragged layer's own parent has neither: it is left only past
 *  its edges, so a layer reaches its first and its last place (the coordinator, 2026-12-24). */
export const BAND = 8, FLOOR = 24;
/** How long a release waits for the frame's answer to its own point; after that nothing is written, and it is said. */
export const DROP_WAIT = 2000;

/** Whether point p is aimed inside box r along an axis, at zoom z. */
export function aimsInside(axis, r, p, z) {
  const [a, size, v] = axis === "y" ? [r.y, r.height, p.y] : [r.x, r.width, p.x];
  return size * z >= FLOOR && (v - a) * z > BAND && (a + size - v) * z > BAND;
}
/** Whether p is in box r, its edges included. */
export const inBox = (r, p) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
/** For a drop in a screen's blank, the point that gives the nearest end of its top layer's flow: the corner of its box r at its nearer end;
 *  in a wrap, a grid or words, which run over several rows, the pointer itself (slotAt takes the layer nearest it). */
export const nearEnd = (layout, r, p) => (layout.line === "beside" ? p : (layout.axis === "y" ? p.y < r.y + r.height / 2 : p.x < r.x + r.width / 2) ? { x: r.x, y: r.y } : { x: r.x + r.width, y: r.y + r.height });
/** Of several with a box (r), the one nearest p; null for none. */
export const nearest = (list, p) => list.reduce((best, g) => (!best || distance(g.r, p) < distance(best.r, p) ? g : best), null);
/** The box around several, those that aren't drawn left out; null when none is. */
export function unionOf(rects) {
  const all = rects.filter((r) => r && (r.width || r.height));
  if (!all.length) return null;
  const x = Math.min(...all.map((r) => r.x)), y = Math.min(...all.map((r) => r.y));
  return { x, y, width: Math.max(...all.map((r) => r.x + r.width)) - x, height: Math.max(...all.map((r) => r.y + r.height)) - y };
}
/** A parent's content box: its border box less its borders and padding. */
export function contentBox(ps, box) {
  const n = (p) => parseFloat(ps[p]) || 0, l = n("border-left-width") + n("padding-left"), t = n("border-top-width") + n("padding-top");
  return { x: box.x + l, y: box.y + t, width: Math.max(0, box.width - l - n("border-right-width") - n("padding-right")), height: Math.max(0, box.height - t - n("border-bottom-width") - n("padding-bottom")) };
}
/** The insertion line in a parent with nothing in its flow: along its content box's top. */
export const emptyLine = (inner) => ({ x1: inner.x, y1: inner.y, x2: inner.x + inner.width, y2: inner.y });

const CONTROL_ROLES = /^(button|link|tab|menuitem|option|checkbox|radio|switch)$/;
/** A control by its element or its role. One that holds no layers of its own isn't entered without ⌘. */
export const isControl = ({ tag, href = false, role = "" }) => /^(button|label|summary)$/.test(tag) || (tag === "a" && href) || CONTROL_ROLES.test(String(role).trim().toLowerCase());

/** Whether a layer places what it holds absolutely: positioned, neither flex nor grid, and either its shown children are all
 *  placed absolutely or it holds nothing at all. kids: its shown children, { position }; loose: a word or a picture in it that is
 *  no child layer placed absolutely. A drawn frame is one; a positioned badge with a label is not. */
export const isFree = ({ position, display, kids = [], loose = false }) =>
  /^(relative|absolute|fixed|sticky)$/.test(position || "") && !/flex|grid|contents/.test(display || "") && !loose && kids.every((k) => /^(absolute|fixed)$/.test(k.position));

/** What a web page doesn't allow though its parser keeps it: a button or a link inside a button, a block inside a heading. What the
 *  parser tears apart (a block inside a p, a link inside a link, a button inside a button) is found by reading the page back
 *  (app.js, dropFault). inside: the tags dragged; around: those of the layer that takes them and what holds it. */
const BLOCK = /^(address|article|aside|blockquote|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|ul)$/;
export const badNest = (inside, around) => (around.includes("button") && inside.some((t) => t === "a" || t === "button")) || (around.some((t) => /^h[1-6]$/.test(t)) && inside.some((t) => BLOCK.test(t)));
/** What reading markup again tears apart: for each element of a copy of a document, whether it has another parent then, is gone, or is
 *  there twice. A set of “element in parent”, by their numbers (their place among all; numbers, for a copy where one was moved). parse:
 *  text → document. The copy is written on (its numbers): never the screen's own document. */
export function tornIn(doc, all, parse) {
  const N = "data-bk-n", mark = (el) => el?.getAttribute?.(N) ?? "", torn = new Set(), back = new Map();
  all.forEach((el, i) => el.setAttribute(N, String(i)));
  for (const el of parse(`<!doctype html>\n${doc.documentElement.outerHTML}`).querySelectorAll(`[${N}]`)) back.set(mark(el), back.has(mark(el)) ? null : mark(el.parentElement));
  for (const el of all) if (back.get(mark(el)) !== mark(el.parentElement)) torn.add(`${mark(el)} in ${mark(el.parentElement)}`);
  return torn;
}

/** Where a point of the frame is inside a layer that is the containing block: from its padding box, what it is scrolled by
 *  included, its own scale taken out. room: { x, y, w, h (as drawn), left, top (its borders), pw, ph (its padding box), sx, sy
 *  (scrolled by), ow, oh (its size as laid out) }. */
export function inRoom(room, p) {
  const kx = room.ow ? room.w / room.ow : 1, ky = room.oh ? room.h / room.oh : 1;
  return { x: (p.x - room.x) / (kx || 1) - room.left + room.sx, y: (p.y - room.y) / (ky || 1) - room.top + room.sy };
}
/** The sides a layer dropped at `at` gets in its new parent, in whole px, the constraints it had kept. Held by both sides there, its size is
 *  what they leave (auto), as drawn: this is no move, and a size of its own could come to another one in that parent (a %, a class's). */
export function landAt(at, size, room, how = {}) {
  const held = (h, s) => (h === "both" ? { [s[2]]: "auto" } : {});
  const base = (a, s, r) => ({ start: a, end: r - a - s, center: a - r / 2 });
  return { ...shift(base(at.x, size.w, room.pw), 0, how.h || "start", H_SIDES), ...held(how.h, H_SIDES), ...shift(base(at.y, size.h, room.ph), 0, how.v || "start", V_SIDES), ...held(how.v, V_SIDES) };
}
/** The size a layer dropped into another parent, placed absolutely, needs written to stay as it is drawn: { width?, height? }.
 *  abs: it was placed absolutely already. look: the frame's inspect answer; trial: its "absbox" answer (a layer in flow), or null;
 *  own: its own declared width and height; at: where it lands; how: its constraints. What hugs keeps hugging (C13): nothing, or
 *  max-content where the room beside it is less than it needs; its px only when it was already squeezed. A % is written in px. */
export function dropSize({ abs, instance = false, look, trial = null, own = {}, at, room, how = {} }) {
  const { w, h, bx = 0, by = 0 } = look, h0 = how.h || "start", v0 = how.v || "start", px0 = (n) => px(r2(Math.max(0, n)));
  const roomFor = (x, all) => (h0 === "end" ? x + w : all - x), short = roomFor(at.x, room.pw) < w - 0.5, out = {};
  const keep = abs ? {} : holdsBox({ instance, sizeW: look.sizeW, sizeH: look.sizeH, w: trial ? trial.w : w, h: trial ? trial.h : h, bx, by, absW: trial?.absW, absH: trial?.absH, mcW: trial?.mcW, mcH: trial?.mcH });
  const squeezed = abs ? roomFor(look.x, look.pw) <= w + 0.5 : Number.isFinite(trial?.mcW) && Math.abs(trial.mcW - w) > 0.5;
  if (keep.width != null) out.width = typeof keep.width === "string" ? keep.width : px0(keep.width);
  else if (h0 !== "both" && look.sizeW === "hug" && (short || (abs && squeezed))) out.width = squeezed ? px0(w - bx) : "max-content";
  if (keep.height != null) out.height = px0(keep.height);
  if (!out.width && h0 !== "both" && /%/.test(own.width || "")) out.width = px0(w - bx);
  if (!out.height && v0 !== "both" && /%/.test(own.height || "")) out.height = px0(h - by);
  return out;
}
/** What says a layer's size in its own px: computed values, so no scale or turn around it is in them, and they aren't rounded. */
export const SIZE_PROPS = ["width", "height", "min-width", "min-height", "box-sizing", ...["left", "right", "top", "bottom"].flatMap((s) => [`padding-${s}`, `border-${s}-width`])];
/** That size from those values: { w, h, minW, minH }, its edges in; null for one with none in px (an inline layer, auto, a %). ex, ey: what
 *  a width or a height written on it leaves out (its padding and borders, none with border-box). Null when the frame didn't answer. */
export function ownSize(v) {
  if (!v) return null;
  const n = (p) => parseFloat(v[p]) || 0, edges = (a, b) => (v["box-sizing"] === "border-box" ? 0 : n(`padding-${a}`) + n(`padding-${b}`) + n(`border-${a}-width`) + n(`border-${b}-width`)), ex = edges("left", "right"), ey = edges("top", "bottom");
  const all = (p, e) => (/^[\d.]+px$/.test(v[p] || "") ? parseFloat(v[p]) + e : null);
  return { w: all("width", ex), h: all("height", ey), minW: all("min-width", ex), minH: all("min-height", ey), ex, ey };
}
const AXES = [["width", "w", "ex", "minW", "sizeW", "h"], ["height", "h", "ey", "minH", "sizeH", "v"]], SAME = 0.5;
/** The px a drop writes, in the layer's own px: the frame's boxes, which they were worked out from, are as drawn, a scale around them in.
 *  None where the layer has it written (own). */
export const inOwnPx = (css, was, own = {}) => Object.fromEntries(Object.entries(css).flatMap(([p, v]) => {
  const a = AXES.find((x) => x[0] === p), at = a && was?.[a[1]] != null && /^[\d.]+px$/.test(v) ? was[a[1]] - was[a[2]] : null;
  return at === null ? [[p, v]] : /^[\d.]+px$/.test(own[p] || "") && Math.abs(parseFloat(own[p]) - at) <= SAME ? [] : [[p, px(r2(Math.max(0, at)))]];
}));
/** Whether a layer's size may be lost in another parent, so it is tried there (frames.js "landsize"): not where it is written on the layer
 *  in px, its own or its landing's, nor where its sides hold it (Both), nor where it hugs its content with no minimum holding it. */
export const maySizeGo = ({ look, was, css = {}, own = {}, how = {} }) => AXES.some(([p, size, e, min, kind, side]) => {
  if (how[side] === "both" || was?.[size] == null) return false;
  if (look[kind] === "hug") return !own[`min-${p}`] && was[min] > was[e] + SAME && Math.abs(was[size] - was[min]) <= SAME;
  const set = css[p] || own[p] || "";
  return !(/^[\d.]+px$/.test(set) && Math.abs(parseFloat(set) + was[e] - was[size]) <= SAME);
});
/** What a layer dropped, placed absolutely, still needs written to keep its size, once its landing's CSS was tried in its new parent. was,
 *  there: its size before, and there (ownSize); there null: the frame didn't answer. A size a rule of its old parent gave (“.list > div”)
 *  is lost there, or a rule of the new one gives another: its px is written (the coordinator, 2026-12-24; as Absolute does, C13), and also
 *  when that isn't known. A layer that hugs its content goes on hugging; where a minimum of its old parent held it, that minimum is
 *  written. Nothing where the size comes out the same, or where its sides hold it (Both). */
export function keepsDrawn({ look, was, there = null, how = {} }) {
  const out = {};
  for (const [p, size, e, min, kind, side] of AXES) {
    if (how[side] === "both" || was?.[size] == null) continue;
    const hugs = look[kind] === "hug", own = px(r2(Math.max(0, was[size] - (there || was)[e])));
    if (!there) { if (!hugs) out[p] = own; continue; }
    if (there[size] == null || Math.abs(there[size] - was[size]) <= SAME) continue;
    if (!hugs) out[p] = own;
    else if (there[size] < was[size] && was[min] != null && Math.abs(was[size] - was[min]) <= SAME) out[`min-${p}`] = own;
  }
  return out;
}

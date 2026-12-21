// Moving a layer on the canvas (CF1, owner 2026-12-16, "take all six", then "yes to both" and "yes to all four";
// canvas-cf1-ux.md; PRINCIPLES C13). A layer in flow moves only by reorder among its siblings, and reorder writes no position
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
  instance: (name) => `This is part of ${name}. Change it on ${name}.`,
  token: (axis, name) => `${axis} is the token ${name}. Detach it to move the layer.`,
  unit: (axis, value) => `${axis} was ${value}; it’s now in px.`,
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

/** Whether a slot is the layer's own (just before or after itself): a release there writes nothing (V11). */
export const ownSlot = (index, self) => index === self || index === self + 1;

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
 *  constraint. sides: ["left", "right", "width"] or ["top", "bottom", "height"]. */
export function shift(base, d, how, sides) {
  const [a, b, size] = sides;
  if (how === "end") return { [b]: px(Math.round(base.end - d)), [a]: "auto" };
  if (how === "both") return { [a]: px(Math.round(base.start + d)), [b]: px(Math.round(base.end - d)), [size]: "auto" };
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
 *  An axis that hugs its content (sizeW, sizeH "hug") keeps hugging, as Figma does (owner, 2026-12-20, Q1 “ok”): nothing is written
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

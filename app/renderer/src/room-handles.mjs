// The handles of a layer's padding and gaps on the canvas: where they are, what a press there takes, what a drag makes of the value, and what is written, which is what the
// panel's Padding and Gap fields write. Pure: app.js reads the frame and writes, canvas.js draws and has the hand;
// app/check-room-handles-node.mjs runs it. Where things are is in the screen's px from the frame's top left corner (frame px × zoom).
import { roomBoxes } from "./room-hatch.mjs";
import { tokenSteps, hasOrder, DRAG_SAYS } from "./number-drag.mjs";
import { typedNumber } from "./number-sum.mjs";
import { paddingWrites } from "./stroke-sides.mjs";

const FROM_ZOOM = 0.4, LEAST = 48; // under these none is there
const BAR = 12, THICK = 2, ALONG = 20, ACROSS = 8, INSIDE = 5, AT_ZERO = 6, EACH_TOKEN = 12; // px on the screen
const SEAM = 0.001; // a gap of 0 has no box: this finds where its seam is
const SIDES = ["top", "right", "bottom", "left"], OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };
const num = (v) => parseFloat(v) || 0, up = (s) => s[0].toUpperCase() + s.slice(1);
const two = (n) => Math.round(n * 100) / 100 || 0;
/** A value as the panel shows it: px left out, 2 decimals, another unit kept. */
const shown = (v) => { const t = typedNumber(v); return t ? `${two(t.n)}${t.unit === "px" ? "" : t.unit}` : String(v); };
const short = (name) => name.replace(/^--/, "");
/** A length as the panel's fields write it: a bare number is px, 0 stays 0. */
const pixels = (v) => { const t = typedNumber(v); return t ? `${t.n}${t.unit || (t.n ? "px" : "")}` : String(v).trim(); };

export const ROOM_WORDS = {
  broke: "The drag didn’t finish, so nothing was changed. Try again.",
  brokeAfter: "The drag may not be complete. ⌘Z takes it back.",
  // The number field, left with something typed: what it was for is gone, or takes no such value any more.
  gone: (what) => `The layer is gone, so its ${what} wasn’t changed.`,
  other: (what) => `The layer changed meanwhile, so its ${what} wasn’t changed.`,
  // ⌥ or ⌥⇧ over sides on a token, which a number never takes from them (V4). may: those of them that may be on one, which none is named for.
  left: (sides, token, may = {}) => {
    const unsure = sides.some((s) => may[s]);
    if (sides.length === 1) return unsure ? `Padding ${sides[0]} may come from a token, so it wasn’t changed. Detach it to change it too.` : `Padding ${sides[0]} keeps its token ${short(token[sides[0]])}. Detach it to change it too.`;
    return unsure ? `${sides.length} sides may come from tokens, so they weren’t changed. Detach them to change them too.` : `${sides.length} sides keep their tokens. Detach them to change them too.`;
  },
};

/** Whether a box is seen big enough to have handles: from 40 %, 48 × 48 on the screen. */
export const roomy = (r, z) => !!r && z >= FROM_ZOOM - 1e-9 && r.width * z >= LEAST && r.height * z >= LEAST;
/** Whether two handles are one, whatever the others are by now: a side's padding, or the gap between the same two. */
export const sameRoom = (a, b) => (!a || !b ? !a && !b : a.what === b.what && a.side === b.side && a.pair === b.pair);
/** The handles of one selected layer. r, c, kids: as roomBoxes takes them (ROOM_CSS, KID_CSS); z: the zoom; off: why there are none, as
 *  the page knows it, any that is true: many (several layers), comments, prototype, drawing, measuring (⌥), typing, text, picture, icon,
 *  part (of an instance), drawn (by the system's script), held, turned (an ancestor).
 *  Each: { nth (its place in the list), what: "padding" or "gap", pair (of a gap: the two it is between), side, sides (as roomOf's,
 *  for its hatch), axis, sign (1: right or down is more), value (px now), auto, field (its name), long (how long its band is), bar, hit (boxes), cursor }. A bar lies along
 *  its room: 12 × 2 at the top and the bottom, 2 × 12 at the sides. any: however small it is seen, while one of them is dragged. */
export function roomHandles({ r, c, kids = [], z, off = {}, any = false }) {
  if (!r || !c || !(any || roomy(r, z)) || Object.values(off).some(Boolean)) return [];
  if (!roomBoxes({ what: "padding", sides: ["top"] }, r, { ...c, "padding-top": "1px" }).length) return []; // turned or flipped: its box isn't its own
  const out = [], [l, t, w, h] = [r.x * z, r.y * z, r.width * z, r.height * z], b = (s) => num(c[`border-${s}-width`]) * z;
  // at: how far in from the layer's start on the axis its bar is; from, to: its pressed area there; mid: the middle of its length, long.
  const put = (o, { at, from, to, mid, long }) => {
    const across = o.axis === "x", box = (a, size, len) => (across ? { x: a, y: mid - len / 2, width: size, height: len } : { x: mid - len / 2, y: a, width: len, height: size });
    out.push({ nth: out.length, ...o, long, bar: box(at - THICK / 2, THICK, BAR), hit: box(from, to - from, ALONG), cursor: o.auto ? "default" : across ? "ew-resize" : "ns-resize" });
  };
  const midX = l + (b("left") + w - b("right")) / 2, midY = t + (b("top") + h - b("bottom")) / 2;
  for (const side of SIDES) {
    const axis = /left|right/.test(side) ? "x" : "y", first = /top|left/.test(side), value = num(c[`padding-${side}`]), start = b(side), end = start + value * z;
    // Its band's middle, never nearer the edge than where a 0 has it; pressed from 5 px in, so a resize's edge is never under it.
    const at = Math.max(AT_ZERO, (start + end) / 2), from = Math.max(INSIDE, start), to = Math.max(end, from + ACROSS);
    const edge = axis === "x" ? (first ? l : l + w) : first ? t : t + h, sign = first ? 1 : -1, near = edge + sign * from, far = edge + sign * to;
    put({ what: "padding", side, sides: [side], axis, sign, value, auto: false, field: `Padding ${side}` }, { at: edge + sign * at, from: Math.min(near, far), to: Math.max(near, far), mid: axis === "x" ? midY : midX, long: axis === "x" ? h - b("top") - b("bottom") : w - b("left") - b("right") });
  }
  const grid = /grid/.test(c.display || ""), flex = /flex/.test(c.display || "");
  if (!grid && !flex) return out;
  const axis = grid || !/^column/.test(c["flex-direction"] || "") ? "x" : "y", [main, cross] = axis === "x" ? ["column-gap", "row-gap"] : ["row-gap", "column-gap"];
  const auto = flex && /space-(between|around|evenly)/.test(c["justify-content"] || ""), back = flex && /-reverse$/.test(c["flex-direction"] || ""), sign = back !== (axis === "x" && c.direction === "rtl") ? -1 : 1; // right to left, a row grows to the left, and one turned about to the right
  // A gap in % is of the room inside the padding.
  const room = axis === "x" ? r.width - ["left", "right"].reduce((n, s) => n + num(c[`border-${s}-width`]) + num(c[`padding-${s}`]), 0) : r.height - ["top", "bottom"].reduce((n, s) => n + num(c[`border-${s}-width`]) + num(c[`padding-${s}`]), 0);
  const value = /%$/.test(c[main] || "") ? (num(c[main]) * room) / 100 : num(c[main]);
  // One field writes both gaps, so the handles are those of the way the layers go: a grid's columns, a wrapped row's own gaps.
  for (const g of roomBoxes({ what: "gap", sides: [], pairs: true }, r, { ...c, [main]: `${Math.max(SEAM, value)}px`, [cross]: "0px" }, kids)) {
    const [a, size, m, len] = axis === "x" ? [g.x, g.width, g.y, g.height] : [g.y, g.height, g.x, g.width], seam = size <= 2 * SEAM; // a grid that spreads its columns has room at a gap of 0 too
    const at = (a + (seam ? 0 : size / 2)) * z, reach = Math.max(ACROSS, seam ? 0 : size * z) / 2;
    put({ what: "gap", pair: g.pair, side: null, sides: [], axis, sign, value, auto, field: "Gap" }, { at, from: at - reach, to: at + reach, mid: (m + len / 2) * z, long: len * z });
  }
  return out;
}
const inside = (b, [x, y]) => x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
const away = (h, [x, y]) => Math.hypot(h.bar.x + h.bar.width / 2 - x, h.bar.y + h.bar.height / 2 - y);
/** What a press at p takes, in this order: a corner, an edge (corner, edge: p → true where a resize has it, item 9's), a padding, a gap,
 *  the layer. { what, handle }. Where two of a kind lie over each other, the one whose bar is nearer. */
export function pressAt(p, handles, { corner = () => false, edge = () => false } = {}) {
  if (corner(p)) return { what: "corner", handle: null };
  if (edge(p)) return { what: "edge", handle: null };
  for (const what of ["padding", "gap"]) {
    const handle = handles.filter((h) => h.what === what && inside(h.hit, p)).sort((a, b) => away(a, p) - away(b, p))[0];
    if (handle) return { what, handle };
  }
  return { what: "layer", handle: null };
}

// ── The number field of a handle pressed without a drag ──
/** How big it is, in the window's px at every zoom: a longer value widens it from its middle, to the most, and then it scrolls (V2). */
export const FIELD = { width: 48, height: 28, most: 120 };
const LONGER = 16, OUT = 4, OUTLINE = 1, CLEAR = 8; // the hatch shows 8 at both ends of it; 4 from the layer's outline, which is 1 out of its box
/** Whether a handle's own place is still one to stand at: on the stage, and the zoom not under what has handles. at: its bar's middle. */
const placeOf = (handle, { ox, oy, z, stage }) => { const { bar: b } = handle, x = ox + b.x + b.width / 2, y = oy + b.y + b.height / 2; return z >= FROM_ZOOM - 1e-9 && x >= 0 && y >= 0 && x <= stage.w && y <= stage.h ? [x, y] : null; };
/** Where the field stands on the stage, { left, top } in whole px, or null where it can't (its handle off the stage, or under 40 %).
 *  On the handle, when its band is long enough; else outside the layer, on the handle's side, and for a gap under a row or right of a column; then
 *  clear of the stage's edge and of the panels by the shortest move. handle, r: the layer's box, both as the field opened (L1); ox, oy: its frame's
 *  corner; opened: its width then, which its place goes by; width: now; stage: { w, h }; cover: the panels' boxes, { l, t, r, b }. */
export function fieldSpot(handle, { r, ox = 0, oy = 0, z = 1, opened = FIELD.width, width = opened, stage, cover = [] }) {
  const at = placeOf(handle, { ox, oy, z, stage });
  if (!at) return null;
  let [x, y] = at;
  if (handle.long < (handle.axis === "x" ? FIELD.height : opened) + LONGER) {
    const side = handle.side || (handle.axis === "x" ? "bottom" : "right"), out = OUTLINE + OUT, across = out + opened / 2, down = out + FIELD.height / 2;
    if (side === "top") y = oy + r.y * z - down; else if (side === "bottom") y = oy + (r.y + r.height) * z + down;
    else if (side === "left") x = ox + r.x * z - across; else x = ox + (r.x + r.width) * z + across;
  }
  const from = [Math.round(x - width / 2), Math.round(y - FIELD.height / 2)], most = [Math.max(CLEAR, Math.floor(stage.w - CLEAR - width)), Math.max(CLEAR, Math.floor(stage.h - CLEAR - FIELD.height))];
  // Each panel with its 8 px and the field's own size around it: the field's corner stays out of these. The nearest place is straight
  // across or down from where it was, or at a corner between two of them.
  const no = cover.map((b) => ({ l: Math.floor(b.l - CLEAR - width), r: Math.ceil(b.r + CLEAR), t: Math.floor(b.t - CLEAR - FIELD.height), b: Math.ceil(b.b + CLEAR) }));
  const on = (i, list) => [Math.min(most[i], Math.max(CLEAR, from[i])), CLEAR, most[i], ...list].filter((v) => v >= CLEAR && v <= most[i]);
  const far = ([a, b]) => Math.hypot(a - from[0], b - from[1]), ys = on(1, no.flatMap((b) => [b.t, b.b]));
  const free = on(0, no.flatMap((b) => [b.l, b.r])).flatMap((a) => ys.map((b) => [a, b])).filter(([a, b]) => !no.some((n) => a > n.l && a < n.r && b > n.t && b < n.b)).sort((a, b) => far(a) - far(b))[0];
  const [left, top] = free || [0, 1].map((i) => Math.min(most[i], Math.max(CLEAR, from[i]))); // panels all over the stage: inside it at least
  return { left, top };
}
/** Where a handle's token list opens, on the stage: { x (its middle), top, bottom (the bar's, as drawn), over (above it first) }, or null as fieldSpot. */
export function listSpot(handle, { ox = 0, oy = 0, z = 1, stage }) {
  const at = placeOf(handle, { ox, oy, z, stage }), top = Math.round(oy + handle.bar.y);
  return at && { x: at[0], top, bottom: top + handle.bar.height, over: handle.side === "top" };
}

/** What a layer’s own gaps are and what a value for one writes, the panel’s Gap and a drag of its handle alike: stroke-sides.mjs. */
export { gapsSet, gapWrites } from "./stroke-sides.mjs";

/** The sides a drag or a typed value changes: its own; ⌥ the opposite one too; ⌥⇧ all four. A gap has none. */
export const sidesOf = (handle, { shift = false, alt = false } = {}) => (handle.what === "gap" ? [] : !alt ? [handle.side] : shift ? [...SIDES] : [handle.side, OPPOSITE[handle.side]]);
/** What is written for a value on some sides (none: the gap), as the panel's fields take it. text: “16”, “var(--space-4)”, or as typed;
 *  now: { top, right, bottom, left }, each side as the panel has it ("12px", "var(--x)"); each: the panel shows each side; list: the
 *  layer's own declarations, whose sides set apart stay apart, c: its CSS in force, which says what side a logical one is (paddingWrites).
 *  may: { top … left }, true for a side that may be on a token the frame can’t name: never written but when it is one of the sides (paddingWrites).
 *  fields: [[field name, what its commit takes]], two texts where one field stands for two sides that differ. css: the one declaration
 *  all of them come to, null for a gap, whose field decides more (Auto). A field's commit writes all four sides as the panel drew them, so
 *  two of them one after the other lose the first: with two, css is what to write. */
export function roomWrites(sides, text, now = {}, each = false, list = [], c = {}, may = {}) {
  if (!sides.length) return { fields: [["Gap", text]], css: null };
  const next = Object.fromEntries(SIDES.map((s) => [s, sides.includes(s) ? text : now[s] ?? "0px"])), same = (a, b) => pixels(next[a]) === pixels(next[b]);
  const pairs = [["Padding horizontal", "left", "right"], ["Padding vertical", "top", "bottom"]].filter(([, a, b]) => sides.includes(a) || sides.includes(b));
  return { fields: each ? ["left", "top", "right", "bottom"].filter((s) => sides.includes(s)).map((s) => [`Padding ${s}`, text]) : pairs.map(([name, a, b]) => [name, same(a, b) ? next[a] : [next[a], next[b]]]),
    css: paddingWrites(list, sides.map((s) => SIDES.indexOf(s)), SIDES.map((s) => pixels(next[s]) || "0px"), c, SIDES.map((s) => !!may[s])) };
}
/** The tag of a handle pointed at, or of a value being dragged: “16”, “{token} · 16”, “Auto”. */
export const roomTag = ({ auto = false, token = null, value }) => (auto ? "Auto" : token ? `${short(token)} · ${shown(value)}` : shown(value));

/** A drag on a handle, from its press to where the hand is now: nothing is kept between two calls, so a key acts at once and let go of is as
 *  if never pressed. move: { dx, dy, z, shift, alt }, the travel in the frame's px. now, each, list, c: as roomWrites; token: { top … left, gap }, the
 *  token each is bound to, may, those that may be on one the frame can’t name; names, valueOf: the tokens its field's list offers, in its order, and a token's value here.
 *  → { value, token, tag, sides (those hatched), left (sides ⌥ would have changed, left on their token: V4; a token's drag takes along
 *  those on the same one, and those on none), still, fields, css }.
 *  still: at the value it began with, so nothing is written (V11) and every side is as it was. Or { why, tag }: no drag, why in words (F6). */
export function dragRoom(handle, { dx = 0, dy = 0, z = 1, shift = false, alt = false } = {}, { now = {}, token = {}, may = {}, each = false, list: own = [], c = {}, names = [], valueOf = () => "" } = {}) {
  if (handle.auto) return { why: DRAG_SAYS.auto, tag: roomTag(handle) };
  const travel = (handle.axis === "x" ? dx : dy) * handle.sign, key = handle.side || "gap", bound = token[key] || null;
  if (!bound && may[key]) return { why: DRAG_SAYS.may(handle.field), tag: roomTag(handle) }; // the frame can’t tell: Detach is the way out (panel-tokens-rest-ux.md §7)
  let value = handle.value, text = String(two(value)), name = null;
  if (bound) {
    const list = tokenSteps(names, valueOf, bound), tag = roomTag({ token: bound, value });
    if (!hasOrder(valueOf(bound))) return { why: DRAG_SAYS.unordered(handle.field, short(bound)), tag };
    if (list.names.length < 2) return { why: DRAG_SAYS.alone(handle.field, short(bound)), tag };
    name = list.names[Math.min(list.names.length - 1, Math.max(0, list.at + Math.trunc((travel * z) / EACH_TOKEN)))];
    if (name !== bound) value = valueOf(name);
    text = `var(${name})`;
  } else {
    // ⇧ by tens; with ⌥ it means all four sides instead.
    const by = shift && !(alt && handle.what === "padding") ? Math.round(travel / 10) * 10 : Math.round(travel);
    if (by) { value = Math.max(0, Math.round(handle.value + by)); text = String(value); }
  }
  const still = bound ? name === bound : value === handle.value, tag = roomTag({ token: name, value });
  if (still) return { value, token: name, tag, sides: handle.sides, left: [], still, fields: [], css: null };
  const over = sidesOf(handle, { shift, alt }), left = over.filter((s) => s !== handle.side && (may[s] || (token[s] && token[s] !== bound))), sides = over.filter((s) => !left.includes(s));
  return { value, token: name, tag, sides, left, still, ...roomWrites(sides, text, now, each, own, c, may) };
}

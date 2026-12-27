// A layer resized by its edges on the canvas. Which edges and corners can be dragged, where a press takes one, what size the hand asks for, and what is
// written: the same as typing it in W and H. No page here: canvas.js has the hand, app.js the layer.
import { freePlan } from "./move.js";
import { tokenSteps, hasOrder, DRAG_SAYS } from "./number-drag.mjs";

export const DOT = 7, LEAST = 24, Z_LEAST = 0.4; // a corner as drawn; the least a side is on the screen to be drawn one; the least zoom
const OUT = 5, IN = 3, CORNER = 11, EACH_TOKEN = 12; // px on the screen
const UNIT = /^-?\d*\.?\d+(%|[a-z]+)$/i, CENTRED = /^calc\(\s*50%/, VAR = /^var\(\s*(--[\w.-]+)\s*\)$/, NO_SIZE = /^(auto|initial|unset|revert|revert-layer)?$/i;
const HARD = /\s*!\s*important\s*$/i;
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
const r2 = (n) => Math.round(n * 100) / 100 || 0, px = (n) => `${n}px`, short = (name) => name.replace(/^--/, "");
const centre = (n) => `calc(50% ${n < 0 ? "-" : "+"} ${Math.abs(n)}px)`; // as move.js writes it

export const SIZE_WORDS = {
  broke: "The resize didn’t finish, so nothing was changed. Try again.",
  brokeAfter: "The resize may not be complete. ⌘Z takes it back.",
  side: (axis, token) => `${axis} is the token ${token}. Detach it to resize from this edge.`,
  maySide: (axis) => `${axis} may come from a token. Detach it to resize the layer.`, // the frame can’t tell (panel-tokens-rest-ux.md §7)
};

// ── What W and H write, typed or dragged (app.js size(axis) calls these two)
/** A size in px as written for the box drawn that big: less what padding and border add to a layer that sizes its content box (frame). */
export const fixedLength = (value, frame = 0) => `${Math.round(Math.max(0, value - frame) * 100 * (1 + 1e-12)) / 100}px`; // by the number rule: 21.235 is 21.24
/** Fixed or Hug in its parent's auto layout has to hold: the layer no longer grows, and does not start from a basis of 0, which
 *  “flex: 1” sets and which a width cannot overcome. main: its parent lays this axis out; c: the CSS in force; flex: its own flex. */
export function holdsSize({ main, c, flex = "" }) {
  const basis = String(c["flex-basis"] || "auto").trim(), grows = num(c["flex-grow"]) > 0, zero = basis !== "auto" && basis !== "content";
  if (!main || (!grows && !zero)) return {};
  if (flex) return { flex: "none" };
  return { ...(grows ? { "flex-grow": "0", "flex-shrink": "0" } : {}), ...(zero ? { "flex-basis": "auto" } : {}) };
}
/** Whether a layer is in a line of text, where its content sizes it and a width or a height does nothing, though it still answers in px. A
 *  picture, a field and the like (tag: its element) take theirs in a line too. */
export const unsized = (display, tag = "") => display === "inline" && !/^(img|svg|video|audio|canvas|iframe|object|embed|input|select|textarea|button)$/.test(tag);
/** Whether a width or a height is what sizes the layer: a length in px, not one in a line of text (unsized), nor one a layer that grows, or
 *  starts from a basis, sets aside. */
export const sizesIt = (value, { main, c, tag }) => !unsized(c.display, tag) && /px$/.test(value || "") && !(main && holdsSize({ main, c, flex: "x" }).flex);
export const mainAxis = (parent, W) => (parent === "row" && W) || (parent === "column" && !W);

// ── Where
/** A box no width or height changes, nor a padding (B8): a table's row, group of rows or column, and one that has none. */
export const boxless = (display) => /^(contents|none|table-row|table-column|table-(row|header|footer|column)-group)$/.test(display);
/** Whether a layer has edges to drag. o: what it is and where it is looked at. A width does nothing to one in a line of text
 *  (unsized; tag: its element), nor to a table's row, group of rows or column, and one that is display:
 *  contents has no box (F7); own: its box as laid out, box: as drawn: they differ when it is turned or scaled. */
export function sizable(o) {
  if (!o.editing || !o.layer || o.several || o.drawn || o.instance || o.held || o.stuck || o.turned || o.whole || !o.box || !o.own) return false;
  if (boxless(o.display) || (unsized(o.display, o.tag) && !o.free)) return false;
  return Math.abs(o.own.w - o.box.width) <= 0.5 && Math.abs(o.own.h - o.box.height) <= 0.5;
}
/** The edges and corners a layer can be resized by. In a layout the right, the bottom and the corner between them (C13: its place is the
 *  layout's); placed absolutely, all; a text, its left and right only, so its height goes on hugging. */
export const handlesOf = ({ free = false, text = false } = {}) => (text ? (free ? ["e", "w"] : ["e"]) : free ? ["se", "ne", "sw", "nw", "e", "s", "w", "n"] : ["se", "e", "s"]);
/** Which edge a handle moves on each axis: { x: "start" | "end" | null, y }. */
export const edgesOf = (handle) => ({ x: /e$/.test(handle) ? "end" : /w$/.test(handle) ? "start" : null, y: /^s/.test(handle) ? "end" : /^n/.test(handle) ? "start" : null });
export const cursorOf = (handle) => ({ e: "ew", w: "ew", n: "ns", s: "ns", se: "nwse", nw: "nwse", ne: "nesw", sw: "nesw" })[handle];
const at = (edge, from, size) => (edge === "end" ? from + size : edge === "start" ? from : from + size / 2);
/** The corners drawn, [x, y] in px on the screen: those that can be dragged, none on a layer under 24 px a side there. b: its box there. */
export function cornersOf(handles, b) {
  if (b.width < LEAST || b.height < LEAST) return [];
  return handles.filter((k) => k.length === 2).map((k) => { const e = edgesOf(k); return [at(e.x, b.x, b.width), at(e.y, b.y, b.height)]; });
}
/** The handle at a point of the screen, or null: a corner over an edge. Inside a small layer each takes at most a quarter of its side,
 *  so its middle is still a press on the layer. */
export function handleAt(handles, b, x, y) {
  const near = (edge, p, from, size, out, inside) => { const d = edge === "end" ? p - from - size : from - p; return d <= out && d >= -Math.min(inside, size / 4); };
  const hit = (k) => {
    const e = edgesOf(k), c = CORNER / 2;
    if (e.x && e.y) return near(e.x, x, b.x, b.width, c, c) && near(e.y, y, b.y, b.height, c, c);
    return e.x ? near(e.x, x, b.x, b.width, OUT, IN) && y >= b.y && y <= b.y + b.height : near(e.y, y, b.y, b.height, OUT, IN) && x >= b.x && x <= b.x + b.width;
  };
  return handles.find((k) => k.length === 2 && hit(k)) || handles.find((k) => k.length === 1 && hit(k)) || null;
}

// ── How big
/** What a resize starts from, or { why } when it can't.
 *  look: the frame's inspect answer; css: the CSS in force; room: what a % of a limit is of, { w, h }, null where it isn't known;
 *  own: the layer's own declarations; named: the token in force on a side or a size, { width: "--size-4" } (V3);
 *  isToken(name): whether it is one of the system's; names(token), valueOf(token): the tokens to step through from one, and its value here;
 *  unsure: the sides not set here that may come from a token the frame can’t name: refused as a token is, and never written over;
 *  An axis has idle: the layer's own token there that isn't in use; a size written over it takes it away, and that is said.
 *  media: a picture, whose corner keeps its proportions; replaced: a picture or another layer with a size of its own; tag: its element. */
export function sizePlan({ handle, free = false, text = false, media = false, replaced = media, tag = "", look, css, room = {}, own: said = {}, named = {}, unsure = [], isToken = () => true, names = () => [], valueOf = () => "" }) {
  const own = Object.fromEntries(Object.entries(said).map(([p, v]) => [p, String(v).replace(HARD, "")])), may = (s) => !own[s] && unsure.includes(s);
  const edges = edgesOf(handle), plain = Object.fromEntries(Object.entries(own).filter(([, v]) => !/var\(/.test(v)));
  const place = free ? freePlan({ look, inline: plain }) : null;
  // The token a value is, as its chip has it (app.js chipOf): the whole value. One only worked out with a token is written in px, as typing does.
  const tokenOf = (prop) => { const set = (own[prop] || "").trim(), t = VAR.exec(set)?.[1]; return set && !t ? null : t && isToken(t) ? t : named[prop] || null; };
  const axis = (W) => {
    const [dim, a, b, size, frame, mode] = W ? ["width", "left", "right", look.w, look.bx || 0, look.sizeW] : ["height", "top", "bottom", look.h, look.by || 0, look.sizeH];
    const pad = [a, b].reduce((n, s) => n + num(css[`padding-${s}`]) + num(css[`border-${s}-width`]), 0), edge = W ? edges.x : edges.y;
    const limit = (v) => { const m = /^(\d*\.?\d+)(px|%)$/.exec(String(v || "").trim()), of = W ? room.w : room.h; return !m ? null : m[2] === "px" ? Number(m[1]) + frame : of == null ? null : (Number(m[1]) * of) / 100 + frame; };
    const min = limit(css[`min-${dim}`]), max = limit(css[`max-${dim}`]), base = place?.[W ? "h" : "v"];
    const out = { dim, a, b, name: dim[0].toUpperCase(), side: W ? "X" : "Y", size, frame, edge, own: own[dim] || "", hard: HARD.test(said[dim] || ""), said: { [a]: String(said[a] || ""), [b]: String(said[b] || "") }, min, max, lo: Math.max(1, pad, min || 0), hi: max ?? Infinity, how: base?.how || null, base: base?.base || null, token: null,
      holds: holdsSize({ main: mainAxis(look.parent, W), c: css, flex: own.flex || "" }), unit: mode === "fixed" && UNIT.test(own[dim] || "") && !/px$/i.test(own[dim]) ? own[dim] : null };
    const used = sizesIt(css[dim], { main: mainAxis(look.parent, W), c: css, tag }), name = used ? tokenOf(dim) : null, mine = VAR.exec(out.own.trim())?.[1]; // one not in use is no chip in the panel either
    if (!used && mine && isToken(mine)) out.idle = mine;
    if (name) {
      const steps = tokenSteps(names(name), valueOf, name), values = steps.names.map(valueOf), n = num(valueOf(name)), one = /px$/i.test(valueOf(name)) || !n ? 1 : (size - frame) / n; // rem, em and %: what one is here
      out.token = { name, names: steps.names, at: steps.at, sizes: values.map((v) => num(v) * one + frame) };
      if (out.how === "both") out.how = "start"; // its own size wins over the side after it, as CSS has it
    }
    if (out.how === "both") { // held at both sides: they alone give its size only when it is the room between them
      const auto = look.marginAuto || [], inner = W ? look.pw : look.ph, known = inner > 0 && [a, b].every((s) => /px$/.test(css[s] || ""));
      const filled = [a, b].reduce((n, s) => n + num(css[s]) + (auto.includes(s) ? 0 : num(css[`margin-${s}`])), size); // an auto margin takes room only beside a size
      // Not so with a size set on it, or where it is drawn another size than that room: by a class's width, or a max that caps it. There the size is
      // written too: with the sides alone a drag would show nothing, or make it jump to them.
      out.fills = NO_SIZE.test((own[dim] || "").trim()) && !(known && Math.abs(inner - filled) > 0.5);
      if (known) out.base = { ...out.base, start: num(css[a]), end: num(css[b]) }; // the sides in force: where it is drawn has its margins in it
    }
    // The sides a resize would move, and whether they can be written: one that is a token is never written over (V4).
    out.tokens = free ? Object.fromEntries([a, b].map((s) => [s, tokenOf(s)])) : {};
    out.keeps = Object.fromEntries([a, b].map((s) => [s, !!out.tokens[s] || may(s) || /var\(/.test(own[s] || "")])); // as written, while it doesn't move
    const moves = (edge, how) => (how === "start" ? edge === "start" && a : how === "end" ? edge === "end" && b : how === "both" ? (edge === "start" ? a : b) : how === "center" ? a : null);
    const moved = edge && free ? moves(edge, out.how) : null;
    out.stuck = (moved && out.tokens[moved]) || null; out.may = !!moved && !out.stuck && may(moved);
    const bars = (s) => out.tokens[s] || may(s);
    out.centres = free && !(out.how === "both" ? bars(a) || bars(b) : out.how === "center" ? null : bars(out.how === "end" ? b : a));
    out.barred = !!(free && (out.how === "both" ? bars(b) : out.how === "center" && bars(a))); // grown by ⇧ with the other axis, it would be written over: it stays its size
    out.units = Object.fromEntries([a, b].map((s) => [s, UNIT.test(own[s] || "") && !/px$/i.test(own[s]) && !CENTRED.test(own[s]) ? own[s] : null]));
    return out;
  };
  const x = axis(true), y = axis(false), dragged = [x, y].filter((n) => n.edge);
  for (const n of dragged) {
    // As the panel says it of W and H, whose Detach is there: the tokens stepped through are those its list has.
    const field = n.dim[0].toUpperCase() + n.dim.slice(1);
    if (n.token && !hasOrder(valueOf(n.token.name))) return { why: DRAG_SAYS.unordered(field, short(n.token.name)) };
    if (n.token && n.token.names.length < 2) return { why: DRAG_SAYS.alone(field, short(n.token.name)) };
    if (n.stuck) return { why: SIZE_WORDS.side(n.side, short(n.stuck)) };
    if (n.may) return { why: SIZE_WORDS.maySide(n.side) };
  }
  return { handle, free, text, media, replaced, x, y };
}

/** Whether an axis is resized from its middle: Center holds it, or ⌥ on a layer placed absolutely. */
const midstOf = ({ free }, n, alt) => free && (n.how === "center" || (alt && !n.token && n.centres));
const least = (n) => Math.ceil(n.lo - 1e-6), most = (n) => Math.max(Math.floor(n.hi + 1e-6), 1);

// ── Guides (B10): what guides.mjs is asked, and what the hand is then
/** The edges that may be lined up: { x: "start" | "end" | null, y }. A size that is a token goes from token to token, so its edge isn't one. */
export const guideEdges = (plan) => ({ x: (!plan.x.token && plan.x.edge) || null, y: (!plan.y.token && plan.y.edge) || null });
/** The hand, with the travel of the edges as the guides have it. lined: guides.mjs’s at. It is told where each edge really goes, whole px and
 *  no further than the least and the most the layer may be, so no line shows where the edge is not. ⇧, and a picture's corner, tie the two
 *  axes: there a guide on one would move the other off, so there is none. */
export function guided(plan, hand, lined) {
  const edges = guideEdges(plan), within = {}, asked = { x: 0, y: 0 }, tied = !!hand.shift || (plan.media && !!(plan.x.edge && plan.y.edge));
  for (const k of ["x", "y"]) {
    if (!edges[k]) continue;
    const n = plan[k], way = edges[k] === "end" ? 1 : -1, by = midstOf(plan, n, hand.alt) ? 2 : 1, size = Math.round(n.size);
    const [a, b] = [(least(n) - size) / by, (Math.max(most(n), least(n)) - size) / by];
    within[k] = way > 0 ? [a, b] : [-b, -a];
    asked[k] = way * Math.max(a, Math.min(b, Math.round((hand[`d${k}`] || 0) * way * by) / by)) || 0;
  }
  const [x, y] = lined(asked.x, asked.y, { shift: tied, free: !!hand.ctrl, z: hand.z, within });
  return tied ? hand : { ...hand, ...(edges.x && { dx: x }), ...(edges.y && { dy: y }) };
}

/** The size the hand asks for. dx, dy: its travel in frame px, z: the zoom; ⇧ keeps the proportions, ⌥ resizes from the centre (a layer
 *  placed absolutely). → { w, h, x, y (how far its box's corner went), changes, tail (what the size tag adds), says (the tag, for a token),
 *  units, fixed: the axes that are Fixed now, tokens: { width, height }, the token one is on now }. changes is empty when nothing changed (V11). */
export function resize(plan, { dx = 0, dy = 0, shift = false, alt = false, z = 1 } = {}) {
  const { x, y, free, text, media, replaced } = plan, all = [x, y], hand = [dx, dy], corner = !!(x.edge && y.edge);
  const whole = (n, v) => Math.max(least(n), Math.min(most(n), Math.round(v)));
  const midst = all.map((n) => midstOf(plan, n, alt));
  const grown = all.map((n, i) => (n.edge ? hand[i] * (n.edge === "end" ? 1 : -1) * (midst[i] && !n.token ? 2 : 1) : 0));
  const token = all.map((n, i) => { if (!n.token || !n.edge) return null; const t = n.token, k = Math.max(0, Math.min(t.names.length - 1, t.at + Math.trunc((grown[i] * z) / EACH_TOKEN))); return { name: t.names[k], size: k === t.at ? n.size : t.sizes[k], moved: k !== t.at }; });
  const sizes = all.map((n, i) => (token[i] ? token[i].size : n.edge && Math.abs(grown[i]) >= 0.5 ? whole(n, n.size + grown[i]) : n.size));
  const wants = all.map((n, i) => n.size + grown[i]);
  // Together: a picture's corner always, ⇧ on any other. A token steps by itself: ⇧ does nothing to it, and a picture's other side follows it.
  const some = token.some(Boolean), tied = x.size > 0 && y.size > 0 && !text && ((media && corner) || (shift && !some)) && !all.some((n) => !n.edge && (n.token || n.barred));
  if (tied && some) all.forEach((n, i) => { if (!token[i] && token[1 - i].moved) sizes[i] = whole(n, (n.size * token[1 - i].size) / all[1 - i].size); else if (!token[i]) sizes[i] = n.size; });
  else if (tied) {
    const lead = corner ? (x.size >= y.size ? 0 : 1) : x.edge ? 0 : 1, by = corner ? 1 + (grown[0] * x.size + grown[1] * y.size) / (x.size ** 2 + y.size ** 2) : wants[lead] / all[lead].size;
    const s = Math.max(...all.map((n) => n.lo / n.size), Math.min(...all.map((n) => n.hi / n.size), by));
    if (Math.abs(by - 1) * all[lead].size < 0.5) { sizes[0] = x.size; sizes[1] = y.size; }
    else { sizes[lead] = whole(all[lead], all[lead].size * s); sizes[1 - lead] = whole(all[1 - lead], (all[1 - lead].size * sizes[lead]) / all[lead].size); }
    all.forEach((n, i) => { wants[i] = n.size * by; });
  }
  const changes = {}, units = [], fixed = [], went = [0, 0], told = [];
  all.forEach((n, i) => {
    const d = sizes[i] - n.size, used = n.edge || tied;
    // At its own min or max, the hand asking for as much or more: said beside the size.
    if (used && !token[i] && n.min > 1 && sizes[i] <= n.min + 1 && sizes[i] === whole(n, 0) && wants[i] <= sizes[i] + 0.5 && grown.some(Boolean)) told.push("min");
    else if (used && !token[i] && n.max != null && sizes[i] === whole(n, 1e9) && wants[i] >= sizes[i] - 0.5 && grown.some(Boolean)) told.push("max");
    if (token[i] ? !token[i].moved : !d) return;
    fixed.push(n.dim);
    const pos = !free ? 0 : midst[i] ? -d / 2 : n.edge === "start" || (!n.edge && n.how === "end") ? -d : 0;
    went[i] = pos;
    const write = (s, v) => { changes[s] = v + (HARD.test(n.said[s]) ? " !important" : ""); if (n.units[s]) units.push([n.side, n.units[s]]); };
    const hard = n.hard ? " !important" : "", size = token[i] ? `var(${token[i].name})` : fixedLength(sizes[i], n.frame); // set !important, it stays so, as typed; a side too (write)
    if (free && n.how === "both") { // both sides, as Position writes them, and no size where it fills the room between; a picture has a size of its own, so it is written too
      if (!n.keeps[n.a] || pos) write(n.a, px(r2(n.base.start + pos)));
      if (!n.keeps[n.b] || pos + d) write(n.b, px(r2(n.base.end - pos - d)));
      changes[n.dim] = (n.fills && !replaced ? "auto" : size) + hard;
    } else {
      if (free && n.how === "center") write(n.a, centre(r2(n.base.center + pos)));
      else if (free && n.how === "end" && r2(pos + d)) write(n.b, px(r2(n.base.end - pos - d)));
      else if (free && n.how === "start" && pos) write(n.a, px(r2(n.base.start + pos)));
      changes[n.dim] = size + hard;
    }
    if (n.unit) units.push([n.name, n.unit]);
    Object.assign(changes, n.holds);
  });
  const steps = token.map((t, i) => t && `${short(t.name)} · ${r2(all[i].token.sizes[all[i].token.names.indexOf(t.name)] - all[i].frame)}`).filter(Boolean);
  return { w: sizes[0], h: sizes[1], x: went[0], y: went[1], changes, units, fixed, tail: [...new Set(told)].map((w) => ` · ${w}`).join(""), says: steps.join(", "), tokens: Object.fromEntries(token.flatMap((t, i) => (t?.moved ? [[all[i].dim, t.name]] : []))) };
}

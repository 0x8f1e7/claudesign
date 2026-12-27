// Design's Stroke, read from all four sides (Shell, 2026-12-24), and written side by side. A row with only a bottom divider has a stroke: Weight reads Mixed, its four side fields show, and + is
// offered only when no side is drawn. Colour and style go to the sides that are drawn; Weight goes to all four, and gives a side that had
// none the stroke of a drawn one. With all four drawn, every write is what it always was: border-style, border-color, border-width.
// And a layer's margin, side by side: what is set here, and what a change of some sides writes.
// Pure: no DOM, so the Node checks run it as the page does.

export const SIDES = ["top", "right", "bottom", "left"];
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
/** Four values as a shorthand writes them, in its shortest form. */
const four = ([t, r, b, l]) => (r !== l ? [t, r, b, l] : t !== b ? [t, r, b] : t !== r ? [t, r] : [t]).join(" ");

/** The sides drawn, in the order top, right, bottom, left: a width over 0 and a style that isn't none or hidden. */
export const drawnSides = (c = {}) => SIDES.filter((s) => num(c[`border-${s}-width`]) > 0 && !/^(none|hidden)$/.test(String(c[`border-${s}-style`] || "none").trim()));

/** What the Stroke section shows and writes, from the CSS in force (`c`, its longhands per side).
 *  - sides: each side in the order top, right, bottom, left: { side, drawn, width }, the width "0px" when it isn't drawn;
 *  - first: the first drawn side, whose colour and style the fields show;
 *  - mixedWidth: the four sides differ, one that isn't drawn being 0, so a lone bottom line reads Mixed; mixedStyle, mixedColor: the
 *    drawn sides differ from each other;
 *  - prop(part): the property a field reads its own value and its token from;
 *  - writes(part, v): a colour or a style, one change for the drawn sides only; with all four drawn, the one property;
 *  - side(i, v, line): one side's weight. A side with no stroke takes the line given (style and colour), and 0 on it writes nothing;
 *  - weight(values, line): the weight of all four, given one value or four. */
export function strokeOf(c = {}) {
  const drawn = drawnSides(c), all = drawn.length === 4, first = drawn[0] || "top";
  const sides = SIDES.map((side) => (drawn.includes(side) ? { side, drawn: true, width: String(c[`border-${side}-width`]).trim() } : { side, drawn: false, width: "0px" }));
  const differ = (part) => new Set(drawn.map((s) => String(c[`border-${s}-${part}`] || "").trim())).size > 1;
  const mixed = { width: new Set(sides.map((s) => s.width)).size > 1, style: differ("style"), color: differ("color") };
  const side = (i, v, line) => (sides[i].drawn ? { [`border-${SIDES[i]}-width`]: v } : /^(0+(\.0*)?|\.0+)[a-z%]*$/i.test(v) ? {} : { [`border-${SIDES[i]}`]: `${v} ${line}` });
  return {
    drawn, all, first, sides, has: drawn.length > 0,
    mixedWidth: mixed.width, mixedStyle: mixed.style, mixedColor: mixed.color,
    prop: (part) => (all && !mixed[part] ? `border-${part}` : `border-${first}-${part}`),
    writes: (part, v) => (all ? { [`border-${part}`]: v } : Object.fromEntries(drawn.map((s) => [`border-${s}-${part}`, v]))),
    side,
    weight: (values, line) => { const each = SIDES.map((_, i) => values[i] ?? values[0]); return all ? { "border-width": four(each) } : Object.assign({}, ...each.map((v, i) => side(i, v, line))); },
  };
}

/** The words of a value, split on spaces outside brackets. */
function words(text) {
  const out = []; let depth = 0, cur = "";
  for (const ch of String(text)) {
    if (ch === "(") depth++; else if (ch === ")") depth = Math.max(0, depth - 1);
    if (/\s/.test(ch) && !depth) { if (cur) out.push(cur); cur = ""; } else cur += ch;
  }
  return cur ? [...out, cur] : out;
}
/** The sides a logical name stands for ("inline", "block-start"), as places in SIDES, the start's first; c: the layer's direction and
 *  writing-mode in force, its letters upright or not (frames.js logicalOf). null for any other name. */
function logicalSides(name, c) {
  const [, axis, end] = /^(inline|block)(-start|-end)?$/.exec(name) || [], mode = c["writing-mode"] || "", down = /^(vertical|sideways)/.test(mode);
  if (!axis) return null;
  const pair = axis === "block" ? (down ? (/-lr$/.test(mode) ? [3, 1] : [1, 3]) : [0, 2]) : (c.direction === "rtl") !== (mode === "sideways-lr") ? (down ? [2, 0] : [1, 3]) : down ? [0, 2] : [3, 1];
  return end ? [pair[end === "-start" ? 0 : 1]] : pair;
}
const IMPORTANT = /\s*!\s*important\s*$/i, WIDE = /^(inherit|initial|unset|revert|revert-layer)$/i;
/** A length as it reads, however it is written: 0, 0px and 0.0px alike, .5rem and 0.5rem, var( --a ) and var(--a). */
const reads = (v) => {
  const t = String(v).trim().replace(/\s+/g, " ").replace(/\( /g, "(").replace(/ \)/g, ")"), m = /^([+-]?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i.exec(t);
  return m ? (Number(m[1]) ? `${Number(m[1])}${m[2].toLowerCase()}` : "0") : t;
};
export const sameLength = (a, b) => reads(a) === reads(b);
/** What the layer's own style sets on each side, in the order top, right, bottom, left: its margin, its padding, or its stroke's width
 *  ("border"). null where it sets nothing there; "" where a stroke is set by a word or a token (var(--a) solid var(--b)): which one is its
 *  width, the frame says. list: the declarations in their order; the last one wins. c, given (Margin and Padding), it is read as the cascade
 *  does: its logical ones count too (padding-inline), an !important one wins over a later one, and a word such as inherit is no value: null. */
export function sidesSet(list = [], what = "margin", c = null) {
  const own = [null, null, null, null], strong = [false, false, false, false], each = [0, 1, 2, 3], part = what === "border" ? "-width" : "";
  for (const [p, raw] of list) {
    const v = String(raw).replace(IMPORTANT, "").trim(), hard = !!c && IMPORTANT.test(raw), i = SIDES.findIndex((s) => p.startsWith(`${what}-${s}`));
    const put = (k, x) => { if (strong[k] && !hard) return; strong[k] = hard; own[k] = c && WIDE.test(v) ? null : x; };
    const flow = c && p.startsWith(`${what}-`) ? logicalSides(p.slice(what.length + 1), c) : null;
    if (flow) { const w = words(v); flow.forEach((k, n) => put(k, w[n] ?? w[0])); }
    else if (p === what + part) { const w = words(v); for (const k of each) put(k, w[k] ?? (k === 3 ? w[1] : null) ?? w[0] ?? null); }
    else if (i >= 0 && p === `${what}-${SIDES[i]}${part}`) put(i, v);
    else if (part && (p === what || (i >= 0 && p === `${what}-${SIDES[i]}`))) for (const k of p === what ? each : [i]) own[k] = words(v).find((w) => /^\d*\.?\d+[a-z]*$/i.test(w)) || "";
  }
  return own;
}

/** The layer's own declarations of a margin or a padding, in their order: { p, on: the sides each is about, v, hard: marked !important }. */
const saidOf = (list, what, c) => list.flatMap(([p, raw]) => {
  const i = SIDES.findIndex((s) => p === `${what}-${s}`), on = p === what ? [0, 1, 2, 3] : i >= 0 ? [i] : p.startsWith(`${what}-`) ? logicalSides(p.slice(what.length + 1), c) : null;
  return on ? [{ p, on, v: String(raw).replace(IMPORTANT, "").trim(), hard: IMPORTANT.test(raw) }] : [];
});
/** The one in force on a side: an !important one, else the last; null when none is about it. */
const forceOn = (said, i) => said.filter((d) => d.on.includes(i)).reduce((w, d) => (w?.hard && !d.hard ? w : d), null);
const HARD = " !important";
/** The four written as one, still !important when a side of it was. */
const asOne = (what, said, next) => ({ [what]: four(next) + ([0, 1, 2, 3].some((i) => forceOn(said, i)?.hard) ? HARD : "") });
/** Some sides changed beside what else the layer says of them: at, their places in SIDES; next, all four as they will be. Only what changes
 *  is written, side by side:
 *  - a side a logical declaration is in force on is changed in that one, so it stays in force in whatever order an instance's changes are put
 *    back on its component's style (instances.js putStyle keeps the component's order);
 *  - a side of its own takes !important when another declaration would win over it without, and keeps the one it has;
 *  - one written over by a later shorthand can’t be brought back in its place: the four are written as one, or, where that would change the
 *    others (one is a word such as inherit, or only some of them are !important), it takes !important alone. */
function besideWrites(what, said, at, next) {
  const out = {}, flows = new Map(), wins = [0, 1, 2, 3].map((i) => forceOn(said, i)), one = wins.every((d, i) => (at.includes(i) || !WIDE.test(d?.v || "")) && !!d?.hard === !!wins[0]?.hard);
  for (const i of at) {
    const p = `${what}-${SIDES[i]}`, here = said.filter((d) => d.on.includes(i)), win = forceOn(said, i), own = here.findIndex((d) => d.p === p);
    if (win && win.p !== p && win.p !== what && !WIDE.test(win.v)) {
      const w = words(win.v), to = flows.get(win) || flows.set(win, win.on.map((_, n) => w[n] ?? w[0])).get(win);
      to[win.on.indexOf(i)] = next[i];
    } else if (own >= 0 && win.p === what && one) return asOne(what, said, next);
    else out[p] = next[i] + (here.some((d) => d.hard) || (own >= 0 && own < here.length - 1) ? HARD : "");
  }
  for (const [d, to] of flows) out[d.p] = [...new Set(to)].join(" ") + (d.hard ? HARD : "");
  return out;
}

/** A layer's margin with some sides changed: at, their places in SIDES; values, one for them all or one each; null takes a side's own
 *  away, so its classes' comes back; c, its direction and writing-mode in force. Only what is set here is written: a side the classes give
 *  stays theirs. */
export function marginWrites(list = [], at = [], values = [], c = {}) {
  const said = saidOf(list, "margin", c), to = new Map(at.map((i, k) => [i, k in values ? values[k] : values[0]]));
  const next = sidesSet(list, "margin", c).map((v, i) => (to.has(i) ? to.get(i) : v ?? forceOn(said, i)?.v ?? null)); // a word such as inherit, as written
  if (said.some((d) => d.hard || WIDE.test(d.v) || !/^margin(-(top|right|bottom|left))?$/.test(d.p))) {
    const gone = at.filter((i) => to.get(i) == null);
    if (!gone.length) return besideWrites("margin", said, at, next);
    // A side taken away: what is about it alone goes; what others share is written side by side for those.
    if (at.length === gone.length && said.every((d) => d.on.every((i) => gone.includes(i)) || !d.on.some((i) => gone.includes(i)))) return Object.fromEntries(said.filter((d) => gone.includes(d.on[0])).map((d) => [d.p, ""]));
    return { margin: "", ...Object.fromEntries(SIDES.flatMap((s, i) => (next[i] == null ? [] : [[`margin-${s}`, next[i] + (forceOn(said, i)?.hard ? HARD : "")]]))) };
  }
  if (!said.some((d) => d.p === "margin")) return Object.fromEntries(at.map((i) => [`margin-${SIDES[i]}`, next[i] ?? ""]));
  if (next.every((v) => v != null)) return { margin: four(next) };
  return { margin: "", ...Object.fromEntries(SIDES.flatMap((s, i) => (next[i] == null ? [] : [[`margin-${s}`, next[i]]]))) };
}

/** A layer's padding with some sides changed: at, their places in SIDES; next, all four as they will be; c, its direction and writing-mode
 *  in force. One shorthand, as long as that is all the layer says of it; else besideWrites. unsure: the sides whose class’s value may be a token,
 *  by place: with one, only what changes is written, side by side, or a number would land over its token (panel-tokens-rest-ux.md §7). */
export function paddingWrites(list = [], at = [], next = [], c = {}, unsure = []) {
  const said = saidOf(list, "padding", c);
  if (said.length && !at.length) return {};
  if (!said.length && unsure.some(Boolean)) return Object.fromEntries(at.map((i) => [`padding-${SIDES[i]}`, next[i]]));
  if (at.length > 3 || !said.some((d) => d.p !== "padding" || WIDE.test(d.v))) return asOne("padding", said, next);
  return besideWrites("padding", said, at, next);
}

const GAPS = ["row-gap", "column-gap"];
/** Each of the layer's own two gaps in force, as forceOn has a side: { p: the declaration that says it, v: without its !important, hard: marked so }. */
const gapsIn = (list) => {
  const now = Object.fromEntries(GAPS.map((k) => [k, { p: "", v: "", hard: false }]));
  for (const [p, raw] of list) {
    const hard = IMPORTANT.test(raw), v = String(raw).replace(IMPORTANT, "").trim(), [a = "", b = a] = p === "gap" ? words(v) : [v];
    GAPS.forEach((k, i) => { if ((p === "gap" || p === k) && (hard || !now[k].hard)) now[k] = { p, v: i ? b : a, hard }; });
  }
  return now;
};
/** The two gaps the layer's own declarations (list) set, "" for none: { "row-gap", "column-gap" }, the one said last, or marked !important, as the
 *  cascade has it, without the word. */
export function gapsSet(list) { const now = gapsIn(list); return Object.fromEntries(GAPS.map((k) => [k, now[k].v])); }
/** What a value for one gap (prop) writes, "" to take it away. alone: the two are on different tokens, or only one is on one: then this one changes
 *  and the other keeps its own (panel-tokens-rest-ux.md §3); else both are written. A gap marked !important stays so, as a padding does: without the
 *  word, a row-gap or column-gap it beat would come back, and the other gap would change unsaid. */
export function gapWrites(list, prop, v, alone) {
  const other = GAPS.find((k) => k !== prop), now = gapsIn(list), both = now[prop].hard && now[other].hard;
  const kept = now[other].v, word = (x, hard) => (x && hard && !IMPORTANT.test(x) ? x + HARD : x), own = (k, x) => (now[k].hard && !both ? word(x, true) : ""); // own: only one of them has the word, so that one stays beside the gap
  if (!list.some(([p, x]) => p === "gap" && x) && alone) return { [prop]: word(v, now[prop].hard) };
  if (!alone) return { gap: word(v, both), [prop]: own(prop, v), ...(v === "" && now[other].p === "gap" && list.some(([p]) => p === other) ? { [other]: "" } : {}) }; // taken away, one it beat goes too
  if (v === "") return { gap: "", [prop]: "", [other]: word(kept, now[other].hard) };
  return { gap: word(v === kept ? v : prop === "row-gap" ? `${v} ${kept}` : `${kept} ${v}`, both), [prop]: own(prop, v), [other]: own(other, kept) };
}

/** A layer's own border declarations (inline), radius left out: what − takes away when the layer has any. */
export const ownBorder = (list = []) => [...new Set(list.map(([p]) => p).filter((p) => /^border(-(top|right|bottom|left))?(-(width|style|color))?$/.test(p)))];

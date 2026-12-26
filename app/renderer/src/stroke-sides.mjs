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
/** What the layer's own style sets on each side, in the order top, right, bottom, left: its margin, or its stroke's width ("border").
 *  null where it sets nothing there; "" where a stroke is set by a word or a token (var(--a) solid var(--b)): which one is its width,
 *  the frame says. list: the declarations in their order; the last one wins. */
export function sidesSet(list = [], what = "margin") {
  const own = [null, null, null, null], each = [0, 1, 2, 3], part = what === "border" ? "-width" : "";
  for (const [p, raw] of list) {
    const v = String(raw).replace(/\s*!important\s*$/i, "").trim(), i = SIDES.findIndex((s) => p.startsWith(`${what}-${s}`));
    if (p === what + part) { const w = words(v); for (const k of each) own[k] = w[k] ?? (k === 3 ? w[1] : null) ?? w[0] ?? null; }
    else if (i >= 0 && p === `${what}-${SIDES[i]}${part}`) own[i] = v;
    else if (part && (p === what || (i >= 0 && p === `${what}-${SIDES[i]}`))) for (const k of p === what ? each : [i]) own[k] = words(v).find((w) => /^\d*\.?\d+[a-z]*$/i.test(w)) || "";
  }
  return own;
}

/** A layer's margin with some sides changed: at, their places in SIDES; values, one for them all or one each; null takes a side's own
 *  away, so its classes' comes back. Only what is set here is written: a side the classes give stays theirs. */
export function marginWrites(list = [], at = [], values = []) {
  const next = sidesSet(list, "margin");
  at.forEach((i, k) => { next[i] = k in values ? values[k] : values[0]; });
  if (!list.some(([p]) => p === "margin")) return Object.fromEntries(at.map((i) => [`margin-${SIDES[i]}`, next[i] ?? ""]));
  if (next.every((v) => v != null)) return { margin: four(next) };
  return { margin: "", ...Object.fromEntries(SIDES.flatMap((s, i) => (next[i] == null ? [] : [[`margin-${s}`, next[i]]]))) };
}

/** A layer's own border declarations (inline), radius left out: what − takes away when the layer has any. */
export const ownBorder = (list = []) => [...new Set(list.map(([p]) => p).filter((p) => /^border(-(top|right|bottom|left))?(-(width|style|color))?$/.test(p)))];

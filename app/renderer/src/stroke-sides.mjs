// Design's Stroke, read from all four sides (Shell, 2026-12-24; ux ruling B2, narrowed). A row with only a bottom divider has a
// stroke: it shows as one, its fields write only the sides that are drawn, and + is offered only when no side is. With all
// four drawn, every write is what it was before: border-style, border-color, border-width, on all four.
// Pure: no DOM, so the Node checks run it as the page does.

export const SIDES = ["top", "right", "bottom", "left"];
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

/** The sides drawn, in the order top, right, bottom, left: a width over 0 and a style that isn't none or hidden. */
export const drawnSides = (c = {}) => SIDES.filter((s) => num(c[`border-${s}-width`]) > 0 && !/^(none|hidden)$/.test(String(c[`border-${s}-style`] || "none").trim()));

/** What the Stroke section shows and writes, from the CSS in force (`c`, its longhands per side).
 *  - first: the first drawn side, whose colour (and weight and style, when the drawn sides agree) the fields show;
 *  - mixedWidth / mixedStyle: whenever the drawn sides differ from each other, all four included (1, 1, 4, 1 reads Mixed, never
 *    1); a lone bottom side reads its own value. Only the writes keep the one property with all four drawn;
 *  - writes(part, v): one change for the drawn sides only; with all four drawn, the one property it always wrote.
 *  - prop(part): the property a field reads its own value and its token from. */
export function strokeOf(c = {}) {
  const drawn = drawnSides(c), all = drawn.length === 4, first = drawn[0] || "top";
  const differ = (part) => new Set(drawn.map((s) => String(c[`border-${s}-${part}`] || "").trim())).size > 1;
  return {
    drawn, all, first, has: drawn.length > 0,
    mixedWidth: differ("width"), mixedStyle: differ("style"),
    prop: (part) => (all ? `border-${part}` : `border-${first}-${part}`),
    writes: (part, v) => (all ? { [`border-${part}`]: v } : Object.fromEntries(drawn.map((s) => [`border-${s}-${part}`, v]))),
  };
}

/** A layer's own border declarations (inline), radius left out: what − takes away when the layer has any. */
export const ownBorder = (list = []) => [...new Set(list.map(([p]) => p).filter((p) => /^border(-(top|right|bottom|left))?(-(width|style|color))?$/.test(p)))];

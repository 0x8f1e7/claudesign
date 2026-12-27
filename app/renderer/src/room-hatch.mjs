// The room of a padding, a margin or a gap, hatched on the selected layer while its field is pointed at, has the keyboard or is dragged
//. The frame is only read (C8); the canvas draws it (canvas.js,
// room). The first half is pure: boxes in, boxes out, in the frame's px.

const SIDES = ["top", "right", "bottom", "left"], num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
export const ROOM_CSS = ["display", "direction", "writing-mode", "flex-direction", "flex-wrap", "justify-content", "align-content", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "rotate", "scale", ...SIDES.flatMap((s) => [`padding-${s}`, `margin-${s}`, `border-${s}-width`])];
export const KID_CSS = ["display", "position", ...SIDES.map((s) => `margin-${s}`)];

/** What a field's name asks for: { what: "padding", "margin" or "gap", sides }, or null for any other field. */
export function roomOf(name) {
  if (name === "Gap") return { what: "gap", sides: [] };
  const m = /^(Padding|Margin) (horizontal|vertical|top|right|bottom|left)$/.exec(name || "");
  return m && { what: m[1].toLowerCase(), sides: { horizontal: ["left", "right"], vertical: ["top", "bottom"] }[m[2]] || [m[2]] };
}
/** Where a grid's tracks begin in the room left over, and how much more there is between two: how, its justify-content or align-content. */
function tracksIn(how, free, n, rtl) {
  const [first, last = first] = String(how || "").trim().split(/\s+/), k = /^(left|right)$/.test(last) ? ((last === "right") !== rtl ? "end" : "start") : last;
  if (free < 0 && (first === "safe" || /^space-/.test(k))) return [0, 0];
  if (k === "center") return [free / 2, 0];
  if (/^(flex-)?end$/.test(k)) return [free, 0];
  if (k === "space-between") return [0, n > 1 ? free / (n - 1) : 0];
  return k === "space-around" ? [free / n / 2, free / n] : k === "space-evenly" ? [free / (n + 1), free / (n + 1)] : [0, 0];
}
/** The boxes to hatch: r, the layer's border box; c, its CSS in force (ROOM_CSS); kids, the boxes laid out in it, each { r, c } (KID_CSS).
 *  A room of 0 has none; a layer that is turned or flipped has none either, its box being the one around it. pairs: a gap between two layers,
 *  or two columns, says which (pair), so it is known again when the others have moved to another line. */
export function roomBoxes({ what, sides, pairs = false }, r, c, kids = []) {
  if (!r || !c || !/^(none|-?0deg)?$/.test(String(c.rotate || "").trim()) || /^(-\S+|\S+ -\S+)/.test(String(c.scale || "").trim())) return [];
  const out = [], put = (x, y, width, height, pair = null) => { if (width > 0 && height > 0) out.push(pairs && pair ? { x, y, width, height, pair } : { x, y, width, height }); };
  const strip = ([x, y, w, h], side, n) => (side === "top" ? put(x, y, w, n) : side === "bottom" ? put(x, y + h - n, w, n) : side === "left" ? put(x, y, n, h) : put(x + w - n, y, n, h));
  if (what === "margin") {
    for (const s of sides) { const n = num(c[`margin-${s}`]); if (n > 0) s === "top" ? put(r.x, r.y - n, r.width, n) : s === "bottom" ? put(r.x, r.y + r.height, r.width, n) : s === "left" ? put(r.x - n, r.y, n, r.height) : put(r.x + r.width, r.y, n, r.height); }
    return out;
  }
  const b = (s) => num(c[`border-${s}-width`]), p = (s) => num(c[`padding-${s}`]);
  const inside = [r.x + b("left"), r.y + b("top"), r.width - b("left") - b("right"), r.height - b("top") - b("bottom")];
  if (what === "padding") { for (const s of sides) strip(inside, s, p(s)); return out; }
  // A gap: every one at once. As [start, end] along the row (x) and across it (y), turned for a column.
  const [x, y, w, h] = [inside[0] + p("left"), inside[1] + p("top"), inside[2] - p("left") - p("right"), inside[3] - p("top") - p("bottom")];
  if (/grid/.test(c.display || "")) {
    const tracks = (v) => { const t = String(v || "").trim().split(/\s+/); return t.every((k) => /^\d*\.?\d+px$/.test(k)) ? t.map(parseFloat) : []; };
    const rtl = c.direction === "rtl", between = (list, gap, how, size, back, draw) => {
      const [start, more] = tracksIn(how, size - list.reduce((a, b) => a + b, 0) - gap * (list.length - 1), list.length, back); let at = start;
      list.slice(0, -1).forEach((t, i) => { at += t; draw(at, gap + more, `column ${i}`); at += gap + more; });
    };
    between(tracks(c["grid-template-columns"]), num(c["column-gap"]), c["justify-content"], w, rtl, (at, n, pair) => put(rtl ? x + w - at - n : x + at, y, n, h, pair)); // right to left, the first column is at the right
    between(tracks(c["grid-template-rows"]), num(c["row-gap"]), c["align-content"], h, false, (at, n) => put(x, y + at, w, n));
    return out;
  }
  if (!/flex/.test(c.display || "")) return out;
  const across = !/^column/.test(c["flex-direction"] || ""), [A, B, C, D] = across ? ["left", "right", "top", "bottom"] : ["top", "bottom", "left", "right"];
  const main = num(c[across ? "column-gap" : "row-gap"]), cross = num(c[across ? "row-gap" : "column-gap"]), spread = /space-(between|around|evenly)/.test(c["justify-content"] || "");
  const flat = kids.map((k, i) => ({ ...k, i })).filter((k) => k.r && k.c && k.c.display !== "none" && !/absolute|fixed/.test(k.c.position || "")).map(({ r: q, c: m, i }) => ({ i,
    from: (across ? q.x : q.y) - num(m[`margin-${A}`]), to: (across ? q.x + q.width : q.y + q.height) + num(m[`margin-${B}`]),
    top: (across ? q.y : q.x) - num(m[`margin-${C}`]), foot: (across ? q.y + q.height : q.x + q.width) + num(m[`margin-${D}`]) })).sort((a, k) => a.top - k.top);
  const lines = [];
  for (const k of flat) { // wrapped, a line begins where a box lies wholly under the line before it
    const last = lines.at(-1);
    if (last && (!/^wrap/.test(c["flex-wrap"] || "") || k.top < last.foot - 0.5)) { last.list.push(k); last.foot = Math.max(last.foot, k.foot); } else lines.push({ list: [k], top: k.top, foot: k.foot });
  }
  const [start, size] = across ? [y, h] : [x, w], lay = (a, b0, n, m, pair) => (across ? put(a, b0, n, m, pair) : put(b0, a, m, n, pair));
  for (const line of lines) {
    const list = line.list.sort((a, k) => a.from - k.from), [top, tall] = lines.length > 1 ? [line.top, line.foot - line.top] : [start, size];
    for (let i = 1; i < list.length; i++) lay(list[i - 1].to, top, spread ? list[i].from - list[i - 1].to : main, tall, [list[i - 1].i, list[i].i].sort((a, k) => a - k).join("-"));
  }
  for (let i = 1; i < lines.length; i++) across ? put(x, lines[i].top - cross, w, cross) : put(lines[i].top - cross, y, cross, h);
  return out;
}

/** The field of the panel whose room is shown: the one dragged, else the one pointed at, else the one with the keyboard.
 *  host: dragging() its name while one is dragged; read(room) the boxes of the selected layer, or null; draw(boxes) them, null for none.
 *  Gives again(): the panel was drawn again, or the layer moves under a drag. */
export function roomHatch(panel, host, win = window) {
  const doc = win.document; let pointed = null, shown = false, asked = 0, reading = false, more = false;
  const nameOf = (t) => { const f = t?.closest?.(".fld"); return f && panel.contains(f) && !f.classList.contains("off") ? f.dataset.field : null; };
  const now = () => roomOf(host.dragging() || pointed || nameOf(doc.activeElement));
  async function again() {
    const room = now(), mine = ++asked;
    if (!room) { if (shown) { shown = false; host.draw(null); } return; }
    if (reading) return void (more = true); // one read at a time: the last one asked is read next
    reading = true;
    let boxes = null;
    try { boxes = await host.read(room); } finally { reading = false; }
    if (now() && (mine === asked || host.dragging())) { shown = !!boxes?.length; host.draw(shown ? boxes : null); }
    if (more) { more = false; again(); }
  }
  const point = (name) => { if (name !== pointed) { pointed = name; again(); } };
  panel.addEventListener("pointerover", (e) => point(roomOf(nameOf(e.target)) ? nameOf(e.target) : null));
  panel.addEventListener("pointerleave", () => point(null));
  panel.addEventListener("focusin", again); panel.addEventListener("focusout", () => win.queueMicrotask(again));
  return { again };
}

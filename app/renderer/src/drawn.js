// Parts a design system's own script draws in the live screen (C15, owner 2026-12-16, "3, both" and "yes to all three";
// canvas-script-layers-ux.md). They are in no screen's markup, only in its frame: the probe lists them (frames.js, "drawn"),
// and the page shows them as read-only layers under the layer that holds them. This module is plain data only, no document,
// so Node can check it (app/check-script-layers.mjs --node).
//
// A part's address is the id of the nearest element of the markup above it (its holder) and then its place, child by child,
// from that holder down: "12.0" is the first child of the element with id 12, "12.0.2" the third child of that one. It is
// Baker's working data: never written into markup, a save, an export or a sync (D3).

export const ADDRESS = /^\d{1,9}(?:\.\d{1,4}){1,16}$/;
const TAG = /^[a-z][a-z0-9-]{0,40}$/i;
const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");

/** The holder's id of an address. */
export const holderOf = (a) => a.slice(0, a.indexOf("."));
/** The address one level up: a part's, or the holder's id. */
export const parentAddress = (a) => a.slice(0, a.lastIndexOf("."));
/** The address of the holder's own child that a part is, or is inside. */
export const topAddress = (a) => a.split(".").slice(0, 2).join(".");

/** The frame's answer, rebuilt as plain data, or null when it is not a list. Each part: { a: address, t: tag, svg, c: class,
 *  r: role, l: label for readers, ty: an input's type, alt, w: its own words, d: drawn (a box and seen), m: how many of the
 *  holder's children with a markup id come before it (a holder's own child only), k: an icon's children, by tag }. At most
 *  400, in the frame's order; a part whose parent was not listed before it is left out. */
export function cleanDrawn(list) {
  if (!Array.isArray(list)) return null;
  const out = [], seen = new Set();
  for (const p of list.slice(0, 400)) {
    if (!p || typeof p !== "object" || typeof p.a !== "string" || !ADDRESS.test(p.a) || seen.has(p.a) || typeof p.t !== "string" || !TAG.test(p.t)) continue;
    const up = parentAddress(p.a);
    if (up.includes(".") && !seen.has(up)) continue;
    seen.add(p.a);
    out.push({ a: p.a, t: p.t.toLowerCase(), svg: p.svg === true, c: str(p.c, 300), r: str(p.r, 40), l: str(p.l, 200), ty: str(p.ty, 20), alt: str(p.alt, 200), w: str(p.w, 200), d: p.d === true,
      m: Number.isInteger(p.m) && p.m >= 0 && p.m < 1e5 ? p.m : 0, k: Array.isArray(p.k) ? p.k.slice(0, 20).filter((x) => typeof x === "string" && TAG.test(x)).map((x) => x.toLowerCase()) : [] });
  }
  return out;
}

/** The parts by holder id, each holder's in the frame's order. */
export function byHolder(parts) {
  const out = new Map();
  for (const p of parts) { const id = holderOf(p.a); if (!out.has(id)) out.set(id, []); out.get(id).push(p); }
  return out;
}

/** A holder's children as the layers list shows them, in the live document's order: markup [{ at }], where at is the place,
 *  among the holder's element children in the markup, of the child it is or is inside; drawn [{ m }], as cleanDrawn has it.
 *  Each list is in document order already; at the same place, the drawn part comes first (it is before that markup child). */
export function inOrder(markup, drawn) {
  const out = [];
  let i = 0;
  for (const d of drawn) { while (i < markup.length && markup[i].at < d.m) out.push(markup[i++]); out.push(d); }
  return out.concat(markup.slice(i));
}

/** What the list is drawn from: the same parts read again change nothing. */
export const sigOf = (parts) => JSON.stringify(parts);

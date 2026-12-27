// What is typed in a number field, read: one number, or
// a sum: + - * / x × ÷ and brackets, a decimal comma, units kept. Pure: no page, no eval; app/check-number-fields-node.mjs runs it.
//   “16+4”   a sum of what is typed.
//   “+4”     nothing before the sign: from the value there. “-4” is one number, minus four, always.
//   “Mixed+10”, over several layers: from each one's own value. “Mixed-10” takes ten off each.
// A bare number after the value there counts in its unit, as ↑ and ↓ step it (“+4” on 50% is 54%). Typed in full, a bare number
// has the field's own unit: % for an opacity, ° for a rotation, px for the rest, so “50%+8” on a width is two units: refused.

const UNIT = "px|%|em|rem|vw|vh|vmin|vmax|ch|fr|deg|°";
const unitOf = (u) => (u || "").toLowerCase().replace("°", "deg");
/** What was typed in a number field, read as Figma reads it: a decimal comma is a dot ("1,5"), "143." is 143, a unit typed
 *  is kept ("50%", "2rem"; "°" is deg). { n, unit } with unit "" when none was typed, or null when it is not one number. */
export function typedNumber(text) {
  const m = new RegExp(`^([+-]?)(\\d*)(?:[.,](\\d*))?\\s*(${UNIT})?$`, "i").exec(String(text ?? "").trim());
  if (!m || (!m[2] && !m[3])) return null;
  return { n: Number(`${m[1]}${m[2] || "0"}.${m[3] || "0"}`), unit: unitOf(m[4]) };
}

/** A sum, worked out: { n, unit, own }, own when it starts from the value there; { bad } when it is a sum and can't be worked out
 *  (“16+”, “16/0”), { units } when it can't for its two units; null when it is no sum: CSS then has its say (“10px/5px” is a
 *  corner's two radii). now: the value there as a number, or null when it is none (Auto): the sum is then read only for whether
 *  it is one. */
export function sumOf(text, now = null, bare = "px") {
  const s = String(text ?? "").trim(), parts = [];
  if (!s || s.length > 100) return null;
  for (let at = 0; at < s.length; ) {
    const m = new RegExp(`\\s*(?:(\\d+(?:[.,]\\d*)?|[.,]\\d+)\\s*(${UNIT})?|(mixed)|([-+*/x×÷()]))`, "iy");
    m.lastIndex = at;
    const [all, num, unit, mixed, sign] = m.exec(s) || [];
    if (!all) return null; // a letter or a mark no sum has
    parts.push(num ? { n: Number(num.replace(",", ".")), u: unitOf(unit) } : mixed ? { own: true } : { sign: { x: "*", X: "*", "×": "*", "÷": "/" }[sign] || sign });
    at += all.length;
  }
  if (!parts.some((p) => p.sign)) return null; // “12px 16px”, “Mixed”
  if (/^[+*/]$/.test(parts[0].sign || "")) parts.unshift({ own: true });
  const own = parts.some((p) => p.own), there = now || { n: 1, unit: parts.find((p) => p.u)?.u || "" };
  const base = own ? there.unit || bare : bare;
  let i = 0, bad = false, units = false, css = false;
  const next = (...signs) => (parts[i] && signs.includes(parts[i].sign) ? parts[i++].sign : null);
  const one = (signed = true) => {
    if (signed && next("-")) { const v = one(false); return { n: -v.n, u: v.u }; }
    if (next("(")) { const v = sum(); if (!next(")")) bad = true; return v; }
    const p = parts[i++];
    if (p?.own) return { n: there.n, u: there.unit };
    if (!p || p.sign) { bad = true; return { n: 0, u: "" }; }
    return { n: p.n, u: p.u };
  };
  const times = () => {
    let a = one();
    for (let sign; !bad && (sign = next("*", "/")); ) {
      const b = one();
      if (b.u && (a.u || sign === "/")) css = true; // a unit by a unit is no length
      if (sign === "/" && !b.n) bad = true;
      a = { n: sign === "*" ? a.n * b.n : a.n / b.n, u: a.u || b.u };
    }
    return a;
  };
  function sum() {
    let a = times();
    for (let sign; !bad && (sign = next("+", "-")); ) {
      const b = times();
      if ((a.u || base) !== (b.u || base)) units = true;
      a = { n: sign === "+" ? a.n + b.n : a.n - b.n, u: a.u || b.u };
    }
    return a;
  }
  const v = sum();
  if (bad || i < parts.length) return { bad: true, own };
  if (units) return { units: true, own };
  return css ? null : { n: v.n, unit: v.u, own };
}

/** Two decimals at most, half away from zero, as the panel's number rule (app.js dec): what a sum gives is what the field shows. */
const two = (n) => (Math.sign(n) * Math.round(Math.abs(n) * 100 * (1 + 1e-12))) / 100 || 0;
/** What was typed, for one field of one layer. now: the value it shows, set or in force; bare: the unit a bare number has there;
 *  floor: it can't go below 0; always: typed over Mixed, so for every layer, one already at that value too. Gives { v } to write
 *  (as typed when it is no sum), { v: null } when a number or a sum comes to the value shown (V11: Hug stays Hug), or { why } when
 *  nothing can be written: "number", "units", "below", "auto" or "none" (a max not set). A unit typed where the field shows none
 *  is a choice, and is written (“143px” on Hug is Fixed). */
export function readNumber(text, { now = "", bare = "px", floor = false, always = false } = {}) {
  const typed = typedNumber(text), there = typedNumber(now);
  const same = (n, unit) => !!there && n === two(there.n) && (unit === there.unit || (!unit && there.unit === bare));
  if (typed && !/^\s*\+/.test(text)) return floor && typed.n < 0 ? { why: "below" } : { v: !always && same(typed.n, typed.unit) ? null : text };
  const s = sumOf(text, there, bare);
  if (!s) return { v: text };
  if (s.bad) return { why: "number" };
  if (s.units) return { why: "units" };
  if (s.own && !there) return { why: /^(auto|none)$/i.exec(String(now).trim())?.[0].toLowerCase() || "number" };
  const n = two(s.n);
  if (!Number.isFinite(n) || /e/.test(String(n))) return { why: "number" };
  if (floor && n < 0) return { why: "below" };
  return { v: (s.own || !always) && same(n, s.unit) ? null : `${n}${s.unit}` };
}

/** Why what was typed wasn't written (F6, W1). token, auto and none: how many of the selected layers were left, of how many. */
const left = (what) => (n, of) => (of === 1 ? `This layer ${what[0]}, so it wasn’t changed.` : n === 1 ? `1 of ${of} layers ${what[0]}, so it wasn’t changed.` : `${n} of ${of} layers ${what[1]}, so they weren’t changed.`);
export const NUMBER_SAYS = {
  number: (typed) => `“${typed}” is not a number; nothing was changed.`,
  units: (typed) => `“${typed}” mixes two units; nothing was changed.`,
  below: (field) => `${field} can’t go below 0; nothing was changed.`,
  token: left(["uses a token here", "use a token here"]),
  may: left(["may use a token here", "may use a token here"]), // the frame can’t tell which (panel-tokens-rest-ux.md §7)
  // One layer, n of the field's sides or corners with a token; the way out in the words of the row's own button (“Padding: each side”, “Independent corners”), when they aren’t open already.
  // may: of one of them the frame can’t tell.
  among: (n, of, what, open, may = false) => `${n === 1 ? `One of these ${what}s ${may ? "may use" : "uses"} a token` : `${n < of ? "Some of these" : "These"} ${what}s ${may ? "may use" : "use"} tokens`}, so nothing was changed. ${open ? "Change" : `Open ${what === "side" ? "each side" : "independent corners"} to change`} them one by one.`,
  // One layer whose field shows no chip: a gap on Auto over a token, and Inspect's.
  typed: (field, token) => `${field} is the token ${token}. Detach it to type a value.`,
  gone: (field) => `${field} has changed since then, so nothing was detached.`, // the toast’s Detach, pressed after another change
  tokens: "Each of these layers uses a token here. Detach it on each layer to type a value.",
  mayType: (field) => `${field} may come from a token. Detach it to type a value.`,
  mays: "Each of these layers may use a token here. Detach it on each layer to type a value.",
  mayMove: (axis) => `${axis} may come from a token. Detach it to move the layer.`, // on the canvas, and by the align buttons
  auto: left(["is on Auto here", "are on Auto here"]),
  none: left(["has no max here", "have no max here"]),
  frame: (side, typed) => `${side} takes a whole number from 40 to 4000; “${typed}” was not used.`, // a drawn frame's own, as the server takes it
};
/** What is said when some of several layers were left as they are: whys, the reason of each one left; of, how many layers there are. */
export function leftSays(whys, of) {
  if (of > 1 && whys.length === of && /^(token|may)$/.test(whys[0]) && new Set(whys).size === 1) return NUMBER_SAYS[`${whys[0]}s`];
  return ["token", "may", "auto", "none"].map((why) => [why, whys.filter((w) => w === why).length]).filter(([, n]) => n).map(([why, n]) => NUMBER_SAYS[why](n, of)).join(" ");
}
/** Whether a token may be behind a value the frame can’t tell the source of: its answer names none and has no text. named: its answer (tokensOf). */
export const mayCome = (named, prop) => { const r = named?.values?.[prop]; return !!r && !r.names.length && !r.text; };
/** A layer that keeps the token of its size where it is placed freely (made Absolute, dropped in a free parent) takes the token's size: what is
 *  said when that isn't the size it was drawn at, by more than half a px ("" when none is). layers: for each, its sizes on a token,
 *  [{ field: "Width" or "Height", token, was, now }] in px; one that wasn't measured (was or now not a number) is not said. */
export function keptSizeWords(layers) {
  const changed = layers.map((sizes) => sizes.filter((s) => Number.isFinite(s.was) && Number.isFinite(s.now) && Math.abs(s.now - s.was) > 0.5)).filter((sizes) => sizes.length);
  if (changed.length > 1) return `${changed.length} layers keep a token for their size and changed size.`;
  return (changed[0] || []).map((s) => `${s.field} keeps its token ${s.token} and is now ${two(s.now)}.`).join(" ");
}
/** A layer placed freely with a token that wasn't in use: on its size (it filled, started from a basis, or was inline), whose drawn size is kept, or
 *  on a side (a right beside a left, or any side with no offset at all). The token goes. layers: [{ field, token, was, own }] each; own: the
 *  layer's own token, else a class's, which stays written there, over-ruled. */
const unused = (what, stay) => (layers) => {
  const some = layers.filter((list) => list.length);
  if (some.length > 1) return `${some.length} layers had a token for their ${what} that wasn’t in use. They ${stay} ${some.flat().every((s) => s.own) ? "and the token is gone" : "without it"}.`;
  return (some[0] || []).map((s) => `${s.field} stays ${two(s.was)}; the token ${s.token}${s.own ? ", which wasn’t in use, is gone." : " wasn’t in use and still isn’t."}`).join(" ");
};
/** Such tokens, gone because a size was typed or chosen in their place. tokens: their names, one for each layer; the same one twice is said once. */
export const goneSizeWords = (tokens) => {
  const names = [...new Set(tokens)];
  return names.length > 2 ? `${names.length} tokens that weren’t in use are gone.` : names.length === 2 ? `The tokens ${names[0]} and ${names[1]}, which weren’t in use, are gone.` : `The token ${names[0]}, which wasn’t in use, is gone.`;
};
export const unusedSizeWords = unused("size", "keep their size"), unusedPlaceWords = unused("position", "stay in place");
/** A layer made Absolute whose X or Y may have come from a token the frame can't name: its number is written. layers: [{ field, now }] each. */
export function mayPlacedWords(layers) {
  const placed = layers.filter((sides) => sides.length), [one, two_] = placed[0] || [], stays = (s) => `${s.field} stays ${two(s.now)}`;
  if (placed.length > 1) return `${placed.length} layers may have had a token for their position. They stay in place, by numbers now.`;
  return !one ? "" : two_ ? `${stays(one)} and ${stays(two_)}, now as numbers. They may have come from tokens.` : `${stays(one)}, now as a number. It may have come from a token.`;
}
/** A layer made Absolute whose X or Y was on a token that would draw it elsewhere, or on a right or bottom one: its number is written instead.
 *  layers: [{ field, token, now }] each. */
export function placedWords(layers) {
  const placed = layers.filter((sides) => sides.length);
  if (placed.length > 1) return `${placed.length} layers had a token for their position. They stay in place, by numbers now.`;
  return (placed[0] || []).map((s) => `${s.field} stays ${two(s.now)}, now as a number in place of the token ${s.token}.`).join(" ");
}

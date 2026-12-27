// Which layer of another state is this one, when Baker is sure of it (the coordinator, 2026-12-26; found fault: a change in the
// default landed on another, alike layer of another state). The name alone (data-layer) is no proof: one made from a layer's place
// and one carried from a copy look the same, and a like layer put in before it takes the place's name. So how it reads decides, measured
// on real screens: the only layer that reads so in both states is that one, however many layers
// either state has, unless its name there, carried from a copy, says it is another. One of several alike is known by its place: at each step from
// the top, both states have as many elements of its kind side by side (the kind a name is made from: tag and first class).
//
// Nothing here reads the page or writes to it (keepNames writes on the copy it is given). The words are ux's
// (canvas-follow-unsure-ux.md), all in one place.

const LAYER = "data-layer";
const plain = (v) => v.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&");
const kindOf = (n) => `${n.localName}.${n.classList[0] || ""}`;
/** The kind an element had, from its markup as it was (a change can give it another first class). */
const kindIn = (html) => { const [, tag = "", attrs = ""] = /^<([^\s>/]+)((?:\s+[^\s=>]+(?:="[^"]*")?)*)/.exec(html) || []; return `${tag}.${plain(/\sclass="([^"]*)"/.exec(attrs)?.[1] || "").trim().split(/\s+/)[0]}`; };
/** How a layer reads, names aside: what a designer would call the same. */
export const reads = (html) => html.replace(/ data-layer="[^"]*"/g, "");

/** The name a layer without one is given at an open, from where it stands (app.js stampLayers and hashId; check-state-match-node.mjs holds the two alike). */
const hashId = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).padStart(6, "0").slice(-6); };
/** Is this layer's name only the one its place gives? Then it says nothing of which layer it is. slug: its screen's (slugOf). */
export function namedByPlace(el, slug) {
  const way = [];
  for (let n = el; n && n.localName !== "body"; n = n.parentElement) way.unshift(`${kindOf(n)}:${[...n.parentElement.children].filter((x) => kindOf(x) === kindOf(n)).indexOf(n)}`);
  return [0, 1, 2].some((i) => hashId(`${slug}|${way.join("/")}|${i}`) === el.getAttribute(LAYER)); // the second or third where that name was taken
}

/** One screen as it is matched, read once. el and was: the layer just changed, and its markup before; nothing outside it changed. */
export function sideOf(doc, el = null, was = "") {
  const kinds = new WeakMap(), tags = new Map(), kind = (n) => (n === el ? kindIn(was) : kindOf(n)), words = (n) => reads(n === el ? was : n.outerHTML);
  let names = null;
  return { doc, words,
    named(id) { if (!names) { names = new Map(); for (const n of doc.querySelectorAll(`[${LAYER}]`)) if (!names.has(n.getAttribute(LAYER))) names.set(n.getAttribute(LAYER), n); } return names.get(id) || null; },
    /** The children of p of n's kind (n of the other screen: kind given). */
    alike(p, k) { let of = kinds.get(p); if (!of) { of = new Map(); for (const c of p.children) { const x = kind(c); if (!of.has(x)) of.set(x, []); of.get(x).push(c); } kinds.set(p, of); } return of.get(k) || []; },
    kind,
    /** Every element of that tag that reads so. */
    reading(tag, text) { let of = tags.get(tag); if (!of) { of = new Map(); for (const n of doc.querySelectorAll(tag)) { const w = words(n); if (!of.has(w)) of.set(w, []); of.get(w).push(n); } tags.set(tag, of); } return of.get(text) || []; } };
}
/** The match of n, a layer of the screen `here`, in the state `there` (sideOf each). slug: the screen's. places: kept from one n to the next of the same two.
 *  → { el: the layer there; known: it stands at the same place, by the same name; sure: a change may follow into it; why: "" (sure, or nothing
 *  there is this one), "differs" (it isn't the same there), "unsure" (others are just like it, here or there: like, the ones there), "alone" (one
 *  there reads so, and no other here or there, but by another name, and its own isn't there: like, that one) }. */
export function matchOf(here, there, n, slug, places = new Map()) {
  const at = placeOf(here, there, n, places), id = n.getAttribute(LAYER), named = id ? there.named(id) : null, text = here.words(n);
  const found = (el, more) => ({ el, known: false, sure: false, why: "", like: [], ...more });
  if (named && named === at && there.words(named) === text) return found(named, { known: true, sure: true }); // the most common, and the quickest: no other layer is read
  const { like, only, sure } = onlyOne(here, there, n, slug);
  if (sure) return found(only, { known: only === at, sure: true });
  // What stands at its place, by a name that is only the place's, may be another one: as many beside n read as it does, so each of those there has its
  // own here (the default's Coffee at the place of a red Tea, the state's own Coffee beside it); or as many beside it read as n does, so each of those
  // here has its own there (the last of [Tea red, Coffee, Coffee], at the place of Tea in [Coffee, Coffee, Tea]). Counted among siblings, not over the screen.
  const beside = (side, el, of, words) => side.reading(named.localName, words).filter((x) => x.parentElement === el.parentElement && side.kind(x) === of).length;
  const taken = () => { const words = there.words(named), kind = here.kind(n), its = there.kind(named); return (beside(here, n, kind, words) >= beside(there, named, its, words) || beside(there, named, its, text) >= beside(here, n, kind, text)) && namedByPlace(named, slug); };
  const mine = named && named === at && taken() ? null : named;
  if (named && (mine === at || !like.length || only)) return found(mine, { known: !!mine && mine === at, why: "differs" }); // only: it reads so, but a name says it is another
  return like.length ? found(mine, { why: only ? "alone" : "unsure", like }) : found(null);
}
const single = (list) => (list.length === 1 ? list[0] : null);
/** The layers there that read as n does (like), the one when it is alone in both states (only), and whether it is n (sure): its name there is n's, or
 *  says nothing, being its place's; unless n's own name stands on another layer there, carried: then that one is n, changed. */
function onlyOne(here, there, n, slug) {
  const text = here.words(n), like = there.reading(n.localName, text), only = single(like) && single(here.reading(n.localName, text)) ? like[0] : null, id = n.getAttribute(LAYER), name = only?.getAttribute(LAYER), named = id ? there.named(id) : null;
  return { like, only, sure: !!only && (name === id || ((!name || namedByPlace(only, slug)) && (!named || named === only || namedByPlace(named, slug)))) };
}
/** Where n stands in the other state: the same steps from the top, each with as many elements of that kind side by side; or null. */
function placeOf(here, there, n, places) {
  if (!n || n === here.doc.body) return n && there.doc.body;
  if (!places.has(n)) {
    const up = placeOf(here, there, n.parentElement, places), k = here.kind(n), mine = up && here.alike(n.parentElement, k), theirs = up && there.alike(up, k);
    places.set(n, up && mine.length === theirs.length ? theirs[mine.indexOf(n)] : null);
  }
  return places.get(n);
}
/** The same, of one layer alone: el in doc, another state's document. */
export const matchIn = (doc, el, was = el.outerHTML, slug = "") => matchOf(sideOf(el.ownerDocument, el, was), sideOf(doc), el, slug);

/** A copy of the default's layer about to take a state's layer's place: the state's layers keep their own names, as a comment, the file's CSS and a
 *  request know them by it. names: Map(a name in the copy → the state's own for that layer, or null where it has none). A layer the copy brings that the
 *  state hasn't keeps its name, unless another layer there has it. gone: the state's layer it replaces. Returns whether some are left without one. */
export function keepNames(copy, gone, names) {
  const all = [copy, ...copy.querySelectorAll(`[${LAYER}]`)].filter((n) => n.hasAttribute(LAYER)), taken = new Set([...names.values()].filter(Boolean)), doc = gone.ownerDocument;
  let bare = false;
  for (const n of all) {
    const id = n.getAttribute(LAYER), other = !names.has(id) && doc.querySelector(`[${LAYER}="${id}"]`), to = names.has(id) ? names.get(id) : taken.has(id) || (other && !gone.contains(other)) ? null : id;
    if (to) n.setAttribute(LAYER, to); else { n.removeAttribute(LAYER); bare = true; }
  }
  return bare;
}
/** For keepNames, at Reset: the default's layer takes the place of the state's, which differs. What is the same in both keeps the state's name: where
 *  Baker is sure (matchOf), and, as both layers are known to be one, what reads so once in each of them, unless its own name is in the state's already. */
export function namesWithin(from, gone, slug) {
  const base = sideOf(from.ownerDocument), here = sideOf(gone.ownerDocument), places = new Map(), names = new Map(), once = (side, box, n, text) => { const all = side.reading(n.localName, text).filter((x) => box.contains(x)); return all.length === 1 ? all[0] : null; };
  for (const n of from.querySelectorAll(`[${LAYER}]`)) {
    const id = n.getAttribute(LAYER), m = matchOf(base, here, n, slug, places), text = base.words(n), own = here.named(id);
    const el = m.sure ? m.el : own && gone.contains(own) ? null : once(base, from, n, text) && once(here, gone, n, text);
    if (el && el !== gone && gone.contains(el)) names.set(id, el.getAttribute(LAYER));
  }
  return names;
}
/** For keepNames, after a change that follows: the state's layer read as the default's did (was), so each layer in it is the one in the same order. */
export function namesBy(was, twin) {
  const box = twin.ownerDocument.createElement("template"); // inert: nothing in it is drawn or loaded
  box.innerHTML = was;
  const theirs = [twin, ...twin.querySelectorAll("*")], names = new Map();
  [...box.content.querySelectorAll("*")].forEach((n, i) => { if (n.hasAttribute(LAYER)) names.set(n.getAttribute(LAYER), theirs[i]?.getAttribute(LAYER) || null); });
  return names;
}

const quoted = (names) => names.map((n) => (typeof n === "string" ? `“${n}”` : `“${n.state}” on ${n.of}`));
const listed = (names) => (names.length < 2 ? names[0] || "" : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
/** The states, named: four or more as three and the rest's number (all: every one). */
export const statesNamed = (states, all = false) => { const more = states.length - 3; return all || more < 1 ? listed(quoted(states)) : `${quoted(states.slice(0, 3)).join(", ")} and ${more} more ${more === 1 ? "state" : "states"}`; };
/** The states of a change over two screens, each as it is said: its name, and which screen's it is where another one said has the same name
 *  (Canvas's ruling, 2026-12-26). list: [{ screen, state }], as nameOf has them. statesNamed and unlikeSaid take both kinds. */
export const statesCalled = (list) => list.map(({ screen, state }) => (list.filter((x) => x.state === state).length > 1 ? { state, of: screen } : state));
/** The most characters the toast shows in two lines, with its Show button. From styles.css, #toast: 560px at the most, 14px of padding on each side,
 *  10px to the button and 42 of it leave 480 for the words, which are 12px in the system's font: 5.45px a character, over such sentences (San
 *  Francisco's own widths). That is 176 in two full lines, less what a line loses where it breaks. In a narrow window it is more lines. */
export const TWO_LINES = 170;
/** What is said over two screens when not all states have the same reason: a sentence for each reason, with its states, while two lines hold them;
 *  else the one sentence for them all, and those in the tooltip. each, all: unlikeSaid's; first: what stands before them. */
export function unlikeByReason(each, all, first = "") {
  const text = each.map((s) => s.text).join(" "), whole = each.map((s) => s.title || s.text).join(" ");
  return (first + text).length > TWO_LINES ? { text: all.text, title: whole } : { text, title: whole === text ? "" : whole };
}
/** The states a change didn't follow into, and why: { text, title: every state named, when text leaves some out }. states: their names as the
 *  designer reads them (or statesCalled's); whys: the reasons met (matchOf's); layers: how many of several selected layers missed one (0: one layer); whole: the screen
 *  itself. how: "added" or "moved" by hand, or "set" to Absolute with the layer around it (§3a): it is that one that missed; layers: how many were
 *  put there, around: how many layers around them missed. In a request's answer,
 *  names: its layers', as the Layers panel has them, and more: how many beside them; of: the screen's. */
export function unlikeSaid({ states, whys, layers = 0, whole = false, how = "", around = 1, names = [], more = 0, of = "" }) {
  if (how) {
    const them = layers > 1, what = them ? "them" : "it", more = around > 1;
    const place = whys.every((w) => w === "differs") ? `the ${more ? "layers" : "layer"} around ${what} ${more ? "aren’t" : "isn’t"} the same there.` : how === "set" ? `Claudesign can’t tell which layer is around ${what} there.` : `Claudesign can’t tell which layer ${them ? "they go" : "it goes"} in there.`;
    const put = (all) => `Not ${how === "set" ? "changed" : how} in ${statesNamed(states, all)}: ${place}${how === "added" ? ` Copy ${what} and paste ${what} there.` : ""}`; // else the state has it already, and a paste would give it two
    return { text: put(false), title: states.length > 3 ? put(true) : "" };
  }
  const why = whys.length > 1 ? "both" : whys[0], many = names.length + more > 1, it = more ? `${names.join(", ")} and ${more} more ${more === 1 ? "layer" : "layers"}` : listed(names) || "this layer";
  const said = whole ? (states.length > 1 ? "those states have changes of their own." : "that state has changes of its own.")
    : layers ? `${layers} of these layers ${why !== "differs" ? "couldn’t be matched there." : layers === 1 ? "isn’t the same there." : "aren’t the same there."}`
    : why === "both" ? `${it} couldn’t be matched there.` : why === "differs" ? `${it} ${many ? "aren’t" : "isn’t"} the same there.`
    : why === "alone" ? `Claudesign isn’t sure the ${many ? "layers" : "layer"} like ${names.length ? it : "it"} there ${many ? "are the same ones" : "is the same one"}.`
    : `Claudesign can’t tell ${it} from others like ${many ? "them" : "it"}.`;
  const at = of && ` of ${of}`;
  return { text: `Not changed in ${statesNamed(states)}${at}: ${said}`, title: states.length > 3 ? `Not changed in ${statesNamed(states, true)}${at}: ${said}` : "" };
}
const MOST = 3; // names in a line, and lines in an answer (ux, canvas-follow-unsure-ux.md §3)
/** The same, as an answer's lines: { lines, all: every single line, when lines leaves some out }. list: [{ of: the default's file, layer, name, whole,
 *  missed: [{ file, why }] }], in the order they were changed; nameOf: a file's { screen, state }; several: the answer changed more than one screen,
 *  so each line says which. Layers with the same states and reason share a line; past three lines, one counts them for each screen; past three
 *  screens, one for them all. */
export function unlikeInAnswer(list, nameOf, several = false) {
  const byScreen = new Map(), named = (files) => files.map((f) => nameOf(f).state), layersIn = (us) => new Set(us.map((u) => `${u.of}|${u.layer}`)).size, counted = (n) => `${n} ${n === 1 ? "layer" : "layers"}`;
  for (const u of list) if (u.missed.length) { if (!byScreen.has(u.of)) byScreen.set(u.of, []); byScreen.get(u.of).push(u); }
  const screens = [...byScreen].map(([file, mine]) => {
    const of = several ? nameOf(file).screen : "", rows = new Map();
    for (const u of mine) {
      const files = u.missed.map((x) => x.file), whys = [...new Set(u.missed.map((x) => x.why))], key = JSON.stringify([files, !!u.whole, whys.length > 1 ? "both" : whys[0]]);
      if (!rows.has(key)) rows.set(key, { files, whys, whole: !!u.whole, layers: [] });
      rows.get(key).layers.push(u);
    }
    const lines = [...rows.values()].sort((a, b) => b.whole - a.whole).map((r) => {
      if (r.whole) return unlikeSaid({ states: named(r.files), whys: r.whys, whole: true, of }).text;
      const names = [...new Set(r.layers.map((u) => u.name || "this layer"))].slice(0, MOST), more = layersIn(r.layers.filter((u) => !names.includes(u.name || "this layer"))); // two layers of one name are said by it once
      return unlikeSaid({ states: named(r.files), whys: r.whys, names, more, of }).text;
    });
    return { lines, short: () => (lines.length < 2 ? lines[0] : unlikeSaid({ states: named([...new Set(mine.flatMap((u) => u.missed.map((x) => x.file)))]), whys: ["differs", "unsure"], names: [counted(layersIn(mine))], of }).text) };
  });
  const all = screens.flatMap((s) => s.lines);
  if (all.length <= MOST) return { lines: all, all: [] };
  return { all, lines: screens.length > MOST ? [`Not changed in some states: ${counted(layersIn(list.filter((u) => u.missed.length)))} on ${screens.length} screens couldn’t be matched there.`] : screens.map((s) => s.short()) };
}
/** Before it, when the change did follow into others. */
export const alsoShort = (n) => `Also changed in ${n} other ${n === 1 ? "state" : "states"}.`;

// Components made in a file, and their linked instances (Pages, step 3; PLAN.md "Pages in a file").
//
// A component is one of the file's frames, given a name. An instance of it, in a screen or another frame, is the
// component's markup written out in full, so a screen still renders alone, exports and syncs as it always did. It has two
// forms, and both are read:
//
//   the layer form (owner, 2026-12-17, C19, as Figma's): the component's one top element is the instance itself, with no
//   element around it, so the screen's own CSS (a child rule such as `.app>.bar`) keeps matching it (D2):
//   <nav class="bar" data-bk-instance="TabBar" data-layer="fq4pqm" data-bk-of="r00t01" data-bk-overrides='{…}'>
//     …the component's top element's children, each element with data-bk-of…
//   </nav>
//   Its data-bk-of is its key in the component (Q-d, file structure as D3's sub-line says), which also tells it from a wrap.
//
//   the wrapped form, before: a <div> around the component's body. A component with several top elements keeps it (Q-a):
//   <div data-bk-instance="ProgramBlock" data-bk-overrides='{"k2x9qa":{"text":"50.000 đ"}}'>
//     …the component's body, each element with data-bk-of="<the component's layer id>"…
//   </div>
//
// The keys are the same in both forms, so data-bk-overrides means the same in each. A screen's layer ids (data-layer) are
// unique in it, so an instance's elements carry none: the instance is one layer of the screen, and data-bk-of says which
// element of the component each one is: a layer by its id, any other element by the nearest layer around it and its place
// under it ("k2x9qa.0.1"). What the designer (or a model) changed on an instance is an override, kept by that key: the text of
// an element that holds only text ({ text } or { lines }), its style declaration by declaration ({ style: { name: value, or null
// for one taken away } }), its classes name by name ({ classes: { add, remove } }) and its other attributes ({ attrs }) (owner,
// 2026-12-17, Q1, as Figma's: an instance's fill changed still takes the component's later padding). A whole attrs.style or
// attrs.class, as kept before or written by a model, still applies, and is written back by name at the next write-out. Where an
// instance sits in its screen (position, margin, flex…) is never an override. When the component is saved, every instance is
// written out again from it, its overrides put back.
//
// A component's texts are layers with ids of their own (owner, 2026-12-05, D1): an instance written before had their old keys
// (by place, "k2x9qa.0.1"); they are read as the new ones (rekey), so no override is lost. A text's override is its words,
// line breaks included: { text } for one line, { lines: [...] } for several, a <br> between each (D3).
//
// A model places an instance by writing <div data-bk-instance="Name"></div> (owner, 2026-12-02), and Baker fills it. By hand:
// Edit component, and Detach (the instance becomes plain markup).

import { ruleLayer } from "./layers.js";
import { plainName, plainValue, takesWords } from "./strip-code.mjs"; // which names, values and words an override may put on (one rule with the gates)

export const INSTANCE = "data-bk-instance";
export const OF = "data-bk-of";
export const OVERRIDES = "data-bk-overrides";
// The variant an instance shows of a component made in the file (canvas-free-variants-spec.md §4.5; owner, 2026-12-19, Q-A: the
// file's own structure, in D3's list): its value's name; none is the default. Part of the tie, so every write-out keeps it, it is
// never an override (data-bk-*), and Detach takes it away.
export const VARIANT = "data-bk-variant";
// The instance is of the file's design system, not of a frame of the file (canvas-ds-library-contract.md §2, 3C; owner, 2026-12-20,
// "yes to all, take the recommendations"): "system" fills and follows it only from the file's copy of that component. Part of the
// tie as data-bk-variant is: never an override, carried by every write-out, right after data-bk-instance; Detach takes it away.
export const SRC = "data-bk-src";
const LAYER = "data-layer";
export const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]{0,39}$/;

const ownAttr = (name) => { const k = String(name).toLowerCase(); return k !== LAYER && !k.startsWith("data-bk-"); };
/** Text, and line breaks: what an override of an element's words may change. Any other element inside keeps it the component's. */
export const onlyText = (el) => [...el.children].every((c) => c.localName === "br");
/** Its words, a string a line ([""] when empty). */
const linesOf = (el) => { const out = [""]; for (const n of el.childNodes) { if (n.nodeType === 3) out[out.length - 1] += n.data; else if (n.nodeType === 1 && n.localName === "br") out.push(""); } return out; };
const putLines = (el, lines) => { const doc = el.ownerDocument; el.replaceChildren(...lines.flatMap((l, i) => [...(i ? [doc.createElement("br")] : []), ...(l ? [doc.createTextNode(l)] : [])])); };
const LINES_MAX = 200;
// An override is written by a model too: none of what Baker refuses in a model's markup (app.js vet).
const safe = (name, value) => !/^on|^srcdoc$/i.test(name) && !(/^(href|src|action|formaction|xlink:href)$/i.test(name) && /^\s*(javascript|vbscript):/i.test(String(value)));
// An override per CSS declaration and per class name (owner, 2026-12-17, Q1 of ux's instance root ruling, as Figma's): { style:
// { "background-color": "var(--x)", padding: null }, classes: { add: [...], remove: [...] } }, so the component's other declarations
// and classes keep following. A whole `attrs.style` or `attrs.class` (what was kept before, and what a model may write) is put
// back first, whole, as it always was; these go on top of it.
/** A style attribute's declarations, in order: property (lower case) → value. A ; inside quotes or brackets is a value's. */
export function declarationsOf(text) {
  const out = new Map();
  let depth = 0, quote = "", from = 0;
  const take = (part) => { const i = part.indexOf(":"); if (i > 0) { const k = part.slice(0, i).trim().toLowerCase(), v = part.slice(i + 1).trim(); if (k && v) { out.delete(k); out.set(k, v); } } };
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (i === text.length || (c === ";" && !depth && !quote)) { take(text.slice(from, i)); from = i + 1; }
    else if (quote) { if (c === quote && text[i - 1] !== "\\") quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
  }
  return out;
}
const PROPERTY = /^(--)?[a-z][a-z0-9-]*$/;
// Where an instance sits in its screen, as Figma's instance position (ux's instance root ruling, 2026-12-17, 2): written on
// its own element as any layer's (C13), never an override: never compared, never reset, kept through every write-out.
const PLACE = /^(position|left|top|right|bottom|inset(-.+)?|margin(-.+)?|flex|flex-grow|flex-shrink|flex-basis|align-self|justify-self|order|grid-area|grid-(row|column)(-start|-end)?|z-index)$/;
export const isPlace = (name) => PLACE.test(name);
/** What a style changes on another, declaration by declaration: a value set, or null for one taken away. place: leave out
 *  where the element sits. */
function styleDiff(now, then, place = false) {
  const a = declarationsOf(now), b = declarationsOf(then), out = {}, keep = (k) => !(place && PLACE.test(k));
  for (const [k, v] of a) if (keep(k) && b.get(k) !== v) out[k] = v;
  for (const k of b.keys()) if (keep(k) && !a.has(k)) out[k] = null;
  return out;
}
/** What a class list changes on another: the names added and taken away, or null. */
function classDiff(now, then) {
  const a = now.split(/\s+/).filter(Boolean), b = then.split(/\s+/).filter(Boolean), add = a.filter((n) => !b.includes(n)), remove = b.filter((n) => !a.includes(n));
  return add.length || remove.length ? { ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) } : null;
}
/** An element's place declarations, as a style override puts them (kept through a write-out). */
const placeOf = (el) => Object.fromEntries([...declarationsOf(el.getAttribute("style") || "")].filter(([k]) => PLACE.test(k)));
/** What an element that becomes the layer form carried of its own (a placeholder a model wrote, Q-e; a wrap's own attribute) as
 *  an override of the component's top element, in the per-name shape; its place declarations stay its place. */
function ownAsOverride(el, top) {
  const attrs = {}, style = {}, add = [], mine = (top.getAttribute("class") || "").split(/\s+/);
  for (const a of el.attributes) {
    if (!ownAttr(a.name) || !plainName(a.name)) continue;
    if (a.name === "style") { for (const [k, v] of declarationsOf(a.value)) if (!PLACE.test(k)) style[k] = v; }
    else if (a.name === "class") add.push(...a.value.split(/\s+/).filter((n) => n && !mine.includes(n)));
    else attrs[a.name] = a.value;
  }
  // In the order overridesOf writes them, so the first write-out leaves the JSON as it is.
  return { ...(Object.keys(attrs).length ? { attrs } : {}), ...(Object.keys(style).length ? { style } : {}), ...(add.length ? { classes: { add } } : {}) };
}
/** Two overrides of one element as one: b's on top of a's. */
const merged = (a = {}, b = {}) => {
  const o = { ...a, ...b };
  if (a.attrs || b.attrs) o.attrs = { ...a.attrs, ...b.attrs };
  if (a.style || b.style) o.style = { ...a.style, ...b.style };
  if (a.classes || b.classes) { const add = [...new Set([...(a.classes?.add || []), ...(b.classes?.add || [])])], remove = [...new Set([...(a.classes?.remove || []), ...(b.classes?.remove || [])])]; o.classes = { ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) }; }
  return o;
};
const putStyle = (el, style) => {
  if (!style || typeof style !== "object" || Array.isArray(style) || !Object.keys(style).length) return;
  const decls = declarationsOf(el.getAttribute("style") || "");
  for (const [k, v] of Object.entries(style)) {
    const name = String(k).toLowerCase();
    if (!PROPERTY.test(name)) continue;
    if (v === null) decls.delete(name); else if (typeof v === "string" && v.trim() && !/[;{}]/.test(v.replace(/\([^)]*\)|"[^"]*"|'[^']*'/g, ""))) decls.set(name, v.trim());
  }
  if (decls.size) el.setAttribute("style", [...decls].map(([k, v]) => `${k}: ${v}`).join("; ")); else el.removeAttribute("style");
};
const putClasses = (el, classes) => {
  const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === "string" && /^[^\s]+$/.test(n)) : []);
  if (!classes || typeof classes !== "object" || !(names(classes.add).length || names(classes.remove).length)) return;
  const gone = new Set(names(classes.remove)), now = (el.getAttribute("class") || "").split(/\s+/).filter((n) => n && !gone.has(n));
  for (const n of names(classes.add)) if (!now.includes(n)) now.push(n);
  if (now.length) el.setAttribute("class", now.join(" ")); else el.removeAttribute("class");
};
/** The instance an element belongs to: a nested instance's own element belongs to the one around it. */
export const ownerOf = (el) => (el.hasAttribute(INSTANCE) ? el.parentElement : el)?.closest(`[${INSTANCE}]`) || null;
const nestedIn = (el) => !!el.parentElement?.closest(`[${INSTANCE}]`);
/** What an instance is written from: a component's body's elements, not its scripts. */
const topOf = (body) => [...body.children].filter((c) => !/^(script|noscript)$/i.test(c.localName));
/** The component's one top element, or null when it has none or several: then its instances keep the wrapped form (Q-a). */
export const rootOf = (body) => { const t = topOf(body); return t.length === 1 ? t[0] : null; };
/** The key the component's one top element has (what the layer form's own data-bk-of says), or null. */
export const rootKeyOf = (body) => { const r = rootOf(body); return r ? [...keyed(body)].find(([, el]) => el === r)?.[0] ?? null : null; };
/** An instance a model left empty: the tie and nothing else (no key of its own, no element in it). */
export const isPlaceholder = (el) => el.hasAttribute(INSTANCE) && !el.hasAttribute(OF) && !el.firstElementChild;
/** An instance with its own layers inside, as a model can write one: no key of its own and none inside it, but words or elements.
 *  It isn't filled or followed from its component over what it holds (D4, F6): left as written, said once per open, and the
 *  designer detaches it or replaces it with the component (ux, 2026-12-21). isPlaceholder stays as it is; its callers ask this.
 *  body: its component's body, when known. A component whose body is words alone fills a wrap with words alone, which is that
 *  component's instance, not words of its own.
 *  An instance standing in the own layers is one of them, filled or not: it is a part of this one only when its key is one of the
 *  component's. Every Baker has written a key on each part, so one without is a hand's or a model's. A wrap that holds keyed
 *  parts alone, or nothing but instances with nothing of their own, has no layers of its own: it is filled and followed. */
/** A design system's instance saved before Baker stored its own changes (no data-bk-overrides at all): its look as written is
 *  its own, so an open and an export leave it as it is and never fill it from the file's copy, and its next save stores what it
 *  differs in as its overrides (app.js writeOutComponents). A model's change made in place is kept the same way (owner, 2026-12-22,
 *  “Keep the look”). One rule for the page (followComponents) and the server (instance-fill.mjs drawInstances).
 *  An empty data-bk-overrides ("{}", or no value), which Baker never writes but a hand-made or model-made file can, reads the same
 *  as none (2026-12-22): before, the open's fill dropped it and marked the file unsaved (C8). */
export const lookAsWritten = (wrap) => wrap.getAttribute(SRC) === "system" && noneStored(wrap.getAttribute(OVERRIDES));
const noneStored = (v) => {
  if (v == null || !v.trim()) return true;
  try { const o = JSON.parse(v); return !!o && typeof o === "object" && !Array.isArray(o) && !Object.keys(o).length; } catch { return false; }
};
export function hasOwnContent(el, body = null) {
  if (!el.hasAttribute(INSTANCE) || el.hasAttribute(OF)) return false;
  const isPart = (key) => key != null && keyed(body).has(rekey(body)(key));
  const keyedIn = (n) => [...n.children].some((c) => (body && c.hasAttribute(INSTANCE) ? isPart(c.getAttribute(OF)) : c.hasAttribute(OF) || keyedIn(c)));
  if (keyedIn(el)) return false;
  const kids = [...el.children], words = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  if (body && kids.length && (kids.every((n) => n.hasAttribute(OF)) || (!words && kids.every((n) => n.hasAttribute(OF) || (n.hasAttribute(INSTANCE) && !n.hasAttribute(OVERRIDES) && !hasOwnContent(n)))))) return false;
  if (el.firstElementChild) return true;
  return !!el.textContent.trim() && !(body && !body.firstElementChild);
}
/** How an instance is written: "layer", "wrap" or "placeholder". Outside any other instance, the layer form is the one with a key
 *  of its own (Q-d); a wrap never has one. Inside one, every element has that instance's key: the wrap is the one holding the
 *  component's top element as its child, keyed as the component keys it (body given), else the plain div with no attribute of
 *  its own. */
export function formOf(el, body = null) {
  if (isPlaceholder(el)) return "placeholder";
  if (!nestedIn(el)) return el.hasAttribute(OF) ? "layer" : "wrap";
  if (body) {
    const key = rootKeyOf(body), first = el.firstElementChild;
    return key !== null && !(first && ownerOf(first) === el && first.getAttribute(OF) === key) ? "layer" : "wrap";
  }
  return [...el.attributes].some((a) => ownAttr(a.name)) ? "layer" : "wrap";
}
/** The tie an instance carries (its id in the screen, its component, its overrides, and its key when it has one) moved to the
 *  element that replaces it. */
const carry = (from, to, key) => {
  for (const name of [LAYER, INSTANCE, SRC, VARIANT, OVERRIDES]) if (from.hasAttribute(name)) to.setAttribute(name, from.getAttribute(name)); else to.removeAttribute(name);
  if (key == null) to.removeAttribute(OF); else to.setAttribute(OF, key);
};

/** Every element under a root by its key, as data-bk-of names it; not into an instance inside (it has keys of its own).
 *  then: the keys as they were before texts had ids (a text's id is not its key: only a layer by the design system's rule). */
function keyed(root, then = false) {
  const out = new Map();
  const walk = (el, key) => {
    let i = 0;
    for (const c of el.children) {
      if (/^(script|noscript)$/i.test(c.localName)) continue;
      const id = c.getAttribute(LAYER), k = id && (!then || ruleLayer(c)) ? id : `${key}.${i}`; i++;
      out.set(k, c);
      if (!c.hasAttribute(INSTANCE)) walk(c, k);
    }
  };
  walk(root, "");
  return out;
}
/** A key as the component names it now, from one an instance may have been written with: an old key of a text (or of what is
 *  inside it) becomes the key of that element now. A key the component has now stays as it is. */
function rekey(body) {
  const now = keyed(body), byEl = new Map([...now].map(([k, el]) => [el, k]));
  let then = null;
  return (key) => { if (now.has(key)) return key; then ||= keyed(body, true); return byEl.get(then.get(key)) ?? key; };
}

/** The parts of the instances inside an instance or a component, from its own parts by key: each by its way in, "the inner instance's key/its own key"
 *  (no key holds a "/"). An inner instance that is another component's, or shows another variant, isn't the same part. */
function innerParts(parts) {
  const out = new Map(), into = (way, el) => { for (const c of el.children) { const own = c.getAttribute(OF), k = `${way}/${own}`; if (own && !out.has(k)) out.set(k, c); into(own && c.hasAttribute(INSTANCE) ? k : way, c); } };
  for (const [k, el] of parts) if (el.hasAttribute(INSTANCE)) into(k, el);
  return out;
}
/** Whether a component (its body) has the part an inner change is recorded for. */
export const hasInner = (body, key) => innerParts(keyed(body)).has(key);
const sameKind = (a, b) => [INSTANCE, VARIANT].every((n) => (a.closest(`[${INSTANCE}]`)?.getAttribute(n) ?? null) === (b.closest(`[${INSTANCE}]`)?.getAttribute(n) ?? null));
/** What an instance shows of its own on the instances inside it, against its component as the instance was written from it (then), by the
 *  names the parts have in the component now (body): a part named since is the one in the same place. */
function innerOwn(wrap, then, body) {
  if (!wrap.querySelectorAll(`[${INSTANCE}]`).length) return {}; // none inside it
  const own = innerChanges(wrap, keyed(then), rekey(then), {});
  if (then === body || !Object.keys(own).length) return own;
  const a = [...innerParts(keyed(then))], b = [...innerParts(keyed(body))], as = new Map(a.length === b.length && a.every(([, el], i) => el.localName === b[i][1].localName) ? a.map(([k], i) => [k, b[i][0]]) : []);
  return Object.fromEntries(Object.entries(own).map(([k, o]) => [as.get(k) ?? k, o]));
}
/** On the instances inside an instance: each part of theirs by its way in, compared as the component shows it (then, by key). */
function innerChanges(wrap, then, named, kept, inside = innerParts(then)) {
  const out = {};
  if (inside.size) for (const [k, el] of innerParts([...wrap.querySelectorAll(`[${OF}]`)].filter((el) => ownerOf(el) === wrap).map((el) => [named(el.getAttribute(OF)), el]))) {
    const was = inside.get(k), o = was && sameKind(el, was) ? ownOf(el, was, false, kept[k]) : {};
    if (Object.keys(o).length) out[k] = o;
  }
  return out;
}

/** The element of a component (its body) that an instance's element of this key (data-bk-of) is, or null: what its link is
 *  read against (component links spec, 2026-12-17, §3). */
export const partByKey = (body, key) => keyed(body).get(rekey(body)(key)) || null;

/** What a part has of its own against the component's: its words, attributes, style and classes. top: the instance's own element. */
function ownOf(el, was, top = false, mine = null) {
  const o = {};
  const unput = mine && (typeof mine.text === "string" || Array.isArray(mine.lines)) && !takesWords(was.localName, mine);
  if (unput) { // words the layer doesn't take are put on nothing (fillInstance): kept as recorded (D4)
    if (typeof mine.text === "string") o.text = mine.text;
    if (Array.isArray(mine.lines)) o.lines = mine.lines;
  } else if (onlyText(el) && onlyText(was)) {
    const a = linesOf(el), b = linesOf(was);
    if (a.length !== b.length || a.some((l, i) => l !== b[i])) { if (a.length > 1) o.lines = a; else o.text = a[0]; }
  }
  const attrs = {}, perName = (n) => n === "style" || n === "class";
  for (const a of el.attributes) if (ownAttr(a.name) && plainName(a.name) && !perName(a.name) && was.getAttribute(a.name) !== a.value) attrs[a.name] = a.value;
  for (const a of was.attributes) if (ownAttr(a.name) && plainName(a.name) && !perName(a.name) && !el.hasAttribute(a.name)) attrs[a.name] = null;
  if (Object.keys(attrs).length) o.attrs = attrs;
  // style by declaration and class by name (Q1): the instance's own element leaves out where it sits in its screen (ruling 2).
  const style = styleDiff(el.getAttribute("style") || "", was.getAttribute("style") || "", top);
  if (Object.keys(style).length) o.style = style;
  const classes = classDiff(el.getAttribute("class") || "", was.getAttribute("class") || "");
  if (classes) o.classes = classes;
  return o;
}
/** The overrides an instance carries: as recorded, or, given the component as it was when the instance was last
 *  written, everything the instance now differs from it in. One that was never filled (a model's, on a screen opened by taking its
 *  code out) shows nothing to compare: it has what is recorded, so a save doesn't lose it (D4). */
export function overridesOf(wrap, before) {
  let kept = {};
  try { const o = JSON.parse(wrap.getAttribute(OVERRIDES) || "{}"); if (o && typeof o === "object" && !Array.isArray(o)) kept = o; } catch {}
  if (!before || (isPlaceholder(wrap) && !wrap.textContent.trim())) return kept;
  const out = {}, then = keyed(before), named = rekey(before), layer = formOf(wrap, before) === "layer";
  // In the layer form the instance's own element is the component's top element: compared too, under that element's key (in
  // another instance its data-bk-of is that instance's key, so the key is read from the component).
  const rootKey = layer ? rootKeyOf(before) ?? wrap.getAttribute(OF) : null;
  for (const el of [...(layer ? [wrap] : []), ...wrap.querySelectorAll(`[${OF}]`)]) {
    if (el !== wrap && ownerOf(el) !== wrap) continue; // a nested instance keeps its own
    const k = el === wrap ? rootKey : el.getAttribute(OF), id = named(k), was = then.get(id);
    if (!was) { if (kept[k]) out[k] = kept[k]; continue; }
    const o = ownOf(el, was, el === wrap && layer, kept[k] || kept[id]);
    if (Object.keys(o).length) out[id] = o;
  }
  const inside = innerParts(then);
  Object.assign(out, innerChanges(wrap, then, named, kept, inside));
  // An override kept for a part the component (as it was) hasn't got, and the instance shows none of: kept as written, never
  // read away (D4, C8). It names no part, so nothing of it is applied (fillInstance) and nothing is guessed onto another one.
  const shown = new Set([...wrap.querySelectorAll(`[${OF}]`)].filter((el) => ownerOf(el) === wrap).map((el) => el.getAttribute(OF)));
  for (const [k, o] of Object.entries(kept)) if (!(k in out) && !(named(k) in out) && !then.has(named(k)) && !inside.has(k) && !shown.has(k) && k !== rootKey) out[k] = o;
  return out;
}

/** Write an instance out from its component (its body), its overrides put back, in the form asked: "layer" or "wrap"; by
 *  default the form it is in, a placeholder wrapped. The layer form needs a component with one top element; with several it is
 *  wrapped (Q-a). Returns { el, lost }: the instance's element (a new one when its tag had to change: the layer form takes the
 *  top element's tag, and a wrap is a div), and the component's layer ids an override was kept for that the component no
 *  longer has. */
export function fillInstance(wrap, body, overrides = {}, { form = null, open = null } = {}) {
  const doc = wrap.ownerDocument, named = rekey(body), was = formOf(wrap, body), nested = nestedIn(wrap);
  // open (the component as the instance was written from it): words an older Baker left in the markup alone, on the instances inside, are kept
  // (D4), and nothing is written for them: the next save stores them.
  const inner = open && was !== "placeholder" ? innerOwn(wrap, open, body) : {}, stored = wrap.getAttribute(OVERRIDES), more = Object.keys(inner).some((k) => !(k in overrides));
  overrides = { ...inner, ...overrides };
  let to = form || (was === "placeholder" ? "wrap" : was);
  if (to === "layer" && !rootOf(body)) to = "wrap";
  overrides = Object.fromEntries(Object.entries(overrides).map(([id, o]) => [named(id), o]));
  // The component's body copied and keyed in a box: the same keys whichever form the instance takes.
  const box = doc.createElement("div");
  box.append(...[...body.childNodes].filter((n) => !(n.nodeType === 1 && /^(script|noscript)$/i.test(n.localName))).map((n) => doc.importNode(n, true)));
  const parts = keyed(box);
  for (const [id, el] of parts) { el.setAttribute(OF, id); el.removeAttribute(LAYER); }
  let el = wrap, place = null;
  if (to === "wrap") {
    // From the layer form (its component now has several top elements): a div takes the tie, its key only inside another instance.
    if (was === "layer") { el = doc.createElement("div"); carry(wrap, el, nested ? wrap.getAttribute(OF) : null); wrap.replaceWith(el); }
    el.replaceChildren(...box.childNodes);
  } else {
    const top = box.firstElementChild, key = top.getAttribute(OF), own = nested ? wrap.getAttribute(OF) : key;
    // Kept through the write-out: where the instance sits (ruling 2); and what a placeholder or a wrap carried of its own
    // becomes an override of the top element (Q-e), under the overrides it already had.
    place = placeOf(wrap);
    if (was !== "layer") { const mine = ownAsOverride(wrap, top); if (Object.keys(mine).length) overrides[key] = merged(mine, overrides[key]); }
    if (top.localName === wrap.localName && top.namespaceURI === wrap.namespaceURI) {
      // Filled in place: the element (and what holds it) stays. Its attributes become the top element's, in the order a new
      // element gets them below, then its tie: a fill of what is already filled writes the same bytes (C8).
      const tie = wrap.cloneNode(false);
      for (const a of [...wrap.attributes]) wrap.removeAttribute(a.name);
      for (const a of [...top.attributes]) wrap.setAttribute(a.name, a.value);
      carry(tie, wrap, own);
      wrap.replaceChildren(...top.childNodes);
    } else { el = top; carry(wrap, el, own); wrap.replaceWith(el); }
    parts.set(key, el);
  }
  // The overrides' attribute keeps its place right after the tie, ahead of a style the overrides write below, whether or not the
  // instance had it yet: so a fill of what is already filled writes the same bytes (C8), and a re-read finds nothing to follow
  // (a first write-out put it after the style and the next fill moved it, so a re-read dropped the screen's undo steps: C7).
  if (!el.hasAttribute(OVERRIDES)) el.setAttribute(OVERRIDES, "");
  const seen = new Set(), held = new Set();
  for (const [id, part] of [...parts, ...innerParts(parts)]) {
    seen.add(id);
    const o = overrides[id];
    if (!o) continue;
    const lines = Array.isArray(o.lines) && o.lines.length <= LINES_MAX && o.lines.every((l) => typeof l === "string"), text = lines || typeof o.text === "string";
    if (text && onlyText(part)) {
      if (!takesWords(part.localName, o)) held.add(id); // kept in the overrides, put on nothing: said (D4, F6)
      else if (lines) putLines(part, o.lines);
      else part.textContent = o.text;
    }
    for (const [name, value] of o.attrs && typeof o.attrs === "object" && !Array.isArray(o.attrs) ? Object.entries(o.attrs) : []) {
      if (!plainValue(value) || !ownAttr(name) || !plainName(name) || !safe(name, value)) continue;
      try { value === null ? part.removeAttribute(name) : part.setAttribute(name, String(value)); } catch {}
    }
    putStyle(part, o.style); putClasses(part, o.classes);
  }
  if (place && Object.keys(place).length) putStyle(el, place);
  // Every override stays in the attribute as it was given, one for a part the component no longer has, or words its part
  // doesn't take (takesWords), included: it is applied to nothing and said (lost), never dropped by a write-out (D4, C8: a fill of what is
  // filled writes the same bytes).
  if (Object.keys(overrides).length) el.setAttribute(OVERRIDES, JSON.stringify(overrides)); else el.removeAttribute(OVERRIDES);
  if (more) { if (stored == null) el.removeAttribute(OVERRIDES); else el.setAttribute(OVERRIDES, stored); }
  return { el, lost: Object.keys(overrides).filter((id) => !seen.has(id) || held.has(id)) };
}

/** A component's markup as a model is shown it: each element with the key an instance gives it (data-bk-of), which is
 *  what an override names. */
export function keyedMarkup(body) {
  const wrap = body.ownerDocument.createElement("div");
  fillInstance(wrap, body, {}, { form: "wrap" }); // what a model is shown stays as it was in both forms (sizing E4)
  return wrap.innerHTML;
}

/** An instance as plain markup: what it holds stays, its tie to the component goes. In the layer form nothing is left over: the
 *  element is the component's own. An instance inside it keeps its tie, and a layer-form one takes its own key again (its
 *  component's body from bodyOf(name, el)), so it still reads as that form. */
export function detach(wrap, bodyOf = () => null) {
  const inner = [...wrap.querySelectorAll(`[${INSTANCE}]`)].filter((el) => ownerOf(el) === wrap).map((el) => {
    const body = bodyOf(el.getAttribute(INSTANCE), el); // given the instance too: what it shows (its variant's frame, §4.5)
    return { el, key: body && formOf(el, body) === "layer" ? rootKeyOf(body) : null };
  });
  for (const el of [wrap, ...wrap.querySelectorAll(`[${OF}]`)]) if (el === wrap || ownerOf(el) === wrap) { el.removeAttribute(OF); }
  for (const { el, key } of inner) if (key != null) el.setAttribute(OF, key);
  wrap.removeAttribute(INSTANCE); wrap.removeAttribute(SRC); wrap.removeAttribute(VARIANT); wrap.removeAttribute(OVERRIDES);
}

/** Figma's keep rule for a variant made in the file, chosen over an instance's own changes (canvas-free-variants-spec.md §3.4,
 *  §4.5): of the overrides (keyed as from keys its parts), each is kept where that part started equal in the two variants (from,
 *  the one it shows; to, the one chosen), property by property: a declaration, a class, an attribute, its words. A part the other
 *  variant hasn't got, or has as another element, keeps nothing. The two are matched by their keys (a variant frame is a copy of
 *  its main, its layer ids kept), never by a class or a name (D1). Returns the overrides kept; nothing given is written (C8). */
export function keptAcross(overrides, from, to) {
  const named = rekey(from), whole = (body) => { const own = keyed(body); return new Map([...own, ...innerParts(own)]); }, a = whole(from), b = whole(to), out = {};
  for (const [k, o] of Object.entries(overrides || {})) {
    const id = named(k), x = a.get(id), y = b.get(id);
    if (!x || !y || x.localName !== y.localName || !o || typeof o !== "object") continue;
    const keep = {};
    if ((o.text != null || o.lines) && onlyText(x) && onlyText(y) && linesOf(x).join("\n") === linesOf(y).join("\n")) { if (o.lines) keep.lines = o.lines; else keep.text = o.text; }
    const sx = declarationsOf(x.getAttribute("style") || ""), sy = declarationsOf(y.getAttribute("style") || "");
    const style = Object.fromEntries(Object.entries(o.style || {}).filter(([p]) => sx.get(String(p).toLowerCase()) === sy.get(String(p).toLowerCase())));
    if (Object.keys(style).length) keep.style = style;
    const has = (el, n) => (el.getAttribute("class") || "").split(/\s+/).includes(n), alike = (n) => has(x, n) === has(y, n);
    const add = (o.classes?.add || []).filter(alike), remove = (o.classes?.remove || []).filter(alike);
    if (add.length || remove.length) keep.classes = { ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) };
    const attrs = Object.fromEntries(Object.entries(o.attrs || {}).filter(([n]) => x.getAttribute(n) === y.getAttribute(n)));
    if (Object.keys(attrs).length) keep.attrs = attrs;
    if (Object.keys(keep).length) out[k] = keep;
  }
  return out;
}

/** Overrides as another body of the same component keys them: from, and to, which is from with its layers named, its instances filled and nothing else moved.
 *  Matched by place, and only when the two have the same parts in the same order: nothing is guessed. */
export function keysAs(overrides, from, to) {
  const a = [...keyed(from)], b = [...keyed(to)], named = rekey(from);
  if (a.length !== b.length || a.some(([, el], i) => el.localName !== b[i][1].localName && !el.hasAttribute(INSTANCE))) return overrides;
  const now = new Map(a.map(([k], i) => [k, b[i][0]]));
  return Object.fromEntries(Object.entries(overrides).map(([k, o]) => [now.get(named(k)) ?? k, o]));
}

/** The instances in a document, of one component or of any, outermost first; none inside the component itself. */
export const instancesIn = (doc, name = null) => [...doc.querySelectorAll(name ? `[${INSTANCE}="${CSS.escape(name)}"]` : `[${INSTANCE}]`)];

// Components made in a file, and their linked instances (Pages, step 3; PLAN.md "Pages in a file").
//
// A component is one of the file's frames, given a name. An instance of it, in a screen or another frame, is the
// component's markup written out in full, so a screen still renders alone, exports and syncs as it always did:
//
//   <div data-bk-instance="ProgramBlock" data-bk-overrides='{"k2x9qa":{"text":"50.000 đ"}}'>
//     …the component's body, each element with data-bk-of="<the component's layer id>"…
//   </div>
//
// A screen's layer ids (data-layer) are unique in it, so an instance's elements carry none: the instance is one layer
// of the screen, and data-bk-of says which element of the component each one is: a layer by its id, any other element
// by the nearest layer around it and its place under it ("k2x9qa.0.1"). What the designer (or a model) changed on an
// instance is an override, kept by that key: the text of an element that holds only text, and its attributes. When the
// component is saved, every instance is written out again from it, its overrides put back.
//
// A component's texts are layers with ids of their own (owner, 2026-12-05, D1): an instance written before had their old keys
// (by place, "k2x9qa.0.1"); they are read as the new ones (rekey), so no override is lost. A text's override is its words,
// line breaks included: { text } for one line, { lines: [...] } for several, a <br> between each (D3).
//
// Instances are placed only by a model (owner, 2026-12-02): it writes <div data-bk-instance="Name"></div> and Baker
// fills it. By hand: Edit component, and Detach (the instance becomes plain markup).

import { ruleLayer } from "./layers.js";

export const INSTANCE = "data-bk-instance";
export const OF = "data-bk-of";
export const OVERRIDES = "data-bk-overrides";
const LAYER = "data-layer";
export const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]{0,39}$/;

const ownAttr = (name) => name !== LAYER && !name.startsWith("data-bk-");
/** Text, and line breaks: what an override of an element's words may change. Any other element inside keeps it the component's. */
export const onlyText = (el) => [...el.children].every((c) => c.localName === "br");
/** Its words, a string a line ([""] when empty). */
const linesOf = (el) => { const out = [""]; for (const n of el.childNodes) { if (n.nodeType === 3) out[out.length - 1] += n.data; else if (n.nodeType === 1 && n.localName === "br") out.push(""); } return out; };
const putLines = (el, lines) => { const doc = el.ownerDocument; el.replaceChildren(...lines.flatMap((l, i) => [...(i ? [doc.createElement("br")] : []), ...(l ? [doc.createTextNode(l)] : [])])); };
const LINES_MAX = 200;
// An override is written by a model too: none of what Baker refuses in a model's markup (app.js vet).
const safe = (name, value) => !/^on|^srcdoc$/i.test(name) && !(/^(href|src|action|formaction|xlink:href)$/i.test(name) && /^\s*(javascript|vbscript):/i.test(String(value)));
/** The instance an element belongs to: a nested instance's own wrap belongs to the one around it. */
const ownerOf = (el) => (el.hasAttribute(INSTANCE) ? el.parentElement : el)?.closest(`[${INSTANCE}]`) || null;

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

/** The overrides an instance carries: as recorded, or, given the component as it was when the instance was last
 *  written, everything the instance now differs from it in. */
export function overridesOf(wrap, before) {
  let kept = {};
  try { const o = JSON.parse(wrap.getAttribute(OVERRIDES) || "{}"); if (o && typeof o === "object" && !Array.isArray(o)) kept = o; } catch {}
  if (!before) return kept;
  const out = {}, then = keyed(before), named = rekey(before);
  for (const el of wrap.querySelectorAll(`[${OF}]`)) {
    if (ownerOf(el) !== wrap) continue; // a nested instance keeps its own
    const id = named(el.getAttribute(OF)), was = then.get(id);
    if (!was) { const k = el.getAttribute(OF); if (kept[k]) out[k] = kept[k]; continue; }
    const o = {};
    if (onlyText(el) && onlyText(was)) {
      const a = linesOf(el), b = linesOf(was);
      if (a.length !== b.length || a.some((l, i) => l !== b[i])) { if (a.length > 1) o.lines = a; else o.text = a[0]; }
    }
    const attrs = {};
    for (const a of el.attributes) if (ownAttr(a.name) && was.getAttribute(a.name) !== a.value) attrs[a.name] = a.value;
    for (const a of was.attributes) if (ownAttr(a.name) && !el.hasAttribute(a.name)) attrs[a.name] = null;
    if (Object.keys(attrs).length) o.attrs = attrs;
    if (Object.keys(o).length) out[id] = o;
  }
  return out;
}

/** Write an instance out from its component (its body), its overrides put back.
 *  Returns the component's layer ids an override was kept for that the component no longer has. */
export function fillInstance(wrap, body, overrides = {}) {
  const doc = wrap.ownerDocument, named = rekey(body);
  overrides = Object.fromEntries(Object.entries(overrides).map(([id, o]) => [named(id), o]));
  wrap.replaceChildren(...[...body.childNodes].filter((n) => !(n.nodeType === 1 && /^(script|noscript)$/i.test(n.localName))).map((n) => doc.importNode(n, true)));
  const seen = new Set();
  for (const [id, el] of keyed(wrap)) {
    seen.add(id);
    el.setAttribute(OF, id); el.removeAttribute(LAYER);
    const o = overrides[id];
    if (!o) continue;
    if (Array.isArray(o.lines) && o.lines.length <= LINES_MAX && o.lines.every((l) => typeof l === "string") && onlyText(el)) putLines(el, o.lines);
    else if (typeof o.text === "string" && onlyText(el)) el.textContent = o.text;
    for (const [name, value] of Object.entries(o.attrs || {})) {
      if (!ownAttr(name) || !safe(name, value)) continue;
      try { value === null ? el.removeAttribute(name) : el.setAttribute(name, String(value)); } catch {} // a name no element can have
    }
  }
  const kept = Object.fromEntries(Object.entries(overrides).filter(([id]) => seen.has(id)));
  if (Object.keys(kept).length) wrap.setAttribute(OVERRIDES, JSON.stringify(kept)); else wrap.removeAttribute(OVERRIDES);
  return Object.keys(overrides).filter((id) => !seen.has(id));
}

/** A component's markup as a model is shown it: each element with the key an instance gives it (data-bk-of), which is
 *  what an override names. */
export function keyedMarkup(body) {
  const wrap = body.ownerDocument.createElement("div");
  fillInstance(wrap, body);
  return wrap.innerHTML;
}

/** An instance as plain markup: what it holds stays, its tie to the component goes. */
export function detach(wrap) {
  for (const el of [wrap, ...wrap.querySelectorAll(`[${OF}]`)]) if (el === wrap || ownerOf(el) === wrap) { el.removeAttribute(OF); }
  wrap.removeAttribute(INSTANCE); wrap.removeAttribute(OVERRIDES);
}

/** The instances in a document, of one component or of any, outermost first; none inside the component itself. */
export const instancesIn = (doc, name = null) => [...doc.querySelectorAll(name ? `[${INSTANCE}="${CSS.escape(name)}"]` : `[${INSTANCE}]`)];

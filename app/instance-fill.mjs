// What Baker draws for a file's component instances, for what leaves Baker as a picture of the file (the HTML export), without
// a page: an instance a model or a canvas pull left empty is filled from its component, and a filled one follows its component as
// it is now, each with its overrides, as a file opened in Baker (or a shared link) draws them (canvas-export-components-plan.md;
// coordinator's ruling, 2026-12-20; F6, D4, C8). The rule is the page's own, imported: renderer/src/instances.js (fillInstance,
// overridesOf, isPlaceholder) and layers.js (the layer rule). Only the loops around it are app.js's (fillPlaceholders and
// followComponents), copied here and cited; moving them into instances.js so both sides share them is a named follow-up.
// Never writes anything: it returns a screen's markup with its instances drawn, and every byte outside a drawn instance is the
// screen's own. The server has no HTML parser; below is the least DOM instances.js asks for, read from serialized HTML (as a
// browser writes it), keeping each untouched node's source text.

import fs from "node:fs";
import { ENTITIES, LEGACY } from "./html-entities.mjs";
import path from "node:path";

// ── The page's modules, loaded as they are. They are .js files of the page (no "type" here, and a .js import would warn): each is
// read and imported as a data: module, its relative imports of the page's other .js files loaded the same way.
const SRC = path.join(path.dirname(new URL(import.meta.url).pathname), "renderer", "src"), urls = new Map();
function moduleUrl(file) {
  if (urls.has(file)) return urls.get(file);
  const text = fs.readFileSync(path.join(SRC, file), "utf8").replace(/(\bfrom\s+")\.\/([A-Za-z0-9_-]+\.js)(")/g, (m, a, f, z) => `${a}${moduleUrl(f)}${z}`);
  const url = `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`;
  urls.set(file, url);
  return url;
}
const I = await import(moduleUrl("instances.js")), L = await import(moduleUrl("layers.js"));
const { INSTANCE, VARIANT, fillInstance, overridesOf, isPlaceholder, hasOwnContent } = I;

// ── The least DOM: elements, text, and comments (kept as they are). A node read from the markup keeps its source text and is
// written back with it until something changes it; a changed or new one is written as a browser writes it.
const HTML_NS = "http://www.w3.org/1999/xhtml", SVG_NS = "http://www.w3.org/2000/svg";
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title", "noscript", "xmp", "iframe", "noembed", "noframes"]);
// Character references read as a browser reads them (WHATWG HTML, “Character reference state”): every named one (html-entities.mjs,
// the full table), a legacy name with no “;” too, except in an attribute before “=” or a letter or digit, where it stays as
// written; numeric ones with or without “;”, 0x80–0x9F as windows-1252 has them, and none that is no character as U+FFFD.
const C1 = { 0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020, 0x87: 0x2021, 0x88: 0x2c6, 0x89: 0x2030, 0x8a: 0x160, 0x8b: 0x2039, 0x8c: 0x152, 0x8e: 0x17d,
  0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022, 0x96: 0x2013, 0x97: 0x2014, 0x98: 0x2dc, 0x99: 0x2122, 0x9a: 0x161, 0x9b: 0x203a, 0x9c: 0x153, 0x9e: 0x17e, 0x9f: 0x178 };
const codePoint = (n) => (n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? "\ufffd" : String.fromCodePoint(C1[n] ?? n));
const decode = (s, attr = false) => s.replace(/&(?:#[xX]([0-9a-fA-F]+);?|#(\d+);?|([A-Za-z][A-Za-z0-9]*)(;?))/g, (m, hex, dec, name, semi, at, all) => {
  if (hex || dec) return codePoint(Math.min(parseInt(hex || dec, hex ? 16 : 10), 0x110000));
  if (semi && Object.hasOwn(ENTITIES, name)) return ENTITIES[name];
  for (let k = name.length; k >= 2; k--) {
    const p = name.slice(0, k);
    if (!LEGACY.has(p)) continue;
    const next = k < name.length ? name[k] : semi || all[at + m.length] || "";
    return attr && /[=A-Za-z0-9]/.test(next) ? m : ENTITIES[p] + name.slice(k) + semi;
  }
  return m;
});
const escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/\u00a0/g, "&nbsp;");
const escText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");

class Node_ {
  constructor(doc) { this.ownerDocument = doc; this.parentNode = null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  remove() { const p = this.parentNode; if (p) { p.childNodes.splice(p.childNodes.indexOf(this), 1); this.parentNode = null; } }
  replaceWith(...nodes) { const p = this.parentNode; if (!p) return; const at = p.childNodes.indexOf(this); for (const n of nodes) n.remove(); p.childNodes.splice(at, 1, ...nodes); for (const n of nodes) n.parentNode = p; this.parentNode = null; }
}
class Text_ extends Node_ {
  constructor(doc, data, raw = null, inRaw = false) { super(doc); this.nodeType = 3; this._data = data; this.raw = raw; this.inRaw = inRaw; }
  get data() { return this._data; }
  set data(v) { this._data = String(v); this.raw = null; }
  get textContent() { return this._data; }
  cloneNode() { return new Text_(this.ownerDocument, this._data, this.raw, this.inRaw); }
  get outerHTML() { return this.raw ?? (this.inRaw ? this._data : escText(this._data)); }
}
class Comment_ extends Node_ {
  constructor(doc, raw) { super(doc); this.nodeType = 8; this.raw = raw; }
  get textContent() { return ""; }
  cloneNode() { return new Comment_(this.ownerDocument, this.raw); }
  get outerHTML() { return this.raw; }
}
class Element_ extends Node_ {
  constructor(doc, tag, ns = HTML_NS) { super(doc); this.nodeType = 1; this.tag = tag; this.localName = ns === HTML_NS ? tag.toLowerCase() : tag; this.namespaceURI = ns; this.attrs = []; this.childNodes = []; this.raw = null; }
  get tagName() { return this.localName.toUpperCase(); }
  get attributes() { return this.attrs.map(({ name, value }) => ({ name, value })); }
  find(name) { const exact = this.attrs.find((a) => a.name === name); return exact || this.attrs.find((a) => a.name.toLowerCase() === String(name).toLowerCase()); }
  getAttribute(name) { return this.find(name)?.value ?? null; }
  hasAttribute(name) { return !!this.find(name); }
  setAttribute(name, value) { const a = this.find(name); value = String(value); if (a) { if (a.value !== value) { a.value = value; a.raw = null; this.touch(); } } else { this.attrs.push({ name, value, raw: null }); this.touch(); } }
  removeAttribute(name) { const a = this.find(name); if (a) { this.attrs.splice(this.attrs.indexOf(a), 1); this.touch(); } }
  get classList() { return (this.getAttribute("class") || "").split(/\s+/).filter(Boolean); }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get textContent() { return this.childNodes.map((n) => n.textContent).join(""); }
  set textContent(v) { this.replaceChildren(...(String(v) ? [new Text_(this.ownerDocument, String(v))] : [])); }
  touch() { for (let n = this; n && n.nodeType === 1; n = n.parentNode) n.raw = null; } // what holds it is written anew too
  append(...nodes) { for (const n of nodes) { n.remove(); n.parentNode = this; this.childNodes.push(n); } this.touch(); }
  replaceChildren(...nodes) { for (const n of this.childNodes) n.parentNode = null; this.childNodes = []; this.append(...nodes); }
  replaceWith(...nodes) { const p = this.parentElement; super.replaceWith(...nodes); p?.touch(); }
  remove() { const p = this.parentElement; super.remove(); p?.touch(); }
  closest(selector) { const m = /^\[([^\]=\s]+)\]$/.exec(selector); if (!m) throw new Error(`instance-fill: selector not supported: ${selector}`); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (n.hasAttribute(m[1])) return n; return null; }
  cloneNode(deep = false) {
    const c = new Element_(this.ownerDocument, this.tag, this.namespaceURI);
    c.attrs = this.attrs.map((a) => ({ ...a }));
    if (deep) { for (const n of this.childNodes) { const k = n.cloneNode(true); k.parentNode = c; c.childNodes.push(k); } c.raw = this.raw; }
    return c;
  }
  get outerHTML() {
    if (this.raw != null) return this.raw;
    const attrs = this.attrs.map((a) => ` ${a.name}="${a.raw ?? escAttr(a.value)}"`).join("");
    return VOID.has(this.localName) && this.namespaceURI === HTML_NS ? `<${this.tag}${attrs}>` : `<${this.tag}${attrs}>${this.innerHTML}</${this.tag}>`;
  }
  get innerHTML() { return this.childNodes.map((n) => n.outerHTML).join(""); }
}
const docOf = () => {
  const doc = { createElement: (t) => new Element_(doc, t), createTextNode: (d) => new Text_(doc, d), importNode: (n, deep) => n.cloneNode(deep) };
  return doc;
};

// One attribute of a start tag: its name, then its value in double, single or no quotes (as design-canvas.mjs reads them).
const ATTR = /\s+([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;
const TAG = /<!--[\s\S]*?(?:-->|$)|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
/** Serialized HTML (a body's inner part) read into `parent`, each element with its source range (from, to) in `html`. */
function readInto(doc, parent, html) {
  const stack = [parent];
  const text = (from, to) => { if (to > from) { const raw = html.slice(from, to), t = new Text_(doc, decode(raw), raw); t.parentNode = stack.at(-1); stack.at(-1).childNodes.push(t); } };
  let at = 0, m;
  TAG.lastIndex = 0;
  while ((m = TAG.exec(html))) {
    text(at, m.index);
    at = TAG.lastIndex;
    if (m[0].startsWith("<!--")) { const c = new Comment_(doc, m[0]); c.parentNode = stack.at(-1); stack.at(-1).childNodes.push(c); continue; }
    if (m[1]) {
      const name = m[1].toLowerCase(), i = stack.findLastIndex((e, k) => k > 0 && e.tag.toLowerCase() === name);
      if (i < 0) { text(m.index, at); continue; } // a stray end tag: kept as written
      for (let k = stack.length - 1; k >= i; k--) { const e = stack[k]; e.to = k === i ? at : m.index; e.raw = k === i ? html.slice(e.from, e.to) : null; } // one closed by an outer end tag has none of its own: written with one
      stack.length = i;
      continue;
    }
    const up = stack.at(-1), ns = m[2].toLowerCase() === "svg" ? SVG_NS : up.namespaceURI === SVG_NS && up.localName !== "foreignObject" ? SVG_NS : HTML_NS;
    const el = new Element_(doc, m[2], ns);
    el.from = m.index;
    const re = new RegExp(ATTR.source, "y");
    for (let a; (a = re.exec(m[3] || ""));) { const raw = a[2] ?? a[3] ?? a[4] ?? ""; if (!el.find(a[1])) el.attrs.push({ name: a[1], value: decode(raw, true), raw: a[2] != null ? raw : null }); }
    el.parentNode = up; up.childNodes.push(el);
    if ((VOID.has(el.localName) && ns === HTML_NS) || m[4]) { el.to = at; el.raw = m[4] ? null : html.slice(el.from, el.to); continue; }
    if (RAW.has(el.localName) && ns === HTML_NS) {
      const stop = html.toLowerCase().indexOf(`</${el.localName}`, at), close = stop < 0 ? html.length : stop, end = stop < 0 ? html.length : html.indexOf(">", stop) + 1 || html.length;
      if (close > at) { const t = new Text_(doc, html.slice(at, close), html.slice(at, close), true); t.parentNode = el; el.childNodes.push(t); }
      el.to = end; el.raw = html.slice(el.from, el.to);
      at = TAG.lastIndex = end;
      continue;
    }
    stack.push(el);
  }
  text(at, html.length);
  for (const e of stack.slice(1)) { e.to = html.length; e.raw = null; } // never closed: written as a browser would close it
}

/** A whole file's <body>: its inner part, and where it is. As the page's DOMParser reads a saved file, what follows </body>
 *  (the line break after </html>) is the body's too. */
function bodyRange(html) {
  const open = html.search(/<body[^>]*>/i), close = html.toLowerCase().lastIndexOf("</body>");
  if (open < 0 || close < 0) return null;
  return { from: open + html.slice(open).indexOf(">") + 1, to: close };
}
/** A component's body as the page reads it from its saved file (savedBody). */
function bodyOf(html) {
  const at = bodyRange(html);
  if (!at) return null;
  const doc = docOf(), body = new Element_(doc, "body");
  readInto(doc, body, html.slice(at.from, at.to) + html.slice(at.to + "</body>".length).replace(/<\/html\s*>/i, ""));
  return body;
}
/** An instance's markup without the white space at the edges inside it (app.js edgeless). */
function edgeless(el) {
  const c = el.cloneNode(true), blank = (n) => n?.nodeType === 3 && !n.data.trim();
  while (blank(c.childNodes[0])) c.childNodes.shift();
  while (blank(c.childNodes.at(-1))) c.childNodes.pop();
  c.raw = null;
  return c.outerHTML;
}

/**
 * A screen's markup with its instances drawn as Baker draws them. Nothing is written.
 * html: the screen's whole file. file: its name. frames: the file's frames ({ file, component, variants, variant }, as design.bake
 * has them). htmlOf(file): a frame's whole file as saved, or null. rule: the design system's layer rule ({ layers, standIn }).
 * → { html, filled, followed, held, lost }: the markup (the same string when nothing changed) and how many instances changed;
 * held: [{ name }] each instance left as written because it has its own layers inside (hasOwnContent: never filled or followed
 * over them, D4); lost: [{ name, n }] the overrides an instance asked of a part its component doesn't have, put on no other part.
 * Said by no one here: its caller reads them (F6).
 */
export function drawInstances(html, { file, frames = [], htmlOf, rule = {} }) {
  const at = bodyRange(html);
  if (!at || !html.includes(INSTANCE)) return { html, filled: 0, followed: 0, held: [], lost: [] };
  L.useLayerRule(rule.layers, rule.standIn); // the system's rule, for keys written before texts had ids (instances.js rekey)
  const doc = docOf(), body = new Element_(doc, "body"), inner = html.slice(at.from, at.to);
  readInto(doc, body, inner);
  const instancesIn = () => { const out = []; const walk = (el) => { for (const c of el.children) { if (c.hasAttribute(INSTANCE)) out.push(c); walk(c); } }; walk(body); return out; }; // in document order, as querySelectorAll
  const all = instancesIn();
  if (!all.length) return { html, filled: 0, followed: 0, held: [], lost: [] };
  // The frame an instance is written from (app.js sourceOf): the frame of the variant it names, else its component.
  const bodies = new Map(), bodyFor = (f) => { if (!bodies.has(f)) { const t = htmlOf(f); bodies.set(f, t == null ? null : bodyOf(t)); } return bodies.get(f); };
  const sourceOf = (wrap) => {
    const name = wrap.getAttribute(INSTANCE), main = frames.find((f) => f.component === name), value = wrap.getAttribute(VARIANT);
    if (!main) return null;
    const v = value != null && main.variants ? frames.find((f) => f.variant?.of === main.file && f.variant.value === value) : null;
    return v || main;
  };
  const changed = new Map(); // the element now in a drawn instance's place → its source range
  const mark = (wrap, el) => { const range = changed.get(wrap) || (wrap.from != null ? [wrap.from, wrap.to] : null); changed.delete(wrap); if (range) changed.set(el, range); };
  let filled = 0, followed = 0;
  const held = [], lost = [], noted = new Set(), lose = (wrap, n, el = wrap) => { if (n && !noted.has(el)) { noted.add(el); lost.push({ name: wrap.getAttribute(INSTANCE), n }); } }; // once per instance: a fill then its follow
  // app.js fillPlaceholders: an empty instance is filled from its frame as saved, in the layer form; one with its own layers inside
  // is left as written (hasOwnContent, D4).
  for (const wrap of all) {
    const master = sourceOf(wrap), mbody = master && master.file !== file ? bodyFor(master.file) : null;
    if (!mbody) continue;
    if (hasOwnContent(wrap, mbody) && !wrap.parentElement?.closest(`[${INSTANCE}]`)) { held.push({ name: wrap.getAttribute(INSTANCE) }); continue; }
    if (!isPlaceholder(wrap)) continue;
    const put = fillInstance(wrap, mbody, overridesOf(wrap, null), { form: "layer" });
    mark(wrap, put.el); filled++; lose(wrap, put.lost.length, put.el);
  }
  // app.js followComponents: every instance (not one inside another) written out again from its frame as saved, in the form it is
  // in; one whose markup comes out the same (or differs only in the white space at its edges) keeps its own nodes.
  for (const wrap of instancesIn()) {
    const master = sourceOf(wrap), mbody = master && master.file !== file ? bodyFor(master.file) : null;
    if (!mbody || isPlaceholder(wrap) || hasOwnContent(wrap, mbody) || wrap.parentElement?.closest(`[${INSTANCE}]`)) continue;
    const was = wrap.outerHTML, edges = edgeless(wrap), kids = [...wrap.childNodes];
    const filledNow = fillInstance(wrap, mbody, overridesOf(wrap, null)), put = filledNow.el; // in the form it is in: nothing is converted (C8, Q-c)
    lose(wrap, filledNow.lost.length); // kept in its overrides, applied to no part, whether or not anything else follows
    if (put.outerHTML === was || (put === wrap && edgeless(put) === edges)) { if (put === wrap) wrap.replaceChildren(...kids); else if (changed.has(wrap)) mark(wrap, put); continue; }
    mark(wrap, put); followed++;
  }
  if (!changed.size) return { html, filled, followed, held, lost };
  // Each drawn instance in place of its source range; one inside another drawn one goes with it.
  const ranges = [...changed].filter(([el]) => { for (let n = el.parentNode; n && n !== body; n = n.parentNode) if (changed.has(n)) return false; return true; })
    .sort(([, a], [, b]) => b[0] - a[0]);
  let out = inner;
  for (const [el, [from, to]] of ranges) out = out.slice(0, from) + el.outerHTML + out.slice(to);
  return { html: html.slice(0, at.from) + out + html.slice(at.to), filled, followed, held, lost };
}

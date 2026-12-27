// What Baker draws for a file's component instances, for what leaves Baker as a picture of the file (the HTML export), without
// a page: an instance a model or a canvas pull left empty is filled from its component, and a filled one follows its component as
// it is now, each with its overrides, as a file opened in Baker (or a shared link) draws them (canvas-export-components-plan.md;
// ruling, 2026-12-20; F6, D4, C8). The rule is the page's own, imported: renderer/src/instances.js (fillInstance,
// overridesOf, isPlaceholder) and layers.js (the layer rule). Only the loops around it are app.js's (fillPlaceholders and
// followComponents), copied here and cited; moving them into instances.js so both sides share them is a named follow-up.
// Never writes anything: it returns a screen's markup with its instances drawn, and every byte outside a drawn instance is the
// screen's own. The server has no HTML parser; below is the least DOM instances.js asks for, read from serialized HTML (as a
// browser writes it), keeping each untouched node's source text.

import crypto from "node:crypto";
import fs from "node:fs";
import { ENTITIES, LEGACY } from "./html-entities.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { heldByText, wordsInText, withoutUntaken, RAW_TEXT, SHELL_SCRIPT } from "./strip-code.mjs";
import { partTags } from "./renderer/src/round-check.mjs";
import { linkOf } from "./renderer/src/link-of.mjs"; // the page's one rule for what a link names

// ── The page's modules, loaded as they are. They are .js files of the page (no "type" here, and a .js import would warn): each is
// read and imported as a data: module, its relative imports of the page's other .js files loaded the same way.
const PAGE_SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "renderer", "src"), urls = new Map();
function moduleUrl(file) {
  if (urls.has(file)) return urls.get(file);
  const text = fs.readFileSync(path.join(PAGE_SRC, file), "utf8").replace(/(\bfrom\s+")\.\/([A-Za-z0-9_-]+\.m?js)(")/g, (m, a, f, z) => `${a}${moduleUrl(f)}${z}`);
  const url = `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`;
  urls.set(file, url);
  return url;
}
const I = await import(moduleUrl("instances.js")), L = await import(moduleUrl("layers.js"));
const { INSTANCE, OF, VARIANT, OVERRIDES, partByKey, fillInstance, overridesOf, isPlaceholder, hasOwnContent, lookAsWritten, keyOwn, hasInner } = I;
/** A linked instance of the file's design system's component carries data-bk-src="system" (canvas-ds-library-contract.md §2,
 *  owner 2026-12-20, 3C): it is filled only from the file's copy, never from a frame; one without it only from a frame. */
export const { SRC } = I;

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
// In a drawn screen (drawInstances) a new value's < and > are references too, as browsers write them since 2025. Never in a
// component's main (mainOf): its text is kept in the file and its version is that text's hash, so it stays as it was.
const escDrawn = (s) => escAttr(s).replace(/</g, "&lt;").replace(/>/g, "&gt;");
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
  /** The words of an element of RAW_TEXT stand as they are, as a browser writes them; any other text's are escaped. */
  get outerHTML() { const p = this.parentNode; return this.raw ?? (this.inRaw || (p?.namespaceURI === HTML_NS && RAW_TEXT.has(p.localName)) ? this._data : escText(this._data)); }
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
  setAttribute(name, value) { if (/[\s"'>/=\u0000-\u001f]/.test(name)) return; const a = this.find(name); value = String(value); if (a) { if (a.value !== value) { a.value = value; a.raw = null; this.touch(); } } else { this.attrs.push({ name, value, raw: null }); this.touch(); } }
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
  querySelectorAll(selector) { const m = /^\[([^\]=\s]+)\]$/.exec(selector); if (!m) throw new Error(`instance-fill: selector not supported: ${selector}`); const out = [], walk = (el) => { for (const c of el.children) { if (c.hasAttribute(m[1])) out.push(c); walk(c); } }; walk(this); return out; }
  closest(selector) { const m = /^\[([^\]=\s]+)\]$/.exec(selector); if (!m) throw new Error(`instance-fill: selector not supported: ${selector}`); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (n.hasAttribute(m[1])) return n; return null; }
  /** The elements inside it that have an attribute, in document order: [name] only, as closest. */
  querySelectorAll(selector) { const m = /^\[([^\]=\s]+)\]$/.exec(selector), out = []; if (!m) throw new Error(`instance-fill: selector not supported: ${selector}`); const walk = (el) => { for (const c of el.children) { if (c.hasAttribute(m[1])) out.push(c); walk(c); } }; walk(this); return out; }
  cloneNode(deep = false) {
    const c = new Element_(this.ownerDocument, this.tag, this.namespaceURI);
    c.attrs = this.attrs.map((a) => ({ ...a }));
    if (deep) { for (const n of this.childNodes) { const k = n.cloneNode(true); k.parentNode = c; c.childNodes.push(k); } c.raw = this.raw; }
    return c;
  }
  get outerHTML() { return this.write(escAttr); }
  /** Its markup, a value with no source text of its own written by `esc`. */
  write(esc) {
    if (this.raw != null) return this.raw;
    const attrs = this.attrs.map((a) => ` ${a.name}="${a.raw ?? esc(a.value)}"`).join("");
    return VOID.has(this.localName) && this.namespaceURI === HTML_NS ? `<${this.tag}${attrs}>` : `<${this.tag}${attrs}>${this.childNodes.map((n) => (n.nodeType === 1 ? n.write(esc) : n.outerHTML)).join("")}</${this.tag}>`;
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
    // vFrom, vTo: where its value's source text is in `html` (none for a name alone), for renameInstances.
    const attrsAt = m.index + 1 + m[2].length;
    for (let a; (a = re.exec(m[3] || ""));) { const raw = a[2] ?? a[3] ?? a[4] ?? "", given = a[2] != null || a[3] != null || a[4] != null, vTo = attrsAt + a.index + a[0].length - (a[4] != null || !given ? 0 : 1); if (!el.find(a[1])) el.attrs.push({ name: a[1], value: decode(raw, true), raw: a[2] != null ? raw : null, ...(given ? { vFrom: vTo - raw.length, vTo } : {}) }); }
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
/** Markup (a body's inner part) read into a body of its own. */
function bodyFromMarkup(markup) {
  const doc = docOf(), body = new Element_(doc, "body");
  readInto(doc, body, String(markup));
  return body;
}
const asPage = (markup) => `<!doctype html>\n<html><head></head><body>${markup}</body></html>`;

// ── A design system's components as linked instances. The main is the system's own markup (1A); a file keeps a copy of each it took, in design.bake (2A, D6).
const COMPONENT_NAME = /^[A-Za-z][A-Za-z0-9]{0,39}$/; // folder.mjs's COMPONENT: a system's own names (D1)
const COPY_MAX = 256 * 1024; // a preview's own limit (folder.mjs LIMITS.preview)
/** A main's version: its markup's hash (a system's release can be missing, folder.mjs). Any byte changed is a new one. */
export const versionOf = (markup) => crypto.createHash("sha256").update(String(markup), "utf8").digest("hex").slice(0, 16);
/** What makes a main or a copy unusable, or null: Baker's own attributes in it (a preview never has them), or code (the text rule,
 *  D11: it would hold the screen it went into). */
const unusable = (markup) => (/\sdata-bk-/i.test(markup) ? "structure" : heldByText(asPage(markup)) ? "code" : null);
/**
 * A system component's main, from its preview page: the first element, in document order, whose class list holds its root class,
 * cut whole as the preview writes it (the page's starterOf rule, app.js, kept here in one place). → { markup } or { why }:
 * "no-element" (no root class, no preview, or no element with it), "code" or "structure" (unusable).
 */
export function mainOf(preview, rootClass) {
  if (typeof preview !== "string" || typeof rootClass !== "string" || !rootClass) return { why: "no-element" };
  const at = bodyRange(preview), body = bodyFromMarkup(at ? preview.slice(at.from, at.to) : preview);
  let found = null;
  const walk = (el) => { for (const c of el.children) { if (found) return; if (c.classList.includes(rootClass)) { found = c; return; } walk(c); } };
  walk(body);
  if (!found) return { why: "no-element" };
  const markup = found.outerHTML, why = unusable(markup);
  return why ? { why } : { markup };
}
/** A copy as the file keeps it ({ markup }), checked on every read, so no hand-edited or imported design.bake draws code: a
 *  component name, markup of one top element within the size, nothing unusable. → its markup, or null (left out, C8). */
function checkedCopy(name, entry) {
  if (!COMPONENT_NAME.test(name) || !entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  const markup = entry.markup;
  if (typeof markup !== "string" || !markup || markup.length > COPY_MAX || unusable(markup)) return null;
  const body = bodyFromMarkup(markup);
  if (body.children.length !== 1 || body.childNodes.some((n) => n.nodeType === 3 && n.data.trim())) return null;
  return markup;
}
/** The file's checked copies, from its design.bake (systemComponents): name → { markup, version }. */
export function systemCopies(meta) {
  const kept = meta && typeof meta === "object" && meta.systemComponents && typeof meta.systemComponents === "object" && !Array.isArray(meta.systemComponents) ? meta.systemComponents : {};
  const out = {};
  for (const [name, entry] of Object.entries(kept)) { const markup = checkedCopy(name, entry); if (markup != null) out[name] = { markup, version: versionOf(markup) }; }
  return out;
}
/** An instance's markup without the white space at the edges inside it (app.js edgeless). */
function edgeless(el) {
  const c = el.cloneNode(true), blank = (n) => n?.nodeType === 3 && !n.data.trim();
  while (blank(c.childNodes[0])) c.childNodes.shift();
  while (blank(c.childNodes.at(-1))) c.childNodes.pop();
  c.raw = null;
  return c.outerHTML;
}

/** Where a file's instances are written from: { sourceOf(wrap), masterBody(source) }. file, frames, htmlOf, copies: as drawInstances has them. */
function sourcesOf({ file, frames, htmlOf, copies }) {
  // The frame an instance is written from (app.js sourceOf): the frame of the variant it names, else its component. A system
  // instance (data-bk-src="system") is written from the file's copy of its main only, and a file instance never from a copy, so
  // a file's TabBar and its system's TabBar never mix (the contract §2); any other data-bk-src is followed from nothing (D4).
  const bodies = new Map(), bodyFor = (f) => { if (!bodies.has(f)) { const t = htmlOf(f); bodies.set(f, t == null ? null : bodyOf(t)); } return bodies.get(f); };
  const copyBodies = new Map(), copyBody = (name) => { if (!copyBodies.has(name)) { const c = Object.hasOwn(copies, name) ? copies[name] : null, m = typeof c === "string" ? c : c?.markup; copyBodies.set(name, typeof m === "string" ? bodyFromMarkup(m) : null); } return copyBodies.get(name); };
  const sourceOf = (wrap) => {
    const name = wrap.getAttribute(INSTANCE), src = wrap.getAttribute(SRC);
    if (src != null) return src === "system" && copyBody(name) ? { copy: name } : null;
    const main = frames.find((f) => f.component === name), value = wrap.getAttribute(VARIANT);
    if (!main) return null;
    const v = value != null && main.variants ? frames.find((f) => f.variant?.of === main.file && f.variant.value === value) : null;
    return v || main;
  };
  const masterBody = (master) => (!master ? null : master.copy != null ? copyBody(master.copy) : master.file !== file ? bodyFor(master.file) : null);
  return { sourceOf, masterBody };
}
/** The frames a screen is drawn from: each instance's own (its variant's, else its component's main), and those of the instances inside
 *  them, by file name. A variant no instance shows is not among them. */
export function framesShownIn(html, { file, frames = [], htmlOf, copies = {} }) {
  const { sourceOf } = sourcesOf({ file, frames, htmlOf, copies }), out = new Set();
  const look = (body) => { for (const wrap of body?.querySelectorAll(`[${INSTANCE}]`) || []) { const from = sourceOf(wrap)?.file; if (!from || out.has(from)) continue; out.add(from); const t = htmlOf(from); if (t != null) look(bodyOf(t)); } };
  look(bodyOf(html) || bodyFromMarkup(html));
  return out;
}
/** A component as an instance of it shows it: an instance inside it that is empty in its file (as a model writes one, and as a pull brings one
 *  back) is filled from its own component. Nothing is written. */
function shownFrom({ sourceOf, masterBody }) {
  const shown = (master, inside = []) => {
    const body = masterBody(master);
    for (const wrap of body?.querySelectorAll(`[${INSTANCE}]`).filter(isPlaceholder) || []) {
      const its = sourceOf(wrap), from = its && its !== master && !inside.includes(its) ? shown(its, [...inside, master]) : null;
      if (from) fillInstance(wrap, from, overridesOf(wrap, null), { form: "layer" });
    }
    return body;
  };
  return shown;
}
/** Whether an instance of a screen has the designer's own layers inside, read as drawInstances reads it: one that only lacks a key gets it
 *  back first (keyOwn), so what goes to the Claude canvas and what is drawn agree. In this reading only: nothing is written. */
const ownIn = (el, body) => { if (body && !isPlaceholder(el)) keyOwn(el, body); return hasOwnContent(el, body); };
/** Whether a page's or a component's markup has an element of RAW_TEXT at all, the system's own script tag aside. */
const RAW_TAG = new RegExp(`<(?:${[...RAW_TEXT].join("|")})`, "i");
const hasRaw = (html) => { if (html == null) return false; const at = bodyRange(html); return RAW_TAG.test((at ? html.slice(at.from) : html).replace(SHELL_SCRIPT, "")); };
/**
 * Whether a screen has an instance that keeps words the layer they are for doesn't take (strip-code.mjs takesWords): Baker puts them
 * on nothing. The layer is looked for in the instance as the screen has it, and in its component's main (or its variant's), as
 * drawInstances finds it.
 */
export function untakenIn(html, { file, frames = [], htmlOf, rule = {}, copies = {} }) {
  if (!html.includes(INSTANCE) || !wordsInText(html)) return false;
  if (![html, ...frames.map((f) => (f.component || f.variant ? htmlOf(f.file) : null)), ...Object.values(copies).map((c) => (typeof c === "string" ? c : c?.markup ?? null))].some(hasRaw)) return false;
  L.useLayerRule(rule.layers, rule.standIn);
  const at = bodyRange(html) || { from: 0, to: html.length }, doc = docOf(), body = new Element_(doc, "body");
  readInto(doc, body, html.slice(at.from, at.to));
  const { sourceOf, masterBody } = sourcesOf({ file, frames, htmlOf, copies });
  return body.querySelectorAll(`[${INSTANCE}]`).some((wrap) => {
    const main = masterBody(sourceOf(wrap)), here = partTags(wrap);
    return withoutUntaken(wrap.getAttribute(OVERRIDES) || "", (key) => { const part = main && partByKey(main, key); return [...here(key), ...(part ? [part.localName] : [])]; }) !== null;
  });
}

/**
 * A screen's markup with its instances drawn as Baker draws them. Nothing is written.
 * html: the screen's whole file. file: its name. frames: the file's frames ({ file, component, variants, variant }, as design.bake
 * has them). htmlOf(file): a frame's whole file as saved, or null. rule: the design system's layer rule ({ layers, standIn }).
 * → { html, filled, followed, held, lost }: the markup (the same string when nothing changed) and how many instances changed;
 * held: [{ name }] each instance left as written because it has its own layers inside, or one its component can't have given it
 * (hasOwnContent: never filled or followed over them, D4); lost: [{ name, n }] the overrides an instance asked of a part its component doesn't have, put on no other part.
 * Said by no one here: its caller reads them (F6).
 */
export function drawInstances(html, { file, frames = [], htmlOf, rule = {}, copies = {}, inside = [file] }) {
  const at = bodyRange(html);
  if (!at || !html.includes(INSTANCE)) return { html, filled: 0, followed: 0, held: [], lost: [] };
  L.useLayerRule(rule.layers, rule.standIn); // the system's rule, for keys written before texts had ids (instances.js rekey)
  const doc = docOf(), body = new Element_(doc, "body"), inner = html.slice(at.from, at.to);
  readInto(doc, body, inner);
  const instancesIn = () => { const out = []; const walk = (el) => { for (const c of el.children) { if (c.hasAttribute(INSTANCE)) out.push(c); walk(c); } }; walk(body); return out; }; // in document order, as querySelectorAll
  const all = instancesIn();
  if (!all.length) return { html, filled: 0, followed: 0, held: [], lost: [] };
  // A component's own instances first, as the page has them at the open: what shows it is written from it as it is drawn (inside: never one in itself).
  const drawnOf = (f) => { const t = htmlOf(f); return t == null || inside.includes(f) ? t : drawInstances(t, { file: f, frames, htmlOf, rule, copies, inside: [...inside, f] }).html; };
  const { sourceOf, masterBody } = sourcesOf({ file, frames, htmlOf: drawnOf, copies }), disk = sourcesOf({ file, frames, htmlOf, copies }); // disk: a component as what shows it was written from it
  const changed = new Map(); // the element now in a drawn instance's place → its source range
  const mark = (wrap, el) => { const range = changed.get(wrap) || (wrap.from != null ? [wrap.from, wrap.to] : null); changed.delete(wrap); if (range) changed.set(el, range); };
  let filled = 0, followed = 0;
  const kept = new Set(), held = [], hold = (wrap) => { if (!kept.has(wrap) && !wrap.parentElement?.closest(`[${INSTANCE}]`)) { kept.add(wrap); held.push({ name: wrap.getAttribute(INSTANCE) }); } }; // inside another one it is kept too, as on the page, and counts with that one
  const lost = [], noted = new Set(), lose = (wrap, n, el = wrap) => { if (n && !noted.has(el)) { noted.add(el); lost.push({ name: wrap.getAttribute(INSTANCE), n }); } }; // once per instance: a fill then its follow
  // app.js fillPlaceholders: an empty instance is filled from its frame as saved, in the layer form; one with its own layers inside
  // is left as written (hasOwnContent, D4).
  for (const wrap of all) {
    const master = sourceOf(wrap), mbody = masterBody(master);
    if (!mbody) continue;
    if (!isPlaceholder(wrap)) keyOwn(wrap, mbody); // a part whose key was left out, as the page's open gives it (keyParts); in this reading only
    if (hasOwnContent(wrap, mbody)) { hold(wrap); continue; }
    if (!isPlaceholder(wrap)) continue;
    const put = fillInstance(wrap, mbody, overridesOf(wrap, null), { form: "layer" });
    mark(wrap, put.el); filled++; lose(wrap, put.lost.length, put.el);
  }
  // app.js followComponents: every instance (not one inside another) written out again from its frame as saved, in the form it is
  // in; one whose markup comes out the same (or differs only in the white space at its edges) keeps its own nodes.
  for (const wrap of instancesIn()) {
    let top = wrap; while (top.parentNode) top = top.parentNode;
    if (top !== body) continue; // it stood inside an instance drawn anew above, which has its own in its place: its range is that one's
    const master = sourceOf(wrap), mbody = masterBody(master);
    if (mbody && !isPlaceholder(wrap) && hasOwnContent(wrap, mbody)) { hold(wrap); continue; } // also one whose empty instance inside, filled above, is its own content now
    if (!mbody || isPlaceholder(wrap) || wrap.parentElement?.closest(`[${INSTANCE}]`) || lookAsWritten(wrap)) continue; // saved before its own changes were stored: kept (instances.js)
    const was = wrap.outerHTML, edges = edgeless(wrap), kids = [...wrap.childNodes];
    const filledNow = fillInstance(wrap, mbody, overridesOf(wrap, null), { open: disk.masterBody(disk.sourceOf(wrap)) }), put = filledNow.el; // in the form it is in: nothing is converted (C8, Q-c)
    lose(wrap, filledNow.lost.length); // kept in its overrides, applied to no part, whether or not anything else follows
    if (put.outerHTML === was || (put === wrap && edgeless(put) === edges)) { if (put === wrap) wrap.replaceChildren(...kids); else if (changed.has(wrap)) mark(wrap, put); continue; }
    mark(wrap, put); followed++;
  }
  if (!changed.size) return { html, filled, followed, held, lost };
  // Each drawn instance in place of its source range; one inside another drawn one goes with it: by the ranges, as one filled
  // first and then written over with the one around it is no longer in it (two cuts of the same text broke the markup, 2026-12-22);
  // and one whose place was drawn over has none.
  const standing = (el) => { let n = el.parentNode; while (n && n !== body) n = n.parentNode; return n === body; };
  const ranges = [...changed].filter(([el, r], i, all) => standing(el) && !all.some(([, q]) => q !== r && q[0] <= r[0] && r[1] <= q[1]))
    .sort(([, a], [, b]) => b[0] - a[0]);
  let out = inner;
  for (const [el, [from, to]] of ranges) out = out.slice(0, from) + el.write(escDrawn) + out.slice(to);
  return { html: html.slice(0, at.from) + out + html.slice(at.to), filled, followed, held, lost, whole: around(inner) === around(out) };
}
/** The texts a screen has of its own on the instances inside its components' instances: [{ word, component }], the component the outermost
 *  one's. The Claude canvas draws each instance from its component's board, with a place for what is changed on the component's own
 *  parts only (design-canvas.mjs), so these show there as the component has them. A system's instance is sent as it stands. */
export function wordsInside(html, { file, frames = [], htmlOf, rule = {}, copies = {} }) {
  if (!html.includes(INSTANCE)) return [];
  L.useLayerRule(rule.layers, rule.standIn);
  const sources = sourcesOf({ file, frames, htmlOf, copies }), shown = shownFrom(sources), out = [];
  const walk = (el) => { for (const c of el.children) {
    if (!c.hasAttribute(INSTANCE)) { walk(c); continue; }
    const body = c.hasAttribute(SRC) ? null : shown(sources.sourceOf(c));
    if (body && !ownIn(c, body)) for (const [key, o] of Object.entries(overridesOf(c, body))) if (key.includes("/") && hasInner(body, key) && (typeof o?.text === "string" || Array.isArray(o?.lines))) out.push({ word: o.text ?? o.lines.join(" "), component: c.getAttribute(INSTANCE) });
  } };
  walk(bodyOf(html));
  return out;
}
/** A screen's markup with each change of its own on an instance inside another one (a text, a colour, a link) in the outer one's record, as the
 *  next save would put it there (one an older Baker left in the markup alone): sent so, a pull brings it back with the instance (D4). Nothing is
 *  written. */
export function withInsideRecorded(html, { file, frames = [], htmlOf, rule = {}, copies = {} }) {
  if (!html.includes(INSTANCE)) return html;
  L.useLayerRule(rule.layers, rule.standIn);
  const at = bodyRange(html), body = bodyOf(html), sources = sourcesOf({ file, frames, htmlOf, copies }), shown = shownFrom(sources), found = [];
  const walk = (el) => { for (const c of el.children) {
    if (!c.hasAttribute(INSTANCE)) { walk(c); continue; }
    const main = c.hasAttribute(SRC) ? null : shown(sources.sourceOf(c)), kept = main && !ownIn(c, main) ? overridesOf(c, null) : null;
    const more = kept ? Object.entries(overridesOf(c, main)).filter(([k]) => k.includes("/") && !(k in kept)) : [];
    if (more.length) { c.setAttribute(OVERRIDES, JSON.stringify({ ...kept, ...Object.fromEntries(more) })); found.push(c); }
  } };
  walk(body);
  return found.reduceRight((t, c) => t.slice(0, at.from + c.from) + c.write(escDrawn) + t.slice(at.from + c.to), html);
}
/** Which of a screen's outermost instances have the designer's own layers inside (hasOwnContent), by their place among them (0, 1, …): the
 *  Claude canvas gets those as they stand, never their component's version in place of what is in them (design-canvas.mjs, D4). */
export function ownLayersIn(html, { file, frames = [], htmlOf, rule = {}, copies = {} }) {
  if (!html.includes(INSTANCE)) return [];
  L.useLayerRule(rule.layers, rule.standIn);
  const { sourceOf, masterBody } = sourcesOf({ file, frames, htmlOf, copies }), out = [];
  const walk = (el) => { for (const c of el.children) if (c.hasAttribute(INSTANCE)) out.push(c); else walk(c); };
  walk(bodyOf(html));
  return out.flatMap((c, i) => { const body = masterBody(sourceOf(c)); return body && ownIn(c, body) ? [i] : []; });
}
/** What stands around a screen's outermost instances, as its markup has it: a drawing changes nothing of it. When it did, for whatever
 *  cause, the drawn screen is not the designer's (whole: false), and an export refuses it by name (F6). */
function around(markup) {
  const cuts = [], walk = (el) => { for (const c of el.children) c.hasAttribute(INSTANCE) ? cuts.push(c) : walk(c); };
  walk(bodyFromMarkup(markup));
  return cuts.reduceRight((t, c) => `${t.slice(0, c.from)}\0${t.slice(c.to)}`, markup);
}

// ── A page duplicated (ux's ruling on components, and the coordinator's on links, 2026-12-24): in the copy, an instance of a main
// copied with it names the copy, and a link to a screen or frame copied with it goes to the copy. Only those values change, read
// by the reader above (readInto) and the page's one rule for a link (link-of.mjs), never a second reader of either.
const GO = "data-go";
/** A link's value with its target taken to `links` (a Map: a target as linkOf names it → the copy's), its form kept (./ or /
 *  before, .html after); null when it names no copied target. `go`: a data-go, read whole; else an href. */
function linkTo(value, links, go) {
  if (go) return links.has(value) ? links.get(value) : null;
  const m = /^(\.?\/)?(.*?)(\.html)?$/.exec(value);
  return m && links.has(m[2]) ? `${m[1] || ""}${links.get(m[2])}${m[3] || ""}` : null;
}
/** An element's (or an override's attrs') link, as linkOf reads it: which attribute carries it and its value; null for none or "back". */
function linkAttr(get, links) {
  const target = linkOf({ getAttribute: get });
  if (!target || !links.has(target)) return null;
  return get(GO) ? { name: GO, value: get(GO), to: linkTo(get(GO), links, true) } : { name: "href", value: get("href"), to: linkTo(get("href"), links, false) };
}
/** An instance's overrides with each part's link taken to the copies, as linkOf reads it in that part's attrs; null if none changes. */
function overridesTo(o, links) {
  if (!isObj(o)) return null;
  let changed = false;
  const out = Object.fromEntries(Object.entries(o).map(([k, v]) => {
    const attrs = isObj(v) && isObj(v.attrs) ? v.attrs : null, at = attrs && linkAttr((n) => (typeof attrs[n] === "string" ? attrs[n] : null), links);
    if (!at?.to) return [k, v];
    changed = true;
    return [k, { ...v, attrs: { ...attrs, [at.name]: at.to } }];
  }));
  return changed ? out : null;
}
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const parsed = (text) => { try { return JSON.parse(text); } catch { return undefined; } };
/** The values a copy may change in a saved screen's body, element by element, as readInto reads them: each { kind, value, el, from,
 *  to } (from, to: where the value's source text is in `html`). kind: "instance" (data-bk-instance), "go" (data-go), "href", or
 *  "overrides". Null for a file with no body. What follows </body> isn't read. */
function copyValues(html) {
  const at = bodyRange(html);
  if (!at) return null;
  const doc = docOf(), body = new Element_(doc, "body"), inner = at.to - at.from, out = [];
  readInto(doc, body, html.slice(at.from, at.to));
  const take = (el, name, kind) => { const a = el.find(name); if (a && a.vFrom != null && a.vTo <= inner) out.push({ kind, value: a.value, raw: html.slice(at.from + a.vFrom, at.from + a.vTo), el, from: at.from + a.vFrom, to: at.from + a.vTo }); };
  const walk = (el) => { for (const c of el.children) { take(c, INSTANCE, "instance"); take(c, GO, "go"); take(c, "href", "href"); take(c, OVERRIDES, "overrides"); walk(c); } };
  walk(body);
  return out.sort((x, y) => x.from - y.from); // in the text's order, so each cut is made from the end without moving another
}
/** Whether an instance is a part of one around it that keeps its name (its main isn't copied, or a design system's): that component
 *  gives it, with the name it has there. Under another, the page reads it as no part of it, and its next fill drops what the
 *  designer changed in it and no save has stored yet (instances.js, sameKind; D4). One with no key is the designer's own layer. */
const givenBy = (el, names) => { const by = el.hasAttribute(OF) ? el.parentElement?.closest(`[${INSTANCE}]`) : null; return !!by && (by.hasAttribute(SRC) || !names.has(by.getAttribute(INSTANCE)) || givenBy(by, names)); };
/** What one value becomes in the copy: the new source text, or null to keep it. An overrides value is rewritten only when it is
 *  written as Baker writes it (JSON.stringify, then escaped as an attribute: “&quot;”, “&amp;”), so nothing else of it moves. */
function copyOf(x, { names, links }) {
  if (x.kind === "instance") return !x.el.hasAttribute(SRC) && names.has(x.value) && !givenBy(x.el, names) ? names.get(x.value) : null;
  if (x.kind === "go" || x.kind === "href") { const l = linkAttr((n) => x.el.getAttribute(n), links); return l && (l.name === GO) === (x.kind === "go") ? l.to : null; }
  const o = parsed(x.value), to = overridesTo(o, links);
  return to && x.raw === escAttr(JSON.stringify(o)) ? escAttr(JSON.stringify(to)) : null;
}
/** A saved screen as its page's copy holds it: each instance of a main in `names` (main's name → its copy's) names the copy, and
 *  each link to a target in `links` (a target as linkOf names it → its copy's: a file without .html, or a screen's name) goes to the
 *  copy, in a data-go, an href linkOf reads, or an instance's overrides. An instance of a design system's component (data-bk-src)
 *  keeps its name. Every other byte as written. → { html, changed }; { unread: true } for a file that would need one with no body
 *  to read it in, or overrides holding such a link not written as Baker writes them. */
export function copyMarkup(html, { names = new Map(), links = new Map() } = {}) {
  const found = copyValues(html);
  if (!found) return /data-bk-instance|data-go|href/i.test(html) ? { unread: true } : { html, changed: 0 };
  const cuts = [];
  for (const x of found) {
    const to = copyOf(x, { names, links });
    if (to != null) cuts.push({ ...x, to_: to });
    else if (x.kind === "overrides" && overridesTo(parsed(x.value), links)) return { unread: true };
  }
  return { html: cuts.reduceRight((t, x) => t.slice(0, x.from) + x.to_ + t.slice(x.to), html), changed: cuts.length };
}
/** Whether `after` is `before` with only what copyMarkup may change changed, each as it would change it (or kept), read again from
 *  both texts: the same elements' values in the same places, and every other byte the same. */
export function onlyCopyChanges(before, after, { names = new Map(), links = new Map() } = {}) {
  const a = copyValues(before), b = copyValues(after);
  if (!a || !b) return before === after;
  if (a.length !== b.length) return false;
  const blank = (t, xs) => xs.reduceRight((s, x) => s.slice(0, x.from) + s.slice(x.to), t);
  if (blank(before, a) !== blank(after, b)) return false;
  return a.every((x, i) => { const y = b[i]; if (y.kind !== x.kind) return false; if (y.raw === x.raw) return true; const to = copyOf(x, { names, links }); return to != null && y.raw === to; });
}

// ── A model's markup of the file's design system's components, as linked instances. The model writes the system's markup as its README tells it; Baker
// finds a component in it by structure, with no model call (M1): an element with its main's top tag and root class (both read from
// the system, D1), walked child by child against the main as “Replace with component…” walks a layer (instances.js asInstanceOf).
// What differs is kept as the instance's own changes (C23). One that can't be linked without changing what it shows (a part with no
// place in the main, a part of the main it left out, other words where the main takes none) stays as written, plain layers, and is
// named (D4, F6). An instance written by the model, or one inside one, is left as it is.
const quietText = (s) => String(s).replace(/\s+/g, " ").trim();
const ownAttrsOf = (el) => el.attributes.filter((a) => a.name !== "data-layer" && !a.name.toLowerCase().startsWith("data-bk-")).map((a) => `${a.name}=${a.name === "class" ? el.classList.slice().sort().join(" ") : a.value}`).sort().join("\n");
/** Whether two elements show the same: tag, own attributes (class by name), text and elements inside, in order; white space between elements aside. */
function showsSame(a, b) {
  if (a.localName !== b.localName || ownAttrsOf(a) !== ownAttrsOf(b)) return false;
  const ka = a.children, kb = b.children;
  if (ka.length !== kb.length) return false;
  if (!ka.length) return quietText(a.textContent) === quietText(b.textContent);
  const words = (el) => quietText(el.childNodes.filter((n) => n.nodeType === 3).map((n) => n.data).join(" "));
  return words(a) === words(b) && ka.every((c, i) => showsSame(c, kb[i]));
}
/**
 * markup: a model's answer (an element, a fragment or a screen's root). mains: [{ name, markup, rootClass }], each component of the
 * file's system that can be linked, at the version the file draws it from (its copy when it has one). before: markup already on the
 * screen before the call, each element's outerHTML with its white space made one (an edit's plain copies stay as they are). rule: the
 * system's layer rule. editedTop: the answer's top element is the layer the call edited (a layer's answer, a screen's change), so
 * never new. → { html (the same string when nothing changed), linked: [name], plain: [name] }.
 */
export function linkSystemParts(markup, { mains = [], before = new Set(), rule = {}, known = new Set(), editedTop = false } = {}) {
  const none = { html: markup, linked: [], plain: [], unknown: [] };
  if (typeof markup !== "string" || !markup) return none;
  const read = mains.map((m) => { const body = bodyFromMarkup(m.markup), top = body.children[0]; return top && typeof m.rootClass === "string" && top.classList.includes(m.rootClass) ? { ...m, body, tag: top.localName } : null; }).filter(Boolean);
  if (!read.some((m) => markup.includes(m.rootClass)) && !markup.includes(INSTANCE)) return none;
  L.useLayerRule(rule.layers, rule.standIn);
  const doc = docOf(), body = new Element_(doc, "body");
  readInto(doc, body, markup);
  const put = [], linked = [], plain = [], unknown = [];
  // An element already on the screen before the call stays as it is, even when the call changed it: its whole markup as it was; the
  // edited layer itself (editedTop: the answer's top element); its layer id, when it has one; with none, the same component at the
  // same place among its siblings under the same layer. Only what the model added is linked.
  const wasThere = (c, fits) => {
    if (before.has(quietText(c.outerHTML)) || (editedTop && c.parentElement === body)) return true;
    const id = c.getAttribute("data-layer");
    if (id) return !!before.ids?.has(id);
    // Without an id: new only when that component has more copies under that layer than before and its place among its siblings
    // held none of them before; anything else is an old one, moved or changed (in doubt, plain).
    const counted = (root) => { let n = 0; const go = (el) => { for (const x of el.children) { if (!x.getAttribute("data-layer") && x.classList.includes(root) && layerAbove(x, body) === layerAbove(c, body)) n++; go(x); } }; go(body); return n; };
    return fits.some((m) => { const k = `${layerAbove(c, body)}|${m.rootClass}`, had = before.counts?.get(k) || 0; return had > 0 && (counted(m.rootClass) <= had || before.places?.has(`${k}|${placeOf(c)}`)); });
  };
  const walk = (el) => {
    for (const c of el.children) {
      if (c.hasAttribute(INSTANCE)) {
        // A placeholder the model wrote (empty, never filled): one naming a system component is the system's, and filled from its
        // main as Insert's; one naming the file's own component is left to the file's fill; one naming neither is never left
        // empty: a plain layer that shows its name, said (F6, W3). Any other instance, and what is inside it: as it is.
        if (!isPlaceholder(c) || before.has(quietText(c.outerHTML))) continue;
        const name = c.getAttribute(INSTANCE), src = c.getAttribute(SRC), m = read.find((x) => x.name === name);
        if (m && (src === "system" || (src == null && !known.has(name)))) {
          if (src == null) { const at = c.attrs.findIndex((a) => a.name === INSTANCE), el2 = c.cloneNode(true); el2.attrs.splice(at + 1, 0, { name: SRC, value: "system" }); el2.raw = null; put.push([c, el2]); }
          linked.push(name);
        } else if (!(src == null && known.has(name))) {
          const el2 = c.cloneNode(false);
          el2.attrs = el2.attrs.filter((a) => !a.name.toLowerCase().startsWith("data-bk-"));
          el2.append(doc.createTextNode(String(name).slice(0, 40)));
          put.push([c, el2]); unknown.push(String(name).slice(0, 40));
        }
        continue;
      }
      const fits = read.filter((m) => m.tag === c.localName && c.classList.includes(m.rootClass));
      if (fits.length && !wasThere(c, fits)) {
        // Every component it can be without changing what it shows; of several, only one clearly the closest (the fewest changes of
        // its own): a tie stays as written, since a wrong link is worse than none.
        const can = [];
        for (const m of fits) {
          const got = I.asInstanceOf(c, m.body, m.name);
          if (!got.lost && showsSame(got.el, c)) can.push({ el: got.el, name: m.name, size: (got.el.getAttribute(OVERRIDES) || "").length });
        }
        can.sort((a, b) => a.size - b.size);
        const made = can.length === 1 || (can.length > 1 && can[0].size < can[1].size) ? can[0] : null;
        if (made) {
          const at = made.el.attrs.findIndex((a) => a.name === INSTANCE);
          made.el.attrs.splice(at + 1, 0, { name: SRC, value: "system" }); made.el.raw = null; // right after data-bk-instance, as Insert writes it (contract §2)
          put.push([c, made.el]); linked.push(made.name); continue;
        }
        plain.push(fits[0].name); // as written, and said: walked on, a part inside it may still be one
      }
      walk(c);
    }
  };
  walk(body);
  if (!put.length) return { ...none, linked, plain, unknown };
  let out = markup;
  for (const [c, el] of put.sort(([a], [b]) => b.from - a.from)) out = out.slice(0, c.from) + el.write(escDrawn) + out.slice(c.to);
  return { html: out, linked, plain, unknown };
}
/** Each element of markup, its outerHTML with its white space made one: what linkSystemParts leaves as it is in an edit. */
export function elementsIn(markup) {
  const out = new Set();
  if (typeof markup !== "string" || !markup) return out;
  const doc = docOf(), body = new Element_(doc, "body");
  readInto(doc, body, markup);
  // Beside each element's whole markup, what finds it again once a call changed it (the coordinator, 2026-12-26: a plain copy that was
  // there stays plain when the call changes it too): its layer id, and, for one with none, its classes under the nearest layer.
  out.ids = new Set(); out.counts = new Map(); out.places = new Set();
  const walk = (el) => { for (const c of el.children) { out.add(quietText(c.outerHTML)); const id = c.getAttribute("data-layer");
    if (id) out.ids.add(id); else for (const cls of c.classList) { const k = `${layerAbove(c, body)}|${cls}`; out.counts.set(k, (out.counts.get(k) || 0) + 1); out.places.add(`${k}|${placeOf(c)}`); }
    walk(c); } };
  walk(body);
  return out;
}
/** el's place among its parent's elements. */
const placeOf = (el) => (el.parentNode?.children || []).indexOf(el);
/** The layer id of the nearest element above el that has one, up to top (not included); "" with none. */
function layerAbove(el, top) { for (let p = el.parentElement; p && p !== top; p = p.parentElement) { const id = p.getAttribute("data-layer"); if (id) return id; } return ""; }

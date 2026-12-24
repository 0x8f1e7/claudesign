// A Baker file as a Claude Design canvas, and back (PLAN.md, "Sync, both ways, with a Claude Design canvas").
// The canvas is Claude's own editor (the "Design" artifact type): `project/canvas.json` lays out the artboards, and each
// artboard is one `.dc.html` file. Baker writes those files from a file's screens (toCanvas) and turns an artboard the
// canvas edited back into the screen's markup (fromArtboard). Both are plain text work: nothing here reads disk or runs.

import crypto from "node:crypto";
import { readable } from "./renderer/src/names.mjs"; // a stem made readable, as the page does
import { drawInstances } from "./instance-fill.mjs"; // the page's own rule for a held instance (instances.js hasOwnContent)
import { heldByText, runsCode, changeRuns, attributeValue, RAW_TEXT, takesWords } from "./renderer/src/strip-code.mjs"; // the text rule (D11)
import { svgHolds } from "./svg-read.mjs";

export const DESIGN_TYPE = "https://claude.ai/artifact/QKN21svewxgyPb6SYRqWnd";
const ROOT = "data-baker-screen"; // the artboard's root element: the screen's <body>, at the frame's size
const GX = 80, GY = 140, SECTION_GAP = 200, TITLE_ROOM = 240; // as Baker's canvas spaces them; a title needs 223 px above its row on the canvas
const ZWSP = "​";
const hash = (text) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** "01-chon-ky-han--default.html" → "01-chon-ky-han--default.dc.html": a screen's artboard keeps its name. */
export const boardOf = (file) => file.replace(/\.html$/, ".dc.html");
export const fileOf = (board) => board.replace(/\.dc\.html$/, ".html");

/** A design system's namespace on the canvas: the global its README names (window.Acme → "acme"), else its id. */
export function namespaceOf(readme, id) {
  const g = (String(readme || "").match(/defines\s+`?window\.([A-Za-z][A-Za-z0-9_]{0,40})`?/) || [])[1];
  return (g || id).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+/, "").slice(0, 64) || "ds";
}

// The parts of a Baker screen: what is in <body> (without its scripts), the body's own style, its title and language.
function partsOf(html) {
  const open = html.search(/<body[^>]*>/i), close = html.toLowerCase().lastIndexOf("</body>");
  if (open < 0 || close < 0) return null;
  const tag = html.slice(open, open + html.slice(open).indexOf(">") + 1);
  const inner = html.slice(open + tag.length, close);
  const tail = (inner.match(/(?:\s*<script(?=[\s/>])[^>]*>[\s\S]*?<\/script>)+\s*$/i) || [""])[0]; // the scripts at the end: the system's, and Baker's own
  return {
    head: html.slice(0, open), tag, tail, end: html.slice(close),
    content: inner.slice(0, inner.length - tail.length).replace(/<script(?=[\s/>])[^>]*>[\s\S]*?<\/script>/gi, ""),
    style: (tag.match(/\sstyle="([^"]*)"/i) || [])[1] || "",
    title: ((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || "").trim(),
    lang: (html.match(/<html[^>]*\slang="([A-Za-z-]{2,12})"/i) || [])[1] || "en",
  };
}
const decls = (style) => style.split(";").map((d) => d.trim()).filter(Boolean);
const keyOf = (d) => d.slice(0, d.indexOf(":")).trim().toLowerCase();
const FRAME_KEYS = new Set(["width", "height", "position", "overflow", "margin"]);

// ── Components made in a Baker file (Pages, step 3) ─────────────────────────
// On the canvas a component is what it is in Baker, a frame of its own: its artboard. An instance in a screen keeps its
// wrapper (<div data-bk-instance>) and holds, in place of the component's markup written out, a <dc-import> of that
// artboard: the canvas draws the component there and keeps it in step, as Baker does. What an instance changes on its
// component goes as a prop on the import; the component's artboard has a hole for it ({{ t1 }}), whose default is the
// component's own text. A pull turns each import back into an empty instance, its changes in data-bk-overrides, which
// Baker fills from the component (app/renderer/src/instances.js).
// The server has no HTML parser: the markup is read as a browser writes it (every element closed, attributes in double
// quotes), with the same keys the editor gives an instance's elements.
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW = new Set(["script", "style", "textarea", "title", "noscript"]);
const TAG = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
/** The elements of serialized HTML as a tree: each with its name, attributes' text, where its start tag begins (start),
 *  where its content begins (inner) and ends (close), and where it ends (end). */
function elementsOf(html) {
  const root = { name: "#root", attrs: "", start: 0, inner: 0, close: html.length, end: html.length, children: [] }, stack = [root];
  const lower = html.toLowerCase();
  TAG.lastIndex = 0;
  let m;
  while ((m = TAG.exec(html))) {
    if (m[0].startsWith("<!--")) continue;
    if (m[1]) {
      const name = m[1].toLowerCase(), at = stack.findLastIndex((e, i) => i > 0 && e.name === name);
      if (at < 0) continue;
      for (let j = stack.length - 1; j >= at; j--) { stack[j].close = m.index; stack[j].end = j === at ? m.index + m[0].length : m.index; }
      stack.length = at;
      continue;
    }
    const name = m[2].toLowerCase(), el = { name, attrs: m[3] || "", start: m.index, inner: m.index + m[0].length, children: [], parent: stack.at(-1) };
    el.parent.children.push(el);
    if (VOID.has(name) || m[4]) { el.close = el.end = el.inner; continue; }
    if (RAW.has(name)) {
      const stop = lower.indexOf(`</${name}`, el.inner), close = stop < 0 ? html.length : stop;
      el.close = close; el.end = stop < 0 ? html.length : html.indexOf(">", stop) + 1 || html.length;
      TAG.lastIndex = el.end;
      continue;
    }
    stack.push(el);
  }
  for (const e of stack.slice(1)) { e.close = e.end = html.length; }
  return root;
}
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, "\u00a0").replace(/&amp;/g, "&");
const escText = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");
// One attribute of a tag, read from where the last one ended: its name, then its value in double, single or no quotes.
const ATTR = /\s+([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/y;
/** An attribute of an element, as its value (null when it has none): one of its own attributes, never a name that reads like one
 *  inside another's quoted value (title="see alt=x"). */
const attrOf = (el, name) => { const v = writtenOf(el, name); return v === null ? null : unesc(v); };
/** The same, as the file writes it. */
function writtenOf(el, name) {
  const want = name.toLowerCase(), re = new RegExp(ATTR.source, "y");
  for (let m; (m = re.exec(el.attrs));) if (m[1].toLowerCase() === want) return m[2] ?? m[3] ?? m[4] ?? "";
  return null;
}
/** The start tag of an element with one attribute set (a value) or taken off (null). One it already has is set where it stands,
 *  so the tag keeps its attributes' order (a pull writes back exactly what was sent, F6); a new one goes last. The attribute is
 *  found among the tag's own attributes, never inside another one's quoted value. */
function withAttr(html, el, name, value) {
  const tag = html.slice(el.start, el.inner), end = tag.endsWith("/>") ? tag.length - 2 : tag.length - 1, head = tag.slice(0, end);
  let at = null, m;
  const re = new RegExp(ATTR.source, "y");
  re.lastIndex = (head.match(/^<[^\s/>]+/) || [""])[0].length;
  while ((m = re.exec(head))) if (m[1].toLowerCase() === name.toLowerCase()) { at = { from: m.index, to: m.index + m[0].length, space: m[0].match(/^\s+/)[0] }; break; }
  if (value === null) return at ? head.slice(0, at.from) + head.slice(at.to) + tag.slice(end) : tag;
  return at ? `${head.slice(0, at.from)}${at.space}${name}="${value}"${head.slice(at.to)}${tag.slice(end)}` : `${head} ${name}="${value}"${tag.slice(end)}`;
}
// Instances' keys and overrides mirror the editor's (app/renderer/src/instances.js, layers.js ruleLayer), line for line:
// the editor works on the DOM, this on the tokenizer's tree, so the rule is written twice and must change in both.
// Texts are layers with ids of their own (owner, 2026-12-05, D1): an instance written before keyed a text by place
// ("k2x9qa.0.1"); such a key is read as the text's key now (rekeyOf), when the sync reads overrides and when it writes them.
const LAYER_SKIP = new Set(["script", "style", "br", "template"]); // layers.js SKIP
const MATH_TEXT = new Set(["mi", "mo", "mn", "ms", "mtext"]); // where HTML starts again inside MathML, as inside an SVG foreignObject
/** The design system's layer rule (a profile's client.layers and standIn): a class prefix, or every element; a stand-in attribute. */
function layerRuleOf(ds) {
  const prefix = ds?.layers?.classPrefix, standIn = ds?.standIn;
  return { prefix: typeof prefix === "string" && /^[A-Za-z_][A-Za-z0-9_-]{0,30}$/.test(prefix) ? prefix : null,
    standIn: typeof standIn === "string" && /^data-[a-z][a-z0-9-]{0,30}$/.test(standIn) ? standIn : null };
}
/** A layer by the design system's own rule (layers.js ruleLayer): an instance, a class with the prefix (with none, any HTML
 *  element but script, style, br, template, and an <svg>), a stand-in. html: the element is in HTML's namespace. */
const ruleLayer = (el, html, rule) => attrOf(el, "data-bk-instance") !== null
  || (rule.prefix ? (attrOf(el, "class") || "").split(/[\t\n\f\r ]+/).some((c) => c.startsWith(rule.prefix)) : !LAYER_SKIP.has(el.name) && (html || el.name === "svg"))
  || (!!rule.standIn && attrOf(el, rule.standIn) !== null);
/** Every element under a root by its key, as the editor's instances name them (instances.js keyed): a layer by its id,
 *  any other element by the key of what holds it and its place there; not into an instance (it has keys of its own).
 *  then (a layer rule): the keys as they were before texts had ids, when an id counted only on a layer by that rule. */
function keyedOf(root, then = null) {
  const out = new Map();
  const walk = (el, key, html) => {
    let i = 0;
    for (const c of el.children) {
      if (c.name === "script" || c.name === "noscript") continue;
      const own = html && c.name !== "svg" && c.name !== "math", id = attrOf(c, "data-layer");
      const k = id && (!then || ruleLayer(c, own, then)) ? id : `${key}.${i}`; i++;
      out.set(k, c);
      if (attrOf(c, "data-bk-instance") === null) walk(c, k, own || c.name === "foreignobject" || MATH_TEXT.has(c.name));
    }
  };
  walk(root, "", true);
  return out;
}
/** A key as the component names it now, from one an instance may have been written with (instances.js rekey): an old key of
 *  a text (or of what is inside it) becomes that element's key now; a key the component has now stays as it is. */
function rekeyOf(root, rule) {
  if (!root) return (key) => key;
  const now = keyedOf(root), byEl = new Map([...now].map(([k, el]) => [el, k]));
  let then = null;
  return (key) => { if (now.has(key)) return key; then ||= keyedOf(root, rule); return byEl.get(then.get(key)) ?? key; };
}
/** Text, and line breaks: what an override of an element's words may change (instances.js onlyText). */
const onlyText = (el) => el.children.every((c) => c.name === "br");
// A text's lines travel on the canvas as one prop value, a line separator (U+2028) where the text has a <br>: a newline
// may be in the markup's own text (a model's indentation), and would come back as a line break that was never there.
const LINE = "\u2028", LINES_MAX = 200;
/** An override's words as a prop value: { lines } (as fillInstance takes them: at most 200 strings) before { text }. */
const wordsOf = (o) => !o || typeof o !== "object" ? undefined
  : Array.isArray(o.lines) && o.lines.length <= LINES_MAX && o.lines.every((l) => typeof l === "string") ? o.lines.join(LINE)
  : typeof o.text === "string" ? o.text : undefined;
/** A prop value as an override's words: several lines as { lines }, one as { text }; null when there are too many lines. */
const wordsAs = (v) => { const lines = v.split(LINE); return lines.length === 1 ? { text: v } : lines.length <= LINES_MAX ? { lines } : null; };
/** An element's own words (it holds only text and <br>), a line separator for each <br>; comments are no words. */
function linesIn(html, el) {
  let out = "", at = el.inner;
  for (const c of el.children) { out += html.slice(at, c.start) + LINE; at = c.end; }
  return unesc((out + html.slice(at, el.close)).replace(/<!--[\s\S]*?-->/g, ""));
}
/** The name of the file's component an instance is tied to; null for a design system's instance (data-bk-src, Canvas's contract
 *  for system components §2), which is filled only from the file's copy, never from a frame of the same name: it goes flat. */
const fileComponentOf = (el) => (attrOf(el, "data-bk-src") === null ? attrOf(el, "data-bk-instance") : null);
/** The file's own instances among `wraps` (each one not inside another) that hold layers their component can't have given them,
 *  a "held" instance (instances.js hasOwnContent, run by instance-fill.mjs as an open or the export runs it): never drawn from its
 *  component (D4). Each is read alone, which asks the rule the same as in its screen: a held instance is told by what it holds and
 *  its component, never by what is around it. An empty one is never held, and a design system's goes as its markup already.
 *  file: the screen's file. frames: the file's frames as design.bake has them. htmlOf(file): a frame's markup, or null. */
function heldAmong(content, wraps, { file, frames, htmlOf, ds }) {
  const out = new Set(), rule = { layers: ds?.layers, standIn: ds?.standIn };
  for (const w of wraps) {
    if (fileComponentOf(w) === null || !content.slice(w.inner, w.close).trim()) continue;
    if (drawInstances(`<body>${content.slice(w.start, w.end)}</body>`, { file, frames, htmlOf, rule }).held.length) out.add(w);
  }
  return out;
}
const instancesOf = (root) => { const out = []; const walk = (el) => { for (const c of el.children) { if (attrOf(c, "data-bk-instance") !== null) out.push(c); else walk(c); } }; walk(root); return out; };
/** An instance's overrides; none when a browser reads no record there (attributeValue: its reading of the file's text). */
const overridesIn = (el) => { try { JSON.parse(attributeValue(writtenOf(el, "data-bk-overrides") || "{}")); const o = JSON.parse(attrOf(el, "data-bk-overrides") || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; } };
// An instance's style is overridden declaration by declaration and its classes name by name (instances.js, owner 2026-12-17:
// { style: { name: value | null }, classes: { add, remove } }), beside { text | lines } and { attrs }. The canvas has no such
// thing: it takes an element's style and class whole, as a prop (the component's own, then a whole attrs.style or attrs.class,
// then these on top, as fillInstance puts them); a pull gives them back by name, against the component (styleDiff, classDiff).
// The same rules as instances.js declarationsOf, putStyle, putClasses, styleDiff, classDiff: written twice, changed in both.
function declarationsOf(text) {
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
// Where a layer-form instance sits in its screen (instances.js PLACE): on its own element, never an override.
const PLACE = /^(position|left|top|right|bottom|inset(-.+)?|margin(-.+)?|flex|flex-grow|flex-shrink|flex-basis|align-self|justify-self|order|grid-area|grid-(row|column)(-start|-end)?|z-index)$/;
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
/** A style with an override's declarations put on it (null takes one away). */
function styleWith(text, style) {
  const decls = declarationsOf(text);
  for (const [k, v] of Object.entries(style)) {
    const name = String(k).toLowerCase();
    if (!PROPERTY.test(name)) continue;
    if (v === null) decls.delete(name); else if (typeof v === "string" && v.trim() && !/[;{}]/.test(v.replace(/\([^)]*\)|"[^"]*"|'[^']*'/g, ""))) decls.set(name, v.trim());
  }
  return [...decls].map(([k, v]) => `${k}: ${v}`).join("; ");
}
/** A class list with an override's names added and taken away. */
function classWith(text, classes) {
  const names = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === "string" && /^[^\s]+$/.test(n)) : []);
  const gone = new Set(names(classes.remove)), now = text.split(/\s+/).filter((n) => n && !gone.has(n));
  for (const n of names(classes.add)) if (!now.includes(n)) now.push(n);
  return now.join(" ");
}
/** What a style changes on the component's, by declaration; in the order a kept override had them (was), new ones after. */
function styleDiff(now, then, was = null) {
  const a = declarationsOf(now), b = declarationsOf(then), out = {};
  for (const [k, v] of a) if (b.get(k) !== v) out[k] = v;
  for (const k of b.keys()) if (!a.has(k)) out[k] = null;
  const order = isObj(was) ? Object.keys(was) : [], at = (k) => (order.includes(k) ? order.indexOf(k) : order.length);
  return Object.fromEntries(Object.entries(out).sort(([x], [z]) => at(x) - at(z)));
}
/** What a class list changes on the component's: the names added and taken away, or null. */
function classDiff(now, then) {
  const a = now.split(/\s+/).filter(Boolean), b = then.split(/\s+/).filter(Boolean), add = a.filter((n) => !b.includes(n)), remove = b.filter((n) => !a.includes(n));
  return add.length || remove.length ? { ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) } : null;
}
/** An instance in the layer form (C19): the component's top element is the instance (it carries its key); a wrap never does. */
const layerForm = (el) => attrOf(el, "data-bk-of") !== null;
/** An attribute prop's value on an instance: a whole attrs value, or the element's style or class with the override's on top.
 *  base: the component element's own value of that attribute (null: it has none), read from the element unless given. */
function attrValueOf(o, k, base = k.el ? attrOf(k.el, k.attr) : null) {
  if (!isObj(o)) return undefined;
  const raw = isObj(o.attrs) && k.attr in o.attrs ? o.attrs[k.attr] : undefined, whole = raw === undefined ? undefined : raw ?? "";
  if (k.attr === "style" && isObj(o.style)) return styleWith(whole ?? base ?? "", o.style);
  if (k.attr === "class" && isObj(o.classes)) return classWith(whole ?? base ?? "", o.classes);
  return raw; // null: the attribute taken off on this use, sent as the raw null (NONE), which the canvas leaves off the element
}
/** Edits to a text, applied from the last: [{ from, to, text }]. Two that overlap, or start at the same place, would write a
 *  broken board: they are refused (F6), with a reason the sync gives the designer, and nothing is laid out. */
const OVERLAP = "one of its components could not be laid out on the canvas";
export function edited(html, edits) {
  const up = [...edits].sort((a, z) => a.from - z.from || a.to - z.to);
  for (let i = 1; i < up.length; i++) if (up[i].from < up[i - 1].to || up[i].from === up[i - 1].from) throw Object.assign(new Error(OVERLAP), { refusal: true });
  return up.reverse().reduce((t, e) => t.slice(0, e.from) + e.text + t.slice(e.to), html);
}
/** Whether an SVG kept as data is only a drawing, and one that can be read whole, as a file's own pictures are judged (pictures.mjs). */
function drawing(uri) {
  const [, meta, data] = uri.match(/^data:([^,;]*[^,]*),?([\s\S]*)$/) || [];
  try { const text = /;base64$/.test(meta) ? Buffer.from(data, "base64").toString("utf8") : decodeURIComponent(data); return !runsCode(text) && !svgHolds(text); } catch { return false; }
}
const HOLE = (prop) => `\u0000${prop}\u0000`; // a hole, written as {{ prop }} once the canvas's own braces are escaped
// "No attribute" on the canvas. Its format (the Design type's format.md) gives a hole that is an attribute's whole value its raw
// value, and renders as React does, which leaves an attribute off when that value is null or undefined. So: an import's prop for
// an attribute taken off on that use is {{ none }}, the board's own null (renderVals); a hole for an attribute the component does
// not have defaults to null, never "". Every attribute hole Baker writes is a whole value (withAttr), never inside other text.
const NONE = "none", NONE_HOLE = /^\{\{\s*none\s*\}\}$/;

/** The layer a comment on the canvas is on, in the screen's own markup. The canvas anchors a comment to an element, by its
 *  place under the artboard's <x-dc> ("#87:1/0/1/3": 1 is the screen's root as toCanvas writes it, then each element child
 *  by its place); in the screen that is the same place under <body>. Into an instance the canvas has the component's
 *  import, not its markup: the comment is on the instance. → { id, path (from <body>), tag, cls, text } or null.
 *  The path is walked twice: counting every element child, and leaving <style> out. The canvas's anchor may count either
 *  way: an anchor is recorded on the markup the canvas had then, and a screen may have gained a <style> since (seen
 *  2026-12-06: 01-screen--idea-2's root got one 1.5 h after its two comments, which then resolved to nothing). The walk
 *  whose element the anchor's label names (shape "Profile") is kept; else the one that reaches an element, the first if
 *  both do. `label`: the label's last part, as the canvas writes it. The path returned is always Baker's own count.
 *  A walk that ends on (or passes through) an element that is not drawn (<style>, <script>, …) never wins (QA, 2026-12-06:
 *  "1/0/0" with label text kept the root's <style>). */
const UNDRAWN = new Set(["style", "script", "noscript", "template", "title", "meta", "link"]);
export function layerAtPath(html, steps, label = "") {
  const p = partsOf(html);
  if (!p || !Array.isArray(steps) || steps.length < 2 || steps.length > 41 || steps[0] !== 1 || !steps.every((i) => Number.isInteger(i) && i >= 0 && i < 2000)) return null;
  const root = elementsOf(p.content);
  const walk = (skip) => {
    let el = root;
    const path = [];
    for (const i of steps.slice(1)) {
      if (el.name !== "#root" && attrOf(el, "data-bk-instance") !== null) break;
      const next = skip ? el.children.filter((c) => c.name !== "style")[i] : el.children[i];
      if (!next || UNDRAWN.has(next.name)) return null; // a comment is never on what is not drawn: the other walk, or none
      path.push(el.children.indexOf(next));
      el = next;
    }
    const text = unesc(p.content.slice(el.inner, el.close).replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, "").replace(/<[^>]*>/g, ""));
    return { id: attrOf(el, "data-layer"), path, tag: el.name, cls: attrOf(el, "class") || "", text };
  };
  const squash = (s) => String(s).replace(/\s+/g, " ").trim().toLowerCase();
  const name = squash((String(label).match(/^[a-z]+\s+"(.+)"$/i) || [])[1] || "");
  const found = [walk(false), walk(true)].filter(Boolean);
  return (name && found.find((at) => squash(at.text) === name)) || found[0] || null;
}

/**
 * The canvas's files for one Baker file.
 * file: { title, pages: [{ id, name, sections: [{ id, title, frames: [{ file, kind, name?, width?, height? }] }] }],
 *         screens: [{ file, html, own? }], device: { width, height },
 *         ds: { title, namespace, base, artifact, version, files: [path under project/, copied from its artifact], made: { path: text Baker makes } } }
 * file.places: the last sync's `components`, given while a board a pull left out still holds an edit there: it names its changes by them.
 * kept: the canvas.json the canvas has now, if any (its keys and entries Baker does not write are kept).
 * → { files: { "project/…": text }, copies: { "project/ds/…": { artifact, path, ver? } }, boards: [board path] }
 */
export function toCanvas(file, kept = null, now = new Date()) {
  const { ds } = file, W = file.device.width, H = file.device.height;
  // A board's title, as the designer reads the screen in Baker: file.names (file → { label }, names.mjs), else the page's
  // fallback, its stem made readable ("Transfer · Default"). Only in canvas.json, never in the markup (D3).
  const plain = (t) => String(t).replace(/[\u0000-\u001f\u007f]/g, "");
  const unslug = (file) => { const stem = file.replace(/\.html$/, ""); return stem.includes("--") ? `${readable(stem.split("--")[0])} · ${readable(stem.split("--")[1] || "default")}` : readable(stem); };
  const byFile = new Map(file.screens.map((s) => [s.file, s]));
  const files = {}, boards = {}, order = [], notes = {}, placed = new Set();
  for (const page of file.pages) {
    let top = 0;
    for (const section of page.sections) {
      const shown = section.frames.filter((f) => byFile.has(f.file) && !placed.has(f.file));
      if (!shown.length && !section.title) continue;
      for (const f of shown) placed.add(f.file);
      const screens = shown.filter((f) => f.kind !== "frame"), frames = shown.filter((f) => f.kind === "frame");
      const slugs = [...new Set(screens.map((f) => f.file.split("--")[0]))].sort(), next = new Map(slugs.map((s) => [s, 0]));
      let width = slugs.length * (W + GX) + frames.reduce((n, f) => n + (f.width || W) + GX, 0) - GX;
      if (section.title) {
        notes[`s-${page.id}-${section.id}`.slice(0, 40)] = { x: 0, y: top, text: section.title, kind: "title1", maxW: Math.max(width, 800), page: page.id };
        top += TITLE_ROOM;
      }
      let tall = 0;
      const put = (f, x, y, w, h, title) => { const b = boardOf(f.file); boards[b] = { x, y, w, h, title, page: page.id }; order.push(b); };
      for (const f of screens) {
        const slug = f.file.split("--")[0], c = slugs.indexOf(slug), r = next.get(slug);
        next.set(slug, r + 1);
        put(f, c * (W + GX), top + r * (H + GY), W, H, plain(file.names?.get(f.file)?.label || unslug(f.file)));
        tall = Math.max(tall, (r + 1) * (H + GY));
      }
      let x = slugs.length * (W + GX);
      for (const f of frames) {
        const w = f.width || W, h = f.height || H;
        put(f, x, top, w, h, (f.component ? "❖ " : "") + plain(f.name || readable(f.file.replace(/\.html$/, ""))));
        tall = Math.max(tall, h + GY); x += w + GX;
      }
      top += (tall || 120) + SECTION_GAP;
      width = 0;
    }
  }
  // The file's components: each one's artboard, and what its instances change on it, as props.
  const comps = new Map(), contents = new Map();
  for (const page of file.pages) for (const section of page.sections) for (const f of section.frames)
    if (f.kind === "frame" && f.component && byFile.has(f.file) && boards[boardOf(f.file)] && !comps.has(f.component)) comps.set(f.component, { name: f.component, file: f.file, stem: boardOf(f.file).replace(/\.dc\.html$/, ""), w: f.width || W, h: f.height || H, keys: new Map() });
  // A variant made in the file (design.bake: variant { of: its main's file, value }, owner 2026-12-19, Q-V2): its frame's board is
  // what an instance showing it (data-bk-variant, the same value) imports, with holes of its own; its keys are its main's (a
  // variant frame keeps the main's layer ids). A value with no frame imports the main's board. As instances.js writes it.
  const mains = new Map([...comps.values()].map((c) => [c.file, c])), variants = [];
  for (const page of file.pages) for (const section of page.sections) for (const f of section.frames) {
    const m = f.kind === "frame" && !f.component && isObj(f.variant) && typeof f.variant.value === "string" ? mains.get(f.variant.of) : null;
    if (!m || !byFile.has(f.file) || !boards[boardOf(f.file)] || (m.variants ||= new Map()).has(f.variant.value)) continue;
    const v = { name: m.name, variant: f.variant.value, file: f.file, stem: boardOf(f.file).replace(/\.dc\.html$/, ""), w: f.width || W, h: f.height || H, keys: new Map() };
    m.variants.set(v.variant, v); variants.push(v);
  }
  const all = [...comps.values(), ...variants];
  /** What an instance imports: its variant's entry when its main has that variant, else its main's. */
  const entryOf = (wrap) => { const c = comps.get(fileComponentOf(wrap)), v = attrOf(wrap, "data-bk-variant"); return c && ((v !== null && c.variants?.get(v)) || c); };
  for (const b of order) { const p = partsOf(byFile.get(fileOf(b)).html); if (p) contents.set(b, { p, tree: elementsOf(p.content) }); }
  // A held instance goes as its own markup, as a system's does: an import would draw the component over the layers it holds, and a
  // pull would bring the component back over them (D4, F6). It gives its component no holes either: nothing imports it.
  const frames = file.pages.flatMap((page) => page.sections.flatMap((section) => section.frames)).filter((f) => f.kind === "frame");
  const held = new Set();
  if (comps.size) for (const [b, { p, tree }] of contents) for (const w of heldAmong(p.content, instancesOf(tree), { file: fileOf(b), frames, htmlOf: (f) => byFile.get(f)?.html ?? null, ds })) held.add(w);
  // An instance's overrides by the keys its component has now (an old key of a text read as the text's key).
  const rule = layerRuleOf(ds);
  for (const c of all) c.named = rekeyOf(contents.get(boardOf(c.file))?.tree, rule);
  const overridesOf = (wrap, c) => Object.fromEntries(Object.entries(overridesIn(wrap)).map(([key, o]) => [c.named(key), o]));
  // One with the designer's own layers inside stays as it stands on the canvas too (screens[].own: their places, instance-fill.mjs ownLayersIn).
  const linkable = (b, tree) => { const own = byFile.get(fileOf(b)).own; return own?.length ? instancesOf(tree).filter((w, i) => !own.includes(i)) : instancesOf(tree); };
  const sendable = (attr) => typeof attr === "string" && /^[a-z][a-z0-9-]{0,40}$/.test(attr) && !/^on|^data-bk-|^data-layer$|^name$/.test(attr);
  for (const [b, { tree }] of contents) for (const wrap of linkable(b, tree)) {
    const c = entryOf(wrap);
    if (!c || c.file === fileOf(b) || held.has(wrap)) continue;
    for (const [key, o] of Object.entries(overridesOf(wrap, c))) {
      if (wordsOf(o) !== undefined) c.keys.set(`t|${key}`, { key, kind: "text" });
      for (const name of Object.keys((o && o.attrs) || {})) if (sendable(name)) {
        const was = c.keys.get(`a|${key}|${name}`), off = o.attrs[name] === null && !(name === "style" && isObj(o.style)) && !(name === "class" && isObj(o.classes));
        c.keys.set(`a|${key}|${name}`, { key, kind: "attr", attr: name, ...(was?.off || off ? { off: true } : {}) });
      }
      if (isObj(o?.style)) c.keys.set(`a|${key}|style`, { key, kind: "attr", attr: "style" });
      if (isObj(o?.classes)) c.keys.set(`a|${key}|class`, { key, kind: "attr", attr: "class" });
    }
  }
  const components = {};
  // An instance of another of the file's components inside this one is an import on the canvas (linked): its element, or all it
  // holds, is replaced, so it has no place for a hole. Its overrides stay as they were (unlinked passes them through).
  const replaced = (el, c) => { const n = fileComponentOf(el); return n !== null && n !== c.name && comps.has(n); };
  for (const c of all) {
    const master = contents.get(boardOf(c.file)), keyed = master ? keyedOf(master.tree) : new Map();
    // The places it had (file.places): the same names for the same changes, one no screen or part has now kept too, new ones numbered after.
    // One Baker never writes is passed over: its name goes into the board.
    const ours = ([p, k]) => /^[ta][1-9]\d{0,5}$/.test(p) && isObj(k) && typeof k.key === "string" && (p[0] === "t" ? k.kind === "text" : k.kind === "attr" && sendable(k.attr));
    const had = Object.fromEntries(Object.entries(file.places?.[c.stem]?.props || {}).filter(ours).map(([p, k]) => [p, { ...k, gone: true }])), named = new Map(), last = (z) => Math.max(0, ...Object.keys(had).filter((p) => p[0] === z).map((p) => Number(p.slice(1))));
    for (const [prop, k] of Object.entries(had)) {
      const key = c.named(k.key), id = k.kind === "text" ? `t|${key}` : `a|${key}|${k.attr}`;
      named.set(id, prop);
      if (!c.keys.has(id)) c.keys.set(id, { key, kind: k.kind, ...(k.attr ? { attr: k.attr } : {}), ...(k.off ? { off: true } : {}) });
    }
    let n = last("t"), m = last("a");
    c.props = {}; c.keyed = keyed;
    for (const [id, k] of [...c.keys].sort(([a], [z]) => (a < z ? -1 : 1))) {
      const el = keyed.get(k.key), raw = k.kind === "text" && el?.name === "style"; // raw: its words are the CSS as it stands
      if (!el || replaced(el, c) || (k.kind === "text" && (!onlyText(el) || (RAW_TEXT.has(el.name) && !raw)))) continue; // a change the component has no place for (a text with formatting in it, a component inside it)
      const prop = named.get(id) ?? (k.kind === "text" ? `t${++n}` : `a${++m}`), own = k.kind === "text" ? null : attrOf(el, k.attr);
      // absent: the component has no such attribute; its hole's default is "", which a pull must not write back as one.
      c.props[prop] = { ...k, ...(raw ? { raw } : {}), value: raw ? master.p.content.slice(el.inner, el.close) : k.kind === "text" ? linesIn(master.p.content, el) : own ?? "", ...(k.kind === "text" ? {} : { absent: own === null }), el };
    }
    components[c.stem] = { name: c.name, ...(c.variant !== undefined ? { variant: c.variant } : {}), props: { ...had, ...Object.fromEntries(Object.entries(c.props).map(([prop, { key, kind, attr, raw, value, absent, off }]) => [prop, { key, kind, ...(attr ? { attr } : {}), ...(raw ? { raw } : {}), value, ...(absent !== undefined ? { absent } : {}), ...(off ? { off } : {}) }])) } };
  }
  /** A screen's (or a component's) markup with each instance an import of its component, and a component's holes. */
  const linked = (b, raw) => {
    const at = contents.get(b);
    if (!at || !comps.size) return { content: raw, bare: raw, runs: false, holes: null };
    // bare: the same without the imports' props, for the text rule. A use's words are a prop's whole value there, right after a
    // quote ("online = yes"), where the rule reads a name; each prop is judged by its own kind instead (runs).
    let runs = false;
    const edits = [], bare = [], own = all.find((c) => boardOf(c.file) === b);
    for (const wrap of linkable(b, at.tree)) {
      const c = entryOf(wrap);
      if (!c || c === own || held.has(wrap)) continue;
      const o = overridesOf(wrap, c), props = Object.entries(c.props).map(([prop, k]) => {
        const v = k.raw ? (takesWords("style", o[k.key]) ? o[k.key].text : undefined) : k.kind === "text" ? wordsOf(o[k.key]) : attrValueOf(o[k.key], k);
        if (k.kind === "attr" && typeof v === "string" && changeRuns(k.attr, v)) runs = true;
        return typeof v === "string" ? ` ${prop}="${esc(v).replace(/\{\{/g, `{${ZWSP}{`)}"` : v === null && k.kind === "attr" ? ` ${prop}="${HOLE(NONE)}"` : "";
      }).join("");
      const imp = (given) => `<dc-import name="${c.stem}" hint-size="${c.w}px,${c.h}px"${given}></dc-import>`;
      const put = (from, to, textOf) => { edits.push({ from, to, text: textOf(imp(props)) }); bare.push({ from, to, text: textOf(imp("")) }); };
      if (!layerForm(wrap)) { put(wrap.inner, wrap.close, (t) => t); continue; }
      // The layer form: the instance is the component's top element, so the whole element becomes the canvas's wrap of the
      // import (its own style and class are the component's, drawn by the import): Baker's tie on it (D3's file structure), and
      // where it sits in the screen. A pull gives back that wrap, empty, which Baker fills in the layer form again.
      const tie = ["data-bk-instance", "data-layer", "data-bk-variant", "data-bk-overrides"].map((n) => [n, attrOf(wrap, n)]).filter(([, v]) => v !== null);
      // Only where it differs from the component's top element: the import draws that element with its own place already.
      const top = c.keyed.get(c.named(attrOf(wrap, "data-bk-of"))), mine = declarationsOf((top && attrOf(top, "style")) || "");
      const place = [...declarationsOf(attrOf(wrap, "style") || "")].filter(([n, v]) => PLACE.test(n) && mine.get(n) !== v).map(([n, v]) => `${n}: ${v}`).join("; ");
      put(wrap.start, wrap.end, (t) => `<div${tie.map(([n, v]) => ` ${n}="${esc(v)}"`).join("")}${place ? ` style="${esc(place)}"` : ""}>${t}</div>`);
    }
    // Several attributes of one element (its style and class, an alt and a link) are holes in one edit of its start tag: edits
    // of the same text would overlap, and only one would be kept.
    const tags = new Map();
    if (own) for (const [prop, k] of Object.entries(own.props)) {
      if ((k.kind === "attr" || k.raw) && changeRuns(k.raw ? "style" : k.attr, k.value)) runs = true;
      if (k.kind === "text") for (const list of [edits, bare]) list.push({ from: k.el.inner, to: k.el.close, text: HOLE(prop) });
      else { if (!tags.has(k.el)) tags.set(k.el, []); tags.get(k.el).push([k.attr, HOLE(prop)]); }
    }
    for (const [el, holes] of tags) {
      const tag = holes.reduce((t, [attr, hole]) => withAttr(t, { start: 0, inner: t.length }, attr, hole), raw.slice(el.start, el.inner));
      for (const list of [edits, bare]) list.push({ from: el.start, to: el.inner, text: tag });
    }
    return { content: edited(raw, edits), bare: edited(raw, bare), runs, holes: own && Object.keys(own.props).length ? own.props : null };
  };
  // The artboards: each screen's body, at its frame's size, loading the design system from the canvas's own copy.
  const assets = {};
  for (const b of order) {
    const s = byFile.get(fileOf(b)), p = partsOf(s.html), { w, h } = boards[b];
    if (!p) continue;
    const { content: withImports, bare, runs, holes } = linked(b, p.content);
    const finished = (t) => t.split(ds.base).join(`ds/${ds.namespace}/`)
      .replace(/(href=")([^"#?:/]+)\.html(["#?])/g, (m, a, name, z) => (byFile.has(`${name}.html`) ? `${a}${name}.dc.html${z}` : m))
      // A picture's data runs to the end of the attribute (src="…") or of its url(…): it may hold spaces and the other quote.
      .replace(/(=")(data:image\/(svg\+xml|png|jpeg|gif|webp)[;,][^"]*)(")|(url\((?:&quot;|'|))(data:image\/(svg\+xml|png|jpeg|gif|webp)[;,][^)]*?)((?:&quot;|'|)\))/g, (m, a1, u1, t1, z1, a2, u2, t2, z2) => {
        const uri = u1 || u2, type = t1 || t2;
        if (type === "svg+xml" && !drawing(uri)) return m; // it stays a picture in place
        const name = `assets/${hash(uri)}.${{ "svg+xml": "svg", jpeg: "jpg" }[type] || type}`;
        assets[name] = uri;
        return `${a1 || a2}${name}${z1 || z2}`;
      })
      .replace(/\{\{/g, `{${ZWSP}{`) // never read as one of the canvas's holes
      .replace(/\u0000([at]\d+|none)\u0000/g, "{{ $1 }}"); // but a component's own ones, and an import's raw null
    const content = finished(withImports);
    // The board as it will stand, read by the text rule after the tag it follows; refused by the screen's name (D11).
    if (runs || heldByText(`>${finished(bare)}`)) throw Object.assign(new Error("held"), { held: [boards[b].title.replace(/^❖ /, "")] });
    // A component's holes are props: each defaults to the component's own text or value.
    // An attribute the component does not have: no default (null), so a use that does not set it draws without it. One that some
    // use takes off: its fallback is the component's own value only when the prop is not given (undefined), so a raw null stays null.
    const props = Object.fromEntries(Object.entries(holes || {}).map(([prop, k]) => [prop, { editor: "text", default: k.absent ? null : k.value }]));
    const own = (k) => JSON.stringify(k.value).replace(/<\//g, "<\\/");
    const vals = [...Object.entries(holes || {}).map(([prop, k]) => k.kind === "attr" && k.absent ? `${prop}: this.props.${prop}`
      : k.kind === "attr" && k.off ? `${prop}: this.props.${prop} !== undefined ? this.props.${prop} : ${own(k)}`
      : `${prop}: this.props.${prop} ?? ${own(k)}`), ...(content.includes(`{{ ${NONE} }}`) ? [`${NONE}: null`] : [])].join(", ");
    const dataProps = JSON.stringify({ ...props, $preview: { width: w, height: h } }).replace(/&/g, "&amp;").replace(/'/g, "&#39;");    const style = [`width:${w}px`, `height:${h}px`, "position:relative", "overflow:hidden", ...decls(p.style).filter((d) => !FRAME_KEYS.has(keyOf(d)))].join(";");
    const all = [...ds.files, ...Object.keys(ds.made || {})];
    const links = all.filter((f) => /\.css$/.test(f)).sort((a, z) => (a === "tokens.css" ? -1 : z === "tokens.css" ? 1 : 0)).map((f) => `<link rel="stylesheet" href="ds/${ds.namespace}/${f}">`);
    const scripts = all.filter((f) => /\.js$/.test(f)).map((f) => `<script src="ds/${ds.namespace}/${f}"></script>`);
    files[`project/${b}`] = `<!doctype html>
<html lang="${esc(p.lang)}">
<head>
<meta charset="utf-8">
<title>${esc(p.title || b)}</title>
<script src="./support.js"></script>
${[...links, ...scripts].join("\n")}
</head>
<body>
<x-dc>
<helmet>
<style>body{margin:0}</style>
</helmet>
<div ${ROOT}="${esc(fileOf(b))}" style="${esc(style)}">${content}</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='${dataProps}'>
class Component extends DCLogic {
renderVals() { return {${vals ? ` ${vals} ` : ""}}; }
}
</script>
</body>
</html>
`;
  }
  // A stylesheet Baker makes for the system (its tokens.css, when the system has only tokens.json) goes as a file of Baker's.
  for (const [f, text] of Object.entries(ds.made || {})) files[`project/ds/${ds.namespace}/${f}`] = text;
  // Pictures that were written into a screen as data are files of their own on the canvas.
  for (const [name, uri] of Object.entries(assets)) {
    const [, meta, data] = uri.match(/^data:([^,]*),(.*)$/s);
    files[`project/${name}`] = /;base64$/.test(meta) ? { base64: data } : decodeURIComponent(data);
  }
  const record = { title: ds.title, namespace: ds.namespace, artifact: ds.artifact, version: ds.version || null, copiedAt: now.toISOString() };
  const was = kept && typeof kept === "object" ? kept : {};
  // Baker lays out its own artboards; an artboard someone added on the canvas, and its place, stays, and so does the page it is on
  // when that page was added there too (Baker's own pages come first, as Baker has them).
  const theirs = Object.entries(was.boards || {}).filter(([k]) => !k.startsWith("ds/") && !(k in boards) && !byFile.has(fileOf(k)) && !wasBaker(was, k));
  const pages = file.pages.map((p) => ({ id: p.id, name: p.name })), on = new Set(theirs.map(([, v]) => v?.page));
  const theirPages = (Array.isArray(was.pages) ? was.pages : []).filter((p) => p && typeof p.id === "string" && on.has(p.id) && !pages.some((q) => q.id === p.id));
  const index = {
    ...was, v: 3, createdOnFiles: was.createdOnFiles || { v: 1, at: now.toISOString() }, title: was.title || file.title,
    launch: was.launch || { view: "canvas" },
    pages: [...pages, ...theirPages],
    boards: { ...Object.fromEntries(theirs), ...Object.fromEntries(Object.entries(boards).map(([k, v]) => [k, { ...(was.boards?.[k] || {}), ...v }])) },
    notes: { ...Object.fromEntries(Object.entries(was.notes || {}).filter(([k]) => !k.startsWith("s-"))), ...notes },
    designSystems: [...(was.designSystems || []).filter((d) => d && d.namespace !== ds.namespace), record],
    baker: { boards: order }, // which artboards are Baker's: one gone from Baker is removed from the canvas, one added on the canvas is not
  };
  index.order = [...(was.order || []).filter((k) => k in index.boards && !(k in boards)), ...order];
  files["project/canvas.json"] = JSON.stringify(index, null, 1) + "\n";
  const copies = !ds.artifact ? {} : Object.fromEntries(ds.files.map((f) => [`project/ds/${ds.namespace}/${f}`, { artifact: ds.artifact, path: `project/${f}`, ...(ds.version ? { ver: ds.version } : {}) }]));
  return { files, copies, boards: order, assets, components };
}
const wasBaker = (was, k) => Array.isArray(was.baker?.boards) && was.baker.boards.includes(k);

/** An artboard's <title> as written, or null when it has none, or only the board's own path (or its screen's file name):
 *  a screen with no title goes to the canvas titled by its board's path (toCanvas), which is no name of the designer's
 *  (W1). Pulled back, it must leave the screen's own title as it is, so Baker names the screen by its usual rule (names.mjs). */
export function artboardTitle(dc, board = "") {
  const t = (String(dc ?? "").match(/<title>([^<]*)<\/title>/i) || [])[1];
  if (t == null) return null;
  const said = t.trim();
  return board && (said === board || said === fileOf(board)) ? null : t;
}

/**
 * An artboard the canvas has, turned back into the Baker screen it came from.
 * dc: the artboard's text; screen: the screen as Baker has it now (its head and scripts are kept);
 * ds: { namespace, base }; assets: { "assets/<hash>.<ext>": data URI } known from earlier syncs.
 * components: what the last sync sent of the file's components ({ stem: { name, props } }); board: this artboard's path;
 * screens: the file's screens as Baker has them now ({ file: html } or a Map), so overrides are written by the keys each
 * component has now (ds.layers, ds.standIn: the design system's layer rule, for keys written before texts had ids).
 * → { html, missing } or { why } when the artboard is not one Baker can read back: the clause after "not brought back: ",
 * in the designer's words (no path, tag or class: W1). missing: each picture Baker has no copy of, once.
 */
export function fromArtboard(dc, screen, ds, assets = {}, { components = {}, board = "", screens = null } = {}) {
  const open = dc.indexOf("<x-dc>"), close = dc.lastIndexOf("</x-dc>");
  if (open < 0 || close < open) return { why: "on the canvas it is no longer a design Claudesign can read. Make the change in Claudesign." };
  const tree = dc.slice(open + 6, close).replace(/<helmet>[\s\S]*?<\/helmet>/i, "").trim();
  const m = tree.match(new RegExp(`^<div\\s[^>]*${ROOT}="[^"]*"[^>]*>`));
  if (!m || !/<\/div>$/.test(tree)) return { why: "its outermost layer was removed or replaced on the canvas. Undo that there and pull again, or make the change in Claudesign." };
  const style = (m[0].match(/\sstyle="([^"]*)"/) || [])[1] || "";
  const un = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  let content = tree.slice(m[0].length, -"</div>".length);
  const missing = new Set();
  // A component's holes take its own text again: the default the canvas has for it now, else what Baker sent.
  const own = components[board.replace(/\.dc\.html$/, "")];
  if (own) {
    let defaults = {};
    try { defaults = JSON.parse(un((dc.match(/<script[^>]*\sdata-props='([^']*)'/) || [])[1] || "{}")); } catch {}
    const valueOf = (prop, k) => (typeof defaults[prop]?.default === "string" ? defaults[prop].default : k.value);
    // A hole for an attribute the component did not have, still empty: the attribute is left out again, not written as "".
    // (A record from before `absent` was kept has none: unknown, the hole is filled as it always was.)
    content = content.replace(/\s([^\s"'=<>\/]+)="\{\{\s*(a\d+)\s*\}\}"/g, (all, name, prop) => {
      const k = own.props?.[prop];
      return k && k.kind === "attr" && k.absent === true && name.toLowerCase() === k.attr && valueOf(prop, k) === "" ? "" : all;
    });
    content = content.replace(/\{\{\s*([at]\d+)\s*\}\}/g, (hole, prop) => {
      const k = own.props?.[prop];
      if (!k) return hole;
      const v = valueOf(prop, k);
      if (k.raw && (v === k.value || takesWords("style", { text: v }))) return v;
      return k.kind === "text" ? escText(v).split(LINE).join("<br>") : esc(v);
    });
  }
  content = content.split(`ds/${ds.namespace}/`).join(ds.base)
    .replace(/(href=")([^"#?:/]+)\.dc\.html(["#?])/g, "$1$2.html$3")
    .replace(/assets\/[a-f0-9]{16}\.[a-z]{2,4}/g, (name) => assets[name] || (missing.add(name), name))
    .split(`{${ZWSP}{`).join("{{");
  const now = screens instanceof Map ? screens : new Map(Object.entries(screens || {}));
  // A canvas laid out before a held instance went as its markup has the component's import in its place, and so has one pushed
  // while it was plain and held since. Fail closed (D4, F6): each held instance of Baker's screen now is brought back byte for byte
  // where the canvas left its use as it was sent, shown on the canvas as its own markup, or the board isn't brought back, said; it
  // is never written over. By its layer id where that id is one instance's alone in Baker's screen; by count for the rest.
  const held = { keep: new Map(), tied: new Set(), count: new Map(), restored: new Map(), shown: new Map(), loose: new Map(), changed: [] };
  const add = (map, name, n = 1) => map.set(name, (map.get(name) || 0) + n);
  // Every use of each file component in a tree, at any depth: an instance's element, or an import whose parent isn't one of its own.
  const usesIn = (root) => { const out = new Map(); const walk = (el) => { for (const c of el.children) {
    const n = c.name === "dc-import" ? components?.[attrOf(c, "name") || ""]?.name : fileComponentOf(c);
    if (n != null && (c.name !== "dc-import" || fileComponentOf(c.parent) !== n)) add(out, n);
    walk(c);
  } }; walk(root); return out; };
  const sp = partsOf(screen);
  if (sp && Object.keys(components || {}).length) {
    const entries = Object.entries(components), mainFile = (name) => entries.find(([, c]) => c.name === name && c.variant === undefined)?.[0];
    const frames = entries.map(([stem, c]) => (c.variant === undefined
      ? { file: `${stem}.html`, kind: "frame", component: c.name, ...(entries.some(([, x]) => x.name === c.name && x.variant !== undefined) ? { variants: {} } : {}) }
      : { file: `${stem}.html`, kind: "frame", variant: { of: `${mainFile(c.name)}.html`, value: c.variant } }));
    const baker = elementsOf(sp.content), wraps = instancesOf(baker), ids = new Map();
    held.plain = usesIn(baker); // less the held ones, below
    for (const w of wraps) { const id = attrOf(w, "data-layer"); if (id !== null) add(ids, id); }
    const mine = heldAmong(sp.content, wraps, { file: fileOf(board), frames, htmlOf: (f) => now.get(f) ?? null, ds });
    for (const w of wraps) {
      const id = attrOf(w, "data-layer"), alone = id !== null && ids.get(id) === 1;
      if (!mine.has(w)) { if (alone) held.tied.add(id); continue; } // a plain instance's own id: an import with it is that one's
      add(held.count, fileComponentOf(w)); add(held.plain, fileComponentOf(w), -1);
      if (alone) held.keep.set(id, { name: fileComponentOf(w), markup: sp.content.slice(w.start, w.end) });
    }
  }
  if (held.count.size) {
    // What the canvas has where each instance was: an import as Baker sent one (an import inside, no component's markup), its markup
    // (shown), or an emptied one. An import or an emptied instance that isn't a plain instance's (no id, an unknown or shared id)
    // may be what is left of a held one: counted, by the component its tie names.
    const tree = elementsOf(content); held.uses = usesIn(tree);
    const keyed = (el) => attrOf(el, "data-bk-of") !== null || el.children.some(keyed);
    held.seen = []; held.at = new Set(); // a held instance's wrap as sent, or emptied: where it starts in the canvas's markup
    for (const el of instancesOf(tree)) {
      const name = fileComponentOf(el);
      if (name === null) continue;
      const id = attrOf(el, "data-layer"), inside = content.slice(el.inner, el.close), sent = /<dc-import\b/i.test(inside) && !keyed(el), shown = !sent && !!inside.trim();
      const was = id !== null ? held.keep.get(id) : undefined;
      if (was) { if (shown) add(held.shown, was.name); else { held.seen.push(id); held.at.add(el.start); } }
      else if (id !== null && held.tied.has(id)) continue;
      else if (shown) add(held.shown, name);
      else add(held.loose, name);
    }
  }
  content = unlinked(content, components, (stem) => { const p = partsOf(now.get(`${stem}.html`) || ""); return p && elementsOf(p.content); }, layerRuleOf(ds), held);
  if (held.count.size) {
    // A held instance's own wrap that wasn't brought back: the canvas changed that use, put something beside its import, emptied it,
    // or switched it to another board.
    const left = new Map(held.restored), brought = new Map();
    for (const id of held.seen) { if (left.get(id) > 0) left.set(id, left.get(id) - 1); else held.changed.push(held.keep.get(id).name); }
    for (const [id, n] of held.restored) add(brought, held.keep.get(id).name, n);
    // A held instance found nowhere (its id gone, or none to go by) while an import or emptied instance of its component that is no
    // plain instance's is on the canvas: that may be what is left of it.
    const changed = new Map();
    for (const name of held.changed) add(changed, name);
    for (const [name, n] of held.count) {
      const missing = n - (brought.get(name) || 0) - (held.shown.get(name) || 0) - (changed.get(name) || 0);
      // Its delete is the designer's only when the canvas has no more uses of its component than Baker's plain ones and the held ones
      // found: a held use moved into another's wrap, or given a plain one's id, is one more (review of 74365c2).
      const more = (held.uses.get(name) || 0) - (held.plain.get(name) || 0) - (brought.get(name) || 0) - (held.shown.get(name) || 0);
      for (let i = 0; i < Math.min(missing, Math.max(held.loose.get(name) || 0, more)); i++) held.changed.push(name);
    }
  }
  const changedHeld = held.changed;
  if (changedHeld.length) {
    // ux's words (2026-12-22): n counts the instances changed on the canvas; the components are named once each, two at most.
    const n = changedHeld.length, names = [...new Set(changedHeld)], [a, b] = names;
    const said = names.length > 1 ? `${n} instances of ${names.length === 2 ? `${a} and ${b}` : `${a}, ${b} and ${names.length - 2} more`} on it have layers that their components don’t have`
      : n > 1 ? `${n} instances of ${a} on it have layers that ${a} doesn’t have` : `an instance of ${a} on it has layers that ${a} doesn’t have`;
    return { why: `${said}, and bringing the edits back would lose them. Make the change in Claudesign, then sync.` };
  }
  for (const blob of content.match(/\/_blob\/[^\s"'()<>&;,]*/g) || []) missing.add(blob); // a picture uploaded on the canvas: one per address
  const p = partsOf(screen);
  if (!p) return { why: "Claudesign's own copy of this screen could not be read." };
  const kept = decls(p.style).filter((d) => ["margin", "height"].includes(keyOf(d)));
  const body = [...(kept.length ? kept : ["margin:0", "height:100vh"]), ...decls(un(style)).filter((d) => !FRAME_KEYS.has(keyOf(d)))].join(";");
  const tag = /\sstyle="/i.test(p.tag) ? p.tag.replace(/\sstyle="[^"]*"/i, ` style="${esc(body)}"`) : p.tag.replace(/>$/, ` style="${esc(body)}">`);
  const title = artboardTitle(dc, board);
  const head = title != null ? p.head.replace(/<title>[^<]*<\/title>/i, `<title>${title}</title>`) : p.head;
  return { html: `${head}${tag}${content}${p.tail}${p.end}`, missing: [...missing] };
}

/** An artboard's imports of the file's components as Baker's instances again: empty (Baker fills them from the
 *  component), what each use changes in data-bk-overrides, keyed as the component (masterOf(stem): its tree now, if Baker
 *  has it) keys its elements now. An import added on the canvas becomes an instance too. */
function unlinked(content, components, masterOf = () => null, rule = layerRuleOf(null), held = { keep: new Map(), tied: new Set(), restored: new Map(), loose: new Map() }) {
  const byStem = new Map(Object.entries(components || {})), named = new Map(), edits = [];
  const walk = (el) => {
    for (const c of el.children) {
      if (c.name !== "dc-import") { walk(c); continue; }
      const board = attrOf(c, "name") || "", comp = byStem.get(board), wrap = c.parent;
      if (!comp) continue;
      // Props are numbered per board, so the import's attributes are read with the table of the board Baker pushed for this
      // instance (its wrap's data-bk-variant), never with that of a board the canvas switched it to (Model's review of
      // 50885f0, D4, F6); the overrides are keyed alike on every variant, so they apply to the new board as they are.
      const mine = wrap.name !== "#root" && fileComponentOf(wrap) === comp.name, pushedAs = mine ? attrOf(wrap, "data-bk-variant") : null;
      const stem = !mine ? board : [...byStem].find(([, x]) => x.name === comp.name && pushedAs !== null && x.variant === pushedAs)?.[0] ?? [...byStem].find(([, x]) => x.name === comp.name && x.variant === undefined)?.[0] ?? board;
      const from = byStem.get(stem);
      if (!named.has(stem)) named.set(stem, rekeyOf(masterOf(stem), rule));
      const o = {}, key = named.get(stem), kept = mine ? overridesIn(wrap) : {};
      const props = Object.entries(from.props || {}), base = new Map(); // "key|style" → the component's value the canvas's was made from
      for (const [prop, k] of props) {
        const raw = attrOf(c, prop), off = k.kind === "attr" && raw !== null && NONE_HOLE.test(raw.trim()), v = off ? null : raw;
        const words = v !== null && k.kind === "text" ? (k.raw ? { text: v } : wordsAs(v)) : null;
        if ((v === null && !off) || (k.kind === "text" && !words)) continue;
        const at = (o[key(k.key)] ||= {});
        if (k.kind === "text") Object.assign(at, words);
        else { (at.attrs ||= {})[k.attr] = v; if (v !== null && (k.attr === "style" || k.attr === "class")) base.set(`${key(k.key)}|${k.attr}`, k.value); }
      }
      // A whole style or class from the canvas goes back by name (Baker's own form), against the component's element as it was
      // sent (the prop's value in the sync record: what the canvas's value was made from), else as Baker has it now; with
      // neither it stays whole, which Baker still reads.
      const els = masterOf(stem) ? keyedOf(masterOf(stem)) : null, wasOf = (k) => Object.entries(kept).find(([id]) => key(id) === k)?.[1];
      const baseOf = (k, attr) => { const b = base.get(`${k}|${attr}`); if (typeof b === "string") return b; const el = els?.get(k); return el ? attrOf(el, attr) || "" : null; };
      for (const [k, at] of Object.entries(o)) {
        const was = wasOf(k);
        if (!at.attrs) continue;
        for (const attr of ["style", "class"]) {
          if (!(attr in at.attrs) || at.attrs[attr] === null) continue; // taken off whole: kept as it came
          const then = baseOf(k, attr);
          if (then === null) continue;
          if (attr === "style") { const d = styleDiff(at.attrs.style, then, was?.style); if (Object.keys(d).length) at.style = d; }
          else { const d = classDiff(at.attrs.class, then); if (d) at.classes = d; }
          delete at.attrs[attr];
        }
        if (!Object.keys(at.attrs).length) delete at.attrs;
        if (!Object.keys(at).length) delete o[k];
      }
      // What a kept override changes that the canvas had no prop for is kept as it was, passed through as structure (D3, D4): its
      // words, each attribute, its style and classes, for a key the component no longer has, a text with formatting in it, a
      // component inside it, an attribute no prop is made for (name, on…). An attribute taken off (null) had no prop on this use.
      // A part passed through keeps its key as written (an old key by place stays one): only a part the canvas had a prop for is
      // written under the key the component has now, so two keys of one element never merge into one override (D4, F6).
      // gone: a place only the record has (toCanvas): the canvas has it where this use still gives it, and there alone.
      const propOf = (k, kind, attr) => props.find(([prop, p]) => key(p.key) === k && p.kind === kind && (kind === "text" || p.attr === attr) && !(p.gone && attrOf(c, prop) === null))?.[0];
      for (const [id, was] of Object.entries(kept)) {
        if (!isObj(was)) continue;
        const k = key(id), put = () => (o[id] ||= {});
        if ((was.text !== undefined || was.lines !== undefined) && !propOf(k, "text")) for (const n of ["text", "lines"]) if (was[n] !== undefined) put()[n] = was[n];
        if (isObj(was.attrs)) for (const [n, v] of Object.entries(was.attrs)) {
          const prop = propOf(k, "attr", n);
          if (!prop || (v === null && attrOf(c, prop) === null)) (put().attrs ||= {})[n] = v;
        }
        if (isObj(was.style) && !propOf(k, "attr", "style")) put().style = was.style;
        if (isObj(was.classes) && !propOf(k, "attr", "class")) put().classes = was.classes;
      }
      // In the order the kept override had them (its elements, each one's kinds, attributes and class names), new ones after:
      // a pull of what the canvas left as it was writes the same JSON.
      const inOrder = (obj, was) => { const ks = isObj(was) ? Object.keys(was) : [], at = (x) => (ks.includes(x) ? ks.indexOf(x) : ks.length); return Object.fromEntries(Object.entries(obj).sort(([x], [z]) => at(x) - at(z))); };
      const names = (list, was) => { if (!Array.isArray(was) || !Array.isArray(list)) return list; const at = (x) => (was.includes(x) ? was.indexOf(x) : was.length); return [...list].sort((x, z) => at(x) - at(z)); };
      for (const [k, at] of Object.entries(o)) {
        const was = Object.hasOwn(kept, k) ? kept[k] : wasOf(k), now = inOrder(at, was);
        if (now.attrs) now.attrs = inOrder(now.attrs, was?.attrs);
        if (isObj(now.classes)) now.classes = inOrder(Object.fromEntries(Object.entries(now.classes).map(([n, l]) => [n, names(l, was?.classes?.[n])])), was?.classes);
        o[k] = now;
      }
      const order = {}; for (const id of Object.keys(kept)) { order[id] = 1; order[key(id)] = 1; }
      const all = inOrder(o, order);
      const json = Object.keys(all).length ? esc(JSON.stringify(all)) : null;
      // Its variant (data-bk-variant) is the board it imports: a variant's board names its value; the main's board names none, unless
      // the wrap names a value the component has no board for (kept as it is, D4: the page says it at its save).
      const was = wrap.name !== "#root" && fileComponentOf(wrap) === comp.name ? attrOf(wrap, "data-bk-variant") : null, known = (v) => [...byStem.values()].some((x) => x.name === comp.name && x.variant === v);
      const variant = typeof comp.variant === "string" ? comp.variant : was !== null && !known(was) ? was : null;
      // Baker's held instance (fromArtboard's held.keep) is this import's wrap: its own markup again when the canvas left this use as
      // it was sent (the same board, nothing beside the import, the props the push gives it), else nothing is written here and
      // fromArtboard refuses the board, the held component named. It never takes another board's import or overrides.
      const hid = wrap.name !== "#root" && held.at?.has(wrap.start) ? attrOf(wrap, "data-layer") : null, own = hid !== null ? held.keep.get(hid) : undefined;
      if (own) {
        const alone = !content.slice(wrap.inner, c.start).trim() && !content.slice(c.end, wrap.close).trim();
        if (own.name === comp.name && mine && alone && variant === was && asSent(c, from, key, kept)) {
          edits.push({ from: wrap.start, to: wrap.end, text: own.markup });
          held.restored.set(hid, (held.restored.get(hid) || 0) + 1);
        }
        continue;
      }
      // An import that isn't a plain instance's own (an untied wrap, or none) may be what is left of a held instance (fromArtboard).
      if (held.loose && attrOf(wrap, "data-bk-instance") === null) held.loose.set(comp.name, (held.loose.get(comp.name) || 0) + 1);
      if (wrap.name !== "#root" && fileComponentOf(wrap) === comp.name && wrap.children.length === 1) {
        const tag = withAttr(content, wrap, "data-bk-overrides", json);
        edits.push({ from: wrap.start, to: wrap.end, text: (variant === was ? tag : withAttr(tag, { start: 0, inner: tag.length }, "data-bk-variant", variant === null ? null : esc(variant))) + content.slice(wrap.close, wrap.end) });
      } else edits.push({ from: c.start, to: c.end, text: `<div data-bk-instance="${esc(comp.name)}"${variant !== null ? ` data-bk-variant="${esc(variant)}"` : ""}${json ? ` data-bk-overrides="${json}"` : ""}></div>` });
    }
  };
  walk(elementsOf(content));
  return edited(content, edits);
}

/** Whether an import has the props the push gives an instance with these overrides (kept: its data-bk-overrides as Baker has them;
 *  key: a key as its component names it now), whatever form they are stored in: the push's own rule (wordsOf, attrValueOf) over
 *  the board's props as the last sync sent them, so overrides in the older whole-string form compare like with like. */
function asSent(imp, from, key, kept) {
  const o = {};
  for (const [id, x] of Object.entries(kept)) o[key(id)] = x;
  return Object.entries(from.props || {}).every(([prop, k]) => {
    const raw = attrOf(imp, prop), x = o[key(k.key)];
    const v = k.raw ? (takesWords("style", x) ? x.text : undefined) : k.kind === "text" ? wordsOf(x) : attrValueOf(x, k, k.absent ? null : k.value ?? null);
    if (k.gone && raw === null) return true; // a place only the record has: sent only where this use had it on the canvas (toCanvas)
    return typeof v === "string" ? raw === v : v === null && k.kind === "attr" ? raw !== null && NONE_HOLE.test(raw.trim()) : raw === null;
  });
}

/** A screen's content as Baker compares it: what a round trip through the canvas keeps, without spacing differences. */
export const bodyHash = (html) => { const p = partsOf(html); return p ? hash(p.content.replace(/\s+/g, " ").trim() + "|" + p.style) : null; };
export const textHash = hash;

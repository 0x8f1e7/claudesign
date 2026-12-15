// Documents and frames.
//
// The source of truth for a screen is its parsed file: an inert document no script ever runs in.
// A frame renders a *copy* of it in a sandboxed iframe (scripts allowed, no same-origin), so
// screen markup and the DS runtime can never reach the app shell. The copy carries a
// data-bk-id on every element and a small probe; the shell talks to the probe by postMessage
// to hit-test a point and measure elements, and maps the ids back to source elements.

import { isText } from "./layers.js";
import { LAYOUT_KINDS, sideMarginsOf } from "./layout.js";

// The layout probe (layout.js, the Model squad's item 7; Canvas wires it, 2026-12-07): the frame runs the page's own layout.js,
// and the layers.js it names layers with, unchanged. A frame's policy runs no code it is sent (no eval), and adding a script to
// the screen would write into it (C8), so the code comes with the frame's markup, beside the probe: the two files as text, each
// in a scope of its own, layout.js's import of layers.js made a plain name. Read once, before any frame is made; if they
// cannot be read, or would not run as one script, frames have no layout probe and layoutIn answers null.
const LAYOUT_KIT = await Promise.all(["./layers.js", "./layout.js"].map((f) => fetch(new URL(f, import.meta.url)).then((r) => (r.ok ? r.text() : Promise.reject(new Error(f))))))
  .then(([layers, layout]) => {
    const scope = (src) => `(() => {\n${src.replace(/^export /gm, "")}\nreturn { ${[...src.matchAll(/^export (?:const|let|function) (\w+)/gm)].map((m) => m[1]).join(", ")} };\n})()`;
    layout = layout.replace(/^import \{([^}]*)\} from "\.\/layers\.js";$/m, "const {$1} = layers;");
    if (/^\s*(import|export default)\b/m.test(layers + layout) || /<\/script|<!--/i.test(layers + layout)) return null;
    return `() => { const layers = ${scope(layers)}; const { layoutOf } = ${scope(layout)}; return { layoutOf, useLayerRule: layers.useLayerRule }; }`;
  }, () => null);

// The design-system profile in use (app/profiles/): screen size, how themes are switched, which
// links a frame swaps for local ones, and what to measure. Nothing below knows a design system.
export const DEVICE = { width: 390, height: 844, rootStyle: {} };
let PROFILE = { themes: null, dropLinks: [], fontCss: null, measure: null, standIn: null };
/** Frames are built for one profile and one of its devices (screen sizes) at a time. */
export function useProfile(profile, device = profile.devices[0]) {
  if (profile !== PROFILE) sheetTexts.clear(); // a system loaded again (saved meanwhile) may have other sheets
  PROFILE = profile;
  DEVICE.width = device.width; DEVICE.height = device.height; DEVICE.rootStyle = device.rootStyle || {};
}
/** What a frame's document was made with besides its screen: the design system as loaded, and the device. A frame made
 *  with the same can be kept when the canvas is built again (a page, a frame or a screen added), instead of loaded anew. */
const profileSeen = new WeakMap(); let profileCount = 0;
const madeWith = () => { if (!profileSeen.has(PROFILE)) profileSeen.set(PROFILE, ++profileCount); return `${profileSeen.get(PROFILE)}|${DEVICE.width}x${DEVICE.height}|${JSON.stringify(DEVICE.rootStyle)}`; };
export const frameCurrent = (frame) => frame.made === madeWith();

export function parseScreen(file, html) {
  return { file, doc: new DOMParser().parseFromString(html, "text/html"), ids: new WeakMap(), byId: new Map(), next: 1 };
}

/** The screen as a file. Stable: parsing this and serializing again gives the same text. */
export const serialize = (screen) => `<!doctype html>\n${screen.doc.documentElement.outerHTML}`;

/** Runs inside the frame, with the probe: which custom property (var(--x)) the declaration in force on an element uses, for
 *  some properties, as a chain of names through aliases (--a: var(--b)); or nothing, when the value is raw (exact tokens,
 *  owner's decision B, 2026-12-04; the way is the backend's finding, side notes exact-tokens.md). The design system's sheets
 *  come from Baker's origin, which this opaque frame cannot read: the shell sends their texts, parsed here and never applied.
 *  The cascade is run by hand (specificity, !important, layers, order, shorthands, inheritance), and every answer is proved by
 *  a trial (the var() set for a moment gives the value in force), so a mistake shows a raw value, never a wrong name. */
function tokenResolver() {
  // ── The panel's names → the longhand the cascade is about (the panel reads the top side / corner, as the probe does).
  const LONG = { "border-color": "border-top-color", "border-width": "border-top-width", "border-radius": "border-top-left-radius", gap: "row-gap" };
  const INHERITED = new Set(["color", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing", "text-align", "text-transform", "text-indent", "white-space", "fill", "stroke", "stroke-width", "visibility", "cursor", "list-style-type"]);
  const SIDES = ["top", "right", "bottom", "left"], CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
  // longhand → [[shorthand, position or null (any component, checked by trial)]], nearest first.
  const SHORT = {};
  const add = (l, s, pos = null) => (SHORT[l] ||= []).push([s, pos]);
  SIDES.forEach((s, i) => {
    add(`padding-${s}`, "padding", i); add(`margin-${s}`, "margin", i); add(s, "inset", i);
    add(`border-${s}-color`, `border-${s}`); add(`border-${s}-color`, "border-color", i); add(`border-${s}-color`, "border");
    add(`border-${s}-width`, `border-${s}`); add(`border-${s}-width`, "border-width", i); add(`border-${s}-width`, "border");
  });
  CORNERS.forEach((c, i) => add(`border-${c}-radius`, "border-radius", i));
  add("row-gap", "gap", 0); add("column-gap", "gap", 1);
  add("background-color", "background");
  for (const p of ["font-size", "line-height", "font-family", "font-weight", "font-style"]) add(p, "font", p === "font-size" ? "size" : p === "line-height" ? "lh" : null);
  add("outline-color", "outline"); add("text-decoration-color", "text-decoration");
  add("flex-basis", "flex"); add("flex-grow", "flex");

  // ── Selector text: split a list at top-level commas; specificity of one complex selector.
  const splitTop = (s, sep) => {
    const out = []; let depth = 0, q = null, cur = "";
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (q) { cur += ch; if (ch === "\\") cur += s[++i] ?? ""; else if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      if (ch === "(" || ch === "[") depth++;
      if (ch === ")" || ch === "]") depth--;
      if (depth === 0 && (sep === " " ? /\s/.test(ch) : ch === sep)) { if (cur.trim()) out.push(cur.trim()); cur = ""; continue; }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  const max = (list) => list.map(spec).reduce((m, s) => (cmp3(s, m) > 0 ? s : m), [0, 0, 0]);
  const cmp3 = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
  const IDENT = /^(?:\\.|[\w-]|[^\x00-\x7f])+/;
  function spec(sel) {
    let a = 0, b = 0, c = 0, i = 0;
    const ident = () => { const m = IDENT.exec(sel.slice(i)); i += m ? m[0].length : 1; return m ? m[0] : ""; };
    const args = () => { let d = 0, start = i + 1; for (; i < sel.length; i++) { if (sel[i] === "(") d++; else if (sel[i] === ")" && --d === 0) { i++; break; } } return sel.slice(start, i - 1); };
    while (i < sel.length) {
      const ch = sel[i];
      if (ch === "#") { i++; ident(); a++; }
      else if (ch === ".") { i++; ident(); b++; }
      else if (ch === "[") { let d = 0; for (; i < sel.length; i++) { if (sel[i] === "[") d++; else if (sel[i] === "]" && --d === 0) { i++; break; } } b++; }
      else if (ch === ":") {
        if (sel[i + 1] === ":") { i += 2; ident(); if (sel[i] === "(") args(); c++; continue; }
        i++; const name = ident().toLowerCase(), arg = sel[i] === "(" ? args() : null;
        if (["is", "not", "has", "matches", "-webkit-any"].includes(name)) { const s = max(splitTop(arg || "", ",")); a += s[0]; b += s[1]; c += s[2]; }
        else if (name === "where") {}
        else if (/^nth-(last-)?child$/.test(name) && / of /i.test(arg || "")) { const s = max(splitTop(arg.slice(arg.search(/ of /i) + 4), ",")); a += s[0]; b += s[1] + 1; c += s[2]; }
        else if (["before", "after", "first-line", "first-letter"].includes(name)) c++;
        else b++;
      } else if (ch === "*" || ch === "&" || ch === "|" || /[\s>+~,]/.test(ch)) i++;
      else { ident(); c++; }
    }
    return [a, b, c];
  }

  // ── The document's rules, flattened in cascade order. A sheet the frame cannot read (another origin) is taken from the
  //    text the shell sent for its URL, parsed but never applied. Built once a document, at the first question.
  let texts = {}, index = null;
  const layerOrder = new Map();
  const layerAt = (name) => { if (!layerOrder.has(name)) layerOrder.set(name, layerOrder.size); return layerOrder.get(name); };
  function flatten(rules, out, ctx) {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const full = ctx.parent ? splitTop(r.selectorText, ",").map((s) => (s.includes("&") ? s.replaceAll("&", `:is(${ctx.parent})`) : `:is(${ctx.parent}) ${s}`)).join(", ") : r.selectorText;
        out.push({ sels: splitTop(full, ",").map((s) => ({ s, spec: spec(s) })), style: r.style, order: out.length, layer: undefined, media: ctx.media });
        if (r.cssRules && r.cssRules.length) flatten(r.cssRules, out, { ...ctx, parent: full });
      } else if (typeof CSSNestedDeclarations !== "undefined" && r instanceof CSSNestedDeclarations) {
        out.push({ sels: splitTop(ctx.parent, ",").map((s) => ({ s, spec: spec(s) })), style: r.style, order: out.length, layer: undefined, media: ctx.media });
      } else if (r instanceof CSSMediaRule) flatten(r.cssRules, out, { ...ctx, media: [...ctx.media, r.media.mediaText] });
      else if (r instanceof CSSSupportsRule) { if (CSS.supports(r.conditionText)) flatten(r.cssRules, out, ctx); }
      else if (typeof CSSLayerBlockRule !== "undefined" && r instanceof CSSLayerBlockRule) {
        const name = (ctx.layerName ? ctx.layerName + "." : "") + (r.name || `#anon${layerOrder.size}`), start = out.length;
        flatten(r.cssRules, out, { ...ctx, layerName: name });
        const at = layerAt(name); // placed after its sub-layers: its own rules beat theirs
        for (let i = start; i < out.length; i++) if (out[i].layer === undefined) out[i].layer = at;
      } else if (typeof CSSLayerStatementRule !== "undefined" && r instanceof CSSLayerStatementRule) r.nameList.forEach((n) => layerAt((ctx.layerName ? ctx.layerName + "." : "") + n));
      else if (r instanceof CSSImportRule) { try { if (r.styleSheet) flatten(r.styleSheet.cssRules, out, { ...ctx, media: [...ctx.media, r.media.mediaText].filter(Boolean) }); } catch {} }
      else if (typeof CSSContainerRule !== "undefined" && r instanceof CSSContainerRule) flatten(r.cssRules, out, { ...ctx, uncertain: true }); // not evaluated: the trial decides
      // @scope, @starting-style, @font-face, @keyframes, @property: not about a layer's value in force
    }
  }
  function build() {
    const out = [];
    const unread = [];
    for (const sheet of document.styleSheets) {
      if (sheet.disabled) continue;
      let rules = null;
      try { rules = sheet.cssRules; } catch {
        const text = texts[sheet.href];
        if (typeof text === "string") { const c = new CSSStyleSheet({ baseURL: sheet.href }); c.replaceSync(text); rules = c.cssRules; }
      }
      if (!rules) { if (sheet.href) unread.push(sheet.href); continue; }
      const m = sheet.media && sheet.media.mediaText;
      flatten(rules, out, { parent: null, layerName: "", media: m ? [m] : [] });
    }
    for (const e of out) if (e.layer === undefined) e.layer = Infinity;
    return { rules: out, unread };
  }

  // ── The cascade for one element and one property: the winning declared value, or null.
  const mq = new Map();
  const mediaOk = (list) => list.every((t) => { if (!mq.has(t)) mq.set(t, matchMedia(t).matches); return mq.get(t); });
  // Only the rules that declare the property (or one of its shorthands) are matched; a match is kept per element.
  const byProp = new Map(), hits = new WeakMap();
  function rulesFor(prop) {
    let list = byProp.get(prop);
    if (!list) { const names = [prop, ...(SHORT[prop] || []).map(([s]) => s)]; list = index.rules.filter((r) => names.some((n) => r.style.getPropertyValue(n) !== "")); byProp.set(prop, list); }
    return list;
  }
  function specOn(el, r) {
    let m = hits.get(el); if (!m) hits.set(el, (m = new Map()));
    if (m.has(r)) return m.get(r);
    let best = null, sel = null;
    if (mediaOk(r.media)) for (const s of r.sels) { let ok = false; try { ok = el.matches(s.s); } catch {} if (ok && (!best || cmp3(s.spec, best) > 0)) { best = s.spec; sel = s.s; } }
    m.set(r, best && { spec: best, sel });
    return m.get(r);
  }
  const valueIn = (style, prop) => {
    const v = style.getPropertyValue(prop).trim();
    if (v) return { value: v, important: style.getPropertyPriority(prop) === "important", via: prop };
    for (const [s, pos] of SHORT[prop] || []) { const sv = style.getPropertyValue(s).trim(); if (sv) return { value: sv, important: style.getPropertyPriority(s) === "important", via: s, pos }; }
    return null;
  };
  // A shorthand with var() followed by one of its longhands ("border: 1px solid var(--x); border-style: dashed", Stroke's
  // Dashed) is a value the style object no longer writes out: the shorthand and its other longhands read "". The attribute's
  // own text still says it: its last declaration of the property or of a shorthand of it (2026-12-05, the hex after Dashed).
  const valueInText = (text, prop) => {
    const names = [prop, ...(SHORT[prop] || []).map(([s]) => s)];
    const list = splitTop(String(text || ""), ";").map((x) => { const at = x.indexOf(":"); return at < 0 ? null : [x.slice(0, at).trim().toLowerCase(), x.slice(at + 1).trim()]; }).filter(Boolean);
    for (let i = list.length - 1; i >= 0; i--) {
      const [p, raw] = list[i], k = names.indexOf(p);
      if (k < 0 || !raw) continue;
      const important = /!\s*important$/i.test(raw), value = raw.replace(/!\s*important$/i, "").trim();
      return k === 0 ? { value, important, via: prop } : { value, important, via: p, pos: SHORT[prop][k - 1][1] };
    }
    return null;
  };
  function declared(el, prop) {
    let win = null, key = null;
    const consider = (d, k) => { if (!d) return; if (!win || cmpKey(k, key) > 0) { win = d; key = k; } };
    for (const r of rulesFor(prop)) { const s = specOn(el, r); if (!s) continue; const d = valueIn(r.style, prop); if (d) consider({ ...d, sel: s.sel }, [d.important ? 1 : 0, 0, d.important ? -r.layer : r.layer, ...s.spec, r.order]); }
    const d = valueIn(el.style, prop) || valueInText(el.getAttribute("style"), prop);
    if (d) consider(d, [d.important ? 1 : 0, 1, 0, 0, 0, 0, 0]);
    // An SVG's fill or stroke may be an attribute (fill="currentColor"): a presentation attribute, which any rule or style beats.
    if (!win && (prop === "fill" || prop === "stroke") && el instanceof SVGElement && el.hasAttribute(prop)) return { value: el.getAttribute(prop).trim(), important: false, via: prop, sel: null, inline: true };
    return win && { ...win, inline: key[1] === 1 };
  }
  const cmpKey = (x, y) => { for (let i = 0; i < x.length; i++) { if (x[i] !== y[i]) return x[i] === Infinity ? 1 : y[i] === Infinity ? -1 : x[i] - y[i]; } return 0; };

  // ── var() in a declared value, as candidates for the longhand: a whole component that is var(--x[, fallback]).
  const VAR = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)$/i;
  const fallbackVars = (v) => { const m = VAR.exec(v); if (!m) return []; return [m[1], ...(m[2] ? fallbackVars(m[2].trim()) : [])]; };
  function candidates(d) {
    if (d.via === d.wanted) return fallbackVars(d.value);
    const parts = splitTop(d.value, " ").flatMap((p) => { const s = splitTop(p, "/"); return s.length > 1 ? s.map((x, i) => (i ? { lh: x } : { size: x })) : [p]; });
    if (typeof d.pos === "number") {
      const cut = parts.indexOf("/"), plain = (cut < 0 ? parts : parts.slice(0, cut)).filter((p) => typeof p === "string");
      const n = plain.length, idx = n === 1 ? 0 : n === 2 ? d.pos % 2 : n === 3 ? (d.pos === 3 ? 1 : d.pos) : d.pos;
      return plain[idx] ? fallbackVars(plain[idx]) : [];
    }
    if (d.pos === "size" || d.pos === "lh") { const hit = parts.find((p) => typeof p === "object" && p[d.pos]); if (hit) return fallbackVars(hit[d.pos]); }
    return parts.flatMap((p) => (typeof p === "string" ? fallbackVars(p) : fallbackVars(Object.values(p)[0])));
  }

  // ── The trial: would var(--x) here give the value in force? Then that var is the one. Put back as it was.
  function holds(el, prop, name) {
    // The token's value must be one this property takes: an invalid var() falls back to inherit/initial, which can equal
    // the value in force by chance (font-family: var(--size) on a text that inherits the same family).
    const sub = getComputedStyle(el).getPropertyValue(name).trim();
    if (!sub || !CSS.supports(prop, sub)) return false;
    const now = getComputedStyle(el).getPropertyValue(prop);
    // Put back as written, the attribute's own text: a longhand of a shorthand that uses var() (background: var(--bg)) reads
    // "" and, put back by property, would be taken out, and the layer drawn without it until the frame is built again (2026-12-05).
    // Set before it is removed: Chrome, removing a style it has not written out yet, leaves style="" behind.
    const was = el.getAttribute("style");
    el.style.setProperty(prop, `var(${name})`, "important");
    const then = getComputedStyle(el).getPropertyValue(prop);
    el.setAttribute("style", was ?? ""); if (was === null) el.removeAttribute("style");
    return now === then;
  }
  // ── --a: var(--b) → [--a, --b, …] as declared where the element is (custom properties inherit).
  function chain(el, name) {
    const names = [name];
    for (let n = name, guard = 0; guard < 8; guard++) {
      let d = null;
      for (let e = el; e && !d; e = e.parentElement) d = declared(e, n);
      const vars = d ? fallbackVars(d.value) : [];
      const next = vars.find((v) => getComputedStyle(el).getPropertyValue(v).trim() !== "") || vars[0];
      if (!next || names.includes(next)) break;
      names.push(next); n = next;
    }
    return names;
  }
  function resolve(el, prop, depth = 0) {
    for (let e = el, hops = 0; e; e = e.parentElement, hops++) {
      const d = declared(e, prop);
      const kw = d && d.value.toLowerCase();
      if (!d || kw === "inherit" || ((kw === "unset" || kw === "revert" || kw === "revert-layer") && INHERITED.has(prop))) {
        if (INHERITED.has(prop) && e.parentElement) continue;
        return { raw: true, from: d ? kw : "initial" };
      }
      // currentColor (a declaration or an icon's fill="currentColor") is the colour of the element it is drawn on, which is what
      // gets resolved; that it is so is checked first: what does not paint as the text colour there is raw.
      if (kw === "currentcolor" && prop !== "color" && depth < 2) return getComputedStyle(el).getPropertyValue(prop) === getComputedStyle(el).getPropertyValue("color") ? resolve(el, "color", depth + 1) : { raw: true };
      for (const name of candidates({ ...d, wanted: prop })) if (holds(e, prop, name)) return { names: chain(e, name), from: d.inline ? null : d.sel };
      return { raw: true, value: d.value.slice(0, 120) };
    }
    return { raw: true };
  }

  return {
    /** The texts of the sheets the frame cannot read, by URL: parsed at the next question, never applied. */
    load(t) { texts = t || {}; index = null; byProp.clear(); },
    /** The sheets it could not read and has no text for: what the shell is asked to send. */
    unread() { if (!index) index = build(); return index.unread; },
    /** { property: { names, from } | null } for one element: the chain of custom properties the winning declaration uses. */
    of(el, props) {
      if (!index) index = build();
      const out = {};
      for (const p of props) { let r = null; try { r = resolve(el, LONG[p] || p); } catch {} out[p] = r && r.names ? r : null; }
      return out;
    },
  };
}

/** What a linked layer names, or null: a screen's file without ".html", or "back" (its data-go, else its href). The one rule for
 *  a tap that goes, for the hint of what can be tapped (C1) and for the arrows between frames (proto-spec.md step 3): the shell
 *  uses it on a screen's source, and the probe is given its text, so the two can never differ. Self-contained for that. */
export const linkOf = (el) => {
  if (!el || !el.getAttribute) return null;
  const go = el.getAttribute("data-go") || (el.getAttribute("href") || "").replace(/^\.?\//, "").replace(/\.html$/, "");
  return go && /^[a-z0-9][a-z0-9-]{0,80}$/.test(go) ? go : null;
};

/** Runs inside the frame. Answers only its parent, only with its token. layoutKit: the layout probe's code (LAYOUT_KIT), or
 *  null. goOf: linkOf above. */
function probe(token, parentOrigin, tokens, layoutKit, goOf) {
  const send = (m) => parent.postMessage(Object.assign({ bk: token }, m), parentOrigin);
  let layoutMade = null;
  const find = (id) => document.querySelector('[data-bk-id="' + String(id).replace(/\D/g, "") + '"]');
  // A link never leaves the screen: in a sandboxed copy it would open a blank page. Playing (focus mode), a tap on a linked
  // layer (data-go, or a link to a screen's file) asks the shell to go there; the shell decides what it names.
  let playing = false;
  const linkedAt = (target) => { const el = target && target.closest && target.closest("[data-go], a[href]"); return el && goOf(el) ? el : null; };
  let clicked = null, ownPrevent = false;
  addEventListener("click", (e) => {
    clicked = e; ownPrevent = false;
    const a = e.target.closest && e.target.closest("a[href]");
    if (a && !/^#/.test(a.getAttribute("href") || "")) { e.preventDefault(); ownPrevent = true; }
    if (!playing) return;
    const linked = linkedAt(e.target);
    if (linked) { e.preventDefault(); e.stopPropagation(); send({ type: "go", to: goOf(linked) }); }
  }, true);
  // A missed tap, playing (proto-spec-step1 §1): a primary press and its release, any length, that is not on a linked layer,
  // not on a field, and that the screen's own script did not answer: the click cancelled, or the screen changed because of
  // the tap. "Because of the tap" is what changes while the tap's own events are handled (pointerdown, mousedown, pointerup,
  // mouseup, click, and the focus moves they make), from Baker's first listener on the window to its last. A screen's own
  // timers (a countdown, a marquee) run in tasks of their own and are not counted, however long the press (review, 2026-12-07).
  // A change is the DOM (a MutationObserver), a field's value or checked state, or where the keyboard is: a keypad may only set
  // input.value, and no event says so (coordinator, 2026-12-07). The keyboard the browser moves by itself (to the control
  // pressed) moves between events, so it is not counted.
  // The frame says how far the pointer moved (frame px) and where the linked layers are; the shell weighs the move at its scale
  // (5 window px or less is a tap) and draws the hint. Nothing here writes into the screen: it reads boxes and computed style.
  const FIELD = "input:not([type=button]):not([type=submit]):not([type=reset]):not([type=image]), textarea, select, [contenteditable]:not([contenteditable=false])";
  const isField = (t) => !!(t && t.closest && (t.closest(FIELD) || (t.closest("label") && t.closest("label").control)));
  let pressed = null, changed = false, hintUntil = 0, tapping = false;
  let playStyle = null; // the probe's own <style> for playing: its changes are not the screen's
  const own = (n) => !!n && n === playStyle;
  const handling = []; // the tap's events being handled now, each with the fields and focus as they were when it began
  const judge = (list) => {
    if (!handling.length) return; // delivered after another task (a timer): not the tap's doing
    for (const r of list) {
      if (r.type === "attributes" && /^data-bk-/.test(r.attributeName || "")) continue;
      if (r.type === "childList" && [...r.addedNodes, ...r.removedNodes].every(own)) continue;
      if (own(r.target) || own(r.target.parentNode)) continue;
      changed = true; return;
    }
  };
  const watch = new MutationObserver(judge);
  const formNow = () => { let v = ""; for (const f of document.querySelectorAll("input, textarea, select")) v += (f.type === "checkbox" || f.type === "radio" ? f.checked : f.value) + "\u0001" + (f.localName === "select" ? f.selectedIndex : "") + "\u0002"; return v; };
  const settle = (was) => { judge(watch.takeRecords()); if (formNow() !== was.form || document.activeElement !== was.focus) changed = true; };
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "focusin", "focusout"]) {
    addEventListener(type, () => { if (tapping) { if (!handling.length) watch.takeRecords(); handling.push({ form: formNow(), focus: document.activeElement }); } }, true);
    addEventListener(type, () => { if (tapping && handling.length) settle(handling.pop()); }, false);
  }
  const shown = (el) => {
    if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    for (let p = el; p && p.nodeType === 1; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === "none" || +s.opacity === 0) return false; }
    return getComputedStyle(el).visibility !== "hidden";
  };
  // A linked layer's border box (frame px), clipped to the viewport and to each ancestor that clips; null when nothing is left.
  const clipped = (el) => {
    const vw = document.documentElement.clientWidth || innerWidth, vh = document.documentElement.clientHeight || innerHeight, r = el.getBoundingClientRect();
    let l = Math.max(0, r.left), t = Math.max(0, r.top), rr = Math.min(vw, r.right), b = Math.min(vh, r.bottom);
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement && rr > l && b > t; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const q = p.getBoundingClientRect(), x0 = q.left + p.clientLeft, y0 = q.top + p.clientTop;
      if (s.overflowX !== "visible") { l = Math.max(l, x0); rr = Math.min(rr, x0 + p.clientWidth); }
      if (s.overflowY !== "visible") { t = Math.max(t, y0); b = Math.min(b, y0 + p.clientHeight); }
    }
    return rr > l && b > t ? [l, t, rr - l, b - t] : null;
  };
  // Every linked layer's box; at most 500.
  const linkBoxes = () => {
    const out = [];
    for (const el of document.querySelectorAll("[data-go], a[href]")) {
      if (out.length >= 500) break;
      if (!goOf(el) || !shown(el)) continue;
      const box = clipped(el);
      if (box) out.push(box);
    }
    hintUntil = performance.now() + 1100; // a scroll while a hint may show ends it
    return out;
  };
  addEventListener("pointerdown", (e) => {
    pressed = playing && e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
    changed = false; tapping = !!pressed;
    if (tapping) { watch.takeRecords(); handling.length = 0; handling.push({ form: formNow(), focus: document.activeElement }); } // this listener runs first: it opens the press
  }, true);
  addEventListener("pointerup", (e) => {
    const p = pressed; pressed = null;
    if (!p || !playing || e.pointerId !== p.id) { tapping = false; return; }
    const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y), target = e.target;
    clicked = null;
    setTimeout(() => { // after the click this release makes
      const c = clicked; clicked = null;
      while (handling.length) settle(handling.pop()); // an event whose handling a screen's script stopped short of the window
      tapping = false;
      if (linkedAt(target) || isField(target) || (c && linkedAt(c.target)) || (c && c.defaultPrevented && !ownPrevent) || changed) return;
      send({ type: "miss", moved, boxes: linkBoxes() });
    }, 0);
  }, true);
  // Esc leaves focus wherever the keyboard is in it (C9; review, 2026-12-07), one task later, unless the screen's own script
  // used it (its sheet closing) or it cancels a composition (Vietnamese is typed through one).
  addEventListener("keydown", (e) => {
    if (!playing || e.key !== "Escape" || e.isComposing || e.keyCode === 229) return;
    setTimeout(() => { if (!e.defaultPrevented) send({ type: "key", key: "Escape" }); }, 0);
  }, true);
  addEventListener("scroll", () => { if (hintUntil && performance.now() < hintUntil) { hintUntil = 0; send({ type: "scrolled" }); } }, true);
  addEventListener("submit", (e) => e.preventDefault(), true);
  // A text edited on the canvas (owner, 2026-12-05; spec-text-edit.md). The shell names the element and what inside it is kept
  // as it is (an icon, a layer, an instance); keyboard focus is in this frame only meanwhile. Pointer and wheel stay with the
  // canvas, which sends where a press inside the text puts the caret. The text's content goes to the shell as plain data, on
  // each change and at the end: its words, its line breaks and the elements it already had, by id. contenteditable,
  // spellcheck and the style below are this copy's alone: the shell writes only words and line breaks into its source.
  let editing = null; // { el, keep: Set of ids, style, before, stop, after }
  // Keys Baker has while a text is edited: some end the editing first (Save, Share, Export, the prompt), some leave it going
  // (the chrome, Copy link, zoom); some do nothing here (Duplicate, Arrange; Bold, Italic, Underline: no formatting).
  const KEYS = { KeyS: "commit", KeyE: "commit", KeyK: "commit", Backslash: "pass", KeyL: "pass", Digit0: "pass", Equal: "pass", Minus: "pass",
    KeyD: "swallow", BracketLeft: "swallow", BracketRight: "swallow", KeyB: "swallow", KeyI: "swallow", KeyU: "swallow" };
  const content = (node) => {
    const out = [];
    for (const n of node.childNodes) {
      if (n.nodeType === 3) out.push(n.data);
      else if (n.nodeType === 8) out.push({ m: n.data });
      else if (n.nodeType === 1) {
        const id = n.getAttribute("data-bk-id") || "";
        if (n.localName === "br") out.push({ b: id });
        else if (id && editing.keep.has(id)) out.push({ k: id });
        else if (id) out.push({ e: id, c: content(n) });
        else out.push(...content(n)); // made by the browser while typing: only its words are kept
      }
    }
    return out;
  };
  const report = (extra) => {
    if (!editing) return;
    const r = editing.el.getBoundingClientRect();
    send(Object.assign({ type: "text", n: editing.n, rect: [r.x, r.y, r.width, r.height], nodes: content(editing.el) }, extra));
  };
  const kept = (range) => !!range && [...editing.keep].some((id) => { const k = find(id); return !!k && range.intersectsNode(k); });
  const selected = () => { const s = getSelection(); return s.rangeCount ? s.getRangeAt(0) : null; };
  const caretAt = (x, y) => {
    if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y);
    const p = document.caretPositionFromPoint && document.caretPositionFromPoint(x, y);
    if (!p) return null;
    const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r;
  };
  // Chrome's own deletion beside an element that is not editable (an icon) can take that element too, whatever its target
  // range says (ux review, 2026-12-05: Backspace before or after an icon). So where each kept element is, counted in the
  // text's characters, is noted before each change, and one the change took is put back there: never lost, never moved.
  const charsTo = (node, offset, before) => { const r = document.createRange(); r.setStart(editing.el, 0); if (before) r.setEndBefore(node); else r.setEnd(node, offset); return r.toString().length; };
  const keptNow = () => [...editing.keep].map(find).filter((k) => k && editing.el.contains(k));
  function putAt(k, n) {
    const walk = document.createTreeWalker(editing.el, NodeFilter.SHOW_TEXT), inKept = keptNow();
    let seen = 0;
    for (let t = walk.nextNode(); t; t = walk.nextNode()) {
      if (seen + t.data.length >= n) {
        const own = inKept.find((x) => x.contains(t)); // in another kept element: after it
        if (own) return void own.after(k);
        const at = n - seen;
        if (at <= 0) t.before(k); else if (at >= t.data.length) t.after(k); else t.splitText(at).before(k);
        return;
      }
      seen += t.data.length;
    }
    editing.el.append(k);
  }
  function restore() {
    const b = editing.before;
    editing.before = null;
    const gone = b ? b.kept.filter((x) => !editing.el.contains(x.k)) : [];
    if (!gone.length) return;
    const shift = editing.el.textContent.length + gone.reduce((n, x) => n + x.len, 0) - b.len; // the change's own characters: typed +, deleted −
    for (const x of gone.sort((p, q) => p.at - q.at)) putAt(x.k, b.from >= x.at ? x.at : Math.max(b.from, x.at + shift));
  }
  // The kept element right beside a place in the text, before it (dir −1) or after it (+1), or null.
  const sibling = (n, dir) => { for (; n && n !== editing.el; n = n.parentNode) { const s = dir < 0 ? n.previousSibling : n.nextSibling; if (s) return s; } return null; };
  function beside(node, offset, dir) {
    let n;
    if (node.nodeType === 3) { if (dir < 0 ? offset > 0 : offset < node.data.length) return null; n = sibling(node, dir); }
    else n = node.childNodes[dir < 0 ? offset - 1 : offset] || sibling(node, dir);
    while (n && n.nodeType === 3 && !n.data.length) n = sibling(n, dir);
    return n && n.nodeType === 1 && editing.keep.has(n.getAttribute("data-bk-id") || "") ? n : null;
  }
  // how: "caret" (at the point), "extend" (the selection to the point), "word" (the word at the point), "all".
  function place(how, x, y) {
    const el = editing.el, sel = getSelection();
    editing.stop = null;
    // The text takes the focus once this frame has the keyboard, which the shell gives (a focus from here would take it from
    // the page at once, with keys on their way: qa, 2026-12-07). Its caret and selection are set either way.
    if (document.activeElement !== el && document.hasFocus()) el.focus({ preventScroll: true });
    const r = how === "all" ? null : caretAt(x, y);
    if (!r || !el.contains(r.startContainer)) {
      const all = document.createRange(); all.selectNodeContents(el);
      if (how !== "all") all.collapse(false); // a point beside its words: the end
      sel.removeAllRanges(); sel.addRange(all); return;
    }
    if (how === "extend" && sel.rangeCount) return void sel.extend(r.startContainer, r.startOffset);
    sel.collapse(r.startContainer, r.startOffset);
    if (how === "word" && sel.modify) { sel.modify("move", "forward", "word"); sel.modify("extend", "backward", "word"); }
  }
  function stopEditing() {
    if (!editing) return;
    const { el, keep, style } = editing;
    editing = null;
    for (const name of ["contenteditable", "spellcheck", "data-bk-editing"]) el.removeAttribute(name);
    for (const id of keep) find(id)?.removeAttribute("contenteditable");
    style.remove();
    getSelection().removeAllRanges();
    el.blur();
  }
  // Keys typed as an editing opens (qa, 2026-12-07: "nothing typed may be lost"). The shell holds what is typed from what
  // starts an editing and gives it with "edit", with the keyboard (giveKeyboard); a key that still reaches the shell after that
  // comes in "type". A key can come here before a "type" sent ahead of it: so what this frame gets itself is kept (early) until
  // the shell says nothing more is on its way ("flush", its answer to "took"), and then pressed. Every key is so pressed in the order it was typed. A frame has the keyboard only to edit a text,
  // or when it plays (focus mode: its own fields), where nothing is kept.
  // What is kept is all that is typed, in one queue (qa, 2026-12-08: "Lại" came out "ạLi"): keys; text that comes with no key
  // (an input method's commit, the accent picker, dictation), held at its beforeinput; a paste; the editing's own ⌘ keys.
  // A composition cannot be held (its events cannot be stopped): as one starts, what is kept is pressed first, and keys the
  // shell passes on meanwhile wait for its end (later). Keys that reach this frame with no editing (the keyboard still here
  // after one ended, or here before "edit") are the shell's to place, in its own hold: they go back to it ("keys"). Kept here,
  // they came out after the keys the shell held, though typed before them ("BC" as "CB"), or went with a redraw.
  let early = [], catching = false, catchTimer = 0, asked = false, composing = false, later = [];
  const PRESSED = ["Enter", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Escape"];
  const pressable = (k) => typeof k === "string" && (PRESSED.includes(k) || [...k].length === 1);
  const MOVES = { ArrowLeft: ["backward", "character"], ArrowRight: ["forward", "character"], ArrowUp: ["backward", "line"], ArrowDown: ["forward", "line"], Home: ["backward", "lineboundary"], End: ["forward", "lineboundary"] };
  // The ⌘ keys a text being edited gives a meaning to, kept in their turn: Baker's that end it (KEYS, commit), select all, undo
  // and redo, the ⌘ arrows and ⌘ deletions. ⌘C, ⌘X, ⌘V (its paste is kept) and the rest act at once.
  const CMD_HELD = ["KeyA", "KeyZ", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Delete"];
  const cmdHeld = (e) => !e.altKey && (KEYS[e.code] === "commit" || CMD_HELD.includes(e.code));
  // Keys pressed in the text being edited, as they would be typed: { k: the key, s: ⇧, a: ⌥ }; { k: "text", t } is text that
  // came with no key, or a paste; { k: "cmd", c: its code, s: ⇧ } is one of the ⌘ keys above, in its place among them.
  // False after Esc or a key of Baker's that ends the editing (it ends there).
  // While it presses, its own insertions are not held: WebKit fires a beforeinput for execCommand (Chrome does not), and a key
  // the shell passed on would go to the back of what is kept, after keys typed later (fe, WebKit log, 2026-12-08).
  let pressing = 0;
  function press(keys) {
    pressing++;
    try { return pressNow(keys); } finally { pressing--; }
  }
  function pressNow(keys) {
    for (const key of Array.isArray(keys) ? keys.slice(0, 2000) : []) {
      if (!editing || !key) continue;
      if (key.k === "cmd") {
        if (KEYS[key.c] === "commit") { report({ done: "key", key: { code: key.c, shift: key.s === true } }); return false; }
        const c = key.c, s = key.s === true, sel = getSelection(), r = selected();
        if (c === "KeyA") place("all");
        else if (c === "KeyZ") { note(); document.execCommand(s ? "redo" : "undo"); }
        else if (MOVES[c]) { if (sel.modify) sel.modify(s ? "extend" : "move", MOVES[c][0], c === "ArrowUp" || c === "ArrowDown" ? "documentboundary" : "lineboundary"); }
        else if ((c === "Backspace" || c === "Delete") && r) {
          if (r.collapsed && sel.modify) sel.modify("extend", c === "Backspace" ? "backward" : "forward", "lineboundary");
          const now = selected();
          if (now && !now.collapsed && !kept(now)) { note(); document.execCommand(c === "Backspace" ? "delete" : "forwardDelete"); }
        }
        continue;
      }
      if (key.k === "text") {
        const r = selected();
        if (typeof key.t !== "string" || (r && !r.collapsed && kept(r))) continue;
        key.t.slice(0, 20000).replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => { if (i) { note(); document.execCommand("insertLineBreak"); } if (line) { note(); document.execCommand("insertText", false, line); } });
        continue;
      }
      if (!pressable(key.k)) continue;
      const { k } = key, s = key.s === true, a = key.a === true, sel = getSelection(), r = selected();
      if (k === "Escape") { report({ done: "esc" }); return false; }
      if (MOVES[k]) { const [dir, step] = MOVES[k]; if (sel.modify) sel.modify(s ? "extend" : "move", dir, a && step === "character" ? "word" : step); continue; }
      if (r && !r.collapsed && kept(r)) continue; // what is kept inside is never typed over or deleted
      if (k === "Backspace" || k === "Delete") {
        const back = k === "Backspace";
        if (r && r.collapsed && beside(r.startContainer, r.startOffset, back ? -1 : 1)) continue; // stops at a kept element
        if (a && r && r.collapsed && sel.modify) sel.modify("extend", back ? "backward" : "forward", "word");
        note(); document.execCommand(back ? "delete" : "forwardDelete");
      } else { note(); if (k === "Enter") document.execCommand("insertLineBreak"); else document.execCommand("insertText", false, k); }
    }
    return true;
  }
  // With the editing open and the keyboard here, the shell is asked to pass on what reached it first, then "flush".
  const took = () => {
    if (!editing || !catching || asked || !document.hasFocus()) return;
    asked = true;
    send({ type: "took" });
    catchTimer = setTimeout(flush, 1000); // the shell gone quiet: not held for ever
  };
  addEventListener("focus", () => {
    if (editing && document.activeElement !== editing.el) {
      const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
      editing.el.focus({ preventScroll: true });
      if (r) { s.removeAllRanges(); s.addRange(r); } // where the caret was put, or where the keys passed on left it
    }
    took();
  });
  const flush = () => {
    clearTimeout(catchTimer);
    if (!catching) return;
    catching = false; asked = false;
    const keys = early;
    early = [];
    press(keys);
  };
  // Kept in its turn: here while this frame catches, else given back to the shell.
  const keep = (key) => { if (catching) { if (early.length < 2000) early.push(key); } else send({ type: "keys", keys: [key] }); };
  addEventListener("keydown", (e) => {
    if (playing || (editing && !catching) || !e.isTrusted || e.isComposing || e.keyCode === 229) return;
    // A ⌘ key the text gives a meaning to, pressed while keys typed before it are still kept, waits its turn (qa under load,
    // 2026-12-08: P then ⌘K at once wrote the text without the P). The others act at once.
    if (e.metaKey || e.ctrlKey) {
      if (!cmdHeld(e)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      return keep({ k: "cmd", c: e.code, s: e.shiftKey });
    }
    if (!pressable(e.key)) { if (editing) e.preventDefault(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    keep({ k: e.key, c: e.code, s: e.shiftKey, a: e.altKey });
  }, true);
  // While it plays (focus, Play), a ⌫ nothing in the screen took never leaves it: WebKit's Back, as Baker's own page stops it
  // (app.js; Shell's audit, 2026-12-13). Bubbling, so the screen's own fields and handlers have it first; ⌘⌫ and ⌥⌫ left alone.
  addEventListener("keydown", (e) => {
    const t = e.target, text = !!t?.closest?.("textarea, [contenteditable]:not([contenteditable='false'])") || (t?.localName === "input" && !t.readOnly && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/.test(t.type));
    if (playing && e.key === "Backspace" && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !text) e.preventDefault();
  });
  // Text that comes with no key while keys are kept: kept after them.
  addEventListener("beforeinput", (e) => {
    if (!editing || !catching || composing || pressing || e.inputType !== "insertText" || typeof e.data !== "string" || !e.cancelable) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (early.length < 2000) early.push({ k: "text", t: e.data });
  }, true);
  // A composition (Vietnamese through Telex, an accent picker in WebKit) goes where the caret is once what was kept is in.
  addEventListener("compositionstart", () => { if (!editing) return; flush(); composing = true; }, true);
  addEventListener("compositionend", () => { composing = false; if (later.length) press(later.splice(0)); }, true);
  addEventListener("keydown", (e) => {
    if (!editing) return;
    if (e.key !== "Backspace") editing.stop = null;
    if (e.isComposing || e.keyCode === 229) return; // an input method's own keys: Enter confirms, Esc cancels what is being composed
    const mod = e.metaKey || e.ctrlKey;
    if (e.key === "Escape") { e.preventDefault(); return report({ done: "esc" }); }
    if (e.key === "Enter" && !mod) { e.preventDefault(); const r = selected(); if (!r || r.collapsed || !kept(r)) document.execCommand("insertLineBreak"); return; }
    if (e.key === "Tab") return e.preventDefault();
    // In a button a space would press it, and is not typed: it is typed here.
    if (e.key === " " && !mod && editing.el.closest("button, summary")) { e.preventDefault(); return void document.execCommand("insertText", false, " "); }
    const what = mod && !e.altKey ? KEYS[e.code] : null;
    if (!what) return;
    e.preventDefault();
    if (what !== "swallow") report({ done: what === "commit" ? "key" : null, key: { code: e.code, shift: e.shiftKey } });
  }, true);
  addEventListener("beforeinput", (e) => {
    if (!editing) return;
    const t = e.inputType || "";
    if (/^format|^insert(FromDrop|FromPasteAsQuotation|Link|OrderedList|UnorderedList|HorizontalRule)$/.test(t)) return e.preventDefault();
    if (t === "insertParagraph") { e.preventDefault(); return void document.execCommand("insertLineBreak"); }
    if (t === "insertCompositionText" || t === "historyUndo" || t === "historyRedo") return void note(e.getTargetRanges ? e.getTargetRanges()[0] : null);
    // What is kept inside the text is never typed over or deleted: the change stops at it.
    const ranges = e.getTargetRanges ? e.getTargetRanges() : [];
    const over = ranges.some((sr) => { const r = document.createRange(); try { r.setStart(sr.startContainer, sr.startOffset); r.setEnd(sr.endContainer, sr.endOffset); } catch { return false; } return kept(r); });
    const r = selected();
    if (over || (r && !r.collapsed && kept(r))) return e.preventDefault();
    // Backspace or Delete beside a kept element stops at it. Right after one, Chrome reports the caret before it (the same
    // place, to the DOM): the place a Backspace left beside one is noted, and the next Backspace from there stops too.
    const stop = editing.stop, char = !!r && r.collapsed && (t === "deleteContentBackward" || t === "deleteContentForward"), back = t === "deleteContentBackward";
    if (char && (beside(r.startContainer, r.startOffset, back ? -1 : 1) || (back && stop && stop.node === r.startContainer && stop.offset === r.startOffset))) return e.preventDefault(); // and it stays stopped
    editing.stop = null;
    editing.after = char && back && !!ranges[0] && !!beside(ranges[0].startContainer, ranges[0].startOffset, -1);
    note(ranges[0] || r);
  }, true);
  const note = (from) => {
    if (!from) { const r = selected(); from = r && editing.el.contains(r.startContainer) ? r : null; }
    editing.before = { len: editing.el.textContent.length, from: from ? charsTo(from.startContainer, from.startOffset) : 0, kept: keptNow().map((k) => ({ k, at: charsTo(k, 0, true), len: k.textContent.length })) };
  };
  addEventListener("paste", (e) => {
    if (!editing) return;
    e.preventDefault(); // as plain text, its line breaks as line breaks
    const text = (e.clipboardData && e.clipboardData.getData("text/plain")) || "";
    if (catching) { if (text && early.length < 2000) early.push({ k: "text", t: text }); return; } // after what is kept
    const r = selected();
    if (r && !r.collapsed && kept(r)) return;
    text.replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => { if (i) document.execCommand("insertLineBreak"); if (line) document.execCommand("insertText", false, line); });
  }, true);
  for (const type of ["drop", "dragstart"]) addEventListener(type, (e) => { if (editing) e.preventDefault(); }, true);
  addEventListener("keyup", (e) => { if (editing && e.key === " ") e.preventDefault(); }, true);
  addEventListener("input", () => {
    if (!editing) return;
    restore();
    if (editing.after) { const s = getSelection(); editing.stop = s.rangeCount ? { node: s.anchorNode, offset: s.anchorOffset } : null; editing.after = false; }
    report(); // at once, each change: a press that ends the editing comes after the last one
  }, true);
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || e.origin !== parentOrigin || !m || m.bk !== token) return;
    if (m.type === "play") {
      if (playing) return; // asked again on load and at once: one style, one watch
      playing = true;
      const style = document.createElement("style");
      style.textContent = "[data-go], a[href$='.html'] { cursor: pointer; }";
      playStyle = style;
      document.head.append(style);
      watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    } else if (m.type === "links") {
      send({ type: "boxes", seq: m.seq, boxes: playing ? linkBoxes() : [] });
    } else if (m.type === "linkmap") {
      // The arrows between frames (proto-spec.md step 3): each linked layer of the source (it has an id), with what it names and
      // its box as linkBoxes takes it, or none when it is not shown; at most 500. Once the fonts are in (at most 1.5 s), as
      // the screen is drawn. Read only: boxes and computed style, nothing written (C8).
      // And once the page has laid the frame out: a frame put in whose document loads before the page's next layout has a
      // viewport of 0 × 0, where every box comes out empty and would read as "not shown" (QA, 2026-12-07: page 2's link lost
      // after a page switch). Its first resize is that layout. Not laid out within 2.5 s: no answer (null), so its links stay
      // drawn as not measured yet, never dropped.
      const laidOut = () => (document.documentElement.clientWidth || innerWidth) > 0 && (document.documentElement.clientHeight || innerHeight) > 0;
      const sized = laidOut() ? Promise.resolve(true) : new Promise((r) => {
        const done = (ok) => { removeEventListener("resize", on); clearTimeout(timer); r(ok); }, on = () => { if (laidOut()) done(true); }, timer = setTimeout(() => done(false), 2500);
        addEventListener("resize", on);
      });
      Promise.all([sized, Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))])]).then(([ok]) => {
        if (!ok) return send({ type: "linkmap", seq: m.seq, links: null });
        const out = [];
        for (const el of document.querySelectorAll("[data-go], a[href]")) {
          if (out.length >= 500) break;
          const to = goOf(el), id = el.getAttribute("data-bk-id");
          if (!to || !id) continue;
          const box = shown(el) ? clipped(el) : null;
          out.push(box ? [id, to, ...box] : [id, to]);
        }
        send({ type: "linkmap", seq: m.seq, links: out });
      });
    } else if (m.type === "layout") {
      // The screen's layout faults as drawn (layout.js), at the frame's own size, once its fonts and pictures are in (at most
      // 1.5 s). The layer rule is the page's, sent with the question. Only plain data goes back: no element, each finding's
      // layer by its id (its own data-bk-id, or the nearest above it: a layer the system's script made has none). At most 200.
      const idOf = (el) => { for (let n = el; n && n.getAttribute; n = n.parentElement) { const id = n.getAttribute("data-bk-id"); if (id) return id; } return ""; };
      const drawn = Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => {}))]);
      Promise.race([drawn, new Promise((r) => setTimeout(r, 1500))]).then(() => {
        let found = null;
        try {
          layoutMade ||= layoutKit && layoutKit();
          layoutMade.useLayerRule(m.layers || null, m.standIn || null);
          found = layoutMade.layoutOf(document, { width: innerWidth, height: innerHeight, components: Array.isArray(m.components) ? m.components : [], standIn: m.standIn || null, margins: m.margins && typeof m.margins === "object" ? m.margins : null })
            .slice(0, 200).map(({ el, other, ...f }) => Object.assign(f, { id: idOf(el) }, other ? { otherId: idOf(other) } : {}));
        } catch { found = null; }
        send({ type: "layout", seq: m.seq, found });
      });
    } else if (m.type === "edit") {
      stopEditing();
      composing = false; later = [];
      const el = find(m.id);
      if (!el) return;
      editing = { el, n: typeof m.n === "number" ? m.n : 0, keep: new Set((Array.isArray(m.keep) ? m.keep : []).map(String)), style: document.createElement("style") };
      editing.style.textContent = "[data-bk-editing] { outline: none !important; cursor: text; caret-color: auto; -webkit-user-select: text !important; user-select: text !important; }"
        + " [data-bk-editing] * { -webkit-user-select: text !important; user-select: text !important; } ::selection { background: #0d99ff40; color: inherit; }";
      document.head.append(editing.style);
      el.setAttribute("contenteditable", "true"); el.setAttribute("spellcheck", "false"); el.setAttribute("data-bk-editing", "");
      for (const id of editing.keep) find(id)?.setAttribute("contenteditable", "false");
      const at = m.at && typeof m.at.x === "number" && typeof m.at.y === "number" ? m.at : null;
      place(at ? "caret" : "all", at && at.x, at && at.y);
      // What was typed since the editing was asked for, as the shell held it; then what this frame got itself, after "flush".
      if (press(m.typed)) { catching = true; asked = false; took(); }
      else early = [];
      report();
    } else if (m.type === "type") {
      if (!composing) press(m.keys);
      else if (Array.isArray(m.keys)) later.push(...m.keys.slice(0, Math.max(0, 2000 - later.length))); // typed before the composition: not into it
    } else if (m.type === "flush") {
      flush();
    } else if (m.type === "finish") {
      // The shell ends the editing (a press elsewhere). Every key it passed on is in by now (it sent them first): what this
      // frame kept is pressed, and its last word said, before it stops (qa under load, 2026-12-08: a letter typed just before
      // the press was kept here, and lost).
      if (editing && editing.n === m.n) { flush(); press(later.splice(0)); report({ done: "end" }); }
      else send({ type: "text", n: m.n, done: "end" }); // ended already (Esc or a key of Baker's among the kept keys)
      stopEditing();
      early = []; catching = false; asked = false; clearTimeout(catchTimer); composing = false; later = [];
    } else if (m.type === "caret") {
      if (editing && typeof m.x === "number" && typeof m.y === "number") place(["caret", "extend", "word", "all"].includes(m.how) ? m.how : "caret", m.x, m.y);
    } else if (m.type === "stop") {
      stopEditing();
      early = []; catching = false; asked = false; clearTimeout(catchTimer); composing = false; later = [];
    } else if (m.type === "hit") {
      const chain = [];
      for (let el = document.elementFromPoint(m.x, m.y); el; el = el.parentElement) {
        const id = el.getAttribute("data-bk-id");
        if (id) chain.push(id);
      }
      send({ type: "hit", seq: m.seq, chain });
    } else if (m.type === "rects") {
      send({ type: "rects", seq: m.seq, rects: m.ids.map((id) => {
        const el = find(id);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      }) });
    } else if (m.type === "styles") {
      // The values the browser settled on for one element: what the panel shows where nothing is set inline.
      const el = find(m.id), cs = el && getComputedStyle(el), values = {};
      if (cs) for (const p of m.props) values[p] = cs.getPropertyValue(p);
      send({ type: "styles", seq: m.seq, values: cs ? values : null });
    } else if (m.type === "fonts") {
      // The faces the screen's fonts come in, as the document knows them: what the Weight menu offers (2026-12-04).
      const faces = [];
      for (const f of document.fonts) { if (faces.length >= 64) break; faces.push([f.family, f.weight, f.style]); }
      send({ type: "fonts", seq: m.seq, faces });
    } else if (m.type === "tokens") {
      // Which token each property of one layer uses (tokenResolver), and, with m.colors, of every colour drawn in it and inside
      // it, as the inspect message lists them. The sheets' texts come with the first question of a document; without them it
      // answers need, with the sheets it could not read.
      if (m.sheets && typeof m.sheets === "object") tokens.load(m.sheets);
      const el = find(m.id), unread = tokens.unread();
      if (!el || unread.length) return send({ type: "tokens", seq: m.seq, values: null, need: unread.slice(0, 20) });
      const values = tokens.of(el, m.props || []), colors = [];
      if (m.colors) for (const node of [el, ...el.querySelectorAll("[data-bk-id]")].slice(0, 300)) {
        const named = tokens.of(node, ["color", "background-color", "border-color", "fill", "stroke"]);
        for (const [prop, r] of Object.entries(named)) if (r) colors.push([node.getAttribute("data-bk-id"), prop, r.names]);
        if (colors.length >= 400) break;
      }
      send({ type: "tokens", seq: m.seq, values, colors, need: [] });
    } else if (m.type === "preview") {
      // A colour being dragged in the picker, drawn on the live document for the moment; the edit writes it on release.
      for (const [id, prop, value] of m.changes || []) { const el = find(id); if (el && typeof prop === "string" && typeof value === "string") el.style.setProperty(prop, value); }
    } else if (m.type === "inspect") {
      // What the Design panel says of one layer as Figma would: where it sits in its parent, how each side is sized
      // (hugging its content, filling its parent, or fixed), and the colours it and what is inside it are drawn in.
      const el = find(m.id);
      if (!el) return send({ type: "inspect", seq: m.seq, data: null });
      const cs = getComputedStyle(el), par = el.parentElement, pcs = par ? getComputedStyle(par) : null, r = el.getBoundingClientRect(), pr = par ? par.getBoundingClientRect() : { x: 0, y: 0 };
      const flex = !!pcs && /flex/.test(pcs.display), grid = !!pcs && /grid/.test(pcs.display), row = flex && !pcs.flexDirection.startsWith("column");
      // A value tried for a moment and put back as it was: where the box would then be.
      // Put back as the attribute's text, as the token trial does (holds): a shorthand with var() is not taken apart.
      const trial = (prop, v) => {
        const was = el.getAttribute("style");
        el.style.setProperty(prop, v, "important");
        const b = el.getBoundingClientRect();
        el.setAttribute("style", was ?? ""); if (was === null) el.removeAttribute("style");
        return b;
      };
      const abs = /absolute|fixed/.test(cs.position);
      // The sides it is anchored to (its constraints): a side is one when letting it go moves the box.
      // A side set on the element itself (what the panel writes) says so directly: the trial cannot tell when the box's static
      // place is where that side holds it (a full-width layer pinned right, the bottom of a parent that collapsed). qa, 2026-12-06.
      const moved = (prop) => {
        const own = el.style.getPropertyValue(prop).trim();
        if (own) return own !== "auto";
        const b = trial(prop, "auto"); return Math.abs(b.x - r.x) > 0.5 || Math.abs(b.y - r.y) > 0.5 || Math.abs(b.width - r.width) > 0.5 || Math.abs(b.height - r.height) > 0.5;
      };
      const anchor = (a, b) => { const A = moved(a), B = moved(b); return A && B ? "both" : B ? "end" : "start"; };
      const sized = (w) => {
        const now = w ? r.width : r.height, prop = w ? "width" : "height", dim = (b) => (w ? b.width : b.height);
        const fit = dim(trial(prop, "fit-content")), auto = dim(trial(prop, "auto"));
        const near = (a, b) => Math.abs(a - b) < 0.5, main = flex && w === row;
        if (abs) return near(now, fit) ? "hug" : "fixed";
        if (main && parseFloat(cs.flexGrow) > 0) return "fill";
        if (!main && near(now, auto) && auto > fit + 0.5) return "fill";
        return near(now, fit) ? "hug" : "fixed";
      };
      const colors = [], seen = new Set(), clear = (v) => !v || v === "transparent" || /^rgba\(.*,\s*0\)$/.test(v);
      const add = (node, prop, v) => { if (clear(v) || colors.length >= 400) return; colors.push([node.getAttribute("data-bk-id"), prop, v]); };
      for (const node of [el, ...el.querySelectorAll("[data-bk-id]")].slice(0, 300)) {
        const c = getComputedStyle(node);
        if (c.display === "none" || c.visibility === "hidden") continue;
        if ([...node.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) add(node, "color", c.color);
        add(node, "background-color", c.backgroundColor);
        if (parseFloat(c.borderTopWidth) > 0 && c.borderTopStyle !== "none") add(node, "border-color", c.borderTopColor);
        if (node instanceof SVGElement && node.localName !== "svg") { if (c.fill && c.fill !== "none" && !c.fill.startsWith("url")) add(node, "fill", c.fill); if (c.stroke && c.stroke !== "none" && !c.stroke.startsWith("url")) add(node, "stroke", c.stroke); }
      }
      // Its own box, as Figma gives a rotated layer's W and H: where it is laid out and its size before rotate, scale or a
      // transform turn it, which is also what left, top, width and height write (the drawn box of a turned layer is larger).
      // An ancestor's own turn is not undone: both boxes are measured in it alike.
      const turned = ["rotate", "scale", "transform"].filter((p) => cs.getPropertyValue(p) !== "none");
      let o = r;
      if (turned.length) {
        const was = el.getAttribute("style");
        for (const p of turned) el.style.setProperty(p, "none", "important");
        o = el.getBoundingClientRect();
        el.setAttribute("style", was ?? ""); if (was === null) el.removeAttribute("style");
      }
      // A layer that sizes its content box: what its padding and border add, so a size typed for the drawn box can be written for it.
      const edge = (a, b) => (cs.boxSizing === "content-box" ? ["padding", "border"].reduce((n, k) => n + (parseFloat(cs.getPropertyValue(k === "border" ? `border-${a}-width` : `padding-${a}`)) || 0) + (parseFloat(cs.getPropertyValue(k === "border" ? `border-${b}-width` : `padding-${b}`)) || 0), 0) : 0);
      send({ type: "inspect", seq: m.seq, data: { x: o.x - pr.x - (par ? par.clientLeft : 0), y: o.y - pr.y - (par ? par.clientTop : 0), w: o.width, h: o.height, bx: edge("left", "right"), by: edge("top", "bottom"),
        pw: par ? par.clientWidth : 0, ph: par ? par.clientHeight : 0, parentPosition: pcs ? pcs.position : "static", cH: abs ? anchor("left", "right") : "start", cV: abs ? anchor("top", "bottom") : "start",
        parent: pcs ? (flex ? (row ? "row" : "column") : grid ? "grid" : "block") : "none", position: cs.position, sizeW: sized(true), sizeH: sized(false), colors } });
    } else if (m.type === "measure") {
      // What a design system's own render checks would measure ("what the eye can't"), driven by
      // the profile's settings in m.cfg, with the id of the element each measurement is about.
      const cfg = m.cfg || {};
      const vw = innerWidth;
      const r = (el) => el.getBoundingClientRect();
      const idOf = (el) => (el.closest("[data-bk-id]") || document.body).getAttribute("data-bk-id") || "";
      const visible = (el) => { const b = r(el), s = getComputedStyle(el); return b.width > 0 && b.height > 0 && s.visibility !== "hidden" && s.display !== "none" && +s.opacity > 0; };
      const label = (el) => (el.innerText || el.getAttribute("aria-label") || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
      const all = (sel) => (sel ? [...document.querySelectorAll(sel)] : []);
      const offLine = [], seen = new Set();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (cfg.lineX && walker.nextNode()) {
        const n = walker.currentNode, el = n.parentElement;
        if (!el || !n.textContent.trim() || seen.has(el) || !visible(el)) continue;
        seen.add(el);
        if (el.closest(cfg.lineSkip || "script,style")) continue;
        if (getComputedStyle(el).textAlign === "center" || getComputedStyle(el.parentElement || el).textAlign === "center") continue;
        const range = document.createRange(); range.selectNodeContents(n);
        const x = Math.round(range.getBoundingClientRect().left);
        if (x < 0 || x > vw / 2) continue; // right-aligned columns are fine
        if (!cfg.lineX.some((l) => Math.abs(l - x) <= 1)) offLine.push({ x, text: n.textContent.trim().slice(0, 40), id: idOf(el) });
      }
      const scroller = all(cfg.scrollers)[0] || document.scrollingElement;
      const min = cfg.minTarget || 44;
      let version = window;
      for (const key of String(cfg.version || "").split(".")) version = version && key ? version[key] : null;
      send({ type: "measure", seq: m.seq, data: {
        kitVersion: typeof version === "string" ? version : null,
        offLine: offLine.slice(0, 15),
        overflowing: all("body *").filter((el) => visible(el) && r(el).right > vw + 1 && !(cfg.overflowSkip && el.closest(cfg.overflowSkip))).slice(0, 8).map((el) => ({ el: String(el.className || el.tagName).slice(0, 60), right: Math.round(r(el).right), id: idOf(el) })),
        sideways: [document.documentElement, ...all(cfg.scrollers)].some((el) => el.scrollWidth > el.clientWidth + 1),
        smallTargets: all(cfg.targets || "button,a[href],[role=button],input,select,textarea").filter(visible).map((el) => ({ el, b: r(el) })).filter(({ b }) => b.width < min || b.height < min).slice(0, 12).map(({ el, b }) => ({ label: label(el), w: Math.round(b.width), h: Math.round(b.height), id: idOf(el) })),
        protos: cfg.standIn ? all("[" + cfg.standIn + "]").map((el) => el.getAttribute(cfg.standIn)) : [],
        inlineStyled: (cfg.componentClass ? all("[class*='" + cfg.componentClass + "'][style]") : []).filter((el) => !/^--/.test(el.getAttribute("style").trim())).slice(0, 10).map((el) => ({ cls: String(el.className).split(" ")[0], style: el.getAttribute("style").slice(0, 60), id: idOf(el) })),
        brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => String(i.getAttribute("src")).slice(0, 120)),
        scrolls: !!scroller && scroller.scrollHeight > scroller.clientHeight + 4,
      } });
    }
  });
}

// An emptied text (PLAN, D4) is 0 px tall, so it could not be hovered or pressed on the canvas. In the frame's copy only, it
// keeps one line of its own height (a zero-width space after it, in its own font), and an inline one an em of width too.
// Under :where(), so the design system's own rules win; the saved markup never has any of it. (lead, 2026-12-06)
const EMPTY_TEXT = ':where([data-bk-empty])::after { content: "\\200b"; }\n'
  + ":where(span, a, label, b, strong, i, em, u, s, small, sup, sub, mark, code, abbr, cite, q, time):where([data-bk-empty]) { display: inline-block; min-width: 1em; }";

/** The markup a frame renders: the source, stamped with ids, themed, with the probe. */
function frameMarkup(screen, theme, token) {
  const copy = screen.doc.cloneNode(true);
  const a = screen.doc.querySelectorAll("*"), b = copy.querySelectorAll("*");
  screen.byId.clear();
  a.forEach((el, i) => {
    const id = idFor(screen, el);
    screen.byId.set(id, el);
    b[i].setAttribute("data-bk-id", id);
    if (!el.textContent.trim() && isText(el)) b[i].setAttribute("data-bk-empty", ""); // a text emptied by hand: see EMPTY_TEXT
  });
  const root = copy.documentElement;
  if (PROFILE.themes) root.setAttribute(PROFILE.themes.attr, theme);
  for (const [name, value] of Object.entries(DEVICE.rootStyle)) root.style.setProperty(name, value);
  // The frame has an opaque origin: resolve the screen's root-relative paths against ours.
  const base = copy.createElement("base");
  base.href = location.origin + "/";
  copy.head.prepend(base);
  // A frame loads from Baker and nowhere else, whatever its screen or its design system's
  // stylesheet names: a remote font, image, script or stylesheet is refused by the browser, and
  // the frame can call nothing but Baker. (Its origin is opaque, so ours is spelled out.)
  const here = location.origin, policy = copy.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = ["default-src 'none'", `script-src ${here} 'unsafe-inline'`, `style-src ${here} 'unsafe-inline'`, `img-src ${here} data: blob:`, `font-src ${here} data:`,
    `media-src ${here} data: blob:`, `connect-src ${here}`, `base-uri ${here}`, "form-action 'none'"].join("; ");
  copy.head.prepend(policy);
  // A profile may swap links for local ones (a web font for Baker's bundled copy), so the frame
  // makes no outside request. Only this rendered copy changes; the screen file keeps its own shell.
  for (const link of copy.querySelectorAll("link[href]")) if (PROFILE.dropLinks.some((part) => link.getAttribute("href").includes(part))) link.remove();
  if (PROFILE.fontCss) {
    const font = copy.createElement("link");
    font.rel = "stylesheet"; font.href = PROFILE.fontCss;
    copy.head.append(font);
  }
  if (copy.querySelector("[data-bk-empty]")) copy.head.append(Object.assign(copy.createElement("style"), { textContent: EMPTY_TEXT }));
  const script = copy.createElement("script");
  script.textContent = `(${probe})(${JSON.stringify(token)}, ${JSON.stringify(location.origin)}, (${tokenResolver})(), ${LAYOUT_KIT || "null"}, ${linkOf});`;
  copy.head.append(script);
  return `<!doctype html>\n${root.outerHTML}`;
}

const live = new Map(); // contentWindow → frame
const waiting = new Map(); // seq → { frame, resolve, props, post, timer, posts }
let seq = 0;
// While a frame's document is being replaced, a message posted to it reaches neither document: the old one is unloading and
// the new one's probe is not listening yet (qa trace, 2026-12-07: the rects question asked right after a press ended a text
// edit was never received, and the press waited out its 1 s). So a frame being drawn has `drawing`, a promise of its new
// document's load (or of 8 s, as renderFrame gives up), and what is said to it waits for that.
function drawingUntilLoad(frame) {
  const done = new Promise((resolve) => {
    const timer = setTimeout(resolve, 8000);
    frame.iframe.addEventListener("load", () => { clearTimeout(timer); resolve(); }, { once: true });
  });
  frame.drawing = done;
  done.then(() => { if (frame.drawing === done) { frame.drawing = null; checkLater(frame); } }); // the latest document is in: its check is due
}
/** Run send once the frame's document can hear it: now, or when the one being drawn has loaded. An iframe not in the page yet
 *  has no document to wait for: send runs now, as before. */
const whenDrawn = (frame, send) => (frame.drawing && frame.iframe.isConnected ? frame.drawing.then(() => whenDrawn(frame, send)) : send());

export function createFrame(screen, theme) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("sandbox", "allow-scripts");
  iframe.referrerPolicy = "no-referrer";
  iframe.setAttribute("scrolling", "no"); // a screen is a picture on the canvas: the wheel over it moves the canvas (WebKit hands the wheel to a frame that can scroll, even one that takes no pointer)
  iframe.title = `${screen.file} (${theme})`;
  const token = crypto.randomUUID();
  const frame = { screen, theme, iframe, token, made: madeWith() };
  iframe.addEventListener("load", () => live.set(iframe.contentWindow, frame));
  drawingUntilLoad(frame);
  iframe.srcdoc = frameMarkup(screen, theme, token);
  return frame;
}

/** Render the frame again from its (edited) source. Resolves when it has loaded. */
export function renderFrame(frame) {
  return new Promise((resolve) => {
    // A frame that never reports its load (removed meanwhile, or superseded by a newer render)
    // must not hold up editing: give up waiting after a while. Counted so the checks can see it.
    const timer = setTimeout(() => { window.__renderTimeouts = (window.__renderTimeouts || 0) + 1; resolve(); }, 8000);
    frame.iframe.addEventListener("load", () => { clearTimeout(timer); resolve(); }, { once: true });
    frame.token = crypto.randomUUID(); // replies from the previous document no longer match
    frame.made = madeWith();
    drawingUntilLoad(frame);
    frame.iframe.srcdoc = frameMarkup(frame.screen, frame.theme, frame.token);
    // A question the previous document had not answered is asked again of this one, once it is there.
    for (const w of waiting.values()) if (w.frame === frame) w.post();
  });
}

const idFor = (screen, el) => {
  let id = screen.ids.get(el);
  if (!id) screen.ids.set(el, (id = String(screen.next++)));
  return id;
};

/** The element's markup with every element's id written in, so a restore keeps identities. */
export function snapshot(screen, el) {
  const copy = el.cloneNode(true);
  const a = [el, ...el.querySelectorAll("*")], b = [copy, ...copy.querySelectorAll("*")];
  a.forEach((n, i) => b[i].setAttribute("data-bk-id", idFor(screen, n)));
  return copy.outerHTML;
}

/** Replace the source element `id` with a snapshot of it. Returns the new element. */
export function restoreElement(screen, id, html) {
  const old = [...screen.doc.querySelectorAll("*")].find((n) => screen.ids.get(n) === id);
  if (!old) throw new Error(`Element ${id} is no longer in ${screen.file}`);
  const t = screen.doc.createElement("template");
  t.innerHTML = html;
  const el = t.content.firstElementChild;
  for (const n of [el, ...el.querySelectorAll("[data-bk-id]")]) {
    screen.ids.set(n, n.getAttribute("data-bk-id"));
    n.removeAttribute("data-bk-id");
  }
  old.replaceWith(el);
  return el;
}

/** Make a frame playable, as a prototype: a tap on a linked layer calls onGo with what it names (a screen's file without
 *  ".html", or "back"). Asked again on every load, since a new document starts still. */
export function play(frame, onGo, { onMiss = null, onScrolled = null, onEscape = null } = {}) {
  frame.onGo = onGo; frame.onMiss = onMiss; frame.onScrolled = onScrolled; frame.onEscape = onEscape;
  const start = () => frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "play" }, "*");
  frame.iframe.addEventListener("load", start);
  start();
}

export function destroyFrame(frame) {
  clearTimeout(checks.get(frame)?.timer); checks.delete(frame); settleCheck(frame); // its check is no longer due
  live.delete(frame.iframe.contentWindow);
  frame.iframe.remove();
}

/** A frame's linked layers as [x, y, w, h] in frame px: at most 500, each 4 finite numbers, w and h above 0; else nothing. */
const cleanBoxes = (v) => (Array.isArray(v) && v.length <= 500 && v.every((r) => Array.isArray(r) && r.length === 4 && r.every(finite) && r[2] > 0 && r[3] > 0) ? v.map((r) => r.slice()) : null);
/** Where a playing frame's linked layers are now (frame px), for a missed tap outside the screen; null if it does not say. */
export const linkBoxes = (frame) => ask(frame, { type: "links" });
/** A frame's linked layers as drawn, for the arrows between frames: [{ id, to, box: [x, y, w, h] | null }] (frame px; null: not
 *  shown), at most 500, each id digits, each target a link's name, each box 4 finite numbers with w and h above 0; null if the
 *  frame did not answer or answered with anything else. */
const cleanLinkMap = (v) => (Array.isArray(v) && v.length <= 500 && v.every((r) => Array.isArray(r) && (r.length === 2 || r.length === 6) && digits(r[0]) && typeof r[1] === "string" && /^[a-z0-9][a-z0-9-]{0,80}$/.test(r[1])
  && r.slice(2).every(finite) && (r.length === 2 || (r[4] > 0 && r[5] > 0))) ? v.map((r) => ({ id: r[0], to: r[1], box: r.length === 6 ? r.slice(2) : null })) : null);
export const linkMap = (frame) => ask(frame, { type: "linkmap" }, 3000);
const digits = (v) => typeof v === "string" && /^\d{1,9}$/.test(v);
const finite = (v) => typeof v === "number" && Number.isFinite(v);

/** A frame's layout faults, rebuilt as plain data: at most 200, each of a known kind, its path a chain of tags and places from
 *  <body>, its box and numbers finite, its sentence a string (cut at 300), its layer's id digits or none. Anything else, and
 *  the whole answer is dropped (null). */
const LAYOUT_PATH = /^body(?: > [A-Za-z][\w-]{0,60}:nth-child\(\d{1,6}\)){0,250}$/;
// A layout finding's detail, by its kind (Model's contract, confirmed 2026-12-13): each key its kind has, a number finite, a word
// one of its own; touches-side's margin only when the system gives one. The other kinds carry none. Anything else: BAD, and the
// whole answer is dropped, as for any field that doesn't fit (Canvas's review of item 7 D, finding 3; C2 step 5).
const BAD = Symbol("bad detail");
const DETAIL = {
  "touches-side": { side: ["left", "right", "both"], radius: finite, margin: [finite, "optional"] },
  "overflow-x": { side: ["left", "right"], in: ["screen", "list"] },
  pinned: { edge: ["top", "bottom"] },
  "no-gap": { gap: finite, axis: ["x", "y"] }, // gap may be just below 0 (within 0.5): any finite number
  "keypad-foot": { above: (v) => finite(v) && v > 24 },
};
function cleanDetail(kind, d) {
  const shape = DETAIL[kind];
  if (!shape) return d === undefined ? undefined : BAD;
  if (!d || typeof d !== "object" || Array.isArray(d) || Object.keys(d).some((k) => !Object.hasOwn(shape, k))) return BAD;
  const out = {};
  for (const [k, rule] of Object.entries(shape)) {
    const [test, optional] = Array.isArray(rule) && rule[1] === "optional" ? [rule[0], true] : [rule, false];
    if (d[k] === undefined) { if (optional) continue; return BAD; }
    if (!(Array.isArray(test) ? test.includes(d[k]) : test(d[k]))) return BAD;
    out[k] = d[k];
  }
  return out;
}
function cleanLayout(v) {
  if (!Array.isArray(v) || v.length > 200) return null;
  const out = [];
  for (const f of v) {
    const b = f && typeof f === "object" ? f.box : null;
    if (!b || typeof b !== "object" || !LAYOUT_KINDS.includes(f.kind) || typeof f.path !== "string" || f.path.length > 20000 || !LAYOUT_PATH.test(f.path)) return null;
    if (![b.x, b.y, b.w, b.h, f.measured, f.allowed].every(finite) || b.w < 0 || b.h < 0 || typeof f.text !== "string" || !(f.id === "" || digits(f.id))) return null;
    const other = f.otherPath !== undefined;
    if (other && (typeof f.otherPath !== "string" || f.otherPath.length > 20000 || !LAYOUT_PATH.test(f.otherPath) || !(f.otherId === "" || digits(f.otherId)))) return null;
    const detail = cleanDetail(f.kind, f.detail);
    if (detail === BAD) return null;
    out.push({ kind: f.kind, path: f.path, box: { x: b.x, y: b.y, w: b.w, h: b.h }, measured: f.measured, allowed: f.allowed, text: f.text.slice(0, 300), id: f.id, ...(other ? { otherPath: f.otherPath, otherId: f.otherId } : {}), ...(detail ? { detail } : {}) });
  }
  return out;
}
/** The layout faults of a frame's screen as drawn (layout.js's layoutOf, run in the frame at its own size, with the page's
 *  layer rule): [{ kind, el, path, box, measured, allowed, text, other?, otherPath? }] as layoutOf gives them, but el and other
 *  are the screen's own elements (the source, not the frame's copy; the nearest one above, for a layer the system's script
 *  made), or null. Null if the frame did not answer, or answered with anything but such findings. Nothing is written into
 *  the screen (C8). */
export async function layoutIn(frame) {
  if (!LAYOUT_KIT) return null;
  const components = (PROFILE.components || []).filter((c) => c && c.rootClass).map(({ name, rootClass }) => ({ name, rootClass }));
  const margins = await marginsOf();
  const found = await ask(frame, { type: "layout", layers: PROFILE.layers || null, standIn: PROFILE.standIn || null, components, margins }, 5000);
  return found && found.map(({ id, otherId, ...f }) => ({ ...f, el: frame.screen.byId.get(id) || null, ...(f.otherPath ? { other: frame.screen.byId.get(otherId) || null } : {}) }));
}
/** The layout faults of a file's screens, each in every theme given (by default every theme the system has; "default"
 *  without themes): [{ screen, theme, findings }] in the order given, findings as layoutIn gives them (null: no answer).
 *  A screen's frame on the canvas is used when it is there and current; else one is made for the question, out of sight, and
 *  removed after it. At most 4 at a time. The canvas and the selection are not touched. */
export async function layoutOfFile(screens, themes = PROFILE.themes ? PROFILE.themes.values : ["default"]) {
  const jobs = screens.flatMap((screen) => themes.map((theme) => ({ screen, theme })));
  const results = new Array(jobs.length);
  let holder = null, next = 0;
  const one = async ({ screen, theme }) => {
    const shown = [...live.values()].find((f) => f.screen === screen && f.theme === theme && frameCurrent(f) && f.iframe.isConnected);
    if (shown) return layoutIn(shown);
    if (!holder) {
      holder = document.createElement("div");
      holder.setAttribute("aria-hidden", "true"); holder.inert = true;
      holder.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:strict;width:0;height:0";
      document.body.append(holder);
    }
    const frame = createFrame(screen, theme);
    frame.iframe.style.cssText = `border:0;width:${DEVICE.width}px;height:${DEVICE.height}px`;
    const loaded = new Promise((resolve) => { frame.iframe.addEventListener("load", resolve, { once: true }); setTimeout(resolve, 8000); });
    holder.append(frame.iframe);
    await loaded;
    try { return await layoutIn(frame); } finally { destroyFrame(frame); }
  };
  const worker = async () => { while (next < jobs.length) { const i = next++; results[i] = { ...jobs[i], findings: await one(jobs[i]) }; } };
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, worker));
  holder?.remove();
  return results;
}

// The system's side margins for touches-side (Canvas's review of item 7 D, answer 3; C2 step 5): a frame can't read its linked
// sheets (another origin), so they are read here, from the system's own sheets as its shell links them (minus those a profile
// drops, as frames do), through the sheet cache, once per system. Each margin keeps the @media and @supports it is written under,
// and the frame tests them at its own size (V3, D2). {} when the system has none, or they can't be read.
const marginsMade = new WeakMap(); // profile → Promise<{ class: [[value, ...conditions]] }>
function marginsOf(profile = PROFILE) {
  if (!marginsMade.has(profile)) marginsMade.set(profile, (async () => {
    const shell = new DOMParser().parseFromString(profile.shell || "", "text/html");
    const urls = [...shell.querySelectorAll('link[rel="stylesheet"][href]')].map((l) => l.getAttribute("href"))
      .filter((u) => u.startsWith("/") && !(profile.dropLinks || []).some((part) => u.includes(part))).map((u) => new URL(u, location.origin).href);
    const texts = await Promise.all(urls.map(sheetText));
    try { return sideMarginsOf(texts.filter(Boolean).join("\n")); } catch { return {}; }
  })());
  return marginsMade.get(profile);
}

// ── The check's runs (C2 step 5; canvas-c2-step5-plan.md, -ux.md) ──
// A frame on the canvas is watched: each document of it that loads (opened, a theme or size made anew, a change, an undo, a
// model's build) is checked 300 ms after its last load, so a run of changes is checked once. One frame at a time, the next an
// animation frame later: in WebKit a frame shares the page's thread, and two checks at once held a page frame for 62 ms (36 alone,
// measured 2026-12-13). None while the canvas pans or zooms. The order is the caller's (rank: lowest first). An answer for a
// document no longer the frame's is dropped: its own load has made its check due. onAnswer(findings | null), null when it
// couldn't be measured (no answer in 5 s, or one that isn't plain findings).
const checks = new Map(); // frame → { onAnswer, timer, due }
let checkWith = { held: () => false, rank: () => 0 }, checking = false, checkHeld = 0;
/** How the runs are ordered and held back: { held() → true while none may start, rank(frame) → a number, lowest first }. */
export function layoutRunsWith(how) { checkWith = { ...checkWith, ...how }; }
// Whether a frame's latest document has been checked (C2 step 6, ux §3.1 "Checking"): the document each frame's last answer, or
// failure, was for (its token), and who waits for the next one. A frame taken off the canvas lets its waiters go: it won't be checked.
const checkedAs = new WeakMap(), settling = new Map(); // frame → token; frame → [resolve]
const settleCheck = (frame) => { const list = settling.get(frame); settling.delete(frame); for (const resolve of list || []) resolve(); };
/** Resolves once the frame's latest document has the check's answer or its failure: at once when it has it already. */
export function layoutSettled(frame) {
  if (!frame.drawing && checkedAs.get(frame) === frame.token) return Promise.resolve();
  return new Promise((resolve) => (settling.get(frame) || settling.set(frame, []).get(frame)).push(resolve));
}
/** Watch a canvas frame: its document, and each later one, is checked, and onAnswer told. */
export function watchLayout(frame, onAnswer) {
  checks.set(frame, { onAnswer, timer: 0, due: false });
  if (!frame.drawing) checkLater(frame);
}
function checkLater(frame) {
  const c = checks.get(frame);
  if (!c) return;
  clearTimeout(c.timer); c.due = false;
  c.timer = setTimeout(() => { c.timer = 0; c.due = true; nextCheck(); }, 300);
}
async function nextCheck() {
  if (checking) return;
  let pick = null;
  for (const [frame, c] of checks) if (c.due && frame.iframe.isConnected && (!pick || checkWith.rank(frame) < checkWith.rank(pick[0]))) pick = [frame, c];
  if (!pick) return;
  if (checkWith.held()) { if (!checkHeld) checkHeld = setTimeout(() => { checkHeld = 0; nextCheck(); }, 100); return; } // asked again once the canvas is still
  const [frame, c] = pick, token = frame.token;
  c.due = false; checking = true;
  let found = null;
  try { found = await layoutIn(frame); } catch { found = null; }
  checking = false;
  window.__layoutRuns = (window.__layoutRuns || 0) + 1; // counted so the checks can see it
  if (checks.get(frame) === c && frame.token === token && !frame.drawing) { checkedAs.set(frame, token); c.onAnswer(found); settleCheck(frame); }
  requestAnimationFrame(() => nextCheck());
}

addEventListener("message", (e) => {
  // A sandboxed frame's origin is opaque ("null"), so the sender is identified by its window
  // and its token. Everything in the message is validated as plain data before use.
  const frame = live.get(e.source), m = e.data;
  if (!frame || e.origin !== "null" || !m || m.bk !== frame.token) return;
  if (m.type === "go") { if (frame.onGo && typeof m.to === "string" && /^[a-z0-9][a-z0-9-]{0,80}$/.test(m.to)) frame.onGo(m.to); return; }
  if (m.type === "miss") { const b = cleanBoxes(m.boxes); if (frame.onMiss && b && finite(m.moved) && m.moved >= 0) frame.onMiss(b, m.moved); return; }
  if (m.type === "scrolled") { frame.onScrolled?.(); return; }
  if (m.type === "key") { if (m.key === "Escape" && Object.keys(m).length === 3) frame.onEscape?.(); return; } // { bk, type, key } and nothing else
  if (m.type === "text") { const t = frame.onText && m.n === frame.editN && cleanText(m); if (t) frame.onText(t); return; }
  // Keys that reached a frame with no text edited (see the probe's keep): the page places them (app.js, its hold).
  if (m.type === "keys") { const k = Object.keys(m).length === 3 && cleanKeys(m.keys); if (k) strayKeys?.(frame, k); return; }
  // The frame took the editing: any key that reached the page first has been passed on by now (input goes before this
  // message), so it may press what it got itself.
  if (m.type === "took") { if (Object.keys(m).length === 2) frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "flush" }, "*"); return; }
  const w = waiting.get(m.seq);
  if (!w || w.frame !== frame) return;
  waiting.delete(m.seq);
  if (m.type === "hit" && Array.isArray(m.chain) && m.chain.length < 500 && m.chain.every(digits)) w.resolve(m.chain);
  else if (m.type === "rects" && Array.isArray(m.rects) && m.rects.every((r) => r === null || (Array.isArray(r) && r.length === 4 && r.every(finite)))) w.resolve(m.rects);
  else if (m.type === "boxes" && cleanBoxes(m.boxes)) w.resolve(cleanBoxes(m.boxes));
  else if (m.type === "linkmap") w.resolve(cleanLinkMap(m.links));
  else if (m.type === "layout") w.resolve(cleanLayout(m.found));
  else if (m.type === "measure" && m.data && typeof m.data === "object") w.resolve(cleanMeasure(m.data));
  else if (m.type === "inspect" && m.data && typeof m.data === "object") w.resolve(cleanInspect(m.data));
  else if (m.type === "styles" && m.values && typeof m.values === "object") w.resolve(Object.fromEntries((w.props || []).map((p) => [p, typeof m.values[p] === "string" ? m.values[p].slice(0, 200) : ""]))); // only what was asked for, as short strings
  else if (m.type === "fonts" && Array.isArray(m.faces)) w.resolve(m.faces.slice(0, 64).filter((f) => Array.isArray(f) && f.length === 3 && f.every((s) => typeof s === "string" && s.length <= 120))
    .map(([family, weight, style]) => [family.trim().replace(/^(["'])(.*)\1$/, "$2"), weight.trim().slice(0, 20), style.trim().slice(0, 20)])); // [family, weight, style], short strings
  else if (m.type === "tokens") w.resolve(cleanTokens(m, w.props || []));
  else w.resolve(null);
});

// ── A text edited on the canvas (see the probe's "edit"). What the frame says of it is rebuilt as plain data: its box, its
//    content as words, line breaks ({ b: id }), comments ({ m }), the elements it had ({ e: id, c: content }) and those it
//    keeps as they are ({ k: id }), bounded; how the editing ended; a key of Baker's pressed in it.
const TEXT_KEYS = ["KeyS", "KeyE", "KeyK", "Backslash", "KeyL", "Digit0", "Equal", "Minus"];
let editSeq = 0; // each editing's number: what the frame says of an editing that has ended is not heard by the next one
function cleanNodes(list, depth, budget) {
  if (!Array.isArray(list) || depth > 32) return null;
  const out = [];
  for (const n of list) {
    if (++budget.n > 5000) return null;
    if (typeof n === "string") { if ((budget.chars += n.length) > 200000) return null; out.push(n); continue; }
    if (!n || typeof n !== "object") continue;
    if ("b" in n) out.push({ b: digits(n.b) ? n.b : "" });
    else if ("k" in n) { if (digits(n.k)) out.push({ k: n.k }); }
    else if ("e" in n) { const c = cleanNodes(n.c, depth + 1, budget); if (!c) return null; out.push(digits(n.e) ? { e: n.e, c } : { c }); }
    else if ("m" in n && typeof n.m === "string") out.push({ m: n.m.slice(0, 2000) });
  }
  return out;
}
function cleanText(m) {
  const rect = Array.isArray(m.rect) && m.rect.length === 4 && m.rect.every(finite) ? { x: m.rect[0], y: m.rect[1], width: m.rect[2], height: m.rect[3] } : null;
  const nodes = cleanNodes(m.nodes, 0, { n: 0, chars: 0 });
  const key = m.key && typeof m.key === "object" && TEXT_KEYS.includes(m.key.code) ? { code: m.key.code, shift: m.key.shift === true } : null;
  return { rect, nodes, done: ["esc", "key", "end"].includes(m.done) ? m.done : null, key };
}
/** Edit a text on the frame's live document: el, the source element; keep, the elements inside it kept as they are; at, where
 *  the caret goes ({ x, y }, frame px) or null for all its words selected. onText hears what the frame says of it. typed: what
 *  was typed before the editing could open (app.js holds it), asked for as the frame takes the editing, and typed there. */
export function editText(frame, el, keep, at, onText, typed = () => []) {
  const id = frame.screen.ids.get(el);
  if (!id || !frame.iframe.contentWindow) return false;
  frame.onText = onText;
  const n = (frame.editN = ++editSeq);
  const ids = keep.map((k) => frame.screen.ids.get(k)).filter(Boolean);
  whenDrawn(frame, () => {
    if (frame.onText !== onText) return; // ended, or another text edited, meanwhile
    frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "edit", n, id, keep: ids, at, typed: plainKeys(typed()) }, "*");
  });
  return true;
}
/** Keyboard focus into this frame only, while its text is edited (owner, 2026-12-05): given with the editing, once drawn. */
export const giveKeyboard = (frame) => frame.iframe.focus();
// Keys as app.js holds them, as plain data: { k, s, a }; { k: "cmd", c, s } for a ⌘ key the text gives a meaning to; { k: "text",
// t } for text that came with no key (a paste).
const plainKeys = (keys) => keys.map(({ k, c, s, a, t }) => (k === "cmd" ? { k, c, s } : k === "text" ? { k, t } : { k, s, a }));
// Keys a frame gives back (its probe's keep), rebuilt as plain data: one at a time, a key's name or a single character, a
// code of letters and digits (as the page's own keys have, for its canvas keys), ⇧ and ⌥ as booleans; else nothing.
const cleanKeys = (keys) => {
  const k = Array.isArray(keys) && keys.length === 1 && keys[0] && typeof keys[0] === "object" ? keys[0] : null;
  if (!k || typeof k.k !== "string" || k.k.length > 12) return null;
  if (k.k === "cmd") return typeof k.c === "string" && /^[A-Za-z0-9]{1,20}$/.test(k.c) ? [{ k: "cmd", c: k.c, s: k.s === true }] : null;
  return [{ k: k.k, c: typeof k.c === "string" && /^[A-Za-z0-9]{1,20}$/.test(k.c) ? k.c : "", s: k.s === true, a: k.a === true }];
};
let strayKeys = null;
/** Who places keys that reached a frame with no text edited: fn(frame, keys), keys as app.js holds them. */
export const onStrayKeys = (fn) => { strayKeys = fn; };
/** Keys that reached the page, not the frame, while its text is edited (the keyboard was still on its way to the frame):
 *  pressed there, in order (as app.js holds them). Sent at once, so they stay in order with "flush" and "finish". */
export const typeText = (frame, keys) => frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "type", keys: plainKeys(keys) }, "*");
/** Where a press in the text being edited puts the caret: how "caret", "extend", "word" or "all"; x, y in frame px. */
export const caretText = (frame, how, x, y) => frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "caret", how, x, y }, "*");
/** Ask the frame to end its editing once it has pressed every key it holds: it answers with its last word (done "end"). After
 *  the "edit" it follows (whenDrawn keeps the order). */
export function finishText(frame) {
  const n = frame.editN;
  whenDrawn(frame, () => frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "finish", n }, "*"));
}
/** The editing ends on the frame's document (it is drawn again from its source after an edit). */
export function stopText(frame) {
  frame.onText = null;
  frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "stop" }, "*");
}

/** Measurements come from inside the frame, so they are rebuilt field by field: known keys,
 *  bounded lists, short strings, whole numbers. Nothing else passes. */
function cleanMeasure(d) {
  const str = (v, n) => (typeof v === "string" ? v.slice(0, n) : "");
  const num = (v) => (finite(v) ? Math.round(v) : null);
  const id = (v) => (digits(v) ? v : "");
  const list = (v, n, f) => (Array.isArray(v) ? v.slice(0, n).map((o) => f(o && typeof o === "object" ? o : {})) : []);
  return {
    kitVersion: str(d.kitVersion, 20) || null,
    offLine: list(d.offLine, 15, (o) => ({ x: num(o.x), text: str(o.text, 40), id: id(o.id) })),
    overflowing: list(d.overflowing, 8, (o) => ({ el: str(o.el, 60), right: num(o.right), id: id(o.id) })),
    sideways: d.sideways === true,
    smallTargets: list(d.smallTargets, 12, (o) => ({ label: str(o.label, 40), w: num(o.w), h: num(o.h), id: id(o.id) })),
    protos: (Array.isArray(d.protos) ? d.protos : []).slice(0, 20).map((v) => str(v, 80)),
    inlineStyled: list(d.inlineStyled, 10, (o) => ({ cls: str(o.cls, 60), style: str(o.style, 60), id: id(o.id) })),
    brokenImages: (Array.isArray(d.brokenImages) ? d.brokenImages : []).slice(0, 10).map((v) => str(v, 120)),
    scrolls: d.scrolls === true,
  };
}

// A question is posted once the frame's document can hear it (whenDrawn), and its time to answer starts then: a timeout is a
// frame that did not answer, never one that was being drawn.
function ask(frame, message, timeout = 1000) {
  return new Promise((resolve) => {
    const id = ++seq, w = { frame, resolve, props: message.props, timer: 0, posts: 0 };
    w.post = () => {
      clearTimeout(w.timer);
      const mine = ++w.posts; // asked again (the frame drawn again meanwhile): only the latest one is sent
      whenDrawn(frame, () => {
        if (waiting.get(id) !== w || mine !== w.posts) return;
        w.timer = setTimeout(() => { if (waiting.delete(id)) resolve(null); }, timeout);
        // An opaque origin can't be named as a target; the message holds only ids and coordinates.
        frame.iframe.contentWindow?.postMessage({ bk: frame.token, seq: id, ...message }, "*");
      });
    };
    waiting.set(id, w);
    w.post();
  });
}

/** Source elements under a point of the frame (frame px), innermost first. */
export async function hitTest(frame, x, y) {
  const chain = await ask(frame, { type: "hit", x, y });
  return (chain || []).map((id) => frame.screen.byId.get(id)).filter(Boolean);
}

/** What a review is given about the screen as drawn, taken from the live frame. Null if it didn't answer. */
// Every screen can be measured; a profile only adds what its design system cares about (a text line, class names).
export const measure = (frame) => ask(frame, { type: "measure", cfg: { ...(PROFILE.measure || {}), standIn: PROFILE.standIn } }, 5000); // it walks the whole screen

/** Computed values of some CSS properties of a source element: { property: value }, or null if it isn't drawn. */
export async function stylesOf(frame, el, props) {
  const id = frame.screen.ids.get(el);
  return id ? ask(frame, { type: "styles", id, props }) : null;
}

/** What the Design panel shows of a layer (see the probe's "inspect"), or null. Rebuilt as plain data: known words, finite numbers, short colours. */
const SIZING = ["hug", "fill", "fixed"], PARENT = ["row", "column", "grid", "block", "none"], COLOR_PROPS = ["color", "background-color", "border-color", "fill", "stroke"];
function cleanInspect(d) {
  const num = (v) => (finite(v) ? v : 0), word = (v, list) => (list.includes(v) ? v : list.at(-1));
  const place = (v) => (/^(static|relative|absolute|fixed|sticky)$/.test(v) ? v : "static"), side = (v) => (["start", "end", "both"].includes(v) ? v : "start");
  return { x: num(d.x), y: num(d.y), w: num(d.w), h: num(d.h), bx: Math.max(0, num(d.bx)), by: Math.max(0, num(d.by)), pw: num(d.pw), ph: num(d.ph), parent: word(d.parent, PARENT), position: place(d.position), parentPosition: place(d.parentPosition), cH: side(d.cH), cV: side(d.cV),
    sizeW: word(d.sizeW, SIZING), sizeH: word(d.sizeH, SIZING),
    colors: (Array.isArray(d.colors) ? d.colors.slice(0, 400) : []).filter((c) => Array.isArray(c) && digits(c[0]) && COLOR_PROPS.includes(c[1]) && typeof c[2] === "string" && /^rgba?\([\d.,\s%/]+\)$|^color\([\w\s.%/-]+\)$|^#[0-9a-f]{3,8}$/i.test(c[2]) && c[2].length < 80) };
}
/** The font faces a frame's document has: [[family, weight, style], …] (weight "400" or a range "100 900"), at most 64;
 *  [] if it did not answer. Asked once per document: a frame drawn again is asked again. */
export function fontsOf(frame) {
  if (frame.faces?.token !== frame.token) frame.faces = { token: frame.token, list: ask(frame, { type: "fonts" }).then((f) => f || []) };
  return frame.faces.list;
}
/** A token's name as it may come from a frame: a custom property, short. A chain has at most 8. */
const TOKEN_NAME = /^--[A-Za-z0-9_-]{1,100}$/;
const chainOf = (v) => (Array.isArray(v) && v.length && v.length <= 8 && v.every((n) => typeof n === "string" && TOKEN_NAME.test(n)) ? v.slice() : null);
/** The frame's answer to "tokens", rebuilt: only the properties asked for, each { names, from } or null; the colours as
 *  [id, property, names]; the sheets it asks for as URLs. */
function cleanTokens(m, props) {
  const need = (Array.isArray(m.need) ? m.need : []).slice(0, 20).filter((u) => typeof u === "string" && u.length < 500);
  if (!m.values || typeof m.values !== "object") return { values: null, colors: [], need };
  const values = {};
  for (const p of props) {
    const r = m.values[p], names = r && typeof r === "object" ? chainOf(r.names) : null;
    values[p] = names ? { names, from: typeof r.from === "string" ? r.from.slice(0, 120) : null } : null;
  }
  const colors = (Array.isArray(m.colors) ? m.colors.slice(0, 400) : []).filter((c) => Array.isArray(c) && digits(c[0]) && COLOR_PROPS.includes(c[1]) && chainOf(c[2])).map((c) => [c[0], c[1], c[2].slice()]);
  return { values, colors, need: [] };
}
// The design system's sheets, as text, by URL: fetched by the shell (same origin), kept until another profile is used.
// Only Baker's own sheets of a design system are fetched, whatever a frame names: never another route of Baker's, whose
// answer would then be handed to the screen's document.
const sheetTexts = new Map(); // url → Promise<string | null>
const SHEET_PATH = /^\/profiles\/[A-Za-z0-9._-]+\/project\/[^?#]*\.css$/;
function sheetText(url) {
  let u = null;
  try { u = new URL(url); } catch {}
  if (!u || u.origin !== location.origin || !SHEET_PATH.test(u.pathname)) return Promise.resolve(null);
  if (!sheetTexts.has(u.href)) sheetTexts.set(u.href, fetch(u.href, { credentials: "same-origin", cache: "no-cache" })
    .then(async (r) => { const text = r.ok && /text\/css/.test(r.headers.get("content-type") || "") ? await r.text() : null; return text && text.length <= 4e6 ? text : null; }).catch(() => null));
  return sheetTexts.get(u.href);
}
async function sheetsFor(urls) {
  const out = {};
  for (const url of urls) out[url] = (await sheetText(url)) ?? ""; // one that is not to be had (a font's sheet) is taken as empty: the trial still guards
  return out;
}
/** Which of the design system's tokens a layer's properties use, as its CSS says (exact tokens, 2026-12-04):
 *  { values: { property: { names: ["--a", "--b"…], from: "selector" | null } | null }, colors: [[id, property, names]] },
 *  or null if the frame did not answer. A raw value is null. The sheets go with the first question of a frame document. */
export async function tokensOf(frame, el, props, colors = false) {
  const id = frame.screen.ids.get(el);
  if (!id) return null;
  const message = { type: "tokens", id, props, colors };
  if (frame.sheetsFor !== frame.token && frame.sheetUrls?.length) { message.sheets = await sheetsFor(frame.sheetUrls); frame.sheetsFor = frame.token; }
  let r = await ask(frame, message);
  if (r && !r.values && r.need.length && frame.sheetsFor !== frame.token + "|asked") {
    frame.sheetUrls = r.need; // the next document of this frame gets them with its first question
    const token = frame.token;
    r = await ask(frame, { ...message, sheets: await sheetsFor(r.need) });
    frame.sheetsFor = r?.values ? token : token + "|asked"; // asked once: a sheet that cannot be had leaves its values raw
  }
  return r && r.values ? r : null;
}
export async function inspectOf(frame, el) {
  const id = frame.screen.ids.get(el);
  return id ? ask(frame, { type: "inspect", id }) : null;
}

/** Draw some declarations on a frame's live document for a moment, without an edit: [[element, property, value]]. The
 *  next render of the frame (the edit that follows) replaces them. */
export function preview(frame, changes) {
  const list = changes.map(([el, prop, value]) => [frame.screen.ids.get(el), prop, value]).filter(([id]) => id);
  frame.iframe.contentWindow?.postMessage({ bk: frame.token, type: "preview", changes: list }, "*");
}

/** Rects (frame px) of several source elements at once; null where one isn't drawn. */
export async function rectsOf(frame, els) {
  const ids = els.map((el) => frame.screen.ids.get(el) || "0");
  const rects = (await ask(frame, { type: "rects", ids })) || [];
  return els.map((_, i) => (rects[i] ? { x: rects[i][0], y: rects[i][1], width: rects[i][2], height: rects[i][3] } : null));
}

/** Where a source element is drawn in the frame: { x, y, width, height } in frame px, or null. */
export async function rectOf(frame, el) {
  const id = frame.screen.ids.get(el);
  const rects = id && (await ask(frame, { type: "rects", ids: [id] }));
  const r = rects && rects[0];
  return r ? { x: r[0], y: r[1], width: r[2], height: r[3] } : null;
}

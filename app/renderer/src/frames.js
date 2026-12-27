// Documents and frames.
//
// The source of truth for a screen is its parsed file: an inert document no script ever runs in.
// A frame renders a *copy* of it in a sandboxed iframe (scripts allowed, no same-origin), so
// screen markup and the DS runtime can never reach the app shell. The copy carries a
// data-bk-id on every element and a small probe; the shell talks to the probe over a MessageChannel port (item BK)
// to hit-test a point and measure elements, and maps the ids back to source elements.

import { isText } from "./layers.js";
import { assetPaths } from "./picture-path.mjs";
import { ADDRESS, cleanDrawn } from "./drawn.js";
import { LAYOUT_KINDS, sideMarginsOf } from "./layout.js";
import { linkOf } from "./link-of.mjs"; // the one rule for a link, its text given to the probe below
import { locked } from "./frame-lock.mjs"; // the frame lock (D10)
import { drawnRuns, isShellScript, checkFailed, unchecked } from "./round-check.mjs"; // what a screen may not hold when it is drawn: the open's and the save's own rule (D8, D9)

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

/** The screen as a file: the live document as it is written now. Not stable by itself: parsing this text and writing it again
 *  can give other text (a namespace switch, a <style> whose text closes it), and the live document can hold what its text does
 *  not. Only the round check (round-check.mjs, roundCheck) says whether a text reads the same each time it is opened; every
 *  save goes through it (#39, save-gate.mjs). */
export const serialize = (screen) => `<!doctype html>\n${screen.doc.documentElement.outerHTML}`;

/** Runs inside the frame, with the probe: which custom property (var(--x)) the declaration in force on an element uses, for
 *  some properties, as a chain of names through aliases (--a: var(--b)); or nothing, when the value is raw (exact tokens,
 *  owner's decision B, 2026-12-04; the way is the backend's finding, side notes exact-tokens.md). The design system's sheets
 *  come from Baker's origin, which this opaque frame cannot read: the shell sends their texts, parsed here and never applied.
 *  The cascade is run by hand (specificity, !important, layers, order, shorthands, logical names, inheritance), and every answer is proved by
 *  a trial (the var() set for a moment gives the value in force), so a mistake shows a raw value, never a wrong name. */
function tokenResolver() {
  // ── The panel's names → the longhand the cascade is about (the panel reads the top side / corner, as the probe does).
  const LONG = { "border-color": "border-top-color", "border-width": "border-top-width", "border-radius": "border-top-left-radius", gap: "row-gap" };
  const INHERITED = new Set(["color", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "word-spacing", "text-align", "text-transform", "text-indent", "white-space", "fill", "stroke", "stroke-width", "visibility", "cursor", "list-style-type", "text-shadow"]);
  const TEXTS = new Set(["box-shadow", "text-shadow", "filter"]); // a shadow with a token in it is answered as it is written, so that a change keeps the token
  const SIDES = ["top", "right", "bottom", "left"], CORNERS = ["top-left", "top-right", "bottom-right", "bottom-left"];
  // longhand → [[shorthand, position or null (any component, checked by trial)]], nearest first.
  const SHORT = {};
  const add = (l, s, pos = null) => (SHORT[l] ||= []).push([s, pos]);
  SIDES.forEach((s, i) => {
    add(`padding-${s}`, "padding", i); add(`margin-${s}`, "margin", i); add(s, "inset", i);
    add(`border-${s}-color`, `border-${s}`); add(`border-${s}-color`, "border-color", i); add(`border-${s}-color`, "border");
    add(`border-${s}-width`, `border-${s}`); add(`border-${s}-width`, "border-width", i); add(`border-${s}-width`, "border");
  });
  // A side's logical names (padding-inline, margin-block-start, inset-inline, border-block-end-color): which one stands for it is the
  // element's own direction's and writing-mode's (logicalOf). [group, the side's place, what follows the side].
  const SIDE_OF = Object.fromEntries(SIDES.flatMap((s, i) => [[`padding-${s}`, ["padding", i, ""]], [`margin-${s}`, ["margin", i, ""]], [s, ["inset", i, ""]], [`border-${s}-color`, ["border", i, "-color"]], [`border-${s}-width`, ["border", i, "-width"]]]));
  CORNERS.forEach((c, i) => { SIDE_OF[`border-${c}-radius`] = ["corner", i, ""]; });
  for (const k of ["", "min-", "max-"]) { SIDE_OF[`${k}width`] = ["size", 0, k]; SIDE_OF[`${k}height`] = ["size", 1, k]; }
  /** What a logical name is of, in SIDE_OF's words ("padding", "border-color", "corner", "sizemin-"); "" for any other name. */
  const LOGICAL = /^(?:(padding|margin|inset|border)-(?:inline|block)-(?:start|end)(-color|-width)?|(border)-(?:start|end)-(?:start|end)-radius|(min-|max-)?(inline|block)-size)$/;
  const logicalKind = (p) => { const m = LOGICAL.exec(p); return !m ? "" : m[3] ? "corner" : m[5] ? `size${m[4] || ""}` : m[1] + (m[2] || ""); };
  // What the panel shows as a number and a shorthand may hide: where a rule has it and reads "", a token may be there (panel-tokens-rest-ux.md §7).
  const READ = /^((padding|margin)-)?(top|right|bottom|left)$|^border-(top|right|bottom|left)-width$|^(row|column)-gap$|^border-[a-z-]+-radius$/;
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
      if (ch === "(" || ch === "[" || ch === "{") depth++; // {: a custom property may hold a block
      if (ch === ")" || ch === "]" || ch === "}") depth--;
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
  let texts = {}, index = null, system = new Set(); // system: the design system's tokens by name, as the page says them
  const layerOrder = new Map();
  const layerAt = (name) => { if (!layerOrder.has(name)) layerOrder.set(name, layerOrder.size); return layerOrder.get(name); };
  function flatten(rules, out, ctx) {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const full = ctx.parent ? splitTop(r.selectorText, ",").map((s) => (s.includes("&") ? s.replaceAll("&", `:is(${ctx.parent})`) : `:is(${ctx.parent}) ${s}`)).join(", ") : r.selectorText;
        out.push({ sels: splitTop(full, ",").map((s) => ({ s, spec: spec(s) })), style: r.style, order: out.length, layer: undefined, media: ctx.media, at: ctx.at, unsure: !!ctx.uncertain });
        if (r.cssRules && r.cssRules.length) flatten(r.cssRules, out, { ...ctx, parent: full });
      } else if (typeof CSSNestedDeclarations !== "undefined" && r instanceof CSSNestedDeclarations) {
        out.push({ sels: splitTop(ctx.parent || ":scope", ",").map((s) => ({ s, spec: spec(s) })), style: r.style, order: out.length, layer: undefined, media: ctx.media, at: ctx.at, unsure: !!ctx.uncertain });
      } else if (r instanceof CSSMediaRule) flatten(r.cssRules, out, { ...ctx, media: [...ctx.media, r.media.mediaText], at: `${ctx.at}@media ${r.media.mediaText}` });
      else if (r instanceof CSSSupportsRule) { if (CSS.supports(r.conditionText)) flatten(r.cssRules, out, { ...ctx, at: `${ctx.at}@supports ${r.conditionText}` }); }
      else if (typeof CSSLayerBlockRule !== "undefined" && r instanceof CSSLayerBlockRule) {
        const name = (ctx.layerName ? ctx.layerName + "." : "") + (r.name || `#anon${layerOrder.size}`), start = out.length;
        flatten(r.cssRules, out, { ...ctx, layerName: name, at: `${ctx.at}@layer ${r.name || ""}` });
        const at = layerAt(name); // placed after its sub-layers: its own rules beat theirs
        for (let i = start; i < out.length; i++) if (out[i].layer === undefined) out[i].layer = at;
      } else if (typeof CSSLayerStatementRule !== "undefined" && r instanceof CSSLayerStatementRule) r.nameList.forEach((n) => layerAt((ctx.layerName ? ctx.layerName + "." : "") + n));
      else if (r instanceof CSSImportRule) {
        let list = null; try { list = r.styleSheet?.cssRules; } catch {}
        if (ctx.apart && (r.layerName ?? r.supportsText ?? null) !== null) list = null;
        if (list) try { flatten(list, out, { ...ctx, media: [...ctx.media, r.media.mediaText].filter(Boolean), at: `${ctx.at}@import ${r.media.mediaText}` }); } catch {}
        else ctx.apart?.blind.push({ node: ctx.apart.node, id: idOf(`${ctx.at}${r.cssText}`), fonts: FONTS.test(r.href) }); // it can't be read: what it gives isn't known
      }
      else if (typeof CSSContainerRule !== "undefined" && r instanceof CSSContainerRule) flatten(r.cssRules, out, { ...ctx, uncertain: true, at: `${ctx.at}@container ${r.conditionText || ""}` }); // not evaluated: the trial decides
      else if (ctx.apart) aside(r, ctx); // @scope, @starting-style, @font-face, @keyframes, @property: not about a layer's value in force
    }
  }
  // Kept beside the cascade for dress: the rules it doesn't weigh (a @scope's; within: what is in its scope), and what a declaration calls by its name.
  const NAMED = { CSSKeyframesRule: /^(-webkit-)?animation(-name)?$/, CSSFontFaceRule: /^font(-family)?$/, CSSCounterStyleRule: /^(list-style(-type)?|content)$/, CSSPositionTryRule: /^position-try/, CSSFontPaletteValuesRule: /^font-palette$/, CSSFunctionRule: /./ };
  function aside(r, ctx) {
    const kind = r.constructor.name, { node, rules, names } = ctx.apart;
    if (NAMED[kind]) {
      const font = kind === "CSSFontFaceRule", name = (font ? r.style.getPropertyValue("font-family") : r.name).trim().replace(/^["']|["']$/g, "").toLowerCase();
      if (name) names.push({ node, font, of: NAMED[kind], called: new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\w-])`), id: idOf(`${ctx.at}${r.cssText}`) });
    } else if (/^CSS(Scope|StartingStyle)Rule$/.test(kind)) {
      const from = rules.length, start = kind === "CSSScopeRule" && (r.start ? `:is(${ctx.parent ? r.start.replaceAll("&", `:is(${ctx.parent})`) : r.start})` : "*");
      flatten(r.cssRules, rules, { ...ctx, parent: start ? null : ctx.parent, at: `${ctx.at}@${kind} ${r.start || ""} ${r.end || ""}` });
      for (const e of rules.slice(from)) {
        e.aside = true;
        if (start) { e.within = `${start}, ${start} *`; for (const x of e.sels) x.s = x.s.replaceAll(":scope", start).replaceAll("&", start); }
      }
    }
  }
  // A rule as a short id: the same text under the same conditions, in this screen or another one.
  const idOf = (text) => {
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (const ch of text.replace(/\s+/g, " ")) { const c = ch.codePointAt(0); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}`;
  };
  // asWritten: a <style> of the screen's own (it has an id of the markup) is read from its text, so each of its rules has its declarations
  // as they were written (raw); node: that <style>, or a stylesheet link of the screen's own (dress). apart: what of them the cascade here
  // doesn't weigh, or can't read (blind).
  const FONTS = /^(https?:)?\/\/(fonts\.googleapis\.com|fonts\.bunny\.net|use\.typekit\.net)\//i; // web fonts' own sheets hold faces only: they give a layer no look by themselves
  const SYSTEMS = /^\/profiles\//; // where a design system's own sheets are, which a screen's head links too
  function build(asWritten = false) {
    const out = [], apart = { rules: [], names: [], blind: [] };
    const unread = [];
    if (asWritten) layerOrder.clear();
    for (const sheet of document.styleSheets) {
      if (sheet.disabled) continue;
      let rules = null, bodies = [];
      const owner = asWritten && sheet.ownerNode?.hasAttribute("data-bk-id") ? sheet.ownerNode : null, node = owner && (owner.localName === "style" || !SYSTEMS.test(new URL(sheet.href, document.baseURI).pathname)) ? owner : null;
      const m = sheet.media && sheet.media.mediaText, from = out.length, beside = apart.rules.length, ctx = { parent: null, layerName: "", media: m ? [m] : [], at: m ? `@media ${m}` : "", ...(node ? { apart: { ...apart, node } } : {}) };
      if (node?.localName === "style") try {
        flatten(Array.from(sheet.cssRules).filter((r) => r instanceof CSSImportRule), out, ctx); // a sheet made from a text has none
        const own = numbered(node.textContent), c = new CSSStyleSheet({ baseURL: document.baseURI }); c.replaceSync(own.text); rules = c.cssRules; bodies = own.bodies;
      } catch {}
      if (!rules) try { rules = sheet.cssRules; } catch {
        const text = texts[sheet.href];
        if (typeof text === "string" && (text || !node)) { const c = new CSSStyleSheet({ baseURL: sheet.href }); c.replaceSync(text); rules = c.cssRules; }
      }
      if (!rules) { if (node) apart.blind.push({ node, id: idOf(`link ${sheet.href}`), fonts: FONTS.test(sheet.href) }); else if (sheet.href) unread.push(sheet.href); continue; }
      flatten(rules, out, ctx);
      if (node) for (const e of [...out.slice(from), ...apart.rules.slice(beside)]) { e.node = node; e.raw = bodies[e.style.getPropertyValue(NUMBER).trim()] || null; }
    }
    for (const e of out) if (e.layer === undefined) e.layer = Infinity;
    return { rules: out, unread, apart };
  }

  // ── A stylesheet's text with a number in each of its rules, so what the browser reads of a rule is matched with its declarations as
  //    written: the browser writes them its own way (#fff as rgb(…), a shorthand with var() and one of its longhands as nothing).
  const NUMBER = "--bk-rule";
  function numbered(css) {
    const bodies = [], open = []; // open: each block around, its own declarations, or null for an at-rule's
    const parted = typeof CSSNestedDeclarations !== "undefined"; // what is declared after a rule nested in this one is then a rule of its own
    let text = "", cur = "", depth = 0, q = null;
    const body = () => { text += `${NUMBER}:${bodies.length};`; bodies.push([]); return bodies.at(-1); };
    const end = () => { if (open.at(-1) && cur.trim()) open.at(-1).push(cur.trim()); cur = ""; };
    for (let i = 0; i < css.length; i++) {
      const ch = css[i];
      if (!q && ch === "/" && css[i + 1] === "*") { const at = css.indexOf("*/", i + 2); i = at < 0 ? css.length : at + 1; continue; }
      if (ch === "\\") { const two = ch + (css[++i] ?? ""); cur += two; text += two; continue; }
      if (q) { if (ch === q) q = null; }
      else if (ch === '"' || ch === "'") q = ch;
      else if (ch === "(" || ch === "[") depth++;
      else if (ch === ")" || ch === "]") depth = Math.max(0, depth - 1);
      else if (!depth && ch === "{") {
        const head = cur.trim(), holds = head[0] !== "@" || /^@scope\b/i.test(head) || (open.some(Boolean) && /^@(media|supports|container|layer|starting-style)\b/i.test(head));
        cur = ""; text += "{"; open.push(holds ? body() : null);
        continue;
      } else if (!depth && (ch === ";" || ch === "}")) {
        if (ch === ";" && !open.length && /^\s*@import\b/i.test(cur)) { text = text.slice(0, text.length - cur.length); cur = ""; continue; } // read from the page's own (build)
        end(); text += ch;
        if (ch === "}") { open.pop(); if (parted && open.at(-1)) open[open.length - 1] = body(); }
        continue;
      }
      cur += ch; text += ch;
    }
    return { text, bodies };
  }

  // ── What the screen's own styles gave a layer (dress), for a paste into another file (Features 2b, 2026-12-26). The same cascade for
  //    every property a rule writes, by longhand, as the browser's own reading of a declaration has them.
  const longhands = new Map(), blank = document.createElement("i").style;
  function longsOf(prop, value) { // → { longhand: value }, "" where a shorthand holds var(); none for a declaration the browser drops
    const key = `${prop}:${value}`;
    if (!longhands.has(key)) {
      blank.cssText = ""; blank.setProperty(prop, value);
      longhands.set(key, Object.fromEntries(Array.from(blank).map((p) => [p, blank.getPropertyValue(p).trim()])));
    }
    return longhands.get(key);
  }
  const asDeclared = (list) => list.map((x) => { const at = x.indexOf(":"), name = x.slice(0, at).trim(), raw = x.slice(at + 1).trim(); return at > 0 && [name.startsWith("--") ? name : name.toLowerCase(), raw.replace(/\s*!\s*important$/i, ""), /!\s*important$/i.test(raw)]; }).filter(Boolean);
  let sheets = null; // { mine, others, by, apart }: the screen's own rules, the system's, by longhand what declares it, and what stands beside (build)
  function read() {
    if (sheets) return sheets;
    const bars = (r) => !r.node && r.sels[0]?.s === "*" && r.style.length === 1 && r.style[0] === "scrollbar-width"; // Baker's own, which hides scroll bars (frameMarkup): in a frame only, never what a screen has
    const got = build(true), all = got.rules.filter((r) => !bars(r)), by = new Map(), put = (p, d) => { if (p !== NUMBER) by.get(p)?.push(d) ?? by.set(p, [d]); };
    for (const r of [...all, ...got.apart.rules]) {
      r.says = r.node && r.raw ? asDeclared(r.raw) : Array.from(r.style).filter((p) => p !== NUMBER).map((p) => [p, r.style.getPropertyValue(p).trim(), r.style.getPropertyPriority(p) === "important"]);
      if (r.node) { r.id = idOf([r.at, r.sels.map(({ s }) => s).join(), ...r.says.map((d) => d.join(" "))].join("|")); r.blind = !r.raw && r.says.some(([, v]) => !v); } // blind: a shorthand with var(), not had as written
      if (!r.aside) r.says.forEach(([p, value, important], i) => { for (const [long, v] of r.node ? Object.entries(longsOf(p, value)) : [[p, value]]) put(long, { r, i, important, value: v, as: [p, value, important] }); });
    }
    return (sheets = { mine: all.filter((r) => r.node), others: all.filter((r) => !r.node), by, apart: got.apart });
  }
  /** What gives an element a longhand: { r, i, as, value } of a rule, { inline } its own style, or null. key: its place in the cascade. no: the declarations tried on
   *  it and found not to be in force, passed over; system: of the system's rules only; inline: its own style counts. */
  const declares = (d, long) => `${d.r.order}|${d.i}|${long}`;
  function winner(el, long, no = null, system = false, inline = true) {
    let win = null;
    for (const d of read().by.get(long) || []) {
      const s = (system && d.r.node) || no?.has(declares(d, long)) ? null : specOn(el, d.r);
      if (!s) continue;
      const key = [d.important ? 1 : 0, 0, d.important ? -d.r.layer : d.r.layer, ...s.spec, d.r.order, d.i];
      if (!win || cmpKey(key, win.key) > 0) win = { ...d, key, sel: s.sel };
    }
    if (inline && el.style && Array.from(el.style).includes(long)) { const important = el.style.getPropertyPriority(long) === "important", key = [important ? 1 : 0, 1, 0, 0, 0, 0, 0, 0]; if (!win || cmpKey(key, win.key) > 0) win = { inline: true, important, value: el.style.getPropertyValue(long).trim(), key }; }
    return win;
  }
  const ANY = ":not(bk-none)"; // what every element is: in the place of a state, so a rule for it can be asked of the element at rest
  const STATES = /:(?:hover|active|focus-visible|focus-within|focus|visited|target|checked|indeterminate|disabled|enabled|default|valid|invalid|in-range|out-of-range|required|optional|read-only|read-write|placeholder-shown|autofill|open|popover-open|modal|fullscreen)(?![\w-])/gi;
  const PARTS = /::?(before|after|first-line|first-letter)(?![\w-])|::(marker|placeholder|file-selector-button)(?![\w-])/gi;
  const bareOf = (s, themed) => (themed ? s.replace(themed, ANY) : s).replace(PARTS, ANY).replace(STATES, ANY); // for the element at rest
  const themedBy = (theme) => (theme ? new RegExp(`\\[\\s*${theme}\\s*(?:[~|^$*]?=[^\\]]*)?\\]`, "g") : null), fits = (el, s) => { try { return el.matches(s); } catch { return false; } };
  const ROUNDS = 12; // trials of a look at most
  const besides = (el, part) => !/^(none|normal|)$/.test(getComputedStyle(el, `::${part}`).content); // whether its ::before or ::after is drawn
  // A trial: a sheet of its own for a moment, over the screen's. No element is changed, so nothing that watches the page is told (C8), and there
  // is no transition on the way there or back. rules: its rules' texts; see(taken): what is read under it; taken: whether the browser took each.
  const STILL = "*, *::before, *::after { transition-duration: 0s !important; transition-delay: 0s !important; }", OVER = ":not(#bk-1#bk-1#bk-1#bk-1#bk-1)";
  const ruleOn = (el, says) => `[data-bk-id="${el.getAttribute("data-bk-id")}"]${OVER} { ${says} }`;
  function under(rules, see) {
    const was = [...document.adoptedStyleSheets], sheet = new CSSStyleSheet(), taken = rules.map((text) => { try { if (text) sheet.insertRule(text, sheet.cssRules.length); return true; } catch { return false; } });
    sheet.insertRule(STILL, 0);
    try { document.adoptedStyleSheets = [...was, sheet]; return see(taken); }
    finally { sheet.replaceSync(STILL); void document.documentElement.offsetWidth; document.adoptedStyleSheets = was; } // back first, and settled; then the transitions. was: a copy, as the page's own list is live and would hold the trial too
  }
  const RELATIVE = /[\d.](?:em|ex|ch|cap|ic|lh|%)(?![\w-])|\b(?:larger|smaller|bolder|lighter)\b/i; // a value that is another one elsewhere
  const setsOne = (w) => !!w && !/^(inherit|unset)$/i.test(w.value);
  const NAMES = /\.((?:\\.|[\w-]|[^\x00-\x7f])+)/g, VARS = /var\(\s*(--[\w-]+)/gi;
  const classesIn = (rules) => new Set(rules.flatMap((r) => r.sels.flatMap(({ s }) => [...s.matchAll(NAMES)].map((m) => m[1].replace(/\\(.)/g, "$1")))));

  // ── The cascade for one element and one property: the winning declared value, or null.
  const mq = new Map();
  const mediaOk = (list) => list.every((t) => { if (!mq.has(t)) mq.set(t, matchMedia(t).matches); return mq.get(t); });
  // Only the rules that declare the property (or one of its shorthands) are matched; a match is kept per element.
  const byProp = new Map(), hits = new WeakMap();
  function rulesFor(prop) {
    let list = byProp.get(prop);
    if (!list) { const names = [prop, ...(SHORT[prop] || []).map(([s]) => s)], flows = flowsOf(prop), has = hasIt(prop); list = index.rules.filter((r) => names.some((n) => r.style.getPropertyValue(n) !== "") || flows?.has(r) || has?.has(r)); byProp.set(prop, list); }
    return list;
  }
  /** What asking a rule for a property by its name doesn't tell, found in one pass a document. flows: the rules with a side's logical name, by
   *  what it is of ("padding", "border-color"), so that a rule is matched only for what it may set. has: the rules with a side, a corner or a
   *  gap, whatever they read for it. vars: every custom property a rule sets. */
  function looked() {
    if (index.flows) return index;
    index.flows = new Map(); index.has = new Map(); index.vars = new Set();
    const put = (map, key, r) => (map.get(key) || map.set(key, new Set()).get(key)).add(r);
    for (const r of index.rules) for (let i = 0; i < r.style.length; i++) {
      const p = r.style[i], kind = logicalKind(p);
      if (p.startsWith("--")) index.vars.add(p); else if (kind) put(index.flows, kind, r); else if (READ.test(p)) put(index.has, p, r);
    }
    // A style that lists nothing: by its text, and which of its declarations counts can't be told (flowIn).
    for (const r of index.rules) if (!r.style.length) for (const m of r.style.cssText.matchAll(/\b(padding|margin|inset|border)-(?:inline|block)/g)) for (const part of ["", "-color", "-width"]) put(index.flows, m[1] + part, r);
    return index;
  }
  const flowsOf = (prop) => { const s = SIDE_OF[prop]; return s && looked().flows.get(s[0] + s[2]); }, hasIt = (prop) => (READ.test(prop) ? looked().has.get(prop) : null);
  /** A rule has the property and reads "" for it: a shorthand with a var() gives it, and another part was set after it. A token may be there. */
  const blankIn = (r, prop) => (hasIt(prop)?.has(r) ? { value: "", unsure: true, important: r.style.getPropertyPriority(prop) === "important", via: prop } : null);
  function specOn(el, r) {
    let m = hits.get(el); if (!m) hits.set(el, (m = new Map()));
    if (m.has(r)) return m.get(r);
    let best = null, sel = null;
    if (mediaOk(r.media)) for (const s of r.sels) { let ok = false; try { ok = el.matches(s.s); } catch {} if (ok && (!best || cmp3(s.spec, best) > 0)) { best = s.spec; sel = s.s; } }
    m.set(r, best && { spec: best, sel });
    return m.get(r);
  }
  const valueIn = (style, prop, short = SHORT[prop]) => {
    const v = style.getPropertyValue(prop).trim();
    if (v) return { value: v, important: style.getPropertyPriority(prop) === "important", via: prop };
    for (const [s, pos] of short || []) { const sv = style.getPropertyValue(s).trim(); if (sv) return { value: sv, important: style.getPropertyPriority(s) === "important", via: s, pos }; }
    return null;
  };
  // A shorthand with var() followed by one of its longhands ("border: 1px solid var(--x); border-style: dashed", Stroke's
  // Dashed) is a value the style object no longer writes out: the shorthand and its other longhands read "". The attribute's
  // own text still says it: its last declaration of the property or of a shorthand of it (2026-12-05, the hex after Dashed).
  const uncommented = (text) => (text.includes("/*") ? text.replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|url\([^"')]*\)|\/\*[\s\S]*?(?:\*\/|$)/gi, (m) => (m.startsWith("/*") ? " " : m)) : text);
  const taken = (p, value) => value !== "" && CSS.supports(p, value); // what the browser refuses counts for nothing
  const written = (text) => splitTop(uncommented(String(text || "")), ";").map((x) => { const at = x.indexOf(":"); return at < 0 ? null : [x.slice(0, at).trim().toLowerCase(), x.slice(at + 1).trim()]; }).filter(Boolean);
  const valueInText = (text, prop) => {
    const names = [prop, ...(SHORT[prop] || []).map(([s]) => s)], list = written(text);
    for (let i = list.length - 1; i >= 0; i--) {
      const [p, raw] = list[i], k = names.indexOf(p);
      if (k < 0 || !raw) continue;
      const important = /!\s*important$/i.test(raw), value = raw.replace(/!\s*important$/i, "").trim();
      if (!taken(p, value)) continue;
      return k === 0 ? { value, important, via: prop } : { value, important, via: p, pos: SHORT[prop][k - 1][1] };
    }
    return null;
  };
  /** The logical name of a side, a corner or a size on an element, by its direction and writing-mode in force, with its shorthands as SHORT has them.
   *  text-orientation: upright changes nothing, for Chrome and WebKit draw it by the direction (the spec says left to right; both seen 2026-12-26). */
  function logicalOf(el, [group, at, part]) {
    const c = getComputedStyle(el), mode = c.writingMode || "", down = /^(vertical|sideways)/.test(mode), back = (c.direction === "rtl") !== (mode === "sideways-lr");
    const block = down ? (/-lr$/.test(mode) ? [3, 1] : [1, 3]) : [0, 2], inline = down ? (back ? [2, 0] : [0, 2]) : back ? [1, 3] : [3, 1];
    if (group === "size") return { name: `${part}${(at === 1) === down ? "inline" : "block"}-size`, short: [] };
    if (group === "corner") { const on = [[0, 3], [0, 1], [2, 1], [2, 3]][at], end = (axis) => (on.includes(axis[0]) ? "start" : "end"); return { name: `border-${end(block)}-${end(inline)}-radius`, short: [] }; } // on: the two sides it is between
    const axis = block.includes(at) ? "block" : "inline", n = (axis === "block" ? block : inline).indexOf(at), side = `${group}-${axis}-${n ? "end" : "start"}`;
    return { name: side + part, short: [...(part ? [[side, null], [`${group}-${axis}${part}`, n]] : []), [`${group}-${axis}`, part ? null : n]] };
  }
  /** Which declaration of a side counts in a rule that has logical names of its kind: an !important one, else the later of the physical and
   *  the logical. A style keeps its longhands in the order they count in, a shorthand's too. One it has but reads "" (a shorthand with a
   *  var(), one of its longhands set after it) can't be told, nor two with no order: unsure, and no token is named (V3). null where none is
   *  about this side: its physical name is all there is. */
  function flowIn(style, prop, l) {
    const at = (p) => { for (let i = style.length - 1; i >= 0; i--) if (style[i] === p) return i; return -1; };
    const one = (d, p) => { const i = at(p); return d ? { ...d, at: i, whole: d.via === p } : i < 0 ? null : { value: "", unsure: true, important: style.getPropertyPriority(p) === "important", via: p, at: i }; };
    const b = one(valueIn(style, l.name, l.short), l.name), a = b && one(valueIn(style, prop), prop);
    if (!a) return b;
    if (a.important !== b.important) return a.important ? a : b;
    if (a.at < 0 || b.at < 0) return { ...a, value: "", unsure: true };
    return a.at > b.at ? a : b;
  }
  /** The same in a style attribute's own text, whose order is as written. */
  function flowInText(text, prop, l) {
    const pos = new Map([[prop], ...(SHORT[prop] || []), [l.name], ...l.short]);
    let win = null;
    for (const [p, raw] of written(text)) {
      if (!pos.has(p)) continue;
      const important = /!\s*important$/i.test(raw), value = raw.replace(/!\s*important$/i, "").trim();
      if (taken(p, value) && (important || !win || !win.important)) win = { value, important, via: p, pos: pos.get(p), whole: p === prop || p === l.name };
    }
    return win;
  }
  let ownAt = null, ownStyle = null; // a layer's own style, read once an answer for all its sides: its text, and the logical names it has
  const ownOf = (el) => { if (el !== ownAt) { const flows = new Set(); for (let i = 0; i < el.style.length; i++) if (LOGICAL.test(el.style[i])) flows.add(el.style[i]); ownAt = el; ownStyle = { text: el.getAttribute("style"), flows }; } return ownStyle; };
  function declared(el, prop) {
    let win = null, key = null, flow = null;
    const side = SIDE_OF[prop], logical = () => (flow ||= logicalOf(el, side)), list = rulesFor(prop), flows = flowsOf(prop); // logical: asked only where a logical name may count
    const consider = (d, k) => { if (!d) return; if (!win || cmpKey(k, key) > 0) { win = d; key = k; } };
    for (const r of list) { const s = specOn(el, r); if (!s) continue; const d = (flows?.has(r) && flowIn(r.style, prop, logical())) || valueIn(r.style, prop) || blankIn(r, prop); if (d) consider({ ...d, sel: s.sel }, [d.important ? 1 : 0, 0, d.important ? -r.layer : r.layer, ...s.spec, r.order]); }
    const own = side && ownOf(el), d = own && own.flows.size && own.flows.has(logical().name) ? flowInText(own.text, prop, logical()) : valueIn(el.style, prop) || valueInText(side ? own.text : el.getAttribute("style"), prop);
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
    if (d.via === d.wanted || d.whole) return fallbackVars(d.value);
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
    return !!sub && CSS.supports(prop, sub) && gives(el, prop, `var(${name})`);
  }
  /** Whether a value, set here, gives what is in force. Put back as it was. */
  function gives(el, prop, value) {
    const now = getComputedStyle(el).getPropertyValue(prop);
    // Put back as written, the attribute's own text: a longhand of a shorthand that uses var() (background: var(--bg)) reads
    // "" and, put back by property, would be taken out, and the layer drawn without it until the frame is built again (2026-12-05).
    // Set before it is removed: Chrome, removing a style it has not written out yet, leaves style="" behind.
    const was = el.getAttribute("style");
    el.style.setProperty(prop, value, "important");
    const then = getComputedStyle(el).getPropertyValue(prop);
    el.setAttribute("style", was ?? ""); if (was === null) el.removeAttribute("style");
    return now === then;
  }
  const PX = /^-?[\d.]+(?:e[-+]?\d+)?px$/i, ASK = "--bk-lengths"; let askable = false;
  /** What some lengths ("1rem", "calc(1em * 2)") come to in px on an element, worked out by the browser at one go: a registered property takes
   *  them as a list, for a moment, and draws nothing. null where it can't (an older WebKit gives the text back): each is then tried. The one
   *  length more keeps the list longer than the property's own value, so that no transition of the screen's runs from one to the other. */
  function lengthsOn(el, values) {
    if (!askable) { askable = true; try { CSS.registerProperty({ name: ASK, syntax: "<length>#", inherits: false, initialValue: "0px" }); } catch {} }
    const was = el.getAttribute("style");
    el.style.setProperty(ASK, [...values, "0px"].join(", "), "important");
    const got = getComputedStyle(el).getPropertyValue(ASK).split(",").map((v) => v.trim());
    el.setAttribute("style", was ?? ""); if (was === null) el.removeAttribute("style");
    return got.length === values.length + 1 && got.every((v) => PX.test(v)) ? got.map((v) => parseFloat(v)) : null;
  }
  /** The custom properties with a value here, by that value: [{ v, names, px }], px null for what is no length by itself (50%, auto). */
  function valuesOn(el) {
    const c = getComputedStyle(el), names = new Set([...system, ...index.vars]), by = new Map();
    for (let e = el; e; e = e.parentElement) for (let i = 0; i < e.style.length; i++) if (e.style[i].startsWith("--")) names.add(e.style[i]);
    for (const n of names) { const v = c.getPropertyValue(n).trim(); if (!v) continue; if (!by.has(v)) by.set(v, { v, names: [], px: PX.test(v) ? parseFloat(v) : null }); by.get(v).names.push(n); }
    const list = [...by.values()], ask = list.filter((x) => x.px === null && CSS.supports("scroll-margin-left", x.v)), px = ask.length ? lengthsOn(el, ask.map((x) => x.v)) : null; // that property takes any length, and nothing else
    if (px) ask.forEach((x, i) => { x.px = px[i]; });
    return list;
  }
  let values = null; const given = new Map(); // one answer's (of): the values on its layer, and what was found for each value in force
  /** Where a declaration can't be told, whether a token of the system's gives the value in force: one of its names, or a property of the file's
   *  own that leads to one. With none there is no token for certain, and it is never answered that one may be there (panel-tokens-rest-ux.md §7).
   *  Lengths are compared; the rest is tried, and a border's width too, which is drawn in whole pixels. */
  function someGives(el, prop) {
    const now = getComputedStyle(el).getPropertyValue(prop).trim(), wide = /^border-.*-width$/.test(prop);
    const key = `${prop.replace(/^(padding|margin|border)-.*?(-width|-radius)?$/, "$1$2").replace(/^(row|column)-/, "")}|${now}`; // the four sides take a value alike, but a top in % isn't a left in %
    if (given.has(key)) return given.get(key);
    const fits = (x) => { if (x.px === null || !PX.test(now)) return x.px === null && gives(el, prop, x.v); const off = Math.abs(x.px - parseFloat(now)); return off < 0.01 || (wide && off < 1 && gives(el, prop, x.v)); };
    const found = (values ||= valuesOn(el)).some((x) => CSS.supports(prop, x.v) && fits(x) && x.names.some((n) => system.has(n) || chain(el, n).some((m) => system.has(m))));
    given.set(key, found);
    return found;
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
      if (d && d.unsure) return { raw: true, unsure: e, from: d.sel };
      if (!d || kw === "inherit" || ((kw === "unset" || kw === "revert" || kw === "revert-layer") && INHERITED.has(prop))) {
        if (INHERITED.has(prop) && e.parentElement) continue;
        return { raw: true, from: d ? kw : "initial" };
      }
      // currentColor (a declaration or an icon's fill="currentColor") is the colour of the element it is drawn on, which is what
      // gets resolved; that it is so is checked first: what does not paint as the text colour there is raw.
      if (kw === "currentcolor" && prop !== "color" && depth < 2) return getComputedStyle(el).getPropertyValue(prop) === getComputedStyle(el).getPropertyValue("color") ? resolve(el, "color", depth + 1) : { raw: true };
      // A shadow that is inherited is also tried on the layer itself: an em, or a token set again on the way, is another shadow there.
      for (const name of candidates({ ...d, wanted: prop })) if (holds(e, prop, name) && (e === el || !TEXTS.has(prop) || holds(el, prop, name))) return { names: chain(e, name), from: d.inline ? null : d.sel };
      if (TEXTS.has(prop) && /var\(/i.test(d.value) && d.value.length <= 400 && gives(e, prop, d.value) && (e === el || gives(el, prop, d.value))) return { names: [], from: d.inline ? null : d.sel, text: d.value };
      return { raw: true, value: d.value.slice(0, 120) };
    }
    return { raw: true };
  }

  return {
    /** The texts of the sheets the frame cannot read, by URL: parsed at the next question, never applied. */
    load(t) { texts = t || {}; index = sheets = null; byProp.clear(); },
    /** The names of the design system's tokens: its own words, told to the frame; nothing more comes out for them (D10). */
    names(list) { system = new Set(list); },
    /** The sheets it could not read and has no text for: what the shell is asked to send. */
    unread() { if (!index) index = build(); return index.unread; },
    /** { property: value | null } for one element: what it inherits, as the nearest element above it that declares it writes it
     *  (a token stays a token), or null when that is the body or the page itself, or nothing declares it (Create component, Q3). */
    inherited(el, props) {
      if (!index) index = build();
      ownAt = null;
      const out = {};
      for (const p of props) {
        out[p] = null;
        try {
          for (let e = el.parentElement; e; e = e.parentElement) {
            const d = declared(e, p), kw = d && d.value.toLowerCase();
            if (!d || d.unsure || kw === "inherit" || kw === "unset" || kw === "revert" || kw === "revert-layer") continue;
            if (e !== document.body && e !== document.documentElement) out[p] = d.value.slice(0, 200);
            break;
          }
        } catch {}
      }
      return out;
    },
    /** What the screen's own styles gave a layer and what is in it (els, by their places in its markup), as another file must be told it:
     *  { els: { place: { css, vars } }, inherits, classes, rules, lost, left }. css: [[property, value, important, id, longhands]], the
     *  declarations of the screen's own styles in force, as written, the one that wins last, each with its rule's id (idOf); longhands: those
     *  it won, only for a shorthand with var() that lost some and is written whole. Not those of a <style> inside the layer, which goes with
     *  it. inherits: the same for what the layer itself takes from those around it, of props, but not what the system gives; its id is ""
     *  where the same rule can give another value elsewhere. vars: [[name, value, whose]], each custom property they name with its value
     *  there; whose: 0 the system's, 1 the screen's. classes: those that only the screen's own styles have a rule for; rules: the ids of those
     *  rules. lost: [[ids, places, properties]], what can't be written on a layer, by the rules that give it: it stays where those are there too.
     *  left: some is lost that no rule tells. Each is tried on the live copy, all at once: one that isn't what is drawn is passed over for the
     *  next one (a @container that isn't in force). Null: it took over time (ms), as what is asked after it waits behind it, or can't be tried.
     *  The trial is a sheet of its own for a moment, over the screen's: no element is changed, so nothing that watches the page is told, and
     *  with no transition on the way there or back. It can't be tried on a copy: only what is in the page has values. */
    dress(root, els, props, theme, time) {
      if (!document.adoptedStyleSheets) return null;
      const { mine, others, apart } = read(), out = { els: {}, inherits: [], classes: [], rules: [], lost: [], left: false }, end = performance.now() + time, late = () => performance.now() > end;
      const live = els.filter(Boolean), placed = new Map(els.map((el, i) => [el, i])), still = document.implementation.createHTMLDocument("").importNode(root, true), alone = [still, ...still.querySelectorAll("*")], twins = new Map([root, ...root.querySelectorAll("*")].map((n, i) => [n, alone[i]]));
      const goes = (r, el, sel) => { if (!root.contains(r.node)) return false; if (!root.contains(el)) return true; try { return twins.get(el).matches(sel); } catch { return false; } }; // a rule that comes along in the layer, and still means this element there
      const outside = (x) => !root.contains(x.node), named = apart.names.filter(outside), gone = new Map();
      const stays = (ids, el = null, of = []) => { const k = ids.join(), g = gone.get(k) || { ids, places: new Set(), props: new Set() }; gone.set(k, g); if (el) g.places.add(placed.get(el)); for (const p of of) g.props.add(p); };
      const now = (el, longs) => { const c = getComputedStyle(el); return longs.map((p) => c.getPropertyValue(p)); };
      const called = (p, v, el, longs) => { const text = (/var\(/i.test(v) ? `${v} ${now(el, longs).join(" ")}` : v).toLowerCase(); return named.filter((n) => n.of.test(p) && n.called.test(text)); }; // the screen's own animation, font …
      const banned = new Map(), refused = []; // by element, what was tried and isn't in force
      // What is written on one element, the winner last. only: tried, not written: a rule whose condition can't be read here, of the system or going along.
      const wins = (el) => {
        const here = mine.filter((r) => specOn(el, r)), win = new Map(), said = [];
        for (const r of here) for (const [p, v] of r.says) for (const long of Object.keys(longsOf(p, v))) if (!win.has(long)) win.set(long, winner(el, long, banned.get(el)));
        for (const [long, w] of win) if (w?.r?.unsure && (!w.r.node || goes(w.r, el, w.sel))) { if (w.value) said.push({ key: w.key, r: w.r, i: w.i, d: [long, w.value, w.important], longs: [long], only: true }); else out.left = true; }
        for (const r of here) {
          if (goes(r, el, specOn(el, r).sel)) continue;
          if (r.blind) stays([r.id], el, r.says.map((d) => d[0]));
          r.says.forEach(([p, v, important], i) => {
            const longs = Object.entries(longsOf(p, v)), of = ([long]) => win.get(long)?.r === r && win.get(long).i === i, won = longs.filter(of), all = won.map(([long]) => long);
            if (!won.length) return;
            const names = called(p, v, el, all);
            if (names.some((n) => !n.font)) return void stays([r.id, ...names.map((n) => n.id)], el, [p]);
            for (const n of names) stays([n.id]);
            const add = (name, value, for_, whole = false) => said.push({ key: win.get(all[0]).key, r, i, d: [name, value, important, r.id, ...(whole ? [for_] : [])], longs: for_ });
            if (won.length === longs.length) add(p, v, all);
            else if (won.every(([, value]) => value)) for (const [long, value] of won) add(long, value, [long]);
            // A shorthand with var() can't be taken apart: whole, when what it lost is written after it.
            else if (longs.every((x) => { const w = win.get(x[0]); return of(x) || w?.inline || (w?.r?.node && !goes(w.r, el, w.sel)); })) add(p, v, all, true);
            else stays([r.id], el, [p]);
          });
        }
        return said.sort((a, b) => cmpKey(a.key, b.key));
      };
      // The trial: for each declaration, those of its longhands that change with it.
      const tried = (list) => {
        const seen = () => list.map(([el, said]) => said.map((s) => now(el, s.longs))), before = seen();
        return under(list.map(([el, said]) => (said.length ? ruleOn(el, said.map((s) => `${s.d[0]}: ${s.d[1]}${s.d[2] ? " !important" : ""};`).join(" ")) : "")), (taken) => {
          const after = seen();
          return list.map(([, said], i) => said.map((s, k) => s.longs.filter((p, x) => !taken[i] || (!/^transition/.test(p) && before[i][k][x] !== after[i][k][x]))));
        });
      };
      let work = [];
      for (const el of live) { if (late()) return null; const said = wins(el); if (said.length) work.push([el, said]); }
      for (let round = 1; work.length; round++) {
        if (late()) return null;
        const wrong = tried(work), bad = new Set(work.filter((_, i) => wrong[i].some((l) => l.length)).map(([el]) => el));
        if (!bad.size) break;
        work = work.map(([el, said], i) => {
          if (!bad.has(el)) return [el, said];
          if (round === ROUNDS) { out.left = true; return [el, said.filter((_, k) => !wrong[i][k].length)]; }
          for (let e = el.parentElement; e; e = e.parentElement) if (bad.has(e)) return [el, said]; // the one around it changes what this one takes from there
          if (!banned.has(el)) banned.set(el, new Set());
          said.forEach((s, k) => { for (const long of wrong[i][k]) { banned.get(el).add(declares(s, long)); if (!s.r.unsure) refused.push([el, long]); else if (!s.only) stays([s.r.id], el, [long]); } });
          return [el, wins(el)];
        });
        if (round === ROUNDS) break;
      }
      const given = new Map(work);
      if (refused.some(([el, long]) => !given.get(el).some((s) => s.longs.includes(long)))) out.left = true;
      // What the layer takes from those around it. A size in em, or a font: with var(), is its value there.
      for (const p of props) {
        if (setsOne(winner(root, p, banned.get(root)))) continue;
        for (let e = root.parentElement; e; e = e.parentElement) {
          const w = winner(e, p);
          if (!setsOne(w)) continue;
          if (!w.inline && (!w.r.node || goes(w.r, e, w.sel))) break; // the system's, or it comes along
          const d = w.inline ? valueInText(e.getAttribute("style"), p) : null, raw = w.inline ? (d?.via === p ? d.value : w.value) : w.as[0] === p ? w.as[1] : w.value;
          for (const n of raw ? called(p, raw, root, [p]) : []) stays([n.id]);
          const value = raw && !tried([[root, [{ d: [p, raw, false], longs: [p] }]]])[0][0].length ? raw : getComputedStyle(root).getPropertyValue(p).trim();
          if (value) out.inherits.push([p, value, false, w.inline || w.r.unsure || value !== raw || RELATIVE.test(raw) ? "" : w.r.id]);
          break;
        }
      }
      const rem = winner(document.documentElement, "font-size")?.r; // the screen's own size of a rem stays with it
      const whose = (el, name) => {
        for (let e = el; e; e = e.parentElement) {
          const w = winner(e, name, banned.get(e)), inside = root.contains(e);
          if (w) return w.inline ? (inside ? 2 : e === document.documentElement ? 0 : 1) : !w.r.node ? 0 : goes(w.r, e, w.sel) || inside ? 2 : 1;
        }
        return 0;
      };
      els.forEach((el, i) => {
        if (!el) return;
        const css = (given.get(el) || []).filter((s) => !s.only).map((s) => s.d), text = [...css.map((d) => d[1]), ...(el === root ? out.inherits.map((d) => d[1]) : []), ...[...el.attributes].map((a) => a.value), el.localName === "style" ? el.textContent : ""].join("\n"), vars = [];
        if (rem?.node && /[\d.]rem\b/.test(css.map((d) => d[1]).join(" "))) stays([rem.id]);
        for (const name of new Set([...text.matchAll(VARS)].map((m) => m[1]))) { const value = getComputedStyle(el).getPropertyValue(name).trim(), of = value ? whose(el, name) : 2; if (of < 2) vars.push([name, value, of]); } // 2: it is in the layer itself, or nowhere
        if (css.length || vars.length) out.els[i] = { css, vars };
      });
      const theirs = [...mine, ...apart.rules], own = theirs.filter(outside), known = classesIn([...others, ...theirs.filter((r) => !outside(r))]), only = classesIn(own);
      out.classes = [...new Set(live.flatMap((el) => [...el.classList]))].filter((c) => only.has(c) && !known.has(c));
      out.rules = [...new Set(own.filter((r) => { const has = classesIn([r]); return out.classes.some((c) => has.has(c)); }).map((r) => r.id))];
      // What a layer's own style can't hold: a state, a part drawn before or after it, another width or theme, a scope.
      const themed = themedBy(theme);
      const drawn = (el, part) => (/^(before|after)$/.test(part) ? besides(el, part) : part === "placeholder" ? el.hasAttribute("placeholder") : part === "marker" ? getComputedStyle(el).display === "list-item" : part === "file-selector-button" ? el.type === "file" : true);
      for (const r of own) {
        const on = !r.aside && mediaOk(r.media), sels = r.sels.map(({ s }) => ({ s, part: [...s.matchAll(PARTS)].map((m) => (m[1] || m[2]).toLowerCase())[0], bare: bareOf(s, themed) })).filter(({ s, bare }) => !on || bare !== s);
        if (!sels.length) continue;
        if (late()) return null;
        for (const el of live) if ((!r.within || fits(el, r.within)) && sels.some(({ s, part, bare }) => !(on && !part && fits(el, s)) && fits(el, bare) && (!part || drawn(el, part)))) stays([r.id], el, r.says.map((d) => d[0]));
      }
      for (const b of apart.blind.filter(outside)) stays([b.id]);
      out.lost = [...gone.values()].map((g) => [g.ids, [...g.places], [...g.props]]);
      return out;
    },
    /** What this screen has, where el is, of what layers from another file had: { names: { name: its value here }, layers }, for each layer asked
     *  (clip-files.js, askedOf) { off, els, inherits, lost }: off: its classes a rule here is for that isn't one of that file's; and by their
     *  places in what was asked, the declarations the same rule gives it here, in force, so nothing need be written, and what is lost elsewhere
     *  that this screen has by the same rules. Each is judged on a copy of this document out of the page, the layer in its place in it. No el:
     *  only what the system has, not this screen's own styles. */
    knows(el, names, layers, theme) {
      const { mine, others, apart, by } = read(), own = [...mine, ...apart.rules], themed = themedBy(theme), at = getComputedStyle(el || document.body), out = { names: {}, layers: [] };
      const system = (n, deep = 0) => { const w = [document.body, document.documentElement].map((e) => winner(e, n, null, true)).find(Boolean); return w && deep < 8 ? w.value.replace(/var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)/gi, (all, x) => system(x, deep + 1) || all) : ""; };
      for (const n of names) { const v = !el && (by.get(n) || []).some((d) => d.r.node) ? system(n) : at.getPropertyValue(n).trim(); if (v) out.names[n] = v; }
      const forClass = new Map(), byId = new Map(), ids = new Set([...apart.names, ...apart.blind].map((x) => x.id));
      for (const r of el ? [...others, ...own] : others) for (const c of classesIn([r])) forClass.get(c)?.push(r) ?? forClass.set(c, [r]);
      for (const r of own) byId.get(r.id)?.push(r) ?? byId.set(r.id, [r]);
      const doc = el && document.implementation.createHTMLDocument("");
      if (doc) doc.documentElement.replaceWith(doc.importNode(document.documentElement, true));
      const into = doc?.querySelector(`[data-bk-id="${el.getAttribute("data-bk-id")}"]`), box = doc?.createElement("template"), same = (w, id) => !!id && !!w?.r?.node && w.r.id === id;
      for (const l of layers) {
        const one = { off: l.classes.filter((c) => (forClass.get(c) || []).some((r) => !r.node || !l.rules.includes(r.id))), els: {}, inherits: [], lost: [] };
        out.layers.push(one);
        if (!into) continue;
        box.innerHTML = l.html;
        const twin = box.content.firstElementChild, all = twin ? [twin, ...twin.querySelectorAll("*")] : [];
        if (all.length !== l.count || !all.length || all.some((n) => n.localName === "style")) continue; // a <style> that comes along may beat a rule here
        into.append(twin);
        for (const n of all) for (const c of one.off) n.classList.remove(c);
        const over = new Set(l.lost.flatMap(([rules]) => rules.flatMap((id) => byId.get(id) || [])).filter((r) => r.unsure).flatMap((r) => r.says.flatMap(([p, v], i) => Object.keys(longsOf(p, v)).map((long) => declares({ r, i }, long))))); // a @container that wasn't in force there: here it is this screen's to say
        for (const [i, css] of Object.entries(l.els)) one.els[i] = css.flatMap(([p, v, , id, longs = Object.keys(longsOf(p, v))], k) => (longs.length && longs.every((x) => same(winner(all[i], x, over), id)) ? [k] : []));
        one.inherits = l.inherits.flatMap(([p, , , id], k) => {
          let w = winner(twin, p);
          if (!id || setsOne(w)) return [];
          for (let e = el; e && !setsOne(w); e = e.parentElement) w = winner(e, p);
          return same(w, id) ? [k] : [];
        });
        const near = (r, n) => (!r.within || fits(n, r.within)) && r.sels.some(({ s }) => fits(n, bareOf(s, themed)));
        one.lost = l.lost.flatMap(([rules, places], k) => (rules.every((id) => ids.has(id) || (byId.has(id) && places.every((i) => byId.get(id).some((r) => near(r, all[i]))))) ? [k] : []));
        twin.remove();
      }
      return out;
    },
    /** Whether this screen's own styles change how a layer just pasted here looks where nothing of its old screen decides it (§2.11): true, false,
     *  or null, not told. gave: the ids of the rules that gave it its look there, no news here; props: what is inherited, which counts only where
     *  there is text. Each other declaration of them in force is tried without them, on the layer alone, as dress tries: with the value it would
     *  have; then so is what reaches the layer from those around it, their own style too. At rest: no state, nothing that doesn't show. What isn't
     *  tried by then (time, ms) isn't told. */
    restyled(root, gave, props, time) {
      if (!document.adoptedStyleSheets) return null;
      const { mine, apart } = read(), end = performance.now() + time, news = (r) => !gave.includes(r.id) && !root.contains(r.node), others = mine.filter(news), beside = apart.rules.filter(news), no = new Set();
      for (const r of others) r.says.forEach(([p, v], i) => { for (const long of Object.keys(longsOf(p, v))) no.add(declares({ r, i }, long)); });
      const theirs = (w, p) => !!w?.r && no.has(declares(w, p)), now = (el, p) => getComputedStyle(el).getPropertyValue(p).trim(), on = (el, s) => fits(el, s.replace(PARTS, ANY));
      // Font smoothing is one: every reset sets it, and no designer means it as a look (coordinator, 2026-12-26).
      const UNSEEN = /^(--|cursor$|pointer-events$|(-webkit-)?user-select$|transition|-webkit-tap-highlight-color$|scroll-behavior$|will-change$|touch-action$|-webkit-font-smoothing$|-moz-osx-font-smoothing$)/, size = (el) => { const b = el.getBoundingClientRect(); return `${b.width} ${b.height}`; };
      const text = (el, p) => [el, ...el.querySelectorAll("*")].filter((n) => (p === "color" && n.localName === "svg") || /^(input|textarea|select)$/.test(n.localName) || (!/^(style|script)$/.test(n.localName) && [...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim())));
      // Where a property is read: nowhere on an element where it draws nothing, for want of another one (a border's colour with no width or no style).
      const off = (el, p) => /^(none|hidden|)$/.test(now(el, p)), lined = (el, of) => !off(el, `${of}-style`) && parseFloat(now(el, `${of}-width`)) > 0;
      const readOn = (el, p) => {
        const of = /^(border-(?:top|right|bottom|left|(?:block|inline)-(?:start|end))|outline|column-rule)-(?:width|style|color|offset)$/.exec(p)?.[1];
        if (of) return lined(el, of) ? [el] : [];
        if (/^list-style-/.test(p)) return [el, ...el.querySelectorAll("li, summary")].filter((n) => now(n, "display") === "list-item" && (!off(n, "list-style-type") || !off(n, "list-style-image")));
        if (/^text-(decoration-(color|style|thickness|skip-ink)|underline-(offset|position))$/.test(p)) return [el, ...el.querySelectorAll("*")].filter((n) => !off(n, "text-decoration-line"));
        const by = /^border-image-(?!source)/.test(p) ? "border-image-source" : /^background-(position|size|repeat|attachment|origin)/.test(p) ? "background-image" : "";
        return by && off(el, by) ? [] : [el];
      };
      // Whether one of [element, property, value] shows with that value otherwise than it does. as: what the element itself is held to instead.
      const differ = (list) => {
        const see = () => list.map(([el, p, , as]) => (as !== undefined ? now(el, p) : p === "box-sizing" ? size(el) : (props.includes(p) ? text(el, p) : readOn(el, p)).map((n) => now(n, p)).join("|"))), late = performance.now() > end, before = late ? null : see();
        if (late && list.length) unsure = true;
        return !late && !!list.length && under(list.map(([el, p, v]) => ruleOn(el, `${p}: ${v} !important;`)), () => see().some((v, i) => v !== (list[i][3] ?? before[i])));
      };
      const attr = (el, p) => { const v = el.getAttribute(p) || ""; return /^(width|height)$/.test(p) && /^\d+$/.test(v) ? `${v}px` : el instanceof SVGElement ? v : ""; }; // <img width="20">: any rule beats it
      const list = [];
      let unsure = apart.blind.some((b) => news(b) && !b.fonts);
      for (const el of [root, ...root.querySelectorAll("[data-bk-id]")]) {
        if (performance.now() > end) return null;
        const here = others.filter((r) => specOn(el, r));
        if (here.some((r) => r.blind) || beside.some((r) => mediaOk(r.media) && (!r.within || fits(el, r.within)) && r.sels.some(({ s }) => on(el, s)))) unsure = true;
        for (const part of ["before", "after"]) if (besides(el, part) && others.some((r) => mediaOk(r.media) && r.says.some(([p]) => p === "content") && r.sels.some(({ s }) => new RegExp(`::?${part}(?![\\w-])`).test(s) && on(el, s)))) return true;
        for (const p of new Set(here.flatMap((r) => r.says.flatMap(([p, v]) => Object.keys(longsOf(p, v)))))) {
          const w = !UNSEEN.test(p) && winner(el, p);
          if (!w || !theirs(w, p)) continue;
          const s = winner(el, p, no), v = s ? s.value : attr(el, p) || "revert"; // revert: as the browser has it
          if (/^animation/.test(p)) { if (p === "animation-name" && now(el, p) !== "none" && v !== w.value) return true; continue; } // never tried: it would start again
          if (!v || s?.r?.unsure || (w.important && w.r.layer !== Infinity)) unsure = true; else list.push([el, p, v]); // an !important one of a @layer beats the trial
        }
      }
      if (differ(list)) return true;
      // What those around it would hand down without this screen's own styles and theirs: null, it can't be told.
      const without = (p) => {
        for (let e = root.parentElement; e; e = e.parentElement) {
          const w = winner(e, p, no, false, false);
          if (setsOne(w)) return w.r.unsure || !w.value || RELATIVE.test(w.value) ? null : w.value;
          if (p !== "line-height" && e.parentElement && !setsOne(winner(e, p)) && now(e, p) !== now(e.parentElement, p)) return now(e, p); // the browser's own, a heading's
        }
        return "initial";
      };
      const down = [];
      for (const p of props) {
        let w = null;
        for (let e = root.parentElement; e && !setsOne(w); e = e.parentElement) w = winner(e, p);
        if (setsOne(winner(root, p, no)) || !setsOne(w) || !(w.inline || theirs(w, p)) || !text(root, p).length) continue;
        const v = without(p), up = now(root.parentElement, p);
        if (v === null) unsure = true;
        else if (!differ([[root, p, "inherit", now(root, p)]])) down.push([root, p, v]);
        else if (p === "font-size") down.push([root, p, v, up]); // a heading's is a share of what is around it
      }
      return differ(down) || (unsure ? null : false);
    },
    /** { property: value | null } for one element: what its winning declaration writes, as written (a token stays a token, a %
     *  stays %), or null when nothing in its sheets or its own style declares it (an auto width is then not written). A longhand
     *  a shorthand writes gives its part (margin: 0 auto → margin-left auto); one it can’t be told apart in (flex-basis in flex,
     *  a corner of an elliptical radius) is null, and the shorthand is asked for itself. */
    written(el, props) {
      if (!index) index = build();
      const out = {};
      for (const p of props) {
        out[p] = null;
        try {
          const d = declared(el, p);
          if (!d) continue;
          if (d.via === p) { out[p] = d.value.slice(0, 200); continue; }
          if (typeof d.pos !== "number" || d.value.includes("/")) continue;
          const parts = splitTop(d.value, " ").map((x) => x.trim()).filter(Boolean), n = parts.length;
          const at = n === 1 ? 0 : n === 2 ? d.pos % 2 : n === 3 ? (d.pos === 3 ? 1 : d.pos) : d.pos;
          if (n <= 4 && parts[at]) out[p] = parts[at].slice(0, 200);
        } catch {}
      }
      return out;
    },
    /** { property: { names, from } | null } for one element: the chain of custom properties the winning declaration uses. A shadow
     *  that isn't one token but has one in it: no names, and its text as written (TEXTS). A value whose declaration can't be
     *  told (flowIn, blankIn): no names and no text, a token may be there. */
    of(el, props, may = true) {
      if (!index) index = build();
      ownAt = null; values = null; given.clear();
      const out = {};
      for (const p of props) { out[p] = null; try { const l = LONG[p] || p, r = resolve(el, l); if (r.names) out[p] = r; else if (r.unsure && may && READ.test(l) && someGives(r.unsure, l)) out[p] = { names: [], from: r.from }; } catch {} }
      return out;
    },
  };
}

export { linkOf }; // what a linked layer names: link-of.mjs, the one rule, shared with the server (a page's copy, 2026-12-24)

/** Runs inside a frame, before any script of the screen's (frameblock-formleft-design.md, R1; Canvas's clearance 1 and 5). The
 *  frame's sandbox has no allow-forms, so a screen's own form.submit() or requestSubmit() is refused with no event at all, in
 *  the frame or the page (step 0, Chrome and WebKit). Both are wrapped: the browser's own method runs as before, and once it has
 *  returned without throwing, say("form"). A form not in the page submits nothing and is not said. A press on a submit button
 *  goes through neither and is not said: Play's missed-tap hint answers it (R1). Everything used is held when this runs, so a
 *  later script that replaces Reflect.apply, Object.defineProperty or the methods themselves can neither take the saying away
 *  nor reach the browser's method without it. Self-contained, as its text is put in the frame; no token is in it, say is the
 *  caller's. */
export function guard(say) {
  const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty;
  const form = HTMLFormElement.prototype, connected = describe(Node.prototype, "isConnected").get;
  for (const name of ["submit", "requestSubmit"]) {
    const was = describe(form, name);
    if (!was || typeof was.value !== "function") continue;
    const original = was.value;
    const wrapped = { [name]() { const out = apply(original, this, arguments); if (apply(connected, this, [])) { try { say("form"); } catch {} } return out; } }[name];
    define(form, name, { value: wrapped, writable: was.writable, enumerable: was.enumerable, configurable: was.configurable });
  }
}

/** Runs inside a frame, before any script of the screen's. A frame's document is about:srcdoc, but its links resolve against Baker's <base>, so a hash router's
 *  pushState(state, "", "#/a") names http://…/#/a, which differs from the document in more than its fragment: the browser refuses
 *  it (SecurityError). Each of pushState and replaceState runs as the browser has it first; only when it throws SecurityError,
 *  and the address it was given differs from the base or the document only in its fragment, is it run again with
 *  about:srcdoc and that fragment: a real entry, a real location.hash, a real popstate on Back. Anything else (a path, a query)
 *  is thrown as it was, so the screen's own fallback runs as in a browser that refuses. Nothing is fetched (D10) and nothing is
 *  written (C8). Self-contained, as its text is put in the frame; everything used is held when it runs. */
export function fragmentHistory() {
  const apply = Reflect.apply, describe = Object.getOwnPropertyDescriptor, define = Object.defineProperty, Url = URL;
  const proto = History.prototype, baseOf = describe(Node.prototype, "baseURI").get, hrefOf = describe(Location.prototype, "href")?.get;
  const bare = (href) => { const i = href.indexOf("#"); return i < 0 ? href : href.slice(0, i); };
  for (const name of ["pushState", "replaceState"]) {
    const was = describe(proto, name);
    if (!was || typeof was.value !== "function") continue;
    const original = was.value;
    const wrapped = { [name](state, title) {
      const url = arguments[2];
      try { return apply(original, this, arguments); } catch (err) {
        if (!err || err.name !== "SecurityError" || arguments.length < 3 || url === null || url === undefined) throw err;
        let to;
        try { to = new Url(String(url), apply(baseOf, document, [])).href; } catch { throw err; }
        const at = to.indexOf("#"), here = hrefOf ? apply(hrefOf, location, []) : String(location.href);
        if (at < 0 || (bare(to) !== bare(apply(baseOf, document, [])) && bare(to) !== bare(here))) throw err;
        return apply(original, this, [state, title, "about:srcdoc" + to.slice(at)]);
      }
    } }[name];
    define(proto, name, { value: wrapped, writable: was.writable, enumerable: was.enumerable, configurable: was.configurable });
  }
}

/** Runs inside the frame, first in its head, before any script of the screen's (item BK, the bridge key; owner, 2026-12-17).
 *  The token lives only in this closure: the script element removes itself last, so no screen script can read it. Its capture
 *  listener on the window, the first there, stops every message from the parent that carries a key (bk), so the screen never
 *  sees one; the one it takes is the MessageChannel port the parent sends in answer to "ready", and all the bridge's traffic
 *  goes over that port from then on (sent before it, it waits). "ready" goes by the window, once, as the port can't exist yet.
 *  guardOf: guard above (a screen's form submit is said); historyOf: fragmentHistory above. layoutKit: the layout probe's code
 *  (LAYOUT_KIT), or null. goOf: linkOf above. */
/** Runs inside a frame, a screen's or a preview's: a second after it has loaded, the pages embedded in it (a frame that carries its
 *  own page's text) that show nothing are said, once: say(at), at the id of the markup's element that holds it (data-bk-id), or "" when
 *  there are several or it is in none. Only one that is seen (its box, its visibility) and goes to no address, so a frame a script
 *  keeps for itself says nothing (ux, 2026-12-23). It reads and writes nothing (C8). Self-contained, as its text is put in the frame. */
export function blankFrames(say) {
  const soon = setTimeout;
  const waits = (el) => !el.getAttribute("srcdoc") && /^(?:about:blank)?$/i.test((el.getAttribute("src") || "").trim())
    && [...el.attributes].some((a) => a.value.trim() && a.name.includes("&#") && a.name.replace(/&#(\d+);/g, (all, n) => String.fromCharCode(n)).toLowerCase() === "srcdoc");
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : getComputedStyle(el).visibility === "visible"); };
  const look = (root, out) => { for (const el of root.querySelectorAll("*")) { if (el.localName === "iframe" && waits(el) && seen(el)) out.push(el); if (el.shadowRoot) look(el.shadowRoot, out); } return out; };
  const holder = (el) => { for (let n = el; n; n = n.parentNode || n.host) if (n.nodeType === 1 && n.hasAttribute("data-bk-id")) return n.getAttribute("data-bk-id"); return ""; };
  addEventListener("load", () => soon(() => { try { const found = look(document, []); if (found.length) say(found.length === 1 ? holder(found[0]) : ""); } catch {} }, 1000), { once: true });
}

function probe(token, parentOrigin, tokens, layoutKit, goOf, guardOf, historyOf, blankOf) {
  const self = document.currentScript;
  const define = Object.defineProperty, prevent = Event.prototype.preventDefault, soon = setTimeout, apply = Reflect.apply;
  let port = null, receive = null;
  const outbox = [];
  const send = (m) => { const out = Object.assign({ bk: token }, m); if (port) port.postMessage(out); else if (outbox.length < 500) outbox.push(out); };
  addEventListener("message", (e) => {
    const m = e.data;
    if (e.source !== parent || !m || typeof m !== "object" || !("bk" in m)) return;
    e.stopImmediatePropagation();
    if (port || e.origin !== parentOrigin || m.bk !== token || m.type !== "port" || !e.ports || e.ports.length !== 1) return;
    port = e.ports[0];
    port.onmessage = (ev) => { if (receive) receive(ev.data); };
    for (const out of outbox.splice(0)) port.postMessage(out);
  }, true);
  parent.postMessage({ bk: token, type: "ready" }, parentOrigin);
  try { guardOf((type) => send({ type })); } catch {}
  try { historyOf(); } catch {}
  try { blankOf((at) => send({ type: "blank", at })); } catch {}
  // The markup's own text, wherever the system's script moves it later (ux ruling, canvas-drawn-part-press-ruling.md, amended
  // 2026-12-20): each text put into a markup element, by the parser or by typing, seen from here on (this script runs before the
  // body is parsed). A text being edited writes back its own words, also from inside a drawn wrapper; only what is in no markup
  // (a marquee's cloned copy, a badge the script made) is left out of it (madeParts).
  const markupText = new WeakSet();
  const seeText = (recs) => { for (const r of recs) if (r.target.nodeType === 1 && r.target.hasAttribute("data-bk-id")) for (const n of r.addedNodes) if (n.nodeType === 3) markupText.add(n); };
  const textWatch = new MutationObserver(seeText);
  textWatch.observe(document, { childList: true, subtree: true });
  let layoutMade = null;
  // A part the design system's script drew (C15; drawn.js) is found by its address: its holder's id, then its place, child by
  // child. A step that reaches an element of the markup is no such part any more: none is found.
  const find = (id) => {
    const s = String(id);
    if (!/^\d{1,9}(?:\.\d{1,4}){1,16}$/.test(s)) return document.querySelector('[data-bk-id="' + s.replace(/\D/g, "") + '"]');
    const [h, ...path] = s.split(".");
    let el = document.querySelector('[data-bk-id="' + h + '"]');
    for (const i of path) { el = el && el.children[+i]; if (el && el.getAttribute("data-bk-id")) return null; }
    return el || null;
  };
  /** An element's markup id, or, for one the script drew, its address; "" for one with no holder. Read only. */
  const addr = (el) => {
    const path = [];
    let n = el;
    while (n && n.parentElement && !n.getAttribute("data-bk-id")) { path.unshift(Array.prototype.indexOf.call(n.parentElement.children, n)); n = n.parentElement; }
    const id = (n && n.getAttribute && n.getAttribute("data-bk-id")) || "";
    return id && path.length ? id + "." + path.join(".") : id;
  };
  // A link never leaves the screen: in a sandboxed copy it would open a blank page. Playing (focus mode), a tap on a linked
  // layer (data-go, or a link to a screen's file) asks the shell to go there; the shell decides what it names.
  let playing = false;
  const linkedAt = (target) => { const el = target && target.closest && target.closest("[data-go], a[href]"); return el && goOf(el) ? el : null; };
  let clicked = null, ownPrevent = false;
  // A press on a link to a place in the screen (its href starts with #) stays in the screen, as in the screen's own page (the
  // BK pass, part A of canvas-router-d2-design.md): resolved against Baker's <base> it would name another document, which the
  // page refuses. Its own navigation is cancelled at once, but the screen's handlers see the event as untouched (its
  // defaultPrevented, returnValue and preventDefault answer for them alone), so a router that checks defaultPrevented still
  // handles it. One task later, unless a handler cancelled it, a plain press (the main button, no key held, no other target, no
  // download) becomes a same-page hash change: the browser scrolls, sets :target, adds the entry and fires hashchange itself.
  const hashAt = (target) => { const a = target && target.closest && target.closest("a[href]"); return a && /^#/.test(a.getAttribute("href") || "") ? a : null; };
  const toPlace = (e, a) => {
    let mine = false;
    apply(prevent, e, []);
    define(e, "defaultPrevented", { get: () => mine, configurable: true });
    define(e, "returnValue", { get: () => !mine, set: (v) => { if (v === false && e.cancelable) mine = true; }, configurable: true });
    define(e, "preventDefault", { value: () => { if (e.cancelable) mine = true; }, configurable: true, writable: true });
    const href = a.getAttribute("href"), target = (a.getAttribute("target") || "").trim().toLowerCase();
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (target && target !== "_self") || a.hasAttribute("download")) return;
    soon(() => {
      if (mine) return;
      const now = location.href, i = now.indexOf("#");
      if ((i < 0 ? now : now.slice(0, i)) + href !== now) { location.hash = href; return; }
      // The place it is at already: the browser scrolls to it again, with no new entry and no hashchange.
      const name = href.slice(1);
      let el = null;
      try { el = document.getElementById(name) || document.getElementById(decodeURIComponent(name)); } catch {}
      if (!el) el = [...document.getElementsByName(name)].find((n) => n.localName === "a") || null;
      if (el) el.scrollIntoView(); else if (!name || name.toLowerCase() === "top") scrollTo(0, 0);
    }, 0);
  };
  addEventListener("click", (e) => {
    clicked = e; ownPrevent = false;
    const a = e.target.closest && e.target.closest("a[href]");
    if (a && !/^#/.test(a.getAttribute("href") || "")) { e.preventDefault(); ownPrevent = true; }
    else if (a) toPlace(e, a);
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
  // input.value, and no event says so (2026-12-07). The keyboard the browser moves by itself (to the control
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
  // The probe now runs first in the head (item BK), before the screen's head scripts. Its listeners that must come last on the
  // window (these, and Play's ⌫ below) are added once the document is parsed, so a listener the screen's own scripts add as they
  // run still comes before them, as when the probe sat at the end of the head.
  const lastOnWindow = (fn) => document.addEventListener("DOMContentLoaded", fn, { once: true });
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "focusin", "focusout"]) {
    addEventListener(type, () => { if (tapping) { if (!handling.length) watch.takeRecords(); handling.push({ form: formNow(), focus: document.activeElement }); } }, true);
    lastOnWindow(() => addEventListener(type, () => { if (tapping && handling.length) settle(handling.pop()); }, false));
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
  // A tap given late (focus, the ruling, 2026-12-21; F6): one the page held while this document took no pointer
  // ("tap"), or one this document took before it was played (below). On a linked layer it goes there, as a tap does; anywhere
  // else it is answered as a missed tap (the hint). The screen's own handlers are sent no event of Baker's making (D2): only
  // Baker's part of the tap is played. "ready" is said from the head, before the screen is parsed: the tap is weighed once the
  // screen has loaded, or 1 s after it was parsed, whichever is first, so it meets the layers the designer saw drawn.
  const tapAt = (x, y) => {
    let done = false;
    const tap = () => {
      if (done) return;
      done = true;
      const linked = linkedAt(document.elementFromPoint(x, y));
      if (linked) send({ type: "go", to: goOf(linked) });
      else send({ type: "miss", moved: 0, boxes: linkBoxes() });
    };
    if (document.readyState === "complete") return void tap();
    addEventListener("load", tap, { once: true });
    const cap = () => soon(tap, 1000); // a sub-resource that hangs: weighed on the parsed screen, 1 s after it was parsed
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", cap, { once: true }); else cap();
  };
  // A tap this document took before "play" came (the page let the pointer through at "ready"; "play" follows over the port, a
  // moment later): a real press and release, 5 px or less apart, of any length (as a playing frame's tap), kept (the latest only)
  // and given when "play" comes, however late. Not one on a field or on a link to a place in the screen: the screen answered it.
  // A canvas frame is never played, so it never gives one. The screen saw the real press; nothing is made up for it (D2).
  let before = null, beforeDown = null;
  addEventListener("pointerdown", (e) => {
    beforeDown = !playing && e.isTrusted && e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  }, true);
  addEventListener("pointerup", (e) => {
    const d = beforeDown; beforeDown = null;
    if (!d || playing || !e.isTrusted || e.pointerId !== d.id || Math.round(Math.hypot(e.clientX - d.x, e.clientY - d.y)) > 5 || isField(e.target) || hashAt(e.target)) return;
    before = { x: d.x, y: d.y };
  }, true);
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
      if (linkedAt(target) || isField(target) || hashAt(target) || (c && (linkedAt(c.target) || hashAt(c.target))) || (c && c.defaultPrevented && !ownPrevent) || changed) return;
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
  // (the chrome, Copy link, zoom); some do nothing here (Duplicate, Rename, Arrange; Bold, Italic, Underline: no formatting).
  const KEYS = { KeyS: "commit", KeyE: "commit", KeyK: "commit", Backslash: "pass", KeyL: "pass", Digit0: "pass", Equal: "pass", Minus: "pass",
    KeyD: "swallow", KeyR: "swallow", BracketLeft: "swallow", BracketRight: "swallow", KeyB: "swallow", KeyI: "swallow", KeyU: "swallow" };
  const content = (node) => {
    const out = [];
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { if (!editing.made?.texts.has(n)) out.push(n.data); } // made text (a copy): never written
      else if (n.nodeType === 8) out.push({ m: n.data });
      else if (editing.made?.elements.has(n)) continue; // made by the system's script, with none of the markup's words: never written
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
  // While the late keys are pressed: how many of them were taken (an Esc among them counts, the editing ended there). Each last
  // word said meanwhile says it, so the shell keeps the rest (they are its until then).
  let lateTaken = null;
  let pressedKeys = 0; // of the keys the shell passed on ("type") since this editing opened, how many are pressed: each report says it, so the shell knows which it hasn't
  const report = (extra) => {
    if (!editing) return;
    const r = editing.el.getBoundingClientRect();
    send(Object.assign({ type: "text", n: editing.n, rect: [r.x, r.y, r.width, r.height], nodes: content(editing.el), typed: pressedKeys }, lateTaken === null ? {} : { late: lateTaken }, extra));
  };
  const kept = (range) => !!range && ([...editing.keep].some((id) => { const k = find(id); return !!k && range.intersectsNode(k); }) || [...(editing.made?.elements || [])].some((k) => range.intersectsNode(k)));
  const isKept = (n) => !!n && n.nodeType === 1 && (editing.keep.has(n.getAttribute("data-bk-id") || "") || !!editing.made?.elements.has(n));
  const boxOf = (n) => { if (n.nodeType === 1) return n.getBoundingClientRect(); const r = document.createRange(); r.selectNode(n); return r.getBoundingClientRect(); };
  // What inside a text being edited the system's script made, in no markup: elements with none of the markup's words, and text
  // that is not the markup's beside the words it moved (a copy). An element of the markup, or text right under one, is never
  // made content; nor is anything when none of the words is known as the markup's (a script that rebuilt them): no word is
  // ever dropped (D4). Kept elements of the markup keep their own rule.
  function madeParts(root, own, keep) {
    const elements = new Set(), texts = new Set();
    const hasOwn = (n) => { for (const c of n.childNodes) if (c.nodeType === 3 ? own(c) : c.nodeType === 1 && hasOwn(c)) return true; return false; };
    if (!hasOwn(root)) return { elements, texts };
    const walk = (n, drawn) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3) { if (drawn && !own(c)) texts.add(c); continue; }
        if (c.nodeType !== 1) continue;
        const id = c.getAttribute("data-bk-id") || "";
        if (id) { if (!keep.has(id)) walk(c, false); continue; }
        if (!hasOwn(c)) { elements.add(c); continue; }
        walk(c, true);
      }
    };
    walk(root, false);
    return { elements, texts };
  }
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
    return isKept(n) ? n : null;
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
    // On what the script made (a copy, a badge): beside it, on the side nearer the press, in the text's own words.
    const m = [...(editing.made?.elements || [])].find((k) => k.contains(r.startContainer)) || (editing.made?.texts.has(r.startContainer) ? r.startContainer : null);
    if (m) { const b = boxOf(m); if (x < b.left + b.width / 2) r.setStartBefore(m); else r.setStartAfter(m); r.collapse(true); }
    if (how === "extend" && sel.rangeCount) return void sel.extend(r.startContainer, r.startOffset);
    sel.collapse(r.startContainer, r.startOffset);
    if (how === "word" && sel.modify) { sel.modify("move", "forward", "word"); sel.modify("extend", "backward", "word"); }
  }
  function stopEditing() {
    if (!editing) return;
    const { el, keep, style, made } = editing;
    editing = null;
    for (const name of ["contenteditable", "spellcheck", "data-bk-editing"]) el.removeAttribute(name);
    for (const id of keep) find(id)?.removeAttribute("contenteditable");
    for (const m of made?.elements || []) m.removeAttribute("contenteditable");
    style.remove();
    getSelection().removeAllRanges();
    el.blur();
  }
  // Keys typed as an editing opens. The shell holds what is typed from what
  // starts an editing and gives it with "edit", with the keyboard (giveKeyboard); a key that still reaches the shell after that
  // comes in "type". A key can come here before a "type" sent ahead of it: so what this frame gets itself is kept (early) until
  // the shell says nothing more is on its way ("flush", its answer to "took"), and then pressed. Every key is so pressed in the order it was typed. A frame has the keyboard only to edit a text,
  // or when it plays (focus mode: its own fields), where nothing is kept.
  // What is kept is all that is typed, in one queue: keys; text that comes with no key
  // (an input method's commit, the accent picker, dictation), held at its beforeinput; a paste; the editing's own ⌘ keys.
  // A composition cannot be held (its events cannot be stopped): as one starts, what is kept is pressed first, and keys the
  // shell passes on meanwhile wait for its end (later). Keys that reach this frame with no editing (the keyboard still here
  // after one ended, or here before "edit") are the shell's to place, in its own hold: they go back to it ("keys"). Kept here,
  // they came out after the keys the shell held, though typed before them ("BC" as "CB"), or went with a redraw.
  // The keyboard taken away (item BK's follow-up, suite30 panel :104). A press in the page while a text is edited takes the
  // keyboard (this window's blur), and the page then ends the editing ("finish"). Its message comes over the port, which isn't
  // ordered with the browser's focus and keys: a key can reach this frame after the blur but before "finish", and it was typed
  // into the text being closed. So from the blur, what is typed here is kept (away: where in early it began), as when an editing
  // opens. Given the keyboard back to the same editing (its focus, "took", "flush"), all of it is pressed there; ended
  // ("finish", "stop"), what was typed before the blur is pressed or dropped as before, and what came after goes back to the
  // shell ("keys"), for the editing the press opens.
  let early = [], catching = false, catchTimer = 0, asked = false, composing = false, later = [], away = -1;
  // When a key was pressed, on the clock every document shares (its time origin and the event's own time): the shell tells a key
  // typed before a press in the page from one typed after it, whichever reached where first (suite74, panel :124: a z typed before
  // a press on another text was written into that text).
  const stamp = (e) => e.timeStamp + performance.timeOrigin;
  const PRESSED = ["Enter", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Escape"];
  const pressable = (k) => typeof k === "string" && (PRESSED.includes(k) || [...k].length === 1);
  const MOVES = { ArrowLeft: ["backward", "character"], ArrowRight: ["forward", "character"], ArrowUp: ["backward", "line"], ArrowDown: ["forward", "line"], Home: ["backward", "lineboundary"], End: ["forward", "lineboundary"] };
  // The ⌘ keys a text being edited gives a meaning to, kept in their turn: Baker's that end it (KEYS, commit), select all, undo
  // and redo, copy and cut (⌘C right after Enter copies the words, 2026-12-24), the ⌘ arrows and ⌘ deletions. ⌘V (its paste is
  // kept) and the rest act at once.
  const CMD_HELD = ["KeyA", "KeyZ", "KeyC", "KeyX", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Delete"];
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
        else if (c === "KeyC" || c === "KeyX") {
          // The words selected, never the layer. The browser may refuse it here (the key was pressed in the page): the page copies them.
          const words = r && !r.collapsed ? sel.toString() : "";
          if (!words || (c === "KeyX" && kept(r))) continue;
          let ok = false; try { ok = document.execCommand("copy"); } catch {}
          if (!ok) send({ type: "copied", n: editing.n, t: words.slice(0, 200000) });
          if (c === "KeyX") { note(); document.execCommand("delete"); }
        }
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
    // Pressed on the shell's word only ("flush", or "finish" sorting by the press's time): under a whole run's load the shell can
    // take more than a second to answer while a press that ends this editing is pending, and a flush of its own here put a key
    // typed after that press into the text being closed (check-all on 9daf66b, panel, the forced B-and-C case). 10 s, as
    // "finishing" waits, is only for a shell gone for good.
    catchTimer = setTimeout(flush, 10000);
  };
  addEventListener("focus", () => {
    if (editing && document.activeElement !== editing.el) {
      const s = getSelection(), r = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
      editing.el.focus({ preventScroll: true });
      if (r) { s.removeAllRanges(); s.addRange(r); } // where the caret was put, or where the keys passed on left it
    }
    took();
  });
  function pressLater() { pressedKeys += later.length; press(later.splice(0)); }
  let finishing = null; // a "finish" waiting for the shell's late keys: { m, timer }
  /** "finish", done: what this frame kept is pressed, and its last word said, before it stops (qa under load, 2026-12-08: a letter
   *  typed just before the press was kept here, and lost). late: keys typed before the press that reached the shell from here
   *  before this editing opened ("late"), pressed first. Of what was kept since the blur, a key typed before the press (its time,
   *  sent with "finish") was the text's: the blur came first only because it took another way here. Pressed into the text with
   *  what came before the blur; the rest goes back, before anything that ends the editing is said: the shell writes the text at that
   *  word and draws this frame again, its port closed in the same turn, so keys sent after it reached no one (Shell's QA, 2026-12-22). */
  function finishNow(m, late) {
    let after = away < 0 ? [] : early.splice(away);
    if (Number.isFinite(m.at)) { early.push(...after.filter((k) => k.at <= m.at)); after = after.filter((k) => !(k.at <= m.at)); }
    away = -1;
    if (after.length) send({ type: "keys", keys: after });
    if (editing && editing.n === m.n) {
      lateTaken = 0;
      for (const k of late.slice(0, 2000)) { if (!editing) break; lateTaken++; if (press([k]) === false) break; }
      flush(); pressLater(); report({ done: "end" });
      lateTaken = null;
    }
    else send({ type: "text", n: m.n, done: "end" }); // ended already (Esc or a key of Baker's among the kept keys)
    stopEditing();
    early = []; catching = false; asked = false; clearTimeout(catchTimer); composing = false; later = [];
  }
  const flush = () => {
    if (finishing) return; // the shell is ending this editing: finishNow presses what is kept, sorted by the press's time
    clearTimeout(catchTimer);
    away = -1;
    if (!catching) return;
    catching = false; asked = false;
    const keys = early;
    early = [];
    press(keys);
  };
  addEventListener("blur", () => { if (editing && !playing && away < 0) { away = early.length; catching = true; } });
  /** What was typed here since the keyboard was taken away, out of what is kept, back to the shell. */
  const giveBack = () => { const after = away < 0 ? [] : early.splice(away); away = -1; if (after.length) send({ type: "keys", keys: after }); };
  // Kept in its turn: here while this frame catches, else given back to the shell.
  // Kept since a blur with the keyboard back but no focus event (WebKit, the window given back): the shell is asked (took), so
  // what is kept is never held for ever.
  const keep = (key) => { if (catching) { if (early.length < 2000) early.push(key); if (away >= 0) took(); } else send({ type: "keys", keys: [key] }); };
  addEventListener("keydown", (e) => {
    if (playing || (editing && !catching) || !e.isTrusted || e.isComposing || e.keyCode === 229) return;
    // A ⌘ key the text gives a meaning to, pressed while keys typed before it are still kept, waits its turn (qa under load,
    // 2026-12-08: P then ⌘K at once wrote the text without the P). The others act at once.
    if (e.metaKey || e.ctrlKey) {
      if (!cmdHeld(e)) return;
      e.preventDefault(); e.stopImmediatePropagation();
      return keep({ k: "cmd", c: e.code, s: e.shiftKey, at: stamp(e) });
    }
    if (!pressable(e.key)) { if (editing) e.preventDefault(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
    keep({ k: e.key, c: e.code, s: e.shiftKey, a: e.altKey, at: stamp(e) });
  }, true);
  // While it plays (focus, Play), a ⌫ nothing in the screen took never leaves it: WebKit's Back, as Baker's own page stops it
  // (app.js; Shell's audit, 2026-12-13). Bubbling, so the screen's own fields and handlers have it first; ⌘⌫ and ⌥⌫ left alone.
  lastOnWindow(() => addEventListener("keydown", (e) => {
    const t = e.target, text = !!t?.closest?.("textarea, [contenteditable]:not([contenteditable='false'])") || (t?.localName === "input" && !t.readOnly && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/.test(t.type));
    if (playing && e.key === "Backspace" && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !text) e.preventDefault();
  }));
  // ⌘R or Ctrl+R that nothing in the screen took is taken and does nothing, as on Baker's own page (app.js; Shell's fix for Files
  // and a system's page, 2026-12-21): left unhandled, the Mac app beeped, and Chrome reloaded Baker itself under the screen,
  // unasked (F6). It never reloaded the frame, so a screen sees no change there (L3). Bubbling and last, as ⌫ above: the screen's
  // own handlers have the key first and see it unmarked, as in a browser (D2). An Esc is not marked here: a screen's listener
  // added after load (a sheet that listens once it opens) runs after this one, so focus closed on an Esc the screen used (C9,
  // D2; 2026-12-21). In the Mac app such an Esc in focus may still beep.
  lastOnWindow(() => addEventListener("keydown", (e) => {
    if (!e.isTrusted || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
    if ((e.metaKey || e.ctrlKey) && e.code === "KeyR" && !e.shiftKey && !e.altKey) e.preventDefault();
  }));
  // A drag of files from outside Baker never reaches the screen. Taken here first, on the window's capture, before any listener of the screen's: none of them sees it, and
  // its default (opening the file in the frame) never runs. The page is told the drag's course ("filedrag": over, at most each
  // 100 ms; leave, out of the frame; drop; end), with the point in the frame's pixels, never the files: in Chrome a drag that
  // came in over a frame stays with it even once the page's catcher covers it (qa's control page, 2026-12-21; a move or a key after
  // it says it is over, as Chrome fires no drop on a not-allowed place: ux (a), 2026-12-21), so the page
  // shows its refused pill and lowers its catcher from these. Every place a frame takes a drag is refused (focus, Play, a
  // system's previews), so no file needs to cross. A drag begun in the screen is its own and is left alone.
  // What is used is held as this runs, so a screen's script can't hide the Files from it or move the point.
  {
    const getter = (C, name) => { const d = C && Object.getOwnPropertyDescriptor(C.prototype, name); return d && d.get; };
    const dataOf = getter(typeof DragEvent === "function" ? DragEvent : null, "dataTransfer") || getter(typeof MouseEvent === "function" ? MouseEvent : null, "dataTransfer");
    const stopNow = Event.prototype.stopImmediatePropagation, now = Date.now, xOf = getter(typeof MouseEvent === "function" ? MouseEvent : null, "clientX"), yOf = getter(typeof MouseEvent === "function" ? MouseEvent : null, "clientY");
    let said = 0, held = false; // held: a drag was seen and its end not told yet
    // Every drag from outside the screen is taken, whatever its types say: a real drag may not say Files, and a link or text dropped
    // here would open in Baker's window and lose the page (the owner's Mac test of main e993d7d, 2026-12-21; H5). One begun in the
    // screen (dragstart: its own text or list) is the screen's, left to it (D2), until it ends or the next press. Only a real one:
    // a screen's script can make a dragstart, but not a trusted one (isTrusted can't be redefined), so it can't let a drop through.
    // The page is told the drag began here ("began") and when it ends, so it shows nothing over Baker's own ground while the drag
    // is carried there and takes nothing from it (ux, 2026-12-21).
    let inside = false;
    addEventListener("dragstart", (e) => {
      if (!e.isTrusted) return;
      inside = true;
      send({ type: "filedrag", phase: "began", x: Number(xOf ? apply(xOf, e, []) : 0) || 0, y: Number(yOf ? apply(yOf, e, []) : 0) || 0 });
    }, true);
    for (const type of ["dragenter", "dragover", "dragleave", "drop", "dragend"]) addEventListener(type, (e) => {
      if (inside) { if (type === "dragend") send({ type: "filedrag", phase: "end", x: 0, y: 0 }); return; } // the screen's own: its dragend reaches it
      apply(stopNow, e, []);
      if (type !== "dragleave" && type !== "dragend") { apply(prevent, e, []); try { apply(dataOf, e, []).dropEffect = "none"; } catch {} }
      const x = Number(xOf ? apply(xOf, e, []) : 0) || 0, y = Number(yOf ? apply(yOf, e, []) : 0) || 0, w = innerWidth, hh = innerHeight;
      if (type === "drop") return send({ type: "filedrag", phase: "drop", x, y });
      if (type === "dragend") return send({ type: "filedrag", phase: "end", x, y });
      if (type === "dragleave") { if (x <= 0 || y <= 0 || x >= w || y >= hh) send({ type: "filedrag", phase: "leave", x, y }); return; } // out of the frame, not between its layers
      const t = apply(now, Date, []);
      held = true;
      if (t - said >= 100) { said = t; send({ type: "filedrag", phase: "over", x, y }); }
    }, true);
    for (const type of ["dragend", "pointerdown", "pointerup", "mousedown", "mouseup"]) addEventListener(type, () => { inside = false; }, true); // after the listener above, so a screen's own dragend is still its own there
    // The first sign that a held drag is over (ux (a), 2026-12-21: the not-allowed pointer means Chrome fires no drop here): a move of
    // the pointer, or a key, in the frame. Told once, and left to the screen as it was (not stopped, not held).
    for (const type of ["pointermove", "mousemove", "keydown"]) addEventListener(type, (e) => {
      if (!held) return;
      held = false;
      const key = type === "keydown", x = key ? 0 : Number(xOf ? apply(xOf, e, []) : 0) || 0, y = key ? 0 : Number(yOf ? apply(yOf, e, []) : 0) || 0;
      send({ type: "filedrag", phase: key ? "key" : "move", x, y });
    }, true);
  }
  // Text that comes with no key while keys are kept: kept after them.
  // Only what the designer types or pastes, as with a key: a screen's own script can make either event, and what is kept can go to
  // the next text, in another screen too.
  addEventListener("beforeinput", (e) => {
    if (!editing || !catching || composing || pressing || !e.isTrusted || e.inputType !== "insertText" || typeof e.data !== "string" || !e.cancelable) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (early.length < 2000) early.push({ k: "text", t: e.data, at: stamp(e) }); // its time, as a key's: before a press, the text's
  }, true);
  // A composition (Vietnamese through Telex, an accent picker in WebKit) goes where the caret is once what was kept is in.
  // While what is typed is kept, one a screen's script makes up is not heard: it would press the kept keys early, into the text being closed.
  addEventListener("compositionstart", (e) => { if (!editing || (catching && !e.isTrusted)) return; flush(); composing = true; }, true);
  addEventListener("compositionend", (e) => { if (catching && !e.isTrusted) return; composing = false; if (later.length) pressLater(); }, true);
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
    if (catching) { if (text && e.isTrusted && early.length < 2000) early.push({ k: "text", t: text, at: stamp(e) }); return; } // after what is kept
    const r = selected();
    if (r && !r.collapsed && kept(r)) return;
    text.replace(/\r\n?/g, "\n").split("\n").forEach((line, i) => { if (i) document.execCommand("insertLineBreak"); if (line) document.execCommand("insertText", false, line); });
  }, true);
  for (const type of ["drop", "dragstart"]) addEventListener(type, (e) => { if (editing) e.preventDefault(); }, true);
  // Words copied in the text are newer than the layers copied before them, and so may be what is copied once the keyboard leaves Baker (null):
  // no event tells the page of either while the keyboard is here.
  for (const type of ["copy", "cut"]) addEventListener(type, () => { if (editing) send({ type: "copied", n: editing.n, t: "" }); });
  addEventListener("blur", () => { if (editing) send({ type: "copied", n: editing.n, t: null }); });
  addEventListener("keyup", (e) => { if (editing && e.key === " ") e.preventDefault(); }, true);
  addEventListener("input", () => {
    if (!editing) return;
    restore();
    if (editing.after) { const s = getSelection(); editing.stop = s.rangeCount ? { node: s.anchorNode, offset: s.anchorOffset } : null; editing.after = false; }
    report(); // at once, each change: a press that ends the editing comes after the last one
  }, true);
  // What the parent says, over the port only (item BK): no screen script can send on it or read it.
  receive = (m) => {
    if (!m || typeof m !== "object") return;
    if (m.type === "play") {
      if (playing) return; // asked again on load and at once: one style, one watch
      playing = true;
      const style = document.createElement("style");
      style.textContent = "[data-go], a[href$='.html'] { cursor: pointer; }";
      playStyle = style;
      document.head.append(style);
      watch.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      const t = before; before = null; // a tap this document took before it was played
      if (t) tapAt(t.x, t.y);
    } else if (m.type === "tap") {
      // A tap pressed before this document was ready (focus: the frame took no pointer yet), given now at its point (frame px):
      // on a linked layer it goes there, as a tap does; anywhere else it is answered as a missed tap (the hint), never dropped
      // (F6). The screen's own handlers are not sent an event of Baker's making (D2): only Baker's part of the tap is played.
      if (playing && typeof m.x === "number" && typeof m.y === "number" && Number.isFinite(m.x) && Number.isFinite(m.y)) tapAt(m.x, m.y);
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
      const failed = new WeakSet(); // the pictures whose decode rejected: no-picture's (item 19, row 5)
      const drawn = Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode().catch(() => { failed.add(i); }))]);
      Promise.race([drawn, new Promise((r) => setTimeout(r, 1500))]).then(() => {
        let found = null;
        try {
          layoutMade ||= layoutKit && layoutKit();
          layoutMade.useLayerRule(m.layers || null, m.standIn || null);
          found = layoutMade.layoutOf(document, { width: innerWidth, height: innerHeight, components: Array.isArray(m.components) ? m.components : [], standIn: m.standIn || null, margins: m.margins && typeof m.margins === "object" ? m.margins : null, pictures: { failed, origin: parentOrigin }, contrast: true })
            .slice(0, 200).map(({ el, other, ...f }) => Object.assign(f, { id: idOf(el) }, other ? { otherId: idOf(other) } : {}));
        } catch { found = null; }
        send({ type: "layout", seq: m.seq, found });
      });
    } else if (m.type === "edit") {
      away = -1; // what was kept since a blur stays kept, for this editing
      stopEditing();
      composing = false; later = []; pressedKeys = 0;
      const el = find(m.id);
      if (!el) return;
      editing = { el, n: typeof m.n === "number" ? m.n : 0, keep: new Set((Array.isArray(m.keep) ? m.keep : []).map(String)), style: document.createElement("style") };
      editing.style.textContent = "[data-bk-editing] { outline: none !important; cursor: text; caret-color: auto; -webkit-user-select: text !important; user-select: text !important; }"
        + " [data-bk-editing] * { -webkit-user-select: text !important; user-select: text !important; } ::selection { background: #0d99ff40; color: inherit; }";
      document.head.append(editing.style);
      el.setAttribute("contenteditable", "true"); el.setAttribute("spellcheck", "false"); el.setAttribute("data-bk-editing", "");
      for (const id of editing.keep) find(id)?.setAttribute("contenteditable", "false");
      // What the system's script made inside it, in no markup, sits as a kept element does: never typed into or written.
      seeText(textWatch.takeRecords());
      const made = madeParts(el, (t) => markupText.has(t), editing.keep);
      editing.made = made;
      for (const m of made.elements) m.setAttribute("contenteditable", "false");
      const at = m.at && typeof m.at.x === "number" && typeof m.at.y === "number" ? m.at : null;
      place(at ? "caret" : "all", at && at.x, at && at.y);
      // What was typed since the editing was asked for, as the shell held it; then what this frame got itself, after "flush".
      if (press(m.typed)) { catching = true; asked = false; took(); }
      else early = [];
      report();
    } else if (m.type === "type") {
      if (!composing) { if (Array.isArray(m.keys)) pressedKeys += m.keys.length; press(m.keys); }
      else if (Array.isArray(m.keys)) later.push(...m.keys.slice(0, Math.max(0, 2000 - later.length))); // typed before the composition: not into it
    } else if (m.type === "flush") {
      flush();
    } else if (m.type === "finish") {
      // The shell ends the editing (a press elsewhere). Given the press's time, it may still hold keys this frame sent it before
      // the editing opened, typed before the press but reaching it after it sent this (a press on another screen waits on that
      // screen's answer first; suite74's follow-up): it is asked for them ("finishing", answered by "late", as "took" is by
      // "flush"), and they are pressed first. Its messages come in order, so every key this frame sent is with it by then. A
      // shell gone for good ends the wait in 10 s.
      if (Number.isFinite(m.at) && editing && editing.n === m.n) {
        if (finishing) clearTimeout(finishing.timer);
        // From here, as from a blur: a key can come before this window's blur does, and one typed after the press isn't this text's.
        if (away < 0) { away = early.length; catching = true; }
        // No timeout of its own while the shell is merely busy (2026-12-20): the shell alone decides, by "late" or
        // "stop". 10 s is a safety, for a shell gone for good.
        finishing = { m, timer: setTimeout(() => { const f = finishing; finishing = null; if (f) finishNow(f.m, []); }, 10000) };
        send({ type: "finishing", n: m.n });
      } else { if (finishing) { clearTimeout(finishing.timer); finishing = null; } finishNow(m, []); } // finishNow's own flush must run
    } else if (m.type === "late") {
      if (finishing && finishing.m.n === m.n) { const f = finishing; finishing = null; clearTimeout(f.timer); finishNow(f.m, Array.isArray(m.keys) ? m.keys : []); }
    } else if (m.type === "caret") {
      if (editing && typeof m.x === "number" && typeof m.y === "number") place(["caret", "extend", "word", "all"].includes(m.how) ? m.how : "caret", m.x, m.y);
    } else if (m.type === "stop") {
      if (finishing) { clearTimeout(finishing.timer); finishing = null; }
      giveBack();
      stopEditing();
      early = []; catching = false; asked = false; clearTimeout(catchTimer); composing = false; later = [];
    } else if (m.type === "hit") {
      // An image or an icon the point is not given to (pointer-events: none, or under its holder's own drawing) is still what
      // the designer points at when the point is inside its box. Only when the element hit is no image or icon: one inside the element hit, or, set
      // with pointer-events: none and placed out of the flow, one inside its parent (an icon laid over a field). None that a
      // negative z-index puts underneath (ux ruling 6, 2026-12-16). The deepest such, the later in the markup on a tie, stands
      // for the element hit. Read only: boxes and computed style (C8). The shell then takes the layer at the level a press
      // reaches (C2), as for any element hit, so hover and press agree (C1).
      // A layer dragged out of its parent (CF2) is looked through, with all inside it (skip): the topmost element that is none of it.
      // Only read; its style isn't touched (C8).
      const skip = Array.isArray(m.skip) ? m.skip.map(find).filter(Boolean) : [], dragged = (n) => skip.some((s) => s.contains(n));
      const at = skip.length ? document.elementsFromPoint(m.x, m.y).find((n) => !dragged(n)) || null : document.elementFromPoint(m.x, m.y);
      let from = at;
      if (at && !(at.closest && at.closest("img, svg"))) {
        const holder = at.parentElement || at, under = (n) => parseInt(getComputedStyle(n).zIndex, 10) < 0;
        const out = (el) => { for (let n = el; n && n !== holder; n = n.parentElement) if (/^(absolute|fixed)$/.test(getComputedStyle(n).position)) return true; return false; };
        const sunk = (el) => { for (let n = el; n && n !== holder; n = n.parentElement) if (under(n)) return true; return false; };
        let depth = 2;
        for (const el of holder.querySelectorAll("img, svg")) {
          if (!el.getAttribute("data-bk-id") || (el.localName === "svg" && el.parentElement && el.parentElement.closest("svg")) || dragged(el)) continue;
          const r = el.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0 && m.x >= r.left && m.x <= r.right && m.y >= r.top && m.y <= r.bottom)) continue;
          const cs = getComputedStyle(el), k = at.contains(el) ? 0 : 1;
          if (cs.visibility !== "visible" || cs.display === "none" || k > depth || sunk(el)) continue;
          if (k === 1 && !(cs.pointerEvents === "none" && out(el))) continue;
          depth = k; from = el;
        }
      }
      // A part the design system's script drew (C15; canvas-script-layers-ux.md §3), set with pointer-events: none or not: when
      // the element hit holds such parts whose box holds the point, the deepest stands for it, the later in the document on a
      // tie. Its address goes in the chain, after its holder's id; the page keeps only the parts that are layers. Not an
      // icon's own drawing (its paths are the icon's). Read only: boxes and computed style (C8).
      if (from === at && at && !(at.closest && at.closest("svg") && at.localName !== "svg")) {
        let depth = -1;
        for (const el of at.querySelectorAll("*:not([data-bk-id])")) {
          if (/^(script|style|template|br|link|meta|base|noscript)$/.test(el.localName) || (el.parentElement && el.parentElement.closest("svg")) || dragged(el)) continue;
          const r = el.getBoundingClientRect();
          if (!(r.width > 0 && r.height > 0 && m.x >= r.left && m.x <= r.right && m.y >= r.top && m.y <= r.bottom)) continue;
          const cs = getComputedStyle(el);
          if (cs.visibility !== "visible" || cs.display === "none") continue;
          let d = 0;
          for (let n = el; n && n !== at; n = n.parentElement) d++;
          if (d >= depth) { depth = d; from = el; }
        }
      }
      const chain = [];
      for (let el = from; el; el = el.parentElement) {
        const id = el.getAttribute("data-bk-id") || addr(el);
        if (id) chain.push(id);
      }
      send({ type: "hit", seq: m.seq, chain });
    } else if (m.type === "drawn") {
      // The parts the design system's script drew (C15; canvas-script-layers-ux.md §1): every element with no markup id under
      // one that has one, in document order, as plain data, for the page to judge by the layer rule. An icon's drawing is the
      // icon's; what display: none hides is not looked into. At most 400. Read a moment after the question, so a script's own
      // start (its load handlers) is done. Read only: boxes and computed style (C8).
      setTimeout(() => {
        const parts = [], SKIPPED = /^(script|style|template|br|link|meta|base|noscript)$/;
        const visit = (el, a, before) => {
          if (parts.length >= 400 || a.split(".").length > 17 || SKIPPED.test(el.localName)) return;
          const cs = getComputedStyle(el);
          if (cs.display === "none") return;
          const r = el.getBoundingClientRect(), svg = el.localName === "svg";
          const words = Array.prototype.filter.call(el.childNodes, (n) => n.nodeType === 3).map((n) => n.data).join(" ").replace(/\s+/g, " ").trim();
          parts.push({ a, t: el.localName, svg: el instanceof SVGElement, c: String(el.getAttribute("class") || ""), r: el.getAttribute("role") || "", l: el.getAttribute("aria-label") || "", ty: el.getAttribute("type") || "", alt: el.getAttribute("alt") || "",
            w: words.slice(0, 200), d: r.width > 0 && r.height > 0 && cs.visibility === "visible", m: before, k: svg ? Array.prototype.map.call(el.children, (c) => c.localName).slice(0, 20) : [] });
          if (svg || el instanceof SVGElement) return;
          Array.prototype.forEach.call(el.children, (c, i) => { if (!c.getAttribute("data-bk-id")) visit(c, a + "." + i, 0); });
        };
        for (const holder of document.body.querySelectorAll("[data-bk-id]")) {
          if (holder instanceof SVGElement || holder.closest("svg")) continue;
          let before = 0;
          Array.prototype.forEach.call(holder.children, (c, i) => { if (c.getAttribute("data-bk-id")) before++; else visit(c, holder.getAttribute("data-bk-id") + "." + i, before); });
        }
        send({ type: "drawn", seq: m.seq, parts });
      }, 30);
    } else if (m.type === "rects") {
      send({ type: "rects", seq: m.seq, rects: m.ids.map((id) => {
        const el = find(id);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      }) });
    } else if (m.type === "landroom") {
      // Where a layer placed absolutely in this one would be measured from (a drop, CF2): its box as drawn, its borders, its padding
      // box, what it is scrolled by, and its size as laid out (its own scale). Read only (C8).
      const el = find(m.id), r = el && el.getBoundingClientRect();
      send({ type: "landroom", seq: m.seq, room: el ? [r.x, r.y, r.width, r.height, el.clientLeft, el.clientTop, el.clientWidth, el.clientHeight, el.scrollLeft, el.scrollTop, el.offsetWidth || 0, el.offsetHeight || 0] : null });
    } else if (m.type === "shown") {
      // Whether a layer is drawn at all: not when it, or anything around it, is display:none (a box of no size is drawn). The
      // answer is true, false, or null when there is no such element (Create component's refusal, ux ruling 3, 2026-12-18).
      const el = find(m.id);
      let shown = !!el;
      for (let n = el; n && shown; n = n.parentElement) if (getComputedStyle(n).display === "none") shown = false;
      send({ type: "shown", seq: m.seq, shown: el ? shown : null });
    } else if (m.type === "room") {
      // The room a design system's component takes on its canvas (app.js, hostMeasure): asked with the height its frame was given
      // (tall), answered once this window has it and every motion just begun has its first moment (until then WebKit has its element
      // without the transform its own CSS gives it), or after 800 ms with what it has. Read only: boxes and computed style (C8),
      // and never a name of a system's (D1).
      const asked = Date.now(), answer = () => {
        const begins = (document.getAnimations ? document.getAnimations() : []).some((a) => a.pending && a.playState === "running");
        if ((begins || Math.abs(innerHeight - m.tall) > 1) && Date.now() - asked < 800) return void setTimeout(answer, 16);
        const SKIPPED = /^(script|style|link|meta|template|noscript)$/, DRAWS = /^(img|svg|video|canvas|iframe|object|embed)$/, W = innerWidth, H = innerHeight;
        const animations = document.getAnimations ? document.getAnimations() : [], main = find(m.main), r = main && main.getBoundingClientRect(), seen = new Set(), lit = new Set(); // seen: counted for the room; lit: anything of it in sight
        let low = null, top = 0, win = false;
        // Motions without end, with what they change; a motion on a ::before or ::after says that element is its target, and doesn't move it.
        const MOVES = /^(transform|translate|rotate|scale)$/, SHOWS = /^(opacity|visibility|display|transform|translate|rotate|scale|filter|clip|clipPath|offsetPath|offsetDistance|top|right|bottom|left|width|height|m(ax|in)(Width|Height)|(inset|margin)\w*)$/;
        const endless = animations.filter((a) => a.playState === "running" && a.effect && a.effect.target && a.effect.getComputedTiming().endTime === Infinity)
          .map((a) => ({ el: a.effect.target, part: !!a.effect.pseudoElement, keys: a.effect.getKeyframes().flatMap((k) => Object.keys(k)),
            shifts: new Set(a.effect.getKeyframes().filter((k) => "transform" in k).map((k) => (String(k.transform || "").match(/(translate|matrix)\w*\([^)]*\)/g) || []).join())).size > 1 })); // shifts: moved from step to step, not only turned where it stands
        const blinks = (el) => endless.some((a) => a.el === el && !a.part && a.keys.includes("opacity"));
        const turns = (el) => endless.some((a) => a.el === el && !a.part && a.keys.some((k) => MOVES.test(k))); // its box is another each moment (a spinner, a pulse)
        // An element's top and foot; of one that turns, as laid out: round the middle its motion turns or scales it about, and
        // without what the motion moves it down. A motion about another point still moves it.
        const span = (el, cs) => {
          const b = el.getBoundingClientRect();
          if (!turns(el)) return [b.top, b.bottom];
          const middle = (b.top + b.bottom) / 2 - (cs.transform && cs.transform !== "none" && endless.some((a) => a.el === el && !a.part && a.shifts) ? new DOMMatrixReadOnly(cs.transform).m42 : 0), half = (el.offsetHeight === undefined ? parseFloat(cs.height) || 0 : el.offsetHeight) / 2;
          return [middle - half, middle + half];
        };
        const holdsFixed = (cs) => [cs.transform, cs.translate, cs.rotate, cs.scale, cs.perspective, cs.filter, cs.backdropFilter, cs.webkitBackdropFilter].some((v) => v && v !== "none")
          || /paint|layout|strict|content/.test(cs.contain || "") || (cs.containerType && cs.containerType !== "normal") || /transform|perspective|filter|translate|rotate|scale/.test(cs.willChange || "");
        // Every element drawn, with what clips it: an overflow clips only what it is the containing block of. held: something around
        // holds what is fixed (a transform, a filter…), so it isn't laid out against the window. by: "window" under a fixed layer
        // no one holds, "page" under an Absolute one with no positioned layer around it.
        const visit = (el, at) => {
          if (SKIPPED.test(el.localName)) return;
          const cs = getComputedStyle(el), place = cs.position;
          if (cs.display === "none" || (cs.opacity === "0" && !blinks(el)) || (cs.clip && cs.clip !== "auto" && /absolute|fixed/.test(place)) || /^inset\((50|100)%/.test(cs.clipPath || "")) return; // a blink counts at its dark moment too; the last two: words kept for a screen reader only
          const clip = place === "fixed" ? at.fixedClip : place === "absolute" ? at.absClip : at.clip;
          const by = place === "fixed" ? (at.held ? at.fixedBy : "window") : place === "absolute" ? at.absBy : at.by;
          const b = el.getBoundingClientRect(), turning = turns(el), [t, foot] = span(el, cs), box = { l: Math.max(b.left, clip.l), t: Math.max(t, clip.t), r: Math.min(b.right, clip.r), b: Math.min(foot, clip.b) };
          // Out of sight for good: above or beside the window, or under it where nothing scrolls to it (a drawer that is closed).
          // One that turns is not out of sight for the moment it is beside the window or scaled to nothing.
          const across = turning ? el.offsetWidth !== 0 : box.r > box.l && box.r > 0 && box.l < W;
          const sees = cs.visibility === "visible" && across && box.b > box.t && box.b > 0 && !(by === "window" && box.t >= H);
          if (sees) lit.add(el);
          if (sees && (cs.display !== "inline" || DRAWS.test(el.localName))) { // words in a line may stand out of their line's box: not counted
            seen.add(el);
            if (!at.turns) { // inside what turns, nothing has a place of its own
              low = Math.max(low === null ? 0 : low, box.b);
              if (by) top = Math.min(top, box.t);
            }
            if (by === "window") win = true;
          }
          if (el instanceof SVGElement) return; // an icon's own drawing
          const holds = turning || holdsFixed(cs), own = { ...clip };
          if (cs.overflowX !== "visible") { own.l = Math.max(own.l, b.left); own.r = Math.min(own.r, b.right); }
          if (cs.overflowY !== "visible") { own.t = Math.max(own.t, b.top); own.b = Math.min(own.b, b.bottom); }
          const next = { clip: own, by, turns: at.turns || turning, absClip: at.absClip, absBy: at.absBy, fixedClip: at.fixedClip, fixedBy: at.fixedBy, held: at.held || holds };
          if (holds || place !== "static") { next.absClip = own; next.absBy = by; }
          if (holds) { next.fixedClip = own; next.fixedBy = by; }
          for (const c of el.children) visit(c, next);
        };
        const open = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
        for (const c of document.body.children) visit(c, { clip: open, by: "", absClip: open, absBy: "page", fixedClip: open, fixedBy: "", held: holdsFixed(getComputedStyle(document.body)) });
        // The page's own top-level layers count to their foot whether they draw or not, but one out of the flow that draws nothing.
        // One that turns or moves without end is taken as laid out, not as it stands at this moment.
        for (const c of document.body.children) {
          if (SKIPPED.test(c.localName) || !c.getAttribute("data-bk-id") || (!seen.has(c) && /absolute|fixed/.test(getComputedStyle(c).position))) continue;
          low = Math.max(low === null ? 0 : low, span(c, getComputedStyle(c))[1]);
        }
        // Whether the main shows nothing, only when that is sure: not displayed or fully transparent, itself or around it; hidden; with
        // no size and nothing standing out of it; or out of sight. What could still paint with no box of its own (words, a mark CSS
        // adds, a shadow), a motion without end that may show it or move it (a blink is seen the next moment) and an element that draws itself
        // from its script leave it unsaid; so does a box that is empty or of its background's own colour: it is in sight.
        const shows = () => {
          // First what hides it whole, that no motion of its own takes away: nothing that turns inside it shows it.
          for (let n = main; n; n = n.parentElement) { const c = getComputedStyle(n); if ((c.display === "none" && !endless.some((a) => a.el === n && !a.part && a.keys.includes("display"))) || (c.opacity === "0" && !blinks(n))) return false; }
          if (endless.some((a) => a.keys.some((k) => SHOWS.test(k)) && (main.contains(a.el) || (!a.part && a.el.contains(main))))) return true;
          const inside = [main, ...main.querySelectorAll("*")];
          if ((main instanceof SVGElement && main.ownerSVGElement) || inside.some((e) => lit.has(e) || e.shadowRoot || e.localName.includes("-"))) return true;
          return inside.some((e) => {
            const c = getComputedStyle(e), b = e.getBoundingClientRect();
            if (SKIPPED.test(e.localName) || c.visibility !== "visible" || c.display === "none" || (b.width > 0 && b.height > 0) || (c.overflowX !== "visible" && c.overflowY !== "visible")) return false;
            if (c.boxShadow !== "none" || ["::before", "::after"].some((x) => !/^(none|normal|)$/.test(getComputedStyle(e, x).content))) return true;
            return Array.prototype.some.call(e.childNodes, (n) => { if (n.nodeType !== 3 || !n.data.trim()) return false; const words = document.createRange(); words.selectNodeContents(n); return words.getClientRects().length > 0; });
          });
        };
        // Not at rest yet: a font or a picture on its way, or a motion that ends.
        const soon = (!!document.fonts && document.fonts.status === "loading") || Array.prototype.some.call(document.images, (i) => !i.complete && i.loading !== "lazy")
          || animations.some((a) => a.playState === "running" && a.effect && a.effect.getComputedTiming().endTime !== Infinity);
        send({ type: "room", seq: m.seq, tall: H, main: r ? [r.x, r.y, r.width, r.height] : null, low, top, win, soon, none: !!main && !shows() });
      };
      answer();
    } else if (m.type === "absbox") {
      // The box a layer would have set Absolute as the toggle sets it (its static parent relative, left and top where it is), asked
      // once, when the designer turns Absolute on: the write they asked for. Never asked by inspect, which only reads (C8). Tried
      // for a moment and put back exactly, the layer's and the parent's style attributes as they were; measured as inspect's box
      // is, with its turns off. [w, h, absW, absH, mcW, mcH] (mc: with width max-content too; six more where a right or bottom is set,
      // below), or null when there is no such element
      // or it is Absolute already.
      const el = find(m.id), par = el?.parentElement, cs = el && getComputedStyle(el);
      if (!el || /absolute|fixed/.test(cs.position)) return send({ type: "absbox", seq: m.seq, box: null });
      const was = el.getAttribute("style"), pwas = par ? par.getAttribute("style") : null, lift = !!par && getComputedStyle(par).position === "static";
      let box = null; const wide = [el.style.getPropertyValue("width"), el.style.getPropertyPriority("width")];
      try {
        for (const p of ["rotate", "scale", "transform"]) if (cs.getPropertyValue(p) !== "none") el.style.setProperty(p, "none", "important");
        const o = el.getBoundingClientRect();
        if (lift) par.style.setProperty("position", "relative", "important");
        const pr = par ? par.getBoundingClientRect() : { x: 0, y: 0 };
        el.style.setProperty("position", "absolute", "important");
        el.style.setProperty("left", `${o.x - pr.x - (par ? par.clientLeft : 0)}px`, "important");
        el.style.setProperty("top", `${o.y - pr.y - (par ? par.clientTop : 0)}px`, "important");
        const b = el.getBoundingClientRect();
        // And with width: max-content, for a layer that hugs its content (Q1): what keeps it hugging where the Absolute box would wrap.
        el.style.setProperty("width", "max-content", "important");
        const c = el.getBoundingClientRect();
        box = [o.width, o.height, b.width, b.height, c.width, c.height];
        // A right or bottom it is offset by would hold it from both sides once Absolute, so the toggle makes it auto: which are set (in flow the
        // value is as written, "auto" where none is), and the same boxes without them, go after. None: six numbers.
        el.style.setProperty("position", "static", "important");
        const off = ["right", "bottom"].filter((s) => cs.getPropertyValue(s) !== "auto");
        if (off.length) {
          el.style.setProperty("position", "absolute", "important");
          for (const s of off) el.style.setProperty(s, "auto", "important");
          const e = el.getBoundingClientRect();
          el.style.removeProperty("width"); if (wide[0]) el.style.setProperty("width", ...wide);
          const d = el.getBoundingClientRect();
          box.push(off.includes("right") ? 1 : 0, off.includes("bottom") ? 1 : 0, d.width, d.height, e.width, e.height);
        }
      } finally {
        el.setAttribute("style", was ?? ""); if (was === null) el.removeAttribute("style");
        if (lift) { par.setAttribute("style", pwas ?? ""); if (pwas === null) par.removeAttribute("style"); }
      }
      send({ type: "absbox", seq: m.seq, box });
    } else if (m.type === "landsize") {
      // What a layer's size would be placed absolutely in another parent, with the CSS its landing writes (a drop, CF2): computed values, as
      // "styles" gives them. Asked once, at the release, when the drop is about to be written: never while a drag goes on, so Esc never
      // touches the screen (C8), and never by inspect. Tried on a copy, with the layer's own style and not a drag's preview, put in at the
      // end and taken out again before anything is drawn, the parent's style as it was. Its fields go without their name: a second radio
      // with one would clear the screen's own. The write draws the screen anew, so what an element's own code did on the copy goes with it.
      // html: the layer's own markup, for one dragged here from another screen, which this document hasn't.
      const box = m.html ? document.createElement("template") : null;
      if (box) box.innerHTML = m.html;
      const el = box ? document.importNode(box.content, true).firstElementChild : find(m.id), into = find(m.into);
      let values = null;
      if (el && into && !el.contains(into)) {
        const copy = box ? el : el.cloneNode(true), was = into.getAttribute("style");
        for (const n of [copy, ...copy.querySelectorAll("[name], [autofocus]")]) { n.removeAttribute("name"); n.removeAttribute("autofocus"); }
        try {
          copy.setAttribute("style", m.style || "");
          for (const [p, v] of Object.entries(m.css || {})) if (v) copy.style.setProperty(p, v); else copy.style.removeProperty(p);
          if (m.lift) into.style.setProperty("position", "relative");
          into.append(copy);
          const cs = getComputedStyle(copy), got = {};
          for (const p of m.props) got[p] = cs.getPropertyValue(p);
          values = got;
        } finally {
          copy.remove();
          if (m.lift) { into.setAttribute("style", was ?? ""); if (was === null) into.removeAttribute("style"); }
        }
      }
      send({ type: "landsize", seq: m.seq, values });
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
    } else if (m.type === "ground") {
      // What this page paints behind everything: the root's colour, or else its body's, as a browser takes it ("" for none), and the colour scheme
      // it is made in: "light", "dark", or "" where it follows the reader's. Read only (C8).
      const colour = (el) => { const c = el ? getComputedStyle(el).backgroundColor : ""; return /^transparent$|^rgba\(.*,\s*0\)$/.test(c) ? "" : c; };
      const own = getComputedStyle(document.documentElement).colorScheme, said = !own || own === "normal" ? document.querySelector('meta[name="color-scheme"]')?.content || "" : own;
      send({ type: "ground", seq: m.seq, color: colour(document.documentElement) || colour(document.body), scheme: !/\bdark\b/.test(said) ? "light" : /\blight\b/.test(said) ? "" : "dark" });
    } else if (m.type === "tokens") {
      // Which token each property of one layer uses (tokenResolver), and, with m.colors, of every colour drawn in it and inside
      // it, as the inspect message lists them. The sheets' texts come with the first question of a document; without them it
      // answers need, with the sheets it could not read.
      if (m.sheets && typeof m.sheets === "object") tokens.load(m.sheets);
      if (Array.isArray(m.names)) tokens.names(m.names);
      const el = find(m.id), unread = tokens.unread();
      if (!el || unread.length) return send({ type: "tokens", seq: m.seq, values: null, need: unread.slice(0, 20) });
      const values = tokens.of(el, m.props || []), colors = [];
      if (m.colors) for (const node of [el, ...el.querySelectorAll("[data-bk-id]")].slice(0, 300)) {
        const named = tokens.of(node, ["color", "background-color", "border-color", "fill", "stroke"], false); // only those that name one
        for (const [prop, r] of Object.entries(named)) if (r?.names.length) colors.push([node.getAttribute("data-bk-id") || addr(node), prop, r.names]); // a drawn part's own colours by its address (C15)
        if (colors.length >= 400) break;
      }
      send({ type: "tokens", seq: m.seq, values, colors, need: [] });
    } else if (m.type === "inherited") {
      // What a layer inherits from the elements around it in its screen, as their CSS writes it (Create component, Q3).
      if (m.sheets && typeof m.sheets === "object") tokens.load(m.sheets);
      const el = find(m.id), unread = tokens.unread();
      if (!el || unread.length) return send({ type: "inherited", seq: m.seq, values: null, need: unread.slice(0, 20) });
      send({ type: "inherited", seq: m.seq, values: tokens.inherited(el, m.props || []), need: [] });
    } else if (m.type === "dress") {
      // What the screen's own styles gave a layer, for a paste into another file (tokenResolver, dress). ids: its elements, in its markup's order.
      if (m.sheets && typeof m.sheets === "object") tokens.load(m.sheets);
      const el = find(m.id), unread = tokens.unread();
      if (!el || unread.length) return send({ type: "dress", seq: m.seq, made: null, need: unread.slice(0, 20) });
      const by = new Map([el, ...el.querySelectorAll("[data-bk-id]")].map((n) => [n.getAttribute("data-bk-id"), n]));
      let made = null;
      try { made = tokens.dress(el, m.ids.map((id) => by.get(id) || null), m.props || [], m.theme || "", m.time); } catch {}
      send({ type: "dress", seq: m.seq, made, need: [] });
    } else if (m.type === "knows") {
      // What this screen has of what a layer from another file had, where it goes (tokenResolver, knows).
      if (m.sheets && typeof m.sheets === "object") tokens.load(m.sheets);
      const el = m.id ? find(m.id) : null, unread = tokens.unread();
      if ((m.id && !el) || unread.length) return send({ type: "knows", seq: m.seq, made: null, need: unread.slice(0, 20) });
      let made = null;
      try { made = tokens.knows(el, m.names || [], m.layers || [], m.theme || ""); } catch {}
      send({ type: "knows", seq: m.seq, made, need: [] });
    } else if (m.type === "restyled") {
      // Whether this screen's own styles change how a layer just pasted looks (tokenResolver, restyled).
      if (m.sheets && typeof m.sheets === "object") tokens.load(m.sheets);
      const el = find(m.id), unread = tokens.unread();
      if (!el || unread.length) return send({ type: "restyled", seq: m.seq, made: null, need: unread.slice(0, 20) });
      let changed = null;
      try { changed = tokens.restyled(el, m.gave || [], m.props || [], m.time); } catch {}
      send({ type: "restyled", seq: m.seq, made: { changed }, need: [] });
    } else if (m.type === "written") {
      // What one layer's own CSS in force writes, as written (tokens.written): “Use on” a labelled placeholder keeps a size as written.
      if (m.sheets && typeof m.sheets === "object") tokens.load(m.sheets);
      const el = find(m.id), unread = tokens.unread();
      if (!el || unread.length) return send({ type: "written", seq: m.seq, values: null, need: unread.slice(0, 20) });
      send({ type: "written", seq: m.seq, values: tokens.written(el, m.props || []), need: [] });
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
      // Which sides of its margin are auto: the style in force gives the room they take in px, not the word (Design's Margin). Only read.
      const typed = el.computedStyleMap?.(), marginAuto = ["top", "right", "bottom", "left"].filter((s) => String(typed?.get(`margin-${s}`) ?? "") === "auto");
      const sized = (w) => {
        const now = w ? r.width : r.height, prop = w ? "width" : "height", dim = (b) => (w ? b.width : b.height);
        const fit = dim(trial(prop, "fit-content")), auto = dim(trial(prop, "auto"));
        const near = (a, b) => Math.abs(a - b) < 0.5, main = flex && w === row;
        // Set in px, it is Fixed, whatever its content would give (V3): a picture at its own proportions measures the same either way.
        if (/^[\d.]+px$/.test(String(typed?.get(prop) ?? "")) && (abs || !main || !(parseFloat(cs.flexGrow) > 0))) return "fixed";
        if (abs) return near(now, fit) || near(now, dim(trial(prop, "max-content"))) ? "hug" : "fixed"; // max-content: what Absolute writes to keep a hug (Q1)
        if (main && parseFloat(cs.flexGrow) > 0) return "fill";
        if (!main && near(now, auto) && auto > fit + 0.5) return "fill";
        return near(now, fit) ? "hug" : "fixed";
      };
      const colors = [], seen = new Set(), clear = (v) => !v || v === "transparent" || /^rgba\(.*,\s*0\)$/.test(v);
      const add = (node, prop, v) => { if (clear(v) || colors.length >= 400) return; colors.push([node.getAttribute("data-bk-id") || addr(node), prop, v]); }; // a drawn part's by its address (C15)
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
      // Whether its classes draw a side of a border, its own border declarations taken off for a moment and put back as the
      // attribute's text in this same call, as the trials above (C8): Design's − writes border: none then, else takes only the
      // layer's own declarations away.
      const classStroke = (() => {
        const was = el.getAttribute("style");
        el.style.removeProperty("border");
        const c = getComputedStyle(el), on = ["top", "right", "bottom", "left"].some((s) => parseFloat(c.getPropertyValue(`border-${s}-width`)) > 0 && !/^(none|hidden)$/.test(c.getPropertyValue(`border-${s}-style`).trim()));
        el.setAttribute("style", was ?? ""); if (was === null) el.removeAttribute("style");
        return on;
      })();
      // Whether something around it turns, flips or scales it: a px it is moved by is then no px on the screen (canvas.js, went).
      const askew = (() => {
        for (let n = par; n; n = n.parentElement) {
          const c = getComputedStyle(n);
          if (["rotate", "scale"].some((p) => !/^(none|1)?$/.test(c.getPropertyValue(p))) || !/^(none|matrix\(1, 0, 0, 1, .*\))?$/.test(c.transform) || !/^(1|normal)?$/.test(c.zoom ?? "")) return true;
        }
        return false;
      })();
      // A layer that sizes its content box: what its padding and border add, so a size typed for the drawn box can be written for it.
      const edge = (a, b) => (cs.boxSizing === "content-box" ? ["padding", "border"].reduce((n, k) => n + (parseFloat(cs.getPropertyValue(k === "border" ? `border-${a}-width` : `padding-${a}`)) || 0) + (parseFloat(cs.getPropertyValue(k === "border" ? `border-${b}-width` : `padding-${b}`)) || 0), 0) : 0);
      send({ type: "inspect", seq: m.seq, data: { x: o.x - pr.x - (par ? par.clientLeft : 0), y: o.y - pr.y - (par ? par.clientTop : 0), w: o.width, h: o.height, bx: edge("left", "right"), by: edge("top", "bottom"),
        pw: par ? par.clientWidth : 0, ph: par ? par.clientHeight : 0, parentPosition: pcs ? pcs.position : "static", cH: abs ? anchor("left", "right") : "start", cV: abs ? anchor("top", "bottom") : "start",
        parent: pcs ? (flex ? (row ? "row" : "column") : grid ? "grid" : "block") : "none", position: cs.position, askew, sizeW: sized(true), marginAuto, sizeH: sized(false), colors, classStroke } });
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
  };
  // Last: the script element goes, and the token with it (item BK).
  if (self) self.remove();
}

// An emptied text is 0 px tall, so it could not be hovered or pressed on the canvas. In the frame's copy only, it
// keeps one line of its own height (a zero-width space after it, in its own font), and an inline one an em of width too.
// Under :where(), so the design system's own rules win; the saved markup never has any of it. (lead, 2026-12-06)
const EMPTY_TEXT = ':where([data-bk-empty])::after { content: "\\200b"; }\n'
  + ":where(span, a, label, b, strong, i, em, u, s, small, sup, sub, mark, code, abbr, cite, q, time):where([data-bk-empty]) { display: inline-block; min-width: 1em; }";

// A screen's own scroll bars are hidden in its frame, as a phone hides them, so a scrollable layer keeps its whole width, and it
// still scrolls by wheel and trackpad. Both engines:
// scrollbar-width for Chrome and newer WebKit, ::-webkit-scrollbar for the Mac app's older WebKit. Important, so a screen's own
// scroll bar rule doesn't bring the room back. In the frame's copy only: no save or export has it (D3, C8).
const NO_SCROLLBARS = "* { scrollbar-width: none !important; }\n::-webkit-scrollbar { display: none !important; width: 0 !important; height: 0 !important; }";

/** Every <noscript> under root swapped for an empty <template>: nothing is shown for either, and :nth-child counts it all the same. Its attributes go with it, but the layer's own id.
 *  The records a save worked out from an instance's layers (app.js, writeOutComponents) are left out of the copy too, so one that stays
 *  on the screen after an undo doesn't cover it: screen.ownRecords holds each as the layer's id, a space and the record, for this page's
 *  time. The screen is the one its layers were just named for (idFor). */
function swapNoscripts(root) {
  const own = idFor.screen?.ownRecords;
  if (own) for (const el of root.querySelectorAll("[data-bk-overrides]")) if (own.has(`${el.getAttribute("data-layer")} ${el.getAttribute("data-bk-overrides")}`)) el.removeAttribute("data-bk-overrides");
  for (const el of root.querySelectorAll("noscript, template")) {
    if (el.localName !== "noscript") { if (el.content) swapNoscripts(el.content); continue; }
    const t = el.ownerDocument.createElement("template"), id = el.getAttribute("data-bk-id");
    if (id) t.setAttribute("data-bk-id", id);
    el.replaceWith(t);
  }
}
/** A frame's text for a screen, or null when it may not be drawn. An error on the way is that screen's alone: it isn't drawn, "unread",
 *  and the other screens and their file go on. Its layers have their ids all the same, so an edit or an undo finds them. */
function textFor(screen, theme, token) {
  try { return frameMarkup(screen, theme, token); } catch (e) {
    const judged = (screen.judged ||= new Map());
    judged.set(theme, { text: null, why: judged.get(theme)?.text === null ? judged.get(theme).why : checkFailed(e) }); // told once, until it can be read again
    for (const el of screen.doc.querySelectorAll("*")) screen.byId.set(idFor(screen, el), el);
    return null;
  }
}
/** Why a screen can't be drawn as it is now (the round check's keys), or null. Reads only (C8). */
export function whyNotDrawn(screen, theme = PROFILE.themes?.values[0] ?? "default") {
  textFor(screen, theme, "");
  return screen.judged.get(theme).why;
}

/** The markup a frame renders: the source, stamped with ids, themed, with the probe; or null when it may not be drawn, for the
 *  code in it (screen.judged says why).
 *  Only the policy, the <base>, the probe and the frame lock are put in after the reading. The answer is kept per theme, for that
 *  very text. */
function frameMarkup(screen, theme, token) {
  const copy = screen.doc.cloneNode(true);
  const a = screen.doc.querySelectorAll("*"), b = copy.querySelectorAll("*");
  screen.byId.clear();
  for (const [at, el] of screen.drawnIds || []) screen.byId.set(at, el); // the drawn parts' addresses (C15; app.js, withDrawn): read again once this copy has run
  a.forEach((el, i) => {
    const id = idFor(screen, el);
    screen.byId.set(id, el);
    if (!screen.host && isShellScript(el)) return; // the system's own script is known by its exact tag, so it gets no id; it is no layer
    b[i].setAttribute("data-bk-id", id);
    if (!el.textContent.trim() && isText(el)) b[i].setAttribute("data-bk-empty", ""); // a text emptied by hand: see EMPTY_TEXT
  });
  // A file's own picture named relative (assets/<name>, ./assets/<name>) would resolve against the <base> below to no route: in
  // this copy only it names /_asset/<name>, so it draws; the screen's source and its file keep what they say (C8).
  assetPaths(copy);
  const root = copy.documentElement;
  if (PROFILE.themes) root.setAttribute(PROFILE.themes.attr, theme);
  for (const [name, value] of Object.entries(DEVICE.rootStyle)) root.style.setProperty(name, value);
  swapNoscripts(copy); // a frame never shows what a <noscript> holds
  // A design system's component on the canvas (app.js, the component host): its system's sheets and script go in where the probe
  // will be (its tag stands there meanwhile), before the preview page's own head, and its theme and notes on the copy, as the
  // system's own preview draws it (system-editor.js, frameHeadFor; D2). A file's screen has none, and its frame is as before.
  const script = copy.createElement("script");
  copy.head.prepend(script);
  const own = typeof screen.frameHead === "function" ? screen.frameHead(copy, script) || [] : []; // the system's own stylesheet and script, there
  script.remove();
  // A profile may swap links for local ones (a web font for Baker's bundled copy), so the frame
  // makes no outside request. Only this rendered copy changes; the screen file keeps its own shell.
  for (const link of copy.querySelectorAll("link[href]")) if (PROFILE.dropLinks.some((part) => link.getAttribute("href").includes(part))) link.remove();
  if (PROFILE.fontCss) {
    const font = copy.createElement("link");
    font.rel = "stylesheet"; font.href = PROFILE.fontCss;
    copy.head.append(font);
  }
  if (copy.querySelector("[data-bk-empty]")) copy.head.append(Object.assign(copy.createElement("style"), { textContent: EMPTY_TEXT }));
  copy.head.append(Object.assign(copy.createElement("style"), { textContent: NO_SCROLLBARS })); // last in the head: no scroll bar takes room
  const text = `<!doctype html>\n${root.outerHTML}`, judged = (screen.judged ||= new Map());
  if (judged.get(theme)?.text !== text) { const why = drawnRuns(text, { allowShellScript: !screen.host, own: own.map((el) => el.outerHTML) }); judged.set(theme, { text, why: why.length ? why : null }); }
  if (judged.get(theme).why) return null;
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
  // The probe is the head-first script (item BK, the BK pass): right after <base>, before the screen's own head, so it runs
  // before any script of the screen's. It holds the token, takes the port, says "ready", guards the form methods (guard) and
  // the fragment-only history calls (fragmentHistory), then removes itself. Nothing of it is in the screen's source (D3).
  script.textContent = `(${probe})(${JSON.stringify(token)}, ${JSON.stringify(location.origin)}, (${tokenResolver})(), ${LAYOUT_KIT || "null"}, ${linkOf}, ${guard}, ${fragmentHistory}, ${blankFrames});`;
  base.after(script);
  return locked(`<!doctype html>\n${root.outerHTML}`); // the frame lock runs first of all, and leaves nothing of itself in the page
}

const live = new Map(); // contentWindow → frame
// ── A screen that tries to leave ──
// The page's policy (frame-src 'none') refuses a frame's own navigation: a script setting location, a <meta refresh>. Chrome
// then puts its own error page in the frame, and the frame fires a load Baker did not cause; WebKit keeps the screen and fires
// none. The page gets a securitypolicyviolation for frame-src, and it names no frame: its target is the document, and every
// screen's sourceFile is about:srcdoc. So a frame whose load came while it had no drawing pending, within 1000 ms either side of
// such a violation, is the frame refused, and it is drawn again from its markup (renderFrame: nothing is written, C8). Each
// violation is told, those within 400 ms of the first together: { frames } found, or unnamed when none was (WebKit), once the
// batch is closed and each violation in it has had its 1000 ms to be found. A frame found later is told on its own.
// At most one redraw a frame in 10 s (Canvas's review, 2026-12-16): a screen that navigates on every load would otherwise be
// drawn again, refused and drawn again without end. Past that, the frame is stuck: the page covers it with Baker's own still card
// instead of the browser's page, and it is still told. Any redraw of a stuck frame
// (Show again, an edit) counts as its redraw (drawn), so a screen that tries again within 10 s is covered again at once.
// A violation with no frame of Baker's found, but with a load of another frame in its window (a design system page's preview,
// in Chrome), is that frame's: it is not told here as unnamed. blockWatch is the rule alone, given its clock, so it can be
// driven without a page.
// Two more kinds are told through it (frameblock-formleft-design.md, the ux rulings and Canvas's clearance, 2026-12-17), each
// batched as a refusal is (400 ms) and never mixed with another kind in one telling ({ frames, unnamed: false, kind }):
// - "form": a screen's own form submit, refused by the sandbox with no event (guard). Nothing navigated, so nothing is drawn
//   again and nothing counts toward the 10 s.
// - "reload": a screen that loaded itself again (its document said "ready" twice with one token from one window; heard). A
//   reload is never refused, so it isn't told; it shares the 10 s with a redraw instead: the first in 10 s is the frame's one
//   (it drew itself afresh, so Baker draws nothing), and another within them is a loop: the frame is stuck, and told.
// - "blank": a page embedded in the screen shows nothing (blankFrames). Nothing is drawn again; frame.blankAt is the layer that holds
//   it, by its id, or "".
const BLOCK_NEAR = 1000, BLOCK_BATCH = 400, BLOCK_AGAIN = 10000;
function blockWatch({ now, later, redraw, tell, reload }) {
  let loads = [], refusals = [], others = [], batch = null;
  const redrawnAt = new WeakMap(); // frame → when it was last drawn again
  const nettedAt = new WeakMap(); // frame → the same, when the net drew it (mayNet)
  const kinds = new Map(); // kind → the frames of its batch still open
  const tellKind = (kind, frame) => {
    if (!kinds.has(kind)) { const frames = new Set(); kinds.set(kind, frames); later(() => { kinds.delete(kind); tell({ frames: [...frames], unnamed: false, kind }); }, BLOCK_BATCH); }
    kinds.get(kind).add(frame);
  };
  const recent = (at) => { loads = loads.filter((l) => at - l.at <= BLOCK_NEAR); refusals = refusals.filter((r) => at - r.at <= BLOCK_NEAR); others = others.filter((t) => at - t <= BLOCK_NEAR); };
  const give = (b) => {
    if (b.given) return;
    b.given = true;
    const unnamed = !b.frames.size && b.refusals.some((r) => !r.found && !r.elsewhere);
    if (b.frames.size || unnamed) tell({ frames: [...b.frames], unnamed });
  };
  const close = (b) => {
    if (batch === b) batch = null;
    const wait = Math.max(0, ...b.refusals.filter((r) => !r.found).map((r) => r.at + BLOCK_NEAR + 1 - now())); // + 1: a load at the window's last ms is still found first
    if (wait > 0) later(() => give(b), wait); else give(b);
  };
  const found = (r, frame) => {
    const at = now(), last = redrawnAt.get(frame), again = last === undefined || at - last >= BLOCK_AGAIN;
    r.found = true;
    if (again) redrawnAt.set(frame, at);
    redraw(frame, again);
    if (r.batch.given) tell({ frames: [frame], unnamed: false }); else r.batch.frames.add(frame);
  };
  return {
    refused() {
      const at = now();
      recent(at);
      if (!batch || at - batch.first > BLOCK_BATCH) { const b = (batch = { first: at, refusals: [], frames: new Set(), given: false }); later(() => close(b), BLOCK_BATCH); }
      const r = { at, found: false, elsewhere: others.length > 0, batch };
      batch.refusals.push(r); refusals.push(r);
      for (const l of loads.splice(0)) found(r, l.frame);
    },
    loaded(frame) {
      const at = now();
      recent(at);
      const r = refusals.find((x) => !x.found) || refusals[refusals.length - 1];
      if (r) found(r, frame); else loads.push({ frame, at });
    },
    /** Baker drew the frame again for its own reasons while it was stuck: its 10 s start now. */
    drawn(frame) { redrawnAt.set(frame, now()); },
    /** May the net draw the frame again (net)? Not in the 10 s of a screen that left or reloaded. The net's redraw counts as the frame's one
     *  in 10 s for those; for the net itself it doesn't, or a second burst of redraws within them would leave the frame as it is. */
    mayNet(frame) {
      const at = now(), last = redrawnAt.get(frame);
      if (last !== undefined && last !== nettedAt.get(frame) && at - last < BLOCK_AGAIN) return false;
      redrawnAt.set(frame, at); nettedAt.set(frame, at);
      return true;
    },
    /** The frame's screen loaded itself again: its one redraw in 10 s, or a loop (reload(frame, false), and told). */
    reloaded(frame) {
      const at = now(), last = redrawnAt.get(frame), again = last === undefined || at - last >= BLOCK_AGAIN;
      if (again) redrawnAt.set(frame, at);
      reload(frame, again);
      if (!again) tellKind("reload", frame);
    },
    /** The frame's screen tried to send a form. */
    form(frame) { tellKind("form", frame); },
    /** A page embedded in the frame's screen shows nothing. */
    blank(frame) { tellKind("blank", frame); },
    /** A frame that isn't Baker's screen frame loaded (a preview of a design system's page, Chrome's error page in one). */
    other() {
      const at = now();
      recent(at);
      others.push(at);
      for (const r of refusals) r.elsewhere = true;
    },
  };
}
// The page's side of it: what is done before a frame is drawn again (before(frame) → true when the page draws it itself; asked
// even past the 10 s, so a text being edited still ends), what is told (told({ frames, unnamed })), and stuck(frame), called
// each time frame.stuck changes: set when the 10 s refuse a redraw, cleared when a redraw of it has loaded (renderFrame). A frame layoutOfFile
// made (under its inert holder) or no longer in the page is neither drawn again nor told: its question times out as before. A
// frame in a view not on show (the canvas behind a design system's page, a dashboard thumbnail behind a file) is drawn again
// but not told: each view speaks only for its own frames.
const blockSide = { before: () => false, told: () => {}, stuck: () => {}, busy: () => false }; // busy: a layer is being dragged live: the net waits (net)
const gone = (frame) => !frame.iframe.isConnected || !!frame.iframe.closest("[inert]");
const unseen = (frame) => gone(frame) || !frame.iframe.getClientRects().length;
const screenFrames = new WeakSet(); // the iframes createFrame made
let blocks = null; // made, with its listeners, by the first frame
// A frame is found by its token, then its window (Canvas's clearance 4): a message sent while the frame's first document loads
// comes before that load, which is when live learns its window, and was lost. The token moves with renderFrame and goes with
// destroyFrame.
const byToken = new Map(); // token → frame
/** A "ready" (by the window, its token and window checked) or a "form" (over the frame's port) from a frame's document (the probe,
 *  first in its head).
 *  Readies are counted per token and window (Canvas's clearance 3): the first is a document Baker drew (each drawing has a new
 *  token), or the iframe put back in the page (a new window, the same token: canvas.js and dashboard.js move frames); a second
 *  from both is the screen loaded again by itself. A parked frame runs nothing: what its last document said late is not heard. */
function heard(frame, type, source) {
  if (frame.parked) return;
  if (type === "form") return void blocks?.form(frame);
  if (type === "blank") return void blocks?.blank(frame);
  const r = frame.ready;
  if (r && r.token === frame.token && r.source === source) return void blocks?.reloaded(frame);
  frame.ready = { token: frame.token, source };
}
// A frame stuck by its reloads goes on reloading while hidden, so it is parked on a page that runs nothing. Its load is Baker's
// but no drawing's: neither a stray load nor a document to check or read (createFrame, drawingUntilLoad). Show again
// (renderFrame) draws the screen once more.
const PARKED = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'">`;
function park(frame) { frame.parked = true; unport(frame); frame.iframe.setAttribute("data-probe-wait", ""); frame.iframe.srcdoc = PARKED; } // a parked page has no probe: no pointer
// The bridge key (item BK; owner, 2026-12-17): each document the probe says "ready" for is sent one MessageChannel port, by the
// window, with its token; the probe's first listener takes it and stops it, so no screen script sees it, and from then on the
// bridge's traffic goes over that port both ways. A message sent to the frame before its port is there waits (outbox), and goes
// in order once it is. A new drawing, a park or the frame's end closes the port: what the old document says is not heard.
// What comes over the port is handed to the page's own message listener as an event of the page's making (relay), from the
// frame's window: one listener validates all of it, as before, and the page's own hooks (the checks') see it where they did.
// An event the page makes is never trusted (isTrusted false); one a frame posts is: the listener takes only "ready" from those.
function connect(frame, source) {
  unport(frame, true);
  const { port1, port2 } = new MessageChannel();
  frame.port = port1;
  port1.onmessage = (e) => { const from = frame.iframe.contentWindow; if (frame.port === port1 && from) dispatchEvent(new MessageEvent("message", { data: e.data, origin: "null", source: from })); };
  source.postMessage({ bk: frame.token, type: "port" }, "*", [port2]);
  for (const m of (frame.outbox || []).splice(0)) port1.postMessage(m);
  if (frame.heldTap) sendTap(frame); // after "play", which waited in the outbox
}
/** Close the frame's port; its waiting messages go too, unless keep (a document of the same drawing gets them: put back, or
 *  loaded again). A question waiting is asked again by renderFrame. */
function unport(frame, keep = false) {
  frame.port?.close();
  frame.port = null;
  if (!keep) frame.outbox = [];
}
/** Send to the frame's document over its port, or once its port is there. An iframe with no document (not in the page) is
 *  sent nothing, as before. */
function toFrame(frame, m) {
  if (!frame.iframe.contentWindow) return;
  if (frame.port) return frame.port.postMessage(m);
  if ((frame.outbox ||= []).length < 500) frame.outbox.push(m);
}
function watchBlocks(iframe) {
  screenFrames.add(iframe);
  if (blocks) return blocks;
  blocks = blockWatch({ now: () => performance.now(), later: (fn, ms) => setTimeout(fn, ms),
    redraw: (frame, again) => {
      if (gone(frame)) return;
      if (!again && !frame.stuck) { frame.stuck = true; blockSide.stuck(frame); } // first, so an edit's redraw that before() makes lifts it
      if (!blockSide.before(frame) && again) renderFrame(frame);
    },
    // A reload: a text being edited is written first, as for a refusal (its words came with each change; its document is gone).
    // The first in 10 s drew the screen afresh by itself: no renderFrame, and its drawn parts are read again (C15), unless the
    // edit's redraw does both. A loop: stuck, then parked. Nothing is written (C8).
    reload: (frame, again) => {
      if (gone(frame)) return;
      const drew = blockSide.before(frame);
      if (again) { if (!drew) drawnHook?.(frame); return; }
      frame.stuck = "reload"; blockSide.stuck(frame);
      park(frame);
    },
    tell: ({ frames, unnamed, kind = "leave" }) => { const shown = frames.filter((f) => !unseen(f)); if (shown.length || unnamed) blockSide.told({ frames: shown, unnamed, kind }); } });
  document.addEventListener("securitypolicyviolation", (e) => { if (/^frame-src\b/.test(e.effectiveDirective || e.violatedDirective || "")) blocks.refused(); });
  document.addEventListener("load", (e) => { if (e.target?.localName === "iframe" && !screenFrames.has(e.target)) blocks.other(); }, true); // a frame's load reaches the page only on the way down
  return blocks;
}
/** How the page hears of a screen that tried to leave: { before(frame) → true if the page draws it again itself (a text being
 *  edited, written first), told({ frames, unnamed, kind }), stuck(frame) → frame.stuck changed: cover it, or show it again }. frames: those found, on show, each once (a screen may have several);
 *  unnamed: a refusal no frame was found for (WebKit); kind: "leave", "form", "reload" or "blank". frame.stuck: true (it keeps trying
 *  to leave), "reload" (it keeps reloading), "code" (it may not be drawn, frame.why: draw), or false. */
export function onFrameBlocked(side) { Object.assign(blockSide, side); }
const waiting = new Map(); // seq → { frame, resolve, props, post, timer, posts }
let seq = 0;
// While a frame's document is being replaced, a message posted to it reaches neither document: the old one is unloading and
// the new one's probe is not listening yet (qa trace, 2026-12-07: the rects question asked right after a press ended a text
// edit was never received, and the press waited out its 1 s). So a frame being drawn has `drawing`, a promise of its new
// document's load (or of 8 s, as renderFrame gives up), and what is said to it waits for that.
//
// A frame whose drawing hasn't loaded in those 8 s (renderFrame's limit, its why “no load”) is not loaded: frame.unloaded
// (canvas-free-variants-spec.md §1; item 1 of “Free instances and variants”). None of its layers can be read, so the page
// points at it and selects it whole (C1) and says why (F6). It stops being so at its first load. A frame drawn again since,
// let go, parked, stuck (its card says why), or not in the page (layoutOfFile's inert holder too) is none of it. The page hears
// each change (onFrameUnloaded). Nothing is written (C8).
function drawingUntilLoad(frame) {
  const token = frame.token;
  const done = new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve();
      if (frame.token === token && byToken.get(token) === frame && !frame.letGo && !frame.parked && (!frame.stuck || frame.stuck === "code") && !frame.unloaded && !gone(frame)) { if (frame.stuck) uncover(frame); frame.unloaded = true; unloadHook?.(frame); } // covered for its code, and drawn since: no longer covered
    }, 8000);
    frame.iframe.addEventListener("load", () => { clearTimeout(timer); resolve(); if (frame.unloaded) { frame.unloaded = false; unloadHook?.(frame); } }, { once: true });
  });
  frame.drawing = done;
  done.then(() => { if (frame.drawing === done) { frame.drawing = null; if (!frame.parked) { checkLater(frame); drawnHook?.(frame); } } }); // the latest document is in: its check is due, and its drawn parts are read again (C15); a parked frame's page has neither
}
// The net: a document has loaded and the frame's own token has said no "ready" in 0.9 s, so the frame shows some other
// document and can't be asked. It is drawn again from its source, once: the drawing the net makes has no net of its own, so
// nothing loops. Measured in WebKit (2026-12-26, check-frame-ready.mjs, 3 rounds): 12 frames redrawn together 12 times 33 ms apart left 3, 1 and
// 1 of them on the burst's first picture and never answering; with the net none, and it acted 7 times there. Never seen in Chrome.
// "ready" is said from the head, before the screen is parsed (probe), so a slow screen has said it long before its load. While a text is
// edited in the frame, a layer is dragged live (blockSide.busy: its preview is only in the document), or within the 10 s of a screen
// that left or reloaded (L3, mayNet), it looks again 0.9 s later instead. Not in Play and focus (onGo), nor once it was drawn again
// meanwhile (that one's load has a net); nor a frame stuck or parked (its card is the rule there), let go or out of the page; nor one
// made with another design system or device than the one in use now (frameCurrent: a dashboard thumbnail, made while the editor's was put
// aside), which would be drawn again with the wrong one. Nothing is written (C8).
// The 0.9 s is time the page could have heard an answer in: nine looks 100 ms apart, and one that comes over 50 ms late doesn't count,
// since the page was busy and the "ready" may wait behind it. With 12 screens of 60 KB and an arrow held (WebKit, 2026-12-26,
// check-frame-real.mjs) one timer of 1 s came 242 to 4911 ms late, 7 times, and the frame's own "ready" 1 to 40 ms after it. A
// newer drawing starts the count again, at its load. Nothing the page can hear tells a stuck frame from a slow one for sure: in both
// an older document has said "ready" and loaded, while the newer one is on its way or lost.
// The order the two came in did differ, in the 24 cases logged (9 stuck, 15 slow); why isn't known, so nothing rests on it.
// Nine and not ten: a question asked while the frame was being drawn gives up 1 s after the load (ask), and ten looks end just after that. The
// net has to come first, so that the question is asked again of the new document (renderFrame). On a busy page it can still come after.
function net(frame, looks = 9) {
  clearTimeout(frame.net);
  const token = frame.token, due = performance.now() + 100;
  frame.net = setTimeout(() => {
    if (frame.token !== token || frame.ready?.token === token || frame.netted === token) return;
    if (performance.now() - due > 50) return net(frame, looks);
    if (looks > 1) return net(frame, looks - 1);
    if (frame.onGo || frame.stuck || frame.parked || frame.letGo || gone(frame) || !frameCurrent(frame)) return;
    if (frame.onText || blockSide.busy() || !blocks.mayNet(frame)) return net(frame);
    window.__framesNetted = (window.__framesNetted || 0) + 1; // counted so the checks can see it
    renderFrame(frame);
    frame.netted = frame.token;
  }, 100);
}
let unloadHook = null; // the page's (onFrameUnloaded)
// The parts a design system's script draws (C15): the page reads them each time a frame's document is in (onFrameDrawn).
let drawnHook = null;
export const onFrameDrawn = (fn) => { drawnHook = fn; };
// A frame's not-loaded state changed (drawingUntilLoad): fn(frame), frame.unloaded true or false.
export const onFrameUnloaded = (fn) => { unloadHook = fn; };
/** The parts the screen's script drew in this frame, as plain data (drawn.js, cleanDrawn); null if it did not answer. */
export const drawnOf = (frame) => ask(frame, { type: "drawn" }, 2000);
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
  // renders: how often it was drawn again, a number from the start: canvas.js reckons with it (went), and an arrow held is often the first thing that
  // draws a frame again.
  const frame = { screen, theme, iframe, token, made: madeWith(), renders: 0 };
  byToken.set(token, frame);
  iframe.addEventListener("load", () => live.set(iframe.contentWindow, frame));
  const watch = watchBlocks(iframe);
  iframe.addEventListener("load", () => { if (!frame.drawing && !frame.parked) watch.loaded(frame); }); // a load Baker did not cause: before drawingUntilLoad's own listener, so its drawing is still set; a parked page's is Baker's
  iframe.addEventListener("load", () => net(frame));
  drawingUntilLoad(frame);
  // Until its document's probe says "ready", a frame takes no pointer, so a drag from outside never lands on a document with no
  // probe (the blank one before the screen's, which the page can't reach: the frame is sandboxed) and opens in Baker's window
  // (the owner's Mac test, 2026-12-21). The pointer goes to the page meanwhile, where every outside drag is marked.
  iframe.setAttribute("data-probe-wait", "");
  draw(frame, true);
  return frame;
}

/** Give a frame its document: the one place a screen becomes one, for a new frame (fresh) and for one drawn again, so for every way a
 *  screen is shown (the canvas, focus and Play, a shared link, a design system's canvas, the thumbnails and the update's review). A
 *  screen that may not be drawn (textFor) is not: its frame is stuck, "code", with why, on the parked page, until a draw that
 *  passes has loaded. Its layers got their ids all the same, so an edit or an undo finds them. frame.by: what covered it, "fill"
 *  (an open put a component's code in: app.js, holdFilled), "change", or "none" (it couldn't be checked, and nothing was changed). fresh: said once the page has placed the frame. */
function draw(frame, fresh = false) {
  const { screen } = frame, text = textFor(screen, frame.theme, frame.token);
  if (text !== null) { screen.codeBy = null; screen.changed = false; frame.iframe.srcdoc = text; return; }
  if (!screen.codeBy || screen.codeBy === "none") screen.codeBy = screen.filledWith && serialize(screen) === screen.filledWith ? "fill" : screen.changed || !unchecked(screen.judged.get(frame.theme).why) ? "change" : "none";
  Object.assign(frame, { why: screen.judged.get(frame.theme).why, by: screen.codeBy, stuck: "code" });
  park(frame);
  if (fresh) queueMicrotask(() => { if (!frame.letGo) blockSide.stuck(frame); }); else blockSide.stuck(frame);
}
/** A covered frame shown again: what covered it is over. */
function uncover(frame) { frame.stuck = false; frame.why = frame.by = null; blockSide.stuck(frame); }

/** Render the frame again from its (edited) source. Resolves when it has loaded. */
export function renderFrame(frame) {
  return new Promise((resolve) => {
    // A frame destroyFrame let go (its file closed) has no document coming, and nothing failed: the render ends at once, as a
    // load does, never counted or named. So does one waiting when destroyFrame comes (Shell's check-all on 6567ef2: given up,
    // “not in the page” after 8 s, as the run left the editor). Its callers take it as a render done (F6: nothing to say).
    if (frame.letGo) return resolve();
    // A frame that never reports its load (removed meanwhile, or superseded by a newer render)
    // must not hold up editing: give up waiting after a while. Counted so the checks can see it, and each one noted with its
    // screen's file, theme and why, as far as the page can tell (window.__renderGivenUp, at most 20): read by the checks only,
    // written nowhere and sent nowhere (C8; suite48 and suite51 gave up once, unnamed).
    const n = frame.renders = (frame.renders || 0) + 1, from = performance.now();
    const timer = setTimeout(() => {
      frame.renderWaits?.delete(end);
      window.__renderTimeouts = (window.__renderTimeouts || 0) + 1;
      const why = !frame.iframe.isConnected ? "not in the page" : frame.renders !== n ? "drawn again since" : frame.parked ? "parked" : frame.stuck ? "stuck" : !byToken.has(frame.token) ? "let go" : "no load";
      const list = (window.__renderGivenUp ||= []); if (list.length < 20) list.push({ file: frame.screen?.file ?? null, theme: frame.theme ?? null, why, renders: frame.renders, after: Math.round(performance.now() - from), hidden: document.hidden });
      resolve();
    }, 8000);
    const end = () => { clearTimeout(timer); frame.renderWaits?.delete(end); resolve(); };
    (frame.renderWaits ||= new Set()).add(end); // what destroyFrame ends
    frame.iframe.addEventListener("load", end, { once: true });
    // A stuck frame (Addendum 1, A3): this redraw is its one in 10 s, and it stays covered until the new document has loaded.
    // One stuck because it may not be drawn never tried to leave, so its redraw counts toward nothing; parked again, it stays stuck.
    if (frame.stuck) { if (frame.stuck !== "code") blocks?.drawn(frame); frame.iframe.addEventListener("load", () => { if (frame.stuck && !frame.parked) uncover(frame); }, { once: true }); }
    frame.parked = false; // a parked frame's screen is drawn again (Show again, an edit)
    unport(frame); // the new document gets a port of its own when it says "ready"
    byToken.delete(frame.token);
    frame.token = crypto.randomUUID(); // replies from the previous document no longer match
    byToken.set(frame.token, frame);
    frame.made = madeWith();
    drawingUntilLoad(frame);
    frame.iframe.setAttribute("data-probe-wait", ""); // no pointer until the new document's probe says "ready" (createFrame)
    draw(frame);
    // A question the previous document had not answered is asked again of this one, once it is there.
    for (const w of waiting.values()) if (w.frame === frame) w.post();
  });
}

const idFor = (screen, el) => {
  idFor.screen = screen; // the last one asked about: swapNoscripts
  let id = screen.ids.get(el);
  if (!id) screen.ids.set(el, (id = String(screen.next++)));
  return id;
};

/** The element's markup with every element's id written in, so a restore keeps identities. shows (app.js): which version of its
 *  component an instance shows, written in too and handed back at the restore (shown), on the element itself when it is a part of one;
 *  null for any other element. */
export function snapshot(screen, el) {
  const copy = el.cloneNode(true);
  const a = [el, ...el.querySelectorAll("*")], b = [copy, ...copy.querySelectorAll("*")];
  a.forEach((n, i) => { b[i].setAttribute("data-bk-id", idFor(screen, n)); const shows = snapshot.shows?.(screen, n, !i) ?? null; if (shows !== null) b[i].setAttribute("data-bk-shows", shows); });
  return copy.outerHTML;
}

/** Replace the source element `id` with a snapshot of it. Returns the new element; the screen's own <body> or <head> stays itself, its
 *  attributes and what it holds put back into it: a template drops either tag, so ⌘Z left its first child in its place, the rest
 *  lost, or threw when it held none (2026-12-24; as putBackInPlace in app.js). */
export function restoreElement(screen, id, html) {
  const old = [...screen.doc.querySelectorAll("*")].find((n) => screen.ids.get(n) === id);
  if (!old) throw new Error(`Element ${id} is no longer in ${screen.file}`);
  const t = screen.doc.createElement("template");
  const own = /^<(?:body|head)(?=[\s>])/i.test(html);
  t.innerHTML = own ? html.replace(/^<\w+/, "<div").replace(/<\/\w+>$/, "</div>") : html;
  const el = t.content.firstElementChild, shows = [];
  for (const n of [el, ...el.querySelectorAll("[data-bk-id]")]) {
    screen.ids.set(n, n.getAttribute("data-bk-id"));
    n.removeAttribute("data-bk-id");
    if (n.hasAttribute("data-bk-shows")) { shows.push([n, n.getAttribute("data-bk-shows")]); n.removeAttribute("data-bk-shows"); }
  }
  if (own) {
    for (const a of [...old.attributes]) old.removeAttribute(a.name);
    for (const a of [...el.attributes]) old.setAttribute(a.name, a.value);
    old.replaceChildren(...el.childNodes);
  } else old.replaceWith(el);
  for (const [n, no] of shows) snapshot.shown?.(n, no, screen); // in its place: a part's is the instance's around it
  return own ? old : el;
}

// A tap in focus pressed before the frame's document was ready (it takes no pointer until its probe says "ready", so the press
// reached the page; before that it reached a document not yet playing, which dropped it in silence: F6). The latest one only is
// kept, and given to the frame at its "ready", at the same point, however long that takes; a frame let go (focus left, or the
// screen changed) takes it with it (destroyFrame). The ruling, 2026-12-21; no time limit since check-all on 9daf66b,
// where under a whole run's load "ready" can come more than a second after the tap.
export function holdTap(frame, x, y) {
  if (!finite(x) || !finite(y)) return;
  frame.heldTap = { x, y }; // given at the frame's next "ready" (connect), never to the document it replaces
}
/** A tap the page took for a frame that is ready (its pointer reached the page, not the frame): sent now, behind "play". */
export function tapFrame(frame, x, y) {
  if (finite(x) && finite(y)) toFrame(frame, { bk: frame.token, type: "tap", x, y });
}
function sendTap(frame) {
  const t = frame.heldTap;
  frame.heldTap = null;
  if (t) toFrame(frame, { bk: frame.token, type: "tap", x: t.x, y: t.y });
}

/** Make a frame playable, as a prototype: a tap on a linked layer calls onGo with what it names (a screen's file without
 *  ".html", or "back"). Asked again on every load, since a new document starts still. */
export function play(frame, onGo, { onMiss = null, onScrolled = null, onEscape = null } = {}) {
  frame.onGo = onGo; frame.onMiss = onMiss; frame.onScrolled = onScrolled; frame.onEscape = onEscape;
  const start = () => toFrame(frame, { bk: frame.token, type: "play" });
  frame.iframe.addEventListener("load", start);
  start();
}

export function destroyFrame(frame) {
  frame.heldTap = null; // a tap held for it is dropped with it (holdTap)
  frame.letGo = true; for (const end of [...(frame.renderWaits || [])]) end(); // a render waiting for its load ends now, uncounted (renderFrame)
  clearTimeout(frame.net); // nothing left to draw again (net)
  clearTimeout(checks.get(frame)?.timer); checks.delete(frame); settleCheck(frame); // its check is no longer due
  live.delete(frame.iframe.contentWindow);
  byToken.delete(frame.token);
  unport(frame);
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
/** A markup id, or a drawn part's address (C15; drawn.js). */
const idOrAddress = (v) => digits(v) || (typeof v === "string" && ADDRESS.test(v));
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
//  width: the width to lay it out at (item 19, row 4: 360 for a phone file), the file's by default; at another width no canvas frame
//  is used. Drawing it leaves the screen's own marks as they were (codeBy, changed: what a stuck canvas frame says), so reading writes
//  nothing (C8).
export async function layoutOfFile(screens, themes = PROFILE.themes ? PROFILE.themes.values : ["default"], width = DEVICE.width) {
  const jobs = screens.flatMap((screen) => themes.map((theme) => ({ screen, theme })));
  const results = new Array(jobs.length);
  let holder = null, next = 0;
  const one = async ({ screen, theme }) => {
    const shown = width === DEVICE.width && [...live.values()].find((f) => f.screen === screen && f.theme === theme && (f.width ?? DEVICE.width) === width && frameCurrent(f) && f.iframe.isConnected);
    if (shown) return layoutIn(shown);
    if (!holder) {
      holder = document.createElement("div");
      holder.setAttribute("aria-hidden", "true"); holder.inert = true;
      holder.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none;contain:strict;width:0;height:0";
      document.body.append(holder);
    }
    const marks = { codeBy: screen.codeBy, changed: screen.changed }, frame = createFrame(screen, theme);
    Object.assign(screen, marks); frame.width = width; // never taken for another question at another width while it lives
    frame.iframe.style.cssText = `border:0;width:${width}px;height:${DEVICE.height}px`;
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
export function watchLayout(frame, onAnswer, onWide = null) {
  checks.set(frame, { onAnswer, onWide, timer: 0, due: false });
  if (!frame.drawing) checkLater(frame);
}
// A phone file's screens are laid out once more at 360 wide, out of sight (item 19, row 4; the coordinator, 2026-12-26), for what
// runs past the sides of a smaller phone: a document's turn comes after its own check has answered, and after every check due on
// the canvas, the lowest rank of all, never while the canvas moves (held). One frame at a time, made for it and removed after it
// (layoutOfFile). frame → the document (its token) it is due for.
const NARROW = 360;
const wide = new Map();
const phoneFile = () => DEVICE.width > NARROW && DEVICE.width <= 480;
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
  if (!pick) return nextWide();
  if (checkWith.held()) { if (!checkHeld) checkHeld = setTimeout(() => { checkHeld = 0; nextCheck(); }, 100); return; } // asked again once the canvas is still
  const [frame, c] = pick, token = frame.token;
  c.due = false; checking = true;
  let found = null;
  try { found = await layoutIn(frame); } catch { found = null; }
  checking = false;
  window.__layoutRuns = (window.__layoutRuns || 0) + 1; // counted so the checks can see it
  if (checks.get(frame) === c && frame.token === token && !frame.drawing) { checkedAs.set(frame, token); c.onAnswer(found); settleCheck(frame); if (c.onWide && found && phoneFile()) wide.set(frame, token); }
  requestAnimationFrame(() => nextCheck());
}
async function nextWide() {
  let pick = null;
  for (const [frame, token] of wide) {
    const c = checks.get(frame);
    if (!c || frame.token !== token || !frame.iframe.isConnected) { wide.delete(frame); continue; }
    if (!frame.drawing && (!pick || checkWith.rank(frame) < checkWith.rank(pick[0]))) pick = [frame, c, token];
  }
  if (!pick) return;
  // The canvas's own checks first: while one is due soon or a frame draws, or the canvas moves, it is asked again shortly.
  const first = [...checks].some(([frame, c]) => c.timer || (frame.drawing && frame.iframe.isConnected));
  if (first || checkWith.held()) { if (!checkHeld) checkHeld = setTimeout(() => { checkHeld = 0; nextCheck(); }, 100); return; }
  const [frame, c, token] = pick;
  wide.delete(frame); checking = true;
  let found = null;
  try { found = (await layoutOfFile([frame.screen], [frame.theme], NARROW))[0]?.findings ?? null; } catch { found = null; }
  checking = false;
  window.__wideRuns = (window.__wideRuns || 0) + 1; // counted so the checks can see it
  if (checks.get(frame) === c && frame.token === token && !frame.drawing && found) c.onWide(found, NARROW);
  requestAnimationFrame(() => nextCheck());
}

addEventListener("message", (e) => {
  // A sandboxed frame's origin is opaque ("null"), so the sender is identified by its token,
  // then its window (byToken). Everything in the message is validated as plain data before use.
  const m = e.data, frame = m && typeof m.bk === "string" ? byToken.get(m.bk) : undefined;
  if (!frame || e.origin !== "null" || m.bk !== frame.token || e.source !== frame.iframe.contentWindow) return;
  if (m.type === "ready") { // { bk, type } and nothing else; the document gets its port (not when parked, or drawn again by before())
    if (Object.keys(m).length !== 2) return;
    heard(frame, "ready", e.source);
    if (!frame.parked && frame.token === m.bk) { frame.iframe.removeAttribute("data-probe-wait"); connect(frame, e.source); }
    return;
  }
  if (e.isTrusted) return; // posted by the frame's window: only "ready" comes that way (item BK); the rest is relayed from its port
  if (m.type === "form") { if (Object.keys(m).length === 2) heard(frame, "form"); return; } // { bk, type } and nothing else
  if (m.type === "blank") { if (Object.keys(m).length === 3 && (m.at === "" || digits(m.at))) { frame.blankAt = m.at; heard(frame, "blank"); } return; } // { bk, type, at } and nothing else
  if (m.type === "go") { if (frame.onGo && typeof m.to === "string" && /^[a-z0-9][a-z0-9-]{0,80}$/.test(m.to)) frame.onGo(m.to); return; }
  if (m.type === "miss") { const b = cleanBoxes(m.boxes); if (frame.onMiss && b && finite(m.moved) && m.moved >= 0) frame.onMiss(b, m.moved); return; }
  if (m.type === "scrolled") { frame.onScrolled?.(); return; }
  if (m.type === "filedrag") { const d = dragOf(m, ["bk", "type", "phase", "x", "y"], frame.iframe); if (d) fileDrag?.(frame, d.phase, d.x, d.y); return; } // { bk, type, phase, x, y } and nothing else
  if (m.type === "key") { if (m.key === "Escape" && Object.keys(m).length === 3) frame.onEscape?.(); return; } // { bk, type, key } and nothing else
  if (m.type === "copied") { if (Object.keys(m).length === 4 && frame.onText && m.n === frame.editN && (m.t === null || (typeof m.t === "string" && m.t.length <= 200000))) copiedHook?.(frame, m.t); return; } // { bk, type, n, t } and nothing else
  if (m.type === "text") { const t = frame.onText && m.n === frame.editN && cleanText(m); if (t) frame.onText(t); return; }
  // Keys that reached a frame with no text edited (see the probe's keep): the page places them (app.js, its hold).
  if (m.type === "keys") { const k = Object.keys(m).length === 3 && cleanKeys(m.keys); if (k) strayKeys?.(frame, k); return; }
  // The frame ending its editing asks for the keys the page kept for it ("finishing", { bk, type, n }): answered with "late".
  if (m.type === "finishing") { if (Object.keys(m).length === 3 && m.n === frame.editN) toFrame(frame, { bk: frame.token, type: "late", n: m.n, keys: plainKeys(finishingHook?.(frame) || []) }); return; }
  // The frame took the editing: any key that reached the page first has been passed on by now (input goes before this
  // message), so it may press what it got itself.
  if (m.type === "took") { // its "flush" waits while a press that may end its editing is pending (pressPending)
    if (Object.keys(m).length !== 2) return;
    if (frame.pressing) frame.flushDue = true;
    else toFrame(frame, { bk: frame.token, type: "flush" });
    return;
  }
  const w = waiting.get(m.seq);
  if (!w || w.frame !== frame) return;
  waiting.delete(m.seq);
  if (m.type === "hit" && Array.isArray(m.chain) && m.chain.length < 500 && m.chain.every(idOrAddress)) w.resolve(m.chain);
  else if (m.type === "drawn") w.resolve(cleanDrawn(m.parts));
  else if (m.type === "rects" && Array.isArray(m.rects) && m.rects.every((r) => r === null || (Array.isArray(r) && r.length === 4 && r.every(finite)))) w.resolve(m.rects);
  else if (m.type === "boxes" && cleanBoxes(m.boxes)) w.resolve(cleanBoxes(m.boxes));
  else if (m.type === "linkmap") w.resolve(cleanLinkMap(m.links));
  else if (m.type === "layout") w.resolve(cleanLayout(m.found));
  else if (m.type === "measure" && m.data && typeof m.data === "object") w.resolve(cleanMeasure(m.data));
  else if (m.type === "inspect" && m.data && typeof m.data === "object") w.resolve(cleanInspect(m.data));
  else if (/^(styles|landsize)$/.test(m.type) && m.values && typeof m.values === "object") w.resolve(Object.fromEntries((w.props || []).map((p) => [p, typeof m.values[p] === "string" ? m.values[p].slice(0, 200) : ""]))); // only what was asked for, as short strings
  else if (m.type === "fonts" && Array.isArray(m.faces)) w.resolve(m.faces.slice(0, 64).filter((f) => Array.isArray(f) && f.length === 3 && f.every((s) => typeof s === "string" && s.length <= 120))
    .map(([family, weight, style]) => [family.trim().replace(/^(["'])(.*)\1$/, "$2"), weight.trim().slice(0, 20), style.trim().slice(0, 20)])); // [family, weight, style], short strings
  else if (m.type === "ground") w.resolve({ color: typeof m.color === "string" && /^(?:rgba?|color|oklab|oklch|lab|lch)\([\w\s.,%/-]+\)$/i.test(m.color) && m.color.length < 80 ? m.color : "", scheme: ["light", "dark"].includes(m.scheme) ? m.scheme : "" });
  else if (m.type === "tokens") w.resolve(cleanTokens(m, w.props || []));
  else if (m.type === "inherited") w.resolve(cleanInherited(m, w.props || []));
  else if (m.type === "dress") w.resolve({ made: cleanDress(m.made, w.count), need: needed(m) });
  else if (m.type === "knows") w.resolve({ made: cleanKnows(m.made), need: needed(m) });
  else if (m.type === "restyled") w.resolve({ made: [true, false, null].includes(m.made?.changed) ? { changed: m.made.changed } : null, need: needed(m) });
  else if (m.type === "written") w.resolve(cleanInherited(m, w.props || [])); // the same plain data: a short value each property takes, else null
  else if (m.type === "absbox" && Object.keys(m).length === 4 && (m.box === null || (Array.isArray(m.box) && (m.box.length === 6 || m.box.length === 12) && m.box.every(finite)))) w.resolve(m.box && { w: m.box[0], h: m.box[1], absW: m.box[2], absH: m.box[3], mcW: m.box[4], mcH: m.box[5], ...(m.box.length === 12 ? { right: m.box[6] === 1, bottom: m.box[7] === 1, free: { absW: m.box[8], absH: m.box[9], mcW: m.box[10], mcH: m.box[11] } } : {}) }); // { bk, type, seq, box }: send() adds bk
  else if (m.type === "landroom" && Object.keys(m).length === 4 && Array.isArray(m.room) && m.room.length === 12 && m.room.every(finite)) w.resolve(Object.fromEntries(ROOM.map((k, i) => [k, m.room[i]]))); // { bk, type, seq, room }: send() adds bk
  else if (m.type === "shown" && Object.keys(m).length === 4 && (m.shown === true || m.shown === false || m.shown === null)) w.resolve(m.shown); // { bk, type, seq, shown }: send() adds bk
  else if (m.type === "room") w.resolve(cleanRoom(m));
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
  const late = Number.isInteger(m.late) && m.late >= 0 && m.late <= 2000 ? m.late : null; // how many keys handed by "late" it took
  const typed = Number.isInteger(m.typed) && m.typed >= 0 && m.typed <= 1e6 ? m.typed : null; // how many of the keys passed on (typeText) it has pressed
  return { rect, nodes, done: ["esc", "key", "end"].includes(m.done) ? m.done : null, key, late, typed };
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
    frame.passedOn = 0;
    toFrame(frame, { bk: frame.token, type: "edit", n, id, keep: ids, at, typed: plainKeys(typed()) });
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
  // Several at once: what a frame gives back after a blur (finish's rest, stop's giveBack). Until 2026-12-20 exactly one was
  // taken, and such a message was dropped whole. Each item is checked on its own; one that isn't plain data is left out.
  // at: when it was pressed (the probe's stamp). A text item (an input method's commit, a paste) keeps its words.
  const one = (k) => {
    if (!k || typeof k !== "object" || typeof k.k !== "string" || k.k.length > 12) return null;
    const at = Number.isFinite(k.at) ? { at: k.at } : {};
    if (k.k === "text") return typeof k.t === "string" && k.t.length <= 20000 ? { k: "text", t: k.t, ...at } : null;
    if (k.k === "cmd") return typeof k.c === "string" && /^[A-Za-z0-9]{1,20}$/.test(k.c) ? { k: "cmd", c: k.c, s: k.s === true, ...at } : null;
    return { k: k.k, c: typeof k.c === "string" && /^[A-Za-z0-9]{1,20}$/.test(k.c) ? k.c : "", s: k.s === true, a: k.a === true, ...at };
  };
  const out = Array.isArray(keys) ? keys.slice(0, 2000).map(one).filter(Boolean) : [];
  return out.length ? out : null;
};
let strayKeys = null, finishingHook = null, copiedHook = null;
/** Files dragged in over a frame (the probe's "filedrag"): the page raises its catcher over the frames (app.js). */
let fileDrag = null;
const DRAG_PHASES = ["over", "leave", "drop", "end", "move", "key", "began"]; // began: a drag the screen began itself (its probe saw a trusted dragstart)
/** A frame's word about a drag of files, exactly `keys` (a screen's frame: bk, type, phase, x, y; a system's preview: bkPreviewDrag,
 *  phase, x, y), the point a finite number in the frame's pixels. → { phase, x, y } with the point in the window's (the frame
 *  may be scaled), or null. */
export function dragOf(m, keys, iframe) {
  const own = Object.keys(m);
  if (own.length !== keys.length || !keys.every((k) => own.includes(k)) || !DRAG_PHASES.includes(m.phase)) return null;
  if (typeof m.x !== "number" || typeof m.y !== "number" || !Number.isFinite(m.x) || !Number.isFinite(m.y) || Math.abs(m.x) > 1e6 || Math.abs(m.y) > 1e6) return null;
  const r = iframe.getBoundingClientRect(), k = r.width / (iframe.clientWidth || r.width || 1) || 1;
  return { phase: m.phase, x: r.left + ((iframe.clientLeft || 0) + m.x) * k, y: r.top + ((iframe.clientTop || 0) + m.y) * k };
}
export const onFileDrag = (fn) => { fileDrag = fn; };
/** What the page kept for the text a frame is ending (keys typed before the press that reached the page after its "finish" was
 *  sent): fn(frame) → keys, as app.js holds them; asked by the frame's "finishing". */
export const onFinishing = (fn) => { finishingHook = fn; };
/** The words a held ⌘C or ⌘X took in the text being edited, when the frame couldn't put them on the clipboard itself: fn(frame, words).
 *  "": words were copied there. Null: the keyboard left the frame. */
export const onCopied = (fn) => { copiedHook = fn; };
/** Who places keys that reached a frame with no text edited: fn(frame, keys), keys as app.js holds them. */
export const onStrayKeys = (fn) => { strayKeys = fn; };
/** Keys that reached the page, not the frame, while its text is edited (the keyboard was still on its way to the frame):
 *  pressed there, in order (as app.js holds them). Sent at once, so they stay in order with "flush" and "finish". Returns how many were
 *  passed on in this editing with them: its reports say how many are pressed (typed). */
export const typeText = (frame, keys) => { toFrame(frame, { bk: frame.token, type: "type", keys: plainKeys(keys) }); return (frame.passedOn = (frame.passedOn || 0) + keys.length); };
/** Where a press in the text being edited puts the caret: how "caret", "extend", "word" or "all"; x, y in frame px. */
export const caretText = (frame, how, x, y) => toFrame(frame, { bk: frame.token, type: "caret", how, x, y });
/** Ask the frame to end its editing once it has pressed every key it holds: it answers with its last word (done "end"). After
 *  the "edit" it follows (whenDrawn keeps the order). */
export function finishText(frame, at = null) { // at: the time of the press that ends it, when a press does (the probe's stamp)
  const n = frame.editN;
  whenDrawn(frame, () => {
    toFrame(frame, { bk: frame.token, type: "finish", n, ...(Number.isFinite(at) ? { at } : {}) });
    frame.pressing = 0; frame.flushDue = false; // a flush held for the press is dropped: the finish sorts the keys by the press's time
  });
}
/** A press that may end this frame's editing is pending (app.js, onPick): a "took" from the frame meanwhile holds its "flush"
 *  until the press is done (pressDone) or the frame is sent its "finish" (finishText), which drops it. */
export function pressPending(frame) { frame.pressing = (frame.pressing || 0) + 1; }
export function pressDone(frame) {
  if (!frame?.pressing || --frame.pressing > 0 || !frame.flushDue) return;
  frame.flushDue = false;
  toFrame(frame, { bk: frame.token, type: "flush" });
}
/** The editing ends on the frame's document (it is drawn again from its source after an edit). */
export function stopText(frame) {
  frame.onText = null;
  toFrame(frame, { bk: frame.token, type: "stop" });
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
// frame that did not answer, never one that was being drawn. until (a time, ms since the epoch): the wait for the drawing counts
// too, so a frame never drawn ends as a timeout by then. Only a caller that holds the designer's presses meanwhile gives it
// (app.js, Create component; 2026-12-21: the hold is bounded).
// A frame answers in order, and some questions can hold it for longer than another one has (absbox: 250 ms): the time of what is asked behind
// one starts once it is told, for the same reason. Else a layer lost its size on a slow screen, unsaid (the second reader of Features 2b, 2026-12-26).
// They are those whose work grows with the screen: its style sheets read whole, or a trial of each value (dress, knows, restyled, tokens,
// inherited), a layer laid out again for each way it could be sized and all in it read (inspect), the whole screen judged (layout, measure).
// One pass that only reads boxes and values (drawn, room, linkmap, hit) isn't one.
const LONG = new Set(["dress", "knows", "restyled", "tokens", "inherited", "written", "inspect", "layout", "measure"]);
const BEHIND = 1500; // ms at most that a question's own time waits for the long one before it, from when it is sent to a drawn frame: one that hangs is soon given up on (coordinator, 2026-12-26)
function ask(frame, message, timeout = 1000, { until = 0 } = {}) {
  const behind = frame.looking, told = new Promise((resolve) => {
    const id = ++seq, w = { frame, resolve, props: message.props, count: message.ids?.length, timer: 0, posts: 0 };
    if (until) setTimeout(() => { if (waiting.delete(id)) resolve(null); }, Math.max(0, until - Date.now()));
    w.post = () => {
      clearTimeout(w.timer);
      const mine = ++w.posts; // asked again (the frame drawn again meanwhile): only the latest one is sent
      whenDrawn(frame, () => {
        if (waiting.get(id) !== w || mine !== w.posts) return;
        const start = () => { if (waiting.get(id) === w && mine === w.posts) w.timer = setTimeout(() => { if (waiting.delete(id)) resolve(null); }, timeout); };
        if (behind) Promise.race([behind, new Promise((r) => setTimeout(r, BEHIND))]).then(start); else start();
        // Over the frame's port (item BK); the message holds only ids and coordinates.
        toFrame(frame, { bk: frame.token, seq: id, ...message });
      });
    };
    waiting.set(id, w);
    w.post();
  });
  if (LONG.has(message.type)) { frame.looking = told; told.then(() => { if (frame.looking === told) frame.looking = null; }); }
  return told;
}

/** Source elements under a point of the frame (frame px), innermost first. */
export async function hitTest(frame, x, y, said = false) { // said: null when the frame didn't answer, not [] (app.js, a screen gone live)
  if (frame.stuck) return said ? null : []; // covered, its document can't answer (Chrome's page): no 1 s wait (Addendum 1, A5)
  const chain = await ask(frame, { type: "hit", x, y });
  if (said && chain === null) return null;
  return (chain || []).map((id) => frame.screen.byId.get(id)).filter(Boolean);
}

/** What a review is given about the screen as drawn, taken from the live frame. Null if it didn't answer. */
// Every screen can be measured; a profile only adds what its design system cares about (a text line, class names).
export const measure = (frame) => ask(frame, { type: "measure", cfg: { ...(PROFILE.measure || {}), standIn: PROFILE.standIn } }, 5000); // it walks the whole screen

/** hitTest for a layer being dragged (CF2): the elements under the point as if els, and all inside them, were not there; null when the
 *  frame didn't answer. */
export async function hitUnder(frame, x, y, els) {
  if (frame.stuck) return null;
  const chain = await ask(frame, { type: "hit", x, y, skip: els.map((el) => frame.screen.ids.get(el)).filter(Boolean) });
  return chain && chain.map((id) => frame.screen.byId.get(id)).filter(Boolean);
}
/** What a layer placed absolutely in el is measured from (see the probe's "landroom"; move.js inRoom), or null. */
const ROOM = ["x", "y", "w", "h", "left", "top", "pw", "ph", "sx", "sy", "ow", "oh"];
export async function landRoomOf(frame, el) {
  const id = frame.screen.ids.get(el);
  return id ? ask(frame, { type: "landroom", id }) : null;
}
/** Computed values (props) of el as it would be placed absolutely in into with css written on it (see the probe's "landsize"), or null when the
 *  frame didn't answer within 250 ms, as absBoxOf: the drop waits on it. lift: into is made position: relative too. el may be a layer of
 *  another screen, dragged to this one: its markup is sent, since this frame's document hasn't it. */
export async function landSizeOf(frame, el, into, css, lift, props) {
  const here = el.ownerDocument === into.ownerDocument, id = here && frame.screen.ids.get(el), to = frame.screen.ids.get(into);
  return (id || !here) && to ? ask(frame, { type: "landsize", ...(here ? { id } : { html: el.outerHTML }), into: to, css, lift: !!lift, style: el.getAttribute("style") || "", props }, 250) : null;
}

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
    sizeW: word(d.sizeW, SIZING), sizeH: word(d.sizeH, SIZING), askew: d.askew === true, classStroke: d.classStroke === true, marginAuto: ["top", "right", "bottom", "left"].filter((s) => Array.isArray(d.marginAuto) && d.marginAuto.includes(s)),
    colors: (Array.isArray(d.colors) ? d.colors.slice(0, 400) : []).filter((c) => Array.isArray(c) && idOrAddress(c[0]) && COLOR_PROPS.includes(c[1]) && typeof c[2] === "string" && /^rgba?\([\d.,\s%/]+\)$|^color\([\w\s.%/-]+\)$|^#[0-9a-f]{3,8}$/i.test(c[2]) && c[2].length < 80) };
}
/** The font faces a frame's document has: [[family, weight, style], …] (weight "400" or a range "100 900"), at most 64;
 *  [] if it did not answer. Asked once per document: a frame drawn again is asked again. */
export function fontsOf(frame) {
  if (frame.faces?.token !== frame.token) frame.faces = { token: frame.token, list: ask(frame, { type: "fonts" }).then((f) => f || []) };
  return frame.faces.list;
}
/** What a frame's page paints behind everything: { color: a colour or "", scheme: "light", "dark" or "" where it follows the reader's }; null: no answer. */
export const groundOf = (frame) => ask(frame, { type: "ground" });
/** A token's name as it may come from a frame: a custom property, short. A chain has at most 8. */
const TOKEN_NAME = /^--[A-Za-z0-9_-]{1,100}$/;
const chainOf = (v) => (Array.isArray(v) && v.length && v.length <= 8 && v.every((n) => typeof n === "string" && TOKEN_NAME.test(n)) ? v.slice() : null);
const closed = (v) => { let n = 0; for (const x of v) { if (x === "(") n++; else if (x === ")" && --n < 0) return false; } return n === 0; };
const shadowText = (p, v) => (/^(box-shadow|text-shadow|filter)$/.test(p) && typeof v === "string" && v.length <= 400 && /var\(/i.test(v) && !/[;{}[\]!<>\\"']|\/\*|\*\/|\b(url|src)\(/i.test(v) && closed(v) && CSS.supports(p, v) ? v.trim() : null); // never what would end the declaration, or eat the rest of the style
/** The frame's answer to "tokens", rebuilt: only the properties asked for, each { names, from } or null, a shadow with a token in it
 *  { names: [], from, text }, a side it can't tell { names: [], from }; the colours as [id, property, names]; the sheets it asks for as URLs. */
function cleanTokens(m, props) {
  const need = (Array.isArray(m.need) ? m.need : []).slice(0, 20).filter((u) => typeof u === "string" && u.length < 500);
  if (!m.values || typeof m.values !== "object") return { values: null, colors: [], need };
  const values = {};
  for (const p of props) {
    const r = m.values[p], names = r && typeof r === "object" ? chainOf(r.names) : null, text = r && typeof r === "object" && !names ? shadowText(p, r.text) : null;
    const unsure = !!r && !names && Array.isArray(r.names) && !r.names.length && r.text === undefined;
    values[p] = names || text || unsure ? { names: names || [], from: typeof r.from === "string" ? r.from.slice(0, 120) : null, ...(text ? { text } : {}) } : null;
  }
  const colors = (Array.isArray(m.colors) ? m.colors.slice(0, 400) : []).filter((c) => Array.isArray(c) && idOrAddress(c[0]) && COLOR_PROPS.includes(c[1]) && chainOf(c[2])).map((c) => [c[0], c[1], c[2].slice()]);
  return { values, colors, need: [] };
}
/** The probe's "inherited" answer as plain data: only the properties asked for, each a short value the property takes, else null. */
function cleanInherited(m, props) {
  const need = (Array.isArray(m.need) ? m.need : []).slice(0, 20).filter((u) => typeof u === "string" && u.length < 500);
  if (!m.values || typeof m.values !== "object") return { values: null, need };
  const ok = (p, v) => typeof v === "string" && v.length <= 200 && !/[;{}<>]/.test(v) && CSS.supports(p, v);
  return { values: Object.fromEntries(props.map((p) => [p, ok(p, m.values[p]) ? m.values[p].trim() : null])), need: [] };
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
 *  or null if the frame did not answer. A raw value is null. The sheets go with the first question of a frame document; the names of the
 *  system's tokens with each, for one asked again of a frame drawn again has nothing before it (ask). */
export async function tokensOf(frame, el, props, colors = false) {
  const id = frame.screen.ids.get(el);
  if (!id) return null;
  const message = { type: "tokens", id, props, colors, names: PROFILE.tokens || [] };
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
/** Whether a source element is drawn in its frame: false when it or what holds it is display:none, true when drawn (of any size),
 *  null when the frame did not answer or doesn't have it. */
export async function shownOf(frame, el, opts) { // opts: { until }, as ask takes it
  const id = frame.screen.ids.get(el);
  return id ? ask(frame, { type: "shown", id }, 1000, opts) : null;
}
/** The room a component's page takes in its frame (see the probe's "room"), asked with the height the frame was just given:
 *  { tall: the window's own height at that moment, main: its box or null, low: the foot of what it draws (null: no layer),
 *  top: the highest point of what is laid out against the window or the page (0 or less), win: whether anything drawn is
 *  fixed against the window, soon: not at rest yet, none: whether the main surely shows nothing }, or null when it didn't answer. */
export const roomIn = (frame, main, tall) => ask(frame, { type: "room", main: (main && frame.screen.ids.get(main)) || "0", tall }, 1500);
function cleanRoom(m) { // { bk, type, seq, … } and nothing else, finite numbers
  const box = m.main === null || (Array.isArray(m.main) && m.main.length === 4 && m.main.every(finite));
  if (Object.keys(m).length !== 10 || !box || !finite(m.tall) || !(m.low === null || finite(m.low)) || !finite(m.top) || typeof m.win !== "boolean" || typeof m.soon !== "boolean" || typeof m.none !== "boolean") return null;
  return { tall: m.tall, main: m.main && { x: m.main[0], y: m.main[1], width: m.main[2], height: m.main[3] }, low: m.low, top: m.top, win: m.win, soon: m.soon, none: m.none };
}
/** The box a layer would have set Absolute (see the probe's "absbox"): { w, h, absW, absH, mcW, mcH }, with { right, bottom, free: the last four with
 *  those sides auto } where it has a right or a bottom of its own or a class's; or null when the frame did not
 *  answer within 250 ms, doesn't have it, or it is Absolute already. Asked only by the Absolute toggle, never by inspect (C8). */
export async function absBoxOf(frame, el) {
  const id = frame.screen.ids.get(el);
  return id ? ask(frame, { type: "absbox", id }, 250) : null; // 250 ms, not 1 s: the toggle waits on it, so the wait stays short
}
/** What a layer inherits from the elements around it in its screen, as their CSS writes it: { property: value | null }, null
 *  where the body or the page declares it (a frame's body has the same), or null if the frame did not answer. The sheets go as
 *  for tokensOf. */
export async function inheritedOf(frame, el, props, opts) { // opts: { until }, as ask takes it
  const id = frame.screen.ids.get(el);
  if (!id) return null;
  const message = { type: "inherited", id, props };
  if (frame.sheetsFor !== frame.token && frame.sheetUrls?.length) { message.sheets = await sheetsFor(frame.sheetUrls); frame.sheetsFor = frame.token; }
  let r = await ask(frame, message, 1000, opts);
  if (r && !r.values && r.need.length && frame.sheetsFor !== frame.token + "|asked") {
    frame.sheetUrls = r.need;
    const token = frame.token;
    r = await ask(frame, { ...message, sheets: await sheetsFor(r.need) }, 1000, opts);
    frame.sheetsFor = r?.values ? token : token + "|asked";
  }
  return r && r.values ? r.values : null;
}
const needed = (m) => (Array.isArray(m.need) ? m.need : []).slice(0, 20).filter((u) => typeof u === "string" && u.length < 500);
/** A frame's word of what a layer's screen gave it, as plain data: each a declaration the browser takes, of an element the layer has (count), and
 *  no more in all than a copy holds. Null when it hasn't that shape; one declaration that isn't one is dropped alone, and told as left behind.
 *  What it names is judged with the markup it is written in, as all that comes in (D9). */
function cleanDress(d, count) {
  if (!d || typeof d !== "object" || !d.els || typeof d.els !== "object" || ![d.inherits, d.classes, d.rules, d.lost].every(Array.isArray) || typeof d.left !== "boolean") return null;
  let size = 0, left = d.left;
  const text = (v) => typeof v === "string" && (size += v.length) <= 400000, words = (l) => Array.isArray(l) && l.every(text), place = (i) => Number.isInteger(i) && i >= 0 && i < count;
  const says = (x) => Array.isArray(x) && (x.length === 4 || (x.length === 5 && words(x[4]))) && text(x[0]) && (TOKEN_NAME.test(x[0]) || /^-?[a-z][\w-]{0,99}$/i.test(x[0])) && text(x[1]) && typeof x[2] === "boolean" && text(x[3]) && CSS.supports(x[0], x[1]);
  const names = (x) => Array.isArray(x) && x.length === 3 && text(x[0]) && TOKEN_NAME.test(x[0]) && text(x[1]) && (x[2] === 0 || x[2] === 1) && CSS.supports(x[0], x[1]);
  const only = (l, ok) => { const good = l.filter(ok); if (good.length < l.length) left = true; return good.map((x) => x.slice()); };
  const els = {};
  for (const [i, e] of Object.entries(d.els)) {
    if (!/^\d{1,6}$/.test(i) || !place(+i) || !e || !Array.isArray(e.css) || !Array.isArray(e.vars)) return null;
    els[i] = { css: only(e.css, says), vars: only(e.vars, names) };
  }
  const inherits = only(d.inherits, says);
  if (!words(d.classes) || !words(d.rules) || !d.lost.every((x) => Array.isArray(x) && x.length === 3 && words(x[0]) && Array.isArray(x[1]) && x[1].every(place) && words(x[2])) || size > 400000) return null;
  return { count, els, inherits, classes: d.classes.slice(), rules: d.rules.slice(), lost: d.lost.map((x) => x.map((l) => l.slice())), left };
}
/** The same of what a screen has of a layer (knows): values by token names, and places in what was asked. */
function cleanKnows(d) {
  const few = (l, of) => Array.isArray(l) && l.length <= 5000 && l.every(of), at = (i) => Number.isInteger(i) && i >= 0;
  if (!d || typeof d !== "object" || !d.names || typeof d.names !== "object" || !Object.entries(d.names).every(([n, v]) => TOKEN_NAME.test(n) && typeof v === "string" && v.length <= 10000)) return null;
  if (!few(d.layers, (l) => l && few(l.off, (c) => typeof c === "string" && c.length <= 500) && few(l.inherits, at) && few(l.lost, at) && !!l.els && typeof l.els === "object" && Object.entries(l.els).every(([i, k]) => /^\d{1,6}$/.test(i) && few(k, at)))) return null;
  return { names: { ...d.names }, layers: d.layers.map((l) => ({ off: l.off.slice(), els: Object.fromEntries(Object.entries(l.els).map(([i, k]) => [i, k.slice()])), inherits: l.inherits.slice(), lost: l.lost.slice() })) };
}
/** A question whose answer needs the system's sheets, sent as tokensOf sends them. */
async function askWithSheets(frame, message) {
  if (frame.sheetsFor !== frame.token && frame.sheetUrls?.length) { message.sheets = await sheetsFor(frame.sheetUrls); frame.sheetsFor = frame.token; }
  let r = await ask(frame, message, 1500);
  if (r && !r.made && r.need.length && frame.sheetsFor !== frame.token + "|asked") {
    frame.sheetUrls = r.need;
    const token = frame.token;
    r = await ask(frame, { ...message, sheets: await sheetsFor(r.need) }, 1500);
    frame.sheetsFor = r?.made ? token : token + "|asked";
  }
  return r?.made || null;
}
export const LOOK_TIME = 600; // ms a frame has to tell a look: what is asked of it meanwhile waits
/** What a layer's screen gave it by its own styles, for a paste into another file (the probe's "dress"): { count, els, inherits, classes, rules, lost,
 *  left }, or null when the frame didn't answer. count: how many elements it was told of, the layer first, in its markup's order. time: ms it may take. */
export async function dressOf(frame, el, props, time = LOOK_TIME) {
  const ids = [el, ...el.querySelectorAll("*")].map((n) => frame.screen.ids.get(n) || "");
  return ids[0] ? askWithSheets(frame, { type: "dress", id: ids[0], ids, props, theme: PROFILE.themes?.attr || "", time }) : null;
}
/** What this frame's screen has, where el is, of what a layer from another file had (the probe's "knows"): { names, layers }; el null: what its
 *  design system has. names: the tokens it uses; layers: clip-files.js, askedOf. Null: it didn't answer. */
export async function knownIn(frame, el, names, layers) {
  const id = el && frame.screen.ids.get(el), got = el && !id ? null : await askWithSheets(frame, { type: "knows", id: id || "", names, layers, theme: PROFILE.themes?.attr || "" });
  return got?.layers.length === layers.length ? got : null;
}
/** Whether this frame's screen changes by its own styles how a pasted layer of its looks (the probe's "restyled"); null: not told. gave: the ids
 *  of the rules that gave it its look in its old file (clip-files.js, gaveIds). */
export async function restyledIn(frame, el, gave, props) {
  const id = frame.screen.ids.get(el);
  return (id && (await askWithSheets(frame, { type: "restyled", id, gave, props, time: LOOK_TIME }))?.changed) ?? null;
}
/** What a layer's own CSS in force writes, as written: { property: value | null } (null where nothing declares it), or null if
 *  the frame did not answer. The sheets go as for inheritedOf. */
export async function writtenOf(frame, el, props, opts) {
  const id = frame.screen.ids.get(el);
  if (!id) return null;
  const message = { type: "written", id, props };
  if (frame.sheetsFor !== frame.token && frame.sheetUrls?.length) { message.sheets = await sheetsFor(frame.sheetUrls); frame.sheetsFor = frame.token; }
  let r = await ask(frame, message, 1000, opts);
  if (r && !r.values && r.need.length && frame.sheetsFor !== frame.token + "|asked") {
    frame.sheetUrls = r.need;
    const token = frame.token;
    r = await ask(frame, { ...message, sheets: await sheetsFor(r.need) }, 1000, opts);
    frame.sheetsFor = r?.values ? token : token + "|asked";
  }
  return r && r.values ? r.values : null;
}
export async function inspectOf(frame, el) {
  const id = frame.screen.ids.get(el);
  return id ? ask(frame, { type: "inspect", id }) : null;
}

/** Draw some declarations on a frame's live document for a moment, without an edit: [[element, property, value]]. The
 *  next render of the frame (the edit that follows) replaces them. */
export function preview(frame, changes) {
  const list = changes.map(([el, prop, value]) => [frame.screen.ids.get(el), prop, value]).filter(([id]) => digits(id)); // never on a part the system's script drew (C15): it is not changed here
  toFrame(frame, { bk: frame.token, type: "preview", changes: list });
}

/** Rects (frame px) of several source elements at once; null where one isn't drawn. */
export async function rectsOf(frame, els) {
  const ids = els.map((el) => frame.screen.ids.get(el) || "0");
  const rects = (await ask(frame, { type: "rects", ids })) || [];
  return els.map((_, i) => (rects[i] ? { x: rects[i][0], y: rects[i][1], width: rects[i][2], height: rects[i][3] } : null));
}

/** Where a source element is drawn in the frame: { x, y, width, height } in frame px, or null. */
export async function rectOf(frame, el, opts) { // opts: { until }, as ask takes it
  const id = frame.screen.ids.get(el);
  const rects = id && (await ask(frame, { type: "rects", ids: [id] }, 1000, opts));
  const r = rects && rects[0];
  return r ? { x: r[0], y: r[1], width: r[2], height: r[3] } : null;
}

// The page a parked frame is given, for the design system page's previews too (system-editor.js readyOf): one parked page.
export { PARKED };
export { NO_SCROLLBARS }; // the design system page's previews hide theirs by the same rule (system-editor.js, previewDoc)

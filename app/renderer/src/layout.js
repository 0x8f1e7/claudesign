// Layout faults in a rendered screen, read from the browser's own layout (the Model squad's item 7, 2026-12-07; needs in
// needs-frame-probe.md). No model is asked and no design system is known: everything comes from computed style and geometry,
// never from a class name (D1); the system's component names are only used to say which layer it is. Reading never writes: no
// attribute, style or class is set, not even for a moment (C8), and nothing of it reaches the markup (D3).
//   overflow-x   something reaches past the screen's left or right edge, or past the sides of a list that scrolls up and down.
//                What is inside a row that scrolls sideways (a carousel) is meant to reach past it: not counted.
//   clipped      text, a picture, an icon or a control partly cut off by a layer that hides what overflows it. A picture that
//                spans its layer from side to side or top to bottom is cropped on purpose.
//   overlap      text over text, text over a control, a control over a control, in the same layer of the page. What is placed on
//                purpose (fixed, sticky or absolutely placed: a sheet, a dialog, a badge, a bar) is a layer of its own and is
//                not compared with what is under it.
//   text-cut     words that do not fit and are cut: shortened with "…", lines hidden by a line clamp, or a box narrower than its
//                words that hides the rest
//   pinned       a fixed or sticky layer not at the edge it is pinned to (a bottom bar floating mid-screen: held by a transformed
//                layer instead of the window, or sticky at the foot of too little content)
//   empty-part   a layer drawn at no size that hides what is in it; an icon or a picture drawn at no size; an icon with no size of
//                its own (the browser's 300 × 150, or grown to fill what it is in)
// Three more (Model squad, item 7 D, contract-item7-repair.md §2, 2026-12-07), each about a filled box: one whose own background
// shows against what is behind it (alpha above 0, and at least 4/255 apart in some channel once laid over it), or whose edge
// does (a border on all four sides, or a shadow round it: FromTo's main box has the screen's own fill and a 0.5 ring; a
// one-sided line is a divider). The screen's root
// and the boxes that only wrap it (C3), <body>, and the outermost element of each placed layer (a sheet's or a dialog's own root)
// are not judged. Each carries `detail`: finite numbers, or the words "left", "right", "both", "x", "y", "top", "bottom",
// "screen", "list", nothing else. Every kind's detail, the contract a reader holds it to (Canvas's cleanDetail, check-words):
// touches-side { side: left|right|both, radius, margin? }; overflow-x { side: left|right, in: screen|list };
// pinned { edge: top|bottom }; no-gap { gap, axis: x|y }; keypad-foot { above }; the other kinds carry none.
//   touches-side a filled box with rounded corners (4 or more on both corners of that side) against the screen's left or right
//                side, with no margin: detail { side, radius, margin? }. margin is the system's, when its stylesheets have one:
//                the smallest positive side margin of a rule whose last compound holds a class of the box, or of a box that
//                wraps it at the same width (FromTo's fill is on its inner part; its margin on its root), under the @media and
//                @supports in force at this frame's size. Never guessed (V3), never from the screen's own <style>. The screen's
//                right side leaves out an always-on scroll bar. The outermost such box is said, not those inside it.
//   no-gap       two filled boxes in the same layer, neither inside the other, side by side or one above the other (meeting on
//                one axis by half the smaller one or more), no more than 0.5 apart, one of them rounded on the side they touch:
//                detail { gap, axis } (axis: the one the gap is measured on). The outermost pair is said once, the earlier first.
//   keypad-foot  a number pad (10 controls or more, in 3 equal columns or more and 4 rows or more, holding the keys 0 to 9), not
//                in a scroller, its bottom more than 24 above the foot: the screen's, or the top of what stands at the foot below
//                it (a fixed or sticky bar, or what shows below the pad within 48 of the bottom: a Continue button above the home
//                indicator's inset, a footer in the flow): measured is that height. A pad inside a layer pinned at the foot is
//                that layer's: pinned judges it.
// One more (item 19, row 5; the coordinator's decisions, 2026-12-26), only when the caller gives `pictures` { failed, origin }:
//   no-picture   a picture of the screen's own that is loaded and has no picture: complete, no width of its own, and its decode()
//                rejected (failed: the pictures whose decode the caller saw reject; an SVG with no size decodes, and is not one).
//                Not judged: no address, another origin's address (origin: Baker's; data: and blob: are the screen's own), one
//                inside a placeholder (standIn), one still loading. measured and allowed are 0; it carries no detail.
// And one when the caller asks for `contrast` (item 19, row 6):
//   low-contrast words whose colour is too close to what is behind them, by WCAG 2's ratio: under 4.5, or 3 for large text (24 px,
//                or 18.66 px bold). Behind them is the nearest box above with a solid fill, the fills between laid over it through
//                their alpha, on white; the words' own opacity (up to the first fill) goes into their colour. measured: the ratio
//                rounded down to 1 decimal; allowed: what it needs; other: the box with the solid fill, when it is inside <body>.
//                Not judged: words over a picture (a background image or gradient on the way up, or a picture, video or canvas
//                under them), disabled ones (:disabled, aria-disabled), with a text-shadow, in an svg, hidden (what isn't shown, and
//                what readers are told is hidden or closed), glyphs and emoji (no letter or figure), a placeholder's (standIn), and
//                a field's own value (textarea, select, option). It carries no detail.
// What moves on purpose (an animation in force, or a layer that says it will be moved: a marquee) is not judged, nor what is
// out of sight on purpose (hidden for readers, a closed part, a drawer off the screen's side): only what shows, and shows wrong.
// It runs on any rendered document: a canvas frame, an iframe, a Playwright page. It needs only the document, and imports only
// layers.js, to name layers as the layers panel names them.

import { isText, textName, roleName, wordsOf } from "./layers.js";

export const LAYOUT_KINDS = ["overflow-x", "clipped", "overlap", "text-cut", "pinned", "empty-part", "touches-side", "no-gap", "keypad-foot", "no-picture", "low-contrast"];
const SKIP = new Set(["script", "style", "template", "noscript", "link", "meta", "title", "base", "head"]);
const MEDIA = new Set(["img", "svg", "video", "canvas", "iframe", "object", "embed"]);
const CONTROLS = new Set(["button", "select", "textarea"]);
const FIELDS = new Set(["textarea", "select", "option", "input"]); // low-contrast: a field's own value is not judged
const CONTROL_ROLES = new Set(["button", "link", "checkbox", "radio", "switch", "tab", "menuitem", "option", "slider", "textbox", "combobox", "searchbox"]);
const HIDES = new Set(["hidden", "clip"]); // what is past the edge cannot be reached
const SCROLLS = new Set(["auto", "scroll"]); // what is past the edge is scrolled to
const ALL = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
const r1 = (v) => Math.round(v * 10) / 10;
const FOOT_ROOM = 48; // keypad-foot: what ends this near the screen's bottom stands at its foot
const readMargins = new WeakMap(); // document → the side margins of its linked sheets

// ── The side margins a system's stylesheet gives: { class: [[value, ...conditions], …] }, the left and right (and inline)
//    margins as written ("10px", "var(--m)"), for each class in the last compound of a rule's selector (not one inside :not() or
//    the like, not a pseudo-element). Each keeps the @media and @supports it is written under ("@media (min-width: 768px)"):
//    they are tested where the screen is drawn, at its size, as its values are resolved against its own tokens (V3, D2). A
//    rule under any other condition (@container, @scope, @starting-style…) is not one Baker can test: it never counts.
const topSplit = (s, at) => { const out = []; let depth = 0, from = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === "(") depth++; else if (c === ")") depth--; else if (depth === 0 && (at ? c === at : /\s/.test(c))) { out.push(s.slice(from, i)); from = i + 1; } } out.push(s.slice(from)); return out.map((x) => x.trim()).filter(Boolean); };
const MARGINS = ["margin-left", "margin-right", "margin-inline-start", "margin-inline-end"];
// The side values of one rule's declarations: get(property) → its value as written, or "".
const sidesOf = (get) => {
  const values = MARGINS.map(get).filter(Boolean), all = get("margin"), inline = get("margin-inline");
  if (!values.length && all) { const v = topSplit(all); values.push(v[1] || v[0], v[3] || v[1] || v[0]); } // a shorthand with a var() in it is not split for us
  if (!values.length && inline) values.push(...topSplit(inline));
  return values;
};
function record(out, selectorText, values, conds) {
  for (const selector of topSplit(selectorText, ",")) {
    const last = selector.replace(/\((?:[^()]|\([^()]*\))*\)/g, "").split(/\s*[>+~]\s*|\s+/).filter(Boolean).pop() || "";
    if (last.includes("::")) continue;
    for (const m of last.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) {
      const list = Object.hasOwn(out, m[1]) ? out[m[1]] : (out[m[1]] = []);
      for (const v of values) { const entry = [v, ...conds]; if (list.length < 12 && !list.some((e) => e.join("|") === entry.join("|"))) list.push(entry); }
    }
  }
}
// From a parsed sheet (the CSSOM, or a sheet made from the text).
function sideRules(rules, out, conds = []) {
  for (const rule of rules || []) {
    if (rule.styleSheet) { const media = rule.media?.mediaText; try { sideRules(rule.styleSheet.cssRules, out, media ? [...conds, `@media ${media}`] : conds); } catch { /* an import from elsewhere cannot be read */ } continue; }
    if (!rule.selectorText && rule.cssRules) {
      // @media and @supports keep their condition; @layer has none and passes through. Any other block (@container, @scope,
      // @starting-style…) is never read, as the text path skips it: the two agree.
      const layer = rule.constructor?.name === "CSSLayerBlockRule";
      const here = rule.media ? `@media ${rule.media.mediaText}` : "containerName" in rule ? null : rule.conditionText !== undefined ? `@supports ${rule.conditionText}` : null;
      if (here || layer) sideRules(rule.cssRules, out, here ? [...conds, here] : conds);
      continue;
    }
    if (!rule.selectorText || !rule.style) continue;
    const values = sidesOf((p) => rule.style.getPropertyValue(p).trim());
    if (values.length) record(out, rule.selectorText, values, conds);
  }
  return out;
}
// From the text itself, where the browser cannot make a sheet of it (no CSSStyleSheet() or replaceSync: an older WebKit).
function sideText(css, out) {
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, '""');
  const conds = [];
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "}") { conds.pop(); at = i + 1; continue; }
    if (c === ";") { at = i + 1; continue; } // a statement (@import, @charset) ends
    if (c !== "{") continue;
    const prelude = text.slice(at, i).trim();
    if (prelude.startsWith("@")) {
      const [, name, rest] = prelude.match(/^@([\w-]+)\s*([\s\S]*)$/) || [];
      conds.push(name === "media" ? `@media ${rest}` : name === "supports" ? `@supports ${rest}` : name === "layer" ? "" : "@skip");
      at = i + 1;
      continue;
    }
    let depth = 1, j = i + 1;
    for (; j < text.length && depth; j++) { if (text[j] === "{") depth++; else if (text[j] === "}") depth--; }
    const decl = new Map();
    for (const d of topSplit(text.slice(i + 1, j - 1), ";")) { const k = d.indexOf(":"); if (k > 0) decl.set(d.slice(0, k).trim().toLowerCase(), d.slice(k + 1).replace(/!\s*important\s*$/i, "").trim()); }
    const values = sidesOf((p) => decl.get(p) || "");
    if (values.length && !conds.includes("@skip")) record(out, prelude, values, conds.filter(Boolean));
    i = j - 1; at = j;
  }
  return out;
}
/** The side margins in a system's stylesheet text (the text the page reads for fit.js), for layoutOf's `margins` where the
 *  document cannot read its own linked sheets (a sandboxed frame: they are of another origin). Parsed by the browser in a
 *  sheet never attached to anything; where the browser cannot (an older WebKit), read from the text. */
export function sideMarginsOf(css, view = globalThis) {
  const Sheet = view && view.CSSStyleSheet;
  if (typeof Sheet === "function" && typeof Sheet.prototype?.replaceSync === "function") {
    try { const sheet = new Sheet(); sheet.replaceSync(String(css || "")); return sideRules(sheet.cssRules, Object.create(null)); } catch { /* read from the text */ }
  }
  return sideText(css || "", Object.create(null));
}

/** The layout faults of a rendered document at its frame's size (width × height, by default its window's):
 *  [{ kind, el, path, box: { x, y, w, h }, measured, allowed, text, other?, otherPath? }], the same for the same frame, in a fixed
 *  order (by kind, then by place in the document). path is the element's place from <body> ("body > div:nth-child(2) > p:nth-child(1)");
 *  box is in frame px (the document's own, its scroll included); text is one plain sentence naming the layer. An overlap also
 *  names the other layer (other, otherPath). components ([{ name, rootClass }]) and standIn are the system's, when known: with
 *  them a layer is named as the layers panel names it; without, by what it is (a text, a button, an icon). The three kinds about
 *  filled boxes also carry detail (see above). margins: the system's side margins (sideMarginsOf), for a document that cannot
 *  read its linked sheets; without it they are read from the document's own <link>ed sheets, once per document. */
export function layoutOf(doc, { width, height, components = [], standIn = null, margins = null, pictures = null, contrast = false } = {}) {
  const view = doc && doc.defaultView, body = doc && doc.body;
  if (!view || !body) return [];
  width = width || view.innerWidth; height = height || view.innerHeight;
  const sx = view.scrollX, sy = view.scrollY;
  const out = [], order = new Map(), styles = new Map(), lines = new Map();
  const style = (el) => styles.get(el) || styles.set(el, view.getComputedStyle(el)).get(el);

  // ── Fills: a colour as [r, g, b, a] (0–255, a 0–1). rgb() and color(srgb) are read as written; any other space (oklch, lab…)
  //    is drawn once on a canvas that is never attached, and its pixel read back.
  const rgbaOf = (s) => {
    if (colours.has(s)) return colours.get(s);
    let c = null, m;
    if ((m = s.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/))) c = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : m[5] ? m[4] / 100 : +m[4]];
    else if ((m = s.match(/^color\(srgb\s+([-\d.e]+)\s+([-\d.e]+)\s+([-\d.e]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/))) c = [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : m[5] ? m[4] / 100 : +m[4]];
    else if (s === "transparent") c = [0, 0, 0, 0];
    else {
      try {
        paintBox ||= (view.OffscreenCanvas ? new view.OffscreenCanvas(1, 1) : doc.createElement("canvas")).getContext("2d", { willReadFrequently: true });
        paintBox.clearRect(0, 0, 1, 1); paintBox.fillStyle = "#000"; paintBox.fillStyle = s; paintBox.fillRect(0, 0, 1, 1);
        const d = paintBox.getImageData(0, 0, 1, 1).data; c = [d[0], d[1], d[2], d[3] / 255];
      } catch { c = [0, 0, 0, 0]; }
    }
    colours.set(s, c);
    return c;
  };
  const colours = new Map();
  let paintBox = null;
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
  const differs = (a, b) => Math.max(...[0, 1, 2].map((i) => Math.abs(a[i] - b[i]))) >= 4;
  // A box drawn by its edge though its fill is that of what is behind it (FromTo's main box on a screen of its colour): a border
  // on all four sides, or a shadow that goes round it, in a colour that shows against its own paint. A shadow goes round when
  // it spreads, or (outside) blurs, or (inside) blurs with no offset; a line on one side ("inset 0 -1px 0", "0 1px 0") is a
  // divider, not an edge.
  const edged = (cs, paint) => {
    if (["top", "right", "bottom", "left"].every((s) => parseFloat(cs.getPropertyValue(`border-${s}-width`)) > 0 && cs.getPropertyValue(`border-${s}-style`) !== "none")
      && ["top", "right", "bottom", "left"].every((s) => { const c = rgbaOf(cs.getPropertyValue(`border-${s}-color`)); return c[3] > 0 && differs(over(c, paint), paint); })) return true;
    if (!cs.boxShadow || cs.boxShadow === "none") return false;
    return topSplit(cs.boxShadow, ",").some((one) => {
      const colour = (one.match(/(?:rgba?|color|oklch|oklab|lab|lch|hsla?)\([^)]*\)/) || [""])[0], lengths = one.replace(colour, "").match(/-?[\d.]+px/g) || [];
      const c = colour ? rgbaOf(colour) : [0, 0, 0, 0], [x = 0, y = 0, blur = 0, spread = 0] = lengths.map(parseFloat);
      const round = spread > 0 || (/\binset\b/.test(one) ? blur > 0 && x === 0 && y === 0 : blur > 0);
      return c[3] > 0 && differs(over(c, paint), paint) && round;
    });
  };
  const htmlPaint = over(rgbaOf(style(doc.documentElement).backgroundColor), [255, 255, 255]);
  // A corner's radius in px (the first of an elliptical pair; a percentage of the box's width).
  const cornerOf = (cs, corner, w) => { const v = cs.getPropertyValue(`border-${corner}-radius`).trim().split(/\s+/)[0] || "0"; return v.endsWith("%") ? (parseFloat(v) / 100) * w : parseFloat(v) || 0; };
  const sideRadius = (cs, side, w) => side === "left" ? Math.min(cornerOf(cs, "top-left", w), cornerOf(cs, "bottom-left", w)) : side === "right" ? Math.min(cornerOf(cs, "top-right", w), cornerOf(cs, "bottom-right", w))
    : side === "top" ? Math.min(cornerOf(cs, "top-left", w), cornerOf(cs, "top-right", w)) : Math.min(cornerOf(cs, "bottom-left", w), cornerOf(cs, "bottom-right", w));
  // The system's side margins: given, or read from the document's linked sheets (not its <style>), once per document.
  const sideMargins = margins && typeof margins === "object" ? margins : readMargins.get(doc) || readMargins.set(doc, (() => {
    const found = Object.create(null);
    for (const sheet of doc.styleSheets) { if (sheet.ownerNode?.localName !== "link") continue; try { sideRules(sheet.cssRules, found); } catch { /* another origin: margins must be given */ } }
    return found;
  })()).get(doc);
  // A margin as written, in px where this box is drawn: px, rem, em, 0, a var() through the box's own custom properties. Else null.
  const pxOf = (v, cs, depth = 0) => {
    v = String(v).trim();
    let m;
    if ((m = v.match(/^(-?[\d.]+)(px|rem|em)?$/))) return m[2] === "rem" ? m[1] * parseFloat(style(doc.documentElement).fontSize) : m[2] === "em" ? m[1] * parseFloat(cs.fontSize) : m[2] || +m[1] === 0 ? +m[1] : null;
    if (depth < 6 && (m = v.match(/^var\(\s*(--[\w-]+)\s*(?:,\s*(.*))?\)$/))) { const t = cs.getPropertyValue(m[1]).trim(); return t ? pxOf(t, cs, depth + 1) : m[2] !== undefined ? pxOf(m[2], cs, depth + 1) : null; }
    return null;
  };
  // A margin's conditions, tested here, at this frame's size: @media by matchMedia, @supports by CSS.supports; any other never.
  const inForce = (cond) => { try { return cond.startsWith("@media ") ? view.matchMedia(cond.slice(7)).matches : cond.startsWith("@supports ") ? !!view.CSS?.supports(cond.slice(10)) : false; } catch { return false; } };
  const marginFor = (els) => {
    let best = null;
    for (const el of els) for (const c of el.classList) for (const entry of (Object.hasOwn(sideMargins, c) && Array.isArray(sideMargins[c]) ? sideMargins[c] : [])) {
      const [v, ...conds] = Array.isArray(entry) ? entry : [entry];
      if (typeof v !== "string" || !conds.every((x) => typeof x === "string" && inForce(x))) continue;
      const px = pxOf(v, style(el));
      if (px > 0 && Number.isFinite(px) && (best === null || px < best)) best = px;
    }
    return best === null ? null : r1(best);
  };

  // ── Names, as the layers panel gives them (layers.js buildLayers): an instance's component, a placeholder's words, the
  //    system's component, a part of the component it is in, a text by what it is, else its role; its own words beside it.
  const roots = new Map();
  for (const c of components) if (c && c.rootClass && !roots.has(c.rootClass)) roots.set(c.rootClass, c.name);
  const componentOf = (el) => { for (const c of el.classList) if (roots.has(c)) return { name: roots.get(c), root: c }; return null; };
  const readable = (s) => { const t = s.replace(/^[-_]+/, "").replace(/[-_]+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };
  const partOf = (el) => {
    for (let p = el.parentElement; p && p !== body; p = p.parentElement) {
      const owner = componentOf(p);
      if (!owner) continue;
      for (const c of el.classList) if (c.length > owner.root.length + 1 && c.startsWith(owner.root) && /[-_]/.test(c[owner.root.length])) { const rest = readable(c.slice(owner.root.length)); if (rest) return rest; }
      return "";
    }
    return "";
  };
  const nameOf = (el) => {
    const text = isText(el);
    const placeholder = standIn && el.hasAttribute(standIn) ? String(el.getAttribute(standIn) || "").replace(/\s+/g, " ").trim() : "";
    const name = el.getAttribute("data-bk-instance") || placeholder || componentOf(el)?.name || partOf(el) || (text ? textName(el) : roleName(el));
    let words = placeholder ? "" : wordsOf(el, text);
    if (words.length > 32) words = words.slice(0, 31).trimEnd() + "…";
    return words ? `${name} “${words}”` : name;
  };
  const pathOf = (el) => { const steps = []; for (let n = el; n && n !== body; n = n.parentElement) { let i = 1; for (let s = n.previousElementSibling; s; s = s.previousElementSibling) i++; steps.unshift(`${n.localName}:nth-child(${i})`); } return ["body", ...steps].join(" > "); };
  const add = (kind, el, a, measured, allowed, text, other = null, detail = null) => out.push({ kind, el, path: pathOf(el), box: { x: r1(a.l + sx), y: r1(a.t + sy), w: r1(a.r - a.l), h: r1(a.b - a.t) }, measured: r1(measured), allowed: r1(allowed), text, ...(other ? { other, otherPath: pathOf(other) } : {}), ...(detail ? { detail } : {}) });

  // ── Geometry, in the window's px.
  const rectOf = (el) => { const b = el.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
  const meet = (a, b) => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
  const empty = (a) => a.r - a.l <= 0 || a.b - a.t <= 0;
  const union = (list) => list.reduce((u, a) => ({ l: Math.min(u.l, a.l), t: Math.min(u.t, a.t), r: Math.max(u.r, a.r), b: Math.max(u.b, a.b) }));
  const padOf = (el, r) => ({ l: r.l + el.clientLeft, t: r.t + el.clientTop, r: r.l + el.clientLeft + el.clientWidth, b: r.t + el.clientTop + el.clientHeight });
  // A text's lines: the boxes of its own words (its text nodes, and those of what is part of its words), each as tall as its
  // line, not its font's full height (a heading set at line-height 1 does not touch the line under it).
  const range = doc.createRange();
  const lineRects = (el) => {
    if (lines.has(el)) return lines.get(el);
    const rects = [];
    const walk = (n) => {
      for (const c of n.childNodes) {
        if (c.nodeType === 3 && c.data.trim()) {
          const lh = parseFloat(style(n).lineHeight);
          range.selectNodeContents(c);
          for (const b of range.getClientRects()) {
            if (b.width <= 0 || b.height <= 0) continue;
            const cut = lh > 0 && lh < b.height ? (b.height - lh) / 2 : 0;
            rects.push({ l: b.left, t: b.top + cut, r: b.right, b: b.bottom - cut });
          }
        } else if (c.nodeType === 1 && c.localName !== "svg" && !SKIP.has(c.localName) && !isText(c) && style(c).display !== "none") walk(c);
      }
    };
    walk(el);
    lines.set(el, rects);
    return rects;
  };
  // A layer that moves on purpose: an animation in force, or one that says it will be moved (will-change: a marquee moved by
  // the system's script).
  const moves = (cs) => cs.animationName !== "none" || /transform|translate|left|scroll-position/.test(cs.willChange);
  // How far a layer's own transform moves it down (a translate only), or null when it also turns or scales it.
  const shiftOf = (cs) => {
    let y = 0;
    if (cs.transform !== "none") {
      const m = cs.transform.match(/^matrix(3d)?\((.*)\)$/), v = m ? m[2].split(",").map(Number) : null;
      if (!v) return null;
      if (m[1] ? !(v[0] === 1 && v[1] === 0 && v[4] === 0 && v[5] === 1 && v[10] === 1) : !(v[0] === 1 && v[1] === 0 && v[2] === 0 && v[3] === 1)) return null;
      y += m[1] ? v[13] : v[5];
    }
    if (cs.translate && cs.translate !== "none") y += parseFloat(cs.translate.split(/\s+/)[1]) || 0;
    if ((cs.rotate && cs.rotate !== "none") || (cs.scale && cs.scale !== "none")) return null;
    return y;
  };
  // An icon with no size of its own (no width or height of its own): drawn at the browser's 300 × 150 when it has no viewBox;
  // with a small one (an icon's, up to 64), grown to fill what it is in, more than 3 × its own size. Returns the width it has
  // of its own (the viewBox's; 0 for none), or null when it is sized.
  const unsized = (el, w, h) => {
    if (!el.hasAttribute("viewBox")) return Math.round(w) === 300 && Math.round(h) === 150 ? 0 : null;
    const vb = el.viewBox.baseVal, p = el.parentElement;
    if (!vb || vb.width <= 0 || vb.width > 64 || vb.height > 64 || w <= 3 * vb.width || !p) return null;
    const pc = style(p), inner = p.clientWidth - (parseFloat(pc.paddingLeft) || 0) - (parseFloat(pc.paddingRight) || 0);
    return Math.abs(w - inner) <= 1 ? vb.width : null;
  };
  // A row that scrolls sideways: it scrolls on x, and it is laid out as one row (or hides on y, or snaps on x).
  const rowOf = (el, cs) => (/flex/.test(cs.display) && /row/.test(cs.flexDirection) && cs.flexWrap === "nowrap") || (/grid/.test(cs.display) && /column/.test(cs.gridAutoFlow));
  const sideways = (el, cs) => SCROLLS.has(cs.overflowX) && (HIDES.has(cs.overflowY) || /\b(x|inline|both)\b/.test(cs.scrollSnapType) || rowOf(el, cs) || (el.children.length === 1 && rowOf(el.firstElementChild, style(el.firstElementChild))));

  // ── One walk, in document order. Each element gets from above (from its containing block, for one placed absolutely or fixed):
  //    vis   the boxes it shows in (every layer above that clips, scrollers too): what can cover what
  //    cut   the box that hides what is past it (not a scroller: what is past a scroller is scrolled to), and its element
  //    edge  the sides it must keep within: the screen's, or those of a list that scrolls up and down
  //    row   it is in a row that scrolls sideways; port: the box of the scroller it is in (null: the window)
  const items = []; // texts and controls, for overlaps
  const worded = [], pictured = []; // low-contrast's: elements with words of their own as drawn; what draws a picture, with its box
  const inStandIn = (el) => { if (!standIn) return false; for (let n = el; n && n.getAttribute; n = n.parentElement) if (n.hasAttribute(standIn)) return true; return false; };
  const cutBoxes = new Set(); // boxes found cutting their words: what they cut is said once, as text-cut
  const collapsed = new Set(); // what a control says is closed (aria-expanded="false" with aria-controls)
  for (const c of doc.querySelectorAll('[aria-expanded="false"][aria-controls]')) for (const id of c.getAttribute("aria-controls").split(/\s+/)) if (id) collapsed.add(id);
  const top = { vis: ALL, cut: ALL, cutEl: null, edge: { l: 0, r: width }, row: false, port: null };
  const chain = []; // { ctx, positioned, holdsFixed } of each element above
  const fills = [], keys = [], bars = [], info = new Map(); // filled boxes, controls, what reaches the foot; each box's place
  // The screen's right side: its width less an always-on scroll bar's.
  const edgeR = Math.min(width, doc.documentElement.clientWidth || width);
  let index = 0;
  //    under  the opaque colour behind it (its parent's, laid over what is behind that); pass: its parent is the screen's root
  //    or only wraps it (C3); upRect: its parent's box; sideDone: a box above it was found against the side
  const visit = (el, up, still, hush, layer, outDone, under, pass, upRect, sideDone) => {
    const cs = style(el);
    if (cs.display === "none" || el.hasAttribute("inert") || +cs.opacity === 0) return;
    order.set(el, index++);
    const pos = cs.position, tag = el.localName, page = el === body;
    let from = up;
    if (pos === "absolute") { let i = chain.length - 1; while (i >= 0 && !chain[i].positioned) i--; from = i >= 0 ? chain[i].ctx : top; }
    else if (pos === "fixed") { let i = chain.length - 1; while (i >= 0 && !chain[i].holdsFixed) i--; from = i >= 0 ? chain[i].ctx : top; }
    still = still || moves(cs);
    hush = hush || el.getAttribute("aria-hidden") === "true" || (!!el.id && collapsed.has(el.id)) || /(^|,\s*)(height|max-height|grid-template-rows)\b/.test(cs.transitionProperty);
    if (pos === "absolute" || pos === "fixed" || pos === "sticky") layer = el;
    const r = rectOf(el), w = r.r - r.l, h = r.b - r.t;
    const shown = cs.visibility === "visible" && !still && !(cs.clip && cs.clip !== "auto") && !(cs.clipPath && cs.clipPath !== "none");
    const seen = meet(r, from.cut), onScreen = !empty(meet(seen, from.row ? ALL : { l: 0, t: -Infinity, r: width, b: Infinity }));
    const text = !page && isText(el), media = MEDIA.has(tag);
    const control = CONTROLS.has(tag) || (tag === "input" && el.type !== "hidden") || (tag === "a" && el.hasAttribute("href")) || CONTROL_ROLES.has((el.getAttribute("role") || "").trim().split(/\s+/)[0]);
    const block = !/^inline/.test(cs.display) && cs.display !== "contents";
    let outHere = outDone, cutHere = false, sideHere = false;
    // A filled box, and whether it is judged: not <body>, the screen's root or what only wraps it, nor a placed layer's own root.
    const near = (a, b) => Math.abs(a.l - b.l) <= 1 && Math.abs(a.t - b.t) <= 1 && Math.abs(a.r - b.r) <= 1 && Math.abs(a.b - b.b) <= 1;
    const passHere = page || el.parentElement === body || (pass && near(r, upRect));
    const except = passHere || layer === el;
    const bg = rgbaOf(cs.backgroundColor), painted = bg[3] > 0 ? over(bg, under) : under;
    const filled = !page && !media && ((bg[3] > 0 && differs(painted, under)) || edged(cs, painted));
    info.set(el, { r, except, port: from.port, layer, pos });
    const judged = shown && !hush && !from.row && !except && w > 1 && h > 1 && onScreen;
    if (judged && filled) {
      fills.push({ el, r, cs, layer, w });
      // touches-side: against the screen's side, rounded on that side, with no margin; the outermost one.
      if (!outHere && !sideDone) {
        const left = Math.abs(r.l) <= 0.5 && sideRadius(cs, "left", w) >= 4, right = Math.abs(r.r - edgeR) <= 0.5 && sideRadius(cs, "right", w) >= 4;
        if (left || right) {
          const side = left && right ? "both" : left ? "left" : "right", radius = r1(left && right ? Math.min(sideRadius(cs, "left", w), sideRadius(cs, "right", w)) : sideRadius(cs, side, w));
          const wraps = [el];
          for (let p = el.parentElement; p && info.has(p) && !info.get(p).except && Math.abs(info.get(p).r.l - r.l) <= 1 && Math.abs(info.get(p).r.r - r.r) <= 1; p = p.parentElement) wraps.push(p);
          const margin = marginFor(wraps), where = side === "both" ? "left and right edges" : `${side} edge`;
          add("touches-side", el, r, side === "right" ? Math.abs(width - r.r) : Math.abs(r.l), margin ?? 0, `${nameOf(el)} is against the screen’s ${where}${margin === null ? ", with no margin" : `; the system gives it a margin of ${margin} px`}.`, null, margin === null ? { side, radius } : { side, radius, margin });
          sideHere = true;
        }
      }
    }
    if (shown && !hush && !from.row && control && w > 1 && h > 1) keys.push({ el, r });
    if (contrast && shown && w > 0 && h > 0 && (media || cs.backgroundImage !== "none")) pictured.push({ el, r });
    if (contrast && shown && !hush && !page && onScreen && !FIELDS.has(tag) && [...el.childNodes].some((n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.data) && !/^[\uE000-\uF8FF\s]+$/.test(n.data))) worded.push(el);
    // What stands at the foot: what ends within 48 of the screen's bottom (the 24 a pad may stand off it, and the home indicator's
    // 34 inset under a Continue button: Canvas, 2026-12-08), or a bar pinned there (fixed or sticky to the bottom, wherever it
    // sits now: pinned judges that).
    if (shown && !hush && w > 1 && h > 1 && r.t < height && (r.b >= height - FOOT_ROOM || ((pos === "fixed" || pos === "sticky") && cs.bottom !== "auto"))) bars.push({ el, r, filled });

    if (shown && !page && w > 1 && h > 1 && onScreen) {
      // overflow-x: what shows of it reaches past the sides it must keep within; the outermost cause is said, not all inside it.
      if (!outDone && !from.row) {
        const past = Math.max(from.edge.l - seen.l, seen.r - from.edge.r);
        if (past > 1) {
          const side = from.edge.l - seen.l > seen.r - from.edge.r ? "left" : "right";
          const screenSides = from.edge.l === 0 && from.edge.r === width;
          add("overflow-x", el, r, past, 1, screenSides ? `${nameOf(el)} reaches ${Math.round(past)} px past the screen’s ${side} edge.` : `${nameOf(el)} reaches ${Math.round(past)} px past the ${side} side of the list it is in.`, null, { side, in: screenSides ? "screen" : "list" });
          outHere = true;
        }
      }
      // text-cut: a box cuts its own words.
      const ownWords = text || (!!el.textContent.trim() && [...el.childNodes].every((n) => n.nodeType !== 1 || /^inline/.test(style(n).display)));
      if (ownWords && block && ![...el.children].some((n) => moves(style(n)))) { // words that move through their box (a marquee) are not cut
        const clamp = cs.getPropertyValue("-webkit-line-clamp"), hidesX = HIDES.has(cs.overflowX), hidesY = HIDES.has(cs.overflowY);
        const overW = el.scrollWidth - el.clientWidth, overH = el.scrollHeight - el.clientHeight;
        const who = text ? nameOf(el) : nameOf([...el.querySelectorAll("*")].find((n) => isText(n)) || el);
        if (cs.textOverflow === "ellipsis" && hidesX && overW > 1) { add("text-cut", el, r, el.scrollWidth, el.clientWidth, `${who} does not fit and is shortened with “…”: its words need ${el.scrollWidth} px, it has ${el.clientWidth} px.`); cutHere = true; cutBoxes.add(el); }
        else if (clamp && clamp !== "none" && overH > 1) { add("text-cut", el, r, el.scrollHeight, el.clientHeight, `${who} does not fit and lines of it are hidden: its words need ${el.scrollHeight} px of height, it has ${el.clientHeight} px.`); cutHere = true; cutBoxes.add(el); }
        else if ((hidesX && overW > 1) || (hidesY && overH > 1)) { const x = hidesX && overW > 1, need = x ? el.scrollWidth : el.scrollHeight, has = x ? el.clientWidth : el.clientHeight; add("text-cut", el, r, need, has, `${who} is ${x ? "narrower" : "shorter"} than its words, which are cut: they need ${need} px, it has ${has} px.`); cutHere = true; cutBoxes.add(el); }
      }
      // clipped: content partly cut off by a layer above that hides what is past it.
      if ((text || media || control) && !cutHere && from.cutEl && !cutBoxes.has(from.cutEl)) {
        const own = text && !control ? lineRects(el) : [];
        const a = own.length ? union(own) : r, c = from.cut;
        const crop = media && ((a.l <= c.l + 1 && a.r >= c.r - 1) || (a.t <= c.t + 1 && a.b >= c.b - 1));
        const lost = Math.max(c.l - a.l, a.r - c.r, c.t - a.t, a.b - c.b);
        if (!crop && !empty(meet(a, c)) && lost > 1) add("clipped", el, a, lost, 1, `${nameOf(el)} is cut off by ${nameOf(from.cutEl)}: ${Math.round(lost)} px of it is hidden.`);
      }
      // overlap: kept to compare, with the layer it is in.
      if (text || control) {
        const own = control ? (/^inline$/.test(cs.display) ? [...el.getClientRects()].map((b) => ({ l: b.left, t: b.top, r: b.right, b: b.bottom })) : [r]) : lineRects(el);
        const rects = own.map((a) => meet(a, from.vis)).filter((a) => !empty(a));
        if (rects.length) items.push({ el, rects, layer });
      }
      // pinned: a fixed or sticky layer at the edge it is pinned to, its own offset (and margin) from it allowed. A fixed layer's
      // offsets read back as used values, both of them: its edge is the nearer one. It is off its edge when what holds it is not
      // the window (a transformed layer above it). Its own move (a dialog centred with translate) is taken out; a turned or
      // scaled one is not judged.
      if (pos === "fixed" || pos === "sticky") {
        const vh = view.innerHeight, move = shiftOf(cs);
        if (pos === "fixed" && move !== null && r.b > 0 && r.t < vh) {
          const above = parseFloat(cs.top) || 0, below = parseFloat(cs.bottom) || 0, foot = Math.abs(below) <= Math.abs(above);
          const measured = foot ? vh - (r.b - move) : r.t - move, allowed = foot ? below + (parseFloat(cs.marginBottom) || 0) : above + (parseFloat(cs.marginTop) || 0);
          if (Math.abs(measured - allowed) > 1) add("pinned", el, r, measured, allowed, `${nameOf(el)} is pinned to the ${foot ? "bottom" : "top"} of the screen but sits ${Math.round(Math.abs(measured - allowed))} px ${(measured > allowed) === foot ? "above" : "below"} it.`, null, { edge: foot ? "bottom" : "top" });
        } else if (pos === "sticky" && cs.bottom !== "auto" && cs.top === "auto" && r.b > 0 && r.t < vh) {
          const foot = from.port ? from.port.b : vh, measured = foot - r.b, allowed = (parseFloat(cs.bottom) || 0) + (parseFloat(cs.marginBottom) || 0);
          if (measured - allowed > 1) add("pinned", el, r, measured, allowed, `${nameOf(el)} is pinned to the bottom but sits ${Math.round(measured - allowed)} px above it.`, null, { edge: "bottom" });
        }
      }
    }
    // empty-part: drawn at no size though it has something to show.
    if (shown && !hush && !page && !empty(meet({ l: r.l, t: r.t, r: r.r + 1, b: r.b + 1 }, from.row ? ALL : { l: 0, t: -Infinity, r: width, b: Infinity }))) {
      if (media && (w < 1 || h < 1) && !(tag === "svg" && ![...el.children].some((k) => !/^(defs|symbol|title|desc|style)$/.test(k.localName))))
        add("empty-part", el, r, Math.min(w, h), 1, `${nameOf(el)} is drawn at no size, so it does not show.`);
      else if (tag === "svg" && !el.hasAttribute("width") && !el.hasAttribute("height") && unsized(el, w, h) !== null)
        add("empty-part", el, r, w, unsized(el, w, h), `${nameOf(el)} has no size of its own and is drawn ${Math.round(w)} × ${Math.round(h)} px${el.hasAttribute("viewBox") ? `, filling what it is in` : `, the browser’s default`}.`);
      else if (!media && block && (w < 1 || h < 1) && HIDES.has(w < 1 ? cs.overflowX : cs.overflowY) && (el.textContent.trim() || el.querySelector("img, svg, video, canvas")))
        add("empty-part", el, r, Math.min(w, h), 1, `${nameOf(el)} is drawn at no ${w < 1 ? "width" : "height"}, so what is in it does not show.`);
    }

    if (media) return; // an icon or a picture is one thing: its inside is not walked
    // What applies to what is inside it.
    const paint = !page && /paint|content|strict/.test(cs.contain);
    const clipsX = !page && cs.overflowX !== "visible", clipsY = !page && cs.overflowY !== "visible";
    const ctx = { ...from };
    if (clipsX || clipsY || paint) {
      const pad = padOf(el, r), axis = { l: clipsX || paint ? pad.l : -Infinity, r: clipsX || paint ? pad.r : Infinity, t: clipsY || paint ? pad.t : -Infinity, b: clipsY || paint ? pad.b : Infinity };
      ctx.vis = meet(from.vis, axis);
      if (SCROLLS.has(cs.overflowX) || SCROLLS.has(cs.overflowY)) {
        ctx.port = pad;
        if (sideways(el, cs)) ctx.row = true;
        else if (SCROLLS.has(cs.overflowX)) ctx.edge = { l: Math.max(from.edge.l, pad.l), r: Math.min(from.edge.r, pad.r) };
      } else { ctx.cut = meet(from.cut, axis); ctx.cutEl = el; }
    }
    chain.push({ ctx, positioned: pos !== "static" || cs.transform !== "none" || cs.filter !== "none" || paint, holdsFixed: cs.transform !== "none" || cs.filter !== "none" || cs.perspective !== "none" || paint || /transform|filter|perspective/.test(cs.willChange) });
    for (const child of el.children) if (!SKIP.has(child.localName)) visit(child, ctx, still, hush, layer, outHere, painted, passHere, r, sideDone || sideHere);
    chain.pop();
  };
  visit(body, top, false, false, body, false, htmlPaint, true, rectOf(body), false);

  // no-gap: two filled boxes in one layer, neither inside the other, meeting on one axis by half the smaller one or more and no
  // more than 0.5 apart on the other, one of them rounded on that side. A pair inside a pair already said is not said again.
  const pairs = [];
  for (let i = 0; i < fills.length; i++) {
    for (let j = i + 1; j < fills.length; j++) {
      const a = fills[i], b = fills[j];
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const span = (lo1, hi1, lo2, hi2) => Math.min(hi1, hi2) - Math.max(lo1, lo2);
      let axis = null, gap = 0, first, second;
      if (span(a.r.l, a.r.r, b.r.l, b.r.r) >= 0.5 * Math.min(a.r.r - a.r.l, b.r.r - b.r.l)) {
        [first, second] = a.r.t <= b.r.t ? [a, b] : [b, a];
        gap = second.r.t - first.r.b;
        if (Math.abs(gap) <= 0.5 && (sideRadius(first.cs, "bottom", first.w) >= 4 || sideRadius(second.cs, "top", second.w) >= 4)) axis = "y";
      }
      if (!axis && span(a.r.t, a.r.b, b.r.t, b.r.b) >= 0.5 * Math.min(a.r.b - a.r.t, b.r.b - b.r.t)) {
        [first, second] = a.r.l <= b.r.l ? [a, b] : [b, a];
        gap = second.r.l - first.r.r;
        if (Math.abs(gap) <= 0.5 && (sideRadius(first.cs, "right", first.w) >= 4 || sideRadius(second.cs, "left", second.w) >= 4)) axis = "x";
      }
      if (axis) pairs.push({ a, b, axis, gap: r1(gap) || 0 });
    }
  }
  const within = (outer, inner) => outer === inner || outer.contains(inner);
  for (const p of pairs) {
    if (pairs.some((q) => q !== p && within(q.a.el, p.a.el) && within(q.b.el, p.b.el))) continue;
    add("no-gap", p.a.el, p.a.r, p.gap, 0, `${nameOf(p.a.el)} touches ${nameOf(p.b.el)} with no space between them.`, p.b.el, { gap: p.gap, axis: p.axis });
  }

  // keypad-foot: the innermost block holding a number pad, not in a scroller nor in a layer pinned at the foot, its bottom more
  // than 24 above the foot: the screen's, or the top of what stands at the foot below it (what ends within 48 of the screen's
  // bottom and shows something, a control, words or a fill: a fixed or sticky bar, a Continue button over the home indicator's
  // inset, a footer in the flow with one in it). A link right under the pad (Forgot PIN?) is not at the foot: the pad is lifted.
  const held = new Map(); // block → its controls
  for (const k of keys) for (let p = k.el.parentElement; p && p !== body && info.has(p); p = p.parentElement) (held.get(p) || held.set(p, []).get(p)).push(k);
  const groups = (list, at) => { const out = []; for (const v of list.map(at).sort((x, y) => x - y)) if (!out.length || v - out[out.length - 1].at(-1) > 2) out.push([v]); else out[out.length - 1].push(v); return out; };
  const pads = [...held].filter(([, ks]) => {
    if (ks.length < 10) return false;
    const widths = ks.map((k) => k.r.r - k.r.l), cols = groups(ks, (k) => (k.r.l + k.r.r) / 2), rows = groups(ks, (k) => (k.r.t + k.r.b) / 2);
    const digits = new Set(ks.map((k) => (k.el.textContent.trim().match(/^\d(?=\s|$)/) || [""])[0]).filter(Boolean));
    return cols.length >= 3 && rows.length >= 4 && Math.max(...widths) <= 1.1 * Math.min(...widths) && digits.size === 10;
  }).map(([el]) => el);
  for (const el of pads) {
    if (pads.some((o) => o !== el && el.contains(o))) continue; // the innermost
    const at = info.get(el), lay = info.get(at.layer);
    if (at.port || (at.layer !== body && lay && (lay.pos === "fixed" || lay.pos === "sticky") && lay.r.b >= height - 1)) continue;
    const below = bars.filter((b) => !b.el.contains(el) && !el.contains(b.el) && b.r.t >= at.r.b - 1 && (b.filled || !!b.el.textContent.trim() || keys.some((k) => b.el.contains(k.el))));
    const foot = Math.min(height, ...below.map((b) => b.r.t)), above = foot - at.r.b;
    if (above > 24) add("keypad-foot", el, at.r, above, 0, `${nameOf(el)} is a number pad ${Math.round(above)} px above the foot of the screen.`, null, { above: r1(above) });
  }

  // low-contrast: each element with words of its own, against what is behind it (WCAG 2).
  if (contrast) {
    const lum = (c) => { const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const ratioOf = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const el of worded) {
      const cs = style(el);
      if (inStandIn(el) || el.closest(":disabled, [aria-disabled='true']") || (cs.textShadow && cs.textShadow !== "none")) continue;
      // Up to the first solid fill: the fills on the way, the opacity before the first, a picture on the way.
      const fills = [], chain = [];
      let alpha = 1, picture = false, solid = null;
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
        const ns = style(n); chain.push(n);
        if (ns.backgroundImage !== "none") { picture = true; break; }
        const c = rgbaOf(ns.backgroundColor);
        if (c[3] > 0) { fills.push(c); if (c[3] >= 1) { solid = n; break; } }
        else if (!fills.length) alpha *= parseFloat(ns.opacity);
      }
      if (picture || !(alpha > 0)) continue;
      const own = lineRects(el), box = own.length ? union(own) : rectOf(el), cx = (box.l + box.r) / 2, cy = (box.t + box.b) / 2;
      if (pictured.some(({ el: p, r }) => !p.contains(el) && !el.contains(p) && !chain.includes(p) && cx >= r.l && cx <= r.r && cy >= r.t && cy <= r.b)) continue;
      let bg = [255, 255, 255];
      for (const c of fills.reverse()) bg = over(c, bg);
      const fc = rgbaOf(cs.color), fg = over([fc[0], fc[1], fc[2], fc[3] * alpha], bg);
      const size = parseFloat(cs.fontSize), need = size >= 24 || (size >= 18.66 && (parseInt(cs.fontWeight, 10) || 400) >= 700) ? 3 : 4.5, ratio = ratioOf(fg, bg);
      if (ratio >= need) continue;
      const shown = Math.floor(ratio * 10) / 10, behind = solid && solid !== body && body.contains(solid) ? solid : null;
      add("low-contrast", el, box, shown, need, `${nameOf(el)} has low contrast with what is behind it: ${shown}:1; it needs ${need}:1.`, behind);
    }
  }

  // no-picture: what the caller saw fail to decode, of the screen's own pictures, loaded with nothing to show (item 19, row 5). A
  // picture the walk didn't reach (inside what isn't drawn) is still said, after the others.
  if (pictures && pictures.failed && typeof pictures.failed.has === "function") {
    for (const img of doc.images) {
      const src = img.currentSrc || img.getAttribute("src") || "";
      if (!src) continue;
      let u; try { u = new URL(src, doc.baseURI); } catch { continue; }
      if (u.protocol !== "data:" && u.protocol !== "blob:" && u.origin !== pictures.origin) continue;
      if (inStandIn(img) || !img.complete || img.naturalWidth > 0 || !pictures.failed.has(img)) continue;
      if (!order.has(img)) order.set(img, index++);
      add("no-picture", img, rectOf(img), 0, 0, `${nameOf(img)} doesn’t load, so nothing shows there.`);
    }
  }

  // overlap: two in the same layer, neither inside the other, meeting more than 2 px each way; the largest meeting is said.
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i], b = items[j];
      if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      let best = null;
      for (const p of a.rects) for (const q of b.rects) { const m = meet(p, q); if (m.r - m.l > 2 && m.b - m.t > 2 && (!best || (m.r - m.l) * (m.b - m.t) > (best.r - best.l) * (best.b - best.t))) best = m; }
      if (best) add("overlap", a.el, best, Math.min(best.r - best.l, best.b - best.t), 2, `${nameOf(a.el)} overlaps ${nameOf(b.el)} by ${Math.round(best.r - best.l)} × ${Math.round(best.b - best.t)} px.`, b.el);
    }
  }
  const rank = (k) => LAYOUT_KINDS.indexOf(k);
  return out.sort((a, b) => rank(a.kind) - rank(b.kind) || order.get(a.el) - order.get(b.el) || (a.other && b.other ? order.get(a.other) - order.get(b.other) : 0));
}

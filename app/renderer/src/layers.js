// Layers: the tree a designer works with. Which elements are layers is the design-system
// profile's rule: elements carrying one of its classes (a class prefix), or every element when
// there is no design system. A profile may also name the attribute that marks a stand-in.

let RULE = { all: true }, STAND_IN = null;
export function useLayerRule(layers, standIn) { RULE = layers || { all: true }; STAND_IN = standIn || null; }

const SKIP = new Set(["script", "style", "br", "template"]);

// Images and icons (owner, 2026-12-16: "the assets are not able to be selected on the canvas: image, icon"; Canvas spec
// canvas-media-layers-ux.md): every <img> and every inline <svg> is a layer under any layer rule, with a class prefix or none, so
// a system with a prefix behaves as one without already did. Known by the element alone, never by a class (D1). What an svg
// draws (path, use, g) is the icon's, not a layer. An svg whose every child draws nothing (a sprite sheet: defs, symbols,
// gradients, a style…) is no layer, under any rule. By structure only, never by size: a layer does not come and go with the
// screen size (C11; ux ruling 3, 2026-12-16).
const UNDRAWN = new Set(["defs", "symbol", "title", "desc", "style", "metadata", "script", "lineargradient", "radialgradient", "pattern", "clippath", "mask", "filter", "marker"]);
const sheet = (el) => el.children.length > 0 && [...el.children].every((c) => UNDRAWN.has(c.localName.toLowerCase()));
/** An image (img) or an icon (an inline svg, not inside another, that draws something). */
const isMedia = (el) => el.localName === "img" || (el.localName === "svg" && !sheet(el) && !el.parentElement?.closest("svg"));

/** What kind of layer an element is (its design-system class, or its tag and first class), or null. */
export function layerClass(el) {
  if (RULE.classPrefix) return [...el.classList].find((c) => c.startsWith(RULE.classPrefix)) || null;
  if (SKIP.has(el.localName) || el.namespaceURI !== "http://www.w3.org/1999/xhtml" && el.localName !== "svg") return null;
  return el.classList.length ? `${el.localName}.${el.classList[0]}` : el.localName;
}

// Texts (owner, 2026-12-05; spec-text-edit.md §1): a text is an element with words of its own (a non-blank text node), not
// inside another text. With a layer prefix, each text is a layer too, named by what it is; what is inside it to set its words
// (b, em, a, span…) is part of it, not a layer. A design-system layer, an instance or an icon inside a text stays what it is
// and is kept when the text is edited. A system with no prefix already has every element a layer: only which are texts is new.
const INLINE = new Set(["b", "strong", "i", "em", "u", "s", "a", "span", "small", "sup", "sub", "mark", "code", "br"]);
const NAMES = { label: "Label", h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", h5: "Heading", h6: "Heading", p: "Paragraph", button: "Button", a: "Link", li: "List item" }; // as the Text section names them (app.js)
const HTML = "http://www.w3.org/1999/xhtml";
const words = (el) => el.namespaceURI === HTML && [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()); // an icon's <text> is the icon's
/** All the words of a text, as one line: a line break (<br>) reads as a space (review, 2026-12-05: "Dòng mộtDòng hai"). */
export const allWords = (el) => { const out = [], walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) out.push(c.data); else if (c.nodeType === 1 && !SKIP.has(c.localName)) walk(c); else if (c.nodeType === 1 && c.localName === "br") out.push(" "); } }; walk(el); return out.join("").replace(/\s+/g, " ").trim(); };
/** A layer by the design system's own rule: its class (every element, with no prefix), a stand-in, an instance. Before texts
 *  were layers, these were the only ones: what an instance's old keys were made from (instances.js). */
export const ruleLayer = (el) => el.hasAttribute("data-bk-instance") || !!layerClass(el) || (!!STAND_IN && el.hasAttribute(STAND_IN));
/** Inside a text, an element that is part of its words: an inline element that is no layer of the design system's. */
export const partOfText = (el) => el.namespaceURI === HTML && INLINE.has(el.localName) && !el.hasAttribute("data-bk-instance") && !(STAND_IN && el.hasAttribute(STAND_IN)) && !(RULE.classPrefix && layerClass(el));
/** A text emptied by hand (D4) has no words left; with a prefix, it is still known by the layer id it was given as a text. */
const NO_WORDS = new Set(["img", "picture", "video", "audio", "canvas", "iframe", "object", "embed", "input", "select", "textarea", "hr", "br", "wbr"]);
const emptied = (el) => !!RULE.classPrefix && el.namespaceURI === HTML && !NO_WORDS.has(el.localName) && el.hasAttribute("data-layer") && !ruleLayer(el) && !el.textContent.trim() && [...el.children].every((c) => c.localName === "br");
/** The text an element is, or is in: the outermost element with words reached through parts of a text; or null. */
export function textOf(el) {
  let t = null;
  for (let n = el; n && n.localName !== "body" && n.localName !== "html"; n = n.parentElement) { if (words(n)) t = n; if (!partOfText(n)) break; }
  return t || (el && emptied(el) ? el : null);
}
export const isText = (el) => textOf(el) === el;
/** What a text is called: by its element (a label, a heading…), else Text. */
export const textName = (el) => NAMES[el.localName] || "Text";

// What a layer is called (owner, 2026-12-06; design-exp-names-spec.md §1): what a designer reads, never code. The first of:
// an instance's component; a placeholder's own description; the design system's component, by any of its classes that is a
// component's root class (the first component listed, when several share it); a part of the component it sits in, by its class
// minus that component's root class ("kb-amount__currency" in Amount: "Currency"); a text, by what it is; its role; and only
// a custom element by its tag. The code (tag and classes) is Inspect's (V10). Nothing here knows one system's classes (D1):
// the root classes are the system's own, from its profile.
const ROLES = { button: "Button", link: "Link", textbox: "Input", searchbox: "Input", combobox: "Select", listbox: "Select", checkbox: "Checkbox", radio: "Radio", switch: "Switch",
  slider: "Slider", img: "Image", list: "List", listitem: "List item", table: "Table", row: "Row", cell: "Cell", gridcell: "Cell", columnheader: "Cell", rowheader: "Cell",
  banner: "Header", contentinfo: "Footer", navigation: "Navigation", main: "Main", complementary: "Sidebar", region: "Section", article: "Article", form: "Form",
  dialog: "Dialog", alertdialog: "Dialog", tab: "Tab", tablist: "Tabs", radiogroup: "Group", group: "Group", separator: "Divider", heading: "Heading" };
const TAGS = { button: "Button", textarea: "Input", select: "Select", img: "Image", picture: "Image", svg: "Icon", video: "Video", canvas: "Canvas", ul: "List", ol: "List",
  li: "List item", table: "Table", tr: "Row", td: "Cell", th: "Cell", header: "Header", footer: "Footer", nav: "Navigation", main: "Main", aside: "Sidebar",
  section: "Section", article: "Article", form: "Form", dialog: "Dialog", fieldset: "Group", hr: "Divider" };
const INPUTS = { button: "Button", submit: "Button", reset: "Button", image: "Button", checkbox: "Checkbox", radio: "Radio", range: "Slider" };
/** What an element is by its role: its ARIA role first, then the element; a custom element by its tag; else Frame (Figma's word for a box). */
export function roleName(el) {
  const role = (el.getAttribute("role") || "").trim().split(/\s+/)[0].toLowerCase();
  if (el.localName === "svg" && role === "img") return "Icon"; // an icon labelled for readers is still an icon (spec §1)
  if (ROLES[role]) return ROLES[role];
  const tag = el.localName;
  if (tag === "input") return INPUTS[(el.getAttribute("type") || "").toLowerCase()] || "Input";
  if (tag === "a") return el.hasAttribute("href") ? "Link" : "Frame";
  if (TAGS[tag]) return TAGS[tag];
  return tag.includes("-") ? tag : "Frame";
}
const readable = (s) => { const t = s.replace(/^[-_]+/, "").replace(/[-_]+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };
/** A layer's own words, said beside its name: a text's words; else its label for readers (aria-label, then what aria-labelledby
 *  points at); else an input's value, then its placeholder; else an image's alt; else the words it has of its own. "" when none. */
export function wordsOf(el, text) {
  if (text) return allWords(el);
  const said = (v) => String(v || "").replace(/\s+/g, " ").trim();
  const label = said(el.getAttribute("aria-label"));
  if (label) return label;
  const by = said(el.getAttribute("aria-labelledby")).split(" ").filter(Boolean).map((id) => el.ownerDocument.getElementById(id)).filter(Boolean).map((n) => allWords(n)).join(" ").trim();
  if (by) return by;
  if (el.localName === "input" || el.localName === "textarea") return said(el.localName === "input" ? el.getAttribute("value") : el.textContent) || said(el.getAttribute("placeholder"));
  if (el.localName === "img") return said(el.getAttribute("alt"));
  if (el.localName === "svg") return said(el.getAttribute("data-icon")); // which icon it is: the value the swap writes (spec §1)
  return words(el) ? allWords(el) : ""; // words of its own inside a text it is part of ("VND" in "24,580,000 VND")
}

/** components: [{ name, rootClass }] from the profile. Returns root layers: { el, name, known, proto, text, isText, children }.
 *  An instance's layers are every layer of its component, by the same rule (owner, 2026-12-17, Q1 of the component links spec,
 *  superseding "an instance's layers are its texts" of 2026-12-05): each can be selected, so a link can be set on it. What can
 *  be changed on one stays its words and its link (app.js); its structure and style are the component's. */
export function buildLayers(doc, components) {
  const names = new Map();
  for (const c of components) if (c.rootClass && !names.has(c.rootClass)) names.set(c.rootClass, c.name); // shared by several: the first listed
  /** The design system's component an element is, by any of its classes: { name, root } or null. */
  const componentOf = (el) => { for (const c of el.classList) if (names.has(c)) return { name: names.get(c), root: c }; return null; };
  /** A part of the nearest component it sits in: its class minus that component's root class, made readable; or "". */
  const partOf = (el) => {
    for (let p = el.parentElement; p && p.localName !== "body"; p = p.parentElement) {
      const owner = componentOf(p);
      if (!owner) continue;
      for (const c of el.classList) if (c.length > owner.root.length + 1 && c.startsWith(owner.root) && /[-_]/.test(c[owner.root.length])) { const rest = readable(c.slice(owner.root.length)); if (rest) return rest; }
      return "";
    }
    return "";
  };
  const nameOf = (el, proto, text) => {
    const placeholder = proto ? String(el.getAttribute(STAND_IN) || "").replace(/\s+/g, " ").trim() : "";
    if (placeholder) return { name: placeholder, known: false };
    const component = componentOf(el);
    if (component) return { name: component.name, known: true };
    return { name: partOf(el) || (text ? textName(el) : roleName(el)), known: false };
  };
  const layerOf = (el, proto, text) => ({ el, ...nameOf(el, proto, text), proto, isText: text, text: wordsOf(el, text), children: [] }); // a text says all its words, its formatted ones too
  const walk = (el, out, inText = false) => {
    for (const child of el.children) {
      if (SKIP.has(child.localName)) continue;
      // An instance of a component made in the file is one layer: what is inside follows the component (instances.js).
      if (child.hasAttribute("data-bk-instance")) { out.push({ el: child, name: child.getAttribute("data-bk-instance"), known: true, instance: true, proto: false, text: wordsOf(child, false), children: walk(child, []) }); continue; }
      if (RULE.classPrefix && inText && partOfText(child)) { walk(child, out, true); continue; } // its words are the text's
      if (child.localName === "svg" && sheet(child)) continue; // a sprite sheet: nothing drawn, no layer
      const cls = layerClass(child), proto = !!STAND_IN && child.hasAttribute(STAND_IN), text = isText(child);
      if (!cls && !proto && !text && !isMedia(child)) { walk(child, out); continue; }
      const layer = layerOf(child, proto, text);
      if (child.localName !== "svg") walk(child, layer.children, text); // an icon is one layer, not its paths
      out.push(layer);
    }
    return out;
  };
  return walk(doc.body, []);
}

/** The neighbour a layer can swap places with: the adjacent sibling element, if it is a layer too.
 *  Baker does not judge whether the new order suits the design system; a review can. */
export function likeSibling(el, dir) {
  const other = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
  return other && !SKIP.has(other.localName) && (layerClass(other) || (STAND_IN && other.hasAttribute(STAND_IN))) ? other : null;
}

/** The text-only elements a layer owns: inside it, but not inside one of its child layers. Text with line breaks (<br>) is
 *  text-only too (owner, 2026-12-05): the Text section shows it, to read. */
export function textParts(layer) {
  const out = [];
  const walk = (el) => {
    if ([...el.children].every((c) => c.localName === "br")) { if (el.textContent.trim() && el.localName !== "script" && el.localName !== "style") out.push(el); return; }
    for (const child of el.children) if (!layer.children.some((l) => l.el === child)) walk(child);
  };
  walk(layer.el);
  return out;
}

/** The icons (any inline svg) and images (any img) a layer owns: inside it, not inside a child layer. */
export function ownedMedia(layer) {
  const icons = [], images = [];
  const walk = (el) => {
    if (el.localName === "svg") return void icons.push(el);
    if (el.localName === "img") return void images.push(el);
    for (const child of el.children) if (!layer.children.some((l) => l.el === child)) walk(child);
  };
  walk(layer.el);
  return { icons, images };
}

export function findLayer(layers, el) {
  for (const l of layers) {
    if (l.el === el) return l;
    const hit = findLayer(l.children, el);
    if (hit) return hit;
  }
  return null;
}

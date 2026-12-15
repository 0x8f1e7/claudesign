// Tokens of a design system, two ways in.
//
// 1. tokens.json, in the layout of Claude's Design System artifact (PLAN.md, "Own design systems"):
//    { color: { themes: [{ id, name }], tokens: [{ name, value: "#…" | { <theme>: "#…" } | "{alias}", usage }] },
//      spacing | radius | shadow | <other>: { tokens: [{ name, value, usage }] },
//      type: { fonts: [{ family, file, weight, style }], families: { <key>: "<stack>" }, groups: [{ name, family, styles: [{ name, fontSize, … }] }] } }
//    It is the one source: the stylesheet is compiled from it, as that format compiles its own.
// 2. A stylesheet only: the custom properties it declares are the tokens (names; the frame is asked for values).
//
// Everything read here is data from a design system's author. A value goes into a stylesheet only
// if it matches what a value of its kind can be; anything else is left out and counted, never
// passed through. So a tokens.json cannot close a rule, open another, or name a file to load.

const MAX = 600;
/** Names of the custom properties declared in `css`, in order of first appearance. */
export function tokenNames(css) {
  const names = new Set();
  for (const m of String(css).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/(?:^|[;{\s])(--[a-zA-Z0-9_-]{1,80})\s*:/g)) {
    names.add(m[1]);
    if (names.size >= MAX) break;
  }
  return [...names];
}

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const COLOR_FN = /^(?:rgba?|hsla?|oklch|oklab|lab|lch|color)\(\s*[A-Za-z0-9 .,%/+-]*\)$/; // plain arguments only: no var(), url(), nested functions
const ALIAS = /^\{([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\}$/;
const LENGTH = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)?$/;
const PLAIN = /^[A-Za-z0-9 #%(),./+_-]{1,200}$/; // a single plain CSS value
const SHADOW = /^[A-Za-z0-9 #%(),./+_-]{1,400}$/;
const STACK = /^[^;{}<>\\()]{1,200}$/;
const balanced = (v) => { let d = 0; for (const c of v) { if (c === "(") d++; else if (c === ")" && --d < 0) return false; } return d === 0; };
const noLoad = (v) => !/url\(|var\(|expression\(|@|\/\*/i.test(v);
const prop = (name) => "--" + name.replace(/\./g, "\\.");
const list = (family, bad = null) => (family && Array.isArray(family.tokens) ? family.tokens.filter((t) => {
  const ok = t && typeof t === "object" && typeof t.name === "string" && NAME.test(t.name.replace(/^(--|\.)/, ""));
  if (!ok && bad) bad.push(`a token named "${String(t?.name ?? "").slice(0, 40)}"`); // a name Baker can't use
  return ok;
}) : []);
const nameOf = (t) => t.name.replace(/^(--|\.)/, "");
const usageOf = (t) => (typeof t.usage === "string" ? t.usage.replace(/\s+/g, " ").trim().slice(0, 300) : "");

/** What tokens.json holds, as Baker uses it: { name, themes, release, tokens: [{ name: "--x", kind, usage }], dropped } and the compiled stylesheet. */
export function readTokens(json, { fontUrl = (file) => file } = {}) {
  const t = json && typeof json === "object" && !Array.isArray(json) ? json : {};
  const themes = (Array.isArray(t.color?.themes) ? t.color.themes : []).filter((x) => x && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(x.id)).slice(0, 8).map((x) => ({ id: x.id.toLowerCase(), name: typeof x.name === "string" ? x.name.slice(0, 40) : x.id }));
  const first = themes[0]?.id || "light";
  const out = [], seen = new Set(), bad = [];
  let dropped = 0;
  // family: the tokens.json family it was written in (color, spacing, radius, shadow, type, or another family's own key): the
  // Design panel lists a field's tokens by it (Choose token, 2026-12-05).
  let family = "";
  const add = (name, kind, usage) => { if (seen.has(name) || out.length >= MAX) return false; seen.add(name); out.push({ name: prop(name).replace(/\\\./g, "."), css: prop(name), kind, family, usage }); return true; };

  // Colours and shadows have a value per theme; a theme without one takes the first theme's.
  const perTheme = { [first]: [] };
  for (const th of themes.slice(1)) perTheme[th.id] = [];
  const colorNames = new Set(list(t.color).map(nameOf));
  const themed = (tok, ok, kind) => {
    const name = nameOf(tok), raw = tok.value;
    const values = typeof raw === "string" ? { [first]: raw } : raw && typeof raw === "object" ? raw : {};
    const clean = {};
    for (const id of Object.keys(perTheme)) {
      const v = typeof values[id] === "string" ? values[id].trim() : null;
      if (v == null) continue;
      const alias = kind === "color" && ALIAS.exec(v);
      if (alias) { if (alias[1] !== name && colorNames.has(alias[1])) clean[id] = `var(${prop(alias[1])})`; }
      else if (ok(v)) clean[id] = kind === "color" && HEX.test(v) ? v.toLowerCase() : v;
    }
    if (clean[first] == null) clean[first] = Object.values(clean)[0]; // only in a later theme: borrowed for the first
    if (clean[first] == null || !add(name, kind, usageOf(tok))) { dropped++; bad.push(`${kind} "${name}"`); return; }
    // Every theme declares every token (a theme without its own value repeats the first's), as the format's own stylesheet does:
    // a themed part inside a page of another theme then gets the whole set.
    for (const id of Object.keys(perTheme)) perTheme[id].push(`  ${prop(name)}: ${clean[id] ?? clean[first]};`);
  };
  // Entries whose name can't be used are counted too (they are filtered out before the loops below see them).
  for (const key of Object.keys(t)) if (key !== "type" && t[key] && Array.isArray(t[key].tokens)) list(t[key], bad);
  dropped += bad.length;
  family = "color";
  for (const tok of list(t.color)) themed(tok, (v) => HEX.test(v) || (COLOR_FN.test(v) && noLoad(v)), "color");
  family = "shadow";
  for (const tok of list(t.shadow)) themed(tok, (v) => SHADOW.test(v) && balanced(v) && noLoad(v), "shadow");

  // Everything else has one value.
  const root = [];
  const single = (tok, ok, kind, fix = (v) => v) => {
    const v = typeof tok.value === "number" ? String(tok.value) : typeof tok.value === "string" ? tok.value.trim() : "";
    if (!ok(v) || !add(nameOf(tok), kind, usageOf(tok))) { dropped++; bad.push(`"${nameOf(tok)}"`); return; }
    root.push(`  ${prop(nameOf(tok))}: ${fix(v)};`);
  };
  const px = (v) => (/^-?(?:\d+\.?\d*|\.\d+)$/.test(v) && v !== "0" ? v + "px" : v); // a bare number is pixels
  family = "spacing";
  for (const tok of list(t.spacing)) single(tok, (v) => LENGTH.test(v), "length", px);
  family = "radius";
  for (const tok of list(t.radius)) single(tok, (v) => LENGTH.test(v), "length", px);
  for (const key of Object.keys(t).filter((k) => !["color", "shadow", "spacing", "radius", "type", "name", "version", "meta"].includes(k)).slice(0, 12)) {
    family = NAME.test(key) ? key : ""; // the author's own key, sent with every token of it: a name, never any string (a 2 MB key × 600 tokens)
    for (const tok of list(t[key])) single(tok, (v) => PLAIN.test(v) && balanced(v) && noLoad(v), "other");
  }

  // Type: a custom property per family, a class per style, a face per font file.
  const families = t.type?.families && typeof t.type.families === "object" ? Object.entries(t.type.families).filter(([k, v]) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/.test(k) && typeof v === "string" && STACK.test(v) && (v.match(/"/g) || []).length % 2 === 0) : [];
  family = "type";
  for (const [key, stack] of families) if (add(`font-${key.toLowerCase()}`, "font", "")) root.push(`  ${prop("font-" + key.toLowerCase())}: ${stack};`);
  const familyKeys = new Set(families.map(([k]) => k.toLowerCase()));
  const classes = [];
  for (const group of (Array.isArray(t.type?.groups) ? t.type.groups : []).slice(0, 12)) {
    for (const st of (Array.isArray(group?.styles) ? group.styles : []).slice(0, 80)) {
      if (!st || typeof st.name !== "string" || !NAME.test(st.name) || !LENGTH.test(String(st.fontSize ?? ""))) { dropped++; bad.push(`the text style "${String(st?.name ?? "").slice(0, 40)}"`); continue; }
      const fam = String(st.family || group.family || "").toLowerCase();
      const weight = String(st.fontWeight ?? ""), lh = String(st.lineHeight ?? ""), ls = String(st.letterSpacing ?? "");
      // The style as one custom property too (a `font` shorthand), as the format's own stylesheet has it.
      const okWeight = /^(?:[1-9]\d{0,2}|1000)$/.test(weight) ? weight : "400", okLh = LENGTH.test(lh) && lh !== "" ? (/^\d*\.?\d+$/.test(lh) && Number(lh) < 10 ? lh : px(lh)) : "normal";
      if (familyKeys.has(fam) && add(`text-${st.name}`, "font", usageOf(st))) root.push(`  ${prop("text-" + st.name)}: ${okWeight} ${px(String(st.fontSize))}/${okLh} var(--font-${fam});`);
      classes.push(`.${st.name.replace(/\./g, "\\.")} {${familyKeys.has(fam) ? ` font-family: var(--font-${fam});` : ""} font-size: ${px(String(st.fontSize))};${/^(?:[1-9]\d{0,2}|1000)$/.test(weight) ? ` font-weight: ${weight};` : ""}${LENGTH.test(lh) ? ` line-height: ${/^\d*\.?\d+$/.test(lh) && Number(lh) < 10 ? lh : px(lh)};` : ""}${LENGTH.test(ls) && ls !== "" ? ` letter-spacing: ${px(ls)};` : ""}${st.fontStyle === "italic" ? " font-style: italic;" : ""} }`);
    }
  }
  const faces = [], fonts = [];
  for (const f of (Array.isArray(t.type?.fonts) ? t.type.fonts : []).slice(0, 64)) {
    const file = typeof f?.file === "string" ? (f.file.includes("/") ? f.file : `fonts/${f.file}`) : "";
    if (!f || typeof f.family !== "string" || !/^[A-Za-z0-9 _-]{1,60}$/.test(f.family) || !/^fonts\/[A-Za-z0-9_][A-Za-z0-9._-]*\.(woff2|woff|ttf|otf)$/.test(file)) { dropped++; continue; }
    const weight = /^(?:\d{1,4})(?: \d{1,4})?$/.test(String(f.weight ?? "")) ? String(f.weight) : "400";
    fonts.push(file);
    faces.push(`@font-face { font-family: "${f.family}"; src: url("${fontUrl(file)}"); font-weight: ${weight}; font-style: ${f.style === "italic" ? "italic" : "normal"}; font-display: swap; }`);
  }

  const title = typeof t.name === "string" ? t.name.replace(/[*/\r\n]/g, " ").slice(0, 80) : "tokens";
  const css = [`/* ${title} — compiled by Claudesign from tokens.json */`,
    `:root, [data-theme="${first}"] {`, ...perTheme[first], "}",
    ...themes.slice(1).flatMap((th) => (perTheme[th.id].length ? [`[data-theme="${th.id}"] {`, ...perTheme[th.id], "}"] : [])),
    ...(root.length ? [":root {", ...root, "}"] : []), ...classes, ...faces].join("\n") + "\n";
  const release = [t.meta?.release, t.version].map((v) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, 30) : "")).find((v) => /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(v)) || null;
  return { themes, release, tokens: out, css, fonts, dropped, droppedNames: bad.slice(0, 12) };
}

/** A tokens.json made from what a stylesheet declares on its root: the colours and lengths among its
 *  custom properties, per theme where it has [data-theme="…"] blocks. Null if it declares none.
 *  The stylesheet still declares them itself; this only makes them listed, with their kinds. */
export function tokensFromCss(css, name) {
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, "");
  const colors = new Map(), lengths = new Map(), themes = ["light"];
  for (const rule of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = rule[1].trim();
    const themed = /\[data-theme=["']?([A-Za-z0-9_-]{1,40})["']?\]/.exec(selector);
    if (!/(^|,|\s):root\b|^html\b/.test(selector) && !themed) continue;
    const onRoot = /(^|,|\s):root\b|^html\b/.test(selector);
    const theme = onRoot ? "light" : themed[1].toLowerCase();
    if (!themes.includes(theme) && themes.length < 8) themes.push(theme);
    for (const d of rule[2].matchAll(/(?:^|;)\s*--([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\s*:\s*([^;]+)/g)) {
      const n = d[1], v = d[2].trim();
      if (HEX.test(v) || (COLOR_FN.test(v) && noLoad(v))) { const t = colors.get(n) || {}; t[theme] = v; colors.set(n, t); }
      else if (onRoot && LENGTH.test(v) && v !== "") lengths.set(n, v);
    }
  }
  if (!colors.size && !lengths.size) return null;
  const used = themes.filter((t) => t === "light" || [...colors.values()].some((v) => v[t]));
  const radius = [...lengths].filter(([n]) => /radius|round|corner/i.test(n)), spacing = [...lengths].filter(([n]) => !/radius|round|corner/i.test(n));
  return { name, version: 1, meta: { source: "derived by Claudesign from the custom properties of a stylesheet" },
    color: { themes: used.map((id) => ({ id, name: id[0].toUpperCase() + id.slice(1) })), tokens: [...colors].slice(0, 600).map(([n, value]) => ({ name: n, value: used.length > 1 ? value : value.light ?? Object.values(value)[0], usage: "" })) },
    spacing: { tokens: spacing.slice(0, 60).map(([n, value]) => ({ name: n, value, usage: "" })) },
    radius: { tokens: radius.slice(0, 60).map(([n, value]) => ({ name: n, value, usage: "" })) } };
}

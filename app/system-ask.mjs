// What a design system's chat request gives the model (/api/system/ask; MS-3 C, 2026-12-07: "sends only what the request
// needs"). The page sends the whole draft; the model is given the parts the request is about, and the whole only when the
// request cannot be narrowed.
//
// The rule, for any design system (D1: nothing here knows one system's names; what a system has is read from its draft):
//   1. A request names a component when its name (ActionButton, "action button", "action-button") or its root class is in
//      the request as a word of its own; it names a token when its CSS variable (--radius-8) is, or its name (radius-8) when
//      that name has a letter and 3 characters or more. Case does not matter. A request that answers the model's question
//      carries the request it answers, so a follow-up names what the first one named.
//   2. Narrowed, the model gets: the README and the tokens file always (with a request about tokens only, the families of
//      the tokens it names; the others are listed by name); each named component in full (guidelines and preview); the
//      components a named one uses (its preview carries their root class) by their guidelines; every other component as
//      one line (name, root class, summary, and which named tokens it uses, by a rule, its guidelines or its preview); and
//      only the stylesheet rules that concern them: a rule whose selector has a named or used component's class, or whose
//      text has a named token's variable or a named text style's class, each exactly as written, so a cssEdits find still
//      matches.
//   3. The whole draft, as before, when: nothing is named; documents or pictures go with the request (what they ask for
//      can't be read for names here); the request names more than a third of the components (and more than 8); the whole
//      is small (WHOLE_UNDER: under it the saving is a few cents and nothing is hidden); or the narrowed input would not be
//      at least a quarter smaller.

export const WHOLE_UNDER = 32 * 1024;
const MANY = 8;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A pattern that finds `word` on its own: a letter, digit, _ or - on either side makes it part of a longer name. */
const alone = (word) => `(?<![\\p{L}\\p{N}_-])${word}(?![\\p{L}\\p{N}_-])`;
const compiled = new Map(); // a pattern is tested against every rule: made once
const has = (text, pattern) => { let re = compiled.get(pattern); if (!re) { if (compiled.size > 2000) compiled.clear(); re = new RegExp(pattern, "iu"); compiled.set(pattern, re); } return re.test(text); };
/** A component's name as a designer may write it: as it is, or its words apart (ActionButton, action button, action-button). */
const nameWords = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2").split(" ").map(esc).join("[\\s_-]?");
const summaryOf = (doc) => String(doc || "").replace(/^#.*$/gm, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0].slice(0, 180);

/** Every token the tokens file declares: { family, name, css, cls? }, cls for a text style (it is also a class). */
export function tokenList(tokens) {
  const out = [];
  if (!tokens || typeof tokens !== "object") return out;
  for (const [family, v] of Object.entries(tokens)) {
    if (!v || typeof v !== "object") continue;
    if (family === "type") {
      for (const key of Object.keys(v.families && typeof v.families === "object" ? v.families : {})) out.push({ family, name: `font-${key.toLowerCase()}`, css: `--font-${key.toLowerCase()}` });
      for (const g of Array.isArray(v.groups) ? v.groups : []) for (const st of Array.isArray(g?.styles) ? g.styles : []) if (typeof st?.name === "string" && st.name) out.push({ family, name: st.name, css: `--text-${st.name}`, cls: st.name });
    } else if (Array.isArray(v.tokens)) {
      for (const t of v.tokens) if (typeof t?.name === "string" && t.name.replace(/^(--|\.)/, "")) { const name = t.name.replace(/^(--|\.)/, ""); out.push({ family, name, css: `--${name}` }); }
    }
  }
  return out;
}

/** The stylesheet as it is written, cut into its top-level pieces, each exactly as written (with the comments before it):
 *  { text, head, body, inner? }. A block of rules (@media, @supports, @container, @layer, @scope, @document) has its
 *  rules as inner pieces. Comments and strings are skipped when braces are counted. */
export function cssPieces(css) {
  const out = [];
  let i = 0, start = 0, depth = 0, open = -1;
  const n = css.length;
  while (i < n) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") { const end = css.indexOf("*/", i + 2); i = end < 0 ? n : end + 2; continue; }
    if (c === '"' || c === "'") { i++; while (i < n && css[i] !== c) { if (css[i] === "\\") i++; i++; } i++; continue; }
    if (c === "{") { if (depth === 0) open = i; depth++; }
    else if (c === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0 && open >= 0) {
        const text = css.slice(start, i + 1).trim(), head = css.slice(start, open).replace(/\/\*[\s\S]*?\*\//g, "").trim(), body = css.slice(open + 1, i);
        const piece = { text, head, body };
        if (/^@(media|supports|container|layer|scope|document)\b/i.test(head)) piece.inner = cssPieces(body);
        out.push(piece);
        start = i + 1; open = -1;
      }
    } else if (c === ";" && depth === 0) {
      out.push({ text: css.slice(start, i + 1).trim(), head: css.slice(start, i).replace(/\/\*[\s\S]*?\*\//g, "").trim(), body: "" });
      start = i + 1;
    }
    i++;
  }
  return out.filter((p) => p.text);
}

/** The pieces `keep(piece)` takes, as text: a block of rules is shown with only its kept rules inside it. */
function cssExcerpt(pieces, keep) {
  const out = [];
  for (const p of pieces) {
    if (p.inner) { const inner = p.inner.filter((q) => keep(q)); if (inner.length) out.push(`${p.head} {\n${inner.map((q) => q.text).join("\n")}\n}`); }
    else if (keep(p)) out.push(p.text);
  }
  // A keyframes block that a kept rule animates with.
  const kept = out.join("\n");
  for (const p of pieces) { const m = /^@(?:-webkit-)?keyframes\s+([A-Za-z0-9_-]+)/i.exec(p.head); if (m && !out.includes(p.text) && has(kept, alone(esc(m[1])))) out.push(p.text); }
  return out.join("\n");
}

/** What the request names, read from the draft: { components: [names], tokens: [{ family, name, css, cls? }] }. */
export function namedIn(request, draft) {
  // A plain search first, the pattern only where it may match: a Unicode pattern costs about half a millisecond to make.
  const low = request.toLowerCase(), squeezed = low.replace(/[\s_-]+/g, ""), may = (w) => low.includes(w.toLowerCase());
  const components = draft.components.filter((c) => (squeezed.includes(c.name.toLowerCase()) && has(request, alone(nameWords(c.name)))) || (c.rootClass && may(c.rootClass) && has(request, alone(esc(c.rootClass))))).map((c) => c.name);
  const tokens = tokenList(draft.tokens).filter((t) => may(t.name) && (has(request, alone(esc(t.css))) || (/\p{L}/u.test(t.name) && t.name.length >= 3 && has(request, alone(esc(t.name))))));
  return { components, tokens };
}

/** The model's input for a request about a design system: the whole draft, or the parts the request names (the rule above).
 *  name: the system's name; said: what was said before, as talkOf writes it ("" for none: the input is as it was without it),
 *  after the design system and before the attachments; attached: the attachments' text ("" for none), pictures: how many go with it; safe: what makes a
 *  value safe to put inside a block. → { input, narrowed: null | { components, uses, tokenUsers, tokens }, cut }. */
export function systemAskInput({ name, draft: d, request, said = "", attached = "", pictures = 0, stylesheetLimit, safe }) {
  const tag = (t, attrs, body) => `<${t}${attrs}>\n${safe(body)}\n</${t}>`;
  const component = (c, preview = true) => `<component name="${c.name}" root-class="${safe(c.rootClass).replace(/"/g, "'")}"${preview ? "" : ' preview="not-shown"'}>\n${tag("guidelines", "", c.readme)}${preview ? `\n${tag("preview", "", c.preview)}` : ""}\n</component>`;
  const stylesheet = (css, attrs = "") => { const cut = css.length > stylesheetLimit; return { text: tag("stylesheet", `${attrs}${cut ? ' cut-short="yes"' : ""}`, cut ? css.slice(0, stylesheetLimit) : css), cut }; };
  const assemble = (parts) => [...parts, said.trimEnd(), attached.trimEnd(), `<request>\n${safe(request)}\n</request>`, ""].filter((x, i, all) => x !== "" || i === all.length - 1).join("\n");
  const head = (excerpt) => `<design-system name="${safe(name).replace(/"/g, "'")}"${excerpt ? ' parts="excerpt"' : ""}>`;

  const wholeSheet = stylesheet(d.bundleCss);
  const whole = { input: assemble([head(false), tag("readme", "", d.readme), tag("tokens", "", JSON.stringify(d.tokens, null, 1)), ...d.components.map((c) => component(c)), wholeSheet.text, "</design-system>"]), narrowed: null, cut: wholeSheet.cut };
  if (whole.input.length <= WHOLE_UNDER || attached.trim() || pictures) return whole;
  const named = namedIn(request, d);
  if (!named.components.length && !named.tokens.length) return whole;
  if (named.components.length > MANY && named.components.length > d.components.length / 3) return whole;

  const byName = new Map(d.components.map((c) => [c.name, c]));
  const classesIn = (html) => new Set((String(html).match(/\bclass\s*=\s*"([^"]*)"/gi) || []).flatMap((m) => m.replace(/^[^"]*"|"$/g, "").split(/\s+/)).filter(Boolean));
  // What a named component uses: the components whose root class its preview carries.
  const full = new Set(named.components), uses = new Set();
  for (const n of named.components) { const there = classesIn(byName.get(n).preview); for (const c of d.components) if (!full.has(c.name) && c.rootClass && there.has(c.rootClass)) uses.add(c.name); }
  // The stylesheet's rules for those components and tokens.
  const pieces = cssPieces(d.bundleCss);
  const classOf = (root) => `\\.${esc(root)}(?![A-Za-z0-9])`; // the root class and its parts (.chip, .chip-label, .chip--on)
  const roots = [...full, ...uses].map((n) => byName.get(n).rootClass).filter(Boolean);
  // And the classes a named component's preview uses: a component's parts need not start with its root class (.sheet in
  // .bs > .sheet), and the preview is where they are seen together.
  const parts = [...new Set(named.components.flatMap((n) => [...classesIn(byName.get(n).preview)]))].filter((c) => /^[A-Za-z_][A-Za-z0-9_-]*$/.test(c));
  const ownAt = [...roots.map(classOf), ...parts.map((c) => `\\.${esc(c)}(?![A-Za-z0-9_-])`)].join("|");
  const tokenAt = named.tokens.map((t) => `${esc(t.css)}(?![A-Za-z0-9_-])${t.cls ? `|\\.${esc(t.cls)}(?![A-Za-z0-9_-])` : ""}`).join("|");
  const keep = (p) => (ownAt && has(p.head, ownAt)) || (tokenAt && has(p.text, tokenAt));
  const excerpt = cssExcerpt(pieces, keep);
  // The components that use a named token: a rule of theirs in the excerpt, or their guidelines or preview, has it. Each is
  // a line that says which; its rules are in the excerpt. Their guidelines and previews are not given: measured on a real
  // system (H4), a colour used by 42 of 50 components brought 820 KB of them, for a request that changes one value.
  const tokenUsers = new Map(); // name → the named tokens it uses
  if (tokenAt) {
    for (const c of d.components) {
      if (full.has(c.name) || uses.has(c.name)) continue;
      const rules = c.rootClass ? cssExcerpt(pieces, (p) => has(p.head, classOf(c.rootClass))) : "";
      const used = named.tokens.filter((t) => { const at = `${esc(t.css)}(?![A-Za-z0-9_-])${t.cls ? `|\\.${esc(t.cls)}(?![A-Za-z0-9_-])` : ""}`; return has(rules, at) || has(c.readme, at) || has(c.preview, at) || (t.cls && classesIn(c.preview).has(t.cls)); });
      if (used.length) tokenUsers.set(c.name, used.map((t) => t.css));
    }
  }
  // Tokens: whole when a component is named (its styles may use any token); with tokens only, the families they are in.
  let tokensText = JSON.stringify(d.tokens, null, 1), left = [];
  if (!named.components.length) {
    const families = new Set(named.tokens.map((t) => t.family)), shown = {};
    for (const [k, v] of Object.entries(d.tokens)) { if (v && typeof v === "object" && (Array.isArray(v.tokens) || k === "type") && !families.has(k)) left.push(k); else shown[k] = v; }
    tokensText = JSON.stringify(shown, null, 1);
  }
  const others = d.components.filter((c) => !full.has(c.name) && !uses.has(c.name));
  const sheet = stylesheet(excerpt, ' excerpt="yes"');
  const narrowedInput = assemble([head(true), tag("readme", "", d.readme), tag("tokens", left.length ? ` families-not-shown="${left.join(", ")}"` : "", tokensText),
    ...d.components.filter((c) => full.has(c.name)).map((c) => component(c)),
    ...d.components.filter((c) => uses.has(c.name)).map((c) => component(c, false)),
    ...(others.length ? [tag("components-not-shown", "", others.map((c) => `- ${c.name}${c.rootClass ? ` (.${c.rootClass})` : ""}${summaryOf(c.readme) ? `: ${summaryOf(c.readme)}` : ""}${tokenUsers.has(c.name) ? ` Uses ${tokenUsers.get(c.name).join(", ")}.` : ""}`).join("\n"))] : []),
    sheet.text, "</design-system>"]);
  if (narrowedInput.length > whole.input.length * 0.75) return whole;
  return { input: narrowedInput, narrowed: { components: [...full], uses: [...uses], tokenUsers: [...tokenUsers.keys()], tokens: named.tokens.map((t) => t.css) }, cut: sheet.cut };
}

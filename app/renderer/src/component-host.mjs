// A design system's component on the canvas (PLAN.md, “Edit a design system's components on its canvas”, 2026-12-21;
// canvas-ds-edit-spec.md §0, §6; canvas-ds-edit-eng.md §1, §3). The canvas edits its own copy of the component's preview page,
// with Baker's layer ids in it; what goes back into the system's draft is the preview's own text with only the body changed,
// and only the ids the system's author wrote, as written (D3, D4, D5's sub-line). Opening writes nothing (C8): the text goes
// back the same, byte for byte, until a real edit changes the body. Pure: no page, no server; the page's DOMParser documents
// and the checks' small DOM both work.

const LAYER = "data-layer";

/** The ids the author wrote, read before Baker names the layers: [element, its id as written]. */
export function authorIdsBefore(doc) {
  const out = [];
  const walk = (el) => { for (const c of el.children) { if (c.hasAttribute(LAYER)) out.push([c, c.getAttribute(LAYER)]); walk(c); } };
  walk(doc.body);
  return out;
}

/** After Baker named the layers: the id each author's element has now → the id the author wrote. A well-formed id is kept by
 *  the naming, so it maps to itself; an ill-formed one, or a duplicate's second copy, was given another, which maps back. Keyed
 *  by id, not by element, so an undo or a redo that puts new elements back keeps them. */
export function authorMap(pairs) {
  const map = new Map();
  for (const [el, wrote] of pairs) { const now = el.getAttribute(LAYER); if (now && !map.has(now)) map.set(now, wrote); }
  return map;
}

/** The body as it goes back into the system's draft: a copy, each author's element with its id as written, every other id of
 *  Baker's taken out. Its inner markup. */
export function writtenBody(body, map) {
  const copy = body.cloneNode(true);
  const walk = (el) => {
    for (const c of el.children) {
      const id = c.getAttribute(LAYER);
      if (id != null) { if (map.has(id)) c.setAttribute(LAYER, map.get(id)); else c.removeAttribute(LAYER); }
      walk(c);
    }
  };
  walk(copy);
  return copy.innerHTML;
}

// What a parser puts before a page's body when the preview has no <body> tag: comments, a doctype, white space, and the head's
// own elements, kept as written.
const LEAD = /^(?:\s+|<!--[\s\S]*?-->|<!doctype[^>]*>|<(?:html|head)\b[^>]*>|<\/head\s*>|<(?:meta|link|base)\b[^>]*>|<(style|title|script|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>)/i;

/** The preview's text with its body's inner part replaced by `inner`. `base`: the inner part as written out when the component
 *  was opened; equal to it, the preview's own text comes back unchanged (an undo back to what was read writes nothing new).
 *  Only the body changes: everything before it (the card's note, the doctype, the head and its styles) and after it is kept. */
export function previewText(original, inner, base) {
  const text = String(original ?? "");
  if (inner === base) return text;
  const open = text.search(/<body\b[^>]*>/i), close = text.toLowerCase().lastIndexOf("</body>");
  if (open >= 0 && close > open) {
    const from = open + text.slice(open).indexOf(">") + 1;
    // What follows </body> (the line breaks around </html>) is read into the body: it is written once, after </body>, not inside too.
    const after = text.slice(close + 7).replace(/<\/html\s*>/i, "");
    const body = /^\s*$/.test(after) && after && inner.endsWith(after) ? inner.slice(0, -after.length) : inner;
    return text.slice(0, from) + body + text.slice(close);
  }
  let at = 0, m;
  while ((m = LEAD.exec(text.slice(at))) && m[0].length) at += m[0].length;
  return text.slice(0, at) + inner;
}

/** The component's main in a parsed preview: the first element, in document order, whose class list holds its root class (the
 *  server's mainOf, instance-fill.mjs, read the same way). null when there is none. */
export function mainIn(doc, rootClass) {
  if (!rootClass || !doc?.body) return null;
  let found = null;
  const walk = (el) => { for (const c of el.children) { if (found) return; if (c.classList.contains(rootClass)) { found = c; return; } walk(c); } };
  walk(doc.body);
  return found;
}

/** Whether a preview's text carries one of Baker's own attributes (data-bk-*), which a design system never keeps (D3): the
 *  server's rule (system-held.mjs, markedPreviews). */
export const markedText = (text) => /\sdata-bk-/i.test(String(text ?? ""));

// ── The save's words (canvas-ds-edit-spec.md §6) ──

/** A component's name as the save's words show it: past 28 characters, cut with “…” (V2; the whole is in the tooltip). */
export const shortName = (name) => { const c = [...String(name ?? "")]; return c.length > 28 ? c.slice(0, 28).join("") + "…" : c.join(""); };

/** Whether a component's main differs between two texts of its preview (§6.1): the first root-class element of each, read with
 *  `parse` (text → a document: the page's DOMParser, or the checks' small DOM). A main on one side only is a change. */
export function mainChanged(before, after, rootClass, parse) {
  const a = mainIn(parse(String(before ?? "")), rootClass), b = mainIn(parse(String(after ?? "")), rootClass);
  return (a ? a.outerHTML : null) !== (b ? b.outerHTML : null);
}

/** The change list's line for a preview that changed (§6.1): “{Component}” when its main changed, else “{Component}’s preview”. */
export const previewLine = (name, mainMoved) => (mainMoved ? name : `${name}’s preview`);

/** That no file changes yet (§6.2), for the dialog or the saved toast, by how many components' mains changed. "" for none. */
export function filesStay(names, where) {
  if (!names.length) return "";
  if (where === "toast") return names.length === 1 ? `Files that use ${shortName(names[0])} don’t change yet.` : "Files that use these components don’t change yet.";
  return names.length === 1 ? `Files that use ${shortName(names[0])} keep the version they took. This save doesn’t change them.` : "Files that use these components keep the versions they took. This save doesn’t change them.";
}

/** Why a preview can't be saved, read in the page before anything is sent (§6.3; one rule with the server, system-held.mjs):
 *  "code" (the round check finds code, or the text rule holds it), "round" (it doesn't read back the same), "marks" (Baker's
 *  own data-bk- attributes), or null. `checked`: round-check.mjs's answer for the text ({ ok, why }). */
export function previewRefused(text, checked) {
  if (checked && !checked.ok) return checked.why.some((w) => w !== "changes" && w !== "encoding") ? "code" : "round";
  return markedText(text) ? "marks" : null;
}
const REFUSED = {
  code: "it holds code that would run in a screen. Nothing was written. Undo the change on the canvas, or fix it in Preview markup.",
  round: "Claudesign couldn’t read it back the same way once saved. Nothing was written. Undo the change on the canvas, or fix it in Preview markup.",
  marks: "this change would add Claudesign’s own markers to the design system’s files, and Claudesign never does that. Nothing was written. Undo the change on the canvas, or make it in Preview markup.",
};
/** The refusal in the Save dialog's error line (§6.3): [{ name, why }] in the change list's order → one sentence, what didn't
 *  happen first; several: the first one named, the count, and its reason. "" for none. */
export function refusedSaid(list) {
  if (!list.length) return "";
  const [first] = list;
  return list.length === 1 ? `${shortName(first.name)} wasn’t saved: ${REFUSED[first.why]}` : `${shortName(first.name)} and ${list.length - 1} more weren’t saved: ${REFUSED[first.why]}`;
}

// What a design system's save, import or update must not take into a component's preview, one rule for every route
//.
// The code rule is the file save's own, heldByText (strip-code.mjs), imported, never copied: a preview it holds is refused, as a
// screen's markup is. Baker's own attributes (data-bk-*) are never a system's: a main that has them can't be taken into a file
// (instance-fill.mjs, unusable), so a preview carrying them is refused too. An author's own ids (data-layer) are left alone (D4).
// Pure: reads the text it is given, writes nothing.
import { heldByText, plainName, valueRuns } from "./strip-code.mjs";

/** A component's preview, by its path in a system's folder: its name, or null. */
const PREVIEW = /^project\/components\/([A-Za-z][A-Za-z0-9]{0,39})\/preview\.html$/;
const previews = (files) => (files && typeof files === "object" && !Array.isArray(files) ? Object.entries(files) : [])
  .map(([rel, text]) => [PREVIEW.exec(rel)?.[1], text]).filter(([name, text]) => name && typeof text === "string");

/** The names of the components whose preview, in `files` ({ path in the system's folder: text }, the save's map), the code rule
 *  holds, in the map's order. Other files are not read. */
export function heldPreviews(files) {
  return previews(files).filter(([, text]) => heldByText(text)).map(([name]) => name);
}

/** The names of the components whose preview carries one of Baker's own attributes (data-bk-*), in the map's order. */
export function markedPreviews(files) {
  return previews(files).filter(([, text]) => /\sdata-bk-/i.test(text)).map(([name]) => name);
}

/** A system's other pages (any .html under project/ that isn't a component's preview: a guide, a cover) that the code rule holds,
 *  as paths relative to project/, sorted, each once. Such a page is kept on the way in (D4) and refused on the way out (D11);
 *  the caller says which (heldPagesSaid). Keys not under project/ are not read. */
export function heldPages(files) {
  const entries = files && typeof files === "object" && !Array.isArray(files) ? Object.entries(files) : [];
  return [...new Set(entries.filter(([rel, text]) => typeof rel === "string" && rel.startsWith("project/") && /\.html$/i.test(rel) && !PREVIEW.test(rel)
    && typeof text === "string" && heldByText(text)).map(([rel]) => rel.slice("project/".length)))].sort();
}

// A component's variants file (props/<Component>.props.json; the format: renderer/src/props/engine.mjs) puts markup, attributes and
// words on a screen, so it is read by the rule its preview is: what it makes or swaps in (make, html) as a preview's markup, each
// attribute it sets (attrs) by the code rule for one attribute, and the attribute it keeps the words in (stash) by its name: a
// data-… one, aria-label, title or label, and of Baker's own only data-bk-label. Found wherever they stand, so a key Baker doesn't know hides nothing; a note, a
// name or a source is only words, and is not asked about.
const OWN = /^data-(?:bk-|layer$)/i, WORDS_IN = /^(?:data-.|(?:aria-label|title|label)$)/i;
/** Why the variants file `file` (its JSON, read) is left out: "code", "marks" (Baker's own attributes), "place" (where it keeps the
 *  words), "unread" (a value that is no words, or a name no attribute can have); null when nothing is wrong with it. Pure; it never throws. */
export function variantsWhy(file) {
  const words = (v) => { try { return String(v); } catch { return null; } }, todo = [file]; // as the page writes a value that isn't text
  while (todo.length) {
    const o = todo.pop();
    if (!o || typeof o !== "object") continue;
    for (const k of ["make", "html"]) {
      if (o[k] == null) continue;
      const html = words(o[k]);
      if (html === null) return "unread";
      if (heldByText(`<div>${html}</div>`)) return "code";
      if (/[\s/"']data-bk-/i.test(html)) return "marks";
    }
    for (const [k, v] of Object.entries(o.attrs ?? {})) {
      const value = words(v);
      if (value === null || !plainName(k)) return "unread";
      if (valueRuns(k, value)) return "code";
      if (/^data-bk-/i.test(k)) return "marks";
    }
    if (o.stash && o.stash !== "data-bk-label") {
      const name = words(o.stash);
      if (OWN.test(name)) return "marks";
      if (!WORDS_IN.test(name) || !plainName(name)) return "place";
    }
    for (const v of Object.values(o)) if (v && typeof v === "object") todo.push(v);
  }
  return null;
}

/** A name inside a refusal: no markup, no control character, curly quotes only (W1, W4), at most 60 characters. */
const said = (v) => { const c = [...String(v).replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/'/g, "’").replace(/"/g, "”").replace(/\s+/g, " ").trim()]; return c.length > 60 ? c.slice(0, 60).join("") + "…" : c.join(""); };
const named = (names) => [...new Set((Array.isArray(names) ? names : []).map(said).filter(Boolean))];

/** Where the code is taken out, by the route that refuses: [one component, several]. The save: Baker's Preview markup box. An
 *  update from the system's Claude artifact (Model): on that artifact, named by the system's name when it is given. An import
 *  (Shell): in what was imported, a folder or a zip when the kind is given (ux, 2026-12-21, wording check 2). */
function wayOut(from, system, kind) {
  if (from === "artifact") { const s = said(system ?? ""), on = s ? `${s}’s` : "the design system’s", w = `Take the code out on ${on} Claude artifact, then update again.`; return [w, w]; }
  if (from === "import") { const w = `Take the code out of the ${kind === "folder" ? "folder" : kind === "zip" ? "zip" : "folder or zip"}, then import it again.`; return [w, w]; }
  return ["Take it out in its Preview markup first.", "Take it out in their Preview markup first."];
}

/** The refusal's words for held previews: heldSaid's shape (spec-39-held-words.md) with components in place of screens, and the
 *  way out from where the code is.
 *  Options: `from`, "save" (the default, the words without options), "artifact" or "import" (anything else is the save's);
 *  `system`, the system's name, for "artifact"; `kind`, "folder" or "zip", for "import". One name, two names, or the first name
 *  and a count; the page puts what did not happen before it. A name is a component's (at most 40 letters and digits, the save's
 *  own rule), so it is never cut here; the page cuts what it shows. */
export function heldComponentsSaid(names, { from = "save", system, kind } = {}) {
  const list = named(names), [one, many] = wayOut(from, system, kind);
  if (!list.length) return `A component in this design system holds code that would run in a screen. ${one}`;
  if (list.length === 1) return `“${list[0]}” holds code that would run in a screen. ${one}`;
  if (list.length === 2) return `“${list[0]}” and “${list[1]}” hold code that would run in a screen. ${many}`;
  return `“${list[0]}” and ${list.length - 1} more components hold code that would run in a screen. ${many}`;
}

/** A page as a designer knows it (W1): its own title when the caller gives one, else its file name with no folders; cut at 28
 *  characters with “…” (the page shows the whole in a tooltip). */
const pageName = (rel, titles) => {
  const t = titles && typeof titles === "object" && typeof titles[rel] === "string" ? said(titles[rel]) : "";
  const c = [...(t || said(String(rel).split("/").pop()))];
  return c.length > 28 ? c.slice(0, 28).join("") + "…" : c.join("");
};

/** The words for a system's other pages that hold code (heldPages), in heldComponentsSaid's shape (ux, 2026-12-21, wording
 *  check 3). Options: `from`, "import" (the import's notice: kept, not shown, and what it stops) or "zip", "copy", "publish",
 *  "export" (the refusal; the default); `system`, the system's name ("the design system" without one); `source`, "artifact" for a
 *  system that follows its Claude artifact (the refusal's way out is there), anything else where the system came from (Baker has
 *  no way to its folder); `titles`, { path: the page's own title }, when the caller knows them. */
export function heldPagesSaid(paths, { from = "export", system, source, titles } = {}) {
  const list = [...new Set((Array.isArray(paths) ? paths : []).filter((p) => typeof p === "string" && p).map((p) => pageName(p, titles)).filter(Boolean))];
  const sysName = said(system ?? ""), sys = sysName || "the design system";
  const notice = from === "import", them = list.length > 1;
  const end = notice ? `${them ? "They’re kept but aren’t shown" : "It’s kept but isn’t shown"}, and ${sys} can’t be exported, published, zipped or copied until the code is taken out of ${them ? "them" : "it"}.`
    : source === "artifact" ? `Take the code out on ${sysName ? `${sysName}’s` : "the design system’s"} Claude artifact, then update again.`
    : `Take the code out where ${sys} came from, then import it again.`;
  if (!list.length) return `A page in ${sys} holds code that would run in a screen. ${end}`;
  if (list.length === 1) return `“${list[0]}” holds code that would run in a screen. ${end}`;
  if (list.length === 2) return `“${list[0]}” and “${list[1]}” hold code that would run in a screen. ${end}`;
  return `“${list[0]}” and ${list.length - 1} more pages hold code that would run in a screen. ${end}`;
}

/** The refusal's words for previews carrying Baker's own attributes, in the same shape. */
export function markedComponentsSaid(names) {
  const list = named(names);
  if (!list.length) return "A component in this design system holds Claudesign’s own editing marks, which a design system can’t keep.";
  if (list.length === 1) return `“${list[0]}” holds Claudesign’s own editing marks, which a design system can’t keep.`;
  if (list.length === 2) return `“${list[0]}” and “${list[1]}” hold Claudesign’s own editing marks, which a design system can’t keep.`;
  return `“${list[0]}” and ${list.length - 1} more components hold Claudesign’s own editing marks, which a design system can’t keep.`;
}

/** What is said of a component whose variants file is left out, by variantsWhy's reason ("unread" for one that can't be read at all); `from`
 *  "artifact" for the artifact's own, on a read-back. */
const LEFT_WHY = { code: "holds code that would run in a screen", marks: "holds Claudesign’s own editing marks, which a design system can’t keep", place: "keeps the component’s words in a place Claudesign doesn’t allow", unread: "can’t be read" };
export const variantsLeftOutSaid = (name, why, from) => `“${said(name)}”’s variants ${from === "artifact" ? "on the artifact " : ""}were left out: the file that lists them ${LEFT_WHY[why] || LEFT_WHY.unread}.`;

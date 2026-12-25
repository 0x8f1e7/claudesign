// Remove a picture from a file (ux image-making-ux-2026-12-22.md §5.4; owner, 2026-12-23 “yes”): the pure part, the use check
// and its words. The server reads every page's screens and frames from disk (the file's own components and their variants are
// frames), adds the unsaved screens the page sends, and asks here whether any of them names the picture. Pure: no I/O.
//
// “Names the picture” is read wide, so a picture a screen draws is never taken from it: the whole address as a save and ⌘E read it
// (/_asset/<name>, assets/<name>, ./assets/<name>: in src, srcset, url() in a style attribute or a <style> block, or words), the
// same again with the markup's character references read (readRefs, readCss), and the picture's own key (its hash and kind, the
// end of its name) anywhere in the text: Baker serves a picture by that key, so another name with the same key draws these bytes.

import { pictureRefs } from "./pictures.mjs";
import { readRefs, readCss } from "./renderer/src/strip-code.mjs";
import { heldByText } from "./strip-code.mjs";

/** The end of a picture's name that Baker finds it by: its hash and kind. */
export const pictureKeyOf = (name) => String(name).replace(/^.*-(?=[a-f0-9]{16}\.[a-z]+$)/, "");
const BARE = { bare: true };
/** Each %XX as its byte (latin-1): enough for a picture's name, which is ASCII; a malformed % stays as it is. */
const percentDecoded = (t) => t.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
/** Whether this markup names the picture. */
export function namesPicture(html, name) {
  const text = String(html), key = pictureKeyOf(name);
  if (text.includes(key)) return true;
  // Each form as written and once %-decoded, as the server decodes an address before serving it (re-read S-b: “…pn%67”).
  for (const t of [text, readRefs(text), readCss(text)].flatMap((t) => [t, percentDecoded(t)])) {
    if (t.includes(key)) return true;
    if (pictureRefs(t, BARE).some((n) => pictureKeyOf(n) === key)) return true;
  }
  return false;
}
/** Every picture name this markup names, in every spelling Remove's rule reads (as written, its character references and CSS
 *  escapes read, each once %-decoded): each a whole name of the store's form (pictureRefs keeps only those: no path, no other
 *  folder), each once. For a save's and a put-back's bringPictures, so a version that names a picture in an encoded spelling has it
 *  brought back as Remove and the stash's read count it named (F6). The key alone (no whole name) is not a name: nothing to bring. */
export function pictureNamesIn(html) {
  const text = String(html), seen = new Set();
  for (const t of [text, readRefs(text), readCss(text)].flatMap((t) => [t, percentDecoded(t)])) for (const n of pictureRefs(t, BARE)) seen.add(n);
  return [...seen];
}
/** namesPicture for several names at once, the same rule, its forms read once: → the names this markup names. For the stash's
 *  read (the server's clearOldRemoved), so a picture kept is kept by the rule Remove uses. */
export function namesWhich(html, names) {
  const text = String(html), keys = names.map((n) => [n, pictureKeyOf(n)]), out = new Set();
  for (const [n, k] of keys) if (text.includes(k)) out.add(n);
  if (out.size === keys.length) return out;
  for (const t of [text, readRefs(text), readCss(text)].flatMap((t) => [t, percentDecoded(t)])) {
    const refs = new Set(pictureRefs(t, BARE).map(pictureKeyOf));
    for (const [n, k] of keys) if (!out.has(n) && (t.includes(k) || refs.has(k))) out.add(n);
    if (out.size === keys.length) break;
  }
  return out;
}
/** Where a picture is used, from places in the order they are shown ([{ kind: "screen" | "component" | "variant", name, html },
 *  { kind, name, unreadable: true } or { kind, name, known: true }, one already checked and unchanged]): { used: [{ kind, name }], unsure: [{ name }] }. A place that couldn't be read, or that
 *  is held by the round check (D8, #39's text rule), is unsure: the picture is kept in case it is used there. */
export function placesUsing(places, name) {
  const scan = scanPlaces(places, name);
  let step = scan.next();
  while (!step.done) step = scan.next();
  return step.value;
}
/** placesUsing, giving the server's other work its turn after each place: a check of 400 screens of 20–60 KB held the server's
 *  one thread for about 0.9 s in one go (measured 2026-12-23). The same answer. */
export async function placesUsingSoon(places, name) {
  const scan = scanPlaces(places, name);
  let step = scan.next();
  while (!step.done) { await new Promise((ok) => setImmediate(ok)); step = scan.next(); }
  return step.value;
}
function* scanPlaces(places, name) {
  const used = [], unsure = [], seen = new Set();
  for (const p of places) {
    if (p.known) continue; // unchanged on disk since a pass that found it sure and not using the picture
    const id = `${p.kind}\u0000${p.name}\u0000${p.file || ""}`;
    if (p.unreadable || typeof p.html !== "string" || heldByText(p.html)) { if (!unsure.some((u) => u.id === id)) unsure.push({ name: p.name, id }); }
    else if (namesPicture(p.html, name) && !seen.has(id)) { seen.add(id); used.push({ kind: p.kind, name: p.name }); }
    yield;
  }
  return { used, unsure: unsure.map(({ name }) => ({ name })) };
}

const cut = (s) => { const c = [...String(s || "").trim()]; return c.length > 28 ? `${c.slice(0, 28).join("")}…` : c.join(""); };
const where = (p) => (p.kind === "component" ? `in the “${cut(p.name)}” component` : p.kind === "variant" ? `in a variant of “${cut(p.name)}”` : `on “${cut(p.name)}”`);
const others = (n, word) => `${n} other ${word}${n === 1 ? "" : "s"}`;
/** ux §5.4's sentence for a use check that refused: used (the first place, then how many more), or unsure. */
export function removeSaid({ used = [], unsure = [], noAnswer = false }) {
  if (used.length) {
    const first = used[0], rest = used.length - 1;
    const more = !rest ? "" : used.every((p) => p.kind === "screen") ? ` and ${others(rest, "screen")}` : ` and ${others(rest, "place")}`;
    return `This picture is used ${where(first)}${more}, so it wasn’t removed.`;
  }
  if (unsure.length === 1 && unsure[0].name) return `Claudesign couldn’t check “${cut(unsure[0].name)}”, so the picture was kept in case it’s used there.`;
  if (unsure.length > 1) return "Claudesign couldn’t check every screen, so the picture was kept in case it’s used.";
  return "Claudesign couldn’t check where this picture is used, so it was kept.";
}
/** The words of Remove's other answers. */
export const REMOVE_SAID = {
  gone: "This picture isn’t in the file any more.",
  "not-kept": "This picture can’t be brought back any more.",
  there: "This picture is already in the file.",
  fields: "Claudesign couldn’t read this request. Reload the page, then try again.",
};

// The save gate (#39; owner, 2026-12-15, "fix it now, take all thirteen"; canvas-39-save-gate-ux.md). Every save of a screen,
// ⌘S and autosave alike, is checked by the round check (round-check.mjs) before anything is posted: a screen whose markup
// would hold code after a save and an open is refused, and the disk keeps its last good file (V12). This module holds the
// gate's rule and its words; app.js (writeScreens and its callers) says them where the designer is looking.
//
//   gateScreen(doc, html, write)  { html } to write; { joined: true, html } when the words were joined first; { why } refused.
//   joinWords(doc)                the word joiner put into a live document, as takeCodeOut's join step does.
//   reasonLine(why)               the one line the gate shows for a refusal: Shell's card line for its first key.
//   gateText(html)                the same rule for markup put back from the disk (History's restore).

import { roundCheck, takeCodeOut } from "./round-check.mjs";
import { CODE_ELEMENTS, styleRuns } from "./strip-code.mjs";

// ── The words (spec §1). Curly ’ and “ ” (W4). The reason lines are Shell's card lines, word for word (shell-39-spec.md §3). ──
export const WHY_ONE = "It holds code that could run when it’s opened again.";
export const WHY_MANY = "They hold code that could run when they’re opened again.";
export const KEEP_ONE = "Its last saved version is kept.";
export const KEEP_MANY = "Their last saved versions are kept.";
export const WAY_OUT = "Undo the change, or restore its last saved version in Inspect › History.";
const LINES = {
  changes: "It would change each time it’s saved and opened, so Claudesign can’t be sure what it holds.",
  encoding: "It holds an invisible character that can hide code.",
  element: "It holds a script, or a page inside the page.",
  handler: "Some of its layers run code when they’re clicked, loaded or changed.",
  address: "It has a link that runs code instead of opening a page.",
  style: "Its styles hold code.",
  // The round check's "unsure" (Model, 5f7f86f: the server's text rule cannot be sure no save and open turns text into markup).
  // Shell has no card line for it; this one is the frontend's, in the words of the `changes` line, for ux review (W3: never empty).
  unsure: "Some of its text could read as code when it’s opened, so Claudesign can’t be sure what it holds.", // ux ruling 2026-12-15
};
const SOLE_ONLY = new Set(["changes", "unsure"]); // said only when it is the only reason (it comes alone from the round check)
/** One line for a refusal: `changes` (and `unsure`) only when it is the sole reason besides `words` (Shell's rule), else the
 *  first other key. "" only when the why names nothing this table knows. */
export function reasonLine(why = []) {
  const keys = why.filter((k) => k !== "words" && LINES[k]);
  return LINES[(keys.length > 1 ? keys.filter((k) => !SOLE_ONLY.has(k)) : keys)[0]] || "";
}

// ── What a model is told of a hand edit (D12, #39 §7): never a value the gate would refuse. The rule for one value
// (valueRuns) and for the log (quietCode) is strip-code.mjs's, shared with the server; only the DOM part is here. ──
const CODE_TAGS = new Set(CODE_ELEMENTS);
/** Whether an element's text, as a model would be told it, can carry code: it is or holds a code element (its textContent
 *  then includes a script's), a <style> that runs, or an ESC. Then a model is told "text changed", without the text. */
export function textRuns(el) {
  if (!el) return false;
  const all = [el, ...el.querySelectorAll("*")];
  return el.textContent.includes("\x1b") || all.some((e) => CODE_TAGS.has(e.localName) || (e.localName === "style" && styleRuns(e.textContent)));
}

// ── The join (owner, 2026-12-15: `words` alone never refuses). The same rule as round-check.mjs's joinWords, which is not
// exported: an invisible word joiner (U+2060) before the "=" of "online = yes" (or the ":" of "javascript:") in text, comments
// and attribute values, so the text gate no longer reads words as code. Here it is put into the screen's live document, so the
// canvas and the file agree. Kept in step with round-check.mjs by hand: a change to one is a change to both. ──
const WORD_JOINER = "⁠";
const WORDS = /([\s/"'](?:on[a-z]+|srcdoc|http-equiv)\s*)=/gi, ADDRESS_WORDS = /((?:java|vb|live)script|data)(:)/gi;
function* elements(root) {
  for (const el of root.querySelectorAll("*")) {
    yield el;
    if (el.localName === "template" && el.content) yield* elements(el.content);
  }
}
/** Join a live document's words; the number of places joined. Writes only where it changes something. */
export function joinWords(doc) {
  let joined = 0;
  const fix = (s) => s.replace(WORDS, (_, a) => (joined++, `${a}${WORD_JOINER}=`)).replace(ADDRESS_WORDS, (_, a, c) => (joined++, `${a}${WORD_JOINER}${c}`));
  const walker = (root) => {
    const it = doc.createTreeWalker(root, 4 | 128 /* NodeFilter.SHOW_TEXT | SHOW_COMMENT */);
    for (let n = it.nextNode(); n; n = it.nextNode()) { const v = fix(n.data); if (v !== n.data) n.data = v; }
  };
  walker(doc);
  for (const el of [...elements(doc)]) {
    if (el.localName === "template" && el.content) walker(el.content);
    for (const a of [...el.attributes]) { const v = fix(a.value); if (v !== a.value) el.setAttribute(a.name, v); }
  }
  return joined;
}

/**
 * The gate for one screen about to be written.
 * @param {Document} doc  the screen's live document (joined in place when its only reason is `words`)
 * @param {string} html   the text the save is about to post (serialize(screen))
 * @param {() => string} write  the screen as a file now (serialize), read again after a join
 * @param {{ join?: boolean }} [options]  join: false while the screen's text is edited (the join waits: `later`)
 * @returns {{ html: string, joined?: boolean } | { why: string[] } | { later: true }}
 */
export function gateScreen(doc, html, write, { join = true } = {}) {
  const c = roundCheck(html);
  if (c.ok) return { html };
  if (c.why.length !== 1 || c.why[0] !== "words") return { why: c.why }; // words with another key: nothing is joined, the other refuses
  if (!join || write() !== html) return { later: true }; // a text is edited, or the screen moved on since: the next save joins it
  joinWords(doc);
  const again = write(), d = roundCheck(again);
  return d.ok ? { html: again, joined: true } : { why: d.why };
}

/** The gate for markup coming onto the canvas from the disk (Inspect › History's restore): { html } to put in, the words joined
 *  when they are its only reason (takeCodeOut joins and takes nothing then); or { why }, refused. */
export function gateText(html) {
  const c = roundCheck(html);
  if (c.ok) return { html };
  if (c.why.length === 1 && c.why[0] === "words") { const t = takeCodeOut(html); if (t.html !== null && !t.taken.length) return { html: t.html, joined: true }; }
  return { why: c.why };
}

/** Whether markup holds code by the round check: `words` alone is not code (it is joined at the save). Memoized by text. */
const seen = new Map();
export function holdsCode(html) {
  if (seen.has(html)) return seen.get(html);
  const c = roundCheck(html), v = !c.ok && !(c.why.length === 1 && c.why[0] === "words") ? c.why : null;
  if (seen.size > 64) seen.clear();
  seen.set(html, v);
  return v;
}

// ── The held card (#39's open side; shell-39-spec.md §3, canvas-39-held-gaps-ux.md; owner, 2026-12-15). A screen that fails the
// round check when its file is opened is held: kept out of the canvas, shown as a card, and its code can be taken out. These
// are the card's words, word for word, beside the gate's (one words file, Shell's plan correction 4). Curly ’ and “ ” (W4). ──
export const HELD_TITLE = "This screen wasn’t opened";
export const HELD_LEAD = "It holds code that could run when it’s opened, so Claudesign keeps it closed.";
export const HELD_BUTTON = "Take the code out";
export const HELD_TIP = "Removes what can run and opens the screen. Its look may change where the code was. Undo puts it back.";
export const HELD_CANT = "Claudesign couldn’t take the code out. Ask whoever made this file for a copy without it.";
export const HELD_FOCUS = "Take the code out on the canvas to see it here.";
export const HELD_SHARED = "Someone who can edit this file can take the code out.";
export const HELD_FIRST = "Take the code out first.";
export const HELD_SHORT = "Holds code";
export const HELD_DELETE = "Screens can’t be deleted on the canvas. Take the code out to work on this one.";
const HELD_WORDS = "Some of its text reads as code to Claudesign, though it isn’t.";
const HELD_ORDER = ["changes", "encoding", "element", "handler", "address", "style", "words", "unsure"]; // WHY's order, unsure as Model exports it
/** The card's reason lines for a held screen's why: one per key, in WHY's order, each once; `changes` and `unsure` only when they
 *  are the sole reason besides `words` (§3). Keys the card does not know are left out (W3). */
export function heldReasons(why = []) {
  const keys = HELD_ORDER.filter((k) => why.includes(k)), named = keys.filter((k) => k !== "words" && !SOLE_ONLY.has(k));
  return keys.filter((k) => !SOLE_ONLY.has(k) || !named.length).map((k) => (k === "words" ? HELD_WORDS : LINES[k])).filter(Boolean);
}
/** The toast after the code is taken out (§3): what takeCodeOut did, said by its result. */
export function tookOut(name, out) {
  if (out.taken?.length) return `Took the code out of “${name}”. Its look may differ where it was.`;
  if (out.joined) return `Opened “${name}”. Some of its text now reads as text; it looks the same.`;
  return `Opened “${name}”.`;
}
/** The toast when the undo of a take-out could not write the file back (owner, 2026-12-15, option A; ux ruling 2026-12-15:
 *  full stops, the server's reason as its own sentence, no ⌘⇧Z hint). The undo is then not done (heldSet). */
export const notPutBack = (name, why) => { const reason = String(why || "").trim(); return [`“${name}” couldn’t be put back.`, reason && (/[.!?…]$/.test(reason) ? reason : `${reason}.`), "The code stays out."].filter(Boolean).join(" "); };
/** A screen's rename refused while one of its states is held (held-gaps §3): names, the states' own names, as the designer reads them. */
export const notRenamed = (screen, held) => (held.length === 1 ? `“${screen}” wasn’t renamed: its state “${held[0]}” holds code. Take the code out of it first.` : `“${screen}” wasn’t renamed: ${held.length} of its states hold code. Take the code out of them first.`);

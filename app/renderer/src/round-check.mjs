// The round check (#39, the save-and-reopen code gap; owner, 2026-12-15, "take all five"). The server's gate (strip-code.mjs)
// reads text. A screen is not text to the page: it is parsed into a document, edited, and written back with outerHTML
// (frames.js, serialize), and the next open parses what was written. Through a namespace switch the two readings differ: a
// <style>'s text is written as it stands and read again under <math> as markup, so markup that passes the gate can hold a
// live handler after one save (128 inputs in Chrome and 128 in WebKit, measured 2026-12-14). This check sees the document.
//
//   roundCheck(html)  parses html as the page opens a screen, writes it as the page saves one, parses and writes that again,
//                     and trusts it only if the second writing is the first (a fixed point: every later open reads the same
//                     document), that text passes runsCode, and neither document holds code. Reads only; never edits.
//   takeCodeOut(html) the markup without what runs, written so that it passes roundCheck; or null when it cannot be made to.
//   joinWords(doc)    words that only read as code, told apart from it in a document (the save gate's join, and takeCodeOut's).
//
// Where: in the page (DOMParser), for Canvas's save point (before the POST, so the disk never holds such markup) and Shell's
// open point (before a frame is drawn, so a file from outside is never live). Not on the server: it has no parser, and a
// hand-written one would drift from the browser's, which is exactly the hole. The server's text gates stay the first lock.
// No network, no I/O: a parser can be passed in (a test's, or another window's); by default the page's own DOMParser.

import { runsCode, heldByText, LT_REFERENCE, styleRuns, CODE_ELEMENTS, SHELL_SCRIPT, SCRIPT_ADDRESS, readRefs, joinText, joinValue } from "./strip-code.mjs";

/** The screen as a file, exactly as the page writes it (frames.js, serialize). */
const write = (doc) => `<!doctype html>\n${doc.documentElement.outerHTML}`;
const SHELL_ONE = new RegExp(`^${SHELL_SCRIPT.source}$`); // the system's own script tag, whole (SHELL_SCRIPT is global)
const CODE_SET = new Set(CODE_ELEMENTS);
const HANDLER = /^(?:on|srcdoc$|http-equiv$)/i;
/** Why, in the order a card would name them. Keys, not words: the words are the ux-designer's (W1). */
export const WHY = ["changes", "encoding", "element", "handler", "address", "style", "words", "unsure"];

/** Every element of a document, those inside templates (a declarative shadow root, live in a frame) included. */
function* elements(root) {
  for (const el of root.querySelectorAll("*")) {
    yield el;
    if (el.localName === "template" && el.content) yield* elements(el.content);
  }
}

/** The code a document holds, as the browser built it: [{ what, name, element }]. allowShellScript: the system's own script. */
function codeIn(doc, allowShellScript) {
  const found = [];
  for (const el of elements(doc)) {
    const tag = el.localName;
    if (CODE_SET.has(tag.toLowerCase()) && !(allowShellScript && tag === "script" && SHELL_ONE.test(el.outerHTML))) found.push({ what: "element", name: tag, element: tag });
    if (tag === "style" && styleRuns(el.textContent)) found.push({ what: "style", name: "style", element: tag });
    for (const a of el.attributes) {
      const k = a.name.toLowerCase();
      if (HANDLER.test(k)) found.push({ what: "handler", name: k, element: tag });
      else if (k === "style" && styleRuns(a.value)) found.push({ what: "style", name: k, element: tag });
      else if (SCRIPT_ADDRESS.test(readRefs(a.value))) found.push({ what: "address", name: k, element: tag });
    }
  }
  return found;
}

const parserOf = (parser) => parser || new DOMParser();

/**
 * Whether markup can be trusted after a save and an open.
 * @param {string} html  a whole screen: what the page is about to save (serialize(screen)), or a file as it is on disk
 * @param {{ allowShellScript?: boolean, parser?: DOMParser }} [options]  allowShellScript (default true): the screen's own
 *   design system script (/profiles/<id>/project/….js), as an import allows it
 * @returns {{ ok: boolean, text: string, why: string[], found: { what: string, name: string, element: string }[] }}
 *   ok: trusted. text: the markup as a save writes it (the first writing). why: keys from WHY, each once, in that order:
 *   "changes" (the markup reads differently when opened again), "encoding" (an ESC, read another way in another encoding),
 *   "element" (a script or an embedded document), "handler" (an attribute that runs code), "address" (a script address),
 *   "style" (code in a style), "words" (the text gate calls it code but the document holds none: words it cannot tell from
 *   code), "unsure" (the server's text rule, heldByText, cannot be sure no save and open turns text into markup). found: what the documents hold, at most 20, first writing first.
 */
export function roundCheck(html, { allowShellScript = true, parser } = {}) {
  const p = parserOf(parser);
  const first = p.parseFromString(String(html), "text/html"), text = write(first);
  const second = p.parseFromString(text, "text/html"), again = write(second);
  const found = [...codeIn(first, allowShellScript), ...codeIn(second, allowShellScript)];
  const seen = new Set(), unique = found.filter((f) => { const k = `${f.what} ${f.name} ${f.element}`; return seen.has(k) ? false : seen.add(k); });
  const why = new Set();
  if (again !== text) why.add("changes");
  if (again.includes("\x1b")) why.add("encoding");
  for (const f of unique) why.add(f.what);
  if (runsCode(again, { allowShellScript }) && !why.size) why.add("words");
  // One rule with the server (#39 decision 1): what its text rule holds, in the markup as given or as a save writes it, is held
  // here too, so a screen the server would refuse to export, zip, sync or save always shows the card.
  if (!why.size && (heldByText(again) || heldByText(String(html)))) why.add("unsure");
  return { ok: why.size === 0, text, why: WHY.filter((w) => why.has(w)), found: unique.slice(0, 20) };
}

// ── Take the code out (the card's button on a file that fails on open; one undo step is the page's) ──

/** Take out of a document what runs: code elements (the system's own script kept), handlers, documents in attributes, headers,
 *  script addresses, styles that run. Names what it took, each once. */
function takeFrom(doc, allowShellScript, taken) {
  for (const el of [...elements(doc)]) {
    const tag = el.localName;
    if (CODE_SET.has(tag.toLowerCase()) && !(allowShellScript && tag === "script" && SHELL_ONE.test(el.outerHTML))) { taken.add(`<${tag}>`); el.remove(); continue; }
    if (tag === "style" && styleRuns(el.textContent)) { taken.add("<style>"); el.remove(); continue; }
    for (const a of [...el.attributes]) {
      const k = a.name.toLowerCase();
      if (HANDLER.test(k) || (k === "style" && styleRuns(a.value)) || SCRIPT_ADDRESS.test(readRefs(a.value))) { taken.add(k); el.removeAttribute(a.name); }
    }
  }
}

const HTML_NS = "http://www.w3.org/1999/xhtml";
/** The elements whose text a save writes as it stands, so that a later open can read it as markup: made into ones whose
 *  text is written escaped. <xmp> and <plaintext> become <pre> with the same text; <noembed>, <noframes> and <noscript>,
 *  which a frame that runs scripts never shows, are taken out; a <style>'s "<" and "&" are written as CSS escapes. */
function settle(doc, taken, unsure = false) {
  for (const el of [...elements(doc)]) {
    if (unsure) settleText(el, taken);
    if (el.namespaceURI !== HTML_NS) continue;
    const tag = el.localName;
    if (tag === "xmp" || tag === "plaintext") { const pre = el.ownerDocument.createElement("pre"); pre.textContent = el.textContent; el.replaceWith(pre); taken.add(`<${tag}>`); }
    else if (tag === "noembed" || tag === "noframes" || tag === "noscript") { el.remove(); taken.add(`<${tag}>`); }
    else if (tag === "style" && /[<&]/.test(el.textContent)) el.textContent = el.textContent.replace(/</g, "\\3c ").replace(/&/g, "\\26 ");
  }
}

const TEXT_HOLDERS = new Set(["style", "title", "textarea", "xmp", "noembed", "noframes", "noscript", "plaintext"]);
const LT_AT_START = new RegExp(`^${LT_REFERENCE.source}`, "i");
const ODD_NAME = /[\s"'<>/=]/; // a name the text rule cannot read as one (strip-code.mjs TAG_ATTRS)
/** What the server's text rule names (heldByText), settled on one element when roundCheck says "unsure" (an xmp, noembed,
 *  noframes, noscript or plaintext under <svg> or <math> is taken out):
 *  - an attribute whose name the rule cannot read is taken out; every other one (a placeholder, rows, an id, media) is kept,
 *    since a save writes it as name="value", which the rule reads;
 *  - elements inside a text-holding element (one under <svg> or <math>, where its text is markup) become its words;
 *  - under <svg> or <math>, where a save escapes a <style>'s text, its "<" is written as a CSS escape, and an "&" only where
 *    the save would write a reference to "<" (LT_REFERENCE); a ">" or a nesting "&" is kept, its CSS unchanged. (A <style>
 *    in HTML is settled by settle, as before.)
 *  Fixed 2026-12-15 (S2 in the browser: 556 of 2092 came back null): a <style> under <math> holding an element was left as it
 *  was, its text having no "<" of its own, so the rule held it in every round. */
function settleText(el, taken) {
  const tag = el.localName.toLowerCase();
  if (!TEXT_HOLDERS.has(tag)) return;
  for (const a of [...el.attributes]) if (ODD_NAME.test(a.name)) { taken.add(a.name.toLowerCase()); el.removeAttribute(a.name); }
  const foreign = el.namespaceURI !== HTML_NS;
  // Under <svg> or <math> an xmp, noembed, noframes, noscript or plaintext is no HTML element and shows nothing; a save escapes its text,
  // which the rule reads as a reference: taken out.
  if (foreign && tag !== "style" && tag !== "title" && tag !== "textarea") { taken.add(`<${tag}>`); el.remove(); return; }
  if (el.children.length) el.textContent = el.textContent;
  if (tag !== "style" || !foreign) return;
  const css = el.textContent.replace(/</g, "\\3c ").replace(/&/g, (c, i, t) => (LT_AT_START.test(`&amp;${t.slice(i + 1, i + 40)}`) ? "\\26 " : c));
  if (css !== el.textContent) el.textContent = css;
}

/** The text that follows a text node in the file with no tag between (typing can leave a text in several nodes). */
const following = (n) => { let t = ""; for (let s = n.nextSibling; s?.nodeType === 3; s = s.nextSibling) t += s.data; return t; };
/** Join a document's words: those the text gate cannot tell from code ("online = yes" beside a quote), in text, comments and
 *  attribute values, by strip-code.mjs's rule (joinText, joinValue). The number of places joined; writes only where it changes
 *  something. The save gate joins a screen's live document with it, so the canvas and the file agree. */
export function joinWords(doc) {
  let joined = 0;
  const texts = (root) => {
    const it = doc.createTreeWalker(root, 4 | 128 /* NodeFilter.SHOW_TEXT | SHOW_COMMENT */);
    for (let n = it.nextNode(); n; n = it.nextNode()) {
      const r = joinText(n.data, n.nodeType === 3 ? () => following(n) : null);
      joined += r.joined;
      if (r.text !== n.data) n.data = r.text;
    }
  };
  texts(doc);
  for (const el of [...elements(doc)]) {
    if (el.localName === "template" && el.content) texts(el.content);
    for (const a of [...el.attributes]) { const r = joinValue(a.name, a.value); joined += r.joined; if (r.text !== a.value) a.value = r.text; }
  }
  return joined;
}

/**
 * The markup with its code taken out, written so that it passes roundCheck. For the card on a file that fails on open
 * ("Take the code out"): the page puts the result in place as one undo step, and nothing is written until a save.
 * Steps, each only when the one before is not enough: take out what runs; settle the elements a save writes as they stand
 * (and, when the server's text rule is unsure, what it names: settleText); join words the gate reads as code. Every step is checked by roundCheck itself, up to 8 rounds.
 * @param {string} html  a whole screen, as roundCheck takes it
 * @param {{ allowShellScript?: boolean, parser?: DOMParser }} [options]  as roundCheck
 * @returns {{ html: string | null, taken: string[], joined: number, why: string[] }}  html: markup that passes roundCheck
 *   (the first writing, as a save writes it), or null when it could not be made to (then why is roundCheck's last why).
 *   taken: what was taken out, by name ("<script>", "onerror", "href", "style", "<style>", "<xmp>"), each once. joined:
 *   how many places a word joiner was put. A markup that already passes comes back as its first writing, nothing taken.
 */
export function takeCodeOut(html, { allowShellScript = true, parser } = {}) {
  const p = parserOf(parser), taken = new Set();
  let text = String(html), joined = 0, settling = false, joining = false, unsure = false, last = roundCheck(text, { allowShellScript, parser: p });
  if (last.ok) return { html: last.text, taken: [], joined: 0, why: [] };
  for (let round = 0; round < 8; round++) {
    const doc = p.parseFromString(text, "text/html");
    takeFrom(doc, allowShellScript, taken);
    if (settling) settle(doc, taken, unsure);
    if (joining) joined += joinWords(doc);
    text = write(doc);
    last = roundCheck(text, { allowShellScript, parser: p });
    if (last.ok) return { html: last.text, taken: [...taken], joined, why: [] };
    if (last.why.includes("changes") || last.why.includes("encoding")) settling = true;
    if (last.why.includes("words")) joining = true;
    if (last.why.includes("unsure")) settling = unsure = true;
    if (last.why.includes("encoding")) text = text.replace(/\x1b/g, "");
  }
  return { html: null, taken: [...taken], joined, why: last.why };
}

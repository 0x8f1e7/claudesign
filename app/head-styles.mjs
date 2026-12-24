// The styles a screen keeps in its page's <head> (an imported page's own; a main made by ⌥⌘K holds every style in force for its
// layer there, app.js sheetsFor). Whatever leaves with a screen's body alone reads them here, so there is one reading (D2, F6).
// Text only, as a browser reads the head: a <style> in a comment, in a title's or a script's words, in an attribute's value, or in
// an inert <template> or <noscript> is no style of the page's. The whole screen's text has passed the round check's text rule
// (heldByText, D11) before anything here leaves; nothing is added to it or rewritten.

// A tag's end as the tokenizer finds it, one attribute at a time, so nothing is read twice: a quote opens a value only right after
// "=", and is a letter of a name or of a bare value anywhere else. Whitespace is the tokenizer's own, never \s (strip-code.mjs, WS).
const WS = String.raw`[\t\n\f\r ]`;
const GAP = /[\t\n\f\r /]*/y;
const ATTR = new RegExp(String.raw`([^\t\n\f\r />][^\t\n\f\r />=]*)(?:${WS}*=${WS}*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\t\n\f\r >"'][^\t\n\f\r >]*)?)?`, "y");
// What stands at a "<" that means something: a comment as the tokenizer ends one, another declaration, a start or an end tag's name.
// What is never closed runs to the end of the text, as it does in a browser.
const MARK = /<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(?:[!?]|\/(?![a-z>]))[^>]*(?:>|$)|<(\/?)([a-z][^\t\n\f\r />]*)/gi;
/** Elements whose content is words up to their own end tag, no markup of the page's (a frame runs scripts, so <noscript> too). */
const WORDS = Object.fromEntries(["style", "title", "script", "noscript", "textarea", "xmp", "iframe", "noembed", "noframes"].map((t) => [t, new RegExp(String.raw`</${t}(?=[\t\n\f\r />])`, "gi")]));

/** Where the tag whose name ends at `i` ends, and its attributes' names; closed: false when the text ends first. */
function tagFrom(text, i) {
  const names = [];
  for (;;) {
    GAP.lastIndex = i; GAP.exec(text); i = GAP.lastIndex;
    if (i >= text.length) return { end: text.length, names, closed: false };
    if (text[i] === ">") return { end: i + 1, names, closed: true };
    ATTR.lastIndex = i; names.push(ATTR.exec(text)[1].toLowerCase()); i = ATTR.lastIndex;
  }
}

/** The <style> elements of `head` (a screen's text up to its <body>), verbatim and in order, as [before, after]: those before the
 *  first <link> that `isSheet(tag)` knows as the system's own stylesheet, and the rest; all in the second with none. Baker's own
 *  (an attribute named data-bk-…) is left out: never the file's (D3). */
export function headStylesAround(head, isSheet = () => false) {
  const text = String(head), out = [""];
  let inert = 0; // how many <template>s deep: what is in one is no part of the page
  if (/<style/i.test(text)) for (let i = 0; ;) {
    MARK.lastIndex = i;
    const m = MARK.exec(text);
    if (!m) break;
    i = MARK.lastIndex;
    if (!m[2]) continue;
    const name = m[2].toLowerCase(), tag = tagFrom(text, i);
    i = tag.end;
    if (!tag.closed) break;
    if (name === "template") { inert = m[1] ? Math.max(0, inert - 1) : inert + 1; continue; }
    if (m[1]) continue;
    if (name === "link" && !inert && out.length === 1 && isSheet(text.slice(m.index, i))) { out.push(""); continue; }
    const close = Object.hasOwn(WORDS, name) ? WORDS[name] : null;
    if (!close) continue;
    close.lastIndex = i;
    if (!close.exec(text)) break;
    const end = tagFrom(text, close.lastIndex);
    i = end.end;
    if (!end.closed) break;
    if (name === "style" && !inert && !tag.names.some((n) => n.startsWith("data-bk-"))) out[out.length - 1] += text.slice(m.index, i);
  }
  return out.length === 1 ? ["", out[0]] : out;
}
/** Every <style> element of `head`, verbatim and in order, as one string; "" when it has none. */
export const headStyles = (head) => headStylesAround(head).join("");

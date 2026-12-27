// What a model may not put in a screen: code that runs. One rule, read the way a browser reads markup, used two ways:
//   runsCode(html): a gate. True when the markup holds anything that could run, in any context at once (an attribute, a
//     comment, a style, SVG), so markup hidden in one of them is still seen. It reads the bytes as they are and never edits.
//   stripCode(html): takes out what would run (elements, attributes, a style's code) and keeps the rest, then passes the
//     result through runsCode: what the stripper could not take out cleanly is refused whole (null), never let through.
// The page's vet() still runs on whatever lands (two locks, not one): this is the server's own.
// It began as Shell's S1 import gate, with the style rules added; S1's own gate is now folded into runsCode (70452fc): a file's
// import calls runsCode(html, { allowShellScript: true }) in dev-server.mjs, so an import passes its system's own script
// (SHELL_SCRIPT) and a model's answer does not.
// Pure: no I/O, no DOM, node and the page alike. It lives with the page's modules so the page's round check
// (round-check.mjs, #39: a save and an open) reads the same rule; app/strip-code.mjs re-exports it for the server.

/** The one script a saved screen may carry: its design system's own, as its shell writes it (/profiles/<id>/project/…). */
export const SHELL_SCRIPT = /<script src="\/profiles\/[a-z0-9][a-z0-9-]{0,39}\/project\/(?:[A-Za-z0-9_~][A-Za-z0-9._~-]*\/){0,6}[A-Za-z0-9_~][A-Za-z0-9._~-]*\.js"><\/script>/g;
/** Elements that run code or hold another document. */
export const CODE_ELEMENTS = ["script", "iframe", "frame", "frameset", "object", "embed", "applet", "base", "portal"];
/** Attributes whose value is an address the browser may follow or load. */
export const ADDRESS_ATTRS = new Set(["href", "src", "action", "formaction", "xlink:href", "data", "poster", "background", "ping", "cite", "srcset", "lowsrc", "dynsrc", "codebase", "manifest", "to", "values", "from", "by"]);
export const SCRIPT_ADDRESS = /(?:java|vb|live)script:|data:text\/html|data:application\/xhtml/i;
// Asked only where an address is read (addressRuns, spacedInText), and in a style's url().
const SPACED_ADDRESS = /(?:^|[;,])[\0- ]*data:\s+(?:text\/html|application\/xhtml)/i;
const STYLE_CODE = /expression\s*\(|url\s*\(\s*['"]?\s*(?:(?:java|vb|live)script:|data:\s*text\/html)|-moz-binding|(?:^|[^\w-]|-ms-|_)behaviou?r\s*:|@import|javascript:/i;

const NAMED_REFS = { tab: "\t", newline: "\n", colon: ":", sol: "/", lpar: "(", rpar: ")", period: ".", semi: ";", nbsp: " ", quot: '"', apos: "'", amp: "&", lt: "<", gt: ">", bsol: "\\", commat: "@" };
const codePoint = (n) => (Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "�");
/** Markup as a browser reads it: character references read, and the tabs and line breaks an address ignores taken out. */
export const readRefs = (s) => String(s).replace(/&#x([0-9a-f]+);?/gi, (_, h) => codePoint(parseInt(h, 16))).replace(/&#(\d+);?/g, (_, d) => codePoint(parseInt(d, 10)))
  .replace(/&([a-z]+);?/gi, (m, n) => NAMED_REFS[n.toLowerCase()] ?? m).replace(/[\t\n\r\u0000]/g, "");
/** A style as CSS reads it: comments out, escapes read, so expr/**\/ession( or \65xpression( is seen. */
export const readCss = (s) => readRefs(s).replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "").replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => codePoint(parseInt(h, 16))).replace(/\\(.)/g, "$1");
/** True when a style (an attribute's value or a <style>'s text) holds code, as CSS reads it. */
export const styleRuns = (css) => STYLE_CODE.test(readCss(css));

/** Whether an attribute's value holds a script address. */
export const addressRuns = (name, value) => { const v = readRefs(value); return SCRIPT_ADDRESS.test(v) || (ADDRESS_ATTRS.has(String(name).toLowerCase()) && SPACED_ADDRESS.test(v)); };

// ── The changes an instance keeps (data-bk-overrides, instances.js) ──
// The gates ask about them here: the whole record (keptChanges), and each change written as a prop (changeRuns).
const HANDLER_NAME = /^(?:on|srcdoc$|http-equiv$)/i;
/** A name no attribute has (round-check.mjs too). */
export const ODD_NAME = /[\s"'<>/=]/;
/** A name the fill can put on. A record with any other is held as "record". */
export const plainName = (name) => !!name && !ODD_NAME.test(name) && !/[\u0000-\u001f]/.test(name);
/** What an instance's change of an attribute may be: words, a number, a yes or no, or null (taken off). The fill puts on no other. */
export const plainValue = (v) => v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean";
/** Whether a change of an attribute is one an instance may not keep. Words (an alt, a title) stay words. */
export function changeRuns(name, value) {
  const k = String(name).toLowerCase(), v = String(value);
  return HANDLER_NAME.test(k) || v.includes("\x1b") || (k === "style" ? styleRuns(v) : ADDRESS_ATTRS.has(k) && addressRuns(k, v));
}
/** A record is a few levels deep ({ part: { attrs: { name: value } } }); past this nothing Baker writes looks so. */
const RECORD_DEPTH = 32;
/** Whether a layer's part of a record is nested past RECORD_DEPTH. */
function tooDeep(part) {
  for (let level = [part], depth = 1; level.length; depth++) {
    if (depth > RECORD_DEPTH) return true;
    level = level.flatMap((o) => (o && typeof o === "object" ? Object.values(o).filter((v) => v && typeof v === "object") : []));
  }
  return false;
}
/** A value under attrs as words, or null. */
const wordsOfValue = (v) => { try { return String(v); } catch { return null; } };
/** A record of changes read as the fill reads it: null when all of it may stay, else { what, left }: what as the round check names it
 *  (WHY), left the record without the rest, "" when nothing is left. It never throws. */
export function keptChanges(json) {
  let all;
  try { all = JSON.parse(json); } catch (e) { return e instanceof SyntaxError ? null : { what: "record", left: "" }; }
  const obj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
  if (!obj(all)) return null;
  try {
    let what = null, odd = false;
    for (const [key, o] of Object.entries(all)) {
      if (tooDeep(o)) { odd = true; delete all[key]; continue; }
      if (!obj(o)) continue;
      if (obj(o.attrs)) {
        for (const [name, value] of Object.entries(o.attrs)) {
          const k = name.toLowerCase();
          const unread = !plainName(name) || wordsOfValue(value) === null, inner = !unread && k === "data-bk-overrides" && value !== null ? keptChanges(String(value)) : null;
          if (!unread && !inner && (value === null || k === "data-layer" || k.startsWith("data-bk-") || !changeRuns(k, value))) continue;
          if (unread || inner?.what === "record") odd = true;
          else what ||= inner ? inner.what : String(value).includes("\x1b") ? "encoding" : HANDLER_NAME.test(k) ? "handler" : k === "style" ? "style" : "address";
          delete o.attrs[name];
        }
        if (!Object.keys(o.attrs).length) delete o.attrs;
      }
      if (obj(o.style)) {
        for (const [name, value] of Object.entries(o.style)) if (typeof value === "string" && changeRuns("style", `${name}: ${value}`)) { what ||= "style"; delete o.style[name]; }
        if (!Object.keys(o.style).length) delete o.style;
      }
      if (!Object.keys(o).length) delete all[key];
    }
    return what || odd ? { what: what || "record", left: Object.keys(all).length ? JSON.stringify(all) : "" } : null;
  } catch { return { what: "record", left: "" }; }
}
/** Elements whose words are written as they stand (takesWords). */
export const RAW_TEXT = new Set(["style", "script", "xmp", "noembed", "noframes", "noscript", "plaintext", "iframe"]);
const MARKUP = /<[a-z/!?]/i;
/** Whether every instance's own words in a screen are plain: no markup in them however they are read, and nothing that runs, so they are safe on
 *  whichever layer they are for. For a save while a component can't be read, which would name that layer (dev-server.mjs heldAmong). */
export const plainWords = (html) => !anyValue(html, RECORDS, (v) => {
  let all; try { all = JSON.parse(attributeValue(v)); } catch { return false; } // no record: nothing of it is put on
  return !!all && typeof all === "object" && Object.values(all).some((o) => o && typeof o === "object" && [o.text, ...(Array.isArray(o.lines) ? o.lines : [])].some((t) => t !== undefined && !takesWords("style", { text: t })));
});
/** Whether an instance's own words, { text } or { lines }, go on a layer of this local name. */
export const takesWords = (tag, o) => !RAW_TEXT.has(tag.toLowerCase()) || (tag.toLowerCase() === "style" && typeof o?.text === "string" && !Array.isArray(o.lines)
  && !MARKUP.test(o.text) && !MARKUP.test(readRefs(o.text)) && !o.text.includes("\x1b") && !styleRuns(o.text));
/** The record without the words their layer doesn't take (takesWords): tagsOf(key) gives the local names of the layer a key is for
 *  (none when it isn't known). null when there are none, else the record left ("" when nothing is). */
export function withoutUntaken(json, tagsOf) {
  let all, any = false;
  try { all = JSON.parse(json); } catch { return null; }
  if (!all || typeof all !== "object" || Array.isArray(all)) return null;
  for (const [key, o] of Object.entries(all)) {
    if (!o || typeof o !== "object" || !(typeof o.text === "string" || Array.isArray(o.lines)) || tagsOf(key).every((tag) => takesWords(tag, o))) continue;
    any = true; delete o.text; delete o.lines;
    if (!Object.keys(o).length) delete all[key];
  }
  return any ? (Object.keys(all).length ? JSON.stringify(all) : "") : null;
}
/** A record made safe to keep: without what would run (keptChanges), then its words joined where they only read as code
 *  (joinValue), so the instance's other changes stay (D4). { value, taken, joined }: value "" when nothing is left. */
export function cleanChanges(json) {
  const kept = keptChanges(json), left = kept ? kept.left : String(json), reads = (v) => SCRIPT_ADDRESS.test(readRefs(v)) || CODE_ATTR.test(v);
  if (!left || !reads(left)) return { value: left, taken: !!kept, joined: 0 };
  const r = joinText(left), still = reads(r.text);
  return { value: still ? "" : r.text, taken: !!kept || still, joined: still ? 0 : r.joined };
}
// An attribute's value as a browser reads it from the file's text.
const ASCII_REFS = { Tab: "\t", NewLine: "\n", excl: "!", quot: '"', QUOT: '"', num: "#", dollar: "$", percnt: "%", amp: "&", AMP: "&", apos: "'", lpar: "(", rpar: ")", ast: "*", midast: "*", plus: "+", comma: ",", period: ".", sol: "/", colon: ":", semi: ";",
  lt: "<", LT: "<", equals: "=", gt: ">", GT: ">", quest: "?", commat: "@", lsqb: "[", lbrack: "[", bsol: "\\", rsqb: "]", rbrack: "]", Hat: "^", lowbar: "_", UnderBar: "_", grave: "`", DiacriticalGrave: "`", lcub: "{", lbrace: "{", verbar: "|", vert: "|", VerticalLine: "|", rcub: "}", rbrace: "}", fjlig: "fj" };
export const attributeValue = (s, other = (m) => m) => s.replace(/\0/g, "\ufffd").replace(/&(?:#x([0-9a-f]+);?|#(\d+);?|([a-z]+);|(quot|amp|lt|gt)(?![=a-z0-9]))/gi, (m, hex, dec, name, bare) => {
  if (hex || dec) { const n = parseInt(hex || dec, hex ? 16 : 10); return n === 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff) ? "\ufffd" : String.fromCodePoint(n); }
  const k = name || bare;
  return Object.hasOwn(ASCII_REFS, k) ? ASCII_REFS[k] : other(m);
});
/** True when markup holds a record that may not be kept. The cost stays in step with the text's length. */
const VALUE = `(?=[\\t\\n\\f\\r ]*=[\\t\\n\\f\\r ]*(?:"([^"]*)|'([^']*)|([^\\t\\n\\f\\r >]*)))`, RECORDS = new RegExp(`data-bk-overrides${VALUE}`, "gi"), RECORD_READS = 8;
function anyValue(html, places, runs) {
  let read = 0;
  for (const m of html.matchAll(places)) {
    const value = m[1] ?? m[2] ?? m[3] ?? "";
    if ((read += value.length) > RECORD_READS * html.length) return true;
    if (runs(value)) return true;
  }
  return false;
}
const changesInText = (html) => anyValue(html, RECORDS, (v) => !!keptChanges(attributeValue(v)));
const WHOLE_RECORD = /(data-bk-overrides[\t\n\f\r ]*=[\t\n\f\r ]*)("[^"]*"|'[^']*'|[^\t\n\f\r >"']+)/gi;
/** Whether all that holds a screen is a record that can't be read: for the words that say so, never for whether it is held. */
export function onlyRecords(html) {
  let any = false;
  const rest = String(html).replace(WHOLE_RECORD, (m, name, value) => {
    const kept = keptChanges(attributeValue(value.replace(/^(["'])([^]*)\1$/, "$2")));
    if (kept?.what !== "record") return m;
    any = true;
    return `${name}"${escValue(kept.left)}"`;
  });
  return any && !heldByText(rest);
}
/** Whether a record in the markup holds words at all, whatever layer they are for: whether its layers are worth finding
 *  (instance-fill.mjs untakenIn). */
export const wordsInText = (html) => anyValue(html, RECORDS, (v) => withoutUntaken(attributeValue(v), () => ["script"]) !== null);

const ELEMENT_RE = new RegExp(`<(?:${CODE_ELEMENTS.join("|")})[\\s/>]`, "i");
/** An attribute that runs or loads by its name alone: an event handler, a document in an attribute, a header in the page. */
const CODE_ATTR = /[\s/"'](?:on[a-z]+|srcdoc|http-equiv)\s*=/i;
/** Text no attribute can start in: what follows a ">" up to the next "<", quote or "&". A screen's words ("We are online = yes")
 *  sit there; read as markup, they left a whole change or screen out (2026-12-13).
 *  Why it is safe, whatever a browser took the characters before that ">" for (so no reading of tags, comments or <svg> is
 *  relied on, and none can be read wrongly): in HTML's tokenizer an attribute's name starts only inside a tag, and
 *    1. a tag starts only at a "<";
 *    2. a ">" ends a tag in every state inside one, except within a quoted value, where it is part of the value;
 *    3. a quoted value ends only at its own quote.
 *  So just after any ">" the tokenizer is in text (a comment's and a raw-text element's included) or still in a quoted value,
 *  and it stays there until the next "<", '"' or "'". "&" ends the run too: a reference is not read as it is written.
 *  It fails closed. The start of the markup is no ">": words before the first one, after a quote or after a reference are
 *  still code. And "no code" is said only where every CODE_ATTR match lies wholly in such a run: a match holds none of
 *  < > &, and a quote only as its first character, which ends a run and so is never in one.
 *  That is the first reading. Two things can make a later one differ, and each has its own guard: the file read in another
 *  encoding (ESC, in runsCode) and the page saved and opened again (NO_TEXT). */
const TEXT_RUN = />[^<>"'&]*/g;
/** A <style> that cannot turn into markup, so it does not switch the text reading off (NO_TEXT): exactly <style>, CSS with no
 *  "<" and no "&" in it, </style>. With no "<" its text opens no tag and no comment wherever a save moves it, and with no "&"
 *  no reading under <svg> or <math> makes one. No attributes: the tag must end at its first ">" for certain. About half of
 *  the screens models write hold a <style> of their own (2026-12-14), so without this the text reading rarely applied to a
 *  whole screen. Its own clause: taken out, every <style> switches the text reading off again. */
const PLAIN_STYLE = ">[^<&]*<\\/style>";
/** With one of these in the markup nothing is taken for text, because a save could move the words into a tag.
 *  A save writes the page out and the next open reads that. What is written is read back tag for tag, text as text and
 *  values as values, as long as nothing in it is read differently by where it stands. These are what is:
 *  - style (but a PLAIN_STYLE), xmp, noembed, noframes, plaintext, noscript: their text is written as it stands, not escaped,
 *    and read as text only while the element is HTML's. Moved under <math> or <svg> by the save (a <table> or a second
 *    <form> does it), the same text is markup: <style><img x="</style> opens a tag and a quote there, and the quote of a
 *    later title="> on…=" closes it (2026-12-14). <noscript> also by whether scripting is on. (script and iframe are code above.)
 *  - textarea, and a title that is more than <title>words</title>: read as text up to their end tag in HTML, as markup
 *    under <svg> or <math>, where a comment or (in older browsers) a value inside is written back holding that end tag.
 *  - a CDATA section: text in svg or math, written back escaped, so the ">" before the words is gone. */
const NO_TEXT = new RegExp(`<(?:style(?!${PLAIN_STYLE})|noscript|xmp|noembed|noframes|plaintext|textarea|title(?!>[^<]*<\\/title>)|!\\[CDATA\\[)`, "i");
/** The same for addresses. Words in the text are not asked about. */
const ADDRESSES = new RegExp(`[\\s/"'](?:${[...ADDRESS_ATTRS].join("|")})${VALUE}`, "gi"), SPACED_DATA = /data:\s+(?:text\/html|application\/xhtml)/i;
const spacedInText = (text) => SPACED_DATA.test(readRefs(text)) && anyValue(NO_TEXT.test(text) ? text : text.replace(TEXT_RUN, (run) => run.replace(/=/g, "-")), ADDRESSES, (v) => SPACED_ADDRESS.test(readRefs(v)));
/** True when html holds code that could run. allowShellScript: a saved screen's own system script passes (an import). */
export function runsCode(html, { allowShellScript = false } = {}) {
  const raw = String(html), seen = allowShellScript ? raw.replace(SHELL_SCRIPT, "") : raw;
  // An ESC is code: a file read as ISO-2022-JP loses it and what it switches (on + click= joined, a ">" made half a kanji); no screen holds one.
  if (raw.includes("\x1b")) return true;
  if (ELEMENT_RE.test(seen)) return true; // a script or an embedded document
  if (changesInText(raw)) return true;  // the changes kept on an instance
  // The text as given, and without the system's own script tag.
  for (const text of seen === raw ? [raw] : [raw, seen]) {
    // on…=, srcdoc=, http-equiv= anywhere but in text (TEXT_RUN); anywhere at all in markup that holds what NO_TEXT names.
    if (CODE_ATTR.test(text) && (NO_TEXT.test(text) || CODE_ATTR.test(text.replace(TEXT_RUN, ">")))) return true;
    if (SCRIPT_ADDRESS.test(readRefs(text)) || spacedInText(text)) return true; // a script address, however it is written
    // Code hidden in a style: a style attribute's value, and a <style> element's text.
    for (const m of text.matchAll(/[\s/"']style\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)) if (styleRuns(m[1])) return true;
    for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi)) if (styleRuns(m[1])) return true;
  }
  return false;
}

// ── The text rule ──
// The server has no parser, so it cannot run the round check (round-check.mjs). It holds a screen unless it can be sure from
// the text alone that no save and open can turn text into markup. One rule for page and server: the page's roundCheck holds
// whatever this holds ("unsure"), so a screen the server refuses always shows the page's card with its working button.
// It relies on three things in the HTML standard and models no tree:
//   - only a <svg> or <math> start tag makes foreign content, where a raw-text element's text is read as markup;
//   - a save writes attribute values escaped, and writes these elements' text as it stands (style, xmp, noembed, noframes,
//     noscript) or escaped (title, textarea);
//   - a tag starts only at "<" then a letter, "/", "!" or "?"; so of the character references only one that reads as "<"
//     (&lt, &#60, &#x3c, or one behind "&amp;"s, which a round reads one at a time) can turn into one.
// So with no <svg>/<math>, or no such text that could open a tag or hold a reference to "<", a round turns no text into markup.
// Measured at 697f1c0 (scope-39-server.md §1): 2197 of 2197 round-check attacks held, as written and as whole screens; 0 of
// the repo's 76 clean screens, exports and previews; 0.017 ms median a screen, 0.24 ms at 1.5 MB. Narrowed 2026-12-15 (an
// attribute, a reference) and measured again: still 2197 of 2197; 0 of 432 realistic generated screens (422 before), 0 of the
// 607 clean screens in a designer's files, 0 of the 76.
const RAW_WRITTEN = ["style", "xmp", "noembed", "noframes", "noscript"], ESCAPED_TEXT = ["title", "textarea"];
const TAG_OPEN = /<[A-Za-z/!?]/, FOREIGN = /<(?:svg|math)[\s/>]/i;
/** A reference that reads as "<", now or after rounds that each read one "&amp;". Narrowed 2026-12-15 from any reference:
 *  in an inline svg's <style> a save writes ">" as &gt;, "&" as &amp; and a no-break space as &nbsp; (a child combinator,
 *  CSS nesting), and holding those held 4 of 6 such icons. Every attack is still held. */
export const LT_REFERENCE = /&(?:(?:amp|#0*38|#x0*26);?)*(?:lt|#0*60(?!\d)|#x0*3c(?![0-9a-f]))/i;
const REFERENCE = LT_REFERENCE;
/** A start tag's attributes read exactly as the tokenizer reads them: names, then "…", '…' or bare values. Where the text is
 *  this, the tag ends at the ">" after it for certain, in HTML and in foreign content alike, so an attribute on a text-holding
 *  tag (a placeholder, rows, a title's id, a style's media) is no reason to hold. Anything else (a stray quote, a "<" in a
 *  name, a "/") does not read so, and is held. Narrowed 2026-12-15: holding every attribute held 328 of 336 realistic
 *  generated screens (a textarea's placeholder beside an icon, an svg title's id); the narrow form holds none of them. */
//  Whitespace is the tokenizer's own (tab, line feed, form feed, carriage return, space), never \s: a no-break space after
//  "</style" ends no element, so reading it as an end would cut the text short.
const WS = String.raw`[\t\n\f\r ]`;
const TAG_ATTRS = String.raw`(?:${WS}+[^\t\n\f\r "'>/=<]+(?:${WS}*=${WS}*(?:"[^"]*"|'[^']*'|[^\t\n\f\r "'=<>\x60]+))?)*${WS}*`;
const TEXT_TAGS = [...RAW_WRITTEN, ...ESCAPED_TEXT].map((t) => ({ raw: RAW_WRITTEN.includes(t), open: new RegExp(`<${t}(?=${WS}|[/>])`, "gi"), tag: new RegExp(`<${t}${TAG_ATTRS}>`, "iy"), close: new RegExp(`</${t}(?:${WS}|[/>])`, "gi") }));
/** True when a text-holding element's text could be read as markup after a namespace switch: a start tag whose end is not
 *  certain (TAG_ATTRS) or that is never closed; a raw-written one whose text holds a tag start or a reference to "<"; an escaped one
 *  whose text holds a tag start; <plaintext>; a CDATA section. Every "<tag" is read so, those inside a value or a comment too:
 *  what is not a real tag is only held more, never less. */
function textCouldTurn(h) {
  if (/<plaintext|<!\[CDATA\[/i.test(h)) return true;
  for (const { raw, open, tag, close } of TEXT_TAGS) {
    open.lastIndex = 0;
    for (let m = open.exec(h); m; m = open.exec(h)) {
      tag.lastIndex = m.index;
      const start = tag.exec(h);
      if (!start) return true;
      close.lastIndex = m.index + start[0].length;
      const end = close.exec(h);
      if (!end) return true;
      const text = h.slice(m.index + start[0].length, end.index);
      if (TAG_OPEN.test(text) || (raw && REFERENCE.test(text))) return true;
      open.lastIndex = m.index + 1;
    }
  }
  return false;
}
/** Held by the text rule: today's gate says code (a saved screen's own system script passes), or an ESC, or foreign content
 *  next to text that could turn into markup. Pure; reads the bytes as they are. */
export function heldByText(html) {
  const h = String(html);
  return runsCode(h, { allowShellScript: true }) || h.includes("\x1b") || (FOREIGN.test(h) && textCouldTurn(h));
}

// ── The join: words the gate reads as code, told apart from it (owner, 2026-12-15: `words` alone never refuses) ──
// An invisible word joiner (U+2060) goes before the "=" of "online = yes" and the ":" of "javascript:". It shows nothing and is
// not read as a space. The rule for one text or value is here, once; the walk over a document is round-check.mjs's (joinWords),
// which the save gate uses too. Until 2026-12-23 it was written in both, and it parted every "data:", so a save that joined any
// words broke every picture and font kept in the screen, without a word (V12, D4, F6). Now "data:" is joined only where the gate
// can read it as code, wherever it stands; a picture's or a font's never is. The "=" is joined as before, in an address too:
// a link such as https://x.test/once=2 is still written into (a known fault, to be settled apart).
// The join decides nothing about safety: what it gives is read by the round check again, whole, before it is trusted.
const JOINER = "\u2060";
const JOINS = /([\s/"'](?:on[a-z]+|srcdoc|http-equiv)\s*)=|((?:java|vb|live)script|data):/gi;
const JOIN_READ = 1000, CODE_DATA = ["data:text/html", "data:application/xhtml"]; // how far "data:" is read on; what SCRIPT_ADDRESS looks for
/** Whether the gate can read a text that starts with a scheme as code there, as markup or as a style. more: the text goes on past
 *  what is given; what was read of it then counts when it can still become code. So no words the join parted before are refused now. */
const mayReadAsCode = (t, more) => [t.replace(/[\t\n\r\0]/g, ""), readRefs(t), readCss(t)].some((r) => SCRIPT_ADDRESS.exec(r)?.index === 0
  || (more && CODE_DATA.some((c) => c.startsWith(r.toLowerCase().replace(/&#?\w*$|\\[\da-f]*$/, "")))));
/** One text joined: { text, joined }. after(): the text that follows it in the file with no tag between. */
export function joinText(s, after = null) {
  let joined = 0;
  const text = s.replace(JOINS, (m, name, scheme, at) => {
    if (scheme !== undefined) {
      const all = s.slice(at, at + JOIN_READ + 1), t = after && all.length <= JOIN_READ ? all + after() : all;
      if (!mayReadAsCode(t.slice(0, JOIN_READ), t.length > JOIN_READ)) return m;
    }
    joined++;
    return `${m.slice(0, -1)}${JOINER}${m.slice(-1)}`;
  });
  return { text, joined };
}
/** Markup's words joined, where the gate reads them as words (TEXT_RUN): for what leaves Baker, which has no document to walk. */
export const joinRuns = (html) => html.replace(TEXT_RUN, (run) => joinText(run).text);
/** The attributes whose value is words a person reads. Every other value may be a name something finds by its exact letters: a layer's
 *  id, an instance's component and variant (data-bk-variant="Online=Yes"), a class, a system's data- attribute, an option's value, a
 *  meta's content, an address. */
const WORDS_ATTRS = new Set(["alt", "title", "placeholder", "label", "summary", "abbr", "aria-label", "aria-description", "aria-roledescription", "aria-valuetext", "aria-placeholder", "aria-braillelabel", "aria-brailleroledescription"]);
/** One attribute's value joined, the same way. The gate reads alt="online = yes" as a name because of the quote a file writes before
 *  it: for words that quote is read here too. For any other value it isn't, so one that starts so is refused, as it was, never written into. */
export function joinValue(name, value) {
  if (!WORDS_ATTRS.has(String(name).toLowerCase())) return joinText(value);
  const r = joinText(`"${value}`);
  return { ...r, text: r.text.slice(1) };
}

const TAG_RE = /<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
const escValue = (v) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unquote = (v) => (v == null ? "" : /^["']/.test(v) ? v.slice(1, -1) : v);
/** html without what would run, and what was taken out by name ("<script>", "onclick", "href", "style", "<style>"), each
 *  once; html null when what is left still runs (it is refused whole). */
export function stripCode(html) {
  const taken = new Set();
  let out = String(html);
  // Elements that run or hold a document, with what is inside them; then any left open or alone.
  for (const tag of CODE_ELEMENTS) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), () => { taken.add(`<${tag}>`); return ""; });
    out = out.replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, "gi"), () => { taken.add(`<${tag}>`); return ""; });
  }
  // A <style> element whose text runs code: taken out whole.
  out = out.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (all, css) => (styleRuns(css) ? (taken.add("<style>"), "") : all));
  // Attributes: handlers, documents and headers; an address that is a script; a style that runs code.
  out = out.replace(TAG_RE, (all, name, attrs, self) => {
    let changed = false;
    const kept = attrs.replace(ATTR_RE, (a, key, value) => {
      const k = key.toLowerCase(), v = unquote(value);
      if (k === "data-bk-overrides") { // an instance's record: only what would run is taken out of it, the rest is kept
        const mark = v.includes("\ue000") ? "&" : "\ue000", r = cleanChanges(attributeValue(v, (m) => mark + m.slice(1))); // a reference it doesn't know ("&rarr;") is written back as it was
        if (!r.taken && !r.joined) return a;
        changed = true; if (r.taken) taken.add(k);
        return r.value ? a.slice(0, a.length - (value?.length ?? 0)) + `"${escValue(r.value).replaceAll("\ue000", mark === "&" ? "\ue000" : "&")}"` : "";
      }
      const drop = /^on/.test(k) || k === "srcdoc" || k === "http-equiv" || (k === "style" && styleRuns(v)) || addressRuns(k, v);
      if (!drop) return a;
      changed = true; taken.add(k);
      return "";
    });
    return changed ? `<${name}${kept.replace(/\s+/g, " ").replace(/\s+$/, "")}${self ? " /" : ""}>` : all;
  });
  return { html: runsCode(out) ? null : out, taken: [...taken] };
}

// ── What a model is told of a hand edit (D12, #39 §7; QA, 2026-12-15) ──
// The page's hand-edit log ("Button (button.kb-btn): fill (background-color: #fff → #000; onclick: none → go())") goes to a
// model with each request. A value the gate would refuse is never in it: the change is named without its value ("onclick
// changed"), the rest kept. One rule for page and server: the page writes the log with valueRuns (each value tested whole,
// before it is cut to 40 characters), and both sides pass the log through quietCode before a model reads it.
/** Whether an attribute's value, or a style declaration's ("style", "property: value"), would make a screen refused: a handler
 *  by its name (any value), a style that runs, a script address in any attribute, an ESC. The round check's own rule for one
 *  attribute (round-check.mjs codeIn). A missing value (null, "none" in the log) never runs. */
export function valueRuns(name, value) {
  if (value == null) return false;
  const k = String(name).toLowerCase(), v = String(value);
  return v.includes("\x1b") || HANDLER_NAME.test(k) || (k === "style" && styleRuns(v)) || addressRuns(k, v);
}
/** The hand-edit log made safe for a model, line by line. In the list of changes ("(…)" at the end of a line), an item
 *  "name: before → after" (an attribute, or a style property) becomes "name changed" when either side runs (valueRuns, or
 *  styleRuns of "name: value"); "text “…” → “…”" becomes "text changed" when either side holds an ESC. If what is left of the
 *  list still reads as code (a script address, a handler's name before ":", a style that runs, an ESC: a value cut short, or
 *  an item this cannot split), the whole list becomes "(changed)". Everything else (the place, the layer's name, its element,
 *  the labels, and "Undone: …" / "Redone: …" lines, which carry names only) is kept as it is. */
const LOG_ITEM = String.raw`[a-zA-Z_:][-\w:.]*`, LOG_NEXT = String.raw`(?=; (?:${LOG_ITEM}(?:: | changed)|class [+-]|<|text “)|\)$|$)`;
const LOG_PAIR = new RegExp(String.raw`(\(|; )(${LOG_ITEM}): (.*?) → (.*?)${LOG_NEXT}`, "g");
const LOG_LIST = new RegExp(String.raw` \((?=${LOG_ITEM}(?:: .*? → | changed)|class [+-]|<\w|text “)`);
const LOG_HANDLER = /(?:\(|; )(?:on[a-z]+|srcdoc|http-equiv): /i;
export function quietCode(text) {
  const side = (name, v) => v !== "none" && (valueRuns(name, v) || styleRuns(`${name}: ${v}`));
  const risky = (s) => s.includes("\x1b") || SCRIPT_ADDRESS.test(readRefs(s)) || LOG_HANDLER.test(s) || styleRuns(s);
  return String(text ?? "").split("\n").map((line) => {
    const out = line.replace(LOG_PAIR, (all, lead, name, a, b) => (side(name, a) || side(name, b) ? `${lead}${name} changed` : all))
      .replace(/text “([^”]*)” → “([^”]*)”/g, (all, a, b) => (a.includes("\x1b") || b.includes("\x1b") ? "text changed" : all));
    const at = out.search(LOG_LIST);
    return at >= 0 && risky(out.slice(at)) ? `${out.slice(0, at)} (changed)` : out;
  }).join("\n");
}

// ── What a model reads as reference ──
// A design system's guidelines, its components' markup, its rules for screens, and a file's own components reach every model
// call (an edit, several screens, a repair, Review, the brief, a build, the file's chat) only through quietReference, which is
// Review's rule from before (reviewSafe) for every call:
//   1. quietCode: a line written as a hand-edit log names a handler's change without its value (D12);
//   2. the closing tag of every block Baker wraps a model's input in is escaped ("</fragment" becomes "<\/fragment"), so
//      nothing in a reference can end its block early or open one. Only Baker's own block names, none of them an HTML
//      element's, so a component's own markup keeps every closing tag; a name followed by a letter or "-" (a custom element
//      such as <model-viewer>) is not a block's end and is kept.
// It takes no code out of a system's markup: a <script> or onclick there reaches the model as it did Review's (taking it out
// is a question for the owner). Clean text passes byte for byte. Markup a model is asked to change (a screen's fragment, a
// design system's draft in its own chat) is not reference and does not pass here: the model writes it back.
export const MODEL_BLOCKS = Object.freeze(["reference", "design-system-notes", "design-system", "screen", "screens", "screen-size", "measurements", "markup",
  "fragment", "instruction", "hand-edits", "scope", "alone", "conversation", "you", "model", "edit", "step", "plan", "planned", "request", "answers",
  "file-components", "component", "components", "components-not-shown", "attachments", "attachment", "document", "web-pages", "web-page",
  "web-research", "research", "question", "repair-screens", "repair-screen", "findings", "finding", "brief", "build", "built", "file", "page",
  "readme", "tokens", "guidelines", "preview", "stylesheet"]);
const BLOCK_END = new RegExp(`<\\/(${MODEL_BLOCKS.join("|")})(?![\\w-])`, "gi");
export function quietReference(text) {
  return quietCode(String(text ?? "")).replace(BLOCK_END, "<\\/$1");
}

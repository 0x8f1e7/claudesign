// A design system's stylesheet laid inline in a preview or a component's frame (system-editor.js, systemSheets) never goes through
// the server's serve() (profiles/folder.mjs), which writes each of the system's fonts at its keyed address (FONT_KEY: a font is
// served to Baker's frames only there, never at its plain address). So the inline copy asked for its fonts where nothing answers,
// and drew none (found fault, 2026-12-23). Here the inline copy gets what serve() would have given: each url() that resolves to one
// of the system's fonts is written as that font's keyed address, which the server gives the page in /api/system's `fonts` (only to
// one who may edit the system; none given, nothing is written). Only that copy changes: the draft, the code box, a save, an export
// and what a model reads keep the text as written (D3, C8), so the key never leaves the frames.
//
// What is rewritten: a url(…) (quoted or not; spaces and comments allowed around a quoted address) outside strings and comments,
// whose address resolves from the sheet's folder to a key of `fonts` (a path from project/), as serve()'s keyFonts resolves it.
// Every other address stays as written: a picture, another stylesheet (an @import), a scheme (data:, blob:, https:), a //, a #, an
// empty address, a keyed address already in the text (pasted, or from an older run), and a font not in `fonts` (one added to the
// draft and not saved yet: it fails once, as before, and nothing retries).
// Out of scope, named (lead, 2026-12-24): a stylesheet's own url() to a picture or to another stylesheet draws nothing in an editable
// system's frames, because the server serves those files for no system (pictures only as blobs, no stylesheet but tokens.css and
// bundle.css); it was so before this mend, and a read-only system's linked stylesheet is no different.
// What is left exactly as written, because it can't be read for sure:
// - a custom property's whole value (--x: url(…)), whatever its name holds (letters of any language, escapes): engines differ on
//   where its url() resolves, and a token's value is read back out of the frame as written (the Design panel's token lists), so
//   it must stay as written;
// - an address with an escape, a quote or a line's control character in it; an unquoted one with a space or a paren too;
// - a url( spelt with an escape; url("…") followed by anything but spaces, comments and );
// - everything after a string or a comment that never ends.
// Named limit (lead, 2026-12-24): an address written as a plain string, such as image-set("a.woff2" 1x) or @import "a.css", is
// not rewritten, and a url( written inside a string (content: "url(a)") is text and stays so.
// Pure: no I/O, no DOM. The page and the Node check use the one function.

const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const IDENT = /[\w-]/;
/** Whether ch can be part of a CSS name: ASCII letters, figures, - and _, and any character beyond ASCII. */
const named = (ch) => !!ch && (IDENT.test(ch) || ch.charCodeAt(0) >= 0x80);

/** The keyed address of the font rel names, read from the sheet's folder, or null when it is left as written. quoted: it was
 *  written in a string, where a space or a paren is part of it; unquoted, either makes it unsure. at: { sheet, project, top, fonts }. */
function from(rel, at, quoted) {
  const a = rel.trim();
  if (!a || SCHEME.test(a) || a.startsWith("//") || a.startsWith("#") || (quoted ? /[\t\n\r\f"'\\]/ : /[\s"'()\\]/).test(a)) return null;
  let path;
  try { path = decodeURIComponent(new URL(a, "http://baker.invalid" + at.sheet).pathname); } catch { return null; }
  const key = path.startsWith(at.project) ? path.slice(at.project.length) : path.startsWith(at.top) ? path.slice(at.top.length) : null; // as keyFonts reads it
  const to = key !== null && Object.hasOwn(at.fonts, key) ? at.fonts[key] : null;
  if (typeof to !== "string" || !to.startsWith("/") || to.startsWith("//") || /[\u0000-\u001f\u007f]/.test(to)) return null; // a root address, or nothing
  // The server gives the path as the file is named (a space, a quote): written as the browser would send it, so it fits either slot.
  return to.replace(/[%\s"'()\\]/g, (c) => /['()]/.test(c) ? "%" + c.charCodeAt(0).toString(16).toUpperCase() : encodeURIComponent(c));
}

/** The end of a string starting at i (its quote), the index after its closing quote; -1 when it never ends (or a line ends it). */
function stringEnd(css, i) {
  const q = css[i];
  for (let k = i + 1; k < css.length; k++) {
    const c = css[k];
    if (c === "\\") { k++; continue; }
    if (c === q) return k + 1;
    if (c === "\n" || c === "\r" || c === "\f") return -1;
  }
  return -1;
}

/** The index after any spaces and comments from k; -1 when a comment never ends. */
function gap(css, k) {
  for (;;) {
    while (k < css.length && /\s/.test(css[k])) k++;
    if (css[k] !== "/" || css[k + 1] !== "*") return k;
    const e = css.indexOf("*/", k + 2);
    if (e < 0) return -1;
    k = e + 2;
  }
}

/** The end of a custom property's name starting at i (its --), as CSS reads a name: letters, figures, - and _, any character beyond
 *  ASCII, and escapes (a \ and one character, or up to six hex figures and one space). */
function nameEnd(css, i) {
  let k = i + 2;
  while (k < css.length) {
    const c = css[k];
    if (c === "\\") {
      if (k + 1 >= css.length || /[\n\r\f]/.test(css[k + 1])) return k;
      const hex = /^[0-9a-f]{1,6}\s?/i.exec(css.slice(k + 1, k + 8));
      k += 1 + (hex ? hex[0].length : 1);
    } else if (named(c)) k++;
    else return k;
  }
  return k;
}

/** css with each url() that names one of the system's fonts written as its keyed address; the very string when there is nothing to
 *  write. sheet: the sheet's folder (`${from}/components/`); project: the system's project folder (`${from}/`); fonts: /api/system's
 *  `fonts`, a font's path from project/ → its keyed address. Folders are root-relative and end in /. */
export function keyedFonts(css, sheet, project, fonts) {
  const text = String(css ?? "");
  const plain = (d) => typeof d === "string" && /^\/[^?#\\\s"'()]*\/$/.test(d) && !d.startsWith("//");
  if (!plain(sheet) || !plain(project) || !/\/project\/$/.test(project) || !fonts || typeof fonts !== "object" || Array.isArray(fonts) || !Object.keys(fonts).length) return text;
  if (!/url\(/i.test(text)) return text;
  const where = { sheet, project, top: project.slice(0, -"project/".length), fonts };
  let out = "", i = 0, at = 0; // at: where the text not yet copied starts
  let declStart = true; // just after {, ; or }: a custom property's name may come next
  let depth = 0; // ( and [ inside a value
  const put = (start, end, to) => { out += text.slice(at, start) + to; at = end; };
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); if (e < 0) break; i = e + 2; continue; }
    if (c === "\"" || c === "'") { const e = stringEnd(text, i); if (e < 0) break; i = e; declStart = false; continue; }
    if (c === "\\") { i += 2; declStart = false; continue; } // an escaped character is never read as syntax
    if (c === "{" || c === "}") { depth = 0; declStart = true; i++; continue; } // a block ends whatever ( was left open, as the browser reads it
    if (c === ";") { declStart = depth === 0; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (declStart && c === "-" && text[i + 1] === "-") {
      // A custom property's value is passed by whole, to its end: ; or } at no depth.
      const n = gap(text, nameEnd(text, i));
      if (n < 0) break;
      if (text[n] === ":") {
        let k = n + 1, d = 0, ok = true;
        for (; k < text.length; k++) {
          const ch = text[k];
          if (ch === "/" && text[k + 1] === "*") { const e = text.indexOf("*/", k + 2); if (e < 0) { ok = false; break; } k = e + 1; continue; }
          if (ch === "\"" || ch === "'") { const e = stringEnd(text, k); if (e < 0) { ok = false; break; } k = e - 1; continue; }
          if (ch === "\\") { k++; continue; }
          if (ch === "(" || ch === "[" || ch === "{") d++;
          else if (ch === ")" || ch === "]") d = Math.max(0, d - 1);
          else if (ch === "}") { if (d === 0) break; d--; }
          else if (ch === ";" && d === 0) break;
        }
        if (!ok) break;
        i = k; declStart = false; continue;
      }
    }
    declStart = false;
    if ((c === "u" || c === "U") && /^url\(/i.test(text.slice(i, i + 4)) && !named(text[i - 1]) && text[i - 1] !== "\\") {
      let k = i + 4;
      while (k < text.length && /\s/.test(text[k])) k++;
      if (text[k] === "\"" || text[k] === "'") {
        const e = stringEnd(text, k); if (e < 0) break;
        const j = gap(text, e); if (j < 0) break;
        const inner = text.slice(k + 1, e - 1);
        if (text[j] === ")") { const to = from(inner, where, true); if (to !== null) put(k + 1, e - 1, to); i = j + 1; }
        else i = e; // url("…" something): left, and read on after its string
        continue;
      }
      const close = text.indexOf(")", k);
      if (close < 0) break;
      const inner = text.slice(k, close).replace(/\s+$/, "");
      const to = from(inner, where, false); // an unquoted address is read to its ), comments and all, as the browser reads it
      if (to !== null) put(k, k + inner.length, to);
      i = close + 1; // a bad url( is passed whole, to its ), as the browser reads it
      continue;
    }
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
    i++;
  }
  return at ? out + text.slice(at) : text;
}

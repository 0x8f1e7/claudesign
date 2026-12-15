// The words of an attached document, read here so any model can be given them as text: Word (.docx), Excel (.xlsx),
// OpenDocument text (.odt), EPUB and RTF. The same kinds Claude takes in a chat, which reads all but PDF as text only.
// Nothing here runs or renders a document: a zip is opened by the caller's `unzip` (which holds the size limits), XML is
// read with patterns, and what is not text (pictures, charts, formulas' results aside) is left out.

export const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const ODT = "application/vnd.oasis.opendocument.text";
export const EPUB = "application/epub+zip";
export const RTF = "application/rtf";
/** The kinds read here, by the type a request names them with: what they are called, their file ending. */
export const OFFICE = { [DOCX]: { name: "Word", ext: "docx" }, [XLSX]: { name: "Excel", ext: "xlsx" }, [ODT]: { name: "OpenDocument", ext: "odt" }, [EPUB]: { name: "EPUB", ext: "epub" }, [RTF]: { name: "RTF", ext: "rtf" } };

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const entities = (s) => s.replace(/&#x([0-9a-f]{1,6});|&#(\d{1,7});|&(amp|lt|gt|quot|apos|nbsp);/gi, (m, hex, dec, name) => (name ? NAMED[name.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, parseInt(hex || dec, hex ? 16 : 10)) || 0xfffd)));
const tidy = (s) => s.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
const ZIP_LIMITS = { files: 2000, file: 20 * 1024 * 1024, total: 60 * 1024 * 1024 };

function word(files) {
  const xml = files.find((f) => f.name === "word/document.xml")?.data.toString("utf8");
  if (!xml) return null;
  return tidy(entities(xml.replace(/<w:tab\b[^>]*\/>/g, "\t").replace(/<w:(?:br|cr)\b[^>]*\/>/g, "\n").replace(/<\/w:p>/g, "\n").replace(/<\/w:tc>/g, "\t").replace(/<[^>]+>/g, "")));
}

/** A column's place from its letters: A → 0, Z → 25, AA → 26. */
const column = (ref) => { let n = 0; for (const c of ref.replace(/[^A-Z]/g, "")) n = n * 26 + (c.charCodeAt(0) - 64); return n - 1; };
/** Each sheet as a named block of rows, cells tab-separated in their columns: what is typed in them, and a formula's last value. */
function excel(files) {
  const read = (name) => files.find((f) => f.name === name)?.data.toString("utf8");
  const book = read("xl/workbook.xml");
  if (!book) return null;
  const text = (xml) => entities((xml.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || []).map((t) => t.replace(/<[^>]+>/g, "")).join(""));
  const shared = ((read("xl/sharedStrings.xml") || "").match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || []).map((si) => text(si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ""))); // without the phonetic guide
  // A sheet's file, by the workbook's own order: its name, then the relationship that says which file it is.
  const rels = new Map(((read("xl/_rels/workbook.xml.rels") || "").match(/<Relationship\b[^>]*>/g) || []).map((r) => [(r.match(/\bId="([^"]*)"/) || [])[1], (r.match(/\bTarget="([^"]*)"/) || [])[1]]));
  const sheets = (book.match(/<sheet\b[^>]*>/g) || []).slice(0, 50).map((s, i) => {
    const target = rels.get((s.match(/\br:id="([^"]*)"/i) || [])[1]) || `worksheets/sheet${i + 1}.xml`;
    return { name: entities((s.match(/\bname="([^"]*)"/) || [])[1] || `Sheet ${i + 1}`), xml: read(target.startsWith("/") ? target.slice(1) : `xl/${target}`) };
  });
  const out = [];
  for (const sheet of sheets) {
    if (!sheet.xml) continue;
    const rows = [];
    for (const row of sheet.xml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || []) {
      const cells = [];
      let next = 0;
      for (const c of row.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
        const open = c.slice(0, c.indexOf(">") + 1), ref = (open.match(/\br="([A-Z]+)\d+"/) || [])[1], at = ref ? column(ref) : next, kind = (open.match(/\bt="([^"]*)"/) || [])[1] || "n";
        const v = (c.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
        const value = kind === "s" ? shared[Number(v)] ?? "" : kind === "inlineStr" ? text(c) : kind === "b" ? (v === "1" ? "TRUE" : "FALSE") : v === undefined ? "" : entities(v);
        if (at >= 0 && at < 500) cells[at] = String(value).replace(/[\t\r\n]+/g, " ");
        next = at + 1;
      }
      rows.push(Array.from(cells, (x) => x ?? "").join("\t").replace(/\t+$/, ""));
    }
    while (rows.length && !rows.at(-1)) rows.pop();
    out.push(`## ${sheet.name}\n${rows.join("\n")}`);
  }
  return out.length ? tidy(out.join("\n\n")) : null;
}

function openDocument(files) {
  const xml = files.find((f) => f.name === "content.xml")?.data.toString("utf8");
  if (!xml) return null;
  return tidy(entities(xml.replace(/<text:tab\b[^>]*\/>/g, "\t").replace(/<text:line-break\b[^>]*\/>/g, "\n").replace(/<text:s\b[^>]*\/>/g, " ").replace(/<\/text:(?:p|h)>/g, "\n").replace(/<\/table:table-cell>/g, "\t").replace(/<[^>]+>/g, "")));
}

/** A page of markup as its words: scripts and styles dropped, a block a line. */
const pageText = (html) => entities(html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, "").replace(/<br\b[^>]*>/gi, "\n").replace(/<\/(p|div|h[1-6]|li|tr|section|blockquote)>/gi, "\n").replace(/<\/t[dh]>/gi, "\t").replace(/<[^>]+>/g, ""));
function epub(files) {
  if (files.find((f) => f.name === "mimetype")?.data.toString("latin1").trim() !== EPUB) return null;
  const read = (name) => files.find((f) => f.name === name)?.data.toString("utf8");
  // The reading order is the package's spine; a book without a readable one is read in the order of its file names.
  const opfName = ((read("META-INF/container.xml") || "").match(/full-path="([^"]+)"/) || [])[1], opf = opfName && read(opfName), base = opfName && opfName.includes("/") ? opfName.slice(0, opfName.lastIndexOf("/") + 1) : "";
  const items = new Map(((opf || "").match(/<item\b[^>]*>/g) || []).map((i) => [(i.match(/\bid="([^"]*)"/) || [])[1], (i.match(/\bhref="([^"]*)"/) || [])[1]]));
  const spine = ((opf || "").match(/<itemref\b[^>]*>/g) || []).map((r) => items.get((r.match(/\bidref="([^"]*)"/) || [])[1])).filter(Boolean).map((href) => base + decodeURIComponent(href.split("#")[0]));
  const pages = (spine.length ? spine : files.map((f) => f.name).filter((n) => /\.x?html?$/i.test(n)).sort()).slice(0, 2000);
  const out = pages.map((name) => read(name)).filter(Boolean).map(pageText);
  return out.length ? tidy(out.join("\n\n")) : null;
}

// Windows-1252, the code page RTF's \'hh bytes are in: Latin-1 but for 0x80–0x9F (said here: Node's decoder gives control characters for them).
const HIGH = "€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ";
const cp1252 = (code) => (code >= 0x80 && code <= 0x9f ? HIGH[code - 0x80] : String.fromCharCode(code));
/** RTF as its words: control words dropped, paragraphs kept, and the groups that hold no text of the document (fonts,
 *  colours, styles, pictures, fields' instructions) skipped whole. */
function rtf(bytes) {
  const s = bytes.toString("latin1");
  if (!s.startsWith("{\\rtf")) return null;
  const SKIP = /^(fonttbl|colortbl|stylesheet|info|pict|object|themedata|colorschememapping|latentstyles|datastore|generator|listtable|listoverridetable|revtbl|rsidtbl|header|footer|headerl|headerr|footerl|footerr|fldinst|xmlnstbl|mmathPr|wgrffmtfilter|pgdsctbl|nonshppict)$/;
  let out = "", skipAt = 0, depth = 0, uc = 1, hold = 0; // skipAt: the depth of the group being skipped; hold: bytes to pass over after \uN
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "{") { depth++; continue; }
    if (c === "}") { if (skipAt && depth === skipAt) skipAt = 0; depth--; continue; }
    if (c === "\\") {
      const n = s[i + 1];
      if (n === "\\" || n === "{" || n === "}") { i++; if (!skipAt) { if (hold) hold--; else out += n; } continue; }
      if (n === "'") { const code = parseInt(s.slice(i + 2, i + 4), 16); i += 3; if (!skipAt) { if (hold) hold--; else if (Number.isFinite(code)) out += cp1252(code); } continue; }
      if (n === "*") { i++; if (!skipAt) skipAt = depth; continue; } // {\*\destination …}: not the document's own text
      if (n === "~") { i++; if (!skipAt) out += " "; continue; }
      if (n === "\n" || n === "\r") { i++; if (!skipAt) out += "\n"; continue; }
      const m = /^([a-zA-Z]+)(-?\d+)? ?/.exec(s.slice(i + 1, i + 40));
      if (!m) { i++; continue; }
      i += m[0].length;
      const wordName = m[1], num = m[2] === undefined ? null : Number(m[2]);
      if (skipAt) continue;
      if (SKIP.test(wordName)) { skipAt = depth; continue; }
      if (wordName === "par" || wordName === "line" || wordName === "sect" || wordName === "page" || wordName === "row") out += "\n";
      else if (wordName === "tab" || wordName === "cell") out += "\t";
      else if (wordName === "uc" && num != null) uc = Math.max(0, Math.min(4, num));
      else if (wordName === "u" && num != null) { out += String.fromCodePoint(num < 0 ? num + 65536 : num); hold = uc; }
      else if (wordName === "emdash") out += "—"; else if (wordName === "endash") out += "–";
      else if (wordName === "lquote") out += "‘"; else if (wordName === "rquote") out += "’"; else if (wordName === "ldblquote") out += "“"; else if (wordName === "rdblquote") out += "”"; else if (wordName === "bullet") out += "•";
      continue;
    }
    if (skipAt || c === "\r" || c === "\n") continue;
    if (hold) { hold--; continue; }
    out += c;
  }
  return tidy(out);
}

/** The words of a document of one of the kinds above, or null when the bytes are not that kind. `unzip(bytes, limits)` gives a zip's files. */
export function officeText(type, bytes, unzip) {
  try {
    if (type === RTF) return rtf(bytes);
    const files = unzip(bytes, ZIP_LIMITS);
    return type === DOCX ? word(files) : type === XLSX ? excel(files) : type === ODT ? openDocument(files) : type === EPUB ? epub(files) : null;
  } catch { return null; }
}

// A file's own pictures. One rule for whoever takes a picture in: the store's route (/api/file/asset), the HTML export
// (⌘E, which carries them inline) and Shell's zip v2 on import. Pure: no I/O, nothing of dev-server's.
//
// A picture lives in its file's folder as assets/<name>, one copy however many screens and revisions use it, and a screen names
// it as /_asset/<name>, with no host and never as data: (decision 1; the address, the contract of 2026-12-21, as
// /_blob/ names a design system's). <name> is <slug>-<hash>.<ext>:
//   slug  the original file's name, lower case, accents dropped, [a-z0-9] runs joined by "-", 1–40 characters; "picture" if none
//   hash  the first 16 hex characters of the SHA-256 of the bytes: the same picture is kept once
//   ext   what the bytes are, never what the name says: png, jpg, gif, webp or svg
// An SVG is taken only when nothing in it runs or reaches out (svgRuns): the server's own gate (strip-code.mjs runsCode), read
// the way the round check reads a screen, and the few things an SVG document adds.

import crypto from "node:crypto";
import { runsCode, readRefs, readCss } from "./renderer/src/strip-code.mjs";
import { svgHolds } from "./svg-read.mjs";
import { PICTURE_NAME_SOURCE } from "./renderer/src/picture-path.mjs";

/** A picture's largest size: 10 MB (decision 4). */
export const PICTURE_MAX = 10 * 1024 * 1024;
const NAME_SOURCE = PICTURE_NAME_SOURCE; // one rule with the page (picture-path.mjs)
/** A stored picture's name: flat, [a-z0-9.-], at most 62 characters. */
export const PICTURE_NAME = new RegExp(`^${NAME_SOURCE}$`);
/** What each kind is served as. */
export const PICTURE_TYPES = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

/** A file's name as the designer is told it: no control or direction characters, cut between characters at 80. */
export function shownName(original) {
  const clean = [...String(original ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim()];
  return clean.length ? clean.slice(0, 80).join("") : "This file";
}
const megabytes = (bytes) => String(Math.ceil((bytes / (1024 * 1024)) * 10) / 10);
/** The words for each refusal, with the file's name (W1, W4). */
export const PICTURE_SAID = {
  type: (name) => `${shownName(name)} isn’t a picture Claudesign can add. Pictures can be PNG, JPG, GIF, WebP or SVG.`,
  size: (name, bytes) => `${shownName(name)} is ${megabytes(bytes)} MB. A picture can be up to 10 MB.`,
  code: (name) => `${shownName(name)} has code in it, so it can’t be added.`,
};

const starts = (b, bytes, at = 0) => bytes.every((x, i) => b[at + i] === x);
const ascii = (b, text, at = 0) => starts(b, [...text].map((c) => c.charCodeAt(0)), at);
/** The start of an SVG document: an optional byte-order mark, XML declaration, comments and a doctype with no internal subset, then <svg. */
const SVG_START = /^\uFEFF?\s*(?:<\?xml\s[^?>]*\?>\s*)?(?:<!--[\s\S]*?-->\s*|<!DOCTYPE\s+svg\b[^>[]*>\s*)*<svg[\s>]/;
/** An address an SVG may hold: a part of itself, or a raster picture inside it. Anything else reaches out of the picture. */
const INSIDE = /^(?:#|data:image\/(?:png|jpeg|gif|webp)[;,])/i;

/** True when an SVG's text runs anything or reaches outside itself: today's gate (scripts, handlers, script addresses, a style's
 *  code), a foreignObject, an entity or an internal doctype subset, a stylesheet instruction, an animation of an address or a
 *  handler, an address that is not a fragment or a raster data picture, a url() that is not one, @import and image-set().
 *  It fails closed: it reads the text, not a tree, so "href=" in words is refused too. */
export function svgRuns(text) {
  const t = String(text);
  if (runsCode(t) || svgHolds(t) === "code") return true;
  if (/<foreignObject[\s/>]/i.test(t) || /<!ENTITY/i.test(t) || /<!DOCTYPE[^>]*\[/i.test(t) || /<\?xml-stylesheet/i.test(t)) return true;
  const plain = readRefs(t);
  if (/attributeName\s*=\s*["']?\s*(?:[\w.-]+:)?(?:href|src|on)/i.test(plain)) return true;
  for (const m of plain.matchAll(/(?:^|[^\w.-])(?:[\w.-]+:)?(?:href|src)\s*=\s*(["']?)\s*/gi)) {
    const rest = plain.slice(m.index + m[0].length);
    if (m[1] && rest.startsWith(m[1])) continue; // an empty address
    if (!INSIDE.test(rest)) return true;
  }
  const css = readCss(t);
  for (const m of css.matchAll(/url\s*\(\s*["']?\s*/gi)) if (!INSIDE.test(css.slice(m.index + m[0].length))) return true;
  return /@import|image-set\s*\(/i.test(css);
}

/** What the bytes are: { kind } (png, jpg, gif, webp, svg), or { refuse } ("type", "size" or "code"). By the bytes, never a name. */
export function checkPicture(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : null;
  if (!b || !b.length) return { refuse: "type" };
  if (b.length > PICTURE_MAX) return { refuse: "size" };
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "png" };
  if (starts(b, [0xff, 0xd8, 0xff])) return { kind: "jpg" };
  if (ascii(b, "GIF87a") || ascii(b, "GIF89a")) return { kind: "gif" };
  if (b.length >= 12 && ascii(b, "RIFF") && ascii(b, "WEBP", 8)) return { kind: "webp" };
  let text;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return { refuse: "type" }; }
  if (!/<svg[\s>]/.test(text)) return { refuse: "type" };
  if (svgRuns(text)) return { refuse: "code" }; // an SVG that runs is told so, whatever stands before its <svg>
  return SVG_START.test(text) && !svgHolds(text) ? { kind: "svg" } : { refuse: "type" }; // one that can't be read whole is no picture a browser draws
}

/** The slug of a file's name: its last part without its extension, accents dropped, lower case [a-z0-9] runs joined by "-". */
export function pictureSlug(original) {
  const base = String(original ?? "").split(/[\\/]/).pop().replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const slug = base.replace(/[đĐ]/g, "d").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 40).replace(/-+$/, "");
  return slug || "picture";
}

/** The name a picture is kept by: { name, kind, hash }, or { refuse, why } with the refusal's words (PICTURE_SAID). */
export function pictureName(bytes, originalName) {
  const checked = checkPicture(bytes);
  if (checked.refuse) return { refuse: checked.refuse, why: PICTURE_SAID[checked.refuse](originalName, bytes?.length || 0) };
  const hash = crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 16);
  return { name: `${pictureSlug(originalName)}-${hash}.${checked.kind}`, kind: checked.kind, hash };
}

/** A picture's size as it is drawn, { width, height } in its own pixels, read from its header (PNG, JPEG, GIF, WebP): a JPEG's
 *  Exif turn is counted, as a browser counts it. null when the header doesn't say. For the model's line about an attached picture. */
export function pictureSize(bytes) {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), said = (width, height) => (width > 0 && height > 0 ? { width, height } : null);
  try {
    const { kind } = checkPicture(b);
    if (kind === "png") return b.toString("latin1", 12, 16) === "IHDR" ? said(b.readUInt32BE(16), b.readUInt32BE(20)) : null;
    if (kind === "gif") return said(b.readUInt16LE(6), b.readUInt16LE(8));
    if (kind === "webp") {
      const form = b.toString("latin1", 12, 16);
      if (form === "VP8X") return said(b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1);
      if (form === "VP8L") { const v = b.readUInt32LE(21); return b[20] === 0x2f ? said((v & 0x3fff) + 1, ((v >>> 14) & 0x3fff) + 1) : null; }
      return form === "VP8 " && starts(b, [0x9d, 0x01, 0x2a], 23) ? said(b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff) : null;
    }
    if (kind !== "jpg") return null;
    let turned = false;
    for (let at = 2; at + 4 <= b.length;) {
      if (b[at] !== 0xff) return null;
      const mark = b[at + 1];
      if (mark === 0xff) { at += 1; continue; } // fill bytes before a marker
      if (mark === 0x01 || (mark >= 0xd0 && mark <= 0xd8)) { at += 2; continue; } // a marker with no length
      if (mark === 0xd9 || mark === 0xda) return null; // the picture itself began, and no size was said
      const length = b.readUInt16BE(at + 2);
      if (length < 2) return null;
      if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) { const height = b.readUInt16BE(at + 5), width = b.readUInt16BE(at + 7); return turned ? said(height, width) : said(width, height); }
      if (mark === 0xe1 && b.toString("latin1", at + 4, at + 10) === "Exif\0\0") turned = exifTurned(b.subarray(at + 10, at + 2 + length));
      at += 2 + length;
    }
  } catch { /* a header cut short says nothing */ }
  return null;
}
/** True when an Exif block says the picture is drawn on its side (orientation 5 to 8). */
function exifTurned(x) {
  try {
    const little = x.toString("latin1", 0, 2) === "II", u16 = (at) => (little ? x.readUInt16LE(at) : x.readUInt16BE(at)), u32 = (at) => (little ? x.readUInt32LE(at) : x.readUInt32BE(at));
    const dir = u32(4), count = u16(dir);
    for (let i = 0; i < count; i++) if (u16(dir + 2 + i * 12) === 0x0112) return u16(dir + 10 + i * 12) >= 5 && u16(dir + 10 + i * 12) <= 8;
  } catch { /* cut short: not turned */ }
  return false;
}

// ── References in a screen ──
// A screen names a picture by /_asset/<name>: root-relative, with no host, as a design system's pictures are named by /_blob/<id>
// (folder.mjs). It works wherever the screen is drawn (a frame's <base> is Baker's root), and it doesn't name the file, so a move,
// a rename and a duplicate keep it. A reference is the whole address, wherever it stands (src, srcset, url(), words): the same
// anchored reading as /_blob/ in the export. Never with a host before it, and only a name of the store's form.
/** Where the server serves a picture, and how a screen names it: PICTURE_PATH + name. */
export const PICTURE_PATH = "/_asset/";
const ASSET_REF = /(?<![\w.~:/%-])\/_asset\/([a-z0-9.-]+)/g;
// { bare: true }: also the file's own folder named relative, assets/<name> or ./assets/<name>, as a model or a paste may write it.
// It is read as /_asset/<name> is: whole, with nothing of an address before it, so ../assets/, /assets/, a path or a host before
// it is never one (it leaves the file's folder, or names something else) and stays as written. Readers that carry or say a
// file's pictures (⌘E, a save) take it; the default is /_asset/ alone.
const BARE_REF = /(?<![\w.~:/%-])(?:\/_asset\/|(?:\.\/)?assets\/)([a-z0-9.-]+)/g;
/** The address a screen uses for a stored picture. */
export const pictureSrc = (name) => PICTURE_PATH + name;

/** html with each picture's whole address (/_asset/<name>; with bare, also assets/<name> and ./assets/<name>) replaced by
 *  to(name) (a string), or kept where to(name) gives nothing. Only names of the store's form (PICTURE_NAME) are offered. */
export function replacePictureRefs(html, to, { bare = false } = {}) {
  return String(html).replace(bare ? BARE_REF : ASSET_REF, (all, name) => { const by = PICTURE_NAME.test(name) ? to(name) : null; return typeof by === "string" && by ? by : all; });
}
/** Every picture a screen names, each once, in the order first named: the names of the store's form. */
export function pictureRefs(html, opts) {
  const seen = new Set();
  replacePictureRefs(html, (name) => { seen.add(name); return null; }, opts);
  return [...seen];
}

/** How the designer knows a picture a screen names: the alt of the first <img> whose address it is, as shownName cleans it, or
 *  null when there is none (a background, a srcset only, an empty alt). For the page's words about a picture that is missing. */
export function pictureShown(html, name, opts) {
  for (const tag of String(html).match(/<img\b[^>]*>/gi) || []) {
    if (!replacePictureRefs(tag, (n) => (n === name ? "\u0000" : null), opts).includes("\u0000")) continue;
    const m = tag.match(/[\s"'/]alt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const alt = m ? readRefs(m[1] ?? m[2] ?? m[3] ?? "") : "";
    const shown = shownName(alt);
    if (alt.trim() && shown !== "This file") return shown;
    return null;
  }
  return null;
}

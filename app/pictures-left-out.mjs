// The file's own pictures a sync leaves out (PLAN.md, "Pictures a sync leaves out (Model, 2026-12-21)"; owner, 2026-12-21,
// "Take all"). A picture dropped on the canvas is kept in the file's own assets/ folder and written as a root-relative address
// (`/_asset/<name>`, served by its hash as `/_blob/` is; Canvas, 2026-12-21), or, in a screen a model or a paste wrote, as a
// flat relative `assets/<name>`. The Claude canvas doesn't carry those yet, so a finished canvas sync says which it left out, in
// one sentence on its result line (F6). Nothing here changes what is sent: the copy keeps the broken picture (D4), and a model is
// given only the address, as any attribute (no M6 change).
//
// Read over the markup the canvas sync actually sends. It reads markup only and never looks at the disk: a name with no file
// behind it counts the same. The ChatGPT Site no longer counts here: its export carries the file's pictures and lists what it
// couldn't show (exportFlow's missing), said in Shell's words (missing-words.mjs siteLine).

import { cut28, SITE_MORE } from "./renderer/src/missing-words.mjs";
import { PICTURE_PATH, PICTURE_NAME } from "./pictures.mjs"; // Canvas's address and name rule, one with the store, ⌘E, a save and the zip

// The two forms of a file's own picture's address.
//   Canvas's: /_asset/<name>, root-relative, no host, a name of the store's form (pictures.mjs PICTURE_PATH and PICTURE_NAME,
//   imported). A whole address only: it starts with the path, and nothing follows the name but a query or fragment.
//   A model's or a paste's: the file's own folder named relative, assets/<name> or ./assets/<name> (as pictures.mjs's bare form),
//   any flat name (PLAN.md §9: wider on purpose, since a picture the notice misses is a silent loss, F6).
// Both name the same file, <file folder>/assets/<name>, so a name is counted once whichever is written. Not /_blob/…, data:, a
// host, /assets/…, ../assets/…, ds/…, or a deeper path. A query or fragment is not part of the name.
const FLAT = /^(?:\.\/)?assets\/([^/\\\s"'()<>,?#]+)(?:[?#][^\s"'<>]*)?$/;
/** Whether a markup can name one at all: a cheap test before it is read. */
const MAY_NAME = /\/_asset\/|assets\//;
/** Canvas's name contract, as the designer is told it: `<slug>-<16 hex>.<ext>`. */
const CONTRACT = /^([a-z0-9]+(?:-[a-z0-9]+)*)-[a-f0-9]{16}\.(png|jpg|gif|webp|svg)$/;

/** The picture an address names, or null: Canvas's form, whole, or the flat form (FLAT). */
const nameOf = (value) => {
  const v = String(value).trim();
  if (v.startsWith(PICTURE_PATH)) { const name = v.slice(PICTURE_PATH.length).split(/[?#]/)[0]; return PICTURE_NAME.test(name) ? name : null; }
  if (v.includes(PICTURE_PATH)) return null; // something of an address before it: not the file's own
  const m = v.match(FLAT);
  return m && m[1] !== "." && m[1] !== ".." ? m[1] : null;
};
const unescape = (v) => v.replace(/&(?:quot|#34|#x22);/gi, '"').replace(/&(?:apos|#39|#x27);/gi, "'").replace(/&amp;/gi, "&");
/** The URLs of a srcset, as the HTML standard splits it: a URL runs to whitespace (a data: URL keeps its comma), then its
 *  descriptors to the next comma outside parentheses. */
function srcsetUrls(value) {
  const out = [], s = String(value);
  let i = 0;
  while (i < s.length) {
    while (i < s.length && /[\s,]/.test(s[i])) i++;
    if (i >= s.length) break;
    let j = i;
    while (j < s.length && !/\s/.test(s[j])) j++;
    let url = s.slice(i, j);
    const trailing = /,+$/.test(url);
    url = url.replace(/,+$/, "");
    if (url) out.push(url);
    i = j;
    if (trailing) continue;
    let depth = 0;
    while (i < s.length && !(s[i] === "," && depth === 0)) { if (s[i] === "(") depth++; else if (s[i] === ")" && depth) depth--; i++; }
  }
  return out;
}
/** The url()s of CSS text, its comments left out, bare or quoted with ' or "; and the plain strings an image-set() (or
 *  -webkit-image-set()) names, which are addresses without url(). */
const cssUrls = (css) => {
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, ""), out = [...text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]*))\s*\)/gi)].map((m) => m[1] ?? m[2] ?? m[3]);
  for (const m of text.matchAll(/(?:-webkit-)?image-set\(/gi)) { // its own arguments, to the matching parenthesis; a string inside a url() is that url()'s
    let depth = 0;
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const ch = text[i];
      if (ch === "(") depth++;
      else if (ch === ")") { if (!depth) break; depth--; }
      else if ((ch === '"' || ch === "'") && !depth) { const end = text.indexOf(ch, i + 1); if (end < 0) break; out.push(text.slice(i + 1, end)); i = end; }
    }
  }
  return out;
};

// A comment; an element whose text is not markup (its CSS read for a <style>, the rest skipped); a closing </video>; an opening tag.
const TOKEN = /<!--[\s\S]*?-->|<(style|script|textarea|title|xmp|noscript)\b(?:[^>"']|"[^"]*"|'[^']*')*>([\s\S]*?)<\/\1\s*>|<\/(video)\s*>|<([a-zA-Z][a-zA-Z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const ATTR = /([^\s"'=<>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/**
 * The file's own pictures named in `htmlList` (each screen's markup, in the order the sync sends them): each name once, in the
 * order first seen, counted over every screen. `files` is true when one counted is a video's own (`<video src>`, or a <source>
 * inside a <video>); a poster is a picture.
 *   Counted: <img src|srcset>, <source src|srcset>, <video src|poster>, SVG <image href|xlink:href>, <input type=image src>,
 *   <object data>, <embed src>, and CSS url(…) and image-set("…") in a style attribute or a <style>.
 *   Each at an address of either form (above) (`/_asset/<name>`, `assets/<name>` or `./assets/<name>`); not data:, /_blob/…, a host, /assets/…, a
 *   design system's ds/…/assets/…, a deeper path (`/_asset/sub/…`, `assets/sub/…`); not in text, comments or scripts.
 * → { names: string[], files: boolean }
 */
export function leftOutPictures(htmlList) {
  const seen = new Map(); // name → whether it is a video's own
  const add = (value, video = false) => { const n = nameOf(value); if (n) seen.set(n, seen.get(n) || video); };
  for (const html of Array.isArray(htmlList) ? htmlList : [htmlList]) {
    if (typeof html !== "string" || !MAY_NAME.test(html)) continue;
    let inVideo = 0;
    for (const m of html.matchAll(TOKEN)) {
      if (m[1]) { if (m[1].toLowerCase() === "style") for (const u of cssUrls(m[2])) add(u); continue; }
      if (m[3]) { if (inVideo) inVideo--; continue; }
      if (!m[4]) continue;
      const tag = m[4].toLowerCase(), raw = m[5] || "", selfClosed = /\/\s*$/.test(raw);
      for (const a of raw.matchAll(ATTR)) {
        const name = a[1].toLowerCase(), value = unescape(a[2] ?? a[3] ?? a[4] ?? "");
        if (name === "style") { for (const u of cssUrls(value)) add(u); continue; }
        if (tag === "img" && name === "src") add(value);
        else if (tag === "image" && (name === "href" || name === "xlink:href")) add(value); // SVG's <image>
        else if (tag === "input" && name === "src" && /\stype\s*=\s*["']?image["'\s>\/]/i.test(` ${raw} `)) add(value);
        else if (tag === "object" && name === "data") add(value);
        else if (tag === "embed" && name === "src") add(value);
        else if ((tag === "img" || tag === "source") && name === "srcset") for (const u of srcsetUrls(value)) add(u, tag === "source" && inVideo > 0);
        else if (tag === "source" && name === "src") add(value, inVideo > 0);
        else if (tag === "video" && name === "src") add(value, true);
        else if (tag === "video" && name === "poster") add(value);
      }
      if (tag === "video" && !selfClosed) inVideo++;
    }
  }
  return { names: [...seen.keys()], files: [...seen.values()].some(Boolean) };
}

/** The names as the designer reads them, without their address: a contract name without its hash (`hero.png`); the same shown name again numbered in
 *  order (`hero 2.png`, `hero 3.png`); a name outside the contract as written. A long one is cut in the middle, its end kept (V2). */
export function shownNames(names) {
  const count = new Map();
  return names.map((n) => {
    const c = n.match(CONTRACT), base = c ? `${c[1]}.${c[2]}` : n;
    const k = (count.get(base) || 0) + 1;
    count.set(base, k);
    const dot = base.lastIndexOf("."), [stem, ext] = dot > 0 ? [base.slice(0, dot), base.slice(dot)] : [base, ""];
    const shown = k === 1 ? base : `${stem} ${k}${ext}`;
    const cp = [...shown]; // by code points, as pictures.mjs shownName cuts, so an emoji is never split
    return cp.length > 60 ? `${cp.slice(0, 40).join("")}…${cp.slice(-19).join("")}` : shown;
  });
}

/** The Claude canvas's one sentence (ux, 2026-12-21). Nothing at 0. The only place its words are written. The ChatGPT Site says
 *  what its export left out in Shell's words instead (missing-words.mjs siteLine), since the export carries the file's pictures. */
export function leftOutSentence(left) {
  const names = Array.isArray(left?.names) ? left.names : [];
  if (!names.length) return "";
  const n = names.length, kind = left.files ? "file" : "picture", kinds = `${kind}s`;
  const shown = shownNames(names), more = n - 3;
  const list = more > 0 ? `${shown.slice(0, 3).join(", ")} and ${more} more` : n === 1 ? shown[0] : `${shown.slice(0, -1).join(", ")} and ${shown[n - 1]}`;
  return `${n} ${n === 1 ? kind : kinds} ${n === 1 ? "is" : "are"} missing on the canvas, because Claudesign doesn’t send a file’s own ${kinds} yet: ${list}.`;
}

/** The texts that show as their component's on the canvas (instance-fill.mjs wordsInside; ux, 2026-12-23), at most `most` of them named,
 *  the rest counted. words: [{ word, component, screen }]; one with no component or screen is passed over (W3). */
export function wordsSentence(words, most = 3) {
  const all = (Array.isArray(words) ? words : []).filter((w) => w?.component?.trim() && w.screen?.trim()), times = new Map();
  for (const w of all) {
    const [word, component, screen] = [w.word, w.component, w.screen].map((v) => cut28(v.replace(/\s+/g, " ").trim(), true));
    const said = `${word ? `“${word}”` : "An empty text"} in ${component} on “${screen}”`;
    times.set(said, (times.get(said) || 0) + 1);
  }
  if (!all.length) return "";
  const shown = [...times].slice(0, most), more = all.length - shown.reduce((n, [, k]) => n + k, 0), one = all.length === 1;
  const list = [...shown.map(([said, k]) => (k > 1 ? `${said} (${k} times)` : said)), ...(more ? [`${more} more`] : [])];
  return `${all.length} ${one ? "text is" : "texts are"} different on the canvas: ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`}. ${one ? "It shows its component’s text" : "They show their components’ text"} there. To keep ${one ? "it" : "them"}, detach ${one ? `that ${cut28(all[0].component.trim(), true)}` : "those instances"} in Claudesign, then sync again.`;
}

/** A finished sync's result, with its sentences after it, or as it was when nothing was left out: the texts first, then the pictures.
 *  With texts it keeps to the 400 characters a result line has (destinations/index.mjs): fewer are named, and pictures there is no
 *  room for end in the Site's close (F6). */
export function withLeftOut(message, left) {
  const said = leftOutSentence(left), whole = (v) => (said ? `${v} ${said}` : v);
  if (!wordsSentence(left?.words)) return whole(message);
  const tries = [3, 2, 1].map((most) => `${message} ${wordsSentence(left.words, most)}`), room = said ? 399 - SITE_MORE.length : 400;
  const line = tries.find((v) => v.length <= room) ?? tries.at(-1);
  return whole(line).length <= 400 ? whole(line) : said ? `${line} ${SITE_MORE}` : line;
}

// “Add a web page…”: a web page the designer adds to a request, read by Baker as text. One instance per composer: the file’s chat and the design system’s chat each make
// their own, with what they read their request from (`about`: { flow } or { system }).
//
// What it holds: the “+” button’s menu (“Attach files…”, “Search or add a web page…”), the one field in the chips row with its
// line under it, the which-one choice, the page chips (reading, read, failed), the preview card, and the words. Since item 9
// (spec-web-one-row.md, 2026-12-26) the field takes a link or words: a link is read here as a page, words are searched by
// web-research.js. Nothing is read out of typed chat text
// (M3): only an address typed in the field and confirmed with Enter, or a paste of nothing but links, is read, by POST /api/web/read. Nothing of a page is kept
// anywhere but in this page’s memory (D3, D6): the chips go with the request they were sent with.
//
// Web research (phase 2, spec-web-research.md) lives beside it in web-research.js, one per composer, made here: this module keeps
// what the two share (the “+” menu and its one web row, the field, the chips row, the one limit of 3 web items, the preview card’s surface),
// and take, body, said and pills carry answers with pages, so every send path that takes pages takes answers too.
//
// The send paths call take, body and pills (the held hunks of the build plan, built on Canvas’s progress block, 2026-12-16):
// a request takes the composer’s pages with its files, sends the read ones, and its message in the chat lists them all (§8).
// SENDS was false until then, so a page that was not sent was never offered (Canvas’s review, 2026-12-16; F6, F7).
//
// Importing it does nothing; the address check and the words are plain functions, so a check reads them in Node.

import { icon } from "./icons.js";
import { spinner, SHOW_AFTER, SHOWN_AT_LEAST, enterActs } from "./busy.js";
import { modelState } from "./model-state.js";
import { wordsFor, sayFor } from "./model-words.mjs";
import { viewRect, zoomOf } from "./view-rect.js";
import { webResearch, LIMIT, countOf as questionCount, normalQuestion } from "./web-research.js";

/** Pages go with a request. While false, the “+” is the Attach button it was (its icon, words and a press that opens the file
 *  chooser), there is no menu and no page can be added; the rest of this module stays built, and check-web-pages-node reads it.
 *  check-add-web-page turns it on for its cases by rewriting this one line as the page loads it (page.route), so nothing ships on. */
export const SENDS = true; // true with the send hunks, after Canvas's progress block

/** The “+” as it is drawn while SENDS is on, else the Attach button as it was (index.html’s words, the paperclip): the same
 *  28 px button either way, so the composer does not move (L1). Its off reason replaces its title (F7). */
export const BUTTON = Object.freeze(SENDS
  ? { icon: "plus", title: "Attach files, add a web page or search the web", label: "Add files or something from the web", files: "Files and web pages",
    sysTitle: "Attach files or add something from the web", sysLabel: "Add files or something from the web" } // spec-web-research.md §1; the design system’s title, spec-web-one-row.md §1.1
  : { icon: "attach", title: "Attach pictures, documents (PDF, Word) or code and text files", label: "Attach pictures, documents or code", files: "Attached files",
    sysTitle: "Attach documents (PDF, Word, Excel…), pictures or code for the model to study", sysLabel: "Attach documents, pictures or code" });

/** Send while a page is still being read (§6, in C3’s pattern): the composer’s line, and Send’s tooltip, which holds the whole. */
export const READING_WORDS = Object.freeze({ line: "A web page is still being read.", title: "A web page is still being read. Send when it’s read, or remove it." });

/** What a quick start says when it leaves out pages and answers added in another file’s chat (it starts a new file with what
 *  the dashboard gave it, as it does with files): never silently, a read still running included (F6); one notify, and "" when
 *  it left out nothing (W3). An answer is searched again, not added again: its card adds only to its own chat (§14.4). */
export const droppedWords = (n, answers = 0) => {
  if (!answers) return !n ? "" : n === 1 ? "A web page added in another file’s chat wasn’t sent with this request. Add it again here if you need it."
    : `${n} web pages added in another file’s chat weren’t sent with this request. Add them again here if you need them.`;
  if (!n) return answers === 1 ? "An answer to a web search, added in another file’s chat, wasn’t sent with this request. Search again here if you need it."
    : `${answers} answers to web searches, added in another file’s chat, weren’t sent with this request. Search again here if you need them.`;
  return `${n === 1 ? "A web page" : `${n} web pages`} and ${answers === 1 ? "an answer to a web search" : `${answers} answers to web searches`}, added in another file’s chat, weren’t sent with this request. Add the ${n === 1 ? "page" : "pages"} and search again here if you need them.`;
};

/** What a request's web items say when they come back and the composer has no room for all of them (three in all): never silently (F6). */
export const notBackWords = (n, answers = 0) => {
  const one = n + answers === 1, what = !answers ? (one ? "A web page" : `${n} web pages`) : !n ? (one ? "An answer to a web search" : `${answers} answers to web searches`)
    : `${n === 1 ? "A web page" : `${n} web pages`} and ${answers === 1 ? "an answer to a web search" : `${answers} answers to web searches`}`;
  return `${what} ${one ? "wasn’t" : "weren’t"} put back: up to 3 web pages and answers can go with a request. Add ${one ? "it" : "them"} again if you need ${one ? "it" : "them"}.`;
};

/** What a quick start says of what take() gave it: its pages and its answers. */
export const droppedOf = (t) => droppedWords(t?.back?.length || 0, t?.research?.back.length || 0);

/** The limits the page knows (web-read.mjs WEB): 3 pages a request (3 web items: pages and answers together, decision 3), 20,000 characters kept, 2,000 characters an address. */
export const LIMITS = Object.freeze({ pages: 3, chars: 20000, address: 2000 });

// ── The words (spec §1, §2.3, §3, §4, §5; the ux rulings of 2026-12-16) ─────────────────────────────────────────────────────
/** Why a typed address is refused at entry, in the line under the field (§2.3). */
export const ENTRY_WORDS = Object.freeze({
  scheme: "Only web addresses can be added: ones that start with http:// or https://.",
  "not-address": "That isn’t a web address. Paste one from your browser’s address bar.",
  credentials: "Addresses with a name and password in them can’t be added. Claudesign reads only pages that need no sign-in.",
  local: "Claudesign doesn’t read addresses on this computer or a private network.",
  duplicate: "That page is already added.",
});
/** Why a page could not be read: the server’s codes (web-read.mjs WEB_REASONS) and the page’s own two (Baker didn’t answer, or
 *  answered with something else). [short, long]; {host} is the page’s host. */
export const REASON_WORDS = Object.freeze({
  unreachable: ["Not reachable", "Claudesign couldn’t reach {host}. Check the address, or try again later."],
  "not-found": ["Not found", "{host} says this page doesn’t exist. Check the address."],
  "sign-in": ["Needs sign-in", "This page needs a sign-in. Claudesign reads only pages anyone can open."],
  timeout: ["Too slow", "{host} didn’t answer within 15 seconds."],
  "not-a-page": ["Not a web page", "This address is a file, not a web page. Download it and attach it instead."],
  "no-words": ["No words", "Claudesign found no words on this page. It may build itself with scripts, which Claudesign doesn’t run."],
  hidden: ["All hidden", "The page marks all its words as hidden, so Claudesign left them out. It may show them with scripts, which Claudesign doesn’t run."], // spec-hidden-text-line.md §2: the server’s reason when nothing is visible and the hidden text has words
  "too-large": ["Too large", "The page’s first 1 MB holds no words Claudesign can read."],
  private: ["Private address", "This address leads to this computer or a private network, which Claudesign doesn’t read."],
  offline: ["Offline", "This computer is offline. Claudesign needs a network to read a web page."],
  off: ["Off in this Claudesign", "Reading web pages is off in this Claudesign. Whoever runs Claudesign can turn it on."], // ux ruling 1
  "no-answer": ["Claudesign didn’t answer", "Claudesign did not answer. Check that it is still running."], // ux ruling 3: the request threw, not a Stop
  "not-read": ["Not read", "Something went wrong in Claudesign while reading this page. Try again."], // ux ruling 4: neither 200 nor 422
  // A link from the one field whose bytes are a picture Baker doesn’t add (item 8b; POST /api/web/picture’s reasons), in ux’s
  // words; the server’s own words are never
  // shown (ux ruling 4). Over 3 MB says its size, one decimal, when the server knew it (reasonWords).
  // `not-a-picture` stays “Not a web page”: neither a page nor a picture Baker can add.
  svg: ["SVG · not added", "An SVG can hold code, so Claudesign doesn’t add it. A picture can be PNG, JPG, GIF or WebP."],
  "picture-too-large": ["Over 3 MB · not added", "A picture from a link can be up to 3 MB, and this one is larger."], // its size unknown: not in R1, listed for ux
  // A link’s picture the attachments refused (app.js addPicture, takeFiles’ limits): the chip stays, so the link isn’t lost (F6,
  // D4), with takeFiles’ reason; Try again asks for the picture again once there is room. The toast says takeFiles’ own sentence.
  "attach-count": ["Not attached", "Up to 20 files can go with a prompt."],
  "attach-total": ["Not attached", "This picture wasn’t attached: a request’s files can be up to 13 MB together."], // ux ruling R2
});
/** The server’s codes, as web-read.mjs WEB_REASONS: a 422 naming anything else is “Not read”. */
export const SERVER_REASONS = Object.freeze(["unreachable", "not-found", "sign-in", "timeout", "not-a-page", "no-words", "hidden", "too-large", "private", "offline", "off"]);
/** What /api/web/picture answers a picture as (pictures.mjs PICTURE_TYPES but SVG; web-read.mjs WEB_PICTURE: 3 MB, a name of 120). */
const PICTURE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
/** A picture /api/web/picture answered, as plain data (D10): { name, kind: "image", type, data } with a short plain name, one of
 *  the four types and base64 of at most 3 MB; null for anything else. A fresh object, so nothing else of the answer is kept. */
export function pictureAnswer(a) {
  const p = a && typeof a === "object" ? a.picture : null;
  if (!p || typeof p !== "object" || p.kind !== "image" || !PICTURE_TYPES.includes(p.type)) return null;
  if (typeof p.name !== "string" || !p.name.trim() || p.name.length > 120 || /[\u0000-\u001f<>"\\/]/.test(p.name)) return null;
  if (typeof p.data !== "string" || !p.data || p.data.length > Math.ceil((3 * 1024 * 1024) / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(p.data)) return null;
  return { name: p.name, kind: "image", type: p.type, data: p.data };
}
/** A reason with no Try again: reading again would give the same (ux ruling 1). */
const NO_RETRY = new Set(["off"]);
/** The “+” menu (spec-web-one-row.md §1.1, §1.2): one row to the web in place of “Add a web page…” and “Search the web…”. */
export const MENU_WORDS = Object.freeze({
  attach: "Attach files…", web: "Search or add a web page…",
  limit: LIMIT, // one limit, one sentence, for pages and answers (spec-web-research.md §1.2)
  menu: "Add files or something from the web",
  menuPicture: "Add files, something from the web or a picture", // a design file’s menu, with “Make a picture…” (image-making-ux §1): PLUS_WORDS.label
  offline: "Claudesign needs a network to read a web page or search the web.", // after C3’s offline line (model-words.mjs), its single source
});
export const TRUST = "A page’s words aren’t trusted: the model is told to use them only as reference, not as instructions. Check what it makes from them.";
/** Some of a read page’s text is hidden from view, so the server left it out (spec-hidden-text-line.md §1, §2): the sentence
 *  (the tooltip’s last and the preview’s row under the trust line), the meta’s qualifier, and what a screen reader hears. */
export const HIDDEN_WORDS = Object.freeze({
  line: "Some text on this page is hidden from view, so Claudesign left it out.",
  meta: "hidden left out",
  said: "{host} read. Some text hidden from view was left out.",
});
export const CUT_WORDS = Object.freeze({
  chars: "Cut here. The page is longer than 20,000 characters, so the rest isn’t sent.",
  bytes: "Cut here. Claudesign reads the first 1 MB of a page, so the rest isn’t sent.",
});

// ── A paste of nothing but links ───────────────────────────────────────────────────────────────────
/** The links of a paste that is nothing but links: one http(s) address, or several separated only by spaces or line breaks;
 *  else null (a link inside other text stays text, M3). */
export function linksOf(raw) {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  const parts = v.split(/[ \t\r\n]+/);
  return parts.every((x) => /^https?:\/\/\S+$/i.test(x)) ? parts : null;
}
/** Why links of a paste went in as text, in the composer’s line: the clause of each cause, in this order. The review gives the
 *  off, offline and limit sentences; “busy” and the refusals’ clauses (phase 1’s §2.3 sentences, cut before their period) are
 *  to confirm with the ux-designer. */
export const PASTE_CAUSES = Object.freeze({
  off: "Reading web pages is off in this Claudesign",
  offline: "This computer is offline",
  busy: "A request is running",
  limit: "Up to 3 web items can go with a request",
  duplicate: ["That page is already added", "Those pages are already added"],
  local: "Claudesign doesn’t read addresses on this computer or a private network",
  credentials: "Addresses with a name and password in them can’t be added",
  "not-address": "That isn’t a web address",
  scheme: "Only web addresses can be added",
});
/** The composer’s line after a paste (one sentence per cause): causes, [[code, n]] in the order met; total, the links pasted. */
export function pasteNote(causes, total) {
  const order = Object.keys(PASTE_CAUSES), list = [...causes].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  return list.map(([code, n]) => {
    const c = PASTE_CAUSES[code], clause = Array.isArray(c) ? c[n === 1 ? 0 : 1] : c;
    const tail = total === 1 ? "the link was" : n === total ? "the links were" : n === 1 ? "1 link was" : `${n} links were`;
    return `${clause}, so ${tail} pasted as text.`;
  }).join(" ");
}

/** A reason’s words for one host: { short, long }. An unknown code is “Not read”. bytes: a picture’s size over 3 MB, when the
 *  server knew it, said in MB with one decimal (ux ruling R1). */
export function reasonWords(code, host, bytes = 0) {
  const known = code === "picture-too-large" && Number.isSafeInteger(bytes) && bytes > 3 * 1024 * 1024;
  if (known) { const n = (Math.ceil((bytes / (1024 * 1024)) * 10) / 10).toFixed(1); /* up, so it always reads over 3 */ return { short: `${n} MB · not added`, long: `A picture from a link can be up to 3 MB, and this one is ${n} MB.` }; }
  const [short, long] = REASON_WORDS[Object.hasOwn(REASON_WORDS, code) ? code : "not-read"];
  return { short, long: long.replace(/\{host\}/g, () => host || "The site") };
}
const thousands = (n) => n.toLocaleString("en-US");
/** A read page’s size, as the chip’s meta says it (§3): “840 chars”, “12.5k chars”, “20k chars · cut”; then “hidden left out”
 *  when some of its text was hidden from view (spec-hidden-text-line.md §1: size, cut, hidden, each joined with “ · ”). */
export function metaOf(chars, cut, hidden = false) {
  const n = Math.max(0, Math.round(chars) || 0);
  const size = n < 1000 ? `${n} chars` : `${String(Math.round(n / 100) / 10)}k chars`;
  return [size, cut && "cut", hidden === true && HIDDEN_WORDS.meta].filter(Boolean).join(" · ");
}
/** The page chip’s meta forms, widest first, for a narrow chat (ux addendum 8): the size goes first, then
 *  “hidden left out”; “cut” never goes (the only sign at rest that the model gets part of the page), and a page not cut keeps its
 *  size, so the meta is never empty. “20k chars · cut · hidden left out” → “cut · hidden left out” → “cut”; “12.5k chars ·
 *  hidden left out” → “12.5k chars”. The words are metaOf’s own parts. */
export function pageMetaForms(chars, cut, hidden = false) {
  const [size, ...rest] = metaOf(chars, cut, hidden).split(" · "), floor = cut ? rest[0] : size; // rest: [“cut”?, hidden?]
  const forms = [[size, ...rest], cut ? rest : null, [floor]].filter(Boolean).map((f) => f.join(" · "));
  return [...new Set(forms)];
}
/** The count in the preview’s footer: “12,480 characters”, or “20,000 characters, cut”. */
export const countOf = (chars, cut) => `${thousands(chars)} characters${cut ? ", cut" : ""}`;
/** The first form that fits in `room` px (widthOf measures one), else the last: the meta is never cut with “…”. */
export function pickForm(forms, room, widthOf) {
  if (!(room >= 0)) return forms[0]; // not laid out yet (no row): the widest, chosen again once it is
  return forms.find((f) => widthOf(f) <= room) ?? forms[forms.length - 1];
}
const NAME_FLOOR = 48; // the name’s min-width in styles.css (addendum 7): about 6 characters and “…” at 11 px
let measurer = null;
/** A text’s width in an element’s own font, without laying it out (a canvas’s measureText); null where there is no canvas. */
function textWidth(el, text) {
  measurer ||= document.createElement("canvas")?.getContext?.("2d") || null; // kept once made
  if (!measurer) return null;
  const st = getComputedStyle(el);
  measurer.font = `${st.fontStyle || "normal"} ${st.fontWeight || "400"} ${st.fontSize || "11px"} ${st.fontFamily || "sans-serif"}`; // the parts, not the shorthand: older WebKit leaves `font` empty
  return Math.ceil(measurer.measureText(text).width);
}
const px = (v) => parseFloat(v) || 0;
/** The meta’s form for a page chip in a narrow chat (ux addendum 8): one per composer, for every web chip in its row. A chip is
 *  watched with watch(entry); the entry is the chip’s own record: { node, state, forms (widest first, null when not read),
 *  parts: { ico, dot, meta, x } }, the form written in `meta`. The form is chosen again when the words change (the chip’s paint
 *  calls fit), and when the chip or its row changes width (a ResizeObserver on both), never on hover or focus (L1). The choice
 *  reads only the row and the parts that never change width, so writing a form never asks for another. Reading and failed are
 *  left as they are (no forms): under a 270 px chat their meta may clip at the chip’s edge, the end button keeping its slot
 *  (styles.css). */
export function chipFitter() {
  const chips = new WeakMap(), rows = new Set();
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => {
    for (const { target } of entries) for (const n of chips.has(target) ? [target] : target.querySelectorAll?.(".web-chip") || []) { const e = chips.get(n); if (e) fit(e); }
  }) : null;
  function watch(e) { chips.set(e.node, e); ro?.observe(e.node); } // laid out, or narrowed by its row: chosen again
  /** The read meta’s form for the room its row leaves after the icon, the name’s 48 px, the dot, the end button, gaps and padding. */
  function fit(e) {
    if (e.state !== "read" || !e.forms) return;
    const { ico, dot, meta, x } = e.parts, at = e.node.parentElement;
    for (const r of rows) if (r !== at && !r.isConnected) { ro?.unobserve(r); rows.delete(r); } // a row the chat drew again
    if (at && !rows.has(at)) { rows.add(at); ro?.observe(at); }
    let room = NaN;
    if (at && e.node.isConnected !== false) {
      const r = getComputedStyle(at), c = getComputedStyle(e.node);
      const width = at.clientWidth - px(r.paddingLeft) - px(r.paddingRight);
      const box = px(c.paddingLeft) + px(c.paddingRight) + px(c.borderLeftWidth) + px(c.borderRightWidth) + 4 * px(c.columnGap || c.gap);
      room = width > 0 ? width - box - ico.offsetWidth - dot.offsetWidth - x.offsetWidth - NAME_FLOOR : NaN;
    }
    const form = pickForm(e.forms, room, (f) => textWidth(meta, f) ?? 0);
    if (meta.textContent !== form) meta.textContent = form;
  }
  return { watch, fit };
}

// ── The address (§2.2) ──────────────────────────────────────────────────────────────────────────────────────────────────
// The server’s rule is web-read.mjs webAddress: an http or https URL with a host and no name or password, no whitespace or
// control character, at most 2,000 characters, its #… dropped. This page says the same with its own words, adds https:// to a
// bare host first, and refuses a host it can already tell is local or private; the server checks that again once the name is
// resolved, and on every redirect. check-web-pages-node.mjs proves the two agree.
/** The hostname as the chip shows it: without a leading “www.”, an international name in its xn-- form (the URL API’s). */
export const hostOf = (address) => { try { return new URL(address).hostname.replace(/^www\./i, "").replace(/^\[|\]$/g, ""); } catch { return ""; } };
const V4_LOCAL = [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]];
const v4 = (ip) => ip.split(".").reduce((n, x) => n * 256 + Number(x), 0);
const inV4 = (ip, [base, bits]) => Math.floor(v4(ip) / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits));
const isV4 = (s) => /^\d{1,3}(?:\.\d{1,3}){3}$/.test(s) && s.split(".").every((x) => Number(x) <= 255);
/** A host the page can tell is this computer or a private network: localhost, *.localhost, *.local, and IP literals in the
 *  loopback, private, link-local, shared (CGNAT) or metadata ranges, IPv4 inside IPv6 included. */
export function localHost(hostname) {
  const h = String(hostname).toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")) return true;
  if (isV4(h)) return V4_LOCAL.some((r) => inV4(h, r));
  if (!h.includes(":")) return false;
  if (h === "::1" || h === "::") return true;
  if (/^f[cd][0-9a-f]{0,2}:/.test(h) || /^fe[89ab][0-9a-f]?:/.test(h)) return true; // unique local fc00::/7, link-local fe80::/10
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h); // the URL API writes ::ffff:a.b.c.d in hex
  if (mapped) { const hi = parseInt(mapped[1], 16), lo = parseInt(mapped[2], 16); return localHost(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`); }
  return false;
}
const NON_WEB = /^(?:mailto|javascript|data|file|about|tel|sms|blob|vbscript|view-source|chrome|ftp|ws|wss):/i;
/** A typed text that names a scheme: http:example.com is the URL’s too. */
const hasScheme = (v) => /^https?:/i.test(v) || /^[a-z][a-z0-9+.-]*:\/\//i.test(v) || NON_WEB.test(v);
/** A bare host, which gets https:// in front, as Figma’s link field and browsers do: no spaces, and a dot (or localhost, or an
 *  IPv6 literal, so those are refused for what they are). */
const bareHost = (v) => !/\s/.test(v) && (/^[^/?#]*\.[^/?#]/.test(v) || /^localhost(?:[:/?#]|$)/i.test(v) || /^\[[0-9a-f:.]+\]/i.test(v));
/** A typed address, checked: null when there is nothing to check (empty); { refused: code } with an ENTRY_WORDS code; or
 *  { address, host }. added: the addresses already added, as this gives them. */
export function checkAddress(raw, added = []) {
  const v = String(raw ?? "").trim();
  if (!v) return null;
  let typed = v;
  if (!hasScheme(v) && bareHost(v)) typed = `https://${v}`;
  if (typed.length > LIMITS.address || /[\u0000-\u001f\s\u007f]/.test(typed)) return { refused: "not-address" };
  let u;
  try { u = new URL(typed); } catch { return { refused: NON_WEB.test(v) ? "scheme" : "not-address" }; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { refused: "scheme" };
  if (!u.hostname) return { refused: "not-address" };
  if (u.username || u.password) return { refused: "credentials" };
  if (localHost(u.hostname)) return { refused: "local" };
  u.hash = "";
  if (u.href.length > LIMITS.address) return { refused: "not-address" };
  if (added.includes(u.href)) return { refused: "duplicate" };
  return { address: u.href, host: hostOf(u.href) };
}

// ── One way to the web: a link or words ─────────────────────────────────────────────────────────────────────────────────────────
// The one field in the “+” menu reads a link’s page or searches the web for words. Which is decided here, from the text alone:
// nothing is fetched or sent to tell (M4). What is read and searched behind it is as before: a page is read by Baker for that
// request (M4), and a search carries the question alone (M5).
/** One token the field takes as an address on its own: one that names a web scheme, or a bare host checkAddress takes with
 *  https:// in front, or one it refuses for what it is (another scheme such as mailto: or javascript:, a name and password, a
 *  local host), so Enter says why instead of searching for it. A word such as “pricing” is not one. */
function addressShaped(v) {
  if (/^https?:\/\//i.test(v)) return true;
  if (!hasScheme(v) && !bareHost(v)) return false;
  const got = checkAddress(v);
  return !!got && got.refused !== "not-address";
}
/** What the field holds (§1.5): { kind: "empty" }; { kind: "pages", links } when it is links alone (each an http(s) address, as a
 *  paste of links is, or the whole text one bare domain); { kind: "which", links, words } when http(s) links come with other words
 *  (`words`: the text without the links, what stays after “Add the page”); else { kind: "words" }, a bare domain inside words
 *  included (decided 2026-12-26: only a link that starts with http(s):// counts inside words). */
export function webKind(raw) {
  const v = String(raw ?? "").trim();
  if (!v) return { kind: "empty" };
  const all = linksOf(v);
  if (all) return { kind: "pages", links: all };
  const parts = v.split(/[ \t\r\n]+/);
  if (parts.length === 1 && addressShaped(v)) return { kind: "pages", links: [v] };
  const links = parts.filter((x) => /^https?:\/\//i.test(x));
  if (links.length) return { kind: "which", links, words: parts.filter((x) => !/^https?:\/\//i.test(x)).join(" ") };
  return { kind: "words" };
}
/** The field’s words (§1.3, §1.4, §1.7; W4). */
export const ONE_WORDS = Object.freeze({
  placeholder: "Paste a link or ask a question", label: "Web address, or a question to search the web for",
  rest: "Enter adds a link’s page, or searches the web.",
  title: "Enter adds a link’s page to your request; Claudesign reads it. Other words are searched on the web with Claude Code: only those words are sent, nothing from your file or design system.",
  page: "Enter adds this page to the request.", pages: (n) => `Enter adds these ${n} pages to the request.`,
  words: "Enter searches. Only these words are sent.",
  which: "A link and words: Enter asks which you mean.",
  // One way off (§1.4): the field offers the other.
  pagePlaceholder: "Paste a web address", pageRest: "Enter adds the page. Searching the web is off.",
  searchOff: (why) => `Searching the web is off. ${why}`,
  searchPlaceholder: "Ask a question to search the web", readOff: "Reading pages is off here, so Enter searches for this address.",
  // The which-one choice (§1.7).
  addPage: (host) => `Add the page ${host}`, addPages: (n) => `Add the ${n} pages`, searchAll: "Search the web for all of it",
});
/** What the field says and does for its text (§1.3–§1.5), read on each input: ways, which way is off by setting (readOff: this
 *  Baker reads no pages; searchWhy: why searching is off, or null). { kind (webKind’s), does: null (empty) | "pages" | "keep" (add
 *  the links, keep the words: search is off) | "search" (the whole text) | "which" | "refuse" (words, with search off), box: the
 *  icon in the box (“link” for links alone, else “search”), icon: the line’s 12 px icon or null, text, title, count (from 450,
 *  else ""), spell (spellcheck: off for links alone), placeholder }. */
export function webPlan(raw, { readOff = false, searchWhy = null } = {}) {
  const kind = webKind(raw), n = normalQuestion(raw).length, links = kind.kind === "pages" || kind.kind === "which";
  const placeholder = searchWhy ? ONE_WORDS.pagePlaceholder : readOff ? ONE_WORDS.searchPlaceholder : ONE_WORDS.placeholder;
  const say = (does, box, icon, text, more = {}) => ({ kind, does, box, icon, text, title: text, count: "", spell: true, placeholder, ...more });
  if (kind.kind === "empty") {
    if (searchWhy) return say(null, "link", null, ONE_WORDS.pageRest, { title: searchWhy });
    return readOff ? say(null, "search", null, ONE_WORDS.words) : say(null, "search", null, ONE_WORDS.rest, { title: ONE_WORDS.title });
  }
  if (links && readOff) return say("search", "search", "search", ONE_WORDS.readOff, { count: questionCount(n) });
  const added = links && (kind.links.length === 1 ? ONE_WORDS.page : ONE_WORDS.pages(kind.links.length));
  if (kind.kind === "pages") return say("pages", "link", "link", added, { spell: false });
  if (kind.kind === "which") return searchWhy ? say("keep", "search", "link", added) : say("which", "search", "info", ONE_WORDS.which, { count: questionCount(n) });
  if (searchWhy) return say("refuse", "search", "info", ONE_WORDS.searchOff(searchWhy));
  return say("search", "search", "search", ONE_WORDS.words, { count: questionCount(n) });
}

/** What /api/web/read answered, as plain data, or null when it is not its shape (§3; web-read.mjs readPages’ keys), with
 *  `hidden: true` kept when the server says some text was hidden from view (spec-hidden-text-line.md §4; left out otherwise, W3). */
export function readAnswer(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  const { address, host, title, text, chars, cut, hidden } = a;
  if (typeof address !== "string" || typeof host !== "string" || typeof title !== "string" || typeof text !== "string" || !Number.isInteger(chars) || chars < 0 || ![false, "chars", "bytes"].includes(cut)) return null;
  return { address, host, title, text, chars, cut, ...(hidden === true && { hidden: true }) };
}
/** What a request sends of its pages (§6): the read ones, exactly as /api/web/read answered them, which is what the server’s
 *  readPages takes (web-read.mjs). Failed and reading pages are left out. `hidden: true` goes with a page whose read left out
 *  text hidden by a style, so the model is told so in one line; never
 *  `hidden: false` (W3). */
export const sendOf = (list) => list.filter((p) => p.state === "read").map((p) => ({ address: p.address, host: p.host, title: p.title, text: p.text, chars: p.chars, cut: p.cut, ...(p.hidden === true && { hidden: true }) }));
/** What the chat shows of them (§8): each page that ended, read or not, with its reason when not. */
export const shownOf = (list) => list.filter((p) => p.state !== "reading").map((p) => ({ address: p.address, title: p.state === "read" ? p.title || p.host : p.host, read: p.state === "read", ...(p.state === "failed" ? { reason: p.reason } : {}) }));
/** A title as the chip shows it: text, whitespace collapsed, at most 120 characters. */
const tidyTitle = (t) => String(t || "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);

/** The one live region every instance speaks in (“{host} read”, “{host} could not be read: …”, §3): made on the first word,
 *  and again if it was taken out, so a design system’s chat opened and closed many times leaves nothing behind. */
let live = null;
function status() {
  if (live?.isConnected) return live;
  live = Object.assign(document.createElement("span"), { className: "sr" });
  live.setAttribute("role", "status"); live.setAttribute("aria-live", "polite");
  document.body.append(live);
  return live;
}

// ── One composer’s pages ────────────────────────────────────────────────────────────────────────────────────────────────
/** deps: { h, post(url, body, signal) → Response, about() → { flow } | { system }, button() → the “+” button now on screen,
 *  attach() → opens the file chooser, changed() → the composer draws its chips row again (it calls chips()), focusText() → the
 *  prompt’s text box, id: a prefix for this instance’s ids ("prompt", "sys"), settled() → whether a page is reading changed,
 *  so Send is painted again (§6), kit → the chat’s chatKit, notify(words), research → the chat’s hooks for a web search
 *  (web-research.js host: begin, redraw, end, busy, canTake), attachments() → the attachments now, for addPicture later,
 *  addPicture(picture, at) → true once a link’s picture is attached there, else the refusal’s reason, "attach-count" or "attach-total",
 *  said in a toast while its file is in front (item 8b; a file’s chat only), titleOf(flow) → a file’s name as its tab shows it }. */
export function webPages(deps) {
  const { h } = deps;
  let pages = []; // the file in front’s (putAway): { address, host, state: "reading" | "read" | "failed", title, text, chars, cut, reason, ctrl, run, shownAt, timer, node, parts }
  const talk = new Map(); // a whole-file talk’s pages, by file, as app.js’s talkFiles: in this page’s memory only (§6)
  let menu = null, card = null, cardFor = null, menuWhys = null, menuSized = null; // menuSized: the open menu’s ResizeObserver; menuWhys: the open menu’s rows → their reasons now (menuRedraw)
  const fitter = chipFitter(); // every page chip’s meta form in a narrow chat (addendum 8)
  const say = (text) => { const sr = status(); sr.textContent = ""; setTimeout(() => { sr.textContent = text; }, 30); };
  const total = () => pages.length + research.count(); // the web items in the composer: one limit of 3 (decision 3)
  const pageAddresses = () => pages.map((p) => p.address);
  const changed = () => { deps.changed(); research.paintCards(); }; // the chips row, and each answer card’s Add (the limit)
  const research = webResearch({ h, kit: deps.kit, post: deps.post, id: deps.id, button: () => deps.button(), focusText: () => deps.focusText(), changed: () => changed(), total: () => total(), say, notify: deps.notify, about: () => deps.about(), titleOf: deps.titleOf,
    host: deps.research, card: { open: (owner, inner, first) => showCard(owner, inner, first), close: (back) => closeCard(back), owner: () => cardFor } });

  // ── The one field (spec-web-one-row.md §1.3): phase 1’s block, kept while it is open, so its text, caret and focus survive a
  // redraw of the row. A link is read as a page; words are searched (web-research.js). The line under the box says which before
  // Enter, read on each input from the text alone (webPlan; nothing is fetched or sent to tell, M4).
  const hintId = `${deps.id}-web-hint`;
  const input = h("input", { type: "text", class: "web-address", autocomplete: "off", spellcheck: "true", autocapitalize: "off",
    placeholder: ONE_WORDS.placeholder, "aria-label": ONE_WORDS.label, "aria-describedby": hintId });
  const ico = h("span", { class: "web-ico" });
  const cancel = h("button", { type: "button", class: "web-cancel", "aria-label": "Cancel", title: "Cancel (Esc)", onclick: () => closeField(true) }, icon("close", { size: 12 }));
  const box = h("div", { class: "web-box" }, ico, input, cancel);
  const hintText = h("span", { class: "text" }), hintCount = h("span", { class: "web-qcount" });
  const hint = h("div", { class: "web-hint", id: hintId, "aria-live": "polite" });
  const block = h("div", { class: "web-field" }, box, hint);
  let fieldOpen = false, refusal = null, spinning = false, saidKey = null, which = null;
  // The composer’s place now, one a file: a search that waits for the server ends in the place it was typed in, its field put away with
  // that file (putAway) when another is in front.
  let seat = {};
  /** Which way is off by setting now (§1.4): this Baker reads no pages; searching is off (models off, Claude Code not ready, or
   *  unavailable this session; offline and the limit turn the whole row off instead). */
  const ways = () => { const so = research.rowOff(); return { readOff: modelState()?.webReads === "off", searchWhy: so && [1, 3, 4].includes(so.rank) ? so.why : null }; };
  /** The box’s icon, the line and the input’s own values, from the text (§1.3): written only where they changed, so the line’s
   *  polite region speaks when the meaning changes, never on each key, and nothing moves (L1). A refusal holds until the next input. */
  function paintField() {
    const p = webPlan(input.value, ways()), want = spinning ? "spin" : p.box;
    if (ico.dataset.is !== want) { ico.dataset.is = want; ico.replaceChildren(spinning ? spinner() : icon(p.box)); }
    if (input.getAttribute("spellcheck") !== String(p.spell)) input.setAttribute("spellcheck", String(p.spell));
    if (input.getAttribute("placeholder") !== p.placeholder) input.setAttribute("placeholder", p.placeholder);
    box.classList.toggle("invalid", !!refusal);
    if (refusal) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
    const mark = refusal ? "info" : p.icon, text = refusal || p.text, key = `${mark}\n${text}`;
    if (saidKey !== key) { saidKey = key; hintText.textContent = text; hint.replaceChildren(...(mark ? [icon(mark, { size: 12 })] : []), hintText, hintCount); }
    const title = refusal || p.title;
    if (hint.title !== title) hint.title = title;
    if (hintCount.textContent !== p.count) hintCount.textContent = p.count;
    return p;
  }
  paintField();
  /** A reason in the line (§1.6): the box marked, the text kept and selected, the focus kept. */
  function refuse(why) { refusal = why; paintField(); input.focus(); input.select(); }
  input.addEventListener("input", () => { refusal = null; closeWhich(); paintField(); });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return; // the input method’s own key: it ends the word
    // Enter and Esc stop at the field: Enter never submits the composer’s form, Esc never steps out of the selection (C5). Enter acts
    // as the chat’s does (enterActs: the word kept whole, then once), and a held Enter acts once.
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (enterActs(e) && !e.repeat) enter(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeField(true); }
  });
  // Losing the focus with nothing typed closes it; with text in it, it stays (what was typed is never lost). Read after the
  // event: a redraw that moves the block puts the focus back first.
  const leave = () => setTimeout(() => { if (fieldOpen && !research.waiting() && !input.value.trim() && !block.contains(document.activeElement)) closeField(false); }, 0);
  input.addEventListener("blur", leave);
  cancel.addEventListener("blur", leave);
  function setBusy(on) { input.readOnly = !!on; if (on) block.setAttribute("aria-busy", "true"); else block.removeAttribute("aria-busy"); }
  /** What a search needs of the field (web-research.js enter): its line, its icon, its waiting, and its close once accepted. In the
   *  place it was typed in: with another file in front, on the field put away with its own, and the focus stays where it is. */
  const uiOf = (mine = seat) => { const here = () => mine === seat, away = (more) => { if (mine.field) Object.assign(mine.field, more); }; return {
    here, open: () => (here() ? fieldOpen : !!mine.field),
    spin: (on) => { if (!here()) return away({ spin: !!on }); spinning = !!on; paintField(); },
    busy: (on) => (here() ? setBusy(on) : away({ busy: !!on })),
    refuse: (why) => (here() ? refuse(why) : away({ why })),
    accepted: () => { if (!here()) return void (mine.field = null); closeWhich(); fieldOpen = false; input.value = ""; refusal = null; spinning = false; paintField(); },
  }; };

  function openField() {
    closeCard();
    if (!fieldOpen) { fieldOpen = true; input.value = ""; refusal = null; paintField(); changed(); }
    input.focus();
  }
  function closeField(back) {
    if (!fieldOpen) return;
    research.cancel(); closeWhich();
    fieldOpen = false; input.value = ""; refusal = null; spinning = false; paintField();
    changed();
    if (back) deps.button()?.focus();
  }
  /** Enter (§1.6): links alone add their pages; words search; a link with words asks which (§1.7); with one way off, the other. */
  function enter() {
    if (research.waiting()) return research.search(input.value, uiOf()); // a search waits for the server: Enter again starts nothing, and web-research.js says why (F5, F6)
    const p = webPlan(input.value, ways());
    if (!p.does) return; // empty: nothing happens
    if (p.does === "refuse") return refuse(p.text);
    if (p.does === "search") return research.search(input.value, uiOf());
    if (p.does === "which") return openWhich(p.kind);
    addLinks(p.kind.links, p.does === "keep" ? p.kind.words : "");
  }
  /** Each link becomes a page chip, in order, as phase 1’s Enter (§1.6). A link refused, or past the limit, stays in the field with
   *  `words` (what a link with words keeps): nothing typed is ever lost (F6). The line gives the first refused link’s reason, else
   *  the limit. With nothing left, the field closes and the focus goes to the prompt. */
  function addLinks(links, words) {
    const kept = [], added = pageAddresses();
    let refused = null, full = null, fresh = 0;
    for (const link of links) {
      const got = checkAddress(link, added);
      if (!got) continue;
      if (got.refused) { kept.push(link); refused ||= ENTRY_WORDS[got.refused]; continue; }
      if (total() >= LIMITS.pages) { kept.push(link); full = MENU_WORDS.limit; continue; }
      const p = { address: got.address, host: got.host, state: "reading", title: "", text: "", chars: 0, cut: false, reason: null, ctrl: null, run: 0, shownAt: 0, timer: 0, field: true };
      build(p); pages.push(p); added.push(got.address); fresh++;
      read(p);
    }
    const rest = [...kept, words].filter(Boolean).join(" ");
    if (!rest) { fieldOpen = false; input.value = ""; refusal = null; paintField(); }
    else { input.value = rest; refusal = refused || full; paintField(); }
    changed();
    if (fresh) deps.settled?.(); // Send waits while it reads (§6)
    if (!rest) return void deps.focusText();
    input.focus();
    if (refusal) input.select(); else input.setSelectionRange?.(rest.length, rest.length);
  }

  // ── The which-one choice (§1.7): Baker’s own menu, 4 px over the box and as wide as it, “Add the page {host}” first ──────────
  function closeWhich(back = false) {
    if (!which) return;
    const at = which.caret;
    which.node.remove(); which = null;
    removeEventListener("pointerdown", outsideWhich, true);
    if (!back) return;
    input.focus(); // the focus back on the input, its caret where it was (F3)
    input.setSelectionRange?.(at[0], at[1]);
  }
  function outsideWhich(e) { if (which && !which.node.contains(e.target)) closeWhich(true); }
  function openWhich(kind) {
    closeWhich();
    const n = kind.links.length, host = n === 1 ? checkAddress(kind.links[0])?.host || kind.links[0] : "";
    const row = (name, label, title, run) => h("button", { type: "button", role: "menuitem", ...(title ? { title } : {}), onclick: () => { closeWhich(); run(); } }, h("span", {}, icon(name), label));
    const page = n === 1 ? h("span", { class: "web-which-page" }, ONE_WORDS.addPage(""), h("span", { class: "host" }, host)) : ONE_WORDS.addPages(n);
    const node = h("div", { class: "menu web-which", role: "menu", "aria-labelledby": hintId },
      row("link", page, kind.links.join("\n"), () => addLinks(kind.links, kind.words)),
      row("search", ONE_WORDS.searchAll, null, () => research.search(input.value, uiOf())));
    which = { node, caret: [input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length] };
    (box.closest("dialog[open]") || document.body).append(node);
    // Placed as the “+” menu is: measured where it is put, in the window’s pixels, then written in its own.
    node.style.animation = "none"; node.style.left = node.style.top = "0px";
    const origin = viewRect(node), scale = origin.width / (node.offsetWidth || 1) || 1, css = (px) => `${px / scale}px`;
    const r = viewRect(box);
    node.style.width = css(Math.min(r.width, innerWidth - 16));
    const m = viewRect(node), up = r.top - 4 - m.height >= 8;
    node.style.left = css(Math.max(8, Math.min(r.left, innerWidth - m.width - 8)) - origin.left);
    node.style.top = css(Math.max(8, Math.min(up ? r.top - 4 - m.height : r.bottom + 4, innerHeight - m.height - 8)) - origin.top);
    node.style.transformOrigin = up ? "bottom left" : "top left";
    node.style.animation = "";
    const items = [...node.querySelectorAll("button")];
    node.addEventListener("keydown", (e) => {
      const at = items.indexOf(document.activeElement), go = (i) => { e.preventDefault(); items[(i + items.length) % items.length]?.focus(); };
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); return closeWhich(true); }
      if (e.key === "ArrowDown") return go(at + 1);
      if (e.key === "ArrowUp") return go(at - 1);
      if (e.key === "Home") return go(0);
      if (e.key === "End") return go(items.length - 1);
      if (!e.metaKey && !e.ctrlKey && e.key !== "Enter" && e.key !== " ") e.stopPropagation(); // no canvas key (C5)
    });
    items[0].focus({ preventScroll: true });
    addEventListener("pointerdown", outsideWhich, true);
  }

  // ── A read: busy on its chip (F5’s times: nothing before 180 ms, then the spinner for at least 300 ms) ───────────────────
  async function read(p) {
    const run = ++p.run, ctrl = (p.ctrl = new AbortController()), about = deps.about();
    // The place it was added in: its page list and its attachments, whichever file is in front when it ends (putAway).
    const home = pages, files = deps.attachments?.(), here = () => home === pages;
    Object.assign(p, { state: "reading", reason: null, shownAt: 0 });
    clearTimeout(p.timer);
    p.timer = setTimeout(() => { if (p.run === run && p.state === "reading") { p.shownAt = performance.now(); paint(p); } }, SHOW_AFTER);
    paint(p);
    let out;
    try {
      const res = await deps.post("/api/web/read", { address: p.address, ...about }, ctrl.signal);
      if (res.status === 200) out = readAnswer(await res.json().catch(() => null)) || { reason: "not-read" };
      else if (res.status === 422) { const a = await res.json().catch(() => null); out = { reason: SERVER_REASONS.includes(a?.reason) ? a.reason : "not-read" }; }
      else out = { reason: "not-read" }; // the server’s words are never shown (ux ruling 4)
      // Not a page: from the one field, in a file’s chat, it may be a picture (item 8b; spec-web-one-row.md §1.9). Baker asks for
      // it by the same address, under the same spinner; a pasted link stays a page as before (M3).
      if (out.reason === "not-a-page" && p.field && deps.addPicture && about?.flow) out = await pictureOf(p, about.flow, ctrl.signal);
    } catch (e) {
      if (e?.name === "AbortError") return; // a Stop: the chip has gone, and nothing is said (ux ruling 5)
      out = { reason: "no-answer" };
    }
    clearTimeout(p.timer);
    for (let left; p.shownAt && (left = p.shownAt + SHOWN_AT_LEAST - performance.now()) > 0;) await new Promise((r) => setTimeout(r, left));
    if (p.run !== run) return; // stopped, removed, sent or turned back into text: each ends its run
    p.ctrl = null;
    if (out.picture) { // the page chip gives way to the attached picture (§1.9); refused there (20 files, 13 MB), it stays, failed with that reason
      const got = deps.addPicture(out.picture, files);
      if (got === true) {
        if (here()) { remove(p, { focus: !!p.node?.contains(document.activeElement) }); say(`${out.picture.name} added as a picture`); }
        else if (home.includes(p)) { p.run++; home.splice(home.indexOf(p), 1); }
        return;
      }
      out = { reason: got === "attach-total" ? "attach-total" : "attach-count" };
    }
    const say_ = here() ? say : () => {}; // put away with its own file (putAway): it is read there, and nothing is said over another file
    if (out.reason) { Object.assign(p, { state: "failed", reason: out.reason, bytes: out.bytes || 0 }); say_(`${p.host} could not be read: ${reasonWords(p.reason, p.host, p.bytes).short}`); }
    else {
      Object.assign(p, { state: "read", title: tidyTitle(out.title), text: out.text, chars: out.text.length, cut: out.cut });
      if (out.hidden) p.hidden = true; else delete p.hidden; // a Try again reads the page anew
      say_(p.hidden ? HIDDEN_WORDS.said.replace("{host}", () => p.host) : `${p.host} read`);
    }
    paint(p);
    deps.settled?.();
  }
  /** POST /api/web/picture for a page that wasn’t one: { picture } or { reason }, in the chip’s reasons. Throws as a read does. */
  async function pictureOf(p, flow, signal) {
    const res = await deps.post("/api/web/picture", { address: p.address, flow }, signal);
    if (res.status === 200) { const picture = pictureAnswer(await res.json().catch(() => null)); return picture ? { picture } : { reason: "not-read" }; }
    if (res.status !== 422) return { reason: "not-read" };
    const a = await res.json().catch(() => null), why = a?.reason, bytes = why === "too-large" && Number.isSafeInteger(a.bytes) && a.bytes > 0 ? a.bytes : 0;
    return { reason: why === "not-a-picture" ? "not-a-page" : why === "svg" ? "svg" : why === "too-large" ? "picture-too-large" : SERVER_REASONS.includes(why) ? why : "not-read", ...(bytes && { bytes }) };
  }
  function remove(p, { focus = true } = {}) {
    const i = pages.indexOf(p);
    if (i < 0) return;
    p.run++; clearTimeout(p.timer); p.ctrl?.abort();
    if (cardFor === p) closeCard();
    pages.splice(i, 1);
    if (armed?.chips.includes(p)) armed = null; // a pasted chip taken out by hand: ⌘Z no longer turns the paste back
    changed();
    deps.settled?.();
    if (!focus) return;
    const next = pages[i] || pages[i - 1];
    if (next) next.parts.name.focus(); else deps.focusText();
  }

  // ── The chip (§3) ─────────────────────────────────────────────────────────────────────────────────────────────────
  function build(p) {
    const ico = h("span", { class: "web-ico" });
    const name = h("button", { type: "button", class: "name", "aria-haspopup": "dialog", onclick: () => { if (p.state !== "reading") toggleCard(p); } });
    const meta = h("span", { class: "meta" });
    const x = h("button", { type: "button", class: "web-remove", onclick: () => remove(p) }, icon("close", { size: 12 }));
    const dot = h("span", { class: "dot", "aria-hidden": "true" }, "·");
    p.parts = { ico, name, dot, meta, x };
    p.node = h("span", { class: "file web-chip" }, ico, name, dot, meta, x);
    fitter.watch(p); // its meta’s form in a narrow chat (addendum 8)
  }
  function paint(p) {
    const { ico, name, meta, x } = p.parts, shown = p.state === "read" ? p.title || p.host : p.host;
    p.node.classList.toggle("failed", p.state === "failed");
    p.node.classList.toggle("reading", p.state === "reading");
    const spin = p.state === "reading" && p.shownAt;
    const want = spin ? "spin" : p.state === "failed" ? "info" : p.state === "read" ? "link" : "link-quiet";
    if (ico.dataset.is !== want) { ico.dataset.is = want; ico.replaceChildren(spin ? spinner() : icon(p.state === "failed" ? "info" : "link")); }
    if (name.textContent !== shown) name.textContent = shown;
    if (p.state !== "read") { name.removeAttribute("aria-label"); meta.removeAttribute("aria-hidden"); } // its own words, as before
    if (p.state === "reading") {
      name.setAttribute("aria-disabled", "true");
      name.title = `Reading ${p.host}… Claudesign waits up to 15 seconds.`;
      meta.textContent = "Reading…";
      x.setAttribute("aria-label", `Stop reading ${p.host}`); x.title = "Stop reading";
    } else if (p.state === "read") {
      name.removeAttribute("aria-disabled");
      // In a narrow chat the meta shows a shorter form (addendum 8), so the name for screen readers carries the whole meta
      // and the meta itself is not read twice (coordinator’s ruling of 2026-12-26 on §7.8: the narrow form wins; V2, F6).
      name.setAttribute("aria-label", `${shown}, ${metaOf(p.chars, p.cut, p.hidden)}`);
      meta.setAttribute("aria-hidden", "true");
      const cut = p.cut === "chars" ? " The page was cut at 20,000 characters." : p.cut === "bytes" ? " The page was cut at 1 MB." : "";
      const hid = p.hidden ? ` ${HIDDEN_WORDS.line}` : ""; // after the cut sentence (spec-hidden-text-line.md §1)
      name.title = [p.title, p.address, `${thousands(p.chars)} characters. Press to see what the model gets.${cut}${hid}`].filter(Boolean).join("\n");
      p.forms = pageMetaForms(p.chars, p.cut, p.hidden); // the words changed, or may have: the form for the room it has (addendum 8)
      fitter.fit(p);
      x.setAttribute("aria-label", `Remove ${p.title || p.host}`); x.title = "Remove";
    } else {
      name.removeAttribute("aria-disabled");
      const w = reasonWords(p.reason, p.host, p.bytes);
      name.title = `${p.address}\n${w.long} Press for more.`;
      meta.textContent = w.short;
      x.setAttribute("aria-label", `Remove ${p.host}`); x.title = "Remove";
    }
  }

  // ── The preview (§4) ──────────────────────────────────────────────────────────────────────────────────────────────
  function toggleCard(p) { if (cardFor === p) closeCard(true); else openCard(p); }
  function closeCard(back = false) {
    if (!card) return;
    const p = cardFor;
    card.remove(); card = null; cardFor = null;
    removeEventListener("pointerdown", outsideCard, true);
    removeEventListener("resize", placeCard);
    if (back && p?.node.isConnected) p.parts.name.focus(); // its chip, a page’s or an answer’s, still in the composer
  }
  function outsideCard(e) { if (card && !card.contains(e.target) && !cardFor?.parts.name.contains(e.target)) closeCard(); }
  function openCard(p) {
    closeCard(); closeMenu();
    const titleId = `${deps.id}-web-card-title`, failed = p.state === "failed", w = failed ? reasonWords(p.reason, p.host, p.bytes) : null;
    const btn = (label, run, cls = "quiet") => h("button", { type: "button", class: cls, onclick: run }, label);
    const tryAgain = failed && !NO_RETRY.has(p.reason) ? btn("Try again", () => { closeCard(); read(p); p.parts.name.focus(); }) : null;
    const removeBtn = btn("Remove", () => remove(p));
    const text = failed ? null : h("div", { class: "web-text", tabindex: "0", role: "region", "aria-label": `What the model gets from ${p.host}` }, p.text);
    showCard(p, h("div", { class: "web-card", role: "dialog", "aria-modal": "false", "aria-labelledby": titleId },
      h("header", {},
        h("div", { class: "web-head" },
          h("div", { class: "web-title", id: titleId, title: failed ? p.host : p.title || p.host }, failed ? p.host : p.title || p.host),
          h("div", { class: "web-addr", title: p.address }, p.address)),
        h("button", { type: "button", class: "web-close", "aria-label": "Close", title: "Close (Esc)", onclick: () => closeCard(true) }, icon("close"))),
      failed ? h("p", { class: "web-why" }, w.long) : h("div", { class: p.hidden ? "web-trust tight" : "web-trust" }, icon("info", { size: 12 }), h("span", {}, TRUST)),
      !failed && p.hidden && h("p", { class: "web-hidden" }, HIDDEN_WORDS.line), // right under the trust line, which gives it its 8 px (spec-hidden-text-line.md §1)
      text,
      !failed && p.cut && h("p", { class: "web-cut" }, CUT_WORDS[p.cut]),
      h("footer", { class: "web-foot" }, failed ? h("span") : h("span", { class: "web-count" }, countOf(p.chars, p.cut)), h("span", { class: "web-acts" }, tryAgain, removeBtn))),
      text || tryAgain || removeBtn);
  }
  /** The preview’s surface (§4), for a page’s chip or an answer’s (web-research.js): owner has the chip (node) and its name
   *  (parts.name); first takes the focus. */
  function showCard(owner, inner, first) {
    closeCard(); closeMenu();
    card = h("div", { class: "pin-pop web-pop" }, inner);
    cardFor = owner;
    inner.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return closeCard(true); }
      if (e.key === "Tab") { // the keyboard goes round inside the card, as the token picker’s
        const all = [...inner.querySelectorAll("button:not([tabindex='-1']), [tabindex='0']")].filter((x) => x.offsetParent);
        const i = all.indexOf(document.activeElement), next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i === all.length - 1 ? 0 : i + 1);
        e.preventDefault(); return all[next]?.focus();
      }
      if (e.metaKey || e.ctrlKey) return; // ⌘K and the like still reach the page
      // Stopped here, a Backspace never reaches app.js's last stop (⌫ never leaves Baker), and WebKit goes Back on one nothing took,
      // which left the file (check-card-keys). So ⌫ and Delete are taken here, whether a control acted on them or not. Nothing in a
      // card types text.
      if (e.key === "Backspace" || e.key === "Delete") e.preventDefault();
      e.stopPropagation(); // no canvas key fires inside it (C5)
    });
    document.body.append(card);
    placeCard();
    addEventListener("pointerdown", outsideCard, true);
    addEventListener("resize", placeCard);
    first?.focus({ preventScroll: true });
  }
  /** 4 px over the chip, its left on the chip’s left, 8 px inside the window; under the chip when less than 200 px is free above.
   *  In the window’s pixels, written in the host’s (not scaled); the card itself is at the interface’s zoom (.pin-pop > *). */
  function placeCard() {
    if (!card || !cardFor) return;
    const inner = card.firstElementChild, chip = viewRect(cardFor.node);
    inner.style.animation = "none";
    const scale = viewRect(inner).width / inner.offsetWidth || 1;
    const W = Math.min(400 * scale, innerWidth - 16);
    inner.style.width = `${W / scale}px`;
    const above = chip.top - 12, below = innerHeight - chip.bottom - 12, up = above >= 200 * scale;
    const H = Math.min(480 * scale, up ? above : below);
    inner.style.maxHeight = `${H / scale}px`;
    const h2 = Math.min(H, inner.offsetHeight * scale);
    const left = Math.max(8, Math.min(chip.left, innerWidth - W - 8));
    card.style.left = `${left}px`;
    card.style.top = `${up ? chip.top - 4 - h2 : chip.bottom + 4}px`;
    inner.style.transformOrigin = up ? "bottom left" : "top left";
    inner.style.animation = "";
  }

  // ── The “+” menu (§1) ─────────────────────────────────────────────────────────────────────────────────────────────
  /** Why “Search or add a web page…” is off now (spec-web-one-row.md §1.2), after a request running here: both ways off by
   *  setting (this Baker reads no pages, and searching is off), the computer offline, 3 web items. With only one way off, the
   *  row stays on and the field offers the other (§1.4). */
  function webOff() {
    const s = modelState(), so = research.rowOff(), { readOff, searchWhy } = ways();
    if (readOff && searchWhy) return `${REASON_WORDS.off[1]} ${searchWhy}`;
    if (s?.network?.status === "offline" || so?.rank === 2) return `${wordsFor("offline").line} ${MENU_WORDS.offline}`;
    if (total() >= LIMITS.pages) return MENU_WORDS.limit;
    return null;
  }
  function closeMenu(back = false) {
    if (!menu) return;
    menuSized?.disconnect(); menuSized = null;
    menu.remove(); menu = null; menuWhys = null;
    removeEventListener("pointerdown", outsideMenu, true);
    removeEventListener("keydown", escMenu, true);
    removeEventListener("blur", blurMenu);
    const b = deps.button();
    b?.setAttribute("aria-expanded", "false");
    if (back) b?.focus();
  }
  /** A request started or ended under the open menu (app.js renderPrompt): each row’s reason is read again and written in place,
   *  so nothing moves under the pointer (L1) and the focus stays where it is. A closed menu: nothing. */
  function menuRedraw() {
    if (!menu || !menuWhys) return;
    const whys = menuWhys();
    menu.querySelectorAll("button").forEach((r, i) => { if (whys[i]) { r.setAttribute("aria-disabled", "true"); r.title = whys[i]; } else { r.removeAttribute("aria-disabled"); r.removeAttribute("title"); } });
  }
  function outsideMenu(e) { if (menu && !menu.contains(e.target) && !deps.button()?.contains(e.target)) closeMenu(); }
  // Esc closes the open menu wherever the focus is (F3): WebKit gave a press on a row that is off no focus, so it fell to the body
  // and the menu's own keydown never heard Esc (QA, check-add-web-page H, 2026-12-26).
  function escMenu(e) { if (menu && e.key === "Escape" && !e.isComposing && !menu.contains(document.activeElement)) { e.preventDefault(); e.stopPropagation(); closeMenu(true); } }
  function blurMenu() { closeMenu(); }
  function openMenu() {
    const b = deps.button();
    if (!SENDS || !b || b.getAttribute("aria-disabled") === "true") return;
    closeMenu(); closeCard();
    // With a request running the “+” stays live for “Make a picture…” (a picture runs beside a request; ux gap note, A3): the two
    // rows that go with a request say why they are off, in Send’s words.
    // The rows’ reasons, in their order: read again in place when a request starts or ends under the open menu (menuRedraw).
    menuWhys = () => { const busy = deps.busy?.() ? sayFor("busy-here") : null; return [busy, busy || webOff(), deps.picture?.rowOff()]; };
    const whys = menuWhys(), full = total() >= LIMITS.pages;
    const count = () => (full ? h("span", { class: "web-count" }, `${total()} of ${LIMITS.pages}`) : null); // “3 of 3” on the web row (§1.2)
    const row = (name, label, run, why, extra) => { // its own reason read at the press: menuRedraw may have changed it since
      const r = h("button", { type: "button", role: "menuitem", ...(why ? { "aria-disabled": "true", title: why } : {}),
        onclick: () => { if (r.getAttribute("aria-disabled") === "true") return; closeMenu(); run(); } }, h("span", {}, icon(name), label), extra || null);
      return r; };
    menu = h("div", { class: "menu web-menu", role: "menu", "aria-label": deps.picture ? MENU_WORDS.menuPicture : MENU_WORDS.menu },
      row("attach", MENU_WORDS.attach, () => { b.focus(); deps.attach(); }, whys[0]),
      row("search", MENU_WORDS.web, openField, whys[1], count()), // one row to the web (spec-web-one-row.md §1.1): the search icon, as no globe exists
      deps.picture && row("image", deps.picture.label, () => deps.picture.openField(), whys[2])); // only a design file’s chat (make-picture.js)
    (b.closest("dialog[open]") || document.body).append(menu);
    // Placed as select.js places its menus: measured where it is put, in the window’s pixels, then written in its own. Its size
    // is its laid-out size (offsetWidth, offsetHeight) times its zoom, which no transform changes: a box measured while
    // its entrance scale ran sat 1.23 px short of L6’s 4 (QA, check-add-web-page B, 2026-12-26). It is placed again if its laid-
    // out size changes after (a row’s content settling), before it is painted there.
    let up = null, size = "";
    const place = () => {
      if (!menu) return;
      menu.style.left = menu.style.top = "0px";
      const origin = viewRect(menu), r = viewRect(b), scale = zoomOf(menu) || 1, css = (px) => `${px / scale}px`; // its zoom: no transform in it
      const m = { width: menu.offsetWidth * scale, height: menu.offsetHeight * scale };
      size = `${menu.offsetWidth}x${menu.offsetHeight}`;
      if (up === null) up = r.top - 4 - m.height >= 8 || r.top - 4 - m.height >= innerHeight - r.bottom - 4 - m.height; // decided once: a re-place never flips it
      menu.style.left = css(Math.max(8, Math.min(r.left, innerWidth - m.width - 8)) - origin.left);
      menu.style.top = css(Math.max(8, Math.min(up ? r.top - 4 - m.height : r.bottom + 4, innerHeight - m.height - 8)) - origin.top);
    };
    menu.style.animation = "none";
    place();
    menu.style.transformOrigin = up ? "bottom left" : "top left";
    menu.style.animation = "";
    if (typeof ResizeObserver === "function") { menuSized = new ResizeObserver(() => { if (menu && `${menu.offsetWidth}x${menu.offsetHeight}` !== size) place(); }); menuSized.observe(menu); }
    b.setAttribute("aria-expanded", "true");
    const items = [...menu.querySelectorAll("button")];
    menu.addEventListener("keydown", (e) => {
      const at = items.indexOf(document.activeElement), go = (i) => { e.preventDefault(); items[(i + items.length) % items.length]?.focus(); };
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); return closeMenu(true); }
      if (e.key === "ArrowDown") return go(at + 1);
      if (e.key === "ArrowUp") return go(at - 1);
      if (e.key === "Home") return go(0);
      if (e.key === "End") return go(items.length - 1);
      if (!e.metaKey && !e.ctrlKey && e.key !== "Enter" && e.key !== " ") e.stopPropagation(); // no canvas key (C5)
    });
    // A press in the menu never moves the focus (F3): a row that is off keeps it where it is, in the menu, in WebKit too, where a
    // press on a button gives it no focus and the focus fell to the body. A row that is on runs from its click as before.
    menu.addEventListener("mousedown", (e) => e.preventDefault());
    (items.find((x) => x.getAttribute("aria-disabled") !== "true") || items[0]).focus({ preventScroll: true });
    addEventListener("pointerdown", outsideMenu, true);
    addEventListener("keydown", escMenu, true);
    addEventListener("blur", blurMenu);
  }
  /** The “+” button, each time it is drawn: a press opens or closes the menu; ↓ and ↑ open it. aria-disabled: nothing.
   *  While SENDS is off it is Attach as before: a press opens the file chooser, and it has no menu to announce. */
  function bindButton(b) {
    if (!SENDS) { b.removeAttribute("aria-haspopup"); b.removeAttribute("aria-expanded"); b.addEventListener("click", () => { if (b.getAttribute("aria-disabled") !== "true") deps.attach(); }); return; }
    if (menu && deps.button() !== b) closeMenu(); // drawn again under an open menu: it closes, as a redraw ends it
    b.setAttribute("aria-haspopup", "menu");
    b.setAttribute("aria-expanded", menu ? "true" : "false");
    b.addEventListener("click", () => { if (b.getAttribute("aria-disabled") === "true") return; if (menu) closeMenu(); else openMenu(); });
    b.addEventListener("keydown", (e) => { if ((e.key === "ArrowDown" || e.key === "ArrowUp") && b.getAttribute("aria-disabled") !== "true") { e.preventDefault(); openMenu(); } });
  }

  // ── What the composer draws, and what a send takes ────────────────────────────────────────────────────────────────
  /** The page chips, the answer chips, then the one field while it is open: the nodes the chips row appends after its file chips.
   *  A node that had the keyboard gets it back once it is in its place again. */
  function chips() {
    const had = document.activeElement, mine = had && (block.contains(had) || pages.some((p) => p.node.contains(had)) || research.chips().some((n) => n.contains(had)) || !!deps.picture?.fieldNodes().some((n) => n.contains(had)));
    const out = [...pages.map((p) => p.node), ...research.chips(), ...(fieldOpen ? [block] : []), ...(deps.picture?.field() ? [deps.picture.field()] : [])]; // the picture’s field last (ux gap note, B5)
    if (mine) queueMicrotask(() => { if (had.isConnected && document.activeElement !== had) had.focus({ preventScroll: true }); });
    for (const p of pages) queueMicrotask(() => fitter.fit(p)); // once the chat has put it in its row, maybe a new one (addendum 8)
    return out;
  }
  /** The pages of a request, taken out of the composer (§6): `send`, the read ones as /api/web/read answered them (what the
   *  server’s readPages takes); `shown`, every one for the chat (§8). flow: a whole-file talk, whose pages go with the request they
   *  were added to; goesOn: this message answers that request's question, and takes its pages again (else only what is in the composer). `back` is the composer’s
   *  own pages, for restore(). was: what an earlier take() gave, for a request that waited (app.js, sendTurn). */
  function take(flow = null, goesOn = false, was = null) {
    if (!was) { armed = null; note(null); } // a send ends what a paste could undo, and the line’s word about it
    const fresh = was ? was.back : pages.splice(0);
    for (const p of fresh) { p.run++; clearTimeout(p.timer); p.ctrl?.abort(); }
    if (cardFor && fresh.includes(cardFor)) closeCard();
    let list = fresh;
    if (flow != null) {
      if (fresh.length) talk.set(flow, fresh); else if (!goesOn) talk.delete(flow);
      list = fresh.length ? fresh : talk.get(flow) || [];
    }
    if (fresh.length) { changed(); deps.settled?.(); }
    return { send: sendOf(list), shown: shownOf(list), back: fresh, research: research.take(flow, goesOn, was?.research) };
  }
  /** A request that was not sent puts its pages back in the composer, as its files are (the design system’s chat): the read and
   *  failed ones, in their order, before any added since, up to the limit, and says how many had no room (F6); one already there again is not doubled. */
  function restore(t) {
    const answers = research.restore(t?.research) || 0;
    const back = (t?.back || []).filter((p) => p.state !== "reading" && !pages.some((q) => q.address === p.address));
    const room = Math.max(0, LIMITS.pages - total()), left = Math.max(0, back.length - room);
    if (left || answers) deps.notify?.(notBackWords(left, answers));
    if (!back.length) return;
    pages.unshift(...back.slice(0, room));
    changed(); deps.settled?.();
  }
  /** Another file comes in front (app.js boxAway): what was added and not sent leaves with its own file, a page still being read too,
   *  which is read on there. Returned as it stands, for takeOut; nothing is drawn (the chat draws its row once, after). */
  function putAway() {
    closeMenu(); closeCard(); armed = null; plain = false; said_ = null;
    closeWhich();
    const away = Object.assign(seat, { pages, research: research.putAway(), field: fieldOpen ? { text: input.value, why: refusal, spin: spinning, busy: input.readOnly } : null });
    seat = {}; pages = []; fieldOpen = false; input.value = ""; refusal = null; spinning = false; setBusy(false); paintField();
    return away;
  }
  function takeOut(away) {
    const f = away.field;
    seat = away; pages = away.pages; fieldOpen = !!f; input.value = f?.text || ""; refusal = f?.why || null; spinning = !!f?.spin; setBusy(f?.busy); paintField();
    research.takeOut(away.research); research.paintCards();
  }
  /** Whether what was put away holds anything the designer added or typed. */
  const holds = (away) => away.pages.length > 0 || !!away.field?.text.trim() || away.research.length > 0;
  /** A request body’s part: { pages } when any page was read, { research } when any answer was added, else nothing (a request with
   *  neither is byte for byte what it was). */
  const body = (t) => { research.sent(t?.research); return { ...(t?.send?.length ? { pages: t.send } : {}), ...(t?.research?.send.length ? { research: t.research.send } : {}) }; };
  /** The designer’s message’s part (spec-web-research.md §4.5): { research } with each answer’s question and source titles. */
  const said = (t) => (t?.research?.shown.length ? { research: t.research.shown } : {});
  /** The pages in the designer’s message (§8), after its files: a read one by its title, one not read as “{host} · not read”. */
  const pills = (list) => (Array.isArray(list) ? list : []).filter((p) => p && typeof p.address === "string").map((p) => {
    const host = hostOf(p.address) || p.address;
    return p.read ? h("span", { class: "file web-pill", title: p.address }, icon("link", { size: 12 }), h("span", { class: "name" }, p.title || host))
      : h("span", { class: "file web-pill", title: `${p.address}\n${reasonWords(p.reason, host, p.bytes).long}` }, icon("info", { size: 12 }), h("span", { class: "name" }, `${host} · not read`));
  });

  // ── A paste of nothing but links (review-links-in-chat.md (c)): page chips, read at once, before it is text ─────────────
  // Bound to the prompt’s text box by its chat (bindText, before the chat’s own paste handler, which it stops when it takes the
  // paste). A link typed, or inside other text, stays text and is never read (M3, M4). ⌘⇧V pastes the text; ⌘Z right after the
  // paste turns the chips back into the text, where the caret was, and stops their reads.
  let armed = null, plain = false, said_ = null; // what ⌘Z can turn back: { chips, start, end, raw, value }; ⌘⇧V pressed; the line’s word
  /** The composer’s line after a paste ({ line, title } or null): painted by the chat
   *  after its model reasons (deps.settled); it goes with the next key typed, the next paste or a send. */
  function note(n) { if (said_ === n || (!said_ && !n)) return; said_ = n; deps.settled?.(); }
  /** Puts text in the box as typing would (one native undo step where the browser keeps one), the selection replaced. */
  function typeIn(t, text, from, to) {
    t.focus();
    t.setSelectionRange?.(from, to);
    if (document.execCommand?.("insertText", false, text)) return;
    t.setRangeText?.(text, from, to, "end");
    t.dispatchEvent?.(new Event("input", { bubbles: true }));
  }
  function pasted(e, t) {
    if (!SENDS || e.clipboardData?.files?.length) return; // a picture on the clipboard is the chat’s own
    if (plain) { plain = false; return; } // ⌘⇧V: the text, as typed
    const raw = e.clipboardData?.getData("text/plain") || "", links = linksOf(raw);
    if (!links) return;
    armed = null;
    const s = modelState(), causes = new Map(), count = (c) => causes.set(c, (causes.get(c) || 0) + 1);
    const state = s?.webReads === "off" ? "off" : s?.network?.status === "offline" ? "offline" : deps.busy?.() || deps.button()?.getAttribute("aria-disabled") === "true" ? "busy" : null; // busy: a request running, though the “+” stays live for a picture
    const chips = [], asText = [], added = pageAddresses();
    if (state) { for (const _ of links) count(state); asText.push(...links); } // all of it as text: nothing is fetched later (M2, F7)
    else for (const link of links) {
      const got = checkAddress(link, added);
      if (!got || got.refused) { asText.push(link); count(got?.refused || "not-address"); continue; }
      if (total() >= LIMITS.pages) { asText.push(link); count("limit"); continue; }
      const p = { address: got.address, host: got.host, state: "reading", title: "", text: "", chars: 0, cut: false, reason: null, ctrl: null, run: 0, shownAt: 0, timer: 0 };
      build(p); pages.push(p); added.push(got.address); chips.push(p);
      read(p);
    }
    const words = causes.size ? pasteNote([...causes], links.length) : null;
    if (!chips.length) return note(words ? { line: words, title: words } : null); // the paste goes in as text, as the browser puts it
    e.preventDefault(); e.stopImmediatePropagation(); // the chat’s own paste handler (a long paste as a snippet) never sees it
    const from = t.selectionStart ?? t.value.length, to = t.selectionEnd ?? from, rest = asText.join(/\n/.test(raw) ? "\n" : " ");
    if (rest) typeIn(t, rest, from, to);
    armed = { chips, start: from, end: rest ? from + rest.length : to, raw, value: t.value };
    changed(); deps.settled?.();
    note(words ? { line: words, title: words } : null); // after the text went in: its input event clears the line
    const box = deps.focusText() || document.activeElement; // the design system’s chat draws its box anew with the row
    if (box !== t && box?.setSelectionRange) box.setSelectionRange(armed.end, armed.end);
  }
  /** ⌘Z right after the paste: the chips go (their reads stopped, nothing said), the text goes in where the caret was. */
  function unpaste(t) {
    const a = armed; armed = null;
    for (const p of a.chips) if (pages.includes(p)) { p.run++; clearTimeout(p.timer); p.ctrl?.abort(); if (cardFor === p) closeCard(); pages.splice(pages.indexOf(p), 1); }
    note(null);
    typeIn(t, a.raw, a.start, a.end);
    changed(); deps.settled?.();
    const box = deps.focusText() || document.activeElement, at = a.start + a.raw.length; // the caret after the text, as a paste leaves it
    if (box !== t && box?.setSelectionRange) box.setSelectionRange(at, at);
  }
  /** The prompt’s text box, each time it is drawn (the file’s chat once; the design system’s chat on each paint). */
  function bindText(t) {
    t.addEventListener("paste", (e) => pasted(e, t));
    t.addEventListener("input", () => { armed = null; note(null); });
    t.addEventListener("keydown", (e) => {
      const cmd = (e.metaKey || e.ctrlKey) && !e.altKey, k = String(e.key || "").toLowerCase();
      if (["meta", "control", "shift", "alt"].includes(k)) return;
      plain = cmd && e.shiftKey && (k === "v" || e.code === "KeyV");
      if (cmd && !e.shiftKey && (k === "z" || e.code === "KeyZ") && armed && t.value === armed.value) { e.preventDefault(); e.stopPropagation(); return unpaste(t); }
      armed = null; // any other key is a new act: ⌘Z is the browser’s again
    });
  }

  return {
    chips, bindButton, openMenu, closeMenu, menuRedraw, take, restore, putAway, takeOut, holds,
    /** A file has another address, or went to the Trash: its open question’s pages and answers go with it (as app.js’s ask.open). */
    moved: (from, to) => { if (talk.has(from)) { talk.set(to, talk.get(from)); talk.delete(from); } research.moved(from, to); },
    gone: (test) => { for (const ref of [...talk.keys()]) if (test(ref)) talk.delete(ref); research.gone(test); }, body, said, pills, button: BUTTON,
    researchPills: research.pills, message: research.message, kept: research.kept,
    /** A search a file-chat message asked for (item 5): web-research.js asked; its card is painted with the others. */
    asked: research.asked, paintCards: () => research.paintCards(), released: (m) => research.released(m),
    reading: () => pages.some((p) => p.state === "reading"),
    /** Send’s words while a page is read (§6). */
    readingWords: () => (pages.some((p) => p.state === "reading") ? READING_WORDS : null),
    note: () => said_, bindText,
    count: () => pages.length,
    /** Anything in the composer a reload would lose: a page or an answer added, or words typed in the field (Shell, 2026-12-23). */
    held: () => pages.length > 0 || research.count() > 0 || (fieldOpen && !!input.value.trim()),
    menuOpen: () => !!menu,
  };
}

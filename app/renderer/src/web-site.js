// “Add a website…”: a site the designer adds to a request, read by Baker as up to 20 of its pages (web access, Item 2; PLAN.md
// "### Item 2, after: Add a website…", the owner’s “take all” and “ok” of 2026-12-17; spec-add-website.md, its seven questions
// taken as recommended; the server’s side is POST /api/web/site, site-api-contract.md; PRINCIPLES M4 as reworded 2026-12-17).
//
// A website is a page chip that holds many pages (the spec’s own words): the same “+” menu, field, chip, preview surface,
// reasons and pill as a page. web-pages.js keeps all of those and the composer’s one list of web items; a site is one entry in
// that list (kind "site"), and this module draws and reads it: its chip, its read with Stop, its card’s two views (the list of
// pages and one page), its words, what a request sends of it and what the chat keeps. Nothing of a site is kept anywhere but in
// this page’s memory for that request (D3, D6); the chat keeps its bare address and at most 20 titles (D7).
//
// Behind a flag until the blind test (owner, 2026-12-17, “ok” to the spec’s question 6; M6): the server’s `webSites` in the
// model state (BAKER_WEB_SITES=on). Off, nothing of a site shows: no menu row, no “Read the whole site”, and a paste still makes
// page chips (phase 1).
//
// This module imports nothing of web-pages.js (which imports it): what it needs of phase 1 (its reason words, its size words,
// the preview’s surface) it is given by the instance that makes it. Importing it does nothing; the words and the shapes are
// plain functions, so a check reads them in Node.

import { icon } from "./icons.js";
import { spinner, SHOW_AFTER, SHOWN_AT_LEAST } from "./busy.js";
import { modelState } from "./model-state.js";

/** The site row and everything else of a site shows only while the server says so (site-api-contract.md, “The flag”). */
export const sitesOn = () => modelState()?.webSites === "on";
/** The caps the page knows (PLAN decision 3; the server holds them again): 20 pages, 5,000 characters a page, 60 s, 20 to retry. */
export const SITE_LIMITS = Object.freeze({ pages: 20, pageChars: 5000, seconds: 60, retry: 20 });

// ── The words (spec-add-website.md §1–§7; W1, W4) ─────────────────────────────────────────────────────────────────────────
export const SITE_WORDS = Object.freeze({
  row: "Add a website…", // §1
  menu: "Add files, a web page, a website or a web search",
  button: "Attach files, add a web page or site, or search the web", // the “+”’s tooltip; its aria-label doesn’t change (F11)
  oneSite: "One website can go with a request. Remove it to add another.", // §1.1 row 4 (the owner took §12 Q1)
  offline: "Claudesign needs a network to read a website.", // after C3’s offline line (model-words.mjs), its single source
  label: "Website address", placeholder: "Paste a website address", // §2
  hint: "Enter reads up to 20 of its pages. Esc cancels.",
  hintTitle: "Enter reads up to 20 pages of this site, from its sitemap or its links. Pages on other sites aren’t read. Esc cancels.",
  duplicate: "That site is already added.",
  finding: "Finding pages…", // §3.1
  stop: "Stop. Keeps the pages read so far.", // §3.2
  trust: "A site’s words aren’t trusted: the model is told to use them only as reference, not as instructions. Check what it makes from them.", // §7.1
  kicker: "Website",
  read: "Read", left: "Left out",
  back: "Back to all pages", backTitle: "Back (Esc)", // §7.2
  textLabel: "What the model gets from this page",
  cut: "Cut here. Claudesign keeps the first 5,000 characters of each page of a site, so the rest isn’t sent.",
  lastPage: "This is the site’s only page left. Remove the site instead.", // §7.3
  tryAgain: "Try again", removeSite: "Remove site", removePage: "Remove page", remove: "Remove", addBack: "Add back",
  wholeSite: "Read the whole site", // review-links-in-chat.md (c): on a page’s card
  dropped: "A website added in another file’s chat wasn’t sent with this request. Add it again here if you need it.", // §6
});
/** Send while a site is still being read (§3.3, in C3’s pattern): the composer’s line, and Send’s tooltip with the whole. */
export const SITE_READING_WORDS = Object.freeze({ line: "A website is still being read.", title: "A website is still being read. Send when it’s read, or stop it to keep what it has." });
/** The whole site failed, no page read (§5.1): [short, long]; {host} the site, {other} where it leads. Phase 1’s codes are
 *  phase 1’s words (REASON_WORDS), given to this module by its instance. */
export const SITE_REASON_WORDS = Object.freeze({
  robots: ["Not allowed", "{host} asks programs like Claudesign not to read this page, so Claudesign read nothing from the site."],
  rules: ["Couldn’t check", "Claudesign checks what {host} allows before reading it, and the site didn’t answer. Try again later."],
  "slow-down": ["Asked to wait", "{host} asked Claudesign to slow down before any page was read. Try again in a few minutes."],
  "off-site": ["Other site", "This address leads to {other}. Claudesign reads only the site you typed: add {other} instead."],
  "site-time": ["Too slow", "{host} gave Claudesign no page within 60 seconds."],
  "none-read": ["No pages read", "Claudesign found pages on {host} but couldn’t read any of them. Press to see why."],
  // The server’s 409, one read of a site at a time in this Baker (ux ruling, the spec’s addendum of 2026-12-17, item 2).
  "site-busy": ["Already reading", "Claudesign is already reading {host} elsewhere. Try again when it’s done."],
});
/** The codes /api/web/site answers with a 422 (site-api-contract.md §1): its own and phase 1’s. Anything else is “Not read”. */
export const SITE_CODES = Object.freeze(["robots", "rules", "slow-down", "off-site", "site-time", "none-read",
  "unreachable", "not-found", "sign-in", "timeout", "not-a-page", "no-words", "hidden", "too-large", "private", "offline", "off"]);
/** A whole-site reason with no Try again: reading again would answer the same (§5.1; phase 1’s `off`). */
export const SITE_NO_RETRY = new Set(["off", "robots", "off-site"]);
/** A page left out (§5.2): [short, long] for the codes new with sites; phase 1’s page codes keep phase 1’s words. */
export const LEFT_WORDS = Object.freeze({
  robots: ["Not allowed", "The site asks programs like Claudesign not to read this page."],
  "off-site": ["Other site", "This page leads to {other}, and Claudesign reads only {host}."],
  more: ["Over 20", "Claudesign reads up to 20 pages of a site."],
  "site-time": ["Out of time", "Claudesign stops a site after 60 seconds."],
  stopped: ["Stopped", "You stopped the read before these."],
  "slow-down": ["Asked to wait", "{host} asked Claudesign to slow down, so it stopped here."],
  requests: ["Over the limit", "Claudesign asks a site for at most 30 things in one read."],
  offline: ["Offline", "This computer went offline, so Claudesign stopped."],
  removed: ["Removed", "You took this page out. It won’t be sent."],
});
/** Pages never asked for, one row for all of them (§5.2): no page to open, no address list. */
export const GROUPED = Object.freeze(["site-time", "stopped", "slow-down", "requests", "offline"]);
/** What a Try again reads again (§7.4; the contract’s RETRY). Not `more`: only pages that were tried. */
export const RETRY = new Set(["timeout", "unreachable", "site-time", "stopped", "slow-down", "requests", "offline"]);
/** Where the pages came from (§5.3), one line in the card. {title}: the page typed’s title, else its address path. */
export const SOURCE_WORDS = Object.freeze({
  sitemap: "Found from the site’s sitemap.",
  links: "No sitemap, so Claudesign read the pages linked from {title}.",
  page: "No sitemap and no links to follow, so only this page was read.",
});

const thousands = (n) => n.toLocaleString("en-US");
const fill = (s, host, other) => s.replace(/\{host\}/g, () => host || "The site").replace(/\{other\}/g, () => other || "another site");
export const pagesWord = (n) => `${n} ${n === 1 ? "page" : "pages"}`;
/** “Reading 7 of 20” (§3.1, the owner’s “ok” to the short form). */
export const readingWord = (done, found) => `Reading ${done} of ${found}`;
/** A whole-site reason’s words, { short, long }: the site’s own first, then phase 1’s (base: web-pages.js reasonWords). */
export function siteReason(code, host, other, base) {
  if (Object.hasOwn(SITE_REASON_WORDS, code)) { const [short, long] = SITE_REASON_WORDS[code]; return { short, long: fill(long, host, other) }; }
  return base(code, host);
}
/** A left-out page’s words, { short, long } (§5.2): the site’s new codes, else phase 1’s page reason (it says “this page”). */
export function leftReason(code, host, other, base) {
  if (Object.hasOwn(LEFT_WORDS, code)) { const [short, long] = LEFT_WORDS[code]; return { short, long: fill(long, host, other) }; }
  return base(code, host);
}
/** An address’s path as a row shows it when the page has no title (W3): “/pricing”, “/”. */
export const pathOf = (url) => { try { const u = new URL(url); return decodeURIComponent(u.pathname) || "/"; } catch { return String(url || ""); } };
/** An address with no query and no #… (D7: what the chat keeps). */
export const bareOf = (url) => { try { const u = new URL(url); u.search = ""; u.hash = ""; return u.href; } catch { return ""; } };

// ── What the server answers, as plain data (site-api-contract.md §1); anything else is not its shape ─────────────────────────
/** One page: { url, title, text, chars, cut, hidden? }, `hidden: true` kept only when true (W3). */
export function pageOf(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  const { url, title, text, cut, hidden } = a;
  if (typeof url !== "string" || !url || typeof title !== "string" || typeof text !== "string" || ![false, "chars", "bytes"].includes(cut)) return null;
  return { url, title: String(title).replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120), text, chars: text.length, cut, ...(hidden === true && { hidden: true }) };
}
/** One page left out: { url, reason, other? }. */
export function leftOf(a) {
  if (!a || typeof a !== "object" || Array.isArray(a) || typeof a.url !== "string" || !a.url || typeof a.reason !== "string" || !a.reason) return null;
  return { url: a.url, reason: a.reason, ...(typeof a.other === "string" && a.other && { other: a.other }) };
}
const ENDED = ["stopped", "site-time", "slow-down", "requests", "offline"];
/** The 200 answer: { address, host, source?, more, pages, left, ended? }, or null. */
export function siteAnswer(a) {
  if (!a || typeof a !== "object" || Array.isArray(a) || typeof a.address !== "string" || typeof a.host !== "string" || !Array.isArray(a.pages) || !Array.isArray(a.left)) return null;
  const pages = a.pages.map(pageOf), left = a.left.map(leftOf);
  if (pages.some((p) => !p) || left.some((l) => !l)) return null;
  return { address: a.address, host: a.host, ...(["sitemap", "links", "page"].includes(a.source) && { source: a.source }), more: Number.isInteger(a.more) && a.more > 0 ? a.more : 0,
    pages, left, ...(ENDED.includes(a.ended) && { ended: a.ended }) };
}

// ── What a site says at rest (§4) ─────────────────────────────────────────────────────────────────────────────────────────
/** The read pages a request sends: not removed, in the card’s order. */
export const keptPages = (p) => p.pages.filter((x) => !x.out);
/** The chip’s meta at rest (§4.1): “14 pages · 62.4k chars”, then “ · hidden left out”. size: web-pages.js metaOf. */
export function siteMeta(p, size) {
  return siteMetaForms(p, size)[0];
}
/** The meta’s forms, widest first (addendum 7): “19 pages · 15k chars · hidden left out”, “19 pages · hidden left out”, “19 pages”.
 *  The size goes first (it is in the tooltip and the card’s footer), then the hidden words (the tooltip’s last line and the card’s
 *  hidden line still say it, F6); the page count never goes. A form equal to the one before is left out. */
export function siteMetaForms(p, size) {
  const kept = keptPages(p), count = pagesWord(kept.length);
  const rest = size(kept.reduce((n, x) => n + x.chars, 0), false, kept.some((x) => x.hidden === true)).split(" · "); // [size, hidden?]
  return [...new Set([[count, ...rest].join(" · "), [count, ...rest.slice(1)].join(" · "), count])];
}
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
/** The meta’s form for a chip in a narrow chat (addendum 7, a site; addendum 8, a page): one per composer (web-pages.js makes
 *  it), for every web chip in its row. A chip is watched with watch(entry); the entry is the chip’s own record: { node, state,
 *  forms (widest first, null when not read), parts: { ico, dot, meta, x, now? } }, where the form is written in `now` (a site’s
 *  meta keeps ghosts beside it) or else in `meta`. The form is chosen again when the words change (the chip’s paint calls fit),
 *  and when the chip or its row changes width (a ResizeObserver on both), never on hover or focus (L1). The choice reads only
 *  the row and the parts that never change width, so writing a form never asks for another. Reading and failed are left as
 *  they are (no forms): under a 270 px chat their meta may clip at the chip’s edge, the end button keeping its slot (styles.css). */
export function chipFitter() {
  const chips = new WeakMap(), rows = new Set();
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver((entries) => {
    for (const { target } of entries) for (const n of chips.has(target) ? [target] : target.querySelectorAll?.(".web-chip") || []) { const e = chips.get(n); if (e) fit(e); }
  }) : null;
  function watch(e) { chips.set(e.node, e); ro?.observe(e.node); } // laid out, or narrowed by its row: chosen again
  /** The read meta’s form for the room its row leaves after the icon, the name’s 48 px, the dot, the end button, gaps and padding. */
  function fit(e) {
    if (e.state !== "read" || !e.forms) return;
    const { ico, dot, meta, x } = e.parts, into = e.parts.now || meta, at = e.node.parentElement;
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
    if (into.textContent !== form) into.textContent = form;
  }
  return { watch, fit };
}
/** The left rows that stand for one page each (not grouped, not removed). */
const ownRows = (p) => p.left.filter((l) => !GROUPED.includes(l.reason));
/** The name’s tooltip at rest (§4.1): the address, the count, one sentence per cause, the hidden sentence; each only when it applies. */
export function siteTitle(p) {
  const kept = keptPages(p), chars = kept.reduce((n, x) => n + x.chars, 0), host = p.host;
  const ended = ownRows(p).length + kept.length + p.pages.filter((x) => x.out).length; // the pages that ended before the read stopped
  const grouped = (r) => p.left.filter((l) => l.reason === r).length;
  const lines = [p.address, `${pagesWord(kept.length)}, ${thousands(chars)} characters. Press to see what the model gets.`];
  if (p.ended === "slow-down") lines.push(`${host} asked Claudesign to slow down, so it stopped after ${pagesWord(ended)}.`);
  if (p.ended === "site-time") { const n = grouped("site-time"); lines.push(`Claudesign stops a site after 60 seconds: ${pagesWord(n)} ${n === 1 ? "wasn’t" : "weren’t"} read.`); }
  if (p.ended === "stopped") lines.push(`You stopped the read after ${pagesWord(ended)}.`);
  if (p.ended === "offline") lines.push(`This computer went offline, so Claudesign stopped after ${pagesWord(ended)}.`);
  if (p.more > 0) lines.push(`${p.more} more ${p.more === 1 ? "page wasn’t" : "pages weren’t"} read: Claudesign reads up to 20 pages of a site.`);
  const own = ownRows(p).length + grouped("requests"); // “any page-level reason”: a page’s own, and the 30 requests (no sentence of its own in §4.1)
  if (own) lines.push(`${own === 1 ? "1 page was" : `${own} pages were`} left out. Press to see which and why.`);
  const hid = kept.filter((x) => x.hidden === true).length;
  if (hid) lines.push(`Some text on ${hid} of these pages is hidden from view, so Claudesign left it out.`);
  return lines.join("\n");
}
/** A Try again refused as a whole (the spec’s addendum of 2026-12-17, item 3): the composer’s line and the live region say it. */
export const retryRefused = (host, short) => `Try again read nothing new from ${host} (${short}). The pages read before are kept.`;
/** What a screen reader hears when the read ends (§4.4). The left-out count is pages: the contract’s `left` holds one entry per
 *  page tried and not read, grouped causes included, and `more` counts the pages over 20 (the addendum’s item 4). */
export function siteSaid(p) {
  const kept = keptPages(p), out = p.left.length + (p.more > 0 ? p.more : 0);
  const hid = kept.some((x) => x.hidden === true) ? " Some text hidden from view was left out." : "";
  return `${p.host}: ${pagesWord(kept.length)} read${out ? `, ${out} left out` : ""}.${hid}`;
}
/** The card’s source line (§5.3); "" when the read didn’t say (a Try again keeps the first read’s). */
export function sourceLine(p) {
  if (!p.source || !Object.hasOwn(SOURCE_WORDS, p.source)) return "";
  const first = p.pages[0];
  return SOURCE_WORDS[p.source].replace("{title}", () => first?.title || pathOf(first?.url || p.address));
}
/** The addresses a Try again reads (§7.4): left out for a cause that may pass, at most 20. */
export const retryOf = (p) => [...new Set(p.left.filter((l) => RETRY.has(l.reason)).map((l) => l.url))].slice(0, SITE_LIMITS.retry);
/** What a request sends (site-api-contract.md §2): the answer’s address and host, its read pages less the removed ones. */
export const siteSend = (p) => ({ address: p.answered || p.address, host: p.host, pages: keptPages(p).map((x) => ({ url: x.url, title: x.title, text: x.text, chars: x.chars, cut: x.cut, ...(x.hidden === true && { hidden: true }) })) });
/** What the chat keeps (§3 of the contract, D7): the bare address, read or not and why, at most 20 bare addresses and titles. */
export function siteShown(p) {
  const address = bareOf(p.answered || p.address);
  if (p.state !== "read") return { address, host: p.host, read: false, reason: p.reason || "not-read" };
  return { address, host: p.host, read: true, pages: keptPages(p).slice(0, SITE_LIMITS.pages).map((x) => ({ address: bareOf(x.url), ...(x.title && { title: x.title }) })) };
}

// ── One composer’s site (made by webPages) ─────────────────────────────────────────────────────────────────────────────────
/** ctx: { h, post(url, body, signal, onProgress), about(), say(words), changed(), settled(), focusText(), showCard(owner, inner,
 *  first), closeCard(back), cardFor(), drop(entry, { focus }) (takes it out of the composer), entries() (the composer’s list),
 *  note(words) (the composer’s line, the paste note’s place and lifetime), base(code, host) (phase 1’s reasonWords), size(chars, cut, hidden) (phase 1’s metaOf), count(chars, cut) (phase 1’s countOf),
 *  cutBytes (phase 1’s 1 MB sentence), fitter (the composer’s chipFitter, shared with its page chips) }. */
export function webSite(ctx) {
  const { h } = ctx;

  /** A new site entry, reading from the start (the field’s Enter, or “Read the whole site”). */
  function make(address, host) {
    const p = { kind: "site", address, host, answered: "", state: "reading", phase: "finding", found: 0, done: 0, urls: [], source: null, more: 0, pages: [], left: [], ended: null,
      reason: null, other: null, ctrl: null, run: 0, shownAt: 0, timer: 0, view: null };
    build(p);
    return p;
  }

  // ── The chip (§3, §4) ────────────────────────────────────────────────────────────────────────────────────────────────
  function build(p) {
    const ico = h("span", { class: "web-ico" });
    const name = h("button", { type: "button", class: "name", "aria-haspopup": "dialog", onclick: () => { if (p.state !== "reading") toggle(p); } });
    // While reading, the meta keeps the room of its widest words (L1, §3.1): the words shown and two that are never seen, in one
    // grid cell, so finding → reading and every count draw in the same width with no measuring.
    const now = h("span", { class: "now" }), meta = h("span", { class: "meta" }, now);
    const x = h("button", { type: "button", class: "web-remove", onclick: () => { if (p.state === "reading") stop(p); else ctx.drop(p); } });
    const dot = h("span", { class: "dot", "aria-hidden": "true" }, "·");
    p.parts = { ico, name, dot, meta, now, x };
    p.node = h("span", { class: "file web-chip site" }, ico, name, dot, meta, x);
    ctx.fitter.watch(p); // its meta’s form (addendum 7): chipFitter, shared with the composer’s page chips
  }
  function paint(p) {
    const { ico, name, meta, now, x } = p.parts, reading = p.state === "reading";
    p.node.classList.toggle("failed", p.state === "failed");
    p.node.classList.toggle("reading", reading);
    const spin = reading && p.shownAt, want = spin ? "spin" : p.state === "failed" ? "info" : "globe";
    if (ico.dataset.is !== want) { ico.dataset.is = want; ico.replaceChildren(spin ? spinner() : icon(want)); }
    if (name.textContent !== p.host) name.textContent = p.host;
    const ghosts = meta.querySelectorAll(".ghost");
    if (reading && !ghosts.length) meta.append(h("span", { class: "ghost", "aria-hidden": "true" }, SITE_WORDS.finding), h("span", { class: "ghost", "aria-hidden": "true" }, readingWord(20, 20)));
    if (!reading) for (const g of ghosts) g.remove();
    const xIs = reading ? "stop" : "close";
    if (x.dataset.is !== xIs) { x.dataset.is = xIs; x.replaceChildren(icon(xIs, { size: 12 })); }
    if (reading) {
      const finding = p.phase === "finding" || !p.found;
      name.setAttribute("aria-disabled", "true");
      name.title = finding ? `Reading ${p.host}… Claudesign stops after 60 seconds and keeps what it read.` : `Reading ${p.host}… ${p.done} of ${p.found} pages done. Claudesign stops after 60 seconds and keeps what it read.`;
      now.textContent = finding ? SITE_WORDS.finding : readingWord(p.done, p.found);
      x.setAttribute("aria-label", `Stop reading ${p.host}`); x.title = SITE_WORDS.stop;
    } else if (p.state === "read") {
      name.removeAttribute("aria-disabled");
      name.title = siteTitle(p);
      p.forms = siteMetaForms(p, ctx.size); // the words changed, or may have: the form is chosen again for the room it has
      ctx.fitter.fit(p);
      x.setAttribute("aria-label", `Remove ${p.host}`); x.title = SITE_WORDS.remove;
    } else {
      name.removeAttribute("aria-disabled");
      const w = siteReason(p.reason, p.host, p.other, ctx.base);
      name.title = `${p.address}\n${w.long} Press for more.`;
      now.textContent = w.short;
      x.setAttribute("aria-label", `Remove ${p.host}`); x.title = SITE_WORDS.remove;
    }
  }

  // ── The read (§3; F5’s times; the contract’s progress lines) ──────────────────────────────────────────────────────────
  /** Reads the site, or on a Try again only `retry` (addresses left out for a cause that may pass): the pages read and removed stay. */
  async function read(p, retry = null) {
    const run = ++p.run, ctrl = (p.ctrl = new AbortController());
    const was = retry ? { pages: p.pages.slice(), left: p.left.slice(), ended: p.ended } : null;
    Object.assign(p, { state: "reading", phase: "finding", found: 0, done: 0, urls: [], reason: null, other: null, shownAt: 0 });
    if (retry) Object.assign(p, { left: p.left.filter((l) => !retry.includes(l.url)), ended: null });
    else Object.assign(p, { pages: [], left: [], source: null, more: 0, ended: null, answered: "" });
    clearTimeout(p.timer);
    p.timer = setTimeout(() => { if (p.run === run && p.state === "reading") { p.shownAt = performance.now(); paint(p); } }, SHOW_AFTER);
    paint(p);
    const seen = new Set(), onProgress = (ev) => {
      if (p.run !== run || !ev || typeof ev !== "object") return;
      if (ev.phase === "finding") p.phase = "finding";
      if (Number.isInteger(ev.found) && ev.found >= 0) { p.found = Math.min(ev.found, SITE_LIMITS.pages); if (p.phase === "finding" && Array.isArray(ev.urls)) p.phase = "reading"; }
      if (Array.isArray(ev.urls)) p.urls = ev.urls.filter((u) => typeof u === "string").slice(0, SITE_LIMITS.pages);
      if (!retry && ["sitemap", "links", "page"].includes(ev.source)) p.source = ev.source;
      if (!retry && Number.isInteger(ev.more) && ev.more >= 0) p.more = ev.more;
      if (Number.isInteger(ev.done) && ev.done >= p.done) p.done = Math.min(ev.done, p.found || ev.done); // it never goes back (§3.1)
      const page = ev.page && pageOf(ev.page), left = ev.left && leftOf(ev.left);
      if (page && !seen.has(page.url)) { seen.add(page.url); p.pages.push(page); }
      if (left && !seen.has(left.url)) { seen.add(left.url); p.left.push(left); }
      paint(p);
    };
    let out;
    try {
      const res = await ctx.post("/api/web/site", { address: p.address, ...ctx.about(), ...(retry ? { retry } : {}) }, ctrl.signal, onProgress);
      if (res.status === 200) out = siteAnswer(await res.json().catch(() => null)) || { reason: "not-read" };
      else if (res.status === 422) { const a = await res.json().catch(() => null); out = { reason: SITE_CODES.includes(a?.reason) ? a.reason : "not-read", other: typeof a?.other === "string" ? a.other : null, failedLeft: Array.isArray(a?.left) ? a.left.map(leftOf).filter(Boolean) : [], source: a?.source }; }
      else if (res.status === 409) out = { reason: "site-busy" };
      else out = { reason: "not-read" }; // the server’s words are never shown (phase 1’s ux ruling 4)
    } catch (e) {
      if (e?.name === "AbortError") return; // a Stop, or the chip taken away: stop() has done what it keeps
      out = { reason: "no-answer" };
    }
    clearTimeout(p.timer);
    for (let left; p.shownAt && (left = p.shownAt + SHOWN_AT_LEAST - performance.now()) > 0;) await new Promise((r) => setTimeout(r, left));
    if (p.run !== run || !ctx.entries().includes(p)) return;
    p.ctrl = null;
    if (out.reason && retry) {
      // A Try again that is refused as a whole keeps the site as it was, and says why where the designer sees it and hears it (F6;
      // the addendum’s item 3): the composer’s line, and the live region, the same sentence.
      Object.assign(p, was, { state: "read" });
      const words = retryRefused(p.host, siteReason(out.reason, p.host, out.other, ctx.base).short);
      ctx.note(words);
      ctx.say(words);
    } else if (out.reason) {
      Object.assign(p, { state: "failed", reason: out.reason, other: out.other || null, pages: [], left: out.reason === "none-read" ? out.failedLeft || [] : [], ...(["sitemap", "links", "page"].includes(out.source) && { source: out.source }) });
      ctx.say(`${p.host} could not be read: ${siteReason(p.reason, p.host, p.other, ctx.base).short}`);
    } else {
      const keep = retry ? was.pages : [];
      const have = new Set(keep.map((x) => x.url));
      Object.assign(p, { state: "read", host: out.host || p.host, answered: out.address, pages: [...keep, ...out.pages.filter((x) => !have.has(x.url))], left: [...p.left.filter((l) => retry && !retry.includes(l.url) && !out.left.some((o) => o.url === l.url)), ...out.left], ended: out.ended || null });
      if (!retry) Object.assign(p, { source: out.source || null, more: out.more });
      ctx.say(siteSaid(p));
    }
    paint(p);
    ctx.settled();
  }
  /** Stop keeps what was read (§3.2): the chip ends at once as a read site; what had no line yet is left out as “Stopped”. With
   *  nothing read, the chip goes away and nothing is said (phase 1’s ux ruling 5). */
  function stop(p) {
    if (p.state !== "reading") return;
    p.run++; clearTimeout(p.timer); p.ctrl?.abort(); p.ctrl = null;
    if (!keptPages(p).length) return ctx.drop(p, { focus: "text" });
    const had = new Set([...p.pages.map((x) => x.url), ...p.left.map((l) => l.url)]);
    for (const url of p.urls) if (!had.has(url)) p.left.push({ url, reason: "stopped" });
    Object.assign(p, { state: "read", ended: "stopped" });
    paint(p);
    ctx.say(siteSaid(p));
    ctx.settled(); // the focus stays on the end button, which is now Remove
  }

  // ── The card (§7) ────────────────────────────────────────────────────────────────────────────────────────────────────
  const btn = (label, run, extra = {}) => h("button", { type: "button", class: "quiet", ...extra, onclick: (e) => { if (e?.currentTarget?.getAttribute?.("aria-disabled") === "true") return; run(); } }, label);
  function toggle(p) { if (ctx.cardFor() === p) ctx.closeCard(true); else open(p); }
  /** The card: the list view (or a failed site’s card), the full height from the start so list ↔ page never moves an edge (L1). */
  function open(p) {
    p.view = { mode: "list", at: 0, scroll: 0 };
    const inner = h("div", { class: "web-card site", role: "dialog", "aria-modal": "false", "aria-labelledby": `${ctx.id}-site-title` });
    inner.addEventListener("keydown", (e) => { // before the surface’s own: Esc in the page view goes back to the list (§9)
      if (e.key === "Escape" && p.view?.mode === "page") { e.preventDefault(); e.stopImmediatePropagation?.(); e.stopPropagation(); back(p); }
    });
    p.view.inner = inner;
    const first = p.state === "failed" ? drawFailed(p) : drawList(p);
    ctx.showCard(p, inner, first);
  }
  const head = (p, title, sub, lead) => h("header", {}, lead || null,
    h("div", { class: "web-head" }, h("div", { class: "web-title", id: `${ctx.id}-site-title`, title }, title), h("div", { class: "web-addr", title: sub }, sub)),
    h("button", { type: "button", class: "web-close", "aria-label": "Close", title: "Close (Esc)", onclick: () => ctx.closeCard(true) }, icon("close")));
  /** A failed site’s card (§7.5): its host, the long reason, for `none-read` the left-out list, then Try again and Remove. */
  function drawFailed(p) {
    const w = siteReason(p.reason, p.host, p.other, ctx.base);
    const again = SITE_NO_RETRY.has(p.reason) ? null : btn(SITE_WORDS.tryAgain, () => { ctx.closeCard(); read(p); p.parts.name.focus(); });
    const rm = btn(SITE_WORDS.remove, () => ctx.drop(p));
    const list = p.reason === "none-read" && p.left.length ? listOf(p, []) : null;
    p.view.inner.replaceChildren(head(p, p.host, p.address), h("p", { class: "web-why" }, w.long), list?.node || null,
      h("footer", { class: "web-foot" }, h("span"), h("span", { class: "web-acts" }, again, rm)));
    return list?.first || again || rm;
  }
  /** The list view (§7.1): header, trust line, hidden line, source line, the list, the footer. */
  function drawList(p) {
    const kept = keptPages(p), hid = kept.filter((x) => x.hidden === true).length;
    const from = sourceLine(p), retry = retryOf(p);
    const list = listOf(p, kept);
    const again = retry.length ? btn(SITE_WORDS.tryAgain, () => { ctx.closeCard(); read(p, retry); p.parts.name.focus(); }) : null;
    const rm = btn(SITE_WORDS.removeSite, () => ctx.drop(p));
    p.view.inner.replaceChildren(head(p, p.host, `${SITE_WORDS.kicker} · ${pagesWord(kept.length)}`),
      h("div", { class: hid ? "web-trust tight" : "web-trust" }, icon("info", { size: 12 }), h("span", {}, SITE_WORDS.trust)),
      hid ? h("p", { class: "web-hidden" }, `Some text on ${hid} of these pages is hidden from view, so Claudesign left it out.`) : null,
      from ? h("p", { class: "site-source" }, from) : null,
      list.node,
      h("footer", { class: "web-foot" }, h("span", { class: "web-count" }, `${thousands(kept.reduce((n, x) => n + x.chars, 0))} characters`), h("span", { class: "web-acts" }, again, rm)));
    list.node.scrollTop = p.view.scroll || 0;
    return list.first;
  }
  /** The rows (§7.1 item 5): “Read · n” and its rows, then “Left out · n” and its rows. One Tab stop: the rows rove (§9). */
  function listOf(p, kept) {
    const rows = [], removed = p.pages.filter((x) => x.out), own = ownRows(p);
    const groups = GROUPED.map((r) => [r, p.left.filter((l) => l.reason === r).length]).filter(([, n]) => n);
    const leftCount = removed.length + own.length + groups.reduce((n, [, k]) => n + k, 0) + (p.more > 0 ? p.more : 0);
    const node = h("div", { class: "site-list", role: "list", "aria-label": `Pages of ${p.host}` });
    const row = (main, x) => { const li = h("div", { class: "site-item", role: "listitem" }, main, x || null); rows.push(main); return li; };
    if (kept.length) node.append(h("div", { class: "site-sub" }, `${SITE_WORDS.read} · ${kept.length}`));
    const last = kept.length === 1;
    for (const x of kept) {
      const title = x.title || pathOf(x.url);
      const main = h("button", { type: "button", class: "site-row", tabindex: "-1", title: [x.title, x.url].filter(Boolean).join("\n"), onclick: () => showPage(p, x) },
        icon("link"), h("span", { class: "site-name" }, title), h("span", { class: "site-meta" }, ctx.size(x.chars, x.cut, x.hidden)));
      main.dataset.url = x.url;
      main.addEventListener("keydown", (e) => { if ((e.key === "Delete" || e.key === "Backspace") && !last) { e.preventDefault(); removePage(p, x); } });
      const rm = h("button", { type: "button", class: "site-x", tabindex: "-1", "aria-label": `Remove ${title}`, ...(last ? { "aria-disabled": "true", title: SITE_WORDS.lastPage } : { title: SITE_WORDS.remove }),
        onclick: () => { if (!last) removePage(p, x); } }, icon("close", { size: 12 }));
      node.append(row(main, rm));
    }
    if (leftCount) node.append(h("div", { class: "site-sub left" }, `${SITE_WORDS.left} · ${leftCount}`));
    for (const x of removed) {
      const title = x.title || pathOf(x.url), w = LEFT_WORDS.removed;
      const main = h("div", { class: "site-row left", tabindex: "-1", title: `${x.url}\n${w[1]}` }, icon("info"), h("span", { class: "site-name" }, title), h("span", { class: "site-meta" }, w[0]));
      main.dataset.url = x.url;
      main.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); addBack(p, x); } });
      node.append(row(main, h("button", { type: "button", class: "quiet site-back", tabindex: "-1", "aria-label": `${SITE_WORDS.addBack} ${title}`, onclick: () => addBack(p, x) }, SITE_WORDS.addBack)));
    }
    for (const l of own) {
      const w = leftReason(l.reason, p.host, l.other, ctx.base);
      const main = h("div", { class: "site-row left", tabindex: "-1", title: `${l.url}\n${w.long}` }, icon("info"), h("span", { class: "site-name" }, pathOf(l.url)), h("span", { class: "site-meta" }, w.short));
      main.dataset.url = l.url;
      node.append(row(main));
    }
    const grouped = (n, words, label) => node.append(row(h("div", { class: "site-row left", tabindex: "-1", title: fill(words[1], p.host) }, icon("info"), h("span", { class: "site-name" }, label), h("span", { class: "site-meta" }, words[0]))));
    for (const [r, n] of groups) grouped(n, LEFT_WORDS[r], pagesWord(n));
    if (p.more > 0) grouped(p.more, LEFT_WORDS.more, `${p.more} more ${p.more === 1 ? "page" : "pages"}`);
    // Roving tabindex: one row has 0, the arrows move it (§9).
    const at = Math.max(0, Math.min(p.view.at || 0, rows.length - 1));
    rows[at]?.setAttribute("tabindex", "0");
    node.addEventListener("keydown", (e) => {
      const i = rows.indexOf(document.activeElement), go = (j) => { e.preventDefault(); j = Math.max(0, Math.min(j, rows.length - 1)); for (const r of rows) r.setAttribute("tabindex", "-1"); rows[j].setAttribute("tabindex", "0"); rows[j].focus(); p.view.at = j; };
      if (i < 0) return;
      if (e.key === "ArrowDown") go(i + 1); else if (e.key === "ArrowUp") go(i - 1); else if (e.key === "Home") go(0); else if (e.key === "End") go(rows.length - 1);
    });
    node.addEventListener("scroll", () => { if (node.isConnected) p.view.scroll = node.scrollTop; }); // a scroll due for a list already swapped out (page view) never overwrites the place kept (L5)
    return { node, first: rows[at] || null, rows };
  }
  /** The page view (§7.2): the content swaps in place, no motion. */
  function showPage(p, x) {
    const v = p.view, list = v.inner.querySelector(".site-list");
    v.scroll = list?.scrollTop || 0;
    v.at = Math.max(0, [...(list?.querySelectorAll(".site-row") || [])].findIndex((r) => r.dataset.url === x.url));
    v.mode = "page"; v.page = x;
    const last = keptPages(p).length === 1;
    const backBtn = h("button", { type: "button", class: "web-close web-back", "aria-label": SITE_WORDS.back, title: SITE_WORDS.backTitle, onclick: () => back(p) }, icon("arrow-left"));
    const text = h("div", { class: "web-text", tabindex: "0", role: "region", "aria-label": SITE_WORDS.textLabel }, x.text);
    const rm = btn(SITE_WORDS.removePage, () => { back(p, false); removePage(p, x); }, last ? { "aria-disabled": "true", title: SITE_WORDS.lastPage } : {});
    v.inner.replaceChildren(head(p, x.title || pathOf(x.url), x.url, backBtn),
      x.hidden === true ? h("p", { class: "web-hidden" }, "Some text on this page is hidden from view, so Claudesign left it out.") : null,
      text,
      x.cut ? h("p", { class: "web-cut" }, x.cut === "bytes" ? ctx.cutBytes : SITE_WORDS.cut) : null,
      h("footer", { class: "web-foot" }, h("span", { class: "web-count" }, ctx.count(x.chars, x.cut)), h("span", { class: "web-acts" }, rm)));
    text.focus({ preventScroll: true });
  }
  /** Back to the list at the scroll it had, the focus on that row (L5). */
  function back(p, focus = true) {
    const v = p.view;
    v.mode = "list"; v.page = null;
    const first = drawList(p);
    if (focus) first?.focus({ preventScroll: true });
  }
  /** Remove one page (§7.3): it moves to Left out as “Removed”; the chip and the footer follow; the focus to the next read row. */
  function removePage(p, x) {
    const kept = keptPages(p);
    if (kept.length <= 1 || x.out) return;
    const i = kept.indexOf(x);
    x.out = true;
    p.view.at = Math.max(0, Math.min(i, kept.length - 2)); // the next read row, else the previous one
    paint(p);
    if (ctx.cardFor() === p) drawList(p)?.focus({ preventScroll: true });
  }
  /** Add back (§7.3): to its place among the read rows, the focus on it. */
  function addBack(p, x) {
    if (!x.out) return;
    delete x.out;
    p.view.at = keptPages(p).indexOf(x);
    paint(p);
    if (ctx.cardFor() === p) drawList(p)?.focus({ preventScroll: true });
  }

  /** The pill in the designer’s message (§6), from what the chat keeps (siteShown, or the server’s kept form). */
  function pill(s) {
    if (!s || typeof s !== "object" || typeof s.address !== "string") return null;
    const host = s.host || (() => { try { return new URL(s.address).hostname.replace(/^www\./i, ""); } catch { return s.address; } })();
    if (s.read === false) return h("span", { class: "file web-pill site", title: `${s.address}\n${siteReason(s.reason, host, null, ctx.base).long}` }, icon("info", { size: 12 }), h("span", { class: "name" }, `${host} · not read`));
    const list = (Array.isArray(s.pages) ? s.pages : []).slice(0, SITE_LIMITS.pages);
    return h("span", { class: "file web-pill site", title: `Website: ${s.address}\n${pagesWord(list.length)}: ${list.map((x) => x?.title || pathOf(x?.address)).join("; ")}` },
      icon("globe", { size: 12 }), h("span", { class: "name" }, `${host} · ${pagesWord(list.length)}`));
  }

  return { make, paint, read, stop, open, pill, removePage, addBack, showPage, back };
}

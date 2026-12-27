// “Make a picture…”: a picture made with ChatGPT through Codex from the designer’s words and at most one reference, kept in the
// file’s own assets/ and shown as a card in the file’s chat. The server’s side is /api/picture, /api/picture/remove
// and /api/picture/restore (dev-server.mjs, picture-make.mjs, picture-remove.mjs).
//
// Why a module of its own beside web-research.js: a picture shares the composer’s “+” menu and its chips row with the web
// items, but it is not one (no “3 of 3”, nothing goes with a request) and it runs beside a request, never in its place: it never
// takes the composer’s one request (ask.busy) and its pending message carries no `stop`, so Send never becomes Stop for it (§4,
// F15 narrowed, A4). Its Stop is `pictureStop`, on its own line under the block (B1).
//
// What it holds: the menu row’s off reasons (§1), the field with its reference row and its cost line (§2), the run (one block in
// the chat, Canvas’s chat-kit, B2–B4), the card (§5) with its press words and its Remove and Put back (§5.4), and the card’s
// saved form (A5). What it asks of the canvas (a target, the selected layer’s picture, Use on, Add as a new layer, the file’s
// history) goes through `deps.canvas`, which app.js gives: the canvas’s own rules stay there.
//
// Importing it does nothing; the checks and the words are plain functions, so a check reads them in Node.

import { icon } from "./icons.js";
import { spinner, whileBusy, SHOW_AFTER, SHOWN_AT_LEAST, enterActs, realPress } from "./busy.js";
import { viewRect } from "./view-rect.js";
import { modelState } from "./model-state.js";
import { wordsFor, sayFor } from "./model-words.mjs";
import { heldByText } from "./strip-code.mjs";
import { PICTURE_NAME_SOURCE, bareToAsset } from "./picture-path.mjs";

/** The limits the page knows (picture-make.mjs PICTURE_MAKE): words up to 1,000, their count drawn from 900; one reference of
 *  10 MB; a busy refusal holds the row off 30 s (§1); the alt is the words cut at 80 (§5); the card’s rise, with room (RISE_MS). */
export const PICTURE = Object.freeze({ words: 1000, countFrom: 900, reference: 10 * 1024 * 1024, busyHold: 30000, alt: 80 });
export const RISE_MS = 200;

// ── The words (§1, §2, §4, §5, §6; W1, W4) ──────────────────────────────────────────────────────────────────────────────────
export const ROW = "Make a picture…";
/** The “+” menu and button of a design file’s chat, which has the picture row (§1; ux gap note, C). */
export const MENU_LABEL = "Add files, something from the web or a picture"; // spec-web-one-row.md §1.1: one row to the web, PLUS_WORDS.label
export const PLUS_WORDS = Object.freeze({ title: "Attach files, add something from the web or make a picture", label: "Add files, something from the web or a picture" });
export const LEAD = "Making a picture uses ChatGPT through Codex.";
const cutAt = (v, n) => { const ch = [...String(v ?? "")]; return ch.length > n ? `${ch.slice(0, n - 1).join("")}…` : ch.join(""); };
export const OFF_WORDS = Object.freeze({
  offline: "Claudesign needs a network to make a picture.", // after C3’s offline line (model-words.mjs), its single source
  key: `${LEAD} ChatGPT is signed in with a key, so it can’t make pictures on your plan.`,
  mine: "A picture is being made. Wait for it to finish, or stop it in its block.",
  busyFor: (file) => `A picture is being made for “${cutAt(file, 28)}”. Wait for it to finish, or stop it there.`,
  busyElsewhere: "A picture is being made elsewhere in Claudesign. Try again when it’s done.",
});
export const FIELD_WORDS = Object.freeze({
  label: "What the picture should show", placeholder: "Describe the picture",
  hint: "Enter makes the picture. Only these words and the reference are sent.",
  hintTitle: "Enter makes the picture with ChatGPT through Codex. Only these words and the reference are sent: nothing else from your file or design system.",
  cost: "Uses your ChatGPT plan; a picture takes several times what a message does.",
  checking: "Checking this version of Codex first. It happens once and takes up to a minute.",
  choose: "Choose a reference…", orDrop: "or drop a picture here", chooseShort: "Choose…",
  offer: (name) => `Use “${name}” as a reference`,
  offerSvg: "An SVG can’t be a reference. A reference can be PNG, JPG, GIF or WebP.",
  removeRef: (name) => `Remove the reference “${name}”`, removeTitle: "Remove",
  dropHere: "Drop to use it as the reference",
  replaced: (now, was) => `${now} replaced ${was}.`,
  onlyOne: (name) => `Only one reference can go with a picture. ${name} was taken.`,
  lost: "Choose the reference again: it isn’t kept after Claudesign reloads.",
  tooLong: (n) => `A description can be up to 1,000 characters. This one has ${n}.`,
  code: "A description can’t hold code. Describe it in plain words.",
  noAnswer: "Claudesign couldn’t be reached, so nothing was made. Try again once Claudesign is running.",
});
export const BLOCK_WORDS = Object.freeze({
  making: "Making the picture", checking: "Checking the picture",
  wait: "This usually takes about a minute or two.",
  stop: "Stop", stopLabel: "Stop making the picture", stopTitle: "Stop making the picture. Nothing is kept.",
  stopped: "Stopped before the picture came back. Nothing was kept.",
  restarted: "Claudesign stopped while this was running.",
  // A run’s card read from the server (ux §12.2): its run lost with Baker (a quit, a crash), or alive in another window.
  unfinished: "Claudesign stopped before this picture came back, so nothing was kept.",
  elsewhere: "A picture is being made for this file in another window.",
  tryAgain: "Try again",
  ready: "The picture is ready.", readyIn: (file) => `The picture for “${file}” is ready in its chat.`, show: "Show", open: "Open",
  // What the server says when its answer has no sentence (it always has one): MAKE_SAID.failed, the general sentence that is true.
  failed: "ChatGPT couldn’t make the picture, and Claudesign can’t tell why. Your plan may not include pictures or may have none left for now, or ChatGPT may have declined this one. Nothing was kept.",
});
export const CARD_WORDS = Object.freeze({
  kicker: "Picture", withRef: (name) => `With “${name}” as the reference`,
  seeThrough: "Parts of this picture are see-through, like glass. On a dark background, the background shows through them.",
  more: "More actions",
  remove: "Remove", removeLabel: "Remove this picture from the file", removeTitle: "Removes this picture from the file. You can put it back for 7 days.",
  keep: "Keep only", kept: "Kept in this file. It stays here in the chat.", keptTitle: "It’s kept in this file.",
  add: "Add as a new layer", addedTo: (screen) => `Added to “${screen}”.`, addedFrame: "Added as a new frame.",
  useOn: "Use on “", useOnEnd: "”", useOnLayer: "Use on layer", useLabel: (name) => `Use the picture on “${name}”`, used: (name) => `Used on “${name}”.`,
  // A1 (coordinator, 2026-12-24, ux option a): Use on writes only an img or a picture until image fills are built.
  box: "Pictures can’t fill a box yet. Add it as a new layer instead.",
  gone: (name) => `“${name}” isn’t in this file any more.`, goneUnnamed: "This layer isn’t in this file any more.",
  part: (name, component) => `“${name}” is part of ${component} now. Change it on ${component}.`,
  cant: (name) => `“${name}” can’t take a picture now.`,
  play: "Leave Play to use the picture.", comments: "Switch to Select (V) to use the picture.",
  missing: "This picture isn’t in the file any more.",
  removedLine: "Removed from this file.", removed: "Removed.", putBack: "Put back", putBackSaid: "Put back.",
  backLabel: "Put this picture back in the file", backTitle: "Puts the picture back in this file, as it was.",
  notKept: "This picture can’t be brought back any more.",
  toast: "Picture removed.", undo: "Undo",
  noCheck: "Claudesign couldn’t check where this picture is used, so it was kept.",
  removeStep: "Remove a picture", backStep: "Put back a picture",
  took: (t) => `Took ${t}`, // §5’s words for the chat’s quiet line (a research answer says “Worked for”, runNote)
});
/** The failures after the block started that may pass on a second try: they end with Try again (§6’s column). */
/** A failed run card’s words after a reload (ux §6; the server’s MAKE_SAID, picture-make.mjs, which the page can’t import: it reads
 *  zlib). The card keeps no size, so “too big” is said without its number, in ux’s words (§12.3). */
export const ENDED_SAID = Object.freeze({
  timeout: "It took longer than 5 minutes, so Claudesign stopped it. Nothing was kept.",
  "no-picture": "ChatGPT finished without a picture. Nothing was kept.",
  "many-pictures": "ChatGPT made more than one picture, so none was kept.",
  "not-picture": "What came back isn’t a picture Claudesign can use, so nothing was kept.",
  "too-big": "The picture came back larger than 10 MB, so it wasn’t kept.", // ux §12.3: the card keeps no size
  "usage-limit": "Your ChatGPT plan has no allowance left for pictures right now. Try again later.",
  gone: "This file was deleted or moved before the picture came back, so it wasn’t kept.",
});
export const endedSaid = (reason) => (typeof reason === "string" && Object.hasOwn(ENDED_SAID, reason) ? ENDED_SAID[reason] : BLOCK_WORDS.failed);
export const TRY_AGAIN = new Set(["usage-limit", "timeout", "no-picture", "many-pictures", "not-picture", "too-big", "failed"]);

// ── Pure parts ────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A file’s name as the designer is told it (pictures.mjs shownName): no control or direction characters, cut at 80. */
export const shownName = (original) => { const clean = [...String(original ?? "").replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim()]; return clean.length ? clean.slice(0, 80).join("") : "This file"; };
const megabytes = (bytes) => String(Math.ceil((bytes / (1024 * 1024)) * 10) / 10);
/** A reference refused (§2.2), by the server’s reason names. */
export function refWords(reason, name, bytes = 0) {
  const n = shownName(name);
  if (reason === "ref-svg") return `${n} is an SVG. A reference can be PNG, JPG, GIF or WebP.`;
  if (reason === "ref-size") return `${n} is ${megabytes(bytes)} MB. A reference can be up to 10 MB.`;
  if (reason === "ref-unreadable") return `${n} couldn’t be read. Choose it again.`;
  return `${n} isn’t a picture. A reference can be PNG, JPG, GIF or WebP.`;
}
/** What a reference’s bytes are, as the server reads them (picture-make.mjs referenceBytes): { kind } for a PNG, JPG, GIF or
 *  WebP; { reason } else: an SVG whatever it holds, anything else, or over 10 MB. By the bytes, never the name. */
export function sniff(bytes, size = bytes?.length ?? 0) {
  if (size > PICTURE.reference) return { reason: "ref-size", bytes: size };
  const b = bytes instanceof Uint8Array ? bytes : null;
  if (!b || !b.length) return { reason: "ref-type", bytes: 0 };
  const at = (list, o = 0) => list.every((x, i) => b[o + i] === x), ascii = (t, o = 0) => at([...t].map((c) => c.charCodeAt(0)), o);
  if (at([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { kind: "png" };
  if (at([0xff, 0xd8, 0xff])) return { kind: "jpg" };
  if (ascii("GIF87a") || ascii("GIF89a")) return { kind: "gif" };
  if (b.length >= 12 && ascii("RIFF") && ascii("WEBP", 8)) return { kind: "webp" };
  let head = "", text = "";
  for (let i = 0; i < Math.min(b.length, 4096); i++) head += String.fromCharCode(b[i]);
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch {}
  return /<svg[\s>]/i.test(head) || /<svg[\s>]/.test(text) ? { reason: "ref-svg" } : { reason: "ref-type", bytes: size }; // as the server: its head read as latin1, or the whole as UTF-8
}
export const TYPES = Object.freeze({ png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp" });
/** The words as the server reads them (picture-make.mjs checkWords): line breaks as \n, control characters as spaces, trimmed. */
export const normalWords = (raw) => String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, " ").trim();
/** null: nothing to do (empty); { refused: "too-long", count } or { refused: "code" }; or { words }. #39’s text rule (D11, D12). */
export function checkWords(raw) {
  const w = normalWords(raw);
  if (!w) return null;
  if (w.length > PICTURE.words) return { refused: "too-long", count: w.length };
  if (heldByText(w)) return { refused: "code" };
  return { words: w };
}
/** The count at row 3’s right (§2): from 900 characters, “934 of 1,000”; nothing below. */
export const countOf = (n) => (n >= PICTURE.countFrom ? `${n.toLocaleString("en-US")} of 1,000` : "");
/** The picture’s alt (§5): the words, cut at 80 at a word, with “…”. */
export function altOf(words) {
  const w = String(words ?? "").replace(/\s+/g, " ").trim();
  if (w.length <= PICTURE.alt) return w;
  const part = w.slice(0, PICTURE.alt - 1), at = part.lastIndexOf(" ");
  return `${(at >= 20 ? part.slice(0, at) : part).replace(/[\s,.;:–—-]+$/, "")}…`;
}
const NAME = new RegExp(`^${PICTURE_NAME_SOURCE}$`), ASSET = new RegExp(`^/_asset/(${PICTURE_NAME_SOURCE})$`);
/** A run card’s id as the server writes it, in the chat’s grammar (dev-server.mjs CHAT_ID, its long form). */
const CARD_ID = /^[a-z][a-z0-9]{9,23}$/;
/** A file’s own picture’s address (/_asset/<name>), and back. */
export const assetSrc = (name) => `/_asset/${name}`;
export const assetName = (src) => ASSET.exec(String(src ?? "").trim())?.[1] || null;
/** A target the server takes (dev-server.mjs PICTURE_CARD_RULES): a screen’s or a frame’s file and a well-formed layer id. */
const STATE_FILE = /^\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*--[a-z0-9]+(?:-[a-z0-9]+)*\.html$/, FRAME_FILE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.html$/, LAYER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
export const targetOk = (t) => !!t && typeof t.file === "string" && (STATE_FILE.test(t.file) || FRAME_FILE.test(t.file)) && typeof t.layer === "string" && LAYER_ID.test(t.layer);

/** Why the menu row is off now (§1), the first that holds, as { rank, why }; null when it is on. Unknown or still checking turns
 *  nothing off. From the state: models off, offline, Codex not installed or signed out, signed in with a key (programs.codex, its
 *  `sites` reading of Codex’s own check, or the codex-cli provider’s entry); then this page’s own picture (mine), then a busy
 *  refusal from the server held for 30 s (busy: its sentence). */
export function pictureOff(state, { mine = false, busy = null } = {}) {
  const codex = state?.programs?.codex, entry = (state?.providers || []).find((p) => p?.type === "codex-cli");
  const reasons = [codex?.reason, codex?.sites?.reason, entry?.reason].filter((r) => typeof r === "string");
  const off = reasons.includes("models-off") || state?.programs?.["claude-code"]?.reason === "models-off" || (state?.providers || []).some((p) => p?.reason === "models-off");
  if (off) return { rank: 1, why: sayFor("models-off") };
  if (state?.network?.status === "offline") return { rank: 2, why: `${wordsFor("offline").line} ${OFF_WORDS.offline}` };
  const codexOff = reasons.find((r) => r === "codex-not-installed" || r === "codex-signed-out");
  if (codexOff) return { rank: 3, why: `${LEAD} ${wordsFor(codexOff).line}` };
  if (reasons.includes("codex-key-account")) return { rank: 4, why: OFF_WORDS.key };
  if (mine) return { rank: 5, why: OFF_WORDS.mine };
  if (busy) return { rank: 6, why: busy };
  return null;
}
/** A picture-busy refusal’s sentence (§1): for that file, when the server names it to this person; else elsewhere. */
export const busyWords = (busy) => (busy && typeof busy.file === "string" && busy.file.trim() ? OFF_WORDS.busyFor(busy.file.trim()) : OFF_WORDS.busyElsewhere);

/** A picture card as a chat keeps it: exactly the server’s pictureMessage form (picture-make.mjs), with no id (chatItem adds it).
 *  `removed` is left out: the server sets and clears it (Remove, Put back), and the page never writes a card the server holds
 *  (keptBy "server", chatPut), so a put never takes it away (A5; dev-server.mjs chatMerge replaces a message whole). */
export const keptOf = (m) => ({ role: "model", kind: "picture", text: "", words: m.words,
  ...(typeof m.status === "string" && typeof m.run === "string" // a run’s card as the server wrote it (ux §12.2): no picture
    ? { status: m.status, run: m.run, ...(m.status === "failed" && typeof m.reason === "string" && { reason: m.reason }) }
    : { picture: { name: m.picture?.name, width: m.picture?.width, height: m.picture?.height, seeThrough: m.picture?.seeThrough === true } }),
  ...(typeof m.reference === "string" && m.reference.trim() && { reference: shownName(m.reference).slice(0, 120) }),
  ...(targetOk(m.target) && { target: { file: m.target.file, layer: m.target.layer } }),
  ...(Number.isFinite(m.worked) && m.worked >= 0 && m.worked < 864e5 && { worked: Math.round(m.worked) }),
  ...(typeof m.at === "string" && m.at && { at: m.at }) });
/** A layer’s name cut to the glyph in its span (V2, ux §5.6): the longest start of it that fits, its end’s spaces dropped, then “…”,
 *  so the span is as wide as its words and no gap is left before the closing ”. CSS’s own ellipsis leaves the rest of the box
 *  empty after the last glyph that fits. The whole name stays in the button’s title and accessible name. Measured with a range on
 *  the text, in the same units as the span’s box whatever the engine’s zoom; nothing is cut while the span isn’t laid out. */
export function fitName(span, whole) {
  if (span.textContent !== whole) span.textContent = whole;
  if (!whole || !span.isConnected || !(span.clientWidth > 0) || span.scrollWidth <= span.clientWidth) return;
  const room = span.getBoundingClientRect().width, text = span.firstChild, chars = [...whole], range = document.createRange();
  const fits = (n) => { text.data = chars.slice(0, n).join("").trimEnd() + "…"; range.selectNodeContents(text); return range.getBoundingClientRect().width <= room + 0.01; };
  let lo = 0, hi = chars.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(mid)) lo = mid; else hi = mid - 1; }
  text.data = chars.slice(0, lo).join("").trimEnd() + "…";
}
/** The server’s answer as the card takes it, or null when it isn’t one. */
export function answerOf(out) {
  const p = out?.picture, size = (n) => Number.isInteger(n) && n >= 1 && n <= 16384;
  if (!p || typeof p.name !== "string" || !NAME.test(p.name) || !size(p.width) || !size(p.height)) return null;
  return { picture: { name: p.name, width: p.width, height: p.height, seeThrough: p.seeThrough === true }, card: typeof out.card?.id === "string" && out.card.id ? out.card.id : null,
    worked: Number.isFinite(out.worked) && out.worked >= 0 ? Math.round(out.worked) : null };
}

// ── One composer’s pictures ─────────────────────────────────────────────────────────────────────────────────────────────
/** deps: { h, kit (the chat’s chatKit), post(url, body, signal, onProgress) → Response, id, button() → the “+”, focusText(),
 *  changed() → the chips row is drawn again, notify(text, hint, action, title), about() → { flow }, duration(ms) → “1m 12s”
 *  (chat-kit.js’s, passed in so this module stays free of chat-kit’s clock for a Node check),
 *  host: { begin(m, where) → the message as kept in the chat, redraw(m), end(m) },
 *  canvas: { target() → { file, layer, name } | null, offer() → { src, name } | null, useOff(m) → { name, why } | null,
 *    placeOff() → why | null, use(m) → { said, step } | { why }, add(m) → Promise<{ said, step } | { why }>, live(step),
 *    unsaved() → [{ file, html }], push(step), undoTop(step) → whether it was the newest step and was undone } }. */
export function makePicture(deps) {
  const { h } = deps, host = deps.host || {}, canvas = deps.canvas || {};
  const cards = new Map(); // m → its card, painted in place, so its buttons keep the keyboard across the chat’s redraw
  const stops = new WeakMap(), retries = new WeakMap(), ids = new WeakMap(), others = new WeakMap(); // others: another window’s run card → the block drawn for it
  let fieldOpen = false, wait = null, runs = 0, idN = 0, running = null, busyHold = null;
  let unbegun = null; // { m, flow }: the run the server accepted, until its block is in the chat (the field's spinner holds it up to 300 ms)
  let ref = null, lostRef = false, dragging = false, invalid = false, noteKept = false, hinted = null;
  // The composer’s place now, one a file (as web-research.js): words that wait for the server, and a reference still being read, end in
  // the place they began in, put away with that file (putAway) when another is in front.
  let seat = {};
  const waiting = () => wait?.seat === seat;
  const wordsId = (m) => ids.get(m) || ids.set(m, `${deps.id}-picture-w-${++idN}`).get(m);

  // ── The field (§2): one block, kept while it is open ─────────────────────────────────────────────────────────────────────
  const hintId = `${deps.id}-picture-hint`, costId = `${deps.id}-picture-cost`;
  const input = h("input", { type: "text", class: "picture-words", autocomplete: "off", spellcheck: "true", autocapitalize: "sentences",
    placeholder: FIELD_WORDS.placeholder, "aria-label": FIELD_WORDS.label, "aria-describedby": `${hintId} ${costId}` });
  const ico = h("span", { class: "web-ico" }, icon("image"));
  const cancel = h("button", { type: "button", class: "web-cancel", "aria-label": "Cancel", title: "Cancel (Esc)", onclick: () => closeField(true) }, icon("close", { size: 12 }));
  const box = h("div", { class: "web-box" }, ico, input, cancel);
  const refRow = h("div", { class: "picture-ref" });
  const hintText = h("span", { class: "text" }), count = h("span", { class: "web-qcount" });
  const hint = h("div", { class: "web-hint", id: hintId, "aria-live": "polite" });
  const cost = h("p", { class: "picture-cost", id: costId }, FIELD_WORDS.cost);
  const chooser = h("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp", hidden: true, tabindex: "-1", "aria-hidden": "true" });
  const block = h("div", { class: "web-field picture" }, box, refRow, hint, cost, chooser);

  /** Row 3: the rest hint, a reason (the info icon, the box marked), or a note (the checking line, a replaced reference). */
  function showHint(reason = null, note = null) {
    invalid = !!reason; noteKept = !!note && !reason; hinted = reason;
    box.classList.toggle("invalid", invalid);
    if (reason) { input.setAttribute("aria-invalid", "true"); hintText.textContent = reason; hint.title = reason; hint.replaceChildren(icon("info", { size: 12 }), hintText, count); }
    else { input.removeAttribute("aria-invalid"); hintText.textContent = note || FIELD_WORDS.hint; hint.title = note || FIELD_WORDS.hintTitle; hint.replaceChildren(hintText, count); }
    paintCount();
  }
  function paintCount() { const t = countOf(normalWords(input.value).length); if (count.textContent !== t) count.textContent = t; }
  showHint();
  input.addEventListener("input", () => { if (invalid || noteKept) showHint(); else paintCount(); });
  input.addEventListener("keydown", (e) => {
    if (e.isComposing) return; // the input method’s own key: it ends the word
    // Enter stops at the field: it never submits the composer’s form, and no canvas key fires (C5). It acts as the chat’s does
    // (enterActs: the word kept whole, then once), and a held Enter acts once.
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); if (enterActs(e) && !e.repeat && realPress(e)) enter(); } // a picture spends the ChatGPT plan: a person’s key only, as the chat’s Enter
  });
  block.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); closeField(true); } });
  input.addEventListener("paste", (e) => {
    const files = [...(e.clipboardData?.files || [])];
    if (!files.length) return; // text pastes as text
    e.preventDefault(); e.stopPropagation();
    take(files);
  });
  const leave = () => setTimeout(() => { if (fieldOpen && !waiting() && !input.value.trim() && !ref && !block.contains(globalThis.document?.activeElement)) closeField(false); }, 0);
  block.addEventListener("focusout", leave);
  chooser.addEventListener("change", () => { const files = [...(chooser.files || [])]; chooser.value = ""; if (files.length) take(files); });
  // A file dragged over the block (§2): the box outlined, row 2 says where it goes. The composer’s own drop (attach) never sees it.
  const files = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  for (const type of ["dragenter", "dragover"]) block.addEventListener(type, (e) => { if (!files(e) || waiting()) return; e.preventDefault(); e.stopPropagation(); if (!dragging) { dragging = true; paintRef(); } });
  block.addEventListener("dragleave", (e) => { if (dragging && !block.contains(e.relatedTarget)) { dragging = false; paintRef(); } });
  block.addEventListener("drop", (e) => { if (!files(e)) return; e.preventDefault(); e.stopPropagation(); dragging = false; paintRef(); if (!waiting()) take([...(e.dataTransfer?.files || [])]); });

  // ── Row 2, the reference (§2): nothing, the selected layer’s picture offered, or the one chosen ──────────────────────────────
  const quiet = (label, run, extra = {}) => { const b = h("button", { type: "button", class: "quiet picture-ref-btn", ...extra, onclick: () => { if (waiting() || b.getAttribute("aria-disabled") === "true") return; run(); } }, ...label); return b; };
  let refKey = "";
  function offerNow() {
    const o = canvas.offer?.(), asset = o && assetName(bareToAsset(o.src)); // assets/<name> as written is the same picture (picture-path.mjs)
    return asset ? { asset, name: o.name || shownName(asset), svg: /\.svg$/.test(asset) } : null;
  }
  function paintRef(force = false) {
    const offer = ref ? null : offerNow();
    const key = JSON.stringify([dragging, ref && [ref.asset, ref.name], offer, lostRef, waiting()]);
    if (key === refKey && !force) return;
    refKey = key;
    const had = block.contains(globalThis.document?.activeElement) && refRow.contains(globalThis.document?.activeElement);
    const off = waiting() ? { "aria-disabled": "true" } : {};
    let kids;
    if (dragging) kids = [h("span", { class: "picture-ref-note" }, FIELD_WORDS.dropHere)];
    else if (ref) {
      const x = h("button", { type: "button", class: "web-remove", "aria-label": FIELD_WORDS.removeRef(ref.name), title: FIELD_WORDS.removeTitle, ...off,
        onclick: () => { if (waiting()) return; ref = null; paintRef(); refRow.querySelector("button")?.focus(); } }, icon("close", { size: 12 }));
      kids = [h("span", { class: "file picture-chip" }, h("img", { src: ref.thumb, alt: "" }), h("span", { class: "name", title: ref.name }, ref.name), x)];
    } else if (offer) {
      const svg = offer.svg ? { "aria-disabled": "true", title: FIELD_WORDS.offerSvg } : { title: offer.name };
      kids = [quiet([h("img", { class: "picture-thumb", src: assetSrc(offer.asset), alt: "" }), h("span", { class: "picture-offer" }, "Use “", h("span", { class: "picture-name" }, offer.name), "” as a reference")],
        () => use({ asset: offer.asset, name: offer.name, thumb: assetSrc(offer.asset) }), { ...svg, ...off, "aria-label": FIELD_WORDS.offer(offer.name) }),
        quiet([FIELD_WORDS.chooseShort], () => chooser.click(), off)];
    } else if (lostRef) kids = [h("span", { class: "picture-ref-note" }, FIELD_WORDS.lost), quiet([FIELD_WORDS.chooseShort], () => chooser.click(), off)];
    else kids = [quiet([icon("attach", { size: 12 }), FIELD_WORDS.choose], () => chooser.click(), off), h("span", { class: "picture-ref-note" }, FIELD_WORDS.orDrop)];
    refRow.replaceChildren(...kids);
    box.classList.toggle("drop", dragging);
    if (had && !refRow.contains(globalThis.document?.activeElement)) refRow.querySelector("button")?.focus();
  }
  /** One reference chosen (§2): it replaces the one before, said in row 3. */
  function use(next) {
    const was = ref;
    ref = next; lostRef = false;
    paintRef();
    if (was && was.name !== next.name) showHint(null, FIELD_WORDS.replaced(next.name, was.name));
    else showHint();
  }
  /** Files dropped, pasted or chosen: the first picture is taken, by its bytes (§2.2); several, and row 3 says which was taken. */
  async function take(list) {
    const pictures = list.filter(Boolean);
    if (!pictures.length) return;
    const mine = seat;
    let taken = null, refused = null;
    for (const f of pictures) {
      const name = shownName(f.name || "");
      if (f.size > PICTURE.reference) { refused ||= refWords("ref-size", name, f.size); continue; }
      let bytes = null;
      try { bytes = new Uint8Array(await f.arrayBuffer()); } catch { refused ||= refWords("ref-unreadable", name); continue; }
      const got = sniff(bytes, f.size);
      if (got.reason) { refused ||= refWords(got.reason, name, got.bytes); continue; }
      taken = { name, base64: base64Of(bytes), type: TYPES[got.kind] };
      taken.thumb = `data:${taken.type};base64,${taken.base64}`;
      break;
    }
    if (mine !== seat) { if (mine.open) Object.assign(mine, taken ? { ref: taken, lostRef: false, why: null } : { why: refused }); return; } // read while another file came in front: it is its own file’s
    if (!fieldOpen) return;
    if (!taken) { showHint(refused); return; } // the refused file is not taken; the reason holds until the next input or choice
    use(taken);
    if (pictures.length > 1) showHint(null, FIELD_WORDS.onlyOne(taken.name));
  }
  const base64Of = (bytes) => { let s = ""; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

  /** Opens the field (§2): focus in the input. `again`: Try again’s words and reference (§6), never run by itself. */
  function openField(again = null) {
    if (!fieldOpen) { fieldOpen = true; input.value = ""; ref = null; lostRef = false; showHint(); deps.changed(); }
    if (again) { input.value = again.words || ""; ref = again.ref || null; lostRef = !again.ref && !!again.lost; showHint(); }
    paintRef(true);
    input.focus();
  }
  /** Esc, Cancel, or the field left empty: closed with nothing sent. While it waits for the server, the post is given up. */
  function closeField(back) {
    if (!fieldOpen) return;
    if (waiting()) { wait.ctrl.abort(); endWait(); }
    fieldOpen = false; input.value = ""; ref = null; lostRef = false; dragging = false; showHint();
    deps.changed();
    if (back) deps.button()?.focus();
  }
  function enter() {
    if (waiting() || invalid) return; // waiting (F5); a reason holds until the next input or choice (§2.1)
    const got = checkWords(input.value);
    if (!got) return; // empty: nothing happens
    const off = got.refused ? null : pictureOff(modelState(), { mine: !!running, busy: busyNow() });
    const why = got.refused === "too-long" ? FIELD_WORDS.tooLong(got.count) : got.refused === "code" ? FIELD_WORDS.code : off?.why || null;
    if (why) { showHint(why); input.select(); return; } // the field keeps its text, selected, and the focus
    const t = canvas.target?.() || null;
    make(got.words, ref, deps.about?.(), targetOk(t) ? t : null);
  }
  // ── Busy on the field (F5): nothing before 180 ms, then the spinner in the icon’s place for at least 300 ms ──────────────────
  function startWait(ctrl) {
    wait = { ctrl, seat, shownAt: 0, timer: setTimeout(() => { if (wait?.ctrl === ctrl) { wait.shownAt = performance.now(); paintWait(); } }, SHOW_AFTER) };
    paintWait();
  }
  /** The field as it stands: busy while the words waiting are the ones in it. */
  function paintWait() {
    const on = waiting(), spin = on && !!wait.shownAt;
    input.readOnly = on;
    if (on) block.setAttribute("aria-busy", "true"); else block.removeAttribute("aria-busy");
    if (spin !== (ico.dataset.is === "spin")) { ico.dataset.is = spin ? "spin" : "image"; ico.replaceChildren(spin ? spinner() : icon("image")); }
    paintRef();
  }
  async function waitShown() { for (let left; wait?.shownAt && (left = wait.shownAt + SHOWN_AT_LEAST - performance.now()) > 0;) await new Promise((r) => setTimeout(r, left)); }
  function endWait() { if (!wait) return; clearTimeout(wait.timer); wait = null; paintWait(); }
  /** A busy refusal holds the row off with its sentence until the next menu open after 30 s (§1). */
  function busyNow() { if (busyHold && Date.now() >= busyHold.until) busyHold = null; return busyHold?.why || null; }

  // ── The run (§4): one block in the chat it was typed in, beside any request (F15 narrowed) ─────────────────────────────────
  // ui: a Make card’s press (item 5, spec-web-one-row.md §2), in place of the field: { begun(ctrl) (Not now gives up the start with
  // it), accepted(), refused(why), cancelled(), note(words) }. Its busy is the card’s own button’s; the block has no bubble of its
  // own, since the words are already in the chat (m.offered).
  async function make(words, reference, where, target, ui = null) {
    const run = ++runs, ctrl = new AbortController(), mine = seat; // mine: the place the words were typed in, whichever file is in front by then
    if (ui) ui.begun?.(ctrl); else startWait(ctrl);
    let begun = false, accepting = null, finish = null, checking = false;
    const m = { role: "model", kind: "picture", text: "", words, ...(ui && { offered: true }), ...(reference && { reference: reference.name, refThumb: reference.thumb }),
      ...(target && { target: { file: target.file, layer: target.layer }, targetName: target.name || "" }),
      ref: reference, steps: [], pending: true, since: Date.now(), keptBy: "none", done: new Promise((r) => { finish = r; }) };
    // Its own Stop, never `stop` (Send’s): Send stays Send, and the prompt’s Stop never ends a picture (A4, §4).
    if (ui?.labelId) ids.set(m, ui.labelId); // its card is named by the Make card’s words, as by a bubble’s
    m.pictureStop = (why = "stopped") => { if (!m.pending) return; m.stopping = true; m.stopWhy = why; ctrl.abort(); if (begun) host.redraw?.(m); };
    running = m;
    const accept = () => accepting ||= (async () => {
      await waitShown();
      if (run !== runs || ctrl.signal.aborted) return;
      endWait();
      const here = !ui && mine === seat;
      if (ui) ui.accepted?.(); else if (here) { fieldOpen = false; input.value = ""; ref = null; lostRef = false; showHint(); } else Object.assign(mine, { open: false, text: "", ref: null, lostRef: false, why: null });
      m.since = Date.now();
      m.steps = [{ kind: "picture", label: BLOCK_WORDS.making, status: "active" }];
      host.begin?.(m, where);
      begun = true; unbegun = null;
      deps.changed();
      if (here) deps.focusText();
    })();
    /** “Checking the picture” after “Making the picture” (§4), once: true when it was added now. Also at the end, so an answer
     *  that settles before the line’s own turn still keeps the row. */
    const checkingRow = () => {
      if (m.steps.some((s) => s.label === BLOCK_WORDS.checking)) return false;
      for (const s of m.steps) if (s.status === "active") s.status = "done";
      m.steps.push({ kind: "picture", label: BLOCK_WORDS.checking, status: "active" });
      return true;
    };
    const progress = (p) => {
      if (!p || typeof p !== "object") return;
      if (p.step === "checking-codex") { if (!accepting && ui) ui.note?.(FIELD_WORDS.checking); else if (!accepting && mine === seat && fieldOpen) showHint(null, FIELD_WORDS.checking); return; } // in the field, or the Make card’s status line, before the block (§11)
      if (p.accepted === true && typeof p.card === "string" && CARD_ID.test(p.card) && !m.id) { m.id = p.card; m.keptBy = "server"; } // the run’s card, written by the server from now on (§12.2): a chat reread holds it as this block, and the page never writes it (A5, F15)
      if (p.accepted === true || p.step === "making") { unbegun ||= { m, flow: where?.flow }; return void accept().catch(() => {}); } // a quit asks about it from here (§12.1); a fault is taken below
      if (p.step === "checking") { checking = true; accept().catch(() => {}).then(() => { if (begun && m.pending && checkingRow()) host.redraw?.(m); }); }
    };
    const body = { flow: where?.flow, words, ...(reference && { reference: reference.asset ? { asset: reference.asset } : { name: reference.name, base64: reference.base64 } }), ...(target && { target: { file: target.file, layer: target.layer } }) };
    let res = null, thrown = null;
    try { res = await deps.post("/api/picture", body, ctrl.signal, progress); } catch (e) { thrown = e; }
    let out = null, reason = null, said = null, busy = null, refusedCard = null; // refusedCard: the settled failed card’s id, when the server wrote it
    if (thrown) reason = thrown.name === "AbortError" ? "stopped" : "no-answer";
    else if (res.status === 200) { out = answerOf(await res.json().catch(() => null)); if (!out) reason = "failed"; }
    else if (/json/.test(res.headers?.get?.("content-type") || "")) { const a = await res.json().catch(() => null); reason = typeof a?.reason === "string" ? a.reason : "failed"; said = typeof a?.message === "string" && a.message.trim() ? a.message.trim() : null; busy = a?.busy || null; refusedCard = typeof a?.card === "string" && CARD_ID.test(a.card) ? a.card : null; }
    else { reason = "text"; said = (await res.text().catch(() => "")).trim().slice(0, 300) || null; } // a 404 (the file not there any more) or a 413, in the server’s words
    if (!accepting && !out) { // refused before it started: in the field’s line, where the designer is looking (§2.1, F6); no block
      running = null; finish();
      if (reason === "stopped") { endWait(); return void ui?.cancelled?.(); }
      await waitShown(); endWait();
      let why = said || (reason === "no-answer" ? FIELD_WORDS.noAnswer : BLOCK_WORDS.failed);
      if (reason === "picture-busy") { why = busyWords(busy); busyHold = { until: Date.now() + PICTURE.busyHold, why }; }
      if (ui) return void ui.refused?.(why); // in the Make card’s status line, where the designer pressed (F6)
      if (mine !== seat) mine.why = why;
      else if (fieldOpen) { showHint(why); input.focus(); input.select(); }
      return;
    }
    try { await accept(); } catch { /* the block couldn't be begun (host.begin threw): ended below, never left pending */ } // a 200 before any line: it was accepted
    finally { running = null; unbegun = null; }
    if (!begun) { finish(); return; } // given up while the field closed, or never begun
    if (checking) checkingRow();
    if (out) {
      for (const s of m.steps) if (s.status === "active") s.status = "done";
      Object.assign(m, { pending: false, stopping: false, pictureStop: null, ended: "done", picture: out.picture, worked: out.worked ?? Date.now() - m.since, fresh: true });
      // The server wrote the kept card (A5): the page never writes it. Else the page keeps it, as any message: under the run card’s id
      // when there is one, so its put replaces that card (the server’s merge by id) and no `making` card is left beside it.
      if (out.card) { m.id = out.card; m.keptBy = "server"; } else delete m.keptBy;
    } else {
      // No id at `accepted` (its `making` write failed) but the server wrote the failed card: it is this block’s, so a reread holds
      // it as this block and no page line sits beside it (F15). A Stop with no id has none: one line until a reread (a named limit).
      if (refusedCard && !m.id) { m.id = refusedCard; m.keptBy = "server"; }
      const stopped = reason === "stopped";
      for (const s of m.steps) if (s.status === "active") s.status = stopped ? "waiting" : "failed";
      const words2 = stopped ? (m.stopWhy === "restarted" ? BLOCK_WORDS.restarted : BLOCK_WORDS.stopped) : reason === "no-answer" ? BLOCK_WORDS.restarted : said || BLOCK_WORDS.failed;
      // The words in m.error, never m.text, so a failure never reaches a model as an answer (A6). Not kept: a chat keeps only a
      // card (the server’s form), so a failure stays in this page.
      Object.assign(m, { pending: false, stopping: false, pictureStop: null, ended: stopped ? "stopped" : "failed", reason, error: words2, worked: Date.now() - m.since });
      if (reason === "gone") deps.notify(words2);
    }
    finish();
    host.end?.(m);
  }

  // ── The block’s own line (B1): the wait, and Stop at its right; made once a message, so Stop keeps the keyboard ─────────────
  function stopLine(m) {
    let line = stops.get(m);
    if (!line) {
      const btn = h("button", { type: "button", class: "quiet picture-stop", "aria-label": BLOCK_WORDS.stopLabel, title: BLOCK_WORDS.stopTitle,
        onclick: () => { if (!m.pending || m.stopping) return; whileBusy(btn, () => { m.pictureStop?.(); return m.done; }); } }, BLOCK_WORDS.stop);
      line = h("div", { class: "picture-wait" }, h("span", { class: "text" }, BLOCK_WORDS.wait), btn);
      stops.set(m, line);
    }
    return line;
  }
  function retryButton(m) {
    let b = retries.get(m);
    if (!b) {
      b = h("button", { type: "button", class: "quiet picture-retry", onclick: () => { const r = m.ref || cardRef(m); openField({ words: m.words, ref: r, lost: !r && !!m.reference }); } }, BLOCK_WORDS.tryAgain);
      retries.set(m, b);
    }
    return b;
  }

  // ── The card (§5) ─────────────────────────────────────────────────────────────────────────────────────────────────────
  function cardOf(m) {
    let c = cards.get(m);
    if (!c) {
      c = buildCard(m);
      cards.set(m, c);
      if (m.fresh) { m.fresh = false; c.node.classList.add("rise"); setTimeout(() => c.node.classList.remove("rise"), RISE_MS); } // once, as it arrives (F8); a redraw never moves it (L1)
    }
    paintCard(m);
    return c.node;
  }
  function buildCard(m) {
    const p = {};
    p.img = h("img", { class: "pc-img", src: assetSrc(m.picture.name), alt: altOf(m.words), width: String(m.picture.width), height: String(m.picture.height), draggable: "false" });
    p.img.addEventListener("error", () => { if (!m.removed && !m.missing) { m.missing = true; paintCard(m); } });
    p.img.addEventListener("load", () => { if (m.missing) { m.missing = false; paintCard(m); } });
    p.gone = h("p", { class: "pc-gone" });
    p.box = h("div", { class: "pc-box" }, p.img, p.gone);
    p.alone = h("p", { class: "pc-alone" }, CARD_WORDS.removedLine); // after a reload, a removed card’s line stands alone (§5.4)
    p.note = h("p", { class: "rc-trust pc-note" }, icon("info", { size: 12 }), h("span", {}, CARD_WORDS.seeThrough));
    p.status = h("p", { class: "fix-status", "aria-live": "polite" });
    // One primary at the left of row 1, More pinned at its right end (ux §5.6, H1 as Figma’s cards): the primary is Use on with a
    // target, Add as a new layer without one, Put back once removed; the rest is in More’s menu.
    const main = (cls, kids, run, extra = {}) => { const b = h("button", { type: "button", class: `primary pc-main ${cls}`, ...extra, onclick: () => press(m, b, run) }, ...kids); return b; };
    p.name = h("span", { class: "pc-name" });
    p.named = h("span", { class: "pc-use-words" }, h("span", {}, CARD_WORDS.useOn), p.name, h("span", {}, CARD_WORDS.useOnEnd));
    p.plain = h("span", { class: "pc-use-plain", hidden: true }, CARD_WORDS.useOnLayer); // its name isn’t known (a reload, the layer gone)
    p.use = main("pc-use", [p.named, p.plain], () => useOn(m));
    p.add = main("pc-add", [CARD_WORDS.add], () => addLayer(m, p.add));
    p.back = main("pc-back", [CARD_WORDS.putBack], () => putBack(m), { "aria-label": CARD_WORDS.backLabel, title: CARD_WORDS.backTitle });
    p.more = h("button", { type: "button", class: "pc-more", "aria-label": CARD_WORDS.more, title: CARD_WORDS.more, "aria-haspopup": "menu", "aria-expanded": "false",
      onclick: () => { if (p.more.getAttribute("aria-busy") !== "true") cardMenu(m); } }, icon("more", { size: 16 }));
    p.row1 = h("div", { class: "pc-row1" }, p.use, p.add, p.back, p.more);
    // The name is cut again when the row’s width changes (its first layout, the chat’s edge dragged); its own words changing don’t
    // change the row’s size, so this never loops.
    if (typeof ResizeObserver === "function") new ResizeObserver(() => fitCardName(p)).observe(p.row1);
    // A right-click on the picture or on row 1 opens the same menu at the pointer (F10); on the words it stays the system’s (Copy).
    const right = (e) => { if (m.removed || e.target.closest?.(".menu")) return; e.preventDefault(); cardMenu(m, { x: e.clientX, y: e.clientY }); };
    p.box.addEventListener("contextmenu", right); p.row1.addEventListener("contextmenu", right);
    const node = h("section", { class: "picture-card", "aria-labelledby": wordsId(m) },
      h("div", { class: "rc-kicker" }, icon("image", { size: 12 }), h("span", {}, CARD_WORDS.kicker)),
      typeof m.reference === "string" && m.reference && h("p", { class: "pc-ref" }, CARD_WORDS.withRef(m.reference)),
      p.box, p.alone, p.note,
      // Two rows at every width (ux §5.6, L1): the actions, one line that never wraps; then the status, drawn empty from the start.
      h("div", { class: "pc-acts" }, p.row1, h("div", { class: "fix-bar pc-row2" }, p.status)));
    return { node, parts: p, said: null };
  }
  /** Cut again only when the name or the row’s width changed since the last cut (paintCards runs often). */
  function fitCardName(p) {
    if (!p.whole) return;
    const key = `${p.row1.clientWidth}|${p.whole}`;
    if (p.fitted === key) return;
    fitName(p.name, p.whole);
    if (p.name.isConnected && p.row1.clientWidth > 0) p.fitted = key;
  }
  /** aria-disabled with its reason in the title (F7), never disabled; on again with its own title, or none. */
  const setOff = (b, why, title = null) => {
    if (why) { if (b.getAttribute("aria-disabled") !== "true") b.setAttribute("aria-disabled", "true"); if (b.title !== why) b.title = why; return; }
    b.removeAttribute("aria-disabled");
    if (title) { if (b.title !== title) b.title = title; } else b.removeAttribute("title");
  };
  const show = (el, on) => { if (on) el.removeAttribute("hidden"); else el.setAttribute("hidden", ""); };
  /** The card’s state, in place: its box and note, which buttons show and why one is off, its status line (§5, §5.2, §5.4). */
  function paintCard(m) {
    const c = cards.get(m);
    if (!c) return;
    const p = c.parts, removed = !!m.removed, here = !!m.removedHere, missing = !removed && !!m.missing;
    show(p.box, !removed || here); // the box keeps its height in this session (L1); after a reload the line stands alone
    show(p.alone, removed && !here);
    p.box.classList.toggle("removed", removed); p.box.classList.toggle("missing", missing);
    const line = removed ? CARD_WORDS.removedLine : missing ? CARD_WORDS.missing : "";
    if (p.gone.textContent !== line) p.gone.textContent = line;
    show(p.note, !removed && !missing && m.picture?.seeThrough === true);
    show(p.use, !removed && !!m.target);
    show(p.add, !removed && !m.target);
    show(p.back, removed);
    show(p.more, !removed); // removed: none of its items applies (§5.6)
    if (removed) closeCardMenu(m);
    // The control with the keyboard went (Remove hid More, Put back hid itself): the keyboard goes to the primary now, never lost.
    const had = typeof document !== "undefined" ? document.activeElement : null;
    if (had && had.hidden && c.node.contains(had)) [p.use, p.add, p.back].find((b) => !b.hidden)?.focus({ preventScroll: true });
    setOff(p.back, m.notKept ? CARD_WORDS.notKept : null, CARD_WORDS.backTitle);
    const place = canvas.placeOff?.() || (missing ? CARD_WORDS.missing : null);
    setOff(p.add, place);
    if (m.target) {
      const u = canvas.useOff?.(m) || null, name = u?.name || m.targetName || "";
      show(p.named, !!name); show(p.plain, !name);
      if (p.whole !== name) { p.whole = name; p.fitted = null; }
      fitCardName(p);
      if (name) p.use.setAttribute("aria-label", CARD_WORDS.useLabel(name)); else p.use.removeAttribute("aria-label");
      setOff(p.use, place || u?.why || null, name || null);
    }
    if (c.said?.step && !canvas.live?.(c.said.step)) c.said = null; // the step it said was undone (§5)
    const words = c.said?.text || (removed ? CARD_WORDS.removed : "");
    if (p.status.textContent !== words) { p.status.textContent = words; if (words) p.status.title = words; else p.status.removeAttribute("title"); }
  }
  const paintCards = () => { for (const [m, c] of cards) if (c.node.isConnected) paintCard(m); };
  const say = (m, text, step = null) => { const c = cards.get(m); if (c) { c.said = text ? { text, step } : null; paintCard(m); } };
  /** A press on a card’s button: off, it says why in the status line (§5.2, F7); on, it runs. */
  function press(m, b, run) {
    if (b.getAttribute("aria-busy") === "true") return;
    if (b.getAttribute("aria-disabled") === "true") return void say(m, b.title);
    run();
  }
  // ── More’s menu (ux §5.6): placed and keyed as the “+” menu is (web-pages.js), right-aligned 4 px under More (L6, F3) ─────────────
  let menuOf = null; // { m, node }
  function closeCardMenu(m = null, back = false) {
    if (!menuOf || (m && menuOf.m !== m)) return;
    const { m: was, node } = menuOf; menuOf = null;
    node.remove();
    removeEventListener("pointerdown", outsideCardMenu, true); removeEventListener("blur", blurCardMenu);
    const more = cards.get(was)?.parts.more;
    more?.setAttribute("aria-expanded", "false");
    if (back && more && !more.hidden) more.focus({ preventScroll: true });
  }
  function outsideCardMenu(e) { if (menuOf && !menuOf.node.contains(e.target) && !cards.get(menuOf.m)?.parts.more.contains(e.target)) closeCardMenu(); }
  function blurCardMenu() { closeCardMenu(); }
  /** Its rows from the card’s state now: Add as a new layer only when Use on is the primary; Keep only; Remove, red (F13). A row
   *  that is off stays, aria-disabled, its reason in its title (F7); its press says the reason in the status line. */
  function cardMenu(m, at = null) {
    const c = cards.get(m);
    if (!c || m.removed) return;
    const again = menuOf?.m === m && !at;
    closeCardMenu();
    if (again) return void c.parts.more.focus({ preventScroll: true }); // a second press on More closes it
    const p = c.parts, missing = !!m.missing;
    const row = (label, run, why, extra = {}) => {
      const r = h("button", { type: "button", role: "menuitem", ...extra, ...(why ? { "aria-disabled": "true", title: why } : {}),
        onclick: () => { const off = r.getAttribute("aria-disabled") === "true"; closeCardMenu(m, true); if (off) say(m, r.title); else run(); } }, label);
      return r;
    };
    const node = h("div", { class: "menu picture-menu", role: "menu", "aria-label": CARD_WORDS.more },
      m.target && row(CARD_WORDS.add, () => addLayer(m), canvas.placeOff?.() || (missing ? CARD_WORDS.missing : null)),
      row(CARD_WORDS.keep, () => keepOnly(m), m.keptOnly ? CARD_WORDS.keptTitle : null),
      h("hr"),
      row(CARD_WORDS.remove, () => remove(m), null, { class: "danger", "aria-label": CARD_WORDS.removeLabel, title: CARD_WORDS.removeTitle }));
    document.body.append(node);
    menuOf = { m, node };
    // Measured where it is put, in the window’s pixels, then written in its own (select.js, web-pages.js).
    node.style.animation = "none"; node.style.left = node.style.top = "0px";
    const origin = viewRect(node), scale = origin.width / (node.offsetWidth || 1) || 1, css = (px) => `${px / scale}px`;
    const r = viewRect(p.more), mm = viewRect(node);
    const fitsUnder = r.bottom + 4 + mm.height <= innerHeight - 8;
    const x = at ? at.x : r.right - mm.width, y = at ? at.y : fitsUnder ? r.bottom + 4 : r.top - 4 - mm.height;
    node.style.left = css(Math.max(8, Math.min(x, innerWidth - mm.width - 8)) - origin.left);
    node.style.top = css(Math.max(8, Math.min(y, innerHeight - mm.height - 8)) - origin.top);
    node.style.transformOrigin = at ? "top left" : fitsUnder ? "top right" : "bottom right";
    node.style.animation = "";
    p.more.setAttribute("aria-expanded", "true");
    const items = [...node.querySelectorAll("button")];
    node.addEventListener("keydown", (e) => {
      const i = items.indexOf(document.activeElement), go = (n) => { e.preventDefault(); items[(n + items.length) % items.length]?.focus(); };
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); return closeCardMenu(m, true); }
      if (e.key === "ArrowDown") return go(i + 1);
      if (e.key === "ArrowUp") return go(i - 1);
      if (e.key === "Home") return go(0);
      if (e.key === "End") return go(items.length - 1);
      if (!e.metaKey && !e.ctrlKey && e.key !== "Enter" && e.key !== " ") e.stopPropagation(); // no canvas key (C5)
    });
    (items.find((x) => x.getAttribute("aria-disabled") !== "true") || items[0]).focus({ preventScroll: true });
    addEventListener("pointerdown", outsideCardMenu, true);
    addEventListener("blur", blurCardMenu);
  }
  async function useOn(m) { // a labelled placeholder is measured first (R5): busy on Use on while it is, as Add is
    await whileBusy(cards.get(m)?.parts.use, async () => {
      const r = await canvas.use?.(m);
      if (r?.why) say(m, r.why); else if (r?.said) say(m, r.said, r.step || null);
    });
  }
  async function addLayer(m, from = cards.get(m)?.parts.more) { // busy on what was pressed: the primary, or More for its menu’s row
    await whileBusy(from, async () => {
      const r = await canvas.add?.(m);
      if (r?.why) say(m, r.why); else if (r?.said) say(m, r.said, r.step || null);
    });
  }
  function keepOnly(m) { m.keptOnly = true; say(m, CARD_WORDS.kept); } // nothing is written: it is in assets/ already (§5.1)

  // ── Remove and Put back (§5.4): the server moves the bytes to its stash and back; each is one step of the file ───────────────
  async function reasonOf(res, fallback) {
    if (/json/.test(res.headers?.get?.("content-type") || "")) { const a = await res.json().catch(() => null); return { reason: a?.reason || "", why: typeof a?.message === "string" && a.message.trim() ? a.message.trim() : fallback }; }
    return { reason: "text", why: (await res.text().catch(() => "")).trim().slice(0, 300) || fallback };
  }
  async function removeNow(m, flow) {
    const screens = canvas.unsaved?.() || [];
    let res;
    try { res = await deps.post("/api/picture/remove", { flow, name: m.picture.name, ...(screens.length && { screens }) }); } catch { return { ok: false, why: CARD_WORDS.noCheck }; }
    if (res.ok) { m.removed = true; m.removedHere = true; m.missing = false; return { ok: true }; }
    return { ok: false, ...(await reasonOf(res, CARD_WORDS.noCheck)) };
  }
  async function restoreNow(m, flow) {
    let res;
    try { res = await deps.post("/api/picture/restore", { flow, name: m.picture.name }); } catch { return { ok: false, why: FIELD_WORDS.noAnswer }; }
    if (res.ok) {
      Object.assign(m, { removed: false, notKept: false, missing: false });
      const c = cards.get(m); if (c) { const src = assetSrc(m.picture.name); c.parts.img.setAttribute("src", ""); c.parts.img.setAttribute("src", src); } // drawn again from the bytes put back
      return { ok: true };
    }
    const r = await reasonOf(res, FIELD_WORDS.noAnswer);
    if (r.reason === "picture-not-kept") m.notKept = true;
    return { ok: false, ...r };
  }
  /** Work that holds a file switch while it runs (app.js holdSwitches, via canvas.hold): the hold ends exactly once, however the
   *  work ends (a refusal, a throw). Without the canvas’s hold (a check), the work runs as it is. */
  async function held(work) {
    const free = canvas.hold?.();
    try { return await work(); } finally { free?.(); }
  }
  async function remove(m) {
    const c = cards.get(m), flow = deps.about?.()?.flow;
    let step = null, why = null;
    await whileBusy(c?.parts.more, () => held(async () => { // its row is in More’s menu, closed by the press: More shows busy (F5) // a file switch pressed meanwhile waits: the step goes to this file’s undo
      const r = await removeNow(m, flow);
      if (!r.ok) { why = r.why; return; }
      step = { pageStep: true, pictureRemove: true, m, flow, label: CARD_WORDS.removeStep };
      canvas.push?.(step);
    }));
    if (why) return void say(m, why); // nothing moved; where it is used is named (F6, F7)
    say(m, CARD_WORDS.removed, step);
    host.redraw?.(m);
    // In the chat ⌘Z belongs to the prompt’s text (C5): the toast is the undo you can reach from there.
    deps.notify(CARD_WORDS.toast, null, { label: CARD_WORDS.undo, run: () => { if (!m.removed) return; if (!canvas.undoTop?.(step)) putBack(m, step.flow); } }); // the card’s own file, even with another in front
  }
  async function putBack(m, flow = deps.about?.()?.flow) { // the card’s own file: the one in front when its Put back is pressed, the step’s from the toast
    const c = cards.get(m);
    let step = null, why = null;
    await whileBusy(c?.parts.back, () => held(async () => {
      const r = await restoreNow(m, flow);
      if (!r.ok) { why = r.why; return; }
      if (flow !== deps.about?.()?.flow) return; // from the toast with another file in front: put back, with no step in that file’s undo
      step = { pageStep: true, pictureRemove: true, back: true, m, flow, label: CARD_WORDS.backStep };
      canvas.push?.(step);
    }));
    if (why) { say(m, why); return; }
    say(m, CARD_WORDS.putBackSaid, step);
    host.redraw?.(m);
  }
  /** ⌘Z and ⇧⌘Z on a Remove or Put back step (app.js pageStep): false when the server refused, so history stays where it was. */
  async function stepSet(step, forward) {
    const m = step.m, removing = step.back ? !forward : forward;
    const r = removing ? await removeNow(m, step.flow) : await restoreNow(m, step.flow);
    if (!r.ok) { say(m, r.why); deps.notify(r.why); return false; }
    say(m, removing ? CARD_WORDS.removed : CARD_WORDS.putBackSaid);
    host.redraw?.(m);
    return true;
  }

  // ── A run’s card read from the server (ux §12.2) ──────────────────────────────────────────────────────────────────────────
  /** Drawn as the block this window would have left: failed with its reason’s words, stopped, or unfinished (its run lost with
   *  Baker), each with the one step “Making the picture” not done; `making` (alive in another window) with that step running.
   *  Done once a status: the card is the server’s (keptBy), so these fields never reach a put. */
  function fromCard(m) {
    if (m.drawnAs === m.status) return;
    m.drawnAs = m.status;
    const step = (status) => [{ kind: "picture", label: BLOCK_WORDS.making, status }];
    if (m.status === "making") m.steps = step("active");
    else if (m.status === "stopped") Object.assign(m, { ended: "stopped", steps: step("waiting"), error: BLOCK_WORDS.stopped });
    else if (m.status === "failed") Object.assign(m, { ended: "failed", steps: step("failed"), error: endedSaid(m.reason) });
    else Object.assign(m, { ended: "failed", reason: "unfinished", steps: step("waiting"), error: BLOCK_WORDS.unfinished }); // unfinished, or a status this page doesn’t know
  }
  /** A picture another window is making for this file: its block running, with no Stop (only that window can stop it). */
  function elsewhere(m) {
    let view = others.get(m);
    if (!view) { view = { role: "model", kind: "picture", pending: true, steps: m.steps, since: Date.parse(m.at) || Date.now() }; others.set(m, view); }
    return h("div", { class: "msg-pair picture-pair" }, bubble(m),
      h("div", { class: "msg model picture pending" }, deps.kit.block(view, ""), h("div", { class: "picture-wait" }, h("span", { class: "text" }, BLOCK_WORDS.elsewhere))));
  }
  /** The reference of a card read from the server, for Try again (§12.2): back when it is a picture of this file’s assets/ (its
   *  name in the store’s form; the server checks it is there at Enter), else null and row 2 asks for it again. */
  const cardRef = (m) => (typeof m.reference === "string" && NAME.test(m.reference) ? { asset: m.reference, name: m.reference, thumb: assetSrc(m.reference) } : null);

  // ── The message (B6): the words as their own bubble, then the block, then the card or the failure ──────────────────────────
  function bubble(m) {
    return h("div", { class: "msg you picture-ask" },
      typeof m.reference === "string" && m.reference && h("div", { class: "ctx" }, h("span", { class: "file picture-pill", title: m.reference },
        m.refThumb ? h("img", { src: m.refThumb, alt: "" }) : icon("image", { size: 12 }), h("span", { class: "name" }, m.reference))),
      h("div", { class: "bubble" }, h("p", { id: wordsId(m) }, m.words)));
  }
  /** A kept card read back has no steps (they aren’t kept): drawn with the two every kept picture went through, both done, since
   *  the server checks each picture before it keeps it (picture-run.mjs’s “checking”). Nothing is written. */
  const KEPT_STEPS = () => [{ kind: "picture", label: BLOCK_WORDS.making, status: "done" }, { kind: "picture", label: BLOCK_WORDS.checking, status: "done" }];
  function message(m) {
    if (!m.pending && typeof m.status === "string") fromCard(m);
    if (!m.pending && m.picture && !(Array.isArray(m.steps) && m.steps.length)) m.steps = KEPT_STEPS();
    if (!m.pending && m.status === "making") return elsewhere(m);
    const ended = m.pending ? null : m.ended || (m.picture ? "done" : "failed"), bad = ended === "failed" || ended === "stopped";
    const answer = h("div", { class: ["msg", "model", "picture", bad && "error", m.pending && "pending"].filter(Boolean).join(" ") },
      deps.kit.block(m, ""),
      m.pending && stopLine(m),
      bad && h("div", { class: "picture-fail" }, h("p", { class: "said" }, m.error || BLOCK_WORDS.failed), (TRY_AGAIN.has(m.reason) || m.reason === "unfinished") && retryButton(m)),
      ended === "done" && m.picture && cardOf(m),
      ended === "done" && m.worked >= 1000 && h("div", { class: "foot" }, h("p", { class: "meta" }, CARD_WORDS.took(deps.duration(m.worked)))));
    return h("div", { class: "msg-pair picture-pair" }, !m.offered && bubble(m), answer); // started from a Make card: its words are in the chat already (§2.2)
  }

  /** The field leaves with its file, and comes back with it (web-pages.js putAway): its words, its reference and the reason in its line. */
  function putAway() {
    const away = Object.assign(seat, { open: fieldOpen, text: input.value, ref, lostRef, why: hinted });
    seat = {}; fieldOpen = false; input.value = ""; ref = null; lostRef = false; dragging = false; showHint(); paintWait();
    return away;
  }
  function takeOut(away) {
    seat = away; fieldOpen = away.open; input.value = away.text; ref = away.ref; lostRef = away.lostRef; showHint(away.why); paintWait();
  }

  return {
    putAway, takeOut, holds: (away) => away.open && (!!away.text.trim() || !!away.ref),
    label: ROW, openField, closeField, field: () => (fieldOpen ? block : null), fieldNodes: () => [block],
    /** A Make card’s press (item 5): today’s run, its own block and Stop, with no bubble. o: { words, reference ({ name, base64, thumb }
     *  or null), where ({ flow }), target ({ file, layer, name } or null), ui (make’s) }. Nothing starts but from that press. */
    offer: (o) => make(o.words, o.reference || null, o.where, targetOk(o.target) ? o.target : null, o.ui),
    /** The menu row’s reason now (§1), or null. A busy refusal older than 30 s is forgotten at this open. */
    rowOff: () => pictureOff(modelState(), { mine: !!running, busy: busyNow() })?.why || null,
    /** The selected layer changed: the offer in row 2 follows it while the field is open. */
    selected: () => { if (fieldOpen) paintRef(); },
    message, paintCards, kept: keptOf, stepSet,
    cardNode: (m) => cards.get(m)?.node || null,
    running: () => running,
    /** The run accepted whose block isn't in the chat yet, as { m, flow }, or null: a quit counts it (ux §12.1). */
    unbegun: () => unbegun,
    waiting: () => !!wait,
  };
}

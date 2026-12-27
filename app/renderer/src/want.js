// A file-chat message that asks for a web search or a picture. The planner says which (`want`, the
// server’s contract at the top of app/check-want-node.mjs); this module holds what the page does with it.
//
// - A search: today’s search (/api/web/search with the server’s `question`, as it is) runs in its own block with its Stop; when the
//   answer comes, the request goes on by itself with one more planner call, `afterSearch: true` with `research: [answer]`.
//   “Go on without it”, a failed search or a refused question send that call with no research. The block’s Stop stops both.
//   One pending message at a time (F15): the planner’s sentence settles, the search’s block runs, then the request’s reply.
// - A picture: a Make card, drawn when the request ends. Nothing starts by itself: Make runs today’s “Make a picture…” (its own
//   block and Stop); Not now sends nothing.
// - The target: after that request’s build, the screens it made are read for labelled placeholders, by structure only (D1): an
//   element with the design system’s stand-in attribute that holds no element (only its label, or nothing). A box with elements
//   inside is a part the model made, never a target (the coordinator, 2026-12-26, from the real run: Kit’s rules mark anything the
//   system lacks with the attribute, and a progress bar was marked so). Exactly one in all is the target; none or several, none.
//   It is kept beside the chat message by its layer id, never in the markup (D3).
//   Freestyle’s “labelled placeholder box” has no mark of its own: it is a box with words in it, as a badge or a button is, so it
//   can’t be told by structure, and only the stand-in attribute is read.
//
// Importing it does nothing; the checks and the words are plain functions, so a check reads them in Node.

import { icon } from "./icons.js";
import { spinner, SHOW_AFTER, SHOWN_AT_LEAST, enterActs, realPress } from "./busy.js";
import { checkWords, sniff, refWords, shownName, FIELD_WORDS, CARD_WORDS as PICTURE_CARD } from "./make-picture.js";
import { failedWords, ASKED_WORDS } from "./web-research.js";

// ── The words (spec-web-one-row.md §2, §3.4; W4) ───────────────────────────────────────────────────────────────────────────
export const MAKE_WORDS = Object.freeze({
  lead: "Make a picture: ", // then “{words}”?
  make: "Make", notNow: "Not now",
  cost: FIELD_WORDS.cost, // the owner’s words, as the picture field’s row 4
  withRef: PICTURE_CARD.withRef,
  many: (n) => `Without a reference: a picture takes one, and ${n} were attached.`,
  refused: (why) => `${why} The picture will be made without it.`, // ux ruling R3, 2026-12-26
  forTarget: (label, screen) => `For “${label}” on “${screen}”`,
  // The words field (§8.1, the coordinator, 2026-12-26): its words are the picture field’s own, as its checks are (checkWords:
  // 1,000 characters, no code); an empty field says the field’s placeholder (not in the spec: listed for ux).
  tooLong: FIELD_WORDS.tooLong, code: FIELD_WORDS.code, empty: FIELD_WORDS.placeholder,
  lostRef: (name) => `Without “${name}”: a reference isn’t kept after Claudesign reloads.`, // §2.3 (Q6)
  started: "Started. Its progress is below.", startedBefore: "Started.", // §2.3: after a reload
  declined: "Not made.", declinedTitle: "Nothing was made or sent. Make a picture… in “+” makes one when you want.",
});
export const SEARCH_WORDS = Object.freeze({
  failed: "The search couldn’t finish, so the design goes on without it.",
  stopped: "Stopped before the search finished. Nothing was changed.",
  stoppedAfter: "Stopped. Nothing was changed.", // stopped after the search, before the plan (canvas-chat-queue-marker-ux.md §2.10.8)
  cut: "Only the first 500 characters of your message were searched.",
  full: "The answer didn’t go with the request: up to 3 web pages and answers can go with one, and it had 3 already.", // ux ruling R3, 2026-12-26
});

// ── What the server answered (the contract at the top of check-want-node.mjs), read as plain data ─────────────────────────────
const plain = (v, n) => typeof v === "string" && v.trim() && v.length <= n;
/** { kind: "search", question } | { kind: "search", refused: { reason, message } } | { kind: "picture", words } | null (an
 *  ordinary answer, or one that isn’t this shape). words: pictureAsk when the server gave it, else the message as typed. */
export function wantOf(out, typed = "") {
  if (!out || typeof out !== "object") return null;
  if (out.want === "search") {
    if (plain(out.question, 500)) return { kind: "search", question: out.question };
    const r = out.searchRefused;
    return { kind: "search", refused: { reason: typeof r?.reason === "string" ? r.reason : "", message: plain(r?.message, 1000) ? r.message.trim() : failedWords(r?.reason) } };
  }
  if (out.want === "picture") return { kind: "picture", words: plain(out.pictureAsk, 1000) ? out.pictureAsk.trim() : String(typed ?? "").trim() };
  return null;
}
/** The body of the one more planner call after a message’s search: the first call’s, with `afterSearch: true`, and the answer after
 *  the answers the designer added, when there is one and it fits (3 at most, the server’s readResearch). → { body, full } */
export function afterSearchBody(body, answer = null) {
  const { research, ...rest } = body || {}, had = Array.isArray(research) ? research : [];
  const fits = !!answer && had.length < 3, list = fits ? [...had, answer] : had;
  return { body: { ...rest, afterSearch: true, ...(list.length ? { research: list } : {}) }, full: !!answer && !fits };
}

// ── The search, then the request (pick A) ───────────────────────────────────────────────────────────────────────────────
/** One message’s search and the planner call after it. deps: { want (wantOf’s search), typed (the message as sent), body (the first
 *  call’s), post(url, body, signal, progress), signal (the request’s own: its Stop), stopped() → the request was stopped,
 *  search(question, own) → web-research.js asked’s promise, own given here, began() → the reply the call reports to is in the chat
 *  (its progress function), changed() → the card's line is painted again }. → { res, used, notes, stopped, m, begun }: begun once its
 *  reply is in the chat.: res is the call’s Response, used whether it carried the answer.
 *  `going` is the card’s side, readable at once: withoutOff(m), without(m), status(m), and end() when the request ends. */
export function searchThenAsk(deps) {
  let phase = "searching", without = false, call = null, pressed = false, full = false; // full: the answer had no room in the request (3 already)
  // The search's own signal: the request's Stop, or “Go on without it” pressed while it searches, which ends the search at once (its
  // post aborted, so it isn't run to its end and paid for) and plans without it; that press is not a Stop of the request (§2.10.4).
  const searchCtl = new AbortController(), cut = () => searchCtl.abort();
  deps.signal?.addEventListener?.("abort", cut, { once: true });
  const going = {
    withoutOff: () => (pressed ? ASKED_WORDS.goingWithout : full ? ASKED_WORDS.full : phase === "planned" ? ASKED_WORDS.used : phase === "ended" ? ASKED_WORDS.ended : null),
    status: () => (pressed ? ASKED_WORDS.goingWithout : full ? ASKED_WORDS.full : phase === "ended" ? "" : ASKED_WORDS.going),
    signal: searchCtl.signal, // what the search listens to (web-research.js asked’s own.signal)
    dropped: () => pressed, // “Go on without it” was pressed: a search it ended is not used, not stopped
    full: () => full, // its request gives the card back as an ordinary one when it ends (app.js), so “Add this answer to your next request” is true
    without: () => { if (going.withoutOff()) return; pressed = true; without = true; if (phase === "searching") searchCtl.abort(); call?.abort(); },
    end: () => { if (phase !== "planned") phase = "ended"; },
  };
  const done = (async () => {
    const notes = [];
    if (deps.typed && String(deps.typed).trim().length > 500 && deps.want.question) notes.push(SEARCH_WORDS.cut);
    let answer = null, m = null;
    let begun = false; // the request's own reply is in the chat (began): a stop is said there, as its answer
    const stoppedHere = (words) => { phase = "ended"; return { stopped: true, notes: [words], m, begun }; };
    const requestStopped = () => !!deps.stopped() || !!deps.signal?.aborted;
    if (deps.want.refused) notes.push(deps.want.refused.message);
    else {
      const r = await deps.search(deps.want.question, going);
      deps.signal?.removeEventListener?.("abort", cut);
      m = r.m;
      if (r.answer && !pressed) answer = r.answer;
      else if (pressed && !deps.stopped() && !deps.signal?.aborted) { /* “Go on without it” during the search: it ended there, and the request plans without it (§2.10.4) */ }
      else if (r.reason === "stopped") return stoppedHere(SEARCH_WORDS.stopped); // stopped while it searched
      else notes.push(SEARCH_WORDS.failed);
    }
    if (requestStopped()) return stoppedHere(SEARCH_WORDS.stoppedAfter); // the search had ended (or never ran): only the plan was stopped (§2.10.8)
    without = without || !answer;
    const progress = deps.began(); begun = true;
    for (;;) {
      const ctl = new AbortController(), off = () => ctl.abort();
      deps.signal?.addEventListener?.("abort", off);
      call = ctl;
      const fits = afterSearchBody(deps.body, without ? null : answer), { body } = fits;
      if (fits.full) { notes.push(SEARCH_WORDS.full); without = true; full = true; deps.changed?.(); } // the card says so at once
      phase = "planning";
      try {
        const res = await deps.post("/api/file/ask", body, ctl.signal, progress);
        phase = without ? "ended" : "planned";
        return { res, used: !without, notes, stopped: false, m };
      } catch (e) {
        if (e?.name === "AbortError" && pressed && !deps.signal?.aborted && !deps.stopped()) continue; // “Go on without it”: planned again, with no answer
        if (e?.name === "AbortError" && requestStopped()) return stoppedHere(SEARCH_WORDS.stoppedAfter); // stopped after the search, while the plan was made (§2.10.8)
        phase = "ended";
        throw e;
      } finally { deps.signal?.removeEventListener?.("abort", off); call = null; }
    }
  })();
  return { going, done };
}

// ── The target (by structure only, D1, D3) ───────────────────────────────────────────────────────────────────────────────
const STAND_IN = /^data-[a-z][a-z0-9-]{0,30}$/, LAYER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
/** The labelled placeholders on these screens: [{ file, screen, layer, label }], in screen order then document order. A placeholder
 *  carries the system’s stand-in attribute and holds no element: only its label text, or nothing. One inside an instance, or with
 *  no layer id of its own, is not one. Reading writes nothing (C8). screens: [{ file, screen (its name), doc }]. */
export function pictureTargets(screens, standIn) {
  if (typeof standIn !== "string" || !STAND_IN.test(standIn)) return [];
  const out = [];
  for (const s of screens || []) {
    for (const el of s?.doc?.querySelectorAll?.(`[${standIn}]`) || []) {
      if (el.children.length) continue; // a part the model made (a progress bar holding its steps), never a target
      if (el.parentElement?.closest?.("[data-bk-instance]") || el.hasAttribute("data-bk-instance")) continue; // a component’s, changed on the component (C17)
      const layer = el.getAttribute("data-layer");
      if (!layer || !LAYER_ID.test(layer)) continue;
      const label = String(el.getAttribute(standIn) || "").replace(/\s+/g, " ").trim() || String(el.textContent || "").replace(/\s+/g, " ").trim();
      out.push({ file: s.file, screen: s.screen || s.file, layer, label: label.slice(0, 200) });
    }
  }
  return out;
}
/** Exactly one placeholder in all is the target; none or several, no target. */
export const targetOf = (list) => (Array.isArray(list) && list.length === 1 ? list[0] : null);
/** Whether an element is a labelled placeholder now (for Use on): the stand-in attribute, and no element inside. */
export const isPlaceholder = (el, standIn) => !!el && typeof standIn === "string" && STAND_IN.test(standIn) && el.hasAttribute(standIn) && !el.children.length;

// ── “Use on” a labelled placeholder (ux ruling R5, 2026-12-26) ─────────────────────────────────────────────────────────────
/** What the CSS in force is asked about the placeholder, as written (frames.js writtenOf), and what is measured of it (stylesOf). */
export const USE_WRITTEN = Object.freeze(["width", "height", "aspect-ratio", "min-width", "max-width", "min-height", "max-height", "vertical-align",
  "margin-top", "margin-right", "margin-bottom", "margin-left", "flex", "flex-grow", "flex-shrink", "flex-basis", "align-self", "justify-self", "order",
  "grid-column", "grid-row", "position", "left", "top", "right", "bottom", "z-index", "transform", "rotate",
  "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"]);
export const USE_COMPUTED = Object.freeze(["display", "box-sizing", "width", "height", "padding-left", "padding-right", "padding-top", "padding-bottom",
  "border-left-width", "border-right-width", "border-top-width", "border-bottom-width", "margin-left", "margin-right"]);
const UNSET = /^(auto|initial|unset|inherit|revert|revert-layer|normal|none)$/i, INTRINSIC = /^(fit-content|min-content|max-content|stretch|-webkit-fill-available)$/i;
const PX = /^-?\d*\.?\d+px$/i, px = (v) => `${Math.round(v * 100) / 100}px`, n = (v) => { const x = parseFloat(v); return Number.isFinite(x) ? x : 0; };
const has = (v) => typeof v === "string" && v.trim() !== "" && !/^(initial|unset|inherit|revert|revert-layer)$/i.test(v.trim());
/** The img that takes a labelled placeholder’s place keeps its box (R5): its inline style, in R5’s order, from what the CSS in force
 *  writes (written: { property: value | null }), what is computed (computed), its drawn box ({ width, height }, frame px) and its
 *  containing block’s content width (fill, frame px, or null). “Drawn” is its laid-out border-box (the computed width and height,
 *  with padding and border when content-box), never its box on screen: a rotated or scaled placeholder keeps its own size, and
 *  its transform and rotate are written as they are, so nothing moves (the coordinator, 2026-12-26). The box on screen is used
 *  only where no size is computed (an inline box). A size written relative (%, a token, calc, vw, vh, rem, em, a
 *  function) is kept as written, plus padding and border when the box was content-box; one written in px, or an intrinsic word, is
 *  the drawn border-box size; one not written is 100% when the box filled its containing block with no side margins (width), no
 *  height when an aspect-ratio is written, else the drawn size. Nothing of the placeholder’s own look (its label, padding, border,
 *  background, classes) is kept. → “prop: value; …”. */
export function useOnStyle(written = {}, computed = {}, box = {}, fill = null) {
  const w = (p) => (has(written[p]) ? written[p].trim() : null), out = [];
  const set = (p, v) => { if (v != null && v !== "") out.push(`${p}: ${v}`); };
  const display = String(computed.display || "block").trim(), inline = /^inline/.test(display); // inline, inline-block, inline-flex, inline-grid: inline-block; anything else block
  set("display", inline ? "inline-block" : "block");
  if (inline) set("vertical-align", w("vertical-align"));
  set("box-sizing", "border-box");
  const content = String(computed["box-sizing"] || "content-box").trim() !== "border-box";
  const extra = { width: n(computed["padding-left"]) + n(computed["padding-right"]) + n(computed["border-left-width"]) + n(computed["border-right-width"]),
    height: n(computed["padding-top"]) + n(computed["padding-bottom"]) + n(computed["border-top-width"]) + n(computed["border-bottom-width"]) };
  const laid = (axis) => { const c = String(computed[axis] ?? "").trim(); return PX.test(c) ? parseFloat(c) + (content ? extra[axis] : 0) : Number.isFinite(box[axis]) ? box[axis] : null; };
  const size = (axis) => {
    const v = w(axis), l = laid(axis), drawn = l == null ? null : px(l);
    if (v && !UNSET.test(v) && !INTRINSIC.test(v) && !PX.test(v)) return content && extra[axis] > 0 ? `calc(${v} + ${px(extra[axis])})` : v; // relative: as written
    if (v && (PX.test(v) || INTRINSIC.test(v))) return drawn;
    if (axis === "width") return Number.isFinite(fill) && l != null && Math.abs(l - fill) < 0.5 && n(computed["margin-left"]) === 0 && n(computed["margin-right"]) === 0 ? "100%" : drawn;
    return w("aspect-ratio") && !UNSET.test(w("aspect-ratio")) ? null : drawn;
  };
  set("width", size("width")); set("height", size("height"));
  for (const p of ["aspect-ratio", "min-width", "max-width", "min-height", "max-height"]) set(p, w(p));
  for (const p of ["margin-top", "margin-right", "margin-bottom", "margin-left"]) set(p, w(p));
  if (w("flex")) set("flex", w("flex")); else for (const p of ["flex-grow", "flex-shrink", "flex-basis"]) set(p, w(p));
  for (const p of ["align-self", "justify-self", "order", "grid-column", "grid-row", "position", "left", "top", "right", "bottom", "z-index", "transform", "rotate"]) set(p, w(p));
  for (const p of ["border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius"]) set(p, w(p));
  set("object-fit", "cover"); set("object-position", "50% 50%");
  return out.join("; ");
}
/** The img’s alt (R5): the placeholder’s label, its spaces made one, cut at 120 at a word; else the picture’s words (altOf, 80). */
export function useOnAlt(label, words, altOf) {
  const l = String(label ?? "").replace(/\s+/g, " ").trim();
  if (!l) return altOf(words);
  if (l.length <= 120) return l;
  const part = l.slice(0, 119), at = part.lastIndexOf(" ");
  return `${(at >= 20 ? part.slice(0, at) : part).replace(/[\s,.;:–—-]+$/, "")}…`;
}

// ── The reference: exactly one picture attached ─────────────────────────────────────────────────────────────────────────────
/** The first 8,190 bytes of a picture sent as base64 (a cut at a multiple of 4 is whole base64): enough for sniff’s head. */
const bytesOf = (b64) => { try { const bin = atob(String(b64).slice(0, 10920)); return Uint8Array.from(bin, (ch) => ch.charCodeAt(0)); } catch { return new Uint8Array(0); } };
/** From the files attached to the request: { reference: { name, base64, thumb } } for one picture whose bytes are one; { line } for
 *  several, or one refused by its bytes (the picture is made without it); {} for none. Never kept anywhere but in this page’s memory. */
export function referenceOf(files) {
  const pictures = (files || []).filter((f) => f && f.kind === "image" && typeof f.data === "string");
  if (!pictures.length) return {};
  if (pictures.length > 1) return { line: MAKE_WORDS.many(pictures.length) };
  const f = pictures[0], name = shownName(f.name), size = Math.floor((f.data.length * 3) / 4), got = sniff(bytesOf(f.data), size);
  if (got.reason) return { line: MAKE_WORDS.refused(refWords(got.reason, name, got.bytes || size)) };
  return { reference: { name, base64: f.data, thumb: `data:${f.type || "image/png"};base64,${f.data}` } };
}
/** The Make card’s message, as this page keeps it in the chat. asked: its words as offered, saved when the field is emptied. */
export const offerMessage = ({ words, flow, files, target }) => ({ role: "model", kind: "picture-offer", text: "", words, asked: words, flow, state: "offered", ...referenceOf(files), ...(target && { target }) });
/** What the chat saves of a Make card: the server’s form (picture-make.mjs pictureOfferMessage), and nothing else: its field’s words
 *  (the words as offered while it is empty; at most a request’s 4,000), its state, its reference’s name (never its bytes), its
 *  target by layer id with the label and screen it shows. It stays live after a reload (the coordinator, 2026-12-26). */
export function offerKept(m) {
  const words = (String(m.words ?? "").trim() || String(m.asked ?? "").trim()).slice(0, 4000), t = m.target;
  return { role: "model", kind: "picture-offer", text: "", words, state: m.state,
    ...(m.reference?.name && { reference: { name: m.reference.name } }),
    ...(t && { target: { file: t.file, layer: t.layer, label: t.label, screen: t.screen } }), ...(m.at && { at: m.at }) };
}

// ── The Make card (§2) ───────────────────────────────────────────────────────────────────────────────────────────────────
/** deps: { h, picture (make-picture.js’s), focusText(m) → the box of its file, redraw(m), id }. message(m) draws the card of a picture-offer message,
 *  made once and painted in place, so its buttons keep the keyboard across the chat’s redraw. */
export function makeOffers(deps) {
  const { h } = deps, cards = new Map(), here = new WeakSet(); // here: started in this page (after a reload, “Started.”)
  let idN = 0;
  function wordsWhy(m) { const got = checkWords(m.words); return !got ? MAKE_WORDS.empty : got.refused === "too-long" ? MAKE_WORDS.tooLong(got.count) : got.refused === "code" ? MAKE_WORDS.code : null; }
  function build(m) {
    const titleId = `${deps.id || "offer"}-make-${++idN}`, p = {};
    // The words field (§8.1): the picture’s words, as the picture field draws them; Make sends what it holds. Enter in it is Make,
    // as in the picture field. Read only once the card has been answered.
    p.input = h("input", { type: "text", class: "picture-words po-words", id: `${titleId}-w`, autocomplete: "off", spellcheck: "true", autocapitalize: "sentences", "aria-label": FIELD_WORDS.label, placeholder: FIELD_WORDS.placeholder });
    p.input.value = m.words ?? "";
    p.input.addEventListener("input", () => { m.words = p.input.value; paint(m); deps.changed?.(m); });
    // Enter is Make, as Enter in the “+” menu’s picture field starts a picture, by the chat’s own rule (enterActs; the coordinator,
    // 2026-12-26): the keydown that ends a Telex or IME word leaves it to the input method, the Enter after the word makes, and a
    // held Enter (its repeats) makes one at most.
    p.input.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing) return; // the input method’s own key: it ends the word
      e.preventDefault(); e.stopPropagation();
      if (enterActs(e) && !e.repeat && realPress(e)) make(m); // a picture spends the ChatGPT plan: a person’s key only, as the chat’s Enter
    });
    p.box = h("div", { class: "web-box po-box" }, icon("image"), p.input);
    p.status = h("p", { class: "fix-status", "aria-live": "polite" });
    p.make = h("button", { type: "button", class: "primary po-make", onclick: (e) => { if (realPress(e)) make(m); } }, h("span", { class: "po-label" }, MAKE_WORDS.make)); // a person’s press only (busy.js realPress)
    p.not = h("button", { type: "button", class: "quiet fix-all po-not", onclick: () => notNow(m) }, MAKE_WORDS.notNow);
    p.row1 = h("div", { class: "po-row1" }, p.not, p.make);
    p.cost = h("p", { class: "po-cost" }, MAKE_WORDS.cost);
    const ref = m.reference?.base64 ? h("p", { class: "po-ref" }, h("img", { src: m.reference.thumb, alt: "" }), h("span", { class: "name" }, MAKE_WORDS.withRef(m.reference.name)))
      : m.reference?.name ? h("p", { class: "po-ref" }, icon("info", { size: 12 }), h("span", { class: "name" }, MAKE_WORDS.lostRef(m.reference.name))) // kept by name only: a reload
      : m.line ? h("p", { class: "po-ref" }, icon("info", { size: 12 }), h("span", {}, m.line)) : null;
    const node = h("section", { class: "picture-offer", "aria-labelledby": titleId },
      h("label", { class: "po-title", id: titleId, for: p.input.id }, h("span", { class: "po-lead" }, MAKE_WORDS.lead.trim())), p.box,
      ref, m.target && h("p", { class: "po-for", title: MAKE_WORDS.forTarget(m.target.label, m.target.screen) }, MAKE_WORDS.forTarget(m.target.label, m.target.screen)),
      p.cost, p.row1, h("div", { class: "fix-bar po-row2" }, p.status));
    node.classList.add("rise"); setTimeout(() => node.classList.remove("rise"), 200); // once, as it arrives (F8); a redraw never moves it (L1)
    return { node, parts: p, titleId, said: null, drawn: "" };
  }
  /** Why Make is off now, the first that holds, or null: the words, then the picture row’s own reasons read live (another picture
   *  running, a busy refusal held 30 s, models off, offline, ChatGPT not set up). */
  const makeOff = (m) => wordsWhy(m) || deps.picture?.rowOff?.() || null;
  function paint(m) {
    const c = cards.get(m);
    if (!c) return;
    const p = c.parts;
    if (m.state !== "offered") {
      if (!p.done) {
        p.done = true;
        p.input.readOnly = true; p.input.setAttribute("aria-readonly", "true");
        const words = m.state === "started" ? (here.has(m) ? MAKE_WORDS.started : MAKE_WORDS.startedBefore) : MAKE_WORDS.declined;
        p.row1.replaceChildren(h("span", { class: "po-said", ...(m.state === "declined" && { title: MAKE_WORDS.declinedTitle }) }, words)); // in place (L1)
        p.cost.remove();
      }
      if (c.drawn) { c.drawn = ""; p.status.replaceChildren(); p.status.removeAttribute("title"); }
      return;
    }
    const why = c.busy ? null : makeOff(m), wordsOff = !!wordsWhy(m);
    p.box.classList.toggle("invalid", wordsOff && !!String(m.words ?? "").trim()); // decoration only: the reason is on row 2
    if (wordsOff) p.input.setAttribute("aria-invalid", "true"); else p.input.removeAttribute("aria-invalid");
    if (why) { p.make.setAttribute("aria-disabled", "true"); p.make.title = why; } else { p.make.removeAttribute("aria-disabled"); p.make.removeAttribute("title"); }
    const line = c.said?.text || why || "", key = `${c.said?.plain ? "p" : "i"}${line}`;
    if (c.drawn !== key) { c.drawn = key; p.status.replaceChildren(...(!line ? [] : c.said?.plain ? [line] : [icon("info", { size: 12 }), h("span", {}, line)])); if (line) p.status.title = line; else p.status.removeAttribute("title"); }
  }
  function message(m) {
    let c = cards.get(m);
    if (!c) { c = build(m); cards.set(m, c); }
    paint(m);
    // One message node for the card's life: the chat's redraw keeps it in place while its words field has the keyboard (app.js
    // placeKept), so a Telex or IME word being composed there is never ended by a move (the owner types with native Telex).
    return (c.wrap ||= h("div", { class: "msg model picture-offer-msg" }, c.node));
  }
  // Busy on Make (F5): nothing before 180 ms, then the spinner before its label, for at least 300 ms; its label stays (F11).
  function startBusy(c) {
    c.busy = { shownAt: 0, timer: setTimeout(() => { if (c.busy) { c.busy.shownAt = performance.now(); c.parts.make.prepend(spinner()); } }, SHOW_AFTER) };
    c.parts.make.setAttribute("aria-busy", "true");
  }
  async function endBusy(c) {
    if (!c.busy) return;
    for (let left; c.busy.shownAt && (left = c.busy.shownAt + SHOWN_AT_LEAST - performance.now()) > 0;) await new Promise((r) => setTimeout(r, left));
    clearTimeout(c.busy.timer); c.busy = null;
    c.parts.make.removeAttribute("aria-busy");
    c.parts.make.querySelector?.(".spin")?.remove();
  }
  function make(m) {
    const c = cards.get(m);
    const words = checkWords(m.words)?.words;
    if (!c || m.state !== "offered" || c.busy || makeOff(m) || !words) return; // off: its reason is on the status line already
    c.said = null;
    startBusy(c); paint(m);
    deps.picture.offer({ words, reference: m.reference?.base64 ? m.reference : null, where: { flow: m.flow }, target: m.target ? { file: m.target.file, layer: m.target.layer, name: m.target.label } : null,
      ui: {
        labelId: c.titleId,
        begun: (ctrl) => { c.ctrl = ctrl; },
        note: (words) => { c.said = { text: words, plain: true }; paint(m); },
        accepted: async () => { await endBusy(c); here.add(m); m.state = "started"; m.words = words; c.said = null; paint(m); deps.redraw?.(m); deps.changed?.(m); deps.focusText?.(m); },
        refused: async (why) => { await endBusy(c); c.said = { text: why }; paint(m); },
        cancelled: async () => { await endBusy(c); paint(m); },
      } });
  }
  function notNow(m) {
    const c = cards.get(m);
    if (!c || m.state !== "offered") return;
    c.ctrl?.abort(); // while Make waits to start: given up, and nothing is made
    m.state = "declined"; c.said = null;
    paint(m); deps.redraw?.(m); deps.changed?.(m); deps.focusText?.(m);
  }
  const paintAll = () => { for (const m of cards.keys()) paint(m); };
  return { message, paint: paintAll, cardNode: (m) => cards.get(m)?.node || null };
}

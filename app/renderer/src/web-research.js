// A web search: a question the designer types, answered by one search Claude Code runs with WebSearch and nothing else,
// holding nothing from the file. The server’s side is /api/web/search and app/web-research.mjs.
//
// Why a module of its own beside web-pages.js, not more of it: a page is read by Baker and lives in the composer only; an answer
// is a model run that lives in the chat (its progress block and its card) and goes into the composer only by Add to request.
// What the two share is the composer’s “+” menu, its chips row, its one limit of 3 web items and the preview card’s surface:
// web-pages.js keeps those and makes one of these per composer (webPages → webResearch), so both chats, and every send path
// that already takes webPages.take()/body(), carry answers with no wiring of their own.
//
// Since item 9 (spec-web-one-row.md, 2026-12-26) the question is typed in the “+” menu’s one field, “Search or add a web page…”,
// which web-pages.js keeps: words there are searched here, a link is read as a page there. This module no longer has a field.
//
// What it holds: the search’s off reasons, the checks before a call (the question’s length and code, in the field’s line), the run
// (one progress block in the chat, Canvas’s chat-kit), the research card (Add to request, Dismiss, its kept form), the answer
// chips and their preview, the pills of a sent message, and what a chat keeps (never the answer, D7). Nothing of an answer is
// kept anywhere but in this page’s memory (decision 4). Every word of the answer and its sources is drawn as text, never as
// markup, a link or anything loaded (D10). The answer is Markdown source (Model’s contract of 2026-12-20, amended at model-src
// a8da31e): the card draws its subset (headings, lists, tables, code, emphasis) as elements built from text nodes, with no
// innerHTML of its words; markup inside code shows as its own characters; a link is its words only.
//
// Importing it does nothing; the checks and the words are plain functions, so a check reads them in Node.

import { icon } from "./icons.js";
import { SHOW_AFTER, SHOWN_AT_LEAST } from "./busy.js";
import { modelState } from "./model-state.js";
import { wordsFor, sayFor, MODEL_WORDS } from "./model-words.mjs";
import { heldByText } from "./strip-code.mjs";
import { markdown } from "./reading.js";

/** The limits the page knows (app/web-research.mjs RESEARCH): a question of 500 characters, its count drawn from 450; 3 web
 *  items a request, pages and answers together (decision 3). */
/** The card’s rise (styles.css run-rise, 140 ms), with room for the frame it starts in: after it the card holds still. */
export const RISE_MS = 200;
export const LIMITS = Object.freeze({ question: 500, countFrom: 450, items: 3, answer: 6000 });

// ── The words (spec §1.1, §2, §3, §4, §5, §6, §8; W1, W4) ─────────────────────────────────────────────────────────────────
/** The one limit’s sentence (§1.1 row 5, §1.2, §4.3): on both menu rows and on Add to request. */
export const LIMIT = "Up to 3 web pages and answers can go with a request. Remove one to add another.";
export const ROW_WORDS = Object.freeze({
  offline: "Claudesign needs a network to search the web.", // after C3’s offline line (model-words.mjs), its single source
  claude: "Searching the web uses Claude Code.", // before Claude Code’s own reason (sayFor)
  unavailable: "Web search isn’t available on this Claude account. If you know the page, paste its address instead.", // spec-web-one-row.md §1.4: “Add a web page” is gone
});
/** Refused before any call, in the field’s line (§2.3, §5.1). {n}: the question’s length. */
export const REFUSED_WORDS = Object.freeze({
  "too-long": "A question can be up to 500 characters. This one has {n}.",
  code: "A question can’t hold code. Ask it in plain words.",
  offline: "This computer is offline. Claudesign needs a network to search the web.",
  waiting: "This search is already running. Wait for its answer, or press Esc to stop it.", // Enter again while it waits (F6)
});
/** After it started, in the block’s prose (§5.2). Claude Code’s own reasons are model-words.mjs’s (failedWords). */
export const FAILED_WORDS = Object.freeze({
  unavailable: "Web search isn’t available on this Claude account, so nothing was searched. If you know the page, paste its address from “+”.", // spec-web-one-row.md §1.4
  budget: "The search reached Claudesign’s limit for one search before it was done. Ask a narrower question.",
  timeout: "The search took longer than 2½ minutes, so Claudesign stopped it. Try again, or ask a narrower question.",
  "no-sources": "The search found no sources Claudesign could show, so there’s no answer. Try other words.",
  code: "A question can’t hold code. Ask it in plain words.",
  stopped: "Stopped before an answer came back. Nothing was kept.",
  // Baker’s own stop when Claude Code offered more than web search, before any search (§14.1): the server’s RESEARCH_SAID.tools.
  tools: "Claudesign stopped this search before it began, because Claude Code offered more than web search. Nothing was searched. If it happens again, tell whoever runs Claudesign.",
});
export const CARD_WORDS = Object.freeze({
  kicker: "Web search",
  trust: "An answer’s words aren’t trusted: they’re a model’s reading of search results. Check the sources before you rely on it. If you add it, the model is told to use it only as reference.",
  sources: "Sources", noSource: "No sources were found for this answer.", // ux-next, 2026-12-21: zero is plural everywhere, as “3 sources”
  dismiss: "Dismiss", add: "Add to request",
  added: "Added to the request below.", sent: "Sent with a request.", already: "It’s already in the request below.",
  dismissed: "Dismissed. The answer isn’t kept.", reloaded: "The answer isn’t kept after Claudesign reloads. Search again to see it.",
  copy: "Copy address", copied: "Copied.", notCopied: "It could not be copied here: select the text and press ⌘C.",
  removedSaid: "Answer removed",
});
/** The card of a search a file-chat message asked for (item 5, pick A; spec-web-one-row.md §3.2): no Add to request, since the
 *  request goes on with the answer by itself; its Dismiss is “Go on without it” (F11), working until the plan comes back. */
export const ASKED_WORDS = Object.freeze({
  without: "Go on without it",
  going: "Going on with this answer.", goingWithout: "Going on without it.",
  used: "The design already uses this answer. Undo its changes, then send the request again to leave it out.",
  ended: "This request has ended. To leave the answer out, send the request again.", // ux ruling R3, 2026-12-26
  full: "Not sent: this request already had 3 web pages and answers. Add this answer to your next request.", // the lead, 2026-12-26: the card becomes an ordinary one when the request ends
});
/** Why a source was left out (§4.2.6), one line per cause, in this order (LEFT_OUT’s): [one, many]. `limit` (past the 8 kept)
 *  is last (§14.2). */
export const LEFT_OUT_WORDS = Object.freeze({
  results: ["{n} source was left out: it wasn’t among the search results.", "{n} sources were left out: they weren’t among the search results."],
  private: ["{n} source was left out: its address leads to a computer or a private network.", "{n} sources were left out: their addresses lead to a computer or a private network."],
  credentials: ["{n} source was left out: its address has a name and password in it.", "{n} sources were left out: their addresses have a name and password in them."],
  scheme: ["{n} source was left out: it isn’t a web address.", "{n} sources were left out: they aren’t web addresses."],
  limit: ["{n} source was left out: an answer lists at most 8 sources.", "{n} sources were left out: an answer lists at most 8 sources."],
});
/** The block’s words for a search (§3.1, §3.2): a row’s label, and the header while the answer is written. */
export const BLOCK_WORDS = Object.freeze({ writing: "Writing the answer", stoppedRow: "stopped before this search" });

export const sourcesWord = (n) => (n ? `${n} ${n === 1 ? "source" : "sources"}` : "No sources"); // 0: an answer with no source (noSource; ux-next, 2026-12-21)
/** A search’s row, one form in every state (F11): Search for “{query}”. A query the stream gave empty is “Search the web”. */
export const searchLabel = (query) => { const q = String(query ?? "").replace(/\s+/g, " ").trim(); return q ? `Search for “${q}”` : "Search the web"; }; // no query: no empty “” (W3, §14.3); its header reads “Searching the web”
/** The question’s count at the line’s right (§2.1): from 450 characters, “468 of 500”; nothing below. */
export const countOf = (n) => (n >= LIMITS.countFrom ? `${n} of ${LIMITS.question}` : "");
const thousands = (n) => n.toLocaleString("en-US");

// ── The question (§2.3): the server’s own normal form (app/web-research.mjs checkQuestion), so the count is the server’s ─────
/** A typed question as the server will read it: line breaks as \n, control characters as spaces, trimmed. */
export const normalQuestion = (raw) => String(raw ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, (c) => (c === "\x1b" ? c : " ")).trim();
/** null: nothing to do (empty); { refused: "too-long", count } or { refused: "code" }; or { question }. The text rule is #39’s
 *  (strip-code.mjs heldByText), one rule with the server (D11, D12). */
export function checkQuestion(raw) {
  const q = normalQuestion(raw);
  if (!q) return null;
  if (q.length > LIMITS.question) return { refused: "too-long", count: q.length };
  if (heldByText(q)) return { refused: "code" };
  return { question: q };
}

// ── Claude Code, as the state says it (§1.1 rows 1 to 3) ───────────────────────────────────────────────────────────────
/** Claude Code’s own reason for the search to be off, from the state: { reason } or null (ready, unknown or still checking turn
 *  nothing off). Its program as the connect row reads it (programs["claude-code"]), else a listed Claude Code model’s entry.
 *  One rule with the server (§14.5, models.mjs refusalOf): models off, or not installed, signed out (an expired sign-in
 *  included), not set up, needs an update. Never a key account (its words are about artifacts; a search can run) or the usage
 *  limit (a guess from an earlier call: a run that meets it says so in its block). */
export function claudeCodeOff(state) {
  const own = state?.programs?.["claude-code"], entry = (state?.providers || []).find((p) => p?.type === "claude-cli");
  const from = own && typeof own.reason === "string" ? own : entry;
  const reason = typeof from?.reason === "string" ? from.reason : null;
  if (reason === "models-off") return { reason };
  if (from && ["not-installed", "signed-out", "not-set-up", "update-needed"].includes(from.status) && reason) return { reason };
  return null;
}
/** Why searching the web is off now, ranked; only the first that holds (§1.1): models off, offline, Claude Code not ready, web
 *  search refused for this account in this session, 3 web items. { why, rank } or null. total: the web items in the composer. */
export function searchOff({ state = modelState(), unavailable = false, total = 0 } = {}) {
  const cc = claudeCodeOff(state);
  if (cc?.reason === "models-off") return { rank: 1, why: sayFor("models-off") };
  if (state?.network?.status === "offline" || cc?.reason === "offline") return { rank: 2, why: `${wordsFor("offline").line} ${ROW_WORDS.offline}` };
  if (cc) return { rank: 3, why: `${ROW_WORDS.claude} ${sayFor(cc.reason, { name: "Claude Code", until: cc.until ?? undefined, noSwitch: true })}` };
  if (unavailable) return { rank: 4, why: ROW_WORDS.unavailable };
  if (total >= LIMITS.items) return { rank: 5, why: LIMIT };
  return null;
}
/** Enter on words while a search waits for the server in another file (Model’s ux, 2026-12-26): each file has its own field, one search
 *  at a time. name: that file’s, as its tab shows it, or empty. */
export const elsewhereWords = (name) => `A search is already running in ${name ? `“${name}”` : "another file"}. Wait for its answer, or stop it there.`;
/** A refusal before any call, in the field’s line (§5.1): the server’s code, as words. */
export function refusedWords(reason, count) {
  if (reason === "too-long") return Number.isInteger(count) ? REFUSED_WORDS["too-long"].replace("{n}", String(count)) : REFUSED_WORDS["too-long"].replace(/ This one has \{n\}\.$/, ""); // W3: no empty count
  if (reason === "code" || reason === "offline") return REFUSED_WORDS[reason];
  if (reason === "models-off") return sayFor("models-off");
  if (reason === "busy" || reason === "busy-here") return sayFor("busy-here");
  if (reason === "unavailable") return ROW_WORDS.unavailable;
  if (typeof reason === "string" && reason !== "no-answer" && Object.hasOwn(MODEL_WORDS, reason)) return `${ROW_WORDS.claude} ${sayFor(reason, { name: "Claude Code", noSwitch: true })}`;
  return sayFor("no-answer"); // `fields`, and anything else: never a designer’s doing
}
/** A failure after the start, in the block’s prose (§5.2): Baker’s words for its own codes, Claude Code’s for its own (noSwitch:
 *  choosing another model doesn’t help, research always runs on Claude Code). */
export function failedWords(reason) {
  if (typeof reason === "string" && Object.hasOwn(FAILED_WORDS, reason)) return FAILED_WORDS[reason];
  if (typeof reason === "string" && Object.hasOwn(MODEL_WORDS, reason)) return sayFor(reason, { name: "Claude Code", noSwitch: true });
  return sayFor("no-answer", { name: "Claude Code" });
}
/** The left-out lines (§4.2.6), in their order; none for a cause with 0. */
export const leftOutLines = (leftOut) => Object.keys(LEFT_OUT_WORDS).flatMap((k) => {
  const n = leftOut && Number.isInteger(leftOut[k]) && leftOut[k] > 0 ? leftOut[k] : 0;
  return n ? [LEFT_OUT_WORDS[k][n === 1 ? 0 : 1].replace("{n}", String(n))] : [];
});

// ── What the server answered (§11.4): read as plain data; the page draws what it gets ────────────────────────────────────
const str = (v, n) => (typeof v === "string" && v.length <= n ? v : null);
const isWeb = (u) => { try { const x = new URL(u); return (x.protocol === "http:" || x.protocol === "https:") && !!x.hostname && !x.username && !x.password; } catch { return false; } };
/** A 200 from /api/web/search: { question, answer (Markdown source, 1 to 6,000 characters), sources: 0 to 8 × { title, url, host },
 *  cut?, noSource?, leftOut, searches }, or null when it is not that shape (a source not a web address included: nothing is
 *  drawn of an answer that isn’t). noSource is read from the sources themselves: an empty list. */
export function answerOf(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  const answer = str(a.answer, LIMITS.answer), question = str(a.question, 2000);
  if (!answer || !answer.trim() || question === null || !Array.isArray(a.sources) || a.sources.length > 8) return null;
  const sources = [];
  for (const s of a.sources) {
    if (!s || typeof s !== "object" || typeof s.url !== "string" || !isWeb(s.url) || (s.title !== undefined && typeof s.title !== "string") || (s.host !== undefined && typeof s.host !== "string")) return null;
    const host = (s.host || new URL(s.url).hostname).replace(/^www\./i, "").replace(/^\[|\]$/g, "");
    sources.push({ title: String(s.title || "").replace(/[\u0000-\u001f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 300), url: s.url, host });
  }
  const leftOut = Object.fromEntries(Object.keys(LEFT_OUT_WORDS).map((k) => [k, Number.isInteger(a.leftOut?.[k]) && a.leftOut[k] > 0 ? a.leftOut[k] : 0]));
  return { question, answer, sources, ...(a.cut === true ? { cut: true } : {}), ...(sources.length ? {} : { noSource: true }), leftOut, searches: Number.isInteger(a.searches) && a.searches >= 0 ? a.searches : 0 };
}
/** The answer as the card draws it (D10): reading.js’s Markdown subset, every word a text node, links as their words only. */
export const answerView = (text) => Object.assign(markdown(text, { links: false }), { className: "md rc-answer" }); // not "said": a run’s .said is its prose (chat-kit), and .msg .said’s rules are the chat’s

// ── What goes with a request, and what a chat keeps (§4.5, §6; D7) ────────────────────────────────────────────────────────
/** What a request sends of an answer (the server’s readResearch takes it): its question, answer and sources’ titles and addresses. */
export const sendOf = (items) => items.map((it) => ({ question: it.question, answer: it.answer, sources: it.sources.map((s) => ({ title: s.title, url: s.url })) }));
/** What the designer’s message keeps of them (its pills): the question and the sources’ titles; never the answer or an address. */
export const shownOf = (items) => items.map((it) => ({ question: it.question, sources: it.sources.map((s) => s.title || s.host).filter(Boolean) }));
/** A research message as a chat keeps it (spec §6, the server’s researchMessage): never the answer, the unsure text, a query or
 *  an address. */
export const keptOf = (m) => ({ role: "model", kind: "research", text: "", question: m.question, sources: (m.sources || []).map((s) => (typeof s === "string" ? s : s?.title || s?.host || "")).filter(Boolean),
  searches: Number.isInteger(m.searches) ? m.searches : (m.steps || []).length, ended: m.ended || "failed", ...(m.ended === "failed" && typeof m.reason === "string" && { reason: m.reason }),
  ...(Number.isFinite(m.worked) && m.worked >= 0 && { worked: Math.round(m.worked) }), ...(m.at && { at: m.at }) });
/** The words that one source’s title, or titles, take in a pill’s tooltip (§4.5): titles only (D7). */
const titlesOf = (r) => (Array.isArray(r?.sources) ? r.sources : []).map((s) => (typeof s === "string" ? s : s?.title || s?.host || "")).filter(Boolean);

/** “Web search isn’t available on this Claude account”: remembered in this page’s memory for the rest of the session, for every
 *  chat (§1.1 row 4, Q5); a reload forgets it. */
let unavailable = false;

// ── One composer’s answers ────────────────────────────────────────────────────────────────────────────────────────────
/** deps: { h, kit (the chat’s chatKit), post(url, body, signal, onProgress) → Response, id, button() → the “+”, focusText(),
 *  changed() → the chips row is drawn again, total() → the web items in the composer (pages and answers), say(words) → the shared
 *  live region, notify(words), card: { open(owner, inner, first), close(back), owner() } → web-pages.js’s preview surface,
 *  titleOf(flow) → a file’s name as its tab shows it (a file’s chat only),
 *  host: { begin(m) → the message as stored in the chat, redraw(m), end(m), busy() → a request holds the composer,
 *  canTake() → why the composer can’t take a chip, or null } }. */
/** The field’s part a message’s search has none of (asked): nothing to show or close. */
const QUIET = Object.freeze({ here: () => false, open: () => false, spin() {}, busy() {}, refuse() {}, accepted() {} });
export function webResearch(deps) {
  const { h } = deps, host = deps.host || {};
  let items = []; // the answer chips, the file in front’s (putAway): { m, question, answer, sources, node, parts }
  const talk = new Map(); // a whole-file talk’s answers, by file, as the pages’ talk (web-pages.js)
  const cards = new Map(); // m → its card, for this session’s answers: painted in place, so its buttons keep the keyboard across a redraw
  const askedOf = new WeakMap(); // a search a message asked for → what its request gives it (asked)
  let wait = null, runs = 0, idN = 0;

  // ── The one field (spec-web-one-row.md §1): web-pages.js’s, which reads a link’s page or searches for words. A search is
  // started from it with `ui`, what this needs of it, in the file it was typed in, whichever is in front by then: { here() → that file is
  // in front, open() → it is still open, spin(on) → the spinner in its icon’s place,
  // busy(on) → read-only and aria-busy while it waits, refuse(words) → the reason in its line, its text kept and selected,
  // accepted() → it closes, its text taken }.
  /** Enter on words (§1.6): the question checked and the reasons that hold now, in the field’s line, before any call. */
  function enter(raw, ui) {
    // Waiting for the server: Enter again starts nothing and says why (F5, F6). Typed in another file, Esc here wouldn’t stop it: its own words.
    if (wait) return ui.refuse(waiting() ? REFUSED_WORDS.waiting : elsewhereWords(deps.titleOf?.(wait.where?.flow) || ""));
    const got = checkQuestion(raw);
    if (!got) return; // empty: nothing happens
    const off = got.refused ? null : searchOff({ unavailable });
    const why = got.refused ? refusedWords(got.refused, got.count) : off && off.rank <= 4 ? off.why : host.busy?.() ? sayFor("busy-here") : null; // a reason that came on since the menu opened; a request running here, said before asking (F6), as the server’s 409 busy
    if (why) return ui.refuse(why); // the field keeps its text, selected, and the focus
    search(got.question, deps.about?.(), ui);
  }
  /** A search a file-chat message asked for (item 5, pick A): today’s run and block, with no field. The request that asked holds the
   *  composer, so nothing here asks whether a request runs; own: { host: { begin(m), redraw(m), end(m) } for its block, stopped()
   *  when its Stop is pressed (the composer’s Stop finds the block’s `stop`), withoutOff(m) → why “Go on without it” is off, or
   *  null, without(m) on its press, status(m) → its status line }. Resolves once, however it ends: { m (its message, or null when
   *  it was refused before it began), answer (as a request sends it, or null), reason (why there is none) }. */
  function asked(question, where, own = {}) {
    return new Promise((done) => { search(question, where, QUIET, { ...own, done }); });
  }
  /** Whether the search waiting for the server is the one typed in the file in front. */
  const waiting = () => !!wait && wait.ui.here();
  /** Esc, Cancel, or the field closed while it waits for the server: the post is given up. Another file’s waits on. */
  function cancel() { if (waiting()) { wait.ctrl.abort(); endWait(); } }
  // ── Busy on the field (F5): nothing before 180 ms, then the spinner in the icon’s place for at least 300 ms ───────────────
  function startWait(ctrl, ui, where) {
    wait = { ctrl, ui, where, shownAt: 0, timer: setTimeout(() => { if (wait?.ctrl === ctrl) { wait.shownAt = performance.now(); ui.spin(true); } }, SHOW_AFTER) };
    ui.busy(true);
  }
  async function waitShown() { for (let left; wait?.shownAt && (left = wait.shownAt + SHOWN_AT_LEAST - performance.now()) > 0;) await new Promise((r) => setTimeout(r, left)); }
  function endWait() { if (!wait) return; const { ui } = wait; clearTimeout(wait.timer); wait = null; ui.busy(false); ui.spin(false); }

  // ── The run (§2.2, §3): one progress block in the chat (F12, F15, F16) ───────────────────────────────────────────────────
  /** where: the chat the question was typed in (deps.about() at Enter): its block starts there, whichever file is open when
   *  the server accepts (§2.2). */
  async function search(question, where, ui, own = null) {
    const run = own ? 0 : ++runs, ctrl = new AbortController(), host2 = own?.host || host;
    if (!own) startWait(ctrl, ui, where);
    own?.signal?.addEventListener?.("abort", () => ctrl.abort(), { once: true }); // the request’s Stop, before its block began
    let m = null, accepting = null;
    const draft = { role: "model", kind: "research", text: "", question, steps: [], pending: true, since: Date.now(), stop: () => { ctrl.abort(); own?.stopped?.(); }, ...(own && { asked: true }) };
    const cur = () => m || draft;
    // Accepted: the server’s { accepted } line, or failing it the first search or phase. The field closes once its spinner has
    // shown its 300 ms, the block starts in the chat it was typed in, and the focus goes to the prompt’s text.
    const accept = () => accepting ||= (async () => {
      await waitShown();
      if ((!own && run !== runs) || ctrl.signal.aborted) return;
      if (!own && host.busy?.()) { ctrl.abort(); endWait(); ui.refuse(sayFor("busy-here")); return; } // a request started meanwhile: one pending message a chat (F15)
      if (!own) endWait();
      const here = ui.here();
      ui.accepted();
      draft.since = Date.now();
      m = host2.begin ? host2.begin(draft, where) || draft : draft;
      if (own) askedOf.set(m, own);
      deps.changed();
      if (here) deps.focusText(); // the field closed; a message’s search, or one typed in another file, moves nothing (C6)
    })();
    const progress = (p) => {
      if (!p || typeof p !== "object") return;
      if (p.accepted === true) return void accept();
      const t = cur();
      if (p.search && typeof p.search === "object") {
        // A line for a search already drawn (the same id) gives its query later: the same row takes it in place, at the same
        // height (§14.3, L1). The server sends no id today: each line is a new search.
        const id = typeof p.search.id === "string" && p.search.id ? p.search.id : null, same = id && t.steps.find((s) => s.id === id);
        if (same) { if (String(p.search.query ?? "").trim()) same.label = searchLabel(p.search.query); }
        else {
          for (const s of t.steps) if (s.status === "active") s.status = "done";
          t.steps.push({ kind: "search", label: searchLabel(p.search.query), status: "active", ...(id && { id }) });
        }
        t.searches = t.steps.length;
      } else if (p.phase === "writing") {
        for (const s of t.steps) if (s.status === "active") s.status = "done";
        t.phase = BLOCK_WORDS.writing;
      } else return;
      accept();
      if (m) host2.redraw?.(m);
    };
    let res = null, thrown = null;
    try { res = await deps.post("/api/web/search", { question }, ctrl.signal, progress); } catch (e) { thrown = e; }
    let out = null, reason = null, said = null;
    if (thrown) reason = thrown.name === "AbortError" ? "stopped" : "no-answer";
    else if (res.status === 200) { out = answerOf(await res.json().catch(() => null)); if (!out) reason = "form"; }
    else { const a = await res.json().catch(() => null); reason = typeof a?.reason === "string" ? a.reason : "no-answer"; said = a; }
    if (own && !m && !accepting && !out) { // a message’s search refused before it began: its request says why and goes on (F6)
      if (reason === "unavailable") unavailable = true;
      return own.done({ m: null, answer: null, reason, said });
    }
    if (!m && !accepting && !out) { // refused before it started: in the field’s line, where the designer is looking (§2.2, F6); no block
      if (reason === "stopped") return endWait();
      await waitShown(); endWait();
      if (reason === "unavailable") unavailable = true;
      if (ui.open()) ui.refuse(refusedWords(reason, said?.count));
      return;
    }
    if (!m) { await accept(); if (!m) return own?.done({ m: null, answer: null, reason: reason || "stopped", said }); } // a 200 before any line: it was accepted
    if (reason === "tools") m.steps = []; // stopped before any search: no rows, so no header (§14.1)
    if (reason === "stopped" && own?.dropped?.()) { // “Go on without it” ended it during the search: not used, not stopped (§2.10.4); its request goes on
      for (const s of m.steps) if (s.status === "active") s.status = "waiting";
      Object.assign(m, { pending: false, stop: null, stopping: false, worked: Date.now() - m.since, searches: m.steps.length, phase: undefined, ended: "unused" });
      host2.end?.(m);
      return own.done({ m, answer: null, reason });
    }
    for (const s of m.steps) if (s.status === "active") s.status = reason === "stopped" ? "waiting" : reason ? "failed" : "done";
    if (reason === "stopped") for (const s of m.steps) if (s.status === "waiting" && !s.reason) s.reason = BLOCK_WORDS.stoppedRow;
    if (reason === "unavailable") unavailable = true;
    Object.assign(m, { pending: false, stop: null, stopping: false, worked: Date.now() - m.since, searches: m.steps.length, phase: undefined });
    if (out) {
      Object.assign(m, { ended: "done", card: out, sources: out.sources.map((s) => s.title || s.host), summary: `Answer ready: ${out.sources.length ? sourcesWord(out.sources.length) : "no sources"}.` });
    } else {
      const leftOut = reason === "no-sources" && said?.leftOut && typeof said.leftOut === "object" ? said.leftOut : null;
      Object.assign(m, { ended: reason === "stopped" ? "stopped" : "failed", reason, error: failedWords(reason), ...(leftOut && { leftOut }) });
    }
    host2.end?.(m);
    own?.done({ m, answer: out ? sendOf([out])[0] : null, reason });
  }

  // ── The research card (§4) ────────────────────────────────────────────────────────────────────────────────────────────
  /** Why Add to request is off now (§4.3), the first that holds; null when it is on. */
  function addOff(m) {
    if (items.some((it) => it.m === m)) return CARD_WORDS.already;
    if (deps.total() >= LIMITS.items) return LIMIT;
    return host.canTake?.() || null;
  }
  const textNode = (t) => globalThis.document.createTextNode(t);
  const copyButton = (s) => h("button", { type: "button", class: "rc-copy", "aria-label": `Copy the address of ${s.title || s.host}`, title: CARD_WORDS.copy,
    onclick: async () => { try { await navigator.clipboard.writeText(s.url); deps.notify?.(CARD_WORDS.copied); } catch { deps.notify?.(CARD_WORDS.notCopied); } } }, icon("copy"));
  /** A source’s row (§4.2.7): its number, its title and host, Copy; kept (after a reload or a Dismiss): its number and title only. */
  const sourceRow = (s, i, kept) => {
    const title = typeof s === "string" ? s : s.title || s.host, host2 = typeof s === "string" || !s.title || s.title === s.host ? "" : s.host; // an untitled source is titled by its host (the server): once
    return h("div", { class: "rc-src", role: "listitem" }, h("span", { class: "rc-n" }, String(i + 1)),
      h("div", { class: "rc-text" }, h("span", { class: "rc-title", title }, title), !kept && host2 && h("span", { class: "rc-host" }, host2)),
      !kept && copyButton(s));
  };
  const line = (cls, text) => h("p", { class: cls }, icon("info", { size: 12 }), h("span", {}, text));
  const sourcesList = (list, kept) => list.length > 0 && h("div", { class: "rc-sources" }, h("div", { class: "rc-label" }, CARD_WORDS.sources), h("div", { role: "list" }, ...list.map((s, i) => sourceRow(s, i, kept))));
  /** The card’s parts: whole (this session) or kept (§6: after a reload or a Dismiss; the question and the titles, its line).
   *  { nodes, parts }: parts are the whole card’s status line and buttons, painted in place. */
  function cardParts(m, qid) {
    const head = [h("div", { class: "rc-kicker" }, icon("search", { size: 12 }), h("span", {}, CARD_WORDS.kicker)), h("p", { class: "rc-question", id: qid, title: m.question }, m.question)];
    if (!m.card) return { nodes: [...head, sourcesList(m.sources || [], true), line("rc-kept", m.dismissed ? CARD_WORDS.dismissed : CARD_WORDS.reloaded)].filter(Boolean), parts: null };
    const c = m.card, own = askedOf.get(m), parts = own ? {
      status: h("p", { class: "fix-status", "aria-live": "polite" }),
      without: h("button", { type: "button", class: "quiet fix-all rc-without", onclick: () => goWithout(m) }, ASKED_WORDS.without),
    } : {
      status: h("p", { class: "fix-status", "aria-live": "polite" }),
      dismiss: h("button", { type: "button", class: "quiet fix-all rc-dismiss", onclick: () => dismiss(m) }, CARD_WORDS.dismiss),
      add: h("button", { type: "button", class: "quiet fix-all rc-add", onclick: () => addToRequest(m) }, CARD_WORDS.add),
    };
    return { parts, nodes: [...head, answerView(c.answer),
      line("rc-trust web-trust", CARD_WORDS.trust),
      ...leftOutLines(c.leftOut).map((t) => line("rc-left", t)),
      c.sources.length ? sourcesList(c.sources, false) : line("rc-left rc-nosource", CARD_WORDS.noSource),
      own ? h("div", { class: "fix-bar rc-acts" }, parts.status, parts.without) : h("div", { class: "fix-bar rc-acts" }, parts.status, parts.dismiss, parts.add)].filter(Boolean) };
  }
  /** The card of a message, made once for this session’s answer and painted in place after (its buttons keep the keyboard
   *  across the chat’s redraw); the kept form is made each time, as it has nothing to keep. */
  function cardOf(m) {
    let c = cards.get(m);
    if (!c) {
      const qid = `${deps.id}-research-q-${++idN}`, { nodes, parts } = cardParts(m, qid);
      c = { node: h("section", { class: "research-card", "aria-labelledby": qid }, ...nodes), qid, parts };
      if (!parts) return c.node; // the kept form, made at each redraw: it never rises (a reload, another file’s chat), so it never moves
      // The card rises in once (F8), when its answer arrives: the chat draws again by moving the same node, and a node put back
      // in the page starts its animation again, so the rise is a class taken off once it has played; a redraw never moves it (L1).
      c.node.classList.add("rise"); setTimeout(() => c.node.classList.remove("rise"), RISE_MS);
      cards.set(m, c);
    }
    paintCard(m);
    return c.node;
  }
  /** Add to request’s state and the status line, in place (§4.3): aria-disabled with its reason, never disabled (F7). */
  function paintCard(m) {
    const c = cards.get(m);
    if (!c?.parts) return;
    const own = askedOf.get(m);
    if (own) { // a message’s search (§3.2): “Go on without it”, aria-disabled with its reason (F7), and the request’s status line
      const why = own.withoutOff?.(m) || null, words = own.status?.(m) || "", { without, status } = c.parts;
      if (why) { without.setAttribute("aria-disabled", "true"); without.title = why; } else { without.removeAttribute("aria-disabled"); without.removeAttribute("title"); }
      if (status.textContent !== words) { status.textContent = words; status.title = words; }
      return;
    }
    const why = addOff(m), { add, status } = c.parts;
    if (why) { add.setAttribute("aria-disabled", "true"); add.title = why; } else { add.removeAttribute("aria-disabled"); add.removeAttribute("title"); }
    const words = items.some((it) => it.m === m) ? CARD_WORDS.added : m.sentWith ? CARD_WORDS.sent : "";
    if (status.textContent !== words) { status.textContent = words; status.title = words; }
  }
  const paintCards = () => { for (const m of cards.keys()) paintCard(m); };
  function addToRequest(m) {
    if (!m.card || addOff(m)) return;
    items.push(build({ m, question: m.question, answer: m.card.answer, sources: m.card.sources }));
    m.sentWith = false;
    deps.changed(); // the chips row; every card’s Add (the limit) with it, and its status line, which says it (polite): said once
    // The button keeps the focus (F5’s rule for a pressed control), now aria-disabled with its reason.
  }
  /** “Go on without it” (§3.2): the request plans again without the answer; the button keeps the focus, now off with its reason. */
  function goWithout(m) {
    const own = askedOf.get(m), b = cards.get(m)?.parts?.without;
    if (!own || !b || b.getAttribute("aria-disabled") === "true") return;
    own.without?.(m);
    paintCard(m);
  }
  /** A message’s search whose request gave back what it took (app.js givesBack): its card becomes an ordinary one, in place, so its
   *  answer can be added to the retry (Add to request) and is never searched for and paid twice. */
  function released(m) {
    if (!askedOf.has(m)) return;
    askedOf.delete(m);
    const c = cards.get(m);
    if (!c?.parts) return;
    const { nodes, parts } = cardParts(m, c.qid);
    c.node.replaceChildren(...nodes); c.parts = parts; // no motion (§10)
    paintCard(m);
  }
  function dismiss(m) {
    const it = items.find((x) => x.m === m);
    if (it) remove(it, { focus: false, quiet: true });
    const c = cards.get(m);
    cards.delete(m);
    Object.assign(m, { card: null, dismissed: true }); // the answer leaves the page’s memory (§4.4)
    if (c) c.node.replaceChildren(...cardParts(m, c.qid).nodes); // the kept form, in place (§10: no motion)
    deps.focusText();
  }

  // ── The answer chip (§4.5) and its preview ────────────────────────────────────────────────────────────────────────────
  function build(it) {
    const n = it.sources.length, cut = it.question.length > 40 ? `${it.question.slice(0, 39)}…` : it.question;
    const name = h("button", { type: "button", class: "name", "aria-haspopup": "dialog", title: `${it.question}\n${sourcesWord(n)}. Press to see the answer.`, onclick: () => toggleCard(it) }, it.question);
    const x = h("button", { type: "button", class: "web-remove", "aria-label": `Remove the answer to “${cut}”`, title: "Remove", onclick: () => remove(it) }, icon("close", { size: 12 }));
    it.parts = { name, x };
    it.node = h("span", { class: "file web-chip research" }, h("span", { class: "web-ico" }, icon("search")), name, h("span", { class: "dot", "aria-hidden": "true" }, "·"), h("span", { class: "meta" }, sourcesWord(n)), x);
    return it;
  }
  function remove(it, { focus = true, quiet = false } = {}) {
    const i = items.indexOf(it);
    if (i < 0) return;
    if (deps.card?.owner() === it) deps.card.close();
    items.splice(i, 1);
    deps.changed();
    if (!quiet) deps.say?.(CARD_WORDS.removedSaid);
    if (!focus) return;
    const next = items[i] || items[i - 1];
    if (next) next.parts.name.focus(); else deps.focusText();
  }
  function toggleCard(it) { if (deps.card?.owner() === it) deps.card.close(true); else openCard(it); }
  /** The preview (§4.5): phase 1’s card, its body what the model gets of this answer. */
  function openCard(it) {
    const titleId = `${deps.id}-research-card-title`;
    const region = h("div", { class: "web-text", tabindex: "0", role: "region", "aria-label": "The answer the model gets" }, textNode(it.answer)); // the Markdown source, as the model gets it
    const removeBtn = h("button", { type: "button", class: "quiet", onclick: () => remove(it) }, "Remove");
    const inner = h("div", { class: "web-card research", role: "dialog", "aria-modal": "false", "aria-labelledby": titleId },
      h("header", {},
        h("div", { class: "web-head" },
          h("div", { class: "web-title", id: titleId, title: it.question }, it.question),
          h("div", { class: "web-addr" }, `${CARD_WORDS.kicker} · ${sourcesWord(it.sources.length)}`)),
        h("button", { type: "button", class: "web-close", "aria-label": "Close", title: "Close (Esc)", onclick: () => deps.card.close(true) }, icon("close"))),
      h("div", { class: "web-trust" }, icon("info", { size: 12 }), h("span", {}, CARD_WORDS.trust)),
      region,
      it.sources.length ? h("div", { class: "rc-sources" }, h("div", { class: "rc-label" }, CARD_WORDS.sources), h("div", { role: "list" }, ...it.sources.map((s, i) => sourceRow(s, i, false))))
        : h("div", { class: "web-trust rc-nosource" }, icon("info", { size: 12 }), h("span", {}, CARD_WORDS.noSource)),
      h("footer", { class: "web-foot" }, h("span", { class: "web-count" }, `${thousands(it.answer.length)} characters`), h("span", { class: "web-acts" }, removeBtn)));
    deps.card?.open(it, inner, region);
  }

  // ── What the composer and the chats call ─────────────────────────────────────────────────────────────────────────────
  /** Take the answers out of the composer for a request (as web-pages.js take): `send` for the body, `shown` for the designer’s
   *  message, `back` for restore, `list` for sent(). Add is on again on each one’s card (§4.3). */
  function take(flow = null, goesOn = false, was = null) { // was: as web-pages.js take
    const fresh = was ? was.back : items.splice(0);
    if (deps.card?.owner() && fresh.includes(deps.card.owner())) deps.card.close();
    let list = fresh;
    if (flow != null) {
      if (fresh.length) talk.set(flow, fresh); else if (!goesOn) talk.delete(flow);
      list = fresh.length ? fresh : talk.get(flow) || [];
    }
    if (fresh.length) deps.changed();
    return { send: sendOf(list), shown: shownOf(list), back: fresh, list };
  }
  /** The composer’s answers leave with their file (web-pages.js putAway, which has the field), and come back with it. */
  function putAway() { const away = items; items = []; return away; }
  function takeOut(away) { items = away; }
  /** A file has another address, or went to the Trash: its open question’s answers go with it (as app.js’s ask.open). */
  function moved(from, to) {
    if (talk.has(from)) { talk.set(to, talk.get(from)); talk.delete(from); }
    if (wait?.where?.flow === from) wait.where.flow = to; // a search still waiting for the server starts its block in the file at its new address
  }
  function gone(test) {
    for (const ref of [...talk.keys()]) if (test(ref)) talk.delete(ref);
    if (wait?.where?.flow && test(wait.where.flow)) cancel(); // a search still waiting in a file put in the Trash: given up, so another file’s search isn’t kept off until the server answers
  }
  /** The answers a request’s body carries: each card says “Sent with a request.” (§4.3). Not at take(): a quick start takes the
   *  composer’s answers and sends none of them. */
  function sent(t) {
    for (const it of t?.list || []) if (!it.m.sentWith) { it.m.sentWith = true; paintCard(it.m); }
  }
  /** A request not sent puts its answers back, before any added since, up to the limit; one already there is not doubled. */
  function restore(t) {
    const back = (t?.back || []).filter((it) => it.m.card && !items.some((x) => x.m === it.m));
    if (!back.length) return 0;
    const room = Math.max(0, LIMITS.items - deps.total());
    for (const it of back) it.m.sentWith = false;
    items.unshift(...back.slice(0, room));
    deps.changed();
    return Math.max(0, back.length - room);
  }
  /** The answers in the designer’s message (§4.5), after its pages: not pressable. */
  const pills = (list) => (Array.isArray(list) ? list : []).filter((r) => r && typeof r.question === "string" && r.question).map((r) => {
    const titles = titlesOf(r);
    return h("span", { class: "file web-pill research", title: `${CARD_WORDS.kicker}: ${r.question}${titles.length ? `\nSources: ${titles.join("; ")}` : ""}` }, icon("search", { size: 12 }), h("span", { class: "name" }, r.question));
  });
  /** A research message in the chat (§3, §4, §6): its block, then the card, or the reason it ended without one, then its foot. */
  function message(m) {
    const ended = m.pending ? null : m.ended || (m.error ? "failed" : "done"), bad = ended === "failed" || ended === "stopped";
    const words = bad ? (typeof m.error === "string" && m.error) || (ended === "stopped" ? FAILED_WORDS.stopped : failedWords(m.reason)) : "";
    return h("div", { class: ["msg", "model", "research", bad && "error", m.pending && "pending"].filter(Boolean).join(" ") },
      deps.kit.block(m, ""),
      bad && h("p", { class: "said" }, words),
      ...(bad && m.reason === "no-sources" ? leftOutLines(m.leftOut).map((t) => line("rc-left meta note", t)) : []),
      ended === "done" && cardOf(m),
      !m.pending && m.worked >= 1000 && h("div", { class: "foot" }, deps.kit.runNote("", { worked: m.worked })));
  }

  return {
    search: enter, asked, cancel, chips: () => items.map((it) => it.node),
    rowOff: () => searchOff({ unavailable, total: deps.total() }), count: () => items.length, waiting, putAway, takeOut,
    take, moved, gone, sent, restore, pills, message, kept: keptOf, paintCards, released, cards: () => cards.size,
  };
}

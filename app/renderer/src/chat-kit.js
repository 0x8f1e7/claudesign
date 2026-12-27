// What both chats draw the same way (owner, 2026-12-03: the file's chat and a design system's chat are one design): a
// request at work (what it is doing now and for how long, the steps of its plan as a checklist, what the model has read),
// what stays of that under the answer, and the quiet line under an answer (the model, time and cost; the rest on hover).
// The page passes its own h(); nothing here knows which chat it is in.

import { icon } from "./icons.js";
import { PLAN_SAID } from "./new-file-words.mjs"; // a waiting plan's header (headOf)

/** "12s", "1m 05s", "1h 02m": a length of time, as the progress block says it (canvas-progress-block-ux.md §2.6). */
/** A model's name in an answer's note, one form wherever it shows: Claude Code's
 *  short names and the Anthropic API's ids as the model picker writes them (“Sonnet”, “Opus 5.5”); any other name as it came. */
const MODEL_NAMES = { sonnet: "Sonnet", opus: "Opus", haiku: "Haiku", fable: "Fable" };
export const modelShown = (p) => {
  const x = String(p).match(/^(?:claude-)?(sonnet|opus|haiku|fable)(?:-(\d+)-(\d+)(?:-\d{8})?)?$/i);
  return x ? `${MODEL_NAMES[x[1].toLowerCase()]}${x[2] ? ` ${x[2]}.${x[3]}` : ""}` : p;
};

export const duration = (ms) => { const s = Math.max(0, Math.floor((Number(ms) || 0) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s` : `${Math.floor(s / 3600)}h ${String(Math.floor(s / 60) % 60).padStart(2, "0")}m`; };
/** How long a request has been running. */
export const elapsed = (since) => duration(Date.now() - since);
setInterval(() => { for (const el of document.querySelectorAll(".elapsed[data-since]")) el.textContent = elapsed(Number(el.dataset.since)); }, 1000);

/** A request's progress as the server reports it while the model works (dev-server.mjs keptOpen): what it read, and what
 *  it is doing ("Thinking", "Writing the answer"). Kept on the message: reads [{ tool, target, during }], phase. A read made
 *  while steps are at work keeps their places in the plan (during), so it is said in their detail (rowsOf). The server keeps
 *  only a read's tool and target (cleanTrail), so after a reload every read is said in the one reads row. */
export function takeProgress(m, p) {
  if (!p || typeof p !== "object") return false;
  if (p.read && typeof p.read.target === "string") {
    const during = (m.steps || []).flatMap((s, i) => (s.status === "active" ? [i] : []));
    (m.reads ||= []).push({ tool: String(p.read.tool || "Read"), target: p.read.target.slice(0, 200), ...(during.length && { during }) });
    if (m.reads.length > 200) m.reads.shift();
    return true;
  }
  if (typeof p.phase === "string") { m.phase = p.phase.slice(0, 60); return true; }
  // M-1 (F6): the server's sentence that the model may have read only part of the request, from a progress line or from the
  // answer (app.js keptAnswer). Kept once on the reply, the first one, and drawn under its answer when it settles: nothing to draw now.
  if (typeof p.warning === "string") { if (!m.warning && p.warning.trim()) m.warning = p.warning.trim().slice(0, 400); return false; }
  return false;
}

/** A read as a designer says it (canvas-progress-block-ux.md §3, W1): the part of the design system it is, from the design
 *  system format's own layout, never from one
 *  system's names (D1). Never a path, a file ending, a pattern or a tool's name: a search's pattern is not shown at all.
 *  A component is named by the nearest folder above the file that holds a README.md, as the folders in readmes show
 *  (readmeFolders of the same message's reads), else by the file's own folder: a folder under components/ can be a group
 *  (ux ruling 3, 2026-12-16). */
export function readWords(read, readmes = null) {
  const tool = read?.tool, target = typeof read?.target === "string" ? read.target : "";
  if (tool === "Grep") return "a search of the design system";
  if (tool === "Glob") return /\bcomponents\b/i.test(target) ? "a look through the components" : "a look through the design system";
  if (tool !== "Read") return "a design system file";
  const segs = segsOf(target), file = (segs.at(-1) || "").toLowerCase(), at = segs.indexOf("components");
  let k = at >= 0 && segs.length > at + 2 ? segs.length - 2 : -1;
  for (let i = k; readmes && i > at; i--) if (readmes.has(segs.slice(at, i + 1).join("/"))) { k = i; break; }
  const name = k > at ? segs[k].replace(/[\u0000-\u001f]/g, "").trim() : "";
  if (name) return file === "preview.html" ? `the ${name} preview` : `the ${name} component`;
  if (file === "tokens.json" || file === "tokens.css") return "the tokens";
  if (file === "readme.md" && segs.slice(0, -1).every((s) => s === "project")) return "the overview";
  if (file.endsWith(".css")) return "the styles";
  return "a design system file";
}
const segsOf = (target) => String(target || "").split(/[\\/]/).filter(Boolean);
/** The folders under components/ that a README.md was read from, by their path from components/ on: readWords' evidence. */
export const readmeFolders = (reads) => new Set((Array.isArray(reads) ? reads : []).flatMap((r) => {
  const segs = r?.tool === "Read" ? segsOf(r.target) : [], at = segs.indexOf("components");
  return at >= 0 && segs.length > at + 2 && segs.at(-1).toLowerCase() === "readme.md" ? [segs.slice(at, -1).join("/")] : [];
}));
/** A read as the live header says it while it is made (ux ruling 1, 2026-12-16): a verb, then the row's object. */
export function readingWords(read, readmes = null) {
  if (read?.tool === "Grep") return "Searching the design system";
  if (read?.tool === "Glob") return /\bcomponents\b/i.test(String(read.target || "")) ? "Looking through the components" : "Looking through the design system";
  return `Reading ${readWords(read, readmes)}`;
}

const STEP_KINDS = ["read", "add", "change", "link", "review", "search", "picture"]; // search: a web search’s one kind (spec-web-research.md §3); picture: a picture’s (make-picture.js, ux gap note B3)
/** The kind of a step saved before steps had one (canvas-progress-block-ux.md §2.3), from its label's first word: Add, Copy
 *  and Build add a screen, Link links, and anything else (Change, Fix) changes one. */
export const kindOfLabel = (label) => { const w = String(label || "").trim().split(/\s+/)[0]; return /^(Add|Copy|Build)$/.test(w) ? "add" : w === "Link" ? "link" : "change"; };

/** One search or one look read alone: the past of its live words (readingWords), not "Read a search of…" (2026-12-16). */
const ONE_PART = { "a search of the design system": "Searched the design system", "a look through the components": "Looked through the components", "a look through the design system": "Looked through the design system" };
/** "Read: the Button component, the tokens and 12 more.": the parts read, once each, in order, the first 30. */
const readLine = (parts) => `Read: ${parts.slice(0, 30).join(", ")}${parts.length > 30 ? ` and ${parts.length - 30} more` : ""}.`;
const partsOf = (reads, readmes) => [...new Set(reads.map((r) => readWords(r, readmes)))];
/** A request's rows (canvas-progress-block-ux.md §2.3, §3): the reads made outside any step as one row before the steps, "Read 6
 *  parts of the design system", or with one part that part, "Read the Button component" (ux ruling 2; none, no row), then its plan's steps, each with its kind (an old step's from its label). A read
 *  made while a step was at work is said in that step's detail, not in a row of its own. Each row's read is its readLine. */
export function rowsOf(m) {
  const steps = Array.isArray(m?.steps) ? m.steps : [], reads = Array.isArray(m?.reads) ? m.reads : [];
  const inStep = (r) => Array.isArray(r.during) && r.during.some((i) => steps[i]);
  const readmes = readmeFolders(reads), rows = [], free = partsOf(reads.filter((r) => !inStep(r)), readmes);
  if (free.length) rows.push({ kind: "read", label: free.length === 1 ? ONE_PART[free[0]] || `Read ${free[0]}` : `Read ${free.length} parts of the design system`, status: m.pending && !steps.some((s) => s.status === "active") ? "active" : "done", read: readLine(free) });
  steps.forEach((s, i) => {
    const parts = partsOf(reads.filter((r) => inStep(r) && r.during.includes(i)), readmes);
    rows.push({ kind: STEP_KINDS.includes(s.kind) ? s.kind : kindOfLabel(s.label), label: s.label, status: s.status, ...(s.reason && { reason: s.reason }), ...(parts.length && { read: readLine(parts) }), ...(typeof s.tip === "string" && s.tip && { tip: s.tip }) }); // tip: a row whose whole sentence is longer than its label (a new file's size step, V2)
  });
  return rows;
}

/** The model's usage under an answer, as one line of parts ("sonnet · 9.8s · $0.106 · 33k read (11k reused), 1.6k written · …"). */
export function usedBy(out) {
  const k = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n)), t = out.tokens;
  return [out.model, out.ms != null && `${(out.ms / 1000).toFixed(1)}s`, out.costUsd != null && `$${out.costUsd.toFixed(3)}`,
    t && `${k(t.in + t.cached)} read${t.cached ? ` (${k(t.cached)} reused)` : ""}, ${k(t.out)} written`,
    out.turns > 1 && `read the design system (${out.turns - 1} ${out.turns === 2 ? "step" : "steps"})`].filter(Boolean).join(" · ");
}

/** shown: how a step's words are drawn (the file's chat puts screen names in for the file names kept: app.js shownText). */
const STOPPED = "it was stopped before this", ASKED = "the model asked a question first", AWAY = "you opened another file while it worked";
/** A step's reason as its detail says it (§2.5): Baker's own words for a step not reached, the rest as a sentence. */
export const reasonSentence = (why) => { const v = String(why || "").trim(); return !v ? "" : v === STOPPED ? "Stopped before this step." : v === ASKED ? "The model asked a question first." : v === AWAY ? "Not done: you opened another file while it worked." : v[0].toLocaleUpperCase() + v.slice(1) + (/[.!?…]$/.test(v) ? "" : "."); };
/** A settled request's header (§2.2) and whether its rows are open by the end rule (§2.4): closed when all of it was done,
 *  open when a step failed or wasn't reached, or the run was stopped, asked first or failed. The kinds: its icons, at most 3,
 *  in order of first use. A stop, a question and a failure are read from what is kept: the steps' reasons (settleSteps) and
 *  the words the run wrote in its meta and text. */
export function headOf(m, rows = rowsOf(m), shown = (v) => v) {
  const steps = Array.isArray(m?.steps) ? m.steps : [], n = steps.length, done = steps.filter((s) => s.status === "done").length;
  const meta = String(m?.meta || "").split(" · ");
  const stopped = steps.some((s) => s.reason === STOPPED) || meta.includes("Stopped") || /^Stopped\b/.test(String(m?.text || "")) || m?.ended === "stopped";
  const asked = !stopped && (steps.some((s) => s.reason === ASKED) || meta.some((p) => /^asks /.test(p)));
  // The screen it asked about, which the foot no longer says once the header does (team ruling, 2026-12-16; F6), named as the
  // steps name screens: "Asked about Login first".
  const about = asked && meta.map((p) => /^asks before going on with (.+)$/.exec(p)?.[1]).find(Boolean);
  const failed = !stopped && !asked && (!!m?.error || m?.ended === "failed");
  // A web search’s block counts its searches, not steps (spec-web-research.md §3.1): “3 searches”, “Stopped · 2 searches”.
  if (n && steps.every((s) => s.kind === "search")) { const did = searchesWord(done); return { words: stopped ? `Stopped · ${did}` : failed ? `Couldn’t finish · ${did}` : did, open: stopped || failed, kinds: ["search"] }; }
  // A picture’s block says how it ended, not its steps (ux gap note B3): folded when made, open on a stop or a failure (F16).
  if (n && steps.every((s) => s.kind === "picture")) return { words: stopped ? "Stopped" : failed ? "Couldn’t make the picture" : "Made a picture", open: stopped || failed, kinds: ["picture"] };
  // A plan waiting in its block (spec-plan-in-block.md §1): not everything is done, so its rows stay open (F16), and it says it waits;
  // a plan whose Approve was refused says it wasn't used. Built from it, the block reads as any build's.
  if (m?.plan?.status === "waiting") return { words: PLAN_SAID.waiting(n), open: true, kinds: [...new Set(rows.map((r) => r.kind))].slice(0, 3) };
  if (m?.plan?.status === "refused") return { words: PLAN_SAID.notUsed, open: true, kinds: [...new Set(rows.map((r) => r.kind))].slice(0, 3) };
  const count = `${done} of ${n} ${n === 1 ? "step" : "steps"} done`;
  const words = !n ? rows[0]?.label || "" : stopped ? `Stopped · ${count}` : asked ? `${about ? `Asked about ${shown(about)} first` : "Asked first"} · ${count}` : failed ? `Couldn’t finish · ${count}` : done === n ? `${n} ${n === 1 ? "step" : "steps"}` : count;
  return { words, open: stopped || asked || failed || done < n, kinds: [...new Set(rows.map((r) => r.kind))].slice(0, 3) };
}
const KIND_ICON = { read: "doc", add: "screen", change: "edit", link: "link", review: "search", search: "search", picture: "image" };
const searchesWord = (n) => `${n} ${n === 1 ? "search" : "searches"}`;
/** A web search kept after a reload (spec-web-research.md §6): its count and how it ended, with no rows (its queries aren’t
 *  kept), so the header has no chevron. "" for none. */
export function keptSearches(m) {
  if (m?.kind !== "research" || Array.isArray(m.steps) && m.steps.length || !Number.isInteger(m.searches) || m.searches <= 0) return "";
  const did = searchesWord(m.searches);
  return m.ended === "stopped" ? `Stopped · ${did}` : m.ended === "failed" ? `Couldn’t finish · ${did}` : did;
}

const PLACEHOLDER = /^(Thinking|Working)…$/;
const ING = { Add: "Adding", Ask: "Asking", Build: "Building", Change: "Changing", Copy: "Copying", Fix: "Fixing", Link: "Linking", Measure: "Measuring", Search: "Searching", Write: "Writing", Revise: "Revising" }; // Write, Revise: a plan's steps (new-file-words.mjs PLAN_SAID), “Writing a plan for you to approve”, “Revising the plan”
/** A running request's header words (§2.2), from one source in this order: Stop pressed ("Stopping"), the steps at work ("Changing
 *  Login", "Asking Design review", a group "Changing 3 screens"), a read before any plan (readingWords), the API's phase, the run's
 *  own line (the last paragraph of its text, "Fixing 3 things on 2 screens"), else "Thinking". For the one live region (announce),
 *  every read says "Reading the design system", so it speaks when the work changes, not at each read. */
export function liveWords(m, now = String(m?.text || "").split("\n\n").pop(), shown = (v) => v, announce = false) {
  if (m?.stopping) return "Stopping";
  const steps = Array.isArray(m?.steps) ? m.steps : [], reads = Array.isArray(m?.reads) ? m.reads : [], active = steps.filter((s) => s.status === "active");
  if (active.length) {
    const lead = active.find((s) => (s.kind || kindOfLabel(s.label)) === "add") || active[0], label = shown(String(lead.label || "")), [verb, ...rest] = label.split(" ");
    if (lead.kind === "review" && !ING[verb]) return `Asking ${label}`;
    if (active.length > 1) return `${ING[verb] || "Changing"} ${active.length} screens`;
    return ING[verb] ? [ING[verb], ...rest].join(" ") : label;
  }
  if (!steps.length && reads.length) return announce ? "Reading the design system" : readingWords(reads.at(-1), readmeFolders(reads));
  const line = String(now || "").trim();
  if (m?.phase && (!line || PLACEHOLDER.test(line))) return m.phase;
  return line && !PLACEHOLDER.test(line) ? line.replace(/…$/, "") : "Thinking";
}
/** What the one live region says once when an answer arrives (team ruling, 2026-12-16, under §4's one live node): the end
 *  header's words, then the answer's first sentence, cut short. A step-less answer says its sentence alone; an empty one, nothing (W3).
 *  The file's chat keeps a failure's words in its text, the design system's in its error, and its answer in its summary. */
export function settledWords(m, shown = (v) => v) {
  const head = headOf(m, rowsOf(m), shown).words;
  const said = String((typeof m?.error === "string" && m.error) || m?.summary || m?.text || "").split(/\n\s*\n/).find((p) => p.trim()) || "";
  const plain = said.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]+/g, "").replace(/^\s*(#+|[-•]|\d+\.)\s+/gm, "").replace(/\s+/g, " ").trim();
  const first = /^(.+?[.!?…])(\s|$)/.exec(plain)?.[1] || plain;
  const cut = first.length > 120 ? `${first.slice(0, 119).replace(/\s+\S*$/, "")}…` : first;
  return [head, cut].filter(Boolean).map((w, i, all) => (i < all.length - 1 && !/[.!?…]$/.test(w) ? `${w}.` : w)).join(" ");
}
const ROW_IN = 140, MARK_IN = 120;

export function chatKit(h, shown = (v) => v) {
  // A running request's rows as last drawn: a row that arrives rises and a mark that turns done or failed settles (§4), once, for
  // the change; a redraw within the motion carries it on from where it is (a negative delay), and after it draws nothing new (L1).
  const seen = new WeakMap();
  let ran = new Set(); // the requests running at the last speak(), so an answer is told once, as it settles
  const spoke = new WeakMap(); // a running request → the words last said for it, so with two at once only what changed is said (B4)
  const told = new Map(); // a live region → the words it is to hold at the end of this task (tell)
  const motion = (m, rows) => {
    const was = seen.get(m), now = Date.now(), at = rows.map((r, i) => {
      const before = was?.rows[i];
      return { rose: before ? before.rose : was ? now : -Infinity, settled: before && before.status !== r.status && /^(done|failed)$/.test(r.status) ? now : before?.status === r.status ? before.settled : -Infinity, status: r.status };
    });
    seen.set(m, { rows: at });
    return at.map((a) => ({ rise: now - a.rose < ROW_IN ? now - a.rose : -1, settle: now - a.settled < MARK_IN ? now - a.settled : -1 }));
  };
  // Open or closed, per message for the session (§2.4, L5; nothing saved): the designer's press on the header (head) or a row
  // (rows) wins over every rule; seen running (live) is what the end rule closes, with the rows fading out first (140 ms), and
  // not while the pointer is over a chat list or the keyboard is in a block (L1): it waits (waiting) until the pointer leaves,
  // the focus goes, or the next request starts. Drawn without having run here (a reload, another file), the end rule at once.
  const fold = new WeakMap(), latest = new WeakMap(), waiting = new Set();
  const foldOf = (m) => fold.get(m) || fold.set(m, { rows: {} }).get(m);
  const held = () => !!globalThis.document?.querySelector?.(".chat-scroll:hover") || !!globalThis.document?.activeElement?.closest?.(".run");
  const shut = (el) => {
    if (!el || !el.open) return;
    if (!el.isConnected) { el.open = false; return; }
    const close = () => { const list = el.closest(".chat-scroll"), end = !!list && list.scrollHeight - list.scrollTop - list.clientHeight < 60; el.classList.remove("closing"); el.open = false; if (end) list.scrollTop = list.scrollHeight; }; // a chat at its end stays there
    if (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return close();
    el.classList.add("closing"); setTimeout(close, ROW_IN);
  };
  const release = (now = false) => {
    if (!now && held()) return;
    for (const w of waiting) { const f = foldOf(w); if (f.head === undefined) { f.auto = "closed"; shut(latest.get(w)); } }
    waiting.clear();
  };
  globalThis.document?.addEventListener?.("pointerout", (e) => { const list = e.target.closest?.(".chat-scroll"); if (list && !list.contains(e.relatedTarget)) release(); }, true);
  globalThis.document?.addEventListener?.("focusout", () => setTimeout(() => release()), true);
  return {
    /** A request's work, one block above its answer (canvas-progress-block-ux.md §2): a header that folds the rows on a rail. A
     *  row has its kind, its label, its mark, and a chevron only when it has a detail to open (its reason, then what was read
     *  during it). Running, the header is a spinner, the live words and the time (now: the run's own line, as liveWords reads
     *  it), the rows open; settled, its kinds and its words, open by the end rule. Nothing done and nothing read: settled, no
     *  block; running, the header alone, with no chevron. */
    block(m, now) {
      const rows = rowsOf(m), live = !!m.pending;
      if (!rows.length && !live) { const kept = keptSearches(m); return kept ? h("div", { class: "run" }, h("div", { class: "run-head" }, h("span", { class: "kinds", "aria-hidden": "true" }, icon("search", { size: 14 })), h("span", { class: "what" }, kept))) : null; }
      const head = live ? { words: liveWords(m, now, shown), open: true } : headOf(m, rows, shown), moving = live ? motion(m, rows) : [];
      const f = foldOf(m);
      let open = head.open, fade = false;
      if (live) { f.live = true; open = f.head ?? true; for (const w of waiting) if (w !== m) { waiting.delete(w); if (foldOf(w).head === undefined) { foldOf(w).auto = "closed"; shut(latest.get(w)); } } } // the next request: what waited closes
      else if (f.head !== undefined) open = f.head;
      else if (!head.open && f.live) {
        if (f.auto === "closed") open = false;
        else if (held()) { open = true; f.auto = "waiting"; waiting.add(m); }
        else { open = true; f.auto = "closed"; fade = true; }
      }
      // Opened by a press (or Enter, Space): its rows fade in once (§4); a block drawn open by a redraw doesn't fade (L1). The
      // press is kept: the header's for the whole block, a row's for that row.
      // A pointer press on a header or row that had the keyboard with its ring leaves no ring (F2): Chrome keeps :focus-visible on
      // an element already focused, WebKit drops it (as dashboard.js's card). Enter and Space (detail 0) keep it.
      const press = (key) => (e) => { const t = e.currentTarget; if (e.detail > 0 && t.matches?.(":focus-visible")) { t.blur(); t.focus({ preventScroll: true, focusVisible: false }); }
        const d = t.parentElement, to = !d.open; d.classList.toggle("opening", to); d.classList.remove("closing"); if (key === "head") { f.head = to; waiting.delete(m); } else f.rows[key] = to; };
      const state = { done: " (done)", active: " (in progress)", failed: " (not done)", waiting: live ? " (waiting)" : " (not done)" };
      const line = (r, more) => [icon(KIND_ICON[r.kind] || "edit", { size: 14 }),
        h("span", { class: "label", title: shown(r.tip || r.label) }, shown(r.label)), h("span", { class: "sr" }, state[r.status] || ""),
        h("span", { class: "mark", "aria-hidden": "true" }, r.status === "done" ? icon("check", { size: 12 }) : r.status === "failed" ? icon("close", { size: 12 }) : null),
        more ? icon("chevron-right", { size: 12 }) : h("span", { class: "slot", "aria-hidden": "true" })];
      const row = (r, i) => {
        const detail = [reasonSentence(r.reason), r.read].filter(Boolean), mv = moving[i] || { rise: -1, settle: -1 };
        const delay = [mv.rise >= 0 && `--run-rise: -${mv.rise}ms`, mv.settle >= 0 && `--run-settle: -${mv.settle}ms`].filter(Boolean).join("; ");
        return h("li", { class: ["step", r.status, mv.rise >= 0 && "rise", mv.settle >= 0 && "settle"].filter(Boolean).join(" "), ...(delay && { style: delay }) }, detail.length
          ? h("details", { class: "run-row", ...(f.rows[i] && { open: "" }) }, h("summary", { class: "run-line", onclick: press(i) }, ...line(r, true)), h("div", { class: "run-detail" }, ...detail.map((t) => h("p", {}, t))))
          : h("div", { class: "run-line" }, ...line(r, false)));
      };
      const lead = live ? [h("span", { class: "mark", "aria-hidden": "true" })] : [h("span", { class: "kinds", "aria-hidden": "true" }, ...head.kinds.map((k) => icon(KIND_ICON[k] || "edit", { size: 14 })))];
      const tail = [live && m.since && h("span", { class: "elapsed", "data-since": String(m.since), "aria-hidden": "true" }, elapsed(m.since)), rows.length > 0 && icon("chevron-down", { size: 12 })];
      if (!rows.length) return h("div", { class: "run live" }, h("div", { class: "run-head" }, ...lead, h("span", { class: "what" }, head.words), ...tail));
      const el = h("details", { class: live ? "run live" : "run", ...(open && { open: "" }) },
        h("summary", { class: "run-head", onclick: press("head") }, ...lead, h("span", { class: "what" }, head.words), ...tail),
        h("ol", { class: "run-steps run-rail" }, ...rows.map(row)));
      latest.set(m, el);
      if (fade) setTimeout(() => shut(latest.get(m))); // once it is drawn: the rows fade out, then it folds
      return el;
    },
    /** The words the one live region holds for a running request (§4): they change when the work does, never with the time. */
    liveWords: (m) => liveWords(m, undefined, shown, true),
    /** Writes a live region once per turn of the page: several redraws in one task and the promises that follow it (a build's
     *  first report turns a step back to waiting and the next to active again; a re-read draws a name the next report replaces)
     *  leave only their last words, the ones the block is left showing, written when they differ from what it holds, so each
     *  change is said once and nothing is said that was never shown (team ruling, 2026-12-16; spec §4). null leaves it as it is. */
    tell(node, words) {
      if (!node || words == null) return;
      const first = !told.has(node);
      told.set(node, words);
      if (first) setTimeout(() => { const w = told.get(node); told.delete(node); if (node.textContent !== w) node.textContent = w; });
    },
    /** What a chat's one live region should hold now, or null to leave it as it is. While a request runs, its live words; when one
     *  that was running at the last call has settled, its settledWords, once; otherwise null, so a redraw, a file opened again or an
     *  answer that settled out of view writes nothing (team ruling, 2026-12-16). */
    // A picture runs beside a request (make-picture.js; ux gap note B4): with more than one at work or ending, each change is
    // said, whichever run it belongs to: the words of every message that changed since the last call, in the chat's order,
    // joined (“Making the picture. Changing Login.”); one that didn't change says nothing again. One alone, as before.
    speak(list) {
      const all = Array.isArray(list) ? list : [], was = ran;
      ran = new Set(all.filter((m) => m?.pending));
      const runs = all.filter((m) => m?.pending), ends = all.filter((m) => was.has(m) && !m?.pending);
      if (runs.length + ends.length <= 1) {
        if (runs.length) { const w = liveWords(runs[0], undefined, shown, true); spoke.set(runs[0], w); return w; }
        return ends.length ? settledWords(ends[0], shown) : null;
      }
      const said = [];
      for (const m of all) {
        if (m?.pending) { const w = liveWords(m, undefined, shown, true); if (spoke.get(m) !== w) { spoke.set(m, w); said.push(w); } }
        else if (was.has(m)) said.push(settledWords(m, shown));
      }
      return said.length ? said.filter(Boolean).map((w, i, a) => (i < a.length - 1 && !/[.!?…]$/.test(w) ? `${w}.` : w)).join(" ") : null;
    },
    /** The note under an answer (owner, 2026-12-02: short, details on hover). Shown are Baker's word on the run, the model,
     *  the time and the price; the rest is a card that opens on hover or focus: the tokens as a bar, the reading, the components used.
     *  With the request's own time (worked), it comes first, "Worked for 1m 33s", and the model's own time goes into the card as
     *  "Model time"; an answer with steps leaves its "Done:", "Stopped" and "asks" words to the block's header (§2.2, §2.6). */
    runNote(meta, { worked, steps = false } = {}) {
      const parts = meta ? String(meta).split(" · ").map(modelShown) : [], short = [], rows = [];
      const took = Number.isFinite(worked) && worked >= 1000 ? `Worked for ${duration(worked)}` : ""; // only when time was spent, 1 s or more (team ruling, 2026-12-16; §2.5)
      const k = (v) => h("strong", {}, v);
      for (const p of parts) {
        let x;
        if (took && /^\d+(\.\d+)?s$/.test(p)) rows.push(["Model time", h("p", {}, p)]);
        else if (/^\d+(\.\d+)?s$/.test(p) || /^\$\d/.test(p)) short.push(p);
        else if ((x = p.match(/^(\S+) read(?: \((\S+) reused\))?, (\S+) written$/))) {
          const n = (v) => (v ? parseFloat(v) * (/k$/.test(v) ? 1000 : 1) : 0), read = n(x[1]), reused = n(x[2]), share = read ? Math.round((reused / read) * 100) : 0;
          rows.push(["Tokens", h("div", { class: "ntok" }, h("div", { class: "nbar", title: `${share}% of what was read was reused` }, h("i", { style: `width:${share}%` })),
            h("p", {}, k(x[1]), " read", ...(x[2] ? [" · ", k(x[2]), " reused"] : []), " · ", k(x[3]), " written"))]); // h() takes children one by one, not as a list
        } else if ((x = p.match(/^read the design system \((\d+) steps?\)$/))) rows.push(["Design system", h("p", {}, "read in ", k(x[1]), x[1] === "1" ? " step" : " steps")]);
        else if ((x = p.match(/^(used|read:) (.+)$/))) rows.push([x[1] === "used" ? "Components" : "Read", h("p", {}, x[2])]); // a list in words: there is no picture of a component to show; "read:" is how older answers said it
        else if (/^(Stopped|Done: |asks )/.test(p)) { if (!steps) short.push(p); } // Baker's word on the run comes first, as it was written; with steps, the header says it
        else if (!rows.length && /^[A-Za-z][\w.+ -]{0,30}$/.test(p)) short.push(p); // the model
        else rows.push(["", h("p", {}, p)]);
      }
      if (took) short.unshift(took);
      if (!rows.length || (!short.length && rows.every(([label]) => !label))) { // nothing to fold away (a hint, a price)
        const plain = [took, ...parts.filter((p) => !(steps && /^(Stopped|Done: |asks )/.test(p)))].filter(Boolean).join(" · ");
        return plain ? h("p", { class: "meta" }, plain) : null;
      }
      const card = h("div", { class: "note-card", role: "tooltip" }, ...rows.map(([label, body]) => (label ? h("div", { class: "nrow" }, h("span", { class: "nlabel" }, label), body) : h("div", { class: "nrow wide" }, body))));
      const place = () => { // above the line, unless the chat has no room there: then below
        const list = (wrap.closest(".chat-scroll") || document.body).getBoundingClientRect(), at = wrap.getBoundingClientRect();
        wrap.classList.toggle("below", at.top - list.top < card.offsetHeight + 12);
      };
      const wrap = h("span", { class: "meta note-sum", tabindex: "0", onmouseenter: place, onfocus: place }, short.join(" · ") || "Details", icon("chevron-down", { size: 12 }), card);
      return wrap;
    },
    /** Copy a message's text: right under the text it copies (owner, 2026-12-03: what is copied is next to its button), shown
     *  while the message is pointed at or has the focus. Under an answer from its start; under what you said from its end. */
    copyRow(text, notify, mine = false) {
      const what = mine ? "your message" : "this answer";
      return h("div", { class: mine ? "copy-row mine" : "copy-row" },
        h("button", { type: "button", class: "quiet act", title: `Copy ${what}`, "aria-label": `Copy ${what}`, onclick: async () => { try { await navigator.clipboard.writeText(text); notify("Copied."); } catch { notify("It could not be copied here: select the text and press ⌘C."); } } }, icon("copy")));
    },
  };
}

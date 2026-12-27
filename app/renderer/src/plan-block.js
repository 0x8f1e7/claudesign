// ── A plan the model offers, in the request's block ──
// A new file's planner answered plan: true (app.js sendToFile). The brief is written for that file as a step of the request's block
// (/api/brief with `flow`), and the plan waits in the block as a card, under the model's reply: no dialog on this way in. The
// block is settled while it waits (Send is Send, F15). Approve and build writes the plan into the file (/api/flow/plan) and the
// build runs in the same block (deps.build, app.js buildPlanned). Revise rewrites the plan with the answers typed in the card, in
// place. A message sent while a plan waits revises it too, in a new block below (app.js sendToFile), and the old card ends with
// “Revised below”. Only one plan waits at a time.
// Where it waits: on its answer in the file's chat (m.plan), which the server keeps beside design.bake in chat.json (cleanChat,
// planCard), so it waits through another file and through a reload, with its file. Nothing of it is in a screen or in design.bake:
// no screen is written and none is marked unsaved (D6), and opening writes nothing (C8). The coordinator's answers (2026-12-26):
// - The answers being typed are saved with the chat as they are typed (m.plan.typed, the chat's own 400 ms wait) and come back
//   after a reload (D4). They still count as typed work, so a reload is never advised over them alone.
// - The files attached to its request wait with it, beside the file (/api/plan/files, a dot-file the server keeps out of a zip,
//   Duplicate, export, sync and shared link, D3), and come back after a reload; the server removes them once the plan can't be
//   approved any more (approved, revised below, not used, or left out of the chat). Its web pages stay this page's only (M4).
//   m.plan.files and m.plan.web count what the request carried: what didn't come back is said as a step where it is used.
// - A refused Approve ends the plan (“Plan not used”) only when the file has screens now (x-baker-reason: designed); any other
//   refusal (busy, offline, the model off, a server error) leaves it waiting with its answers, says why, and Approve works again.
// - The answers of one round together have one limit, the server's 4,000, counted as the composer counts (request-limit.js): over
//   it Revise is off with the reason, so they are never cut. Earlier rounds give way, the oldest first, and that is a step.
// - A picture asked for with the plan (the planner's want: picture) waits with it (m.plan.picture: its words, never in a model call),
//   through a reload, Revise and a message to it, and the card says “Baker offers the picture once the screens are built.” After
//   Approve's build its Make card is offered as a request's is, with its target (deps.offerPicture); when the plan ends unused
//   (refused because the file has screens now), the card is offered then without a target, so the picture asked for isn't lost.
//   The line goes once the card is offered (the coordinator's decision, 2026-12-26, told to the owner; ux's words).

import { PLAN_SAID } from "./new-file-words.mjs";
import { readable } from "./names.mjs";
import { paintCount } from "./request-limit.js";

const STOPPED = "it was stopped before this"; // chat-kit.js's words for a step not reached after a Stop
const BRIEF_FAILED = "Something went wrong in Claudesign, so the brief wasn’t written."; // newflow.js's words for the same failure
const ANSWERS_MAX = 4000; // the server's LIMITS.answers

/** The plan's screens, one row each, in the order a screen first appears: its name, its states joined by “, ”, and the whole in
 *  the row's tooltip, “Sign in: Default (starts from Form), Sign in: Wrong password” (V2; spec §1, “Screens”). */
export function planRows(plan) {
  const rows = new Map();
  for (const e of Array.isArray(plan?.screens) ? plan.screens : []) {
    const key = e.screen || e.file;
    if (!rows.has(key)) rows.set(key, { name: e.name || readable(e.screen || ""), states: [], tips: [] });
    const r = rows.get(key), state = readable(e.state || "");
    r.states.push(state);
    r.tips.push(`${r.name}: ${state}${e.template ? ` (starts from ${e.template})` : ""}`); // no template, no “starts from” (W3)
  }
  return [...rows.values()].map((r) => ({ name: r.name, states: r.states.join(", "), tip: r.tips.join(", ") }));
}
/** What a brief answered becomes on its answer: the plan, the request it plans and the answers already given (for a revision). */
export const planOf = (p, request, answers = "") => ({ status: "waiting", slug: String(p.slug || ""), name: String(p.name || ""), summary: String(p.summary || ""), brief: String(p.brief || ""),
  screens: p.screens, openQuestions: Array.isArray(p.openQuestions) ? p.openQuestions.filter((q) => typeof q === "string" && q.trim()) : [], request: String(request || ""), answers: String(answers || "") });
/** This round's words: each question answered here (“Q: …\nA: …”), then the designer's message when a message revises it. */
export const roundOf = (plan, typed = [], note = "") => [...(plan?.openQuestions || []).map((q, i) => (String(typed[i] || "").trim() ? `Q: ${q}\nA: ${String(typed[i]).trim()}` : "")), String(note || "").trim()].filter(Boolean).join("\n\n");
/** The answers a revision sends: the earlier rounds', then this round's, whole. Past the server's 4,000 together, the earlier rounds
 *  keep their end (the newest of them) and `cut` says so, for a step: never cut without a word. null when this round alone is over
 *  the limit: nothing can be sent (Revise is off then, and the composer's Send). */
export function collect(plan, typed = [], note = "") {
  const round = roundOf(plan, typed, note), earlier = String(plan?.answers || "");
  if (round.length > ANSWERS_MAX) return null;
  const whole = [earlier, round].filter(Boolean).join("\n\n");
  if (whole.length <= ANSWERS_MAX) return { text: whole, cut: false };
  const room = ANSWERS_MAX - round.length - 2;
  return { text: room > 0 ? `${earlier.slice(-room)}\n\n${round}` : round, cut: true };
}
/** The answers as the card shows them once it can't take any more: by question, "" for one left open. */
const givenOf = (plan, typed) => (plan.openQuestions || []).map((q, i) => String(typed[i] || "").trim());

/** deps: { h, icon, post(url, body, signal, onProgress), refusal(res), failedWhy(e, fallback), whileBusy, realPress, render(), flow(), page(),
 *  gate(model) (the reason the model the plan was made with can't be asked now, else ""), as(model) (that model for a call's body:
 *  each call of the plan goes with the model chosen at the press that made it, as every call of a request does), busy() (a request is running here), busyWords, notify(text),
 *  hold() / free(seat) (the composer's seat), save(flow) (the chat, soon), saveNow(flow) (the chat, now: before a run makes the
 *  answer pending), build(m, flow, plan, { files, web }) (the approved plan's screens, built in this block; it offers the plan's picture at its end), get(url) (a read's JSON),
 *  offerPicture(m, flow) (a plan ended unused: its picture's Make card, offered without a target, the words taken off the plan),
 *  id(m) (the answer's id in its chat), changed() (the answers typed changed: the composer counts them with its message),
 *  warnTo(m) (a call's warning, that the model may have read only part of it, onto that answer, as a chat request's: app.js warningTo) } */
export function initPlanBlock(deps) {
  const { h, icon, post, refusal, whileBusy, realPress } = deps;
  const live = new WeakMap(); // an answer with a plan → { node, typed, files, web, refused, revising, approving, heldBy, … }, this page's only
  const touched = new Set(); // answers whose card has had something typed in it: for typed()
  const liveOf = (m) => live.get(m) || live.set(m, { node: null, typed: [], files: [], web: {}, refused: "", revising: false, approving: false, heldBy: false, briefOpen: false, folded: false, rise: false, restored: false, restoring: null }).get(m);

  /** One brief for a file's plan. Resolves { plan, spent, model } | { error, designed? } | { stopped }. */
  async function write(flow, { request, answers = "", files = [], web = {}, signal = null, model = "", onProgress = null }) { // onProgress: the server's warning to the reply, as a chat request's (M-1, F6)
    let res;
    try { res = await post("/api/brief", { ...(model && deps.as ? deps.as(model) : {}), flow, request, answers, ...(files.length ? { attachments: files } : {}), ...web }, signal || undefined, onProgress); }
    catch (e) { return signal?.aborted || e?.name === "AbortError" ? { stopped: true } : { error: deps.failedWhy(e, BRIEF_FAILED) || e.message }; }
    if (signal?.aborted) return { stopped: true };
    if (!res.ok) { const designed = res.headers?.get?.("x-baker-reason") === "designed"; return { error: await refusal(res), ...(designed && { designed: true }) }; }
    const plan = await res.json().catch(() => null);
    if (signal?.aborted) return { stopped: true, spent: plan?.costUsd || 0 }; // a late answer draws no card
    if (!plan || !Array.isArray(plan.screens) || !plan.screens.length || typeof plan.brief !== "string") return { error: BRIEF_FAILED };
    return { plan, spent: plan.costUsd || 0, model: typeof plan.model === "string" ? plan.model : "" };
  }

  /** The plan arrives on its answer: it waits there. ctx: its request, the answers it was written with, and the files and web pages
   *  of the request, sent again with a revision and with the build. Its files are kept beside the file while it waits; its web
   *  pages are this page's only (M4). Both are counted on the plan, so what a reload didn't bring back is said where it is used.
   *  model: the one chosen at the press that made the plan ("id|model|effort"), kept on it for its Revise, a message to it and its build.
   *  picture: the words of a picture asked for with the plan, offered after its build (deps.offerPicture); never sent to a model. */
  function offer(m, plan, { request, answers = "", files = [], web = {}, flow = deps.flow(), model = "", picture = "" } = {}) {
    const pages = (web?.pages?.length || 0) + (web?.research?.length || 0);
    m.plan = { ...planOf(plan, request, answers), ...(files.length && { files: files.length }), ...(pages && { web: pages }), ...(model && { model }), ...(picture && { picture }) };
    Object.assign(liveOf(m), { typed: [], files, web, refused: "", rise: true, restored: true });
    if (files.length) keepFiles(flow, m, files);
  }
  /** The request's files, kept with the waiting plan beside its file (one set per file: a new plan's replace an older one's). Not
   *  kept, they are said when the plan is used after a reload (leftSteps). */
  function keepFiles(flow, m, files) {
    try { Promise.resolve(post("/api/plan/files", { flow, id: deps.id(m), files })).catch(() => {}); } catch {}
  }
  /** A card read back (a reload, another window): its typed answers from the chat, its files from beside the file. */
  function restore(m, L, doing = "") {
    L.restored = true;
    const p = m.plan;
    if (p?.status !== "waiting") return;
    if (Array.isArray(p.typed)) L.typed = p.typed.map((t) => String(t || ""));
    if (p.files > 0 && !L.files.length && m.id && deps.get) {
      L.restoring = Promise.resolve(deps.get(`/api/plan/files?flow=${encodeURIComponent(deps.flow())}&id=${encodeURIComponent(m.id)}${doing && `&for=${doing}`}`))
        .then((r) => { L.shut = ""; if (!L.files.length && Array.isArray(r?.files)) L.files = r.files; }, async (e) => { L.shut = (e?.res?.headers?.get?.("x-baker-reason") === "unread" && (await e.res.text().catch(() => ""))) || PLAN_SAID.filesShut(doing); }) // there, and not to be read now: why
        .finally(() => { L.restoring = null; });
    }
  }
  /** Its files back from beside the file, asked for once more when they couldn't be read: "", or why they can't be read, whole, with what
   *  didn't happen (`doing`, "build" or "revise"). The plan isn't used without them then, since they are removed once it is (found fault, 2026-12-27). */
  async function filesShut(m, doing) {
    const L = liveOf(m);
    if (L.restoring) await L.restoring;
    if (L.shut) { restore(m, L, doing); if (L.restoring) await L.restoring; }
    return L.shut || "";
  }
  /** Steps for what the request carried that didn't come back after a reload: its files, its web pages (M4). `doing`: "build" or
   *  "revise". Said once per use. */
  function leftSteps(m, doing) {
    const L = liveOf(m), p = m.plan, out = [];
    if (p?.files > 0 && !L.files.length) out.push({ kind: "change", label: PLAN_SAID.filesLeft(doing), status: "done" });
    if (p?.web > 0 && !Object.keys(L.web || {}).length) out.push({ kind: "change", label: PLAN_SAID.webLeft(doing), status: "done" });
    return out;
  }
  /** The length the composer counts while a plan waits: this round's answers and its message together (one limit). */
  const roundLength = (list, note = "") => { const w = waiting(list); return w ? roundOf(w.plan, liveOf(w).typed, note).length : String(note || "").trim().length; };
  /** The plan waiting in a chat, if any: one at a time. */
  const waiting = (list) => [...(Array.isArray(list) ? list : [])].reverse().find((m) => m?.role === "model" && m.plan?.status === "waiting") || null;

  /** A picture asked for with the plan: said on the card while the plan stands (waiting, or approved and building), gone once its
   *  card is offered (the words leave the plan then). */
  const pictureLine = (m) => !!m.plan?.picture && (m.plan.status === "waiting" || (m.plan.status === "approved" && !!m.pending));
  /** The plan ends unused: its picture's card is offered now, without a target (deps.offerPicture takes the words off the plan). */
  const dropPicture = (m, flow) => { if (m.plan?.picture) deps.offerPicture?.(m, flow); };
  const setOff = (el, why) => { if (!el) return; if (why) { el.setAttribute("aria-disabled", "true"); el.title = why; } else { el.removeAttribute("aria-disabled"); el.removeAttribute("title"); } };
  /** States that change without a redraw of the card (a field typed in, a revision at work): painted on the same elements, so a
   *  busy button and a focused field stay what they are (F2, F5). */
  function paint(m) {
    const L = liveOf(m);
    if (!L.node) return;
    L.node.toggleAttribute("data-building", m.plan?.status === "approved" && !!m.pending);
    if (m.plan?.status !== "waiting" || !L.approve) return;
    const held = L.revising || L.heldBy, any = L.typed.some((t) => String(t || "").trim());
    // One limit for the answers of a round together, the composer's count and its way (request-limit.js): over, Revise is off.
    const over = L.count ? paintCount(L.count, L.countLive, roundOf(m.plan, L.typed).length, ANSWERS_MAX) : 0;
    setOff(L.approve, held ? PLAN_SAID.beingRevised : "");
    setOff(L.revise, L.revising ? "" : L.heldBy ? PLAN_SAID.beingRevised : over ? PLAN_SAID.answersOver(over) : any ? "" : PLAN_SAID.reviseOff);
    for (const i of L.inputs) { setOff(i, held ? PLAN_SAID.beingRevised : ""); i.readOnly = held; }
    L.refusedLine.hidden = !L.refused;
    L.refusedLine.textContent = L.refused;
  }
  /** The card's parts, drawn again only when its plan or its status changes; between, paint() keeps it. */
  function draw(m) {
    const L = liveOf(m), p = m.plan, rows = planRows(p), waits = p.status === "waiting", qs = p.openQuestions || [], name = p.name || p.slug;
    const sec = L.node || (L.node = h("section", { class: "plan-card" }));
    sec.setAttribute("aria-label", `Plan: ${name}`);
    sec.classList.toggle("folded", p.status === "approved" && L.folded);
    L.inputs = []; L.approve = L.revise = L.refusedLine = L.count = L.countLive = null;
    const headKids = [h("span", { class: "plan-kicker" }, icon("list", { size: 12 }), PLAN_SAID.kicker), h("span", { class: "plan-name" }, name), h("span", { class: "plan-count" }, PLAN_SAID.count(p.screens.length, rows.length))];
    // Approved, its title row folds the card (spec §1, Built); session only, as a block's fold.
    const head = p.status === "approved"
      ? h("button", { type: "button", class: "plan-head plan-fold", "aria-expanded": String(!L.folded), onclick: (e) => { L.folded = !L.folded; sec.classList.toggle("folded", L.folded); e.currentTarget.setAttribute("aria-expanded", String(!L.folded)); } }, ...headKids)
      : h("div", { class: "plan-head" }, ...headKids);
    const question = (q, i) => {
      if (!waits) { const given = (p.given || [])[i] || ""; return h("div", { class: "plan-q" }, h("p", { class: "plan-q-text" }, q), h("p", { class: given ? "plan-given" : "plan-given open" }, given || PLAN_SAID.leftOpen)); }
      // Enter revises, through Revise's own guards (F17); Approve runs only from a press or Enter on Approve.
      const input = h("input", { type: "text", class: "plan-answer", "aria-label": q, placeholder: PLAN_SAID.answer,
        oninput: () => { L.typed[i] = input.value; touched.add(m); m.plan.typed = [...L.typed].map((t) => String(t || "")); if (L.refused && L.overSaid) L.refused = ""; paint(m); deps.save(deps.flow()); deps.changed?.(); }, // kept with the chat as typed (its own wait), D4
        onkeydown: (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (realPress(e)) revise(m, L.revise); } } });
      input.value = L.typed[i] || "";
      L.inputs.push(input);
      return h("div", { class: "plan-q" }, h("p", { class: "plan-q-text" }, q), input);
    };
    const brief = h("details", { class: "plan-brief", ...(L.briefOpen && { open: "" }) }, h("summary", {}, icon("chevron-right", { size: 12 }), h("span", {}, PLAN_SAID.brief)), h("p", { class: "plan-brief-text" }, p.brief));
    brief.addEventListener("toggle", () => { L.briefOpen = brief.open; });
    let end;
    if (waits) {
      L.refusedLine = h("p", { class: "plan-refused", hidden: true });
      L.approve = h("button", { type: "button", class: "plan-main", "aria-label": PLAN_SAID.approveName(p.screens.length), onclick: (e) => { if (realPress(e)) approve(m, e.currentTarget); } }, PLAN_SAID.approve);
      L.revise = qs.length ? h("button", { type: "button", class: "quiet plan-revise", "aria-label": PLAN_SAID.reviseName, onclick: (e) => revise(m, e.currentTarget) }, PLAN_SAID.reviseButton) : null;
      // The answers' count, as the composer's: shown from 200 under the limit, in the row's free space so nothing moves (L1).
      if (qs.length) { L.count = h("span", { class: "plan-chars", "aria-hidden": "true", hidden: true }); L.countLive = h("span", { class: "sr", "aria-live": "polite" }); }
      end = [L.refusedLine, h("div", { class: "plan-acts" }, L.approve, L.revise, L.count, L.countLive)];
    } else if (p.status === "approved") end = [h("p", { class: "plan-acts plan-status" }, icon("check", { size: 12 }), PLAN_SAID.approved)];
    else if (p.status === "revised") end = [h("p", { class: "plan-acts plan-status" }, PLAN_SAID.revisedBelow)];
    else end = [h("p", { class: "plan-refused plan-ended" }, p.why || PLAN_SAID.designed)];
    sec.replaceChildren(...[head, // a part left out is null or false: never given to replaceChildren, which writes it as text (W3)
      p.summary ? h("p", { class: "plan-summary" }, p.summary) : null,
      pictureLine(m) ? h("p", { class: "plan-summary plan-picture" }, PLAN_SAID.pictureLater) : null, // part of the card's text, no live region of its own
      h("div", { class: "plan-part" }, h("p", { class: "plan-label" }, PLAN_SAID.screens),
        h("div", { class: "plan-rows" }, ...rows.map((r) => h("div", { class: "plan-row", title: r.tip }, h("span", { class: "plan-screen" }, r.name), h("span", { class: "plan-states" }, r.states))))),
      qs.length > 0 && h("div", { class: "plan-part plan-questions" }, h("p", { class: "plan-label" }, PLAN_SAID.questions), ...qs.map(question), waits && h("p", { class: "plan-hint" }, PLAN_SAID.hint)),
      brief, ...end].filter((c) => c != null && c !== false));
    L.drawn = p; L.drawnStatus = p.status; L.drawnPicture = pictureLine(m);
    // It arrives once, rising (run-rise, 140 ms); a redraw doesn't rise again, and nothing moves under reduced motion (F8, CSS).
    if (L.rise) { L.rise = false; sec.classList.add("rise"); setTimeout(() => sec.classList.remove("rise"), 200); }
  }
  /** The card on an answer, the same element through every redraw of the chat (the busy state and the focus it holds stay). */
  function card(m) {
    if (!m?.plan || !Array.isArray(m.plan.screens)) return null;
    const L = liveOf(m);
    if (!L.restored) restore(m, L);
    if (!L.node || L.drawn !== m.plan || L.drawnStatus !== m.plan.status || L.drawnPicture !== pictureLine(m)) draw(m);
    paint(m);
    return L.node;
  }
  const focusIn = (L) => { const a = globalThis.document?.activeElement; return !!a && (a === globalThis.document.body || !!L.node?.contains(a)); };
  /** The keyboard on the card's first answer, else on Approve (a revision's end); `first` only: an arrival with no question leaves
   *  the focus where it is. */
  function focus(m, approveToo = false) {
    const L = liveOf(m), to = L.inputs?.[0] || (approveToo ? L.approve : null);
    to?.focus({ preventScroll: false });
  }

  /** Approve and build: the plan into its file, then built in this block. Busy while /api/flow/plan runs (F5); a double click
   *  posts once (busy.js's press guard, then the row is a status line). Refused because the file has screens now: the block's header
   *  says “Plan not used” and the reason takes the actions' place. Refused any other way (another request running here, the model
   *  off, no server, a server error): the plan waits as it was with its answers, the card says why, and Approve works again. */
  async function approve(m, btn) {
    const L = liveOf(m), flow = deps.flow();
    if (m.plan?.status !== "waiting" || L.revising || L.heldBy || m.pending || btn?.getAttribute("aria-busy") === "true") return;
    const said = (why, whole = false) => { L.refused = whole ? why : PLAN_SAID.notBuilt(why); L.overSaid = false; paint(m); }; // nothing written: it can be pressed again
    if (deps.busy()) return said(deps.busyWords);
    const off = deps.gate(m.plan.model); // the plan's own model, never the composer's in its place: off, it says why (F6)
    if (off) return said(off);
    L.refused = ""; paint(m);
    const page = deps.page();
    L.approving = true; // on its way: as busy as a request, for Revise and a message
    let res;
    try { res = await whileBusy(btn, async () => {
      const shut = await filesShut(m, "build"); if (shut) return { thrown: shut, whole: true }; // its files, still coming back from beside the file
      try { return await post("/api/flow/plan", { flow, brief: m.plan.brief, screens: m.plan.screens, ...(page ? { page } : {}) }); } catch (e) { return { thrown: deps.failedWhy(e, "") || e.message }; }
    }); } finally { L.approving = false; }
    if (!res || m.plan?.status !== "waiting") return;
    if (res.thrown || !res.ok) {
      const why = res.thrown || (await refusal(res));
      if (!res.thrown && res.headers?.get?.("x-baker-reason") === "designed") { Object.assign(m.plan, { status: "refused", why, given: givenOf(m.plan, L.typed) }); delete m.plan.typed; dropPicture(m, flow); deps.render(); deps.save(flow); }
      else said(why, res.whole);
      return;
    }
    m.plan.given = givenOf(m.plan, L.typed);
    delete m.plan.typed;
    m.plan.status = "approved";
    m.steps = [...(Array.isArray(m.steps) ? m.steps : []), ...leftSteps(m, "build")];
    deps.saveNow(flow); // kept approved before the build makes the answer pending (a pending answer is never written); its files go then
    deps.build(m, flow, m.plan, { files: L.files, web: L.web });
  }

  /** Revise, in place: the plan written again with the answers typed in the card. The block is pending again (the prompt's Stop
   *  stops it and the card stays as it was); on the answer the card is drawn again with the new plan, its new questions empty. */
  async function revise(m, btn) {
    const L = liveOf(m), flow = deps.flow();
    if (m.plan?.status !== "waiting" || L.revising || L.heldBy || m.pending || !L.typed.some((t) => String(t || "").trim()) || btn?.getAttribute("aria-busy") === "true") return;
    const sent = collect(m.plan, L.typed);
    if (!sent) { L.refused = PLAN_SAID.answersOver(roundOf(m.plan, L.typed).length - ANSWERS_MAX); L.overSaid = true; paint(m); return; } // over the limit: nothing sent, said in the card's line
    const busy = () => { const on = deps.busy() || L.approving; if (on) { L.refused = PLAN_SAID.notRevised(deps.busyWords); L.overSaid = false; paint(m); } return on; };
    if (busy()) return;
    const shut = await filesShut(m, "revise"); if (busy()) return; // Approve pressed while its files came back
    if (shut) { L.refused = shut; L.overSaid = false; paint(m); return; }
    if (m.plan?.status !== "waiting" || L.revising || L.heldBy || m.pending) return;
    const answers = sent.text, step = { kind: "add", label: PLAN_SAID.revise, status: "active" };
    const base = String(m.text || ""), since = Date.now(), worked = Number.isFinite(m.worked) ? m.worked : 0, ctl = new AbortController(), seat = deps.hold();
    delete m.stopping;
    m.steps = [...(Array.isArray(m.steps) ? m.steps : []), ...leftSteps(m, "revise"), ...(sent.cut ? [{ kind: "change", label: PLAN_SAID.earlierCut, status: "done" }] : []), step];
    Object.assign(m, { pending: true, since, stop: () => ctl.abort(), text: base ? `${base}\n\n${PLAN_SAID.revise}…` : "" }); // its reply stays above the card (the run's own line is the last paragraph)
    Object.assign(L, { revising: true, refused: "" });
    deps.render();
    let got;
    try {
      const off = deps.gate(m.plan.model);
      got = off ? { error: off } : (await whileBusy(btn, () => write(flow, { request: m.plan.request, answers, files: L.files, web: L.web, signal: ctl.signal, model: m.plan.model, onProgress: deps.warnTo?.(m) }))) || { stopped: true };
    } catch (e) { got = { error: deps.failedWhy(e, BRIEF_FAILED) || e.message }; }
    const here = focusIn(L);
    deps.free(seat);
    L.revising = false;
    delete m.stopping;
    Object.assign(m, { pending: false, stop: null, text: base, worked: worked + (Date.now() - since) });
    if (got.spent) addCost(m, got.spent);
    if (got.plan) { step.status = "done"; const was = m.plan; m.plan = { ...planOf(got.plan, was.request, answers), ...(was.files && { files: was.files }), ...(was.web && { web: was.web }), ...(was.model && { model: was.model }), ...(was.picture && { picture: was.picture }) }; L.typed = []; touched.delete(m); }
    else if (got.stopped) { step.status = "waiting"; step.reason = STOPPED; }
    else {
      Object.assign(step, { status: "failed", reason: got.error });
      if (got.designed) { Object.assign(m.plan, { status: "refused", why: got.error, given: givenOf(m.plan, L.typed) }); delete m.plan.typed; dropPicture(m, flow); } // never usable now
      else { L.refused = PLAN_SAID.notRevised(got.error); L.overSaid = false; } // the plan as it was, its answers kept
    }
    deps.render(); deps.save(flow);
    if (got.plan && here) focus(m, true);
  }

  /** A message sent while this plan waits: it revises the plan (spec §2). The old card's controls wait while it is written; the
   *  caller (app.js sendToFile) draws the new block and offers the new plan there, with `steps` first (what didn't come back after a
   *  reload, earlier answers left out). The old card ends “Revised below” once a new plan came; refused because the file has
   *  screens now, it ends “Plan not used”; otherwise it waits as it was. A message is a new press: it goes with the model chosen at its
   *  own press (`model`), and the new plan keeps that one (the coordinator, 2026-12-26), so a plan whose model is gone is never stuck. */
  async function byMessage(old, message, { flow, files = [], web = {}, signal = null, model = "", onProgress = null }) {
    const L = liveOf(old), c = collect(old.plan, L.typed, message);
    if (!c) return { error: PLAN_SAID.answersOver(roundOf(old.plan, L.typed, message).length - ANSWERS_MAX), steps: [] }; // the composer's Send is off before this
    const shut = await filesShut(old, "revise");
    if (L.approving || old.plan.status === "approved") return { error: deps.busyWords, steps: [] }; // its build begins in a moment, or has begun while its files came back: never a revision beside it
    if (shut) return { error: shut, whole: true, steps: [] }; // whole: said as it is
    const answers = c.text, steps = [...leftSteps(old, "revise"), ...(c.cut ? [{ kind: "change", label: PLAN_SAID.earlierCut, status: "done" }] : [])];
    const sent = [...L.files, ...files.filter((f) => !L.files.some((g) => g.name === f.name && g.data === f.data))], joined = {}; // the plan's own again goes once; another of the same name goes too
    for (const k of ["pages", "research"]) { const v = [...(L.web?.[k] || []), ...(web?.[k] || [])]; if (v.length) joined[k] = v; }
    L.heldBy = true; paint(old);
    let got;
    try { const off = deps.gate(model); got = off ? { error: off } : await write(flow, { request: old.plan.request, answers, files: sent, web: joined, signal, model, onProgress }); }
    finally { L.heldBy = false; }
    const picture = got.plan ? old.plan.picture || "" : ""; // a picture asked for with the plan goes with the new plan
    if (got.plan) { Object.assign(old.plan, { status: "revised", given: givenOf(old.plan, L.typed) }); delete old.plan.typed; delete old.plan.picture; }
    else if (got.designed) { Object.assign(old.plan, { status: "refused", why: got.error, given: givenOf(old.plan, L.typed) }); delete old.plan.typed; dropPicture(old, flow); }
    paint(old);
    return { ...got, answers, request: old.plan.request, files: sent, web: joined, steps, planModel: model, ...(picture && { picture }) }; // planModel: the new plan keeps this press's
  }
  /** The answer's cost, and the $ at the end of its note with it. */
  function addCost(m, spent) {
    m.cost = (Number.isFinite(m.cost) ? m.cost : 0) + spent;
    if (typeof m.meta === "string" && /\$\d+\.\d{2}$/.test(m.meta)) m.meta = m.meta.replace(/\$\d+\.\d{2}$/, `$${m.cost.toFixed(2)}`);
  }
  /** A card being built under, in view of the chat: its place, so the chat keeps its top there while the rail grows above it (L1;
   *  WebKit doesn't anchor scroll). */
  function anchor(box) {
    const n = box?.querySelector?.(".plan-card[data-building]");
    if (!n) return null;
    const b = box.getBoundingClientRect(), r = n.getBoundingClientRect();
    return r.bottom > b.top && r.top < b.bottom ? { node: n, top: r.top - b.top } : null;
  }
  /** Answers typed in a waiting card on this page: kept with the chat as they are typed, and still typed work, so a refusal over them
   *  never advises a reload alone (typedWork). */
  const typed = () => [...touched].some((m) => m.plan?.status === "waiting" && liveOf(m).typed.some((t) => String(t || "").trim()));
  return { write, offer, waiting, card, focus, approve, revise, byMessage, anchor, typed, addCost, roundLength };
}

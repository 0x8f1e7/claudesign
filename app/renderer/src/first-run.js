// Claudesign's first run (ux spec claudesign-ux-spec.md, B2–B4 and its "Build" section; accepted by the owner 2026-12-15):
// three steps in a modal dialog over the dashboard, shown once per files folder, in the export only. The server decides
// whether it is due (GET /api/place's firstRun is "due" only where BAKER_FIRST_RUN=1, which only the export's `npm start`
// sets) and keeps it done (POST /api/first-run/done, in the files folder's own .baker/setup.json). The page decides the
// rest: the folder has no file yet, and no other dialog is open (else it waits for that one to close).
//
// Nothing here calls a model (M1, M2). Step 3, “Connect your AI” (shell-connect-agent-spec.md §0, §3; PLAN.md, “Connect your
// agent” in the first run, owner 2026-12-15): Shell's agentRows card with one row, Claude Code, passed in as deps.agentRows. The
// card finds Claude Code on this computer by itself as it mounts (the programs-only check) and acts in place; the step only
// writes its line from the card's onChange. Without it, a plain line says where to connect later, so the flow never breaks (F7).
// Every way out (Start designing, Skip setup, Esc, a press on the backdrop, a close by the browser) marks it done once.
//
// The dialog is a fixed size (L1): a step's content crossfades in place, opacity only (F8), and nothing moves.
// The window closing while it is open is not marked: a reload and a close cannot be told apart from the page, and the spec
// wants a reload to show it again.

import { whileBusy } from "./busy.js";
import { wordsFor } from "./model-words.mjs";

// The words (spec "Build" §4). "Claudesign" directly: this flow exists only in the export.
const SAY = {
  label: (n) => `Set up Claudesign, step ${n} of 3`,
  skip: "Skip setup",
  welcome: "Welcome to Claudesign",
  welcomeText: "Design with real HTML from a design system’s own components, by hand on a canvas. Connect your AI to have it build, review and sync for you.",
  getStarted: "Get started",
  startWith: "What do you want to start with?",
  example: ["The example", "A small design system with a few components, to try things out."],
  exampleGone: "The example was removed from this folder.",
  folder: ["Your own design system", "Start from scratch, from a Claude artifact or from its files."],
  notAdmin: "Only an administrator can add a design system", // Baker’s own words (dashboard.js, Add design system)
  back: "Back",
  next: "Continue",
  connect: "Connect your AI", // constant, so it never moves (connect spec §3, L1)
  // The line under it, from the one row's state (connect spec §3, the one-row column); models off is Model's own sentence.
  looking: "Looking for Claude Code on this computer…",
  ready: "Claude Code is ready. Claudesign can design with it.",
  found: (act) => `Found Claude Code. ${act} to design with it.`, // act: the row's own button (Sign in, Update), from its need
  // What the row's button says for each need it can have in the "step" state (settings.js agentRows: "Sign in", "Update"; F11).
  acts: { "sign-in": "Sign in", update: "Update" },
  byHand: "You can design by hand now and set it up later in Settings.", // couldn’t find: the row says what; this, what’s next
  unchecked: "Claudesign couldn’t check this computer just now. You can go on and check again later.",
  laterPlain: "You can see and connect your AI in Settings ▸ Accounts.", // the line while Settings does not lend its card: true whether or not it is connected (ux review 7)
  start: "Start designing",
  notSaved: "Claudesign couldn’t note that setup is done, so it may show again next time.",
};
const EXAMPLE = "example"; // the seeded neutral system (app/fixtures/example)

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** deps: { h, place (GET /api/place's answer), post(url, body) → Response, refusal(res) → the server's words, notify(text), projects(), systems(), rootFolder() →
 *  id | null, startEmpty({ name, project, profile, unique }) → true when made and opened, addSystem(then) (then(data) once a
 *  system is added; data.created is its id), me()?, agentRows?({ rows, onChange }) → { el, stop() } }.
 *  Gives the dialog when it opens, else null. */
export function initFirstRun(deps) {
  const { h } = deps;
  if (deps.place?.firstRun !== "due" || document.getElementById("first-run")) return null;
  if ((deps.projects?.() || []).some((p) => (p.cards || []).length)) return null; // a file is there already: not a first run
  const other = document.querySelector("dialog[open]");
  if (other) { other.addEventListener("close", () => initFirstRun(deps), { once: true }); return null; } // never over another dialog

  const has = (id) => (deps.systems?.() || []).some((s) => s.id === id);
  const admin = deps.me ? !!deps.me()?.admin : true;
  const offExample = has(EXAMPLE) ? "" : SAY.exampleGone;
  const offFolder = typeof deps.addSystem !== "function" || !admin ? SAY.notAdmin : "";
  let choice = !offExample ? "example" : !offFolder ? "folder" : null; // the card chosen on step 2
  let system = null; // the design system Start designing makes the file with: remembered at step 2, nothing made yet
  let step = 0, current = null, primary = null, stopStep = () => {};
  let finished = false, busy = false, sent = null;

  const stage = h("div", { class: "fr-stage" });
  const dialog = h("dialog", { id: "first-run", "aria-label": SAY.label(1) }, stage);
  // One ring, for the keyboard only (F2): none at the first focus (the page has just loaded) or after a press; a key brings it.
  dialog.dataset.ring = "off";
  dialog.addEventListener("pointerdown", () => { dialog.dataset.ring = "off"; });
  dialog.addEventListener("keydown", (e) => {
    dialog.dataset.ring = "key";
    if (e.key === "Tab") return wrap(e);
    // Enter is the step's primary, unless another control has the keyboard (a card, Back, Skip, the row's button).
    if (e.key === "Enter" && !e.isComposing && !e.target.closest?.("button, a, input, select, textarea")) { e.preventDefault(); primary?.click(); }
  });
  // Esc: Skip setup, never while Start designing is at work. A press on the backdrop does nothing (ux review 4): app.js sends
  // it as a cancel of its own (not trusted), and the first run cannot be opened again yet, so one stray press would lose it.
  dialog.addEventListener("cancel", (e) => { e.preventDefault(); if (!e.isTrusted) return; if (!busy) skip(); });
  // Closed some other way (a browser closes a dialog whose cancel was refused twice without a press): as Skip setup.
  dialog.addEventListener("close", () => { if (!finished) { finished = true; stopStep(); markDone().then(sayIfNotKept); newFile(); } dialog.remove(); });

  /** Tab and ⇧Tab stay inside the dialog, in the step shown. */
  function wrap(e) {
    const all = [...current.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), a[href], [tabindex="0"]')].filter((el) => el.offsetParent);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1], at = document.activeElement;
    if (!current.contains(at)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && at === first) { e.preventDefault(); last.focus(); }
  }

  /** Done is kept once, whichever way out; resolves true when the server kept it, else its words (a 409 says why the folder's
   *  setup notes can't be read), or "" when it gave none or never answered. */
  const markDone = () => (sent ||= deps.post("/api/first-run/done", {}).then(async (res) => {
    if (res?.ok) return true;
    try { return (res && deps.refusal ? await deps.refusal(res) : "") || ""; } catch { return ""; }
  }, () => ""));
  /** Not kept: the server's words, else Claudesign's own (F6). */
  const sayIfNotKept = (kept) => { if (kept !== true) deps.notify(typeof kept === "string" && kept ? kept : SAY.notSaved); };
  /** The dashboard's New file has the keyboard after the dialog, when the dashboard is what shows. */
  const newFile = () => { if (document.body.dataset.view === "dashboard") document.getElementById("new-file")?.focus(); };

  const dots = () => h("div", { class: "fr-dots", "aria-hidden": "true" }, ...[1, 2, 3].map((n) => h("i", { class: n === step ? "on" : "" })));
  const button = (text, onclick, props = {}) => h("button", { type: "button", onclick, ...props }, text);
  const skipButton = () => button(SAY.skip, () => skip(), { class: "fr-skip", id: "first-run-skip" });

  function welcome() {
    primary = button(SAY.getStarted, () => go(2), { class: "primary", id: "first-run-next" });
    return [h("h2", {}, SAY.welcome), h("p", { class: "fr-text" }, SAY.welcomeText), h("div", { class: "buttons" }, skipButton(), primary)];
  }

  function startWith() {
    const card = (id, [title, line], off) => h("button", { type: "button", role: "radio", class: "fr-card", "data-choice": id, "aria-checked": String(choice === id),
      tabindex: choice === id ? "0" : "-1", disabled: !!off, title: off || false, onclick: () => pick(id) }, h("strong", {}, title), h("span", {}, line));
    const cards = h("div", { class: "fr-cards", role: "radiogroup", "aria-label": SAY.startWith, onkeydown: cardKeys },
      card("example", SAY.example, offExample), card("folder", SAY.folder, offFolder));
    // Nothing chosen and nothing to choose (no example, no right to add one): Continue says why it does nothing (F7).
    primary = button(SAY.next, () => onward(), { class: "primary", id: "first-run-next", disabled: !choice, title: choice ? false : offFolder || offExample });
    function pick(id) {
      choice = id;
      for (const c of cards.children) { const on = c.dataset.choice === id; c.setAttribute("aria-checked", String(on)); c.tabIndex = on ? 0 : -1; }
      primary.disabled = false; primary.removeAttribute("title");
    }
    // ↑↓ move between the cards (a disabled one is passed over); Space or Enter chooses, as a press does (F3's list keys).
    function cardKeys(e) {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const open = [...cards.children].filter((c) => !c.disabled), at = open.indexOf(document.activeElement);
      const to = open[Math.max(0, Math.min(open.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))];
      if (!to) return;
      for (const c of cards.children) c.tabIndex = c === to ? 0 : -1;
      to.focus();
    }
    function onward() {
      if (choice === "example") { system = EXAMPLE; return go(3); }
      if (choice !== "folder") return;
      // Baker's own New design system opens over this one; an added system goes on to step 3 with it. A cancel leaves this
      // step as it was, and the add's failures are said in its own dialog (F6).
      const next = primary;
      deps.addSystem((data) => { if (finished || step !== 2 || !data?.created) return; system = data.created; go(3); });
      // Its close gives the keyboard back to Continue (F3): WebKit on a Mac gives a pressed button no focus, so it has nothing
      // to return to and leaves it on this dialog. Chrome returns it there itself. On an add the close comes before the add's
      // then, so Continue has it until step 3 takes it, as in Chrome.
      const over = [...document.querySelectorAll("dialog[open]")].filter((d) => d !== dialog).pop();
      over?.addEventListener("close", () => { if (!finished && step === 2 && next.isConnected && document.activeElement !== next) next.focus(); }, { once: true });
    }
    return [h("h2", {}, SAY.startWith), cards, h("div", { class: "buttons" }, skipButton(), button(SAY.back, () => go(1), { id: "first-run-back" }), primary)];
  }

  function connect() {
    // The card checks as it mounts (never awaited) and calls onChange after every repaint, from the first, synchronous one on:
    // the line is made first. onChange is never called after stop().
    const line = h("p", { class: "fr-text fr-line", role: "status" });
    let card = null, last = null;
    const paint = (summary) => { last = summary; const text = lineFor(summary?.rows?.["claude-code"]); if (line.textContent !== text) line.textContent = text; };
    // "step": the line names what the row asks of the person, read from the card's `needs` (never from its button's label: Shell's
    // markup and words can change), in the words the row's button shows, so the two agree (F11). A need with no button of those
    // words (install, or one not known here) falls back to the plain line, so the line never names a button that isn't there (F7).
    const act = () => (Object.hasOwn(SAY.acts, last?.needs?.["claude-code"] ?? "") ? SAY.acts[last.needs["claude-code"]] : null);
    const lineFor = (state) => state === "off" ? wordsFor("models-off").line : state === "checking" ? SAY.looking : state === "ready" ? SAY.ready
      : state === "step" ? (act() ? SAY.found(act()) : SAY.byHand) : state === "unchecked" ? SAY.unchecked : SAY.byHand;
    if (typeof deps.agentRows === "function") {
      try { card = deps.agentRows({ rows: ["claude-code"], onChange: paint }); } catch { card = null; }
    }
    if (!card) line.textContent = SAY.laterPlain;
    stopStep = () => { try { card?.stop?.(); } catch {} card = null; stopStep = () => {}; };
    // Continue never waits on the check: it is enabled in every state, and a check still running is left to finish (§3).
    primary = button(SAY.start, (e) => begin(e.currentTarget), { class: "primary", id: "first-run-start" });
    return [h("h2", {}, SAY.connect), line, h("div", { class: "fr-row" }, ...(card ? [card.el] : [])),
      h("div", { class: "buttons" }, button(SAY.back, () => go(2), { id: "first-run-back" }), primary)];
  }

  /** Show step n: the new content fades in over the old, which fades out; at once under reduced motion. */
  function go(n) {
    stopStep();
    const old = current;
    step = n;
    current = h("div", { class: "fr-step", "data-step": String(n) }, dots(), ...[welcome, startWith, connect][n - 1]());
    dialog.setAttribute("aria-label", SAY.label(n));
    stage.append(current);
    if (old) {
      old.inert = true; old.setAttribute("aria-hidden", "true");
      if (still()) old.remove();
      else {
        current.classList.add("in"); old.classList.add("out");
        const gone = () => old.remove();
        old.addEventListener("animationend", gone, { once: true }); setTimeout(gone, 400);
      }
    }
    primary.focus();
  }

  function skip() {
    if (finished) return;
    markDone().then(sayIfNotKept);
    leave();
  }

  /** Start designing: done is kept, then a new Untitled file with the chosen system opens in the editor (none chosen, as
   *  after Skip setup: the dashboard as it is). startEmpty says its own failures; the dialog closes either way. */
  async function begin(el) {
    if (finished) return;
    busy = true;
    const r = await whileBusy(el, async () => {
      const kept = await markDone();
      if (!system) return { kept, said: false };
      try {
        const project = await deps.rootFolder();
        if (!project) return { kept, said: true }; // rootFolder said why
        return { kept, said: !(await deps.startEmpty({ name: "Untitled", project, profile: system, unique: true })) };
      } catch (e) {
        deps.notify(`The file could not be made: ${e?.message || "Claudesign did not answer"}`);
        return { kept, said: true };
      }
    });
    busy = false;
    if (!r) return; // a second press while busy
    leave();
    if (!r.said) sayIfNotKept(r.kept); // a file's own failure is the toast that matters
  }

  /** Leave with the entry in reverse (180 ms, opacity and scale), at once under reduced motion. */
  function leave() {
    if (finished) return;
    finished = true;
    stopStep();
    let ended = false;
    const end = () => { if (ended) return; ended = true; if (dialog.open) dialog.close(); dialog.remove(); newFile(); };
    if (still()) return end();
    dialog.classList.add("leaving");
    dialog.addEventListener("animationend", (e) => { if (e.target === dialog) end(); });
    setTimeout(end, 400);
  }

  document.body.append(dialog);
  dialog.showModal();
  go(1);
  return dialog;
}

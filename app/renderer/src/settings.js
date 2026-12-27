// Settings (Shell S3, step 3.1; shell-s3-spec.md §1, §2): one dialog with three tabs, General, Accounts and Models, opened
// from the dashboard's foot, from the Mac app's Baker ▸ Settings… (⌘,), and from a reload after the files folder changed.
// Only on one's own computer. It paints at once from what is already known (the model state, the folder) and waits on
// nothing before it shows (M2). Every action in it is done when it is pressed: there is no Save, Cancel or Done.
// - General: the files folder, Show in Finder (the server opens it), Change… (the Mac app's panel; the app restarts Baker). The
//   change saves every unsaved edit first (step 3.4): the open files, then each design system through its own Save dialog.
// - Accounts: Claude Code and ChatGPT, each from model-state.js's programs entry, in Model's words (wordsFor). Settings writes
//   no check of its own. Claude's setup ends at signed in: no model is called. Its row
//   is mountClaudeRow's, the one Claudesign's first run mounts too. Both rows are drawn
//   by agentRows, in one card, with the card's own Check again (shell-connect-agent-spec.md, 2026-12-15).
// - agentRows ("Connect your AI", the same spec): the card a first run or an onboarding step mounts, its rows the caller's
//   (Claude Code, and ChatGPT where the caller passes it). It finds the programs on this computer by itself, through the
//   programs-only check, and acts in place.
// - Models (step 3.2, settings-models.js): the list of models, each with its one button and its ⋯ menu, and Add a model. It
//   replaces the dashboard's Models page.
// The tab and each tab's scroll are kept while the page lives (L5; a departure from Figma, which opens on its first tab: K2).

import { icon } from "./icons.js";
import { whileBusy, spinner, SHOWN_AT_LEAST } from "./busy.js";
import { modelState, onModelState, checkNow, follow, checkPrograms } from "./model-state.js";
import { wordsFor, sayFor } from "./model-words.mjs";
import { initModels, sentence, chatgptSite, isMac } from "./settings-models.js";
import { viewRect, zoomOf } from "./view-rect.js";
import { cut28 } from "./missing-words.mjs"; // a name cut at 28 with “…” (V2)

// ── Words agreed with Model (model-review-s3-strings.md, 2026-12-08), where they differ from the spec's §6. Everything else is
// wordsFor / sayFor / MODEL_WORDS's tag as they are, or Shell's own (inline). "Codex" only where the designer installs it, acts
// in it or picks it as a kind.
export const SAY = {
  accountsHint: "Claudesign works through your own accounts, signed in on this computer. It never sees your passwords.", // §6.6
  claudeReady: "Claudesign can sync your files with Claude artifacts.", // §6.7
  chatgptReady: "Claudesign can publish your files as ChatGPT Sites.", // §6.7
  codexThrough: "Claudesign reaches it through Codex, OpenAI’s app.", // §6.5: after codex-not-installed's own line, in Settings only
  // The four follow lines, two lines each in the 232px status column (shell-connect-agent-spec.md §2, "The follow lines"):
  // Accounts and agentRows say the same (W4).
  codexOpened: "OpenAI’s page opened. Install Codex; this updates by itself.",
  installFailed: "The install didn’t finish. Try again; the network may be blocking it.", // connect spec §2 (ux, 2026-12-15), two lines at 232px
  installing: "Installing in Terminal. This updates by itself when it’s done.", // connect spec §2
  signingIn: "Terminal opened. Sign in there; this updates by itself.", // connect spec §2
  switching: "Terminal opened. Sign in there with the other Claude account; this updates by itself.", // §6.8
  updating: "Updating in Terminal. This changes by itself when it’s done.", // connect spec §2
  chatgptSigningIn: "Terminal opened. Sign in there with your ChatGPT account; this updates by itself.", // §6.8 (the server's own message comes first)
  noAnswer: "Claudesign didn’t answer. Quit Claudesign and open it again.", // §6.14
  refusedPlain: "Something went wrong. Wait a moment, then try again.", // a refusal with no words of its own: the server's own fallback (WHY.other)
  folderFixed: "Claudesign uses this folder until it’s started again. To use another folder, quit Claudesign and start it on that folder.", // brief §1, a browser
  // A9 (shell-start-alerts-spec.md §2.2): the folder changed while Baker's server is borrowed, so it is used from the next start.
  nextTime: (name) => `Claudesign will use “${name}” from its next start. It’s already running elsewhere on this Mac.`,
};

// ── agentRows' own words (shell-connect-agent-spec.md §2). Model's keys are shown as wordsFor gives them; these are Shell's.
const CONNECT = {
  checking: "Checking this computer…",
  ready: "Found on this computer. Signed in.",
  key: "Found on this computer. Signed in with a key, which is enough to design.",
  usedBefore: "Found on this computer. You’ve used ChatGPT with Claudesign before.",
  notUsed: "Found on this computer. Its sign-in is checked the first time Claudesign uses it.",
  missing: (name) => `Couldn’t find ${name} on this computer.`,
  failed: SAY.installFailed, // the same words as Accounts
  offline: (name) => `This computer is offline, so ${name} wasn’t checked.`,
  readyMark: "Ready",
  spinner: "Checking",
  // Off macOS (F7): Terminal opens only there; the server says so (programs.terminal: false), never the browser.
  noInstall: "Claudesign can’t open Terminal on this computer. Install Claude Code from its own page, then check again.",
  noSignIn: "Claudesign can’t open Terminal on this computer. Sign in to Claude Code in your own terminal, then check again.",
  noUpdate: "Claudesign can’t open Terminal on this computer. Update Claude Code in your own terminal, then check again.",
};
const AGENTS = { "claude-code": { name: "Claude Code", which: "claude" }, codex: { name: "ChatGPT", which: "chatgpt" } };
const ENTER_BOUND_MS = 30000; // a check on entering that never ends lands on Couldn’t check (the programs' own bounds are 6 s and 3 s)
const FOLLOW_EVERY_MS = 3000, FOLLOW_FOR_MS = 5 * 60000; // a Terminal or browser step, followed as model-state.js's follow() does
/** Off macOS the server answers programs.terminal: false; absent (today's server) it is a Mac, as before. */
const noTerminal = () => modelState()?.programs?.terminal === false;

const CODEX_PAGE = "https://developers.openai.com/codex"; // OpenAI's page for the app ChatGPT works through here (Set up: K1)
const TABS = [["general", "General"], ["accounts", "Accounts"], ["models", "Models"]];
const HOLD_MS = 800, FADE_MS = 1000; // the highlight of a row arrived at: held, then faded on --ease-fade (§1.4)

/** "/Users/<name>/…" as "~/…": the path a designer reads. */
export const homePath = (p) => String(p || "").replace(/^\/Users\/[^/]+(?=\/|$)/, "~");

/** The element shows `path`, cut to fit its own width at "/" only (V2, K3): the first segment and as many next as fit, then
 *  "…/", then the last folder whole ("~/Documents/…/design files", "~/…/design files", "…/design files"); when the last folder
 *  alone does not fit, it is cut at its end ("…/design fi…"). token-name.js's fitName with "/" as the only separator, so a
 *  name with "-" or "." is never split. The caller sets the whole path as the tooltip. */
export function fitPath(el, path) {
  path = String(path);
  el.textContent = path;
  if (!el.clientWidth || fits(el)) return path; // not laid out yet (a hidden panel): nothing to measure against
  const parts = path.split("/"), last = parts[parts.length - 1];
  for (let k = parts.length - 2; k >= 1; k--) { el.textContent = parts.slice(0, k).join("/") + "/…/" + last; if (fits(el)) return el.textContent; }
  el.textContent = "…/" + last;
  if (fits(el)) return el.textContent;
  let lo = 0, hi = last.length - 1;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); el.textContent = "…/" + last.slice(0, mid) + "…"; if (fits(el)) lo = mid; else hi = mid - 1; }
  el.textContent = "…/" + last.slice(0, lo) + "…";
  return el.textContent;
}
// As token-name.js measures (sre, 2026-12-06; qa, 2026-12-06): the text's own drawn width against the content box, zoom
// included, with up to 0.5 CSS px over still fitting.
function fits(el) {
  const range = document.createRange(); range.selectNodeContents(el);
  const text = range.getBoundingClientRect().width, box = el.getBoundingClientRect(), cs = getComputedStyle(el);
  const edges = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
  const laid = parseFloat(cs.width) + (cs.boxSizing === "border-box" ? 0 : edges);
  const scale = laid ? box.width / laid : 1;
  return text <= box.width - scale * edges + 0.5 * scale;
}
/** Cut `el` to `path` now and again whenever its width changes (the sidebar, the dialog). */
const cutPaths = new ResizeObserver((entries) => { for (const e of entries) if (!e.target.isConnected) cutPaths.unobserve(e.target); else if (e.target.dataset.path) fitPath(e.target, e.target.dataset.path); });
/** #manage is drawn again for each dialog, and Chrome can deliver a dialog's close 11 to 700 ms late (Settings' own `closed`
 *  below has the same rule, as Share's atClose in app.js). Called once a build is drawn in the dialog, `end` runs at the close of
 *  that build only: a close that comes while it is still drawn and open is an earlier dialog's, and changes nothing. `end(gone)`:
 *  gone is true when another dialog has been drawn in its place, so only the build's own listeners are let go, and nothing is said
 *  or focused for it (found fault, 2026-12-24, ported from shell-pull-race eda772d2). */
export function ownClose(dialog, end) {
  const root = dialog.firstElementChild;
  const closed = () => {
    const gone = !root || !dialog.contains(root);
    if (!gone && dialog.open) return;
    dialog.removeEventListener("close", closed);
    end(gone);
  };
  dialog.addEventListener("close", closed);
}
export function keepCut(el, path) { el.dataset.path = path; fitPath(el, path); cutPaths.observe(el); return el; }

/** What an account row says now, from the state: { key, word, reason, ready, offline }. The order (§2.2): no state yet or
 *  checking; offline, whatever the program says; the entry's reason. */
function accountOf(which) {
  const s = modelState(), p = s?.programs?.[which === "claude" ? "claude-code" : "codex"], e = which === "claude" ? p?.artifacts : p?.sites;
  if (!e || (e.status === "unknown" && (!e.reason || e.reason === "checking"))) return { key: "checking", word: wordsFor("checking").state };
  if (s.network?.status === "offline") return { key: "offline", word: wordsFor("offline").state, offline: true };
  if (e.status === "ready") return { key: "ready", word: "Connected", ready: true };
  return { key: e.reason, word: wordsFor(e.reason, { name: which === "claude" ? "Claude Code" : "ChatGPT", where: "settings" }).state || wordsFor("check-failed").state, reason: e.reason };
}

/** deps: { h, dialog, post, refusal, getJson, notify, me(), byPointer(), place() → { files } | null, modelsChanged(),
 *  drafts() → app.js's systemDrafts(), saveFiles() → app.js's saveOpenFiles(), hush() → app.js's hushRefusals() }. A draft's confirmClose() is its Save dialog
 *  with Don’t Save (the quit, shell-quit-save).
 *  checklist() → checklist.js's handle, or null where it isn't loaded.
 *  Gives { open(target), claudeFoot(), onFoot(fn), mountClaudeRow(container) → { stop() }, agentRows({ rows, onChange }) → { el, stop() },
 *  checklistChanged() → the reopen row repaints }. */
export function initSettings(deps) {
  const { h, dialog } = deps;
  let tab = "general"; // the tab last used on this page (L5, K2)
  const scrolls = {}; // each tab's scroll, kept while the page lives
  let account = null; // /api/claude: who Claude Code is signed in as ({ email, plan, install }), read when it matters, never polled
  const footFns = new Set();
  let ui = null; // the open dialog's parts, or null

  async function call(url, body) {
    try {
      const res = await deps.post(url, body);
      if (res.ok) return { data: await res.json().catch(() => ({})) };
      // A route that answers JSON says its reason in `message` (models-off, no-terminal), else in `line` or `why` when that is
      // words (a `why` can be a short key, such as "code-left"): those words, never the body. A body that is JSON, or says it
      // is, is never shown: the plain sentence instead (W1; Model's review, 2026-12-17: a refusal with no message showed raw).
      // refusal() is always asked, so the page log keeps its "refused" entry; the copy is read before it takes the body.
      const json = /json/.test(res.headers.get("content-type") || ""), copy = res.clone();
      const said = await deps.refusal(res), o = await copy.json().catch(() => null);
      const words = (v) => (typeof v === "string" && /\S\s+\S/.test(v.trim()) ? v.trim() : "");
      if (o && typeof o === "object") return { why: words(o.message) || words(o.line) || words(o.why) || SAY.refusedPlain };
      return { why: json ? SAY.refusedPlain : said };
    } catch { return { why: SAY.noAnswer }; }
  }
  /** whileBusy on a row's button (§1.3). Busy is aria-busy only, so the button keeps the focus and its ring by itself
   *  (shell-connect-agent-spec.md §4, "Busy keeps the focus"). */
  const busy = (button, work) => whileBusy(button, work);
  const readAccount = async () => { account = await deps.getJson("/api/claude").catch(() => account); tell(); return account; };
  const tell = () => { for (const fn of footFns) fn(claudeFoot()); paintClaudes(); if (ui) paintAccounts(); for (const c of agentSets) c.paint(); };

  /** The foot's Claude row (§2.3): "Claude: " and the state's compact word (MODEL_WORDS's tag, Model's review E3); the email
   *  when connected. */
  function claudeFoot() {
    const a = accountOf("claude");
    if (a.ready) return account?.email || "Claude: connected";
    return "Claude: " + (wordsFor(a.reason || a.key).tag || wordsFor("check-failed").tag);
  }
  // The state moved: the foot and the open rows are written in place. When Claude Code turns ready, who it is is read once.
  let wasReady = false;
  onModelState(() => {
    decideChatgpt();
    const ready = !!accountOf("claude").ready;
    if (ready && (!wasReady || !account?.email)) readAccount(); else tell();
    wasReady = ready;
  });

  // ── The dialog ──
  /** Open Settings, or move the open one to target: { tab, row: "folder" | "claude" | "chatgpt", said: { [row]: text }, byKey,
   *  models: { model, chatgpt } }. `models` arrives in Settings ▸ Models (openAction, §4): at the model, else (chatgpt) the first
   *  ChatGPT-account model, else the head and Add model. */
  function open(target = {}) {
    if (deps.me().signedIn) return; // on one's own computer only (§1.2)
    if (ui && dialog.open) {
      if (!target.tab && !target.row) return; // ⌘, again while it is open does nothing
      switchTo(target.tab || tab, false);
      Object.assign(ui.said, target.said || {});
      paintAll();
      if (target.row) arrive(target.row, target.byKey || !deps.byPointer());
      else if (target.models) models.arriveAt(target.models, target.byKey || !deps.byPointer());
      return;
    }
    if (document.querySelector("dialog[open]")) return deps.notify("Close the open dialog first, then open Settings.");
    if (target.tab) tab = target.tab;
    build(target);
  }

  function build(target) {
    const ring = target.byKey || !deps.byPointer();
    const said = { ...(target.said || {}) }; // a row's result, until its state moves again (§1.5)
    const tabs = {}, panels = {};
    for (const [id, label] of TABS) {
      tabs[id] = h("button", { type: "button", role: "tab", class: "set-tab", id: `set-tab-${id}`, "aria-controls": `set-panel-${id}`, "aria-selected": "false", tabindex: "-1",
        onclick: () => switchTo(id, true) }, label);
      // Each scroll is kept as it happens (L5): at close the dialog is already hidden and its panels read 0.
      panels[id] = h("div", { class: "set-panel", role: "tabpanel", id: `set-panel-${id}`, "aria-labelledby": `set-tab-${id}`, hidden: true,
        onscroll: (e) => { if (dialog.open && !e.target.hidden) scrolls[id] = e.target.scrollTop; } });
    }
    const list = h("div", { class: "set-tabs", role: "tablist", "aria-label": "Settings", onkeydown: tabKeys }, ...TABS.map(([id]) => tabs[id]));
    const form = h("form", { method: "dialog", class: "settings", "aria-labelledby": "settings-title" },
      h("header", { class: "set-head" }, h("h2", { id: "settings-title" }, "Settings"),
        h("button", { type: "submit", class: "dlg-close", "aria-label": "Close", title: "Close (Esc)" }, icon("close", { size: 16 }))),
      list, h("div", { class: "set-body" }, ...TABS.map(([id]) => panels[id])));
    ui = { form, tabs, panels, said, rows: {}, stops: [] };
    general(panels.general);
    accounts(panels.accounts);
    models.build(panels.models);
    dialog.replaceChildren(form);
    dialog.setAttribute("aria-labelledby", "settings-title");
    // One ring, for the keyboard only (F2): opened by a key, the first focus shows it; a press of the pointer hides it. A key is
    // heard on the whole page while Settings is open, so a key brings the ring back even with the focus outside it (after the
    // Mac app's folder panel, or a design system's Save dialog over it); Tab is kept inside Settings only when it is in it.
    dialog.dataset.ring = ring ? "key" : "off";
    const keyed = (e) => { dialog.dataset.ring = "key"; if (e.key === "Tab" && dialog.contains(e.target)) wrap(e); }, pressed = () => { dialog.dataset.ring = "off"; };
    document.addEventListener("keydown", keyed); dialog.addEventListener("pointerdown", pressed);
    // A close event can arrive after Settings was opened again (Esc, then ⌘, at once: Chrome delivered it 11 to 700 ms
    // late). Each build ends only its own: an earlier one lets go of its listeners, and the open one is left as it is.
    const mine = ui;
    const closed = () => {
      const gone = ui !== mine;
      if (!gone && dialog.open) return; // the close of an earlier build, arriving late: this one is still open
      dialog.removeEventListener("close", closed);
      for (const stop of mine.stops) stop();
      document.removeEventListener("keydown", keyed); dialog.removeEventListener("pointerdown", pressed);
      if (gone) return;
      follow(false); // a Terminal or browser step is followed only while Settings is open
      models.closed();
      ui = null;
      dialog.removeAttribute("aria-labelledby"); delete dialog.dataset.ring;
    };
    dialog.addEventListener("close", closed);
    dialog.showModal();
    switchTo(tab, false);
    if (target.row) arrive(target.row, ring); else if (target.models) { tabs[tab].focus(); models.arriveAt(target.models, ring); } else tabs[tab].focus();
    // Who Claude Code is (install failed, signed in as) is read by the Claude row as it is mounted (mountRow).
  }

  function switchTo(id, focus) {
    if (!ui || ui.tabs[id]?.disabled) return;
    if (ui.panels[tab] && !ui.panels[tab].hidden) scrolls[tab] = ui.panels[tab].scrollTop;
    tab = id;
    for (const [t] of TABS) {
      const on = t === id;
      ui.tabs[t].setAttribute("aria-selected", String(on));
      ui.tabs[t].tabIndex = on ? 0 : -1;
      ui.panels[t].hidden = !on;
    }
    ui.panels[id].scrollTop = scrolls[id] || 0;
    for (const el of ui.panels[id].querySelectorAll("[data-path]")) fitPath(el, el.dataset.path); // laid out only now
    if (id === "general") { paintFolder(); paintChecklist(); } // its status line is fitted to its two lines, laid out only now
    if (id === "models") models.shown(); // the model list is read when Models shows, until it has one (§3.3)
    if (focus) ui.tabs[id].focus();
  }
  // ← → Home End move along the tabs and select (automatic activation); a disabled tab is passed over.
  function tabKeys(e) {
    const on = TABS.map(([id]) => id).filter((id) => !ui.tabs[id].disabled), i = on.indexOf(tab);
    const to = e.key === "ArrowRight" ? on[(i + 1) % on.length] : e.key === "ArrowLeft" ? on[(i + on.length - 1) % on.length] : e.key === "Home" ? on[0] : e.key === "End" ? on[on.length - 1] : null;
    if (!to) return;
    e.preventDefault();
    switchTo(to, true);
  }
  // Tab and ⇧Tab go round inside the dialog.
  function wrap(e) {
    const all = [...dialog.querySelectorAll("button, a[href], input, select, textarea, [tabindex]")].filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1];
    if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  }

  /** A row (§1.1): glyph, name, a state line, a status line kept at two lines, its actions. row() keeps it among the dialog's. */
  function makeRow(id, glyph) {
    const name = h("strong", { class: "set-name" }), state = h("span", { class: "set-state" }), status = h("p", { class: "set-status", role: "status" }), acts = h("div", { class: "buttons" });
    const el = h("div", { class: "set-row", "data-row": id }, h("span", { class: "share-glyph", "aria-hidden": "true" }, icon(glyph)), h("div", { class: "set-text" }, name, state, status), acts);
    return { el, name, state, status, acts, key: null, actKey: null };
  }
  /** An agentRows row (connect spec §1): a list item named by its tool, the 32px tile, the 128px column. In Accounts it keeps
   *  its state line (Settings' states, as today); a connect row has none. */
  function makeAgentRow(id, name, { stateLine = true } = {}) {
    const r = makeRow(id, "chat");
    r.el.classList.add("agent-row");
    r.el.setAttribute("role", "listitem");
    r.el.setAttribute("aria-label", name);
    r.el.firstElementChild.className = "agent-glyph";
    r.name.textContent = name;
    r.status.removeAttribute("role");
    r.status.setAttribute("aria-live", "polite"); // read when it changes (§4)
    if (!stateLine) r.state.remove();
    return r;
  }
  const agentCard = (...els) => h("div", { class: "set-card agent-card", role: "list" }, ...els);
  const row = (id, glyph) => (ui.rows[id] = makeRow(id, glyph));
  const card = (...rows) => h("div", { class: "set-card" }, ...rows.map((r) => r.el));
  const group = (title, hint, ...cards) => h("section", { class: "set-group" }, h("h3", {}, title), hint && h("p", { class: "hint" }, hint), h("div", { class: "set-cards" }, ...cards));
  /** Write a row's lines in place; a status line's whole is its tooltip (V2). */
  function lines(r, word, detail, status) {
    if (word === null) { r.state.textContent = detail || ""; }
    else r.state.replaceChildren(h("span", { class: "word" }, word), ...(detail ? [h("span", { class: "detail" }, " · " + detail)] : []));
    r.state.title = r.state.textContent;
    r.status.textContent = status || "";
    r.status.title = status || "";
  }
  /** Set a row's buttons, unless they are the same ones (a pressed button stays, with its focus and its busy state). */
  function actions(r, key, make) {
    if (r.actKey === key) return;
    const had = r.el.contains(document.activeElement);
    r.actKey = key;
    r.acts.replaceChildren(...make().filter(Boolean));
    if (had) r.acts.querySelector("button:not(:disabled), a")?.focus();
  }
  /** A row arrived at (§1.4): its background held, then faded; the focus on its first action. */
  function arrive(id, ring) {
    const r = ui?.rows[id];
    if (!r) return;
    dialog.dataset.ring = ring ? "key" : "off";
    r.el.scrollIntoView({ block: "nearest" });
    (r.acts.querySelector("button:not(:disabled), a") || ui.tabs[tab]).focus();
    r.el.classList.remove("lit", "fading");
    void r.el.offsetWidth;
    r.el.classList.add("lit");
    clearTimeout(r.lit);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    r.lit = setTimeout(() => {
      if (still) return r.el.classList.remove("lit");
      r.el.classList.add("fading");
      r.lit = setTimeout(() => r.el.classList.remove("lit", "fading"), FADE_MS);
    }, still ? HOLD_MS + FADE_MS : HOLD_MS);
  }
  const say = (id, text) => { if (!ui) return; ui.said[id] = text; paintAll(); };
  const paintAll = () => { paintFolder(); paintClaudes(); paintAccounts(); models.paint(); };

  // ── General ▸ Files folder (§2.1) ──
  function general(panel) {
    const r = row("folder", "folder");
    // The checklist's reopen row (4b.2, shell-first-run-spec.md §5): drawn only where the checklist was loaded (no `firstRun`,
    // Claudesign's term c); elsewhere it isn't drawn at all, since it could never work there (F7).
    const list = deps.checklist?.() ? row("checklist", "check") : null;
    panel.replaceChildren(group("Files folder", "Where Claudesign keeps your files.", card(r)), ...(list ? [group("Get started", null, card(list))] : []));
    paintFolder();
    paintChecklist();
    if (!deps.place()?.files) deps.loadPlace?.().then(paintFolder);
  }
  let reopenSaid = ""; // a Show again whose write failed: said on the row (§5), kept until the next Show again
  /** The reopen row: “Checklist”, its progress, and Show again, disabled while the list is on the dashboard (F7, F11). */
  function paintChecklist() {
    const r = ui?.rows.checklist, list = deps.checklist?.();
    if (!r || !list) return;
    r.name.textContent = "Checklist";
    lines(r, null, list.progress().row, reopenSaid);
    const on = list.shown();
    actions(r, `checklist:${on}`, () => [h("button", { type: "button", id: "settings-checklist-show", disabled: on, title: on ? "The checklist is on the dashboard now." : "",
      onclick: (e) => {
        const byKey = e.detail === 0;
        reopenSaid = "";
        // Settings closes; once it has gone (its close event; it has no leave motion), the dashboard shows and the panel
        // rises, or opens from its row where the view folds it (§5; ux §6, 2). Said where the designer is looking too (F6).
        ownClose(dialog, async (gone) => { if (gone) return; reopenSaid = await list.reopen({ byKey, home: deps.home }); if (reopenSaid) deps.notify(reopenSaid); });
        dialog.close();
      } }, "Show again")]);
  }
  function paintFolder() {
    const r = ui?.rows.folder;
    if (!r) return;
    const files = deps.place()?.files || "", shown = homePath(files);
    r.name.textContent = files.split("/").filter(Boolean).pop() || "";
    if (r.shown !== shown) {
      r.shown = shown;
      for (const old of r.state.querySelectorAll("[data-path]")) cutPaths.unobserve(old);
      r.state.replaceChildren(...(files ? [keepCut(h("span", { class: "path" }), shown)] : []));
      r.state.title = files; // the whole path
    }
    // In a browser the folder is the one Baker was started on (BAKER_FILES): no Change…, and the status line says so at rest
    // (brief §1). Show in Finder only where the server runs on macOS (§2).
    const mac = isMac(), finder = deps.place()?.platform === "darwin";
    fitSaid(r.status, ui.said.folder || (mac ? "" : SAY.folderFixed));
    actions(r, `folder:${mac}:${finder}`, () => [
      finder && h("button", { type: "button", id: "settings-show-folder", onclick: (e) => showFolder(e.currentTarget) }, "Show in Finder"),
      mac && h("button", { type: "button", id: "settings-change-folder", onclick: () => { say("folder", ""); window.webkit.messageHandlers.baker.postMessage("folder"); } }, "Change…"),
    ]);
  }
  async function showFolder(button) {
    const r = await busy(button, () => call("/api/place/show", {}));
    if (r) say("folder", r.why || ""); // shown: nothing is said, Finder comes forward
  }

  // ── Accounts (§2.2) ──
  function accounts(panel) {
    // The Claude Code row is the mounted one (mountRow), the dialog's own: its said lines are the dialog's, it ends with it.
    // The ChatGPT row only where this server offers ChatGPT Sites (chatgptSite; brief §3). Decided as the tab is built when the
    // state is known; before the first answer its slot is held empty and decided on that answer (drawn or not, §5). A row
    // drawn stays while Settings is open (L1).
    // Both rows are agentRows' (connect spec §0), in one card, with its Check again, which checks both as Accounts' own row
    // buttons do (a forced check: Settings keeps today's checks, §8.2). Each row keeps Settings' states.
    const claude = mountRow({ said: ui.said, stops: ui.stops }, { card: false }), site = chatgptSite();
    ui.rows.claude = claude.r;
    const chatgpt = site === false ? null : (ui.rows.chatgpt = makeAgentRow("chatgpt", "ChatGPT"));
    if (chatgpt && site === null) { chatgpt.el.hidden = true; ui.chatgptSlot = chatgpt.el; } else ui.chatgptSlot = null;
    const foot = h("div", { class: "buttons agent-foot" }, h("button", { type: "button", id: "accounts-check", onclick: checkAgain }, "Check again"));
    const rows = h("div", { class: "agent-rows" }, agentCard(claude.r.el, ...(chatgpt ? [chatgpt.el] : [])), foot);
    panel.replaceChildren(group("Accounts", SAY.accountsHint, rows));
    paintAccounts();
  }
  /** The first state answer while Accounts holds the ChatGPT row hidden: it shows, or goes (it took no room). */
  function decideChatgpt() {
    const slot = ui?.chatgptSlot, site = chatgptSite();
    if (!slot || site === null) return;
    ui.chatgptSlot = null;
    if (site) { slot.hidden = false; paintAccounts(); } else { slot.remove(); delete ui.rows.chatgpt; }
  }
  function paintAccounts() {
    if (!ui?.rows.chatgpt || ui.chatgptSlot) return; // held hidden until the first state answer decides it
    paintChatgpt();
  }
  /** A step that waits on the server, then on Terminal or the browser: busy for the request only, then said, then followed
   *  until done(now) holds (with no done, the caller follows). Gives whether the step was started. `m`: a mounted Claude row,
   *  whose line it is; else the dialog's row `id`. */
  const step = (id, url, body, note, done, m = null) => async (e) => {
    const tellRow = (text) => (m ? m.say(text) : say(id, text));
    const r = await busy(e.currentTarget, () => call(url, body));
    if (!r) return false;
    if (r.why) { tellRow(r.why); return false; }
    // The server cleared the last install's outcome as this one started: a failure said before is no longer true.
    if (url === "/api/claude/install" && account?.install) account = { ...account, install: null };
    tellRow((typeof r.data?.message === "string" && r.data.message) || note);
    if (done) watch(id, done, m);
    return true;
  };
  // A check the server refused (model-state.js gives `refused`: this page's token is out of date) says why in the line of the
  // row it was pressed for, Accounts' card foot in each of its rows; absent on a model-state.js without it (F6).
  const checkAgainIn = (tell) => (e) => busy(e.currentTarget, () => checkNow({ network: true })).then((s) => { if (s?.refused) tell(s.refused); });
  const checkAgain = checkAgainIn((text) => { say("claude", text); if (ui?.rows.chatgpt) say("chatgpt", text); });
  const checkChatgpt = checkAgainIn((text) => say("chatgpt", text));
  /** Follow the state (model-state.js: every 3 s, at most 5 min) until done(now) holds or Settings closes. Claude Code's steps
   *  also read who it is again each time, so an install that stopped in Terminal is said (its outcome is not in the state). */
  function watch(id, done, m = null) {
    // A connect row follows through the programs-only check (m.follow) and reads its own state (m.read); else Settings' way.
    const stopFollow = m?.follow ? m.follow() : follow(), until = Date.now() + 5 * 60000;
    let timer = null, off = null;
    const stop = () => { clearInterval(timer); off?.(); stopFollow(); };
    const check = () => { if ((m ? !m.live : !ui) || Date.now() > until || done(m?.read ? m.read() : accountOf(id))) stop(); };
    off = onModelState(check);
    if (id === "claude") timer = setInterval(() => readAccount().then(check), 3000);
    (m ? m.stops : ui?.stops)?.push(stop);
  }
  /** The row's key: the state, and whether the install failed. A result is kept until the key moves (§1.5). */
  function keyed(r, id, key, said = ui.said) { if (r.key !== null && r.key !== key && r.key !== key + ":failed") delete said[id]; r.key = key; } // a new install clears an old failure: its line stays

  // ── The Claude Code row, mountable anywhere:
  // Accounts mounts it, and so does Claudesign's first run, through the dashboard, which holds what initSettings gives. The
  // same row in both: its words, states, Terminal steps, busy state and follow; one reading of who Claude Code is (account),
  // shared with the foot. stop() ends what it watches (its steps' follow and their 3 s reading) and it is painted no more.
  const claudeRows = new Set();
  /** host: { said, stops } of the dialog that holds it (Accounts), or none (its own). Gives the mount: { r, card, say, stop }. */
  function mountRow(host = null, { card: own = true } = {}) {
    const m = { r: makeAgentRow("claude", "Claude Code"), said: host?.said || {}, stops: host?.stops || [], live: true };
    if (own) m.card = agentCard(m.r.el);
    m.say = (text) => { if (!m.live) return; m.said.claude = text; paintClaude(m); };
    m.stop = () => { if (!m.live) return; m.live = false; claudeRows.delete(m); if (!host) for (const stop of m.stops.splice(0)) stop(); };
    if (host) host.stops.push(m.stop); // the dialog's close ends it, with the dialog's other watches
    claudeRows.add(m);
    paintClaude(m);
    readAccount(); // who Claude Code is (install failed, signed in as), read now, without holding anything
    return m;
  }
  function mountClaudeRow(container) {
    const m = mountRow();
    container.append(m.card);
    return { stop: m.stop };
  }
  const paintClaudes = () => { for (const m of claudeRows) paintClaude(m); };

  // ── agentRows: "Connect your AI" (shell-connect-agent-spec.md, 2026-12-15) ──
  // The card a first run or an onboarding step mounts: its rows the caller's, in its order ("claude-code", "codex"). It checks
  // on mounting through the programs-only check (checkPrograms), never awaited: each row reads "Checking this computer…" at
  // once, a spinner after 180 ms (held at least 300 ms, F5), and its own result the moment its program's `asking` ends. A
  // row's button acts in place, through Settings' routes and words (F11), and the row follows the state until it changes.
  // Settings ▸ Accounts draws the same rows with Settings' states (accounts()); this is the connect step's reading.
  const agentSets = new Set();
  /** { rows, onChange(summary) } → { el, stop() }. summary: { rows: { [id]: state }, needs: { [id]: need }, settled }, after
   *  every repaint. A caller reads what a row asks of the person from `needs`, never from a button's label (W4 can change it). */
  function agentRows({ rows, onChange } = {}) {
    const ids = (Array.isArray(rows) ? rows : []).filter((id, i, all) => Object.hasOwn(AGENTS, id) && all.indexOf(id) === i);
    if (!ids.length) throw new Error("agentRows needs one or two rows: claude-code, codex");
    let live = true, answered = false;
    const stops = [];
    const set = { paint: () => paintAll() };
    const list = ids.map((id) => {
      const a = { id, name: AGENTS[id].name, r: makeAgentRow(id, AGENTS[id].name, { stateLine: false }), entering: true, timedOut: false, pressing: false,
        held: null, said: null, kind: null, release: null, wait: h("span", { class: "agent-wait" }) };
      // What step() and watch() need of a mount: its line, its liveness, its own follow and reading.
      Object.defineProperty(a, "live", { get: () => live });
      a.stops = stops;
      a.say = (text) => { if (!live) return; a.said = text; paintAll(); };
      a.read = () => viewOf(id);
      a.follow = () => { const t = setInterval(() => { checkPrograms([id]); }, FOLLOW_EVERY_MS), end = setTimeout(() => clearInterval(t), FOLLOW_FOR_MS); return () => { clearInterval(t); clearTimeout(end); }; };
      return a;
    });
    const el = agentCard(...list.map((a) => a.r.el));
    // The check on entering: the row's spinner, busy.js's own timing. It ends when the row has its answer, or at the bound.
    for (const a of list) {
      const target = { busy: () => false, start() {}, end() {}, gone: () => !live,
        show() { if (!live || !a.wait.isConnected) return; a.wait.setAttribute("role", "img"); a.wait.setAttribute("aria-label", CONNECT.spinner); a.wait.replaceChildren(spinner()); } };
      whileBusy(target, () => new Promise((done) => { a.release = done; })).then(() => { a.entering = false; paintAll(); });
      const bound = setTimeout(() => { a.timedOut = true; a.release?.(); }, ENTER_BOUND_MS);
      stops.push(() => clearTimeout(bound));
    }
    // The route's first answer is the first state told after mounting (its `asking` moves the version): a row reads nothing
    // older. checkPrograms itself resolves only once none asked is asking, so it can't be what each row waits on (§9.3).
    const v0 = modelState()?.version;
    const off = onModelState((st) => { if (st?.version !== v0) answered = true; paintAll(); });
    if (ids.includes("claude-code")) readAccount(); // a past install's outcome (install failed), read now, without holding anything
    checkPrograms(ids).then(() => { answered = true; paintAll(); }); // only the caller's rows are asked (one row: Codex is not)

    function paintAll() {
      if (!live) return;
      for (const a of list) paintAgent(a);
      if (typeof onChange === "function") {
        const summary = { rows: Object.fromEntries(list.map((a) => [a.id, a.state])), needs: Object.fromEntries(list.map((a) => [a.id, a.needs])),
          settled: list.every((a) => a.state !== "checking") };
        try { onChange(summary); } catch (e) { setTimeout(() => { throw e; }); }
      }
    }
    function paintAgent(a) {
      const r = a.r;
      let v = viewOf(a.id);
      if (v.state !== "checking") a.timedOut = false;
      else if (a.timedOut) v = unchecked(a.id); // never left on a spinner (§4)
      if (a.entering) {
        if (answered && v.state !== "checking") a.release?.(); // the spinner, if shown, is held its 300 ms, then the result
        v = CHECKING;
      } else if ((v.state === "checking" || a.pressing) && a.held) v = a.held; // a later check (Check again, a step's follow):
      // the last result stays, with its button and focus, until the answer comes (§4); the spinner is the entering check's only
      if (v.state !== "checking") a.held = v;
      if (a.kind !== null && a.kind !== v.kind) a.said = null; // a step's line lasts until the row's state moves
      a.kind = v.kind;
      a.state = v.state;
      a.needs = Object.hasOwn(NEEDS, v.act) ? NEEDS[v.act] : null; // from the row's state, the one its button is drawn from
      const line = a.said || v.line;
      if (r.status.textContent !== line) { r.status.textContent = line; r.status.title = line; }
      actions(r, v.act + (v.act !== "wait" && terminalWhy(v.act) ? ":off" : ""), () => [agentAction(a, v)]);
    }
    /** The row's one thing on the right (§1): the spinner, the ready mark, a button, or nothing. */
    function agentAction(a, v) {
      const why = terminalWhy(v.act), button = (id, label, onclick) => h("button", { type: "button", id, onclick, disabled: !!why, title: why }, label);
      const signIn = step("claude", "/api/claude/connect", {}, SAY.signingIn, (now) => now.kind !== v.kind, a);
      switch (v.act) {
        case "wait": return a.wait;
        case "ready": return h("span", { class: "agent-ready" }, icon("check", { size: 14 }), h("span", {}, CONNECT.readyMark));
        case "sign-in": return button("agent-sign-in", "Sign in", signIn);
        case "update": return button("agent-update", "Update", step("claude", "/api/claude/update", {}, SAY.updating, (now) => now.kind !== "update", a));
        case "install": return button("agent-install", "Install in Terminal", step("claude", "/api/claude/install", {}, SAY.installing, (now) => now.kind !== "missing", a));
        case "setup": return h("a", { class: "button", id: "agent-setup", href: CODEX_PAGE, target: "_blank", rel: "noopener noreferrer",
          onclick: () => { a.say(SAY.codexOpened); watch("chatgpt", (now) => now.kind !== "missing", a); } }, "Set up");
        case "check": return h("button", { type: "button", id: `agent-check-${a.id}`, onclick: (e) => recheck(a, e.currentTarget, e.detail === 0) }, "Check again");
        default: return null;
      }
    }
    /** A row's Check again: the button busy, with the focus (F5, F11), until its program has answered (or the bound). When the
     *  answer draws the row again with another control, a press by key moves the focus to it, with its ring; with no control
     *  left, or a press by the pointer (a click's detail is its press count; a key's is 0), nothing is moved (F2). */
    async function recheck(a, button, byKey) {
      const had = byKey && document.activeElement === button;
      try { return await busy(button, async () => {
        a.pressing = true;
        try {
          await checkPrograms([a.id]);
          await new Promise((done) => {
            const asking = () => live && modelState()?.programs?.[a.id]?.asking === true;
            if (!asking()) return done();
            const t = setTimeout(end, ENTER_BOUND_MS), offState = onModelState(() => { if (!asking()) end(); });
            function end() { clearTimeout(t); offState(); done(); }
            stops.push(end);
          });
        } finally { a.pressing = false; }
        paintAll();
      }); }
      finally {
        const lost = !document.activeElement || document.activeElement === document.body;
        if (had && lost && !button.isConnected && live) a.r.acts.querySelector("button:not(:disabled), a")?.focus({ focusVisible: true });
      }
    }
    agentSets.add(set);
    paintAll();
    // Safe twice and mid-press: the listener, the follows and the painting end; the server's check finishes as it would.
    const stop = () => {
      if (!live) return;
      live = false;
      agentSets.delete(set);
      off();
      for (const end of stops.splice(0)) { try { end(); } catch {} }
      for (const a of list) a.release?.();
    };
    return { el, stop };
  }
  const CHECKING = { state: "checking", kind: "checking", line: CONNECT.checking, act: "wait" };
  // What a row asks of the person, by its right column's act: null only while it checks (so `settled` is true exactly when no row's need is null); "check" when it couldn't
  // check (its Check again). "none" asks nothing: ready, ChatGPT found, or models off; `rows` tells those apart. ChatGPT's
  // Set up is "install": Codex is installed from OpenAI's page, as Claude Code's Install in Terminal installs it.
  const NEEDS = { wait: null, ready: "none", none: "none", "sign-in": "sign-in", update: "update", install: "install", setup: "install", check: "check" };
  const unchecked = (id) => {
    const name = AGENTS[id].name, offline = modelState()?.network?.status === "offline" || modelState()?.programs?.[id]?.reason === "offline";
    return offline ? { state: "unchecked", kind: "offline", line: CONNECT.offline(name), act: "check" } : { state: "unchecked", kind: "unchecked", line: wordsFor("check-failed", { name }).line, act: "check" };
  };
  /** A connect row's state, from its program's entry (§7's mapping): models off first, then checking, then the answer. */
  function viewOf(id) {
    const p = modelState()?.programs?.[id], name = AGENTS[id].name;
    if (p?.reason === "models-off") return { state: "off", kind: "off", line: wordsFor("models-off").line, act: "none" };
    if (!p || p.asking === true || (p.status === "unknown" && (!p.reason || p.reason === "checking"))) return CHECKING;
    if (p.status === "not-installed") {
      if (id === "claude-code" && account?.install?.state === "failed") return { state: "missing", kind: "failed", line: CONNECT.failed, act: "install" };
      return { state: "missing", kind: "missing", line: CONNECT.missing(name), act: id === "codex" ? "setup" : "install" };
    }
    if (p.status === "unknown" || p.status === "offline") return unchecked(id);
    // ChatGPT is found or not, never ready or signed out (owner, 2026-12-15): its only sign-in signal is Baker's own record.
    // Model's answer is found / codex-found; any other status that isn't one of the above (a server without the route: ready,
    // signed-out) also means the program is there.
    if (id === "codex") return { state: "found", kind: "found", line: p.usedBefore === true ? CONNECT.usedBefore : CONNECT.notUsed, act: "none" };
    if (p.status === "ready") return p.reason === "claude-key-account" ? { state: "ready", kind: "key", line: CONNECT.key, act: "ready" } : { state: "ready", kind: "ready", line: CONNECT.ready, act: "ready" };
    if (p.reason === "claude-expired") return { state: "step", kind: "expired", line: wordsFor("claude-expired", { name }).line, act: "sign-in" };
    if (p.status === "signed-out") return { state: "step", kind: "sign-in", line: wordsFor(p.reason, { name }).line, act: "sign-in" };
    if (p.status === "update-needed") return { state: "step", kind: "update", line: wordsFor(p.reason, { name }).line, act: "update" };
    return unchecked(id);
  }

  function paintClaude(m) {
    const r = m.r, a = accountOf("claude");
    const failed = a.reason === "claude-not-installed" && account?.install?.state === "failed" ? account.install.why || "" : null;
    keyed(r, "claude", a.key + (failed !== null ? ":failed" : "") + (a.ready ? ":" + (account?.email || "") : ""), m.said); // another account signed in ends Switch account's line
    const said = m.said.claude, name = "Claude Code";
    const signedAs = account?.email ? `Signed in as ${account.email}` : "";
    if (a.key === "checking") { lines(r, a.word, "", said); actions(r, "none", () => []); return; }
    if (a.offline) {
      lines(r, a.word, signedAs, said ?? [wordsFor("offline").line, wordsFor("offline").todo].join(" "));
      actions(r, "check", () => [h("button", { type: "button", id: "claude-check", onclick: checkAgainIn(m.say) }, "Check again")]);
      return;
    }
    if (a.ready) {
      const plan = account?.plan ? account.plan[0].toUpperCase() + account.plan.slice(1) : ""; // Claude Code says "max": the plan as its name, "Max"
      lines(r, a.word, [signedAs, plan].filter(Boolean).join(" · "), said ?? SAY.claudeReady);
      // Switch account keeps the row ready: it is followed until Claude Code says another account is signed in.
      actions(r, "switch", () => [h("button", { type: "button", id: "claude-switch", onclick: (e) => { const before = account?.email || null; return step("claude", "/api/claude/connect", {}, SAY.switching, (now) => !now.ready || (account?.email || null) !== before, m)(e); } }, "Switch account")]);
      return;
    }
    const w = wordsFor(a.reason, { name, where: "settings" });
    lines(r, a.word, "", said ?? (failed !== null ? SAY.installFailed : w.line));
    const go = {
      "claude-not-installed": ["install", "claude-install", "Install in Terminal", step("claude", "/api/claude/install", {}, SAY.installing, (now) => now.reason !== "claude-not-installed" || account?.install?.state === "failed", m)],
      "claude-signed-out": ["sign-in", "claude-connect", "Sign in", step("claude", "/api/claude/connect", {}, SAY.signingIn, (now) => now.ready || now.offline, m)],
      "claude-key-account": ["sign-in", "claude-connect", "Sign in", step("claude", "/api/claude/connect", {}, SAY.signingIn, (now) => now.ready || now.offline, m)],
      "claude-old": ["update", "claude-update", "Update", step("claude", "/api/claude/update", {}, SAY.updating, (now) => now.reason !== "claude-old", m)],
    }[a.reason] || ["check", "claude-check", "Check again", checkAgainIn(m.say)];
    const why = terminalWhy(go[0]); // off macOS: disabled, its label kept, why in its tooltip (connect spec §2, F7)
    actions(r, go[0] + (why ? ":off" : ""), () => [h("button", { type: "button", id: go[1], onclick: go[3], disabled: !!why, title: why }, go[2])]);
  }
  /** Why a Terminal step can't be pressed here (off macOS), or null. */
  const terminalWhy = (kind) => (noTerminal() && { install: CONNECT.noInstall, "sign-in": CONNECT.noSignIn, update: CONNECT.noUpdate }[kind]) || null;

  function paintChatgpt() {
    const r = ui.rows.chatgpt, a = accountOf("chatgpt");
    keyed(r, "chatgpt", a.key);
    const said = ui.said.chatgpt, name = "ChatGPT";
    if (a.key === "checking") { lines(r, a.word, "", said); actions(r, "none", () => []); return; }
    if (a.offline) {
      lines(r, a.word, "", said ?? [wordsFor("offline").line, wordsFor("offline").todo].join(" "));
      actions(r, "check", () => [h("button", { type: "button", id: "chatgpt-check", onclick: checkChatgpt }, "Check again")]);
      return;
    }
    if (a.ready) { lines(r, a.word, "", said ?? SAY.chatgptReady); actions(r, "none", () => []); return; }
    lines(r, a.word, "", said ?? (a.reason === "codex-not-installed" ? `${wordsFor(a.reason, { name, where: "settings" }).line} ${SAY.codexThrough}`
      : a.reason === "codex-no-plugin" ? sayFor(a.reason, { name, where: "settings" }) /* its button is Check again: the todo says where the plugin goes */
      : wordsFor(a.reason, { name, where: "settings" }).line));
    if (a.reason === "codex-not-installed") {
      // Nothing installs it: the person's browser opens OpenAI's page (the Mac app hands a new window to the browser).
      return actions(r, "setup", () => [h("a", { class: "button", id: "chatgpt-setup", href: CODEX_PAGE, target: "_blank", rel: "noopener noreferrer",
        onclick: () => { say("chatgpt", SAY.codexOpened); watch("chatgpt", (now) => now.reason !== "codex-not-installed"); } }, "Set up")]);
    }
    if (a.reason === "codex-signed-out" || a.reason === "codex-key-account") {
      return actions(r, "sign-in", () => [h("button", { type: "button", id: "chatgpt-connect",
        onclick: step("chatgpt", "/api/destination/connect", { destination: "chatgpt-site" }, SAY.chatgptSigningIn, (now) => now.ready || now.offline || now.reason === "codex-no-plugin") }, "Sign in")]);
    }
    actions(r, "check", () => [h("button", { type: "button", id: "chatgpt-check", onclick: checkChatgpt }, "Check again")]);
  }

  /** Before the files folder changes:
   *  every open design system is checked for a model at work before anything is saved; then the open files are saved
   *  (app.js's saveOpenFiles); then each design system with unsaved edits, one after another, through its own Save dialog,
   *  stopping at the first Cancel. Resolves true when all is saved, else false with why said (F6): in the folder row when
   *  Settings is open, else a toast. The promise is held here until it settles: WebKit fails the Mac app's call when nothing
   *  can settle the promise it awaits. When it settles, the focus goes back to Change… (it is never disabled meanwhile). */
  let saving = null;
  function saveFirst() {
    let hush = null; // the autosave says nothing of a refusal this change says (F6; shell-refusal-once-ruling.md, 2026-12-20)
    return (saving ||= (async () => {
      hush = deps.hush?.() || null;
      const systems = deps.drafts?.() || [], pics = (await deps.pictures?.()) || [];
      // A picture being made (ux §12.1): with a model at work too, the refusal names it; alone, it is asked before anything is saved.
      // Its name is cut at 28 in the line and whole in the tooltip, beside the whole file name (V2).
      const too = (cut) => (pics.length ? ` The picture being made${pictureFor(pics[0].title, cut)} would stop too.` : "");
      const busyWords = (n, cut) => `The folder wasn’t changed: “${n}” couldn’t be saved. A model is working on it. Wait or stop it, then try again.${too(cut)}`;
      const working = systems.find((d) => d.busy())?.name || (pics.length ? deps.modelAt?.() : null);
      if (working) return refuse((n) => busyWords(n, true), working, busyWords(working, false));
      let stopLater = null; // “Change anyway”: the pictures stop only once the change is sure, after every save below
      if (pics.length) {
        let go = false;
        try {
          const box = quitBox();
          try { go = await askPictures(box, "folder", pics); await go?.end?.(); } finally { box.close(true); } // its busy is only the quit's (§12.4)
        } catch { // the question couldn't be drawn: refused, nothing changed, and the Mac app's call still gets its answer (F6)
          const plain = (cut) => `The folder wasn’t changed: your open files couldn’t be saved. Something went wrong. Wait a moment, then try again.${too(cut)}`;
          return refuse(() => plain(true), "", plain(false));
        }
        if (!go) return false; // Cancel: nothing changes, nothing is said (V11)
        stopLater = pics;
      }
      // The quit's bounds (F5, F6): “Saving your changes” after 1 s, a reason at 10 s. Then the folder isn't changed (V12): a hung
      // write (saveOpenFiles waits on every design.bake write) no longer holds the change with nothing said. The save goes on.
      let told = false;
      const tell = () => { told = true; if (ui) say("folder", "Saving your changes. The folder changes when they’re saved."); else deps.notify("Saving your changes. The folder changes when they’re saved."); };
      const failed = await bounded(saveOnce(), tell);
      if (!failed && told && ui) say("folder", ""); // saved: the line no longer holds
      if (failed === "late") return refuse(() => "The folder wasn’t changed: saving your changes is taking too long. Wait a moment, then try again.", "");
      // Only a chat isn't saved, the screens are (canvas-chat-save-words.md, “Changing the files folder”): refused as a screen is.
      if (failed?.chat) return refuse((n) => `The folder wasn’t changed: ${failed.chat.n === 1 ? `the chat in “${n}”` : `the chats in ${failed.chat.n} files`} couldn’t be saved. ${failed.why ? sentence(failed.why) : "Wait a moment, then try again."}`, failed.title);
      if (failed?.title) hush?.told(); // this row is the telling: the autosave's toast for that file closes, and counts it as said
      if (failed) return failed.title ? refuse((n) => `The folder wasn’t changed: “${n}” couldn’t be saved. ${sentence(failed.why)}`, failed.title)
        : refuse(() => "The folder wasn’t changed: your open files couldn’t be saved. Something went wrong. Wait a moment, then try again.", "");
      for (const d of systems) {
        if (!d.unsaved()) continue;
        if ((await d.save()) !== "saved") return refuse((n) => `The folder wasn’t changed: “${n}” wasn’t saved.`, d.name);
      }
      if (stopLater) await stopAll(stopLater);
      return true;
    })().finally(() => {
      saving = null;
      hush?.done();
      const change = ui?.form.querySelector("#settings-change-folder");
      if (change?.getClientRects().length) change.focus({ preventScroll: true }); // never a hidden one
    }));
  }
  /** Before the Mac app quits, closes its window or reloads:
   *  the field being typed in is committed as a press elsewhere would commit it, only in the Design panel, the pages list, and
   *  the canvas's name field and the number field on a handle (never on hide: the Mac app's page is hidden whenever its window is behind, and a blur then would
   *  leave the keys on the canvas, where ⌫ deletes a layer). One yield lets that field's own writes go out; then every open
   *  file is saved (saveOpenFiles, which finishes the text being edited first), then each design system with unsaved edits is
   *  asked through its own Save dialog, Don’t Save included ("Yes, both picks"). Resolves true (all saved, or Quit anyway), false
   *  (Cancel or OK: the app neither quits nor says anything, V11), or { title, why } only when this page can't draw its
   *  dialog. Nothing is put back when the quit is cancelled, as after ⌘S. A second ask while one runs gets the same answer. */
  const MODEL_AT_WORK = "A model is working on it. Wait or stop it, then try again."; // saveOpenFiles' reason for a model at work (app.js)
  const SAVING_AFTER = 1000, SAVING_BOUND = 10000; // §2’s numbers; M1 (saveOpenFiles on 26 screens, 4× throttle) is still to confirm them (H4)
  let quitting = null, lastSave = Promise.resolve();
  /** Every open file saved, one save at a time (a save past its bound still runs: the next waits for it). A fault in the page is
   *  said, not thrown. Shared by the quit and the folder change. */
  const saveOnce = () => (lastSave = lastSave.then(() => deps.saveFiles?.()).catch(() => ({ title: null, why: null })));
  /** A save raced against the quit's bounds (§2): `slow()` runs at 1 s, and at 10 s it resolves "late". `more`: other ends (a
   *  Cancel). Resolves what came first. Shared by the quit and the folder change. */
  function bounded(save, slow, more = []) {
    let shown = 0, bound = 0;
    if (slow) shown = setTimeout(slow, SAVING_AFTER);
    const late = new Promise((r) => { bound = setTimeout(() => r("late"), SAVING_BOUND); });
    return Promise.race([save, late, ...more]).finally(() => { clearTimeout(shown); clearTimeout(bound); });
  }
  // An ask that ends without quitting (Cancel, OK, or the app's own sheet) lets the server-stopped dialog's Quit tell the app
  // again: its Quit during a restart takes this path, and was left doing nothing until the server was up (F6, F7; the sre's note).
  const saveBeforeQuit = (kind) => (quitting ||= quitNow(kind === "reload").then((v) => { if (v !== true && stopped) stopped.quitting = false; return v; }).finally(() => { quitting = null; }));
  /** The quit or reload asked (quitAsk), then, only when it goes on, the pictures “Quit anyway” agreed to stop are stopped: a
   *  Cancel later (a save refused, a system's Save dialog) leaves them running, as nothing happened (ux §12.1). Meanwhile the
   *  question stays up, “Quit anyway” busy and Cancel off (§12.4, F5): drawn again if a later step took its place, until the stop
   *  ends or 1 s has passed; past that the card reads as unfinished at the next open. */
  async function quitNow(reload) {
    const asked = { pics: null, held: null, box: null };
    const v = await quitAsk(reload, asked);
    if (asked.held) {
      try {
        if (v === true) { try { asked.held.again(); } catch { /* not drawn: the stop goes on */ } await stopAll(asked.pics); }
      } finally { await asked.held.end(); asked.box?.close(true); }
    }
    return v;
  }
  async function quitAsk(reload, asked) {
    const f = document.activeElement;
    if (f?.matches?.("input, textarea") && (f.closest("#right, #edit-pane") || f.matches(".rename-field, .room-field"))) f.blur();
    if (f?.matches?.(".room-field") && f.isConnected) f.dispatchEvent(new Event("blur")); // a page that isn't in front (a quit from the Dock) may tell it nothing, and it stays open over another window (room-field.js)
    await new Promise((r) => setTimeout(r, 0));
    const verb = reload ? "reload" : "quit", box = quitBox();
    // With a picture being made too, the one question names it (ux §12.1).
    const model = (name, pics = []) => box.show(`A model is working on “${name}”`, [`Stop it in the chat, then ${verb} again. ${reload ? "Reloading" : "Quitting"} now would leave its change half done${pics.length ? "" : "."}`,
      ...(pics.length ? [", and the picture being made", ...(pics[0].title ? [" for “", named(pics[0].title), "”"] : []), " would stop."] : [])], [["OK", false, "", true]]);
    let failed = null;
    try {
      const pics = (await deps.pictures?.()) || [];
      const working = (deps.drafts?.() || []).find((d) => d.busy());
      if (working) { failed = { title: working.name, why: MODEL_AT_WORK }; return await model(working.name, pics); }
      if (pics.length) { // asked before anything is saved (ux §12.1)
        const at = deps.modelAt?.();
        if (at) { failed = { title: at, why: MODEL_AT_WORK }; return await model(at, pics); }
        // Not drawn: the app's own sheet names the picture (the catch below), never a quit that loses it unsaid (F6).
        failed = { title: "", why: `The picture being made${pictureFor(pics[0].title, false)}${pics.length > 1 ? ` and ${pics.length - 1} more` : ""} would stop` };
        const held = await askPictures(box, reload ? "reload" : "quit", pics);
        if (!held) return false;
        failed = null; Object.assign(asked, { pics, held, box }); // the question stays up, busy, until the stop (quitNow)
      }
      for (let again = false; ; again = true) {
        let toUser; const user = new Promise((r) => { toUser = r; });
        const saving = () => { try { box.show("Saving your changes", [spinner(), h("span", {}, `Claudesign ${verb}s when they’re saved.`)], [["Cancel", false, "", true]], true).then(toUser); } catch { /* not drawn: the save goes on */ } };
        if (again) saving();
        failed = await bounded(saveOnce(), again ? null : saving, [user.then(() => "cancel")]);
        if (failed === "cancel") return false; // the save goes on as any save does
        if (!failed) { if (!asked.held || (deps.drafts?.() || []).some((d) => d.unsaved())) await box.close(); break; } // a system's Save dialog never sits over it
        if (failed !== "late" && failed.why === MODEL_AT_WORK) return await model(failed.title);
        const buttons = [[reload ? "Reload anyway" : "Quit anyway", true, "danger quiet"], [], ["Cancel", false], ["Try again", "again", "primary", true]];
        // Only a chat isn't saved, the screens are (canvas-chat-save-words.md, ux, 2026-12-22): its own title and words.
        const chatLate = failed === "late" && !!deps.savingChat?.(), chat = failed !== "late" && failed.chat ? failed.chat : null;
        if (chatLate || chat) {
          const one = chat?.n === 1, why = chat && failed.why ? ` ${sentence(failed.why)}` : "";
          const hint = chatLate ? `Saving the chat is taking too long. If you ${verb} now, its latest messages are lost.`
            : `${one ? `The chat in “${failed.title}” couldn’t be saved.` : `The chats in ${chat.n} files couldn’t be saved.`}${why} If you ${verb} now, ${one ? "its" : "their"} latest messages are lost.${chat.systems ? "" : " Your screens are saved."}`;
          if (chatLate) failed = { title: "", why: "Saving the chat is taking too long.", chat: { sheet: "Saving the chat is taking too long." } };
          const choice = await box.show("Your latest messages aren’t saved", [hint], buttons);
          if (choice !== "again") return choice;
          continue;
        }
        const title = failed === "late" ? "" : failed.title; // which file is slow isn't known here: the hint says “your changes”
        const hint = failed === "late" ? "Saving your changes is taking too long." : title ? `“${title}” couldn’t be saved. ${sentence(failed.why || "Something went wrong.")}` : "Your open files couldn’t be saved. Something went wrong.";
        if (failed === "late") failed = { title, why: "Saving it is taking too long." };
        const lost = failed.chatToo ? "the changes and the latest chat messages are lost" : "the changes are lost"; // the chat failed too (ux)
        const choice = await box.show("Your latest changes aren’t saved", [`${hint} If you ${verb} now, ${lost}.`], buttons);
        if (choice !== "again") return choice;
      }
      for (const d of deps.drafts?.() || []) if (d.unsaved() && !(await (d.confirmClose ? d.confirmClose() : d.save().then((out) => out === "saved")))) return false;
      return true;
    } catch { return failed?.chat ? { title: "", why: failed.chat.sheet } : failed && failed !== "late" && failed !== "cancel" ? { title: failed.title || "", why: failed.why || "" } : { title: "", why: "" }; } // no dialog could be drawn: the app's own sheet says it
    finally { if (!asked.held) box.close(true); } // held: quitNow closes it after the stop
  }
  /** “ for “{file}”” in a sentence about a picture, cut at 28 or whole; nothing when the file isn't known (W3). */
  const pictureFor = (title, cut) => (title ? ` for “${cut28(title, cut)}”` : "");
  /** A name in a dialog: cut at 28 with “…”, the whole in its tooltip (V2; ux §12.1). */
  const named = (v) => h("span", { title: [...v].length > 28 ? v : null }, cut28(v, true));
  const PICTURE_WAYS = { quit: ["Quit anyway", "If you quit now"], reload: ["Reload anyway", "If you reload now"], folder: ["Change anyway", "If you change the folder now"] };
  /** Pictures being made, asked about before a quit, a reload or a folder change saves anything (ux §12.1; image-making-ux-2026-12-22.md):
   *  “… anyway” is red (F13), Cancel the default and focused, Esc is Cancel. False for Cancel; else a handle to go on (“… anyway”,
   *  or every picture done while asked, which closes the box); one that fails leaves the box as it is. Another window's run is
   *  followed only while the question is open (watch). Nothing is stopped here: the caller stops the pictures (stopAll) only when
   *  the quit or the change is sure, so a Cancel after it leaves them running. After “… anyway” the pressed button is busy (F5: a
   *  spinner after 180 ms, at least 300 ms, same label and width, a second press refused, the focus kept) and Cancel is off, until
   *  the handle's end(); again() draws the question once more, busy, if a later step took its place (§12.4). */
  async function askPictures(box, way, pics) {
    const [anyway, lead] = PICTURE_WAYS[way], one = pics.length === 1, title = pics[0].title;
    const draw = () => box.show(one ? (title ? ["A picture is being made for “", named(title), "”"] : "A picture is being made") : `${pics.length} pictures are being made`,
      [`${lead}, ${one ? "it stops" : "they stop"} and nothing is kept.`], [[anyway, true, "danger quiet"], [], ["Cancel", false, "", true]]);
    const asked = draw();
    let open = true, choice;
    const done = Promise.all(pics.map((p) => (p.watch ? p.watch(() => open) : p.done))).then((ends) => (ends.every((e) => e === "done") ? "done" : new Promise(() => {})));
    try { choice = await Promise.race([asked, done]); } finally { open = false; }
    if (choice === "done") { await box.close(true); return { again() {}, async end() {} }; }
    if (choice !== true) return false;
    let release, held = Promise.resolve(), pressed = null; // pressed: this question's “… anyway”, while it is drawn
    const until = new Promise((r) => { release = r; });
    const busy = () => { pressed = box.button?.(true); box.button?.(false)?.setAttribute("aria-disabled", "true"); if (pressed) held = whileBusy(pressed, () => until); };
    busy();
    return {
      again() { if (pressed?.isConnected) return; draw(); busy(); pressed?.focus?.({ focusVisible: true }); }, // a busy button keeps the focus (F5), not Cancel
      async end() { release(); await held; },
    };
  }
  /** Each picture stopped as its own Stop does, waited for at most 1 s so the server can settle its card “stopped”; past that, or
   *  for one this page can't stop (another window's), the card reads as unfinished later (§12.2). */
  const stopAll = (pics) => Promise.race([Promise.all(pics.map((p) => Promise.resolve().then(() => p.stop?.()).catch(() => {}))), new Promise((r) => setTimeout(r, 1000))]);
  /** The quit's dialog (§3): one at a time, each state drawn in place and anchored at its top (L1). show() resolves with the
   *  value of the button pressed; Esc is Cancel (OK). A Saving state, once shown, stays at least --busy-min (F5). */
  function quitBox() {
    const dialog = h("dialog", { id: "quit-save", "aria-labelledby": "quit-save-title" }), form = h("form", { method: "dialog", onsubmit: (e) => e.preventDefault() });
    let pick = () => {}, shownAt = 0, busy = false, byValue = new Map(); // byValue: the buttons drawn now, by the value they pick
    dialog.append(form);
    dialog.addEventListener("cancel", (e) => { e.preventDefault(); pick(false); });
    return {
      show(heading, hint, buttons, saving = false) {
        if (dialog.open) dialog.style.margin = `${dialog.getBoundingClientRect().top}px auto auto`;
        form.replaceChildren(h("h2", { id: "quit-save-title" }, ...[heading].flat()), h("p", { class: "hint" }, ...hint), // a heading: words, or words and a name (named)
          h("div", { class: "buttons" }, ...buttons.map(([label, value, cls = "", first]) => !label ? h("span", { class: "spacer" })
            : h("button", { type: "button", class: cls, "data-first": first ? "" : null, onclick: () => pick(value) }, label))));
        byValue = new Map([...form.querySelectorAll("button")].map((b, i) => [buttons.filter(([label]) => label)[i][1], b]));
        if (!dialog.open) { document.body.append(dialog); dialog.showModal(); }
        if (saving && !busy) shownAt = performance.now();
        busy = saving;
        form.querySelector("[data-first]")?.focus({ focusVisible: true }); // ⌘Q and ⌘W are keys: the ring shows (F2)
        return new Promise((r) => { pick = r; });
      },
      /** The button drawn now that picks this value (askPictures' busy “… anyway”). */
      button: (value) => byValue.get(value) || null,
      async close(now = false) {
        if (!dialog.open) return;
        if (!now && busy) await new Promise((r) => setTimeout(r, shownAt + SHOWN_AT_LEAST - performance.now()));
        dialog.close(); dialog.remove();
      },
    };
  }
  /** Say why the folder wasn't changed (F6). `make(name)` writes the sentence around a file's or system's name. With Settings
   *  open: General, the folder row arrived at (§1.4), then the sentence in its status line; else a toast. */
  function refuse(make, name, whole) { // `whole`: the tooltip and the toast, when the line cuts another name too (a picture's, V2)
    if (!ui) { deps.notify(whole || make(name)); return false; }
    if (tab !== "general") switchTo("general", false);
    arrive("folder", dialog.dataset.ring === "key");
    say("folder", { make, name, whole });
    return false;
  }
  /** A status line's words in its two lines (V2, F6): a name in the sentence gives way, never the reason. The name is cut at
   *  its end with "…" until the whole fits, measured; the whole sentence is the tooltip. `said`: a string, or { make, name }. */
  function fitSaid(el, said) {
    if (!said || typeof said === "string") { el.textContent = el.title = said || ""; return; }
    const { make, name } = said, whole = make(name);
    el.title = said.whole || whole;
    el.textContent = whole;
    const fits = () => el.scrollHeight <= el.clientHeight + 1;
    if (!name || !el.getClientRects().length || fits()) return; // hidden: fitted when its tab shows (switchTo)
    let lo = 0, hi = name.length - 1; // the longest cut that fits: name.slice(0, k) + "…"
    while (lo < hi) { const k = Math.ceil((lo + hi) / 2); el.textContent = make(name.slice(0, k).trimEnd() + "…"); if (fits()) lo = k; else hi = k - 1; }
    el.textContent = make(name.slice(0, lo).trimEnd() + "…");
  }

  // ── The Mac app (§2.6): Baker ▸ Settings… (⌘,), and the files folder's change ──
  let restarting = false;
  addEventListener("baker-shell", (e) => {
    const d = e.detail || {};
    if (d.do === "settings") return open({ byKey: true });
    if ((d.do === "quit" || d.do === "reload") && d.state === "saving") return d.waitUntil?.(saveBeforeQuit(d.do)); // shell-quit-save
    if (d.do !== "folder") return;
    // Before the app changes the folder (Baker ▸ Files Folder…, or Change…): what is not saved is saved first.
    if (d.state === "saving") return d.waitUntil?.(saveFirst());
    if (d.state === "restarting" && ui && !restarting) {
      restarting = true; // the page reloads on the new folder: the button stays busy until then
      const button = ui.form.querySelector("#settings-change-folder");
      say("folder", `Opening Claudesign on “${d.name}”…`);
      if (button) whileBusy(button, () => new Promise(() => {}));
    }
    // The new folder is used from Baker's next start: the
    // server is borrowed, so the app can't start Baker again on it. Said in Settings ▸ General's folder row, where the folder is
    // changed; with Settings closed (Baker ▸ Files Folder…) it opens there, as the folder-changed return does. No toast and no
    // dialog: nothing failed (F6). The keyboard stays where it is. The app is told it was shown by ack(), inside this dispatch;
    // a line that couldn't be shown (another dialog open, no name) acks nothing, and the app says it in its own alert (F4).
    if (d.state === "next-time") {
      if (typeof d.name !== "string" || !d.name) return;
      const line = { make: SAY.nextTime, name: d.name }; // a long name gives way with “…” in the row's two lines (fitSaid)
      if (ui && dialog.open) { if (tab !== "general") switchTo("general", false); say("folder", line); }
      else if (!document.querySelector("dialog[open]")) open({ tab: "general", byKey: true, said: { folder: line } });
      if (ui && dialog.open && ui.said.folder === line && typeof d.ack === "function") d.ack();
      return;
    }
    // cancel, same: nothing changes and nothing is said (V11)
  });

  // ── The server stopped under this page (the Mac app; the ux spec of 2026-12-17, from the review of the sheet's words) ──
  /** Baker.swift asks { do: "server", state: "stopped", log, keep, waitUntil } when its server stops after a good start. The page
   *  answers with Baker's own dialog (F4): "try-again", "quit" or, only when `log`, "show-log". After Show Log the app shows the
   *  log and asks again; the dialog still open is armed again in place, so nothing moves (L1). A page that can't draw it hands
   *  nothing to waitUntil, and the app shows macOS's sheet (F4's exception). The words are the sheet's, with the one sentence
   *  only the page can write: what is not saved (W3: none, nothing said).
   *  `keep`: the app starts the server again under this page, with no
   *  reload. Try Again is then busy until { do: "server", state: "started" }; meanwhile Quit stays and tells the app ("quit" to
   *  its handler), and Show Log waits. On started the page takes the new server's token (app.js, restarted), the dialog closes
   *  and the keyboard goes back where it was.
   *  A start that fails under the kept page: the app asks
   *  { do: "server", state: "start-failed", reason, title, body, answers, log, keep, waitUntil } with its start alert's words and
   *  buttons, and the same dialog is armed again in place with them (one is drawn if none is open). The page adds only the
   *  unsaved sentence; Quit and Choose Folder… are plain, not red (the owner's decision 1).
   *  A start that fails after a folder change is the same
   *  ask with `keep: false`, over Settings: every answer loads Baker again or quits, so its unsaved sentence is “will be lost”. */
  const STOPPED_ACTS = ["try-again", "quit", "show-log"]; // the sheet's order: the first is the default, drawn at the right
  // Its words, in one place. The labels
  // are the sheet's (F11).
  const STOPPED_SAYS = {
    title: "Claudesign stopped working",
    lead: "Claudesign can’t open or save files until it starts again.",
    one: (name) => `Changes to “${name}” that aren’t saved will be lost.`,
    many: "Changes you haven’t saved will be lost.",
    keptOne: (name) => `Changes to “${name}” that aren’t saved are kept if you try again, and lost if you quit.`,
    keptMany: "Changes you haven’t saved are kept if you try again, and lost if you quit.",
    // A start alert with Choose Folder… beside Try Again (shell-start-alerts-spec.md §2; Baker.swift's keptSentence).
    keptFolderOne: (name) => `Changes to “${name}” that aren’t saved are kept if you try again, and lost if you choose another folder or quit.`,
    keptFolderMany: "Changes you haven’t saved are kept if you try again, and lost if you choose another folder or quit.",
    log: "If it keeps stopping, send its log to the person who gave you Claudesign.",
    showLog: "Show Log", quit: "Quit", tryAgain: "Try Again", chooseFolder: "Choose Folder…",
    logWait: "Wait while Claudesign starts again.", // Show Log's and Choose Folder…'s tooltip while the server starts again (F7)
  };
  const STOPPED_LABELS = { "try-again": STOPPED_SAYS.tryAgain, "choose-folder": STOPPED_SAYS.chooseFolder, "show-log": STOPPED_SAYS.showLog, quit: STOPPED_SAYS.quit };
  /** The buttons an ask draws, in the sheet's order: each known once, Show Log only with a log (as the sheet). */
  const askActs = (answers, log) => [...new Set(Array.isArray(answers) ? answers : [])].filter((a) => Object.hasOwn(STOPPED_LABELS, a) && (a !== "show-log" || log));
  const PIN_TOP = 48; // the stopped dialog's top, at most this near the window's top once its foot is fixed (§2.3)
  let stopped = null; // { dialog, from, answered, restarting, quitting, answers, unbusy, busyEnd, keep, acts, primary, arm(ask) } while the dialog is up
  /** What holds edits not saved: the open files by app.js's rule, then the design systems. */
  const unsavedNames = () => [...(deps.unsavedFiles?.() || []), ...(deps.drafts?.() || []).filter((d) => d.unsaved()).map((d) => d.name)];
  function stoppedWords(log, keep) {
    const names = unsavedNames();
    const W = STOPPED_SAYS;
    return [W.lead, names.length === 1 ? (keep ? W.keptOne : W.one)(names[0]) : names.length > 1 ? (keep ? W.keptMany : W.many) : "", log ? W.log : ""].filter(Boolean).join(" ");
  }
  /** A start alert's unsaved sentence under the kept page, by what its buttons do (shell-start-alerts-spec.md §2; W3: none at 0).
   *  Not kept (`keep` false: A-R, a start that failed after a folder change, §2.1), Try Again loads Baker again, so the “kept if
   *  you try again” sentences would be false: the “will be lost” ones, whatever the buttons. */
  function startUnsaved(acts, keep) {
    const names = unsavedNames(), W = STOPPED_SAYS, again = keep && acts.includes("try-again"), folder = acts.includes("choose-folder");
    if (!names.length) return "";
    const one = names.length === 1 ? names[0] : null;
    return again && folder ? (one ? W.keptFolderOne(one) : W.keptFolderMany) : again ? (one ? W.keptOne(one) : W.keptMany) : one ? W.one(one) : W.many;
  }
  const serverStopped = (log, keep) => serverAsk({ title: STOPPED_SAYS.title, body: stoppedWords(log, keep), acts: askActs(STOPPED_ACTS, log), keep });
  /** The dialog, drawn once and armed again in place for each ask (L1): { title, body, acts (the sheet's order), keep }. */
  function serverAsk(ask) {
    if (stopped?.dialog.open) { const p = new Promise((r) => stopped.answers.push(r)); stopped.arm(ask); return p; }
    const dialog = h("dialog", { id: "server-stopped", role: "alertdialog", "aria-labelledby": "server-stopped-title", "aria-describedby": "server-stopped-body", closedby: "none" }); // no light dismiss: a press outside does nothing
    const title = h("h2", { id: "server-stopped-title" }), body = h("p", { class: "hint", id: "server-stopped-body" }), row = h("div", { class: "buttons" });
    // The keyboard's place at open, given back when the server is up again under this page (WebKit gives it back to nothing).
    const s = stopped = { dialog, from: document.activeElement, answered: false, restarting: false, quitting: false, answers: [], unbusy: null, busyEnd: null, keep: false, acts: [], primary: null };
    const answer = (v) => { if (s.answered) return; s.answered = true; for (const r of s.answers.splice(0)) r(v); };
    const byAct = (act) => row.querySelector(`[data-act="${act}"]`);
    const tryAgain = (button) => {
      if (s.answered || !button) return; // one answer only: every button refuses a press after the first
      s.busyEnd = whileBusy(button, () => new Promise((r) => { s.unbusy = r; })); // F5; until the page goes, the server is up again, or the app asks again (kept)
      if (s.keep) { s.restarting = true; for (const b of row.querySelectorAll('[data-act="show-log"], [data-act="choose-folder"]')) { b.disabled = true; b.title = STOPPED_SAYS.logWait; } }
      answer("try-again");
    };
    // Quit while the server starts again under this page: the ask is answered, so the app is told on its handler (§2).
    const quit = () => {
      if (!s.restarting) return answer("quit");
      if (s.quitting) return;
      s.quitting = true;
      try { window.webkit?.messageHandlers?.baker?.postMessage("quit"); } catch { /* not the Mac app: nothing to tell */ }
    };
    // Show Log and Choose Folder… answer, and every button refuses a press until the app asks again (after the log or the panel).
    const press = (act, button) => (act === "try-again" ? tryAgain(button) : act === "quit" ? quit() : answer(act));
    const button = (act, cls) => h("button", { type: "button", class: cls, "data-act": act, onclick: (e) => press(act, e.currentTarget) }, STOPPED_LABELS[act]);
    let arming = 0;
    s.arm = async (next) => { // a fresh ask: its words, its buttons, every press taken again
      const n = ++arming;
      s.unbusy?.(); s.unbusy = null;
      // A spinner once shown is held its 300 ms before the new words show (F5); presses stay refused meanwhile.
      if (s.busyEnd) { const end = s.busyEnd; s.busyEnd = null; await end; if (n !== arming || !dialog.isConnected) return; }
      s.restarting = false; s.quitting = false; s.keep = next.keep === true; s.acts = next.acts;
      s.primary = next.acts.find((a) => a !== "show-log") || null; // the sheet's first button, drawn at the right
      title.textContent = next.title; body.textContent = next.body;
      row.replaceChildren(...[next.acts.includes("show-log") && button("show-log", "quiet"), h("span", { class: "spacer" }),
        ...next.acts.filter((a) => a !== "show-log").reverse().map((a) => button(a, a === s.primary ? "primary" : ""))].filter(Boolean));
      dialog.dataset.ring = "off"; // a new ask from the app, not a key: no ring until a key (F2)
      s.answered = false;
      if (dialog.open) byAct(s.primary)?.focus();
    };
    s.arm(ask);
    // The title and the words are read again when the dialog is armed again in place (a start alert after Try Again).
    dialog.append(h("form", { method: "dialog", onsubmit: (e) => e.preventDefault() }, h("div", { class: "alert-words", "aria-live": "assertive", "aria-atomic": "true" }, title, body), row));
    // Keys: Return is the default button and Esc is Quit, as the sheet's; Tab moves among the buttons that can be pressed. The
    // ring only after a key (F2).
    dialog.addEventListener("pointerdown", () => { dialog.dataset.ring = "off"; });
    dialog.addEventListener("keydown", (e) => {
      dialog.dataset.ring = "key";
      if (e.key === "Escape") { e.preventDefault(); quit(); }
      else if (e.key === "Enter") { e.preventDefault(); if (!e.repeat && s.primary) press(s.primary, byAct(s.primary)); }
      else if (e.key === "Tab") {
        e.preventDefault();
        const all = [...row.querySelectorAll("button:not(:disabled)")], i = all.indexOf(document.activeElement);
        all[(i < 0 ? 0 : i + (e.shiftKey ? all.length - 1 : 1)) % all.length].focus();
      }
    });
    // A press outside does nothing (spec): both engines sent it as a close request (cancel), which answered Quit (the slot on
    // 7c56f70). Esc is Quit through its keydown above, so cancel only keeps the dialog, and a press on the backdrop keeps the
    // keyboard where it was.
    dialog.addEventListener("cancel", (e) => e.preventDefault());
    dialog.addEventListener("mousedown", (e) => { if (e.target === dialog) e.preventDefault(); });
    // The foot stays where it is when the dialog is armed again (shell-start-alerts-spec.md §2.3, decided 2026-12-20; L1): the
    // pointer is on the buttons when new words arrive. Opened, it is centred as before; then its bottom edge is fixed there, in
    // its own px at the UI zoom, and it grows or shrinks upward, its top never above 48 px from the window's top (the 48 of
    // styles.css's max-height: calc(100vh − 96px)); a longer body scrolls inside. A re-arm measures nothing and moves nothing.
    // A resize of the window centres it again and fixes it there again: that move is the window's, not a re-arm's.
    const pin = () => {
      const st = dialog.style;
      for (const k of ["top", "bottom", "marginTop", "marginBottom", "maxHeight"]) st[k] = "";
      const r = viewRect(dialog), z = zoomOf(dialog) || 1;
      if (!r.height) return; // not laid out: left centred
      const cs = getComputedStyle(dialog);
      const edges = cs.boxSizing === "border-box" ? 0 : ["borderTopWidth", "borderBottomWidth", "paddingTop", "paddingBottom"].reduce((n, k) => n + (parseFloat(cs[k]) || 0), 0);
      Object.assign(st, { top: "auto", bottom: `${(innerHeight - r.bottom) / z}px`, marginTop: "0px", marginBottom: "0px", maxHeight: `${Math.max(0, (r.bottom - PIN_TOP) / z - edges)}px` });
    };
    const resized = () => { if (dialog.open) pin(); };
    dialog.addEventListener("close", () => { answer("quit"); removeEventListener("resize", resized); s.unbusy?.(); if (stopped === s) stopped = null; dialog.remove(); });
    const p = new Promise((r) => s.answers.push(r));
    document.body.append(dialog);
    dialog.showModal(); // throws when it can't be drawn: then nothing is handed to waitUntil
    pin();
    addEventListener("resize", resized);
    byAct(s.primary)?.focus();
    return p;
  }
  /** The server is up again under this page (§3): the new server's token and what died with the old one first (app.js), then the
   *  dialog closes with the app's own leave, and the keyboard goes back where it was, else to the canvas (nothing focused). */
  function serverStarted() {
    deps.restarted?.();
    const s = stopped;
    if (!s) return;
    s.answered = true; // the close answers nothing more
    s.dialog.close();
    const back = s.from;
    if (back?.isConnected && back !== document.body && !back.closest?.("dialog:not([open])")) back.focus({ preventScroll: true });
    else document.activeElement?.blur?.();
  }
  addEventListener("baker-shell", (e) => {
    const d = e.detail || {};
    if (d.do !== "server") return;
    if (d.state === "started") return serverStarted();
    // A kept start alert asks whether anything is unsaved, so it says its sentence only then (W3): the count, at once.
    if (d.state === "unsaved") { if (typeof d.reply === "function") d.reply(unsavedNames().length); return; }
    // A start that failed under the kept page: the app's words and buttons, the page's unsaved sentence after them. Words or
    // buttons missing hand nothing to waitUntil, and the app shows its own alert (F4's exception).
    if (d.state === "start-failed") {
      const acts = askActs(d.answers, d.log === true);
      if (typeof d.waitUntil !== "function" || typeof d.title !== "string" || !d.title || typeof d.body !== "string" || !d.body || !acts.length) return;
      let asked;
      try { asked = serverAsk({ title: d.title, body: [d.body, startUnsaved(acts, d.keep === true)].filter(Boolean).join(" "), acts, keep: d.keep === true }); } catch { stopped?.dialog.remove(); stopped = null; return; }
      return d.waitUntil(asked.then((v) => (acts.includes(v) ? v : "quit")));
    }
    if (d.state !== "stopped" || typeof d.waitUntil !== "function") return;
    let answered;
    try { answered = serverStopped(d.log === true, d.keep === true); } catch { stopped?.dialog.remove(); stopped = null; return; } // the sheet instead
    d.waitUntil(answered.then((v) => (STOPPED_ACTS.includes(v) ? v : "quit")));
  });
  // Back from a change of folder (the app reloads with ?settings=folder-changed): Settings ▸ General, with the new folder.
  if (new URLSearchParams(location.search).get("settings") === "folder-changed") {
    const q = new URLSearchParams(location.search); q.delete("settings");
    history.replaceState(history.state, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash);
    // Opened once the splash has gone: a modal dialog would be drawn above it.
    const when = (fn, n = 0) => (document.getElementById("splash") && !document.getElementById("splash").classList.contains("gone") && n < 200 ? setTimeout(() => when(fn, n + 1), 50) : fn());
    when(async () => {
      const place = (await deps.loadPlace?.()) || deps.place();
      const name = (place?.files || "").split("/").filter(Boolean).pop();
      open({ tab: "general", byKey: true, said: name ? { folder: `Claudesign now keeps your files in “${name}”.` } : {} });
    });
  }

  // ── Models (§3, settings-models.js): the dialog's parts it builds on ──
  const models = initModels({ h, dialog, deps, ui: () => ui, row, lines, busy, call, say, arrive, open, ring: () => !deps.byPointer(), codexPage: CODEX_PAGE, codexOpened: SAY.codexOpened });

  return { open, claudeFoot, onFoot: (fn) => { footFns.add(fn); return () => footFns.delete(fn); }, mountClaudeRow, agentRows, checklistChanged: () => paintChecklist() };
}

// Settings (Shell S3, step 3.1; shell-s3-spec.md §1, §2): one dialog with three tabs, General, Accounts and Models, opened
// from the dashboard's foot, from the Mac app's Baker ▸ Settings… (⌘,), and from a reload after the files folder changed.
// Only on one's own computer. It paints at once from what is already known (the model state, the folder) and waits on
// nothing before it shows (M2). Every action in it is done when it is pressed: there is no Save, Cancel or Done.
// - General: the files folder, Show in Finder (the server opens it), Change… (the Mac app's panel; the app restarts Baker). The
//   change saves every unsaved edit first (step 3.4): the open files, then each design system through its own Save dialog.
// - Accounts: Claude Code and ChatGPT, each from model-state.js's programs entry, in Model's words (wordsFor). Settings writes
//   no check of its own. Claude's setup ends at signed in: no model is called (owner, 2026-12-08, "Keep as a press"). Its row
//   is mountClaudeRow's, the one Claudesign's first run mounts too (owner, 2026-12-15, "Yes, that split").
// - Models (step 3.2, settings-models.js): the list of models, each with its one button and its ⋯ menu, and Add a model. It
//   replaces the dashboard's Models page.
// The tab and each tab's scroll are kept while the page lives (L5; a departure from Figma, which opens on its first tab: K2).

import { icon } from "./icons.js";
import { whileBusy } from "./busy.js";
import { modelState, onModelState, checkNow, follow } from "./model-state.js";
import { wordsFor, sayFor } from "./model-words.mjs";
import { initModels, sentence, chatgptSite } from "./settings-models.js";

// ── Words agreed with Model (model-review-s3-strings.md, 2026-12-08), where they differ from the spec's §6. Everything else is
// wordsFor / sayFor / MODEL_WORDS's tag as they are, or Shell's own (inline). "Codex" only where the designer installs it, acts
// in it or picks it as a kind (owner, 2026-12-08, conflict A, "Widen the rule").
export const SAY = {
  accountsHint: "Claudesign works through your own accounts, signed in on this computer. It never sees your passwords.", // §6.6
  claudeReady: "Claudesign can sync your files with Claude artifacts.", // §6.7
  chatgptReady: "Claudesign can publish your files as ChatGPT Sites.", // §6.7
  codexThrough: "Claudesign reaches it through Codex, OpenAI’s app.", // §6.5: after codex-not-installed's own line, in Settings only
  codexOpened: "Your browser opened OpenAI’s page for Codex. Install Codex, then come back; this updates by itself.", // §6.8
  installFailed: "The install didn’t finish. Install in Terminal again; if it stops the same way, this network may be blocking the download.", // §6.9, no {why} (W1)
  installing: "Terminal opened and is installing Claude Code. This updates by itself when it’s done.", // §6.8
  signingIn: "Terminal opened. Sign in there with your Claude account; this updates by itself.", // §6.8
  switching: "Terminal opened. Sign in there with the other Claude account; this updates by itself.", // §6.8
  updating: "Terminal opened and is updating Claude Code. This changes by itself when it’s done.", // §6.8
  chatgptSigningIn: "Terminal opened. Sign in there with your ChatGPT account; this updates by itself.", // §6.8 (the server's own message comes first)
  noAnswer: "Claudesign didn’t answer. Quit Claudesign and open it again.", // §6.14
  folderFixed: "Claudesign uses this folder until it’s started again. To use another folder, quit Claudesign and start it on that folder.", // brief §1, a browser
};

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
 *  drafts() → app.js's systemDrafts(), saveFiles() → app.js's saveOpenFiles() }.
 *  Gives { open(target), claudeFoot(), onFoot(fn), mountClaudeRow(container) → { stop() } }. */
export function initSettings(deps) {
  const { h, dialog } = deps;
  const isMac = () => document.documentElement.dataset.shell === "mac" && !!window.webkit?.messageHandlers?.baker;
  let tab = "general"; // the tab last used on this page (L5, K2)
  const scrolls = {}; // each tab's scroll, kept while the page lives
  let account = null; // /api/claude: who Claude Code is signed in as ({ email, plan, install }), read when it matters, never polled
  const footFns = new Set();
  let ui = null; // the open dialog's parts, or null

  async function call(url, body) {
    try { const res = await deps.post(url, body); return res.ok ? { data: await res.json().catch(() => ({})) } : { why: await deps.refusal(res) }; }
    catch { return { why: SAY.noAnswer }; }
  }
  /** whileBusy on a row's button, and the focus kept on it (§1.3): a disabled button loses the focus, which goes nowhere. */
  async function busy(button, work) {
    const had = document.activeElement === button;
    try { return await whileBusy(button, work); }
    finally { if (had && button.isConnected && (!document.activeElement || document.activeElement === document.body)) button.focus(); }
  }
  const readAccount = async () => { account = await deps.getJson("/api/claude").catch(() => account); tell(); return account; };
  const tell = () => { for (const fn of footFns) fn(claudeFoot()); paintClaudes(); if (ui) paintAccounts(); };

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
    if (id === "general") paintFolder(); // its status line is fitted to its two lines, laid out only now
    if (id === "models") models.shown(); // Try it's costs are read when Models shows (§3.3)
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
    panel.replaceChildren(group("Files folder", "Where Claudesign keeps your files.", card(r)));
    paintFolder();
    if (!deps.place()?.files) deps.loadPlace?.().then(paintFolder);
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
    const claude = mountRow({ said: ui.said, stops: ui.stops }), site = chatgptSite();
    ui.rows.claude = claude.r;
    ui.chatgptSlot = site === null ? h("div", { hidden: true }) : null;
    panel.replaceChildren(group("Accounts", SAY.accountsHint, claude.card, site ? chatgptCard() : ui.chatgptSlot));
    paintAccounts();
  }
  const chatgptCard = () => { const r = row("chatgpt", "chat"); r.name.textContent = "ChatGPT"; return card(r); };
  /** The first state answer while Accounts holds the ChatGPT slot: the row is drawn there, or the slot goes (it took no room). */
  function decideChatgpt() {
    const slot = ui?.chatgptSlot, site = chatgptSite();
    if (!slot || site === null) return;
    ui.chatgptSlot = null;
    if (site) { slot.replaceWith(chatgptCard()); paintAccounts(); } else slot.remove();
  }
  function paintAccounts() {
    if (!ui?.rows.chatgpt) return;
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
    tellRow((typeof r.data?.message === "string" && r.data.message) || note);
    if (done) watch(id, done, m);
    return true;
  };
  const checkAgain = (e) => busy(e.currentTarget, () => checkNow({ network: true }));
  /** Follow the state (model-state.js: every 3 s, at most 5 min) until done(now) holds or Settings closes. Claude Code's steps
   *  also read who it is again each time, so an install that stopped in Terminal is said (its outcome is not in the state). */
  function watch(id, done, m = null) {
    const stopFollow = follow(), until = Date.now() + 5 * 60000;
    let timer = null, off = null;
    const stop = () => { clearInterval(timer); off?.(); stopFollow(); };
    const check = () => { if ((m ? !m.live : !ui) || Date.now() > until || done(accountOf(id))) stop(); };
    off = onModelState(check);
    if (id === "claude") timer = setInterval(() => readAccount().then(check), 3000);
    (m ? m.stops : ui?.stops)?.push(stop);
  }
  /** The row's key: the state, and whether the install failed. A result is kept until the key moves (§1.5). */
  function keyed(r, id, key, said = ui.said) { if (r.key !== null && r.key !== key && r.key !== key + ":failed") delete said[id]; r.key = key; } // a new install clears an old failure: its line stays

  // ── The Claude Code row, mountable anywhere (§4 of shell-settings-fixes-brief.md; owner, 2026-12-15, "Yes, that split"):
  // Accounts mounts it, and so does Claudesign's first run, through the dashboard, which holds what initSettings gives. The
  // same row in both: its words, states, Terminal steps, busy state and follow; one reading of who Claude Code is (account),
  // shared with the foot. stop() ends what it watches (its steps' follow and their 3 s reading) and it is painted no more.
  const claudeRows = new Set();
  /** host: { said, stops } of the dialog that holds it (Accounts), or none (its own). Gives the mount: { r, card, say, stop }. */
  function mountRow(host = null) {
    const m = { r: makeRow("claude", "chat"), said: host?.said || {}, stops: host?.stops || [], live: true };
    m.r.name.textContent = "Claude Code";
    m.card = card(m.r);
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

  function paintClaude(m) {
    const r = m.r, a = accountOf("claude");
    const failed = a.reason === "claude-not-installed" && account?.install?.state === "failed" ? account.install.why || "" : null;
    keyed(r, "claude", a.key + (failed !== null ? ":failed" : "") + (a.ready ? ":" + (account?.email || "") : ""), m.said); // another account signed in ends Switch account's line
    const said = m.said.claude, name = "Claude Code";
    const signedAs = account?.email ? `Signed in as ${account.email}` : "";
    if (a.key === "checking") { lines(r, a.word, "", said); actions(r, "none", () => []); return; }
    if (a.offline) {
      lines(r, a.word, signedAs, said ?? [wordsFor("offline").line, wordsFor("offline").todo].join(" "));
      actions(r, "check", () => [h("button", { type: "button", id: "claude-check", onclick: checkAgain }, "Check again")]);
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
    }[a.reason] || ["check", "claude-check", "Check again", checkAgain];
    actions(r, go[0], () => [h("button", { type: "button", id: go[1], onclick: go[3] }, go[2])]);
  }

  function paintChatgpt() {
    const r = ui.rows.chatgpt, a = accountOf("chatgpt");
    keyed(r, "chatgpt", a.key);
    const said = ui.said.chatgpt, name = "ChatGPT";
    if (a.key === "checking") { lines(r, a.word, "", said); actions(r, "none", () => []); return; }
    if (a.offline) {
      lines(r, a.word, "", said ?? [wordsFor("offline").line, wordsFor("offline").todo].join(" "));
      actions(r, "check", () => [h("button", { type: "button", id: "chatgpt-check", onclick: checkAgain }, "Check again")]);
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
    actions(r, "check", () => [h("button", { type: "button", id: "chatgpt-check", onclick: checkAgain }, "Check again")]);
  }

  /** Before the files folder changes (step 3.4; owner, 2026-12-08, "Change… saves any unsaved edits first", "Show the dialog"):
   *  every open design system is checked for a model at work before anything is saved; then the open files are saved
   *  (app.js's saveOpenFiles); then each design system with unsaved edits, one after another, through its own Save dialog,
   *  stopping at the first Cancel. Resolves true when all is saved, else false with why said (F6): in the folder row when
   *  Settings is open, else a toast. The promise is held here until it settles: WebKit fails the Mac app's call when nothing
   *  can settle the promise it awaits. When it settles, the focus goes back to Change… (it is never disabled meanwhile). */
  let saving = null;
  function saveFirst() {
    return (saving ||= (async () => {
      const systems = deps.drafts?.() || [];
      const working = systems.find((d) => d.busy());
      if (working) return refuse((n) => `The folder wasn’t changed: “${n}” couldn’t be saved. A model is working on it. Wait or stop it, then try again.`, working.name);
      const failed = await deps.saveFiles?.().catch(() => ({ title: null, why: null })); // a fault in the page: said, not thrown
      if (failed) return failed.title ? refuse((n) => `The folder wasn’t changed: “${n}” couldn’t be saved. ${sentence(failed.why)}`, failed.title)
        : refuse(() => "The folder wasn’t changed: your open files couldn’t be saved. Something went wrong. Wait a moment, then try again.", "");
      for (const d of systems) {
        if (!d.unsaved()) continue;
        if ((await d.save()) !== "saved") return refuse((n) => `The folder wasn’t changed: “${n}” wasn’t saved.`, d.name);
      }
      return true;
    })().finally(() => {
      saving = null;
      const change = ui?.form.querySelector("#settings-change-folder");
      if (change?.getClientRects().length) change.focus({ preventScroll: true }); // never a hidden one
    }));
  }
  /** Say why the folder wasn't changed (F6). `make(name)` writes the sentence around a file's or system's name. With Settings
   *  open: General, the folder row arrived at (§1.4), then the sentence in its status line; else a toast. */
  function refuse(make, name) {
    if (!ui) { deps.notify(make(name)); return false; }
    if (tab !== "general") switchTo("general", false);
    arrive("folder", dialog.dataset.ring === "key");
    say("folder", { make, name });
    return false;
  }
  /** A status line's words in its two lines (V2, F6): a name in the sentence gives way, never the reason. The name is cut at
   *  its end with "…" until the whole fits, measured; the whole sentence is the tooltip. `said`: a string, or { make, name }. */
  function fitSaid(el, said) {
    if (!said || typeof said === "string") { el.textContent = el.title = said || ""; return; }
    const { make, name } = said, whole = make(name);
    el.title = whole;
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
    if (d.do !== "folder") return;
    // Before the app changes the folder (Baker ▸ Files Folder…, or Change…): what is not saved is saved first.
    if (d.state === "saving") return d.waitUntil?.(saveFirst());
    if (d.state === "restarting" && ui && !restarting) {
      restarting = true; // the page reloads on the new folder: the button stays busy until then
      const button = ui.form.querySelector("#settings-change-folder");
      say("folder", `Opening Claudesign on “${d.name}”…`);
      if (button) whileBusy(button, () => new Promise(() => {}));
    }
    // cancel, same: nothing changes and nothing is said (V11)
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

  return { open, claudeFoot, onFoot: (fn) => { footFns.add(fn); return () => footFns.delete(fn); }, mountClaudeRow };
}

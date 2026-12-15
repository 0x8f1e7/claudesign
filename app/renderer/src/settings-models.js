// Settings ▸ Models (Shell S3, step 3.2; shell-s3-spec.md §3, §5, §6). It replaces the dashboard's Models page and its model
// dialog: one card of rows, one row a model, each with one button and a ⋯ menu (Use first · Try it · Check again · Remove).
// Model's MS-3 rules are kept as they were on the page: a model's state is model-state.js's entry in Model's words
// (wordsFor), "Ready" only for `ready`, and a status that turns requests off is a plain state, never a warning colour ((c) 6).
// - Add key in Terminal (K7) is drawn from describe()'s addKey and calls POST /api/model/key: the page holds no command and
//   no variable. Baker opens Terminal, which asks for the key and keeps it in the keychain; the state follows it.
// - Try it (K4, the owner 2026-12-08: "Keep the rule") says its cost from Model's estimate() with ask "try" and tryWords(),
//   read from /api/estimate/rates by this page itself, never from app.js's copy (Canvas's). A press only, never automatic: a
//   named departure from M1, kept because it is the one proof that a key or a model id is accepted.
// - Add a model is a form inside the tab, not a second dialog. Baker's own dropdowns (select.js), no datalist (F4).
// - Nothing here needs the network but Try it, Sign in and Check again (M2): the list, Use first, Add, Remove and Add key work
//   offline, from the last state.
// settings.js gives the dialog's parts (kit); the rows are its rows, keyed "model:<id>" (a model may be called "claude").

import { icon } from "./icons.js";
import { whileBusy } from "./busy.js";
import { onModelState, checkNow, readNow, follow, OFF, NOT_SET_UP, modelState } from "./model-state.js";
import { wordsFor, sayFor } from "./model-words.mjs";
import { readRates, estimate, tryWords } from "./estimate.js";
import { viewRect, zoomOf } from "./view-rect.js";

// ── Words. Model's (model-review-s3-strings.md, 2026-12-08; spec §6), else Shell's own, else today's (the dashboard's
// Models page and model dialog, as they were). Where a todo or a line exists in model-words.mjs it is read from there.
const SAY = {
  hint: "Claudesign uses the first model that’s ready, unless you choose another under the prompt. Use first moves a model to the top.", // §6.10
  noneMore: "You can still open, edit, link, comment on, preview and export your files by hand. A model adds requests and reviews.", // §6.11
  keyOpened: "Terminal opened. Paste the key there; the keychain keeps it, and Claudesign never shows it. This updates by itself.", // §6.8
  keyTitle: "Terminal asks for the key and keeps it in the keychain.", // §6.8, the enabled button's title
  keyElsewhere: wordsFor("key-set-elsewhere").line.replace(/\.$/, ""), // §6.14: the disabled button's title, Model's line without its full stop (Baker's tooltips)
  keyHint: "It needs a key: once it’s added, press Add key in Terminal on its row. A key is never typed into Claudesign.", // §6.12
  hostsHint: "A gateway or a local model can be added only at an address Claudesign was set up to allow.", // §6.12
  anotherId: "Another model id…", // §6.12
  noneAllowed: "None allowed here", // §6.12, the hint at the right of a kind that can't be chosen
  signingIn: "Your browser opened ChatGPT’s sign-in page. Sign in there; this updates by itself.", // §3.5, with §6's semicolon
  signinLink: "Open ChatGPT’s sign-in page", // today's
  // Sign in off where it can't work (no helper, case 8): its line at rest and its title, picked by where the page runs, (a) in
  // the Mac app (an older one), (b) in a browser (ux-designer, 2026-12-14).
  noSignInApp: { line: "Signing in with ChatGPT isn’t available on this computer. Add a model with a key instead.", title: "Signing in with ChatGPT isn’t available on this computer" },
  noSignInBrowser: { line: "Signing in with ChatGPT works only on the computer that runs Claudesign. Sign in there.", title: "Signing in with ChatGPT works only on the computer that runs Claudesign" },
  usage: "Manage usage in ChatGPT", // §6.14
  usedFirst: "Used first now.", first: "It’s used first already", // Shell's
  noAnswer: "Claudesign didn’t answer. Quit Claudesign and open it again.", // §6.14
  fixed: "The list of models is fixed on this server", notAdmin: "Only an administrator can change the models", // today's
  addTitle: "Add a model: Claude Code, the Anthropic API, OpenAI, Gemini, or an address this server allows", // today's
};
const USAGE_PAGE = "https://chatgpt.com/settings/usage"; // today's "Manage usage" link
const ANOTHER = "\u0000another"; // the Model id list's last choice: no model id can be this (models.mjs ID)
const KEY_REASONS = ["key-missing", "key-refused", "key-missing-elsewhere", "key-refused-elsewhere"]; // the last two: Model's MS-6c, a key set by whoever runs Baker
/** The row's button for a reason's action (model-words.mjs): Check again in place; Claude Code's and Codex's steps on their
 *  Accounts row; ChatGPT's sign-in in place. The Models page's own action ("open-models") is this row: Add key in Terminal for a
 *  key, else Try it. */
const BUTTON_OF = { "check-again": "check", "setup-claude": "claude", "sign-in-claude": "claude", "update-claude": "claude",
  "setup-codex": "chatgpt", "sign-in-codex": "chatgpt", "sign-in-chatgpt": "signin" };
/** Whether this server offers ChatGPT Sites (shell-settings-fixes-brief.md §3), read three ways (§5, Claudesign's QA,
 *  2026-12-15): null while no state has been read yet (not known: decided on the first answer); true when its `destinations`
 *  holds "chatgpt-site", or a state arrived without the field (an older server: today's ChatGPT row); false otherwise. Without
 *  it, Codex's steps are done on the model's own row: Sign in in place, Set up as the link to OpenAI's page (BUTTON_OF's
 *  "chatgpt" is not used). */
export const chatgptSite = () => { const s = modelState(); if (!s) return null; const d = s.destinations; return d === undefined || (Array.isArray(d) && d.includes("chatgpt-site")); };
/** In the Mac app: its page's marker and its message handler, as settings.js reads it; the marker alone is a browser. */
const isMac = () => document.documentElement.dataset.shell === "mac" && !!window.webkit?.messageHandlers?.baker;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** The server's reason as a sentence of its own, after a sentence of Baker's or alone: a capital (refusal()'s "this page is
 *  out of date…"), and a full stop where its words lack one ("No such model"), never a second one. */
export const sentence = (why) => { const t = String(why).trim(); return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? "" : "."); };
/** Seconds as a designer reads them here: at most one decimal, "1.2", "3" (V1). */
const secs = (ms) => String(Math.round(ms / 100) / 10);

/** kit (settings.js): { h, dialog, deps, ui(), row(id, glyph), lines(r, word, detail, status), busy(button, work),
 *  call(url, body), say(id, text), arrive(id, ring), ring(), codexPage, codexOpened }. Gives { build(panel), shown(), paint(), closed(), back(), arriveAt(want, ring) }. */
export function initModels(kit) {
  const { h, dialog, deps } = kit;
  let list = null, options = null, failed = false; // /api/models and /api/model/options, kept while the page lives
  let table = null, tableAsk = 0; // the rates: null not read yet, false couldn't be read (§3.3)
  let els = null; // the open panel's parts: { panel, add (the Add model button), cards }
  let adding = null; // the Add a model form while it shows
  let menu = null; // { el, opener, id }
  let waiting = null; // an arrival asked for before the list was read: { want, ring, focus (where the focus was then) }

  const key = (id) => "model:" + id;
  const find = (id) => (list || []).find((m) => m.id === id);
  const reasonOf = (m) => (m.status === "ready" ? "ready" : m.reason || "checking");
  const opts = (m) => ({ name: m.name, where: "settings" });
  const shownName = (m) => (m.model === "default" ? "The account’s own choice" : m.model); // today's words
  const stateWord = (m) => (m.status === "ready" ? "Ready" : wordsFor(reasonOf(m), opts(m)).state || wordsFor("checking").state);
  const changeWhy = () => (options?.locked ? SAY.fixed : !deps.me().admin ? SAY.notAdmin : null);

  // ── Reading ──
  let loadAsk = 0;
  /** The list and the options, read again; only the latest read is kept (one started after a change wins over one before
   *  it). The rows take what changed in place. */
  async function load() {
    const ask = ++loadAsk;
    const [l, o] = await Promise.all([deps.getJson("/api/models").then((r) => (Array.isArray(r?.models) ? r.models : null), () => null), deps.getJson("/api/model/options").catch(() => null)]);
    if (ask !== loadAsk) return;
    const ids = (list || []).map((m) => m.id).join();
    if (l) { list = l; failed = false; } else if (!list) failed = true;
    if (o) options = o;
    if (l && l.map((m) => m.id).join() !== ids && els && !els.panel.hidden) readRates_(); // the list changed: its costs too
    paint();
    // An arrival that waited for the list lands now, unless the designer has moved the focus since.
    if (waiting && list && els && !els.panel.hidden) { const w = waiting; waiting = null; if (document.activeElement === w.focus) arriveAt(w.want, w.ring); }
  }
  /** The rates Try it's cost is told from, read by this page (K4; never app.js's copy). */
  async function readRates_() {
    const ask = ++tableAsk;
    let got;
    try { const res = await fetch("/api/estimate/rates", { cache: "no-store" }); got = res.ok ? readRates(await res.json()) : false; } catch { got = false; }
    if (ask !== tableAsk) return; // a later read is on its way
    table = got;
    paintCosts();
  }
  // Each listed model takes its entry's status and reason in place (as the Models page did). A model that turns set up or
  // not set up has its other fields read again (addKey, the account), as does a list that no longer matches the state's.
  onModelState((s) => {
    if (!list) return;
    let again = s.providers.length !== list.length;
    for (const m of list) {
      const e = s.providers.find((p) => p.id === m.id);
      if (!e) { again = true; continue; }
      if (e.status === m.status && e.reason === m.reason) continue;
      const was = !NOT_SET_UP.includes(m.status);
      Object.assign(m, { status: e.status, reason: e.reason, ready: !NOT_SET_UP.includes(e.status) });
      if (was !== m.ready || KEY_REASONS.includes(m.reason)) again = true;
    }
    paint();
    if (again) load();
  });
  if (!deps.me().signedIn) load(); // on one's own computer: known before Settings opens, so it paints at once (§1.2)
  // Esc's order (§1.2): Add a model goes back to the list first, wherever the focus is in Settings (a tab, the ×). An open menu
  // or dropdown takes its own Esc first (it prevents it). Prevented on the key, Esc never reaches the dialog's close; the
  // cancel is for an Esc pressed with the focus on no element of the dialog.
  const escBack = (e) => {
    if (!adding || !els || els.panel.hidden || e.defaultPrevented) return;
    e.preventDefault(); back();
  };
  dialog.addEventListener("keydown", (e) => { if (e.key === "Escape") escBack(e); });
  dialog.addEventListener("cancel", escBack);

  // ── The panel ──
  function build(panel) {
    adding = null;
    const add = h("button", { type: "button", id: "add-model", onclick: (e) => showAdd(e.currentTarget) }, icon("plus", { size: 14 }), "Add model");
    const cards = h("div", { class: "set-cards" });
    els = { panel, add, cards };
    // A scroll moves the rows from under an open menu: it closes. Only a real move: the scroll event of a scroll made just
    // before the menu opened (a row brought into view, then pressed) arrives after it, at the place it opened at.
    panel.addEventListener("scroll", () => { if (menu && panel.scrollTop !== menu.top) closeMenu(false); });
    listView();
    load();
  }
  function listView() {
    els.panel.replaceChildren(h("section", { class: "set-group" },
      h("div", { class: "set-group-head" }, h("h3", {}, "Models"), h("div", { class: "buttons" }, els.add)),
      h("p", { class: "hint" }, SAY.hint), els.cards));
    paint();
  }
  /** Settings shows the Models tab: its costs are read now (§3.3). */
  function shown() { readRates_(); if (!list) load(); }
  function closed() { closeMenu(false); adding = null; els = null; waiting = null; }
  /** Arrive in Models (openAction, §4): { model, chatgpt }. At the model when it is listed; else, for chatgpt, the first
   *  ChatGPT-account model; else the head, the focus on Add model (an empty list too, §3.7). Add a model goes back to the list
   *  first. It lands only: no button is pressed. Before the list is read, it waits for it. */
  function arriveAt(want = {}, ring = false) {
    if (!els) return;
    if (adding) back(false);
    if (!list) { waiting = { want, ring, focus: document.activeElement }; return; }
    waiting = null;
    const m = (typeof want.model === "string" && find(want.model)) || (want.chatgpt ? list.find((x) => x.account?.direct) : null);
    if (m) return kit.arrive(key(m.id), ring);
    dialog.dataset.ring = ring ? "key" : "off";
    els.add.scrollIntoView({ block: "nearest" });
    (els.add.disabled ? kit.ui().tabs.models : els.add).focus();
  }

  function paint() {
    const u = kit.ui();
    if (!u || !els || adding) return;
    const why = changeWhy();
    els.add.disabled = !!why;
    els.add.title = why || SAY.addTitle;
    if (!list) { els.cards.replaceChildren(failed ? note(SAY.noAnswer) : h("p", { class: "hint" }, "Loading…")); return; }
    // Rows that left the list leave the card (Remove's own leave is animated before it gets here).
    for (const k of Object.keys(u.rows)) if (k.startsWith("model:") && !find(k.slice(6))) { u.rows[k].el.remove(); delete u.rows[k]; delete u.said[k]; }
    if (!list.length) { // §3.7: the words of no-model, in place of the card
      if (!els.cards.querySelector(".set-note")) els.cards.replaceChildren(h("div", { class: "set-card set-note" }, h("p", {}, h("strong", {}, wordsFor("no-model").line)), h("p", { class: "hint" }, SAY.noneMore)));
      return;
    }
    let card = els.cards.querySelector(":scope > .set-card[role=list]");
    if (!card) { card = h("div", { class: "set-card", role: "list", "aria-label": "Models" }); els.cards.replaceChildren(card); }
    // In the list's order, moving only what moved: a row moved with the focus in it gets the focus back.
    const focused = document.activeElement;
    list.forEach((m, i) => {
      const r = rowOf(m);
      if (card.children[i] !== r.el) card.insertBefore(r.el, card.children[i] || null);
      paintRow(m, i, r);
    });
    if (focused?.isConnected && document.activeElement !== focused && card.contains(focused)) focused.focus({ preventScroll: true });
    if (menu) { const m = find(menu.id); if (!m) closeMenu(false); }
  }
  const note = (text) => h("div", { class: "set-card set-note" }, h("p", {}, text));

  /** A model's row: settings.js's row, its ⋯ after its one button, the same menu on a right-click (F10). */
  function rowOf(m) {
    const u = kit.ui(), id = m.id;
    let r = u.rows[key(id)];
    if (r) return r;
    r = kit.row(key(id), "chat");
    r.el.dataset.model = id;
    r.el.setAttribute("role", "listitem");
    r.more = h("button", { type: "button", class: "set-more", title: "More", "aria-haspopup": "menu", onclick: (e) => (menu?.opener === e.currentTarget ? closeMenu(true) : openMenu(id, null)),
      onkeydown: (e) => { if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); openMenu(id, null); } } }, icon("more", { size: 16 }));
    r.acts.append(r.more);
    r.el.addEventListener("contextmenu", (e) => {
      if (e.target.closest("a")) return; // a link keeps the browser's own menu
      e.preventDefault();
      openMenu(id, e.clientX === 0 && e.clientY === 0 ? null : { x: e.clientX, y: e.clientY }); // the menu key: under ⋯
    });
    return r;
  }

  /** The row's one button (§3.1): [kind, label]. */
  function buttonOf(m) {
    const reason = reasonOf(m), w = wordsFor(reason, opts(m));
    const to = BUTTON_OF[w.action] === "chatgpt" && chatgptSite() === false ? (w.action === "setup-codex" ? "setup" : "signin") : BUTTON_OF[w.action]; // not known yet: today's
    if (to && w.label) return [to === "signin" && m.account?.needsApp ? "signin-off" : to, w.label]; // off as key-off is
    if (KEY_REASONS.includes(reason)) return [m.addKey ? "key" : "key-off", "Add key in Terminal"];
    return ["try", "Try it"];
  }
  const offWhy = (m) => wordsFor(reasonOf(m), opts(m)).line || "It can’t be asked yet"; // today's rule: Try it off says why (F7)
  /** Try it's two strings now (§3.3): its title and its menu hint. Off: the reason, and no hint. */
  function tryOf(m) {
    if (OFF.includes(m.status)) return { title: offWhy(m), hint: null };
    return tryWords(estimate({ table, provider: m, variant: "", effort: "", ask: { what: "try" } }));
  }

  function paintRow(m, i, r) {
    const u = kit.ui(), k = key(m.id), rk = reasonOf(m) + "|" + m.status;
    if (r.key !== null && r.key !== rk) delete u.said[k]; // a result stays until the state moves (§1.5)
    r.key = rk;
    if (r.shownName !== m.name || r.first !== (i === 0)) {
      r.shownName = m.name; r.first = i === 0;
      r.name.replaceChildren(...[h("span", {}, m.name), i === 0 && h("span", { class: "share-badge" }, "Used first")].filter(Boolean));
      r.name.title = m.name;
      r.more.setAttribute("aria-label", `More for ${m.name}`);
    }
    const said = u.said[k];
    // A key set by whoever runs Baker (no addKey): the reason's line, then who sets it, never "Add its key." (Model's words).
    // Until MS-6c the server says key-missing / key-refused for these too; the -elsewhere reasons carry their own words.
    const atRest = m.status === "ready" ? "" : buttonOf(m)[0] === "signin-off" ? (isMac() ? SAY.noSignInApp : SAY.noSignInBrowser).line : ["key-missing", "key-refused"].includes(reasonOf(m)) && !m.addKey ? `${wordsFor(reasonOf(m), opts(m)).line} ${wordsFor("key-set-elsewhere").line}` : sayFor(reasonOf(m), opts(m));
    kit.lines(r, stateWord(m), [m.kind, shownName(m)].filter((v) => typeof v === "string" && v.trim()).join(" · "), typeof said === "string" ? said : said ? "" : atRest);
    if (said && typeof said === "object") { // a result with a link in it (Sign in, when the browser did not open)
      r.status.replaceChildren(said.text + " ", h("a", { id: "signin-link", href: said.href, target: "_blank", rel: "noopener noreferrer" }, SAY.signinLink));
      r.status.title = r.status.textContent;
    }
    const [kind, label] = buttonOf(m), id = m.id;
    const bk = kind + "|" + label;
    if (r.actKey !== bk) {
      const had = r.btn && document.activeElement === r.btn;
      r.actKey = bk; r.btnKind = kind;
      const run = {
        try: (e) => tryIt(id, e.currentTarget),
        check: (e) => checkAgain(id, e.currentTarget),
        claude: () => kit.open({ tab: "accounts", row: "claude" }), // lands on the account's row; never presses its button (§4)
        chatgpt: () => kit.open({ tab: "accounts", row: "chatgpt" }),
        signin: (e) => signIn(id, e.currentTarget),
        key: (e) => addKey(id, e.currentTarget),
      }[kind];
      // Set up (no ChatGPT Sites here): the link to OpenAI's page for Codex, as Accounts had it, followed until Codex is there.
      const b = kind === "setup" ? h("a", { class: "button", "data-act": kind, href: kit.codexPage, target: "_blank", rel: "noopener noreferrer",
        onclick: () => { kit.say(key(id), kit.codexOpened); watch(id, (now) => wordsFor(reasonOf(now), opts(now)).action !== "setup-codex"); } }, label)
        : h("button", { type: "button", "data-act": kind, disabled: kind === "key-off" || kind === "signin-off" || (kind === "try" && OFF.includes(m.status)), onclick: run || null }, label);
      if (r.btn) r.btn.replaceWith(b); else r.acts.prepend(b);
      r.btn = b;
      if (had) (b.disabled ? r.more : b).focus({ preventScroll: true });
    }
    r.btn.title = r.btnKind === "try" ? tryOf(m).title : r.btnKind === "key" ? SAY.keyTitle : r.btnKind === "key-off" ? SAY.keyElsewhere : r.btnKind === "signin-off" ? (isMac() ? SAY.noSignInApp : SAY.noSignInBrowser).title : "";
    if (!r.btn.title) r.btn.removeAttribute("title");
  }
  /** The costs came or changed: Try it's title and its open menu's hint, and nothing else (L1). */
  function paintCosts() {
    const u = kit.ui();
    if (!u || !list) return;
    for (const m of list) { const r = u.rows[key(m.id)]; if (r?.btnKind === "try") r.btn.title = tryOf(m).title; }
    if (menu) {
      const m = find(menu.id), b = menu.el.querySelector('[data-item="try"]');
      if (m && b && !b.disabled) { const hint = tryOf(m).hint; b.querySelector("kbd")?.remove(); if (hint) b.append(h("kbd", {}, hint)); }
    }
  }

  // ── The ⋯ menu (§3.2): Baker's .menu, inside the dialog (a dialog is drawn above everything outside it) ──
  function closeMenu(back) {
    if (!menu) return;
    const { el, opener } = menu;
    menu = null;
    el.remove();
    opener.removeAttribute("aria-expanded");
    if (back && opener.isConnected) opener.focus({ preventScroll: true });
  }
  /** Open a row's menu: under its ⋯, its right edges aligned (at null), or at the pointer (a right-click). */
  function openMenu(id, at) {
    closeMenu(false);
    const u = kit.ui(), r = u?.rows[key(id)], m = find(id);
    if (!r || !m) return;
    const i = list.indexOf(m), why = changeWhy(), off = OFF.includes(m.status), signed = !!m.account?.direct && !!m.account.email; // signed in, whatever its state (ux review)
    const holder = (kind) => (r.btnKind === kind ? r.btn : r.more); // the row's button when it does the same, else ⋯ (F5)
    const item = (label, name, run, title, hint) => h("button", { type: "button", role: "menuitem", "data-item": name, disabled: !run, title: title || false,
      onclick: () => { closeMenu(true); run(); } }, h("span", {}, label), hint ? h("kbd", {}, hint) : null);
    const el = h("div", { class: "menu set-menu", role: "menu", "aria-label": `More for ${m.name}` },
      item("Use first", "use-first", i > 0 && !why ? () => useFirst(id, r.more) : null, i === 0 ? SAY.first : why),
      item("Try it", "try", off ? null : () => tryIt(id, holder("try")), off ? offWhy(m) : null, off ? null : tryOf(m).hint),
      item("Check again", "check", () => checkAgain(id, holder("check"))),
      signed && item(SAY.usage, "usage", () => openLink(USAGE_PAGE)),
      signed && item("Sign out", "sign-out", options?.locked || !deps.me().admin ? null : () => signOut(id, r.more), why),
      // The model Baker offers when none is listed can't be removed: no Remove, and no divider left at the end.
      ...(m.fallback === true || m.removable === false ? [] : [h("hr", { role: "separator" }), item("Remove", "remove", why ? null : () => remove(id, r.more), why)]));
    dialog.append(el);
    menu = { el, opener: r.more, id, top: els.panel.scrollTop };
    r.more.setAttribute("aria-expanded", "true");
    place(el, at ? null : r.more, at);
    const items = [...el.querySelectorAll("button:not(:disabled)")];
    el.addEventListener("keydown", (e) => {
      const at = items.indexOf(document.activeElement), go = (n) => { e.preventDefault(); items[(n + items.length) % items.length]?.focus(); };
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); return closeMenu(true); }
      if (e.key === "ArrowDown") return go(at + 1);
      if (e.key === "ArrowUp") return go(at < 0 ? -1 : at - 1);
      if (e.key === "Home") return go(0);
      if (e.key === "End") return go(-1);
    });
    items[0]?.focus({ preventScroll: true });
  }
  /** Where a menu in the dialog goes, in the window's pixels, written in the dialog's own (zoomed, maybe animated) frame: as
   *  select.js places its menu. Under the anchor by 4px, its right edge on the anchor's (L6), else over it; always inside. */
  function place(el, anchor, point) {
    el.style.animation = "none"; el.style.left = el.style.top = "0px";
    Object.assign(el.style, { boxSizing: "border-box", width: "100px", minWidth: "0", maxWidth: "none" });
    const origin = viewRect(el), scale = origin.width / 100 || 1;
    Object.assign(el.style, { boxSizing: "", width: "", minWidth: "", maxWidth: "" });
    const css = (px) => px / scale + "px", m = viewRect(el);
    let left, top;
    if (anchor) {
      const r = viewRect(anchor);
      left = r.right - m.width;
      top = r.bottom + 4 + m.height <= innerHeight - 4 || r.top - 4 - m.height < 4 ? r.bottom + 4 : r.top - 4 - m.height;
      el.style.transformOrigin = top > r.top ? "top right" : "bottom right";
    } else { left = point.x; top = point.y; }
    left = Math.max(4, Math.min(left, innerWidth - m.width - 4));
    top = Math.max(4, Math.min(top, innerHeight - m.height - 4));
    el.style.left = css(left - origin.left);
    el.style.top = css(top - origin.top);
    // Its width is kept while it is open (L6): a cost that arrives later (paintCosts) never widens it past ⋯.
    Object.assign(el.style, { boxSizing: "border-box", width: css(m.width), minWidth: "0", maxWidth: "none" });
    el.style.animation = "";
  }
  // A press outside closes it with nothing done (F3); the press on its own ⋯ is the ⋯'s (it toggles).
  addEventListener("pointerdown", (e) => { if (menu && !menu.el.contains(e.target) && !menu.opener.contains(e.target)) closeMenu(false); }, true);
  addEventListener("blur", () => closeMenu(false));
  /** A page in the browser (the Mac app hands a new window to the browser): through a link in the dialog, as a press. */
  function openLink(href) { const a = h("a", { href, target: "_blank", rel: "noopener noreferrer", hidden: true }); dialog.append(a); a.click(); a.remove(); }

  // ── Motion (§3.2): the rows move by FLIP, transform only, 180 ms on --ease-in-out; nothing moves under reduced motion ──
  function measure() { const u = kit.ui(), at = new Map(); for (const [k, r] of Object.entries(u?.rows || {})) if (k.startsWith("model:") && r.el.isConnected) at.set(r.el, viewRect(r.el).top); return at; }
  function flip(before) {
    if (still()) return;
    const moved = [];
    for (const [el, top] of before) {
      if (!el.isConnected) continue;
      const dy = (top - viewRect(el).top) / (zoomOf(el) || 1);
      if (Math.abs(dy) < 0.5) continue;
      el.style.transition = "none"; el.style.transform = `translateY(${dy}px)`;
      moved.push(el);
    }
    if (!moved.length) return;
    void moved[0].offsetHeight;
    for (const el of moved) {
      el.style.transition = "transform 180ms var(--ease-in-out)"; el.style.transform = "";
      const done = () => { el.style.transition = ""; };
      el.addEventListener("transitionend", done, { once: true }); setTimeout(done, 240);
    }
  }

  // ── The actions ──
  /** Use first (§3.2): written at once; the rows reorder; the moved row says so. */
  async function useFirst(id, button) {
    const r = await kit.busy(button, () => kit.call("/api/model/default", { id }));
    if (!r) return;
    const m = find(id);
    if (r.why) return kit.say(key(id), `It wasn’t moved to the top. ${sentence(r.why)}`);
    if (m) {
      const before = measure();
      list = [m, ...list.filter((x) => x !== m)];
      kit.ui().said[key(id)] = SAY.usedFirst;
      paint();
      flip(before);
    }
    await load(); deps.modelsChanged?.();
  }
  /** Remove (§3.2): written at once; the row leaves, the rows under it close up, a toast says it; the focus goes to the next
   *  row's ⋯, else the previous row's, else Add model (§1.3). */
  async function remove(id, button) {
    const r = await kit.busy(button, () => kit.call("/api/model/remove", { id }));
    if (!r) return;
    if (r.why) return kit.say(key(id), `It wasn’t removed. ${sentence(r.why)}`);
    const m = find(id), i = list.indexOf(m), u = kit.ui(), row = u?.rows[key(id)];
    const next = list[i + 1] || list[i - 1];
    if (row && !still()) {
      row.el.inert = true;
      row.el.style.transition = "opacity 140ms var(--ease-out)"; row.el.style.opacity = "0";
      await wait(140);
    }
    const before = measure();
    if (m) list = list.filter((x) => x !== m);
    paint();
    flip(before);
    deps.notify(`“${m?.name || id}” was taken off the list.`);
    const to = next && kit.ui()?.rows[key(next.id)]?.more;
    (to || els?.add)?.focus({ preventScroll: true });
    await load(); deps.modelsChanged?.();
  }
  /** Try it (§3.3): one small request; the answer in the row's status line; the costs read again after it. */
  async function tryIt(id, button) {
    // The server learns the run's outcome before it answers (a limit, or one the answer ends): the state is read again before
    // the button lets go, so the row's word and its line say the same thing. A plain read: no model, program or key is asked.
    const r = await kit.busy(button, async () => { const out = await kit.call("/api/model/test", { model: id }); await readNow(); return out; });
    if (!r) return;
    kit.say(key(id), r.why ? `It didn’t answer as Claudesign needs. ${sentence(r.why)}`
      : r.data?.ok ? `It answered, in the form Claudesign needs${typeof r.data.ms === "number" ? `, in ${secs(r.data.ms)} s` : ""}.` : "It answered, but not with what was asked.");
    readRates_(); // a Try it that answered adds a run
  }
  /** Check again (§3.4): every program and key, and one connection check; the rows take their states in place. */
  async function checkAgain(id, button) {
    const before = find(id) && reasonOf(find(id)) + "|" + find(id).status;
    await kit.busy(button, () => checkNow({ network: true }));
    const m = find(id);
    if (m && reasonOf(m) + "|" + m.status === before) kit.say(key(id), "Checked again.");
  }
  /** Follow the state while a step waits in Terminal or the browser (model-state.js: every 3 s, 5 min at most), until done(m)
   *  holds or Settings closes. tick: read more than the state each time (the account's why). */
  function watch(id, done, tick) {
    const stopFollow = follow(), until = Date.now() + 5 * 60000;
    let off = null, timer = null;
    const stop = () => { off?.(); clearInterval(timer); stopFollow(); };
    const check = () => { const m = find(id); if (!kit.ui() || Date.now() > until || !m || done(m)) stop(); };
    off = onModelState(check);
    if (tick) timer = setInterval(() => tick().then(check), 3000);
    kit.ui()?.stops.push(stop);
  }
  /** Add key in Terminal (§3.6, K7): Terminal asks for the key and keeps it in the keychain. Every refusal is the server's. */
  async function addKey(id, button) {
    const res = await kit.busy(button, async () => { try { return await deps.post("/api/model/key", { id }); } catch { return null; } });
    if (res === undefined) return; // pressed while busy
    if (!res) return kit.say(key(id), SAY.noAnswer);
    if (!res.ok) { const why = await deps.refusal(res); kit.say(key(id), sentence(why)); if (res.status === 404) load(); return; }
    kit.say(key(id), SAY.keyOpened);
    watch(id, (m) => !KEY_REASONS.includes(m.reason) || m.status === "ready");
  }
  /** Sign in with ChatGPT (§3.5): the server opens the browser; where it could not, the address is a link. */
  async function signIn(id, button) {
    const r = await kit.busy(button, () => kit.call("/api/model/signin", { id }));
    if (!r) return;
    if (r.why) return kit.say(key(id), sentence(r.why));
    const link = typeof r.data?.open === "string" && /^https?:\/\//.test(r.data.open) && !r.data.opened ? r.data.open : null;
    kit.say(key(id), link ? { text: SAY.signingIn, href: link } : SAY.signingIn);
    const whyBefore = find(id)?.account?.why || "";
    watch(id, (m) => {
      if (m.status === "ready") { kit.say(key(id), "Signed in."); return true; }
      const why = m.account?.why || "";
      if (why && why !== whyBefore) { kit.say(key(id), sentence(why)); return true; }
      return false;
    }, () => load());
  }
  async function signOut(id, button) {
    const r = await kit.busy(button, () => kit.call("/api/model/signout", { id }));
    if (!r) return;
    if (r.why) return kit.say(key(id), `It wasn’t signed out. ${sentence(r.why)}`);
    await load(); deps.modelsChanged?.();
    // Still signed in (the keychain kept it), or no way to the keychain: the server's sentence, with its own opening.
    kit.say(key(id), typeof r.data?.why === "string" && r.data.why.trim() ? sentence(r.data.why) : r.data?.revoked ? "Signed out." : "Signed out here. ChatGPT did not confirm it: you can also disconnect Claudesign in ChatGPT’s settings, under Security and login."); // today's two
  }

  // ── Add a model (§3.8): the form in place of the list; Esc or ← Models goes back with nothing written ──
  async function showAdd(button) {
    if (!options) await whileBusy(button, () => load());
    if (!options || changeWhy() || !els) return;
    closeMenu(false);
    const o = options, preset = (id) => (o.presets || []).find((p) => p.id === id);
    const error = h("p", { class: "error", hidden: true });
    const say = (why, field) => { error.textContent = why; error.hidden = !why; if (field) field.focus(); };
    // Three ways in, said plainly (today's words). The first two need no key: an account signed in on this computer.
    const WAYS = [preset("chatgpt") && ["chatgpt", "ChatGPT", "Use your ChatGPT account. You sign in in your browser; there is no key."],
      preset("claude") && ["claude", "Claude", "Uses Claude Code on this computer. There is no key."],
      ["other", "Something else", "A key from Anthropic, OpenAI or Google, or your company’s gateway."]].filter(Boolean);
    let way = WAYS[0][0], named = false;
    const name = h("input", { type: "text", id: "add-model-name", "aria-label": "Model name", maxlength: "60", placeholder: "What to call it in Claudesign", spellcheck: "false" });
    name.addEventListener("input", () => { named = true; });
    const claudeModel = h("select", { id: "add-model-claude", "aria-label": "Claude model" }, ...(preset("claude")?.models || []).map((v) => h("option", { value: v }, v[0].toUpperCase() + v.slice(1))));
    // Something else's kinds: every preset but the two ways above (S3-W3); a gateway with no address allowed is shown, not chosen.
    const kinds = (o.presets || []).filter((p) => p.id !== "chatgpt" && p.id !== "claude");
    const kind = h("select", { id: "add-model-kind", "aria-label": "Kind of model" }, ...kinds.map((p) => {
      const none = p.id === "custom" && !(o.hosts || []).length;
      return h("option", { value: p.id, disabled: none, title: none ? SAY.hostsHint : false, "data-hint": none ? SAY.noneAllowed : false }, p.label);
    }));
    const firstKind = kinds.find((p) => !(p.id === "custom" && !(o.hosts || []).length));
    if (firstKind) kind.value = firstKind.id;
    const ids = h("select", { id: "add-model-ids", "aria-label": "Model id" }); // filled from the kind's list
    const typed = h("input", { type: "text", id: "add-model-id", "aria-label": "Model id", maxlength: "100", spellcheck: "false", placeholder: "The provider’s own name for the model" });
    const host = h("select", { id: "add-model-host", "aria-label": "Address" }, ...(o.hosts || []).map((u) => h("option", { value: u }, u)));
    const needs = h("input", { type: "checkbox", id: "add-model-key", "aria-label": "It needs a key" });
    const idRow = h("label", { class: "field" }, h("span", {}, "Model id"), ids), typedRow = h("label", { class: "field" }, h("span", {}, "Model id"), typed);
    const hostRow = h("label", { class: "field" }, h("span", {}, "Address"), host), keyRow = h("label", { class: "field" }, h("span", {}, "It needs a key"), needs);
    const hint = h("p", { class: "hint" });
    const picker = h("div", { class: "ways", role: "radiogroup", "aria-label": "Which model", onkeydown: wayKeys }, ...WAYS.map(([id, title, text]) =>
      h("button", { type: "button", class: "way", role: "radio", "data-way": id, onclick: () => { way = id; sync(); } }, h("strong", {}, title), h("span", {}, text))));
    const claudePane = h("label", { class: "field" }, h("span", {}, "Model"), claudeModel);
    const otherPane = h("div", { class: "pane" }, h("label", { class: "field" }, h("span", {}, "Kind"), kind), idRow, typedRow, hostRow, keyRow);
    let listed = null; // the kind whose list fills the Model id menu
    const sync = () => {
      for (const b of picker.children) { const on = b.dataset.way === way; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; }
      claudePane.hidden = way !== "claude"; otherPane.hidden = way !== "other";
      if (!named) name.value = way === "chatgpt" ? "ChatGPT" : way === "claude" ? "Claude" : "";
      const p = preset(kind.value), models = p?.models || [];
      if (listed !== kind.value) {
        listed = kind.value;
        ids.replaceChildren(...models.map((v) => h("option", { value: v }, v)), ...(models.length ? [h("hr"), h("option", { value: ANOTHER }, SAY.anotherId)] : []));
        typed.value = "";
      }
      idRow.hidden = !models.length;
      typedRow.hidden = !!models.length && ids.value !== ANOTHER;
      hostRow.hidden = keyRow.hidden = kind.value !== "custom";
      hint.textContent = way === "chatgpt" ? "After you add it, press Sign in on its row."
        : way === "claude" ? "It works as soon as it is added."
        : [p?.hint, p?.key === true && SAY.keyHint].filter(Boolean).join(" ");
    };
    function wayKeys(e) { // ↑↓ ←→ move inside the group and choose (a radio group's keys)
      const order = WAYS.map(([id]) => id), at = order.indexOf(way);
      const to = ["ArrowDown", "ArrowRight"].includes(e.key) ? order[(at + 1) % order.length] : ["ArrowUp", "ArrowLeft"].includes(e.key) ? order[(at + order.length - 1) % order.length] : null;
      if (!to) return;
      e.preventDefault(); way = to; sync();
      picker.querySelector(`[data-way="${to}"]`).focus();
    }
    kind.addEventListener("change", sync); ids.addEventListener("change", () => { sync(); if (ids.value === ANOTHER) typed.focus(); });
    const addButton = h("button", { type: "button", class: "primary", id: "add-model-add", onclick: (e) => create(e.currentTarget) }, "Add");
    async function create(button) {
      say("");
      if (!name.value.trim()) return say("Give it a name.", name);
      const listedId = !idRow.hidden && ids.value !== ANOTHER ? ids.value : "", model = listedId || typed.value.trim();
      if (way === "other" && !model && kind.value !== "codex") return say("Give the model’s id, as its provider names it.", idRow.hidden || ids.value === ANOTHER ? typed : ids);
      const body = way === "chatgpt" ? { preset: "chatgpt", model: "", host: "", key: false } : way === "claude" ? { preset: "claude", model: claudeModel.value, host: "", key: false }
        : { preset: kind.value, model, host: kind.value === "custom" ? host.value : "", key: kind.value === "custom" && needs.checked };
      const r = await whileBusy(button, () => kit.call("/api/model/add", { name: name.value.trim(), ...body }));
      if (!r) return;
      if (r.why) return say(`The model wasn’t added. ${sentence(r.why)}`);
      const id = r.data?.id;
      await load();
      deps.modelsChanged?.();
      if (!kit.ui()) return;
      back(false);
      if (typeof id === "string" && find(id)) { kit.ui().said[key(id)] = "Added."; paint(); kit.arrive(key(id), kit.ring()); }
    }
    const view = h("section", { class: "set-group set-add" },
      h("p", { class: "set-back" }, h("button", { type: "button", class: "quiet", id: "add-model-back", title: "Back to the models (Esc)", onclick: () => back() }, "← Models")),
      h("h3", {}, "Add a model"), picker,
      h("label", { class: "field" }, h("span", {}, "Name"), name), claudePane, otherPane, hint, error,
      h("div", { class: "buttons" }, h("button", { type: "button", id: "add-model-cancel", onclick: () => back() }, "Cancel"), addButton));
    // Enter in a text field adds. In Settings' form (method dialog) it would press its first submit button, the ×.
    view.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.localName === "input" && e.target.type === "text") { e.preventDefault(); create(addButton); } });
    adding = { view };
    els.panel.replaceChildren(view);
    els.panel.scrollTop = 0;
    sync();
    picker.querySelector('[aria-checked="true"]')?.focus();
  }
  /** Back to the list from Add a model, nothing written; the focus on Add model. */
  function back(focus = true) {
    if (!adding || !els) return;
    adding = null;
    listView();
    if (focus) els.add.focus({ preventScroll: true });
  }

  return { build, shown, paint, closed, back, arriveAt };
}

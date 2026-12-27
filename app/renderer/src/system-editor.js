// The page of one design system: what it holds, and changing it (DS-4).
//
// A design system is a folder in the layout of Claude's Design System artifact. This page edits
// its files the way that layout asks for: tokens.json is the one source for tokens (the
// stylesheet is compiled from it), a component is its guidelines and its preview, and every save
// is one stamped change (who, when, through what, and a note saying why). Changes are made to a
// draft and saved together; what was there before a save is kept beside the system.
//
// Nothing here is trusted to be valid: the server checks every file again before it writes.

import { askDeleteSystem, deletedWords } from "./delete-system.js";
import { icon } from "./icons.js";
import { PARKED } from "./frames.js";
import { blankFrames } from "./frames.js"; // a preview says so when a page embedded in it shows nothing, as a screen's frame does
import { dragOf } from "./frames.js"; // a preview's word about a drag of files, read as a screen's frame's is
import { locked } from "./frame-lock.mjs"; // a preview has the frame lock, as a screen's frame does (D10)
import { NO_SCROLLBARS } from "./frames.js"; // a preview hides its scroll bars as a screen's frame does
import { markdown, styles, stylesFacts } from "./reading.js";
import { chatKit, takeProgress, usedBy } from "./chat-kit.js";
import { newId } from "./chat-save.js"; // the chat kept message by message (the chat save contract, 2026-12-22)
import { whileBusy, together, SHOW_AFTER, realPress } from "./busy.js";
import { wordsFor, sayFor } from "./model-words.mjs";
import { roundCheck } from "./round-check.mjs";
import { chainWithin } from "./request-limit.js"; // the chain within its cap, the same rule as a file's chat
import { keyedFonts } from "./rebase-css.mjs"; // the inline stylesheet's fonts at their keyed addresses (systemSheets)
import { mainChanged, previewLine, filesStay, previewRefused, refusedSaid } from "./component-host.mjs"; // the canvas on a component (canvas-ds-edit-spec.md §6)

const TABS = [["overview", "Overview"], ["guidelines", "Guidelines"], ["assets", "Assets"], ["colors", "Colours"], ["type", "Type"], ["spacing", "Spacing"], ["radius", "Radius"], ["other", "Other tokens"], ["components", "Components"], ["stylesheet", "Stylesheet"]];
const THEMED = new Set(["color", "shadow"]); // families whose values differ by theme
const KNOWN = new Set(["color", "type", "spacing", "radius", "name", "version", "meta"]);
const clone = (v) => JSON.parse(JSON.stringify(v));
/** The note's tooltip and screen-reader words (C3 §4.1). */
const REMOTE_NOTE = "This design system uses files from the internet, such as a web font. Claudesign shows screens without going online, so they’re left out and text shows in a fallback font. To see it as designed, the system’s owners can add those files to it.";
const UI = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui")) || 1; // the zoom of Baker's own UI (styles.css :root)
const hex6 = (v) => (/^#[0-9a-f]{6}$/i.test(v || "") ? v.toLowerCase() : /^#[0-9a-f]{3}$/i.test(v || "") ? "#" + [...v.slice(1)].map((c) => c + c).join("").toLowerCase() : "#000000");
// An Esc that nothing on a design system's page took is marked handled and does nothing, so the Mac app doesn't beep (the owner's
// Mac app test, 2026-12-22; ff99cc7 did the same for the canvas). It listens last, on the window as the key bubbles, so every
// Esc of its own goes first and is left as it is: a menu, a dropdown, a dialog, a rename, the pickers, the chat's add-a-page
// field. A field keeps its own Esc, and so does an open menu or dialog the keyboard isn't in.
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || document.body.dataset.view !== "system") return;
  if (e.target.closest?.("input, select, textarea, [contenteditable]:not([contenteditable='false']), dialog, .menu") || document.querySelector("dialog[open], .menu, .color-pop, .web-pop")) return;
  e.preventDefault();
});

/** deps: { h, post, getJson, refusal, notify, changed() → the lists that show design systems are read again, details(id) → its summary, with Remove,
 *  state() → its tab shows whether it has unsaved changes, reason() → why a request to the chosen model can't go now ({ key, name }
 *  or null, app.js's offReason, C3 §0), openAction(action) → Model's way on for it (dashboard.openAction), fitPicker() → the model picker fitted
 *  again to its row's room }. Returns its page (node) and its chat (side), for the sidebar. */
export function initSystemEditor(deps) {
  const { h, post, refusal, notify } = deps;
  const kit = chatKit(h); // drawn as the file's chat draws: work in progress, what stays of it, the note under an answer
  const node = h("div", { class: "sys" });
  let s = null; // { id, data, draft, tab, dirty, component }
  // Changing the system by prompt: what is typed, whether a model is working, and its last answer.
  // from: the "you" turn of the request the open question is about (the message itself, not an index), so an answer's
  // conversation stops before it: the answer's framing already carries that request and its questions (send once,
  // canvas-send-once-design.md §1.2; as app.js's ask.from). Kept only while the page lives; a chat read back finds it (chainStart).
  let ask = { text: "", thread: [], busy: null, open: null, files: [], from: null, unread: null }; // files: what goes with the next request (documents, pictures, code); unread: { why, kept, passing } while its conversation couldn't be read
  // A conversation that is there and couldn't be read (shell-read-errors, 2026-12-27) is said in the chat's place, kept as it is
  // on disk: nothing is sent or written to it, so an empty chat never goes over it. Read again at the next open.
  // “just now” only for a cause that may pass (record-damage.mjs): nothing answered, or the server's x-baker-passing.
  const UNREAD_TITLE = (u) => `Claudesign couldn’t read this conversation${u.passing ? " just now" : ""}.`, UNREAD_SEND = (u) => `Claudesign couldn’t read this conversation${u.passing ? " just now" : ""}, so nothing can be added to it.`;
  const NO_ANSWER = "Claudesign isn’t answering. Wait a moment, then try again.";
  /** Why the conversation's read failed: why, the server's reason, its answer's whole text; kept, the server said it read the file
   *  and left it (its “unread”), so only then does the chat say it was kept (F6: only what Baker recorded); passing, a cause that may
   *  pass. Nothing answered: Baker isn't answering, alone. null when it isn't a failed read (a system that can't be asked for it,
   *  such as a read-only one, opens as it did). */
  async function unreadWhy(e) {
    const res = e?.res, kept = res?.headers.get("x-baker-reason") === "unread";
    if (res && !kept && res.status < 500) return null;
    const why = (res ? await refusal(res) : NO_ANSWER) || NO_ANSWER;
    return { why, kept, passing: !res || res.headers.get("x-baker-passing") === "1" };
  }
  // The second press of a double click (macOS's default interval; canvas-send-once-design.md): Stop, drawn in place of Send,
  // ignores a press in its first 500 ms, so a double click on Send never stops what it just sent (F5). It becomes busy.js's
  // SECOND_PRESS once that lands on this branch.
  const SECOND_PRESS = 500;
  const PROMPT_CAP = 2000; // the server's cap on a design system request (dev-server.mjs SYSTEM_ASK.prompt)
  const side = h("div", { class: "sys-chat" }), live = h("p", { class: "sr", "aria-live": "polite" });
  // Whether the chat follows its end, as the file's chat does (app.js, renderChat): until the reader scrolls away from it by
  // hand (wheel, touch, keys, a press in the list, Baker's thumb), and again once they come back within 60 px of it. The list
  // is drawn anew on each paint, so where it was read (readAt) is kept here and put back at once, never smoothly (L1, L5).
  // Sending a message, and another system's chat, go to the end.
  let chatFollow = true, chatHand = 0, readAt = 0, readOf = null;
  const followList = (list) => {
    for (const e of ["wheel", "touchmove", "keydown"]) list.addEventListener(e, () => { chatHand = Date.now(); }, { passive: true });
    list.addEventListener("pointerdown", () => { chatHand = Infinity; addEventListener("pointerup", () => { if (chatHand === Infinity) chatHand = Date.now(); }, { once: true }); });
    list.addEventListener("handscroll", (e) => { chatHand = e.detail?.held ? Infinity : Date.now(); }); // Baker's thumb, drawn outside the list (scrollbars.js)
    list.addEventListener("scroll", () => {
      const end = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      if (Date.now() - chatHand < 600 || end) chatFollow = end; // the reader's own scrolling decides; the page's own way to the end does not
      readAt = list.scrollTop;
    }, { passive: true });
  };
  // “Search or add a web page…” in this chat too (spec-add-a-page.md §1.1; spec-web-one-row.md §1.1): the same “+” menu, field, chips and preview, read for this
  // design system (an administrator’s, as /api/system/ask). A view link has no chat, and no module is passed there.
  const web = deps.webPages ? deps.webPages({ h, post: deps.post, about: () => ({ system: s?.id }), button: () => side.querySelector("#sys-attach"), attach: () => side.querySelector("#sys-file")?.click(),
    changed: () => paintChat(), focusText: () => side.querySelector("#sys-prompt")?.focus(), settled: () => paintReady(), id: "sys", kit, notify,
    // A web search in this chat (spec-web-research.md §7): one pending message in its thread, holding the request (Send is its Stop).
    research: { busy: () => !!ask.busy, canTake: () => (s && ask.unread ? UNREAD_SEND(ask.unread) : s && !editable() ? (s.data.why ? `This design system is read-only: ${s.data.why}.` : "This design system is read-only.") : null),
      // In the chat it was typed in (where, at Enter): another design system opened while the field waited gets none of it; the
      // search holds this chat’s one request (Send is its Stop) and, when it ends, joins its own system’s kept chat (§2.2).
      begin: (m, where) => { const away = !!where?.system && where.system !== ask.of; if (away) ask.away = { id: where.system, m }; else ask.thread.push(m);
        ask.busy = { since: m.since, stop: () => { m.stopping = true; m.stop?.(); paintChat(); } }; paintChat(); return m; },
      redraw: () => paintChat(),
      end: (m) => { const away = ask.away?.m === m ? ask.away : null; ask.away = null; ask.busy = null; paintChat();
        if (!away) return void keepChat();
        // Only this message goes to that system's chat; the server keeps its other messages and its open question (no `open` sent).
        if (deps.chats && deps.chats.want(`ds:${away.id}`, { url: "/api/system/chat", base: { id: away.id }, system: true }, [{ id: (m.id ||= newId()), ...web.kept(m) }])) deps.chats.go(`ds:${away.id}`);
      } } }) : null;

  /** The draft: a copy of what the server holds, in the shape the editors work on. */
  function draftOf(data) {
    const tokens = clone(data.tokens || {});
    const themes = (tokens.color?.themes || []).map((t) => t.id);
    // A themed value is edited as one value per theme; a plain string stands for the first theme.
    for (const key of Object.keys(tokens)) {
      if (!THEMED.has(key) || !Array.isArray(tokens[key]?.tokens)) continue;
      for (const t of tokens[key].tokens) if (t && typeof t.value === "string") t.value = { [themes[0] || "light"]: t.value };
    }
    return { tokens, docs: (data.docs || []).map((d) => ({ ...d })), readme: data.readme || "", bundleCss: data.bundleCss ?? "", release: data.release || "", note: "",
      components: data.components.map((c) => ({ name: c.name, rootClass: c.rootClass || "", readme: c.readme || "", preview: c.preview || "", isNew: false })), removed: [] };
  }
  const themes = () => (s.draft.tokens.color?.themes || []).map((t) => t.id);
  /** The theme the page shows the design system in (its previews, its colours at a glance): the one chosen in the bar, or the first. */
  const shown = () => (themes().includes(s.theme) ? s.theme : themes()[0] || "light");
  const family = (key) => ((s.draft.tokens[key] ||= { tokens: [] }).tokens ||= []);
  const editable = () => !!s?.data.editable;

  // A part to show once the system is read (Go to main from a file: its Components tab, the component open; ux §3).
  let want = null;
  let readAsked = null; // the last read (app.js waits for it before it opens a component on the canvas; an answer, before it lands)
  const reopen = (id, by) => (readAsked = open(id, by)); // every read but the save's own, which its dialog holds
  /** Shows a tab, and a component in Components; while the system is being read, once it is. */
  function show(tab, component = null) { if (s) { s.tab = tab; s.component = component; paint(); } else want = { tab, component }; }
  async function open(id, by = "read") {
    const kept = s?.id === id ? { tab: s.tab, component: s.component } : null; /* read again: stay on the same part */
    s = null; node.replaceChildren(h("div", { class: "skeleton-page", "aria-label": "Loading", role: "status" }, h("i", { class: "sk title" }), h("i", { class: "sk tabs" }), h("i", { class: "sk block" }), h("i", { class: "sk block short" })));
    const data = await deps.getJson(deps.source ? deps.source(id) : `/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
    if (!data) return node.replaceChildren(h("p", { class: "empty" }, "This design system could not be read."));
    s = { id, data, draft: draftOf(data), tab: want?.tab || kept?.tab || "overview", dirty: false, component: want ? want.component : kept?.component || null };
    want = null;
    // Its conversation, as it was left (owner, 2026-12-02: it was gone after Baker was reopened). Read once a run; kept on the server.
    // A chat that stopped because its system went away (chat-save.js, “gone”) is read afresh, its outbox let go: a system has
    // no mark, so one back at its id can't be told the same, and its waiting messages were said when it stopped. Only at an
    // open, never at a re-read of the system on screen (kept): nothing disappears under the designer.
    const stopped = !kept && !!deps.chats?.stopped?.(`ds:${id}`);
    if ((ask.of !== id || stopped || (ask.unread && !kept)) && !ask.busy && !deps.viewing) { // a view link has no chat
      if (stopped) deps.chats.reopen(`ds:${id}`);
      let unread = null;
      const was = await deps.getJson(`/api/system/chat?id=${encodeURIComponent(id)}`).catch(async (e) => { unread = await unreadWhy(e); return null; });
      ask.thread = was?.messages || []; ask.open = was?.open || null; ask.of = id; ask.from = null; ask.unread = unread;
      if (was && deps.chats) deps.chats.loaded(`ds:${id}`, ask.thread.map(itemOf), was.rev, { id, open: ask.open });
    }
    deps.state?.();
    paint();
    if (kept) for (const fn of resets) fn(id, by); // the canvas on one of its components drops its steps (spec §5): "save", "discard" or "read"
  }
  // The canvas on a component (app.js, the component host): told when the draft is replaced, and when a component's preview is
  // changed here other than by the canvas (Preview markup, the model), so its steps end there (canvas-ds-edit-spec.md §5).
  const resets = new Set(), changes = new Set(), changing = new Set();
  const previewChanged = (name, by) => { for (const fn of changes) fn(s.id, name, by); };
  // Just before Preview markup or the model changes (or removes) a component: the canvas writes a text being typed on it into the
  // draft first, so it can be carried onto the new version or said, never dropped (F6).
  const previewChanging = (name, by) => { for (const fn of changing) fn(s.id, name, by); };
  const parse = (text) => new DOMParser().parseFromString(text, "text/html");
  /** The components whose main a save would change (§6.1, §6.2): mainOf before against after. */
  const mainsMoved = () => s.draft.components.filter((c) => { const old = s.data.components.find((x) => x.name === c.name); return !c.isNew && old && c.preview !== (old.preview || "") && mainChanged(old.preview || "", c.preview, c.rootClass || old.rootClass || "", parse); }).map((c) => c.name);
  /** Previews a save would send that can't be saved (§6.3), in the change list's order: [{ name, why }]. */
  const refusedPreviews = (files) => Object.entries(files).map(([p, text]) => [/^project\/components\/([^/]+)\/preview\.html$/.exec(p)?.[1], text]).filter(([name]) => name)
    .map(([name, text]) => ({ name, why: previewRefused(text, roundCheck(text, { allowShellScript: false })) })).filter((x) => x.why);
  const touch = () => { if (!s.dirty) { s.dirty = true; paintBar(); deps.state?.(); } };

  // ── What is sent on Save: only the files that differ from what was read.
  function changedFiles() {
    const d = s.draft, was = s.data, files = {};
    const tokens = clone(d.tokens), list = themes();
    for (const key of Object.keys(tokens)) {
      if (!THEMED.has(key) || !Array.isArray(tokens[key]?.tokens)) continue;
      // One theme: a value is written as a plain string again, as it was read.
      if (list.length < 2) for (const t of tokens[key].tokens) if (t && t.value && typeof t.value === "object") t.value = t.value[list[0] || "light"] ?? Object.values(t.value)[0] ?? "";
    }
    const tokensText = JSON.stringify(tokens, null, 2) + "\n";
    if (JSON.stringify(tokens) !== JSON.stringify(was.tokens || {})) files["project/tokens.json"] = tokensText;
    if (d.readme !== (was.readme || "")) files["project/README.md"] = d.readme;
    for (const doc of d.docs) if (doc.text !== ((was.docs || []).find((x) => x.file === doc.file)?.text ?? "")) files[`project/${doc.file}`] = doc.text;
    if (d.bundleCss !== (was.bundleCss ?? "")) files["project/components/bundle.css"] = d.bundleCss;
    const rootClasses = {};
    for (const c of d.components) {
      const old = was.components.find((x) => x.name === c.name);
      if (c.readme !== (old?.readme || "")) files[`project/components/${c.name}/README.md`] = c.readme;
      if (c.preview !== (old?.preview || "")) files[`project/components/${c.name}/preview.html`] = c.preview;
      if (c.rootClass !== (old?.rootClass || "")) rootClasses[c.name] = c.rootClass;
    }
    return { files, rootClasses, remove: d.removed.slice(), release: d.release !== (was.release || "") ? d.release : null };
  }
  /** Delete it from Baker: asked twice, since a click is easy. Its files are set aside in the design systems folder, not destroyed. */
  async function remove() {
    // Asked in a dialog that says what follows; one that files use needs its name typed (delete-system.js).
    const out = await askDeleteSystem({ h, post, refusal, withReason: deps.withReason, notify, system: { id: s.id, name: s.data.name, usedBy: s.data.usedBy, usedIn: s.data.usedIn } });
    if (!out) return;
    const name = s.data.name, id = s.id;
    await deps.changed();
    deps.gone?.(id);
    notify(deletedWords({ name, files: out.files }));
  }
  /** A copy to change in Baker, under the next free name; it opens when it is made. */
  async function copy() {
    for (const tail of ["copy", "copy 2", "copy 3", "copy 4", "copy 5"]) {
      let res;
      try { res = await post("/api/system/copy", { id: s.id, name: `${s.data.name} ${tail}`.slice(0, 60) }); }
      catch { return notify("The copy could not be made: Claudesign did not answer. Check that it is still running."); }
      if (res.status === 409) continue;
      if (!res.ok) return notify(`The copy could not be made: ${await refusal(res)}`);
      const out = await res.json();
      await deps.changed();
      notify(`${out.name} is a copy you can change here.`);
      return deps.openSystem ? deps.openSystem(out.created) : open(out.created); // the copy has its own tab
    }
    notify("The copy could not be made: there are already five copies. Rename or remove one first.");
  }
  /** Write the draft. Resolves with why it could not be, or "" when it was saved (or there was nothing to save). */
  async function write() {
    const { files, rootClasses, remove, release } = changedFiles();
    if (!Object.keys(files).length && !Object.keys(rootClasses).length && !remove.length && release == null) { s.dirty = false; deps.state?.(); paintBar(); return ""; }
    const refused = refusedPreviews(files);
    if (refused.length) return { whole: refusedSaid(refused) }; // said whole: it starts with what didn't happen (§6.3)
    const base = Object.fromEntries(Object.keys(files).filter((p) => p in s.data.stamps).map((p) => [p, s.data.stamps[p]]));
    const stay = s.data.usedBy ? filesStay(mainsMoved(), "toast") : ""; // read before the draft is replaced (§6.2)
    let res;
    try { res = await post("/api/system/save", { id: s.id, note: s.draft.note.trim(), release: release ?? "", files, base, rootClasses, remove }); }
    catch { return "Claudesign did not answer. Check that it is still running."; }
    if (!res.ok) return await refusal(res);
    const out = await res.json(), tab = s.tab, component = s.component;
    await deps.changed();
    await open(s.id, "save");
    if (s) { s.tab = tab; s.component = component; paint(); }
    notify(`Saved: ${out.written.length ? out.written.length + (out.written.length === 1 ? " file" : " files") : "the change"}. ${out.note}${stay ? " " + stay : ""}`);
    return "";
  }
  /** What the draft changes, in words, for the Save dialog. */
  function changeList() {
    const { files, rootClasses, remove, release } = changedFiles(), out = [], moved = mainsMoved();
    for (const p of Object.keys(files)) {
      const c = p.match(/^project\/components\/([^/]+)\/(README\.md|preview\.html)$/);
      out.push(p === "project/tokens.json" ? "Tokens" : p === "project/README.md" ? "README" : p === "project/components/bundle.css" ? "Stylesheet" : c ? (c[2] === "README.md" ? `${c[1]}: guidelines` : previewLine(c[1], moved.includes(c[1]))) : p.replace(/^project\//, ""));
    }
    for (const n of Object.keys(rootClasses)) out.push(`${n}: its class`);
    for (const n of remove) out.push(`${n} removed`);
    if (release != null) out.push(`Release ${release || "cleared"}`);
    return [...new Set(out)];
  }
  /** One dialog for saving (owner, 2026-12-02): the change log is written in it. Asked on Save, and when the tab is closed with the
   *  draft unsaved: then it says so and also offers to close without saving. Resolves "saved", "discarded" or null (kept open).
   *  While it is open, asking again gets the same answer: one dialog, never a second over it (a folder change asks each system to save). */
  let asking = null; // the Save dialog open now: { closing, answer }
  function askSave({ closing = false } = {}) {
    if (asking) return asking.answer;
    if (!s) return Promise.resolve(null); // still being read: nothing of it can be unsaved
    const answer = new Promise((resolve) => {
      const list = changeList(), id = s.id, name = s.data.name, stay = s.data.usedBy ? filesStay(mainsMoved(), "dialog") : "";
      const log = h("textarea", { id: "sys-save-note", rows: "3", maxlength: "280", "aria-label": "What changed", placeholder: "What changed, in a line. It is kept in the design system's history." });
      log.value = s.draft.note; log.addEventListener("input", () => { s.draft.note = log.value; });
      const error = h("p", { class: "error", role: "alert", hidden: true });
      const go = h("button", { type: "submit", class: "primary", id: "sys-save-confirm" }, closing && deps.tabOpen?.() !== false ? "Save and close" : "Save"); // a quit may ask for one whose tab is closed
      const dialog = h("dialog", { id: "sys-save-dialog", "aria-label": closing ? `${name} has unsaved changes` : `Save changes to ${name}` });
      let out = null;
      const form = h("form", { method: "dialog", onsubmit: (e) => {
        e.preventDefault();
        whileBusy(go, async () => { // a second press while it is saved does nothing
          error.hidden = true;
          const why = await write();
          if (why) { error.textContent = typeof why === "object" ? why.whole : `It could not be saved: ${why}`; error.hidden = false; return; }
          out = "saved"; dialog.close();
        }, "Saving…");
      } },
        h("h2", {}, closing ? `Save the changes to “${name}”?` : `Save changes to “${name}”`),
        closing && h("p", { class: "hint" }, "They aren’t saved yet. If you don’t save them, they are lost."),
        list.length > 0 && h("div", { class: "save-changes" }, h("span", {}, list.length === 1 ? "1 change" : `${list.length} changes`), h("p", {}, list.slice(0, 12).join(" · ") + (list.length > 12 ? ` · and ${list.length - 12} more` : ""))),
        !list.length && h("p", { class: "hint", id: "sys-save-same" }, "Nothing differs from the last save."), // an undo back to what was read: Save writes nothing (§6.1)
        stay && h("p", { class: "hint", id: "sys-save-stay" }, stay),
        h("label", { class: "field" }, h("span", {}, "Change log"), log),
        error,
        h("div", { class: "buttons" },
          closing && h("button", { type: "button", class: "danger quiet", id: "sys-save-discard", onclick: () => { out = "discarded"; dialog.close(); } }, "Don’t save"),
          h("span", { class: "spacer" }),
          h("button", { type: "button", id: "sys-save-cancel", onclick: () => dialog.close() }, "Cancel"), go));
      dialog.append(form);
      dialog.addEventListener("close", () => {
        dialog.remove(); asking = null;
        resolve(out); // first, whatever follows: an answer never given would hold every later quit
        if (out === "discarded" && ask.busy) reopen(id, "discard"); // its request goes on with the tab closed: what isn't saved goes now, before the answer lands (send)
      });
      document.body.append(dialog);
      dialog.showModal();
      log.focus(); log.select();
    });
    asking = { closing, answer };
    return answer;
  }
  /** Save, through the same dialog. Resolves "saved" or null (cancelled). A dialog already open for closing the tab answers this
   *  too: "Don't save" there is not a save, so it is null. */
  const save = () => (asking?.closing ? asking.answer.then((out) => (out === "saved" ? "saved" : null)) : askSave());

  // ── Changing it by prompt
  // The model answers with a list of changes. They go into the draft, like changes made by hand:
  // each tab shows them, Discard takes them back, and nothing is written until Save.
  const RESERVED = new Set(["type", "name", "version", "meta"]);
  function applyChange(c) {
    const d = s.draft, did = [], missed = [];
    for (const raw of c.addThemes) {
      const id = raw.toLowerCase();
      if (!/^[a-z0-9][a-z0-9_.-]{0,29}$/.test(id) || themes().includes(id)) continue;
      const color = (d.tokens.color ||= { themes: [], tokens: [] });
      if (!(color.themes ||= []).length) color.themes.push({ id: "light", name: "Light" });
      color.themes.push({ id, name: id[0].toUpperCase() + id.slice(1) });
      did.push(`Theme ${id} added`);
    }
    for (const t of c.tokens) {
      const key = t.family.trim().toLowerCase(), name = t.name.trim().replace(/^--/, "");
      if (!/^[a-z][a-z0-9]{0,29}$/.test(key) || RESERVED.has(key) || key in Object.prototype || !name) continue; /* never a name every object already has */
      if (!Object.hasOwn(d.tokens, key)) d.tokens[key] = { tokens: [] };
      if (!d.tokens[key] || typeof d.tokens[key] !== "object") continue;
      const list = (d.tokens[key].tokens ||= []);
      if (!Array.isArray(list)) continue;
      const i = list.findIndex((x) => x && x.name === name);
      if (t.remove) { if (i >= 0) { list.splice(i, 1); did.push(`${name} removed`); } else missed.push(`${name} was to be removed, and is not there`); continue; }
      let value;
      if (THEMED.has(key)) {
        value = i >= 0 && list[i].value && typeof list[i].value === "object" ? { ...list[i].value } : {};
        for (const v of t.values) value[themes().includes(v.theme) ? v.theme : themes()[0] || "light"] = v.value;
      } else value = t.values[0]?.value ?? (i >= 0 ? list[i].value : "");
      if (i >= 0) { list[i].value = value; if (t.usage) list[i].usage = t.usage; did.push(`${name} changed`); }
      else { list.push({ name, value, usage: t.usage }); did.push(`${name} added`); }
    }
    for (const st of c.styles) {
      const name = st.name.trim();
      if (!name) continue;
      const type = (d.tokens.type ||= { fonts: [], families: {}, groups: [] });
      type.families ||= {}; type.groups ||= [];
      let g = type.groups.find((x) => String(x.name || "").toLowerCase() === st.group.trim().toLowerCase()) || (!st.group.trim() && type.groups[0]);
      if (!g) {
        if (st.remove) continue;
        if (!Object.keys(type.families).length) type.families.sans = "system-ui, sans-serif";
        type.groups.push(g = { name: st.group.trim() || "Text", family: Object.keys(type.families)[0], styles: [] });
      }
      const list = (g.styles ||= []), i = list.findIndex((x) => x && x.name === name);
      if (st.remove) { if (i >= 0) { list.splice(i, 1); did.push(`Text style ${name} removed`); } continue; }
      const next = i >= 0 ? list[i] : { name, fontSize: "16px", lineHeight: "24px", fontWeight: 400, usage: "" };
      if (st.fontSize) next.fontSize = st.fontSize;
      if (st.lineHeight) next.lineHeight = st.lineHeight;
      if (st.fontWeight) next.fontWeight = /^\d+$/.test(st.fontWeight) ? Number(st.fontWeight) : st.fontWeight;
      if (st.usage) next.usage = st.usage;
      if (i < 0) list.push(next);
      did.push(`Text style ${name} ${i >= 0 ? "changed" : "added"}`);
    }
    for (const raw of c.removeComponents) {
      const i = d.components.findIndex((x) => x.name === raw);
      if (i < 0) { missed.push(`${raw} was to be removed, and is not there`); continue; }
      previewChanging(raw, "model");
      if (!d.components[i].isNew) d.removed.push(raw);
      d.components.splice(i, 1);
      previewChanged(raw, "model"); // the canvas on it goes to the gallery (app.js, hostReset)
      did.push(`Component ${raw} removed`);
    }
    for (const m of c.components) {
      const name = m.name.trim(), old = d.components.find((x) => x.name === name);
      if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(name) || name === "Cover") { missed.push(`A component named "${name.slice(0, 40)}" can't be made: letters and digits only`); continue; }
      if (old) {
        if (m.rootClass.trim()) old.rootClass = m.rootClass.trim();
        if (m.readme) old.readme = m.readme;
        if (m.preview && m.preview !== old.preview) { previewChanging(name, "model"); old.preview = m.preview; previewChanged(name, "model"); }
        did.push(`Component ${name} changed`);
      } else {
        d.components.push({ name, rootClass: m.rootClass.trim(), isNew: true, readme: m.readme || `# ${name}\n`, preview: m.preview || `<!doctype html>\n<html lang="en">\n<body>\n<div>${name}</div>\n</body>\n</html>\n` });
        d.removed = d.removed.filter((n) => n !== name);
        did.push(`Component ${name} added`);
      }
      s.component = name;
    }
    let edits = 0;
    for (const e of c.cssEdits) {
      const at = d.bundleCss.indexOf(e.find);
      if (at < 0) { missed.push("A change to the stylesheet did not find the rule it was for"); continue; }
      d.bundleCss = d.bundleCss.slice(0, at) + e.replace + d.bundleCss.slice(at + e.find.length);
      edits++;
    }
    if (c.cssAppend.trim()) { d.bundleCss = (d.bundleCss.trimEnd() ? d.bundleCss.trimEnd() + "\n\n" : "") + c.cssAppend.trim() + "\n"; edits++; }
    if (edits) did.push("Stylesheet changed");
    if (c.readme.trim() && c.readme !== d.readme) { d.readme = c.readme; did.push("README changed"); }
    if (did.length && c.note) {
      if (!d.note.trim()) d.note = d.modelNote = c.note;
      else if (d.note === d.modelNote && !d.note.includes(c.note)) d.note = d.modelNote = `${d.note}; ${c.note}`.slice(0, 280);
    }
    return { did, missed };
  }
  async function send() {
    const typed = ask.text.trim();
    if (!typed || ask.busy || !editable() || offWhy() || web?.reading() || ask.unread) return; // a reason holds: nothing is sent, nothing said; the line and Send's tooltip say why (C3 §1.3; a page reading, spec-add-a-page.md §6)
    // An answer to the model's question goes back with the question, so it knows what is being answered.
    const prompt = ask.open ? capChain(ask.open.request, `\n\nYou asked: ${ask.open.questions.join(" ")}\n\nAnswer: ${typed}`) : typed.slice(0, PROMPT_CAP);
    const stopper = new AbortController(), id = s.id, d = s.draft;
    const reply = { role: "model", pending: true, since: Date.now() };
    // An answer's conversation stops before the request its question is about: the prompt's framing carries it (send once).
    const until = ask.open ? (ask.thread.includes(ask.from) ? ask.from : chainStart()) : null;
    const files = ask.files.splice(0), pages = web ? web.take() : null, said = saidBefore(until); // read before this message joins the thread
    const you = { role: "you", text: typed, files: files.map((f) => f.name), ...(pages?.shown.length ? { pages: pages.shown } : {}), ...(web ? web.said(pages) : {}) };
    if (!ask.open) ask.from = you;
    let landing = false; // its changes are going into the draft
    let answered = false; // the model's answer was read: anything else (refused, not reached, stopped) leaves the pair unsent
    ask.thread.push(you, reply);
    ask.busy = { since: Date.now(), stop: () => stopper.abort() };
    ask.text = "";
    chatFollow = true; // the designer's own message: the chat goes to its end
    paintChat();
    const done = (fields, how = "failed") => { ask.busy = null; Object.assign(reply, { pending: false, worked: Date.now() - reply.since }, fields); if (!answered) you.unsent = reply.unsent = true; paintChat(); keepChat(); deps.ended?.(how); }; // every answer, or why there is none, is kept, with the request's own time (§2.6); how: what app.js says of it when this system isn't in front
    let res;
    const turn = deps.turn?.(stopper.signal); // a drop on its canvas still being written: the draft is read after it
    try {
      res = await post("/api/system/ask", { ...(turn && (await turn)), id, prompt, ...(files.length ? { attachments: files } : {}), ...(web ? web.body(pages) : {}), ...(said.length ? { conversation: said } : {}), draft: { tokens: d.tokens, readme: d.readme, bundleCss: d.bundleCss,
        components: d.components.map((c) => ({ name: c.name, rootClass: c.rootClass, readme: c.readme, preview: c.preview })) } }, stopper.signal, (p) => { if (takeProgress(reply, p) && reply.pending) paintChat(); });
    } catch (e) { ask.text = typed; ask.files.push(...files); web?.restore(pages); return done({ error: e.name === "AbortError" ? "Stopped. Nothing was changed." : "The model could not be asked: Claudesign did not answer. Check that it is still running." }, e.name === "AbortError" ? "stopped" : "failed"); }
    if (!res.ok) { ask.text = typed; ask.files.push(...files); web?.restore(pages); return done({ error: `The model could not be asked: ${await refusal(res)}` }); } // its files and pages back with its words, as on no answer (F6)
    try {
      const out = await res.json();
      answered = true; // an answer that can't be used afterwards may already have reached the draft: it stays in the conversation
      // A Save dialog open now is answered first: what it lists is what is saved, or thrown away (D5). The closing it was asked for goes
      // next, in a task of its own, so the tab's editor is kept before the answer is in (app.js closeTab). It works until then: a quit is refused.
      // A read under way (Discard, an update) ends first too: until then there is no draft, or one about to be replaced.
      const settled = async () => { for (let read; asking || readAsked !== read;) {
        if (asking) { await asking.answer; await new Promise((go) => setTimeout(go)); } else { read = readAsked; await read; }
      } };
      await settled();
      // Its tab closed, the system may have become read-only elsewhere with nothing here to say so: asked before the answer lands in a
      // draft that couldn't be saved. Not reached: it lands, and the save says why.
      let now = null;
      if (deps.tabOpen?.() === false) {
        now = await deps.getJson(`/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
        await settled(); // answered or not: opened again meanwhile, it may be asking to save, or being read
      }
      if (s && (!editable() || now?.editable === false)) return done({ error: "The model’s answer wasn’t used: this design system became read-only while it worked." }, "readOnly"); // its draft can't be saved: nothing is put in it
      landing = true;
      const { did, missed } = applyChange(out.change);
      ask.open = out.change.questions.length ? { request: prompt, questions: out.change.questions } : null;
      const meta = usedBy(out);
      if (did.length) { s.dirty = true; deps.state?.(); }
      paint();
      done({ summary: out.change.summary, did, missed, questions: out.change.questions, meta }, out.change.questions.length ? "asked" : did.length ? "unsaved" : "ready");
    } catch {
      if (s && landing) { s.dirty = true; deps.state?.(); } // part of it may be in the draft: unsaved, so a close, a quit and a re-read ask
      done({ error: s ? "The model’s answer couldn’t be used. Look through the draft before you save." : "The model’s answer couldn’t be used: this design system couldn’t be read." }); // never left running (F15), so it ends before the page is drawn again: what of it reached the draft is there to see
      if (s) paint();
    }
  }
  /** The request sent with an answer, within the server's 2,000 characters (dev-server.mjs SYSTEM_ASK.prompt), the newest kept
   *. It was cut from its end, so a long chain lost its newest
   *  answer first. Now the original request (the head) stays, the oldest “You asked / Answer” pairs go first, and the newest pair
   *  (this answer and the questions it answers) stays whole. A head that leaves it no room keeps its start; a newest pair that
   *  alone is over the cap keeps its end, where the answer is. Under the cap, the text is exactly as before. */
  function capChain(request, newest) {
    const SEP = "\n\nYou asked: ";
    const [head, ...older] = request.split(SEP);
    return chainWithin(head, older.map((p) => SEP + p), newest, PROMPT_CAP).text;
  }
  /** What was said before a request, for the model: the thread as the chat
   *  shows it, oldest first, in the shape the server reads (dev-server.mjs, talkOf): what was asked; what came back, its words
   *  (or why there were none), what it did as steps and what it missed or asked as notes. The server cuts it to the design
   *  system's size (TALK.system) and takes code out of it; these bounds are only what it takes at all. */
  // Each turn once, and only turns the model answered: a pair marked unsent (its request
  // was refused, never reached the model, or was stopped before an answer) is left out, and the chat still shows it (F6). until:
  // a "you" turn the list stops before, the open question's request, which the answer's framing carries. The mark never goes to
  // the model: each turn is built here from known keys only, and the server refuses a key it doesn't know (talkOf).
  function saidBefore(until = null) {
    const cut = (v, n) => String(v ?? "").slice(0, n), lines = (v) => (Array.isArray(v) ? v.filter((t) => typeof t === "string" && t.trim()) : []);
    const end = until ? ask.thread.indexOf(until) : -1;
    return (end >= 0 ? ask.thread.slice(0, end) : ask.thread).filter((m) => !m.unsent && !m.pending && (m.role === "you" || m.role === "model") && m.kind !== "research").slice(-13).map((m) => { // one more than the server keeps, so it can say what it left out (M-2); a web search’s answer reaches a model only by Add to request (spec-web-research.md §6)
      if (m.role === "you") return { role: "you", text: cut(m.text, 20000) };
      if (m.error) return { role: "model", text: cut(m.error, 20000) };
      const steps = lines(m.did).slice(0, 60).map((t) => ({ label: cut(t, 300), status: "done" })), notes = [...lines(m.missed), ...lines(m.questions)].slice(0, 60).map((t) => cut(t, 4000));
      return { role: "model", text: cut(m.summary, 20000), ...(steps.length && { steps }), ...(notes.length && { notes }) };
    });
  }
  /** The "you" turn that began the open question's chain, for a chat read back from disk (ask.from lives only with the page): back
   *  from the end over answered pairs whose answer asked a question. Null when there is none: the conversation is then whole. */
  function chainStart() {
    const list = ask.thread.filter((m) => !m.unsent && !m.pending && m.kind !== "research");
    let from = null;
    for (let i = list.length - 1; i > 0; i -= 2) {
      const you = list[i - 1], reply = list[i];
      if (you.role !== "you" || reply.role !== "model" || !reply.questions?.length) break;
      from = you;
    }
    return from;
  }
  /** A message in its saved form, with its id (made once, the first time it is kept; never in what a model is given: saidBefore). */
  const itemOf = (m) => ({ id: (m.id ||= newId()), ...(m.kind === "research" ? web.kept(m) : m.role === "you" ? { role: "you", text: m.text, files: m.files || [], ...(m.pages?.length ? { pages: m.pages } : {}), ...(m.research?.length ? { research: m.research } : {}), ...(m.unsent === true ? { unsent: true } : {}) } : { role: "model", summary: m.summary || "", did: m.did || [], missed: m.missed || [], questions: m.questions || [], meta: m.meta || "", ...(m.reads?.length ? { reads: m.reads } : {}), ...(m.steps?.length ? { steps: m.steps } : {}), ...(Number.isFinite(m.worked) ? { worked: m.worked } : {}), ...(m.error ? { error: m.error } : {}), ...(typeof m.warning === "string" && m.warning ? { warning: m.warning } : {}), ...(m.unsent === true ? { unsent: true } : {}) }) });
  /** The conversation to the server, as the chat shows it: what was asked and what came back, only what changed (chat-save.js).
   *  The chat is its own system's (ask.of), even when another one was opened while it worked. `go`: false puts it in the outbox
   *  only (the page going, the quit's flush). */
  function keepChat(go = true) {
    const id = ask.of || s?.id;
    if (!id || !deps.chats || ask.unread) return; // a conversation that couldn't be read is kept as it is on disk
    const key = `ds:${id}`, title = s?.id === id ? s.data.name : "";
    if (deps.chats.want(key, { url: "/api/system/chat", base: { id, open: ask.open }, title, system: true, reread: () => chatReread(id) }, ask.thread.filter((m) => !m.pending).map(itemOf)) && go) deps.chats.go(key);
  }
  /** Another window wrote this system's chat: its messages join this one where the server put them. */
  async function chatReread(id) {
    const was = await deps.getJson(`/api/system/chat?id=${encodeURIComponent(id)}`);
    if (ask.of !== id) return;
    const messages = Array.isArray(was?.messages) ? was.messages : [];
    if (deps.chats.took(`ds:${id}`, ask.thread, messages, was.rev, itemOf)) paintChat();
  }
  // ── Works offline (C3 §1): the reason a request can't go, in the spacer's place under the text box, with Model's way on after
  // it, and Send off (aria-disabled, never disabled: it keeps the keyboard and its tooltip). The text box and Attach stay on: a
  // request written offline is a draft (M2). Read-only keeps its own words; a view link has no chat.
  const offWhy = () => (s && editable() && !deps.viewing && deps.reason?.()) || null;
  /** Send, the line and its action, in place: the text box, its draft and caret are never rebuilt (C3 §5). */
  function paintReady() {
    const go = side.querySelector("#sys-send"), line = side.querySelector("#sys-ready"), act = side.querySelector("#sys-act");
    if (!go || !line || !act) return;
    const why = offWhy(), reading = (!why && !ask.busy && web?.readingWords()) || null; // a page or a site still being read (spec-add-a-page.md §6, spec-add-website.md §3.3)
    // The “+”'s words follow the model state (“a website” only when sites are on, spec-add-website.md §1), unless a reason holds it off.
    const plus = web && side.querySelector("#sys-attach"); if (plus && plus.getAttribute("aria-disabled") !== "true" && plus.title !== web.button.sysTitle) plus.title = web.button.sysTitle;
    if (!ask.busy) { // busy: Send is Stop, and the reason never replaces it
      const unread = !why && !reading && ask.unread ? UNREAD_SEND(ask.unread) : null; // off, with its reason, as for the others (F7)
      go.disabled = why || reading || unread ? false : !ask.text.trim() || !editable(); // the reason wins over an empty text box
      go.title = why ? sayFor(why.key, why) : reading ? reading.title : unread || "Send (Enter)";
      if (unread) { go.setAttribute("aria-disabled", "true"); go.removeAttribute("aria-describedby"); } else if (why || reading) { go.setAttribute("aria-disabled", "true"); go.setAttribute("aria-describedby", "sys-ready"); } else { go.removeAttribute("aria-disabled"); go.removeAttribute("aria-describedby"); }
    }
    // pasted: why links of a paste went in as text (review-links-in-chat.md (c)). It wins over a standing reason while it lives, then
    // the reason's line comes back; Send's title keeps the reason (spec-add-website.md, addendum 6 (b)), as in the file's chat.
    const w = why ? wordsFor(why.key, why) : null, pasted = web?.note() || null, text = pasted?.line || w?.line || reading?.line || "";
    if (line.textContent !== text) line.textContent = text;
    if (pasted) line.title = pasted.title; else if (why) line.title = sayFor(why.key, why); else if (reading) line.title = reading.title; else line.removeAttribute("title"); // the whole, when it's cut (V2)
    const label = w && w.action !== "none" ? w.label : null;
    if (act.getAttribute("aria-busy") !== "true") { // busy: whileBusy holds it, with its label
      const leaving = !label && document.activeElement === act, was = act.hidden;
      act.hidden = !label;
      if (label) { if (act.textContent !== label) act.textContent = label; act.title = w.todo || ""; act.dataset.action = w.action; }
      if (leaving) side.querySelector("#sys-prompt")?.focus({ preventScroll: true }); // its button left with the keyboard on it
      if (was !== act.hidden || (label && act.textContent !== act.dataset.fitted)) { act.dataset.fitted = act.textContent; deps.fitPicker?.(); } // the picker is fitted to the room the button leaves it
    }
  }
  // The chat: what was asked and what the model did, oldest first, with the prompt under it.
  function paintChat() {
    if (!s) return side.replaceChildren();
    const last = ask.thread.findLast((m) => m.role === "model");
    const list = h("div", { class: "sys-thread chat-scroll" }, ...(ask.thread.length ? ask.thread.map((m) => {
      if (m.kind === "research") return web ? web.message(m) : null; // a web search: its block, its card (spec-web-research.md §7)
      if (m.role === "you") return h("div", { class: "msg you" }, (m.files?.length > 0 || m.pages?.length > 0 || m.research?.length > 0) && h("div", { class: "ctx" }, ...(m.files || []).map((n) => h("span", { class: "file" }, icon("doc"), h("span", { class: "name" }, n))), ...(m.pages?.length && web ? web.pills(m.pages) : []), ...(web ? web.researchPills(m.research) : [])), h("div", { class: "bubble" }, h("p", {}, m.text)), m.text && kit.copyRow(m.text, notify, true));
      // At work: as in the file's chat. The send button stops it.
      if (m.pending) return h("div", { class: "msg model pending", id: "sys-working" }, kit.block(m, "Working…"));
      const warning = typeof m.warning === "string" && m.warning && h("p", { class: "meta note" }, m.warning); // M-1 (F6): the model may have read only part of this request; once, under its answer
      if (m.error) return h("div", { class: "msg model error", id: m === last ? "sys-answer" : null, role: "alert" }, h("p", {}, m.error), warning);
      return h("div", { class: "msg model", id: m === last ? "sys-answer" : null },
        kit.block(m), // the reads first, then the answer, its did list the results (canvas-progress-block-ux.md §2.8)
        m.summary && Object.assign(markdown(m.summary), { className: "md said" }),
        m.summary && kit.copyRow(m.summary, notify),
        m.did.length ? h("ul", { class: "sys-did" }, ...m.did.slice(0, 14).map((t) => h("li", {}, t)), m.did.length > 14 && h("li", {}, `and ${m.did.length - 14} more`)) : !m.questions.length && h("p", { class: "meta" }, "Nothing was changed."),
        ...m.missed.map((t) => h("p", { class: "missed" }, t)),
        ...m.questions.map((q) => h("p", { class: "question" }, q)),
        m.did.length > 0 && h("p", { class: "meta note" }, "In the draft: look through the tabs, then Save changes or Discard."),
        warning,
        h("div", { class: "foot" }, (m.meta || m.worked >= 1000) && kit.runNote(m.meta, { worked: m.worked })));
    }) : ask.unread ? [h("strong", { class: "sys-start" }, UNREAD_TITLE(ask.unread)), h("p", { class: "empty" }, ask.unread.kept ? `It was kept as it is. ${ask.unread.why}` : ask.unread.why)]
      : [h("strong", { class: "sys-start" }, editable() ? "What should change in this design system?" : "Read-only"), h("p", { class: "empty" }, editable() ? "Say what to change in this design system: add a dark theme, make a Chip component, tighten the spacing scale. The model answers here." : `This design system is read-only: ${s.data.why}.`),
          editable() && h("p", { class: "empty" }, "Its changes land in the draft. Nothing is written until you save.")]));
    const field = h("textarea", { id: "sys-prompt", rows: "2", maxlength: "2000", spellcheck: "false", disabled: !!ask.busy || !editable(), "aria-label": "Describe a change to this design system",
      title: "Enter sends, Shift+Enter starts a new line", placeholder: ask.open ? "Answer the question…" : "Describe a change…" });
    field.value = ask.text;
    // While the model works the send button stops it, as in the file's chat: one place for both.
    const go = ask.busy ? h("button", { type: "button", id: "sys-send", class: "stop", title: "Stop", onclick: () => { if (ask.busy && Date.now() - ask.busy.since >= SECOND_PRESS) ask.busy.stop(); } }, icon("stop"), h("span", { class: "sr" }, "Stop"))
      : h("button", { type: "submit", id: "sys-send", onclick: (e) => { if (!realPress(e)) e.preventDefault(); }, disabled: !ask.text.trim() || !editable(), title: "Send (Enter)" }, icon("send"), h("span", { class: "sr" }, "Send"));
    const grow = () => { field.style.height = "auto"; field.style.height = Math.min(field.scrollHeight, 160) + "px"; };
    field.addEventListener("input", () => { ask.text = field.value; paintReady(); grow(); });
    field.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if (realPress(e)) send(); } });
    const pick = side.isConnected ? deps.modelPicker?.() : null; // the model picker, while this chat is the one on screen
    // Documents, pictures and code go with a request, as with a file's (owner, 2026-12-02): to study, and build the system from.
    const take = async (list) => { if (!list.length || !editable()) return; await deps.takeFiles?.(list, ask.files); paintChat(); side.querySelector("#sys-prompt")?.focus(); };
    const chooser = h("input", { type: "file", hidden: true, multiple: true, id: "sys-file", onchange: (e) => { take([...e.target.files]); e.target.value = ""; } });
    // The “+” (§1.1): off while a request runs or the system is read-only, aria-disabled with the reason in its tooltip (F7).
    const addOff = ask.busy ? sayFor("busy-here") : !editable() ? (s.data.why ? `This design system is read-only: ${s.data.why}.` : "This design system is read-only.") : null;
    const ADD = web?.button;
    const attachButton = web ? h("button", { type: "button", class: "tool", id: "sys-attach", "aria-disabled": addOff ? "true" : null, title: addOff || ADD.sysTitle, "aria-label": ADD.sysLabel }, icon(ADD.icon))
      : h("button", { type: "button", class: "tool", id: "sys-attach", disabled: !!ask.busy || !editable(), title: "Attach documents (PDF, Word, Excel…), pictures or code for the model to study", "aria-label": "Attach documents, pictures or code", onclick: () => chooser.click() }, icon("attach"));
    web?.bindButton(attachButton);
    const pageChips = web ? web.chips() : [];
    const chips = (ask.files.length > 0 || pageChips.length > 0) && h("div", { class: "files", id: "sys-files", "aria-label": web ? ADD.files : "Attached files" }, ...ask.files.map((f, i) => h("span", { class: "file" }, icon(f.kind === "image" ? "image" : "doc", { size: 14 }), h("span", { class: "name" }, f.name),
      h("button", { type: "button", "aria-label": `Remove ${f.name}`, title: "Remove", onclick: () => { ask.files.splice(i, 1); paintChat(); } }, icon("close", { size: 12 })))), ...pageChips);
    web?.bindText(field); // a paste of nothing but links becomes page chips (review-links-in-chat.md (c)), on each box drawn
    field.addEventListener("paste", (e) => { const got = [...(e.clipboardData?.files || [])]; if (got.length) { e.preventDefault(); take(got); } });
    const form = h("form", { class: "sys-prompt", autocomplete: "off", onsubmit: (e) => { e.preventDefault(); send(); },
      // A system that can only be viewed leaves the drag alone: the window's listener (dashboard.js) says why, with the not-allowed pointer.
      ondragover: (e) => { if (e.dataTransfer?.types.includes("Files") && editable()) { e.preventDefault(); form.classList.add("drop"); } }, ondragleave: () => form.classList.remove("drop"),
      ondrop: (e) => { if (!editable()) return; e.preventDefault(); form.classList.remove("drop"); take([...(e.dataTransfer?.files || [])]); } },
      h("div", { class: "bar" }, chips || "", field, h("div", { class: "under" }, attachButton, chooser, pick,
        h("span", { class: "spacer", id: "sys-ready" }), // the reason's line, in the spacer's place: empty, it is the spacer, so Send keeps its x (C3 §1.1, §5)
        h("button", { type: "button", class: "quiet", id: "sys-act", hidden: true, onclick: (e) => { const b = e.currentTarget, a = b.dataset.action; if (a && b.getAttribute("aria-busy") !== "true") whileBusy(b, async () => { await deps.openAction?.(a); }); } }),
        go)));
    // Headed as the file's chat is: its name, and what the model has cost in it so far.
    const spent = ask.thread.reduce((n, m) => n + (m.role === "model" && !m.pending ? Number(String(m.meta || "").split(" · ").find((p) => /^\$\d/.test(p))?.slice(1)) || 0 : 0), 0);
    const head = h("header", { class: "chat-head sys-chat-head" }, h("strong", {}, "Chat"), h("span", { class: "spacer" }), spent >= 0.005 && h("span", { class: "spent", title: "What the model has cost in this design system's chat so far" }, `$${spent.toFixed(2)}`));
    // The chat's one live region (§4) stays across a paint: it speaks when the work does and once when an answer arrives.
    for (const n of [...side.childNodes]) if (n !== live) n.remove();
    side.prepend(head, list, form);
    if (!live.isConnected) side.append(live);
    kit.tell(live, kit.speak(ask.thread));
    paintReady();
    const fresh = readOf !== s.id;
    if (fresh) { readOf = s.id; chatFollow = true; readAt = 0; }
    followList(list);
    list.style.scrollBehavior = "auto";
    list.scrollTop = fresh ? list.scrollHeight : readAt; // a new list starts where the last one was read, at once
    list.style.scrollBehavior = "";
    if (chatFollow) list.scrollTop = list.scrollHeight;
    if (list.clientHeight) readAt = list.scrollTop; // a chat not shown keeps where it was read
    grow();
  }

  // ── Small pieces
  const input = (value, set, attrs = {}) => h("input", { type: "text", value: value ?? "", spellcheck: "false", readonly: !editable(), ...attrs, oninput: (e) => { set(e.target.value); touch(); } });
  const area = (value, set, attrs = {}) => { const t = h("textarea", { spellcheck: "false", readonly: !editable(), ...attrs }); t.value = value ?? ""; t.addEventListener("input", () => { set(t.value); touch(); }); return t; };
  // A document or a stylesheet is shown to be read (formatted text, coloured code). Its source is one press away, and is
  // what opens for whoever last chose to edit: the choice is kept.
  const sourceOpen = () => { try { return localStorage.getItem("baker.docs") === "edit"; } catch { return false; } };
  const setSource = (on) => { try { localStorage.setItem("baker.docs", on ? "edit" : "read"); } catch {} paintBody(); };
  function reading(kind, value, set, attrs) {
    const edit = editable() && sourceOpen();
    const flip = editable() ? h("button", { type: "button", class: "quiet doc-flip", "data-flip": kind, onclick: () => setSource(!edit) }, edit ? "Done" : kind === "css" ? "Edit the code" : "Edit the text") : null;
    const facts = kind === "css" ? h("span", { class: "doc-facts" }, stylesFacts(value)) : null;
    return h("div", { class: "doc-box", "data-kind": kind, "data-mode": edit ? "edit" : "read" }, h("div", { class: "doc-bar" }, facts, h("span", { class: "spacer" }), flip),
      edit ? area(value, set, attrs) : kind === "css" ? styles(value) : markdown(value));
  }
  const drop = (label, run) => editable() && h("button", { type: "button", class: "drop-row", "aria-label": label, title: label, onclick: () => { run(); touch(); paintBody(); } }, icon("close", { size: 12 }));
  const add = (label, run) => editable() && h("button", { type: "button", class: "add-row", onclick: () => { run(); touch(); paintBody(); } }, icon("plus", { size: 12 }), label);
  const section = (title, ...kids) => h("section", { class: "sys-section" }, title && h("h2", {}, title), ...kids);

  /** A family of tokens: one row each. Themed families have a value per theme; colours also a swatch. */
  function tokenTable(key, { swatch = false, sample = null } = {}) {
    const list = family(key), th = THEMED.has(key) ? themes().length ? themes() : ["light"] : null;
    const cols = th ? th.length : 1;
    const head = h("div", { class: "tok-row head", style: `--cols:${cols}` }, h("span", {}, "Name"), ...(th ? th.map((id) => h("span", {}, id)) : [h("span", {}, "Value")]), h("span", {}, "What it is for"), h("span", {}));
    const rows = list.map((t, i) => {
      const cells = th ? th.map((id) => {
        const text = input(t.value?.[id], (v) => { (t.value ||= {})[id] = v; if (well) well.value = hex6(v); }, { "aria-label": `${t.name || "token"} in ${id}`, placeholder: id === th[0] ? "" : "as " + th[0] });
        const well = swatch && h("input", { type: "color", value: hex6(t.value?.[id]), disabled: !editable(), "aria-label": `${t.name || "token"} in ${id}, colour`, oninput: (e) => { (t.value ||= {})[id] = e.target.value; text.value = e.target.value; touch(); } });
        return h("span", { class: swatch ? "tok-color" : "" }, well, text);
      }) : [h("span", { class: sample ? "tok-sample" : "" }, sample && sample(t), input(t.value, (v) => { t.value = v; paintSamples(); }, { "aria-label": `Value of ${t.name || "token"}` }))];
      return h("div", { class: "tok-row", style: `--cols:${cols}`, "data-token": t.name || "" },
        input(t.name, (v) => { t.name = v; }, { "aria-label": "Token name", placeholder: "name" }), ...cells,
        input(t.usage, (v) => { t.usage = v; }, { "aria-label": `What ${t.name || "the token"} is for`, placeholder: "Where and when to use it" }),
        drop(`Remove ${t.name || "this token"}`, () => list.splice(i, 1)));
    });
    return h("div", { class: "tok-table", "data-family": key }, head, ...rows, !list.length && h("p", { class: "empty" }, "None yet."),
      add("Add a token", () => list.push({ name: "", value: th ? {} : "", usage: "" })));
  }
  // The little pictures beside spacing and radius values follow the field as it is typed.
  function paintSamples() {
    for (const row of node.querySelectorAll(".tok-sample")) {
      const v = row.querySelector("input").value.trim(), box = row.querySelector("i");
      if (!box) continue;
      const ok = CSS.supports("width", /^\d*\.?\d+$/.test(v) ? v + "px" : v);
      if (box.dataset.kind === "space") box.style.width = ok ? (/^\d*\.?\d+$/.test(v) ? v + "px" : v) : "0";
      else box.style.borderRadius = ok ? (/^\d*\.?\d+$/.test(v) ? v + "px" : v) : "0";
    }
  }
  const spaceSample = () => h("i", { class: "sample space", "data-kind": "space" });
  const radiusSample = () => h("i", { class: "sample radius", "data-kind": "radius" });

  // ── Tabs
  // ── Kept in step with its Claude artifact
  // A design system can name the artifact it comes from. Update fetches the artifact's files (Claude Code does, in a
  // window where the person approves the saving); what would change is shown here, and nothing changes until Apply.
  const sourceSaid = h("p", { class: "hint", id: "source-said", role: "status" });
  const request = async (url, body) => { try { const res = await post(url, body); return res.ok ? { data: await res.json() } : { why: await refusal(res) }; } catch { return { why: "Claudesign did not answer. Check that it is still running" }; } };
  // ── The publish being watched. A large design system goes to its artifact in
  // parts, one Claude Code window each, one after another, for up to half an hour. The page watches for as long as the
  // server says the publish is busy, with no count cap (the server ends a part whose window has gone), from the press or
  // from any drawing of the section that finds one going (the page reopened mid-run). One watch at a time. Its end draws
  // the section again in place, so the draft, the scroll and a focus put elsewhere meanwhile are kept.
  let watch = null; // { id, at, force, first, parts, resumed, mode, before, pending }: at is the press, 0 when found going
  let sourceNode = null; // the "Claude artifact" section as drawn now
  const clock = (ms) => { const n = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, "0")}`; };
  /** The status line: the words, then the time since the press, as Share's. Written again only when they change, so a
   *  screen reader hears each once; the clock is aria-hidden. */
  const say = (text, since = null) => {
    const shows = sourceSaid.querySelector(".source-since"), was = sourceSaid.firstChild?.nodeType === 3 ? sourceSaid.firstChild.nodeValue : "";
    if (was !== text || !!shows !== (since != null)) sourceSaid.replaceChildren(...(text ? [text] : []), ...(since != null ? [h("span", { class: "source-since", "aria-hidden": "true", "data-from": String(since) }, ` · ${clock(Date.now() - since)}`)] : []));
    else if (shows) shows.dataset.from = String(since);
  };
  /** What the status line says while a publish runs: the part it is at, of this run's parts, and what to do meanwhile. */
  function progress(p, w) {
    const k = p.part?.at || 1, n = p.part?.of || w.parts || 1, resumed = p.resumed ?? w.resumed, end = "This page says when the design system is published.";
    if (n > 1) return resumed ? `Going on with the same artifact, in ${n} parts, one Terminal window each. Part ${k} of ${n}: what is already on it is not sent again. ${end}`
      : `Publishing in ${n} parts, one Terminal window each, one after another. Part ${k} of ${n}: ${k > 1 ? "each window closes when its part is on the artifact." : w.first ? "this first time, Claude Code asks whether to trust Claudesign's folder; say yes." : "approve what Claude Code asks in its window."} ${end}`;
    return resumed ? "Going on with the same artifact: what is already on it is not sent again. Approve what Claude Code asks in its window; this page says when the design system is published."
      : `A Terminal window opened with Claude Code${w.first ? ". This first time it asks whether to trust Claudesign's folder: say yes" : ""}. Approve what it asks there; this page says when the design system is published.`;
  }
  const sayProgress = (w) => { const p = s.data.publish || {}; say(progress(p, w), Date.parse(p.since) || w.at || null); };
  // The button pressed is busy through busy.js (F5) for the whole run. The section can be drawn again meanwhile, so the busy
  // state is held by the button shown now, as Share's entries do: the one before is let go, and the new one shows the
  // spinner at once when the one before did, or when the press was more than 180 ms ago (a run found going).
  let held = null, spun = false;
  const hold = (el, since) => {
    if (!el || held?.el === el || !el.isConnected) return;
    if (held) held.done();
    const t = together([el]), x = { el, done: () => {} };
    let on = false;
    const show = () => { if (!on) { on = true; spun = true; t.show(); } };
    held = x;
    whileBusy({ busy: t.busy, start: () => { t.start(); if (spun || Date.now() - since >= SHOW_AFTER) show(); }, show, end: t.end }, () => new Promise((r) => { x.done = r; }));
  };
  const letGo = () => { if (held) { held.done(); held = null; } spun = false; };
  // The section drawn again keeps the focus where the person put it (F2, L5): the element with the same id takes it back,
  // with what was typed in it and its caret, without scrolling. A disabled control's focus is not kept: it was dropped.
  const redrawSource = () => {
    if (!sourceNode?.isConnected) return;
    const a = document.activeElement, field = a?.localName === "input" || a?.localName === "textarea";
    const kept = a && a !== document.body && a.id && !a.disabled && sourceNode.contains(a) ? { id: a.id, value: field && a.value !== a.defaultValue ? a.value : null, from: field ? a.selectionStart : null, to: field ? a.selectionEnd : null, dir: field ? a.selectionDirection : null } : null;
    const was = sourceNode, next = sourceSection(); // sourceSection sets sourceNode to what it draws
    if (!next) { was.remove(); sourceNode = null; return; } // no section to draw (a system part of Baker): none, as the first paint leaves none, never the word “null” (W3)
    was.replaceWith(next);
    const el = kept && sourceNode.querySelector(`#${CSS.escape(kept.id)}`);
    if (!el || el.disabled) return;
    if (kept.value != null) el.value = kept.value;
    el.focus({ preventScroll: true });
    if (kept.from != null) try { el.setSelectionRange(kept.from, kept.to, kept.dir || "none"); } catch {}
  };
  /** Watch a publish until the server says it is no longer busy, then draw its end: done, stopped, moved, or ended unsaid. */
  async function follow(w) {
    let fails = 0;
    const here = () => watch === w && s?.id === w.id && node.isConnected;
    const tick = setInterval(() => { const el = sourceSaid.querySelector(".source-since[data-from]"); if (el) el.textContent = ` · ${clock(Date.now() - Number(el.dataset.from))}`; }, 1000);
    try {
      while (here()) {
        await new Promise((done) => setTimeout(done, 2500));
        if (!here()) return;
        const now = await deps.getJson(`/api/system?id=${encodeURIComponent(w.id)}`).catch(() => null);
        if (!here()) return;
        // A poll that fails is tried again; after 3 in a row the line says so, and the next answer puts the progress back.
        if (!now?.publish) { if (++fails >= 3) say("Claudesign did not answer. Check that it is still running."); continue; }
        fails = 0;
        for (const k of ["source", "publish", "update", "canPull", "canLink"]) s.data[k] = now[k];
        if (now.publish.busy) { sayProgress(w); continue; }
        // The end. The focus is given back only if it was dropped: on the page's body, or in this section on a control the
        // redraw did not keep (the disabled button), as Share's giveBack. Put anywhere else, it stays there.
        const a = document.activeElement, free = !a || a === document.body || !!sourceNode?.contains(a);
        const done = (now.source?.publishedAt || "") !== w.before;
        watch = null; letGo();
        redrawSource();
        say(done || now.publish.said ? "" : "The publish stopped before the end, and Claude Code did not say why. Its window may still be open.");
        const to = sourceNode?.isConnected ? sourceNode.querySelector(done ? "#source-link" : now.publish.said?.moved ? "#source-force" : "#source-publish") : null;
        if (free && (!document.activeElement || document.activeElement === document.body) && to && !to.disabled) to.focus({ preventScroll: true });
        if (done) { notify(w.mode === "new" ? "Published as a new artifact. It is private until you share it from its own page." : "Published: the artifact has a new version."); await deps.changed(); }
        return;
      }
    } finally {
      clearInterval(tick);
      if (watch === w) { watch = null; letGo(); }
    }
  }
  // What a colour token comes to in a theme: its own value, the first theme's, or the token it names. Painted only if
  // it is a plain colour (nothing that loads, no declaration smuggled in).
  function colorOf(t, theme, depth = 0) {
    const raw = typeof t?.value === "string" ? t.value : t?.value?.[theme] || t?.value?.[themes()[0]] || "";
    const alias = /^\{([^{}]+)\}$/.exec(String(raw).trim());
    return alias && depth < 4 ? colorOf(family("color").find((x) => x.name === alias[1]), theme, depth + 1) : String(raw).trim();
  }
  const chip = (t, theme) => { const el = h("i", { class: "chip" }), v = colorOf(t, theme); if (v && !/url\(|var\(|[;{}]/i.test(v) && CSS.supports("color", v)) el.style.backgroundColor = v; else el.classList.add("none"); return el; };
  // A preview that tries to open another page. The page's policy refuses it; Chrome puts its own error page in the frame, which loads though Baker drew nothing
  // (a stray load), and WebKit keeps the preview. A preview whose stray load came within 1000 ms either side of a frame-src
  // violation is drawn again by its own setter, at most once in 10 s (Canvas's review, 2026-12-16: a preview that navigates on
  // every load would loop); past that it is stuck and covered by Baker's own: the
  // preview by the still card with "Show again", a thumb by "Keeps leaving", the frame hidden, not removed. Any redraw of a stuck
  // frame by its own setter (Show again, an edit of its markup) counts as its redraw, and lifts the cover once it has loaded
  // (drawing, lifted). The violation is said once per open of this page: at
  // once when a preview of this page is found, else 1000 ms after it unless another frame loaded in its window (a screen of the
  // file behind this page, in Chrome: the file's to tell, not this page's). Heard only while this page is on show: the two
  // listeners are added when it shows and removed when it is hidden or taken out. The preview runs the system's own script: its
  // gap (D5). Nothing is written.
  const previews = new WeakSet(), redrawnAt = new WeakMap(); // this page's frames; when each was last drawn again
  const strays = new Map(); // frame → { at, redraw }: stray loads of the last 1000 ms
  let refusals = [], othersAt = [], refusalTold = null; // violations and other frames' loads of the last 1000 ms; the open (s) it was said in
  const recent = (at) => { refusals = refusals.filter((r) => at - r.at <= 1000); othersAt = othersAt.filter((t) => at - t <= 1000); for (const [f, x] of strays) if (at - x.at > 1000) strays.delete(f); };
  const tellRefusal = () => { if (!s || refusalTold === s) return; refusalTold = s; notify("A preview tried to open another page. A preview can’t leave Claudesign, so it stays here."); };
  const redrawOnce = (frame, redraw, at) => {
    const last = redrawnAt.get(frame);
    if (last !== undefined && at - last < 10000) { if (!frame.stuck) { frame.stuck = true; frame.cover(true); } return; }
    redrawnAt.set(frame, at);
    if (frame.isConnected) redraw();
  };
  /** Before a setter draws the frame: its next load is Baker's, and a stuck frame's redraw is its one in 10 s. Its drawing's number
   *  (draw) goes into the page it is given (previewDoc), so a ready from the document before it is not counted. */
  let draws = 0;
  const drawing = (frame) => { frame.drawing = true; frame.parked = false; frame.readyFrom = null; frame.draw = ++draws; if (frame.stuck) redrawnAt.set(frame, performance.now()); };
  /** A load of the frame: Baker's (it lifts a stuck frame's cover), or a stray one. A parked frame's load is no one's. */
  const loaded = (frame, redraw) => {
    if (frame.parked) return;
    if (frame.drawing) { frame.drawing = false; if (frame.stuck) { frame.stuck = false; frame.cover(false); } }
    else if (frame.hasAttribute("srcdoc")) strayLoad(frame, redraw);
  };
  const PREVIEW_STUCK_TITLE = "This preview keeps trying to leave";
  const PREVIEW_STUCK_LEAD = "It tries to open another page each time it’s shown. A preview can’t leave Claudesign, so Claudesign stopped showing it.";
  function strayLoad(frame, redraw) {
    const at = performance.now();
    recent(at);
    if (!refusals.length) return void strays.set(frame, { at, redraw });
    for (const r of refusals) r.mine = true;
    redrawOnce(frame, redraw, at);
    tellRefusal();
  }
  // A preview that reloads itself. Its page says it is ready from its head, before the system's script (PREVIEW_READY, previewDoc), with
  // the number of its setter's drawing. A second ready of that drawing from the same window is a reload; one from another window
  // is the frame put back in the page. A reload is never refused, so it shares the 10 s with a redraw: the first in 10 s is the
  // preview's one (it drew itself afresh, so nothing is drawn), and another within them is a loop. The loop is stuck "reload":
  // covered with the reload words, parked on a page that runs nothing (frames.js PARKED, as a screen is), and said once per open
  // while this page is on show. Show again, or an edit of its markup, draws it once more under the same 10 s (drawing). Nothing
  // is written.
  const PREVIEW_RELOAD_TITLE = "This preview keeps reloading";
  const PREVIEW_RELOAD_LEAD = "It reloads itself over and over, so Claudesign stopped showing it.";
  const PREVIEW_RELOAD_TIP = "Shows the preview once more. If it reloads again, this card comes back.";
  let reloadTold = null;
  function readyOf(frame, source, draw) {
    if (!previews.has(frame) || frame.parked || draw !== frame.draw) return;
    if (frame.readyFrom !== source) { frame.readyFrom = source; return; }
    strays.delete(frame);
    const at = performance.now(), last = redrawnAt.get(frame);
    if (last === undefined || at - last >= 10000) { redrawnAt.set(frame, at); return; }
    frame.stuck = "reload";
    frame.cover(true);
    frame.parked = true;
    frame.srcdoc = PARKED;
    if (!s || reloadTold === s || !node.getClientRects().length) return;
    reloadTold = s;
    notify("A preview keeps reloading itself, so Claudesign stopped showing it.");
  }
  // A page embedded in a preview that shows nothing (blankFrames): said with the component's name, once per component per open of
  // this page, those within 400 ms together (ux, 2026-12-23). Nothing is written.
  let blankTold = { open: null, names: new Set() }, blankBatch = null;
  function blankOf(frame, draw) {
    if (!previews.has(frame) || frame.parked || draw !== frame.draw || !s || !frame.component || !node.getClientRects().length) return;
    if (blankTold.open !== s) blankTold = { open: s, names: new Set() };
    if (blankTold.names.has(frame.component)) return;
    blankTold.names.add(frame.component);
    if (blankBatch) return void blankBatch.push(frame.component);
    const names = blankBatch = [frame.component];
    setTimeout(() => { blankBatch = null; notify(names.length === 1 ? `“${names[0]}” has an embedded page Claudesign can’t show, so that part is blank.` : `${names.length} components have embedded pages Claudesign can’t show, so those parts are blank.`); }, 400);
  }
  const onRefused = (e) => {
    if (!/^frame-src\b/.test(e.effectiveDirective || e.violatedDirective || "") || !s || !node.getClientRects().length) return;
    const at = performance.now(), open = s;
    recent(at);
    const r = { at, mine: strays.size > 0, elsewhere: othersAt.length > 0 };
    refusals.push(r);
    for (const [f, x] of strays) { strays.delete(f); redrawOnce(f, x.redraw, at); }
    if (r.mine) return tellRefusal();
    setTimeout(() => { if (s === open && !r.mine && !r.elsewhere) tellRefusal(); }, 1001);
  };
  const onLoad = (e) => { // a frame's load reaches the page only on the way down
    if (e.target?.localName !== "iframe" || previews.has(e.target)) return;
    const at = performance.now();
    recent(at);
    othersAt.push(at);
    for (const r of refusals) r.elsewhere = true;
  };
  new IntersectionObserver((entries) => {
    const on = entries[entries.length - 1].isIntersecting, how = on ? "addEventListener" : "removeEventListener";
    document[how]("securitypolicyviolation", onRefused);
    document[how]("load", onLoad, true);
  }).observe(node);
  // A component's preview, small and live. Drawn only when it comes into view: a large system has many.
  // Put in one a turn after the page has painted: a frame's document is read and run as it is given, so all of them at
  // once held the design system's first paint.
  const toLoad = []; let loading = false;
  const loadNext = () => { const f = toLoad.shift(); if (!f) { loading = false; return; } if (f.isConnected) f.srcdoc = f.doc(); setTimeout(loadNext, 0); };
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); toLoad.push(e.target); }
    if (toLoad.length && !loading) { loading = true; requestAnimationFrame(() => setTimeout(loadNext, 0)); }
  });
  /** A card's thumb holds what its page draws (tellRoom), as a component's frame on the canvas does: its frame is as tall as the
   *  page, never less than the card's own 264 px, and scaled into the card, top-aligned always (ux, 2026-12-27). One that fits is
   *  at half size, from the left, as before; a taller one is smaller and centred across (C25, as Figma's assets grid), down to a
   *  quarter, and a tenth below it still whole (to 0.25 / 1.1, ux, 2026-12-27: a list a few pixels past a quarter isn't cut for
   *  them). Below that it is drawn at a quarter and cut at the card's foot: a fade at the foot says so (styles.css, .cut) and the
   *  card's tooltip adds a line; a press opens it as before. Before, the frame was 264 px tall and a taller sample was cut there
   *  with no sign. The height is held between the card's and 8000 px, in the page's pixels. */
  const PART = "Shown in part. Open it to see all of it.";
  function fitThumb(frame, told) {
    const tall = Math.max(264, Math.min(8000, Math.ceil(told))), box = frame.parentElement, fits = (box?.clientHeight || 132) / tall;
    const cut = fits < 0.25 / 1.1, s = cut ? 0.25 : Math.min(0.5, fits);
    frame.style.height = `${tall * UI()}px`; // out of the page's zoom: the page's pixels times --ui, as styles.css's 264
    frame.style.transform = `scale(${s})`;
    frame.style.left = `${(1 - 2 * s) * 50}%`; // its laid-out width is twice the card's: centred once it is scaled below half
    const card = box?.parentElement;
    box?.classList.toggle("cut", cut);
    if (card) cut ? card.setAttribute("title", PART) : card.removeAttribute("title");
  }
  function compCard(c, go, entries = null) { // entries: its ⋯ menu's rows, the same on a right-click (F10)
    const frame = h("iframe", { class: "thumb", sandbox: "allow-scripts", tabindex: "-1", "aria-hidden": "true", referrerpolicy: "no-referrer", title: "" });
    // Out of the page's zoom, scaled inside instead, as the large preview is: under a zoomed box WebKit laid the frame's page out
    // on a viewport --ui times wider than it painted, so a full-width sample was cut at the right (Chrome drew it whole). Its height:
    // styles.css; the zoom inside: previewDoc.
    frame.style.zoom = String(1 / UI());
    previews.add(frame); frame.component = c.name;
    frame.doc = () => { drawing(frame); return previewDoc(c.preview, false, frame.draw, true); }; // its page tells its height (fitThumb) // the load that comes next is Baker's
    frame.addEventListener("load", () => { if (frame.hasAttribute("srcdoc")) frame.parentElement?.classList.add("ready"); });
    frame.addEventListener("load", () => loaded(frame, () => { frame.srcdoc = frame.doc(); }));
    seen.observe(frame);
    const box = h("span", { class: "thumb-box" }, frame);
    // Stuck: too small for the card, the thumb says "Keeps leaving" in its place; a press still opens the component (Addendum 1, A6).
    frame.cover = (on) => {
      frame.classList.toggle("stuck", on); // hidden, not removed (styles.css, "Frame block")
      box.querySelector(":scope > .stuck-short")?.remove();
      if (on) box.append(h("span", { class: "stuck-short" }, frame.stuck === "reload" ? "Keeps reloading" : "Keeps leaving"));
    };
    const more = entries && h("span", { class: "more", role: "button", tabindex: "-1", "aria-label": `More for ${c.name}`, "aria-haspopup": "menu", "aria-expanded": "false", title: "More",
      onclick: (e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); cardMenu(card, more, r.left, r.bottom + 4, entries); } }, icon("more", { size: 14 }));
    const card = h("div", { class: "comp-card", role: "button", tabindex: "0", "data-component": c.name, "aria-label": `Open ${c.name}`, onclick: go }, box, h("span", { class: "name" }, c.name, c.isNew && h("span", { class: "tag" }, "new"), more));
    card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    if (entries) card.addEventListener("contextmenu", (e) => { // the menu key too: from the card's corner
      e.preventDefault();
      const r = card.getBoundingClientRect(), byKey = e.clientX === 0 && e.clientY === 0;
      cardMenu(card, more, byKey ? r.left + 16 : e.clientX, byKey ? r.top + 16 : e.clientY, entries);
    });
    return card;
  }
  /** A component card's menu (canvas-ds-edit-spec.md §1): as the dashboard's card menu works (F3): under the pointer or the ⋯,
   *  inside the window, ↑↓ and Enter, Esc or a press outside closes it with nothing done, and the keyboard goes back to the card. */
  function cardMenu(card, more, x, y, entries) {
    document.querySelector(".comp-menu")?.remove();
    const close = (back) => { menu.remove(); removeEventListener("pointerdown", away, true); more?.setAttribute("aria-expanded", "false"); if (back) card.focus({ preventScroll: true }); };
    const menu = h("div", { class: "menu comp-menu", role: "menu", "aria-label": card.dataset.component },
      ...entries.map(([label, run]) => h("button", { type: "button", role: "menuitem", onclick: () => { close(false); run(); } }, h("span", {}, label))));
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`; menu.style.top = `${Math.max(4, Math.min(y, innerHeight - r.height - 4))}px`;
    more?.setAttribute("aria-expanded", "true");
    const away = (e) => { if (!menu.contains(e.target)) close(false); };
    addEventListener("pointerdown", away, true);
    menu.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); return close(true); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const rows = [...menu.querySelectorAll("button")], at = rows.indexOf(document.activeElement);
      rows[(at + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % rows.length]?.focus();
    });
    menu.querySelector("button")?.focus();
  }
  const typeLook = (el, st, stack) => { el.style.cssText = ""; el.style.fontFamily = stack; for (const [p, v] of [["fontSize", st.fontSize], ["lineHeight", st.lineHeight], ["fontWeight", st.fontWeight]]) { const text = String(v ?? "").trim(); if (text) el.style[p] = /^\d*\.?\d+$/.test(text) && p !== "fontWeight" && !(p === "lineHeight" && Number(text) < 10) ? text + "px" : text; } };
  /** The system at a glance: its colours, its type, its components. Each leads to the page where it is edited. */
  function showcase() {
    const colors = family("color"), t = s.draft.tokens.type || {}, styles = (t.groups || []).flatMap((g) => (g.styles || []).map((st) => [st, t.families?.[String(st.family || g.family || "")] || "inherit"])), comps = s.draft.components;
    const to = (tab, component = null) => () => { s.tab = tab; if (component) s.component = component; paint(); };
    const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    const block = (title, tab, ...kids) => h("div", { class: "show-block" }, h("div", { class: "show-head" }, h("h3", {}, title), h("button", { type: "button", class: "quiet", "data-go": tab, onclick: to(tab) }, editable() && icon("edit", { size: 12 }), editable() ? "Edit" : "See all")), ...kids);
    return h("section", { class: "sys-show", id: "sys-show" },
      h("div", { class: "sys-hero" }, h("h1", {}, s.data.name), h("p", {}, [s.draft.release && `Release ${s.draft.release}`, count(colors.length, "colour", "colours"), count(styles.length, "text style", "text styles"), count(comps.length, "component", "components")].filter(Boolean).join(" · "))),
      colors.length ? block("Colours", "colors", h("div", { class: "swatches" }, ...colors.slice(0, 32).map((c) => h("span", { class: "swatch", title: `${c.name} · ${colorOf(c, shown())}` }, chip(c, shown()), h("span", { class: "name" }, c.name))))) : null,
      styles.length ? block("Type", "type", h("div", { class: "specimens" }, ...styles.slice(0, 6).map(([st, stack]) => { const line = h("span", { class: "look" }, st.sample || "The quick brown fox"); typeLook(line, st, stack); return h("div", { class: "specimen" }, h("span", { class: "name" }, st.name), line); }))) : null,
      comps.length ? block("Components", "components", h("div", { class: "comp-grid" }, ...comps.slice(0, 6).map((c) => compCard(c, to("components", c.name))))) : null,
      !colors.length && !styles.length && !comps.length ? h("p", { class: "empty" }, editable() ? "Nothing here yet. Add colours, type and components on their pages, or ask for them in the chat." : "This design system has no tokens or components.") : null);
  }
  function sourceSection() {
    const d = s.data, id = s.id;
    if (d.source === undefined) return null; // a system that is part of Baker has no source to follow
    const u = d.update, when = (iso) => { const t = new Date(iso); return isNaN(t) ? "" : t.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); };
    const link = h("input", { type: "text", id: "source-url", "aria-label": "Address of the Claude artifact", placeholder: "https://claude.ai/artifact/…", spellcheck: "false", value: d.source?.artifact || "" });
    // Its link or its update changed on the server: the system is read again, but never over a draft with unsaved changes (found
    // fault, 2026-12-26: they were gone without a word). Then only this section takes what is new. Applying an update changes the system
    // itself, so it asks for the save first, as Publish does; changes made while its answer was on the way are kept here too.
    // known: what the press's own answer said, shown when that read isn't answered.
    const sourceAnew = async (now = null, known = null) => {
      if (s?.id !== id || !s.dirty) return reopen(id);
      now ||= await deps.getJson(`/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
      if (s?.id !== id) return;
      if (now) for (const k of ["source", "publish", "update", "canPull", "canLink"]) s.data[k] = now[k]; else Object.assign(s.data, known);
      redrawSource();
    };
    const setLink = async (url) => { const r = await request("/api/system/source", { id, url }); if (r.why) { sourceSaid.textContent = r.why; return; } sourceSaid.textContent = url ? "Linked." : "No longer linked."; await sourceAnew(null, { source: r.data.source }); };
    const pull = async (e) => {
      e.target.disabled = true;
      const r = await request("/api/system/pull", { id });
      if (r.why) { e.target.disabled = false; sourceSaid.textContent = r.why; return; }
      sourceSaid.textContent = "A Terminal window opened with Claude Code. Approve saving the files there when it asks; this page shows what changed when it is done.";
      for (let i = 0; i < 300 && s?.id === id && node.isConnected; i++) {
        await new Promise((done) => setTimeout(done, 2500));
        const now = await deps.getJson(`/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
        if (now?.update) { sourceSaid.textContent = ""; await sourceAnew(now); return; }
      }
      e.target.disabled = false;
    };
    // Publish: what was changed here goes to the artifact as a new version (or makes the artifact, the first time). A large
    // design system goes in parts; one that stopped part way goes on with the same artifact (`partial`). The button reads
    // "Publish" in every state (F11; owner, 2026-12-07); its name for screen readers says which.
    const p = d.publish, files = (n) => `${n} ${n === 1 ? "file" : "files"}`, are = (n) => (n === 1 ? "is" : "are");
    let w = watch?.id === id ? watch : null;
    if (p?.busy && !w) { const me = (w = watch = { id, at: 0, force: false, first: false, parts: 0, resumed: false, mode: d.source ? "update" : "new", before: d.source?.publishedAt || "", pending: null }); queueMicrotask(() => { if (watch === me) { sayProgress(me); follow(me); } }); }
    const going = !!p?.busy || !!w, partial = p?.partial || null;
    const pending = () => (partial ? (d.source ? `${files(partial.files)} of this change ${are(partial.files)} on the artifact; the rest are not yet. Publish sends the rest.` : `${files(partial.files)} ${are(partial.files)} on a new artifact that is not finished, and not linked here yet. Publish goes on with it and sends only what is not there.`)
      : d.source ? (p.changed + p.removed ? `${files(p.changed + p.removed)} changed here since the artifact was last read or published to.` : "The artifact has what Claudesign has.") : "Makes a Claude artifact of the type Design System, private until you share it there, and links this design system to it.")
      + (p.left ? " " + leftOut() : "");
    // The hint as it shows when nothing runs. While a stop part way is said above (not a move), it does not say it again:
    // only what assets/ leaves out.
    const shownHint = () => (p.said && !p.said.moved && partial ? leftOut() : pending());
    function leftOut() { return p.left ? `${files(p.left)} under assets/ ${are(p.left)} not sent: an artifact keeps pictures as uploads.` : ""; }
    const publish = async (e, force = false) => {
      if (s.dirty) { say("Save your changes first: what is published is the design system as saved."); return; }
      if (watch?.id === id) return;
      const me = (watch = { id, at: Date.now(), force, first: false, parts: 0, resumed: !!partial, mode: d.source ? "update" : "new", before: d.source?.publishedAt || "", pending: shownHint() });
      hold(e.currentTarget, me.at);
      const r = await request("/api/system/publish", { id, force });
      if (watch !== me || s?.id !== id) { if (watch === me) { watch = null; letGo(); } return; }
      if (r.why) { watch = null; letGo(); say(r.why); return; }
      Object.assign(me, { first: !!r.data.first, parts: r.data.parts || 1, mode: r.data.mode || me.mode });
      s.data.publish = { ...p, busy: true, said: null, partial: null }; // as the server has it now; the hint stays as it was (L1)
      redrawSource();
      sayProgress(me);
      follow(me);
    };
    const moved = !going && !!p?.said?.moved;
    const publishButton = p && h("button", { type: "button", class: "add-row", id: "source-publish", "aria-label": partial || (going && w?.resumed) ? "Publish: go on with the same artifact" : d.source ? "Publish to the artifact" : "Publish as a new artifact", onclick: (e) => publish(e) }, "Publish");
    const forceButton = p && (moved || (going && w?.force)) ? h("button", { type: "button", class: "add-row", id: "source-force", "aria-label": "Publish over the artifact's changes", onclick: (e) => publish(e, true) }, "Publish over it") : null;
    if (publishButton) {
      // Disabled, each with its reason (F7): the other one is busy; moved part way (pressing it would only stop the same way);
      // nothing to send. The one held busy is never disabled, so it keeps the focus (F2; busy.js).
      if (going) { if (w?.force) { publishButton.disabled = true; publishButton.title = "Wait for the publish to finish"; } }
      else if (moved && partial) { publishButton.disabled = true; publishButton.title = "The artifact changed while Claudesign was publishing to it. Publish over it to go on."; }
      else if (d.source && !partial && !p.changed && !p.removed) { publishButton.disabled = true; publishButton.title = "The artifact has what Claudesign has: nothing to publish."; }
    }
    if (going) { const el = w?.force ? forceButton : publishButton; queueMicrotask(() => hold(el, Date.parse(p?.since) || w?.at || 0)); } // once it is in the page, where its width can be read
    // An update that holds code can't be applied (D11): Apply update is off for that reason, aria-disabled so the tooltip and the
    // keyboard stay in WebKit too (F7); Discard stays on. The server's words are said as they come; a held update with none still says why (W3).
    const held = u?.held ? (typeof u.held.why === "string" && u.held.why.trim()) || "This update holds code that would run in a screen, so it can’t be applied." : "";
    const decide = async (apply) => { if (apply && s.dirty) return say("Save your changes first."); const r = await request("/api/system/update", { id, apply }); if (r.why) { sourceSaid.textContent = r.why; return; } sourceSaid.textContent = ""; await deps.changed(); await sourceAnew(null, { update: null }); notify(apply ? "The design system was updated. What was there before is kept with it." : "The update was dropped."); };
    return (sourceNode = section("Claude artifact", h("p", { class: "hint" }, "The Claude artifact this design system is kept in. Updating fetches it as it is now, and you see what would change before anything does. Publishing sends what was changed here, as a new version."),
      d.source ? h("p", { class: "source-line" }, h("a", { href: d.source.artifact, target: "_blank", rel: "noopener noreferrer", id: "source-link" }, "Open the artifact"), d.source.pulledAt ? ` · last updated from it ${when(d.source.pulledAt)}` : " · not updated from it yet", d.source.publishedAt ? ` · published from Claudesign ${when(d.source.publishedAt)}` : "") : null,
      u ? h("div", { class: "source-update", id: "source-update" },
          h("strong", {}, u.from.release && u.to.release && u.from.release !== u.to.release ? `Release ${u.from.release} → ${u.to.release}` : u.to.release ? `Release ${u.to.release}` : "An update is ready"),
          h("p", {}, [`${u.changed} changed`, `${u.added} added`, `${u.removed} removed`].join(" · ") + (u.changed + u.added + u.removed === 0 ? ": it is the same as what Claudesign has" : "")),
          u.to.note && h("p", { class: "hint" }, [u.to.note, u.to.by && "by " + u.to.by, when(u.to.at)].filter(Boolean).join(" · ")),
          ...u.notes.map((n) => h("p", { class: "hint" }, n)),
          held ? h("p", { id: "source-held" }, held) : null, // why it can't be applied, where the designer is looking (F6; Model's server, heldComponentsSaid)
          h("div", { class: "inline" }, h("button", { type: "button", class: "add-row primary", id: "source-apply", "aria-disabled": held ? "true" : null, "aria-describedby": held ? "source-held" : null, title: held || null, onclick: (e) => { if (e.currentTarget.getAttribute("aria-disabled") !== "true") decide(true); } }, "Apply update"), h("button", { type: "button", class: "add-row", id: "source-discard", onclick: () => decide(false) }, "Discard")))
        : d.source && d.canPull ? h("button", { type: "button", class: "add-row", id: "source-pull", onclick: pull }, "Update from artifact")
        : d.source ? h("p", { class: "hint" }, "Updating is done from a Claudesign on your own Mac, by an administrator.") : null,
      p && !u ? h("div", { class: "source-publish" },
          !going && p.said ? h("p", { class: "source-stopped", id: "source-stopped", role: "alert" }, p.said.why) : null,
          h("div", { class: "inline" }, publishButton, forceButton),
          ((hint) => (hint ? h("p", { class: "hint", id: "source-pending" }, hint) : null))(going && w?.pending != null ? w.pending : shownHint()))
        : null,
      d.canLink && !u ? h("div", { class: "inline" }, link, h("button", { type: "button", class: "add-row", id: "source-set", onclick: () => setLink(link.value.trim()) }, d.source ? "Change link" : "Link"), d.source && h("button", { type: "button", class: "add-row", id: "source-unlink", onclick: () => setLink("") }, "Unlink")) : null,
      sourceSaid));
  }
  /** Its pictures, by group: icons, illustrations, logos and the like. To look at and to find by name; a click copies a picture's address. */
  function assets() {
    const groups = s.data.pictures || [], total = groups.reduce((n, g) => n + g.files.length, 0);
    if (!total) return [section("Assets", h("p", { class: "empty" }, "This design system has no pictures. In the artifact layout they are the files under assets/, by group: icons, logos, illustrations."))];
    const q = (s.assetFind || "").trim().toLowerCase();
    const copy = async (f) => { try { await navigator.clipboard.writeText(`/_blob/${f.id}`); notify(`Copied the address of ${f.name}. Use it as an image's source in a screen.`); } catch { notify(`Its address is /_blob/${f.id}`); } };
    const find = h("input", { type: "search", id: "asset-find", "aria-label": "Find a picture by name", placeholder: `Find in ${total} pictures`, value: s.assetFind || "", spellcheck: "false",
      oninput: (e) => { s.assetFind = e.target.value; const at = e.target.selectionStart; paintBody(); const again = document.getElementById("asset-find"); again?.focus(); again?.setSelectionRange(at, at); } });
    const shown = groups.map((g) => ({ ...g, files: q ? g.files.filter((f) => f.name.toLowerCase().includes(q)) : g.files })).filter((g) => g.files.length);
    return [h("section", { class: "sys-section", id: "assets" }, h("h2", {}, "Assets"),
      h("p", { class: "hint" }, "The pictures of this design system. They come with it from its artifact, and are offered when you add an icon or an image to a screen."), find,
      !shown.length ? h("p", { class: "empty" }, "No picture has that in its name.") : null,
      ...shown.map((g) => h("div", { class: "asset-group", "data-group": g.name }, h("h3", {}, g.name, h("span", { class: "count" }, String(g.files.length))),
        h("div", { class: "asset-grid", "data-tile": /^icon/i.test(g.name) ? "xs" : g.tile }, ...g.files.slice(0, q ? 600 : 300).map((f) => h("button", { type: "button", class: "asset-tile", title: `${f.name}: copy its address`, onclick: () => copy(f) },
          h("img", { src: `/_blob/${f.id}`, alt: "", loading: "lazy", decoding: "async" }), h("span", {}, f.name.replace(/\.[a-z0-9]+$/i, ""))))),
        !q && g.files.length > 300 ? h("p", { class: "hint" }, `The first 300 of ${g.files.length}. Type a name above to find the rest.`) : null)))];
  }
  /** The system's other documents: its foundations, one at a time, read as formatted text. */
  function guidelines() {
    const list = s.draft.docs;
    if (!list.length) return [section("Guidelines", h("p", { class: "empty" }, "This design system has no documents beside its README. In the artifact layout they are the .md files next to it: colour, layout, content and the like."))];
    const current = list.find((d) => d.file === s.doc) || list[0];
    return [h("section", { class: "sys-section", id: "guidelines" }, h("h2", {}, "Guidelines"),
      h("p", { class: "hint" }, "The documents of this design system: how its colour, layout, content and the rest are meant to be used. The model is given their outline with every request, and the full text of the ones a request is about."),
      h("div", { class: "doc-tabs", role: "tablist", "aria-label": "Documents" }, ...list.map((d) => h("button", { type: "button", role: "tab", class: "doc-tab", "aria-selected": String(d === current), "data-doc": d.file, title: d.file, onclick: () => { s.doc = d.file; paintBody(); } }, d.title))),
      reading("md", current.text, (v) => { current.text = v; }, { "aria-label": current.title, rows: "24", class: "doc" }))];
  }
  function overview() {
    const c = s.data.lastChange;
    return [showcase(), section("README", h("p", { class: "hint" }, "The brand book: how this design system is meant to be used. People read it first, and so does the model."),
        reading("md", s.draft.readme, (v) => { s.draft.readme = v; }, { "aria-label": "README", rows: "16", class: "doc" })), section("About",
      h("table", { class: "facts" }, h("tbody", {},
        h("tr", {}, h("th", {}, "Release"), h("td", {}, input(s.draft.release, (v) => { s.draft.release = v; }, { "aria-label": "Release", placeholder: "for example 1.2.0", maxlength: "30" }))),
        c && h("tr", {}, h("th", {}, "Last change"), h("td", {}, [c.at && new Date(c.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }), c.by, c.via && "via " + c.via].filter(Boolean).join(" · "))),
        c?.note && h("tr", {}, h("th", {}, "What changed"), h("td", {}, c.note)),
        !s.data.viewing && h("tr", {}, h("th", {}, "Used by"), h("td", {}, `${s.data.usedBy} ${s.data.usedBy === 1 ? "file" : "files"}`)))),
      !s.data.viewing && h("button", { type: "button", class: "add-row", id: "sys-details", onclick: () => deps.details(s.id) }, "Details and removal")), sourceSection()];
  }
  function colors() {
    const list = themes(), next = h("input", { type: "text", "aria-label": "New theme", placeholder: "dark", maxlength: "30", spellcheck: "false" });
    return [section("Colours", h("p", { class: "hint" }, list.length > 1 ? `One value per theme (${list.join(", ")}). A theme left empty takes the first theme's value.` : "One theme. Add another to give each colour a second value."),
      (() => {
        const grid = h("div", { class: "swatch-grid", id: "swatch-grid" });
        const fill = () => grid.replaceChildren(...family("color").filter((c) => c.name).map((c) => h("button", { type: "button", class: "swatch-card", "data-swatch": c.name, title: c.usage || c.name,
          onclick: () => { const row = [...body.querySelectorAll(".tok-row[data-token]")].find((r) => r.dataset.token === c.name); row?.scrollIntoView({ block: "center" }); row?.querySelector("input")?.focus(); } },
          h("span", { class: "tones" }, ...(list.length ? list : ["light"]).map((id) => chip(c, id))), h("span", { class: "name" }, c.name), h("span", { class: "value" }, colorOf(c, list[0]) || "no value"))));
        fill();
        queueMicrotask(() => body.querySelector('.tok-table[data-family="color"]')?.addEventListener("change", fill)); // a value typed or picked shows in the gallery
        return grid;
      })(),
      tokenTable("color", { swatch: true }),
      editable() && h("div", { class: "inline" }, next, h("button", { type: "button", class: "add-row", id: "add-theme", onclick: () => {
        const id = next.value.trim().toLowerCase();
        if (!/^[a-z0-9][a-z0-9_.-]{0,29}$/.test(id) || list.includes(id)) return notify("A theme needs a short name of its own: letters, digits and hyphens.");
        const color = (s.draft.tokens.color ||= { themes: [], tokens: [] });
        if (!(color.themes ||= []).length) color.themes.push({ id: "light", name: "Light" });
        color.themes.push({ id, name: id[0].toUpperCase() + id.slice(1) });
        touch(); paintBody();
      } }, icon("plus", { size: 12 }), "Add theme")))];
  }
  function type() {
    const t = (s.draft.tokens.type ||= { fonts: [], families: {}, groups: [] });
    t.families ||= {}; t.groups ||= [];
    const fams = Object.keys(t.families);
    return [section("Families", h("p", { class: "hint" }, "A name and its font stack. Text styles refer to a family by this name."),
      h("div", { class: "tok-table" }, h("div", { class: "tok-row head two" }, h("span", {}, "Name"), h("span", {}, "Font stack"), h("span", {})),
        ...fams.map((key) => h("div", { class: "tok-row two", "data-family-key": key }, h("code", {}, key), input(t.families[key], (v) => { t.families[key] = v; }, { "aria-label": `Font stack of ${key}` }),
          drop(`Remove the family ${key}`, () => { delete t.families[key]; }))),
        add("Add a family", () => { let n = 1; while (t.families["family" + n]) n++; t.families[fams.length ? "family" + n : "sans"] = "system-ui, sans-serif"; }))),
      ...t.groups.map((g, gi) => section(g.name || "Text styles",
        h("div", { class: "tok-table" }, h("div", { class: "tok-row head style" }, h("span", {}, "Name"), h("span", {}, "Size"), h("span", {}, "Line height"), h("span", {}, "Weight"), h("span", {}, "Sample"), h("span", {}, "What it is for"), h("span", {})),
          ...(g.styles ||= []).map((st, i) => {
            const stack = t.families[String(st.family || g.family || "")] || "inherit";
            const sample = h("span", { class: "type-sample" }, st.sample || "Ag 123");
            const show = () => typeLook(sample, st, stack);
            show();
            return h("div", { class: "tok-row style", "data-style": st.name || "" },
              input(st.name, (v) => { st.name = v; }, { "aria-label": "Style name", placeholder: "name" }), input(st.fontSize, (v) => { st.fontSize = v; show(); }, { "aria-label": `Size of ${st.name}` }),
              input(st.lineHeight, (v) => { st.lineHeight = v; show(); }, { "aria-label": `Line height of ${st.name}` }), input(st.fontWeight, (v) => { st.fontWeight = /^\d+$/.test(v) ? Number(v) : v; show(); }, { "aria-label": `Weight of ${st.name}` }),
              sample, input(st.usage, (v) => { st.usage = v; }, { "aria-label": `What ${st.name} is for`, placeholder: "Where and when to use it" }), drop(`Remove ${st.name || "this style"}`, () => g.styles.splice(i, 1)));
          }),
          add("Add a style", () => g.styles.push({ name: "", fontSize: "16px", lineHeight: "24px", fontWeight: 400, usage: "" })))) ),
      !t.groups.length && editable() && add("Add text styles", () => { if (!Object.keys(t.families).length) t.families.sans = "system-ui, sans-serif"; t.groups.push({ name: "Text", family: Object.keys(t.families)[0], styles: [] }); })];
  }
  const plain = (key, title, hint, sample) => [section(title, h("p", { class: "hint" }, hint), tokenTable(key, { sample }))];
  function other() {
    const keys = Object.keys(s.draft.tokens).filter((k) => !KNOWN.has(k) && s.draft.tokens[k] && Array.isArray(s.draft.tokens[k].tokens));
    return keys.length ? keys.map((k) => section(k[0].toUpperCase() + k.slice(1), tokenTable(k))) : [section("Other tokens", h("p", { class: "empty" }, "This design system has no other families of tokens (shadows, durations and the like)."))];
  }
  function components() {
    const list = s.draft.components;
    const current = list.find((c) => c.name === s.component) || null; // none chosen: the gallery
    const fresh = h("input", { type: "text", "aria-label": "New component", placeholder: "Name, like Chip", maxlength: "40", spellcheck: "false" });
    const side = h("div", { class: "comp-list" },
      h("button", { type: "button", class: "item all", id: "all-components", onclick: () => { s.component = null; paintBody(); } }, icon("grid"), h("span", { class: "name" }, "All components")),
      ...list.map((c) => h("button", { type: "button", class: "item", "aria-selected": String(c === current), "data-component": c.name, onclick: () => { s.component = c.name; paintBody(); } }, icon("component"), h("span", { class: "name" }, c.name), c.isNew && h("span", { class: "tag" }, "new"))),
      !list.length && h("p", { class: "empty" }, "No components yet."),
      editable() && h("div", { class: "inline" }, fresh, h("button", { type: "button", class: "add-row", id: "add-component", onclick: () => {
        const name = fresh.value.trim();
        if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(name) || name === "Cover" || list.some((c) => c.name === name)) return notify("A component needs a name of its own: letters and digits, starting with a letter.");
        list.push({ name, rootClass: "", readme: `# ${name}\n\nWhat it is for, when to use it, and what the screen must give it.\n`, isNew: true,
          preview: `<!-- @dsCard group="Components" height=160 -->\n<!doctype html>\n<html lang="en">\n<body>\n<div>${name}</div>\n</body>\n</html>\n` });
        s.component = name; s.draft.removed = s.draft.removed.filter((n) => n !== name);
        touch(); paintBody();
      } }, icon("plus", { size: 12 }), "Add")));
    if (!current) return [h("section", { class: "sys-section", id: "comp-gallery" }, h("h2", {}, "Components"), h("p", { class: "hint" }, list.length ? `Each is shown live, drawn with this design system's own styles. Open one to see its guidelines${editable() ? " and change it" : ""}.` : editable() ? "A component is its guidelines and a live preview. Add one to begin." : "No components yet."),
      // A press on a card opens it on the canvas (canvas-ds-edit-spec.md §1, Q-B); where there is no canvas (a view link), its page.
      list.length ? h("div", { class: "comp-grid" }, ...list.map((c) => compCard(c, () => { if (deps.openCanvas) return deps.openCanvas(s.id, c.name); s.component = c.name; paintBody(); },
        deps.openCanvas ? [["Edit on canvas", () => deps.openCanvas(s.id, c.name)], ["Guidelines and code", () => { s.component = c.name; paintBody(); }]] : null))) : null,
      editable() && side.querySelector(".inline"))];
    // The preview is live, to try the component in, and as tall as what it shows (the page inside says how tall). The
    // wheel over it scrolls this page: the page inside hands on every turn that nothing in it can use (in the app's own
    // window a frame keeps the wheel and gives nothing back).
    // Out of the page's zoom, scaled inside instead (previewDoc): under a zoomed box WebKit repainted a hover in the frame only
    // in a rect 1 / zoom of its size, so "Send money" hovered showed a band (design-exp-bugs.md 2). Its sizes: styles.css.
    const frame = h("iframe", { class: "comp-preview", sandbox: "allow-scripts", scrolling: "no", title: `Preview of ${current.name}`, referrerpolicy: "no-referrer" });
    frame.style.zoom = String(1 / UI());
    previews.add(frame); frame.component = current.name;
    const show = () => { drawing(frame); frame.srcdoc = previewDoc(current.preview, true, frame.draw); }; // the load that comes next is Baker's
    frame.addEventListener("load", () => loaded(frame, show));
    const previewBox = h("div", { class: "comp-preview-box" }, frame);
    // Stuck: the still card, as the held card looks, centred over the hidden preview. "Show again" draws it once more under the same
    // 10 s, busy until it has loaded (F5); the cover goes on that load (loaded). A right-click opens no browser menu (F4).
    frame.cover = (on) => {
      frame.classList.toggle("stuck", on); // hidden, not removed (styles.css, "Frame block")
      const was = previewBox.querySelector(":scope > [data-stuck]"), kind = frame.stuck === "reload" ? "reload" : "leave";
      if (!on || (was && was.dataset.kind !== kind)) { if (was?.contains(document.activeElement)) document.activeElement.blur(); was?.remove(); if (!on) return; }
      else if (was) return;
      const reload = kind === "reload", title = reload ? PREVIEW_RELOAD_TITLE : PREVIEW_STUCK_TITLE;
      const again = h("button", { type: "button", class: "held-take", title: reload ? PREVIEW_RELOAD_TIP : "Shows the preview once more. If it tries to leave again, this card comes back.", "aria-label": `Show “${current.name}” again`,
        onclick: (e) => whileBusy(e.currentTarget, () => new Promise((done) => { const t = setTimeout(done, 8000); frame.addEventListener("load", () => { clearTimeout(t); done(); }, { once: true }); show(); })) }, "Show again");
      previewBox.append(h("div", { class: "held-card", role: "group", "aria-label": title, "data-stuck": current.name, "data-kind": kind, onclick: (e) => e.stopPropagation(), oncontextmenu: (e) => e.preventDefault() },
        h("div", { class: "held-head" }, icon("info", { size: 16 }), h("h3", {}, title)),
        h("div", { class: "held-body" }, h("p", {}, reload ? PREVIEW_RELOAD_LEAD : PREVIEW_STUCK_LEAD)),
        again));
    };
    show();
    return [h("div", { class: "comp" }, side, h("div", { class: "comp-edit", "data-component": current.name },
      h("div", { class: "comp-head" }, h("h2", {}, current.name),
        deps.openCanvas ? h("button", { type: "button", class: "add-row", id: "edit-on-canvas", onclick: () => deps.openCanvas(s.id, current.name) }, "Edit on canvas") : null,
        editable() && h("button", { type: "button", class: "add-row", id: "remove-component", onclick: () => { list.splice(list.indexOf(current), 1); if (!current.isNew) s.draft.removed.push(current.name); s.component = null; touch(); paintBody(); } }, "Remove component")),
      h("label", { class: "field" }, h("span", {}, "Root class"), input(current.rootClass, (v) => { current.rootClass = v.trim(); }, { "aria-label": "Root class", placeholder: "The class its markup starts from, like ex-btn" })),
      h("h3", {}, "Preview"), previewBox,
      h("h3", {}, "Preview markup"), h("p", { class: "hint" }, "A small page that shows the component. The design system's stylesheet is already loaded in it. Claudesign takes a component's starting markup from here."),
      s.data.previewNotes ? h("label", { class: "notes-toggle" }, Object.assign(h("input", { type: "checkbox", id: "preview-notes", onchange: (e) => { s.showNotes = e.target.checked; show(); } }), { checked: !!s.showNotes }), "Show the preview's notes (captions and headings that say which variant is which)") : null,
      area(current.preview, (v) => { previewChanging(current.name, "code"); current.preview = v; show(); previewChanged(current.name, "code"); }, { "aria-label": "Preview markup", rows: "10", class: "code" }),
      h("h3", {}, "Guidelines"), h("p", { class: "hint" }, "Its first sentence is its summary. A model is given this when it works with the component."),
      reading("md", current.readme, (v) => { current.readme = v; }, { "aria-label": "Guidelines", rows: "12", class: "doc" })))];
  }
  /** The draft's tokens as custom properties, laid over the saved stylesheet in a preview. Only plain values are passed on;
   *  what the saved stylesheet will hold is decided by the server when the draft is saved. */
  function draftTokensCss() {
    const list = themes(), first = list[0] || "light", blocks = { [first]: [] };
    const ok = (name, value) => /^[A-Za-z0-9_-]{1,80}$/.test(name) && typeof value === "string" && value.trim() && !/[;{}<>]/.test(value);
    for (const key of Object.keys(s.draft.tokens)) {
      const fam = s.draft.tokens[key];
      if (KNOWN.has(key) && !["color", "spacing", "radius"].includes(key) || !Array.isArray(fam?.tokens)) continue;
      for (const t of fam.tokens) {
        const name = String(t?.name || "").replace(/^--/, "");
        if (t && typeof t.value === "object" && t.value) { for (const id of Object.keys(t.value)) if (ok(name, t.value[id])) (blocks[list.includes(id) ? id : first] ||= []).push(`--${name}: ${t.value[id].trim()};`); }
        else if (ok(name, String(t?.value ?? ""))) { const v = String(t.value).trim(); blocks[first].push(`--${name}: ${/^\d*\.?\d+$/.test(v) && v !== "0" && (key === "spacing" || key === "radius") ? v + "px" : v};`); }
      }
    }
    return Object.entries(blocks).map(([id, lines]) => `${id === first ? ":root" : `[data-theme="${id}"]`} { ${lines.join(" ")} }`).join("\n");
  }
  /** A component's preview as a page for a sandboxed frame: the system's saved tokens, its stylesheet as drafted, and
   *  the same policy every Baker frame has (it loads from Baker only). */
  // How tall a preview's page is, told by the page itself (its frame is sandboxed, so nothing can be read from outside).
  // Only a number is taken, from the frame on show, and held between a floor and a ceiling. The page tells it in its own
  // pixels, which its zoom makes UI() times larger; the frame, out of the page's zoom, is sized in those.
  addEventListener("message", (e) => {
    if (e.data && e.data.bkPreviewDrag === 1) { // files dragged over a preview (CATCH_DRAG): { bkPreviewDrag, phase, x, y } and nothing else
      const from = [...node.querySelectorAll("iframe")].find((f) => f.contentWindow === e.source), d = from && dragOf(e.data, ["bkPreviewDrag", "phase", "x", "y"], from);
      if (d) dispatchEvent(new CustomEvent("baker:previewdrag", { detail: d }));
      return;
    }
    if (e.data && Number.isInteger(e.data.bkPreviewReady) && Object.keys(e.data).length === 1) {
      const from = [...node.querySelectorAll("iframe")].find((f) => f.contentWindow === e.source);
      if (from) readyOf(from, e.source, e.data.bkPreviewReady);
      return;
    }
    if (e.data && Number.isInteger(e.data.bkPreviewBlank) && Object.keys(e.data).length === 1) { // blankFrames, in the preview: { bkPreviewBlank: its drawing's number }
      const from = [...node.querySelectorAll("iframe")].find((f) => f.contentWindow === e.source);
      if (from) blankOf(from, e.data.bkPreviewBlank);
      return;
    }
    if (e.data && Number.isFinite(e.data.bkPreviewRoom) && Object.keys(e.data).length === 1) { // a card's thumb (TELL_ROOM): { bkPreviewRoom: its page's height }
      const from = [...node.querySelectorAll("iframe.thumb")].find((f) => f.contentWindow === e.source);
      if (from) fitThumb(from, e.data.bkPreviewRoom);
      return;
    }
    const frame = document.querySelector("#system iframe.comp-preview"), tall = e.data && e.data.bkPreviewHeight;
    if (frame && e.source === frame.contentWindow && Number.isFinite(tall)) frame.style.height = Math.ceil(Math.max(120, Math.min(8000, Math.ceil(tall))) * UI()) + "px"; // whole pixels, as before
    const turn = e.data && e.data.bkPreviewWheel;
    if (frame && e.source === frame.contentWindow && Number.isFinite(turn)) document.querySelector("#system").scrollTop += Math.max(-600, Math.min(600, turn)) / UI(); // the frame's pixels are the screen's, #system's are zoomed
  });
  // Inside the preview: a turn of the wheel goes to whatever under the pointer can still scroll that way; any other is
  // stopped there and handed to Baker's page, once.
  const HAND_ON_WHEEL = "addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey || !e.deltaY) return; for (let el = e.target; el && el.nodeType === 1 && el !== document.documentElement && el !== document.body; el = el.parentElement) { if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY) && (e.deltaY < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return; } e.preventDefault(); parent.postMessage({ bkPreviewWheel: e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY }, '*'); }, { passive: false });";
  // How much room a preview's page needs, told by the page itself, in its own pixels: the foot of everything it draws, what is
  // pinned against the window or the page included, and not only its flow. The canvas has the same rule for a component's frame
  // (frames.js, the probe's "room", 970cc54d); that one lives inside the canvas's probe, so a preview tells its own, with the same
  // reading: an overflow clips only what it holds, a transform or a filter holds what is fixed, words kept for a screen reader and
  // what is closed out of sight count for nothing. A part laid out against the window keeps the window it was given, which grows
  // only while growing brings more of it inside (so 100vh and a padding, or a part as tall as the window and more, stops at once).
  // Told again when the window, the body, a font or a picture changes. Read only (C8), and no name of a system's (D1).
  function tellRoom(key) {
    const SKIPPED = /^(script|style|link|meta|template|noscript)$/, DRAWS = /^(img|svg|video|canvas|iframe|object|embed)$/;
    const holds = (cs) => [cs.transform, cs.translate, cs.rotate, cs.scale, cs.perspective, cs.filter, cs.backdropFilter, cs.webkitBackdropFilter].some((v) => v && v !== "none")
      || /paint|layout|strict|content/.test(cs.contain || "") || (cs.containerType && cs.containerType !== "normal") || /transform|perspective|filter|translate|rotate|scale/.test(cs.willChange || "");
    let was = null, vain = null;
    const say = () => {
      const body = document.body, bs = getComputedStyle(body), zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
      // Boxes are read in the window's units; the body's own size gives their ratio to the page's pixels, in either engine.
      const k = body.offsetHeight > 0 ? body.getBoundingClientRect().height / body.offsetHeight : zoom, W = innerWidth * k / zoom, H = innerHeight * k / zoom;
      let low = (Math.max(body.scrollHeight, body.offsetHeight) + (parseFloat(bs.marginTop) || 0) + (parseFloat(bs.marginBottom) || 0)) * k;
      const visit = (el, at) => {
        if (SKIPPED.test(el.localName)) return;
        const cs = getComputedStyle(el), place = cs.position;
        if (cs.display === "none" || cs.opacity === "0" || (cs.clip && cs.clip !== "auto" && /absolute|fixed/.test(place)) || /^inset\((50|100)%/.test(cs.clipPath || "")) return;
        const clip = place === "fixed" ? at.fixedClip : place === "absolute" ? at.absClip : at.clip, pinned = place === "fixed" && !at.held;
        const b = el.getBoundingClientRect(), box = { l: Math.max(b.left, clip.l), t: Math.max(b.top, clip.t), r: Math.min(b.right, clip.r), b: Math.min(b.bottom, clip.b) };
        const away = box.b <= 0 || box.r <= 0 || box.l >= W || (pinned && box.t >= H - 0.5); // above or beside the window, or a closed drawer under it (H is a ratio away from the boxes' own numbers: within half a pixel)
        if (cs.visibility === "visible" && box.r > box.l && box.b > box.t && !away && (cs.display !== "inline" || DRAWS.test(el.localName))) low = Math.max(low, box.b);
        if (el instanceof SVGElement) return; // an icon's own drawing
        const held = holds(cs), own = { ...clip };
        if (cs.overflowX !== "visible") { own.l = Math.max(own.l, b.left); own.r = Math.min(own.r, b.right); }
        if (cs.overflowY !== "visible") { own.t = Math.max(own.t, b.top); own.b = Math.min(own.b, b.bottom); }
        const next = { clip: own, absClip: held || place !== "static" ? own : at.absClip, fixedClip: held ? own : at.fixedClip, held: at.held || held };
        for (const c of el.children) visit(c, next);
      };
      const open = { l: -Infinity, t: -Infinity, r: Infinity, b: Infinity };
      for (const c of body.children) visit(c, { clip: open, absClip: open, fixedClip: open, held: holds(bs) });
      // Below the window by as much after it grew as before: what is there follows the window, and growing brings nothing in.
      const over = Math.max(0, low - H);
      if (vain && Math.abs(over - vain.over) > 0.5) vain = null;
      if (!vain && was && H > was.H + 0.5 && over > 0.5 && over >= was.over - 0.5) vain = { over }; // 100vh and a padding grew without end before
      was = { H, over };
      // To a hundredth: the ratio leaves 240.00000000000003 where 240 is meant, and the page rounds up, so a window that stopped
      // grew a pixel at each answer (the canvas met the same, 061854b6).
      parent.postMessage({ [key]: Math.round(((vain ? H : low) / k) * 100) / 100 }, "*");
    };
    addEventListener("load", say); addEventListener("resize", say); new ResizeObserver(say).observe(document.body);
    if (document.fonts) document.fonts.ready.then(say);
    say();
  }
  const TELL_HEIGHT = `(${tellRoom})("bkPreviewHeight");`; // the large preview: as tall as that
  const TELL_ROOM = `(${tellRoom})("bkPreviewRoom");`; // a card's thumb: its frame as tall as that, and the whole scaled into the card
  // A ⌫ nothing in the preview took never leaves it (WebKit's Back), as Baker's own page stops it (app.js; Shell's audit,
  // 2026-12-13): bubbling, after the component's own handlers; text editing, ⌘⌫ and ⌥⌫ left alone.
  const STOP_BACK = "addEventListener('keydown', (e) => { const t = e.target, text = !!(t && t.closest && t.closest('textarea, [contenteditable]:not([contenteditable=\"false\"])')) || (t && t.localName === 'input' && !t.readOnly && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/.test(t.type)); if (e.key === 'Backspace' && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !text) e.preventDefault(); });";
  // First in a preview's head, before the system's script: its page says it is ready, with its drawing's number, once per load
  // (readyOf).
  // Files dragged in from Finder over a preview (ux, 2026-12-21, (a); D2's sub-line): first in its head, before the system's
  // script, so the system's page never sees the drag. It is stopped there, marked not allowed, and its course told to Baker's page
  // (over, at most once each 100 ms; leave, out of the preview; drop; end), with the point and never the files: in Chrome the drag
  // stays with the preview even under the page's catcher, so the page says “A design system’s pictures come from its own files.”
  // and lowers its catcher from these (app.js, frameDrag). What it uses is held at the start, so the system's script can't change it after.
  // Every drag from outside the preview is taken, whatever its types say (a real drag may not say Files; a link would open in Baker's
  // window: the owner's Mac test, 2026-12-21); one begun in the preview (a real dragstart: a script's isn't trusted) is the system's own.
  const CATCH_DRAG = "(() => { const get = (C, k) => { const d = C && Object.getOwnPropertyDescriptor(C.prototype, k); return d && d.get; }, apply = Reflect.apply, up = parent, now = Date.now, dt = get(typeof DragEvent === 'function' ? DragEvent : null, 'dataTransfer') || get(MouseEvent, 'dataTransfer'), types = get(typeof DataTransfer === 'function' ? DataTransfer : null, 'types'), effect = typeof DataTransfer === 'function' && Object.getOwnPropertyDescriptor(DataTransfer.prototype, 'dropEffect'), cx = get(MouseEvent, 'clientX'), cy = get(MouseEvent, 'clientY'), stop = Event.prototype.stopImmediatePropagation, prevent = Event.prototype.preventDefault, has = Array.prototype.indexOf, tell = (phase, x, y) => up.postMessage({ bkPreviewDrag: 1, phase, x, y }, '*'); let at = 0, inside = false; addEventListener('dragstart', (e) => { if (e.isTrusted) inside = true; }, true); for (const type of ['dragenter', 'dragover', 'dragleave', 'drop', 'dragend']) addEventListener(type, (e) => { const t = dt && apply(dt, e, []); if (inside) return; apply(stop, e, []); const x = Number(cx ? apply(cx, e, []) : 0) || 0, y = Number(cy ? apply(cy, e, []) : 0) || 0; if (type === 'dragleave') { if (x <= 0 || y <= 0 || x >= innerWidth || y >= innerHeight) tell('leave', x, y); return; } if (type === 'dragend') return tell('end', x, y); apply(prevent, e, []); if (effect && effect.set) apply(effect.set, t, ['none']); if (type === 'drop') return tell('drop', x, y); if (now() - at >= 100) { at = now(); tell('over', x, y); } }, true); for (const type of ['dragend', 'pointerdown', 'pointerup', 'mousedown', 'mouseup']) addEventListener(type, () => { inside = false; }, true); })();";
  /** The system's own sheets, in a preview's order (previewDoc) and the canvas's frame (frameHeadFor): its saved tokens, the
   *  draft's tokens while it can be changed, and its stylesheet: as drafted while it can be changed, as the system serves it when
   *  it can only be looked at. */
  function systemSheets(doc) {
    const link = (href) => Object.assign(doc.createElement("link"), { rel: "stylesheet", href });
    const from = s.data.sheets, stamp = encodeURIComponent(s.data.stamps["project/tokens.json"] || "");
    const style = (css) => Object.assign(doc.createElement("style"), { textContent: css.replace(/<\/(?=style)/gi, "<\\/") });
    // Inline, its fonts are written at their keyed addresses, as the server writes them in the file it serves (rebase-css.mjs; the
    // server gives them in `fonts` only to one who may edit); the draft keeps the text as written. None given, nothing is written.
    const own = String(s.draft.bundleCss ?? ""), sheet = editable() || !from ? style(from ? keyedFonts(own, `${from}/components/`, `${from}/`, s.data.fonts) : own) : link(`${from}/components/bundle.css`);
    return [...(from ? [link(`${from}/tokens.css?at=${stamp}`)] : []), ...(editable() ? [style(draftTokensCss())] : []), sheet];
  }
  /** The system's own script, where it has one, at the end of the body, where its screens have it (the server's followShell): the
   *  one rule for the large preview (previewDoc) and the canvas's frame (frameHeadFor), so a system draws the same in both and in a
   *  screen (D2). A script that draws parts of the page (C15, such as a header's title it wraps) finds them there; from the head it
   *  ran before the body was read and found none (qa on 972c95e). */
  function systemScript(doc) {
    const from = s.data.sheets;
    if (!from || !s.data.script) return null;
    const tag = Object.assign(doc.createElement("script"), { src: `${from}/components/bundle.js` });
    doc.body.append(tag);
    return tag;
  }
  const PREVIEW_READY = (draw) => `parent.postMessage({ bkPreviewReady: ${Number.isInteger(draw) ? draw : 0} }, "*");`;
  const BLANK_FRAMES = (draw) => ` { const up = parent; (${blankFrames})(() => up.postMessage({ bkPreviewBlank: ${Number.isInteger(draw) ? draw : 0} }, "*")); }`;
  /** zoomed: the frame is out of the page's zoom (a card's thumb, the large preview), so its page is scaled here as the page is. */
  function previewDoc(markup, tall = false, draw = 0, zoomed = tall) {
    const here = location.origin, parsed = new DOMParser().parseFromString(markup, "text/html");
    const doc = document.implementation.createHTMLDocument("");
    const policy = doc.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = ["default-src 'none'", `script-src ${here} 'unsafe-inline'`, `style-src ${here} 'unsafe-inline'`, `img-src ${here} data: blob:`, `font-src ${here} data:`, `connect-src ${here}`, `base-uri ${here}`, "form-action 'none'"].join("; ");
    const base = doc.createElement("base"); base.href = here + "/";
    const ready = Object.assign(doc.createElement("script"), { textContent: PREVIEW_READY(draw) + BLANK_FRAMES(draw) }), catchDrag = Object.assign(doc.createElement("script"), { textContent: CATCH_DRAG });
    doc.head.append(policy, base, ready, catchDrag, ...systemSheets(doc));
    doc.documentElement.setAttribute("data-theme", shown());
    if (/dark|night/i.test(shown())) doc.documentElement.style.colorScheme = "dark"; // a page that paints no background of its own is dark too
    doc.body.innerHTML = parsed.body.innerHTML;
    // The page as its author laid it out: the styles in its head (how its samples are sized and placed) and what its
    // body carries. Without them a component was drawn in a page it was not made for, and did not fit.
    for (const own of parsed.head.querySelectorAll("style")) doc.head.append(Object.assign(doc.createElement("style"), { textContent: own.textContent }));
    for (const at of [...parsed.body.attributes]) if (!at.name.toLowerCase().startsWith("on")) doc.body.setAttribute(at.name, at.value);
    doc.body.style.margin = "0";
    systemScript(doc); // a component that draws itself is drawn, as on a screen
    // Shown without its notes (captions, a table's headings, remarks), where the design system says what they are: the
    // page is then the components alone. They are hidden by a rule, not taken out: a preview's own script may look for
    // them, and what it builds from a <template> is covered too. The file keeps them, and so does what the model reads.
    if (s.data.previewNotes && !s.showNotes) doc.head.append(Object.assign(doc.createElement("style"), { textContent: s.data.previewNotes + " { display: none !important; }" }));
    doc.head.append(Object.assign(doc.createElement("style"), { textContent: NO_SCROLLBARS })); // last in the head, after the system's and the page's own styles: no scroll bar takes room, as on the canvas (frames.js)
    // The live preview is scaled here, as the page around it is (its frame is out of that zoom: see where it is made).
    if (zoomed) doc.documentElement.style.zoom = String(UI());
    if (tall) { doc.documentElement.style.height = "auto"; doc.body.append(Object.assign(doc.createElement("script"), { textContent: TELL_HEIGHT + "\n" + HAND_ON_WHEEL })); }
    else if (zoomed) doc.body.append(Object.assign(doc.createElement("script"), { textContent: TELL_ROOM }));
    doc.body.append(Object.assign(doc.createElement("script"), { textContent: STOP_BACK })); // every preview, the gallery's and a shared system's too
    return locked("<!doctype html>\n" + doc.documentElement.outerHTML);
  }
  /** The system's page around a component on the canvas (canvas-ds-edit-spec.md §2.1; app.js, the component host): what previewDoc
   *  gives a preview, laid on the frame's own copy of the document (frames.js, frameMarkup's screen.frameHead), never on the
   *  draft: the system's sheets and script (after `after`, the frame's probe, so before the page's own head), the theme shown, the notes hidden unless shown, the body's margin. Not the large
   *  preview's zoom or height script (D2), nor its ready word or its drag catcher: the frame's probe does both. Answers the tags it put in. */
  function frameHeadFor() {
    return (doc, after) => {
      if (!s || after?.parentNode !== doc.head) return [];
      const own = systemSheets(doc);
      // Of the page's own head, only its styles, as previewDoc takes them (how its samples are sized and placed); the rest is left out.
      // `after` is the frame's probe; everything after it in the head is the page's own.
      for (const el of [...doc.head.children].slice([...doc.head.children].indexOf(after) + 1)) if (el.localName !== "style") el.remove();
      after.after(...own); // before the page's own styles, as previewDoc orders them
      doc.documentElement.setAttribute("data-theme", shown());
      if (/dark|night/i.test(shown())) doc.documentElement.style.colorScheme = "dark";
      for (const at of [...doc.body.attributes]) if (at.name.toLowerCase().startsWith("on")) doc.body.removeAttribute(at.name); // as previewDoc leaves them out
      doc.body.style.margin = "0";
      const script = systemScript(doc); // at the end of the body, as previewDoc and a screen have it
      if (s.data.previewNotes && !s.showNotes) doc.head.append(Object.assign(doc.createElement("style"), { textContent: s.data.previewNotes + " { display: none !important; }" }));
      return [own.at(-1), script].filter((el) => el && el.localName !== "link");
    };
  }
  const stylesheet = () => [section("Stylesheet", h("p", { class: "hint" }, "components/bundle.css: the styles of the components. It is loaded after the tokens, in every screen made with this design system."),
    reading("css", s.draft.bundleCss, (v) => { s.draft.bundleCss = v; }, { "aria-label": "Stylesheet", rows: "30", class: "code" }))];

  // ── Painting
  let bar = null, body = null;
  const leftOutSaid = () => (typeof s.data?.componentsLeftOutSaid === "string" ? s.data.componentsLeftOutSaid.trim() : "");
  // How much of the bar scrolls away before it sticks (styles.css .sys-bar's top): #system's top padding, then the bar down to
  // its parts' row. Read again when the name's row or the notes change height (a note wrapping), so the parts never move under
  // the pointer and nothing of the rows above them shows when stuck (L1). Layout lengths (offsetTop), so a zoom doesn't count.
  const headSeen = typeof ResizeObserver === "function" ? new ResizeObserver(() => setHead()) : null;
  function setHead() {
    const row = bar?.querySelector(":scope > .sys-row"), scroller = bar?.closest("#system") || node.parentElement;
    if (!row || !bar.isConnected || !row.offsetParent) return; // not laid out yet: the 86 px default stands until it is
    const y = (el) => { let t = 0; for (let n = el; n; n = n.offsetParent) t += n.offsetTop; return t; };
    const pad = scroller ? parseFloat(getComputedStyle(scroller).paddingTop) || 0 : 0;
    bar.style.setProperty("--sys-head", `${Math.round(pad + y(row) - y(bar))}px`);
  }
  function watchHead() {
    setHead();
    if (!headSeen) return;
    headSeen.disconnect();
    for (const el of bar.querySelectorAll(":scope > .sys-top, :scope > .sys-notes")) headSeen.observe(el);
  }
  function paintBar() {
    // Three rows: what this is and what can be done with it; its notes, when it has any; then its parts. The first two scroll
    // away, the parts stay (--sys-head, below). The notes (ux, 2026-12-26) are a row of their own under the name, each said whole
    // and wrapping, never cut, so a narrow window squeezes neither them nor the name; with none, there is no row (W3).
    const notes = [
      // Files from the internet (a web font's @import, a remote url(…)) are left out of every screen (C3 §4.1): said once, here,
      // on every tab and in a view link, from the server's yes/no alone; its notes name files and CSS, which are not for the
      // designer (W1). No action: a system's fonts are its owners' (D5).
      s.data.remote === true && h("span", { class: "sys-state note", id: "sys-remote", role: "note", title: REMOTE_NOTE },
        icon("info", { size: 14 }), h("span", { class: "note-words" }, "Some files aren’t loaded"), h("span", { class: "sr" }, REMOTE_NOTE)),
      // The components past the limit Baker reads (F6): said once, here, in the server's own sentence (componentsLeftOutSaid),
      // never built on the page; none at none (W3).
      leftOutSaid() && h("span", { class: "sys-state note", id: "sys-left-out", role: "note", title: leftOutSaid() },
        icon("info", { size: 14 }), h("span", { class: "note-words" }, leftOutSaid())),
    ].filter(Boolean);
    bar.replaceChildren(
      h("div", { class: "sys-top" },
        h("div", { class: "sys-name" }, h("span", { class: "mark", "aria-hidden": "true" }, icon("component", { size: 16 })), h("h1", { title: s.data.name }, s.data.name), s.data.release && h("span", { class: "rel" }, `Release ${s.data.release}`)),
        h("span", { class: "spacer" }),
        s.data.viewing ? null // a view link: the top bar says so
        : !editable() ? h("span", { class: "sys-actions" }, h("span", { class: "sys-state locked", id: "sys-state", title: s.data.why }, `Read-only: ${s.data.why}`), s.data.canCopy && deps.admin?.() !== false && h("button", { type: "button", id: "sys-copy", title: "A copy of this design system that can be changed in Claudesign", onclick: (e) => whileBusy(e.currentTarget, copy, "Copying…") }, icon("copy", { size: 14 }), "Make an editable copy"))
          : s.dirty ? h("span", { class: "sys-actions" }, h("button", { type: "button", id: "sys-discard", onclick: () => reopen(s.id, "discard") }, "Discard"), h("button", { type: "button", id: "sys-save", class: "primary", onclick: () => askSave() }, "Save changes"))
            : h("span", { class: "sys-state saved", id: "sys-state" }, icon("check", { size: 12 }), "Saved"),
        s.data.canDelete && h("button", { type: "button", class: "sys-delete", id: "sys-delete", title: s.data.usedBy ? `Delete this design system from Claudesign: ${s.data.usedBy} ${s.data.usedBy === 1 ? "file uses" : "files use"} it, and Claudesign asks first` : "Delete this design system from Claudesign", onclick: remove }, icon("trash", { size: 14 }), "Delete")),
      ...(notes.length ? [h("div", { class: "sys-notes", role: "group", "aria-label": "Notes" }, ...notes)] : []),
      h("div", { class: "sys-row" },
        h("div", { class: "segmented", role: "tablist", "aria-label": "Parts of the design system" }, ...TABS.map(([id, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(s.tab === id), "aria-checked": String(s.tab === id), "data-tab": id, onclick: () => { s.tab = id; paint(); } }, label))),
        // The theme the system is shown in. It changes what is looked at, never the design system.
        themes().length > 1 && h("div", { class: "segmented icons", id: "sys-theme", role: "radiogroup", "aria-label": "Theme shown" }, ...themes().map((id) => { const name = (s.draft.tokens.color.themes.find((t) => t.id === id) || {}).name || id, known = id === "light" || id === "dark";
          return h("button", { type: "button", role: "radio", "aria-checked": String(shown() === id), "data-theme-id": id, title: `Show in ${name}`, "aria-label": name, onclick: () => { s.theme = id; paint(); deps.shownChanged?.(); } }, known ? icon(id, { size: 14 }) : name); }))));
    // The head is read again once placeBar has moved what it moves (headSeen).
    watchHead(); placeBar();
  }
  // While one of this system's components is on the canvas, its save state and theme are shown in the canvas's top bar (app.js's
  // #edits; canvas-ds-edit-spec.md §3.1): the same elements, ids and words, moved there on each paint, and back when it leaves.
  let barSlot = null;
  function placeBar() { if (barSlot && bar) barSlot.replaceChildren(...[bar.querySelector(".sys-top > .sys-actions, .sys-top > #sys-state"), bar.querySelector("#sys-theme")].filter(Boolean)); }
  function paintBody() {
    const view = { overview, guidelines, assets, colors, type, components, stylesheet, other,
      spacing: () => plain("spacing", "Spacing", "The steps of space between and inside things.", spaceSample), radius: () => plain("radius", "Radius", "Corner radii.", radiusSample) }[s.tab];
    body.replaceChildren(...view().filter(Boolean));
    paintSamples();
  }
  function paint() {
    bar = h("div", { class: "sys-bar" }); body = h("div", { class: "sys-body", "data-tab": s.tab });
    node.dataset.shown = /dark|night/i.test(shown()) ? "dark" : "light"; // what lies behind a preview that paints no background
    node.dataset.locked = String(!editable()); // one that cannot be changed here has no chat beside it: it could only ask for what cannot be saved
    node.replaceChildren(bar, body);
    paintBar(); paintChat(); paintBody();
  }

  return { node, side, open: (id, by) => (readAsked = open(id, by)), ready: () => readAsked || Promise.resolve(), theme: () => (s ? shown() : null), show, save, confirmClose: async () => (s?.dirty ? !!(await askSave({ closing: true })) : true), busy: () => !!ask.busy, dirty: () => !!s?.dirty,
    // The chat's box, its files and pages: what a reload would lose (Shell, 2026-12-23).
    typed: () => !!ask.text.trim() || ask.files.length > 0 || !!web?.held?.(),
    modelMoved: paintReady,
    // The server started again under the page: a chat save that failed meanwhile is sent again (Shell, 2026-12-17; F16).
    keepChatAgain: (go = true) => { if (ask.thread.length) keepChat(go); },
    name: () => s?.data.name || "", focusPrompt: () => side.querySelector("#sys-prompt")?.focus(),
    // The canvas on a component (app.js, the component host; canvas-ds-edit-eng.md §2): its draft text, written only on a real
    // edit, which marks the system unsaved as a Preview markup edit does (one dirty, so Shell's saving listener is unchanged).
    id: () => s?.id || null, editable: () => editable(), why: () => s?.data.why || "", usedBy: () => s?.data.usedBy || 0,
    frameHead: () => frameHeadFor(), barTo: (slot) => { barSlot = slot; if (slot) placeBar(); else if (s && bar) paintBar(); }, component: (name) => { const c = s?.draft.components.find((x) => x.name === name); return c ? { name: c.name, rootClass: c.rootClass, readme: c.readme, preview: c.preview } : null; },
    components: () => (s ? s.draft.components.map((c) => c.name) : []),
    setPreview: (name, text) => { const c = s && editable() && s.draft.components.find((x) => x.name === name); if (!c || typeof text !== "string" || c.preview === text) return false; c.preview = text; touch(); return true; },
    onDraftReset: (fn) => { resets.add(fn); return () => resets.delete(fn); }, onPreviewChanged: (fn) => { changes.add(fn); return () => changes.delete(fn); },
    onPreviewChanging: (fn) => { changing.add(fn); return () => changing.delete(fn); } };
}

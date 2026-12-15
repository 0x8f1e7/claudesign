// The page of one design system: what it holds, and changing it (DS-4).
//
// A design system is a folder in the layout of Claude's Design System artifact. This page edits
// its files the way that layout asks for: tokens.json is the one source for tokens (the
// stylesheet is compiled from it), a component is its guidelines and its preview, and every save
// is one stamped change (who, when, through what, and a note saying why). Changes are made to a
// draft and saved together; what was there before a save is kept beside the system.
//
// Nothing here is trusted to be valid: the server checks every file again before it writes.

import { askDeleteSystem } from "./delete-system.js";
import { icon } from "./icons.js";
import { markdown, styles, stylesFacts } from "./reading.js";
import { chatKit, takeProgress, usedBy } from "./chat-kit.js";
import { whileBusy, together, SHOW_AFTER } from "./busy.js";

const TABS = [["overview", "Overview"], ["guidelines", "Guidelines"], ["assets", "Assets"], ["colors", "Colours"], ["type", "Type"], ["spacing", "Spacing"], ["radius", "Radius"], ["other", "Other tokens"], ["components", "Components"], ["stylesheet", "Stylesheet"]];
const THEMED = new Set(["color", "shadow"]); // families whose values differ by theme
const KNOWN = new Set(["color", "type", "spacing", "radius", "name", "version", "meta"]);
const clone = (v) => JSON.parse(JSON.stringify(v));
const UI = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui")) || 1; // the zoom of Baker's own UI (styles.css :root)
const hex6 = (v) => (/^#[0-9a-f]{6}$/i.test(v || "") ? v.toLowerCase() : /^#[0-9a-f]{3}$/i.test(v || "") ? "#" + [...v.slice(1)].map((c) => c + c).join("").toLowerCase() : "#000000");

/** deps: { h, post, getJson, refusal, notify, changed() → the lists that show design systems are read again, details(id) → its summary, with Remove,
 *  state() → its tab shows whether it has unsaved changes }. Returns its page (node) and its chat (side), for the sidebar. */
export function initSystemEditor(deps) {
  const { h, post, refusal, notify } = deps;
  const kit = chatKit(h); // drawn as the file's chat draws: work in progress, what stays of it, the note under an answer
  const node = h("div", { class: "sys" });
  let s = null; // { id, data, draft, tab, dirty, component }
  // Changing the system by prompt: what is typed, whether a model is working, and its last answer.
  let ask = { text: "", thread: [], busy: null, open: null, files: [] }; // files: what goes with the next request (documents, pictures, code)
  const side = h("div", { class: "sys-chat" });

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

  async function open(id) {
    const kept = s?.id === id ? { tab: s.tab, component: s.component } : null; /* read again: stay on the same part */
    s = null; node.replaceChildren(h("div", { class: "skeleton-page", "aria-label": "Loading", role: "status" }, h("i", { class: "sk title" }), h("i", { class: "sk tabs" }), h("i", { class: "sk block" }), h("i", { class: "sk block short" })));
    const data = await deps.getJson(deps.source ? deps.source(id) : `/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
    if (!data) return node.replaceChildren(h("p", { class: "empty" }, "This design system could not be read."));
    s = { id, data, draft: draftOf(data), tab: kept?.tab || "overview", dirty: false, component: kept?.component || null };
    // Its conversation, as it was left (owner, 2026-12-02: it was gone after Baker was reopened). Read once a run; kept on the server.
    if (ask.of !== id && !ask.busy && !deps.viewing) { // a view link has no chat
      const was = await deps.getJson(`/api/system/chat?id=${encodeURIComponent(id)}`).catch(() => null);
      ask.thread = was?.messages || []; ask.open = was?.open || null; ask.of = id;
    }
    deps.state?.();
    paint();
  }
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
    const out = await askDeleteSystem({ h, post, refusal, system: { id: s.id, name: s.data.name, usedBy: s.data.usedBy, usedIn: s.data.usedIn } });
    if (!out) return;
    const name = s.data.name, id = s.id;
    await deps.changed();
    deps.gone?.(id);
    notify(`“${name}” was deleted from Claudesign. Its files are kept under ${out.keptAt} in the design systems folder.`);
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
    const base = Object.fromEntries(Object.keys(files).filter((p) => p in s.data.stamps).map((p) => [p, s.data.stamps[p]]));
    let res;
    try { res = await post("/api/system/save", { id: s.id, note: s.draft.note.trim(), release: release ?? "", files, base, rootClasses, remove }); }
    catch { return "Claudesign did not answer. Check that it is still running."; }
    if (!res.ok) return await refusal(res);
    const out = await res.json(), tab = s.tab, component = s.component;
    await deps.changed();
    await open(s.id);
    if (s) { s.tab = tab; s.component = component; paint(); }
    notify(`Saved: ${out.written.length ? out.written.length + (out.written.length === 1 ? " file" : " files") : "the change"}. ${out.note}`);
    return "";
  }
  /** What the draft changes, in words, for the Save dialog. */
  function changeList() {
    const { files, rootClasses, remove, release } = changedFiles(), out = [];
    for (const p of Object.keys(files)) {
      const c = p.match(/^project\/components\/([^/]+)\/(README\.md|preview\.html)$/);
      out.push(p === "project/tokens.json" ? "Tokens" : p === "project/README.md" ? "README" : p === "project/components/bundle.css" ? "Stylesheet" : c ? `${c[1]}: ${c[2] === "README.md" ? "guidelines" : "preview"}` : p.replace(/^project\//, ""));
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
      const list = changeList(), name = s.data.name;
      const log = h("textarea", { id: "sys-save-note", rows: "3", maxlength: "280", "aria-label": "What changed", placeholder: "What changed, in a line. It is kept in the design system's history." });
      log.value = s.draft.note; log.addEventListener("input", () => { s.draft.note = log.value; });
      const error = h("p", { class: "error", role: "alert", hidden: true });
      const go = h("button", { type: "submit", class: "primary", id: "sys-save-confirm" }, closing ? "Save and close" : "Save");
      const dialog = h("dialog", { id: "sys-save-dialog", "aria-label": closing ? `${name} has unsaved changes` : `Save changes to ${name}` });
      let out = null;
      const form = h("form", { method: "dialog", onsubmit: (e) => {
        e.preventDefault();
        whileBusy(go, async () => { // a second press while it is saved does nothing
          error.hidden = true;
          const why = await write();
          if (why) { error.textContent = `It could not be saved: ${why}`; error.hidden = false; return; }
          out = "saved"; dialog.close();
        }, "Saving…");
      } },
        h("h2", {}, closing ? `Save the changes to “${name}”?` : `Save changes to “${name}”`),
        closing && h("p", { class: "hint" }, "They are only in this tab. Closing it without saving loses them."),
        list.length > 0 && h("div", { class: "save-changes" }, h("span", {}, list.length === 1 ? "1 change" : `${list.length} changes`), h("p", {}, list.slice(0, 12).join(" · ") + (list.length > 12 ? ` · and ${list.length - 12} more` : ""))),
        h("label", { class: "field" }, h("span", {}, "Change log"), log),
        error,
        h("div", { class: "buttons" },
          closing && h("button", { type: "button", class: "danger quiet", id: "sys-save-discard", onclick: () => { out = "discarded"; dialog.close(); } }, "Don't save"),
          h("span", { class: "spacer" }),
          h("button", { type: "button", id: "sys-save-cancel", onclick: () => dialog.close() }, "Cancel"), go));
      dialog.append(form);
      dialog.addEventListener("close", () => { dialog.remove(); asking = null; resolve(out); });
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
      if (!d.components[i].isNew) d.removed.push(raw);
      d.components.splice(i, 1);
      did.push(`Component ${raw} removed`);
    }
    for (const m of c.components) {
      const name = m.name.trim(), old = d.components.find((x) => x.name === name);
      if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/.test(name) || name === "Cover") { missed.push(`A component named "${name.slice(0, 40)}" can't be made: letters and digits only`); continue; }
      if (old) {
        if (m.rootClass.trim()) old.rootClass = m.rootClass.trim();
        if (m.readme) old.readme = m.readme;
        if (m.preview) old.preview = m.preview;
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
    if (!typed || ask.busy || !editable()) return;
    // An answer to the model's question goes back with the question, so it knows what is being answered.
    const prompt = (ask.open ? `${ask.open.request}\n\nYou asked: ${ask.open.questions.join(" ")}\n\nAnswer: ${typed}` : typed).slice(0, 2000);
    const stopper = new AbortController(), id = s.id, d = s.draft;
    const reply = { role: "model", pending: true, since: Date.now() };
    const files = ask.files.splice(0);
    ask.thread.push({ role: "you", text: typed, files: files.map((f) => f.name) }, reply);
    ask.busy = { since: Date.now(), stop: () => stopper.abort() };
    ask.text = "";
    paintChat();
    const done = (fields) => { ask.busy = null; Object.assign(reply, { pending: false }, fields); paintChat(); keepChat(); }; // every answer, or why there is none, is kept
    let res;
    try {
      res = await post("/api/system/ask", { id, prompt, ...(files.length ? { attachments: files } : {}), draft: { tokens: d.tokens, readme: d.readme, bundleCss: d.bundleCss,
        components: d.components.map((c) => ({ name: c.name, rootClass: c.rootClass, readme: c.readme, preview: c.preview })) } }, stopper.signal, (p) => { if (takeProgress(reply, p) && reply.pending) paintChat(); });
    } catch (e) { ask.text = typed; ask.files.push(...files); return done({ error: e.name === "AbortError" ? "Stopped. Nothing was changed." : "The model could not be asked: Claudesign did not answer. Check that it is still running." }); }
    if (!res.ok) { ask.text = typed; return done({ error: `The model could not be asked: ${await refusal(res)}` }); }
    const out = await res.json();
    const { did, missed } = applyChange(out.change);
    ask.open = out.change.questions.length ? { request: prompt, questions: out.change.questions } : null;
    const meta = usedBy(out);
    if (did.length) { s.dirty = true; deps.state?.(); }
    paint();
    done({ summary: out.change.summary, did, missed, questions: out.change.questions, meta });
  }
  /** The conversation to the server, as the chat shows it: what was asked and what came back. */
  function keepChat() {
    if (!s) return;
    post("/api/system/chat", { id: s.id, messages: ask.thread.filter((m) => !m.pending).map((m) => (m.role === "you" ? { role: "you", text: m.text, files: m.files || [] } : { role: "model", summary: m.summary || "", did: m.did || [], missed: m.missed || [], questions: m.questions || [], meta: m.meta || "", ...(m.reads?.length ? { reads: m.reads } : {}), ...(m.error ? { error: m.error } : {}) })), open: ask.open }).catch(() => {});
  }
  // The chat: what was asked and what the model did, oldest first, with the prompt under it.
  function paintChat() {
    if (!s) return side.replaceChildren();
    const last = ask.thread.findLast((m) => m.role === "model");
    const list = h("div", { class: "sys-thread chat-scroll", "aria-live": "polite" }, ...(ask.thread.length ? ask.thread.map((m) => {
      if (m.role === "you") return h("div", { class: "msg you" }, m.files?.length > 0 && h("div", { class: "ctx" }, ...m.files.map((n) => h("span", { class: "file" }, icon("doc"), h("span", { class: "name" }, n)))), h("div", { class: "bubble" }, h("p", {}, m.text)), m.text && kit.copyRow(m.text, notify, true));
      // At work: as in the file's chat. The send button stops it.
      if (m.pending) return h("div", { class: "msg model pending", id: "sys-working" }, kit.working(m, "Working…"));
      if (m.error) return h("div", { class: "msg model error", id: m === last ? "sys-answer" : null, role: "alert" }, h("p", {}, m.error));
      return h("div", { class: "msg model", id: m === last ? "sys-answer" : null },
        m.summary && Object.assign(markdown(m.summary), { className: "md said" }),
        m.summary && kit.copyRow(m.summary, notify),
        m.did.length ? h("ul", { class: "sys-did" }, ...m.did.slice(0, 14).map((t) => h("li", {}, t)), m.did.length > 14 && h("li", {}, `and ${m.did.length - 14} more`)) : !m.questions.length && h("p", { class: "meta" }, "Nothing was changed."),
        ...m.missed.map((t) => h("p", { class: "missed" }, t)),
        ...m.questions.map((q) => h("p", { class: "question" }, q)),
        m.did.length > 0 && h("p", { class: "meta note" }, "In the draft: look through the tabs, then Save changes or Discard."),
        kit.trail(m),
        h("div", { class: "foot" }, m.meta && kit.runNote(m.meta)));
    }) : [h("strong", { class: "sys-start" }, editable() ? "What should change in this design system?" : "Read-only"), h("p", { class: "empty" }, editable() ? "Say what to change in this design system: add a dark theme, make a Chip component, tighten the spacing scale. The model answers here." : `This design system is read-only: ${s.data.why}.`),
          editable() && h("p", { class: "empty" }, "Its changes land in the draft. Nothing is written until you save.")]));
    const field = h("textarea", { id: "sys-prompt", rows: "2", maxlength: "2000", spellcheck: "false", disabled: !!ask.busy || !editable(), "aria-label": "Describe a change to this design system",
      title: "Enter sends, Shift+Enter starts a new line", placeholder: ask.open ? "Answer the question…" : "Describe a change…" });
    field.value = ask.text;
    // While the model works the send button stops it, as in the file's chat: one place for both.
    const go = ask.busy ? h("button", { type: "button", id: "sys-send", class: "stop", title: "Stop", onclick: () => ask.busy?.stop() }, icon("stop"), h("span", { class: "sr" }, "Stop"))
      : h("button", { type: "submit", id: "sys-send", disabled: !ask.text.trim() || !editable(), title: "Send (Enter)" }, icon("send"), h("span", { class: "sr" }, "Send"));
    const grow = () => { field.style.height = "auto"; field.style.height = Math.min(field.scrollHeight, 160) + "px"; };
    field.addEventListener("input", () => { ask.text = field.value; if (!ask.busy) go.disabled = !ask.text.trim(); grow(); });
    field.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    const pick = side.isConnected ? deps.modelPicker?.() : null; // the model picker, while this chat is the one on screen
    // Documents, pictures and code go with a request, as with a file's (owner, 2026-12-02): to study, and build the system from.
    const take = async (list) => { if (!list.length || !editable()) return; await deps.takeFiles?.(list, ask.files); paintChat(); side.querySelector("#sys-prompt")?.focus(); };
    const chooser = h("input", { type: "file", hidden: true, multiple: true, id: "sys-file", onchange: (e) => { take([...e.target.files]); e.target.value = ""; } });
    const attachButton = h("button", { type: "button", class: "tool", id: "sys-attach", disabled: !!ask.busy || !editable(), title: "Attach documents (PDF, Word, Excel…), pictures or code for the model to study", "aria-label": "Attach documents, pictures or code", onclick: () => chooser.click() }, icon("attach"));
    const chips = ask.files.length > 0 && h("div", { class: "files", id: "sys-files", "aria-label": "Attached files" }, ...ask.files.map((f, i) => h("span", { class: "file" }, icon(f.kind === "image" ? "image" : "doc", { size: 14 }), h("span", { class: "name" }, f.name),
      h("button", { type: "button", "aria-label": `Remove ${f.name}`, title: "Remove", onclick: () => { ask.files.splice(i, 1); paintChat(); } }, icon("close", { size: 12 })))));
    field.addEventListener("paste", (e) => { const got = [...(e.clipboardData?.files || [])]; if (got.length) { e.preventDefault(); take(got); } });
    const form = h("form", { class: "sys-prompt", autocomplete: "off", onsubmit: (e) => { e.preventDefault(); send(); },
      ondragover: (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); form.classList.add("drop"); } }, ondragleave: () => form.classList.remove("drop"),
      ondrop: (e) => { e.preventDefault(); form.classList.remove("drop"); take([...(e.dataTransfer?.files || [])]); } },
      h("div", { class: "bar" }, chips || "", field, h("div", { class: "under" }, attachButton, chooser, pick, h("span", { class: "spacer" }), go)));
    // Headed as the file's chat is: its name, and what the model has cost in it so far.
    const spent = ask.thread.reduce((n, m) => n + (m.role === "model" && !m.pending ? Number(String(m.meta || "").split(" · ").find((p) => /^\$\d/.test(p))?.slice(1)) || 0 : 0), 0);
    const head = h("header", { class: "chat-head sys-chat-head" }, h("strong", {}, "Chat"), h("span", { class: "spacer" }), spent >= 0.005 && h("span", { class: "spent", title: "What the model has cost in this design system's chat so far" }, `$${spent.toFixed(2)}`));
    side.replaceChildren(head, list, form);
    list.scrollTop = list.scrollHeight;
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
  // ── The publish being watched (ux spec "Publish in parts", 2026-12-07). A large design system goes to its artifact in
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
    sourceNode.replaceWith(sourceSection());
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
  // A component's preview, small and live. Drawn only when it comes into view: a large system has many.
  // Put in one a turn after the page has painted: a frame's document is read and run as it is given, so all of them at
  // once held the design system's first paint (owner, 2026-12-03: "a small delay when open … a tab").
  const toLoad = []; let loading = false;
  const loadNext = () => { const f = toLoad.shift(); if (!f) { loading = false; return; } if (f.isConnected) f.srcdoc = f.doc(); setTimeout(loadNext, 0); };
  const seen = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); toLoad.push(e.target); }
    if (toLoad.length && !loading) { loading = true; requestAnimationFrame(() => setTimeout(loadNext, 0)); }
  });
  function compCard(c, go) {
    const frame = h("iframe", { class: "thumb", sandbox: "allow-scripts", tabindex: "-1", "aria-hidden": "true", referrerpolicy: "no-referrer", title: "" });
    frame.doc = () => previewDoc(c.preview);
    frame.addEventListener("load", () => { if (frame.hasAttribute("srcdoc")) frame.parentElement?.classList.add("ready"); });
    seen.observe(frame);
    const card = h("div", { class: "comp-card", role: "button", tabindex: "0", "data-component": c.name, "aria-label": `Open ${c.name}`, onclick: go }, h("span", { class: "thumb-box" }, frame), h("span", { class: "name" }, c.name, c.isNew && h("span", { class: "tag" }, "new")));
    card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
    return card;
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
    const setLink = async (url) => { const r = await request("/api/system/source", { id, url }); if (r.why) { sourceSaid.textContent = r.why; return; } sourceSaid.textContent = url ? "Linked." : "No longer linked."; await open(id); };
    const pull = async (e) => {
      e.target.disabled = true;
      const r = await request("/api/system/pull", { id });
      if (r.why) { e.target.disabled = false; sourceSaid.textContent = r.why; return; }
      sourceSaid.textContent = "A Terminal window opened with Claude Code. Approve saving the files there when it asks; this page shows what changed when it is done.";
      for (let i = 0; i < 300 && s?.id === id && node.isConnected; i++) {
        await new Promise((done) => setTimeout(done, 2500));
        const now = await deps.getJson(`/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
        if (now?.update) { sourceSaid.textContent = ""; await open(id); return; }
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
      // Disabled, each with its reason (F7): busy; moved part way (pressing it would only stop the same way); nothing to send.
      if (going) { publishButton.disabled = true; if (w?.force) publishButton.title = "Wait for the publish to finish"; }
      else if (moved && partial) { publishButton.disabled = true; publishButton.title = "The artifact changed while Claudesign was publishing to it. Publish over it to go on."; }
      else if (d.source && !partial && !p.changed && !p.removed) { publishButton.disabled = true; publishButton.title = "The artifact has what Claudesign has: nothing to publish."; }
    }
    if (going) { const el = w?.force ? forceButton : publishButton; queueMicrotask(() => hold(el, Date.parse(p?.since) || w?.at || 0)); } // once it is in the page, where its width can be read
    const decide = async (apply) => { const r = await request("/api/system/update", { id, apply }); if (r.why) { sourceSaid.textContent = r.why; return; } await deps.changed(); await open(id); notify(apply ? "The design system was updated. What was there before is kept with it." : "The update was dropped."); };
    return (sourceNode = section("Claude artifact", h("p", { class: "hint" }, "The Claude artifact this design system is kept in. Updating fetches it as it is now, and you see what would change before anything does. Publishing sends what was changed here, as a new version."),
      d.source ? h("p", { class: "source-line" }, h("a", { href: d.source.artifact, target: "_blank", rel: "noopener noreferrer", id: "source-link" }, "Open the artifact"), d.source.pulledAt ? ` · last updated from it ${when(d.source.pulledAt)}` : " · not updated from it yet", d.source.publishedAt ? ` · published from Claudesign ${when(d.source.publishedAt)}` : "") : null,
      u ? h("div", { class: "source-update", id: "source-update" },
          h("strong", {}, u.from.release && u.to.release && u.from.release !== u.to.release ? `Release ${u.from.release} → ${u.to.release}` : u.to.release ? `Release ${u.to.release}` : "An update is ready"),
          h("p", {}, [`${u.changed} changed`, `${u.added} added`, `${u.removed} removed`].join(" · ") + (u.changed + u.added + u.removed === 0 ? ": it is the same as what Claudesign has" : "")),
          u.to.note && h("p", { class: "hint" }, [u.to.note, u.to.by && "by " + u.to.by, when(u.to.at)].filter(Boolean).join(" · ")),
          ...u.notes.map((n) => h("p", { class: "hint" }, n)),
          h("div", { class: "inline" }, h("button", { type: "button", class: "add-row primary", id: "source-apply", onclick: () => decide(true) }, "Apply update"), h("button", { type: "button", class: "add-row", id: "source-discard", onclick: () => decide(false) }, "Discard")))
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
      list.length ? h("div", { class: "comp-grid" }, ...list.map((c) => compCard(c, () => { s.component = c.name; paintBody(); }))) : null,
      editable() && side.querySelector(".inline"))];
    // The preview is live, to try the component in, and as tall as what it shows (the page inside says how tall). The
    // wheel over it scrolls this page: the page inside hands on every turn that nothing in it can use (in the app's own
    // window a frame keeps the wheel and gives nothing back).
    // Out of the page's zoom, scaled inside instead (previewDoc): under a zoomed box WebKit repainted a hover in the frame only
    // in a rect 1 / zoom of its size, so "Send money" hovered showed a band (design-exp-bugs.md 2). Its sizes: styles.css.
    const frame = h("iframe", { class: "comp-preview", sandbox: "allow-scripts", scrolling: "no", title: `Preview of ${current.name}`, referrerpolicy: "no-referrer" });
    frame.style.zoom = String(1 / UI());
    const show = () => { frame.srcdoc = previewDoc(current.preview, true); };
    show();
    return [h("div", { class: "comp" }, side, h("div", { class: "comp-edit", "data-component": current.name },
      h("div", { class: "comp-head" }, h("h2", {}, current.name),
        editable() && h("button", { type: "button", class: "add-row", id: "remove-component", onclick: () => { list.splice(list.indexOf(current), 1); if (!current.isNew) s.draft.removed.push(current.name); s.component = null; touch(); paintBody(); } }, "Remove component")),
      h("label", { class: "field" }, h("span", {}, "Root class"), input(current.rootClass, (v) => { current.rootClass = v.trim(); }, { "aria-label": "Root class", placeholder: "The class its markup starts from, like ex-btn" })),
      h("h3", {}, "Preview"), h("div", { class: "comp-preview-box" }, frame),
      h("h3", {}, "Preview markup"), h("p", { class: "hint" }, "A small page that shows the component. The design system's stylesheet is already loaded in it. Claudesign takes a component's starting markup from here."),
      s.data.previewNotes ? h("label", { class: "notes-toggle" }, Object.assign(h("input", { type: "checkbox", id: "preview-notes", onchange: (e) => { s.showNotes = e.target.checked; show(); } }), { checked: !!s.showNotes }), "Show the preview's notes (captions and headings that say which variant is which)") : null,
      area(current.preview, (v) => { current.preview = v; show(); }, { "aria-label": "Preview markup", rows: "10", class: "code" }),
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
    const frame = document.querySelector("#system iframe.comp-preview"), tall = e.data && e.data.bkPreviewHeight;
    if (frame && e.source === frame.contentWindow && Number.isFinite(tall)) frame.style.height = Math.ceil(Math.max(120, Math.min(8000, Math.ceil(tall))) * UI()) + "px"; // whole pixels, as before
    const turn = e.data && e.data.bkPreviewWheel;
    if (frame && e.source === frame.contentWindow && Number.isFinite(turn)) document.querySelector("#system").scrollTop += Math.max(-600, Math.min(600, turn)) / UI(); // the frame's pixels are the screen's, #system's are zoomed
  });
  // Inside the preview: a turn of the wheel goes to whatever under the pointer can still scroll that way; any other is
  // stopped there and handed to Baker's page, once.
  const HAND_ON_WHEEL = "addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey || !e.deltaY) return; for (let el = e.target; el && el.nodeType === 1 && el !== document.documentElement && el !== document.body; el = el.parentElement) { if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY) && (e.deltaY < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1)) return; } e.preventDefault(); parent.postMessage({ bkPreviewWheel: e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY }, '*'); }, { passive: false });";
  const TELL_HEIGHT = "(() => { const say = () => parent.postMessage({ bkPreviewHeight: Math.max(document.body.scrollHeight, document.body.offsetHeight) + (parseFloat(getComputedStyle(document.body).marginTop) || 0) + (parseFloat(getComputedStyle(document.body).marginBottom) || 0) }, '*'); addEventListener('load', say); new ResizeObserver(say).observe(document.body); say(); })();";
  // A ⌫ nothing in the preview took never leaves it (WebKit's Back), as Baker's own page stops it (app.js; Shell's audit,
  // 2026-12-13): bubbling, after the component's own handlers; text editing, ⌘⌫ and ⌥⌫ left alone.
  const STOP_BACK = "addEventListener('keydown', (e) => { const t = e.target, text = !!(t && t.closest && t.closest('textarea, [contenteditable]:not([contenteditable=\"false\"])')) || (t && t.localName === 'input' && !t.readOnly && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/.test(t.type)); if (e.key === 'Backspace' && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !text) e.preventDefault(); });";
  function previewDoc(markup, tall = false) {
    const here = location.origin, parsed = new DOMParser().parseFromString(markup, "text/html");
    const doc = document.implementation.createHTMLDocument("");
    const policy = doc.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = ["default-src 'none'", `script-src ${here} 'unsafe-inline'`, `style-src ${here} 'unsafe-inline'`, `img-src ${here} data: blob:`, `font-src ${here} data:`, `connect-src ${here}`, `base-uri ${here}`, "form-action 'none'"].join("; ");
    const base = doc.createElement("base"); base.href = here + "/";
    const link = (href) => Object.assign(doc.createElement("link"), { rel: "stylesheet", href });
    const from = s.data.sheets, stamp = encodeURIComponent(s.data.stamps["project/tokens.json"] || "");
    // The stylesheet as drafted, while it can be changed; as the system serves it, when it can only be looked at.
    const sheet = editable() || !from ? Object.assign(doc.createElement("style"), { textContent: s.draft.bundleCss }) : link(`${from}/components/bundle.css`);
    doc.head.append(policy, base, ...(from ? [link(`${from}/tokens.css?at=${stamp}`)] : []), ...(editable() ? [Object.assign(doc.createElement("style"), { textContent: draftTokensCss() })] : []), sheet);
    // The system’s own script, where it has one, before the page’s: a component that draws itself is drawn, as on a screen.
    if (from && s.data.script) doc.head.append(Object.assign(doc.createElement("script"), { src: `${from}/components/bundle.js` }));
    doc.documentElement.setAttribute("data-theme", shown());
    if (/dark|night/i.test(shown())) doc.documentElement.style.colorScheme = "dark"; // a page that paints no background of its own is dark too
    doc.body.innerHTML = parsed.body.innerHTML;
    // The page as its author laid it out: the styles in its head (how its samples are sized and placed) and what its
    // body carries. Without them a component was drawn in a page it was not made for, and did not fit.
    for (const own of parsed.head.querySelectorAll("style")) doc.head.append(Object.assign(doc.createElement("style"), { textContent: own.textContent }));
    for (const at of [...parsed.body.attributes]) if (!at.name.toLowerCase().startsWith("on")) doc.body.setAttribute(at.name, at.value);
    doc.body.style.margin = "0";
    // Shown without its notes (captions, a table's headings, remarks), where the design system says what they are: the
    // page is then the components alone. They are hidden by a rule, not taken out: a preview's own script may look for
    // them, and what it builds from a <template> is covered too. The file keeps them, and so does what the model reads.
    if (s.data.previewNotes && !s.showNotes) doc.head.append(Object.assign(doc.createElement("style"), { textContent: s.data.previewNotes + " { display: none !important; }" }));
    // The live preview is scaled here, as the page around it is (its frame is out of that zoom: see where it is made).
    if (tall) { doc.documentElement.style.height = "auto"; doc.documentElement.style.zoom = String(UI()); doc.body.append(Object.assign(doc.createElement("script"), { textContent: TELL_HEIGHT + "\n" + HAND_ON_WHEEL })); }
    doc.body.append(Object.assign(doc.createElement("script"), { textContent: STOP_BACK })); // every preview, the gallery's and a shared system's too
    return "<!doctype html>\n" + doc.documentElement.outerHTML;
  }
  const stylesheet = () => [section("Stylesheet", h("p", { class: "hint" }, "components/bundle.css: the styles of the components. It is loaded after the tokens, in every screen made with this design system."),
    reading("css", s.draft.bundleCss, (v) => { s.draft.bundleCss = v; }, { "aria-label": "Stylesheet", rows: "30", class: "code" }))];

  // ── Painting
  let bar = null, body = null;
  function paintBar() {
    // Two rows: what this is and what can be done with it; then its parts. The first row scrolls away, the parts stay.
    bar.replaceChildren(
      h("div", { class: "sys-top" },
        h("div", { class: "sys-name" }, h("span", { class: "mark", "aria-hidden": "true" }, icon("component", { size: 16 })), h("h1", {}, s.data.name), s.data.release && h("span", { class: "rel" }, `Release ${s.data.release}`)),
        h("span", { class: "spacer" }),
        s.data.viewing ? null // a view link: the top bar says so
        : !editable() ? h("span", { class: "sys-actions" }, h("span", { class: "sys-state locked", id: "sys-state", title: s.data.why }, `Read-only: ${s.data.why}`), s.data.canCopy && deps.admin?.() !== false && h("button", { type: "button", id: "sys-copy", title: "A copy of this design system that can be changed in Claudesign", onclick: (e) => whileBusy(e.currentTarget, copy, "Copying…") }, icon("copy", { size: 14 }), "Make an editable copy"))
          : s.dirty ? h("span", { class: "sys-actions" }, h("button", { type: "button", id: "sys-discard", onclick: () => open(s.id) }, "Discard"), h("button", { type: "button", id: "sys-save", class: "primary", onclick: () => askSave() }, "Save changes"))
            : h("span", { class: "sys-state saved", id: "sys-state" }, icon("check", { size: 12 }), "Saved"),
        s.data.canDelete && h("button", { type: "button", class: "sys-delete", id: "sys-delete", title: s.data.usedBy ? `Delete this design system from Claudesign: ${s.data.usedBy} ${s.data.usedBy === 1 ? "file uses" : "files use"} it, and Claudesign asks first` : "Delete this design system from Claudesign", onclick: remove }, icon("trash", { size: 14 }), "Delete")),
      h("div", { class: "sys-row" },
        h("div", { class: "segmented", role: "tablist", "aria-label": "Parts of the design system" }, ...TABS.map(([id, label]) => h("button", { type: "button", role: "tab", "aria-selected": String(s.tab === id), "aria-checked": String(s.tab === id), "data-tab": id, onclick: () => { s.tab = id; paint(); } }, label))),
        // The theme the system is shown in. It changes what is looked at, never the design system.
        themes().length > 1 && h("div", { class: "segmented icons", id: "sys-theme", role: "radiogroup", "aria-label": "Theme shown" }, ...themes().map((id) => { const name = (s.draft.tokens.color.themes.find((t) => t.id === id) || {}).name || id, known = id === "light" || id === "dark";
          return h("button", { type: "button", role: "radio", "aria-checked": String(shown() === id), "data-theme-id": id, title: `Show in ${name}`, "aria-label": name, onclick: () => { s.theme = id; paint(); } }, known ? icon(id, { size: 14 }) : name); }))));
  }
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

  return { node, side, open, save, confirmClose: async () => (s?.dirty ? !!(await askSave({ closing: true })) : true), busy: () => !!ask.busy, dirty: () => !!s?.dirty, name: () => s?.data.name || "", focusPrompt: () => side.querySelector("#sys-prompt")?.focus() };
}

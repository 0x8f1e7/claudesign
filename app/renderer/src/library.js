// A design system's components as linked instances, part 1.
//
// The Insert card: one place where a designer finds what can go in, the file's own components ("In this file") and then its
// design system's, under the system's own name, in its order and by its names (D1). It is the token list's card reused
// (.color-picker.token-picker): a search, then the rows; Enter takes the current row, which is the first one while the keyboard
// is in the search, so "⇧I, a few letters, Enter" works. A row says what it can't do in its title (F7): "No example" (the system
// gives no element to start from), "Held" (the example holds code); either inserts nothing (ux's ruling of 2026-12-20).
// Where the pick goes is decided by the selection, and the header says it before anything is chosen (§7.3).
//
// The take at save: the file keeps its own copy of each system component it uses, in design.bake, written by the server only
// (the page never sends markup). A component inserted from the system's main is drawn from that version; at save the page asks
// the server to take that version as the file's copy, before the screens are written. A screen holding a system instance whose
// copy isn't in the file then is refused, the disk keeping its last good file, and every other screen is written (V12, F6).
//
// Nothing here knows a layer's look or writes a screen: app.js gives what it knows (the layer's kind, name, the screen's root)
// and does the edit (one undo step, V8). Nothing here calls a model (M1).

import { INSTANCE, SRC } from "./instances.js";
import { SHOW_AFTER, SHOWN_AT_LEAST, spinner } from "./busy.js";
import { viewRect } from "./view-rect.js";

/** Every word of the card and of the take, in one place (W1, W4). */
export const INSERT_WORDS = {
  plus: "Insert a component (⇧I)", // C4's "a component, a text or a frame" until Text and Frame are built (part 1 leaves them out)
  search: "Search",
  inFile: "In this file",
  nothing: "Select a screen or a layer to insert into.",
  several: "Select one screen or one layer to insert into.",
  gone: "That layer is no longer on this screen.",
  noRoot: "Select a layer in this screen to insert beside it: the screen has several layers at its top.", // ux, 2026-12-20
  into: (name) => `Insert into ${name}`,
  after: (name) => `Insert after ${name}`,
  none: (query) => `Nothing matches “${query}”.`,
  noComponents: (system) => `${system} has no components to insert.`,
  empty: "There are no components to insert. Make one with ⌥⌘K.", // ux, 2026-12-20: the card opens only where ⌥⌘K acts (C20)
  self: "A component can’t hold itself.",
  noStart: (system, name) => `Can’t be inserted: ${system} has no example of ${name} to start from.`,
  held: (system, name) => `Can’t be inserted: ${system}’s example of ${name} holds code.`,
  noExample: (system, name) => `${system} has no example of ${name} to start from.`,
  kept: (screen, system, name) => `“${screen}” wasn’t saved: Claudesign couldn’t keep its copy of ${system}’s ${name}. Try saving again.`, // ux, 2026-12-20: only with no answer, where trying again can work
  // The take refused with a reason: one sentence each, which says what gets out of it, never “Try saving again”: a `changed`
  // refused every later save the same way (a loop on main; canvas-ds-library-part2-ux.md §1.3, ux, 2026-12-21).
  refused: {
    // Part 2 §1.3, now that the review is reachable (§3): the save also reads the system's list again, so the notice comes back
    // for that component and the review shows the newer After (useLibrary's changed).
    changed: (screen, system, name) => `“${screen}” wasn’t saved: ${system} changed ${name} after you took it. Review the update, then save.`,
    gone: (screen, system, name) => `“${screen}” wasn’t saved: ${name} isn’t in ${system} any more. Detach it, or undo the insert, then save.`,
    plain: (screen, system, name) => `“${screen}” wasn’t saved: ${system}’s ${name} can’t be inserted now. Detach it, or undo the insert, then save.`,
    "no-system": (screen, system) => `“${screen}” wasn’t saved: ${system} isn’t in this Claudesign. Add it from Design systems, then save.`,
  },
  // A system instance with no copy in the file and nothing drawn from (a model's placeholder): trying again can't keep it (ux, 2026-12-21).
  placeholder: (screen, system, name) => `“${screen}” wasn’t saved: its ${name} wasn’t inserted from ${system}, so this file can’t keep it linked. Detach it or delete it, then save.`,
  structural: (value, name) => `“${value}” changes ${name}’s layers, so it can’t be chosen on an instance.`, // ux, 2026-12-20: a foot option that is off
};

// ── Updates from the system ──────────────
/** The review's refusals and Update all's skips, in the designer's words (W1, W4). */
export const UPDATE_WORDS = {
  heldOne: (screen, name) => `“${screen}” holds code, so ${name} can’t be updated in this file. Take the code out of it, then update.`,
  heldMany: (k, name) => `${k} screens that use ${name} hold code, so it can’t be updated in this file. Take the code out of them, then update.`,
  // system: its name, or null when the file has none on record: “The design system” at a sentence's start, “the design system” in
  // it (W3; ux, 2026-12-21).
  mainCode: (system, name) => `${system || "The design system"}’s new ${name} holds code, so it can’t come into this file.`,
  skipHeld: (name) => `${name} wasn’t updated: a screen that uses it holds code.`,
  skipCode: (system, name) => `${name} wasn’t updated: ${system || "the design system"}’s new one holds code.`,
  screens: (list) => `The screens: ${list}.`, // after heldMany, the whole list uncut (V2; ux, 2026-12-21)
  // What an Update says (§4.4), with the undo hint as an edit's toast has it.
  updated: (name, n) => `Updated ${name} in ${n} ${n === 1 ? "place" : "places"}.`,
  updatedAll: (m, n) => `Updated ${m} components in ${n} ${n === 1 ? "place" : "places"}.`,
  dropped: (name, k) => `${k} ${k === 1 ? "change wasn’t" : "changes weren’t"} kept: ${name} has nothing in ${k === 1 ? "its" : "their"} place now.`,
  step: (name, system) => `Update ${name} from ${system || "the design system"}`,
  stepAll: (m, system) => `Update ${m} components from ${system || "the design system"}`,
  skipMore: (k) => `${k} others weren’t updated: each row in Review says why.`,
};
const quoted = (names) => { const q = names.map((n) => `“${n}”`); return q.length < 2 ? q.join("") : `${q.slice(0, -1).join(", ")} and ${q.at(-1)}`; };
/** The review's rows (§1, §4.1): one per component that changed in the system and has an instance in this file, in the system's
 *  order. A component is updated in the whole file or not at all (Q1): any held screen that uses it (D8), or a new main that holds
 *  code (D11), turns its Update off with the reason, and Update all skips it. Reads only: nothing is written (C8).
 *  answer: GET /api/system-components's (contract §1). uses: Map(name → [{ label, held }]), one entry per instance, from every
 *  screen of the file, held ones included. → [{ name, before, after, version, used, screens, off, skip }]. */
export function updateRows(answer, uses) {
  if (!answer?.system?.present || !Array.isArray(answer.components)) return [];
  const system = answer.system.name || null, copies = answer.copies || {}, updates = new Set(answer.updates || []), missing = new Set(answer.missing || []);
  const rows = [];
  for (const c of answer.components) {
    const copy = copies[c?.name], list = uses?.get?.(c?.name) || [];
    if (!copy || !list.length) continue; // only what this file uses (§3)
    const code = !c.linkable && (c.why === "code" || c.why === "structure"); // still in the system, but it can't come in (§1.2); “missing” in the contract's list
    if (!updates.has(c.name) && !(code && missing.has(c.name))) continue;
    const screens = [...new Set(list.map((u) => u.label))], held = [...new Set(list.filter((u) => u.held).map((u) => u.label))];
    // The new main holding code comes first, said alone: taking the code out of a screen wouldn't get it in (ux, 2026-12-21).
    const off = code ? UPDATE_WORDS.mainCode(system, c.name) : held.length === 1 ? UPDATE_WORDS.heldOne(held[0], c.name) : held.length ? `${UPDATE_WORDS.heldMany(held.length, c.name)} ${UPDATE_WORDS.screens(quoted(held))}` : "";
    const skip = code ? UPDATE_WORDS.skipCode(system, c.name) : held.length ? UPDATE_WORDS.skipHeld(c.name) : "";
    rows.push({ name: c.name, before: copy.markup, after: code ? null : c.markup, version: code ? null : c.version, used: list.length, screens: screens.length, off, skip });
  }
  return rows;
}
/** The notice (part 2 §3): a component name cut with “…” at 28 characters, as the file cards cut a title; the count stays whole (V2).
 *  system: its name, or null (“The design system”, at a sentence's start: W3). */
const cut28 = (v) => (v.length > 28 ? `${v.slice(0, 27)}…` : v);
export const NOTICE_WORDS = {
  toast: (system, names) => {
    const s = system || "The design system", n = names.map(cut28);
    return n.length === 1 ? `${s} has a newer ${n[0]}.` : n.length === 2 ? `${s} has newer ${n[0]} and ${n[1]}.` : `${s} has newer ${n[0]}, ${n[1]} and ${n.length - 2} more.`;
  },
  plus: "Insert a component (⇧I), updates available", // the +'s name while anything is pending (F9: never colour alone)
  card: (n) => `Updates for ${n} ${n === 1 ? "component" : "components"}`,
  section: (system, name) => `${system || "The design system"} has a newer ${name}.`,
  review: "Review",
};
/** The review's words (part 2 §4). system: its name, or null: “the design system” inside a sentence (W3; ux, 2026-12-21). */
export const REVIEW_WORDS = {
  title: (system) => `Updates from ${system || "the design system"}`,
  hint: (system) => `These components changed in ${system || "the design system"} since this file last took them. Nothing changes here until you update.`,
  upToDate: (system) => `Everything from ${system || "the design system"} is up to date in this file.`,
  restyle: (system) => (system
    ? `Changes to ${system}’s look, such as colours or spacing, show in this file as soon as ${system} is saved. They aren’t listed here and can’t be held back.`
    : "Changes to the design system’s look, such as colours or spacing, show in this file as soon as it is saved. They aren’t listed here and can’t be held back."),
  used: (n, k) => `Used ${n} ${n === 1 ? "time" : "times"} on ${k} ${k === 1 ? "screen" : "screens"}`,
  same: "Looks the same here: the change is in its markup, such as words read by screen readers.",
  failed: "Couldn’t be drawn.",
  update: "Update",
  updateAll: "Update all",
  notNow: "Not now",
  noneNow: "None of these can be updated now: each row says why.",
};
/** Whether two versions read the same: their markups with white space folded, never their pictures (§4.1, H4). */
export const sameMarkup = (a, b) => String(a ?? "").replace(/\s+/g, " ").replace(/> </g, "><").trim() === String(b ?? "").replace(/\s+/g, " ").replace(/> </g, "><").trim();
/** A component removed from the system while the system is present (part 2 §5.1): its instances keep how they looked, from the
 *  file's copy, tagged Missing; Reset and options are off; Detach works. No toast and no dot (Q3). system: its name, or null. */
export const REMOVED_WORDS = {
  tag: "Missing",
  gone: (name, system) => `${name} isn’t in ${system || "the design system"} any more.`,
  note: (name, system) => `${name} isn’t in ${system || "the design system"} any more. This instance keeps how it looked. Detach it to keep it as layers.`,
  reset: (system) => `There’s nothing in ${system || "the design system"} to reset it to.`,
  props: (name, system) => `${name} isn’t in ${system || "the design system"} any more, so its options can’t change.`,
};
/** A file whose design system isn't in this Baker (part 2 §5.2; ux, 2026-12-21): its instances keep their layers, drawn from the
 *  file's copies, tagged Missing; Go to main, Reset and options are off; Detach works; the Insert card has no system group and
 *  says why under the file's own. The toast on open is SYSTEM_GONE's (system-gone-words.mjs). system: its recorded name, or null
 *  when none was recorded (W3). */
export const SYSTEM_MISSING = {
  tag: REMOVED_WORDS.tag,
  off: (system) => `${system || "This file’s design system"} isn’t in this Claudesign.`,
  note: (system) => (system ? `${system} isn’t in this Claudesign. This instance keeps its layers, and its look comes back when ${system} is added.`
    : "This file’s design system isn’t in this Claudesign. This instance keeps its layers, and its look comes back when the system is added."),
  insert: (system) => `${system || "This file’s design system"} isn’t in this Claudesign, so its components can’t be inserted.`,
};
/** The names the system no longer has, from its answer: in `missing` (a copy whose component is gone or no longer linkable) and not
 *  among its components. One that is still there but can't come in (code: §1.2's row; no element) is not removed. */
export function removedNames(answer) {
  if (!answer?.system?.present) return new Set();
  const there = new Set((answer.components || []).map((c) => c?.name));
  return new Set((answer.missing || []).filter((n) => typeof n === "string" && !there.has(n)));
}
/** The rows still pending in this open (§2, §3): the review's rows less those its screens already show at the system's version (an
 *  Update not saved yet: the server still lists it until the save takes the copy). drawn(name) → { version } or null. */
export const pendingRows = (rows, drawn) => rows.filter((r) => !(r.version && drawn(r.name)?.version === r.version));
/** The toast's once per change found (§3): the rows not told yet for this file at their version, and the keys to keep. told: the
 *  keys already told (an array, kept between opens); at most `cap` are kept, the newest last. versionOf(name) → the system's version
 *  of it now (a main that holds code included). */
export function toTell(flow, rows, told, versionOf, cap = 300) {
  const seen = new Set(told), fresh = rows.filter((r) => !seen.has(`${flow}|${r.name}|${versionOf(r.name) || ""}`));
  const keys = [...told, ...fresh.map((r) => `${flow}|${r.name}|${versionOf(r.name) || ""}`)].slice(-cap);
  return { fresh, keys };
}
/** What an Update says (§4.4): done: [{ name, places, dropped }] in the system's order; skipped: the rows it left (Update all). One
 *  component: “Updated {Component} in {n} places.”; several: “Updated {m} components in {n} places.”; then a dropped sentence for
 *  each component that lost changes, then the skipped rows' sentences. "" when nothing was updated or skipped. */
export function updatedSaid(done, skipped = []) {
  const did = done.filter((d) => d.places > 0), n = did.reduce((t, d) => t + d.places, 0);
  const lead = !did.length ? "" : did.length === 1 ? UPDATE_WORDS.updated(did[0].name, n) : UPDATE_WORDS.updatedAll(did.length, n);
  return [lead, ...did.filter((d) => d.dropped > 0).map((d) => UPDATE_WORDS.dropped(d.name, d.dropped)), ...skippedSaid(skipped)].filter(Boolean).join(" ");
}
/** Update all's sentences for the rows it skips (§4.4): one each for the first two, then one for the rest. */
export function skippedSaid(rows) {
  const skipped = rows.filter((r) => r.skip);
  return skipped.length <= 2 ? skipped.map((r) => r.skip) : [skipped[0].skip, skipped[1].skip, UPDATE_WORDS.skipMore(skipped.length - 2)];
}

// ── Where the new layer goes (C4 §7.3) ─────────────────────────────────────────────────────────────────────────────────
// Elements that hold no layers: what a designer reads as a picture, an icon, a field or a line.
export const HOLDS_NONE = /^(input|textarea|select|img|picture|video|audio|canvas|iframe|embed|object|svg|br|hr|wbr|meter|progress)$/i;
/** sel: null, or { several, el (null for a whole screen), screenName }. k: what app.js knows of a layer: kind(el) (layerKind's
 *  words), name(el), instanceOf(el) (the instance it is or is in, or null), root() (the screen's one root, or null), body.
 *  Returns { mode: "into" | "after", el, title }, el the parent ("into") or the layer it follows ("after"); or { why }. */
export function placeOf(sel, k) {
  if (!sel) return { why: INSERT_WORDS.nothing };
  if (sel.several) return { why: INSERT_WORDS.several };
  const el = sel.el;
  if (!el) return { mode: "into", el: k.root() || k.body, title: INSERT_WORDS.into(sel.screenName) };
  const inst = k.instanceOf(el);
  if (inst) return { mode: "after", el: inst, title: INSERT_WORDS.after(k.name(inst)) }; // its structure isn't changed (C24)
  if (el === k.root()) return { mode: "into", el, title: INSERT_WORDS.into(k.name(el)) };
  const kind = k.kind(el), holds = !HOLDS_NONE.test(el.localName) && !["text", "stand-in", "glyph", "image"].includes(kind);
  const empty = !el.firstElementChild && !(el.textContent || "").trim();
  if (holds && (empty || kind !== "component")) return { mode: "into", el, title: INSERT_WORDS.into(k.name(el)) };
  return { mode: "after", el, title: INSERT_WORDS.after(k.name(el)) };
}

// ── The rows (C4 §7.2, ux §1) ───────────────────────────────────────────────────────────────────────────────────────────
/** files: [{ name, frame }], the file's components; system: { name, components, leftOut } as GET /api/system-components gives them, or
 *  null (no system, or not read yet); query: the search; into: the file of the screen it goes in; holds(name): whether the
 *  component named would hold the one it goes in (a cycle); gone: the file's system isn't in this Baker ({ name? }, the flow
 *  open's goneSystem), said under the file's own (part 2 §5.2). Returns { groups: [{ heading, rows }], current, empty, note, leftOut }. */
export function cardRows({ files = [], system = null, query = "", into = null, holds = () => false, gone = null } = {}) {
  const q = String(query || "").trim().toLowerCase(), hit = (name) => !q || name.toLowerCase().includes(q);
  const own = files.filter((f) => hit(f.name)).map((f) => {
    const off = f.frame === into || holds(f.name) ? INSERT_WORDS.self : "";
    return { kind: "file", name: f.name, frame: f.frame, off, title: off || f.name };
  });
  const sys = system?.name || "";
  const theirs = (system?.components || []).filter((c) => hit(c.name)).map((c) => {
    if (c.linkable) return { kind: "system", name: c.name, props: c.props || null, title: c.summary ? `${c.name}\n${c.summary}` : c.name, off: "" };
    if (c.why === "no-element") { const off = INSERT_WORDS.noStart(sys, c.name); return { kind: "none", name: c.name, tag: "No example", title: off, off }; } // “Plain” withdrawn (ux, 2026-12-20)
    const off = INSERT_WORDS.held(sys, c.name); // "code", "structure", or what this page doesn't know: nothing goes in
    return { kind: "held", name: c.name, tag: "Held", title: off, off };
  });
  const groups = [own.length && { heading: INSERT_WORDS.inFile, rows: own }, theirs.length && { heading: sys, rows: theirs }].filter(Boolean);
  const note = gone && !system ? SYSTEM_MISSING.insert(gone.name || null) : system && !system.components?.length ? INSERT_WORDS.noComponents(sys) : "";
  const empty = groups.length ? "" : q ? INSERT_WORDS.none(String(query).trim()) : note ? "" : INSERT_WORDS.empty;
  // leftOut: the server's own sentence for the components past the limit Baker reads (system.leftOut, from the answer's
  // componentsLeftOutSaid), under the list whatever the search, since what is looked for may be among them; none at none (W3).
  const leftOut = system && typeof system.leftOut === "string" ? system.leftOut.trim() : "";
  return { groups, current: groups[0]?.rows[0] || null, empty, note: q && !groups.length ? "" : note, leftOut };
}

// ── The variant foot (ux §1): one row per enum or boolean property of the current row's component, preset to what its example
// shows; what is chosen goes in with the insert, in its one step. Only what differs from the preset is written (V11).
/** props: [{ name, value }] as the foot drew them; values: { name: value } as chosen. The choices that differ from the preset. */
export function changedValues(props = [], values = {}) {
  const out = {};
  for (const p of props) if (p.name in values && values[p.name] !== p.value) out[p.name] = values[p.name];
  return out;
}

// ── The card ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
/** How long the pointer rests on a row before it is current and the foot follows it (ux, 2026-12-20): so a pointer on its way
 *  to the foot doesn't change it on each row it crosses (L1). A press or an arrow key makes a row current at once. */
export const HOVER_REST = 150;

/** One card at a time. deps: h, icon. */
export function insertCard({ h, icon }) {
  let now = null;

  /** opts: { title, at: { x, y } (the pointer) | { el } (4 px under it) | { top, centre } (⇧I: the top centre of what the
   *  panels leave uncovered), rows(query) → cardRows' answer, foot(row) → { props: [{ name, type: "enum" | "boolean", options,
   *  value, off }] } or null, onChoose(row, values) → a promise of the insert, onClose(focusBack), drag: { over(clientX,
   *  clientY, row) → a promise of where a drop there lands (drawn by the page) or null, drop(at, row, values) → a promise of the
   *  insert, end() (the page takes away what it drew) }, updates() → { n, review() } or null (part 2 §3.3: the pending count and
   *  its Review, which runs once the card has closed) } */
  function open(opts) {
    close();
    const st = (now = { ...opts, query: "", busy: false, rows: [], cur: null, values: new Map(), footProps: [] });
    const search = h("input", { type: "text", "aria-label": INSERT_WORDS.search, placeholder: INSERT_WORDS.search, spellcheck: "false", oninput: (e) => { st.query = e.target.value; draw(); } });
    const list = h("div", { class: "cp-list ins-list", role: "listbox", "aria-label": "Components" });
    const title = h("span", { class: "tp-title ins-title", title: opts.title }, opts.title);
    const head = h("header", {}, title, h("span", { class: "spacer" }),
      h("button", { type: "button", class: "ico", "aria-label": "Close", title: "Close", onclick: () => close("button") }, icon("close", { size: 12 })));
    // The updates row (part 2 §3.3): first in the card and in the keyboard order, while anything is pending; its press is Review.
    const updates = h("button", { type: "button", class: "ins-updates", hidden: "", onclick: () => { const u = opts.updates?.(); close(); u?.review?.(); } });
    // The components the system has past those Baker reads (the server's sentence): under the list, outside its scroll, so it is
    // seen at once and not after the last of 200 rows; hidden at none (W3).
    const leftOutLine = h("p", { class: "cp-empty ins-note ins-left-out", hidden: "" });
    const body = h("div", { class: "cp-body" }, updates, h("label", { class: "fld cp-search" }, h("span", { class: "lead" }, icon("search", { size: 12 })), search), list, leftOutLine);
    const foot = h("div", { class: "ins-foot", role: "group", "aria-label": "Properties", hidden: "",
      onpointerenter: () => { st.inFoot = true; clearTimeout(st.rest); }, onpointerleave: () => { st.inFoot = false; } }); // with the pointer in the foot, hover changes nothing (L1)
    const card = h("div", { class: "color-picker token-picker insert-card", role: "dialog", "aria-label": "Insert" }, head, body, foot);
    const host = h("div", { class: "pin-pop color-pop" }, card);
    Object.assign(st, { host, card, search, list, foot, updates, leftOutLine });
    document.body.append(host);

    function draw() {
      const u = opts.updates?.() || null;
      updates.hidden = !u?.n;
      updates.replaceChildren(...(u?.n ? [h("span", { class: "name" }, NOTICE_WORDS.card(u.n)), h("span", { class: "ins-review" }, NOTICE_WORDS.review)] : []));
      const r = opts.rows(st.query);
      st.rows = r.groups.flatMap((g) => g.rows);
      const out = [];
      for (const g of r.groups) {
        out.push(h("div", { class: "ins-head", role: "presentation" }, g.heading));
        for (const row of g.rows) {
          const el = h("div", { class: "cp-row ins-row", role: "option", tabindex: "-1", "aria-selected": "false", title: row.title, ...(row.off ? { "aria-disabled": "true" } : {}),
            onclick: () => { if (st.dragged) return; choose(row, el); }, onpointerenter: () => rest(row), onpointerleave: () => clearTimeout(st.rest),
            onpointerdown: (e) => { clearTimeout(st.rest); setCurrent(row); dragDown(e, row, el); }, onpointermove: dragMove, onpointerup: dragUp, onpointercancel: () => dragCancel(), onlostpointercapture: () => dragCancel() },
          h("span", { class: "ins-ico" }, icon("component", { size: 14 })), h("span", { class: "name" }, row.name), row.tag ? h("span", { class: "ins-tag" }, row.tag) : null);
          row.el = el;
          out.push(el);
        }
      }
      if (r.empty) out.push(h("p", { class: "cp-empty" }, r.empty));
      if (r.note) out.push(h("p", { class: "cp-empty ins-note" }, r.note));
      leftOutLine.hidden = !r.leftOut; leftOutLine.replaceChildren(...(r.leftOut ? [r.leftOut] : [])); // set before the foot, which counts its height
      list.replaceChildren(...out);
      // The current row stays current while it is listed (the same component); else the first is.
      st.cur = (st.cur && st.rows.find((r) => r.kind === st.cur.kind && r.name === st.cur.name)) || st.rows[0] || null;
      drawFoot();
      current();
    }
    /** The current row (hover or keyboard) has the hover look while the keyboard is in the search, and the foot is its. */
    function current() {
      const a = document.activeElement;
      if (a?.classList?.contains("ins-row")) setCurrent(st.rows.find((r) => r.el === a), false);
      for (const r of st.rows) r.el.classList.toggle("is-current", a === search && r === st.cur);
    }
    /** The pointer on a row: current once it rests there HOVER_REST ms, never while the pointer is in the foot. */
    function rest(row) {
      clearTimeout(st.rest);
      if (st.inFoot) return;
      st.rest = setTimeout(() => { if (now === st && !st.inFoot) setCurrent(row); }, HOVER_REST);
    }
    function setCurrent(row, mark = true) {
      if (!row || row === st.cur || st.busy) return;
      st.cur = row;
      drawFoot();
      if (mark) current();
    }
    /** The foot (ux §1): under the list, inside the card's height, the list giving way; none for a component with no props file,
     *  nothing said (D5). Its values are kept per component while the card is open. */
    function drawFoot() {
      const row = st.cur, f = row && !row.off && opts.foot ? opts.foot(row) : null, props = f?.props || [];
      st.footProps = props;
      const line = leftOutLine.hidden ? 0 : leftOutLine.offsetHeight; // the card keeps its 280 px with the line too; the list gives way (L1)
      if (!props.length) { foot.hidden = true; foot.replaceChildren(); list.style.maxHeight = line ? `${Math.max(56, 280 - line)}px` : ""; return; }
      const key = `${row.kind}:${row.name}`;
      if (!st.values.has(key)) st.values.set(key, {});
      const chosen = st.values.get(key), val = (p) => (p.name in chosen ? chosen[p.name] : p.value);
      foot.replaceChildren(...props.map((p) => {
        if (p.type === "boolean") {
          const flip = (p.options || []).find((o) => o.value === !val(p)), why = p.off || flip?.off || ""; // the other value changes its layers: off with why
          const box = h("input", { type: "checkbox", "aria-label": p.name, disabled: !!why, "aria-disabled": why ? "true" : null, onchange: (e) => { chosen[p.name] = e.target.checked; } });
          box.checked = !!val(p);
          return h("div", { class: "ins-prop" }, h("label", { class: why ? "check off" : "check", title: why || null }, box, h("span", {}, p.name)));
        }
        const none = val(p) == null, select = h("select", { "aria-label": p.name, class: none ? "unset" : null, disabled: !!p.off, onchange: (e) => { chosen[p.name] = e.target.value; e.target.classList.remove("unset"); } },
          ...(none ? [h("option", { value: "", hidden: true }, "—")] : []), ...p.options.map((o) => h("option", { value: o.value, disabled: !!o.off, "aria-disabled": o.off ? "true" : null, title: o.off || null }, o.value))); // an option that changes the layers: shown, off, why in its title
        select.value = none ? "" : val(p);
        return h("div", { class: "ins-prop" }, h("span", { class: "ins-lab" }, p.name), h("label", { class: ["fld", "pick", p.off && "off"].filter(Boolean).join(" "), title: p.off || String(val(p) ?? "") || null }, select));
      }));
      foot.hidden = false;
      list.style.maxHeight = `${Math.max(56, 280 - foot.offsetHeight - line)}px`; // the card keeps its 280 px; the list gives way (L1)
    }
    async function choose(row, el) {
      if (now !== st || st.busy || !row || row.off) return; // off: inserts nothing, says nothing (its title said why)
      st.busy = true;
      card.setAttribute("aria-busy", "true");
      const ico = el.querySelector(".ins-ico"), was = [...ico.childNodes];
      let shownAt = 0;
      const timer = setTimeout(() => { shownAt = performance.now(); ico.replaceChildren(spinner()); }, SHOW_AFTER);
      let done;
      try { done = await opts.onChoose(row, valuesOf(row)); } catch { done = false; }
      clearTimeout(timer);
      if (shownAt) await new Promise((r) => setTimeout(r, Math.max(0, shownAt + SHOWN_AT_LEAST - performance.now())));
      if (now !== st) return;
      ico.replaceChildren(...was);
      st.busy = false; card.removeAttribute("aria-busy");
      close(done ? "chosen" : "escape"); // the insert's own words said why not, where the designer is looking (F6)
    }

    card.addEventListener("keydown", (e) => {
      const t = e.target, rows = st.rows.map((r) => r.el);
      if (st.busy) { if (e.key !== "Tab") e.preventDefault(); return; } // the other rows don't answer while one inserts (F5)
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        if (t === search && search.value) { search.value = st.query = ""; return draw(); }
        return close("escape");
      }
      if (e.key === "Tab") { // the keyboard goes round inside the card
        const all = [updates, ...card.querySelectorAll("button, input, select, .ins-row")].filter((x, k, l) => !x.disabled && x.offsetParent && l.indexOf(x) === k); // the updates row first (part 2 §3.3)
        const i = all.indexOf(document.activeElement), next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i === all.length - 1 ? 0 : i + 1);
        e.preventDefault(); return all[next]?.focus();
      }
      if (t === search && e.key === "ArrowDown" && rows.length) { e.preventDefault(); return rows[0].focus(); }
      // The updates row is the list's first item for ↑↓ (ux, 2026-12-21), never its current row, so “⇧I, a few letters, Enter” still
      // inserts: ↓ from it goes back to the first component row, ↑ to the search, as ↑ from the first row did before it.
      if (t === updates && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); return e.key === "ArrowDown" && rows.length ? rows[0].focus() : search.focus(); }
      if (t === search && e.key === "Enter") { e.preventDefault(); return void choose(st.cur, st.cur?.el); } // the current row
      if (t.classList?.contains("ins-row")) {
        const i = rows.indexOf(t), go = (n) => { e.preventDefault(); rows[clamp(n, 0, rows.length - 1)].focus(); };
        if (e.key === "ArrowDown") return go(i + 1);
        if (e.key === "ArrowUp") return i === 0 ? (e.preventDefault(), (updates.hidden ? search : updates).focus()) : go(i - 1); // an off row is reached too, so its reason is read (F7); above the first, the updates row when shown
        if (e.key === "Home") return go(0);
        if (e.key === "End") return go(rows.length - 1);
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); return void choose(st.rows[i], t); }
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) search.focus(); // the key then types into it
      }
    });
    // ── The drag (ux §2): a press on a row and 3 px of travel. The card fades out, the row keeps the pointer (captured, so nothing
    // on the canvas answers it and nothing there moves but what the page draws: L1), a chip follows it 8 px right and down, and
    // the page draws where it would land. Released over a place: the insert, one step, and the card closes. Released anywhere
    // else, or Esc: nothing, and the card comes back with the same row current.
    let drag = null;
    const valuesOf = (row) => (row === st.cur ? changedValues(st.footProps, st.values.get(`${row.kind}:${row.name}`) || {}) : {});
    function dragDown(e, row, el) {
      if (e.button !== 0 || row.off || st.busy || !opts.drag) return;
      drag = { row, el, id: e.pointerId, x: e.clientX, y: e.clientY, on: false, pending: Promise.resolve(null), seq: 0, ghost: null };
      try { el.setPointerCapture(e.pointerId); } catch {}
    }
    function dragMove(e) {
      const d = drag;
      if (!d || e.pointerId !== d.id) return;
      if (!d.on) {
        if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 3) return;
        d.on = st.dragged = true;
        setCurrent(d.row);
        card.classList.add("ins-dragging");
        d.ghost = h("div", { class: "ins-ghost", "aria-hidden": "true" }, h("span", { class: "ins-ico" }, icon("component", { size: 14 })), h("span", {}, d.row.name));
        document.body.append(d.ghost);
      }
      d.ghost.style.transform = `translate(${Math.round(e.clientX + 8)}px, ${Math.round(e.clientY + 8)}px)`;
      const seq = ++d.seq;
      d.pending = Promise.resolve(opts.drag.over(e.clientX, e.clientY, d.row)).catch(() => null).then((at) => (drag === d && d.seq === seq ? (d.at = at) : d.at ?? null));
    }
    async function dragUp(e) {
      const d = drag;
      setTimeout(() => { st.dragged = false; }); // the click that follows this release is the drag's, not a press on the row
      if (!d || e.pointerId !== d.id) return;
      drag = null;
      if (!d.on) return; // a press: its click chooses the row
      const at = await d.pending;
      d.ghost?.remove(); opts.drag.end();
      if (now !== st) return;
      if (!at) return back();
      st.busy = true;
      let done = false;
      try { done = await opts.drag.drop(at, d.row, valuesOf(d.row)); } catch { done = false; }
      if (now !== st) return;
      st.busy = false;
      if (done) close("chosen"); else back(); // a refusal said why where the designer is looking (F6)
    }
    function dragCancel() {
      const d = drag;
      if (!d) return;
      drag = null;
      try { d.el.releasePointerCapture(d.id); } catch {}
      if (!d.on) return;
      d.ghost?.remove(); opts.drag.end();
      back();
    }
    function back() { card.classList.remove("ins-dragging"); }
    st.esc = (e) => { if (now === st && drag?.on && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); dragCancel(); } };
    addEventListener("keydown", st.esc, true);
    // Esc while the card is open, wherever the keyboard is (F3, C5; ux, canvas-ds-library-ux.md, 2026-12-20): an open foot dropdown
    // closes first (its own list hears it), then the card, which gives the keyboard back to where it was opened from; the canvas
    // never hears that Esc, so C4's step waits for the next. In the card its own keys come first (Esc clears a search, then closes).
    st.escAway = (e) => {
      if (now !== st || e.key !== "Escape" || drag?.on || host.contains(e.target) || e.target?.closest?.(".select-menu")) return;
      e.preventDefault(); e.stopImmediatePropagation();
      close("escape");
    };
    addEventListener("keydown", st.escAway, true);
    // A press on a part of the card that takes no focus (its title, a heading, its padding) leaves the keyboard where it was, so
    // the next Esc is still the card's; the card itself is not made focusable (F2).
    card.addEventListener("mousedown", (e) => { if (!e.target?.closest?.("input, select, textarea, button, label, [tabindex]")) e.preventDefault(); });
    // Enter on a foot's closed dropdown inserts with the values shown (ux §1), before select.js would open its list.
    st.enter = (e) => {
      if (now !== st || e.key !== "Enter" || e.metaKey || e.ctrlKey || e.altKey || e.target?.localName !== "select" || !foot.contains(e.target) || e.target.getAttribute("aria-expanded")) return;
      e.preventDefault(); e.stopImmediatePropagation();
      choose(st.cur, st.cur?.el);
    };
    addEventListener("keydown", st.enter, true);
    card.addEventListener("focusin", current);
    card.addEventListener("focusout", () => queueMicrotask(current));

    // Where it opens (C4 §7.2): at the pointer, 4 px under the + , or at the top centre of the canvas's uncovered part, 16 px
    // under its top; always 8 px inside the window. Placed once: a search that shortens the list never moves its top (L1).
    function place() {
      if (now !== st) return;
      card.style.maxHeight = "";
      if (!st.scale) { card.style.animation = "none"; st.scale = viewRect(card).width / card.offsetWidth || 1; card.style.animation = ""; }
      const scale = st.scale, W = card.offsetWidth * scale, H = Math.min((card.offsetHeight + 1) * scale, innerHeight - 16), at = st.at || {};
      card.style.maxHeight = `${(innerHeight - 16) / scale}px`;
      let left, top;
      if (at.el) { const a = viewRect(at.el); left = a.left; top = a.bottom + 4; }
      else if (at.centre != null) { left = at.centre - W / 2; top = at.top + 16; }
      else { left = at.x ?? 8; top = at.y ?? 8; }
      left = clamp(left, 8, innerWidth - W - 8); top = clamp(top, 8, Math.max(8, innerHeight - H - 8));
      host.style.left = `${left}px`; host.style.top = `${top}px`;
      card.style.transformOrigin = "top left";
    }
    st.draw = draw; st.cancelDrag = dragCancel;
    draw();
    place();
    search.focus({ preventScroll: true });
    current();
    return api;
  }

  /** Close. `how`: "escape" or "button" give the keyboard back to the opener; "chosen" leaves it to the page. */
  function close(how = null) {
    const st = now;
    if (!st) return;
    now = null;
    removeEventListener("keydown", st.enter, true); removeEventListener("keydown", st.esc, true); removeEventListener("keydown", st.escAway, true);
    st.cancelDrag?.();
    st.host.remove();
    st.onClose?.(how === "escape" || how === "button");
  }
  /** What the rows are drawn from changed (the system's list came): drawn again, the search and the place kept. */
  function refresh() { now?.draw(); }
  const api = { open, close, isOpen: () => !!now, refresh };
  // A press outside closes it with nothing changed, and still does what it does. Not a press on what opened it.
  if (typeof window !== "undefined") addEventListener("pointerdown", (e) => {
    const t = e.target;
    if (!now || now.host.contains(t) || now.opener?.()?.contains?.(t) || t?.closest?.(".select-menu")) return; // a foot's dropdown list is its own
    close();
  }, true);
  return api;
}

// ── The file's copies, and the take at save (contract §3–§5) ────────────────────────────────────────────────────────────
const files = new Map(); // flow → { copies: { Name: { markup, version } }, drawn: Map(Name → { markup, version }) }
const stateOf = (flow) => { if (!files.has(flow)) files.set(flow, { copies: {}, drawn: new Map() }); return files.get(flow); };
let deps = { post: null, label: (screen) => screen.file, systemName: () => "", changed: () => {}, shows: () => true, shownBy: () => [] };
/** app.js's own: post(url, body) (with the per-run token), label(screen) (the screen's name as the designer reads it),
 *  systemName(flow), changed(flow) (a take refused as `changed`: the system's list is read again, part 2 §1.3), shows(flow, name,
 *  markup) (whether a screen of the file shows that version of the component now, read from its markup: drawnInForce), shownBy(flow,
 *  name, markup, not) (the file's screens, in order, with an instance that shows that version and not the other: earlierOn). */
export const useLibrary = (d) => { deps = { ...deps, ...d }; };
/** The file's copies as /api/flow gives them (systemCopies), read again at each open. */
export const setSystemCopies = (flow, copies) => { stateOf(flow).copies = { ...(copies && typeof copies === "object" ? copies : {}) }; };
export const systemCopiesOf = (flow) => stateOf(flow).copies;
/** A system component was inserted from the system's main (the file had no copy of it): the version its instances are drawn from. */
export const drewFrom = (flow, name, { markup, version }) => { stateOf(flow).drawn.set(name, { markup, version }); };
/** What a system component was last drawn from in this open, or null; set back (null: drawn from the file's copy again) by an
 *  Update's undo and redo (part 2 §2), so the next save takes what the screens show, no more. */
export const systemDrawnOf = (flow, name) => stateOf(flow).drawn.get(name) || null;
/** The version drawn since the file's copy that its screens still show, or null (part 2 §2). Read from the screens' markup each time
 *  (deps.shows), never from the record alone: a screen put back from outside the steps (a restored version, a re-read from disk)
 *  shows the copy again, so the notice comes back and the save takes nothing for it; an undo of that restore brings it back. */
export function drawnInForce(flow, name) {
  const st = stateOf(flow), d = st.drawn.get(name);
  return d && d.version !== st.copies[name]?.version && deps.shows(flow, name, d.markup) ? d : null;
}
/** While a component's screens disagree (part 2 (a′), ux, 2026-12-21): the screens that still show the file's copy though a version
 *  drawn since is in force on others (one restored after an Update), in the file's order; [] when they agree. */
export function earlierOn(flow, name) {
  const c = stateOf(flow).copies[name], d = drawnInForce(flow, name);
  return c && d ? deps.shownBy(flow, name, c.markup, d.markup) : [];
}
/** The version drawn since the copy that every screen of the file shows, or null: while they disagree it is still pending, so the
 *  notice, the Insert card's row and the review's row come back, and Update brings the others to it (part 2 (a′)). */
export const drawnEverywhere = (flow, name) => (earlierOn(flow, name).length ? null : drawnInForce(flow, name));
/** The save's words while a component's screens disagree: one toast for the screens refused (part 2 (a′), ux, 2026-12-21). */
export const MIXED_WORDS = {
  one: (screen, name, other) => `“${screen}” wasn’t saved: it has the newer ${name}, but “${other}” has the earlier one. Update ${name} again to bring every screen to it, or undo the update, then save.`,
  many: (k, name, other) => `${k} screens weren’t saved: they have the newer ${name}, but “${other}” has the earlier one. Update ${name} again to bring every screen to it, or undo the update, then save.`,
};
export const setDrawn = (flow, name, d) => { if (d) stateOf(flow).drawn.set(name, { markup: d.markup, version: d.version }); else stateOf(flow).drawn.delete(name); };

/** The main a system instance is filled and followed from (contract §2, §4): the version drawn from at insert while the file has
 *  no copy of it yet, else the file's copy; null when neither (a missing copy, part 2). Never the system's main now (4A). */
export const systemMainOf = (flow, name) => { const st = stateOf(flow), d = st.drawn.get(name), c = st.copies[name]; return d && d.version !== c?.version ? d : c || null; };
/** Before a save writes its screens: the server takes, as the file's copy, each system component the screens use that was
 *  drawn from a version the file hasn't got (a first insert). Throws only when another file is at its address now (the answer in `res`, as a save's). Resolves Map(screen → why) of the screens that
 *  hold a system instance whose copy isn't in the file after it: they are refused (the disk keeps their last good file); the
 *  others are written. Nothing to take sends nothing (V11). While a component's screens disagree (earlierOn), the file keeps its
 *  copy: nothing is taken for it, and only the screens saved that hold the newer version are refused, each with MIXED_WORDS.one;
 *  out.mixed maps them to { name, other } for the one toast of several (part 2 (a′), V12). */
export async function takeSystemCopies(flow, work) {
  const st = stateOf(flow), uses = new Map(), out = new Map();
  for (const { screen } of work) {
    const names = [...new Set([...(screen?.doc?.querySelectorAll(`[${INSTANCE}][${SRC}="system"]`) || [])].map((el) => el.getAttribute(INSTANCE)))];
    if (names.length) uses.set(screen, names);
  }
  if (!uses.size) return out;
  const want = {}, asked = new Map(), lost = new Set(), placed = new Set(); // placed: lost with no copy and nothing drawn from (a model's placeholder)
  const mixed = new Map(); // name → { other, newer: Set(screen) }: the screens disagree, so the copy stays (part 2 (a′))
  for (const names of uses.values()) for (const name of names) {
    if (mixed.has(name) || Object.hasOwn(want, name) || lost.has(name)) continue;
    const copy = st.copies[name], drawn = drawnInForce(flow, name); // what the screens show now, not the record (part 2 §2)
    const earlier = drawn && copy ? earlierOn(flow, name) : [];
    if (earlier.length) mixed.set(name, { other: deps.label(earlier[0]), newer: new Set(deps.shownBy(flow, name, drawn.markup, null)) });
    else if (drawn) { want[name] = drawn.version; asked.set(name, drawn); }
    else if (!copy) { lost.add(name); placed.add(name); } // no copy and nothing drawn from (a model's placeholder): it can't be kept
  }
  const reasons = new Map(); // name → the server's reason for refusing it (§1.3); none: no answer, said as `kept`
  if (Object.keys(want).length) {
    let taken = [];
    for (const mark of new Set([...uses.keys()].map((s) => s.mark))) try { // the mark each screen was read with goes along, as with its save: nearly always one, so one request
      const names = Object.keys(want).filter((name) => [...uses].some(([s, has]) => s.mark === mark && has.includes(name)));
      if (!names.length) continue;
      const res = await deps.post("/api/system-components/take", { flow, take: Object.fromEntries(names.map((name) => [name, want[name]])), ...(mark && { mark }) });
      if (res?.headers?.get("x-baker-reason") === "replaced") throw Object.assign(new Error("replaced"), { res });
      if (res?.ok) {
        const body = await res.json(); if (Array.isArray(body?.taken)) taken = [...taken, ...body.taken];
        for (const r of Array.isArray(body?.refused) ? body.refused : []) if (r && typeof r.name === "string" && Object.hasOwn(INSERT_WORDS.refused, r.reason)) reasons.set(r.name, r.reason);
        if ([...reasons.values()].includes("changed")) deps.changed(flow); // the notice comes back, the review with the newer After (part 2 §1.3)
      }
    } catch (e) { if (e?.res) throw e; }
    for (const name of Object.keys(want)) {
      if (taken.includes(name)) { const { markup, version } = asked.get(name); st.copies[name] = { markup, version }; } // the version asked for, whatever is drawn by now (an Update undone meanwhile: nothing is)
      else lost.add(name);
    }
  }
  const system = deps.systemName(flow) || "The design system";
  out.mixed = new Map();
  for (const [screen, names] of uses) {
    const name = names.find((n) => lost.has(n));
    if (name) { out.set(screen, (placed.has(name) ? INSERT_WORDS.placeholder : reasons.has(name) ? INSERT_WORDS.refused[reasons.get(name)] : INSERT_WORDS.kept)(deps.label(screen), system, name)); continue; }
    const split = names.find((n) => mixed.get(n)?.newer.has(screen)); // it holds the newer version: refused; one with the earlier is written
    if (split) { const { other } = mixed.get(split); out.set(screen, MIXED_WORDS.one(deps.label(screen), split, other)); out.mixed.set(screen, { name: split, other }); }
  }
  return out;
}

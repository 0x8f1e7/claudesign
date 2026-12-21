// Baker: open a flow, look at it on the canvas, inspect and edit its components.
// Edits live in memory (with undo); nothing is written to disk yet.

import { Canvas, HEADING_H } from "./canvas.js";
import { DEVICE, useProfile, parseScreen, serialize, createFrame, destroyFrame, play, linkBoxes, linkOf, linkMap, frameCurrent, renderFrame, snapshot, restoreElement, hitTest, rectOf, rectsOf, stylesOf, inspectOf, inheritedOf, shownOf, absBoxOf, fontsOf, tokensOf, preview, measure, editText, caretText, stopText, finishText, typeText, giveKeyboard, onStrayKeys, onFinishing, watchLayout, layoutRunsWith, layoutSettled, drawnOf, onFrameDrawn, onFrameBlocked, onFrameUnloaded } from "./frames.js";
import { screenNames, readable } from "./names.mjs";
import { SYSTEM_GONE, SHARED_GONE } from "./system-gone-words.mjs"; // a missing design system's words
import { canvasShown, canvasKey } from "./canvas.js"; // where the canvas takes keys: Space's test, shared by ⌫ and the tools
import { buildLayers, findLayer, textParts, ownedMedia, useLayerRule, textOf, partOfText, allWords } from "./layers.js";
import { Engine } from "./props/engine.mjs";
import { initNewFlow } from "./newflow.js";
import { initDashboard } from "./dashboard.js";
import { initSystemEditor } from "./system-editor.js";
import { webPages as makeWebPages, BUTTON as ADD, droppedOf as droppedWeb } from "./web-pages.js"; // “Add a web page…”: the “+” menu, the field, the page chips and their preview (spec-add-a-page.md)
import { chatKit, takeProgress, usedBy } from "./chat-kit.js";
import { icon, ICONS } from "./icons.js";
import { viewRect, zoomOf } from "./view-rect.js";
import { INSTANCE, OF, OVERRIDES, VARIANT as VARIANT_ATTR, COMPONENT_NAME, keptAcross, overridesOf, fillInstance, detach, instancesIn, keyedMarkup, onlyText, partByKey, ownerOf, isPlaceholder, hasOwnContent, formOf, isPlace, rootKeyOf, rootOf as oneTopOf } from "./instances.js";
import { classesOf, partsOf, fitOf } from "./fit.js";
import { checkLine } from "./check-words.mjs";
import { markdown } from "./reading.js";
import { initSelects } from "./select.js";
import { byHolder, inOrder, sigOf as partsSig, holderOf, parentAddress, topAddress } from "./drawn.js";
import { initScrollbars } from "./scrollbars.js";
import { colorPicker, parseColor, cssColor } from "./color-picker.js";
import { tokenPicker } from "./token-picker.js";
import { fitName } from "./token-name.js";
import { whileBusy, together as busyTogether, SHOW_AFTER } from "./busy.js";
import { onModelState, OFF, NOT_SET_UP, chosen, modelState, forgetToken, checkNow } from "./model-state.js";
import { wordsFor, sayFor, REFUSED_SAID } from "./model-words.mjs";
import { valueRuns, quietCode } from "./strip-code.mjs"; // the D12 rule for the hand-edit log, shared with the server (Model's, from its commit)
import { gateScreen, gateText, holdsCode, textRuns, reasonLine, WHY_ONE, WHY_MANY, KEEP_ONE, KEEP_MANY, WAY_OUT, HELD_TITLE, HELD_LEAD, HELD_BUTTON, HELD_TIP, HELD_CANT, HELD_FOCUS, HELD_SHARED, HELD_FIRST, HELD_DELETE, heldReasons, tookOut, notPutBack, notRenamed } from "./save-gate.mjs"; // #39, the save gate
import { PARENT_PROPS, WORDS as MOVE_WORDS, layoutOf, arrowDir, towardsStart, slotAt, ownSlot, sameRun, freePlan, freeMove, whyNot, sideH, sideV, holdsBox } from "./move.js";
import { chooserProps, structural, variantValues, variantBase, droppedBy, REPLACED, REPLACED_MANY, NO_MATCH } from "./variants.js"; // §3B, a system's variants on an instance
import { setOf, placeIn, shownOption, nextValue, frameName, valueWhy, PROPERTY, DEFAULT as DEFAULT_VARIANT, SET_WORDS } from "./variant-set.js"; // §4, a component's variants made by hand
import { imeCatch } from "./ime-catch.js"; // an input method's word before the frame has the keyboard (ux ruling (a), 2026-12-20)
import { roundCheck, takeCodeOut } from "./round-check.mjs"; // #39, the open side: a screen that fails it is held (shell-39-spec.md §1)

const $ = (id) => document.getElementById(id);
/** Element builder. Children are nodes or strings; strings always become text nodes. */
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k === "style") el.style.cssText = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.filter((c) => c != null && c !== false));
  return el;
};
const kit = chatKit(h, (v) => shownText(v)); // what both chats draw alike: work in progress, what stays of it, the note under an answer

// Opened from a file's shared link (/s/<address>), this is the same canvas for that one file: to look at and
// comment on. Nothing in it changes the file, and it asks the server only for what belongs to that link.
const VIEW = location.pathname.match(/^\/s\/([A-Za-z0-9_-]{32})\/?$/)?.[1] || null;
// Where a link opens, as Figma's node-id: ?page=<id>&frame=<file>. Read once, before anything rewrites the address; it
// applies to the file it came with (a shared link's one file, or ?flow=).
let anchor = (() => { const q = new URLSearchParams(location.search), page = q.get("page"), frame = q.get("frame"); return page || frame ? { flow: VIEW ? null : q.get("flow"), page, frame } : null; })();
if (VIEW) document.body.dataset.role = "viewer";
// A design system's view link (/d/<token>): its page, to look at.
const DS_VIEW = location.pathname.match(/^\/d\/([A-Za-z0-9_-]{32})\/?$/)?.[1] || null;
if (DS_VIEW) document.body.dataset.role = "system-viewer";
// Someone who may only look at a folder's files gets the same canvas for them: comments, and nothing that changes the file.
const roles = new Map(); // file → the role this person has in its folder, as the server said when the file was read
const looking = () => !!VIEW || (state.view === "editor" && state.access === "viewer");
function applyAccess() {
  const was = document.body.dataset.access === "viewer";
  state.access = VIEW ? "viewer" : roles.get(state.flow) || "owner";
  document.body.dataset.access = state.access === "viewer" ? "viewer" : "";
  if (state.access === "viewer") setMode("comments"); else if (was && state.ui === "comments") setMode("chat");
}
const state = { ds: { name: "", release: null, components: [], critics: [], themes: null }, engine: null, profiles: [], projects: [], flow: null, mode: "light", ui: "chat", view: "dashboard", screens: [], pending: [], sel: null, history: [], done: 0 };
const canvas = new Canvas({ stage: $("stage"), world: $("world"), overlay: $("overlay"), onPick, onHover, onMarquee, onDouble, onTextPress, onView: (v) => { renderStatus(v); placePops(); placeRename(); placeHeldCards(); }, onLabelAction: (item, action) => (action === "focus" || action === "play" ? openFocus(item) : downloadPicture(item)), onMenu: canvasMenu });
// A frame name's download icon is off while a screen of the file is held, why in its tooltip (#39 §6, F7), as Share's Pictures.
canvas.iconOff = (item, action) => (action === "download" ? heldPictureWhy(item.frame.screen.file) : "");
// The panels that float over the canvas, where they are now: the chat, the tools, the sidebar and the box above it, the
// zoom bar. Fitting, zooming from the middle and bringing a name into view use what they leave uncovered (canvas.visible).
canvas.cover = () => {
  if (state.view !== "editor") return [];
  const stage = $("stage").getBoundingClientRect();
  return ["left", "mode", "side", "view-box", "zoom"].map($).filter((el) => el && getComputedStyle(el).display !== "none").map((el) => {
    const r = viewRect(el);
    return { l: r.left - stage.left, t: r.top - stage.top, r: r.right - stage.left, b: r.bottom - stage.top };
  });
};

// ── Icons on the fixed chrome ──
// An icon alone is a control's label only where its meaning is common (themes, help); it then has
// a name for a screen reader and the same words as a tooltip. Navigation keeps its word beside it.
$("help").replaceChildren(icon("help"));
for (const b of $("theme").children) {
  const name = { light: "Light theme", dark: "Dark theme", both: "Both themes" }[b.dataset.mode];
  b.replaceChildren(icon(b.dataset.mode)); b.title = name; b.setAttribute("aria-label", name);
}
for (const b of $("mode").children) b.replaceChildren(icon({ chat: "select", edit: "tune" }[b.dataset.ui] || b.dataset.ui));
$("share").addEventListener("click", () => (state.view === "system" ? systemShareDialog(state.system) : shareDialog()));
$("prompt-unscope").addEventListener("click", () => select(null));
/** The model picker lives in the composer in use: a file's chat, or an open design system's. */
const modelEl = document.getElementById("model"); // held here: it moves between composers, and one of them may be off the page
const modelMore = document.getElementById("model-more"); // with it: which Claude model, and the effort
// Wherever the menus are put, they are drawn for what that composer's requests are about: a design system's chat showed the
// choice kept for files (Opus) while it sent its own (none: Sonnet answered).
const modelPicker = () => { queueMicrotask(() => { modelEl.after(modelMore); showModelMore(); }); return modelEl; };
const VARIANT = { sonnet: "Sonnet", opus: "Opus", haiku: "Haiku", "claude-sonnet-5-5": "Sonnet 5.5", "claude-opus-5-5": "Opus 5.5", "claude-haiku-5-5": "Haiku 5.5", "claude-fable-5-2": "Fable 5.2" }, EFFORT = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" };
// Which Claude model and what effort are remembered for each kind of thing a request is about: one layer, one screen,
// the whole file, a design system. Every kind starts on the model as set up, at its default effort; a layer too (Q2, owner,
// 2026-12-16, "all except test": until then it started on the cheapest at low effort). What the designer chooses for a kind
// is kept for that kind.
const KIND_NAME = { layer: "a layer", screen: "a screen", file: "the whole file", system: "a design system" };
const KIND_START = { layer: { variant: "", effort: "" }, screen: { variant: "", effort: "" }, file: { variant: "", effort: "" }, system: { variant: "", effort: "" } };
const chosenFor = (kind) => { const kept = store.get("baker.models", {}); return { ...KIND_START[kind], ...(kept && typeof kept === "object" && kept[kind] && typeof kept[kind] === "object" ? kept[kind] : {}) }; };
const kindNow = () => (state.view === "system" ? "system" : state.view !== "editor" ? "file" : { layer: "layer", all: "file" }[promptScope()?.kind] || "screen");
/** The kind a request to the server is about, from what it asks for. */
// A step of a request about the whole file runs on the model chosen for it, the one the composer showed when it was sent,
// not the one kept for a screen (owner, 2026-12-03: "not so smart even using the same model"). Not sent: JSON drops a symbol key.
const AS_KIND = Symbol("kind");
const kindOf = (url, body) => body[AS_KIND] || (url === "/api/prompt" ? (body.scope === "layer" ? "layer" : "screen") : url === "/api/prompt/many" ? (body.kind === "file" ? "file" : "screen") : url === "/api/system/ask" ? "system" : url === "/api/brief" || url === "/api/file/ask" || url === "/api/build" || url === "/api/build/flow" || url === "/api/repair" ? "file" : "screen"); // Fix all goes with the model the build used (contract §3) // building a new file's screens goes with the plan: the model chosen where the file is started
/** The model as a request names it: the one chosen, with the Claude model and effort kept for that kind of request, if it takes them. */
const modelChoice = (kind = kindNow()) => { const m = (state.models || []).find((x) => x.id === state.model), c = chosenFor(kind); return m?.variants ? [state.model, m.variants.includes(c.variant) ? c.variant : "", m.efforts.includes(c.effort) ? c.effort : ""].join("|").replace(/\|+$/, "") : state.model; };
const variantEl = document.getElementById("model-variant"), effortEl = document.getElementById("model-effort"); // held: they leave the page with a composer that is closed (the new-file page, a design system's chat)
const effortGlyph = document.getElementById("effort-glyph"), pickerTip = { model: modelEl.title, variant: variantEl.title, effort: effortEl.title }; // the tooltips as they read with the whole words
function showModelMore() {
  const m = (state.models || []).find((x) => x.id === state.model);
  modelMore.hidden = !m?.variants;
  if (!m?.variants) return fitPicker();
  const opt = (value, words) => h("option", { value, "data-menu": words }, words); // the menu has the whole words, whatever the field shows (fitPicker)
  variantEl.replaceChildren(opt("", VARIANT[m.model] || "Default"), ...m.variants.filter((v) => v !== m.model).map((v) => opt(v, VARIANT[v] || v)));
  effortEl.replaceChildren(opt("", "Effort"), ...m.efforts.map((v) => opt(v, EFFORT[v] || v)));
  const kind = kindNow(), c = chosenFor(kind);
  variantEl.value = m.variants.includes(c.variant) ? c.variant : ""; effortEl.value = m.efforts.includes(c.effort) ? c.effort : "";
  modelMore.dataset.kind = kind;
  pickerTip.variant = `Which Claude model answers a request about ${KIND_NAME[kind]}. Remembered for that; a larger one is slower and costs more.`;
  pickerTip.effort = `How hard the model thinks about a request about ${KIND_NAME[kind]}. Remembered for that; more effort is slower and costs more.`;
  fitPicker();
}
// ── The picker in a narrow chat (MS-7b, model-composer-row-spec.md §1, amended 2026-12-12) ──
// The steps, right to left: 0 the words; 1 the effort as bars; 2 the variant's first word; 3 no chevrons; 4 the model's
// whole words that fit, then "…" (a first word wider than all the room is cut where it must, the whole in the tooltip and the
// menu: the lead's decision, 2026-12-12). Each step keeps the ones before it. The room never depends on the picker (the
// spacer takes the rest), so a step cannot flicker.
// - A resize (the row's size: the chat's edge, the window, --ui; the fonts) fits the row whole: the first step that fits.
// - A value chosen (or the kind's choice coming back) never moves a field to its left (L1): those keep their step, so their
//   width, form and gap; the changed field and those to its right take max(their step, what they need). The next resize
//   makes the row whole again. Each field carries its own step (data-fit); the row carries the tightest.
// - From step 3 the variant's room is the widest family's, so another variant always fits beside a model that is kept: at
//   step 3 in the test, at step 4 in where the model's words are cut.
// The words are measured with one canvas ruler in the select's own font, as fitDevice is, and written as widths in Chrome and
// WebKit alike: field-sizing and the WebKit fallback no longer size these three. Only a chat's row is fitted; the new-file
// page keeps the whole words.
const FIT_PAD = [26, 10], FIT_GLYPH = [42, 26], FIT_GAP = [4, 2]; // as styles.css draws a field: 6 + 20 with the chevron, 5 + 5 from step 3; the bars are 16; the picker's own gaps
let pickerRow = null, pickerRoom = null, pickerRuler = null, glyphDrawn = "", fitted = null; // fitted: the words and each field's step, as last drawn
const pickerFit = new ResizeObserver(() => fitPicker(true)); // before paint: a drag of the chat's edge never shows a frame with the effort under Send
document.fonts?.ready.then(() => fitPicker(true));
/** A reason's line given less than 48 px is hidden in its place rather than shown as a letter and "…" (ux review of C3):
 *  still read with Send through aria-describedby, its whole in Send's tooltip. */
const thinLine = (el) => { if (el) el.classList.toggle("thin", el.clientWidth < 48); };
function fitPicker(resized = false) {
  queueMicrotask(() => thinLine(modelEl.closest(".under")?.querySelector("#sys-ready"))); // once the picker is fitted, whatever way it leaves
  const row = modelEl.closest(".under"), chat = !!row?.matches("#prompt .under, .sys-prompt .under"), more = !modelMore.hidden, fields = [modelEl, variantEl, effortEl];
  if (row !== pickerRow) { if (pickerRow) pickerFit.unobserve(pickerRow); pickerRow = row; pickerRoom = null; if (row) pickerFit.observe(row); }
  for (const s of fields) for (const o of s.options) o.removeAttribute("label");
  if (chat && (resized || pickerRoom === null)) { pickerRoom = roomOf(row); fitted = null; }
  const words = [modelEl, variantEl, effortEl].map((s) => s.selectedOptions[0]?.textContent || ""), [M, V, E] = words;
  if (!chat || pickerRoom === null) { // not a chat's row, or not on screen: the whole words, the usual tooltips
    for (const s of [...fields, modelMore]) { s.style.width = ""; delete s.dataset.fit; }
    modelEl.title = pickerTip.model; variantEl.title = pickerTip.variant; effortEl.title = pickerTip.effort;
    modelEl.setAttribute("aria-label", "Model"); variantEl.setAttribute("aria-label", "Which Claude model");
    fitted = null;
    return;
  }
  const w = (t) => Math.ceil(pickerRuler.measureText(t).width), word1 = (t) => t.split(" ")[0], inSlot = modelEl.parentElement !== row, k = (s) => (s >= 3 ? 1 : 0);
  const widest = more ? Math.max(0, ...[...variantEl.options].map((o) => w(word1(o.textContent)))) : 0;
  // Each field's box at its step; the gap after the model (in a file's chat, #model-slot's) goes with the model, the one after
  // the variant with the variant. In a design system's chat the model and the rest are the row's own items: that gap is in the room.
  const gapAfterModel = (sm) => (more && inSlot ? FIT_GAP[k(sm)] : 0);
  const variantBox = (sv, wide) => (more ? FIT_PAD[k(sv)] + (wide && sv >= 3 ? widest : w(sv >= 2 ? word1(V) : V)) + FIT_GAP[k(sv)] : 0);
  const effortBox = (se) => (more ? (se >= 1 ? FIT_GLYPH[k(se)] : FIT_PAD[0] + w(E)) : 0);
  const modelWords = (sm) => (sm === 4 ? cutWords(M, pickerRoom - FIT_PAD[1] - gapAfterModel(4) - variantBox(4, true) - effortBox(4), w) : M);
  const total = ([sm, sv, se], wide) => FIT_PAD[k(sm)] + w(modelWords(sm)) + gapAfterModel(sm) + variantBox(sv, wide) + effortBox(se);
  // Which fields changed since the last fit: from the first one, the rest of the row re-fits; before it, nothing moves.
  const from = !fitted || fitted.more !== more ? 0 : words.findIndex((t, i) => t !== fitted.words[i]);
  let steps;
  if (from === -1) steps = fitted.steps;
  else {
    const kept = fitted && from > 0 ? fitted.steps.slice(0, from) : [], least = fitted ? Math.max(...fitted.steps.slice(from)) : 0;
    const at = (s) => [...kept, ...Array(3 - from).fill(s)];
    // The model's own form is chosen (a resize, a model chosen): from step 3 the variant is given the widest family's room.
    const s = [0, 1, 2, 3].find((s) => s >= least && total(at(s), from === 0) <= pickerRoom) ?? 4;
    steps = at(s);
  }
  fitted = { words, more, steps };
  const [sm, sv, se] = steps, tightest = Math.max(...steps);
  const set = (el, step) => { if (el.dataset.fit !== String(step)) el.dataset.fit = step; };
  set(row, more ? tightest : sm); set(modelEl, sm); if (inSlot) set(modelEl.parentElement, sm);
  const shown = modelWords(sm), short = [shown !== M, more && sv >= 2 && word1(V) !== V, more && se >= 1];
  modelEl.style.width = `${FIT_PAD[k(sm)] + w(shown)}px`;
  if (short[0]) modelEl.selectedOptions[0].label = shown;
  modelEl.title = short[0] ? `${M}\n${pickerTip.model}` : pickerTip.model;
  modelEl.setAttribute("aria-label", short[0] ? `Model: ${M}` : "Model");
  if (!more) return;
  // A step change shows at once, the effort's words as much as its bars: no colour transition in the frame it happens (F8).
  if (effortEl.dataset.fit !== String(se)) { effortEl.dataset.still = ""; requestAnimationFrame(() => requestAnimationFrame(() => delete effortEl.dataset.still)); }
  set(variantEl, sv); set(modelMore, sv); set(effortEl, se);
  variantEl.style.width = `${FIT_PAD[k(sv)] + w(sv >= 2 ? word1(V) : V)}px`;
  if (short[1]) variantEl.selectedOptions[0].label = word1(V);
  variantEl.title = short[1] ? `${V}\n${pickerTip.variant}` : pickerTip.variant;
  variantEl.setAttribute("aria-label", short[1] ? `Which Claude model: ${V}` : "Which Claude model");
  effortEl.style.width = `${effortBox(se)}px`;
  effortEl.title = short[2] ? `Effort: ${effortEl.value ? E : "the model decides"}\n${pickerTip.effort}` : pickerTip.effort;
  // The bars: one per effort the model lists, the level's and those under it filled, the rest at 0.3 ("Effort": all at 0.3).
  const bars = effortEl.options.length - 1, level = effortEl.selectedIndex, drawn = `${bars}/${level}`;
  if (drawn !== glyphDrawn) {
    glyphDrawn = drawn;
    effortGlyph.innerHTML = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">${Array.from({ length: bars }, (_, i) => `<rect x="${1 + 3 * i}" y="${10 - 2 * i}" width="2" height="${4 + 2 * i}" rx="0.5"${i < level ? "" : ' opacity="0.3"'}/>`).join("")}</svg>`;
  }
}
/** The room for the picker in its row, in the row's own px (those of the ruler and of style.width under the interface's zoom):
 *  the row's width less its other items, its gaps and the spacer's least. null while the row is not on screen.
 *  Widths are read from the boxes, to the fraction, not from clientWidth/offsetWidth: those are whole px, rounded in Chrome
 *  and floored in WebKit (340.748 reads 341 and 340), so each step came 1 px earlier in WebKit (Canvas's QA, 2026-12-13).
 *  viewRect gives the window's px in either engine; the zoom the row is drawn at is divided out. */
function roomOf(row) {
  const z = zoomOf(row) || 1, own = (el) => viewRect(el).width / z, width = own(row);
  if (!width) return null;
  const rs = getComputedStyle(row), gap = parseFloat(rs.columnGap) || 0, mine = new Set([modelEl, modelMore, modelEl.parentElement]);
  const flow = [...row.children].filter((c) => { const s = getComputedStyle(c); return s.display !== "none" && s.position !== "absolute" && s.position !== "fixed"; });
  let room = width - parseFloat(rs.borderLeftWidth) - parseFloat(rs.borderRightWidth) - parseFloat(rs.paddingLeft) - parseFloat(rs.paddingRight) - gap * (flow.length - 1);
  for (const c of flow) room -= mine.has(c) ? 0 : c.matches(".spacer") ? parseFloat(getComputedStyle(c).flexBasis) || 0 : own(c);
  const cs = getComputedStyle(modelEl);
  (pickerRuler ||= document.createElement("canvas").getContext("2d")).font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  return room;
}
/** A name in as many whole words as fit the room, then "…". Words break at a space, "-", "_", "/" or ".", and no break is
 *  kept before the "…" ("gpt-4o-mini" reads "gpt-4o…"). A first word wider than the room is cut where it must (the one case
 *  cut mid-word). The whole name, when it fits. */
function cutWords(name, room, w) {
  if (w(name) <= room) return name;
  const ch = [...name];
  const bare = (t) => t.replace(/[\s\-_/.]+$/, ""); // no break left before the "…": "gpt-4o…", not "gpt-4o-…"
  for (let i = ch.length - 2; i > 0; i--) if (/[\s\-_/.]/.test(ch[i])) { const t = bare(ch.slice(0, i).join("")); if (t && w(`${t}…`) <= room) return `${t}…`; }
  for (let i = ch.length - 1; i > 1; i--) { const t = bare(ch.slice(0, i).join("")); if (t && w(`${t}…`) <= room) return `${t}…`; }
  return `${ch[0] || ""}…`;
}
const keepChoice = () => { const kept = store.get("baker.models", {}), all = kept && typeof kept === "object" ? kept : {}; store.set("baker.models", { ...all, [kindNow()]: { variant: variantEl.value, effort: effortEl.value } }); renderPrompt(); };
variantEl.addEventListener("change", keepChoice);
effortEl.addEventListener("change", keepChoice);
/** The icon for a screen size: by how wide it is, whatever a design system calls it. */
const deviceIcon = (d) => (d.width < 600 ? "phone" : d.width < 1100 ? "tablet" : "desktop");
window.baker = { canvas, state, refresh, replace, undo, select, readDrawn, redrawDashboard: () => dashboard?.render(), refreshFiles: () => refreshProjects().then(() => dashboard?.render()), // the last for the checks: the list read again after the server was changed behind the page
  // A component of the design system put after the selected layer. It has no control in the sidebar any more (the owner
  // took "Insert" out, 2026-12-02): a prompt does this now. Kept as a function for the checks.
  insert: (name) => { const sel = state.sel, c = state.ds.components.find((c) => c.name === name && c.rootClass); if (!sel?.el || !c || sel.el.parentElement === sel.item.frame.screen.doc.body) return false; insertAfter(sel.item.frame.screen, sel.el, c); return true; },
  insertable: () => state.ds.components.filter((c) => c.rootClass).map((c) => c.name) };
initScrollbars(); // every scroller of Baker's own interface has Baker's thumb over its edge, not the system's bar
initSelects({ h, icon }); // every dropdown of Baker's own interface opens Baker's menu // for app/measure.mjs and app/check.mjs

const slugOf = (file) => file.split("--")[0];
const stateOf = (file) => file.replace(/\.html$/, "").split("--")[1] || "default";
const layersOf = (screen) => (screen.layers ||= withDrawn(screen, buildLayers(screen.doc, state.ds.components))); // with the parts the system's script drew (C15)

// ── Parts a design system's script draws (C15, owner 2026-12-16, "3, both" and "yes to all three"; canvas-script-layers-ux.md) ──
// A system's own script may draw parts into the live screen that its markup does not hold (a selection control may draw its
// checkbox). The probe lists them (frames.js, "drawn"; drawn.js); each that passes the layer rule is a read-only layer under the
// layer that holds it, in the live document's order: listed, reached by a press, ⌘, a double-click and the keys as any layer
// (C1-C4, C10), read in Design and Inspect with every field off, and never edited, moved, deleted or written into a save, an
// export or a sync (D3, V8). Found by structure, never by a system's class names (D1). Each is a stand-in element in a document
// of its own (never a screen's), under copies of its holder and the holder's ancestors (tag, class, whether it has words), so
// the layer rule, the names and the text rule are buildLayers' own, unchanged. A stand-in is kept across reads while its
// address and what it is stay the same, so a selection on it survives a frame drawn again (C7). Its address is its id here.
// A model is given none of them (M6): every walk that gives the markup to a model passes over `drawn` layers.
const DRAWN = "Drawn by the design system. It can’t be changed here.";
const mirrors = new WeakSet(); // the stand-ins' documents: never a screen's
const drawnOfEl = new WeakMap(); // stand-in → { address, key, d }
const isDrawn = (el) => !!el && drawnOfEl.has(el);
/** An element in no screen: a stand-in, or a copy above one. Nothing is ever written into it (edit, replace). */
const outsideScreen = (el) => !!el && mirrors.has(el.ownerDocument);
const SVG_NS = "http://www.w3.org/2000/svg";
/** The layer tree with the drawn parts under their holders, from the parts last read (screen.drawn). Every part kept gets its
 *  address as its id (screen.ids, screen.byId; screen.drawnIds, which frames.js puts back when a frame is drawn again). */
function withDrawn(screen, base) {
  const parts = screen.drawn?.parts, was = screen.drawnIds || new Map(), now = new Map();
  screen.drawnIds = now;
  if (!parts?.length) return base;
  for (const [hid, list] of byHolder(parts)) {
    const holder = screen.byId.get(hid);
    if (!holder || !screen.doc.contains(holder) || holder.closest(`[${INSTANCE}]`)) continue; // §8: none inside an instance
    const hl = findLayer(base, holder);
    if (!hl || hl.instance) continue;
    const kids = drawnUnder(screen, holder, list, was, now);
    if (!kids.length) continue;
    // In the live document's order among the holder's markup layers: each by the place of the holder's child it is in.
    const at = (l) => { let n = l.el; while (n && n.parentElement !== holder) n = n.parentElement; return n ? [...holder.children].indexOf(n) : 0; };
    const before = new Map(list.map((p) => [p.a, p.m]));
    hl.children = inOrder(hl.children.map((l) => ({ l, at: at(l) })), kids.map((l) => ({ l, m: before.get(topAddress(drawnOfEl.get(l.el).address)) ?? 0 }))).map((x) => x.l);
  }
  return base;
}
/** One holder's drawn layers, outermost first, from its parts (drawn.js, cleanDrawn). A part that is not drawn (no box, or not
 *  seen) is no layer; its drawn parts go where it would have been. */
function drawnUnder(screen, holder, list, was, now) {
  const doc = document.implementation.createHTMLDocument("");
  mirrors.add(doc);
  const make = (svg, tag) => (svg ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag));
  const words = (n) => [...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim());
  let at = doc.body;
  const chain = [];
  for (let n = holder; n && n !== screen.doc.body; n = n.parentElement) chain.unshift(n);
  for (const n of chain) {
    const c = make(n.namespaceURI === SVG_NS, n.localName);
    if (n.hasAttribute("class")) c.setAttribute("class", n.getAttribute("class"));
    if (state.ds.standIn && n.hasAttribute(state.ds.standIn)) c.setAttribute(state.ds.standIn, n.getAttribute(state.ds.standIn));
    if (words(n)) c.append("x"); // a text keeps what is inside it as its words, as in the markup
    at = at.appendChild(c);
  }
  const node = new Map([[holderOf(list[0].a), at]]);
  for (const p of list) {
    const parent = node.get(parentAddress(p.a));
    if (!parent) continue;
    const key = [p.t, p.svg, p.c, p.r, p.l, p.ty, p.alt].join("|"), same = was.get(p.a);
    const el = same && drawnOfEl.get(same).key === key ? same : make(p.svg, p.t);
    el.replaceChildren();
    for (const [name, v] of [["class", p.c], ["role", p.r], ["aria-label", p.l], ["type", p.ty], ["alt", p.alt]]) if (v) el.setAttribute(name, v); else el.removeAttribute(name);
    if (p.w) el.append(p.w);
    for (const k of p.k) el.append(make(true, k));
    parent.append(el);
    node.set(p.a, el);
    drawnOfEl.set(el, { address: p.a, key, d: p.d });
  }
  const pick = (layers) => layers.flatMap((l) => {
    if (!drawnOfEl.has(l.el)) return pick(l.children);
    const kids = pick(l.children);
    return drawnOfEl.get(l.el).d ? [{ ...l, children: kids, drawn: true }] : kids;
  });
  const out = pick(buildLayers(doc, state.ds.components));
  const keep = (layers) => { for (const l of layers) { const a = drawnOfEl.get(l.el).address; now.set(a, l.el); screen.ids.set(l.el, a); screen.byId.set(a, l.el); keep(l.children); } };
  keep(out);
  return out;
}
// Read each time a frame of the canvas has its document in. Rows the read adds or takes away never move under the pointer
// (L1; §10, decision 2): while it is over the layers list they wait, and come when it leaves.
const heldDrawn = new Map(); // screen → parts read while the pointer was over the list
const overLayers = () => !!$("edit-pane")?.lastElementChild?.matches(":hover");
function applyDrawn(screen, parts) {
  const sig = partsSig(parts);
  if (screen.drawn?.sig === sig) return void heldDrawn.delete(screen);
  const mine = state.sel?.item.frame.screen === screen;
  if (mine && overLayers()) return void heldDrawn.set(screen, parts);
  heldDrawn.delete(screen);
  screen.drawn = { sig, parts };
  screen.layers = null;
  layersOf(screen); // the new parts' addresses known now, so the next hover's chain finds them
  for (const it of canvas.items) if (it.frame.screen === screen && !it.held) queueBoxes(it.frame); // a new tree with no load: its kept boxes measured again (§3.2, suite54)
  if (!mine) return;
  if (isDrawn(state.sel.el) && !findLayer(layersOf(screen), state.sel.el)) return void select(state.sel.item, layerEl(screen, state.sel.el)); // its part is gone: its holder
  renderLeft();
}
const letDrawnIn = () => { if (heldDrawn.size && !overLayers()) for (const [screen, parts] of [...heldDrawn]) applyDrawn(screen, parts); };
addEventListener("pointerover", letDrawnIn, true);
document.documentElement.addEventListener("pointerleave", letDrawnIn);
function readDrawn(frame) {
  if (looking() || !canvas.items.some((it) => it.frame === frame)) return Promise.resolve(); // a shared link or a viewer selects no layer (C9): nothing to read
  return drawnOf(frame).then((parts) => { if (parts && canvas.items.some((it) => it.frame === frame)) applyDrawn(frame.screen, parts); });
}
onFrameDrawn(readDrawn);
/** The drawn part among what is selected, or null. */
const drawnSelected = () => (state.multi?.length > 1 ? state.multi.find((m) => isDrawn(m.el))?.el : isDrawn(state.sel?.el) ? state.sel.el : null) || null;
/** A change refused on a drawn part (C15 §6, F7): one notice, nothing written, no step. Several changed together (a + over
 *  Mixed): passed over and counted, said once (together). Among several selected, the part is named. */
function refuseDrawn(el, named = false) {
  if (batch) { batch.drawn = (batch.drawn || 0) + 1; return; }
  const sel = state.sel, name = named && state.multi?.length > 1 && isDrawn(el) && sel ? findLayer(layersOf(sel.item.frame.screen), el)?.name : "";
  notify(name ? `“${name}” is drawn by the design system. It can’t be changed here.` : DRAWN);
}
const toldText = new WeakSet();
/** A double-click on a drawn part already selected: nothing; one with words says why, once (C15 §3, F6). */
function drawnText(el) {
  if (!el.textContent.trim() || toldText.has(el)) return;
  toldText.add(el);
  notify("The design system draws this text. It can’t be edited here.");
}
/** A panel's sections for a drawn part, read only (C15 §5; F7, §10 decision 3): every field off with the one reason; what only
 *  changes (+ and −, Detach, Choose token, a mode's chevron, an add row) is not drawn. */
function lockDrawn(nodes, why = DRAWN) { // why: the reason each field says; a part of an instance's (Q1) says its own
  for (const n of nodes) {
    if (!(n instanceof Element)) continue;
    for (const x of n.querySelectorAll(".fig > header button, button.slot, span.size.over, span.size > svg, .pair.one, [data-many]")) x.remove();
    // Auto layout's controls (alignment, gap, padding, clip) are not drawn: none applies to a part that can't be changed. Its
    // size stays, under the plain title. A part that is no flex or grid has its padding and clip in a plain Layout section: the
    // same controls, not drawn either.
    if (n.dataset?.part === "Auto layout" || n.dataset?.part === "Layout") {
      const first = [...n.children].find((c) => c.matches('[data-field="Alignment"], [data-field="Gap"], [data-field^="Padding"], [data-field="Clip content"]') || c.querySelector('[data-field="Alignment"], [data-field="Gap"], [data-field^="Padding"], [data-field="Clip content"]'));
      if (first) { let k = first.previousElementSibling?.matches(".lbl, .g.labels") ? first.previousElementSibling : first; while (k) { const next = k.nextElementSibling; k.remove(); k = next; } }
      n.dataset.part = "Layout"; n.querySelector(":scope > header h2")?.replaceChildren("Layout");
    }
    for (const f of n.querySelectorAll(".fld")) { f.classList.add("off"); f.title = why; }
    for (const g of n.querySelectorAll(".seg, .cons, .row, .g")) if (g.querySelector("input, select, button, textarea")) g.title = why;
    for (const c of n.querySelectorAll("input, select, button, textarea")) { c.disabled = true; c.title = why; }
  }
  return nodes;
}

// ── Names a designer reads (owner, 2026-12-06; design-exp-names-spec.md) ──
// A screen and its state read "Transfer details · Default" everywhere on the page, by the one rule the server uses too
// (names.mjs): from the screen's own <title>, else the plan's name, else its stem made readable. A free-size frame reads its
// own name. The file names stay what is kept and what the model is given; shownText puts the names in when they are drawn.
const titleOfDoc = (doc) => doc.querySelector("title")?.textContent || "";
let namesKept = { key: "", map: new Map() };
function screenNameMap() {
  const shown = state.screens.filter((s) => !frameOf(s.file)), rows = builds.get(state.flow)?.rows || [], plan = [...(state.plan || [])];
  for (const r of rows) if (!plan.some((p) => p.file === r.file)) plan.push({ file: r.file, ...(r.name ? { name: r.name } : {}) });
  for (const file of state.pending || []) if (!plan.some((p) => p.file === file)) plan.push({ file });
  const list = [...shown.map((s) => ({ file: s.file, title: titleOfDoc(s.doc) })), ...[...(state.held || [])].filter(([file]) => !frameOf(file)).map(([file, x]) => ({ file, title: x.title }))], fileTitle = VIEW ? state.sharedTitle || "" : state.flow ? flowTitle(state.flow) : "";
  const key = JSON.stringify([state.flow, fileTitle, list, plan.map((p) => [p.file, p.name || ""])]);
  if (key !== namesKept.key) namesKept = { key, map: screenNames(list, { plan, fileTitle }) };
  return namesKept.map;
}
/** A screen's or a frame's names: { screen, state, label }. file: with or without ".html". */
function nameOf(file) {
  file = String(file).endsWith(".html") ? file : `${file}.html`;
  const f = frameOf(file);
  if (f) return { screen: f.name || readable(file.replace(/\.html$/, "")), state: "", label: f.name || readable(file.replace(/\.html$/, "")), frame: true };
  const stem = file.replace(/\.html$/, ""), known = screenNameMap().get(file);
  if (known) return known;
  if (!stem.includes("--")) return { screen: readable(stem), state: "", label: readable(stem) }; // no longer in the file and no state in its name (a deleted frame, "test"): its name alone
  return { screen: readable(slugOf(stem)), state: readable(stateOf(stem)), label: `${readable(slugOf(stem))} · ${readable(stateOf(stem))}` };
}
/** Words kept with the file names the model reads ("Change 02-transfer--default", "03-amount · default"), drawn with the
 *  names the designer reads ("Change Transfer · Default"). Only files this file has are named; other words stay as written. */
let shownKept = { key: "", re: null, of: new Map() };
function shownText(text) {
  if (!text || !state.flow) return text;
  // With them, the files a request's steps name before the file has them ("Add 05-new--default" while it is added): named from the
  // file as any other is, never shown as a file name (W1).
  const files = [...new Set([...state.screens.map((s) => s.file), ...(state.pending || []), ...(builds.get(state.flow)?.rows || []).map((r) => r.file), ...chat().flatMap((m) => (m.steps || []).map((x) => x.file).filter(Boolean))])].map((f) => f.replace(/\.html$/, ""));
  const key = files.join("|");
  if (key !== shownKept.key) {
    const of = new Map();
    for (const f of files) { of.set(f, f); of.set(f + ".html", f); if (f.includes("--")) of.set(f.replace("--", " · "), f); }
    const esc = (v) => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    shownKept = { key, of, re: files.length ? new RegExp(`(?<![\\w-])(${[...of.keys()].sort((a, b) => b.length - a.length).map(esc).join("|")})(?![\\w-])`, "g") : null };
  }
  return shownKept.re ? String(text).replace(shownKept.re, (m) => nameOf(shownKept.of.get(m)).label) : text;
}

// ── Loading ─────────────────────────────────────────────────────────────────
async function getJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw Object.assign(new Error(`${url}: ${res.status}`), { status: res.status }); // the status is read by failedWhy, for the log only
  return res.json();
}

let newFlow, dashboard;

/** The shared link: one file, on the canvas, with its comments. */
async function startViewer() {
  for (const b of $("theme").children) b.addEventListener("click", () => { state.mode = b.dataset.mode; build(); });
  renderLeft(); renderRight();
  setMode("comments");
  try { await openFlow("shared"); }
  catch { document.body.dataset.view = "editor"; $("tabs").replaceChildren(h("span", { class: "shared-title" }, "This link does not open a shared file. It may have been stopped.")); }
}

/** A design system's view link: the system's page as saved, with nothing that changes it, and no chat. */
async function startSystemViewer() {
  state.view = "system"; document.body.dataset.view = "system";
  const editor = initSystemEditor({ h, post, getJson, refusal, notify, source: () => `/d/${DS_VIEW}/system`, viewing: true });
  $("system").replaceChildren(editor.node);
  await editor.open("shared");
  const name = editor.name();
  if (name) document.title = `${name} · Claudesign`;
  $("tabs").replaceChildren(...(name ? [h("span", { class: "shared-title" }, icon("component", { size: 14 }), name), h("span", { class: "shared-note" }, "View only")]
    : [h("span", { class: "shared-title" }, "This link does not open a shared design system. It may have been stopped.")]));
}

/** The models this server offers, in the top bar's picker. One its owner must set up first (not installed, signed out, no key)
 *  is listed but cannot be chosen. Read again whenever the list changes (a model added, removed, given its key). The first one
 *  that is not off is taken at start, or when the one chosen is no longer listed; a change of state never switches the
 *  designer's choice (C6; MS-3 §6). */
async function refreshModels() {
  const { models } = await getJson("/api/models");
  if (!models.some((m) => m.id === state.model)) state.model = (models.find((m) => !OFF.includes(m.status)) || models.find((m) => m.ready) || models[0])?.id;
  state.models = models;
  // A model that offers a choice of its own (Claude: which model, what effort) is named short: the choice sits beside it.
  modelEl.replaceChildren(...models.map((m) => dressModel(h("option", { value: m.id }, m.variants ? m.name.replace(/\s*\(.*\)\s*$/, "") || m.name : m.name), m)),
    h("option", { value: "+", "data-menu": "Add a model…" }, "Add a model…"));
  modelEl.value = state.model;
  modelEl.hidden = false;
  showModelMore();
  modelReadyMoved(); // the reason may be the list itself (no model: C3 item 5)
  paintFixBars(); // and Fix all's, for the model chosen now (C2 step 6, §3.1; F7)
}

/** An option of the picker as its model's state says (MS-3 §6). Its text is the name alone in every state, so the field never
 *  changes width when a state changes (L1); one that cannot be chosen says `{name} ({tag})` in Baker's menu (data-menu), and why
 *  in its tooltip (F7). */
function dressModel(o, m) {
  const off = NOT_SET_UP.includes(m.status), w = off ? wordsFor(m.reason, { name: m.name }) : null;
  o.disabled = off;
  o.dataset.menu = w?.tag ? `${m.name} (${w.tag})` : o.textContent; // the whole words, whatever the field shows (fitPicker)
  if (off) o.title = sayFor(m.reason, { name: m.name }); else o.removeAttribute("title");
  return o;
}
/** The state moved (model-state.js): each listed model takes its entry's status and reason, and the picker is drawn again in
 *  place, the choice kept (C6). */
function modelsMoved(s) {
  for (const m of state.models || []) {
    const e = s.providers.find((p) => p.id === m.id);
    if (!e || (e.status === m.status && e.reason === m.reason)) continue;
    Object.assign(m, { status: e.status, reason: e.reason, ready: !NOT_SET_UP.includes(e.status) });
    const o = [...modelEl.options].find((x) => x.value === m.id);
    if (o) dressModel(o, m);
  }
}

/** Who the page is for, as the server sees it. Shown, and used to grey what this person can't do; the server decides. */
async function loadMe() {
  state.me = await getJson(VIEW ? `/s/${VIEW}/me` : DS_VIEW ? `/d/${DS_VIEW}/me` : "/api/me").catch(() => ({ email: "", name: "", admin: true, signedIn: false }));
  const me = state.me, chip = $("me");
  chip.hidden = !me.signedIn;
  if (me.signedIn) { chip.textContent = (me.name || me.email)[0].toUpperCase(); chip.title = `Signed in as ${me.name ? me.name + " · " : ""}${me.email}${me.admin ? " · administrator" : ""}`; chip.setAttribute("aria-label", chip.title); }
  // A comment carries the name of who is signed in: there is nothing to type. On this computer that is the Claude account
  // Baker works with; a guest on a shared link is Anonymous. The server decides the name: this line only says it.
  const as = (name) => $("comment-as").replaceChildren("Commenting as ", h("strong", {}, name));
  as(me.signedIn ? me.name || me.email : VIEW ? "Anonymous" : "Designer");
  if (!me.signedIn && !VIEW && !DS_VIEW) getJson("/api/claude").then((a) => { if (a?.signedIn && a.email) as(a.email.split("@")[0]); }, () => {});
}
async function start() {
  await loadMe();
  if (VIEW) return startViewer();
  if (DS_VIEW) return startSystemViewer();
  const { projects, profiles } = await getJson("/api/flows");
  state.profiles = profiles;
  state.projects = projects;
  refreshModels().catch((e) => logToBaker("models not read", e.message)); // not awaited: opening and editing never wait on the models (M2)
  onModelState(modelsMoved);
  onModelState(() => paintFixBars()); // the chosen model's readiness, or a request running on another page: Fix all says so (C2 step 6, §3.1)
  onModelState(() => modelReadyMoved()); // Send, Review, Fix and the design system's chat: off with Model's words, on again in place (C3 §5)
  modelEl.addEventListener("change", (e) => {
    if (e.target.value !== "+") { state.model = e.target.value; showModelMore(); renderPrompt(); paintFixBars(); return; } // Fix all says the chosen model's reason (C2 step 6, §3.1)
    e.target.value = state.model; // "Add a model…" is a way to Settings ▸ Models, not a model
    dashboard.openAction("open-models"); // over the editor as it is: no switch to the dashboard (K8, C6)
  });
  const wanted = new URLSearchParams(location.search);
  if (["light", "dark", "both"].includes(wanted.get("theme"))) state.mode = wanted.get("theme");
  newFlow = initNewFlow($("newflow"), {
    h, post, refusal, vet, starterOf, failedWhy, loadProfile, notify, withReason, log: logToBaker,
    away: (ref) => state.flow !== ref, // another file opened while a build of this one works (§4.5, 6b)
    device: () => (state.view === "editor" ? state.device?.id : null),
    backToNew: (text, error) => { showDashboard(); dashboard.startAt(undefined, { text, error }); },
    profiles: () => state.profiles,
    projects: () => state.projects.filter((p) => !p.readOnly),
    // A new file goes where the designer is: the open flow's project, or the dashboard's folder.
    current: () => (state.view === "editor" ? state.flow?.split("/")[0] : dashboard.folder()),
    refresh: refreshProjects,
    // The new flow opens in a tab; each built screen then appears on the canvas.
    // A file made from inside a subfolder of the dashboard is filed there.
    onCreated: async (flow) => {
      const sub = state.view === "dashboard" && flow.split("/")[0] === dashboard.folder() ? dashboard.sub() : null;
      if (sub) await post("/api/flow/place", { flow, folder: sub }).catch(() => {});
      await refreshProjects(); await openFlow(flow, true);
    },
    // A build reports each step: the canvas shows where it is (the state being built, the ones waiting), and the file's
    // chat says the same, with a way to stop. When it ends the chat keeps what was built, what was not, and the cost.
    onProgress: (ref, p) => {
      const was = builds.get(ref), list = chats.get(ref) || chats.set(ref, []).get(ref);
      const msg = was?.msg || { at: new Date().toISOString(), role: "model", text: "", pending: true, since: Date.now() };
      if (!was?.msg) list.push(msg);
      if (p.warning) takeProgress(msg, { warning: p.warning }); // M-1 (F6): a build call's warning, under the build's answer
      builds.set(ref, { ...p, msg: p.done ? null : msg }); // settled, the entry keeps its rows for the canvas, not its message: the next build makes its own (§7)
      // A request like any other while it runs, its stopping included (F15): Enter and Send start no second one (sendPrompt).
      const busyWas = ask.busy;
      if (!p.done) holdComposer(msg); // the build holds the composer from its first report to its end
      try {
      // The designer's names in what the chat says; the notes keep the file (the model reads them; noteOf names them when drawn).
      const off = state.flow === ref ? null : screenNames([], { plan: p.rows });
      const named = (f) => f.replace(/\.html$/, ""), shown = (f) => (off ? off.get(f)?.label : nameOf(f).label) || named(f), built = p.rows.filter((x) => x.status === "built"), now = p.rows.find((x) => x.status === "building"), not = p.rows.filter((x) => x.status === "failed" || x.status === "skipped");
      msg.steps = p.rows.map((x) => ({ kind: "add", label: `Build ${shown(x.file)}`, status: x.status === "built" ? "done" : x.status === "building" ? "active" : x.status === "failed" ? "failed" : "waiting",
        ...(x.status === "failed" && rowReason(x) ? { reason: rowReason(x) } : x.status === "skipped" ? { reason: x.note || "it was stopped before this" } : {}) })); // a step not built says why (§4.5: G for a screen left out for its code)
      if (!p.done) Object.assign(msg, { text: now ? `Building ${built.length + 1} of ${p.rows.length}: ${shown(now.file)}${p.stopping ? ". Stopping after this one" : ""}` : `Building ${p.name}…`, stop: p.stopping ? null : p.stop });
      else Object.assign(msg, { pending: false, stop: null, worked: Date.now() - msg.since, error: !built.length, text: `${built.length ? `Built ${built.length} of ${p.rows.length} ${p.rows.length === 1 ? "state" : "states"} of ${p.name}.` : `Nothing of ${p.name} was built.`}${not.length ? " The rest keep their place on the canvas: ask again for them, or build them by prompt." : ""}`,
        notes: [...not.map((x) => `${named(x.file)}: ${notBuilt(x)}`), ...built.filter((x) => x.note).map((x) => `${named(x.file)}: ${x.note}`)], meta: `$${(p.spent || 0).toFixed(2)}`, cost: p.spent || 0,
        ...(built.length && { kind: "build", built: built.map((x) => x.file), ...(takenFiles(built).length && { taken: takenFiles(built) }) }) }); // a build answer: its screens are checked in it (C2 step 6, §1); taken: those built with code taken out (§4.5)
      } finally {
        if (p.done) freeComposer(msg); // after its message settled, and whatever threw before (F15)
      }
      if ((busyWas !== ask.busy || p.stopping) && state.view === "editor") renderPrompt();
      if (state.view === "editor" && state.flow === ref) { renderChat(); showGhosts(); }
      else if (p.done) queueChatSave(ref);
    },
    onBuilt: async (flow, files = []) => { await refreshProjects(); if (inEditorOf(flow) && !unsaved().length) await openFlow(flow, true, true); else builtUnder(flow, files); },
  });
  dashboard = initDashboard($("dashboard"), {
    h, thumbnail, open: (ref) => openFlow(ref),
    projects: () => state.projects, recents,
    newFile: (project) => dashboard.startAt(project), newFolder: () => newFlow.openProject(), modelPicker,
    systems: () => state.profiles, loadProfile,
    // The place for files kept at the root (Files), made the first time one is: its id, or null with the reason said.
    rootFolder: async () => { const known = state.projects.find((p) => p.root && !p.readOnly); if (known) return known.id; const res = await post("/api/project/root", {}); if (!res.ok) { notify(withReason("The file wasn’t made.", await refusal(res))); return null; } const { project } = await res.json(); await refreshProjects(); return project; },
    systemName: (id) => state.profiles.find((p) => p.id === id)?.name || "", systemRelease: (id) => state.profiles.find((p) => p.id === id)?.release || "", startFlow: (o) => newFlow.start(o), startEmpty: (o) => newFlow.startEmpty(o), startQuick: (o) => startQuick(o), moreOptions: (text, project) => newFlow.open(project, text), takeFiles,
    // A design system was added or set aside: what was read of each is forgotten, and the lists are read again.
    systemsChanged: async () => { forgetProfiles(); await refreshProjects(); },
    openSystem, me: () => state.me,
    model: () => ({ id: state.model, name: state.models?.find((m) => m.id === state.model)?.name }), // the chosen model, for the new-file page's readiness (4b.1)
    share: (ref) => shareDialog(ref),
    // A system that was set aside: its tab goes with it.
    systemGone: (id) => { tabs = tabs.filter((r) => r !== DS + id); systemEditors.delete(id); if (state.view === "system" && state.system === id) { state.system = null; showDashboard(); dashboard.show({ systems: true }); } },
    modelsChanged: refreshModels,
    drafts: systemDrafts, saveFiles: saveOpenFiles, unsavedFiles: () => unsavedFiles(), restarted: () => serverRestarted(), home: () => showDashboard(), log: logToBaker, // Shell 3.4: Settings saves what is unsaved before the files folder changes; 3.3: openAction logs an unknown action
    dialog: $("manage"), post, getJson, refusal, notify, withReason, asSentence, refresh: refreshProjects, busy: busyFlows, moved: flowMoved, gone: flowsGone,
  });
  for (const b of $("theme").children) b.addEventListener("click", () => { state.mode = b.dataset.mode; build(); });
  // Changing the screen size redraws every frame at the new size. It is kept with the file at
  // once (it is a setting of the file, not an edit to a screen), and the screens' markup is untouched.
  $("device").addEventListener("change", async (e) => {
    const id = e.target.value, res = await whileBusy(e.target, () => written(post("/api/flow/device", { flow: state.flow, device: id }).catch(() => null)));
    if (!res) { e.target.value = state.device.id; return notify("The screen size could not be changed: Claudesign did not answer. Check that it is still running."); }
    if (!res.ok) { e.target.value = state.device.id; return notify(`The screen size could not be changed: ${await refusal(res)}`); }
    state.device = state.ds.devices.find((d) => d.id === id);
    $("device-icon").replaceChildren(icon(deviceIcon(state.device)));
    useProfile(state.ds, state.device);
    for (const s of state.screens) s.bitmaps = {}; // a rendered bitmap shows another size
    build();
    canvas.fit();
  });
  tabs = store.get("baker.tabs", []).filter((r) => typeof r === "string");
  setLeft(store.get("baker.left", "chat") === "layers");
  const known = state.projects.flatMap((p) => p.flows.map((f) => `${p.id}/${f}`));
  renderLeft(); renderRight(); renderChat();
  setMode(state.ui);
  // The address names a flow to open; without one the app starts on the dashboard.
  if (state.profiles.some((p) => p.id === wanted.get("system")) && tabs.includes(DS + wanted.get("system"))) openSystem(wanted.get("system"));
  else if (known.includes(wanted.get("flow"))) await openFlow(wanted.get("flow"));
  else showDashboard();
}

// ── Dashboard, tabs and sessions ────────────────────────────────────────────
// The app shows the dashboard or the editor. A flow opens in a tab; while its tab is open the
// editor keeps that flow's screens, edits and undo history, so switching tabs loses nothing.
const sessions = new Map(); // flow → { profile, screens, pending, history, done }
let tabs = []; // the open flows, in order
// Small conveniences remembered in this browser only: open tabs, recent files, grid or list.
const store = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} },
};
const recents = () => store.get("baker.recents", []).filter((r) => typeof r === "string");
// The chat's width is the designer's to set: dragged, kept for next time, within what leaves room for the canvas.
{
  const width = (v) => Math.round(Math.min(640, Math.max(300, v)));
  document.body.style.setProperty("--chat-w", width(store.get("baker.chatWidth", 380)) + "px");
  const bar = $("chat-resize");
  bar.addEventListener("pointerdown", (e) => {
    e.preventDefault(); bar.setPointerCapture(e.pointerId); bar.classList.add("on");
    const move = (m) => document.body.style.setProperty("--chat-w", width(m.clientX) + "px");
    const up = (u) => { bar.releasePointerCapture(u.pointerId); bar.classList.remove("on"); bar.removeEventListener("pointermove", move); store.set("baker.chatWidth", width(u.clientX)); canvas.draw(); };
    bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", up, { once: true });
  });
}
const dirtyIn = (session) => session.screens.some((s) => s.touched && serialize(s) !== s.saved);
const flowTitle = (ref) => { const [p, f] = ref.split("/"); return state.projects.find((x) => x.id === p)?.cards.find((c) => c.name === f)?.title || f; };

// ── When the dashboard moves or deletes files ──
/** True, and says so, if an open file matching the test has unsaved edits: it must not be moved or deleted under them. */
function busyFlows(test) {
  const ref = tabs.find((r) => test(r) && (r === state.flow ? unsaved().length > 0 : sessions.has(r) && dirtyIn(sessions.get(r))));
  if (ref) notify(`“${flowTitle(ref)}” is open with unsaved edits. Save (⌘S) or undo them first.`);
  return !!ref;
}
/** A file has another address: its tab, its work in this page and its place in Recents follow it. */
function flowMoved(from, to) {
  tabs = tabs.map((r) => (r === from ? to : r));
  for (const kept of [sessions, chats, chatSaved]) if (kept.has(from)) { kept.set(to, kept.get(from)); kept.delete(from); }
  store.set("baker.recents", recents().map((r) => (r === from ? to : r)));
  if (state.flow === from) state.flow = to;
}
/** Files went to the Trash: their tabs close and what this page held of them is dropped. */
function flowsGone(test) {
  tabs = tabs.filter((r) => !test(r));
  for (const kept of [sessions, chats, chatSaved]) for (const ref of [...kept.keys()]) if (test(ref)) kept.delete(ref);
  if (state.flow && test(state.flow)) { state.flow = null; state.screens = []; state.sel = null; }
}

/** A file not open whose disk a request or a build wrote meanwhile (extend, a copy, a frame, a built screen): it is marked so its
 *  next open reads the disk again, keeping its undo history (C7). That read keeps each screen with unsaved edits as the designer
 *  has it and reads the others anew (C7, “A”: diskNewer), and the mark goes with it. Its stash is never deleted for it. */
const staleOnDisk = new Set();
function staleIfAway(flow) { if (flow && !inEditorOf(flow)) staleOnDisk.add(flow); }
/** Screens kept as the designer has them, unsaved, when a model rewrote their file on disk (C7, “A”, owner 2026-12-16): flow →
 *  Map(file → the disk text it was found rewritten to, "" when a build said so before any read). Page memory only, never in the
 *  markup (D3). It makes the notice once per rewrite: a read that finds the same text again says nothing. The save that writes
 *  the designer's version, and a read that takes the disk's, drop the entry. */
const diskNewer = new Map();
/** Note a screen found kept over a rewrite; true when this rewrite is new (not said yet). */
function markNewer(flow, file, text) {
  const map = diskNewer.get(flow) || diskNewer.set(flow, new Map()).get(flow), had = map.get(file);
  map.set(file, text || had || "");
  return had === undefined || (!!text && !!had && had !== text);
}
/** The notice for screens kept over a rewrite, said when it is found (ux ruling, canvas-keep-mine-ux.md): one toast per event,
 *  naming the screen; for one screen on the page shown, “Show history” selects it and opens Inspect at History. The pull says it
 *  in its own dialog instead (KEPT_MINE.pulled). */
function tellKeptMine(files) {
  if (!files.length) return;
  const label = files.length === 1 ? nameOf(files[0]).label : "";
  // On the page shown, drawn or not yet: a blank a build just filled is still off the canvas when it is found (hiddenBlank), and
  // showHistoryOf draws it at the press (ux ruling §3: one screen gets the action).
  const here = !!label && state.screens.some((s) => s.file === files[0]) && onPage(files[0]);
  notify(label ? KEPT_MINE.one(label) : KEPT_MINE.many(files.length), null, here ? { label: "Show history", run: () => showHistoryOf(files[0]) } : null);
}
/** The designer's press on “Show history”: that screen selected, Inspect open, its History section in view. */
function showHistoryOf(file) {
  const drawn = () => canvas.items.find((it) => it.frame.screen.file === file);
  if (!drawn() && state.screens.some((s) => s.file === file && !hiddenBlank(s)) && onPage(file)) build({ still: true }); // not drawn yet: drawn now, the view kept (C6)
  const item = drawn();
  if (!item) return notify(state.screens.some((s) => s.file === file) ? KEPT_MINE.building(nameOf(file).label) : KEPT_MINE.gone(nameOf(file).label)); // never a press that does nothing (F6, F7)
  select(item);
  if (tabNow() !== "inspect") showInspectorTab("inspect");
  const section = $("right").querySelector(":scope > #history");
  if (section?.classList.contains("folded")) section.querySelector(":scope > h2")?.click(); // asked for: opened, as a press on its title does
  section?.scrollIntoView({ block: "start" });
}
/** A build wrote these screens while the designer had unsaved edits, so the open file was not read again (C6: a text being
 *  edited is never ended by a model's work). In this file's editor, each built screen with unsaved edits is found here and said
 *  at once, and the file is read once nothing is unsaved (save) for the clean ones. Elsewhere, at the file's next open. */
function builtUnder(flow, files) {
  if (!inEditorOf(flow)) return staleIfAway(flow);
  const found = [];
  for (const s of state.screens) if (files.includes(s.file) && stillUnsaved(s)) { diskNewer.get(flow)?.delete(s.file); markNewer(flow, s.file, ""); found.push(s.file); }
  staleOnDisk.add(flow);
  tellKeptMine(found);
}
/** The designer is in this file's editor. The dashboard and a design system's page stash the file and keep state.flow, so a
 *  reopen from there would pull them back (C6): what moves the view or reads the file again asks this, not state.flow alone. */
const inEditorOf = (flow) => state.flow === flow && state.view === "editor";
function stash() {
  commitEdit(); // a text being edited is written first
  tellEdits(); // leaving the file: what was done by hand is told now
  if (autosaving() && state.view === "editor" && unsaved().length) save({ auto: true }); // leaving a file saves it
  if (state.flow) sessions.set(state.flow, { profile: state.ds.id, device: state.device.id, screens: state.screens, manifest: state.saved, pending: state.pending, plan: state.plan, history: state.history, done: state.done, pages: state.pages, held: state.held });
}

async function refreshProjects() {
  const listed = await getJson("/api/flows");
  state.projects = listed.projects;
  state.profiles = listed.profiles; // the design systems a new folder can use: one may have been added or set aside
  renderTabs();
  if (state.view === "dashboard") dashboard.render();
}

// A shared link's file whose design system isn't on this Baker: a standing line in its bar, after the title (ux, 2026-12-21). Not a
// toast and not dismissable: a fact while the link is open. One line, cut first on a narrow window, the whole in its title (V2).
// The node is kept across redraws, so a screen reader reads it once, on load.
let goneLine = null;
function sharedGoneLine() {
  const gone = state.sharedGone;
  if (!gone) return [];
  const system = typeof gone.name === "string" ? gone.name.trim() : "", text = system ? SHARED_GONE.named(system) : SHARED_GONE.unnamed; // no name: never empty words (W3)
  if (goneLine?.title !== text) goneLine = h("span", { class: "shared-gone", role: "status", title: text }, icon("info", { size: 14 }), h("span", {}, text));
  return [goneLine];
}
function renderTabs() {
  if (VIEW) return $("tabs").replaceChildren(h("span", { class: "shared-title" }, icon("file", { size: 14 }), state.sharedTitle || "Shared file"), h("span", { class: "shared-note" }, "View and comment"), ...sharedGoneLine());
  const known = new Set([...state.projects.flatMap((p) => p.flows.map((f) => `${p.id}/${f}`)), ...state.profiles.map((p) => DS + p.id)]);
  tabs = tabs.filter((r) => known.has(r));
  $("tabs").replaceChildren(
    h("div", { class: "tab home", role: "tab", "aria-selected": String(state.view === "dashboard") }, h("button", { class: "open", onclick: () => showDashboard() }, icon("home", { size: 12 }), "Dashboard")),
    ...tabs.map((ref) => {
      if (ref.startsWith(DS)) {
        // A design system's tab: its name, with the component icon so it is not taken for a file.
        const id = ref.slice(DS.length), name = state.profiles.find((p) => p.id === id)?.name || id;
        return h("div", { class: "tab system", role: "tab", "data-ref": ref, title: `Design system: ${name}`, "aria-selected": String(state.view === "system" && state.system === id) },
          h("button", { class: "open", onclick: () => openSystem(id) }, icon("component", { size: 12 }), name), systemEditors.get(id)?.dirty() && h("span", { class: "dot", title: "Unsaved" }),
          h("button", { class: "close", "aria-label": `Close ${name}`, title: "Close", onclick: () => closeTab(ref) }, icon("close", { size: 12 })));
      }
      const dirty = ref === state.flow ? unsaved().length > 0 : sessions.has(ref) && dirtyIn(sessions.get(ref));
      return h("div", { class: "tab", role: "tab", "data-ref": ref, title: ref, "aria-selected": String(state.view === "editor" && state.flow === ref) },
        h("button", { class: "open", onclick: () => openFlow(ref) }, icon("file", { size: 12 }), flowTitle(ref)), dirty && h("span", { class: "dot", title: "Unsaved" }),
        h("button", { class: "close", "aria-label": `Close ${flowTitle(ref)}`, title: "Close", onclick: () => closeTab(ref) }, icon("close", { size: 12 })));
    }),
    h("button", { class: "add", title: "New file", "aria-label": "New file", onclick: () => { showDashboard(); dashboard.startAt(null); } }, icon("plus", { size: 14 })));
  store.set("baker.tabs", tabs);
}

// The menu on a tab (right click, or the menu key): rename the file, close this tab, the others, or all of them.
let tabMenu = null;
const closeTabMenu = () => { tabMenu?.remove(); tabMenu = null; };
addEventListener("pointerdown", (e) => { if (tabMenu && !tabMenu.contains(e.target)) closeTabMenu(); }, true);
addEventListener("blur", closeTabMenu);
$("tabs").addEventListener("contextmenu", (e) => {
  const tab = e.target.closest?.(".tab");
  if (!tab || VIEW) return;
  e.preventDefault();
  const ref = tab.dataset.ref || null, others = tabs.filter((r) => r !== ref), box = viewRect(tab), byKey = e.clientX === 0 && e.clientY === 0;
  const many = async (list) => { for (const r of list) { if (!tabs.includes(r)) continue; await closeTab(r); if (tabs.includes(r)) break; } }; // one that will not close (unsaved) stops the rest, and is shown
  const entries = [
    ref && !ref.startsWith(DS) && ["Rename", () => dashboard.renameFile(ref)],
    ref && ["Close tab", () => closeTab(ref)],
    ["Close others", others.length ? () => many(others) : null],
    ["Close all", tabs.length ? () => many([...tabs]) : null]].filter(Boolean);
  closeTabMenu();
  tabMenu = h("div", { class: "menu", id: "tab-menu", role: "menu", style: `left:${byKey ? box.left : e.clientX}px;top:${byKey ? box.bottom + 4 : e.clientY}px` },
    ...entries.map(([label, run]) => h("button", { type: "button", role: "menuitem", disabled: !run, onclick: () => { closeTabMenu(); run(); } }, h("span", {}, label))));
  document.body.append(tabMenu);
  const r = tabMenu.getBoundingClientRect();
  if (r.right > innerWidth - 4) tabMenu.style.left = `${Math.max(4, innerWidth - r.width - 4)}px`;
  const items = [...tabMenu.querySelectorAll("button:not(:disabled)")];
  tabMenu.addEventListener("keydown", (k) => {
    if (k.key === "Escape" || k.key === "Tab") { k.preventDefault(); closeTabMenu(); }
    if (k.key !== "ArrowDown" && k.key !== "ArrowUp") return;
    k.preventDefault();
    items[(items.indexOf(document.activeElement) + (k.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  });
  items[0]?.focus();
});

/** Close a flow's tab. A flow with unsaved edits stays open and says why. */
async function closeTab(ref) {
  if (ref.startsWith(DS)) {
    const id = ref.slice(DS.length);
    // Unsaved changes: the Save dialog asks (save and close, close without saving, or keep it open). It is shown first, so what is at stake is seen.
    if (systemEditors.get(id)?.dirty()) { openSystem(id); if (!(await systemEditors.get(id).confirmClose())) return; }
    tabs = tabs.filter((r) => r !== ref);
    systemEditors.delete(id);
    if (state.view === "system" && state.system === id) { state.system = null; showDashboard(); dashboard.show({ systems: true }); } else renderTabs();
    return;
  }
  if (ref === state.flow && state.view === "editor") { tellEdits(); queueChatSave(ref); } // closing the file: its history goes, so it is told now
  if (autosaving() && ref === state.flow && state.view === "editor" && unsaved().length) await save({ auto: true }); // closing a file saves it
  const dirty = ref === state.flow ? unsaved().length > 0 : sessions.has(ref) && dirtyIn(sessions.get(ref));
  if (dirty) {
    if (state.view !== "editor" || state.flow !== ref) await openFlow(ref);
    const refused = refusedIn(state.screens); // a screen the save gate refused: its own words (#39 §2)
    if (refused.length) notify(`“${screenLabel(refused[0])}” can’t be saved as it is, so this file stays open. Undo the change or restore its last saved version, then close it.`, ["⌘Z", "Undo"]);
    else notify("This file has unsaved edits. Save (⌘S) or undo them before closing it.");
    return;
  }
  tabs = tabs.filter((r) => r !== ref);
  sessions.delete(ref);
  goneTold.delete(ref); // its open ends: a reopen says a missing system again
  openTold.delete(ref); // and its instances' notes again
  lostTold.delete(ref);
  if (state.flow === ref) { state.flow = null; state.screens = []; state.sel = null; showDashboard(); } else renderTabs();
}

// ── A design system, open in a tab ──────────────────────────────────────────
// Its page takes the place of the canvas and its chat takes the sidebar's, as a file's do. Each
// open system keeps its own draft and conversation while other tabs are looked at.
const DS = "ds:";
const systemEditors = new Map(); // id → its editor
async function openSystemNow(id) {
  // One this page has not heard of yet (added a moment ago, or from elsewhere): ask the server again before giving up.
  if (!state.profiles.some((p) => p.id === id)) { await refreshProjects().catch(() => {}); if (!state.profiles.some((p) => p.id === id)) return; }
  stash();
  const was = state.view;
  state.view = "system"; state.system = id;
  document.body.dataset.view = "system";
  const url = new URL(location.href);
  url.searchParams.delete("flow"); url.searchParams.delete("page"); url.searchParams.delete("frame"); url.searchParams.set("system", id);
  history.replaceState(null, "", url);
  if (!tabs.includes(DS + id)) tabs.push(DS + id);
  let editor = systemEditors.get(id);
  if (!editor) {
    // C3 §1: its chat reads the one reason (reason)
    editor = initSystemEditor({ h, post, getJson, refusal, notify, withReason, state: renderTabs, modelPicker, takeFiles, webPages: makeWebPages, reason: offReason, openAction: (a) => dashboard.openAction(a, { model: state.model }), fitPicker: () => fitPicker(true),
      details: (which) => dashboard.systemDetails(which), openSystem: (which) => openSystem(which),
      gone: (which) => { tabs = tabs.filter((r) => r !== DS + which); systemEditors.delete(which); if (state.view === "system" && state.system === which) { state.system = null; showDashboard(); dashboard.show({ systems: true }); } },
      changed: async () => { forgetProfiles(); await refreshProjects(); } });
    systemEditors.set(id, editor);
    editor.open(id);
  } else if (state.system !== id || was !== "system") {
    // Coming back to it: with nothing unsaved and no model at work, show what is on disk now.
    if (!editor.dirty() && !editor.busy()) editor.open(id);
  }
  $("system").replaceChildren(editor.node);
  $("sys-side").replaceChildren(editor.side);
  editor.side.querySelector(".sys-prompt .under")?.prepend(modelEl, modelMore); // the picker comes along to this chat
  fitPicker(); // and is fitted to its row before it is drawn there
  renderTabs();
}
/** The open design systems' editors, in tab order, for what must save them first (Shell's change of files folder: owner,
 *  2026-12-08, "Show the dialog"). save() is the editor's own Save dialog, over whatever is in front: the dialog names the
 *  system and lists its changes, so its tab is not brought forward. Resolves "saved", or null when cancelled. */
export function systemDrafts() {
  return tabs.filter((r) => r.startsWith(DS) && systemEditors.has(r.slice(DS.length))).map((r) => {
    const id = r.slice(DS.length), editor = () => systemEditors.get(id); // read when asked: a tab closed meanwhile has nothing left to save
    return { id, name: editor().name() || state.profiles.find((p) => p.id === id)?.name || id, unsaved: () => !!editor()?.dirty(), busy: () => !!editor()?.busy(), save: () => editor()?.save() ?? Promise.resolve(null), confirmClose: () => editor()?.confirmClose() ?? Promise.resolve(true) };
  });
}

/** Show the dashboard: in the given folder, else the folder of the file being left. */
function showDashboard(folder) {
  // The dashboard is where it was left: the folder, Recents, Design systems or Models one came from. Only a caller that
  // names a folder moves it.
  stash();
  $("model-slot").append(modelEl, modelMore); // out of a design system's chat, which may be closing
  // The picker's row changes here, so the fit is told here, as openSystemNow does: the row left is no longer observed before
  // it hides. Left to pickerFit's own callback, the new row was observed from inside it, when the old one hid; a row just
  // observed has one notification due, and this one is no deeper than the row just delivered, so the engine could not
  // deliver it in that pass and raised "ResizeObserver loop completed with undelivered notifications" on every return from
  // a design system (an error in WebKit's console, an error event in Chrome too; Shell's QA, 2026-12-13).
  fitPicker();
  state.view = "dashboard";
  document.body.dataset.view = "dashboard";
  const url = new URL(location.href);
  url.searchParams.delete("flow"); url.searchParams.delete("system"); url.searchParams.delete("page"); url.searchParams.delete("frame");
  history.replaceState(null, "", url);
  if (folder) dashboard.show({ folder }); else dashboard.resume();
  renderTabs();
}

/** A flow's first screen in a small live frame, for its card. */
async function thumbnail(ref) {
  const t = await getJson(`/api/thumb?flow=${encodeURIComponent(ref)}`);
  if (!t.html) return null;
  // A first screen that fails the round check is never drawn live (#39 §9.1): { held: true, why }, why being the check's own
  // keys, with no frame and nothing parsed into the page. Shell's card reads it (dashboard.js) and says why with reasonLine(why)
  // (the contract agreed with Shell, shell-39-spec.md §9.1; built as P-thumb, 2026-12-16).
  const check = roundCheck(t.html);
  if (!check.ok) return { held: true, why: check.why };
  const profile = await loadProfile(t.profile);
  // A frame is built for the profile in use at that moment; put the editor's back afterwards.
  const device = profile.devices.find((d) => d.id === t.device) || profile.devices[0];
  useProfile(profile, device);
  const frame = createFrame(parseScreen(t.file, t.html), profile.themes ? profile.themes.values[0] : "default");
  if (state.ds.devices) useProfile(state.ds, state.device);
  return { iframe: frame.iframe, width: device.width, height: device.height, dispose: () => destroyFrame(frame) };
}

// ── Design-system profile ───────────────────────────────────────────────────
// A project uses one profile (app/profiles/): what a layer is, the screen size, how themes are
// switched, the file shell, the components and reviewers it offers. The viewer asks the profile
// and assumes nothing itself.
const profiles = new Map(); // id → { ...profile, engine }
const forgetProfiles = () => profiles.clear(); // (start() has a list of its own called profiles: this names the cache from there)
async function loadProfile(id) {
  if (!profiles.has(id)) {
    const profile = await getJson(VIEW ? `/s/${VIEW}/profile` : `/api/profile?id=${encodeURIComponent(id)}`);
    profile.engine = new Engine(await Promise.all(profile.schemas.map(getJson)));
    profiles.set(id, profile);
  }
  return profiles.get(id);
}

// Whether a screen keeps to its design system (fit.js). The system's class names are read once from the stylesheets every
// screen of it loads; until they are read, and for a file with no design system, no screen carries a mark.
// Every layer has an id of its own, kept in the screen's HTML (data-layer): it is how a comment, a change or a
// difference names a layer, wherever that layer moves and whatever is rewritten around it. A screen that has none yet
// is given them when it is opened, the same ones every time (made from where each layer is), so that people looking at
// the same saved file agree before anyone has saved it again; a layer made later gets a new one of its own.
const LAYER = "data-layer";
const hashId = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).padStart(6, "0").slice(-6); };
const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => (b % 36).toString(36)).join("");
function stampLayers(screen, fresh = false) {
  const seen = new Set(), flat = [];
  const walk = (list) => { for (const l of list) { if (l.drawn) continue; flat.push(l.el); if (!l.instance) walk(l.children); } }; // an instance's texts are keyed by data-bk-of; a drawn part is in no markup (C15)
  walk(layersOf(screen));
  // A name already there is kept when it is well formed (a letter or figure, then up to 63 letters, figures, “-” or “_”: no quote,
  // space, “<>”, “.” or “/”, so it is safe in a quoted attribute selector, a JSON key, an instance key and a finding's name, the
  // server's grammar too): a hand-written or imported `a1`, `heroCard` or `Hero-card` keeps its name, so the file's own CSS, its
  // instances' keys and overrides, and its comments still find it after a save (D4). Only a copy loses it (a duplicate's second).
  for (const el of flat) { const id = el.getAttribute(LAYER); if (id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) && !seen.has(id)) seen.add(id); else el.removeAttribute(LAYER); } // a copy keeps the name only once
  for (const el of flat) {
    if (el.hasAttribute(LAYER)) continue;
    let id;
    if (fresh) do id = randomId(); while (seen.has(id));
    else {
      const path = [], kind = (n) => `${n.localName}.${n.classList[0] || ""}`;
      for (let n = el; n && n !== screen.doc.body; n = n.parentElement) path.unshift(`${kind(n)}:${[...n.parentElement.children].filter((x) => kind(x) === kind(n)).indexOf(n)}`);
      let i = 0; do id = hashId(`${slugOf(screen.file)}|${path.join("/")}|${i++}`); while (seen.has(id));
    }
    seen.add(id); el.setAttribute(LAYER, id);
  }
}
// A screen's states are its default with some layers changed. The default is the state named "default", or the first.
// A layer is the state's own when the default has no layer of that name, or has it with other content.
const defaultOf = (screen) => { const all = state.screens.filter((s) => slugOf(s.file) === slugOf(screen.file)); return all.find((s) => stateOf(s.file) === "default") || all[0] || screen; };
const sameIn = (other, el) => {
  const id = el.getAttribute(LAYER);
  if (id) return other.doc.querySelector(`[${LAYER}="${id}"]`);
  // A layer inside an instance (its layers since 2026-12-05): the same one of the same instance there. The instance is the one
  // the layer belongs to (ownerOf): for an instance nested in another, the one around it, never itself, so each step goes up
  // the tree and ends at a layer with an id or at the screen (closest() counted the wrap itself, and asked it again forever).
  const of = el.getAttribute("data-bk-of"), wrap = of && ownerOf(el), twin = wrap && sameIn(other, wrap);
  return (twin && [...twin.querySelectorAll(`[data-bk-of="${CSS.escape(of)}"]`)].find((n) => ownerOf(n) === twin)) || null;
};
function ownLayers(screen) {
  const base = defaultOf(screen), out = new Set();
  if (base === screen) return out;
  const walk = (list) => { let any = false; for (const l of list) { if (l.drawn) continue; const twin = sameIn(base, l.el), differs = !twin || twin.outerHTML !== l.el.outerHTML; if (differs && !walk(l.children)) out.add(l.el); any ||= differs; } return any; };
  walk(layersOf(screen));
  return out; // the deepest layers that differ: what the state itself changed
}
const following = () => store.get("baker.follow", "true") !== "false"; // on unless turned off for this browser
/** A layer changed in a screen's default state: the same change goes to every state where that layer was the same. */
function follow(screen, anchorId, was, group) {
  if (!following() || !anchorId || defaultOf(screen) !== screen) return 0;
  const now = screen.doc.querySelector(`[${LAYER}="${anchorId}"]`);
  let n = 0;
  for (const other of state.screens) {
    if (other === screen || slugOf(other.file) !== slugOf(screen.file)) continue;
    const twin = other.doc.querySelector(`[${LAYER}="${anchorId}"]`);
    if (!twin || twin.outerHTML !== was) continue; // the state has made this layer its own: it keeps it
    if (state.multi?.some((m) => m.el === twin)) continue; // selected too (twins across states, ⌥⌘A): its own edit writes it, once, and no states note
    const id = idOf(other, twin) || (snapshot(other, twin), idOf(other, twin)), before = snapshot(other, twin);
    if (now) { const copy = other.doc.importNode(now, true); other.ids.set(copy, id); twin.replaceWith(copy); state.history.push({ screen: other, id, before, after: snapshot(other, copy), label: "Followed its default", group, followed: true }); }
    else continue; // removed in the default: a removal is not followed (the parent's change carries it)
    state.done++; n++;
    refresh(other, null, false, true);
  }
  return n;
}
const fitRules = new Map(); // profile id → { known } | null while loading or when there is nothing to hold a screen to
function loadFit(profile) {
  if (VIEW || fitRules.has(profile.id)) return; // a shared link asks the server only for what the link holds
  fitRules.set(profile.id, null);
  const shell = new DOMParser().parseFromString(profile.shell || "", "text/html"), own = (u) => u && u.startsWith("/");
  const sheets = [...shell.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute("href")).filter(own), scripts = [...shell.querySelectorAll("script[src]")].map((l) => l.getAttribute("src")).filter(own);
  if (!sheets.length) return;
  const read = (list) => Promise.all(list.map((u) => fetch(u).then((r) => (r.ok ? r.text() : ""), () => ""))).then((texts) => texts.join("\n"));
  Promise.all([read(sheets), read(scripts)]).then(([css, js]) => {
    const known = classesOf(css);
    if (!known.size) return;
    // A class the system's own script names (a template's marker, a state it sets) is the system's too, though no rule styles it.
    for (const word of js.match(/[A-Za-z_][\w-]*/g) || []) known.add(word);
    for (const c of profile.components || []) if (c.rootClass) known.add(c.rootClass);
    fitRules.set(profile.id, { known, parts: partsOf(css) });
    if (state.ds?.id === profile.id) { for (const s of state.screens) s.fit = null; markFit(); renderRight(); paintBuilds(); } // a build answer was checking for them
  });
}
// roots: the system's component root classes, read from the system (D1), so an unmarked part is said of the component it is in, not
// of the first class that has parts (Model's be35250; C2 step 3, P1). They are part of the cached answer's key: a system whose
// components change is read again.
const fitFor = (screen) => {
  const rules = fitRules.get(state.ds?.id);
  if (!rules) return null;
  const roots = new Set((state.ds.components || []).map((c) => c.rootClass).filter(Boolean)), key = `${state.ds.id}|${[...roots].sort().join(" ")}`;
  if (screen.fitKey !== key) { screen.fit = null; screen.fitKey = key; }
  return (screen.fit ||= fitOf(screen.doc, { known: rules.known, parts: rules.parts, standIn: state.ds.standIn, roots }));
};
function markFit() {
  for (const it of canvas.items) { const fit = it.held ? null : fitFor(it.frame.screen); it.badge = fit ? { n: fit.length } : null; }
  canvas.draw();
}
function applyProfile(profile, deviceId) {
  loadFit(profile);
  state.ds = profile; // its name, release and components
  state.engine = profile.engine;
  state.assets = null;
  state.device = profile.devices.find((d) => d.id === deviceId) || profile.devices[0]; // the screen size this flow is designed for
  useProfile(profile, state.device);
  $("device").replaceChildren(...profile.devices.map((d) => h("option", { value: d.id }, `${d.name} · ${d.width} × ${d.height}`)));
  $("device").value = state.device.id;
  $("device").hidden = profile.devices.length < 2;
  $("device-icon").replaceChildren(icon(deviceIcon(state.device)));
  useLayerRule(profile.layers, profile.standIn);
  // Themes are the profile's: without any, there is nothing to switch.
  $("theme").hidden = !profile.themes;
  if (!profile.themes) state.mode = "single";
  else if (state.mode === "single") state.mode = "light";
}

/** Open a flow in the editor: from its tab's session if it has one, else from the server. */
// Fetching: the line under the bar is on while anything is being opened (it shows only after a moment: styles.css).
let busyCount = 0;
const busy = (on) => { busyCount = Math.max(0, busyCount + (on ? 1 : -1)); document.body.toggleAttribute("data-busy", busyCount > 0); };
// A file whose design system isn't in this Baker opens without its look (the server adds no other system's, D2). It is said in a
// toast with no action, once per open of the file (ux, 2026-12-21; its words, SYSTEM_GONE, are system-gone-words.mjs's). An open
// is a read of a file that isn't open in a tab: going back to its tab is not one, and closing the tab ends the open. A shared link
// says nothing here: its viewer can't add a system, so its bar says it instead (sharedGoneLine).
const goneTold = new Set(); // the files told in this open of theirs (closeTab forgets one)
/** Say once per open that `ref`'s system is missing. gone: the open's answer for it, { name } with the system's recorded name or
 *  none (W3); absent when the system is here. */
function tellSystemGone(ref, gone) {
  if (VIEW || !gone || typeof gone !== "object" || goneTold.has(ref)) return;
  goneTold.add(ref);
  const system = typeof gone.name === "string" ? gone.name.trim() : "";
  notify(system ? SYSTEM_GONE.named(system) : SYSTEM_GONE.unnamed);
}
// What an open found and left (ux, 2026-12-21, D4, F6): an instance with its own layers inside (a model wrote words or elements in
// it) is not filled or followed over them; an override on a part its component no longer has is put on no other part. One toast
// per open of the file, the first sentence then the second when both are found; each kind once per open (F6's once-per-kind
// rule); the whole list in its tooltip. A shared link says nothing. Nothing is written or marked unsaved by it (C8).
const OPEN_WORDS = {
  held: (places) => {
    const names = [...new Set(places.map((p) => p.name))];
    if (places.length === 1) return `“${places[0].screen}” has ${names[0]} with its own layers inside, so it wasn’t filled from ${names[0]}. Select it to see what to do.`;
    const list = names.length <= 2 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
    return names.length === 1 ? `${list} has its own layers inside in ${places.length} places, so those weren’t filled. Select one to see what to do.` // one component in several places (ux, 2026-12-21)
      : `${list} have their own layers inside in ${places.length} places, so they weren’t filled. Select one to see what to do.`;
  },
  heldTip: (places) => places.map((p) => `“${p.name}” on “${p.screen}”`).join(", "),
  lost: (places) => {
    const names = [...new Set(places.map((p) => p.name))], k = places.reduce((t, p) => t + p.n, 0);
    if (names.length === 1) return `${k} ${k === 1 ? "change" : "changes"} to ${names[0]} couldn’t be kept: ${names[0]} has nothing in ${k === 1 ? "its" : "their"} place now.`;
    const list = names.length === 2 ? names.join(" and ") : `${names[0]}, ${names[1]} and ${names.length - 2} more`;
    return `${k} changes to ${list} couldn’t be kept: those components have nothing in their place now.`;
  },
  lostTip: (places) => places.map((p) => `“${p.name}” on “${p.screen}”: ${p.n}`).join(", "),
  resetOff: (name) => `This ${name} doesn’t follow ${name}, so there’s nothing to reset to.`, // the off Reset all changes' reason; the way out is the section's note
  section: (name) => `This ${name} has its own layers inside, so it doesn’t follow ${name}. Detach it to keep it as it is, or use Replace with component… to make it an instance of ${name}.`,
};
const openTold = new Map(); // ref → the kinds told in this open of the file (closeTab forgets it)
// A kept override that couldn't be applied (its part is gone) is said once per open of the file, by instance and key: by the open's
// toast or by a save's (writeOutComponents), never again at each save; a key newly lost by a save's own edit is said then (F6).
// ref → "screen|instance layer|key" told; closeTab forgets it with openTold.
const lostTold = new Map();
const freshLost = (ref, screen, wrap, keys) => { const told = lostTold.get(ref) || new Set(), at = `${screen.file}|${wrap.getAttribute(LAYER) || ""}|`; lostTold.set(ref, told); return keys.filter((k) => !told.has(at + k) && !!told.add(at + k)); };
/** After an open (or a re-read) of `ref`: the instances left as written, found in its screens now, and the overrides the fill or
 *  the follow couldn't keep (notes: [{ screen, name, n }]); each kind said once per open, in one toast. */
function tellOpenNotes(ref, notes) {
  if (VIEW) return;
  const told = openTold.get(ref) || new Set(), held = [], lost = [];
  if (!told.has("held")) for (const s of state.screens) for (const w of instancesIn(s.doc)) { const m = sourceOf(w); if (m && m !== s && hasOwnContent(w, savedBody(m))) held.push({ screen: screenLabel(s), name: w.getAttribute(INSTANCE) }); }
  const once = new Set(); // an instance filled and then followed in the same open is counted once
  if (!told.has("lost")) for (let x of notes) { if (x.el && once.has(x.el)) continue; if (x.el) once.add(x.el); if (x.keys && x.el) { const n = freshLost(ref, x.screen, x.el, x.keys).length; if (!n) continue; x = { ...x, n }; } const at = lost.find((p) => p.name === x.name && p.screen === screenLabel(x.screen)); if (at) at.n += x.n; else lost.push({ screen: screenLabel(x.screen), name: x.name, n: x.n }); }
  if (!held.length && !lost.length) return;
  if (held.length) told.add("held");
  if (lost.length) told.add("lost");
  openTold.set(ref, told);
  const text = [held.length && OPEN_WORDS.held(held), lost.length && OPEN_WORDS.lost(lost)].filter(Boolean).join(" ");
  notify(text, null, null, [held.length && OPEN_WORDS.heldTip(held), lost.length && OPEN_WORDS.lostTip(lost)].filter(Boolean).join(", "));
}
async function openFlow(name, fresh = false, still = false, opts = {}) { busy(true); try { return await openFlowNow(name, fresh, still, opts); } finally { busy(false); } }
async function openSystem(id) { busy(true); try { return await openSystemNow(id); } finally { busy(false); } }
// still: the file is read again for a model's work or a pull (C6): the view and zoom stay where the designer left them.
/** opts.pull: read for a pull's Apply, which says what was kept in its own dialog (no toast). opts.mine: the files that had unsaved
 *  edits before the pull's save, kept as the designer has them though that save wrote them (C7, “A”, ux ruling §5). Resolves
 *  { kept }: every file this read kept over a rewrite (diskNewer), said before or not; the early return, none. */
async function openFlowNow(name, fresh = false, still = false, opts = {}) {
  const found = [], keptOver = []; // found: kept over a rewrite not said yet (the toast); keptOver: all kept over a rewrite (the pull's line)
  // A re-read waits for a free drag's release or Esc (CF1-c, D3).
  await moveSettled();
  commitEdit(); // leaving the file (or reading it again): a text being edited is written first, into its own history
  const enter = () => {
    state.view = "editor";
    document.body.dataset.view = "editor";
    $("model-slot").append(modelEl, modelMore); // back in the file's own composer
    if (VIEW) return; // a shared link has one file: no tabs, no recents, and its address stays as it is
    const url = new URL(location.href);
    url.searchParams.set("flow", state.flow); // so a reload comes back to it
    url.searchParams.delete("system");
    history.replaceState(null, "", url);
    if (!tabs.includes(state.flow)) tabs.push(state.flow);
    store.set("baker.recents", [state.flow, ...recents().filter((r) => r !== state.flow)].slice(0, 12));
  };
  // Back to the flow that is already loaded: nothing to rebuild.
  if (!fresh && name === state.flow && state.screens.length && !staleOnDisk.has(name)) { // written while on the dashboard or a design system: read again below
    useProfile(state.ds, state.device);
    enter(); applyAccess(); renderTabs(); renderChat(); canvas.draw();
    return;
  }
  if (state.flow && state.flow !== name) stash();
  const kept = fresh ? null : sessions.get(name), stale = !!kept && staleOnDisk.has(name) && !VIEW; // stale: its disk was written while it was away (staleIfAway)
  let loaded, same = false; // same: the open file read again (a build, a copy, a pull, a page's change), not another one opened
  if (kept && !stale) loaded = kept;
  else {
    const { flow, profile, device, screens, pending, plan, title, role, saved: savedWith, pages, goneSystem } = await getJson(VIEW ? `/s/${VIEW}/flow` : `/api/flow?name=${encodeURIComponent(name)}`);
    if (VIEW) { state.sharedTitle = title || ""; state.sharedGone = goneSystem && typeof goneSystem === "object" ? goneSystem : null; } // its bar says why it shows plain (sharedGoneLine)
    name = flow;
    same = name === state.flow;
    roles.set(name, role || "owner");
    // Read again (a frame added, a build done): a screen whose file is as it was is kept, object and all, so its frame stays.
    // Its unsaved edits stay with it, and its dot: a re-read never drops what the designer did (the clean-only keep of 3b59c32
    // put the disk's copy over an edit landing during a request's, a build's, a page's or a pull's wait, with no undo and
    // nothing said; found by Shell, fixed with #39, 2026-12-15). A screen the save gate refused keeps its edit the same way:
    // its file is the last good one. A screen whose file the server rewrote (built, pulled) is read anew only when it has no
    // unsaved edits; one that has them is kept as the designer has it, undo steps and all, it is said once when found, its save
    // writes their version, and the rewrite stays a revision in its history (C7, “A”, owner 2026-12-16; diskNewer).
    const had = name === state.flow ? new Map(state.screens.map((x) => [x.file, x])) : stale ? new Map(kept.screens.map((x) => [x.file, x])) : new Map(); // a stale stash's screens are kept as the open file's are
    // Keep, then check (#39's open side, shell-39-plan.md correction 2): only newly read text goes through the round check, so a
    // screen whose code was taken out and is still unsaved (its disk text the held one) is kept with its edits, never held again.
    // One that fails is held: kept out of the screens, page memory only (D3), nothing of it parsed into the page.
    const held = new Map();
    // Written while away (staleIfAway): this read is the one it waited for, the same keep rule as in the editor.
    if (!VIEW) staleOnDisk.delete(name);
    loaded = { profile, device, gone: goneSystem || null, manifest: savedWith || {}, pending: pending || [], plan: Array.isArray(plan) ? plan : [], history: [], done: 0, pages: pages || [], held, screens: screens.map((s) => {
      const was = had.get(s.file);
      if (was && (s.html === was.loadedFrom || s.html === was.saved)) return Object.assign(was, { bitmaps: s.bitmaps || {} });
      if (was && !VIEW && (stillUnsaved(was) || opts.mine?.has(s.file))) {
        // Saved by the pull's save just before (opts.mine): what is saved is now the canvas's, so the designer's version is unsaved again.
        if (!stillUnsaved(was)) Object.assign(was, { saved: s.html, touched: true });
        if (markNewer(name, s.file, s.html)) found.push(s.file);
        keptOver.push(s.file);
        return Object.assign(was, { bitmaps: s.bitmaps || {} });
      }
      diskNewer.get(name)?.delete(s.file); // read anew: what the disk holds is what is shown
      const check = roundCheck(s.html);
      if (!check.ok) return void held.set(s.file, heldEntry(s.file, s.html, check.why));
      const screen = parseScreen(s.file, s.html);
      screen.loadedFrom = s.html;
      // `saved` is what is on disk. A source's rendered bitmap shows the source's own file, so a
      // screen that is Baker's copy is treated as edited and stays live.
      return Object.assign(screen, { source: s.source, bitmaps: s.bitmaps || {}, saved: serialize(screen), edited: s.source === "baker" });
    }).filter(Boolean) };
    sessions.delete(name);
    // The conversation kept with this flow, unless this page already holds a newer one.
    if (!VIEW && !chats.has(name)) {
      const kept = await getJson(`/api/chat?flow=${encodeURIComponent(name)}`).then((r) => r.messages, () => []);
      chats.set(name, kept);
      chatSaved.set(name, JSON.stringify(kept));
    }
  }
  applyProfile(await loadProfile(loaded.profile), loaded.device);
  // Read again, the file keeps the comments and the undo history (C7). Read again for a model's work or a pull (still), it also
  // keeps the selection (by layer) and the Design tab's place (C6, L5); the designer's own re-reads (a page, a section, Add
  // frame) clear the selection as before (coordinator's ruling, 2026-12-15). Taken after the last wait: a selection made meanwhile is kept.
  const picks = same && (still || stale) ? picksNow() : null, before = state.screens; // back from the dashboard to a file written meanwhile: as it was left (L5, C6)
  placeCarry = same && (still || stale) ? carryPlace() : null;
  state.flow = name; // "project/flow"
  applyAccess();
  if (!same) { comments.list = []; comments.lit = null; comments.draft = null; } // the same file read again keeps its list, the open thread and a comment being written
  if (!same) screenDragTold = false; // a drag on a whole screen is told once per open of its file (startMove)
  if (!same) blockSeen.flow = null; // a screen that tries to leave is told once per open of its file; the same file read again keeps what was told (frame-block, QA 2026-12-16)
  state.shareToken = null; renderComments(); loadComments(name); // what was said about it, here or on its link
  state.pending = loaded.pending; // planned by the brief, not built yet
  state.plan = loaded.plan || []; // the plan's screens (screens.json): a planned screen's name, until it is built
  state.screens = loaded.screens;
  state.held = loaded.held || new Map(); // the screens held at this open (#39): file → { text, why, title, screen }
  if (comments.draft && !state.screens.some((s) => s.file === comments.draft.file)) { // its screen is gone: the pin goes, the words stay in the box
    comments.draft = null; renderComments();
    if ($("comment-text").value.trim()) notify("The screen your comment was on is no longer here. Your text is kept: place it again.");
  }
  state.pages = loaded.pages || []; // the file's pages; the canvas shows one of them (the one last open here, else the first)
  state.page = state.pages.some((p) => p.id === pageKept()[name]) ? pageKept()[name] : state.pages[0]?.id || null;
  const at = anchor && (VIEW || anchor.flow === name) ? anchor : null;
  if (at) anchor = null;
  // The frame's own page, where it has one; else the page named.
  const atPage = at && ((at.frame && state.pages.find((p) => filesOf(p).has(`${at.frame}.html`))) || state.pages.find((p) => p.id === at.page));
  if (atPage) state.page = atPage.id;
  // Layers are named once a screen is read with its design system's rule for what a layer is. Naming is not an edit:
  // what counts as saved is the screen with its names.
  // A component's names are also what its instances are keyed by (instances.js): names it gets here are saved with it, so a
  // file on disk never has instances keyed by names its component has not (texts became layers, 2026-12-05).
  for (const s of state.screens) if (!s.stamped) {
    const clean = serialize(s) === s.saved; s.layers = null; stampLayers(s); s.layers = null; s.stamped = true;
    const keys = frameShows(s.file)?.key, named = keys && serialize(s) !== s.saved && state.screens.some((o) => o !== s && instancesIn(o.doc, keys).length);
    if (named) s.touched = true; else if (clean) s.saved = serialize(s);
  }
  // An instance a model left empty is filled once every component has its names (a change, to save).
  const refilled = new Set(); // a kept screen whose instances followed a changed component: its undo snapshots no longer fit it
  // A screen kept with the designer's unsaved edits is theirs (C7, “A”): its instances are not written out again here. Its
  // overrides aren't in its markup until the save writes them, and after an undo of a component's edit its instances show the
  // component as they were written from, not as saved: a follow here wiped an override and dropped its undo steps.
  // A component read anew (a pull) while such a screen holds its instances: they still show the component as it was, so the save
  // writes them from the new one with their overrides read against the old (shownFrom, writeOutComponents). Without it the save read
  // the old component's words as overrides of the instance's own (H5). Earliest kept: what the instances show. The old screens are
  // this file's own: the ones read again (same), or kept when it was left (stale); never another file's, which the page held
  // meanwhile. Coming back (stale) with the old component not among them (held when the file was left): the version is unknown
  // (null), and the save keeps the designer's version and says so (writeOutComponents).
  const prior = same ? before : stale ? kept.screens : [];
  for (const m of same || stale ? state.screens : []) {
    const shows = frameShows(m.file), key = shows?.key, was = key && prior.find((b) => b.file === m.file); // a variant frame read anew holds the instances that show it (§4.5)
    if (!key || was === m || (!was && !stale)) continue;
    const then = was ? was.writtenFrom ?? was.saved ?? null : null;
    if (then != null && then === (m.saved ?? "")) continue;
    for (const s of state.screens) if (s !== m && stillUnsaved(s) && instancesIn(s.doc, key).some((w) => !isPlaceholder(w) && shows.shows(w)) && !s.shownFrom?.has(m.file)) (s.shownFrom ||= new Map()).set(m.file, then);
  }
  const openNotes = []; // overrides the fill or the follow couldn't keep: said once, after (tellOpenNotes)
  for (const s of state.screens) if (fillPlaceholders(s, openNotes) + (stillUnsaved(s) ? 0 : followComponents(s, openNotes))) { s.layers = null; stampLayers(s); s.layers = null; s.touched = true; refilled.add(s); }
  state.saved = loaded.manifest || {};
  if (same) keepHistory(new Set([...before.filter((s) => !state.screens.includes(s)), ...refilled]));
  else if (stale) { state.history = kept.history; state.done = kept.done; keepHistory(new Set([...kept.screens.filter((s) => !state.screens.includes(s)), ...refilled])); } // its own history, as a re-read keeps it
  else { state.history = loaded.history; state.done = loaded.done; }
  state.sel = null;
  fillMain(state.screens); // a main being made (createFromLayer) holds its layer before its frame is first drawn
  enter();
  build({ still: same && still, picks });
  placeCarry = null;
  if (!same) tellSystemGone(name, loaded.gone); // read from disk for this open, not kept in a tab; a re-read of the file in front says nothing
  tellOpenNotes(name, openNotes); // instances left as written, and overrides not kept: once per kind per open of the file
  const atItem = at?.frame && canvas.items.find((it) => it.frame.screen.file === `${at.frame}.html`);
  if (atItem) { select(atItem); canvas.focus(atItem); }
  else if (at?.frame) notify("The frame this link points to is not in the file any more.");
  renderChat();
  renderTabs();
  if (!opts.pull) tellKeptMine(found); // found now, in the editor: said once, here (ux ruling §2); a pull says it in its dialog
  return { kept: keptOver };
}
/** The open file read again keeps its undo history (C7's sub-line; canvas-undo-gap-ux.md, owner 2026-12-15). gone: the screens
 *  the disk rewrote (built, copied, pulled), that are no longer there, or whose instances followed a changed component. Their
 *  steps go, whole groups with them, and a gap marker naming those screens sits where they were (one per run). Redo goes too
 *  when any step goes; when none does (a page's change) it stays. Page and frame steps hold whole screens and pages, not
 *  snapshots: they are pointed at the ones read now. In place, so a request counting its own steps (sendToFile) keeps the same
 *  history. */
function keepHistory(gone) {
  const hist = state.history, byFile = new Map(state.screens.map((s) => [s.file, s]));
  const on = (x) => (x.heldStep ? [x.screen] : x.pageStep ? (x.instances || []).map((i) => i.screen) : [x.screen]).filter((s) => s && gone.has(s)); // the rewritten screens a step's snapshots are of; a take-out's screen rewritten on disk: the step goes
  const drop = new Set(), groups = new Set();
  for (const x of hist) if (!x.gap && on(x).length) { drop.add(x); if (x.group) groups.add(x.group); }
  for (const x of hist) if (x.group && groups.has(x.group)) drop.add(x);
  if (drop.size) {
    hist.length = state.done; // a change from outside is a new change: redo goes
    let out = [];
    for (const x of hist) {
      const last = out.at(-1), files = x.gap ? [...x.files] : on(x).map((s) => s.file); // a group's other steps name no screen: only the rewritten are said
      if (!x.gap && !drop.has(x)) out.push(x);
      else if (last?.gap) for (const f of files) last.files.add(f); // runs side by side are one gap
      else out.push({ gap: true, files: new Set(files) });
    }
    out = out.filter((x) => !x.gap || x.files.size);
    hist.splice(0, hist.length, ...out);
    state.done = out.length;
    for (const x of drop) { hist.moved?.delete(x); hist.told?.delete(x); } // the chat's note of what was undone never names a step that is gone (tellEdits)
  }
  for (const x of hist) {
    if (x.screens) x.screens = x.screens.map((s) => (gone.has(s) && byFile.get(s.file)) || s); // a page's delete, not undone
    if (x.frameStep) { if (gone.has(x.screen)) x.screen = byFile.get(x.screen.file) || x.screen; x.frame = frameOf(x.frame.file) || x.frame; }
    if (x.pageStep && x.page && typeof x.page === "object") x.page = state.pages.find((p) => p.id === x.page.id) || x.page;
  }
}

// Builds going on, or just ended, by file: { rows, spent, done, stopping, stop, msg }. A planned state's place on the canvas
// says what the build is doing with it.
const builds = new Map();
/** A screen with nothing on it: the one a file starts with, until something is designed there. */
const isBlank = (s) => !(s.doc.body.textContent || "").trim() && !s.doc.body.querySelector("img,svg,button,input,select,textarea,video,canvas");
// ── Pages ── The canvas shows one page of the file at a time (owner, 2026-12-02; PLAN.md "Pages in a file").
const pageKept = () => store.get("baker.page", {}) || {}; // flow → the page last open on this computer
const filesOf = (page) => new Set((page?.sections || []).flatMap((s) => s.frames.map((x) => x.file)));
/** Whether a screen is on the page shown: listed there, or (not listed anywhere yet) the first page's. */
function onPage(file) {
  if (!state.pages?.length) return true; // a file without pages (a shared link of an older Baker): all of it
  const page = state.pages.find((p) => p.id === state.page) || state.pages[0];
  return filesOf(page).has(file) || (page === state.pages[0] && !state.pages.some((p) => filesOf(p).has(file)));
}
/** The address says the page shown and the frame selected, as Figma's does: copied from the bar, it opens there. */
function markAddress() {
  if (state.view !== "editor" || !state.flow) return;
  const url = new URL(location.href), q = url.searchParams, at = whereNow();
  for (const k of ["page", "frame"]) at[k] ? q.set(k, at[k]) : q.delete(k);
  if (url.href !== location.href) history.replaceState(null, "", url);
}
/** Where the file is now: its page (when it has more than one) and the selected frame. */
function whereNow() {
  const frame = state.sel?.item.frame.screen.file.replace(/\.html$/, "") || null;
  return { page: (state.pages?.length || 0) > 1 ? state.page : null, frame };
}
/** The shared link that opens at a page or a frame. */
const linkTo = (token, at = {}) => { const url = new URL(`/s/${token}`, location.origin); if (at.page) url.searchParams.set("page", at.page); if (at.frame) url.searchParams.set("frame", at.frame); return url.href; };
/** Copy a link to a page or a frame, as Figma's “Copy link”. It is the file's shared link: without one yet, Share opens to
 *  make it, set to open there. */
async function copyLinkTo(at, what) {
  const token = VIEW || state.shareToken;
  if (!token) return void shareDialog(state.flow, at);
  notify(await copyText(linkTo(token, at)) ? `Link to ${what} copied.` : `It could not be copied. The address bar opens at ${what} too.`);
}
/** Put text on the clipboard; where the clipboard API is refused (a page not in focus, an older WebKit), the old way. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const t = h("textarea", { style: "position:fixed;top:0;left:0;opacity:0", "aria-hidden": "true" });
    t.value = text; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand("copy"); } catch {}
    t.remove(); return ok;
  }
}
const pageTitle = (id) => state.pages?.find((p) => p.id === id)?.name || id;
function copyLinkHere() {
  const at = whereNow();
  copyLinkTo(at, at.frame ? `“${frameTitle(at.frame)}”` : at.page ? `page “${pageTitle(at.page)}”` : "this file");
}
/** The canvas's right-click menu, as Figma's: on a frame it selects the frame and links to it; anywhere, it shows or hides
 *  the comments and the side bars (owner, 2026-12-03). */
function frameMenu(item, x, y, back = null) { // back: what has the keyboard again when the picker it opens closes (a layer's row)
  document.querySelector(".page-menu")?.remove();
  if (item && state.sel?.item !== item && !(state.multi?.length > 1 && state.multi.some((m) => m.item === item))) select(item);
  const keys = (...k) => h("span", { class: "keys" }, ...k.map((x) => h("kbd", {}, x)));
  const go = (label, run, k) => h("button", { type: "button", role: "menuitem", onclick: () => { menu.remove(); run(); } }, h("span", {}, label), k);
  const off = (label, k, why = HELD_FIRST) => h("button", { type: "button", role: "menuitem", "aria-disabled": "true", title: why }, h("span", {}, label), k); // kept, does nothing, why in its tooltip (F7)
  const file = item?.frame.screen.file.replace(/\.html$/, ""), page = whereNow().page;
  // A layer selected (§8.2): Create component, Replace with component…, and on an instance its Component section's own two (F11).
  const edits = item && !looking() && state.view === "editor" && state.ui !== "comments", layered = edits && (state.multi?.length > 1 ? state.multi.some((m) => m.item === item && m.el) : state.sel?.item === item && !!state.sel.el);
  const one = layered && !(state.multi?.length > 1) ? state.sel.el : null, wrap = one?.hasAttribute(INSTANCE) ? one : null, master = wrap && componentNamed(wrap.getAttribute(INSTANCE)), outer = wrap && partOfInstance(wrap);
  const createRow = () => { const why = createOff(); return why ? off("Create component", keys("⌥", "⌘", "K"), why)
    : h("button", { type: "button", role: "menuitem", onclick: (e) => { if (e.currentTarget.getAttribute("aria-disabled")) return; menu.remove(); createComponent(); } }, h("span", {}, "Create component"), keys("⌥", "⌘", "K")); }; // turned off in place below, when the layer isn't drawn
  // Once the layer's box is known: a layer that isn't drawn has its row off, with the same words ⌥⌘K says (ux ruling 3). In place,
  // so nothing moves under the pointer (L1).
  const hiddenOff = (row) => { if (!row || row.getAttribute("aria-disabled") || !one) return row;
    shownOf(state.sel.item.frame, one).then((shown) => { if (shown !== false || !row.isConnected) return; row.setAttribute("aria-disabled", "true"); row.title = CREATE_WORDS.hidden; });
    return row; };
  const layerRows = layered ? [hiddenOff(createRow()),
    (() => { const why = replaceOff(); return why ? off("Replace with component…", null, why) : go("Replace with component…", () => componentPicker(x, y, back)); })(),
    (() => { const why = matchingLayers().why; return why ? off("Select matching layers", keys("⌥", "⌘", "A"), why) : go("Select matching layers", selectMatching, keys("⌥", "⌘", "A")); })(), // §2: off with the words ⌥⌘A says
    master && go("Edit component", () => openComponent(master)),
    wrap && (outer ? off("Detach", null, PART_OF(outer.getAttribute(INSTANCE))) : go("Detach", () => edit(state.sel.item.frame.screen, wrap, `Detach ${wrap.getAttribute(INSTANCE)}`, () => detach(wrap, bodyOfComponent)))),
    (() => { const list = resetTargets(state.multi?.length > 1 ? state.multi : [state.sel]), why = list && resetAllOff(list); // §1: after Detach
      return list && (why ? off("Reset all changes", null, why) : go("Reset all changes", () => resetAll(list))); })(),
    h("hr")] : [];
  // A frame selected (§3.2): Create component above Rename.
  const frameRow = edits && !layered && state.sel?.item === item && !state.sel.el && frameOf(item.frame.screen.file) ? createRow() : null;
  // Add variant (§4.2): below Create component's place, on a component's frame or one of its variant frames; flat, no key.
  const variantRow = edits && !layered && state.sel?.item === item && !state.sel.el && addsVariant(item) ? go("Add variant", () => addVariant(item)) : null;
  const menu = h("div", { class: "menu page-menu frame-menu", role: "menu" },
    ...layerRows, frameRow, variantRow,
    item && canRename() && (item.held && !frameOf(item.frame.screen.file) ? off("Rename", keys("⌘", "R")) : go("Rename", () => startRename(), keys("⌘", "R"))), // a held app screen: off, why in its tooltip (held-gaps §3)
    item && go("Copy link to frame", () => copyLinkTo({ page, frame: file }, `“${frameTitle(file)}”`), keys("⌘", "L")),
    // The Start section's action, the same step and name (proto-spec.md step 5, J; F10, F11). Not for someone only looking.
    item && !looking() && item.held && startOf(pageOfFile(item.frame.screen.file) || shownPage()) !== item.frame.screen.file ? off("Set as start") // Play from it: off until its code is taken out (#39 §5)
    : item && !looking() && (startOf(pageOfFile(item.frame.screen.file) || shownPage()) === item.frame.screen.file
      ? go("Remove start", () => setStart(pageOfFile(item.frame.screen.file) || shownPage(), ""))
      : go("Set as start", () => setStart(pageOfFile(item.frame.screen.file) || shownPage(), item.frame.screen.file))),
    item && h("hr"),
    go(spotsHidden ? "Show comments" : "Hide comments", () => showSpots(spotsHidden), keys("⇧", "C")),
    go(chromeHidden ? "Show UI" : "Hide UI", () => showChrome(chromeHidden), keys("⌘", "\\")));
  document.body.append(menu);
  const m = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(x, innerWidth - m.width - 4)) + "px"; menu.style.top = Math.max(4, Math.min(y, innerHeight - m.height - 4)) + "px";
  menu.querySelector("button")?.focus();
  const away = (e) => { if (!menu.contains(e.target)) { menu.remove(); removeEventListener("pointerdown", away, true); } };
  addEventListener("pointerdown", away, true);
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); menu.remove(); (back?.isConnected ? back : document.body).focus?.({ preventScroll: true }); return; }
    // ↑↓ move through the rows, a row that is off included, so its reason is read (§8.2, F7).
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const rows = [...menu.querySelectorAll("button")], at = rows.indexOf(document.activeElement);
    rows[Math.max(0, Math.min(rows.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
  });
}
/** The canvas's right-click (§8.2, H1, c4): it first selects what a press there would (C1, C2; a press inside the selection keeps
 *  it), then opens the menu. In Comment mode, on a frame's name, or for someone only looking: the frame, as before. */
async function canvasMenu(item, x, y, at = null) {
  if (item && at && state.ui !== "comments" && !looking() && state.view === "editor") {
    // On one of several layers selected, they all stay selected (C2: a press inside the selection keeps it), as in Figma.
    const many = state.multi?.length > 1 && state.multi.some((m) => m.item === item && m.el);
    const chain = many && !item.bitmap && !item.held && !item.frame.stuck ? await hitTest(item.frame, at.x, at.y) : null;
    // Otherwise a press there, as the canvas makes it (deep: a layer by the level rule, not the screen; suite39, 2026-12-18).
    if (!chain?.some((e) => state.multi.some((m) => m.item === item && m.el && (m.el === e || m.el.contains?.(e))))) await onPick(item, at.x, at.y, true, false, false, false);
  }
  frameMenu(item, x, y);
}
// ── Renaming a screen (owner, 2026-12-06; names spec §3) ──
// As Figma renames a frame, except that a double-click on the name stays Focus (owner, 2026-12-02): ⌘R, or Rename in the
// canvas's menu. A field over the name holds the screen's name, not its state's, all of it selected; Enter or a press outside
// writes it, Esc leaves it as it was. The name is the screen's own <title>: every state's becomes "<name> - <its state>", one
// undo step (the states that are not selected follow quietly, so an undo keeps the selection where it is). A frame of a page
// is renamed as its Name field does (frameEdit). Not on a shared link, in focus, or with the Comment tool.
let renaming = null; // { item, field }
const canRename = () => !looking() && !focus && state.ui !== "comments" && state.view === "editor";
function startRename() {
  const sel = state.sel;
  if (!canRename()) return;
  if (!sel || sel.el || state.multi?.length > 1) return void notify("Select one screen or frame to rename it.");
  const item = sel.item, screen = item.frame.screen, f = frameOf(screen.file), was = f ? f.name || "" : nameOf(screen.file).screen;
  if (item.held && !f) return void notify(HELD_FIRST); // a held app screen's name is its markup's <title>: not until its code is out (held-gaps §3); a held frame's is design.bake's (D6)
  endRename(false);
  const value = f?.variant && variantPlace(f)?.set ? f.variant.value : null; // a variant frame: ⌘R edits its Value, its name follows (§4.4)
  const field = h("input", { type: "text", class: "rename-field", "aria-label": value != null ? "Variant value" : f ? "Frame name" : "Screen name", maxlength: value != null ? null : "80", spellcheck: "false", value: value ?? was }); // a value too long is refused and said, never cut (F6)
  renaming = { item, field, was: value ?? was, variant: value != null };
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); endRename(true); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); endRename(false); }
  });
  field.addEventListener("blur", () => endRename(true)); // a press outside writes it
  // A name under a panel or off the stage is first brought into what the panels leave uncovered, 8 px to spare, by the least
  // move and without motion, as ⇧2 jumps (names review A, 2026-12-06). The tools are among those panels (canvas.visible).
  bringIntoView(renameBox(item));
  document.body.append(field);
  placeRename();
  field.focus(); field.select();
}
/** Bring a box (the stage's pixels: l, t, r, b) into what the panels leave uncovered (canvas.visible), 8 px to spare: a box
 *  within 8 px of its edge is not in view. The least jump, no zoom, no motion. A box wider or taller than that area puts its
 *  left or top edge 8 px in. Shared by a rename's name and a finding's press (C2 step 1, K4), so both move alike. */
function bringIntoView(box, room = 8) {
  const v = canvas.visible();
  const dx = box.r - box.l > v.w - 2 * room || box.l < v.x + room ? v.x + room - box.l : box.r > v.x + v.w - room ? v.x + v.w - room - box.r : 0;
  const dy = box.b - box.t > v.h - 2 * room || box.t < v.y + room ? v.y + room - box.t : box.b > v.y + v.h - room ? v.y + v.h - room - box.b : 0;
  if (dx || dy) { canvas.view.x += dx; canvas.view.y += dy; canvas.apply(); }
}
/** The field's box in the stage's pixels: its text exactly where the label drew it (left 4 px for its padding), its bottom 4 px
 *  under the name's baseline, as wide as the frame on screen plus that 4 px (160 at least). */
function renameBox(item) {
  const z = canvas.view.z, l = canvas.view.x + item.x * z - 4, baseline = canvas.view.y + item.y * z - 6;
  return { l, t: baseline + 4 - 20, r: l + Math.max(160, item.w * z + 4), b: baseline + 4 };
}
function placeRename() {
  if (!renaming) return;
  const { item, field } = renaming, r = canvas.stage.getBoundingClientRect(), box = renameBox(item);
  Object.assign(field.style, { left: `${r.left + box.l}px`, top: `${r.top + box.t}px`, width: `${box.r - box.l}px` });
}
function endRename(write) {
  if (!renaming) return;
  const { item, field, was, variant } = renaming, name = field.value.replace(/\s+/g, " ").trim();
  renaming = null; field.remove();
  if (variant) return void (write && renameVariant(frameOf(item.frame.screen.file), field.value)); // its refusals are said (§4.4)
  if (!write || !name || name === was) return; // empty or unchanged: nothing is written (V11)
  const screen = item.frame.screen, f = frameOf(screen.file);
  if (f) return void frameEdit(f, { name }, `Rename frame “${f.name}” to “${name}”`);
  renameScreen(screen, name, was);
}
function renameScreen(screen, name, was) {
  // A state of it held: refused, so its states keep one name (V8, held-gaps §3); the field has closed with the name as it was.
  const heldStates = [...(state.held || new Map()).keys()].filter((f) => !frameOf(f) && slugOf(f) === slugOf(screen.file));
  if (heldStates.length) return void notify(notRenamed(was, heldStates.map((f) => nameOf(f).state || nameOf(f).label)));
  const all = state.screens.filter((s) => !frameOf(s.file) && slugOf(s.file) === slugOf(screen.file)), states = new Map(all.map((s) => [s, nameOf(s.file).state]));
  const label = `Rename screen “${was}” to “${name}”`, group = editGroup;
  editGroup = Date.now() + Math.random(); // one step for every state
  try {
    for (const s of [screen, ...all.filter((x) => x !== screen)]) {
      const text = `${name} - ${states.get(s) || readable(stateOf(s.file))}`, title = s.doc.querySelector("title"), at = title || s.doc.head;
      snapshot(s, at); // its id, so the step can be undone
      const done = state.done;
      edit(s, at, label, () => { if (title) title.textContent = text; else s.doc.head.append(Object.assign(s.doc.createElement("title"), { textContent: text })); }, null, s === screen ? false : true);
      if (s !== screen && state.done > done) state.history[state.done - 1].followed = true; // the other states follow it quietly: told and selected as one
    }
  } finally { editGroup = group; }
}

// ⌘\, or the canvas's right-click: the side bars, both, out of sight, for a bigger canvas. The tools keep their keys.
let chromeHidden = false;
function showChrome(on) {
  chromeHidden = !on;
  if (chromeHidden) document.body.dataset.chrome = "hidden"; else delete document.body.dataset.chrome;
  document.querySelector(".page-menu")?.remove();
  notify(chromeHidden ? "The side bars are hidden." : "The side bars are shown.", chromeHidden ? ["⌘\\", "to show them"] : null);
}
function showPage(id) {
  if (!state.pages.some((p) => p.id === id) || id === state.page) return;
  state.page = id; store.set("baker.page", { ...pageKept(), [state.flow]: id });
  select(null); build(); renderLeft();
}
/** A change to the file's pages on the server; then the file is read again, what is unsaved saved first. In flight, a quit waits for it (written). */
async function pageChange(url, body, done) { return written(pageChangeNow(url, body, done)); }
async function pageChangeNow(url, body, done) {
  if (unsaved().length) await save({ auto: true });
  const refused = refusedIn(state.screens);
  if (refused.length) return notify(`“${screenLabel(refused[0])}” isn’t saved, so nothing was changed. ${WHY_ONE}`, ["⌘Z", "Undo"]); // the file is read again after: nothing goes ahead past a refused screen (#39 §2; words, ux review 2026-12-15)
  const res = await post(url, { flow: state.flow, ...body });
  if (!res.ok) return notify(`It could not be done: ${await refusal(res)}`);
  const out = await res.json();
  if (out.page) store.set("baker.page", { ...pageKept(), [state.flow]: out.page });
  await openFlow(state.flow, true);
  if (done) notify(done(out));
}
/** Where a right-click was, for its menu; from the menu key (no pointer), the row's own corner. */
const byPointer = (e) => (e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : null);
function pageMenu(page, at, point = null) { // point: where a right-click was; else under `at`
  document.querySelector(".page-menu")?.remove();
  const go = (label, run, danger) => h("button", { type: "button", role: "menuitem", class: danger ? "danger" : "", onclick: () => { menu.remove(); run(); } }, label);
  const canChange = !VIEW && !looking();
  const menu = h("div", { class: "menu page-menu", role: "menu" },
    go("Copy link to page", () => copyLinkTo({ page: page.id }, `page “${page.name}”`)),
    canChange && go("Rename", () => renamePage(page)),
    canChange && go("Duplicate", () => pageChange("/api/page/duplicate", { page: page.id }, (o) => `“${o.name}” is a copy of “${page.name}”.`)),
    canChange && state.pages.length > 1 && go("Delete", () => deletePage(page), true));
  document.body.append(menu);
  const r = viewRect(at), m = menu.getBoundingClientRect(), x = point ? point.x : r.left, y = point ? point.y : r.bottom + 4;
  menu.style.left = Math.max(4, Math.min(x, innerWidth - m.width - 4)) + "px"; menu.style.top = Math.max(4, Math.min(y, innerHeight - m.height - 4)) + "px";
  menu.querySelector("button")?.focus();
  const away = (e) => { if (!menu.contains(e.target)) { menu.remove(); removeEventListener("pointerdown", away, true); } };
  addEventListener("pointerdown", away, true);
  menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); menu.remove(); at.focus(); } });
}
/** Deleting a page is a step of the file's history (owner, 2026-12-02): ⌘Z brings it back, ⇧⌘Z deletes it again. The server
 *  keeps the page in the file's own history meanwhile; nothing goes to the Trash. The open file is not read again, so the steps
 *  before it stay. */
let pageBusy = false;
const PAGE_BUSY = "Still changing the page. Try again in a moment."; // ⌥⌘K, ⌘Z, ⇧⌘Z or ⌫ on a frame while a page step runs (canvas-next-specs.md §3, B4–B6)
// design.bake writes in flight (a page's or a section's name, a frame's, pages, sections and frames made, deleted or brought
// back, their undo and redo, a page's start and preview device, the file's device): saveOpenFiles waits for them, so a quit
// answered on its save never leaves before the write is on disk (H5, F6; check-quit-page 2, WebKit, 2026-12-16; Canvas's review).
const writing = new Set();
const written = (p) => { writing.add(p); p.finally(() => writing.delete(p)).catch(() => {}); return p; };
/** Before a page or a frame leaves, its last edit is written, or an autosave could land in its folder after it has moved to
 *  history and the edit would be lost from undo (Model's review, C1b). As saveOpenFiles does: the text being edited, then the
 *  save in flight, then what is still unsaved. Resolves "" when all is saved, or why it is not; then nothing is deleted. */
async function saveBeforeGone() {
  await finishEdit();
  clearTimeout(saveTimer);
  while (saving) await saving.catch(() => {});
  writeOutComponents(); // as ⌘S does: a component saved now reaches its instances in the same save
  const work = unsaved().map((screen) => ({ screen, html: serialize(screen) }));
  if (!work.length) return "";
  let why = "";
  saving = writeScreens(state.flow, work, true).then((refused) => { if (refused.length) why = refusedShort(refused[0].screen); }, async (e) => { why = e.res ? await refusal(e.res) : NO_ANSWER; }); // a refused screen: the short form, and nothing is deleted (#39 §1)
  try { await saving; } finally { saving = null; }
  if (!why) saveFailed = false;
  renderEdits(why ? "" : "Saved");
  return why;
}
async function pageGone(step) { // the page leaves: on the server, then here
  const why = await saveBeforeGone(), flow = state.flow;
  if (why) { notify(`“${step.page.name}” wasn’t deleted. ${why}`); return false; }
  const res = await written(post("/api/page/delete", { flow, page: step.page.id }));
  if (!res.ok) { notify(`“${step.page.name}” wasn’t deleted. ${await refusal(res)}`); return false; }
  step.removed = (await res.json()).removed;
  const files = filesOf(step.page);
  state.pages = state.pages.filter((p) => p !== step.page);
  state.screens = state.screens.filter((s) => !files.has(s.file)); state.pending = state.pending.filter((f) => !files.has(f));
  if (state.page === step.page.id) state.page = state.pages[Math.max(0, step.index - 1)]?.id || state.pages[0]?.id;
  select(null); build(); renderLeft();
  return true;
}
async function pageBack(step) { // and comes back, where it was
  const res = await written(post("/api/page/restore", { flow: state.flow, removed: step.removed }));
  if (!res.ok) { notify(`“${step.page.name}” wasn’t brought back. ${await refusal(res)}`); return false; }
  const out = await res.json();
  step.page.id = out.page;
  state.pages.splice(out.index, 0, step.page);
  state.screens.push(...step.screens); state.pending.push(...step.pending);
  state.page = out.page; store.set("baker.page", { ...pageKept(), [state.flow]: out.page });
  select(null); build(); renderLeft();
  return true;
}
async function deletePage(page) {
  if (pageBusy) return;
  pageBusy = true;
  try {
    const files = filesOf(page), step = { pageStep: true, page, index: state.pages.indexOf(page), screens: state.screens.filter((s) => files.has(s.file)), pending: state.pending.filter((f) => files.has(f)), label: `Delete page “${page.name}”` };
    if (!(await written(pageGone(step)))) return; // the whole step, its screen save included (Canvas)
    state.history.length = state.done; state.history.push(step); state.done++;
    renderEdits(); notify(`“${page.name}” deleted. ⌘Z brings it back.`);
  } finally { pageBusy = false; }
}
async function pageStep(step, forward) {
  if (pageBusy) return;
  pageBusy = true;
  try { if (!(await written(step.heldStep ? heldSet(step, forward) : step.variantAdd ? variantAddSet(step, forward) : step.variantStep ? variantSet(step, forward) : step.componentStep ? componentSet(step, forward) : step.frameEdit ? frameSet(step, forward) : step.startStep ? startSet(step, forward) : step.frameStep ? (forward ? frameGone(step) : frameBack(step)) : forward ? pageGone(step) : pageBack(step)))) state.done += forward ? -1 : 1; else renderEdits(); }
  catch { // a post that threw (the server gone) wrote nothing: history steps back with the disk, and says so (D6, F6; Canvas's review, 2026-12-17)
    state.done += forward ? -1 : 1;
    notify(`Claudesign couldn’t ${forward ? "redo" : "undo"} that, so nothing changed. Try again once Claudesign is running.`);
  }
  finally { pageBusy = false; }
}
// ── Sections and frames (pages step 2) ── A frame is not an app screen: its own name and size; deleting one is a step of the
// file's history, as deleting a page is.
const frameOf = (file) => (state.pages || []).flatMap((p) => p.sections.flatMap((x) => x.frames)).find((f) => f.file === file && f.kind === "frame") || null;
// ── Components made in the file (Pages, step 3): a frame given a component name; its instances follow it (instances.js).
const componentFrames = () => (state.pages || []).flatMap((p) => p.sections.flatMap((x) => x.frames)).filter((f) => f.kind === "frame" && f.component);
const componentNamed = (name) => { const f = componentFrames().find((x) => x.component === name); return f ? state.screens.find((s) => s.file === f.file) || null : null; };
/** The file's components for a model editing a screen, or several in one call (not a component that is itself edited): their markup, keyed (instances.js). */
const componentsFor = (screen) => {
  const editing = new Set([screen].flat().map((s) => s.file));
  const list = componentFrames().filter((f) => !editing.has(f.file)).map((f) => ({ name: f.component, master: state.screens.find((s) => s.file === f.file) }))
    .filter((c) => c.master).map((c) => ({ name: c.name, html: keyedMarkup(c.master.doc.body) })).filter((c) => c.html.length <= 12000).slice(0, 12);
  return list.length ? { components: list } : {};
};
/** A component as it was last saved: what its instances were written from, and what their overrides are kept against. */
const savedBodies = new WeakMap();
function savedBody(master) {
  if (!master.saved) return master.doc.body;
  const kept = savedBodies.get(master);
  if (kept?.saved === master.saved) return kept.body;
  const body = new DOMParser().parseFromString(master.saved, "text/html").body;
  savedBodies.set(master, { saved: master.saved, body });
  return body;
}
/** An instance still in the wrapped form that its next write-out turns into the layer form (Q-c): its component has one top
 *  element, and the wrap has no style or class of its own (a styled wrap stays wrapped, Q2). Until then Design and Inspect read it
 *  only, so nothing goes on the wrap that the change would drop (ux's instance root ruling 7, D4). */
const OLDER_FORM = (name) => `This instance is in the older form. It takes changes when ${name} is next written out.`;
function turnsIntoLayer(wrap) {
  const body = bodyOfComponent(wrap.getAttribute(INSTANCE), wrap);
  return !!body && !!oneTopOf(body) && formOf(wrap, body) === "wrap" && !hasOwnContent(wrap, body) && !wrap.parentElement?.closest(`[${INSTANCE}]`) && !wrap.hasAttribute("style") && !wrap.hasAttribute("class");
}
// ── Reset an instance's changes (ux's instance root ruling, 2026-12-17, 5; Figma's Reset): a button after Detach opens Baker's
// menu: Reset all changes, then one row per changed property of the instance's own element, by the Design row's name. Each is
// one undo step that writes the instance out again from its component (as written, fromBody) without that override; the place
// stays (ruling 2). Nothing changed: the button is off, with why (F7), and keeps its room (L1).
const NOTHING_CHANGED = "Nothing is changed on this instance.";
// Design's rows, in their order, and the declarations each writes; what is in none is named by itself.
const RESET_ROWS = [["size", /^(width|height|min-width|max-width|min-height|max-height|aspect-ratio)$/], ["layout", /^(display|flex-direction|flex-wrap|align-items|align-content|justify-content|justify-items|grid-template(-.+)?|grid-auto(-.+)?|overflow(-[xy])?)$/],
  ["padding", /^padding(-.+)?$/], ["gap", /^(gap|row-gap|column-gap)$/], ["radius", /^border(-(top|bottom)-(left|right))?-radius$/], ["fill", /^background(-.+)?$/],
  ["stroke", /^(border(-(top|right|bottom|left))?(-(color|width|style))?|outline(-.+)?)$/], ["effects", /^(box-shadow|filter|backdrop-filter|mix-blend-mode)$/], ["opacity", /^opacity$/],
  ["type", /^(font(-.+)?|color|line-height|letter-spacing|text-(align|transform|decoration(-.+)?|indent|shadow)|white-space|word-spacing)$/]];
const resetRowOf = (prop) => RESET_ROWS.find(([, re]) => re.test(prop))?.[0] || prop;
/** The rows an instance's own element's override gives: [label, [what it takes out of the override]], in Design's order. */
function resetRows(o) {
  if (!o) return [];
  const rows = new Map(), add = (label, take) => { if (!rows.has(label)) rows.set(label, []); rows.get(label).push(take); };
  for (const prop of Object.keys(o.style || {})) add(resetRowOf(prop), ["style", prop]);
  if (o.text != null || o.lines) add("text", ["text"]);
  if (o.classes) add("classes", ["classes"]);
  if (o.attrs?.style !== undefined) add("style", ["attrs", "style"]); // a whole style, the older form, until its next write-out
  if (o.attrs?.class !== undefined) add("classes", ["attrs", "class"]);
  for (const name of Object.keys(o.attrs || {})) if (name !== "style" && name !== "class") add(name, ["attrs", name]);
  const order = [...RESET_ROWS.map(([n]) => n), "text", "classes"];
  return [...rows].sort(([a], [b]) => (order.includes(a) ? order.indexOf(a) : 99) - (order.includes(b) ? order.indexOf(b) : 99));
}
/** An override with those parts taken out (null when nothing is left). */
function withoutParts(o, takes) {
  const out = structuredClone(o);
  for (const [kind, name] of takes) {
    if (kind === "text") { delete out.text; delete out.lines; }
    else if (kind === "classes") delete out.classes;
    else if (out[kind]) { delete out[kind][name]; if (!Object.keys(out[kind]).length) delete out[kind]; }
  }
  return Object.keys(out).length ? out : null;
}
function resetButton(screen, wrap, name, master, outer) {
  const all = overridesOf(wrap, resetBaseOf(screen, wrap, master)), changed = Object.keys(all).length > 0;
  const why = outer ? PART_OF(outer.getAttribute(INSTANCE)) : changed ? null : NOTHING_CHANGED;
  return h("button", { type: "button", class: "quiet", id: "reset-instance", "aria-haspopup": "menu", disabled: !!why, title: why, onclick: (e) => resetMenu(e.currentTarget, screen, wrap, name, master) }, "Reset");
}
let resetMenuEl = null;
const closeResetMenu = (back = null) => { resetMenuEl?.remove(); resetMenuEl = null; back?.focus({ preventScroll: true }); };
function resetMenu(button, screen, wrap, name, master) {
  if (resetMenuEl) return closeResetMenu(button);
  const from = resetBaseOf(screen, wrap, master), all = overridesOf(wrap, from), key = formOf(wrap, from) === "layer" ? wrap.getAttribute(OF) : null;
  const run = (label, next) => { closeResetMenu(button); edit(screen, wrap, label, () => { resetFill(screen, wrap, master, from, next); }); };
  const row = (label, next) => h("button", { type: "button", role: "menuitem", onclick: () => run(label, next) }, h("span", {}, label.replace(` on ${name}`, "")));
  const rows = key ? resetRows(all[key]).map(([what, takes]) => row(`Reset ${what} on ${name}`, (() => { const o = { ...all }, left = withoutParts(all[key], takes); if (left) o[key] = left; else delete o[key]; return o; })())) : [];
  resetMenuEl = h("div", { class: "menu", id: "reset-menu", role: "menu", "aria-label": `Reset ${name}` }, row(`Reset all changes on ${name}`, {}), rows.length ? h("hr") : null, ...rows);
  document.body.append(resetMenuEl);
  // 4 px under its button, as wide as it at least, inside the window (L6).
  const b = button.getBoundingClientRect(), m = resetMenuEl.getBoundingClientRect();
  resetMenuEl.style.minWidth = `${Math.round(b.width)}px`;
  resetMenuEl.style.left = `${Math.max(4, Math.min(b.left, innerWidth - m.width - 4))}px`;
  resetMenuEl.style.top = `${b.bottom + 4 + m.height > innerHeight - 4 ? Math.max(4, b.top - 4 - m.height) : b.bottom + 4}px`;
  const items = [...resetMenuEl.querySelectorAll("button")];
  resetMenuEl.addEventListener("keydown", (k) => {
    if (k.key === "Escape" || k.key === "Tab") { k.preventDefault(); k.stopPropagation(); return closeResetMenu(button); }
    if (k.key !== "ArrowDown" && k.key !== "ArrowUp") return;
    k.preventDefault();
    items[(items.indexOf(document.activeElement) + (k.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  });
  const away = (e) => { if (resetMenuEl && !resetMenuEl.contains(e.target) && e.target !== button) { closeResetMenu(); removeEventListener("pointerdown", away, true); } };
  addEventListener("pointerdown", away, true);
  items[0]?.focus();
}
// Reset all changes from the right-click (canvas-next-specs.md §1, ux 2026-12-19): the canvas's and Layers' menu (frameMenu) has
// the row after Detach, the same label as Design's (F11), and no key, as Figma. It does what Design's Reset all changes does, on
// every selected instance at once.
const NOTHING_CHANGED_MANY = "Nothing is changed on these instances.";
/** What the row acts on: every selected layer, when each is an instance of a component of this file; with several, none inside
 *  another (Figma shows instance actions only for instances). Null: no row. */
function resetTargets(list) {
  const out = [];
  for (const m of list) {
    const name = m?.el?.getAttribute?.(INSTANCE), master = name && componentNamed(name);
    if (!master) return null;
    const outer = partOfInstance(m.el), held = hasOwnContent(m.el, bodyOfComponent(name, m.el)); // held: its own layers inside, which Reset would write the component over (D4)
    if (outer && list.length > 1) return null;
    if (held) { out.push({ screen: m.item.frame.screen, wrap: m.el, name, master, outer, held, changed: false }); continue; }
    out.push({ screen: m.item.frame.screen, wrap: m.el, name, master, outer, changed: Object.keys(overridesOf(m.el, resetBaseOf(m.item.frame.screen, m.el, master))).length > 0 });
  }
  return out.length ? out : null;
}
/** Why the row is off (F7), or "": an instance inside another is that one's structure (C17, as Detach's row); nothing changed. */
function resetAllOff(targets) {
  if (targets.length === 1 && targets[0].outer) return PART_OF(targets[0].outer.getAttribute(INSTANCE));
  if (targets.length === 1 && targets[0].held) return OPEN_WORDS.resetOff(targets[0].name); // off, with why (F7; ux, 2026-12-21)
  return targets.some((t) => t.changed) ? "" : targets.length > 1 ? NOTHING_CHANGED_MANY : NOTHING_CHANGED;
}
/** Each changed instance written again from its component, its place kept (C24); those with nothing changed are skipped. One undo
 *  step across screens, the selection kept (the multi-edit group, together; C7). No toast: the screen changing is the feedback. */
function resetAll(targets) {
  const todo = targets.filter((t) => t.changed && !t.outer), start = state.done;
  const run = (t) => edit(t.screen, t.wrap, `Reset all changes on ${t.name}`, () => { resetFill(t.screen, t.wrap, t.master, resetBaseOf(t.screen, t.wrap, t.master), {}); });
  if (targets.length === 1) return void (todo[0] && run(todo[0]));
  together(() => { for (const t of todo) run(t); }, false);
  if (todo.length > 1) for (const s of state.history.slice(start, state.done)) if (!s.followed) s.label = `Reset all changes on ${todo.length} instances`;
}
// ── Variants made by hand (canvas-free-variants-spec.md §4.5; owner, 2026-12-19, Q-V2, Q-A) ── A component's set lives on its frames
// in design.bake (variant-set.js reads it, D6); an instance names the value it shows with data-bk-variant, none for the default, and
// is written from that value's frame. Its overrides are kept against that frame (a variant frame keeps its main's layer ids, so
// the keys are the same), as the Claude canvas reads them (design-canvas.mjs, 50885f0).
const fileFrames = () => (state.pages || []).flatMap((p) => p.sections.flatMap((x) => x.frames)).filter((f) => f.kind === "frame");
/** The set of the component of this file named `name`, as Design's chooser reads it (§3.2), or null. */
const bakerVariants = (name) => (name ? setOf(fileFrames(), name) : null);
/** The value an instance shows (its data-bk-variant, the default when it has none or names a value gone), or null: no set. */
function variantOf(wrap) {
  const set = bakerVariants(wrap.getAttribute(INSTANCE));
  return set ? shownOption(set, wrap.getAttribute(VARIANT_ATTR)).option.value : null;
}
/** The screen an instance is written from: the frame of the value it shows, else its component's own. */
function sourceOf(wrap) {
  const name = wrap.getAttribute(INSTANCE), set = bakerVariants(name), file = set && shownOption(set, wrap.getAttribute(VARIANT_ATTR)).option.frame;
  return (file && state.screens.find((s) => s.file === file)) || componentNamed(name);
}
const screenOfEl = (el) => state.screens.find((s) => s.doc === el.ownerDocument) || null;
/** What a Baker-made instance showing a variant is read against (Reset, its overrides): that frame as its instances were written
 *  from. Null for the default, or no set: the component itself is. */
function variantBodyOf(wrap) {
  const set = bakerVariants(wrap.getAttribute(INSTANCE));
  if (!set) return null;
  const { option } = shownOption(set, wrap.getAttribute(VARIANT_ATTR)), source = option.frame !== set.main && state.screens.find((s) => s.file === option.frame);
  return source ? fromBodyIn(screenOfEl(wrap), source) : null;
}
/** A value chosen in the instance's Variant row (§3.4, §4.5): the instance written from that value's frame, as one undo step with
 *  the selection on it (C7). Its own changes are kept by Figma's rule (keptAcross: where that part started equal in the two
 *  variants); those left out are counted and said once (REPLACED). The value it shows writes nothing (V11). The default takes
 *  data-bk-variant away. */
function chooseVariant(screen, wrap, value) {
  const name = wrap.getAttribute(INSTANCE), set = bakerVariants(name), prop = set?.props[0], to = prop?.options.find((o) => o.value === value);
  if (!to || variantOf(wrap) === value) return;
  const target = state.screens.find((s) => s.file === to.frame), from = variantBodyOf(wrap) || fromBodyIn(screen, componentNamed(name));
  if (!target || !from) return;
  const toBody = fromBodyIn(screen, target), own = overridesOf(wrap, from), kept = keptAcross(own, from, toBody);
  // Written on a copy, its tie set first so it keeps its place in the tie (instances.js carry); then put in place as one step.
  const copy = wrap.cloneNode(true);
  if (to === prop.options[0]) copy.removeAttribute(VARIANT_ATTR); else copy.setAttribute(VARIANT_ATTR, value);
  const next = fillInstance(copy, toBody, kept).el;
  if (!replace(screen, wrap, next, `${name} ${prop.name}`, next)) return;
  const n = droppedBy(own, kept);
  if (n) sayReplaced(n, value);
}
/** What instances are written out from at a save (§4.5): each component's main, for its instances that show the default (or a
 *  value gone), and each variant frame, for those that show its value. */
function writeSources() {
  const out = [];
  for (const f of componentFrames()) {
    const set = bakerVariants(f.component);
    for (const o of set ? set.props[0].options : [{ frame: f.file }]) {
      const master = state.screens.find((s) => s.file === o.frame);
      if (master) out.push({ master, name: f.component, shows: set ? (w) => shownOption(set, w.getAttribute(VARIANT_ATTR)).option === o : () => true });
    }
  }
  return out;
}
/** The component a frame's instances are of, and which of them it writes (§4.5): a main's, all of them, or with a set those that
 *  show its default (or a value gone); a variant frame's, those that show its value. Null: no component's frame. */
function frameShows(file) {
  const at = placeIn(fileFrames(), file);
  if (!at) return null;
  const own = at.set?.props[0].options.find((o) => o.frame === file);
  return { key: at.component, shows: own ? (w) => shownOption(at.set, w.getAttribute(VARIANT_ATTR)).option === own : () => true };
}
// ── Add variant and the set's fields (§4.2–§4.4), by hand, no model call (M1). The set is design.bake's (D6): nothing here writes
// a screen but the new variant frame's own markup, saved as ⌥⌘K's main is.
/** What a frame is in a variant set (variant-set.js placeIn), or null: not a component's frame, nor one of its variant frames. */
const variantPlace = (f) => (f ? placeIn(fileFrames(), f.file) : null);
/** Whether Add variant is offered for a frame selected whole: a component's frame or a variant frame of it, drawn (not held), only
 *  where the file is edited (not Comment mode, focus or a look). Elsewhere it isn't drawn (§4.2). */
const addsVariant = (item) => !!item && !item.held && !looking() && !focus && state.view === "editor" && state.ui !== "comments" && !!variantPlace(frameOf(item.frame.screen.file));
/** The frame selected whole on the canvas, by its file (the view stays). */
function selectFrameFile(file) { const it = canvas.items.find((i) => i.frame.screen.file === file); if (it) select(it); }
/** Add variant: a copy of the selected frame (the main or a variant), right after it in its section, named “{Component} · Variant N”,
 *  and the set (made with the first one: the main is “Default”). Its ids are dropped, as ⌘D drops them; its layer ids are kept, so an
 *  instance's overrides read the same in every variant. One undo step (variantAddSet); the new frame is selected, the view stays. */
async function addVariant(item) {
  if (!addsVariant(item)) return;
  if (pageBusy) return void notify(PAGE_BUSY);
  const f = frameOf(item.frame.screen.file), at = variantPlace(f), source = item.frame.screen, flow = state.flow;
  const value = nextValue(at.set), name = frameName(at.component, value), page = state.pages.find((p) => p.sections.some((x) => x.frames.includes(f))), section = page?.sections.find((x) => x.frames.includes(f));
  if (!section) return;
  pageBusy = true;
  try {
    if (unsaved().length) await save({ auto: true }); // the file is read again below: what is unsaved is saved first, as ⌥⌘K does
    if (refusedIn(state.screens).length) return void notify(`“${screenLabel(refusedIn(state.screens)[0])}” isn’t saved, so nothing was changed. ${WHY_ONE}`);
    const said = async (res) => notify(res ? `${name} wasn’t made: ${await refusal(res)}` : CREATE_WORDS.gone);
    let res = await post("/api/frame/create", { flow, page: page.id, section: section.id, name, width: f.width, height: f.height, after: f.file }).catch(() => null);
    if (!res?.ok) return void (await said(res));
    const made = await res.json(), setMade = !at.set;
    const back = async () => { await post("/api/frame/delete", { flow, file: made.file }).catch(() => null); if (setMade) await post("/api/frame/update", { flow, file: at.main, variants: null }).catch(() => null); };
    if (setMade && !(res = await post("/api/frame/update", { flow, file: at.main, variants: { property: PROPERTY, value: DEFAULT_VARIANT } }).catch(() => null))?.ok) { const r = res; await back(); return void (await said(r)); }
    if (!(res = await post("/api/frame/update", { flow, file: made.file, variant: { of: at.main, value } }).catch(() => null))?.ok) { const r = res; await back(); return void (await said(r)); }
    // Its markup, put into its screen by the read below before its frame is first drawn (fillMain): the source's head (what it
    // doesn't hold already) and body, ids dropped.
    const filled = new WeakSet(), from = source.doc;
    makingMain = { flow, file: made.file, done: filled, fill: (s) => {
      const has = new Set([...s.doc.head.children].map((n) => n.outerHTML));
      for (const n of from.head.children) if (n.localName !== "title" && !has.has(n.outerHTML)) s.doc.head.append(s.doc.importNode(n, true));
      for (const a of [...s.doc.body.attributes]) s.doc.body.removeAttribute(a.name);
      for (const a of from.body.attributes) s.doc.body.setAttribute(a.name, a.value);
      s.doc.body.replaceChildren(...[...from.body.childNodes].map((n) => s.doc.importNode(n, true)));
      for (const n of [s.doc.body, ...s.doc.body.querySelectorAll("[id]")]) n.removeAttribute("id");
      s.layers = null; s.touched = true;
    } };
    let copy;
    try {
      await openFlow(flow, true, true); // the new frame, as the server has it; the view stays (L5)
      copy = state.screens.find((s) => s.file === made.file);
      if (!copy || !filled.has(copy)) return void notify(CREATE_WORDS.gone);
      await save({ auto: true });
      copy = state.screens.find((s) => s.file === made.file) || copy;
    } finally { makingMain = null; }
    if (serialize(copy) !== copy.saved) return void notify(CREATE_WORDS.gone);
    copy.writtenFrom = null; // written: its first save makes no write-out
    const now = state.pages.find((p) => p.id === page.id) || page, frame = frameOf(made.file), sec = now.sections.find((x) => x.id === section.id);
    state.history.length = state.done;
    state.history.push({ pageStep: true, variantAdd: true, label: `Add variant ${name}`, frame, page: page.id, section: section.id, index: sec ? Math.max(0, sec.frames.indexOf(frame)) : 0, screen: copy, from: f.file, main: at.main, setMade });
    state.done++;
    renderEdits();
    selectFrameFile(made.file);
  } finally { pageBusy = false; }
}
/** Add variant undone (forward false: the frame goes to the file's history, then the set if it came with it; the frame it came from
 *  is selected again, C7) or done again (the set first, so the frame comes back into it). */
async function variantAddSet(step, forward) {
  const set = (variants) => updateFrame(step.main, { variants });
  if (!forward) {
    if (!(await frameGone(step))) return false;
    if (step.setMade && !(await set(null))) return false;
    selectFrameFile(step.from);
  } else {
    if (step.setMade && !(await set({ property: PROPERTY, value: DEFAULT_VARIANT }))) return false;
    if (!(await frameBack(step))) return false;
    selectFrameFile(step.frame.file);
  }
  return true;
}
/** Changes to the set, by its fields (§4.4): each a design.bake write (no screen is written or marked unsaved, D6), one undo step
 *  together. A value renamed takes the instances that show it along (their data-bk-variant), as a component renamed does. */
async function variantEdit(updates, label, rename = null) {
  if (pageBusy) return renderRight();
  const step = { pageStep: true, variantStep: true, updates, label, rename, instances: null };
  pageBusy = true;
  try {
    if (!(await written(variantSet(step, true)))) return;
    state.history.length = state.done; state.history.push(step); state.done++;
    renderEdits();
  } finally { pageBusy = false; }
}
async function variantSet(step, forward) {
  for (const u of forward ? step.updates : [...step.updates].reverse()) if (!(await updateFrame(u.file, forward ? u.after : u.before))) return false;
  if (!step.rename) return true;
  const { component, from, to } = step.rename;
  if (!step.instances) {
    step.instances = [];
    for (const s of state.screens) for (const w of instancesIn(s.doc, component)) {
      if (w.getAttribute(VARIANT_ATTR) !== from) continue;
      const before = snapshot(s, w);
      w.setAttribute(VARIANT_ATTR, to);
      step.instances.push({ screen: s, id: idOf(s, w), before, after: snapshot(s, w) });
    }
  } else for (const x of step.instances) putBack(x.screen, x.id, forward ? x.after : x.before);
  for (const s of new Set(step.instances.map((x) => x.screen))) { s.touched = true; refresh(s, null, false, true); }
  return true;
}
/** The Value field, and ⌘R on a variant frame: this frame's value; a variant frame's name follows (“{Component} · {value}”). Empty or
 *  taken is refused and said; unchanged writes nothing (V11, F6). */
function renameVariant(f, raw) {
  const at = variantPlace(f), own = at?.set?.props[0].options.find((o) => o.frame === f.file);
  if (!own) return renderRight();
  const why = valueWhy(at.set, raw, f.file);
  if (why) notify(why);
  if (why !== "") return renderRight();
  const value = String(raw).trim(), label = `Rename variant “${own.value}” to “${value}”`, rename = { component: at.component, from: own.value, to: value };
  if (f.file === at.main) return variantEdit([{ file: f.file, before: { variants: { ...f.variants } }, after: { variants: { property: f.variants.property, value } } }], label, rename);
  return variantEdit([{ file: f.file, before: { variant: { ...f.variant } }, after: { variant: { of: at.main, value } } },
    { file: f.file, before: { name: f.name }, after: { name: frameName(at.component, value) } }], label, rename);
}
/** The Property field: the set's one name, kept on its main. Empty is refused and said; unchanged writes nothing. */
function renameProperty(f, raw) {
  const at = variantPlace(f), main = at?.set && frameOf(at.main), value = String(raw ?? "").trim();
  if (!main) return renderRight();
  if (!value) { notify(SET_WORDS.property); return renderRight(); }
  if ([...value].length > 40) { notify(SET_WORDS.propertyLong); return renderRight(); } // characters, as the server counts them
  if (value === main.variants.property) return renderRight();
  return variantEdit([{ file: main.file, before: { variants: { ...main.variants } }, after: { variants: { property: value, value: main.variants.value } } }], `Rename property “${main.variants.property}” to “${value}”`);
}
/** What an instance is read against for Reset (canvas-free-variants-spec.md §3B; C24's sub-line, owner, 2026-12-19, Q-B): its
 *  component as the instance shows it, with the variants chosen on it, so a chosen variant is never a Reset row and Reset all
 *  changes keeps it, as Figma does; only its own chooser takes it back. A system's variants are its props file's (variantBase);
 *  a Baker-made component's, its variant frame (§4: variantBodyOf, when that component has a set). Else the component itself. */
function resetBaseOf(screen, wrap, master) {
  const from = fromBodyIn(screen, master);
  if (typeof bakerVariants === "function" && typeof variantBodyOf === "function" && bakerVariants(wrap.getAttribute(INSTANCE))) return variantBodyOf(wrap) || from;
  const found = state.engine?.nodeFor(wrap);
  return found && found.root === wrap ? variantBase(state.engine, from, variantValues(state.engine, wrap, found.node)) : from;
}
/** A reset: the instance written from its base with what is kept over it; read from a system variant's base, its overrides
 *  attribute is then read against the component itself, so it holds the variant too and stays what a save records (C23). A
 *  Baker-made instance keeps its overrides against its variant frame (whose layer ids are the main's), as fillInstance wrote them. */
function resetFill(screen, wrap, master, base, next) {
  fillInstance(wrap, base, next);
  const from = fromBodyIn(screen, master);
  if (base === from || (typeof bakerVariants === "function" && bakerVariants(wrap.getAttribute(INSTANCE)))) return;
  const o = overridesOf(wrap, from);
  if (Object.keys(o).length) wrap.setAttribute(OVERRIDES, JSON.stringify(o)); else wrap.removeAttribute(OVERRIDES);
}
/** A component's body as saved, by its name, or null: what detach reads a nested instance's own key from. Given the instance, the
 *  body of what it shows: its variant's frame when it shows one (§4.5), so its form and key are read against what it is. */
const bodyOfComponent = (name, el = null) => { const m = el ? sourceOf(el) : componentNamed(name); return m ? savedBody(m) : null; };
/** A component as its instances were last written from (component links spec, 2026-12-17, §5): as saved, unless an undo or a
 *  redo of a "Followed" step put them back to another version of it (writtenFrom, its serialized text, page memory only). What
 *  an instance's overrides are read against, by the save and by the Prototype tab, so the two never disagree. */
const fromBodies = new WeakMap();
function fromBody(master) {
  const text = master.writtenFrom;
  if (text == null || text === master.saved) return savedBody(master);
  const kept = fromBodies.get(master);
  if (kept?.text === text) return kept.body;
  const body = new DOMParser().parseFromString(text, "text/html").body;
  fromBodies.set(master, { text, body });
  return body;
}
/** What an instance in this screen shows its component as: fromBody, unless the screen was kept through a pull with the
 *  designer's unsaved edits and its instances still show the version before it (shownFrom, until its save follows). Reset, Reset
 *  all changes and the Prototype tab read it, so they list no change the designer didn't make, and a reset writes none (H5). */
const shownBodies = new Map(); // a version's text → its body
function fromBodyIn(screen, master) {
  const text = screen?.shownFrom?.get(master.file);
  if (text == null) return fromBody(master);
  if (!shownBodies.has(text)) { shownBodies.clear(); shownBodies.set(text, new DOMParser().parseFromString(text, "text/html").body); }
  return shownBodies.get(text);
}
/** An instance written out again may be a new element (fillInstance: its tag changed with its form): it takes the old one's
 *  session id, as "Followed its default" does, so the undo step and the selection still find it. Returns the element. */
function sameId(screen, from, to) { if (to !== from) { const id = screen.ids.get(from); if (id) screen.ids.set(to, id); } return to; }
/** Instances a model (or a pull from the canvas) left empty (<div data-bk-instance="Name"></div>) are filled from their
 *  component as saved, in the layer form (C19: the component's one top element is the instance; a component with several top
 *  elements is wrapped, Q-a). What the placeholder carried of its own (a model's class, style or attribute) becomes its top
 *  element's override, its place declarations its place (Q-e, instances.js fillInstance). Returns how many. */
function fillPlaceholders(screen, notes = null) {
  let n = 0;
  for (const wrap of instancesIn(screen.doc)) {
    const master = sourceOf(wrap); // the frame of the variant it names (§4.5), else its component
    if (!master || master === screen || !isPlaceholder(wrap) || hasOwnContent(wrap, savedBody(master))) continue; // placed and filled already (a layer-form text has no element in it, and has its key); or words a model wrote in it, left as written (D4)
    const { el, lost } = fillInstance(wrap, savedBody(master), overridesOf(wrap, null), { form: "layer" });
    sameId(screen, wrap, el); n++;
    if (lost.length) notes?.push({ screen, name: wrap.getAttribute(INSTANCE), n: lost.length, el, keys: lost }); // nothing guessed onto another part: said (F6)
  }
  return n;
}
/** When a file opens, each instance is written out again from its component as saved, with its overrides: a component
 *  changed elsewhere (a pull from the Claude canvas) reaches its instances. Returns how many changed. */
function followComponents(screen, notes = null) {
  let n = 0;
  for (const wrap of instancesIn(screen.doc)) {
    const master = sourceOf(wrap); // the frame of the variant it shows (§4.5), else its component
    if (!master || master === screen || isPlaceholder(wrap) || hasOwnContent(wrap, savedBody(master)) || wrap.parentElement?.closest(`[${INSTANCE}]`)) continue; // its own layers inside: never written over (D4)
    const was = wrap.outerHTML, edges = edgeless(wrap), kids = [...wrap.childNodes];
    const filled = fillInstance(wrap, savedBody(master), overridesOf(wrap, null)), put = sameId(screen, wrap, filled.el); // in the form it is in: opening converts nothing (C8, Q-c)
    if (filled.lost.length) notes?.push({ screen, name: wrap.getAttribute(INSTANCE), n: filled.lost.length, el: filled.el, keys: filled.lost }); // kept in its overrides, applied to no part: said (F6), whether or not anything else follows
    // Nothing follows: its own nodes go back, so the screen's layers, the session ids and a selection inside it stay on live nodes
    // (C7, C17), as a write-out does (suite43: a screen kept through a re-read had its layers on the fill's nodes, and a select of
    // an inner part climbed to the instance). So is a fill that differs only in the white space at its edges (suite38).
    if (put.outerHTML === was || (put === wrap && edgeless(put) === edges)) { if (put === wrap) wrap.replaceChildren(...kids); continue; }
    n++;
  }
  return n;
}
/** An instance's markup without the white space at the edges inside it. A component's body read from a file ends in a line
 *  break (what follows </html> is the body's), which a wrapped instance written out from it holds and one written by hand or by
 *  a model may not: the two are the same instance, so opening or a save writes nothing for it (C8; suite38 check-instance-form). */
function edgeless(el) {
  const c = el.cloneNode(true);
  const blank = (n) => n?.nodeType === 3 && !n.data.trim();
  while (blank(c.childNodes[0])) c.childNodes[0].remove();
  while (blank(c.childNodes[c.childNodes.length - 1])) c.childNodes[c.childNodes.length - 1].remove();
  return c.outerHTML;
}
/** A component that changed since it was saved is written out again into every instance of it in the file, each with
 *  its overrides (what it differs in from the component as it was). Said: how many instances changed, and overrides whose layer
 *  the component lost.
 *  The write-outs join the undo step of the component's edit they follow when that edit is the newest step, so one ⌘Z takes the
 *  change off the component and puts every instance back (owner, 2026-12-17, Q3 of the component links spec, V8); otherwise
 *  (another edit came between) they are a step of their own, as before. Each records what its instances were written from and
 *  to (from), so an undo or a redo leaves the next save reading their overrides against the version they show (fromBody). */
function writeOutComponents() {
  const lost = [], said = [], own = Date.now() + Math.random(), written = new Set(), keptOlder = new Set();
  // The newest step's group, and the screens it changed by hand or by a model (not a follow): taken before any write-out is added.
  const top = state.done ? state.history[state.done - 1] : null, newest = new Set();
  if (top && top.group != null && !top.pageStep && !top.gap) for (let i = state.done - 1; i >= 0 && state.history[i].group === top.group; i--) if (!state.history[i].followed) newest.add(state.history[i].screen);
  // A screen kept through a pull with the designer's unsaved edits (shownFrom, the re-read): its instances follow the component
  // now, their overrides read against the version they show, so none of the old component's words becomes an override, and the
  // designer's own stay (C7, “A”; H5). A “Followed” step of the save's: its undo shows the old version again until the next save.
  for (const other of state.screens) for (const [file, text] of other.shownFrom || []) {
    other.shownFrom.delete(file);
    const master = state.screens.find((s) => s.file === file), shows = master && frameShows(file), key = shows?.key; // a main, or a variant frame (§4.5)
    if (!key || master === other) continue;
    // The version not found (null, a stale re-read): the designer's version is kept (C7, “A”). Its instances are saved as they
    // are, no follow and nothing lost; the overrides pass below records what differs from the new component, so the file opens as
    // saved, and Reset all changes brings the new one in. Said once (F6; ux's words, canvas-next-specs.md §5).
    if (text == null) {
      const n = instancesIn(other.doc, key).filter((w) => shows.shows(w) && !w.parentElement?.closest(`[${INSTANCE}]`)).length;
      if (n) said.push(`Saved “${labelOf(other, null, false).name}” as you left it, with the earlier ${key}; use Reset all changes on ${n > 1 ? "each" : "it"} to bring in the new one.`);
      continue;
    }
    const then = new DOMParser().parseFromString(text, "text/html").body, shown = { screen: other, file, text };
    let changed = false;
    for (const wrap of instancesIn(other.doc, key).filter(shows.shows)) {
      if (wrap.parentElement?.closest(`[${INSTANCE}]`) || hasOwnContent(wrap, fromBody(master))) continue; // its own layers inside: never written over (D4)
      const was = wrap.outerHTML, edges = edgeless(wrap), id = idOf(other, wrap) || (snapshot(other, wrap), idOf(other, wrap)), snap = snapshot(other, wrap), kids = [...wrap.childNodes];
      const { el: put, lost: gone } = fillInstance(wrap, fromBody(master), overridesOf(wrap, then));
      if (put.outerHTML === was || (put === wrap && edgeless(put) === edges)) { if (put === wrap) wrap.replaceChildren(...kids); continue; }
      sameId(other, wrap, put);
      const told = freshLost(state.flow, other, put, gone); // once per open, by instance and key (F6)
      if (told.length) lost.push(`${nameOf(other.file).label}: ${told.length} ${told.length === 1 ? "change" : "changes"} to ${key} could not be kept: that layer is no longer in the component.`);
      state.history.length = state.done;
      state.history.push({ screen: other, id, before: snap, after: snapshot(other, put), label: `Followed ${key}`, group: own, followed: true, shown });
      state.done++; changed = true;
    }
    if (changed) { other.layers = null; stampLayers(other, true); other.layers = null; other.touched = true; refresh(other, null, false, true); }
  }
  for (const { master, name, shows } of writeSources()) { // a component's main and each of its variant frames (§4.5)
    const f = { component: name };
    const now = serialize(master), then = master.writtenFrom ?? master.saved ?? "";
    if (!(master.touched && now !== master.saved) && then === now) continue;
    const before = new DOMParser().parseFromString(then, "text/html").body, group = newest.has(master) ? top.group : own, from = { master, before: then, after: now };
    let n = 0;
    for (const other of state.screens) {
      if (other === master) continue;
      let changed = false;
      for (const wrap of instancesIn(other.doc, f.component).filter(shows)) {
        if (hasOwnContent(wrap, master.doc.body)) continue; // its own layers inside: never written over (D4), as at the open
        const was = wrap.outerHTML, edges = edgeless(wrap), id = idOf(other, wrap) || (snapshot(other, wrap), idOf(other, wrap)), snap = snapshot(other, wrap), kids = [...wrap.childNodes];
        // An instance in the older, wrapped form becomes the layer form at this write-out when it can (Q-c, C19): its component has
        // one top element, it is not inside another instance, and its wrap has no style or class of its own. Its wrap's other
        // attributes become its top element's override (fillInstance). It is this instance's “Followed” step, undone with it, and
        // the save's “Also changed in …” counts it. A wrap with a style or class of its own keeps the older form (Q2), said once.
        // Only when something follows: a write-out that changes nothing on it (a save after an undo, its own override covering the
        // change) converts nothing, so it pushes no step and never cuts off a redo (suite38, H5).
        const form = turnsIntoLayer(wrap) ? "layer" : null, older = !form && keepsOlderForm(wrap), over = overridesOf(wrap, before);
        let { el: put, lost: gone } = fillInstance(wrap, master.doc.body, over);
        // Nothing follows (its own overrides cover the change): its own nodes go back, so the screen's layers, the session ids
        // and a selection inside it stay on live nodes (C7, C17). Unchanged markup means the same element was filled in place.
        // So is a fill that differs only in the white space at its edges inside (edgeless).
        if (put.outerHTML === was || (put === wrap && edgeless(put) === edges)) { if (put === wrap) wrap.replaceChildren(...kids); continue; }
        if (form) ({ el: put, lost: gone } = fillInstance(put, master.doc.body, over, { form }));
        if (older) keptOlder.add(`${other.file}|${wrap.getAttribute(LAYER) || idOf(other, wrap)}|${wrap.getAttribute(INSTANCE)}`);
        sameId(other, wrap, put);
        const told = freshLost(state.flow, other, put, gone); // once per open, by instance and key (F6): a key the open or an earlier save said isn't said again
        if (told.length) lost.push(`${nameOf(other.file).label}: ${told.length} ${told.length === 1 ? "change" : "changes"} to ${f.component} could not be kept: that layer is no longer in the component.`);
        state.history.length = state.done; // undone like any edit: the instance goes back, and follows again at the next save
        state.history.push({ screen: other, id, before: snap, after: snapshot(other, put), label: `Followed ${f.component}`, group, followed: true, from });
        state.done++; changed = true; n++;
      }
      if (changed) { other.layers = null; stampLayers(other, true); other.layers = null; other.touched = true; refresh(other, null, false, true); }
    }
    master.writtenFrom = null; written.add(master);
    // Said once per save, for a change made by hand; never for a model's (C6).
    const last = state.history.slice(0, state.done).findLast((x) => x.screen === master && !x.followed);
    if (n && !BY_MODEL.test(last?.label || "")) said.push(`Also changed in ${n} ${n === 1 ? "instance" : "instances"} of ${f.component}.`);
  }
  // An instance that shows a variant whose frame was deleted goes back to the default (§4.5): written from its component, its own
  // changes kept (their keys are the component's too), data-bk-variant taken away; a “Followed” step of the save's, said once per
  // component.
  for (const f of componentFrames()) {
    const master = state.screens.find((s) => s.file === f.file), set = bakerVariants(f.component);
    if (!master) continue;
    let n = 0;
    for (const other of state.screens) {
      if (other === master) continue;
      let changed = false;
      for (const wrap of instancesIn(other.doc, f.component)) {
        const value = wrap.getAttribute(VARIANT_ATTR);
        if (value == null || (set && !shownOption(set, value).gone) || wrap.parentElement?.closest(`[${INSTANCE}]`) || hasOwnContent(wrap, master.doc.body)) continue;
        const id = idOf(other, wrap) || (snapshot(other, wrap), idOf(other, wrap)), snap = snapshot(other, wrap), copy = wrap.cloneNode(true);
        copy.removeAttribute(VARIANT_ATTR);
        const put = fillInstance(copy, master.doc.body, overridesOf(wrap, null)).el;
        wrap.replaceWith(put); sameId(other, wrap, put);
        state.history.length = state.done;
        state.history.push({ screen: other, id, before: snap, after: snapshot(other, put), label: `Followed ${f.component}`, group: own, followed: true });
        state.done++; changed = true; n++;
      }
      if (changed) { other.layers = null; stampLayers(other, true); other.layers = null; other.touched = true; refresh(other, null, false, true); }
    }
    if (n) said.push(SET_WORDS.backToDefault(n, f.component, set ? set.props[0].options[0].value : DEFAULT_VARIANT));
  }
  // Every instance saved now says what it changes on its component (its overrides), against the component as its instances
  // were written from: what the Claude canvas draws an instance from, and what a file opened again writes it out from. One
  // showing a variant, against that variant's frame (§4.5).
  for (const { master, name, shows } of writeSources()) {
    const f = { component: name };
    if (!master || written.has(master)) continue; // written out above, overrides and all
    for (const other of state.screens) {
      if (other === master || !other.touched || serialize(other) === other.saved) continue;
      for (const wrap of instancesIn(other.doc, f.component).filter(shows)) {
        if (wrap.parentElement?.closest(`[${INSTANCE}]`) || hasOwnContent(wrap, fromBody(master))) continue; // its own data-bk-overrides kept as written
        const o = overridesOf(wrap, fromBody(master));
        if (Object.keys(o).length) wrap.setAttribute(OVERRIDES, JSON.stringify(o)); else wrap.removeAttribute(OVERRIDES);
      }
    }
  }
  // Said once per instance in a session (Q2): the ones that keep the older form because their wrap has a style or class of its own.
  const fresh = [...keptOlder].filter((k) => !olderSaid.has(k));
  for (const k of fresh) olderSaid.add(k);
  const byName = new Map();
  for (const k of fresh) { const name = k.split("|").slice(2).join("|"); byName.set(name, (byName.get(name) || 0) + 1); }
  for (const [name, n] of byName) said.push(KEPT_OLDER(n, name)); // one sentence per component, in the same toast
  if (said.length || lost.length) notify([...said, ...lost.slice(0, 3)].join(" "));
}
// Q2's words, said once per instance per session (olderSaid, by screen and layer id: page memory only): nothing of the wrap's own
// style is lost (D4).
const KEPT_OLDER = (n, name) => (n === 1 ? `One instance of ${name} stays in the older form, so what was set on it isn’t lost.` : `${n} instances of ${name} stay in the older form, so what was set on them isn’t lost.`); // ux, 2026-12-17
const olderSaid = new Set();
/** An older wrapped instance that would become the layer form but for a style or class on its wrap (Q2). */
const keepsOlderForm = (wrap) => (wrap.hasAttribute("style") || wrap.hasAttribute("class")) && !wrap.parentElement?.closest(`[${INSTANCE}]`) && (() => { const body = bodyOfComponent(wrap.getAttribute(INSTANCE), wrap); return !!body && !!oneTopOf(body) && formOf(wrap, body) === "wrap"; })();
async function sectionChange(url, body, done) { return written(sectionChangeNow(url, body, done)); } // in flight, a quit waits for it (written)
async function sectionChangeNow(url, body, done) { // read the file again after: what is unsaved is saved first
  if (unsaved().length) await save({ auto: true });
  const refused = refusedIn(state.screens);
  if (refused.length) return notify(`“${screenLabel(refused[0])}” isn’t saved, so nothing was changed. ${WHY_ONE}`, ["⌘Z", "Undo"]); // as pageChange (#39 §2)
  const res = await post(url, { flow: state.flow, page: state.page, ...body });
  if (!res.ok) return notify(`It could not be done: ${await refusal(res)}`);
  const out = await res.json();
  await openFlow(state.flow, true);
  if (done) notify(done(out));
  return out;
}
const SIZES = [["Phone", () => [DEVICE.width, DEVICE.height]], ["Card", () => [360, 240]], ["Banner", () => [360, 120]], ["Tablet", () => [768, 1024]], ["Desktop", () => [1440, 900]]];
/** A new frame on a section: its name and size asked in a small dialog. */
function addFrame(section) {
  const dialog = h("dialog", { id: "frame-dialog", "aria-label": "New frame" });
  const name = h("input", { type: "text", id: "frame-name", maxlength: "80", placeholder: "What it is, like “A · Số thưởng làm nổi bật”", "aria-label": "Frame name" });
  const w = h("input", { type: "number", id: "frame-w", min: "40", max: "4000", value: "360", "aria-label": "Width" }), hh = h("input", { type: "number", id: "frame-h", min: "40", max: "4000", value: "240", "aria-label": "Height" });
  const preset = h("select", { id: "frame-size", "aria-label": "Size", onchange: () => { const p = SIZES.find(([n]) => n === preset.value); if (p) [w.value, hh.value] = p[1](); } }, ...SIZES.map(([n]) => h("option", { value: n }, n)), h("option", { value: "custom" }, "Your own"));
  preset.value = "Card";
  for (const x of [w, hh]) x.addEventListener("input", () => { preset.value = SIZES.find(([, f]) => f().join() === `${w.value},${hh.value}`)?.[0] || "custom"; });
  const error = h("p", { class: "error", hidden: true });
  dialog.append(h("form", { method: "dialog", onsubmit: (e) => { e.preventDefault(); whileBusy($("frame-create"), async () => {
    const out = await written(post("/api/frame/create", { flow: state.flow, page: state.page, section: section.id, name: name.value.trim(), width: Number(w.value), height: Number(hh.value) }));
    if (!out.ok) { error.textContent = await refusal(out); error.hidden = false; return; }
    const made = await out.json(); dialog.close();
    if (unsaved().length) await save({ auto: true });
    await openFlow(state.flow, true);
    const item = canvas.items.find((it) => it.frame.screen.file === made.file);
    if (item) { select(item); canvas.focus(item); }
    // The chat only when a model is ready to be asked (C3 §2): otherwise nothing about the chat, a model or a reason (M1, M2).
    const ready = chosen(state.model).status === "ready" && modelState()?.network?.status !== "offline";
    notify(ready ? `“${made.name}” added. Select it and say in the chat what to build there.` : `“${made.name}” added.`);
  }, "Adding…"); } },
    h("h2", {}, section.title ? `New frame in “${section.title}”` : "New frame"),
    h("label", { class: "field" }, h("span", {}, "Name"), name),
    h("div", { class: "frame-size" }, h("label", { class: "field" }, h("span", {}, "Size"), preset), h("label", { class: "field" }, h("span", {}, "W"), w), h("label", { class: "field" }, h("span", {}, "H"), hh)),
    error,
    h("div", { class: "buttons" }, h("button", { type: "button", onclick: () => dialog.close() }, "Cancel"), h("button", { type: "submit", class: "primary", id: "frame-create" }, "Add frame"))));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog); dialog.showModal(); name.focus();
}
function sectionMenu(section, at, point = null) {
  document.querySelector(".page-menu")?.remove();
  const go = (label, run, danger) => h("button", { type: "button", role: "menuitem", class: danger ? "danger" : "", onclick: () => { menu.remove(); run(); } }, label);
  const page = state.pages.find((p) => p.id === state.page);
  const menu = h("div", { class: "menu page-menu", role: "menu" },
    go("Add frame", () => addFrame(section)),
    go("Rename", () => renameSection(section)),
    page.sections.length > 1 && go("Delete section", () => sectionChange("/api/section/delete", { section: section.id }, () => `The section is gone; what was in it is in the one before.`), true));
  document.body.append(menu);
  const r = viewRect(at), m = menu.getBoundingClientRect(), x = point ? point.x : r.left, y = point ? point.y : r.bottom + 4;
  menu.style.left = Math.max(4, Math.min(x, innerWidth - m.width - 4)) + "px"; menu.style.top = Math.max(4, Math.min(y, innerHeight - m.height - 4)) + "px";
  menu.querySelector("button")?.focus();
  const away = (e) => { if (!menu.contains(e.target)) { menu.remove(); removeEventListener("pointerdown", away, true); } };
  addEventListener("pointerdown", away, true);
  menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); menu.remove(); at.focus(); } });
}
function renameSection(section) {
  const row = document.querySelector(`#edit-pane .section-row[data-section="${section.id}"] .name`);
  if (!row) return;
  const field = h("input", { type: "text", class: "page-name", value: section.title, maxlength: "120", "aria-label": "Section title", placeholder: "No heading" });
  let done = false;
  const finish = async (keep) => {
    if (done) return; done = true;
    if (!keep || field.value.trim() === section.title) return renderLeft();
    const res = await whileBusy(field, () => written(post("/api/section/rename", { flow: state.flow, page: state.page, section: section.id, title: field.value.trim() })));
    if (!res.ok) { notify(`It could not be renamed: ${await refusal(res)}`); return renderLeft(); }
    section.title = (await res.json()).title; renderLeft(); build();
  };
  field.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); } });
  field.addEventListener("blur", () => finish(true));
  row.replaceWith(field); field.focus(); field.select();
}
const instancesOf = (name) => state.screens.reduce((n, s) => n + instancesIn(s.doc, name).length, 0);
/** A frame made a component (a name), renamed as one (its instances follow), or no longer one (its instances become plain markup). */
async function setComponent(f, name) {
  if (name === (f.component || "")) return renderRight();
  if (name && !COMPONENT_NAME.test(name)) { notify("A component's name starts with a capital letter, then letters and digits: ProgramBlock."); return renderRight(); }
  if (name && componentFrames().some((x) => x !== f && x.component === name)) { notify(`This file already has a component named ${name}.`); return renderRight(); }
  if (!name && (bakerVariants(f.component)?.props[0].options.length || 0) > 1) { notify(SET_WORDS.hasVariants); return renderRight(); } // as Delete frame (§4.5, F6): no request
  await frameEdit(f, { component: name }, name ? (f.component ? `Rename component ${f.component} to ${name}` : `Make “${f.name}” the component ${name}`) : `“${f.name}” no longer the component ${f.component}`);
}
/** A frame's name, size or component name, changed from its panel: a step of the file's history, as Delete frame is
 *  (owner, 2026-12-04: they saved with no way back, and clearing a component's name detached its instances for good). */
async function frameEdit(f, fields, label) {
  const before = Object.fromEntries(Object.keys(fields).map((k) => [k, k === "component" ? f.component || "" : f[k]]));
  if (pageBusy || Object.keys(fields).every((k) => before[k] === fields[k])) return renderRight();
  const step = { pageStep: true, frameEdit: true, file: f.file, before, after: fields, instances: null, label };
  pageBusy = true;
  try {
    if (!(await written(frameSet(step, true)))) return;
    state.history.length = state.done; state.history.push(step); state.done++;
    renderEdits();
  } finally { pageBusy = false; }
}
/** A frame edit done (forward) or undone. A component renamed or cleared takes its instances along: what that did to
 *  each is kept the first time, as an edit is, and put back or done again with it. */
async function frameSet(step, forward) {
  const was = step.before.component, now = step.after.component;
  // A component renamed: its variant frames' names follow (“{New} · {Value}”) in the same step (§4). A name the designer gave a
  // variant frame by hand (not “{Old} · {Value}”) is theirs and stays. Taken once, before the main is renamed.
  if (!step.names && "component" in step.after && was && now) step.names = (setOf(fileFrames(), was)?.props[0].options || [])
    .map((o) => ({ f: frameOf(o.frame), value: o.value })).filter(({ f, value }) => f && f.file !== step.file && f.name === frameName(was, value))
    .map(({ f, value }) => ({ file: f.file, before: f.name, after: frameName(now, value) }));
  if (!(await updateFrame(step.file, forward ? step.after : step.before))) return false;
  for (const n of step.names || []) if (!(await updateFrame(n.file, { name: forward ? n.after : n.before }))) return false;
  if (!("component" in step.after) || !was) return true;
  if (!step.instances) {
    step.instances = [];
    for (const s of state.screens) for (const w of instancesIn(s.doc, was)) {
      const before = snapshot(s, w);
      now ? w.setAttribute(INSTANCE, now) : detach(w, bodyOfComponent);
      step.instances.push({ screen: s, id: idOf(s, w), before, after: snapshot(s, w) });
    }
  } else for (const x of step.instances) putBack(x.screen, x.id, forward ? x.after : x.before);
  for (const s of new Set(step.instances.map((x) => x.screen))) { s.touched = true; refresh(s, null, false, true); }
  return true;
}
// ── Create component (⌥⌘K) and Replace with component…, by hand (canvas-create-component-spec.md; owner, 2026-12-17, "ok";
// PRINCIPLES C20, C21). No model call (M1); all of it works offline (M2). A layer becomes a component as Figma's ⌥⌘K makes one,
// except where the main goes: a Baker component is a whole frame, so the main is a new frame in a section titled “Components”
// on the layer's page, and the layer's place becomes its first instance, in the layer form (C19), with the layer's own id
// (departure 1, §9). One undo step: the frame, the section if it was made, and the place (componentSet).
const COMPONENTS_TITLE = "Components";
// What a layer takes from the elements around it in its screen, that the main frame's body is given (Q3): text only.
const INHERITS = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing", "color", "direction"];
const CREATE_WORDS = {
  none: "Select a layer to make it a component.",
  screen: "A screen can’t be a component. Select a layer in it, or a frame.",
  root: "The screen’s top layer can’t be a component. Select a layer inside it.",
  many: "Select one layer to make it a component.",
  drawn: "Drawn by the design system. It can’t be made a component.",
  self: (name) => `${name} can’t hold an instance of itself.`,
  already: (frame, name) => `“${frame}” is already the component ${name}.`,
  made: (name) => `${name} is a component now. Its main is in “${COMPONENTS_TITLE}”.`,
  gone: "Claudesign didn’t answer. Check that it’s still running.",
  // A layer that isn't drawn (display:none, its own or around it): its main would be an empty box (ux ruling 3, 2026-12-18). A
  // departure from Figma, where a hidden layer can be made a component: here the main's size is the layer's drawn box.
  hidden: "This layer isn’t shown on the screen, so it can’t be made a component.",
};
/** A component's name from a layer's name (§5): accents off, each word capitalised and joined, at most 40 characters, “Component”
 *  when nothing is left or it starts with a digit; then made unique in the file (TabBar2, TabBar3…). */
function componentNameFrom(name, taken = new Set(componentFrames().map((f) => f.component))) {
  const words = String(name || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").split(/[^A-Za-z0-9]+/).filter(Boolean);
  let base = words.map((w) => w[0].toUpperCase() + w.slice(1)).join("").slice(0, 40);
  if (!/^[A-Z]/.test(base)) base = "Component";
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) { const next = `${base.slice(0, 40 - String(n).length)}${n}`; if (!taken.has(next)) return next; }
}
/** The components a part of the file holds, through the instances in it and the instances in those components' mains. */
function componentsHeld(root, seen = new Set()) {
  for (const w of [root, ...root.querySelectorAll(`[${INSTANCE}]`)]) {
    const n = w.getAttribute?.(INSTANCE);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    const m = componentNamed(n);
    if (m) componentsHeld(m.doc.body, seen);
  }
  return seen;
}
/** Why ⌥⌘K can't act on the selection, or "" (§3.3): the key's toast and the menu row's tooltip. A frame is no refusal (§3.2). */
function createOff(sel = state.sel) {
  if (!sel) return CREATE_WORDS.none;
  if (state.multi?.length > 1) return CREATE_WORDS.many;
  const screen = sel.item.frame.screen, el = sel.el;
  if (sel.item.held) return HELD_FIRST;
  if (!el) return frameOf(screen.file) ? "" : CREATE_WORDS.screen;
  if (sel.item.frame.stuck) return reloading(sel.item.frame) ? RELOAD_LAYER : STUCK_LAYER;
  if (isDrawn(el)) return CREATE_WORDS.drawn;
  const part = el.parentElement?.closest(`[${INSTANCE}]`);
  if (part) return PART_OF(part.getAttribute(INSTANCE));
  if (el.parentElement === screen.doc.body) return CREATE_WORDS.root;
  const own = frameOf(screen.file)?.component;
  if (own && componentsHeld(el).has(own)) return CREATE_WORDS.self(own);
  return "";
}
/** ⌥⌘K and the menus' Create component: the selected layer made a component, or the selected frame. Nothing is written when it
 *  is refused, and the reason is said where the designer is looking (F6, F7). */
/** The main being made by createFromLayer, while the file is read again and saved: { flow, file, fill(screen), done }. */
let makingMain = null;
/** A read of the file (openFlowNow) puts the main's layer into its screen before anything is drawn: once per screen object. */
function fillMain(screens) {
  const m = makingMain, s = m && state.flow === m.flow && screens.find((x) => x.file === m.file); // its own file only
  if (!s || m.done.has(s)) return;
  m.fill(s); m.done.add(s);
}
/** The styles in force for a layer, for its main's head (ux ruling, 2026-12-19): every <style> in the screen outside the layer, in
 *  document order (the head's, then each one in the body wherever it sits: a <style> applies to the whole page, D2), and each
 *  stylesheet <link> in the head. One inside the layer travels in its body. Never the title, a script, or anything of Baker's own
 *  (D3). Selectors are not rewritten (C8): a rule through an ancestor (.app > nav) doesn't match in the main. */
function sheetsFor(doc, el) {
  const own = (n) => [...n.attributes].some((a) => a.name.startsWith("data-bk-"));
  const sheet = (n) => n.localName === "link" && (n.getAttribute("rel") || "").toLowerCase().split(/\s+/).includes("stylesheet");
  const head = [...(doc.head?.children || [])].filter((n) => (n.localName === "style" || sheet(n)) && !own(n));
  return [...head, ...[...doc.body.querySelectorAll("style")].filter((n) => !el.contains(n) && !own(n))];
}
async function createComponent() {
  if (looking() || focus || state.view !== "editor") return; // a mode for looking takes no editing key and says nothing of it (C9)
  if (state.ui === "comments") return void notify("Switch to Select (V) to make a component."); // canvas-next-specs.md §3, B4
  if (pageBusy) return void notify(PAGE_BUSY);
  const why = createOff();
  if (why) return void notify(why);
  const sel = state.sel, screen = sel.item.frame.screen;
  if (!sel.el) { // a whole frame becomes the component (§3.2): its Component field's own step
    const f = frameOf(screen.file);
    if (f.component) return void notify(CREATE_WORDS.already(f.name, f.component));
    return setComponent(f, componentNameFrom(f.name));
  }
  return written(createFromLayer(sel.item, screen, sel.el));
}
async function createFromLayer(item, screen, el) {
  const layer = findLayer(layersOf(screen), el), name = componentNameFrom(layer?.name), lid = el.getAttribute(LAYER);
  const label = `Create component ${name}`, flow = state.flow;
  pageBusy = true;
  try {
    // Read first, nothing written yet: its box (the frame's size) and what it inherits (the main's body, Q3).
    const [box, inherits, shown] = await Promise.all([rectOf(item.frame, el), inheritedOf(item.frame, el, INHERITS), shownOf(item.frame, el)]);
    if (shown === false) return void notify(CREATE_WORDS.hidden); // nothing saved, written or stepped yet (C8, V11); a box of no size is allowed (the 40 px floor)
    const size = (v) => Math.max(40, Math.min(4000, Math.round(v || 0)));
    const page = pageOfFile(screen.file) || shownPage(), before = new Set(page.sections.map((x) => x.id));
    if (unsaved().length) await save({ auto: true }); // the file is read again below: what is unsaved is saved first, as Add frame does
    if (refusedIn(state.screens).length) return void notify(`“${screenLabel(refusedIn(state.screens)[0])}” isn’t saved, so nothing was changed. ${WHY_ONE}`);
    let res = await post("/api/frame/create", { flow, page: page.id, title: COMPONENTS_TITLE, name, width: size(box?.width), height: size(box?.height) }).catch(() => null);
    if (!res) return void notify(CREATE_WORDS.gone);
    if (!res.ok) return void notify(`${name} wasn’t made: ${await refusal(res)}`);
    const made = await res.json();
    res = await post("/api/frame/update", { flow, file: made.file, component: name }).catch(() => null);
    if (!res?.ok) { await post("/api/frame/delete", { flow, file: made.file }).catch(() => null); return void notify(res ? `${name} wasn’t made: ${await refusal(res)}` : CREATE_WORDS.gone); }
    // The main: the layer's markup, its ids kept, as its body's only child; its body takes what the layer inherited (Q3); its head
    // the styles in force for it (sheetsFor). Put into the main's screen by the read below, before its frame is first drawn
    // (fillMain), so the frame is drawn once, from what it holds. suite43: a redraw after the save still left the main's frame
    // empty in Chromium. One stays filled until it is saved: a re-read meanwhile fills its own copy too.
    const source = el, sheets = sheetsFor(screen.doc, el), decls = INHERITS.map((p) => [p, inherits?.[p]]).filter(([, v]) => v);
    const filled = new WeakSet();
    makingMain = { flow, file: made.file, done: filled, fill: (s) => {
      s.doc.body.replaceChildren(s.doc.importNode(source, true));
      if (decls.length) s.doc.body.setAttribute("style", [...declarations(s.doc.body.getAttribute("style") || "").filter(([p]) => !INHERITS.includes(p)), ...decls].map(([p, v]) => `${p}: ${v}`).join("; "));
      // Copied once, here, verbatim; a link the main's head already has (the system's own, from its shell) isn't copied again.
      const has = new Set([...s.doc.head.children].map((n) => n.outerHTML));
      for (const n of sheets) if (!has.has(n.outerHTML)) s.doc.head.append(s.doc.importNode(n, true));
      s.layers = null; s.touched = true;
    } };
    const placeIn = () => { const x = state.screens.find((s) => s.file === screen.file); return x && lid ? x.doc.querySelector(`[${LAYER}="${CSS.escape(lid)}"]`) : null; };
    let master, place;
    try {
      await openFlow(flow, true, true); // the new frame and section, as the server has them; the view stays (L5)
      master = state.screens.find((s) => s.file === made.file);
      if (!master || !filled.has(master) || !placeIn()) return void notify(CREATE_WORDS.gone);
      await save({ auto: true });
      master = state.screens.find((s) => s.file === made.file) || master; // a re-read during the save filled its own copy
      place = placeIn();
    } finally { makingMain = null; }
    if (!place || serialize(master) !== master.saved) return void notify(CREATE_WORDS.gone);
    const at = state.screens.find((s) => s.file === screen.file);
    master.writtenFrom = null; // written: its first save makes no write-out (§6)
    // The place: the first instance, in the layer form, with no overrides, its own id (§3.1). Its states follow where identical.
    const wrap = place.cloneNode(true);
    wrap.setAttribute(INSTANCE, name);
    // Tied by its main's key as the layer form is, so it is filled as an instance already in that form: its own attributes are its
    // main's, not overrides (a model's placeholder's own become overrides; suite42: aria-label “Main” was one).
    const key = rootKeyOf(master.doc.body);
    if (key !== null) wrap.setAttribute(OF, key);
    const next = fillInstance(wrap, master.doc.body, {}, { form: "layer" }).el, from = state.done;
    // Its states' sentence joins the toast below, so one notice says both (§3.1 step 5, §11 check 13): written as a batch, drawn after.
    const b = (batch = { screens: new Set(), states: 0 });
    let done;
    try { done = replace(at, place, next, label, next); } finally { batch = null; }
    for (const s of b.screens) refresh(s, s === at ? next : null, s === at, s !== at);
    if (!done) return;
    // The place's change and the states that followed are one step with the frame: taken out of the history into a page step.
    // The page as the read above has it (openFlow puts the server's pages in place of the ones taken before it), so the frame's
    // and the section's places are where the server put them: a redo brings them back there (an index of -1 put them second last).
    const now = state.pages.find((p) => p.id === page.id) || page;
    const edits = state.history.splice(from), f = frameOf(made.file), sec = now.sections.find((x) => x.id === made.section);
    const step = { pageStep: true, componentStep: true, label, frame: f, page: page.id, section: made.section, index: sec ? Math.max(0, sec.frames.indexOf(f)) : 0, screen: master, edits,
      madeSection: before.has(made.section) ? null : { id: made.section, title: sec?.title ?? COMPONENTS_TITLE, index: sec ? now.sections.indexOf(sec) : now.sections.length } };
    state.history.push(step); state.done = from + 1;
    renderEdits();
    notify(b.states ? `${CREATE_WORDS.made(name)} ${alsoIn(b.states)}` : CREATE_WORDS.made(name), ["⌘Z", "Undo"]);
  } finally { pageBusy = false; }
}
/** Create component undone (forward false) or done again: the frame goes to the file's history and comes back with the same file,
 *  the section made with it goes and comes back with the same id, and the place is put back or written again. The selection
 *  ends on the place (C7). */
async function componentSet(step, forward) {
  const page = state.pages.find((p) => p.id === step.page);
  if (!forward) {
    if (!(await frameGone(step))) return false;
    if (step.madeSection && page) {
      const res = await post("/api/section/delete", { flow: state.flow, page: step.page, section: step.madeSection.id });
      if (res.ok) { page.sections = page.sections.filter((x) => x.id !== step.madeSection.id); build({ still: true }); renderLeft(); }
    }
    for (const e of [...step.edits].reverse()) refresh(e.screen, putBack(e.screen, e.id, e.before), false, e.followed || false);
  } else {
    if (step.madeSection && page && !page.sections.some((x) => x.id === step.madeSection.id)) {
      const res = await post("/api/section/create", { flow: state.flow, page: step.page, title: step.madeSection.title, id: step.madeSection.id });
      if (!res.ok) { notify(`${step.label.replace(/^Create component /, "")} wasn’t made again: ${await refusal(res)}`); return false; }
      page.sections.splice(Math.min(step.madeSection.index, page.sections.length), 0, { id: step.madeSection.id, title: step.madeSection.title, frames: [] });
    }
    if (!(await frameBack(step))) return false; // the canvas is built again there, with the section and the frame
    for (const e of step.edits) refresh(e.screen, putBack(e.screen, e.id, e.after), false, e.followed || false);
  }
  return true;
}
// ── Replace with component… (§4): each selected layer becomes an instance of a component of the file, what differs from the main
// kept as its overrides (texts, attributes, style by declaration, classes by name), matched by structure, never by class or name
// (D1). A departure from Figma, whose Swap takes only instances (§9, 2; Q2 yes): it is the one way by hand that keeps each
// screen's own current tab.
const REPLACE_WORDS = {
  whole: "Select a layer to replace it with a component.",
  none: "This file has no components yet. Make one with ⌥⌘K.",
  other: "This file has no other component yet. Make one with ⌥⌘K.",
  one: (layer, name) => `Replace “${layer}” with ${name}`,
  many: (n, name) => `Replace ${n} layers with ${name}`,
  done: (n, name) => (n === 1 ? `Replaced with ${name}.` : `Replaced ${n} layers with ${name}.`),
  lost: (n, name) => (n === 1 ? `1 part wasn’t kept: ${name} has nothing in its place.` : `${n} parts weren’t kept: ${name} has nothing in their place.`),
};
/** What Replace acts on: the selected layers, or the one selected. */
const replaceTargets = () => (state.multi?.length > 1 ? state.multi : state.sel ? [state.sel] : []);
/** The components a list of layers can be replaced with, sorted by name: not one that would hold itself (a layer in its own main,
 *  or in a main it holds), nor the one every selected layer is already an instance of. */
function pickable(list = replaceTargets()) {
  return componentFrames().filter((f) => {
    const master = state.screens.find((s) => s.file === f.file);
    if (!master || list.every((m) => m.el?.getAttribute(INSTANCE) === f.component)) return false;
    return !list.some((m) => { const own = frameOf(m.item.frame.screen.file)?.component; return own && (own === f.component || componentsHeld(master.doc.body).has(own)); });
  }).sort((a, b) => a.component.localeCompare(b.component));
}
/** Why Replace with component… is off for the selection, or "" (§4.3, §4.5): the row's tooltip, and said if it is chosen. */
function replaceOff(list = replaceTargets()) {
  if (!list.length) return CREATE_WORDS.none;
  for (const m of list) {
    if (m.item.held) return HELD_FIRST;
    if (!m.el) return REPLACE_WORDS.whole;
    if (m.item.frame.stuck) return reloading(m.item.frame) ? RELOAD_LAYER : STUCK_LAYER;
    if (isDrawn(m.el)) return CREATE_WORDS.drawn;
    const part = m.el.parentElement?.closest(`[${INSTANCE}]`);
    if (part) return PART_OF(part.getAttribute(INSTANCE));
    if (m.el.parentElement === m.item.frame.screen.doc.body) return CREATE_WORDS.root;
  }
  if (!componentFrames().length) return REPLACE_WORDS.none;
  if (!pickable(list).length) { const own = list.map((m) => frameOf(m.item.frame.screen.file)?.component).find(Boolean); return own ? CREATE_WORDS.self(own) : REPLACE_WORDS.other; }
  return "";
}
/** A layer as an instance of a component (its main's body as saved): the layer and the component walked side by side, child by
 *  child, scripts aside; two elements match when they have the same tag at the same place under matched parents. What a matched
 *  element differs in is kept as an override (overridesOf, the save's own rule); an element with no match is not kept, and
 *  counted. The instance keeps the layer's id and where it sits. Returns { el, lost }. */
function asInstanceOf(el, body, name) {
  const doc = el.ownerDocument, skip = (c) => /^(script|noscript)$/i.test(c.localName), kids = (e) => [...e.children].filter((c) => !skip(c));
  const ph = doc.createElement("div");
  ph.setAttribute(INSTANCE, name);
  const keyed = fillInstance(ph, body, {}, { form: "layer" }).el; // the component's keys, laid out as its instance has them
  if (!keyed.hasAttribute(OF) || keyed.localName !== el.localName) {
    // Another tag at the top, or a component of several top elements: nothing of the layer matches; where it sits is kept.
    const fresh = doc.createElement("div"), place = declarations(el.getAttribute("style") || "").filter(([p]) => isPlace(p));
    fresh.setAttribute(INSTANCE, name);
    if (el.hasAttribute(LAYER)) fresh.setAttribute(LAYER, el.getAttribute(LAYER));
    if (place.length) fresh.setAttribute("style", place.map(([p, v]) => `${p}: ${v}`).join("; "));
    return { el: fillInstance(fresh, body, {}, { form: "layer" }).el, lost: kids(el).length };
  }
  let lost = 0;
  const copy = el.cloneNode(true);
  copy.removeAttribute(OVERRIDES); // an instance swapped: its old overrides are of another component's keys
  const match = (a, b) => {
    a.setAttribute(OF, b.getAttribute(OF));
    if (a !== copy) { a.removeAttribute(LAYER); a.removeAttribute(INSTANCE); }
    const bk = kids(b);
    kids(a).forEach((c, i) => {
      const d = bk[i];
      if (!d || d.localName !== c.localName) { lost++; c.remove(); }
      else if (d.hasAttribute(INSTANCE)) c.replaceWith(d.cloneNode(true)); // an instance inside the component: as the component has it
      else match(c, d);
    });
  };
  match(copy, keyed);
  copy.setAttribute(INSTANCE, name);
  return { el: fillInstance(copy, body, overridesOf(copy, body), { form: "layer" }).el, lost };
}
/** Replace the selected layers with an instance of a component: one undo step for all of them, on one screen or several (V8),
 *  each default's states following; the selection stays on the same places, now instances (C7); the view doesn't move. */
function replaceWith(name, list = replaceTargets()) {
  const why = replaceOff(list);
  if (why) return void notify(why);
  const master = componentNamed(name);
  if (!master || !pickable(list).some((f) => f.component === name)) return;
  const body = savedBody(master), group = Date.now() + Math.random(), from = state.done, keep = list.map((m) => ({ item: m.item, id: idOf(m.item.frame.screen, m.el) }));
  const b = (batch = { screens: new Set(), states: 0 });
  let lost = 0, done = 0;
  try {
    for (const { item, el } of list) {
      const screen = item.frame.screen, layer = findLayer(layersOf(screen), el)?.name || el.localName, made = asInstanceOf(el, body, name);
      if (replace(screen, el, made.el, REPLACE_WORDS.one(layer, name), made.el, group)) { done++; lost += made.lost; }
    }
  } finally { batch = null; }
  if (!done) return;
  if (done > 1) for (const st of state.history.slice(from, state.done)) if (!st.followed) st.label = REPLACE_WORDS.many(done, name);
  notify([REPLACE_WORDS.done(done, name), lost ? REPLACE_WORDS.lost(lost, name) : "", b.states ? alsoIn(b.states) : ""].filter(Boolean).join(" "), ["⌘Z", "Undo"]);
  Promise.all([...b.screens].map((s) => refresh(s, null, false, true))).then(() => {
    const els = keep.map(({ item, id }) => { const n = [...item.frame.screen.doc.querySelectorAll("*")].find((x) => item.frame.screen.ids.get(x) === id); return n && { item, el: n }; }).filter(Boolean);
    if (els.length > 1) setMany(els); else if (els.length) select(els[0].item, els[0].el);
  });
}
/** The picker (§4.3): a menu of the file's components at the point the menu was, a search field heading it past 8. ↑↓ move,
 *  Enter or a press chooses, Esc or a press outside closes it with nothing changed; the focus goes back where it was (F3). */
function componentPicker(x, y, back = null) {
  document.querySelector(".page-menu")?.remove();
  const list = replaceTargets(), all = pickable(list), pageOf = (f) => state.pages.find((p) => p.sections.some((sec) => sec.frames.includes(f))), here = state.pages.find((p) => p.id === state.page);
  const close = (choose = null) => { menu.remove(); removeEventListener("pointerdown", away, true); (back?.isConnected ? back : document.body).focus?.({ preventScroll: true }); if (choose) replaceWith(choose, list); };
  const rows = h("div", { class: "rows" });
  const fill = (q = "") => rows.replaceChildren(...all.filter((f) => f.component.toLowerCase().includes(q.trim().toLowerCase())).map((f) => {
    const p = pageOf(f);
    return h("button", { type: "button", role: "menuitem", onclick: () => close(f.component) }, h("span", {}, icon("component", { size: 14 }), h("span", { class: "name" }, f.component)), p && p !== here ? h("span", { class: "page" }, p.name) : null);
  }));
  const find = all.length > 8 ? h("input", { type: "search", class: "find", placeholder: "Find a component", "aria-label": "Find a component", spellcheck: "false", oninput: (e) => fill(e.target.value) }) : null;
  fill();
  const menu = h("div", { class: "menu page-menu component-pick", role: "menu", "aria-label": "Replace with component" }, find, rows);
  document.body.append(menu);
  const m = menu.getBoundingClientRect();
  menu.style.left = Math.max(4, Math.min(x, innerWidth - m.width - 4)) + "px"; menu.style.top = Math.max(4, Math.min(y, innerHeight - m.height - 4)) + "px";
  (find || rows.querySelector("button"))?.focus();
  const away = (e) => { if (!menu.contains(e.target)) close(); };
  addEventListener("pointerdown", away, true);
  menu.addEventListener("keydown", (e) => {
    const buttons = [...rows.querySelectorAll("button")], at = buttons.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const n = e.key === "ArrowDown" ? (at < 0 ? 0 : Math.min(at + 1, buttons.length - 1)) : at <= 0 ? -1 : at - 1; (n < 0 ? find || buttons[0] : buttons[n])?.focus(); }
    else if (e.key === "Enter" && e.target === find && buttons.length) { e.preventDefault(); buttons[0].click(); }
  });
}
/** A frame's name, size or component name, on the server. False, the field shown again as it was, when it is refused. */
async function updateFrame(file, fields) {
  const res = await post("/api/frame/update", { flow: state.flow, file, ...fields });
  if (!res.ok) { notify(`It could not be changed: ${await refusal(res)}`); renderRight(); return false; }
  const out = await res.json(), f = frameOf(file);
  Object.assign(f, { name: out.name, width: out.width, height: out.height, component: out.component || undefined, variants: out.variants || undefined, variant: out.variant || undefined }); // its variant set too (§4, D6)
  build(); renderRight();
  return true;
}
// ── The start of a page (proto-spec.md step 5, 2026-12-07) ──
// One start per page (owner, 2026-12-06): the frame Play starts from. It is kept on the page in design.bake, never in a screen,
// so setting it writes no screen and marks none unsaved (D6). A start that is no longer a frame of its page is read as none
// and left as it is until one is set again (the server reads it so too).
const shownPage = () => state.pages?.find((p) => p.id === state.page) || state.pages?.[0] || null;
const pageOfFile = (file) => state.pages?.find((p) => filesOf(p).has(file)) || null;
const startOf = (page) => (page?.start && filesOf(page).has(page.start) ? page.start : null);
const keepStart = (page, file) => { if (file) page.start = file; else delete page.start; };
let startWrites = Promise.resolve(); // one after another: an undo never overtakes the write it undoes
/** Writes a page's start ("" takes it off), and draws what shows it. Resolves null when written, else why not. */
function writeStart(pageId, file) {
  const flow = state.flow;
  const run = written(startWrites.then(async () => {
    let res = null;
    try { res = await post("/api/page/update", { flow, page: pageId, start: file }); } catch {}
    if (!res) return "Claudesign did not answer. Check that it is still running";
    if (!res.ok) return refusal(res);
    const out = await res.json(), page = state.flow === flow && state.pages?.find((p) => p.id === out.page);
    if (page) { keepStart(page, out.start); renderRight(); canvas.draw(); }
    return null;
  }));
  startWrites = run.catch(() => {});
  return run;
}
/** Set as start and Remove start: a step of the file's history, as a frame's edit is; the selection stays (C7). button: the
 *  one pressed, busy meanwhile (F5); the one that takes its place has the focus after. */
async function setStart(page, file, button = null) {
  const before = startOf(page) || "";
  if (pageBusy || !page || before === file) return; // what is already so writes nothing (V11)
  const step = { pageStep: true, startStep: true, page: page.id, before, after: file, label: file ? `Set “${frameTitle(file)}” as the start` : "Remove the start" };
  pageBusy = true;
  try {
    const why = await whileBusy(button, () => writeStart(page.id, file));
    if (why) return void notify(`The start could not be changed: ${stopped(why)}`);
    state.history.length = state.done; state.history.push(step); state.done++;
    renderEdits();
    if (button) $("start-toggle")?.focus({ preventScroll: true });
  } finally { pageBusy = false; }
}
async function startSet(step, forward) {
  const why = await writeStart(step.page, forward ? step.after : step.before);
  if (why) notify(`The start could not be changed: ${stopped(why)}`);
  return !why;
}
/** The first link on a page with no start makes the link's frame the start, in the link's own step (proto-spec.md step 5, L;
 *  Figma's first connection). had: the layer's link before; at: the history's length before the link was written; told: the
 *  toast before it. A relink, or a link while the page has a start, leaves the start alone. */
function firstLinkStart(screen, had, at, told) {
  const step = state.history.slice(at, state.done).find((x) => x.screen === screen && !x.followed && x.label?.startsWith("Link to")), page = pageOfFile(screen.file);
  if (had || !step || !page || startOf(page)) return;
  step.start = { page: page.id, file: screen.file };
  const toast = $("toast"), said = toast.hidden || toast.textContent === told ? "" : `${toast.textContent} `; // what the link said ("Also changed in…") stays
  notify(`${said}“${frameTitle(screen.file)}” is now the start of this page.`);
  startEffect(step, true);
}
/** A link's step that set the start: done and redone, it sets it again; undone, it takes it off. */
function startEffect(step, forward) {
  const s = step.start;
  if (!s) return;
  writeStart(s.page, forward ? s.file : "").then((why) => {
    if (!why) return;
    if (forward && step.start === s) delete step.start; // it was never set: an undo has nothing to take off
    notify(forward ? `The link is made, but “${frameTitle(s.file)}” could not be set as the start: ${why}.` : `The link is undone, but the start could not be removed: ${why}.`);
  });
}
/** Play (proto-spec.md step 5, H, I, K): focus on a frame, playing from it; the first copy on the canvas, in Both. */
function playFrom(file) {
  const item = file && canvas.items.find((it) => it.frame.screen.file === file);
  if (item) openFocus(item);
  return !!item;
}
/** A start that is still blank (a planned screen kept off the canvas) can't be played yet: said, not silent (F7; ux review). */
const BLANK_START = "The start screen is still blank, so there is nothing to play yet.";
const startOnCanvas = (file) => !!file && canvas.items.some((it) => it.frame.screen.file === file);
/** ⌥⌘↵: from the selected screen or frame (a layer's frame), else from the page's start, else it says why. */
function playKey() {
  if (focus) return; // no restart key: focus keeps one way out (C9)
  if (state.sel && !(state.multi?.length > 1)) return void openFocus(state.sel.item);
  const start = startOf(shownPage());
  if (!playFrom(start)) notify(start ? BLANK_START : "This page has no start screen. Select a screen, or set one as the start in the Prototype tab.");
}
/** The Prototype tab's Start section (proto-spec.md step 5, C and D): for the frame selected, or for the page with nothing. */
function startSection(file) {
  const page = file ? pageOfFile(file) || shownPage() : shownPage(), start = startOf(page), blank = !!start && !startOnCanvas(start);
  const play = (name) => h("button", { type: "button", class: "ico", id: "start-play", "aria-label": name ? `Play from ${name}` : "Play from the start", title: !name ? "No start screen on this page." : blank ? BLANK_START : "Play from the start (⌥⌘↵)", disabled: !name || blank, onclick: () => playFrom(start) }, icon("play", { size: 14 })); // 14, as every section header's .ico (ux review)
  const say = (text) => h("p", { class: "empty" }, text);
  const head = (tools) => h("header", {}, h("h2", {}, "Start"), h("span", { class: "spacer" }), tools);
  let body;
  if (file) {
    const is = start === file;
    body = [head(is ? play(frameTitle(file)) : null), say(is ? "This is where Play starts on this page." : "Play starts here when this is the start."),
      h("button", { type: "button", class: "quiet", id: "start-toggle", onclick: (e) => setStart(page, is ? "" : file, e.currentTarget) }, is ? "Remove start" : "Set as start")];
  } else if (start) {
    // A press selects the start and zooms to it; the focus goes to its Remove start, so it is not lost to the tabs (F2: a ring
    // after a key only).
    const name = frameTitle(start), go = () => { const item = canvas.items.find((it) => it.frame.screen.file === start); if (item) { select(item); canvas.focus(item); $("start-toggle")?.focus({ preventScroll: true }); } };
    body = [head(play(name)), h("button", { type: "button", class: "quiet", id: "start-name", title: blank ? `“${name}” is still blank, so it is not on the canvas yet.` : name, disabled: blank, onclick: go }, name)];
  } else body = [head(play(null)), say("No start screen on this page. Select a screen and choose Set as start.")];
  return h("section", { class: "fig", "data-part": "Start" }, ...body);
}
// ── The preview device of a page (proto-spec.md item 3, E to G, 2026-12-07) ──
// The size focus and Play lay each screen out at: the page's `previewDevice`, a device of the file's design system (D1), kept
// on the page in design.bake beside its start. The box's screen size stays the size the file is designed at: the canvas, the
// review, the pins, the export. The two write different keys and never change each other. Choosing a device is not an undo
// step and marks nothing unsaved, as the box's screen size is not (PLAN item 3). A device the system no longer has reads as
// Own size and is left as it is until the designer chooses again.
const previewOf = (page) => (page?.previewDevice && state.ds?.devices?.find((d) => d.id === page.previewDevice)) || null;
const sizeText = (d) => `${d.width} × ${d.height}`;
const DEVICE_TIP = "The size focus and Play lay each screen out at. The canvas keeps the file's screen size.";
/** Writes a page's preview device ("" for Own size). The field is busy meanwhile (F5); refused or unanswered, it goes back to
 *  what it was and says why (F6). The same choice writes nothing and sends nothing (V11). */
async function setPreviewDevice(page, id, field) {
  const flow = state.flow;
  if (!page || id === (previewOf(page)?.id || "")) return;
  const why = await whileBusy(field, async () => {
    let res = null;
    try { res = await written(post("/api/page/update", { flow, page: page.id, previewDevice: id })); } catch {}
    if (!res) return "Claudesign did not answer. Check that it is still running";
    if (!res.ok) return refusal(res);
    const out = await res.json(), kept = state.flow === flow && state.pages?.find((p) => p.id === out.page);
    if (kept) { if (out.previewDevice) kept.previewDevice = out.previewDevice; else delete kept.previewDevice; }
    return null;
  });
  if (why) notify(`The preview device could not be changed: ${stopped(why)}`);
  if (state.flow !== flow || tabNow() !== "prototype" || state.sel) return;
  renderRight(); // the field as kept: the device chosen, or the one before
  $("preview-device")?.focus({ preventScroll: true });
}
let deviceRuler = null, deviceFit = null; // deviceFit: the observer of the Device field drawn last, so a redraw leaves none behind
/** The closed field's words fitted to its width, when drawn and whenever the field's width changes: a long name ends in "…"
 *  and the size is kept (V2); the menu has the whole name (data-menu), and so has the tooltip while it is cut. Measured from
 *  the whole each time, so a wider field gives the name back, and with it the usual tooltip. */
function fitDevice(select) {
  const o = select.selectedOptions[0], field = select.closest(".fld");
  if (!select.isConnected || !field) return;
  if (!o?.dataset.menu) return void (field.title = field.title.includes(DEVICE_TIP) ? DEVICE_TIP : field.title);
  o.label = o.textContent;
  const cs = getComputedStyle(select), room = select.clientWidth - 1;
  (deviceRuler ||= document.createElement("canvas").getContext("2d")).font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const whole = o.textContent, tail = ` · ${o.dataset.hint}`;
  if (deviceRuler.measureText(whole).width <= room) return void (field.title = DEVICE_TIP);
  let name = o.dataset.menu;
  while (name.length > 1 && deviceRuler.measureText(`${name.trimEnd()}…${tail}`).width > room) name = name.slice(0, -1);
  o.label = `${name.trimEnd()}…${tail}`;
  field.title = `${whole}\n${DEVICE_TIP}`;
}
/** The Prototype tab's Device section, with nothing selected (proto-spec.md item 3, E): Own size, a hairline, then the system's
 *  devices in its order, each with its size as the quiet hint. Baker's own dropdown (select.js), as On tap's field. */
function deviceSection() {
  const page = shownPage(), now = previewOf(page), devices = state.ds?.devices || [];
  const pick = h("select", { id: "preview-device", "aria-label": "Preview device", disabled: !devices.length, onchange: (e) => setPreviewDevice(page, e.target.value, e.target) },
    h("option", { value: "", title: "Each screen at the file's screen size, each frame at its own", selected: !now }, "Own size"),
    devices.length ? h("hr") : null,
    ...devices.map((d) => h("option", { value: d.id, "data-menu": d.name, "data-hint": sizeText(d), selected: d === now }, `${d.name} · ${sizeText(d)}`)));
  const field = h("label", { class: "fld wide", "data-field": "Device", title: devices.length ? DEVICE_TIP : "This design system has no devices, so screens show at their own size." },
    h("span", { class: "lead" }, icon(now ? deviceIcon(now) : "screen", { size: 12 })), pick);
  // Fitted once drawn, and again whenever the field's width changes (the panel narrowed, the interface zoomed).
  deviceFit?.disconnect();
  deviceFit = new ResizeObserver(() => fitDevice(pick));
  deviceFit.observe(field);
  return h("section", { class: "fig", "data-part": "Device" }, h("header", {}, h("h2", {}, "Device"), h("span", { class: "spacer" })), field);
}
/** A frame's name as the layers panel shows it (nameOf), also while the frame is not in the file (deleted, coming back). */
const frameLabel = (f) => f.name || readable(f.file.replace(/\.html$/, ""));
/** Deleting a frame: a step of the file's history (⌘Z brings it back). The page's start goes with its frame and comes back
 *  with it, as the server answers (proto-spec.md step 5, M). */
async function frameGone(step) {
  const why = await saveBeforeGone();
  if (why) { notify(`“${frameLabel(step.frame)}” wasn’t deleted. ${why}`); return false; }
  const res = await written(post("/api/frame/delete", { flow: state.flow, file: step.frame.file }));
  if (!res.ok) { notify(`“${frameLabel(step.frame)}” wasn’t deleted. ${await refusal(res)}`); return false; }
  const out = await res.json(), page = state.pages.find((p) => p.id === out.page);
  step.removed = out.removed;
  if (page && "start" in out) keepStart(page, out.start);
  for (const p of state.pages) for (const x of p.sections) x.frames = x.frames.filter((f) => f.file !== step.frame.file);
  state.screens = state.screens.filter((s) => s !== step.screen);
  if (step.screen.held) { step.heldEntry = heldOf(step.frame.file) || step.heldEntry; state.held.delete(step.frame.file); } // a held frame deletes as any frame (#39 §5); it comes back held
  select(null); build(); renderLeft();
  return true;
}
async function frameBack(step) {
  const res = await written(post("/api/frame/restore", { flow: state.flow, removed: step.removed }));
  if (!res.ok) { notify(`“${frameLabel(step.frame)}” wasn’t brought back. ${await refusal(res)}`); return false; }
  const out = await res.json(), back = state.pages.find((p) => p.id === out.page);
  if (back && "start" in out) keepStart(back, out.start);
  const page = state.pages.find((p) => p.id === step.page) || state.pages[0], section = page.sections.find((x) => x.id === step.section) || page.sections[0];
  section.frames.splice(Math.min(step.index, section.frames.length), 0, step.frame);
  if (step.screen.held) state.held.set(step.frame.file, step.heldEntry); else state.screens.push(step.screen);
  if (state.page !== page.id) state.page = page.id;
  select(null); build(); renderLeft();
  return true;
}
async function deleteFrame(item) {
  if (pageBusy) return void notify(PAGE_BUSY);
  const file = item.frame.screen.file, f = frameOf(file);
  if (!f) return;
  if (f.component && (bakerVariants(f.component)?.props[0].options.length || 0) > 1) return void notify(SET_WORDS.hasVariants); // §4.5, F6: nothing deleted, no step
  pageBusy = true;
  try {
    const page = state.pages.find((p) => p.sections.some((x) => x.frames.includes(f))), section = page.sections.find((x) => x.frames.includes(f));
    const step = { pageStep: true, frameStep: true, frame: f, page: page.id, section: section.id, index: section.frames.indexOf(f), screen: item.frame.screen, label: `Delete frame “${f.name}”` };
    if (!(await written(frameGone(step)))) return; // the whole step, its screen save included (Canvas)
    state.history.length = state.done; state.history.push(step); state.done++;
    renderEdits(); notify(`“${f.name}” deleted. ⌘Z brings it back.`);
  } finally { pageBusy = false; }
}
/** Rename in place: the row's name becomes a field; Enter keeps it, Esc leaves it as it was. */
function renamePage(page) {
  const row = document.querySelector(`#edit-pane .page-row[data-page="${page.id}"] .name`);
  if (!row) return;
  const field = h("input", { type: "text", class: "page-name", value: page.name, maxlength: "80", "aria-label": "Page name" });
  let done = false;
  const finish = async (keep) => {
    if (done) return; done = true;
    const name = field.value.trim();
    if (!keep || !name || name === page.name) return renderLeft();
    const res = await whileBusy(field, () => written(post("/api/page/rename", { flow: state.flow, page: page.id, name })));
    if (!res.ok) { notify(`It could not be renamed: ${await refusal(res)}`); return renderLeft(); }
    page.name = (await res.json()).name; renderLeft();
  };
  field.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); finish(true); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); } });
  field.addEventListener("blur", () => finish(true));
  row.replaceWith(field); field.focus(); field.select();
}
/** A blank screen is hidden only while page memory says a build that will fill it is running in this file (4b.1 §7, S4-B4): a
 *  build whose rows have it not yet built. A quick start's blank shows from the file's open and while its request is asked,
 *  until the build claims it (done-when 5): it was hidden while the file opened, and nothing drew it again until the request
 *  ended (check-s4-hand-start D, 2026-12-16). Nothing stored counts (not the chat, nor a failed
 *  or stopped answer), so after a reload every screen on disk shows; a shared link shows them all (owner, 2026-12-15, "Yes to
 *  both", superseding "A blank screen is not shown" of 2026-12-01 there). A page's frame is shown empty: it was made to be filled. */
const hiddenBlank = (s) => {
  if (frameOf(s.file) || !isBlank(s)) return false;
  const b = builds.get(state.flow);
  return !!b && !b.done && b.rows.some((x) => x.file === s.file && x.status !== "built");
};
/** The states that have a place on the canvas and no screen yet: a blank being built, and what is planned. */
function ghostFiles() {
  const b = builds.get(state.flow);
  const filling = state.screens.filter(hiddenBlank).map((s) => s.file).filter((file) => { const row = b?.rows.find((x) => x.file === file); return row && row.status !== "built"; });
  return [...filling, ...state.pending].filter(onPage);
}
function ghostsOf(placeOf) {
  const b = builds.get(state.flow);
  return ghostFiles().map((file) => {
    const row = b?.rows.find((x) => x.file === file), at = placeOf(file);
    return { ...at, file, name: nameOf(file).label, head: nameOf(file).screen, state: row?.status === "building" ? "building" : row?.status === "failed" ? "failed" : row && !b.done && row.status === "waiting" ? "waiting" : "planned", note: row?.status === "failed" ? row.note : "" };
  });
}
function showGhosts() {
  const b = builds.get(state.flow);
  // A blank that has just begun to be built has no place on the canvas yet: draw the canvas again, and it gets one.
  if (b && !b.done && state.screens.some((s) => hiddenBlank(s) && b.rows.some((x) => x.file === s.file && x.status !== "built") && !canvas.ghosts.some((g) => g.file === s.file))) return build({ still: true }); // a build's progress: the view stays (C6)
  for (const g of canvas.ghosts) { const row = b?.rows.find((x) => x.file === g.file); if (row) Object.assign(g, { state: row.status === "building" ? "building" : row.status === "failed" ? "failed" : !b.done && row.status === "waiting" ? "waiting" : "planned", note: row.status === "failed" ? rowReason(row) : "" }); }
  canvas.draw();
}
// The state being built breathes: the canvas is drawn again while a build of the open file is going on.
setInterval(() => { const b = builds.get(state.flow); if (b && !b.done && state.view === "editor" && !document.hidden) canvas.draw(); }, 400);

/** A frame's label on the canvas: "Transfer details · Default" (· its theme, both shown); a frame of a page its name, a
 *  component's with "❖ " before it. head: the screen's part, which gives way first when the label is cut (canvas.js). Its
 *  frame is named alike for screen readers, with its theme as the system names it. */
function labelOf(screen, theme, both) {
  const f = frameOf(screen.file), n = nameOf(screen.file);
  const head = f ? (f.component ? "❖ " : "") + n.label : n.screen;
  return { name: (f ? head : n.label) + (both ? ` · ${theme}` : ""), head };
}
/** The labels drawn again after a screen's <title> changed (a rename, its undo): its states', its frames' readers' names, focus. */
function relabel() {
  const both = new Set(canvas.items.map((i) => i.frame.theme)).size > 1;
  for (const it of canvas.items) { Object.assign(it, labelOf(it.frame.screen, it.frame.theme, both)); if (it.frame.iframe) it.frame.iframe.title = readerName(it.frame.screen, it.frame.theme); }
  for (const g of canvas.ghosts) Object.assign(g, { name: nameOf(g.file).label, head: nameOf(g.file).screen });
  canvas.draw();
}
const readerName = (screen, theme) => `${nameOf(screen.file).label}${theme && theme !== "default" ? `, ${theme}` : ""}`;

/** The selection as layers, to find again once the frames are made anew: its screen's file, its frame's theme, its element
 *  (a screen kept as it was still holds it) and the data-layer of it and of each layer above it, nearest first. */
const pickOf = (m) => { const ids = []; for (let n = m.el; n; n = n.parentElement) if (n.hasAttribute?.(LAYER)) ids.push(n.getAttribute(LAYER)); return { file: m.item.frame.screen.file, theme: m.item.frame.theme, el: m.el, ids }; };
const picksNow = () => (state.multi?.length > 1 ? state.multi : state.sel ? [state.sel] : []).map(pickOf);
/** A pick on the canvas as it is now: its frame (of the same theme, where that is shown), its element if its screen still holds
 *  it, else the nearest layer with the same data-layer, else the screen. Null when its screen is not on the canvas. */
function pickBack(p) {
  const items = canvas.items.filter((it) => it.frame.screen.file === p.file), item = items.find((it) => it.frame.theme === p.theme) || items[0];
  if (!item) return null;
  if (item.held) return { item, el: null }; // a held place has no layers: the place itself (C7)
  const doc = item.frame.screen.doc;
  if (p.el && doc.contains(p.el)) return { item, el: p.el };
  for (const id of p.ids) { const el = doc.querySelector(`[${LAYER}="${CSS.escape(id)}"]`); if (el) return { item, el }; }
  return { item, el: null };
}
/** (Re)build the frames for the current flow and theme mode. still: the view stays where it is (a model's work or a pull, C6),
 *  unless the canvas had nothing on it; picks: the selection to put back, by layer (the file read again). */
function build(opts = {}) {
  commitEdit(); // the frames are made again: a text being edited is ended first
  const had = canvas.items.length + canvas.ghosts.length > 0;
  // A frame already on the canvas, of the same screen and theme and made with the same design system and device, is kept
  // as it is: building again for a page, a frame or a screen added loads only what is new (owner, 2026-12-03).
  const old = canvas.items.map((it) => it.frame), kept = new Set();
  const frameFor = (screen, theme) => {
    const f = old.find((x) => x.screen === screen && x.theme === theme && !kept.has(x) && frameCurrent(x));
    if (f) { kept.add(f); return f; }
    return null;
  };
  const picks = opts.picks || (state.sel ? [{ ...pickOf(state.sel), ids: [] }] : []); // drawn again as it is: the selected element only, as before
  const themes = state.mode === "single" ? ["default"] : state.mode === "both" ? state.ds.themes.values : [state.mode];
  const shown = state.screens.filter((s) => !hiddenBlank(s) && onPage(s.file));
  // A held screen (#39 §2) keeps its place: the box its frame would have, in its section and order, drawn by the canvas for its
  // stand-in (no document, no frame). all: what takes a place.
  const all = [...shown, ...[...(state.held || new Map()).values()].map((x) => x.screen).filter((s) => onPage(s.file))];
  // The page, section by section, top to bottom (pages step 2, 2026-12-02): a heading if the section has a title; then its
  // screens as the flow reads, left to right, each screen's states (and, with both themes shown, each one's other theme)
  // under it, a planned state in its place too; then its frames in a row, each at its own size. A screen not placed in a
  // section yet is in the first.
  const page = (state.pages || []).find((p) => p.id === state.page) || state.pages?.[0];
  const sections = page?.sections?.length ? page.sections : [{ id: "s1", title: "", frames: all.map((s) => ({ file: s.file, kind: "screen" })) }];
  const placed = new Set(sections.flatMap((x) => x.frames.map((f) => f.file)));
  const rows = [[]], ghosts = [], headings = [], W = DEVICE.width, H = DEVICE.height, GX = 80, GY = 140, SECTION_GAP = 200;
  let pending = 0, top = 0;
  window.__ready = !shown.length;
  const place = (screen, theme, x, y, w, h) => {
    if (screen.held) return void rows[0].push({ frame: old.find((f) => f.held && f.screen === screen && f.theme === theme) || { screen, theme, iframe: null, held: true }, held: true, x, y, w, h, ...labelOf(screen, theme, themes.length > 1), bitmapUrl: null });
    let frame = frameFor(screen, theme);
    if (!frame) {
      frame = createFrame(screen, theme);
      watchLayout(frame, (found) => layoutAnswered(frame, found)); // its layout is checked as each of its documents is drawn (C2 step 5)
      pending++;
      // Counted once, when it is drawn or given up as not loaded at its 8 s (onFrameUnloaded): then the pins on its layers can be
      // placed and a picture its frame refused is said (C3 §4.2). One screen that never loads holds back none of the others (suite62;
      // F6, D4).
      const drawn = () => { if (frame.counted) return; frame.counted = true; if (--pending === 0) { window.__ready = true; followLayers(); tellRemotePictures(shown); } };
      frame.settle = drawn;
      frame.iframe.addEventListener("load", drawn, { once: true });
    }
    frame.iframe.title = readerName(screen, theme);
    rows[0].push({ frame, x, y, w, h, ...labelOf(screen, theme, themes.length > 1), bitmapUrl: screen.edited ? null : screen.bitmaps[theme] || null });
  };
  sections.forEach((section, si) => {
    if (!section.title && !section.frames.length && (si > 0 || all.every((s) => placed.has(s.file)) && !ghostFiles().some((f) => !placed.has(f)))) return; // an empty section with no heading takes no room
    if (section.title) { headings.push({ x: 0, y: top, text: section.title }); top += HEADING_H; }
    const files = new Set(section.frames.filter((f) => f.kind !== "frame").map((f) => f.file));
    if (si === 0) for (const s of all) if (!placed.has(s.file)) files.add(s.file);
    const screens = all.filter((s) => files.has(s.file)), waiting = ghostFiles().filter((f) => files.has(f) || (si === 0 && !placed.has(f)));
    const slugs = [...new Set([...screens.map((s) => slugOf(s.file)), ...waiting.map(slugOf)])].sort(), next = new Map(slugs.map((slug) => [slug, 0]));
    let tall = 0;
    for (const s of screens) for (const theme of themes) { const c = slugs.indexOf(slugOf(s.file)), r = next.get(slugOf(s.file)); next.set(slugOf(s.file), r + 1); place(s, theme, c * (W + GX), top + r * (H + GY), W, H); tall = Math.max(tall, (r + 1) * (H + GY)); }
    for (const file of waiting) { const c = slugs.indexOf(slugOf(file)), r = next.get(slugOf(file)); next.set(slugOf(file), r + 1); ghosts.push({ file, x: c * (W + GX), y: top + r * (H + GY) }); tall = Math.max(tall, (r + 1) * (H + GY)); }
    let x = slugs.length * (W + GX);
    for (const f of section.frames.filter((f) => f.kind === "frame")) {
      const screen = all.find((s) => s.file === f.file);
      if (!screen) continue;
      themes.forEach((theme, ti) => place(screen, theme, x, top + ti * (f.height + GY), f.width, f.height));
      tall = Math.max(tall, themes.length * (f.height + GY)); x += f.width + GX;
    }
    top += (tall || 120) + SECTION_GAP;
  });
  for (const f of old) if (!kept.has(f) && !f.held) destroyFrame(f); // a held place has no frame to destroy
  if (!pending) window.__ready = true;
  canvas.setFrames(rows, ghostsOf((file) => { const g = ghosts.find((x) => x.file === file) || { x: 0, y: 0 }; return { x: g.x, y: g.y, col: 0, row: 0 }; }), headings);
  for (const b of $("theme").children) b.setAttribute("aria-checked", String(b.dataset.mode === state.mode));
  markFit();
  const back = picks.map(pickBack).filter(Boolean);
  state.sel = null;
  if (back.length) setMany(back); else { select(null); if (!(opts.still && had)) canvas.fit(); }
  renderEdits();
  syncPins(); // the pins of the screens now on the canvas, a page switched to included (design-exp-bugs.md 4b); placed on their layers once drawn
  syncLinks(); for (const it of canvas.items) if (!it.held) measureLinks(it.frame); // the arrows between frames (proto-spec.md step 3)
  for (const it of canvas.items) if (!it.held) watchBoxes(it.frame); // every screen's layer boxes, in idle time (§3.2)
}

// ── Editing ─────────────────────────────────────────────────────────────────
// Every edit changes the source element `id` of one screen, and is recorded as that element's
// markup before and after. Undo and redo put a snapshot back, so they also restore what an
// edit destroyed (a removed part's own attributes). Frames of the screen re-render from source.
const idOf = (screen, el) => screen.ids.get(el);

async function refresh(screen, el, prefer = false, quiet = false) { // quiet: drawn again, the selection left where it is; "model": a change the model made
  if (batch) return void batch.screens.add(screen); // several layers changed together: drawn once, when they all are (together)
  state.refreshing = (state.refreshing || 0) + 1; // lets app/check.mjs wait for the re-render
  try { await rerender(screen, el, prefer, quiet); } finally { state.refreshing--; syncFindingRows(); placeMarkers(); tellRemotePictures([screen], true); } // a finding's layer may have gone, or its review gone out of date: its dots leave (C2 step 2, §6), and come back on an undo
}

async function rerender(screen, el, prefer, quiet) {
  if (typing?.screen === screen) commitEdit(); // its frame is drawn again: what was typed is written first
  fillPlaceholders(screen);
  screen.layers = null;
  stampLayers(screen, true); screen.layers = null; // what an edit added is named; what it copied keeps the name once
  screen.fit = null; markFit(); // what was changed may have brought it back inside the design system, or taken it out
  screen.edited = screen.touched = true;
  relabel(); // its <title> may be what changed (a rename, its undo)
  syncLinks(); // a link set, removed, undone or redone: its arrow at once; its frame says where once drawn again
  const items = canvas.items.filter((it) => it.frame.screen === screen);
  for (const it of items) canvas.dropBitmap(it);
  canvas.settle();
  renderEdits();
  await Promise.all(items.map((it) => renderFrame(it.frame)));
  followLayers();
  if (quiet === true) return;
  const mine = state.sel?.item.frame.screen === screen;
  // A change the model made never moves the designer's selection: what they are working on stays theirs (owner, 2026-12-03).
  // Nor does a text edited on the canvas ("keep"): the press that ended it may have selected something else meanwhile.
  // Only a selected layer the change replaced is followed, to what replaced it.
  // Several selected (a prompt on them changes them together) stay selected.
  if (quiet === "model" || quiet === "keep") { if (mine) { selectingMany = state.multi?.length > 1; try { select(state.sel.item, !state.sel.el || layerEl(screen, state.sel.el) ? state.sel.el : el && screen.doc.contains(el) ? el : null); } finally { selectingMany = false; } } return; }
  // Decided after the frames loaded, so a later edit or undo that ran meanwhile is respected.
  // Keep the selection if it survived; otherwise select the layer that holds the changed element.
  const item = mine ? state.sel.item : canvas.items.find((it) => it.frame.screen === screen);
  if (item) select(item, !prefer && mine && layerEl(screen, state.sel.el) ? state.sel.el : el);
}

/** Run `change` on the source element and record it. `label` names the edit; `then` is the
 *  element to select afterwards (default: keep the selection). */
// Edits made while editGroup is set share it, so they are undone as one step: every change made in one opening of the colour
// picker (spec-step3, 2026-12-04). Set only around those writes.
let editGroup = null;
let typedNow = null; // what was typed in the Design field being committed, for a notice that names it
const alsoIn = (n) => `Also changed in ${n} other ${n === 1 ? "state" : "states"} of this screen, where the layer was the same.`;
// A layer inside an instance takes its words and its link, nothing else: its structure and its style are its component's (owner,
// 2026-12-17, Q1 of the component links spec). A link is written through linkEdit, and an icon or image swapped from the instance's
// own Icons section as before through asPart; any other edit of such a layer is refused here, with the words arrange says, whatever
// control asked (F6). A text in it, and what is part of its words, edits as before.
const PART_OF = (name) => `This is part of ${name}. Change it on ${name}.`;
/** The instance a layer is part of (not the instance itself, and not a text in it), or null. */
const partOfInstance = (el) => (el && !textOf(el) && el.parentElement?.closest(`[${INSTANCE}]`)) || null;
/** The texts among layers, the outermost, not into an instance inside: what an instance's layers were before Q1. */
const textsOf = (list) => list.flatMap((l) => (l.instance ? [] : l.isText ? [l] : textsOf(l.children)));
let partWrite = false;
// An instance's layers come from its component (ux's instance root ruling, 2026-12-17, 4): an edit that adds, removes or moves an
// element of an instance (a drop or a paste into it, a drag out of it, a Property or Inspect write) is put back and said, whatever
// control asked. Its words and attributes are overrides and pass. And a component with instances keeps one top element, so its
// instances keep the layer form (owner, 2026-12-17, Q-b).
const INSTANCE_SHAPE = (name) => `${name} is an instance, so its layers come from ${name}. Change them on ${name}, or Detach it.`;
const ONE_TOP = (name) => `${name} has instances, so it keeps one top layer. Put this inside its top layer instead.`;
/** An element's structure: its elements, which of the component's each is (data-bk-of) and their order, not into a text (its
 *  words and what formats them are an override). */
const shapeOf = (n) => `${n.localName}:${n.getAttribute(OF) || ""}(${[...n.childNodes].some((c) => c.nodeType === 3 && c.data.trim()) ? "" : [...n.children].filter((c) => c.localName !== "br").map(shapeOf).join(",")})`;
/** What an instance holds, by shapeOf (not its own key: a Detach around it gives a nested one its own again). */
const shapeIn = (n) => shapeOf(n).replace(/^[^(]*/, n.localName);
/** Before an edit of el: the instances it can change (around it, it, inside it) with their structures, and its component's top count. */
function shapesAround(screen, el) {
  const list = [];
  for (let n = el.closest(`[${INSTANCE}]`); n; n = n.parentElement?.closest(`[${INSTANCE}]`)) list.push(n);
  list.push(...el.querySelectorAll(`[${INSTANCE}]`));
  const name = frameOf(screen.file)?.component;
  return { inst: list.map((n) => [n, shapeIn(n)]), name, tops: name ? topsOf(screen) : 0 };
}
const topsOf = (screen) => [...screen.doc.body.children].filter((c) => !/^(script|noscript)$/i.test(c.localName)).length;
/** After it: what it broke, in the designer's words, or null. An instance it removed whole is a removal, not a change of it. */
function shapeBroken(screen, { inst, name, tops }) {
  for (const [n, was] of inst) if (screen.doc.contains(n) && n.hasAttribute(INSTANCE) && shapeIn(n) !== was) return INSTANCE_SHAPE(n.getAttribute(INSTANCE));
  if (name && tops === 1 && topsOf(screen) > 1 && instancesOf(name)) return ONE_TOP(name);
  return null;
}
/** An edit refused after it ran: el's attributes and what it holds put back as the snapshot taken before, el itself kept (and the
 *  session ids of what is inside), so nothing the page holds goes stale; the selection follows its layer if it was inside. */
function putBackInPlace(screen, el, html) {
  const t = screen.doc.createElement("template");
  t.innerHTML = html.replace(/^<body\b/i, "<div").replace(/<\/body>$/i, "</div>");
  const copy = t.content.firstElementChild;
  for (const n of copy.querySelectorAll("[data-bk-id]")) { screen.ids.set(n, n.getAttribute("data-bk-id")); n.removeAttribute("data-bk-id"); }
  copy.removeAttribute("data-bk-id");
  for (const a of [...el.attributes]) el.removeAttribute(a.name);
  for (const a of [...copy.attributes]) el.setAttribute(a.name, a.value);
  el.replaceChildren(...copy.childNodes);
  screen.layers = null;
  const was = state.sel?.item.frame.screen === screen ? state.sel.el : null;
  if (was && !screen.doc.contains(was)) { const wid = screen.ids.get(was), n = wid && [...screen.doc.querySelectorAll("*")].find((x) => screen.ids.get(x) === wid); select(state.sel.item, n || null); }
}
const asPart = (run) => { partWrite = true; try { return run(); } finally { partWrite = false; } };
const linkEdit = (...args) => asPart(() => edit(...args));
function edit(screen, el, label, change, then = null, quiet = false) { // returns the redraw, when there was a change
  if (outsideScreen(el)) return void refuseDrawn(el); // a part the system's script drew, or what holds it: nothing is written, no step (C15)
  const part = !partWrite && partOfInstance(el);
  if (part) return void notify(PART_OF(part.getAttribute(INSTANCE)));
  if (typing?.screen === screen) commitEdit(); // a text being edited on this screen is written first
  const id = idOf(screen, el), was = el.outerHTML, before = snapshot(screen, el), shape = !partWrite && shapesAround(screen, el);
  const anchor = el.closest(`[${LAYER}]`), anchorId = anchor?.getAttribute(LAYER), anchorWas = anchor?.outerHTML, group = editGroup || Date.now() + Math.random();
  try { change(); } catch (e) { notify(e.message); return; }
  if (el.outerHTML === was) return;
  const broke = shape && shapeBroken(screen, shape);
  if (broke) { putBackInPlace(screen, el, before); return void notify(broke); } // nothing written, no step (ux's instance root ruling 4; Q-b)
  // A layer the change added is named before "after" is taken, so a redo puts it back with that id, not another (C4 part 5).
  screen.layers = null; stampLayers(screen, true); screen.layers = null;
  state.history.length = state.done;
  state.history.push({ screen, id, before, after: snapshot(screen, el), label, group, ...(quiet === true ? { quiet: true } : {}) }); // drawn quietly, it is undone and redone quietly (quietOf)
  state.done++;
  const n = follow(screen, anchorId, anchorWas, group);
  if (n) batch ? (batch.states += n) : notify(alsoIn(n));
  return refresh(screen, then || el, !!then, quiet);
}

// ── Several layers changed at once (spec-step4, 2026-12-04) ──
// One change made to several selected layers is one step: every edit of it shares one undo group, even across screens;
// each screen is drawn again once, not once a layer; the panel once; the states note is said once, with the total. Then
// the same layers are selected again, found by their ids, also after its undo and its redo (they put new elements back).
let batch = null; // { screens, states } while the writes of one change run
const manyLayers = () => state.multi?.length > 1 && state.multi.every((m) => m.el);
/** Which layers are selected, by screen and id: the same after a redraw that put new elements back. */
const manyKey = () => (manyLayers() ? state.multi.map((m) => `${m.item.frame.screen.file}|${idOf(m.item.frame.screen, m.el)}`).join() : null);
function together(run, naming = true, after = null) { // naming: false for an undo or a redo, whose steps are named already; words, the change's name
  // after: what is selected once it ran, in place of the layers selected now ([{ item, id }], filled by run at the latest): the
  // several-layer arrange keys and their undo and redo (§4 of canvas-next-specs.md), also from one layer selected.
  if (batch || (!after && !manyLayers())) return run(); // one layer: as ever
  const from = state.multi, keep = after || from.map((m) => ({ item: m.item, id: idOf(m.item.frame.screen, m.el) }));
  const names = (after ? [] : from).map((m) => findLayer(layersOf(m.item.frame.screen), m.el)?.name || "").sort((a, b) => b.length - a.length);
  const group = editGroup, start = state.done, b = (batch = { screens: new Set(), states: 0 });
  editGroup ||= Date.now() + Math.random();
  try { run(); } finally { batch = null; editGroup = group; }
  if (b.replaced) { const r = b.replaced; notify(r.length === 1 ? REPLACED(r[0].n, r[0].value, r[0].turned) : REPLACED_MANY(r.reduce((a, x) => a + x.n, 0), r.length, r[0].value, r[0].turned)); }
  if (b.drawn) notify(b.drawn === 1 ? "1 part drawn by the design system was left as it is." : `${b.drawn} parts drawn by the design system were left as they are.`); // C15 §5, as ruling 4 on media
  // Named for all of them: "3 layers fill", from "Card fill", "Title fill", "Row fill".
  const steps = state.done > start ? state.history.slice(start, state.done) : [], own = steps.filter((s) => !s.followed), count = new Set(own.map((s) => `${s.screen.file}|${s.id}`)).size;
  if (typeof naming === "string" ? own.length : naming && count > 1) { // naming as words: what the change is called for all ("position")
    const name = names.find((n) => n && own[0].label.startsWith(`${n} `)), what = typeof naming === "string" ? naming : name ? own[0].label.slice(name.length + 1) : own[0].label;
    for (const s of own) s.label = `${typeof naming === "string" ? from.length : count} layers ${what}`;
  }
  if (b.states) notify(alsoIn(b.states));
  if (!b.screens.size) return; // nothing written (the Design panel puts its fields back itself)
  Promise.all([...b.screens].map((s) => refresh(s, null, false, true))).then(() => {
    if (state.multi !== from) return; // the designer chose something else meanwhile
    const byId = new Map();
    for (const s of new Set(keep.map((k) => k.item.frame.screen))) { const ids = new Map(); for (const n of s.doc.querySelectorAll("*")) { const id = s.ids.get(n); if (id) ids.set(id, n); } byId.set(s, ids); }
    setMany(keep.map(({ item, id }) => { const n = byId.get(item.frame.screen).get(id) || item.frame.screen.drawnIds?.get(id); return n && { item, el: layerEl(item.frame.screen, n) }; }).filter((m) => m?.el)); // a drawn part by its address (C15): it stays selected
  });
}

/** Replace a source element with another and record it. The new element takes over the id,
 *  so undo finds it. `then` is what to select: the new element, or null for the frame. */
function replace(screen, el, next, label, then = next, group = Date.now() + Math.random(), by = null) { // by "model": the selection stays the designer's
  if (outsideScreen(el)) return void refuseDrawn(el); // C15: never written
  if (typing?.screen === screen) commitEdit(); // a text being edited on this screen is written first
  if (next.outerHTML === el.outerHTML) return false;
  const before = snapshot(screen, el), id = idOf(screen, el); // the snapshot first: it gives an element its id when it has none yet (a screen on another page, never drawn, has none; C2 step 6)
  if (el.hasAttribute(LAYER) && !next.hasAttribute(LAYER)) next.setAttribute(LAYER, el.getAttribute(LAYER)); // what replaces a layer is that layer
  const anchor = el.closest(`[${LAYER}]`), anchorId = anchor?.getAttribute(LAYER), anchorWas = anchor?.outerHTML;
  screen.ids.set(next, id);
  el.replaceWith(next);
  screen.layers = null; stampLayers(screen, true); screen.layers = null; // named before "after" is taken, as in edit (C4 part 5)
  state.history.length = state.done;
  state.history.push({ screen, id, before, after: snapshot(screen, next), label, group });
  state.done++;
  const n = follow(screen, anchorId, anchorWas, group);
  if (n) batch ? (batch.states += n) : notify(alsoIn(n));
  refresh(screen, then, true, by === "model" ? "model" : false);
  return true;
}

/** POST JSON to the server as this page: with the per-run token only our origin can read. */
const ASKS_A_MODEL = ["/api/prompt", "/api/prompt/many", "/api/repair", "/api/critique", "/api/brief", "/api/build", "/api/build/flow", "/api/system/ask", "/api/file/ask"];
async function post(url, body, signal, onProgress = null) {
  session ||= (await getJson("/api/session")).token;
  if (ASKS_A_MODEL.includes(url)) body = { ...body, model: modelChoice(kindOf(url, body)) }; // the model chosen in the composer, with which Claude model and what effort
  const long = LONG_REQUESTS.includes(url);
  try {
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", "x-baker-token": session, ...(long ? { "x-baker-wait": "1" } : {}) }, body: JSON.stringify(body), signal });
    const out = long ? await keptAnswer(res, onProgress, ASKS_A_MODEL.includes(url)) : res;
    // A model's answer is written only once a free drag's preview is released or put back (CF1-c, D3).
    if (ASKS_A_MODEL.includes(url)) await moveSettled();
    return out;
  } catch (e) { if (e.name !== "AbortError") logToBaker("request failed", `${url}: ${e.message}`); throw e; }
}
// Requests that wait on a model or on Claude Code are kept open by the server with a space every few seconds, because
// WebKit before macOS 15 gives up after 60 seconds without a byte (dev-server.mjs, keptOpen). The real answer is the last
// line; it is made into the response again here, so whoever asked reads it as any other. Before it, lines that start with
// "\u001e" say what the model is doing (what it read, what it is at): they go to onProgress as they come.
const LONG_REQUESTS = [...ASKS_A_MODEL, "/api/model/test", "/api/artifact/sync", "/api/artifact/pull", "/api/artifact/comments", "/api/web/search", "/api/web/site"]; // a web search and a site’s read: not a model of the composer’s choosing (no `model`), kept open for their steps
async function keptAnswer(res, onProgress, model = false) {
  if (!/^application\/x-baker-wait\b/.test(res.headers.get("content-type") || "")) return res;
  let text = "", seen = 0;
  const reader = res.body.getReader(), decoder = new TextDecoder();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    text += decoder.decode(value, { stream: true });
    let at;
    while ((at = text.indexOf("\n", seen)) >= 0) {
      const line = text.slice(seen, at).trim(); seen = at + 1;
      if (line.startsWith("\u001e") && onProgress) { try { onProgress(JSON.parse(line.slice(1))); } catch {} }
    }
  }
  text += decoder.decode();
  let a = null;
  try { a = JSON.parse(text.slice(text.lastIndexOf("\n") + 1)); } catch {}
  if (!a || !Number.isInteger(a.status) || typeof a.body !== "string") throw new TypeError("The answer was cut off");
  // A model's answer that carries M-1's warning gives it to onProgress as its progress line does (takeProgress keeps it once).
  if (model && onProgress && a.status === 200 && a.body.includes('"warning"')) { try { const w = JSON.parse(a.body).warning; if (typeof w === "string" && w) onProgress({ warning: w }); } catch {} }
  const out = new Response([204, 205, 304].includes(a.status) ? null : a.body, { status: a.status, headers: { "content-type": String(a.type || "text/plain") } });
  Object.defineProperty(out, "url", { value: res.url });
  return out;
}

// What goes wrong on the page goes into Baker's log (/api/log), so that a report (the ? button) carries it: errors, requests
// that got no answer or were refused, and once, the page's engine and window (a layout seen broken elsewhere is read by them).
// A select in the prompt box is as wide as what it shows (styles.css: field-sizing). WebKit before Safari 26 has no
// field-sizing, and there a select is as wide as its longest option (seen 2026-12-02 on a colleague's Mac: wide gaps
// between "Claude", "Opus", "Medium" and their arrows). There it is sized here, from the chosen option's text. Not the model's
// three: fitPicker writes their widths in both engines (MS-7b).
if (!CSS.supports("field-sizing", "content")) {
  const SIZED = ":is(#prompt, .sys-prompt) select:not(#model, #model-variant, #model-effort)", ruler = document.createElement("canvas").getContext("2d");
  const fit = (sel) => {
    const cs = getComputedStyle(sel), px = (v) => parseFloat(v) || 0;
    ruler.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const text = sel.selectedOptions[0]?.textContent || "";
    const width = Math.ceil(ruler.measureText(text).width + px(cs.paddingLeft) + px(cs.paddingRight) + px(cs.borderLeftWidth) + px(cs.borderRightWidth));
    if (sel.style.width !== width + "px") sel.style.width = width + "px";
  };
  let queued = false;
  const fitAll = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; document.querySelectorAll(SIZED).forEach(fit); }); };
  addEventListener("change", (e) => { if (e.target.matches?.(SIZED)) fit(e.target); }, true);
  new MutationObserver(fitAll).observe(document.body, { childList: true, subtree: true });
  document.fonts?.ready.then(fitAll);
  fitAll();
}

// Only on one's own computer: a shared link's page, and a shared Baker, ask the server for nothing beyond what they show.
let loggedHere = 0;
function logToBaker(kind, message, tries = 0) {
  if (VIEW || DS_VIEW) return;
  if (!state.me) { if (tries < 20) setTimeout(() => logToBaker(kind, message, tries + 1), 250); return; } // who it is for is not known yet
  if (state.me.signedIn || ++loggedHere > 40) return;
  const where = state?.view === "flow" ? `file ${state.flow || ""}` : state?.view === "system" ? `design system ${state.system || ""}` : state?.view || "";
  (async () => {
    session ||= (await getJson("/api/session")).token;
    await fetch("/api/log", { method: "POST", keepalive: true, headers: { "content-type": "application/json", "x-baker-token": session },
      body: JSON.stringify({ kind, message: String(message).slice(0, 2000), where: String(where).slice(0, 200) }) });
  })().catch(() => {});
}
addEventListener("error", (e) => logToBaker("error", `${e.message} (${String(e.filename || "").split("/").pop()}:${e.lineno}:${e.colno})`));
addEventListener("unhandledrejection", (e) => logToBaker("error", String(e.reason?.stack || e.reason).slice(0, 1500)));
setTimeout(() => logToBaker("opened", `${navigator.userAgent} | window ${innerWidth}x${innerHeight} at ${devicePixelRatio}x | ${document.documentElement.dataset.shell ? "in the app" : "in a browser"}`), 0);

/** A reason with its full stop: one is added only when it does not already end a sentence (C1b: every server reason does). */
const stopped = (s) => (/[.!?]$/.test(s) ? s : `${s}.`);
/** Why a request to the server failed, in words. The page is read from disk on every load but
 *  the server keeps the code it started with, so a 405 on a newer endpoint means "restart me". */
async function refusal(res) {
  // Said for whoever is using Baker, not for whoever built it: no status numbers, no commands.
  if (res.status === 405) return "Claudesign was updated and needs a restart. Quit Claudesign and open it again.";
  const said = (await res.text()).slice(0, 600).trim();
  logToBaker("refused", `${new URL(res.url, location.href).pathname} ${res.status}: ${said}`);
  if (res.status === 403 && (!said || said === "Forbidden")) return "This page is out of date. Reload it, then try again.";
  if (!said || said === "Bad request") return "Claudesign couldn’t read that request. Reload the page, then try again.";
  return said;
}
/** A request the server never answered, because Baker stopped under it, is rejected with a TypeError in the engine's own words:
 *  "Load failed" in WebKit, "Failed to fetch" in Chrome, "network error" for an answer cut mid-stream, or keptAnswer's own cut-off.
 *  Those words never reach the designer (W1): they read the words of Shell's restart settle. A refusal with the server's reason,
 *  a stop (AbortError) and any other error give "", and the caller keeps its own words. */
const STOPPED_WHILE = "Claudesign stopped while this was running.";
const NET_FAILED = /^(Load failed|Failed to fetch|network error|NetworkError when attempting to fetch resource\.?|The network connection was lost\.?|Could not connect to the server\.?|The answer was cut off)$/;
const stoppedWhile = (e) => (e?.name === "TypeError" && NET_FAILED.test(String(e.message || "")) ? STOPPED_WHILE : "");
/** Why a request was not finished, for a site that shows it. Baker stopped: the words above. A server's reason or Baker's own
 *  sentence (a plain Error) gives "", and the caller keeps its words. Anything else (an error in Baker's code, an answer that
 *  isn't JSON, getJson's path and status) goes to Baker's log and the site's own fallback is shown (W1, W3, F6). */
function failedWhy(e, fallback) {
  if (stoppedWhile(e)) return STOPPED_WHILE;
  if (e?.name === "Error" && e.status === undefined) return "";
  logToBaker("not finished", String(e?.stack || e?.message || e).slice(0, 1500));
  return fallback;
}

// ── Prompt editing ──────────────────────────────────────────────────────────
// The designer's instruction and the markup in scope go to Claude through the server, which runs
// it with no tools. What comes back is a proposal: Baker checks it, applies it as one undoable
// edit, and the designer keeps or discards it.
// from: the "you" turn of the request a question is about (the message itself, not an index), so the answer's conversation
// stops before it: the framing already carries that request and its questions (send once, canvas-send-once-design.md §1.2).
const ask = { busy: false, thread: [], file: false, from: null }; // file: the talk with the file is waiting for the designer's answer
// The composer's one lock (F15): the requests at work, in any file, each added as it starts and taken out as it ends, in a
// finally. A build that ends doesn't free a request running in another file, nor the other way round, and a message that never
// settled can't hold it (Shell's reviews of a964ab3 and 16fac05).
const requests = new Set();
const holdComposer = (seat = {}) => { requests.add(seat); ask.busy = true; return seat; };
const freeComposer = (seat) => { requests.delete(seat); ask.busy = requests.size > 0; };
/** What was said in this file's chat, oldest first, up to the request being made (owner, 2026-12-03: every prompt is given
 *  it, so the model knows what was decided). Across scopes: a prompt on a screen or a layer no longer ends the talk with the
 *  file. Each answer carries what came of it: its steps, a failed one with its reason, and its notes. What was done by hand
 *  goes only to the talk with the file (edits): a screen or a layer is told it as its own hand edits (editsFor), not twice.
 *  The server cuts it to each kind's size (dev-server.mjs, TALK); these bounds are only what it takes at all. */
// Each turn once, and only turns the model answered (owner, 2026-12-17, "ok", M6's sub-line): a pair marked unsent (its request
// was refused, never reached the model, or was stopped before an answer) is left out, and the chat still shows it (F6). until: a
// "you" turn the list stops before, the open question's request, which its framing carries. The key itself never goes to the
// model: each turn is built here from known keys only, and the server refuses one it doesn't know (talkOf).
function conversation(count, edits = false, until = null) {
  const out = [], cut = (v, n) => String(v ?? "").slice(0, n), list = chat(), end = until ? list.indexOf(until) : -1;
  let about = ""; // what the request an answer is about was on, as its message says
  for (const m of end >= 0 ? list.slice(0, end) : list) {
    if (m.unsent) continue;
    if (m.role === "you") about = m.scope || "";
    if (m.pending || !m.text || !["you", "model", "edit"].includes(m.role) || (m.role === "edit" && !edits)) continue;
    const on = m.role === "model" && m.scope ? m.scope : about; // an answer that says what it was on itself (a review's fix round)
    // An edit's detail goes through quietCode (D12): a note kept before the rule has its refused values named only.
    out.push({ role: m.role, text: cut(m.text, 20000), ...(m.role === "edit" && m.detail && { detail: cut(m.detail.split("\n").map(quietCode).join("\n"), 20000) }), ...(m.role !== "edit" && on && { about: cut(on, 200) }),
      ...(m.role === "model" && notesOf(m).length && { notes: notesOf(m).slice(0, 60).map((n) => cut(n, 4000)) }),
      ...(m.role === "model" && m.steps?.length && { steps: m.steps.slice(0, 60).map((s) => ({ label: cut(s.label, 300), status: s.status, ...(s.reason && { reason: cut(s.reason, 1000) }) })) }) });
  }
  return out.slice(-count);
}
/** A step of a request that ends: what never finished goes back to waiting (a stop leaves no spinner), and a step that
 *  failed or was not reached says why, for the designer and for the next request. */
// A request whose file was left while it worked (canvas-progress-block-ux.md §2.5, §7): the steps it didn't reach say why, in the
// build's words (newflow.js AWAY), and one note under the answer says what to do; nothing is run for the file that was left.
const AWAY_WHY = "you opened another file while it worked";
const AWAY_SAID = `Not done: ${AWAY_WHY}. Ask again in this file to do it.`; // a layer's or a screen's prompt answered after a switch, its answer once (F6)
const awayNote = (m, away, fields) => (away && (m.steps || []).some((s) => s.status === "waiting") ? { notes: [...(fields.notes || []), "The rest wasn’t done because another file was opened. Ask again in this file to finish it."] } : {});
function settleSteps(steps, why) {
  for (const s of steps || []) {
    if (s.status === "active") s.status = "waiting";
    if (s.status === "waiting" && why && !s.reason) s.reason = why;
  }
}

// The conversation with the model about the open flow: what the designer asked, on what, and what
// came of it. One per flow, kept while the page is open.
const chats = new Map();
const chat = () => { if (!chats.has(state.flow)) chats.set(state.flow, []); return chats.get(state.flow); };
const say = (message) => {
  if (message.role === "you") tellEdits(); // what was done by hand since comes before the request, in the order it happened
  chat().push({ at: new Date().toISOString(), ...message });
  if (message.role === "you" && document.body.dataset.left === "layers") setLeft(false); // something was asked: the chat comes back, so the answer is seen
  renderChat(); return chat().at(-1);
};

// The conversation is saved with its flow shortly after it changes: what was said, not the live
// objects behind it (a finding becomes a line of text; an applied step can no longer be undone
// from its message after a reload).
const chatSaved = new Map(); // flow → the text last written
const chatTimers = new Map(); // flow → its pending save: each file waits only on itself, so a save queued for one never cancels another's
const chatData = (flow) => (chats.get(flow) || []).filter((m) => !m.pending).map((m) => m.kind === "research" ? webPages.kept(m) : ({ role: m.role, text: m.text, ...(m.role === "edit" && m.detail && { detail: m.detail }), ...(Number.isFinite(m.cost) && { cost: m.cost }), ...(m.scope && { scope: m.scope }), ...(m.role === "you" && m.pages?.length && { pages: m.pages }), ...(m.role === "you" && m.research?.length && { research: m.research }), ...(m.role === "you" && m.site && { site: m.site }), ...(m.meta && { meta: m.meta }), ...(m.role === "model" && m.of && { of: m.of }), ...(m.at && { at: m.at }), ...(m.error && { error: true }), ...(m.unsent === true && { unsent: true }),
  ...(notesOf(m).length && { notes: notesOf(m) }), ...(m.steps?.length && { steps: m.steps.map(({ label, status, reason, kind }) => ({ label, status, ...(reason && { reason }), ...(typeof kind === "string" && kind && { kind }) })) }), ...(m.reads?.length && { reads: m.reads }),
  ...(m.role === "model" && typeof m.warning === "string" && m.warning && { warning: m.warning }), // M-1's sentence, drawn under the answer; never in a request's conversation
  ...(m.role === "model" && Number.isFinite(m.worked) && m.worked >= 0 && { worked: m.worked }), // the progress block's (canvas-progress-block-ux.md §2.6): a step's kind, the request's own time
  // A review's findings keep their screen and their layer's own name (not this session's ids), so they still open after a restart.
  ...(m.findings?.length && { findings: m.findings.map((f) => ({ n: f.n, severity: f.severity, fix: f.fix, file: m.screen?.file ?? f.file, layer: (m.screen ? layerIdOf(findingEl(m.screen, f)) : f.layer) || "", ...(f.rule && { rule: f.rule }), ...(f.evidence && { evidence: f.evidence }) })) }),
  // A review answer whole (C2 step 2, §4): that it is one, its screen, the reviewers' design system gaps (their dsGaps) and praise.
  ...(m.role === "model" && m.kind === "review" && { kind: "review", file: m.screen?.file ?? m.file, ...(m.gaps?.length && { gaps: m.gaps }), ...(m.praise?.length && { praise: m.praise }) }),
  // A build answer (C2 step 6, §1): that it is one and the screens it built, in its order; a repair's ids it sent (contract §1).
  // Kept for /api/chat only: a request's conversation is conversation()'s, which takes none of them (the server refuses them there).
  ...(m.role === "model" && (m.kind === "build" || m.kind === "repair") && { kind: m.kind, ...(m.kind === "build" && m.built?.length && { built: m.built.slice(0, 40) }), ...(m.kind === "build" && m.taken?.length && { taken: m.taken.slice(0, 40) }) }), // taken: F after a reload (§4.5)
  ...(m.role === "model" && m.kind === "repair" && sentOf(m).length && { sent: sentOf(m) }) })); // as it stands now: an undo of a screen's step un-sends it (§4.4)
function queueChatSave(of, wait = 400) {
  const flow = of || state.flow; // a build may end while another file, or the dashboard, is open: its file's chat is still kept
  if (looking() || !flow || !chats.has(flow)) return; // a shared link keeps no conversation
  clearTimeout(chatTimers.get(flow));
  chatTimers.set(flow, setTimeout(async () => {
    chatTimers.delete(flow);
    if (!chats.has(flow)) return; // moved or deleted meanwhile
    if (answerUnsaved(flow)) return void chatHeld.add(flow); // its screens' save writes it, at once (writeScreens)
    const messages = chatData(flow), text = JSON.stringify(messages);
    if (chatSaved.get(flow) === text) return;
    try { if ((await post("/api/chat", { flow, messages })).ok) chatSaved.set(flow, text); } catch {}
  }, wait));
}
// A Fix all's or a file build's answer says screens were changed: the chat that holds it is written only once those screens are,
// so a reload never finds the chat claiming a change the files on disk don't have (owner, 2026-12-14, "Yes, fix in C2"). Each such
// answer keeps the screens it changed (m.unsaved, never saved itself); a screen leaves the set once it has nothing unsaved. If their
// save fails, the chat waits, unwritten, for the next save that succeeds.
const chatHeld = new Set(); // flows whose chat save waits for their screens
function answerUnsaved(flow) {
  let wait = false;
  for (const m of chats.get(flow) || []) if (m.unsaved) {
    for (const s of m.unsaved) if (!s.touched || serialize(s) === s.saved || !(state.screens.includes(s) || [...sessions.values()].some((x) => x.screens?.includes(s)))) m.unsaved.delete(s); // written, back as it was, or no longer open
    if (m.unsaved.size) wait = true; else delete m.unsaved;
  }
  return wait;
}

// ── What was done by hand, told to the model (owner, 2026-12-03) ────────────
// Hand edits go into the chat as one quiet note, not as a request: nothing is asked and nothing is spent. The note is
// written when there is a reason to tell it (a request is made, the file is left or closed, the window is put away), so
// an edit undone before then is never told. A change a request made that is then undone is told too ("Undone: …"), so
// the model knows it did not stay. The model is given these notes with its next request: in the talk with the file
// (conversation) and, for a screen or a layer, those about that screen (editsFor). They cost a few tokens a line, where
// saying the same in a prompt would cost a request.
const BY_MODEL = /^(Prompt: |Fix finding |Fix all$)/; // a Fix all's step on each screen (C2 step 6, §4.4): its undo is told as the model's
// A note has two forms (names spec B5): its text, for the chat, in the designer's names and plain words ("Home · Idea 2:
// TransactionItem: padding detached"); its detail, for the model, as it always was (the file, the layer, the CSS before and after).
const whereOf = (screen) => `${slugOf(screen.file)} · ${stateOf(screen.file)}`; // the detail's; editsFor finds a screen's lines by it
/** The labels of a layer's edits in plain words: "TransactionItem: padding detached, fill". A label not led by the layer's name is as it is. */
function plainLabels(screen, id, labels) {
  const el = [...screen.doc.querySelectorAll("*")].find((n) => screen.ids.get(n) === id), name = el ? findLayer(layersOf(screen), el)?.name : null;
  const rests = [], whole = [];
  for (const label of labels) {
    if (name && label.startsWith(`${name} `)) { const rest = label.slice(name.length + 1); rests.push(/^detach /i.test(rest) ? `${rest.replace(/^detach /i, "")} detached` : rest); }
    else whole.push(label);
  }
  return [rests.length ? `${name}: ${rests.join(", ")}` : "", ...whole].filter(Boolean).join(", ");
}
const stepName = (step, plain = false) => (step.pageStep ? step.label : BY_MODEL.test(step.label || "") ? `the change “${step.label.replace(/^Prompt: /, "")}” on ${plain ? nameOf(step.screen.file).label : whereOf(step.screen)}`
  : plain ? `${nameOf(step.screen.file).label}: ${plainLabels(step.screen, step.id, [step.label])}` : `${whereOf(step.screen)}: ${step.said ?? step.label}`);
/** The element as written ("span.kb-amount__currency"), from a step's markup: what the model reads beside the designer's name. */
function writtenIn(html) {
  const t = document.createElement("template"); t.innerHTML = String(html || ""); const el = t.content.firstElementChild;
  return el ? [el.localName, ...el.classList].join(".") : "";
}
/** A step's labels for the model: the layer's name and then its element as written, so the model keeps the selector the
 *  designer's names took out of the labels (names review G, 2026-12-06). "TextField (div.kb-field): detach gap, opacity";
 *  a layer no longer there: "Delete Currency (span.kb-amount__currency)". */
/** The step just made names a layer it is not kept on (its parent's): the model is told that layer's element as written. */
function codeOfStep(at, el) { if (state.done > at) state.history[state.done - 1].code = [el.localName, ...el.classList].join("."); }
function detailLabels(screen, id, labels, code) {
  if (!labels.length) return "";
  if (!code) return labels.join(", ");
  const el = [...screen.doc.querySelectorAll("*")].find((n) => screen.ids.get(n) === id), name = el ? findLayer(layersOf(screen), el)?.name : null;
  const rests = [], whole = [];
  for (const label of labels) (name && label.startsWith(`${name} `) ? rests : whole).push(name && label.startsWith(`${name} `) ? label.slice(name.length + 1) : label);
  return [rests.length ? `${name} (${code}): ${rests.join(", ")}` : "", ...whole.map((l) => (name && l.includes(name) ? l.replace(name, `${name} (${code})`) : `${l} (${code})`))].filter(Boolean).join(", ");
}
/** What changed on an element between two of its snapshots, in a few words: its style, classes, other attributes and text.
 *  "" when only what is inside it changed (its name says what); null when nothing changed at all. */
function changeOf(before, after) {
  const clean = (html) => html.replace(/\sdata-bk-id="[^"]*"/g, "");
  if (clean(before) === clean(after)) return null;
  const el = (html) => { const t = document.createElement("template"); t.innerHTML = clean(html); return t.content.firstElementChild; };
  const a = el(before), b = el(after), out = [], cut = (v, n) => { v = String(v ?? "").replace(/\s+/g, " ").trim(); return v.length > n ? v.slice(0, n - 1) + "…" : v; };
  if (!a || !b) return "";
  const decls = (e) => new Map((e.getAttribute("style") || "").split(";").map((d) => d.split(":")).filter((p) => p.length > 1 && p[0].trim()).map(([k, ...v]) => [k.trim(), v.join(":").trim()]));
  const sa = decls(a), sb = decls(b);
  // A value the gate would refuse (a handler, a script address, a style that runs; either side, tested whole before it is cut) is
  // never given to a model: the change is named without it (D12, #39 §7, QA 2026-12-15). The rest is said as before.
  const runs = (k, v, style) => v != null && (style ? valueRuns("style", `${k}: ${v}`) : valueRuns(k, v));
  const pair = (k, va, vb, style) => (runs(k, va, style) || runs(k, vb, style) ? `${k} changed` : `${k}: ${cut(va ?? "none", 40)} → ${cut(vb ?? "none", 40)}`);
  for (const k of new Set([...sa.keys(), ...sb.keys()])) if (sa.get(k) !== sb.get(k)) out.push(pair(k, sa.get(k), sb.get(k), true));
  const ca = new Set(a.classList), cb = new Set(b.classList), plus = [...cb].filter((c) => !ca.has(c)), minus = [...ca].filter((c) => !cb.has(c));
  if (plus.length) out.push(`class +${plus.join(" +")}`);
  if (minus.length) out.push(`class -${minus.join(" -")}`);
  for (const n of new Set([...a.getAttributeNames(), ...b.getAttributeNames()])) if (!["style", "class", "data-layer"].includes(n) && a.getAttribute(n) !== b.getAttribute(n)) out.push(pair(n, a.getAttribute(n), b.getAttribute(n), false));
  if (a.localName !== b.localName) out.push(`<${a.localName}> → <${b.localName}>`);
  const ta = cut(a.textContent, 400), tb = cut(b.textContent, 400);
  if (ta !== tb) out.push(textRuns(a) || textRuns(b) ? "text changed" : `text “${cut(ta, 40)}” → “${cut(tb, 40)}”`); // a script's text is never said (D12)
  return cut(out.join("; "), 240);
}
/** Write what was done by hand (and what was undone) since the chat last said, as one note: added to the last one if the
 *  chat has said nothing since. history.told: step → "done" | "undone", what the chat last said of it; history.moved: the
 *  steps an undo or a redo touched since. */
function tellEdits(flow = state.flow, history = state.history, done = state.done) {
  if (looking() || !flow || !chats.has(flow) || !history) return;
  const told = (history.told ||= new Map()), moved = history.moved || new Set(), live = new Set(history.slice(0, done)), lines = [], plain = [];
  history.moved = new Set();
  for (const step of moved) {
    if (step.followed) continue;
    const now = live.has(step), was = told.get(step);
    if (!now && (was === "done" || (BY_MODEL.test(step.label || "") && was !== "undone"))) { told.set(step, "undone"); lines.push(`Undone: ${stepName(step)}`); plain.push(`Undone: ${stepName(step, true)}`); }
    else if (now && was === "undone") { told.set(step, "done"); lines.push(`Redone: ${stepName(step)}`); plain.push(`Redone: ${stepName(step, true)}`); }
  }
  const hand = new Map(); // one line per layer: from what it was before the first edit to what it is after the last
  for (const step of history.slice(0, done)) {
    if (step.gap || step.followed || told.has(step)) continue; // a gap marker is no step (keepHistory)
    told.set(step, "done");
    if (BY_MODEL.test(step.label || "")) continue; // a request's own change: the model knows it
    if (step.pageStep) { lines.push(step.label); plain.push(step.label); continue; }
    const key = `${step.screen.file}#${step.id}`, was = hand.get(key);
    // said: the model's words, where the label has the designer's. A step kept on the parent of the layer it names (a delete, a
    // move, a duplicate) says that layer's own element (step.code), not the parent's.
    const e = was || hand.set(key, { screen: step.screen, id: step.id, before: step.before, after: step.after, labels: new Set(), said: new Set(), named: new Set() }).get(key);
    e.after = step.after; e.labels.add(step.label);
    if (step.code) e.named.add(`${step.said ?? step.label} (${step.code})`); else e.said.add(step.said ?? step.label);
  }
  for (const e of hand.values()) {
    const what = changeOf(e.before, e.after);
    if (what !== null) { lines.push(`${whereOf(e.screen)}: ${[detailLabels(e.screen, e.id, [...e.said], writtenIn(e.before || e.after)), ...e.named].filter(Boolean).join(", ")}${what ? ` (${what})` : ""}`); plain.push(`${nameOf(e.screen.file).label}: ${plainLabels(e.screen, e.id, [...e.labels])}`); }
  }
  if (!lines.length) return;
  const list = chats.get(flow), last = list.at(-1);
  if (last?.role === "edit") { last.detail = [...(last.detail ?? last.text).split("\n"), ...lines].slice(-60).join("\n"); last.text = [...last.text.split("\n"), ...plain].slice(-60).join("\n"); } // one kept before details: its text was its detail
  else list.push({ at: new Date().toISOString(), role: "edit", text: plain.slice(-60).join("\n"), detail: lines.slice(-60).join("\n") });
  if (flow === state.flow) renderChat(); else queueChatSave(flow);
}
/** What the chat says was done by hand since the model last answered, about one screen (and the file's pages). */
function editsFor(screen) {
  const lines = [];
  for (const m of [...chat()].reverse()) {
    if (m.pending) continue;
    if (m.kind === "research") continue; // a web search holds no edits and answers nothing: what was done by hand before it still goes
    if (m.role === "model") break;
    if (m.role === "edit") lines.unshift(...(m.detail ?? m.text).split("\n").map(quietCode)); // the model's words; an old note has its text only; a refused value named only (D12)
  }
  const mine = lines.filter((l) => l.includes(whereOf(screen)) || !/ · /.test(l)).join("\n").slice(-20000); // the server keeps the newest 3,000 and marks the cut (M-2); 20,000 is what it takes
  return mine ? { edits: mine } : {};
}
addEventListener("visibilitychange", () => { if (document.hidden && state.view === "editor") tellEdits(); }); // the window put away: the app may be quit

/** A message's progress, from the request it waits on: what the model read, what it is at. Drawn when its chat is the one shown. */
const progressTo = (m) => (p) => { if (takeProgress(m, p) && state.flow && chat().includes(m)) renderChat(); };
/** Only a call's warning (M-1, F6), for a call whose reads and phase its reply doesn't draw: the warning still goes on the reply. */
const warningTo = (progress) => progress && ((p) => { if (typeof p?.warning === "string") progress(p); });

// The conversation, drawn the way chats with a model have settled: what you said in a bubble on the right, with what it
// was about and what went with it; what the model said as plain text on the left, formatted (it writes Markdown); work
// in progress as one moving line with its time; what a build left as a list of its screens, each note folded under its
// screen; and the model, time and cost in a quiet line under the answer, with what can be done to it (copy, undo).
/** A note of a build is about one screen ("02-pay--default: …") or about the whole answer. It is about a screen when what
 *  comes before its colon is a file this file has (a screen or a frame), or when it says the screen was not built or not
 *  changed (a screen that has left the file since). Read as: [file, name, tag, meta] (names spec §2, §4). */
const FAILED = /^not (built|changed)(?::\s*|$)/, PLACEHOLDERS = /^(\d+) (?:stand-ins?|placeholders?)(?:\s*·\s*|$)/;
/** What Baker said before the names item, read in today's words (names review E, 2026-12-06): old chats keep their text. */
const OLD_WORDS = [[/^No such state in a \w+ flow\.?$/i, () => "This screen is no longer in the file, so it was not built."], [/^the build was stopped\.?$/i, () => "The build was stopped before this screen."],
  [/^the model left it out\.?$/i, () => "The model did not send this screen."], [/^it is not an? .+ screen\.?$/i, () => `What came back is not a screen of ${state.ds?.name || "the design system"}, so it was not kept.`],
  [/^its name is not in the form screens have \(NN-name--state\)\.?$/i, () => "Claudesign could not tell which screen it meant."]];
const FINDINGS_FOOT = "Click a finding to select its layer."; // a review answer's foot (C2 step 1, §4)
const OLD_FOOT = /^Click a finding to select its layer and get its fix as a prompt\.$/; // a review answer's foot before C2: a press no longer fills the prompt
const oldWords = (v) => { const t = String(v).trim(), hit = OLD_WORDS.find(([re]) => re.test(t)); return hit ? hit[1]() : v; };
function noteOf(note) {
  const m = /^([^:\n]{1,120}): ([\s\S]*)$/.exec(note);
  if (!m) return null;
  const [, file, text] = m, known = state.screens.some((s) => s.file === `${file}.html`) || state.pending.includes(`${file}.html`), failed = FAILED.exec(text);
  if (!known && !failed) return null;
  const sentence = (v) => { v = v.trim(); return v && v[0].toLocaleUpperCase() + v.slice(1) + (/[.!?…:]$/.test(v) ? "" : "."); };
  if (failed) return [known ? file : null, nameOf(file).label, failed[1] === "built" ? "Not built" : "Not changed", sentence(oldWords(text.slice(failed[0].length)))];
  const count = PLACEHOLDERS.exec(text), n = count ? Number(count[1]) : 0; // old chats said "stand-in": the tag is drawn from the count, the rest keeps its words
  return [file, nameOf(file).label, n ? `${n} ${n === 1 ? "placeholder" : "placeholders"}` : "", sentence(count ? text.slice(count[0].length) : text)];
}
function chatMessage(m, top) {
  const cls = ["msg", m.role, m.error && "error", m.pending && "pending"].filter(Boolean).join(" ");
  // What was done by hand: a quiet note, not a request (tellEdits). The model is told it with the next request.
  if (m.role === "edit") return h("div", { class: cls, title: "Told to the model with your next request" }, h("div", { class: "edit-head" }, icon("edit"), h("span", {}, "By hand")), h("ul", {}, ...m.text.split("\n").map((l) => h("li", {}, m.detail ? l : shownText(l))))); // an old note (no detail) has file words: its screens are drawn with names
  if (m.kind === "research") return webPages.message(m); // a web search: its block, its card (spec-web-research.md §3, §4, §6)
  if (m.role === "you") return h("div", { class: cls },
    ((m.scope && m.scope !== "Whole file") || m.files?.length || m.pages?.length || m.research?.length || m.site) && h("div", { class: "ctx" }, m.scope && m.scope !== "Whole file" && h("span", { class: "on" }, shownText(m.scope)), // what it was about, when something was selected (kept as the model reads it, drawn with names)
      ...(m.files || []).map((n) => h("span", { class: "file" }, icon("doc"), h("span", { class: "name" }, n))), ...(m.pages?.length ? webPages.pills(m.pages) : []), ...webPages.sitePills(m.site), ...webPages.researchPills(m.research)), // its web pages, after its files (§8), its site, then its answers
    h("div", { class: "bubble" }, h("p", {}, m.text)),
    m.text && kit.copyRow(m.text, notify, true));
  const parts = String(m.text || "").split("\n\n"), now = m.pending ? parts.pop() : "", said = m.pending ? parts.join("\n\n") : m.text;
  const notes = m.findings ? [] : m.notes || [], per = notes.map(noteOf).filter(Boolean), loose = notes.filter((n) => !noteOf(n));
  const show = (file) => { const it = canvas.items.find((i) => i.frame.screen.file === file + ".html"); if (it) { select(it); canvas.focus(it); } else notify("That screen is not on the canvas."); };
  const review = m.role === "model" && m.kind === "review", answered = review && !m.pending && !m.error; // a review's answer with at least one verdict (C2 step 2)
  // A build answer for an editor (C2 step 6, §2): its built screens from `built`, checked, each with its note; the screens it
  // didn't build keep today's rows, first, as their notes come; then the bar, from the first paint.
  const build = isBuild(m), built = build ? new Set(m.built) : null, noteFor = (file) => per.find((x) => x[0] && `${x[0]}.html` === file)?.[3] || "";
  const others = build ? per.filter((x) => !(x[0] && built.has(`${x[0]}.html`))) : per;
  // What a request's answer lost to code (#39), from its data: a screen's lines in its row, the rest under the answer.
  const lost = m.dropped || [], lostIn = (file) => lost.filter((d) => file && d.file === `${file}.html`), lostHere = lost.filter((d) => !others.some(([file]) => file && d.file === `${file}.html`));
  // A repair answer of this session (§4.4): its screens from the run, each with its note and the rows of what it sent; what of
  // the answer wasn't kept, in the page's words (§13.1). After a reload (no run kept) its saved notes are drawn as any answer's.
  const repair = isRepair(m);
  const el = h("div", { class: cls, ...(answered && { "data-review": "" }), ...(build && { "data-build": "" }), ...(repair && { "data-repair": "" }) },
    kit.block(m, now), // the work first, the answer its conclusion (canvas-progress-block-ux.md §2.1); running, its rows are fixed once the plan is known, so the answer under them never moves (L1)
    said && (m.error ? h("p", { class: "said" }, said) : Object.assign(markdown(said), { className: "md said" })),
    !m.pending && !m.error && m.text && !answered && kit.copyRow(m.text, notify), // a review's is in its foot (R3)
    // A review's findings: one row each (C2 step 1), its screen's own frame if the answer is from this session, else found by its file.
    m.findings?.length > 0 && ((print) => h("ul", { class: "findings", "aria-label": "Findings" }, ...m.findings.map((f) => answered ? keptRow(m, f, print)
      : findingRow({ src: m.screen ? { screen: m.screen, item: m.item, f } : { f }, key: String(f.n), review: { n: f.n, severity: f.severity, fix: f.fix, of: m.of } }, print))))(fingerprints()),
    // (Step 6's bar goes here, under the findings; nothing is drawn in its place now, and nothing below moves when it lands.)
    answered && reviewFolds(m),
    answered && h("p", { class: "review-limit" }, "This review reads the screen’s structure and sizes. It doesn’t judge how the screen looks: contrast and visual polish still need your eye."),
    repair && h("div", { class: "screens" }, ...m.repair.screens.map((s) => repairNote(m, s))),
    !repair && (others.length > 0 || build) && h("div", { class: "screens" }, ...others.map(([file, name, tag, text]) => {
      const failed = tag === "Not built" || tag === "Not changed"; // a screen a request did not change is drawn as one a build did not build
      return h("details", { class: failed ? "screen-note failed" : "screen-note" },
        h("summary", {}, h("span", { class: "dot", "aria-hidden": "true" }), h("span", { class: "name" }, name), tag && h("span", { class: "tag" }, tag), icon("chevron-right")),
        text && h("p", { class: "meta" }, text), // findings from an earlier session, and a build's notes: text only
        ...droppedNodes(lostIn(file), "screen", "note"),
        file && h("button", { type: "button", class: "quiet goto", onclick: () => show(file) }, "Show on the canvas"));
    }), ...(build ? m.built.map((file) => builtNote(m, file, noteFor(file))) : [])),
    build && fixBar(m),
    ...(repair ? [] : droppedNodes(lostHere, m.part || "screen", "meta note")), // before any other note (Canvas's review, 6)
    ...(repair ? m.repair.left : loose).map((n) => h("p", { class: "meta note" }, repair ? n : shownText(n))),
    ...(!repair && !build && m.step?.screen && answerAbout(m.step.screen) === m && refusedRow(m.step.screen) ? [h("p", { class: "meta note refused" }, refusedRow(m.step.screen))] : []), // a prompt or a Fix whose screen was then refused at a save (#39 §4)
    !m.pending && typeof m.warning === "string" && m.warning && h("p", { class: "meta note" }, m.warning), // M-1 (F6): the model may have read only part of this request; once, under its answer, as its other notes
    // Only when it has something (ux review of step 2, fault 2): an error answer with nothing spent has no empty 22 px under it.
    !m.pending && (m.meta || m.worked >= 1000 || (m.step && m.step === top) || answered || repair) && h("div", { class: "foot" },
      (m.meta || m.worked >= 1000) && kit.runNote(OLD_FOOT.test(m.meta || "") ? FINDINGS_FOOT : m.meta, { worked: m.worked, steps: m.steps?.length > 0 }), h("span", { class: "spacer" }),
      answered && h("span", { class: "review-age", title: "The screen has changed since this review. Review it again to check it as it is now.", hidden: true }, "Out of date"),
      // An applied change can be taken back from here while it is still the latest step.
      m.step && m.step === top && h("button", { type: "button", class: "quiet", onclick: () => { cancelAbs(); undo(); } }, "Undo"), // a pending Absolute press is cancelled, the step still undone
      repair && repairUndo(m),
      // A review copies whole, so its button is at its end, still next to what it copies (R3; owner, 2026-12-12, "follow your pick").
      answered && h("button", { type: "button", class: "quiet act", title: "Copy this answer", "aria-label": "Copy this answer", onclick: async () => {
        try { await navigator.clipboard.writeText(reviewCopy(m)); notify("Copied."); } catch { notify("It could not be copied here: select the text and press ⌘C."); } } }, icon("copy"))));
  if (answered) { answerOf.set(el, m); paintAge(el, fingerprints()); }
  if (repair) repairOf.set(el, m);
  return el;
}
/** A review answer's row, kept for the answer: renderChat draws every message anew, and a Fix at work must stay the button
 *  its busy state is on (whileBusy holds that element). Its state is painted again each time. */
const keptRows = new WeakMap(); // answer → Map(n → li)
function keptRow(m, f, print) {
  const rows = keptRows.get(m) || keptRows.set(m, new Map()).get(m), was = rows.get(f.n);
  if (was) { paintRow(was, print); return was; }
  const li = findingRow({ src: m.screen ? { screen: m.screen, item: m.item, f } : { f }, key: String(f.n), review: { n: f.n, severity: f.severity, fix: f.fix, of: m.of }, answer: m }, print);
  rows.set(f.n, li);
  return li;
}
// ── A build answer's screens and its bar (C2 step 6; canvas-c2-step6-ux.md §1–§3, the decisions note) ──
// Each screen the answer built is checked in it from its primary frame, the first of its frames in canvas order, whichever frame
// is selected (C6). Its rows are the check's (checkFound: Design's keys, groups, order and words), with a memory of their own per
// answer and screen: a finding no longer found is drawn fixed in its place with its last words, a new one goes at the end of the
// screen's list (L1). Kept for the session (renderChat draws every message anew); findings are never saved. A viewer and a
// shared link have no check runs: their build answer is drawn as before (§1).
const builtMemo = new WeakMap(); // answer → Map(file → { rows: [{ key, words, layer, named, group, part, f, fixed }], checked, open })
const BUILT_ROWS = 12, FIX_SCREENS = 8, FIX_FINDINGS = 30; // a screen's rows before "and {n} more" (§2.1); what one Fix all sends (§4.2, the server's caps)
const counted = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const isBuild = (m) => m.role === "model" && m.kind === "build" && m.built?.length > 0 && !m.pending && !m.error && !looking();
const primaryOf = (screen) => canvas.items.find((it) => it.frame.screen === screen) || null;
const waitingFor = new WeakSet(); // frames whose first answer a build answer waits for (layoutSettled)
/** Where a press from the chat opens Design (P3, the owner, 2026-12-12): Position for pinned and overlap, the Layout part for
 *  another layout kind; a system's finding has none (it opens at "Design system"). */
const partFor = (f) => (FIT_GROUPS[f.kind] ? "" : f.kind === "pinned" || f.kind === "overlap" ? "Position" : "Layout");
/** One built screen as the answer shows it now: { file, gone } | { file, screen, item, checking, rows, n, p, failed, away },
 *  rows as drawn (fixed ones in their place), n its open findings to fix, p its open placeholders (listed, never counted). */
function builtState(m, file) {
  if (heldOf(file)) return { file, held: true, rows: [], n: 0, p: 0 }; // Shell's held screen: not in state.screens, no document, nothing measured (#39 §7)
  const screen = state.screens.find((s) => s.file === file);
  if (!screen) return { file, gone: true };
  const memos = builtMemo.get(m) || builtMemo.set(m, new Map()).get(m), memo = memos.get(file) || memos.set(file, { rows: [], checked: false, open: false }).get(file);
  const item = primaryOf(screen), frame = item?.frame, found = checkFound(screen, item);
  // Its first answer: a frame's layout answered or failed once; a screen whose page isn't open is checked by its fit alone (§2.1).
  const answered = !frame || Array.isArray(frame.layout) || !!frame.layoutFailed;
  if (found && answered) memo.checked = true;
  if (!memo.checked) {
    if (frame && !waitingFor.has(frame)) { waitingFor.add(frame); layoutSettled(frame).then(() => paintBuilds()); }
    return { file, screen, item, checking: true, rows: [], n: 0, p: 0 };
  }
  if (found && answered) { // a frame made anew (a page or theme shown again) that hasn't answered yet keeps the rows as they were
    const fresh = [];
    for (const row of memo.rows) { const o = found.open.get(row.key); row.fixed = !o || o.gone; if (!row.fixed) Object.assign(row, { words: o.words, f: o.f }); }
    for (const [key, o] of found.open) if (!o.gone && !memo.rows.some((r) => r.key === key)) fresh.push({ key, words: o.words, f: o.f, group: o.group, fixed: false, part: partFor(o.f),
      layer: o.group === "layout" ? found.layoutId(o.f) : found.layerId(o.f), named: o.group === "layout" ? !!o.f.el : o.f.kind !== "style" }); // never a new row for a layer already gone (F7)
    const order = Object.keys(FIT_GROUPS);
    memo.rows.push(...fresh.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))); // the first answer in Design's order; later ones at the end
  } else if (found) for (const row of memo.rows) if (row.group !== "layout") { const o = found.open.get(row.key); row.fixed = !o || o.gone; if (!row.fixed) Object.assign(row, { words: o.words, f: o.f }); }
  const live = memo.rows.filter((r) => !r.fixed);
  return { file, screen, item, checking: false, rows: memo.rows, n: live.filter((r) => r.group !== "placeholder").length, p: live.filter((r) => r.group === "placeholder").length, failed: !!frame?.layoutFailed, away: !frame };
}
/** A built screen's row in the chat (§2.1): closed by default, open or closed kept per answer and screen (L5); the tag's slot is
 *  kept when it is empty, so a count arriving never moves the name (L1). */
function builtNote(m, file, note) {
  const memo = () => builtMemo.get(m)?.get(file);
  const det = h("details", { class: "screen-note built", "data-file": file, ontoggle: (e) => { const o = memo(); if (o) o.open = e.currentTarget.open; } },
    h("summary", {}, h("span", { class: "dot", "aria-hidden": "true" }), h("span", { class: "name" }, nameOf(file).label), h("span", { class: "tag" }), icon("chevron-right")));
  builtNotes.set(det, { m, file, note });
  paintBuiltNote(det, builtState(m, file));
  det.open = !!memo()?.open;
  return det;
}
const builtNotes = new WeakMap(); // details → { m, file, note }
const builtSig = new WeakMap(); // details → what its body shows, so an answer that changes none of it draws nothing
/** The row's dot, tag and body as its screen stands now, in place: the keyboard stays on what it was on (a finding's row by its
 *  key, "Show on the canvas"), as Design's redraw keeps it (redrawCheck). */
function paintBuiltNote(det, st) {
  const { m, file, note, repair } = builtNotes.get(det), summary = det.firstElementChild, dot = summary.querySelector(".dot"), tag = summary.querySelector(".tag");
  // Green only when measured with nothing open: a failed run with nothing open is drawn as not known yet (ux review of part a, fault 2).
  // So is a built screen on a page that isn't open with nothing open: its layout isn't measured there (ux review of part b, §14.8).
  const unknown = st.checking || st.held || (st.failed && !st.n) || (!repair && st.away && !st.n);
  dot.className = `dot${st.gone ? " gone" : unknown ? " checking" : st.n ? " open" : ""}`;
  tag.textContent = st.held ? "Not opened" : st.gone || unknown ? "" : st.n ? `${st.n} to fix` : st.p ? counted(st.p, "placeholder") : st.rows.length ? "Fixed" : ""; // held: in the tag's place and size (#39 §7, L1)
  const shown = st.gone || st.held ? null : st.rows.slice(0, BUILT_ROWS); // a held screen's rows are folded and not counted
  const refusedNote = !st.gone && !st.held && answerAbout(st.screen) === m ? refusedRow(st.screen) : ""; // its screen refused at a save: said in its row, live (#39 §4)
  const sig = JSON.stringify([!!st.gone, !!st.checking, shown?.map((r) => [r.key, r.words, r.fixed]), st.rows?.length, !!st.failed, !!st.away, !!st.held, refusedNote]);
  if (builtSig.get(det) === sig) return;
  builtSig.set(det, sig);
  const had = document.activeElement, mine = det.contains(had) && had !== summary, ring = mine && had.matches(":focus-visible");
  const key = mine ? had.closest("[data-finding]")?.dataset.finding : null, onGoto = mine && had.matches(".goto");
  const print = fingerprints();
  const rowOf = (r) => findingRow({ key: r.key, words: r.words, ...(r.fixed ? { fixed: true, src: { screen: st.screen, item: st.item, check: true, part: r.part, f: { layer: r.layer, named: r.named } } } : { src: { screen: st.screen, item: st.item, part: r.part, f: r.f } }) }, print);
  const show = () => { const it = st.item && canvas.items.includes(st.item) ? st.item : st.screen ? primaryOf(st.screen) : st.held ? canvas.items.find((i) => i.held && i.frame.screen.file === st.file) : null; if (it) { select(it); canvas.focus(it); } else notify("That screen is not on the canvas."); }; // a held screen's row: its place (#39 §7)
  det.replaceChildren(...[summary,
    note && !st.gone ? h("p", { class: "meta" }, note) : null,
    !repair && !st.gone && m.taken?.includes(file) ? h("p", { class: "note" }, builtWords("code-taken")) : null, // F: built with code taken out, after its note (§4.5)
    ...(repair?.extra || []).map((t) => h("p", { class: "note" }, t)), // what of its answer wasn't kept (§13.1)
    refusedNote ? h("p", { class: "note" }, refusedNote) : null,
    st.held ? h("p", { class: "note" }, "It holds code. Take the code out on the canvas to see it.") : null,
    st.gone ? h("p", { class: "meta" }, "This screen isn’t in this file any more.") : null,
    shown?.length ? h("ul", { class: "findings", "aria-label": `Findings on ${nameOf(file).label}` }, ...shown.map(rowOf)) : null,
    st.rows?.length > BUILT_ROWS ? h("p", { class: "note" }, `and ${st.rows.length - BUILT_ROWS} more`) : null,
    st.failed ? h("p", { class: "note" }, "The layout couldn’t be measured this time.") : null,
    st.away && !st.checking ? h("p", { class: "note" }, "Its layout is checked once its page is open.") : null,
    st.gone ? null : h("button", { type: "button", class: "quiet goto", onclick: show }, "Show on the canvas")].filter(Boolean));
  const to = key ? [...det.querySelectorAll("[data-finding]")].find((r) => r.dataset.finding === key)?.firstElementChild : onGoto ? det.querySelector(".goto") : null;
  if (to) to.focus({ preventScroll: true, focusVisible: ring });
}
/** The bar under a build answer's screens (§3, §3.1): its status line and Fix all, drawn from the first paint in
 *  every state, so a state changing changes words only (L1). Fix all keeps its label (F11); off is aria-disabled with why in its
 *  tooltip, so the keyboard stays on it (F7). */
function fixBar(m) {
  const kept = barOf.get(m);
  if (kept) { paintFixBar(kept); return kept; } // renderChat draws every message anew: a Fix all at work stays the button its busy state is on
  const status = h("p", { class: "fix-status" }), ready = h("span", { class: "fix-ready" });
  const button = h("button", { type: "button", class: "quiet fix-all", onclick: (e) => fixAll(m, e.currentTarget), onkeydown: (e) => { if (e.code === "Space") e.stopPropagation(); } }, "Fix all"); // Space is the button's (C5)
  const bar = h("div", { class: "fix-bar" }, status, ready, button);
  fixBars.set(bar, m); barOf.set(m, bar);
  paintFixBar(bar);
  return bar;
}
const fixBars = new WeakMap(), barOf = new WeakMap(); // .fix-bar → its answer; answer → its bar

// ── Fix all's findings (contract §1: Model's contract-item7-repair.md, amended by the /api/repair route, which is the truth) ──
// One object per finding, plain data with no words: where it is (its layer's data-layer, and the path below it), what it is
// (a code the server's REPAIR_SAYS knows) and what was measured. Its id is FNV-1a of screen|code|layer|sub|other.layer|other.sub
// in 8 base-36 characters: no figure in it, so a fault that moves keeps its id; a new layer is a new fault. A hand style's property
// and an unknown class's name follow, so each open row is one finding (ux review of part b, §14.9): margin and padding on one layer
// are two, and its measured carries both property and value so the model can tell them apart.
const REPAIR_LAYER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, SUB_TAG = /^[a-z][a-z0-9-]{0,20}$/, REPAIR_COMPONENT = /^[A-Za-z][A-Za-z0-9 _.-]{0,60}$/;
const REPAIR_WORDS = { side: ["left", "right", "both"], edge: ["top", "bottom"], axis: ["x", "y"], in: ["list", "screen"] }; // the words a value may be, as the server takes them
const findingId = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36).padStart(8, "0"); }; // hashId's FNV-1a, 8 characters
/** Where an element is for the server: the nearest data-layer at or above it inside the screen's root ("" for the root), and the
 *  path down to it, tag:index among same-tag siblings. A step the server can't read ends the path: the finding is on its parent. */
function placeOf(screen, el) {
  const root = rootOf(screen);
  if (!el || !root || !root.contains(el)) return { layer: "", sub: "" };
  const down = [];
  let at = el;
  for (; at && !REPAIR_LAYER.test(at.getAttribute(LAYER) || ""); at = at === root ? null : at.parentElement) down.unshift(at);
  const steps = [];
  for (const n of down) {
    if (n === root) continue; // the root without a layer of its own is "", the path starts under it
    const i = [...n.parentElement.children].filter((c) => c.localName === n.localName).indexOf(n);
    if (!SUB_TAG.test(n.localName) || i > 999 || steps.length > 30) break;
    steps.push(`${n.localName}:${i}`);
  }
  return { layer: at ? at.getAttribute(LAYER) : "", sub: steps.join("/") };
}
/** The system's component an element is or is in, by its own name, or "" (D1: read from the system, never a class). */
const componentByClass = (cls) => { const c = (state.ds?.components || []).find((x) => x.rootClass === cls); return c && REPAIR_COMPONENT.test(c.name || "") ? c.name : ""; };
function componentOf(el) {
  const list = state.ds?.components || [];
  for (let at = el; at?.nodeType === 1; at = at.parentElement) { const c = list.find((x) => x.rootClass && at.classList.contains(x.rootClass)); if (c) return REPAIR_COMPONENT.test(c.name || "") ? c.name : ""; }
  return "";
}
/** measured or expected as the server takes them: at most 6 values, each a finite number, a listed word, a short string or a short
 *  list of class names; anything else left out, so one odd value never refuses the whole request. */
function flatValues(o) {
  const out = {};
  for (const [k, v] of Object.entries(o || {})) {
    if (Object.keys(out).length >= 6 || !/^[a-z]{1,12}$/i.test(k) || v == null) continue;
    if (typeof v === "number") { if (Number.isFinite(v) && Math.abs(v) <= 1e6) out[k] = Math.round(v * 100) / 100; }
    else if (Object.hasOwn(REPAIR_WORDS, k)) { if (REPAIR_WORDS[k].includes(v)) out[k] = v; }
    else if (typeof v === "string") { if (v && v.length <= 80 && !/[\u0000-\u001f<>]/.test(v)) out[k] = v; }
    else if (Array.isArray(v) && v.length && v.length <= 12 && v.every((p) => typeof p === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(p))) out[k] = v;
  }
  return out;
}
/** A part finding's parts, as fit.js names them in its text ("(.ico, .label)"): read from the system's stylesheet (V3). */
const partsIn = (text) => { const m = /\(((?:\.[A-Za-z0-9_-]+)(?:, \.[A-Za-z0-9_-]+)*)\)/.exec(text || ""); return m ? m[1].split(", ").map((p) => p.slice(1)).slice(0, 12) : []; };
/** A check finding (fit.js's or layout.js's) as the contract's object, or null for what isn't a fault (a placeholder). A picture,
 *  an icon or a video put straight in (the page's part-loose) goes as the server's part-tag, with its tag: the same fault. */
function findingObject(screen, f) {
  const system = !!state.ds && state.ds.id !== "plain", fresh = (el) => (el && screen.doc.contains(el) ? el : null);
  let kind, code, el, measured = {}, expected = {}, other = null, component;
  if (!FIT_GROUPS[f.kind]) {
    kind = "geometry"; code = f.kind; el = fresh(f.el) || layerById(screen, f.layer);
    const { margin, ...detail } = f.detail || {};
    measured = flatValues({ value: f.measured, ...detail });
    expected = flatValues({ value: f.allowed, ...(system && { margin }) }); // no system: a margin is never said (P4, V3)
    if (f.otherPath !== undefined) { const o = fresh(f.other) || layerById(screen, f.otherLayer); if (o) other = { ...placeOf(screen, o), component: componentOf(o) }; }
    component = componentOf(el);
  } else if (f.kind === "part") {
    const c = toCheck(f);
    kind = "part"; el = f.el; code = c.code === "part-loose" ? "part-tag" : c.code; component = componentByClass(f.owner);
    if (code !== "part-text") measured = { tag: f.el === f.ownerEl ? "svg" : f.el.localName };
    const parts = partsIn(f.text);
    if (parts.length) expected = { parts };
  } else if (f.kind === "class") { kind = "class"; code = "class-unknown"; el = f.el; measured = flatValues({ class: f.code }); component = componentOf(el); }
  else if (f.kind === "style" || f.kind === "colour" || f.kind === "size") {
    kind = "style"; code = { style: "style-element", colour: "style-colour", size: "style-size" }[f.kind]; el = f.el; component = componentOf(el);
    const at = String(f.code || "").indexOf(": ");
    if (at > 0) measured = flatValues({ property: f.code.slice(0, at), value: f.code.slice(at + 2) });
  } else return null;
  const at = placeOf(screen, el), colon = String(f.code || "").indexOf(": ");
  const what = kind === "style" && colon > 0 ? f.code.slice(0, colon) : kind === "class" ? String(f.code || "") : "";
  return { id: findingId([screen.file, code, at.layer, at.sub, other?.layer ?? "", other?.sub ?? "", ...(what ? [what] : [])].join("|")), kind, code, layer: at.layer, sub: at.sub, component, other, measured, expected: Object.keys(expected).length ? expected : null };
}
// Taken once per finding, while its elements are the screen's: a layout answer's elements go stale after an edit until the next
// answer, and the id must not change meanwhile (a sent finding would read as unsent).
const findingObjects = new WeakMap(); // check finding → its object (or null)
const objectOf = (screen, f) => (findingObjects.has(f) ? findingObjects.get(f) : findingObjects.set(f, findingObject(screen, f)).get(f));

// ── Sent and unsent (contract §1, decided by the owner 2026-12-07; spec §4.4) ──
// What each repair answer sent, by finding id: this session, per screen the model answered, with that screen's step (null when it
// changed nothing); an undo of the step un-sends its ids, a redo sends them again. After a reload, the saved `sent` stands.
const repairRuns = new WeakMap(); // repair answer → [{ ids, step, history, stood }]
function stands(run) {
  if (!run.step) return true; // answered and left as it was: sent
  if (state.history !== run.history) return run.stood; // another file's history: as it last stood
  const i = state.history.indexOf(run.step);
  return (run.stood = i >= 0 && i < state.done); // gone from the history: undone, then written over
}
const sentOf = (m) => { const runs = repairRuns.get(m); return runs ? [...new Set(runs.flatMap((r) => (stands(r) ? r.ids : [])))] : m.sent || []; };
const sentIds = () => new Set((state.flow ? chat() : []).filter((m) => m.role === "model" && m.kind === "repair").flatMap(sentOf));

/** What a press would send now (§4.2): the screens with unsent findings to fix, the first 8 in the answer's order, at most 30
 *  findings on each, in their list order. A screen with more than one top layer can't be sent (it has no fragment): its screens are
 *  `stuck` (§14.4). Also what all the presses would send (`total`), the open findings already sent (`sentOpen`), and whether any of
 *  these screens' findings was sent, open or fixed since (`anySent`), for the status line (§14.3). */
function fixAllSends(list, sent) {
  const screens = [];
  let stuck = 0, total = 0, sentOpen = 0, anySent = false;
  for (const st of list) {
    if (st.gone || st.checking || st.held || modelKept(st.screen)) continue; // a screen that holds code is never given to a model (D12, #39 §7)
    if (!rootOf(st.screen)) { if (st.n) stuck++; continue; }
    const seen = new Set(), findings = [];
    for (const r of st.rows) {
      if (r.group === "placeholder") continue;
      const o = objectOf(st.screen, r.f);
      if (!o) continue;
      if (sent.has(o.id)) { anySent = true; if (!r.fixed) sentOpen++; continue; }
      if (!r.fixed && !seen.has(o.id)) { seen.add(o.id); findings.push({ o, row: r }); }
    }
    total += findings.length;
    if (findings.length) screens.push({ screen: st.screen, findings: findings.slice(0, FIX_FINDINGS), over: findings.length > FIX_FINDINGS });
  }
  const go = screens.slice(0, FIX_SCREENS);
  return { m: go.length, n: go.reduce((sum, x) => sum + x.findings.length, 0), screens: go, more: screens.length > FIX_SCREENS, with: screens.length, capped: go.some((x) => x.over), stuck, total, sentOpen, anySent };
}
/** §14.4's two sentences about the screens a press can't send, or "". */
const stuckWords = (k) => (k ? `${k === 1 ? "1 screen can’t" : `${k} screens can’t`} go to the model. ${k === 1 ? "It has" : "Each has"} more than one layer at the top of the screen.` : "");
function paintFixBar(bar) {
  const m = fixBars.get(bar), [status, ready, button] = bar.children;
  const list = m.built.map((file) => builtState(m, file)), all = list.filter((st) => !st.gone), here = all.filter((st) => !st.held); // a held screen is left out (#39 §7)
  const N = here.reduce((sum, st) => sum + st.n, 0), M = here.filter((st) => st.n > 0).length, send = fixAllSends(here, sentIds());
  const failed = here.filter((st) => !st.checking && st.failed).length, away = here.filter((st) => !st.checking && st.away && !st.n).length;
  const model = (state.models || []).find((x) => x.id === state.model), on = chosen(state.model), off = OFF.includes(on.status); // the reason the chosen model carries (MS-3), never one picked here
  const checking = here.some((st) => st.checking);
  let line, why = "";
  if (!here.length && all.length) why = line = `Take the code out of “${nameOf(all[0].file).label}” first.`; // all that was left is held (#39 §7)
  else if (!here.length) why = line = "None of these screens is in the file any more.";
  else if (bar.sending) line = `Fixing ${counted(bar.sending.n, "thing")} on ${counted(bar.sending.m, "screen")}…`; // its own run: whileBusy holds the button
  else if (checking) { line = `Checking ${counted(here.length, "screen")}…`; why = "Checking the screens…"; }
  else if (!N && failed) why = line = `Nothing found to fix, but ${failed === 1 ? "1 screen’s layout" : `${failed} screens’ layouts`} couldn’t be measured.`; // never "passes" unmeasured (ux review of part a, fault 2)
  else if (!N && away) why = line = `Nothing found to fix yet. ${away === 1 ? "1 screen’s layout is" : `${away} screens’ layouts are`} checked once ${away === 1 ? "its" : "their"} page is open.`; // nor a screen whose page isn't open (§14.8)
  else if (!N) { line = "Every screen passes the check."; why = "Nothing to fix: every screen passes the check."; }
  else if (!send.n) { // nothing a press could send: all sent, or on screens that can't be sent (§14.4)
    const by = `Fix ${send.stuck === 1 ? "it" : "them"} by hand.`;
    if (send.stuck && !send.anySent) { line = `${counted(N, "thing")} to fix by hand.`; why = `${stuckWords(send.stuck)} ${by}`; }
    else { line = `${counted(N, "thing")} left to fix by hand.`; why = `Sent to the model once already: what is left is yours to fix by hand.${send.stuck ? ` ${stuckWords(send.stuck)} ${by}` : ""}`; }
  } else {
    // Some already sent: how many of them can still go (§14.3); else §3.1's line, past 8 screens §13.4's.
    line = send.sentOpen ? `${counted(N, "thing")} to fix on ${counted(M, "screen")}. ${send.total} of them can still go to the model${send.more ? `, ${FIX_SCREENS} screens at a time` : ""}.`
      : `${counted(N, "thing")} to fix on ${counted(M, "screen")}. Fix them by hand, or ${send.more ? `${FIX_SCREENS} screens at a time` : "all at once"} with the model.`;
    why = requestRunning() ? wordsFor("busy-here").todo : modelState()?.busy ? sayFor("busy") : off ? sayFor(on.reason, { name: model?.name }) : "";
  }
  if (status.textContent !== line) { status.textContent = line; status.title = line; } // the whole, when it's cut (V2)
  const waiting = !!send.n && !checking && !bar.sending; // a press would send, but for the model or a request
  ready.textContent = waiting && off ? wordsFor(on.reason, { name: model?.name }).line || "" : ""; // the model's reason, beside Fix all (M2)
  if (button.getAttribute("aria-busy") !== "true") { // busy: whileBusy holds it
    if (why || !send.n || bar.sending) button.setAttribute("aria-disabled", "true"); else button.removeAttribute("aria-disabled");
    const usual = "Fix them all at once with the model, as one step a screen you can undo"; // §13.4: past 8 screens, and past 30 on one
    button.title = why || (send.more ? `Sends the first ${FIX_SCREENS} of ${send.with} screens to the model, as one undo step a screen. When it’s done, press again for the rest.` : send.capped || send.stuck ? `${usual}.` : usual) + (send.capped ? ` At most ${FIX_FINDINGS} things on a screen go each time.` : "") + (send.stuck ? ` ${stuckWords(send.stuck)}` : ""); // §14.4: what it can't send
    // Its name counts what a press would send, only when that is something (ux ruling 5): else "Fix all", the reason in its title.
    if (send.n) button.setAttribute("aria-label", `Fix ${counted(send.n, "finding")} on ${counted(send.m, "screen")} with the model`); else button.removeAttribute("aria-label");
  }
}

// ── Fix all's run (§4.2–§4.4): one request to /api/repair, the answer applied one step a screen ──
/** Fix all's press: what is unsent now, at most 8 screens and 30 findings each. The press is the ask (M1): no dialog. */
async function fixAll(m, button) {
  if (button.getAttribute("aria-disabled") === "true" || button.getAttribute("aria-busy") === "true" || requestRunning()) return; // why is in its tooltip
  const bar = button.closest(".fix-bar"), here = m.built.map((file) => builtState(m, file)).filter((st) => !st.gone), send = fixAllSends(here, sentIds());
  if (!send.n) return;
  const held = document.activeElement === button, ring = held && button.matches(":focus-visible");
  // The keyboard stays on Fix all through the run (§6, §14.1): busy is aria-disabled, as its off states are, never `disabled`,
  // which takes the focus away; a second press is refused by aria-busy above.
  await whileBusy(button, () => { button.disabled = false; button.setAttribute("aria-disabled", "true"); return runRepair(bar, send); });
  paintBuilds(); // the bar as it stands after the run: off for what was sent, on again for what wasn't
  // The answer drawn anew: the keyboard goes back to its Fix all, ring kept (F2), unless it went somewhere else meanwhile.
  const again = barOf.get(m)?.querySelector(".fix-all");
  if (held && again?.isConnected && (!document.activeElement || document.activeElement === document.body || document.activeElement === again)) again.focus({ preventScroll: true, focusVisible: ring });
}
/** A reason as a sentence: runs of spaces made one, trimmed, a capital first, and a full stop only when it doesn't already end in
 *  . ! ? or “…”. A reason that is empty or isn't a string gives "" (W3). */
const asSentence = (v) => { const t = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : ""; return t && capital(/…$/.test(t) ? t : stopped(t)); };
/** A failure as a lead and its reason, one space between; with no reason, the lead alone (PLAN.md “How a refusal is worded”;
 *  shell-failure-sentences-location-spec.md §1.1). The one join rule: the dashboard, newflow and delete-system are handed it. */
const withReason = (lead, why) => { const r = asSentence(why); return r ? `${lead} ${r}` : lead; };
/** A screen the model answered and left as it was (spec §13.2, §13.3): the server's own two notes in the page's words, recognised
 *  by their text (’ and ' alike) until the screen carries its `why` ("too-large" | "none-kept"; Model's later commit), which then
 *  picks the same two lines; any other note is the model's; none, the page says so (W3). */
const SERVER_NOTES = { "Not changed: the model's answer for it was larger than Claudesign takes for one screen": "Not changed. The model’s answer for it was larger than Claudesign takes for one screen.",
  "Not changed: Claudesign couldn't keep the model's changes to it": "Not changed. Claudesign couldn’t keep any of the model’s changes to it." };
const notChanged = (note) => { const t = String(note || "").replace(/\s+/g, " ").trim(); return !t ? "Not changed. The model didn’t say why." : SERVER_NOTES[t.replace(/’/g, "'").replace(/\.$/, "")] || `Not changed. ${asSentence(t)}`; };
/** What of the answer wasn't kept, by screen (§13.1), as the list the server will send ({ file, layer, why }; Model's later commit):
 *  until then each of its left lines gives an entry with no layer and no reason, its screen by the line's lead, else the answer's.
 *  Never its words. When the list lands, this reads it and the rows draw §13.1's lines from `why`. */
function droppedOf(out, files) {
  return (Array.isArray(out.left) ? out.left : []).filter((v) => typeof v === "string" && v.trim()).slice(0, 40)
    .map((line) => ({ file: files.find((f) => line.startsWith(`${f.replace(/\.html$/, "").slice(0, 80)}: `)) || "", layer: "", why: "" }));
}
async function runRepair(bar, send) {
  const flow = state.flow, ctl = new AbortController(), { n, m: count } = send;
  // Each screen's fragment as sent, kept to tell a hand edit made while the model works (§4.2).
  const sent = send.screens.map(({ screen, findings }) => ({ screen, html: rootOf(screen).outerHTML, findings }));
  const names = sent.map((s) => nameOf(s.screen.file).label);
  let seat; bar.sending = { n, m: count }; // the composer's seat, taken first thing in the try
  // One call: every screen's step at work together (canvas-progress-block-ux.md §2.8), in the message as it is said, so its first
  // draw has them (header “Fixing {m} screens”); set after, they waited for a redraw that a held answer never brought.
  const reply = say({ role: "model", kind: "repair", text: `Fixing ${counted(n, "thing")} on ${counted(count, "screen")}…`, pending: true, since: Date.now(), stop: () => ctl.abort(), // no Stop in it: the composer's stops it (§4.3)
    steps: names.map((label) => ({ kind: "change", label: `Fix ${label}`, status: "active" })) });
  paintFixBar(bar);
  const done = (fields) => { settleSteps(reply.steps, "it was stopped before this"); Object.assign(reply, { pending: false, stop: null, worked: Date.now() - reply.since }, fields); if (state.flow === flow) renderChat(); else queueChatSave(flow); }; // a file not shown keeps its answer (as a build's); a step still at work was stopped
  // The refusal rule: a lead naming what wasn't fixed, then the reason as its own sentence (§4.4). Each screen's step says it too.
  const fail = (why, meta = "") => (reply.steps.forEach((st) => { if (st.status === "active") Object.assign(st, { status: "failed", reason: why }); }), done({ text: `${sent.length === 1 ? `“${names[0]}” wasn’t fixed.` : `${sent.length} screens weren’t fixed.`} ${why}`, error: true, ...(meta && { meta }) }));
  try {
    seat = holdComposer(); paintFixBar(bar); renderPrompt();
    const talk = conversation(13); // as a screen's (Q3; M-5, owner's yes), one more than the server keeps (M-2)
    const res = await post("/api/repair", { flow, screens: sent.map((s) => ({ file: s.screen.file, html: s.html, findings: s.findings.map((x) => x.o) })), ...(talk.length && { conversation: talk }) }, ctl.signal, progressTo(reply));
    // A 413 can only be too much markup (the page keeps to the counts): the page's words; the server's go to the log (§14.5).
    if (res.status === 413) { await refusal(res); return fail(sent.length === 1 ? "It’s larger than Claudesign can send to the model in one request. Fix its findings by hand." : "Together they’re larger than Claudesign can send to the model in one request. Fix some by hand first."); }
    if (!res.ok) return fail(stopped(await refusal(res)));
    const out = await res.json(), meta = usedBy(out);
    reply.cost = out.costUsd || 0;
    const runs = [], screens = [], files = sent.map((s) => s.screen.file), dropped = droppedOf(out, files);
    let changed = 0;
    for (const [j, s] of sent.entries()) {
      const a = (out.screens || []).find((x) => x && x.file === s.screen.file), ids = s.findings.map((x) => x.o.id), file = s.screen.file;
      const rows = s.findings.map(({ o, row }) => ({ id: o.id, key: row.key, words: row.words, layer: row.layer, named: row.named, part: row.part, group: row.group, f: row.f, fixed: false }));
      let kept = false; // whether the page applied any of it: under a "Not changed." note, of any case, there is no "Not all…" line (§14.6)
      const note = (() => {
        // Closed (or closed and opened again: its screens are new), then changed by hand, then left out: none is sent. The file and
        // the screen are tested first, so every screen of a closed file reads so, one the model left out included (§13.2, §14.7).
        if (state.flow !== flow || (!state.screens.includes(s.screen) && state.screens.some((x) => x.file === file))) return "Not changed. The file was closed while the model was working.";
        if (!state.screens.includes(s.screen) || rootOf(s.screen)?.outerHTML !== s.html) return "Not changed. The screen changed while the model was working."; // not sent
        if (!a?.answered) return "Not changed. The model didn’t send this screen back."; // not sent: Fix all stays on for it
        if (a.status !== "changed") { runs.push({ ids, step: null }); return notChanged(a.note); }
        let did = 0, left = [];
        if (a.changes?.length) ({ n: did, left } = applyChanges(s.screen, a.changes, "Fix all")); // one group: one step to undo (contract §6)
        else { try { did = replace(s.screen, rootOf(s.screen), vet(s.screen, a.html), "Fix all", null, undefined, "model") ? 1 : 0; } catch (e) { left = [e.message]; } } // the selection stays the designer's (C6)
        if (left.length) logToBaker("repair vet", `${file}: ${left.join("; ")}`.slice(0, 2000));
        if (!did) { runs.push({ ids, step: null }); return left.length ? SERVER_NOTES["Not changed: Claudesign couldn't keep the model's changes to it"] : notChanged(a.note); } // answered: sent, whatever vet made of it; vet's reason names code (W1, §13.1): it goes to the log
        changed++; kept = true;
        runs.push({ ids, step: state.history[state.done - 1], history: state.history, stood: true });
        if (left.length) dropped.push({ file, layer: "", why: "" }); // some of its changes refused by vet: said as what wasn't kept (§13.1), never its code
        return a.note ? asSentence(a.note) : "";
      })();
      screens.push({ file, screen: s.screen, note, rows, open: false, kept });
      Object.assign(reply.steps[j], kept ? { status: "done" } : { status: "failed", reason: note || NO_CHANGE }); // its step, from the answer for its screen
    }
    repairRuns.set(reply, runs);
    // What wasn't kept, once per screen in its row, once for the rest at the answer's level (§13.1, the interim): `left` itself is
    // the log's (post() and refusal() put requests there), never shown.
    for (const sc of screens) sc.extra = sc.kept && dropped.some((d) => d.file === sc.file) ? ["Not all of the model’s answer for this screen was kept."] : [];
    reply.unsaved = new Set(runs.filter((r) => r.step).map((r) => r.step.screen)); // its chat waits for them to be written
    reply.repair = { screens, left: dropped.some((d) => !d.file) ? ["Not all of the model’s answer was kept."] : [], steps: runs.map((r) => r.step).filter(Boolean) };
    if (out.left?.length) logToBaker("repair left", out.left.join("\n").slice(0, 4000));
    // Its notes, kept with the chat and told to the model with the next request: each screen's.
    const notes = screens.filter((s) => s.note).map((s) => `${s.file.replace(/\.html$/, "")}: ${s.note}`);
    done({ text: String(out.summary || "").trim() || `Changed ${changed} of ${counted(sent.length, "screen")}.`, meta, ...(notes.length && { notes }) });
  } catch (e) {
    if (e.name === "AbortError") done({ text: sayFor("stopped"), error: true }); else fail(LOST); // nothing sent in either
  } finally {
    freeComposer(seat); bar.sending = null;
    renderPrompt();
  }
}
const isRepair = (m) => m.role === "model" && m.kind === "repair" && !!m.repair && !m.pending && !m.error && !looking();
/** A screen of a repair answer (§4.4): closed, its tag live ("Fixed" once none of what it sent is found, else "{n} to fix"), its
 *  note, then the rows of what it sent, fixed when the check no longer finds them. Drawn by the build answer's paint. */
function repairNote(m, s) {
  const det = h("details", { class: "screen-note built", "data-file": s.file, ontoggle: (e) => { s.open = e.currentTarget.open; } },
    h("summary", {}, h("span", { class: "dot", "aria-hidden": "true" }), h("span", { class: "name" }, nameOf(s.file).label), h("span", { class: "tag" }), icon("chevron-right")));
  builtNotes.set(det, { m, file: s.file, note: s.note, repair: s });
  paintBuiltNote(det, repairState(s));
  det.open = s.open;
  return det;
}
/** A repair answer's screen as it stands now: what it sent, each row open while the check still finds its id. A check not yet
 *  answered (the system's rules unread, a frame drawn anew) leaves the rows as they were. */
function repairState(s) {
  if (heldOf(s.file)) return { file: s.file, held: true, rows: [], n: 0, p: 0 }; // as builtState (#39 §7)
  const screen = state.screens.includes(s.screen) ? s.screen : state.screens.find((x) => x.file === s.file);
  if (!screen) return { file: s.file, gone: true };
  const item = primaryOf(screen), frame = item?.frame, found = checkFound(screen, item);
  const laid = !frame || Array.isArray(frame.layout) || !!frame.layoutFailed;
  if (found) {
    const now = new Map();
    for (const o of found.open.values()) if (!o.gone && o.group !== "placeholder") { const x = objectOf(screen, o.f); if (x) now.set(x.id, o); }
    for (const r of s.rows) {
      if (r.group === "layout" && !laid) continue;
      const o = now.get(r.id);
      r.fixed = !o;
      if (o) Object.assign(r, { words: o.words, f: o.f });
    }
  }
  return { file: s.file, screen, item, checking: false, rows: s.rows, n: s.rows.filter((r) => !r.fixed).length, p: 0, failed: !!frame?.layoutFailed, away: !frame };
}
/** The answer's Undo (§4.4): while one of its steps is the latest; a press undoes every one of them still on top, last first.
 *  ⌘Z stays one screen at a time (contract §6, V8). */
function repairUndo(m) {
  const b = h("button", { type: "button", class: "quiet repair-undo", onclick: () => {
    const mine = new Set(m.repair.steps);
    cancelAbs(); // a pending Absolute press, once: the loop below is undo() as before
    for (let guard = mine.size + 1; guard-- && mine.has(state.history[state.done - 1]);) { const at = state.done; undo(); if (state.done === at) break; }
  } }, "Undo");
  b.hidden = !m.repair.steps.includes(state.history[state.done - 1]);
  return b;
}
let fixBarsBusy = null; // whether a request was running when the bars were last painted for it
const paintFixBars = () => { if (!looking()) for (const bar of document.querySelectorAll("#chat .fix-bar")) if (fixBars.has(bar)) paintFixBar(bar); };
/** Every build answer in the chat again, in place: a check answered, a request started or ended, the model's state moved. */
function paintBuilds() {
  if (looking()) return;
  for (const det of document.querySelectorAll("#chat .screen-note.built")) { const b = builtNotes.get(det); if (b) paintBuiltNote(det, b.repair ? repairState(b.repair) : builtState(b.m, b.file)); }
  for (const bar of document.querySelectorAll("#chat .fix-bar")) if (fixBars.has(bar)) paintFixBar(bar);
  const top = state.history[state.done - 1];
  for (const el of document.querySelectorAll("#chat .msg[data-repair]")) { const b = el.querySelector(".repair-undo"), m = b && repairOf.get(el); if (m) b.hidden = !m.repair.steps.includes(top); }
  // An undo or a redo of a repair's step un-sends or sends its screen's ids again: the chat keeps them as they stand (§4.4).
  const sent = state.flow ? [...sentIds()].join() : "";
  if (sent !== sentSaved) { sentSaved = sent; queueChatSave(); }
}
let sentSaved = "";
const repairOf = new WeakMap(); // a repair answer's element → its message
/** A review as plain text, in the designer's names (§3.4): the sentence, each finding with why, then the gaps and what works. */
function reviewCopy(m) {
  const list = (title, items) => (items?.length ? [`${title}:`, ...items.map((g) => `- ${g}`)].join("\n") : "");
  const findings = (m.findings || []).map((f) => {
    const t = findingTarget(m.screen ? { screen: m.screen, item: m.item, f } : { f }), layer = t.gone ? "" : layerNameOf(t.screen, t.el), why = [f.evidence, f.rule && `(${ruleWords(f.rule)})`].filter(Boolean).join(" ");
    return `${f.n}. ${capital(f.severity)} · ${layer ? `${layer}: ${f.fix}` : capital(f.fix)}${why ? `\n   ${why}` : ""}`;
  }).join("\n");
  return [m.text, findings, list(`Not covered by ${state.ds?.name || "the design system"}`, m.gaps), list("What works", m.praise)].filter(Boolean).join("\n\n");
}
/** A rule as a designer reads it (W1): a file's name read as words, a path cut to its last part ("content.md › Actions" →
 *  "Content › Actions"). */
const ruleWords = (rule) => String(rule).replace(/(?:[\w.-]+\/)+(?=[\w-]+\.md\b)/g, "").replace(/\b([\w-]+)\.md\b/g, (_, name) => readable(name));
/** The folds under a review's findings (§3.2, 4), each only when it has something: why each finding, what the design system
 *  doesn't cover, what works. Open or closed is kept for the session, so a redraw of the chat leaves each as it was (L5).
 *  Evidence is a model's quote of markup: text only, never HTML. */
const foldsOpen = new WeakMap(); // answer → Set of the open folds' names
function reviewFolds(m) {
  const fold = (name, glyph, title, body) => h("details", { class: "review-more", open: !!foldsOpen.get(m)?.has(name),
    ontoggle: (e) => { const open = foldsOpen.get(m) || foldsOpen.set(m, new Set()).get(m); if (e.currentTarget.open) open.add(name); else open.delete(name); } },
    h("summary", {}, icon(glyph, { size: 14 }), h("span", { class: "what" }, title), icon("chevron-right", { size: 12 })), body);
  const why = (m.findings || []).filter((f) => f.evidence || f.rule), several = (m.critics?.length || 0) > 1, system = state.ds?.name || "the design system";
  const out = [
    why.length > 0 && fold("why", "info", "Why each finding", h("ul", { class: "review-why" }, ...why.map((f) => h("li", {},
      h("span", { class: `mark disc sev-${f.severity}`, "aria-hidden": "true" }, String(f.n)),
      h("div", {}, f.evidence && h("p", { class: "evidence" }, f.evidence), f.rule && h("p", { class: "rule" }, ruleWords(f.rule)),
        several && f.critics?.length > 0 && h("p", { class: "rule" }, `Found by ${joinNames(f.critics.map((c) => readable(c)))}`)))))),
    m.gaps?.length > 0 && fold("gaps", "component", `Not covered by ${system}`, h("ul", { class: "review-list" }, ...m.gaps.map((g) => h("li", {}, g)))),
    m.praise?.length > 0 && fold("praise", "check", "What works", h("ul", { class: "review-list" }, ...m.praise.map((g) => h("li", {}, g)))),
  ].filter(Boolean);
  return out.length ? h("div", { class: "review-folds" }, ...out) : null;
}
// Whether the chat follows its end: it does until the reader scrolls away from it, and again once they come back. Told by
// what they do (wheel, touch, keys, a press in the list, Baker's own thumb: its "handscroll"), not by where the list is: the
// chat scrolls smoothly, and a redraw in the middle of that (a step of a build, a read of the design system) would take the
// way there for reading further up. Within 60 px of the end is the end.
let chatFollow = true, chatHand = 0; // chatHand: when the reader last moved the list themselves (Infinity while holding the scrollbar)
function renderChat() {
  const box = $("chat"), list = state.flow ? chat() : [];
  const top = state.history[state.done - 1];
  // The view follows the talk only while the reader is at its end: reading further up is not interrupted by an answer arriving,
  // a step of a build or anything else new, and stays exactly where it was (L1, L5). The designer's own message, the jump
  // button and another file's chat go to the end.
  const end = list.at(-1), of = String(state.flow ?? "");
  const atEnd = chatFollow || box.dataset.of !== of, was = box.scrollTop, mine = end?.role === "you";
  box.dataset.of = of;
  // A control kept across the redraw (a Fix all, at work or not) keeps the keyboard, and its ring (§14.1, F2).
  const had = box.contains(document.activeElement) ? document.activeElement : null, ring = !!had?.matches(":focus-visible");
  const fold = had ? [...box.querySelectorAll(".run summary")].indexOf(had) : -1; // a block's header or row has the keyboard: the same one after (§2.4)
  box.replaceChildren(...(list.length ? list.map((m) => chatMessage(m, top))
    : [h("div", { class: "chat-start" },
        h("strong", {}, "What should change?"),
        h("p", { class: "empty" }, "Select a screen or a layer on the canvas, then say what to change. You can attach pictures, documents (PDF, Word, Excel) or code to show what you mean; a long paste becomes a snippet."),
        h("div", { class: "starters" }, ...["Make this more compact", "Shorten the text and make it clearer", "Add an empty state for this"].map((t) =>
          h("button", { type: "button", class: "starter", onclick: () => { const box = $("prompt-text"); box.value = t; box.dispatchEvent(new Event("input")); if (!box.disabled) box.focus(); else notify("Select a screen or a layer first: the prompt changes what is selected."); } }, t))),
        h("p", { class: "empty keys" }, h("kbd", {}, "⌘K"), " writes a prompt · ", h("kbd", {}, "⌘\\"), " hides the side bars · ", h("kbd", {}, "?"), " lists every key"))]));
  if (had?.isConnected && document.activeElement !== had) had.focus({ preventScroll: true, focusVisible: ring });
  else if (fold >= 0) box.querySelectorAll(".run summary")[fold]?.focus({ preventScroll: true, focusVisible: ring });
  // The chat's one live region (canvas-progress-block-ux.md §4): outside the list, so a redraw doesn't make it anew. It speaks
  // when the work does and once when an answer arrives (team ruling, 2026-12-16), never with the time or on a redraw.
  kit.tell($("chat-live"), kit.speak(list));
  for (const n of box.querySelectorAll(".screen-note summary .name")) if (n.scrollWidth > n.clientWidth) n.title = n.textContent; // a cut name, whole (V2)
  if (atEnd || mine) { box.scrollTop = box.scrollHeight; chatFollow = true; }
  else if (box.scrollTop !== was) { box.style.scrollBehavior = "auto"; box.scrollTop = was; box.style.scrollBehavior = ""; } // put back at once, never smoothly: nothing moves under the reader (L1)
  $("chat-jump").hidden = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  renderPrompt(); // the send button is the way to stop what is running
  const spent = list.reduce((n, m) => n + (Number.isFinite(m.cost) ? m.cost : 0), 0);
  $("spent").textContent = spent >= 0.005 ? `$${spent.toFixed(2)}` : "";
  queueChatSave();
}

/** Chat or Edit: talk to the model, or select layers and change them by hand. */
// A press on a screen or a layer while selecting (V) opens Edit, with its layers and properties: that is what a
// selection is for. cameFrom remembers the view that press left, so Esc (or letting the selection go) returns to it.
// Choosing a view by hand (its button, its key) forgets it: then the view stays until it is changed by hand.
let cameFrom = null;
function setMode(ui, by = "hand") {
  if (ui === "comments") showSpots(true, false); // they are what is looked at there
  if (by === "hand") cameFrom = null;
  state.ui = ui;
  if (ui === "comments" && state.flow) loadComments(state.flow);
  document.body.dataset.ui = ui;
  for (const tab of $("mode").children) tab.setAttribute("aria-selected", String(tab.dataset.ui === ui));
  canvas.draw();
}
for (const tab of $("mode").children) tab.addEventListener("click", () => setMode(tab.dataset.ui)); // by hand
/** The sidebar beside the canvas shows the chat, or (the Layers button) the file's screens and layers in its place. The prompt box stays under either. */
let chatAt = null; // where the chat was scrolled to when the layers took its place
function setLeft(layers) {
  const was = document.body.dataset.left === "layers";
  if (layers && !was) chatAt = $("chat").scrollTop;
  document.body.dataset.left = layers ? "layers" : "chat";
  $("layers-toggle").setAttribute("aria-pressed", String(!!layers));
  $("left-title").textContent = layers ? "Layers" : "Chat";
  store.set("baker.left", layers ? "layers" : "chat");
  // Back to the chat: where it was, at once. It is the same conversation, not a new arrival, so nothing scrolls into place.
  if (!layers) { const box = $("chat"); box.style.scrollBehavior = "auto"; box.scrollTop = was && chatAt != null ? chatAt : box.scrollHeight; box.style.scrollBehavior = ""; }
}
$("layers-toggle").append(icon("layers"));
$("layers-toggle").addEventListener("click", () => setLeft(document.body.dataset.left !== "layers"));

/** What a prompt would edit: the selected layer, or the selected screen's root element. */
const rootOf = (screen) => { const roots = [...screen.doc.body.children].filter((c) => c.localName !== "script"); return roots.length === 1 ? roots[0] : null; };
function promptScope() {
  const sel = state.sel;
  if (state.multi?.length > 1 && !looking() && state.multi.some((m) => isDrawn(m.el))) return { kind: "none", name: `${state.multi.length} layers`, drawn: true }; // C15: one of them is drawn by the system
  if (state.multi?.length > 1 && !looking()) { const layers = state.multi.some((m) => m.el); return { kind: "many", name: `${state.multi.length} ${layers ? "layers" : "screens"}`, list: state.multi }; }
  // Nothing selected: the talk is with the file itself (add screens, change them all, make a variation).
  if (!sel) return state.flow && (state.screens.length || state.pending.length) && !looking() ? { kind: "all", name: "Whole file" } : null;
  if (sel.item.held) return { kind: "none", name: "", held: true }; // never sent (D12): nothing to ask about until its code is taken out
  const screen = sel.item.frame.screen;
  const el = layerEl(screen, sel.el); // the selection may be mid-replacement
  // name: what the composer's chip says; about: what the request is kept as, for the model (the file's own words), drawn with names.
  if (isDrawn(el)) return { kind: "none", name: findLayer(layersOf(screen), el).name, drawn: true }; // a part the system's script drew is not changed, by hand or by a model (C15)
  if (el) { const name = findLayer(layersOf(screen), el).name; return { kind: "layer", screen, el, name, about: name, title: `${name}, on ${nameOf(screen.file).label}` }; }
  const roots = [...screen.doc.body.children].filter((c) => c.localName !== "script");
  return roots.length === 1 ? { kind: "screen", screen, el: roots[0], name: nameOf(screen.file).label, about: `${slugOf(screen.file)} · ${stateOf(screen.file)}`, title: nameOf(screen.file).label } : { kind: "none", name: "" };
}

/** Why the composer can't take a request for what is selected, or null when it can: the text box's placeholder and Send's
 *  tooltip read it, so they never differ (F7). */
const boxReason = (scope) => !scope ? "Select a screen or a layer" : scope.held ? HELD_FIRST : scope.drawn ? DRAWN : scope.kind === "none" ? "Select a layer on this screen" : null;

// ── Works offline (C3 §0): why a request to the chosen model can't go now, read in one place ──
/** The reason every model control reads (Send, Review, a finding's Fix, the design system's chat): null when nothing turns off
 *  (no state yet, the models not read yet, checking, ready, a limit, unknown: M2), else { key, name } for Model's words
 *  (`wordsFor`, `sayFor`). Offline first, then the chosen model's own reason (Settings' accountOf order); `no-model` comes from
 *  `chosen` when the list is empty. Canvas picks the key, never the words. Busy ranks above it where a control takes busy. */
function offReason() {
  const s = modelState(), on = chosen(state.model);
  if (!s || !state.models || on.reason === "checking") return null;
  if (s.network?.status === "offline") return { key: "offline" };
  if (OFF.includes(on.status)) return { key: on.reason, name: state.models.find((m) => m.id === state.model)?.name };
  return null;
}
/** The composer's line for the reason (C3 §1.1): Model's line at the chip row's right, then Model's action as a quiet button.
 *  Not a live region: the 30 s poll would talk. Send and Review are described by it. */
const promptHeld = h("span", { id: "prompt-held", hidden: true }, h("span", { id: "prompt-ready" }),
  h("button", { type: "button", id: "prompt-act", class: "quiet", hidden: true, onclick: (e) => { const a = e.currentTarget.dataset.action; if (a && e.currentTarget.getAttribute("aria-busy") !== "true") whileBusy(e.currentTarget, async () => { const s = await dashboard.openAction(a, { model: state.model }); if (a === "check-again" && s?.refused) notify(s.refused); }); } })); // a check the server refused says why (F6)
$("prompt-top").append(promptHeld);
/** Send, the line and its action, as the reason says, in place: the text box, its draft and caret are never touched (C3 §5). */
function paintOff(running, scope = promptScope()) {
  const send = $("prompt-send"), text = $("prompt-text"), act = $("prompt-act"), ready = $("prompt-ready");
  const why = !$("prompt-top").hidden ? offReason() : null;
  // The box's own reason (a held place, nothing selected, a screen with no one root) wins over the model's: nothing can be sent
  // from there whatever the model does. Stop still wins over both.
  const box = running ? null : boxReason(scope);
  const off = !!why && !running && !ask.busy && !text.disabled; // the reason never replaces Stop
  // An empty box is the lowest reason. A request still running with no Stop (a build stopping) says why, as off does (F7).
  // A web page still being read (spec-add-a-page.md §6): after the model's reasons and busy, before an empty box; the line says it.
  const reading = (!running && !box && !off && !ask.busy && webPages.readingWords()) || null; // a site’s words when a site reads (spec-add-website.md §3.3)
  const empty = !running && !box && !off && !ask.busy && !reading && !text.value.trim() ? "Type a message first" : null;
  const busy = !running && !box && ask.busy ? sayFor("busy-here") : null;
  // Off: aria-disabled, never disabled, so it keeps the keyboard and its tooltip shows in WebKit (F7); the reason wins over an
  // empty text box. Its name stays "Send" (F11).
  send.disabled = running || off || box || empty || busy || reading ? false : ask.busy || text.disabled || !text.value.trim();
  send.title = running ? "Stop" : box || busy || (off ? sayFor(why.key, why) : reading?.title || empty || "Send (Enter)");
  // The box's reason or an empty box: no aria-describedby, as the line under it is the model's; the title describes it.
  if (box || empty || busy) { send.setAttribute("aria-disabled", "true"); send.removeAttribute("aria-describedby"); }
  else if (off || reading) { send.setAttribute("aria-disabled", "true"); send.setAttribute("aria-describedby", "prompt-ready"); }
  else { send.removeAttribute("aria-disabled"); send.removeAttribute("aria-describedby"); }
  const w = why ? wordsFor(why.key, why) : null, had = !promptHeld.hidden;
  const pasted = webPages.note(); // why links of a paste went in as text (review-links-in-chat.md (c)), until the next key
  // The paste's note wins over a standing reason while it lives, then the reason's line comes back; Send's title keeps the reason
  // (spec-add-website.md, addendum 6 (b): offline, the note holds the offline line word for word and says what the paste did).
  const line = pasted?.line || w?.line || reading?.line || "";
  if (ready.textContent !== line) ready.textContent = line;
  if (pasted) ready.title = pasted.title; else if (why) ready.title = sayFor(why.key, why); else if (reading) ready.title = reading.title; else ready.removeAttribute("title"); // the whole, when it's cut (V2)
  const label = w && w.action !== "none" ? w.label : null;
  if (act.getAttribute("aria-busy") !== "true") { // busy: whileBusy holds it, with its label
    const leaving = !label && document.activeElement === act;
    act.hidden = !label;
    if (label) { if (act.textContent !== label) act.textContent = label; act.title = w.todo || ""; act.dataset.action = w.action; }
    if (leaving) text.focus({ preventScroll: true }); // its button left with the keyboard on it: to the text box (C3 §5)
  }
  promptHeld.hidden = !line && act.hidden;
  if (had !== !promptHeld.hidden || !promptHeld.hidden) fitPromptHeld();
  for (const ed of systemEditors.values()) ed.modelMoved?.(); // the design system's chat reads the same reason
}
/** At a narrow chat (C3 §1.1): the chip keeps min(its own width, 96 px); then the line cuts with
 *  "…"; the action button is never cut. Review, over the row's right, keeps its room. Measured in CSS px, zoom aside.
 *  The button's room is kept before the chip's floor: at the chat's floor (300 px), with Review on the row, "Check again" ran
 *  20 px under Review (QA, 2026-12-15), so there the chip gives way below 96 px and cuts with "…". */
function fitPromptHeld() {
  const row = $("prompt-top"), chip = row.querySelector(".chip"), act = $("prompt-act"), line = $("prompt-ready");
  if (promptHeld.hidden || row.hidden) { promptHeld.style.maxWidth = ""; return; }
  const px = (el) => parseFloat(getComputedStyle(el).width) || 0, shown = getComputedStyle(chip).display !== "none" && !!$("prompt-scope").textContent;
  let own = 0;
  if (shown) { const was = chip.style.cssText; chip.style.maxWidth = "none"; chip.style.flex = "none"; own = px(chip); chip.style.cssText = was; }
  const review = parseFloat(getComputedStyle($("prompt")).getPropertyValue("--review-room")) || 0;
  const need = act.hidden ? 0 : Math.ceil(px(act)) + (line.textContent ? 4 : 0); // the button whole, and the line's gap before it
  promptHeld.style.maxWidth = `${Math.max(need, px(row) - review - (shown ? Math.min(own, 96) + 8 : 0))}px`;
  thinLine(line);
}
new ResizeObserver(() => fitPromptHeld()).observe($("prompt-top"));
/** The state moved, the model list was read, or another model was chosen: every control that reads the reason, in place. */
function modelReadyMoved() {
  if (VIEW || DS_VIEW) return;
  const running = state.flow ? chat().find((m) => m.pending && m.stop) : null, scope = promptScope();
  paintOff(running, scope);
  // The “+”'s words follow the state too (they name “a website” only when sites are on: spec-add-website.md §1), unless a reason
  // holds it off (renderPrompt's addOff, which keeps its own title).
  const add = $("prompt-attach"); if (add.getAttribute("aria-disabled") !== "true" && add.title !== ADD.title) add.title = ADD.title;
  $("prompt-top").hidden = !scope;
  renderReviewButton(); paintFixes();
}

function renderPrompt() {
  const scope = promptScope(), text = $("prompt-text");
  // A question from Claude belongs to what was selected when it was asked.
  if (ask.thread.length && ask.flow === state.flow && ask.about !== scope?.el) ask.thread = []; // in another file it waits for its own
  $("prompt-scope").textContent = scope && scope.kind !== "all" ? scope.name : ""; // nothing selected is the plain case: only a selection is named
  if (scope?.title) $("prompt-scope").title = scope.title; else $("prompt-scope").removeAttribute("title");
  text.disabled = !scope || scope.kind === "none";
  // Nothing selected, a held place (#39 §7), a screen with no one root: Send's tooltip says the same (boxReason).
  text.placeholder = boxReason(scope)
    || (scope.kind === "all" ? (ask.file ? "Answer the model…" : "Ask for anything in this file") : ask.thread.length && ask.flow === state.flow ? "Answer the model…" : scope.kind === "layer" ? "Change this layer…" : "Change this screen…"); // short: a placeholder does not wrap in every browser
  if (scope?.kind === "many") text.placeholder = "Change each of these…";
  $("prompt-unscope").hidden = scope?.kind === "all"; // there is nothing wider to go back to
  // While the model works, the send button stops it: one place for both, where the hand already is.
  const running = state.flow ? chat().find((m) => m.pending && m.stop) : null;
  $("prompt-send").classList.toggle("stop", !!running);
  $("prompt-send").replaceChildren(icon(running ? "stop" : "send"), h("span", { class: "sr" }, running ? "Asking…" : "Send"));
  paintOff(running, scope); // Send's state and title, and the reason's line (C3 §1)
  // The “+” (spec-add-a-page.md §1): off as Attach was, aria-disabled and never disabled, so its reason shows in WebKit (F7).
  const add = $("prompt-attach"), addOff = ask.busy ? sayFor("busy-here") : text.disabled ? boxReason(scope) : null; // Send's words, busy or not
  if (addOff) { add.setAttribute("aria-disabled", "true"); add.title = addOff; webPages.closeMenu(); }
  else { add.removeAttribute("aria-disabled"); add.title = ADD.title; }
  if (state.models) showModelMore(); // the model and effort kept for this kind of selection
  // The chip's row is there whenever the composer has something to talk to, so the text box never moves when the selection
  // changes (L1; the composer is 30 px taller with nothing selected, owner 2026-12-07).
  $("prompt-top").hidden = !scope;
  renderReviewButton(); // after the row is shown or hidden: Review and the room it leaves the chip
  paintFixes(); // a request started or ended: a review answer's Fix waits for it
  if (requestRunning() !== fixBarsBusy) { fixBarsBusy = requestRunning(); paintFixBars(); } // and a build answer's Fix all (C2 step 6), only when that changes: this runs on every key typed
}
/** Review sits on the chip's row, at its right: the chip may run up to 8 px short of it. Its group's width in CSS px, zoom aside. */
function reviewRoom() {
  const r = $("review-start"), cs = getComputedStyle(r);
  const w = cs.display === "none" || cs.position !== "absolute" ? 0 : parseFloat(cs.width);
  $("prompt").style.setProperty("--review-room", `${w ? Math.ceil(w) + 8 : 0}px`);
}

// What goes with a prompt: pictures (a screenshot, a reference) and text files (copy, data, notes). Read here, sent with
// the request, and not kept anywhere: the chat remembers only their names. The server checks them again.
const attached = []; // { name, kind: "image" | "text", type, data }
// The kinds Claude takes in a chat, up to 20 files; the sizes are Baker's, and everything goes in one request (total).
const ATTACH = { count: 20, image: 3 * 1024 * 1024, text: 400 * 1024, pdf: 8 * 1024 * 1024, officeSize: 5 * 1024 * 1024, epub: 8 * 1024 * 1024, total: 13 * 1024 * 1024, paste: 600, pictures: ["image/png", "image/jpeg", "image/webp", "image/gif"],
  PDF: "application/pdf",
  // Documents whose words Baker reads on the server: by ending, the type a request names them with.
  office: { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", odt: "application/vnd.oasis.opendocument.text", epub: "application/epub+zip", rtf: "application/rtf" },
  officeNames: { docx: "a Word file", xlsx: "an Excel file", odt: "an OpenDocument file", epub: "an EPUB", rtf: "an RTF file" }, texts: /\.(md|markdown|txt|csv|tsv|json|html?|css|svg|xml|ya?ml|pen|bake)$/i }; // .pen: a pen.dev design, to rebuild with a design system's components
// The web pages added to the next request (“Add a web page…” in the “+” menu): chips after the files, read as text by Baker.
const webPages = makeWebPages({ h, post, about: () => ({ flow: state.flow }), button: () => $("prompt-attach"), attach: () => $("prompt-file").click(),
  changed: () => renderAttached(), focusText: () => $("prompt-text").focus(), settled: () => renderPrompt(), id: "prompt", kit, notify,
  // A web search (spec-web-research.md §3): one pending message in the chat of the file it was typed in, holding the composer’s
  // one request (F15) until it ends, whichever file is open by then; Send is its Stop.
  research: { busy: () => ask.busy, begin: (fields, where) => { // in the chat it was typed in (where, at Enter), even if another file is open now (§2.2)
    const flow = where?.flow ?? state.flow, list = flow === state.flow ? null : chats.get(flow) || chats.set(flow, []).get(flow);
    const m = list ? (list.push({ at: new Date().toISOString(), ...fields }), list.at(-1)) : say(fields);
    researchRuns.set(m, { flow, seat: holdComposer() }); renderPrompt(); return m; },
    redraw: (m) => { if (state.flow === researchRuns.get(m)?.flow) renderChat(); },
    end: (m) => { const r = researchRuns.get(m); researchRuns.delete(m); if (r) freeComposer(r.seat); if (r && state.flow === r.flow) renderChat(); else if (r) queueChatSave(r.flow); renderPrompt(); } } });
const researchRuns = new Map(); // a web search’s message → its file and its seat on the composer
function renderAttached() {
  $("prompt-files").replaceChildren(...attached.map((a, i) => h("span", { class: "file" },
    a.kind === "image" ? h("img", { src: `data:${a.type};base64,${a.data}`, alt: "" }) : icon("doc"),
    h("span", { class: "name", title: a.kind === "text" ? a.data.slice(0, 400) : a.name }, a.name),
    h("button", { type: "button", "aria-label": `Remove ${a.name}`, title: "Remove", onclick: () => { attached.splice(i, 1); renderAttached(); } }, icon("close", { size: 12 })))),
    ...webPages.chips()); // the page chips, then the address field while it is open
}
const attach = async (files) => { await takeFiles(files, attached); renderAttached(); };
/** Read the files someone chose into a list of attachments, leaving out (and saying) what cannot go with a request. */
async function takeFiles(files, attached) {
  for (const f of files) {
    if (attached.length >= ATTACH.count) { notify(`Up to ${ATTACH.count} files can go with a prompt.`); break; }
    const image = ATTACH.pictures.includes(f.type), pdf = !image && (f.type === ATTACH.PDF || /\.pdf$/i.test(f.name));
    // A document Baker reads the words of: known by its ending, or by the type the system gives it (text/rtf is RTF, not a text file).
    const ext = image || pdf ? "" : Object.keys(ATTACH.office).find((x) => new RegExp("\\." + x + "$", "i").test(f.name) || f.type === ATTACH.office[x] || (x === "rtf" && f.type === "text/rtf")) || "", docx = !!ext;
    // Anything else is text if it reads as text: code of any kind, whatever its ending. A file that says it is an archive, a sound, a film, a font or another picture is not, nor one with a zero byte in it.
    const text = !image && !pdf && !docx && (f.type.startsWith("text/") || f.type === "application/json" || ATTACH.texts.test(f.name) || !/^(?:application\/(?:zip|gzip|x-tar|x-7z-compressed|x-rar.*|msword|vnd\..*)|audio\/|video\/|image\/|font\/)/.test(f.type) && !new Uint8Array(await f.slice(0, 8192).arrayBuffer().catch(() => new ArrayBuffer(1))).includes(0));
    if (!image && !pdf && !docx && !text) { notify(/\.(doc|xls|ppt|pptx|pages|numbers|key|ods)$/i.test(f.name) ? `${f.name} was not attached. Save it as a Word .docx, an Excel .xlsx or a PDF first.` : `${f.name} was not attached. Pictures, PDF, Word, Excel, OpenDocument, RTF and EPUB documents, and code or text files can go with a prompt.`); continue; }
    const limit = image ? ATTACH.image : pdf ? ATTACH.pdf : ext === "epub" ? ATTACH.epub : docx ? ATTACH.officeSize : ATTACH.text;
    if (f.size > limit) { notify(`${f.name} is too large to attach: ${image ? "a picture can be up to 3 MB" : pdf ? "a PDF can be up to 8 MB" : docx ? `${ATTACH.officeNames[ext]} can be up to ${limit / 1048576} MB` : "a code or text file can be up to 400 KB"}.`); continue; }
    // Everything attached goes in one request: together it has a size too.
    if (attached.reduce((n, a) => n + a.data.length * (a.kind === "text" ? 1 : 0.75), 0) + f.size > ATTACH.total) { notify(`${f.name} was not attached: together the files can be up to 13 MB.`); continue; }
    const data = image || pdf || docx ? await new Promise((done) => { const r = new FileReader(); r.onload = () => done(String(r.result).split(",")[1] || ""); r.onerror = () => done(""); r.readAsDataURL(f); }) : await f.text().catch(() => "");
    if (data) attached.push({ name: f.name || (image ? "picture" : "file"), kind: image ? "image" : pdf || docx ? "document" : "text", type: pdf ? ATTACH.PDF : docx ? ATTACH.office[ext] : f.type || "text/plain", data }); else notify(`${f.name} could not be read.`);
  }
}
// The “+” (its menu has “Attach files…” and “Add a web page…”, spec-add-a-page.md §0.1, §1) once pages are sent; until then Attach.
$("prompt-attach").append(icon(ADD.icon)); $("prompt-attach").setAttribute("aria-label", ADD.label); $("prompt-files").setAttribute("aria-label", ADD.files);
webPages.bindButton($("prompt-attach"));
webPages.bindText($("prompt-text")); // a paste of nothing but links becomes page chips (review-links-in-chat.md (c)): bound before the paste handler below, which it stops when it takes the paste
$("prompt-file").addEventListener("change", (e) => { attach([...e.target.files]); e.target.value = ""; });
$("prompt-text").addEventListener("paste", (e) => {
  const files = [...(e.clipboardData?.files || [])];
  if (files.length) { e.preventDefault(); attach(files); return; } // a screenshot on the clipboard
  // A long paste (a code snippet, a spec) goes with the prompt as a file, so the box stays for what to do with it.
  const pasted = e.clipboardData?.getData("text/plain") || "";
  if (pasted.length <= ATTACH.paste && pasted.split("\n").length <= 8) return;
  e.preventDefault();
  if (attached.length >= ATTACH.count) return notify(`Up to ${ATTACH.count} files can go with a prompt.`);
  if (pasted.length > ATTACH.text) return notify("That is too long to paste: a snippet can be up to 400 KB.");
  const n = attached.filter((a) => /^Pasted text/.test(a.name)).length + 1;
  attached.push({ name: `Pasted text${n > 1 ? " " + n : ""}`, kind: "text", type: "text/plain", data: pasted });
  renderAttached();
});
$("prompt").addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); $("prompt").classList.add("drop"); } });
$("prompt").addEventListener("dragleave", () => $("prompt").classList.remove("drop"));
$("prompt").addEventListener("drop", (e) => { e.preventDefault(); $("prompt").classList.remove("drop"); if (!$("prompt-text").disabled) attach([...(e.dataTransfer?.files || [])]); });

/** Refuse markup Baker should not put into a screen. This is a gate, not a sanitizer: anything
 *  suspicious rejects the whole proposal. Frames are sandboxed either way. */
function vet(screen, html) {
  // What a model sends back is taken as one element when that is safe to do (2026-12-02: an answer was refused as "not a single
  // element" in one real run of seven): a whole page gives its body (its head is the shell, which Baker writes itself), comments
  // around it are dropped, and a <style> beside the element goes inside it, where the rules ask for it. Anything else that is
  // not one element is refused, saying what it was.
  if (typeof html !== "string" || !html.trim()) throw new Error("it was empty");
  const t = screen.doc.createElement("template");
  t.innerHTML = /<!doctype|<html[\s>]|<body[\s>]/i.test(html) ? new DOMParser().parseFromString(html, "text/html").body.innerHTML : html;
  for (const n of [...t.content.childNodes]) if (n.nodeType === 8) n.remove();
  if (t.content.querySelector("script, link, meta, base, iframe, frame, object, embed")) throw new Error("it contains a script or an embedded document");
  for (const el of t.content.querySelectorAll("*")) {
    for (const a of el.attributes) {
      const name = a.name.toLowerCase();
      if (name.startsWith("on")) throw new Error("it would have run code in the screen");
      if (name === "srcdoc") throw new Error("it contains an embedded document");
      if (["href", "src", "action", "formaction", "xlink:href"].includes(name) && /^\s*(javascript|vbscript):/i.test(a.value)) throw new Error("it contains a script URL");
    }
  }
  const styles = [...t.content.children].filter((el) => el.localName === "style"), rest = [...t.content.children].filter((el) => el.localName !== "style");
  if (rest.length === 1 && styles.length) rest[0].prepend(...styles);
  const stray = [...t.content.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
  if (t.content.children.length !== 1 || stray) throw new Error(t.content.children.length > 1 ? `it is not a single element (it is ${t.content.children.length} side by side)` : stray ? "it is not a single element (it has text outside the element)" : "it is not a single element");
  return t.content.firstElementChild;
}

async function sendPrompt() {
  const scope = promptScope(), text = $("prompt-text"), typed = text.value.trim(), flow = state.flow;
  if (!scope || scope.kind === "none" || !typed) return;
  if (requestRunning()) return void notify(sayFor("busy-here")); // one request at a time (F15); Enter reaches here past Send's Stop
  if (scope.kind === "all") return sendToFile(typed);
  if (scope.kind === "many") return sendToMany(typed, scope);
  if (modelKept(scope.screen)) return void notify(`“${screenLabel(scope.screen)}” wasn’t sent to the model. ${modelKeptWhy(scope.screen)}`); // D12, #39: the draft stays
  // A question from Claude continues the same request: the answer goes back with its context.
  if (ask.flow !== flow) ask.thread = []; // a question asked in another file isn't this request's: cleared as this one starts
  // The chain is framed once from what was typed: the request, then each answer, each followed by the question it answered. A
  // second question no longer nests the framed instruction inside itself (owner, 2026-12-17, "ok", Q2); one question reads as before.
  const chain = ask.thread.map((t, i) => `${i ? "Designer's answer" : "Earlier instruction"}: ${t.said}\nYour question: ${t.question}`).join("\n");
  const instruction = (chain ? chain + "\nDesigner's answer: " : "") + typed;
  let seat; // the composer's seat, taken first thing in the try
  const files = attached.splice(0), pages = webPages.take(), talk = conversation(scope.kind === "layer" ? 5 : 13, false, ask.thread.length ? ask.from : null); // what was said before this request (a layer is given the least), one more than the server keeps, so it can say what it left out (M-2)
  renderAttached();
  const you = say({ role: "you", text: typed, scope: scope.about ?? scope.name, ...(files.length ? { files: files.map((f) => f.name) } : {}), ...(pages.shown.length ? { pages: pages.shown } : {}), ...webPages.said(pages) });
  if (!ask.thread.length) ask.from = you;
  let answered = false; // the model's answer was read: anything else (refused, not reached, stopped) leaves the pair unsent
  // While the model works the chat shows how long it has been, and a way to stop: stopping drops
  // the request, and the server then stops the model, so nothing more is spent and nothing is applied.
  const stopper = new AbortController();
  const reply = say({ role: "model", text: "Thinking…", pending: true, since: Date.now(), stop: () => stopper.abort() });
  const done = (fields) => { Object.assign(reply, { pending: false, stop: null, worked: Date.now() - reply.since }, fields); if (!answered) you.unsent = reply.unsent = true; if (state.flow === flow) renderChat(); else queueChatSave(flow); }; // a file left keeps its answer, saved with it
  const fail = (message) => done({ text: message, error: true });
  text.value = ""; text.style.height = "auto";
  try {
    seat = holdComposer(); renderPrompt();
    session ||= (await getJson("/api/session")).token;
    const res = await post("/api/prompt", { flow: state.flow, file: scope.screen.file, scope: scope.kind, html: scope.el.outerHTML, instruction: instruction.slice(0, 2000), ...componentsFor(scope.screen), ...editsFor(scope.screen), ...(talk.length ? { conversation: talk } : {}), ...(files.length ? { attachments: files } : {}), ...webPages.body(pages) }, stopper.signal, progressTo(reply));
    if (!res.ok) return fail(`The model could not be asked: ${await refusal(res)}`);
    const out = await res.json();
    answered = true;
    const meta = [usedBy(out), out.components?.length && `used ${out.components.join(", ")}`].filter(Boolean).join(" · ");
    reply.cost = out.costUsd || 0;
    // Another file opened meanwhile: a question is still said, in this file's chat, as changeLayer and changeScreen keep it, but
    // none of it is carried into the other file's composer; a change is not applied, so no step goes on that file's history
    // (C7, V8). Its cost still counts.
    if (out.action === "ask") {
      ask.thread.push({ said: typed, question: out.summary }); // after a switch too: kept with its file and layer for the answer
      ask.about = scope.el; ask.flow = flow;
      return done({ text: out.summary, meta });
    }
    ask.thread = [];
    if (state.flow !== flow) return done({ text: AWAY_SAID, meta });
    if (!scope.screen.doc.contains(scope.el)) return fail("The selection changed while the model was working; nothing was applied.");
    // What the server took out of the answer, or didn't keep, for its code (#39): drawn under the summary from this data (chatMessage).
    const lost = { dropped: droppedIn(out).map((d) => ({ ...d, file: scope.screen.file })), part: scope.kind };
    if (out.changes?.length && scope.kind === "screen") {
      const did = applyChanges(scope.screen, out.changes, `Prompt: ${typed.slice(0, 40)}`);
      if (!did.n) return done({ text: did.left.length ? `The model’s answer was not applied: ${did.left[0]}.` : `The model made no change. ${out.summary}`, meta, error: did.left.length > 0, ...lost });
      return done({ text: out.summary, meta, notes: did.left.length ? [`${did.left.length} of its changes left out: ${did.left[0]}`] : undefined, step: state.history[state.done - 1], ...lost });
    }
    if (!out.html?.trim() && allCode(lost.dropped)) return done({ text: nothingKept(lost.dropped, scope.kind), meta, error: true }); // the summary would claim a change (§1)
    let next;
    try { next = vet(scope.screen, out.html); } catch (e) { return fail(`The model’s answer was not applied: ${e.message}.`); }
    if (!replace(scope.screen, scope.el, next, `Prompt: ${typed.slice(0, 40)}`, next, undefined, "model")) return done({ text: `The model made no change. ${out.summary}`, meta, ...lost });
    done({ text: out.summary, meta, step: state.history[state.done - 1], ...lost });
  } catch (e) {
    fail(e.name === "AbortError" ? "Stopped. Nothing was changed." : failedWhy(e, "Something went wrong in Claudesign, so this wasn’t finished.") || `The model could not be asked: ${e.message}`);
  } finally {
    freeComposer(seat);
    renderPrompt();
  }
}

/** A screen's change as the model returned it: only the layers it changed, each named. Every one passes the same gate as
 *  a whole answer; one that names a layer that is not there, or does not pass, is left out and said. One step to undo. */
function applyChanges(screen, changes, label) {
  const group = Date.now() + Math.random(), left = [], dropped = [];
  let n = 0;
  for (const c of changes) {
    const el = screen.doc.querySelector(`[${LAYER}="${c.layer}"]`);
    if (!el) { left.push("it named a layer that is not on the screen"); continue; }
    let next;
    try { next = vet(screen, c.html); } catch (e) { left.push(e.message); dropped.push({ layer: c.layer, why: "vet" }); continue; } // vet's own words stay in left
    if (replace(screen, el, next, label, null, group, "model")) n++;
  }
  return { n, left, dropped };
}

// ── What a model's answer lost to the code it held (#39; spec-code-taken-out.md §3, Canvas's review of 2026-12-15) ──
// The server takes out what would run in a screen and says so as data, `dropped: [{ file, layer, why }]`; its `left` lines are
// the log's and never shown. The page words each entry itself, in Fix all's sentences (§13.1), when the chat is drawn. They say
// what was taken out and what was kept, never that the rest is clean or safe.
const CODE_RUNS = "It would have run code in the screen.";
/** The server's entries, as plain data; a missing array reads as none. file: only that screen's (a request on one screen takes all). */
const droppedIn = (out, file = null) => (Array.isArray(out?.dropped) ? out.dropped : []).filter((d) => d && typeof d.why === "string" && (file === null || d.file === file)).slice(0, 40)
  .map((d) => ({ file: typeof d.file === "string" ? d.file : "", layer: typeof d.layer === "string" ? d.layer : "", why: d.why }));
/** The lines of a list of entries: { file, layer (its id, when the line is led by it), rest }, the same layer-less lines once, with
 *  “ ({k})”. part: what the answer was for, "layer" (the selected layer) or "screen". vet's refusals keep their own words (none here). */
function droppedLines(dropped, part) {
  const out = [], whole = part === "layer" ? "change" : "new screen";
  for (const d of dropped) {
    const rest = d.why === "code-taken" ? (d.layer ? `part of the model’s change was taken out. ${CODE_RUNS} The rest was kept.` : `Part of the model’s ${whole} was taken out. ${CODE_RUNS} The rest was kept.`)
      : d.why === "code-left" ? (d.layer ? `the model’s change wasn’t kept. ${CODE_RUNS}` : `The model’s ${whole} wasn’t kept. ${CODE_RUNS}`)
      : d.why === "empty" ? "An empty change from the model wasn’t kept." : d.why === "no-layer" ? "A change from the model wasn’t kept. The layer it named isn’t on this screen."
      : d.why === "twice" ? "The model answered for this screen twice. Only its first answer was kept." : d.why === "not-sent" ? "An answer for a screen that wasn’t sent wasn’t kept. Claudesign sent the model only these screens." : "";
    if (!rest) continue;
    const layer = ["code-taken", "code-left"].includes(d.why) ? d.layer : "", same = !layer && out.find((o) => !o.layer && o.base === rest);
    if (same) same.k++; else out.push({ file: d.file, layer, base: rest, k: 1 });
  }
  return out.map(({ base, k, ...o }) => ({ ...o, rest: k > 1 ? `${base} (${k})` : base }));
}
const GONE_LAYER = "A layer no longer on this screen";
/** A line's layer as the layers list names it now, or the gone lead; "" for a line with no layer. */
const droppedLead = (o) => { if (!o.layer) return ""; const screen = state.screens.find((s) => s.file === o.file), el = screen && layerById(screen, o.layer); return el ? layerNameOf(screen, el) : GONE_LAYER; };
const droppedText = (o) => { const lead = droppedLead(o); return lead ? `${lead}: ${o.rest}` : capital(o.rest); };
/** A line drawn: with a layer, step 1's row (hover outlines it, a press selects it; gone, its gone state), as §13.1 has it; else a note. */
function droppedNodes(dropped, part, noteClass) {
  const out = [];
  for (const [i, o] of droppedLines(dropped, part).entries()) {
    if (!o.layer) { out.push(h("p", { class: noteClass }, capital(o.rest))); continue; }
    const lead = droppedLead(o), li = findingRow({ key: `dropped-${i}`, words: [lead === GONE_LAYER ? "" : lead, o.rest], goneLead: GONE_LAYER, src: { f: { file: o.file, layer: o.layer, named: true } } });
    li.classList.add("dropped");
    if (out.at(-1)?.localName === "ul") out.at(-1).append(li); else out.push(h("ul", { class: "findings dropped" }, li));
  }
  return out;
}
/** Nothing of a request's answer kept, all of it for its code: the answer's own text (§3 E; Canvas's review: the new screen, the plural). */
const nothingKept = (dropped, part) => (part === "screen" && dropped.every((d) => !d.layer) ? `The model’s new screen wasn’t kept. ${CODE_RUNS}`
  : dropped.length > 1 ? "The model’s changes weren’t kept. They would have run code in the screen." : `The model’s change wasn’t kept. ${CODE_RUNS}`);
const allCode = (dropped) => dropped.length > 0 && dropped.every((d) => d.why === "code-left");
/** A build row's lines (§4.5), from its why: F (a built screen with code taken out) and G (a screen left out for its code), C's and
 *  the new screen's lines. Every reader of a failed row's reason reads G when the row says code-left; its own note is "" then. */
const builtWords = (why) => droppedLines([{ file: "", layer: "", why }], "screen")[0]?.rest || "";
const rowReason = (row) => (row.why === "code-left" ? builtWords("code-left") : row.note || "");
/** A row that wasn't built, as its note says it: stopped before it, another file opened before it was built again, or why it failed. */
const notBuilt = (row) => (row.status === "skipped" ? `not built: ${row.note || "the build was stopped before this screen"}` : `not built${rowReason(row) ? `: ${rowReason(row)}` : ""}`);
const takenFiles = (rows) => rows.filter((x) => x.status === "built" && x.why === "code-taken").map((x) => x.file).slice(0, 40);
/** A message's notes with what its answer lost to code, in words, for what keeps the chat as text (the save, the model's talk):
 *  a screen's lines in its row's note, the rest first, before any other note. */
function notesOf(m) {
  if (!m.dropped?.length) return m.notes || [];
  const rest = [...m.dropped], words = (list, part) => droppedLines(list, part).map(droppedText);
  const notes = (m.notes || []).map((n) => {
    const file = noteOf(n)?.[0], mine = file ? rest.filter((d) => d.file === `${file}.html`) : [];
    if (!mine.length) return n;
    for (const d of mine) rest.splice(rest.indexOf(d), 1);
    return /:\s*$/.test(n) ? `${n.trimEnd()} ${words(mine, "screen").join("\n")}` : `${stopped(n)}\n${words(mine, "screen").join("\n")}`;
  });
  return [...words(rest, m.part || "screen"), ...notes];
}
/** What a request used, in a few words: the model, the time, the price, and how much was read (how much of it reused) and written. */
/** A model's answer for one screen or layer, applied as one step to undo: the layers it changed, or the whole element.
 *  Says what became of it; a note whenever nothing was applied (owner, 2026-12-03: a step never fails without a reason).
 *  dropped: what the server took out of this answer or didn't keep ({ file, layer, why }); part: "layer" or "screen". Returns
 *  dropped with vet's refusals added, own: the note without the dropped lines, and note: with them, in words (for a caller that
 *  keeps the result as text). */
const NO_CHANGE = "the model made no change to it";
function applied(screen, el, out, label, { dropped = droppedIn(out), part = "screen" } = {}) {
  const said = (r, more = []) => { const all = [...dropped, ...more.map((d) => ({ file: screen.file, ...d }))];
    const lines = droppedLines(all, part).map(droppedText);
    return { ...r, own: r.note, dropped: all, note: [r.note && lines.length ? stopped(r.note) : r.note, ...lines].filter(Boolean).join("\n") }; };
  if (out.changes?.length) {
    const did = applyChanges(screen, out.changes, label);
    if (did.n) return said({ changed: true, note: did.left.length === 1 ? `1 of its changes was not applied because ${did.left[0]}` : did.left.length ? `${did.left.length} of its changes were not applied, the first because ${did.left[0]}` : "" }, did.dropped);
    const why = did.left[0];
    return said({ changed: false, note: !why ? NO_CHANGE : !/^it named a layer/.test(why) ? `the model’s answer was not applied because ${why}` : why }, did.dropped);
  }
  if (!out.html?.trim() && allCode(dropped)) return { changed: false, own: "the model’s change would have run code in the screen", note: "the model’s change would have run code in the screen", dropped }; // §4.3: the reason says it all
  let next;
  try { next = vet(screen, out.html); } catch (e) { return said({ changed: false, note: `the model’s answer was not applied because ${e.message}` }); }
  return said(replace(screen, el, next, label, next, undefined, "model") ? { changed: true, note: "" } : { changed: false, note: NO_CHANGE });
}
/** One layer changed by a prompt, as one of several. Says what became of it; never throws for a refusal. */
async function changeLayer(screen, el, instruction, files, run) {
  if (modelKept(screen)) return { changed: false, cost: 0, note: MODEL_KEPT }; // never given to a model (D12, #39)
  if (!screen.doc.contains(el)) return { changed: false, cost: 0, note: "it is no longer on the screen" };
  const flow = state.flow; // another file opened meanwhile: its answer is not applied, nor its step pushed on that file's history (C7, V8)
  run.ctl = new AbortController();
  const res = await post("/api/prompt", { flow: state.flow, file: screen.file, scope: "layer", html: el.outerHTML, instruction: instruction.slice(0, 2000), ...componentsFor(screen), ...editsFor(screen), ...(run.talk?.length ? { conversation: run.talk.slice(-5) } : {}), ...(files.length ? { attachments: files } : {}), ...webPages.body(run.pages) }, run.ctl.signal, run.progress);
  if (!res.ok) return { changed: false, cost: 0, note: await refusal(res) };
  const out = await res.json(), cost = out.costUsd || 0;
  run.answered = true; // the request is not unsent once any of its calls was answered
  if (out.action === "ask") return { changed: false, cost, note: "", asked: out.summary };
  if (state.flow !== flow) return { changed: false, cost, note: "", away: true }; // its step waits, and the request's end says why (AWAY_WHY)
  if (!screen.doc.contains(el)) return { changed: false, cost, note: "it was changed meanwhile, so it was left as it is" };
  return { ...applied(screen, el, out, `Prompt: ${instruction.slice(0, 40)}`, { part: "layer" }), cost };
}
/** A prompt on several selected screens or layers, where it can be seen, and it can be stopped. Screens go together, in one
 *  call (changeGroup; up to 8 a call); layers, as before, one call each. */
async function sendToMany(typed, scope) {
  const text = $("prompt-text"), files = attached.splice(0), pages = webPages.take(), flow = state.flow, named = (f) => f.replace(/\.html$/, ""), list = [...scope.list];
  const talk = conversation(13); // what was said before this request, one more than the server keeps (M-2)
  renderAttached();
  let seat; ask.thread = []; // the composer's seat, taken first thing in the try
  const you = say({ role: "you", text: typed, scope: scope.about ?? scope.name, ...(files.length ? { files: files.map((f) => f.name) } : {}), ...(pages.shown.length ? { pages: pages.shown } : {}), ...webPages.said(pages) });
  const run = { stop: false, ctl: new AbortController(), talk, pages };
  const reply = say({ role: "model", text: "Working…", pending: true, since: Date.now(), stop: () => { run.stop = true; run.ctl?.abort(); } });
  run.progress = progressTo(reply);
  const whatOf = (m) => { const screen = m.item.frame.screen; return m.el ? `${named(screen.file)} · ${findLayer(layersOf(screen), m.el)?.name || "layer"}` : named(screen.file); };
  reply.steps = list.map((m) => ({ kind: "change", label: `Change ${whatOf(m)}`, status: "waiting" }));
  text.value = ""; text.style.height = "auto";
  renderPrompt();
  let cost = 0, done = 0, asked = "";
  const notes = [];
  const finish = (fields) => { const away = !run.stop && !asked && state.flow !== flow; settleSteps(reply.steps, run.stop ? "it was stopped before this" : asked ? "the model asked a question first" : away ? AWAY_WHY : ""); Object.assign(reply, { pending: false, stop: null, worked: Date.now() - reply.since }, fields, awayNote(reply, away, fields)); if (!run.answered) you.unsent = reply.unsent = true; freeComposer(seat); renderChat(); renderPrompt(); if (state.flow !== flow) queueChatSave(flow); }; // another file opened: the rest says why, and the answer is kept with its own file (F6)
  // What became of one: its step, and a note under the answer (a "not changed" one always says why). What its answer lost to
  // code is kept as data, on its step and, for a screen, on the answer, which words it in the screen's row when drawn (#39).
  const result = (i, r) => {
    const step = reply.steps[i], what = whatOf(list[i]), lost = !list[i].el && r.dropped?.length && r.note !== r.own ? r.dropped : null, note = lost ? r.own : r.note; // its lines, when it has any
    step.status = r.changed ? "done" : r.asked || r.away ? "waiting" : "failed"; // away: no reason here, so the end gives AWAY_WHY
    if (r.dropped?.length) step.dropped = r.dropped;
    if (lost) (reply.dropped ||= []).push(...lost);
    if (r.asked) step.reason = "the model asked a question first"; // kept through a switch of files: the end gives AWAY_WHY only to a step with no reason
    if (!r.changed && !r.asked && !r.away) step.reason = note || NO_CHANGE;
    if (r.changed) done++;
    if (r.changed && (note || lost)) notes.push(`${what}: ${note}`); // with only lost lines, the row is drawn and they are its body
    if (!r.changed && !r.asked && !r.away) notes.push(`${what}: not changed: ${note || NO_CHANGE}`);
    if (r.asked) notes.push(`${what}: the model asked: ${r.asked}`);
  };
  try {
    seat = holdComposer(); renderPrompt();
    if (list.some((m) => m.el)) {
      for (const [i, m] of list.entries()) {
        if (run.stop || state.flow !== flow) break;
        const screen = m.item.frame.screen;
        reply.text = `Changing ${i + 1} of ${list.length}: ${whatOf(m)}`; reply.steps[i].status = "active"; renderChat();
        const r = m.el ? await changeLayer(screen, m.el, typed, files, run) : await changeScreen(screen, typed, files, run);
        cost += r.cost;
        result(i, r);
      }
    } else {
      const items = [];
      for (const [i, m] of list.entries()) {
        const screen = m.item.frame.screen, el = rootOf(screen);
        if (el) items.push({ screen, el, html: el.outerHTML, at: i }); else result(i, { changed: false, note: "it has more than one root element" });
      }
      const groups = groupsOf(items);
      for (const [g, group] of groups.entries()) {
        if (run.stop || state.flow !== flow) break;
        for (const it of group) reply.steps[it.at].status = "active"; // one call, one wait: the group's steps turn together
        reply.text = changingLine(groups, g); renderChat();
        const r = await changeGroup(group, { kind: "screens", request: typed, files, run });
        cost += r.cost;
        if (r.asked) { asked = r.asked; break; } // a question stops the whole request: nothing of it was applied
        group.forEach((it, k) => result(it.at, r.rows[k]));
        notes.push(...r.left);
        renderChat();
      }
    }
    if (reply.dropped) reply.dropped = reply.dropped.slice(0, 40);
    finish({ text: asked || `${run.stop ? "Stopped. " : ""}Changed ${done} of ${list.length}.`, notes: notes.slice(0, 40), meta: `$${cost.toFixed(2)}`, cost });
  } catch (e) {
    finish(e.name === "AbortError" ? { text: "Stopped. Nothing more was changed." } : { text: failedWhy(e, "Something went wrong in Claudesign, so this wasn’t finished.") || `It could not be finished: ${e.message}`, error: true });
  } finally {
    freeComposer(seat); // a throw in finish itself never keeps the lock
  }
}
/** One screen changed by a prompt, as part of a larger request. Says what became of it; never throws for a refusal. */
async function changeScreen(screen, instruction, files, run, kind = null) { // kind "file": a step of a request about the whole file
  if (modelKept(screen)) return { changed: false, cost: 0, note: MODEL_KEPT }; // never given to a model (D12, #39)
  const el = rootOf(screen);
  if (!el) return { changed: false, cost: 0, note: "it has more than one root element" };
  const flow = state.flow; // as changeLayer: an answer that arrives in another file is not applied
  run.ctl = new AbortController();
  const res = await post("/api/prompt", { ...(kind ? { [AS_KIND]: kind } : {}), flow: state.flow, file: screen.file, scope: "screen", part: true, html: el.outerHTML, instruction: instruction.slice(0, 2000), ...componentsFor(screen), ...editsFor(screen), ...(run.talk?.length ? { conversation: run.talk.slice(-13) } : {}), ...(files.length ? { attachments: files } : {}), ...webPages.body(run.pages) }, run.ctl.signal, warningTo(run.progress)); // a step of a file request on the model chosen for the file (AS_KIND); several screens selected, the one for a screen
  if (!res.ok) return { changed: false, cost: 0, note: await refusal(res) };
  const out = await res.json(), cost = out.costUsd || 0;
  run.answered = true; // the request is not unsent once any of its calls was answered
  if (out.action === "ask") return { changed: false, cost, note: "", asked: out.summary };
  if (state.flow !== flow) return { changed: false, cost, note: "", away: true };
  if (!screen.doc.contains(el)) return { changed: false, cost, note: "it was changed meanwhile, so it was left as it is" };
  return { ...applied(screen, el, out, `Prompt: ${instruction.slice(0, 40)}`), cost };
}

// ── Several screens in one call (owner, 2026-12-03: "not so smart") ─────────
// A whole-file plan's changes to built screens (and copies that differ from their source), and several screens selected by
// hand, go to one model call that sees every screen involved in full, the design system's material once, the request, the
// plan and its instruction for each screen, and the conversation (/api/prompt/many). One call holds up to 8 screens and
// 120 KB of their markup; more go in groups, in plan order. What comes back is applied screen by screen, one step to undo
// each, without moving the selection; a screen left as it was always says why. A question applies nothing and stops the rest.
// Adding screens, filling a blank, frames and links are done as before.
const MANY = { screens: 8, bytes: 120 * 1024 };
/** The screens to change ({ html, … }), in groups of one call each, in their order. */
function groupsOf(items) {
  const out = [], bytes = (html) => new TextEncoder().encode(html).length;
  let group = [], size = 0;
  for (const it of items) {
    const n = bytes(it.html);
    if (group.length && (group.length >= MANY.screens || size + n > MANY.bytes)) { out.push(group); group = []; size = 0; }
    group.push(it); size += n;
  }
  if (group.length) out.push(group);
  return out;
}
/** A copy's markup, its <title> its own (names spec §1): "<screen> - <its state>", the screen's name where the copy is a state
 *  of the same screen, else its own stem made readable. A copy kept its source's title before, and read as its source. */
function copyTitled(from, file) {
  const doc = new DOMParser().parseFromString(serialize(from), "text/html");
  const screen = slugOf(file) === slugOf(from.file) ? nameOf(from.file).screen : readable(slugOf(file));
  (doc.querySelector("title") || doc.head.appendChild(doc.createElement("title"))).textContent = `${screen} - ${readable(stateOf(file))}`;
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}
/** The working line while a group is changed: "Changing 5 screens…", "Changing 03-amount--default…", "Changing screens 1–8 of 12…". */
function changingLine(groups, i) {
  const total = groups.reduce((n, g) => n + g.length, 0), from = groups.slice(0, i).reduce((n, g) => n + g.length, 0) + 1, g = groups[i];
  if (groups.length > 1) return g.length > 1 ? `Changing screens ${from}–${from + g.length - 1} of ${total}…` : `Changing screen ${from} of ${total}…`;
  return g.length > 1 ? `Changing ${g.length} screens…` : `Changing ${nameOf(g[0].screen.file).label}…`;
}
/** A note from the server or the model, after "not changed: ": its first letter small when it starts a sentence. */
const lowered = (v) => String(v || "").replace(/\s+/g, " ").trim().replace(/^\p{Lu}(?=\p{Ll})/u, (c) => c.toLowerCase());
/** One call for a group of screens ({ screen, el, html, instruction? }), kind "file" (a plan's steps, with its reply) or
 *  "screens" (selected by hand). Returns rows, one per screen in order: { changed, note }, a note whenever it was not
 *  changed; or asked, the model's question, with nothing applied. cost: the call's, once. left: what was left out that is
 *  about no screen of the group. Never throws for a refusal. */
async function changeGroup(group, { kind, request, reply = "", files, run }) {
  // A screen that holds code is left out of the call and says so in its row (D12, #39); with none left, no call is made.
  const kept = group.filter((it) => modelKept(it.screen));
  if (kept.length) {
    const rest = group.filter((it) => !kept.includes(it)), r = rest.length ? await changeGroup(rest, { kind, request, reply, files, run }) : { cost: 0, rows: [], left: [] };
    if (r.asked) return r;
    return { ...r, rows: group.map((it) => (kept.includes(it) ? { changed: false, note: MODEL_KEPT } : r.rows[rest.indexOf(it)])) };
  }
  const flow = state.flow; // as changeLayer: an answer that arrives in another file is not applied
  run.ctl = new AbortController();
  const res = await post("/api/prompt/many", { flow: state.flow, kind, request: request.slice(0, 2000),
    screens: group.map((it) => ({ file: it.screen.file, html: it.html, ...(kind === "file" && it.instruction ? { instruction: it.instruction.slice(0, 2000) } : {}), ...editsFor(it.screen) })),
    ...(kind === "file" && reply ? { reply: reply.slice(0, 4000) } : {}), ...(run.talk?.length ? { conversation: run.talk.slice(-13) } : {}),
    ...componentsFor(group.map((it) => it.screen)), ...(files.length ? { attachments: files } : {}), ...webPages.body(run.pages) }, run.ctl.signal, run.progress);
  if (!res.ok) { const why = await refusal(res); return { cost: 0, rows: group.map(() => ({ changed: false, note: why })), left: [] }; }
  const out = await res.json(), cost = out.costUsd || 0;
  run.answered = true; // as changeLayer's
  if (out.action === "ask") return { cost, asked: out.summary || "", rows: [], left: [] };
  if (state.flow !== flow) return { cost, away: true, rows: group.map(() => ({ changed: false, note: "", away: true })), left: [] }; // its steps wait, and the end says why
  if (out.left?.length) logToBaker("prompt left", out.left.join("\n").slice(0, 4000)); // the log's, never shown (#39, §1)
  const rows = group.map((it) => {
    const mine = droppedIn(out, it.screen.file); // what the server took out of this screen's answer, or didn't keep
    const a = (out.screens || []).find((x) => x.file === it.screen.file);
    if (!state.screens.includes(it.screen) || !it.screen.doc.contains(it.el)) return { changed: false, note: "it was changed meanwhile, so it was left as it is" };
    // A screen's `why` is the page's words, whatever its note says (§4.4, Fix all's §13.2 cases 4 and 5), its lines under case 5.
    if (a?.why === "none-kept") { const own = "baker couldn’t keep any of the model’s changes to it"; return { changed: false, own, dropped: mine, note: [`${own}.`, ...droppedLines(mine, "screen").map(droppedText)].join("\n") }; }
    if (a?.why === "too-large") return { changed: false, note: "the model’s answer for it was larger than Claudesign takes for one screen" };
    if (!a || a.status !== "changed") return { changed: false, note: lowered(a?.note) || NO_CHANGE };
    return applied(it.screen, it.el, a, `Prompt: ${(it.instruction || request).slice(0, 40)}`, { dropped: mine });
  });
  return { cost, rows, left: droppedLines(droppedIn(out, ""), "screen").map(droppedText) }; // about no screen sent: once, at the answer's level
}
/** What a screen is, in a few lines, for a model that is deciding what to do to the file: its state, its components, its words. */
function outlineOf(screen) {
  const names = [], walk = (list) => { for (const l of list) { if (l.drawn) continue; if (l.known && !names.includes(l.name)) names.push(l.name); walk(l.children); } }; // a model is given the markup's layers only (C15, M6)
  walk(layersOf(screen));
  return `state: ${stateOf(screen.file)}\n${tappableOf(screen)}components: ${names.slice(0, 20).join(", ") || "none"}\nwords: ${(screen.doc.body.textContent || "").replace(/\s+/g, " ").trim()}`.slice(0, 1600);
}
// What on a screen can be tapped, for a prototype link: by its layer's id, with what it says and where it goes now. The
// outermost of nested ones (a row that is a link holds a label): that is what a finger lands on.
const TAPPABLE = "button, a, [role=button], [role=tab], [role=link], [role=menuitem], input[type=submit], input[type=button], [data-go]";
const TAPPABLE_CLASS = /(^|[-_])(button|btn|tab|item|action|card|row|chip|link|cell|tile|option)($|[-_])/;
function tappableOf(screen) {
  const all = [...screen.doc.body.querySelectorAll(`[${LAYER}]`)].filter((el) => el.matches(TAPPABLE) || [...el.classList].some((c) => TAPPABLE_CLASS.test(c)));
  const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  const words = (el) => { const w = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = []; while (w.nextNode()) out.push(w.currentNode.data); return out.join(" "); }; // an inert document has no innerText
  const said = (el) => (el.getAttribute("aria-label") || words(el) || el.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 30);
  const list = outer.slice(0, 30).map((el) => `${el.getAttribute(LAYER)} "${said(el)}"${goesTo(el) ? ` → ${goesTo(el)}` : ""}`);
  return list.length ? `tappable: ${list.join("; ")}\n` : "";
}
/** Where a tap on an element goes: its prototype link, or a link to a screen of the file. */
const goesTo = (el) => el.getAttribute("data-go") || (/^[a-z0-9][a-z0-9-]*\.html$/.test(el.getAttribute("href") || "") ? el.getAttribute("href").replace(/\.html$/, "") : "");
// A screen in focus, for the model planning a request about the whole file (owner, 2026-12-03: it said "I can't see how the
// screens look", and a field's value was not in the short outline): its state and what can be tapped, then its layers as a
// tree, one a line, indented two spaces a depth: the layer's id (the name the model that edits the screen sees on the same
// element), its component (or its tag), the words it holds itself (not those of a layer inside it), a field's value and
// placeholder, and where a tap goes. No markup, classes or styles. At most 4,000 characters; past that, a last line "…".
const TREE = { chars: 4000, words: 60 };
const FIELD = new Set(["input", "textarea", "select"]);
function treeOf(screen) {
  const say = (v) => { v = String(v ?? "").replace(/\s+/g, " ").trim(); return JSON.stringify(v.length > TREE.words ? v.slice(0, TREE.words - 1) + "…" : v); };
  const valueOf = (f) => (f.localName === "select" ? f.selectedOptions?.[0]?.textContent ?? f.value : f.value) || "";
  const lines = [`state: ${stateOf(screen.file)}`, ...tappableOf(screen).split("\n").filter(Boolean), "layers:"];
  let size = lines.join("\n").length, full = false;
  const walk = (list, depth) => {
    for (const l of list) {
      if (full) return;
      if (l.drawn) continue; // a model is given the markup's layers only (C15, M6)
      const el = l.el, inner = new Set(l.instance ? [] : l.children.map((c) => c.el)), words = [], fields = FIELD.has(el.localName) ? [el] : []; // an instance says its words; its texts have no ids of the screen's
      // What it holds itself: its text and its fields, outside the layers inside it (a design system whose layers are only its
      // components keeps a label or an input in plain elements under the component).
      const own = (node) => { for (const n of node.childNodes) { if (n.nodeType === 3) words.push(n.data); else if (n.nodeType === 1 && !inner.has(n) && !["svg", "style", "script", "template"].includes(n.localName)) { if (FIELD.has(n.localName)) fields.push(n); else if (n.localName !== "option") own(n); } } };
      if (el.localName !== "svg" && el.localName !== "textarea" && el.localName !== "select") own(el);
      const text = words.join(" ").replace(/\s+/g, " ").trim() || el.getAttribute("aria-label") || "";
      const line = [`${"  ".repeat(depth)}${el.getAttribute(LAYER) || "?"} ${l.known || l.instance ? l.name : el.localName}`, text && say(text),
        ...fields.flatMap((f) => [valueOf(f) && `value=${say(valueOf(f))}`, f.getAttribute("placeholder") && `placeholder=${say(f.getAttribute("placeholder"))}`]),
        goesTo(el) && `→ ${goesTo(el)}`].filter(Boolean).join(" ");
      if (size + line.length + 1 > TREE.chars - 2) { lines.push("…"); full = true; return; }
      lines.push(line); size += line.length + 1;
      if (!l.instance) walk(l.children, depth + 1);
    }
  };
  walk(layersOf(screen), 0);
  return lines.join("\n");
}
/** The file's screens for the model planning a request about the whole file: the ones in focus (named in the request, then
 *  those on the page shown) as a tree of layers, the others short (outlineOf). Within the server's bounds (dev-server.mjs,
 *  FILE_ASK): 80 screens, 48,000 characters in all. Over that, the screens least in focus go short first, the last on the
 *  page before those named; then the short ones are cut evenly. */
const OUTLINE = { screens: 80, total: 48000 };
function outlineFor(request) {
  const asked = request.toLowerCase().replace(/[\s_]+/g, "-");
  const named = (s) => { const slug = slugOf(s.file).toLowerCase(), bare = slug.replace(/^\d+-/, ""); return asked.includes(slug) || (bare.length > 3 && asked.includes(bare)); };
  const out = state.screens.slice(0, OUTLINE.screens).map((s) => ({ file: s.file, short: outlineOf(s), rank: named(s) ? 0 : onPage(s.file) ? 1 : 2, s }));
  for (const o of out) if (o.rank < 2) o.tree = treeOf(o.s);
  const total = () => out.reduce((n, o) => n + (o.tree ?? o.short).length, 0);
  const least = out.filter((o) => o.tree).sort((a, b) => a.rank - b.rank); // stable: in the file's order within each
  while (total() > OUTLINE.total && least.length) delete least.pop().tree;
  if (total() > OUTLINE.total) { const each = Math.floor(OUTLINE.total / out.length); for (const o of out) o.short = o.short.slice(0, each); }
  return out.map((o) => (o.tree ? { file: o.file, text: o.tree, focus: true } : { file: o.file, text: o.short }));
}
/** The talk with the file: the model answers and lists what to do; each thing is carried out where the designer can see
 *  it: new screens take their place on the canvas and are built, copies are made, screens are changed one by one.
 *  It can be stopped at any point; what was done stays, each change one that can be undone. Nothing is ever removed. */
/** A quick start: no brief. The file is made at once with one empty screen, opened, and the request goes to its chat as
 *  its first message, with what was attached. From there it is the talk with the file: the model builds, and asks when it
 *  cannot go on without the designer's word. */
async function startQuick({ request, project, profile, device, files = [] }) {
  const words = request.split("\n")[0].trim(), name = words.length > 40 ? words.slice(0, 40).replace(/\s+\S*$/, "") || words.slice(0, 40) : words;
  const made = await newFlow.startEmpty({ name, project, profile, device, unique: true }); // its blank shows: the model is only asked yet
  if (!made) return;
  if (state.sel) select(null); // nothing selected: the talk is with the file
  attached.splice(0, attached.length, ...files); renderAttached();
  // The pages in the composer were added in another file (spec-add-a-page.md §6): they go as its files do, a read still running
  // stopped, and the toast says so (F6). The new file's request is not held for them: their chip is not where the designer is.
  const left = webPages.take(), dropped = droppedWeb(left); // its answers and its site too (§14.4; spec-add-website.md §6)
  if (dropped) notify(dropped);
  // Not ready to send (the composer busy, or the chosen model off since the page was drawn, 4b.1 §6): the request waits in the
  // box with what was attached, the blank is there to see, and nothing is said or stored in the chat. The composer's own guards
  // say why it can't be sent. Send is painted again for the box's new text, as typing would (its empty-box reason, F7).
  if (ask.busy || OFF.includes(chosen(state.model).status) || !promptScope() || promptScope().kind !== "all") { $("prompt-text").value = request.slice(0, 2000); renderPrompt(); build(); return; }
  await sendToFile(request.slice(0, 2000));
}
// What was attached to the talk with a file goes with every message of that talk, not only the one it came with: an
// answer to the model's question is about the same spreadsheet. Kept in this page only (nothing attached is stored), so
// after a reload it has to be attached again.
const talkFiles = new Map(); // flow → the files of its talk
async function sendToFile(typed) {
  tellEdits(); // before the talk is read, so what was done by hand is in it
  const text = $("prompt-text"), fresh = attached.splice(0), flow = state.flow, named = (f) => f.replace(/\.html$/, ""), talk = conversation(13, true), said = conversation(13); // one more than the server keeps (M-2); said: for the model changing the screens (no hand edits: each screen gets its own)
  if (fresh.length) talkFiles.set(flow, fresh); else if (!talk.length) talkFiles.delete(flow); // a new talk starts with nothing
  const files = fresh.length ? fresh : talkFiles.get(flow) || [], pages = webPages.take(flow, talk.length > 0); // its pages as its files: kept for the talk (§6)
  renderAttached();
  let seat; ask.thread = []; ask.file = false; // the composer's seat, taken first thing in the try
  // The blank stays on the canvas while the model is asked (4b.1 §7): it leaves only when this file's build claims it
  // (hiddenBlank), and comes back if that build ends with it not built.
  const you = say({ role: "you", text: typed, scope: "Whole file", ...(files.length ? { files: files.map((f) => f.name) } : {}), ...(pages.shown.length ? { pages: pages.shown } : {}), ...webPages.said(pages) }); // with what was attached before, if the talk goes on
  const run = { stop: false, ctl: new AbortController(), build: {}, talk: said, pages };
  const reply = say({ role: "model", text: "Thinking…", pending: true, since: Date.now(), stop: () => { run.stop = true; run.ctl?.abort(); run.build.stop?.(); } });
  run.progress = progressTo(reply);
  text.value = ""; text.style.height = "auto";
  renderPrompt();
  let cost = 0, question = null; // the model's question, and the screen it is about when there is one
  const made = []; // the screens the plan added or filled and the build made: a build answer's (C2 step 6, §1)
  let builtRows = []; // the build's rows, for the screens it made with code taken out (§4.5)
  // The screens it changes: its chat waits for them to be written (ab777cf). Its steps are told apart from the steps before it
  // as a set: a reading again keeps this same history, drops the steps of the screens the disk rewrote and leaves gap markers
  // (keepHistory), so a count would point elsewhere. A step with no screen (a gap marker, a page's step) is not waited on.
  // With them, a screen it added that reading it again changed (an instance filled), which no server wrote (66e509c).
  const hist = state.history, from = new Set(hist.slice(0, state.done)), ours = new Set();
  // Read again for the model's work: the view, the zoom and the selection stay (C6).
  // Only while the designer is in this file's editor: from another file, the dashboard or a design system's page, a reopen would
  // pull them back (C6). Elsewhere what was written is read at the file's next open (staleIfAway).
  const reopen = () => (inEditorOf(flow) ? openFlow(flow, true, true) : staleIfAway(flow));
  // Another file opened meanwhile: this file's history and its place are in its session (stash), and still counted.
  const changed = () => {
    const here = state.flow === flow, done = here && state.history === hist ? state.done : !here && sessions.get(flow)?.history === hist ? sessions.get(flow).done : 0;
    const mine = new Set(hist.slice(0, done).filter((x) => !from.has(x) && x.screen).map((x) => x.screen));
    if (here) for (const s of state.screens) if (ours.has(s.file) && s.touched && serialize(s) !== s.saved) mine.add(s);
    return mine.size ? { unsaved: mine } : {};
  };
  const money = () => `$${cost.toFixed(2)}`;
  // However it ends (refused, failed, stopped, a question, or a build that did not fill it), a blank no build holds is drawn
  // again in its place, with the view and the selection as they are (4b.1 §7; C6).
  const blankBack = () => { if (state.flow === flow && state.view === "editor" && state.screens.some((s) => onPage(s.file) && isBlank(s) && !hiddenBlank(s) && !canvas.items.some((it) => it.frame.screen.file === s.file))) build({ still: true }); };
  // blankBack before changed(): a step its redraw writes (a text being edited is ended) is in the set the chat save waits on (ab777cf).
  // The message settles and the lock goes first, so a throw in blankBack or changed() can't leave them held (F15); it is logged.
  const finish = (fields) => {
    const away = !run.stop && !question && state.flow !== flow;
    settleSteps(reply.steps, run.stop ? "it was stopped before this" : question ? "the model asked a question first" : away ? AWAY_WHY : "");
    Object.assign(reply, { pending: false, stop: null, worked: Date.now() - reply.since }, fields, awayNote(reply, away, fields));
    if (!run.answered) you.unsent = reply.unsent = true; // refused, not reached or stopped before the plan came back: never in a later request's talk
    freeComposer(seat);
    try { blankBack(); Object.assign(reply, changed()); } catch (e) { logToBaker("request end", String(e?.stack || e).slice(0, 4000)); }
    staleIfAway(flow); // what it wrote while another file was open is read at this file's next open
    renderChat(); renderPrompt(); if (state.flow !== flow) queueChatSave(flow);
  };
  try {
    seat = holdComposer(); renderPrompt();
    const held = [...(state.held || new Map()).keys()]; // D12: the server leaves these out by name; never their markup (#39, Model's contract)
    const res = await post("/api/file/ask", { flow, ...(state.page ? { page: state.page } : {}), ...(held.length ? { held } : {}), request: typed.slice(0, 2000), outline: outlineFor(typed), ...(talk.length ? { talk } : {}), ...(files.length ? { attachments: files } : {}), ...webPages.body(pages) }, run.ctl.signal, run.progress);
    if (!res.ok) return finish({ text: `The model could not be asked: ${await refusal(res)}`, error: true });
    const out = await res.json();
    run.answered = true;
    cost += out.costUsd || 0;
    // A blank screen (a file just started has one) that the model fills while it adds others is built with them, as one
    // flow by one hand, not changed on its own: it comes first, where it is.
    const blank = (a) => { const s = state.screens.find((x) => x.file === a.file); return !!s && isBlank(s); };
    const steps = out.actions, adds = steps.filter((a) => a.kind === "add"), copies = steps.filter((a) => a.kind === "copy"), frames = steps.filter((a) => a.kind === "frame"), notes = [];
    const fills = adds.length ? steps.filter((a) => a.kind === "edit" && blank(a)) : [];
    const empty = new Set(steps.filter((a) => a.kind === "edit" && !fills.includes(a) && blank(a))); // a blank filled on its own, as before
    if (out.dropped) notes.push(`${out.dropped} ${out.dropped === 1 ? "thing it proposed was" : "things it proposed were"} left out: not something Claudesign can do to this file.${(out.droppedWhy || []).length ? " " + out.droppedWhy.join("; ") + "." : ""}`);
    if (!steps.length) { ask.file = /\?/.test(out.reply); return finish({ text: out.reply, notes, meta: usedBy(out), cost }); } // a question: the next message is its answer
    // The plan, as a checklist that follows the work: each action of the model's is a step.
    const stepOf = new Map(steps.map((a) => [a, { kind: a.kind === "link" ? "link" : ["add", "copy", "frame"].includes(a.kind) ? "add" : "change", ...(typeof a.file === "string" && a.file && { file: a.file }), label: a.kind === "add" ? `Add ${named(a.file)}` : a.kind === "copy" ? `Copy ${named(a.from)} as ${named(a.file)}` : a.kind === "frame" ? `Add the frame ${a.name}` : a.kind === "link" ? `Link ${named(a.file)} → ${a.to === "back" ? "back" : a.to}` : `Change ${named(a.file)}`, status: "waiting" }]));
    reply.steps = [...stepOf.values()];
    // Another file opened while the model was asked: nothing of the plan is run, and every step says why (AWAY_WHY, awayNote).
    if (state.flow !== flow) return finish({ text: out.reply, notes, cost, meta: [`Done: 0 of ${steps.length} ${steps.length === 1 ? "step" : "steps"}`, out.model, money()].filter(Boolean).join(" · ") });
    for (const a of [...fills, ...adds, ...copies]) ours.add(a.file);
    const mark = (a, status, reason = "") => { const s = stepOf.get(a); if (s) { s.status = status; if (reason) s.reason = reason; else delete s.reason; } renderChat(); }; // a failed step always says why
    const saying = (now) => { reply.text = `${out.reply}\n\n${now}`; renderChat(); };
    let done = 0;
    // New screens first: they join the file's plan, take their place on the canvas, and are built. Then copies. Then changes.
    // Each wait in it is followed by a look at which file is open: another one's screens are never read, saved or copied from.
    if ((adds.length || copies.length) && state.flow === flow) {
      for (const a of [...fills, ...adds, ...copies]) mark(a, "active");
      saying(`Adding ${adds.length + copies.length} ${adds.length + copies.length === 1 ? "screen" : "screens"}…`);
      if (unsaved().length) await save({ auto: true }); // the file is read again below: what is unsaved is saved first
      const joined = state.flow === flow && await post("/api/flow/extend", { flow, ...(state.flow === flow && state.page ? { page: state.page } : {}), screens: [...adds, ...copies].map((a) => ({ file: a.file, template: a.template, components: a.components, ...(a.section ? { section: a.section } : {}) })), notes: [...fills, ...adds].map((a) => ({ file: a.file, text: a.instruction })) });
      if (!joined) { /* another file opened: the steps wait, and the end says why */ }
      else if (!joined.ok) { const why = await refusal(joined); notes.push(`No screen was added: ${why}`); for (const a of [...fills, ...adds, ...copies]) mark(a, "failed", `no screen was added: ${why}`); }
      else {
        for (const a of copies) {
          if (state.flow !== flow) break;
          const from = state.screens.find((s) => s.file === a.from), kept = from && (await post("/api/save", { flow, file: a.file, html: copyTitled(from, a.file) }));
          if (kept?.ok) { done++; mark(a, "done"); } else { notes.push(`${named(a.file)}: the copy could not be made`); mark(a, "failed", "the copy could not be made"); }
        }
        await reopen();
        if (adds.length && !run.stop && state.flow === flow) {
          const together = [...fills.map((a) => ({ file: a.file, template: "", components: [] })), ...adds.map((a) => ({ file: a.file, template: a.template, components: a.components }))];
          saying(`Building ${together.length} ${together.length === 1 ? "screen" : "screens"}: watch the canvas.`);
          // Readiness asked again before each build request (4b.1 §8): a model turned off meanwhile sends nothing; the row says why.
          const gate = () => { const on = chosen(state.model); return OFF.includes(on.status) ? sayFor(on.reason, { name: (state.models || []).find((x) => x.id === state.model)?.name }) : ""; };
          // The build reports into this reply, never in a message of its own (canvas-progress-block-ux.md §7): its rows turn the
          // adds' and fills' steps, the line says where it is, and the canvas shows it as the new-file build's does.
          const report = (ref, p) => {
            if (p.warning) takeProgress(reply, { warning: p.warning }); // M-1 (F6): a build call's warning, on this reply
            if (!builds.get(ref)?.msg?.pending) builds.set(ref, { ...p, msg: null }); // a build still drawing its own message keeps its entry (F15)
            for (const a of [...fills, ...adds]) { const row = p.rows.find((x) => x.file === a.file), s = stepOf.get(a); if (!row || !s) continue; s.status = row.status === "built" ? "done" : row.status === "building" ? "active" : row.status === "failed" ? "failed" : "waiting"; const why = row.status === "failed" ? rowReason(row) : row.status === "skipped" ? row.note : ""; if (why) s.reason = why; else delete s.reason; } // G from why (§4.5); the switch's words on a step not built again
            const now = p.rows.find((x) => x.status === "building"), n = p.rows.filter((x) => x.status === "built").length;
            if (!p.done) saying(now ? `Building ${n + 1} of ${p.rows.length}: ${named(now.file)}${p.stopping ? ". Stopping after this one" : ""}` : `Building ${p.rows.length} ${p.rows.length === 1 ? "screen" : "screens"}: watch the canvas.`);
            if (state.view === "editor" && state.flow === ref) { renderChat(); showGhosts(); }
          };
          const built = await newFlow.build(flow, together, files, run.build, together.length === 1 ? nameOf(together[0].file).label : "", gate, report);
          cost += built.spent || 0;
          builtRows = built.rows;
          for (const row of built.rows) { if (row.status === "built") { done++; made.push(row.file); } else notes.push(`${named(row.file)}: ${notBuilt(row)}`); }
          for (const a of [...fills, ...adds]) { const row = built.rows.find((x) => x.file === a.file); mark(a, row?.status === "built" ? "done" : row?.status === "skipped" || !row ? "waiting" : "failed", !row || row.status === "built" ? "" : row.status === "skipped" ? row.note : rowReason(row)); } // a step stopped before keeps settleSteps' words
          if (state.flow === flow && !unsaved().length) await reopen();
        }
      }
    }
    // Frames: each takes its place in its section (a new title makes one), empty, then is filled by prompt as a blank screen is.
    if (frames.length && !run.stop && state.flow === flow) {
      saying(`Adding ${frames.length} ${frames.length === 1 ? "frame" : "frames"}…`);
      if (unsaved().length) await save({ auto: true });
      for (const a of frames) {
        if (state.flow !== flow) break; // its page is this file's: never another's
        const made = await post("/api/frame/create", { flow, page: state.page, title: a.section || "", name: a.name, width: a.width, height: a.height });
        if (made.ok) ours.add(a.file = (await made.json()).file); else { const why = `the frame could not be added: ${await refusal(made)}`; notes.push(`${a.name}: ${why}`); mark(a, "failed", why); }
      }
      await reopen();
    }
    // Links: written by Baker on the layer, at once, each an undoable step; nothing of the screen's markup changes.
    for (const a of steps.filter((x) => x.kind === "link")) {
      if (run.stop || state.flow !== flow) break;
      const screen = state.screens.find((s) => s.file === a.file), el = screen?.doc.querySelector(`[${LAYER}="${a.layer}"]`);
      if (!el) { notes.push(`${named(a.file)}: the layer to link is not on it`); mark(a, "failed", "the layer to link is not on it"); continue; }
      const next = el.cloneNode(true); next.setAttribute("data-go", a.to);
      const told = $("toast").textContent, at = state.done, wrote = replace(screen, el, next, `Link to ${a.to === "back" ? "back" : nameOf(a.to).label}`, next, undefined, "model"); // the designer reads the target's name; the model keeps its file (said)
      if (wrote && state.done > at) state.history[state.done - 1].said = `Link to ${a.to}`;
      if (wrote) firstLinkStart(screen, linkOf(el) || "", at, told); // the planner's link counts as a link (step 5, L); the selection stays (C6)
      if (wrote || el.getAttribute("data-go") === a.to) { done++; mark(a, "done"); } else mark(a, "failed", "the link could not be written on the layer");
    }
    // Frames, and a blank screen filled on its own: one prompt each, as before.
    const alone = [...frames.filter((a) => a.file), ...steps.filter((a) => empty.has(a))];
    for (const [i, a] of alone.entries()) {
      if (run.stop || state.flow !== flow) break;
      const screen = state.screens.find((s) => s.file === a.file);
      if (!screen) { notes.push(`${named(a.file)}: not changed: it is not in the file`); mark(a, "failed", "it is not in the file"); continue; }
      mark(a, "active");
      saying(`${a.kind === "frame" ? "Building" : "Changing"} ${i + 1} of ${alone.length}: ${a.kind === "frame" ? a.name : named(a.file)}`);
      const r = await changeScreen(screen, a.instruction, files, run, "file");
      cost += r.cost;
      if (r.changed) done++;
      mark(a, r.changed ? "done" : r.asked || r.away ? "waiting" : "failed", r.changed || r.asked || r.away ? "" : r.note || NO_CHANGE);
      // A blank screen is kept off the canvas until it is designed (hiddenBlank): when a step has just designed it, it takes
      // its place now, not only when the file is opened again (seen 2026-12-02: two prompts, the screen saved, nothing shown).
      if (r.changed && state.flow === flow && !canvas.items.some((it) => it.frame.screen === screen)) build({ still: true });
      if (r.changed && r.note) notes.push(`${named(a.file)}: ${r.note}`);
      if (!r.changed && !r.asked && !r.away) notes.push(`${named(a.file)}: not changed: ${r.note || NO_CHANGE}`);
      // A step that needs the designer's word stops the rest: the others would ask the same, each at its own cost.
      if (r.asked) { question = { file: named(a.file), text: r.asked }; break; }
    }
    // The changes to built screens, and the copies that differ from their source: together, one call a group (changeGroup),
    // in plan order. A copy's step was done when it was made; a change that fails on it is a note.
    const changes = steps.filter((a) => (a.kind === "copy" && a.instruction) || (a.kind === "edit" && !fills.includes(a) && !empty.has(a)));
    if (changes.length && !question && !run.stop && state.flow === flow) {
      const items = [], byFile = new Map();
      for (const a of changes) {
        const screen = state.screens.find((s) => s.file === a.file), el = screen && rootOf(screen);
        const why = !screen ? "it is not in the file" : !el ? "it has more than one root element" : "";
        if (why) { notes.push(`${named(a.file)}: not changed: ${why}`); if (a.kind !== "copy") mark(a, "failed", why); continue; }
        const it = byFile.get(a.file); // a screen the plan changes twice goes once, with both instructions
        if (it) { it.acts.push(a); it.instruction += `\n\n${a.instruction}`; continue; }
        items.push({ screen, el, html: el.outerHTML, instruction: a.instruction || "", acts: [a] }); byFile.set(a.file, items.at(-1));
      }
      const groups = groupsOf(items), stepsOf = (it) => it.acts.filter((a) => a.kind !== "copy").map((a) => stepOf.get(a));
      for (const [g, group] of groups.entries()) {
        if (run.stop || state.flow !== flow) break;
        for (const it of group) for (const s of stepsOf(it)) s.status = "active"; // one call, one wait: the group's steps turn together
        saying(changingLine(groups, g));
        const r = await changeGroup(group, { kind: "file", request: typed, reply: out.reply, files, run });
        cost += r.cost;
        if (r.asked) { question = { file: group.length === 1 ? named(group[0].screen.file) : "", text: r.asked }; break; } // nothing of it was applied
        group.forEach((it, k) => {
          const row = r.rows[k], name = named(it.screen.file);
          if (row.away) { for (const s of stepsOf(it)) { s.status = "waiting"; delete s.reason; } return; } // the end gives AWAY_WHY
          for (const s of stepsOf(it)) { s.status = row.changed ? "done" : "failed"; if (row.changed) { done++; delete s.reason; } else s.reason = row.note; }
          notes.push(...(row.changed ? (row.note ? [`${name}: ${row.note}`] : []) : [`${name}: not changed: ${row.note}`]));
          if (row.changed && state.flow === flow && !canvas.items.some((x) => x.frame.screen === it.screen)) build({ still: true });
        });
        notes.push(...r.left);
        renderChat(); // the group's steps change together
      }
    }
    ask.file = !!question;
    // The reply is the model's, in the designer's language; what Baker says about the run (how far it got) is in the note under it.
    finish({ text: `${out.reply}${question ? `\n\n${question.text}` : ""}`, notes: notes.slice(0, 40), cost, ...(made.length && { kind: "build", built: made, ...(takenFiles(builtRows).length && { taken: takenFiles(builtRows) }) }),
      meta: [run.stop && "Stopped", `Done: ${done} of ${steps.length} ${steps.length === 1 ? "step" : "steps"}`, question && `asks before going on${question.file ? ` with ${question.file}` : ""}`, out.model, money()].filter(Boolean).join(" · ") });
  } catch (e) {
    finish(e.name === "AbortError" ? { text: "Stopped. Nothing more was changed." } : { text: failedWhy(e, "Something went wrong in Claudesign, so this wasn’t finished.") || `It could not be finished: ${e.message}`, error: true });
  } finally {
    freeComposer(seat);
  }
}

// Stop always stops: a fresh press, at any time, and the keyboard (Enter or Space on the button, whose click counts 0). The
// one press set aside is the rest of the double click that sent the request: Send turns into Stop under the pointer, and
// the press that follows Send's in the same multi-click (its click count one more) lands on Stop (F5). The click count is
// the system's own double-click time and distance, so no time of Baker's decides it (coordinator, 2026-12-19, F6, F7;
// superseding 8863cfc's "Stop ignores a press in its first 500 ms", which also swallowed a single early Stop).
let sendPress = 0; // the click count of the press now submitting, read once by the submit that follows it
$("prompt-send").addEventListener("click", (e) => { sendPress = e.detail; });
$("prompt").addEventListener("submit", (e) => { e.preventDefault(); const press = e.submitter === $("prompt-send") ? sendPress : 0; sendPress = 0; if ($("prompt-send").getAttribute("aria-disabled") === "true") return; /* a reason holds: nothing is sent, nothing said; the line and the tooltip say why (C3 §1.3) */ const running = state.flow && e.submitter === $("prompt-send") ? chat().find((m) => m.pending && m.stop) : null; if (running && press >= 2 && press === running.pressed + 1) { running.pressed = press; return; } /* the rest of the double click that sent it: never a Stop (F5) */ if (running) { running.stopping = true; running.stop(); renderChat(); } else { sendPrompt(); const sent = press && state.flow ? chat().find((m) => m.pending && m.stop) : null; if (sent) sent.pressed = press; } }); // stopping: its header says “Stopping” until it settles (§2.2); pressed: the click count that sent it (a run is made before sendPrompt's first await)
$("chat-jump").append(icon("chevron-down"));
$("chat-jump").addEventListener("click", () => { const box = $("chat"); box.scrollTop = box.scrollHeight; chatFollow = true; $("chat-jump").hidden = true; });
for (const e of ["wheel", "touchmove", "keydown"]) $("chat").addEventListener(e, () => { chatHand = Date.now(); }, { passive: true });
$("chat").addEventListener("pointerdown", () => { chatHand = Infinity; });
$("chat").addEventListener("handscroll", (e) => { chatHand = e.detail?.held ? Infinity : Date.now(); }); // Baker's thumb, drawn outside the list (scrollbars.js)
addEventListener("pointerup", () => { if (chatHand === Infinity) chatHand = Date.now(); });
$("chat").addEventListener("scroll", () => {
  const box = $("chat"), end = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  if (Date.now() - chatHand < 600 || end) chatFollow = end; // the reader's own scrolling decides; the page's own way to the end does not
  $("chat-jump").hidden = end;
}, { passive: true });
$("prompt-text").addEventListener("input", (e) => { e.target.style.height = "auto"; e.target.style.height = e.target.scrollHeight + "px"; renderPrompt(); });
$("prompt-text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); if ($("prompt-send").getAttribute("aria-disabled") !== "true" || requestRunning()) sendPrompt(); } // a reason holds: the draft stays (C3 §1.3); a request running says why (sendPrompt)
  else if (e.key === "Escape") e.target.blur(); // back to the canvas; the next Esc steps out of the selection
});

// ── Review ──────────────────────────────────────────────────────────────────
// The design system's reviewers (Baker's own where it brings none), run on the selected screen as it is now (saved
// or not). They get its markup and the measurements taken in the live frame; they do not see
// the rendering. A review describes one version of the screen: once the screen changes it is
// kept for reading but marked out of date, and its markers come off the canvas.
const critics = () => state.ds.critics || []; // the profile's reviewers
const SEVERITY = { blocker: "#e5484d", major: "#f76808", minor: "#8d8d8d" };
const RANK = ["blocker", "major", "minor"];
let reviewing = false;

/** Another request to the model is running (a prompt, a build, a review, a Fix): Review and Fix wait for it (C2 step 2, §2, §5). */
const requestRunning = () => ask.busy || (!!state.flow && chat().some((m) => m.pending && m.stop));
// Review is at the chip row's right (C2 step 2, §1, §2). It keeps one label in every state (F11): busy is whileBusy's (a
// spinner alone, its width held), unavailable is aria-disabled, so its tooltip shows in WebKit too. The group shows for one
// selected screen or layer in a file with reviewers; a run goes on out of sight.
function renderReviewButton() {
  const start = $("review-start"), button = $("review"), screen = state.sel?.item.frame.screen;
  start.hidden = !screen || !critics().length || state.multi?.length > 1 || $("prompt-top").hidden || looking(); // several selected: hidden (owner, 2026-12-07: "Hide it"); a shared link or a viewer can't review
  if (screen && button.getAttribute("aria-busy") !== "true") { // busy: whileBusy holds it, and the tooltip it was pressed with
    const off = offReason(); // the chosen model can't be asked (C3 §0), below busy
    const why = modelKept(screen) ? modelKeptWhy(screen) : !rootOf(screen) ? "This screen has more than one top layer, so it can’t be reviewed." : requestRunning() ? sayFor("busy-here") : off ? sayFor(off.key, off) : ""; // held or holding code: never sent (D12, #39 §7)
    if (why) button.setAttribute("aria-disabled", "true"); else button.removeAttribute("aria-disabled");
    if (off && !$("prompt-held").hidden) button.setAttribute("aria-describedby", "prompt-ready"); else button.removeAttribute("aria-describedby"); // the composer's line says it (C3 §1.1)
    button.title = why || (state.sel.el ? "Review the screen this layer is on" : "Review the selected screen"); // §1a: the label is "Review"; the tooltip says which screen
  }
  reviewRoom();
}

const reviewFresh = (screen) => !!screen.review && screen.review.of === serialize(screen);
/** The layer a finding is about. Looked up by id each time: an undo restores the same ids on
 *  new elements, so a finding must not hold on to an element. */
const findingEl = (screen, f) => layerEl(screen, screen.byId.get(f.target));

/** Put the selected screen's fresh findings on the canvas. */
// The spots on the canvas (a review's findings, the comments' pins) can be put out of sight, to look at the design alone:
// ⇧C, or the zoom menu. They come back the same way, and when Comments is opened or a review is asked for.
let spotsHidden = false;
function showSpots(on, say = true) {
  if (spotsHidden === !on) return;
  spotsHidden = !on;
  document.body.toggleAttribute("data-spots-hidden", spotsHidden);
  placeMarkers(); syncPins(false);
  if (say) notify(spotsHidden ? "Comment and review spots are hidden." : "Comment and review spots are shown.", spotsHidden ? ["⇧C", "to show them"] : null);
}
/** The dots come from the chat (C2 step 2, §4, §6): the latest review answer for the selected screen that is current, live or
 *  saved, so a reload keeps them, an edit takes them off and an undo back to the reviewed markup brings them back. */
async function placeMarkers() {
  const sel = state.sel, screen = sel?.item.held ? null : sel?.item.frame.screen, had = canvas.markers?.length; // a held place has no findings
  canvas.markers = [];
  const of = !spotsHidden && screen && state.flow ? hashId(serialize(screen)) : null;
  const m = of && [...chat()].reverse().find((x) => x.role === "model" && !x.pending && x.findings?.length && x.of === of && (x.screen?.file ?? x.file ?? x.findings[0].file) === screen.file);
  if (!m) { if (had || spotsHidden) canvas.draw(); return; }
  const found = m.findings.map((f) => ({ f, t: findingTarget(m.screen ? { screen: m.screen, item: m.item, f } : { f }) })).filter((x) => !x.t.gone && x.t.el && x.t.screen === screen);
  const rects = await rectsOf(sel.item.frame, found.map((x) => x.t.el));
  if (state.sel !== sel) return;
  canvas.markers = found.map(({ f }, i) => rects[i] && { item: sel.item, rect: rects[i], n: f.n, color: SEVERITY[f.severity] }).filter(Boolean);
  canvas.draw();
}

// A review in the chat (C2 step 2, §3; owner, 2026-12-07: "review a screen -> show the processing and results on the chat, don't
// show on the property bar"). No "you" bubble: a press is not something typed (M3). While it works the chat's own working line
// says what it is at and for how long, with each reviewer as a checklist row when there are two or more (R1); Send/Stop stops
// it. The answer says each reviewer's verdict or why not, its findings as rows, then folds for why, the system's gaps and what
// works, the limit of a review, and the run note. Design shows nothing of it (§7). A review never moves the selection or view (C6).
const joinNames = (list) => (list.length < 3 ? list.join(" and ") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);
const LOST = "Claudesign lost the connection to the model. Try again."; // the reason for any failure that isn’t a stop or the server’s (W1: never a browser error)
async function review() {
  const button = $("review"), sel = state.sel;
  if (reviewing || !sel || button.getAttribute("aria-disabled") === "true" || button.getAttribute("aria-busy") === "true") return; // unavailable: why is in its tooltip
  const screen = sel.item.frame.screen;
  if (modelKept(screen)) return void renderReviewButton(); // never sent (D12): off, why in its tooltip
  const root = rootOf(screen);
  if (!root) return;
  showSpots(true, false); // they are what is asked for
  button.title = `Reviewing ${nameOf(screen.file).label}. Stop it with Stop under the prompt.`;
  await whileBusy(button, () => runReview(sel, screen, root));
  renderReviewButton();
}
async function runReview(sel, screen, root) {
  const flow = state.flow, list = critics(), S = nameOf(screen.file).label, since = Date.now(), ctl = new AbortController();
  reviewing = true; let seat; // Enter in the prompt doesn't send into the server's one-model lock meanwhile: its seat is taken first thing in the try
  const m = say({ role: "model", kind: "review", file: screen.file, scope: whereOf(screen), screen, item: sel.item, critics: list, text: `Reviewing ${S}\n\nMeasuring the screen…`, pending: true, since, stop: () => ctl.abort(),
    steps: [{ kind: "review", label: "Measure the screen", status: "active" }, ...list.map((c) => ({ kind: "review", label: `Ask ${readable(c)}`, status: "waiting" }))] }); // kept at the end (canvas-progress-block-ux.md §2.8)
  const draw = () => { if (state.flow === flow) renderChat(); };
  const now = (words) => { m.text = `Reviewing ${S}\n\n${words}`; draw(); };
  // screen.review is kept for step 6's fix rounds (fixFindings); nothing draws it.
  const rv = (screen.review = { running: true, of: serialize(screen), critics: [], findings: [] });
  const results = new Map(); // critic → { out } | { error } | { stopped: true }
  let halted = false;
  try {
    seat = holdComposer(); renderPrompt();
    session ||= (await getJson("/api/session")).token;
    const measurements = (await measure(sel.item.frame)) || {};
    m.steps[0].status = "done";
    const html = snapshot(screen, root); // every element carries its id, so findings can point at one
    for (const [i, critic] of list.entries()) {
      if (ctl.signal.aborted) { halted = true; break; }
      const step = m.steps[i + 1], name = readable(critic);
      if (step) step.status = "active";
      now(`Asking ${name}…`);
      let res;
      try { res = await post("/api/critique", { flow, file: screen.file, critic, html, measurements }, ctl.signal, warningTo(progressTo(m))); }
      catch (e) {
        if (e.name === "AbortError") { halted = true; break; }
        results.set(critic, { error: LOST }); if (step) Object.assign(step, { status: "failed", reason: LOST }); continue;
      }
      if (!res.ok) { const why = await refusal(res); results.set(critic, { error: why }); rv.critics.push({ critic, error: why }); if (step) Object.assign(step, { status: "failed", reason: why }); continue; }
      const out = await res.json();
      results.set(critic, { out }); rv.critics.push(out);
      if (step) step.status = "done";
      for (const f of out.findings) {
        // The conductor's rule: findings on the same element are one finding, at the strictest severity.
        const same = f.target && rv.findings.find((g) => g.target === f.target);
        if (same) {
          if (RANK.indexOf(f.severity) < RANK.indexOf(same.severity)) same.severity = f.severity;
          if (!same.critics.includes(critic)) same.critics.push(critic);
        } else rv.findings.push({ ...f, critics: [critic], n: rv.findings.length + 1 });
      }
    }
  } catch (e) {
    if (e.name === "AbortError") halted = true;
    else for (const c of list) if (!results.has(c)) results.set(c, { error: LOST }); // before any reviewer was asked: the session or the measuring
  } finally {
    reviewing = false; freeComposer(seat); // first, so nothing below can keep the lock (F15)
    rv.running = false;
    for (const c of list) if (!results.has(c)) results.set(c, { stopped: true });
    const outs = [...results.values()].map((r) => r.out).filter(Boolean);
    // The run note (§3.2, 6): the models, the whole run's time, the cost when a reviewer gave one, the tokens summed.
    const priced = outs.filter((o) => o.costUsd != null), cost = priced.reduce((n, o) => n + o.costUsd, 0), counted = outs.filter((o) => o.tokens);
    const tokens = counted.length ? counted.reduce((t, o) => ({ in: t.in + (o.tokens.in || 0), cached: t.cached + (o.tokens.cached || 0), out: t.out + (o.tokens.out || 0) }), { in: 0, cached: 0, out: 0 }) : null;
    const meta = outs.length ? usedBy({ model: [...new Set(outs.map((o) => o.model).filter(Boolean))].join(" + "), ms: Date.now() - since, costUsd: priced.length ? cost : null, tokens }) : "";
    let text, error = false;
    if (!outs.length) {
      error = true;
      const failed = list.filter((c) => results.get(c).error);
      // The refusal rule (2026-12-09): a lead that names the screen, then each distinct reason once, in reviewer order, as its own sentence.
      const reasons = [...new Set(failed.map((c) => stopped(results.get(c).error)))];
      text = halted && !failed.length ? sayFor("stopped") : [`“${S}” wasn’t reviewed.`, ...reasons].join(" ");
    } else {
      // The verdicts as one sentence; each reviewer that failed or was stopped after it, as sentences of their own (§3.2).
      const verdicts = list.filter((c) => results.get(c).out).map((c) => `${readable(c)} says ${results.get(c).out.verdict === "ship" ? "it’s ready to ship" : "it needs changes"}`);
      const others = list.filter((c) => !results.get(c).out).map((c) => (results.get(c).error ? `${readable(c)} couldn’t review it. ${stopped(results.get(c).error)}` : `${readable(c)} was stopped before it answered.`));
      text = [`${S}: ${verdicts.join("; ")}.`, ...others].join(" ") + (rv.findings.length ? "" : " Nothing to fix.");
    }
    // The steps stay, folded under the verdict (§2.8): one not reached says why, a stop or the failure that ended it.
    if (m.steps[0].status === "active" && !halted) Object.assign(m.steps[0], { status: "failed", reason: LOST });
    list.forEach((c, i) => { const st = m.steps[i + 1], r = results.get(c); if (r.error && st.status !== "failed") Object.assign(st, { status: "failed", reason: r.error }); });
    settleSteps(m.steps, "it was stopped before this");
    // of: the markup it reviewed, as a fingerprint kept with the chat, so its findings can say they are out of date (C2 step 1, §9).
    Object.assign(m, { pending: false, stop: null, worked: Date.now() - since, text, error, of: hashId(rv.of), findings: error ? [] : rv.findings,
      gaps: error ? [] : outs.flatMap((o) => o.dsGaps || []), praise: error ? [] : outs.flatMap((o) => o.praise || []), meta, ...(priced.length && { cost }) });
    draw(); renderPrompt();
    if (state.sel?.item.frame.screen === screen) placeMarkers();
  }
}
$("review").addEventListener("click", review);

// ── A finding's row and its press (C2 step 1; ux spec canvas-c2-step1-ux.md, owner 2026-12-12 "A, and yes to L5") ──
// One row for a review's finding (in its answer in the chat) and the check's (in Design's "Design system" section). Hover and
// press ask findingTarget the same question, so the outline is always what a press selects (C1). A press selects the layer,
// moves the canvas only when the layer is not wholly in sight, by the least jump and with no zoom (a departure from Figma,
// which recentres: owner, K4), opens Design at the finding's section (L5's one exception, K2), keeps the keyboard on the row
// (C5) and never fills the prompt (M1). With the Select tool it enters Edit, as a press on the canvas does, and Esc goes back (K3).
const FRAME_LABEL = 22; // a frame's name above it on the canvas (canvas.js, LABEL_H): part of what a whole-screen finding brings into view
/** What a finding leads to, asked each time, never kept (an undo puts the same ids on new elements): { screen, item, el }, el
 *  null for the whole screen (C3: the frame, never a wrapper), or { gone: why }. src is a live review finding { screen, item, f }
 *  (f.target, this session's id), a saved one { f } (f.file, f.layer: its data-layer), a check finding { screen, f } (f.el), or
 *  a fixed row of Design's { screen, f: { layer, named } }. */
function findingTarget(src) {
  const f = src.f, file = src.screen?.file ?? f.file;
  const screen = src.screen && state.screens.includes(src.screen) ? src.screen : state.screens.find((s) => s.file === file);
  if (!screen) return { gone: "This screen isn’t in this file any more" };
  // The answer's frame; else the selected one, if it shows this screen (a theme shows a screen twice); else the first.
  const shows = (it) => !!it && canvas.items.includes(it) && it.frame.screen === screen;
  const item = [src.item, state.sel?.item].find(shows) || canvas.items.find((it) => it.frame.screen === screen);
  if (!item) return { gone: "This screen is on another page" };
  let el = null, named;
  if (src.screen && src.screen !== screen) { // the screen was read again since: its layer by its own name
    const was = f.kind ? (f.kind === "style" ? null : f.el) : f.target ? src.screen.byId.get(f.target) : null;
    named = f.kind ? f.kind !== "style" : !!f.target;
    el = layerById(screen, layerIdOf(layerEl(src.screen, was)));
  } else if (f.kind) { named = f.kind !== "style" && !!f.el; el = named ? (f.layer ? layerById(screen, f.layer) : f.el) : null; } // the check's: styles written in the screen are the whole screen's; a layout finding's layer by the id taken when it was measured (C2 step 5)
  else if ("target" in f) { named = !!f.target; el = named ? screen.byId.get(f.target) : null; }
  else { named = f.named ?? !!f.layer; el = layerById(screen, f.layer); }
  if (named && (!el || !screen.doc.contains(el))) return { gone: "This layer isn’t on the screen any more" };
  return { screen, item, el: layerEl(screen, el) }; // above every layer (<head>, <body>): the whole screen
}
/** One name for a layer that outlives this session's ids, for a finding's key, a fixed row and a saved review finding (review
 *  of step 1, fault 2): its data-layer; a text inside an instance carries none, so the instance's name, "/", and the text's
 *  data-bk-of, once for each instance it is in (as sameIn finds it in another state). "" when it has neither. */
// The grammar the server keeps a saved finding's name in (dev-server.mjs FINDING_LAYER, a4fa8b4): a data-layer (the layer-name grammar
// stampLayers keeps), then per level a
// data-bk-of as instances.js keyed() writes it (a layer id, that id and its place ".0.1", or the place alone), 200 characters at most.
const LAYER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/, KEY_OF = /^(?:[A-Za-z0-9][A-Za-z0-9_-]{0,63}(?:\.\d{1,6})*|(?:\.\d{1,6})+)$/;
function layerIdOf(el) {
  if (!el) return "";
  const id = el.getAttribute(LAYER);
  if (id) return LAYER_ID.test(id) ? id : "";
  const of = el.getAttribute(OF), wrap = of && KEY_OF.test(of) && el.parentElement?.closest(`[${INSTANCE}]`), at = wrap ? layerIdOf(wrap) : "";
  return at && at.length + 1 + of.length <= 200 ? `${at}/${of}` : "";
}
/** The element layerIdOf named, in this screen as it is now, or null. */
function layerById(screen, name) {
  if (!name) return null;
  const [id, ...path] = name.split("/");
  let el = screen.doc.querySelector(`[${LAYER}="${CSS.escape(id)}"]`);
  for (const key of path) {
    // An instance in the layer form is its component's top element: a name made for that element in the wrapped form
    // ("wrap/topKey") is the instance itself.
    if (el && el.hasAttribute(INSTANCE) && el.getAttribute(OF) === key && !el.parentElement?.closest(`[${INSTANCE}]`)) continue;
    el = (el && [...el.querySelectorAll(`[${OF}="${CSS.escape(key)}"]`)].find((n) => n.parentElement?.closest(`[${INSTANCE}]`) === el)) || null;
  }
  return el;
}
const isSelection = (t) => !t.gone && !!state.sel && !(state.multi?.length > 1) && state.sel.item === t.item && (state.sel.el || null) === t.el;
const layerNameOf = (screen, el) => (el && findLayer(layersOf(screen), el)?.name) || "";
const capital = (v) => (v ? v[0].toLocaleUpperCase() + v.slice(1) : v);
/** One pass's fingerprints: each screen's markup hashed once, however many rows ask (§9). */
const fingerprints = () => { const memo = new Map(); return (screen) => { if (!memo.has(screen)) memo.set(screen, hashId(serialize(screen))); return memo.get(screen); }; };
// A row → what it shows: { src, key, review?: { n, severity, fix, of }, words?: [layer, words] (the check's), fixed?: true, own?: true
// (a layer's own list, where every row is the selection, so none is drawn current) }.
const rowData = new WeakMap();
/** <li class="finding-row"> with its press in one button; a review answer's row has Fix as the button's sibling (a button can't
 *  hold one; C2 step 2, §5). d.answer: the review answer the row is in, for Fix. */
function findingRow(d, print = fingerprints()) {
  const go = h("button", { type: "button", class: "finding-go", onclick: () => pressFinding(d.src, li),
    onfocus: (e) => { if (e.currentTarget.matches(":focus-visible")) hoverFinding(li, true); }, onblur: () => hoverFinding(li, false),
    // Space is the button's own (§6): the canvas's pan-while-held would take its keydown and so cancel the press (C5).
    onkeydown: (e) => { if (e.code === "Space") e.stopPropagation(); } });
  // Fix rests visible on every open row, so the words' room never changes under the pointer (L1); fixed or gone, its room is kept.
  const fix = d.answer && h("button", { type: "button", class: "quiet finding-fix", "aria-label": `Fix finding ${d.review.n} with the model`, onclick: (e) => fixFinding(d, e.currentTarget),
    onkeydown: (e) => { if (e.code === "Space") e.stopPropagation(); } }, "Fix");
  const li = h("li", { class: "finding-row", "data-finding": d.key, onpointerenter: () => hoverFinding(li, true), onpointerleave: () => hoverFinding(li, false) }, go, fix);
  rowData.set(li, d);
  paintRow(li, print);
  return li;
}
/** A row's state, from what its finding leads to now: layer gone, then fixed, then out of date; current with either of the last two. */
function paintRow(li, print) {
  const d = rowData.get(li), go = li.firstElementChild, t = findingTarget(d.src);
  const gone = t.gone || "", fixed = !gone && (!!d.fixed || fixApplied(d)), stale = !gone && !fixed && !!d.review && (!d.review.of || print(t.screen) !== d.review.of);
  const current = !gone && !d.own && isSelection(t);
  // Led by the layer's name (W1); a whole-screen finding, or one whose layer is gone, has no lead and starts with a capital, unless
  // the row has a lead for that (goneLead: a line of what a model's answer lost to code, §13.1).
  const layer = gone ? d.goneLead || "" : d.review ? layerNameOf(t.screen, t.el) : d.words[0], rest = d.review ? d.review.fix : d.words[1];
  const what = layer ? `: ${rest}` : capital(rest), words = layer + what;
  go.replaceChildren(fixed ? h("span", { class: "mark", "aria-hidden": "true" }, icon("check", { size: 12 }))
    : d.review ? h("span", { class: `mark disc sev-${d.review.severity}`, "aria-hidden": "true" }, String(d.review.n))
    : h("span", { class: "mark", "aria-hidden": "true" }, h("span", { class: "dot" })),
  h("span", { class: "words" }, layer ? h("span", { class: "layer" }, layer) : null, h("span", { class: "what" }, what)));
  go.setAttribute("aria-label", `${fixed ? "Fixed: " : ""}${d.review ? `${d.review.n}, ${d.review.severity}: ` : ""}${words}${stale ? ", out of date" : ""}`);
  go.title = gone || [words, stale && "The screen has changed since this review.", t.el ? "Select the layer it is on" : "Select the screen"].filter(Boolean).join("\n");
  if (current) go.setAttribute("aria-current", "true"); else go.removeAttribute("aria-current");
  if (gone) go.setAttribute("aria-disabled", "true"); else go.removeAttribute("aria-disabled"); // not disabled: it keeps the keyboard and its tooltip
  for (const [cls, on] of [["gone", !!gone], ["fixed", fixed], ["stale", stale], ["current", current]]) li.classList.toggle(cls, on);
  const fix = li.querySelector(":scope > .finding-fix");
  if (fix) paintFix(fix, requestRunning());
}
/** Fix's availability: unavailable while another request runs, with why in its tooltip (F7). Busy is whileBusy's. Cheap, so the
 *  composer's every redraw (a request starting or ending) can call it for every row (paintFixes). */
function paintFix(fix, wait) {
  if (fix.getAttribute("aria-busy") === "true") return;
  const off = wait ? null : offReason(); // the chosen model can't be asked (C3 §0): its row's width is fixed, the composer's line says it
  if (wait || off) fix.setAttribute("aria-disabled", "true"); else fix.removeAttribute("aria-disabled");
  fix.title = wait ? sayFor("busy-here") : off ? sayFor(off.key, off) : "Ask the model to fix this, as one step you can undo";
}
const paintFixes = () => { const fixes = document.querySelectorAll("#chat .finding-fix"); if (fixes.length) { const wait = requestRunning(); for (const f of fixes) paintFix(f, wait); } };
/** The chat's rows again, in place (they are not redrawn by a selection, so the keyboard stays on one): after a select and a redraw. */
function syncFindingRows() {
  const rows = document.querySelectorAll("#chat .finding-row"), answers = document.querySelectorAll("#chat .msg[data-review]");
  if (!rows.length && !answers.length && !document.querySelector("#chat .fix-bar, #chat .msg[data-repair]")) return;
  const print = fingerprints();
  for (const li of rows) if (rowData.has(li)) paintRow(li, print);
  for (const el of answers) paintAge(el, print);
  paintBuilds(); // an edit changed what the check finds, or a screen went (C2 step 6)
}
/** A review answer's "Out of date" in its foot (§6): the screen changed since, or an answer that kept no fingerprint (Baker can't
 *  vouch). Not when the screen is gone: its rows say so. The foot keeps its 22 px, so nothing moves. */
const answerOf = new WeakMap(); // .msg element → its message
function paintAge(el, print) {
  const m = answerOf.get(el), tag = el.querySelector(":scope > .foot > .review-age");
  if (!m || !tag) return;
  const file = m.screen?.file ?? m.file, screen = m.screen && state.screens.includes(m.screen) ? m.screen : state.screens.find((s) => s.file === file);
  tag.hidden = !screen || (!!m.of && print(screen) === m.of);
  el.classList.toggle("stale", !tag.hidden); // the "Why each finding" discs outline too, as the rows' do (ux review of step 2, fault 4)
}

// ── Fix on one finding (C2 step 2, §5; R2, the lead: built in step 2, the bar and Fix all in step 6) ──
// One request on the finding's layer (the screen's root for a whole-screen finding), with the instruction the fix rounds write,
// as a typed prompt is sent. Its progress and answer are a new message at the end of the chat, never inside the review (L1,
// F12). The row reads fixed while that step is applied: derived on every draw from the session's record, never from the DOM
// (renderChat draws anew), so an undo opens it again in place. After a reload it is open: the history isn't the chat's.
const fixedBy = new WeakMap(); // review answer → Map(n → the history step its Fix made)
const fixApplied = (d) => { const step = d.answer && fixedBy.get(d.answer)?.get(d.review.n), at = step ? state.history.indexOf(step) : -1; return at >= 0 && at < state.done; };
async function fixFinding(d, button) {
  if (button.getAttribute("aria-disabled") === "true" || button.getAttribute("aria-busy") === "true" || requestRunning()) return; // why is in its tooltip
  const t = findingTarget(d.src);
  if (t.gone || fixApplied(d)) return;
  await whileBusy(button, () => runFix(d.answer, d.src.f, t));
  syncFindingRows();
}
// What a Fix says when the model's answer would run code, in Fix all's words (canvas-c2-step6-ux.md §13.1, code-left): the page
// takes nothing out of an answer, so the whole change is left out. vet()'s own sentences for these name code (W1); they stay
// vet()'s for the other callers and the checks that read them.
const VET_CODE = /^it (contains a script|sets )/;
const keptOutLine = (layer) => (layer ? `${layer}: the model’s change wasn’t kept. It would have run code in the screen.` : "The model’s new screen wasn’t kept. It would have run code in the screen.");
async function runFix(answer, f, t) {
  const flow = state.flow, screen = t.screen, el = t.el || rootOf(screen), n = f.n, label = `Fix finding ${n}`;
  const lead = t.el ? layerNameOf(screen, t.el) || nameOf(screen.file).label : nameOf(screen.file).label, ctl = new AbortController();
  let seat; // the composer's seat, taken first thing in the try
  const reply = say({ role: "model", scope: whereOf(screen), text: `Fixing finding ${n}\n\nThinking…`, pending: true, since: Date.now(), stop: () => ctl.abort() });
  const done = (fields) => { Object.assign(reply, { pending: false, stop: null, worked: Date.now() - reply.since }, fields); if (state.flow === flow) renderChat(); else queueChatSave(flow); }; // a file left keeps its answer, saved with it
  // The refusal rule: a lead naming the finding, then the reason as its own sentence (ux review of step 2, fault 1).
  const fail = (why, meta = "") => done({ text: `Finding ${n} wasn’t fixed. ${why}`, error: true, ...(meta && { meta }) });
  try {
    seat = holdComposer(); renderPrompt();
    if (modelKept(screen)) return fail(modelKeptWhy(screen)); // never given to a model (D12, #39)
    if (!el) return fail("This screen has more than one top layer.");
    const instruction = ["Fix this finding from a design review. Change nothing else.", f.rule && `Rule: ${f.rule}`, f.evidence && `Evidence: ${f.evidence}`, `Fix: ${f.fix}`].filter(Boolean).join("\n").slice(0, 2000);
    const res = await post("/api/prompt", { flow, file: screen.file, scope: t.el ? "layer" : "screen", html: el.outerHTML, instruction, ...componentsFor(screen), ...editsFor(screen) }, ctl.signal, progressTo(reply));
    if (!res.ok) return fail(stopped(await refusal(res)));
    const out = await res.json();
    const meta = [usedBy(out), out.components?.length && `used ${out.components.join(", ")}`].filter(Boolean).join(" · ");
    reply.cost = out.costUsd || 0;
    if (out.action === "ask") return done({ text: out.summary, meta }); // the model asked: its words, the row left open
    if (state.flow !== flow) return done({ text: AWAY_SAID, meta }); // another file opened: not applied, no step on its history (C7, V8)
    if (!screen.doc.contains(el)) return fail("The layer changed while the model was working.");
    let changed;
    if (out.changes?.length && !t.el) {
      const did = applyChanges(screen, out.changes, label);
      if (!did.n) {
        const code = out.changes.find((c) => holdsCode(String(c.html || "")) || VET_CODE.test(did.left[out.changes.indexOf(c)] || "")), at = code && screen.doc.querySelector(`[${LAYER}="${code.layer}"]`);
        return did.left.length ? fail(code ? keptOutLine(at ? layerNameOf(screen, at) || "A layer" : "") : stopped(capital(did.left[0])), meta) : done({ text: `The model made no change. ${out.summary}`, meta });
      }
      changed = true;
    } else {
      let next;
      try { next = vet(screen, out.html); } catch (e) { return fail(holdsCode(String(out.html || "")) || VET_CODE.test(e.message) ? keptOutLine(t.el ? lead : "") : !String(out.html || "").trim() ? "An empty change from the model wasn’t kept." : stopped(capital(e.message)), meta); } // §13.1's words, never vet's code words (W1)
      changed = replace(screen, el, next, label, next, undefined, "model"); // the selection stays the designer's (C6)
    }
    if (!changed) return done({ text: `The model made no change. ${out.summary}`, meta });
    const step = state.history[state.done - 1];
    if (!fixedBy.has(answer)) fixedBy.set(answer, new Map());
    fixedBy.get(answer).set(n, step);
    done({ text: `${lead}: ${out.summary}`, meta, step });
  } catch (e) {
    if (e.name === "AbortError") done({ text: sayFor("stopped"), error: true }); else fail(LOST);
  } finally {
    freeComposer(seat);
    renderPrompt();
  }
}
/** Pointing at a row (or reaching it by the keyboard) outlines what its press would select, as a layers row does (§5). */
function hoverFinding(li, on) {
  if (!on) { ++hoverSeq; return setHover(null); }
  const d = rowData.get(li), t = d && findingTarget(d.src);
  if (!t || t.gone) { ++hoverSeq; return setHover(null); }
  hoverFrom = "list";
  if (isSelection(t)) { ++hoverSeq; return setHover(null); } // already outlined
  if (t.el) return hoverLayer(t.item, t.el, layerNameOf(t.screen, t.el));
  ++hoverSeq; setHover({ item: t.item, el: null }); // the frame (C3)
}
// Where Design is to open after a press: its section, the row to give the keyboard back to (a Design row is drawn anew), for
// which selection. Applied after each drawing of the panel until the layer is measured (its sections then take their room).
let findingAt = null; // { tab: "design" | "inspect", place, section: "fit" | "check" | "part" | "top", part: "Position" | "Layout" (section "part"), key, until }
function applyFindingAt(right, key) {
  const at = findingAt;
  if (!at) return;
  if (at.place !== key || Date.now() > at.until || tabNow() !== at.tab) return void (findingAt = null);
  const sec = at.section === "part" ? right.querySelector(at.part === "Layout" ? ':scope > [data-part="Layout"], :scope > [data-part="Auto layout"]' : `:scope > [data-part="${at.part}"]`)
    : (at.section === "fit" || at.section === "check") && right.querySelector(`:scope > #${at.section}`), tabs = right.querySelector(":scope > #inspector-tabs");
  const scale = right.getBoundingClientRect().height / right.offsetHeight || 1; // the panel's zoom (--ui): its rects are as drawn, its scrollTop its own
  right.scrollTop = sec ? right.scrollTop + (sec.getBoundingClientRect().top - (tabs ? tabs.getBoundingClientRect().bottom : right.getBoundingClientRect().top)) / scale : 0;
  const row = at.key && [...right.querySelectorAll(".finding-row, .check-row")].find((r) => r.dataset.finding === at.key);
  const go = row && (row.matches(".check-row") ? row.querySelector(":scope > .check-go") : row.firstElementChild);
  const now = document.activeElement;
  if (go && now !== go && (!now || now === document.body || right.contains(now))) go.focus({ preventScroll: true });
  // Kept until the layer is measured: Design marks that with .measuring; Inspect draws its Box once it is (and the sections
  // above Check with it), so the press's place is held until then.
  if (!right.querySelector(":scope .measuring") && !(at.tab === "inspect" && state.sel?.el && !right.querySelector(":scope > #box"))) findingAt = null;
}
/** A press on a row (§4). Replaces openFinding and openSavedFinding, which filled the prompt. */
async function pressFinding(src, li = null) {
  const t = findingTarget(src);
  if (t.gone) return; // drawn disabled, with why in its tooltip
  if (state.ui === "chat") { cameFrom = "chat"; setMode("edit", "pick"); } // K3: Design shows in Edit
  const inDesign = !!li?.closest("#right"), inInspect = inDesign && tabNow() === "inspect";
  // The check's findings open at "Design system"; a review's can't tell its section, so Design opens at its top.
  // A layout finding lands on its row too (P3 a, the owner's pick, 2026-12-12). A press in Inspect's Check stays on Inspect, at
  // Check (owner, 2026-12-13, Q1 a); on the selection already (the layer's own list), it selects nothing and keeps the keyboard.
  if (!(inInspect && isSelection(t))) {
    // From a build answer (C2 step 6, P3): a layout finding opens at its part, Position or Layout, and a layer with neither at the top.
    findingAt = { tab: inInspect ? "inspect" : "design", place: `${t.screen.file}|${t.el ? idOf(t.screen, t.el) : ""}`, section: inInspect ? "check" : src.part && !inDesign ? "part" : src.f.kind || src.check ? "fit" : "top", part: src.part || "", key: inDesign ? li.dataset.finding : null, until: Date.now() + 4000 };
    select(t.item, t.el); ++hoverSeq; setHover(null);
    if (!inInspect && tabNow() !== "design") showInspectorTab("design");
  } else if (li?.isConnected) { const go = li.querySelector(":scope > .check-go"); if (go && document.activeElement !== go) go.focus({ preventScroll: true }); } // WebKit gives a pressed button no focus: the keyboard stays on it, as in Chrome
  if (li && !inDesign && li.isConnected && document.activeElement !== li.firstElementChild) li.firstElementChild.focus({ preventScroll: true }); // a chat row isn't drawn again
  // Into view only when not wholly in what the panels leave uncovered, 8 px to spare: as a rename's name is (bringIntoView).
  const item = t.item, frameBox = { x: 0, y: -FRAME_LABEL, width: item.w, height: item.h + FRAME_LABEL };
  const r = (t.el && (await rectOf(item.frame, t.el))) || frameBox;
  if (state.sel?.item !== item || (state.sel.el || null) !== t.el) return; // something else was selected meanwhile
  const { x, y, z } = canvas.view, l = x + (item.x + r.x) * z, top = y + (item.y + r.y) * z;
  bringIntoView({ l, t: top, r: l + r.width * z, b: top + r.height * z });
}

// ── Fix rounds ──────────────────────────────────────────────────────────────
// The conductor's step after critique: blockers and majors go back to be fixed, the screen is
// reviewed again, and after two rounds what is left is the designer's to decide. Each finding is
// sent as its own prompt on the layer it points at, so every fix is one undoable step and passes
// the same gate as a typed prompt. Minor findings are left for the designer.
const FIX_ROUNDS = 2;
let fixing = false;
const fixable = (screen) => (reviewFresh(screen) && !screen.review.running ? screen.review.findings.filter((f) => f.severity !== "minor") : []);
const idle = async () => { while (state.refreshing) await new Promise((r) => setTimeout(r, 50)); };

async function fixFindings(screen, item) {
  const todo = fixable(screen);
  if (fixing || reviewing || !todo.length || (screen.fixRounds || 0) >= FIX_ROUNDS || modelKept(screen)) return; // never given to a model (D12)
  fixing = true;
  const log = (screen.fixLog = []);
  const show = () => { if (state.sel?.item.frame.screen === screen) renderRight(); };
  try {
    for (const f of todo) {
      const entry = { n: f.n, status: "fixing", note: "", cost: 0 };
      log.push(entry); show();
      // The layer the finding points at, as it is now; the whole screen if it points at none.
      const el = findingEl(screen, f) || [...screen.doc.body.children].find((c) => c.localName !== "script");
      const whole = el.parentElement === screen.doc.body;
      const instruction = `Fix this finding from a design review. Change nothing else.\nRule: ${f.rule}\nEvidence: ${f.evidence}\nFix: ${f.fix}`.slice(0, 2000);
      try {
        const res = await post("/api/prompt", { flow: state.flow, file: screen.file, scope: whole ? "screen" : "layer", html: el.outerHTML, instruction });
        if (!res.ok) throw new Error(await refusal(res));
        const out = await res.json();
        entry.cost = out.costUsd || 0;
        if (out.action === "ask") { entry.status = "needs you"; entry.note = out.summary; }
        else if (!screen.doc.contains(el)) { entry.status = "skipped"; entry.note = "The layer changed while the model was working."; }
        else if (replace(screen, el, vet(screen, out.html), `Fix finding ${f.n}`, null)) { entry.status = "fixed"; entry.note = out.summary; await idle(); }
        else { entry.status = "no change"; entry.note = out.summary; }
      } catch (e) {
        entry.status = "not applied"; entry.note = failedWhy(e, "Something went wrong in Claudesign, so it wasn’t fixed.") || e.message;
      }
      show();
    }
    screen.fixRounds = (screen.fixRounds || 0) + 1;
    say({ role: "model", scope: `${slugOf(screen.file)} · ${stateOf(screen.file)}`, text: `Fix round ${screen.fixRounds}: ` + log.map((e) => `finding ${e.n} ${e.status}`).join(", ") + "." });
  } finally {
    fixing = false;
  }
  // Check the result: the same critics look at the screen as it is now. If no fix changed the
  // screen (Claude asked, or refused), the review still stands and a second one would only cost.
  if (log.some((e) => e.status === "fixed")) { select(item); await review(); }
  else show();
}

// ── Free editing: style, classes, attributes ────────────────────────────────
// Any layer can be changed directly, whatever its design system thinks of it: Baker does not
// stand between a designer and the markup. What a design system would say about an inline style
// or a foreign class is a matter for a review. The one thing refused is what could run script.

/** The declarations of a style attribute, as written: [[property, value], …]. */
function declarations(text) {
  const out = [];
  let depth = 0, quote = "", start = 0;
  const push = (end) => {
    const part = text.slice(start, end), colon = part.indexOf(":");
    if (colon > 0 && part.slice(0, colon).trim() && part.slice(colon + 1).trim()) out.push([part.slice(0, colon).trim(), part.slice(colon + 1).trim()]);
    start = end + 1;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote && text[i - 1] !== "\\") quote = ""; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === "(") depth++;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (c === ";" && !depth) push(i);
  }
  push(text.length);
  return out;
}

const COMMON_CSS = ["display", "flex-direction", "align-items", "justify-content", "gap", "width", "height", "min-width", "max-width", "min-height", "margin", "margin-top", "margin-bottom",
  "padding", "background", "color", "border", "border-radius", "box-shadow", "opacity", "font-size", "font-weight", "line-height", "letter-spacing", "text-align", "position", "top", "left", "right", "bottom", "overflow"];
/** A declaration the browser would ignore. Custom properties (--x) are always fine. */
const cssIgnored = (prop, value) => !prop.startsWith("--") && !CSS.supports(prop, value.replace(/\s*!important\s*$/i, ""));

function styleSection(screen, el, layer) {
  const list = declarations(el.getAttribute("style") || "");
  const commit = (next, label) => edit(screen, el, `${layer.name} ${label}`, () => {
    const text = next.filter(([p, v]) => p && v).map(([p, v]) => `${p}: ${v}`).join("; ");
    text ? el.setAttribute("style", text) : el.removeAttribute("style");
  });
  const out = h("section", { id: "style" }, h("h2", {}, "CSS"), h("datalist", { id: "css-properties" }, ...COMMON_CSS.map((p) => h("option", { value: p }))));
  const line = (prop, value, i) => {
    const whole = prop ? `${prop}: ${value}` : false; // the full declaration, where the column cuts it
    const name = h("input", { type: "text", value: prop, list: "css-properties", placeholder: "property", "aria-label": "Property", spellcheck: "false", title: whole });
    const val = h("input", { type: "text", value, placeholder: "value", "aria-label": prop ? `Value of ${prop}` : "Value", spellcheck: "false", title: whole });
    const save = () => {
      const p = name.value.trim().replace(/:$/, ""), v = val.value.trim().replace(/;$/, "");
      if (i === list.length) { if (p && v) commit([...list, [p, v]], p); return; } // the empty last row adds
      if (p === prop && v === value) return;
      commit(list.map((d, n) => (n === i ? [p, v] : d)), p || prop); // emptying either side removes the declaration
    };
    for (const input of [name, val]) { input.addEventListener("change", save); input.addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); }); }
    const ignored = prop && cssIgnored(prop, value);
    return h("div", { class: ignored ? "pair invalid" : "pair", title: ignored ? "The browser ignores this declaration" : "" }, name, val,
      prop ? h("button", { "aria-label": `Remove ${prop}`, title: "Remove", onclick: () => commit(list.filter((_, n) => n !== i), prop) }, icon("close", { size: 12 })) : h("span", {}));
  };
  list.forEach(([p, v], i) => out.append(line(p, v, i)));
  out.append(line("", "", list.length));
  out.style.setProperty("--name-ch", String(Math.max(8, ...list.map(([p]) => p.length)))); // the name column as wide as its longest name (styles.css)
  return out;
}

// ── The Design panel ────────────────────────────────────────────────────────
// Laid out as Figma's (owner, 2026-12-03): Position, Layout, Appearance, Typography, Fill, Stroke, Effects, Selection
// colours, in that order and with its controls. Each control writes the inline declarations the CSS list (Inspect)
// shows, one undoable step each; it knows no design system beyond its tokens, whose names it shows. Where nothing is
// set here a field shows the value in force. Where the layer sits and how it is sized is measured in its frame (inspectOf).
const CSS_READ = ["display", "flex-direction", "flex-wrap", "flex-grow", "flex-basis", "align-items", "justify-content", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows",
  "padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-right", "margin-bottom", "margin-left", "width", "height", "position", "z-index", "rotate", "scale", "overflow",
  "opacity", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius", "font-size", "font-weight", "line-height", "letter-spacing", "text-align",
  "color", "background-color", "border-top-width", "border-top-style", "border-top-color", "box-shadow",
  "text-shadow", "filter", "min-width", "max-width", "min-height", "max-height", "font-family", "fill", "stroke"]; // fill and stroke: an icon's ink (inkOf)
// The properties whose token is read from the layer's CSS (tokensOf): every field that can show one. Sides and corners are
// asked one by one, as a shorthand may bind one and not another.
const TOKEN_PROPS = ["color", "background-color", "border-color", "border-width", "font-size", "line-height", "font-family", "letter-spacing", "padding-top", "padding-right", "padding-bottom", "padding-left",
  "row-gap", "column-gap", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius", "box-shadow", "min-width", "max-width", "min-height", "max-height"];
const TEXT_TAGS = /^(p|span|a|h[1-6]|label|button|li|input|textarea|strong|em|b|i|small|td|th|dt|dd|figcaption|blockquote)$/;
// Whether an icon draws in its text colour, so that Fill (color) changes it (canvas-media-layers-ux.md §3). Read from the
// screen's markup, never the frame's (C8): currentColor in a fill or stroke, as an attribute or in a style, on the svg, on a
// shape in it, or in the symbol a <use> of the same screen draws. Then the colours in force: a shape with no fill (or stroke) of
// its own, nor from a group above it, takes the svg's, and the svg's fill or stroke equal to its colour is a stylesheet's
// currentColor. A <use> of another file cannot be read here: it counts as drawing in its text colour, so Fill stays on.
const SHAPES = "path, circle, rect, ellipse, line, polyline, polygon, text, use";
const OWN_INK = "This icon draws its own colours. Change them in Selection colors."; // ux ruling 2, 2026-12-16
function inkOf(svg, c) {
  const doc = svg.ownerDocument, said = (n, prop) => n.hasAttribute(prop) || new RegExp(`(^|;)\\s*${prop}\\s*:`, "i").test(n.getAttribute("style") || "");
  const parts = [svg, ...svg.querySelectorAll("*")], uses = [...svg.querySelectorAll("use")];
  for (const u of uses) {
    const ref = (u.getAttribute("href") || u.getAttribute("xlink:href") || "").trim();
    if (ref && !ref.startsWith("#")) return true;
    const target = ref.length > 1 && doc.getElementById(ref.slice(1));
    if (target) parts.push(target, ...target.querySelectorAll("*"));
  }
  if (parts.some((n) => /currentcolor/i.test(`${n.getAttribute("fill") || ""} ${n.getAttribute("stroke") || ""} ${n.getAttribute("style") || ""}`))) return true;
  const own = (n, prop) => { for (let p = n; p && p !== svg && p.localName !== "symbol"; p = p.parentElement) if (said(p, prop)) return true; return false; };
  const shapes = parts.filter((n) => n !== svg && n.matches(SHAPES) && n.localName !== "use"), color = String(c.color || "").trim();
  return !!color && ["fill", "stroke"].some((prop) => String(c[prop] || "").trim() === color && !said(svg, prop) && shapes.some((n) => !own(n, prop)));
}
const openParts = new Set(); // "radius", "padding", "type": the rows showing each corner, each side, the type details
/** "#rrggbb" for a colour as the browser reports it, for the swatch; black if it isn't rgb(). */
function hexOf(color) {
  const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(color || "");
  return m ? "#" + m.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, "0")).join("") : /^#[0-9a-f]{6}$/i.test(color || "") ? color.toLowerCase() : "#000000";
}

/** The profile's tokens that resolve, on this layer, to a colour or to a length: what the fields offer.
 *  The value is the one in force where the layer sits (its theme, its scope), read from the frame. */
function tokenLists(computed) {
  const color = [], length = [];
  for (const name of state.ds.tokens || []) {
    const value = (computed?.[name] || "").trim();
    if (!value) continue;
    if (/^-?\d*\.?\d+(px|rem|em|%)$/.test(value)) length.push([name, value]);
    else if (CSS.supports("color", value)) color.push([name, value]);
  }
  return { color, length };
}

// A field stepped with the arrow keys is redrawn after each step (the screen re-renders); the
// keyboard is put back in it, so the keys can be pressed again. Only for a moment after a step.
let keepFocus = null; // { key or css, until }
const openSides = new Set(); // "padding", "margin": the rows showing each side
// Going anywhere else, by pointer or by any other key, ends that: the keyboard is never taken back from where the designer put it.
addEventListener("pointerdown", () => { keepFocus = null; panelFocus = null; }, true);
addEventListener("keydown", (e) => { panelFocus = null; if (e.key !== "ArrowUp" && e.key !== "ArrowDown" && e.key !== "Shift" && e.key !== "Alt") keepFocus = null; }, true);
// The control of the side panel that had the keyboard when the panel was drawn again (a dropdown's choice redraws it): it
// is given the keyboard back, the same control of the same selection, once the panel has it again, the panel being drawn
// once more after it is measured (ux spec, item 9). Never taken from where the designer has put the keyboard since.
let panelFocus = null; // { key, place, until }
/** The values of a shorthand, split on spaces that are not inside brackets: "8px var(--a, 4px)" → two. */
function shorthand(text) {
  const out = []; let depth = 0, cur = "";
  for (const c of String(text).trim()) {
    if (c === "(") depth++; else if (c === ")") depth = Math.max(0, depth - 1);
    if (/\s/.test(c) && !depth) { if (cur) out.push(cur); cur = ""; } else cur += c;
  }
  if (cur) out.push(cur);
  return out;
}
/** Top, right, bottom, left from a one- to four-value shorthand, and back to its shortest form. */
const fourSides = (text) => { const v = shorthand(text); return v.length < 2 ? [v[0], v[0], v[0], v[0]] : v.length === 2 ? [v[0], v[1], v[0], v[1]] : v.length === 3 ? [v[0], v[1], v[2], v[1]] : v.slice(0, 4); };
const shortest = ([t, r, b, l]) => (r === l ? (t === b ? (t === r ? [t] : [t, r]) : [t, r, b]) : [t, r, b, l]).join(" ");
// The panel's one number rule (owner, 2026-12-04): at most 2 decimals, rounded half away from zero, trailing zeros and
// the dot dropped, "-0" is 0. px is the panel's unit and is never shown; other units stay (%, em, rem, vw, vh, fr; an
// angle as °); auto and normal read Auto; an expression (calc(), var(), min()) shows as written. Used for a value set, the
// value in force, the text style's label, Inspect's box and the arrow keys' steps. What is written does not change: a
// bare number is still pixels.
const dec = (n) => { const r = (Math.sign(n) * Math.round(Math.abs(n) * 100 * (1 + 1e-12))) / 100; return r === 0 ? "0" : String(r); }; // 1e-12: 21.235 is 21.24, not 21.23
function fmt(v) {
  if (typeof v === "number") return Number.isFinite(v) ? dec(v) : "";
  const s = String(v ?? "").trim();
  if (/^(auto|normal)$/i.test(s)) return "Auto";
  const m = /^(-?\d*\.?\d+(?:e[+-]?\d+)?)(px|%|em|rem|vw|vh|vmin|vmax|ch|fr|deg)?$/i.exec(s);
  if (!m) return s;
  const unit = (m[2] || "").toLowerCase();
  return dec(Number(m[1])) + (unit === "px" ? "" : unit === "deg" ? "°" : unit);
}
/** Each value of a shorthand by the rule: "12.5px 16px" → "12.5 16". */
const fmtAll = (text) => shorthand(text).map(fmt).join(" ");
/** What was typed in a number field, read as Figma reads it: a decimal comma is a dot ("1,5"), "143." is 143, a unit typed
 *  is kept ("50%", "2rem"; "°" is deg). { n, unit } with unit "" when none was typed, or null when it is not one number. */
function typedNumber(text) {
  const m = /^([+-]?)(\d*)(?:[.,](\d*))?\s*(px|%|em|rem|vw|vh|vmin|vmax|ch|fr|deg|°)?$/i.exec(String(text ?? "").trim());
  if (!m || (!m[2] && !m[3])) return null;
  return { n: Number(`${m[1]}${m[2] || "0"}.${m[3] || "0"}`), unit: (m[4] || "").toLowerCase().replace("°", "deg") };
}
/** A length as typed: a bare number is pixels, a unit typed is kept, anything else (a token, calc()) is left as it is. */
const pixels = (v) => { const t = typedNumber(v); return t ? `${t.n}${t.unit || (t.n ? "px" : "")}` : v; };
/** A number one step up or down, keeping its unit: "12px" → "13px". Null if the text is not one number, or the step
 *  would not change it (↓ at 0): an arrow never writes a declaration that changes nothing. */
function stepped(text, prop, e) {
  const m = /^(-?\d*\.?\d+)([a-z%°]*)$/i.exec(String(text).trim());
  if (!m) return null;
  const size = (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (prop === "opacity" ? 0.1 : 1);
  let n = Number(dec(parseFloat(m[1]) + (e.key === "ArrowUp" ? size : -size)));
  if (prop === "opacity") n = Math.min(1, Math.max(0, n));
  else if (prop === "opacity%") n = Math.min(100, Math.max(0, n));
  else if (!/^(margin|rotate|left|top|right|bottom|letter-spacing|z-index|shadow-(x|y|spread))/.test(prop)) n = Math.max(0, n); // only a margin, an angle, a place, letter spacing, a stacking order or a shadow's offset and spread may be negative
  if (prop === "border-width" && n <= 0) return null; // ↓ stops at the thinnest stroke; − takes the stroke away
  if (n === parseFloat(m[1])) return null;
  return String(n) + m[2];
}

const paint = document.createElement("canvas").getContext("2d");
/** A colour in one spelling, to compare two: "#rrggbb", or "rgba(r, g, b, a)" when it is see-through. Null for what is not one colour. */
function normColor(v) {
  v = String(v || "").trim();
  if (!v || /var\(|currentcolor/i.test(v) || !CSS.supports("color", v)) return null;
  paint.fillStyle = "#000"; paint.fillStyle = v;
  return paint.fillStyle;
}
const alphaOf = (norm) => { const m = /^rgba\(.*,\s*([\d.]+)\)$/.exec(norm || ""); return m ? Number(m[1]) : 1; };
const tokenShort = (name) => name.replace(/^--/, "");

// ── Tokens in the Design panel, as Figma's variables (owner, 2026-12-05: "make the variables friendly, i see no value of
// var(" and "user must unlink the variable to edit the value … if there is no var, replace the unlink button with the
// 'select var' button"; ux spec items 2 and 3). A bound field shows its token as a chip, a button: pressed, it opens Baker's
// token list to swap it; it is never typed into. Detach is the only way to a raw value. A field with no token has Choose
// token in Detach's place. Both sit over the value's right end, shown on hover and keyboard focus, taking no room (V6).
// Every choice is written through the field's own input (hidden while a token is bound), as if typed: one path for one
// layer and for several, where the panel sends what is typed to each layer's own field.
const tokenFields = new WeakMap(); // field → { what, tokens, current, choose(opener), canChoose }: the panel as last drawn
let choosing = false; // a token chosen from a list is being written: its undo step says so ("Card radius token")
const EXPRESSION = "Set by an expression in the code; see Inspect";
/** Detach token or Choose token, at a field's right end. Choose only opens a list, so it is not sent to each of several layers. */
const slotBtn = (kind, run) => h("button", { type: "button", class: `slot ${kind}`, "aria-label": kind === "detach" ? "Detach token" : "Choose token", title: kind === "detach" ? "Detach token" : "Choose token",
  "data-ui": kind === "choose" ? "" : false, onclick: (e) => { e.preventDefault(); run(e.currentTarget); } }, icon(kind === "detach" ? "unlink" : "variable", { size: 12 }));
/** A chip is not typed into, and what is typed on it is not the canvas's either (C5): Delete there does not delete the layer. */
const chipKeys = (e) => { if (((e.key.length === 1 && e.key !== " ") || e.key === "Backspace" || e.key === "Delete") && !e.metaKey && !e.ctrlKey) { e.preventDefault(); e.stopPropagation(); } };
const tokenList = tokenPicker({ h, icon });
/** Baker's token list for a field of the panel (not a colour: those have their picker's Tokens tab), to choose its token or
 *  swap the one bound. It follows the field by its name through every redraw of the panel, and goes when the field does. */
function openTokens(field, opener) {
  const info = tokenFields.get(field), name = field?.dataset.field, place = placeKey(), key = `${place}|${name}`;
  if (!info || !name) return;
  if (tokenList.key() === key) return tokenList.close();
  const find = () => (placeKey() === place ? $("right").querySelector(`.fld:not(.color)[data-field="${CSS.escape(name)}"]`) : null); // an effect's colour row shares its name
  tokenList.open({ key, what: info.what, tokens: info.tokens, current: info.current,
    anchor: find, side: () => $("side"), opener: () => find()?.querySelector(".chip, .choose") || opener,
    onChoose: (token) => {
      const input = find()?.querySelector("input[data-key]");
      if (!input) return;
      keepFocus = { css: `.fld:not(.color)[data-field="${CSS.escape(name)}"] .chip`, until: Date.now() + 2500 }; // the keyboard on the new chip
      choosing = true;
      try { input.value = tokenShort(token); input.dispatchEvent(new Event("change")); } finally { choosing = false; }
    },
    onClose: (back) => { if (back) find()?.querySelector(".chip, .choose")?.focus(); } });
}
/** After the panel is drawn: each token chip shows its name cut in the middle to fit, the whole name in its tooltip (V2). */
function fitChips(root) { for (const c of root.querySelectorAll(".fld .chip[data-name], #layer-head .kind[data-name], #check .check-at[data-name]")) { const v = fitName(c, c.dataset.name); if (/^…[-._/]…$/.test(v)) c.textContent = "…"; } } // past its last part, a chip is "…" alone // and Inspect's element as written, cut in the middle (V2)
/** A layer's own inline declarations, changed: { property: value } sets, { property: "" } removes. A shorthand set or
 *  removed takes its longhands with it, so the list stays what it says. */
const SHORT = { padding: /^padding-/, margin: /^margin-/, "border-radius": /^border-(top|bottom)-(left|right)-radius$/, border: /^border-(top|right|bottom|left)(-(width|style|color))?$|^border-(width|style|color)$/ };
function restyle(node, changes) {
  let list = declarations(node.getAttribute("style") || "");
  for (const [p, raw] of Object.entries(changes)) {
    const v = String(raw ?? "").trim().replace(/;$/, ""), at = list.findIndex(([q]) => q === p);
    list = list.filter(([q], i) => (q !== p || (i === at && v)) && !(SHORT[p] && SHORT[p].test(q)));
    if (!v) continue;
    const i = list.findIndex(([q]) => q === p);
    if (i >= 0) list[i] = [p, v]; else list.push([p, v]);
  }
  const text = list.map(([p, v]) => `${p}: ${v}`).join("; ");
  text ? node.setAttribute("style", text) : node.removeAttribute("style");
}
/** Split on a separator that is not inside brackets: shadows on ",". */
const splitTop = (text, sep) => { const out = []; let depth = 0, cur = ""; for (const c of String(text)) { if (c === "(") depth++; else if (c === ")") depth = Math.max(0, depth - 1); if (c === sep && !depth) { out.push(cur.trim()); cur = ""; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; };
const round = (n) => Math.round(n * 100) / 100;
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };

// ── Baker's colour picker, for a colour row of the Design panel (owner's decision A, spec-step3, 2026-12-04) ──
// The row (colorRow) says what it holds and how to write it; the picker (color-picker.js) says what was chosen. Every write
// of one opening shares one undo group. A drag is drawn on the live frame (preview) and written on release, since a screen
// drawn again from its source cannot keep up with every frame of a drag. The picker belongs to (layer, row): it follows the
// row through every redraw of the panel, and closes when the row is gone or another layer is selected.
const picker = colorPicker({ h, icon, store, notify });
const colorRows = new Map(); // pick key → { title, color, token, tokens, set, live }: the panel as last drawn
let picked = null; // { key, pick, screen, id, group, row }
// From the row's token chip or its Choose token (2026-12-05), it opens on Tokens, and Esc gives the keyboard back to that.
function togglePicker(key, swatch, tab = null) {
  if (picker.key() === key) return tab && picker.tab() !== tab ? picker.showTab(tab) : picker.close();
  const row = colorRows.get(key), sel = state.sel;
  if (!row || !sel?.el) return;
  const screen = sel.item.frame.screen, pick = swatch.closest("[data-pick]")?.dataset.pick, fromToken = swatch.matches(".chip, .choose");
  // Opened on several layers (spec-step4): it belongs to that selection, and a colour moving is drawn on each of their screens.
  const many = manyKey(), screens = many ? [...new Set(state.multi.map((m) => m.item.frame.screen))] : [screen];
  const go = { key, pick, screen, id: idOf(screen, sel.el), many, group: Date.now() + Math.random(), row, shown: false };
  picker.open({ key, title: row.title, color: row.color, token: row.token, tokens: row.tokens, tab,
    anchor: () => $("right").querySelector(`[data-pick="${CSS.escape(pick)}"]`), side: () => $("side"),
    onPreview: (css) => {
      const changes = go.row.live?.(css);
      if (!changes) return;
      for (const it of canvas.items.filter((i) => screens.includes(i.frame.screen))) { if (!go.shown) canvas.dropBitmap(it); preview(it.frame, changes); }
      if (!go.shown) { go.shown = true; canvas.settle(); } // the frames are live while a colour moves on them
    },
    onCommit: (css) => { editGroup = go.group; try { go.row.set(css); } finally { editGroup = null; } },
    onClose: (focusBack) => {
      if (picked === go) picked = null;
      const sw = $("right").querySelector(`[data-pick="${CSS.escape(pick)}"] .swatch`);
      sw?.setAttribute("aria-expanded", "false");
      if (focusBack) ((fromToken && $("right").querySelector(`[data-pick="${CSS.escape(pick)}"] :is(.chip, .choose)`)) || sw)?.focus();
    },
    onUndo: (again) => (again ? redo() : cancelAbs() || undo()) }); // as the ⌘Z key line
  picked = go;
  if (!fromToken) swatch.setAttribute("aria-expanded", "true");
}
/** After the panel is drawn: the open picker takes its row again, or closes if the row or the layer is gone. */
function followPicker() {
  const go = picked;
  if (!go || !picker.isOpen()) return;
  const sel = state.sel;
  if (go.many) { if (manyKey() !== go.many) return picker.close(); if (!state.multi.ready) return; } // several layers: the same ones, measured again
  else if (!sel?.el || sel.item.frame.screen !== go.screen || idOf(go.screen, sel.el) !== go.id || state.multi?.length > 1) return picker.close();
  else if (!sel.computed) return; // measuring after a write: the row comes back
  const row = colorRows.get(go.key);
  if (!row) return picker.close();
  // A selection colour keeps the layers it was opened on: once changed, rows of the same colour may merge and be numbered anew.
  if (!go.pick.startsWith("Selection")) go.row = row;
  picker.update({ token: go.row === row ? row.token : undefined, tokens: row.tokens });
}

/** Every colour drawn in a layer and inside it, one group a colour and the token its CSS uses for it (exact tokens): white as
 *  kt-on-brand and white as kt-bg are two, as Figma lists a selection's colours by variable. A colour no rule names by a token
 *  is its own, raw. "colour|token" → { n, token, uses: [[node, property]] }. */
function colorGroupsOf(screen, el, look, named) {
  const names = new Set(state.ds.tokens || []);
  const byUse = new Map((named?.colors || []).map(([id, prop, chain]) => [`${id}|${prop}`, chain.find((n) => names.has(n)) || null]));
  const groups = new Map();
  for (const [id, prop, value] of look?.colors || []) {
    const n = normColor(value), node = screen.byId.get(id), token = byUse.get(`${id}|${prop}`) || null;
    if (!n || !node || !(node === el || el.contains(node))) continue;
    const key = `${n}|${token || ""}`;
    groups.has(key) || groups.set(key, { n, token, uses: [] }); groups.get(key).uses.push([node, prop]);
  }
  return groups;
}
/** A min or max W or H in force on a layer, set here or by its classes. An initial value (min auto or 0, max none) is no limit. */
const limitless = (prop, v) => (prop.startsWith("min") ? /^(auto|0(px)?)$/ : /^none$/).test(String(v || "").trim());
const hasLimit = (el, c, prop) => !limitless(prop, (declarations(el.getAttribute("style") || "").findLast(([p]) => p === prop) || [])[1] || c?.[prop] || (prop.startsWith("min") ? "auto" : "none"));
// What a section of the Design tab can do for several selected layers, kept on its element: align one to an X or a Y, put one
// value over mixed fills, strokes or effects (spec-step4).
const partActs = new WeakMap();

// A layer's own justify-content before Gap's Auto toggle turned Auto on ("" when it had none), for the toggle to put back.
const beforeAuto = new WeakMap();
/** The Design tab for one layer: its sections, as Figma has them. `look` is what the frame measured (inspectOf). */
// opts, when several layers are selected (spec-step4): limits, the min and max rows to show whether set or not (one of
// them has it); details, the type details shown; selection, the selection colours of them all (the shown panel only);
// twin, a panel drawn to be written through, never shown (no selection colours of its own).
// The Absolute toggle's measure (designParts): the layers whose measure is pending, and each toggle button's two parts, by button,
// so several layers selected are measured first and written as one step (mergePart).
const absPending = new WeakSet(), absActs = new WeakMap();
// The presses waiting on their measure. ⌘Z while one waits cancels it, writes nothing and undoes nothing else: the designer means the
// Absolute just pressed, as in Figma, where the toggle is immediate (coordinator, 2026-12-20). True when there was one to cancel.
const absWaiting = new Set();
const cancelAbs = () => { if (!absWaiting.size) return false; for (const p of absWaiting) p.cancelled = true; absWaiting.clear(); return true; };
const ABS_GONE = "This layer is no longer there, so it wasn’t set to Absolute.";
function designParts(screen, el, layer, computed, look, faces = [], named = null, opts = {}) {
  const c = computed || {}, tokens = tokenLists(computed), usage = state.ds.tokenUsage || {};
  const names = new Set(state.ds.tokens || []);
  const list = declarations(el.getAttribute("style") || "");
  const inline = (prop) => (list.findLast(([p]) => p === prop) || [])[1] || "";
  /** "radius-m", "--radius-m" or "var(--radius-m)", when it is one of the system's tokens, written as the token. */
  const asToken = (v) => { const m = /^(?:var\(\s*)?(?:--)?([A-Za-z_][\w.-]*)\s*\)?$/.exec(v); return m && names.has(`--${m[1]}`) ? `var(--${m[1]})` : v; };
  const tokenIn = (v) => /^var\(\s*(--[\w.-]+)\s*\)$/.exec(String(v || "").trim())?.[1] || null;
  /** What a field shows of an inline value: a token by its name, as Figma shows a variable. */
  // A var() of no token of the system's is no token: it stays as written, and the field shows it as an expression (ux review
  // of step 2, B).
  const shownAs = (prop, show = fmtAll) => { const v = inline(prop), t = tokenIn(v), sys = !!t && names.has(t); return { value: sys ? tokenShort(t) : t ? v : v ? show(v) : "", token: sys }; };
  /** A length as a field shows it: a token by its name, a number by the number rule ("12.5px 16px" → "12.5 16"). */
  const len = (v) => { const t = tokenIn(v); return t ? (names.has(t) ? tokenShort(t) : v) : v ? fmtAll(v) : ""; };
  // Tokens shown as Figma shows a bound variable (exact tokens, owner's decision B, 2026-12-04): a field names a token only
  // where the CSS in force uses it, as the frame reads it (tokensOf): the first name of its var() chain that is one of the
  // system's tokens. A raw value shows raw, even when it equals a token; where the frame cannot tell, raw too. Never a guess.
  const usedBy = (prop) => named?.values?.[prop]?.names.find((n) => names.has(n)) || null;
  /** The token a field shows, or null: { name, own, from }. `own` is what is set on the layer for it ("" when nothing): a var()
   *  there is the token (or the system's token it points to); a raw value there is raw; nothing there, the class's token. */
  const chipOf = (prop, own) => {
    if (own) { const t = tokenIn(own), n = t && (names.has(t) ? t : usedBy(prop)); return n ? { name: n, own: true, from: null } : null; } // a var() of no system token: none
    const t = usedBy(prop), from = t ? named.values[prop].from : null;
    return t ? { name: t, own: !from, from } : null; // no rule: the layer's own style says it (a shorthand: border: 1px solid var(--x))
  };
  // The tokens a field lists (its Choose token, its chip): the design system's own family for the property, as its tokens.json
  // has them (spacing, radius, shadow), each with its value here. A system with no families at all (a tokens.css alone) lists
  // every token of the value's type, lengths or shadows, in its own order; a system with families but not this one offers
  // none, as Figma scopes a variable (ux review of step 2, C). A bound chip's list is never empty: it falls back to its own
  // token's family (forToken). Never by a token's name (D1).
  const families = state.ds.tokenFamilies || {};
  const shadowsAll = (state.ds.tokens || []).map((n) => [n, (c[n] || "").trim()]).filter(([, v]) => v && !/^(none|initial|inherit|unset)$/i.test(v) && CSS.supports("box-shadow", v));
  /** what: the property in words ("corner radius"); choose: the field offers Choose token when it has none (owner's answer 2). */
  const anyFamily = Object.keys(families).length > 0;
  /** A shadow in the effect rows' words, no CSS in them (V1): "X 0, Y 2, Blur 8, Spread 0, 141612 8%"; several: "2 shadows". */
  const shadowWords = (v) => {
    const list = splitTop(v, ",");
    if (list.length > 1) return `${list.length} shadows`;
    const parts = shorthand(v), inset = parts.includes("inset"), rest = parts.filter((p) => p !== "inset"), L = /^-?\d*\.?\d+(px|em|rem)?$/i;
    const lens = rest.filter((p) => L.test(p)).map(fmt), col = rest.find((p) => !L.test(p)), n = col && normColor(col), a = n ? alphaOf(n) : 1;
    if (lens.length < 2) return "";
    const colour = n ? hexOf(n).slice(1).toUpperCase() + (a < 1 ? ` ${fmt(Number(dec(a * 100)))}%` : "") : tokenIn(col) ? tokenShort(tokenIn(col)) : "";
    return [inset && "Inner", `X ${lens[0]}`, `Y ${lens[1]}`, `Blur ${lens[2] || "0"}`, `Spread ${lens[3] || "0"}`, colour].filter(Boolean).join(", ");
  };
  const kindOf = (what, family, type = "length", choose = true) => {
    const all = type === "shadow" ? shadowsAll : tokens.length, own = all.filter(([n]) => families[n] === family);
    const rows = (list) => list.map(([n, v]) => [n, type === "shadow" ? "" : fmt(v), [tokenShort(n), type === "shadow" ? shadowWords(v) : fmt(v), usage[n]].filter(Boolean).join(" · ")]);
    return { what, choose, tokens: rows(own.length ? own : anyFamily ? [] : all),
      forToken: (name) => rows(families[name] ? all.filter(([n]) => families[n] === families[name]) : all) };
  };
  const pickKey = (pick) => `${screen.file}|${idOf(screen, el)}|${pick}`;
  const openPicker = (pick, name, swatch, tab = null) => togglePicker(pickKey(pick), swatch, tab);
  /** The chip's tooltip: the token, its value in force here, and the rule it comes from: "kt-radius-md · 12 · from .kt-btn". */
  const chipTitle = (chip, shown = (v) => fmtAll(v)) => [tokenShort(chip.name), shown((c[chip.name] || "").trim()), chip.from && `from ${chip.from}`].filter(Boolean).join(" · ");
  const hexTitle = (v) => { const n = normColor(v); if (!n) return v; const a = alphaOf(n); return hexOf(n).slice(1).toUpperCase() + (a < 1 ? ` · ${fmt(Number(dec(a * 100)))}%` : ""); };
  /** Figma's "Detach variable": inside a field with a token, at its right end; it writes the token's value in force, raw. */
  const detachBtn = (run) => slotBtn("detach", () => run());
  const write = (label, changes) => {
    // The notice names what was typed ("-4"), not what it was made into ("-4px") (2026-12-04).
    for (const [p, v] of Object.entries(changes)) if (v && cssIgnored(p, String(v))) { notify(`“${typedNow ?? v}” is not a value for ${p}; nothing was changed.`); return renderRight(); }
    edit(screen, el, `${layer.name} ${label.toLowerCase()}${choosing ? " token" : ""}`, () => restyle(el, changes));
  };
  /** What was typed is not a number: nothing is written, and the field shows what it did (fld puts it back). */
  const notNumber = (v) => notify(`“${v}” is not a number; nothing was changed.`);
  const span2 = (node) => { node.classList.add("span2"); return node; };

  // ── Parts of a row
  const lbl = (text) => h("p", { class: "lbl" }, text);
  const g = (...cells) => h("div", { class: "g" }, ...cells.map((x) => x || h("span", {})));
  /** A field: what it measures (a glyph when the name is one of Baker's icons, else the word: "X", "Min W"), then its value. ↑ and ↓ step a number, Shift by 10. */
  // A number keeps the room it needs (the mode word or Auto beside it gives way): "143.39" is never cut to "143.".
  // In ch, not field-sizing: the Mac app's WebKit has no field-sizing.
  // A token in force shows as its chip, a button (dimmed when it comes from the classes); its tooltip has the value. The chip
  // opens the token list (kind: what it lists); Detach writes the value in force. A field that takes a token and has none
  // (kind.choose) has Choose token in Detach's place, when the system has a token of that kind (2026-12-05).
  const fld = ({ name, lead, key, value = "", placeholder = "", off = false, title = "", unit = "", step = key, chip = null, detach = null, commit, extra = null, kind = null }) => {
    if (chip) { value = tokenShort(chip.name); title = chip.title || chipTitle(chip); }
    // An expression in force (calc(), min(), a var() with a fallback or of no token of the system's) is no binding: the field
    // shows the value it gives, typeable; Inspect has the code (ux spec item 2: no var( in the Design tab).
    else if (/\b(var|calc|min|max|clamp|env)\(/i.test(value)) { value = placeholder; title = EXPRESSION; }
    const room = /^-?[\d.]+(%|°|[a-z]+)?$/i.test(value) ? `min-width: ${Math.min(10, value.length) + 0.5}ch` : "";
    const input = h("input", { type: "text", "aria-label": name, "data-key": key, value, placeholder, spellcheck: "false", disabled: off, hidden: !!chip, class: chip ? (chip.own ? "token" : "token inherit") : "", style: chip ? "" : room,
      // What changed nothing (a value refused, or the same value typed another way) shows again as it was: "12.5" typed over "12.5°".
      onchange: (e) => { const was = state.done; typedNow = e.target.value.trim(); try { commit(typedNow, false); } finally { typedNow = null; } if (state.done === was && e.target.isConnected) e.target.value = value; },
      onkeydown: (e) => {
        if (e.key === "Enter") return e.target.blur();
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        const next = stepped(e.target.value || e.target.placeholder, step, e);
        if (next == null) return;
        e.preventDefault(); keepFocus = { key, until: Date.now() + 2500 }; commit(next, true);
      } });
    const chipBtn = chip && h("button", { type: "button", class: chip.own ? "chip" : "chip inherit", "data-ui": "", "data-name": value, "aria-label": `${name}: ${value}, token`, "aria-haspopup": "dialog", onkeydown: chipKeys,
      onclick: (e) => { e.preventDefault(); openTokens(e.currentTarget.closest(".fld"), e.currentTarget); } }, value);
    const choose = !chip && !off && kind?.choose && kind.tokens.length;
    // Detach leaves the keyboard in the field, now typeable, its value selected to be typed over (ux spec item 3).
    const slot = chip && detach ? detachBtn(() => { keepFocus = { css: `.fld[data-field="${CSS.escape(name)}"] input[data-key="${CSS.escape(key)}"]`, until: Date.now() + 2500 }; detach(); })
      : choose ? slotBtn("choose", (b) => openTokens(b.closest(".fld"), b)) : null;
    const field = h("label", { class: off ? "fld off" : "fld", title, "data-field": name },
      lead && h("span", { class: "lead" }, ICONS[lead] ? icon(lead, { size: 12 }) : lead), chipBtn, input, unit && h("span", { class: "unit" }, unit), slot, extra);
    if (kind && chip && !kind.tokens.length) kind = { ...kind, tokens: kind.forToken(chip.name) };
    if (kind) tokenFields.set(field, { ...kind, current: chip?.name || null, canChoose: !off && !!kind.choose && kind.tokens.length > 0, choose: (b) => openTokens(field, b) });
    return field;
  };
  const seg = (name, buttons, off = false) => h("div", { class: "seg", role: "group", "aria-label": name, "data-field": name },
    ...buttons.map(([label, glyph, on, run, tip]) => h("button", { type: "button", "aria-label": label, title: tip || label, "aria-pressed": String(!!on), disabled: off, onclick: run }, icon(glyph, { size: 14 }))));
  const ico = (label, glyph, run, pressed = null, extra = {}) => h("button", { type: "button", class: "ico", "aria-label": label, title: label, ...(pressed == null ? {} : { "aria-pressed": String(pressed) }), onclick: run, ...extra }, icon(glyph, { size: 14 }));
  const part = (title, { add = null, remove = null, empty = false, tools = [] } = {}, ...body) => h("section", { class: empty ? "fig empty" : "fig", "data-part": title },
    h("header", {}, h("h2", {}, title), h("span", { class: "spacer" }), ...tools,
      add && ico(`Add ${title.toLowerCase()}`, "plus", add), remove && ico(`Remove ${title.toLowerCase()}`, "minus", remove)), ...body);
  /** A colour: its swatch (which opens Baker's colour picker), its token's name or its hex, how opaque it is. `value` is what
   *  is set or in force; `token` the token the classes use for it where nothing is set here (chipOf); `pick` names the row
   *  for the picker, which finds it again after every redraw. `set(css, label)` writes it, one undo step. */
  const colorRow = (name, prop, { value, set, remove = null, token = null, pick = name, live = null }) => {
    // A token made see-through is written color-mix(in srgb, var(--x) N%, transparent): it reads back as the chip and N%.
    const mixed = /^color-mix\(\s*in\s+srgb\s*,\s*var\(\s*(--[\w-]+)\s*\)\s+([\d.]+)%\s*,\s*transparent\s*\)$/i.exec(String(value || "").trim());
    const own = tokenIn(value) || mixed?.[1] || null, bound = own ? { name: own, own: true, from: null } : token, tok = bound?.name || null;
    const base = own ? normColor(c[own]) : normColor(value), parsed = parseColor(base);
    const norm = parsed && mixed ? cssColor(parsed.rgb, parsed.a * Math.min(1, Number(mixed[2]) / 100)) : base;
    const hex = hexOf(norm || ""), alpha = Number(dec(alphaOf(norm) * 100)), shownAlpha = `${fmt(alpha)}%`, HEX = hex.slice(1).toUpperCase();
    const rgba = (hx, a) => { const m = /^#(..)(..)(..)$/.exec(hx); return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${Number((a / 100).toFixed(4))})`; };
    const open = picker.key() === pickKey(pick), said = name.startsWith("Selection colour") ? "Selection colour" : `${name} colour`; // "Fill colour
    // The swatch is a button (no longer the system's colour control): a see-through colour is split, opaque on the left and
    // over the checkerboard on the right, as Figma's. Its hit area is 22px round a 14px swatch.
    const swatch = h("button", { type: "button", class: "swatch", "aria-label": `${said}: ${tok ? tokenShort(tok) : HEX}${alpha < 100 ? `, ${shownAlpha}` : ""}`, "aria-haspopup": "dialog", "aria-expanded": String(open), "data-color": hex,
      onclick: (e) => { e.preventDefault(); openPicker(pick, name, e.currentTarget); } }, h("i", { style: `--o: ${hex}; --c: ${norm || hex}` }));
    // A colour the panel cannot read as one (an expression of the code's): "Expression", read only; Inspect has it (ux spec item 2).
    const expr = !tok && !norm && /\(/.test(String(value || ""));
    const text = tok ? tokenShort(tok) : norm ? HEX : expr ? "Expression" : String(value || "");
    const title = tok ? [tokenShort(tok), `${HEX}${alpha < 100 ? ` · ${shownAlpha}` : ""}`, bound.from && `from ${bound.from}`].filter(Boolean).join(" · ") : expr ? EXPRESSION : prop;
    // The token is a chip that opens the picker on its Tokens tab; with none, Choose token does (2026-12-05).
    const chipBtn = tok && h("button", { type: "button", class: bound.own ? "chip" : "chip inherit", "data-ui": "", "data-name": text, "aria-label": `${said}: ${text}, token`, "aria-haspopup": "dialog", onkeydown: chipKeys,
      onclick: (e) => { e.preventDefault(); openPicker(pick, name, e.currentTarget, "tokens"); } }, text);
    const hexKey = `.fld[data-pick="${CSS.escape(pick)}"] input[data-key]:not(.alpha)`;
    const field = h("div", { class: "fld color", "data-field": name, "data-pick": pick, title },
      swatch, chipBtn, h("input", { type: "text", "aria-label": name, "data-key": prop, value: text, spellcheck: "false", hidden: !!tok, readonly: expr, class: tok ? (bound.own ? "token" : "token inherit") : expr ? "expr" : "",
        onchange: (e) => { let v = e.target.value.trim(); if (!v || v === text) return renderRight(); if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v)) v = "#" + v; set(asToken(v)); },
        onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); } }),
      tok ? detachBtn(() => { keepFocus = { css: hexKey, until: Date.now() + 2500 }; set(alpha < 100 ? rgba(hex, alpha) : hex, `Detach ${name.toLowerCase()}`); })
        : pickerTokens.length ? slotBtn("choose", (b) => openPicker(pick, name, b, "tokens")) : null,
      h("span", { class: "sep" }),
      h("input", { type: "text", class: "alpha", "aria-label": `${name} opacity`, "data-key": `alpha ${name}`, value: shownAlpha, spellcheck: "false",
        onchange: (e) => setAlpha(e.target, e.target.value),
        onkeydown: (e) => {
          if (e.key === "Enter") return e.target.blur();
          if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
          const next = stepped(e.target.value, "opacity%", e);
          if (next == null) return;
          e.preventDefault(); keepFocus = { key: `alpha ${name}`, until: Date.now() + 2500 }; setAlpha(e.target, next);
        } }));
    /** How opaque, typed as a percent ("50", "50%", "87,5"); empty or not a number leaves it as it was. */
    function setAlpha(input, text) {
      const t = typedNumber(text);
      if (!t || (t.unit && t.unit !== "%") || !norm) { if (t == null && text.trim()) notNumber(text.trim()); input.value = shownAlpha; return; }
      const a = Math.min(100, Math.max(0, t.n));
      if (dec(a) === dec(alpha)) { input.value = shownAlpha; return; }
      set(tok ? (a === 100 ? `var(${tok})` : `color-mix(in srgb, var(${tok}) ${dec(a)}%, transparent)`) : a === 100 ? hex : rgba(hex, a));
    }
    // What the picker is given of this row, found again by its key after each redraw (openPicker, followPicker).
    colorRows.set(pickKey(pick), { title: said, color: parseColor(norm) || { rgb: [0, 0, 0], a: 1 }, token: tok, tokens: pickerTokens, set, live });
    tokenFields.set(field, { canChoose: pickerTokens.length > 0, choose: (b) => openPicker(pick, name, b, "tokens") });
    return h("div", { class: "g full" }, field, remove ? ico(`Remove ${name.toLowerCase()}`, "minus", remove) : h("span", {}));
  };
  /** The design system's colour tokens as the picker lists them: in the system's order, each with its value here. */
  const pickerTokens = tokens.color.map(([n, v]) => [n, parseColor(normColor(v)), usage[n] || ""]).filter(([, p]) => p);

  const display = (inline("display") || c.display || "").trim(), flex = /flex/.test(display), grid = /grid/.test(display), row = flex && !(c["flex-direction"] || "").startsWith("column");
  // An image or an icon (canvas-media-layers-ux.md §3): no auto layout and no typography. An icon has no stroke or radius
  // either (on an svg they draw its box, not its shape: F7), its effects are its drop-shadows only, and its fill is its colour,
  // which its shapes draw in.
  const image = el.localName === "img", iconEl = el.localName === "svg", media = image || iconEl;
  const ownText = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const texty = !media && (ownText || (TEXT_TAGS.test(el.localName) && !!el.textContent.trim()));
  const clear = (v) => !v || /^(transparent|rgba\(0, 0, 0, 0\)|none)$/.test(String(v).trim());
  // A text layer, as Figma has one: text and nothing that draws a box. Its fill is the colour of its text.
  const textLayer = ownText && ![...el.children].some((k) => !/^(b|i|em|strong|small|br|span|a|code|sup|sub|mark|s|u)$/.test(k.localName) || k.children.length) && clear(c["background-color"]) && !(num(c["border-top-width"]) > 0 && c["border-top-style"] !== "none");
  const parent = look?.parent || "none", abs = /absolute|fixed/.test(look?.position || c.position || ""), out = [];

  // ── Position
  {
    const x = round(look?.x ?? 0), y = round(look?.y ?? 0), w = look?.w ?? 0, hh = look?.h ?? 0, pw = look?.pw ?? 0, ph = look?.ph ?? 0;
    const centred = (side) => /^calc\(50%/.test(inline(side));
    const cH = centred("left") ? "center" : look?.cH || "start", cV = centred("top") ? "center" : look?.cV || "start";
    // Where it is, kept under a constraint: what moves is the side it is anchored to. The rule is move.js's, so a drag and an
    // arrow write what these fields and the align buttons write (CF1-c).
    const placeH = (nx, how = cH) => sideH(nx, how, cH, pw, w);
    const placeV = (ny, how = cV) => sideV(ny, how, cV, ph, hh);
    const why = parent === "row" || parent === "column" || parent === "grid" ? "Its parent’s auto layout places it" : "It follows its parent’s flow. Use Absolute position to place it freely.";
    const alignment = h("div", { class: "g" },
      seg("Align horizontally", [["Align left", "al-left", false, () => write("Align left", placeH(0, cH === "end" ? "start" : cH))], ["Align horizontal centres", "al-hcenter", false, () => write("Align centre", placeH((pw - w) / 2, cH === "both" ? "both" : "center"))], ["Align right", "al-right", false, () => write("Align right", placeH(pw - w, cH === "start" ? "end" : cH))]], !abs),
      seg("Align vertically", [["Align top", "al-top", false, () => write("Align top", placeV(0, cV === "end" ? "start" : cV))], ["Align vertical centres", "al-vcenter", false, () => write("Align middle", placeV((ph - hh) / 2, cV === "both" ? "both" : "center"))], ["Align bottom", "al-bottom", false, () => write("Align bottom", placeV(ph - hh, cV === "start" ? "end" : cV))]], !abs), null);
    if (!abs) alignment.title = why;
    // The Absolute toggle in two parts (C13, L1). measureAbs: the frame measures the box as Absolute once, when it is pressed (never on
    // inspect, C8). writeAbs: the write, one edit. Apart so that several layers are measured first and written together, one step
    // (V8, mergePart). While a layer's measure is pending, another press on it is the same press: it writes once (absPending).
    const measureAbs = async () => {
      if (abs) return null;
      const item = canvas.items.find((i) => i.frame.screen === screen && !i.bitmap);
      if (!item) return null;
      absPending.add(el);
      try { return await absBoxOf(item.frame, el); } finally { absPending.delete(el); }
    };
    const writeAbs = (m) => {
      if (abs) return write("Auto layout placement", { position: inline("position") ? "" : "static", left: "", top: "", right: "", bottom: "" });
      // Written on the layer pressed, never on what is selected now. An undo, a redo or a re-read while it was measured may have put a
      // copy in its place: found by its layer id in its screen as it is now, and written with 6035947's rule, the measure being of
      // the node pressed (F7: the toggle still does what it says). Gone (deleted meanwhile): nothing is written, and it says why (F6).
      // A step made meanwhile stays before this one: the press is written as the newest step.
      const scr = state.screens.includes(screen) ? screen : state.screens.find((s) => s.file === screen.file), lid = el.getAttribute(LAYER);
      const target = scr?.doc.contains(el) ? el : scr && lid ? scr.doc.querySelector(`[${LAYER}="${lid}"]`) : null, host = target?.parentElement;
      if (!target || !host) return void notify(ABS_GONE);
      const fresh = target === el && scr === screen ? m : null;
      // The box is kept: a width or height only where it would move without it (move.js holdsBox); on an instance each is a size
      // override (C24, spec §2). No measure: 6035947's rule.
      const keep = holdsBox({ instance: target.hasAttribute(INSTANCE), sizeW: look?.sizeW, w: fresh ? fresh.w : w, h: fresh ? fresh.h : hh, bx: look?.bx, by: look?.by, absW: fresh?.absW, absH: fresh?.absH });
      edit(scr, look?.parentPosition === "static" ? host : target, `${layer.name} absolute position`, () => {
        if (look?.parentPosition === "static") restyle(host, { position: "relative" });
        restyle(target, { position: "absolute", left: `${x}px`, top: `${y}px`, ...(keep.width != null ? { width: `${dec(keep.width)}px` } : {}), ...(keep.height != null ? { height: `${dec(keep.height)}px` } : {}) });
      });
    };
    const absButton = (b) => (absActs.set(b, { pending: () => absPending.has(el), measure: measureAbs, write: writeAbs }), b); // for several layers (mergePart)
    const free = async () => {
      if (abs) return writeAbs(null);
      if (absPending.has(el)) return; // the same press again while it is measured: written once
      const press = { cancelled: false };
      absWaiting.add(press);
      try { const m = await measureAbs(); if (!press.cancelled) writeAbs(m); } finally { absWaiting.delete(press); }
    };
    // X and Y in pixels keep the constraint; with another unit ("50%") the side is written as typed, kept to the left or top.
    // Empty, or what is not a number, leaves it where it is.
    const place = (label, v, side, other, how, placeAt) => {
      const t = typedNumber(v);
      if (!t) return v && notNumber(v);
      if (!t.unit || t.unit === "px") return write(label, placeAt(t.n));
      write(label, { [side]: `${t.n}${t.unit}`, ...(how === "end" ? { [other]: "auto" } : {}) });
    };
    const body = [lbl("Alignment"), alignment, lbl("Position"),
      g(fld({ name: "X", lead: "X", key: "x", value: fmt(x), off: !abs, title: abs ? "From the left of its parent" : why, step: "left", commit: (v) => place("X", v, "left", "right", cH, placeH) }),
        fld({ name: "Y", lead: "Y", key: "y", value: fmt(y), off: !abs, title: abs ? "From the top of its parent" : why, step: "top", commit: (v) => place("Y", v, "top", "bottom", cV, placeV) }),
        el.parentElement && el.parentElement !== screen.doc.body && absButton(ico(abs ? "Put it back in its parent's layout" : "Absolute position: take it out of its parent's layout", "absolute", free, abs, { "data-abs": "" })))];
    if (abs) {
      const H = [["start", "Left"], ["end", "Right"], ["both", "Left and right"], ["center", "Center"]], V = [["start", "Top"], ["end", "Bottom"], ["both", "Top and bottom"], ["center", "Center"]];
      const pick = (name, options, now, run) => { const s = h("select", { "aria-label": name, onchange: (e) => run(e.target.value) }, ...options.map(([v, t]) => h("option", { value: v }, t))); s.value = now; return h("label", { class: "fld pick", "data-field": name }, h("span", { class: "lead" }, icon(name.endsWith("horizontal") ? "width" : "height", { size: 12 })), s); };
      const setH = (how) => write("Horizontal constraint", placeH(x, how)), setV = (how) => write("Vertical constraint", placeV(y, how));
      const tick = (side, on, run) => h("button", { type: "button", class: `tick ${side}`, "aria-label": `Constrain to the ${side}`, "aria-pressed": String(on), onclick: run });
      body.push(lbl("Constraints"), h("div", { class: "g cons" },
        h("div", { class: "stack" }, pick("Constraint horizontal", H, cH, setH), pick("Constraint vertical", V, cV, setV)),
        h("div", { class: "diagram", role: "group", "aria-label": "Constraints" }, h("span", { class: "box" }),
          tick("left", cH === "start" || cH === "both", (e) => setH(e.shiftKey && cH === "end" ? "both" : "start")), tick("right", cH === "end" || cH === "both", (e) => setH(e.shiftKey && cH === "start" ? "both" : "end")),
          tick("top", cV === "start" || cV === "both", (e) => setV(e.shiftKey && cV === "end" ? "both" : "start")), tick("bottom", cV === "end" || cV === "both", (e) => setV(e.shiftKey && cV === "start" ? "both" : "end")),
          tick("hcenter", cH === "center", () => setH("center")), tick("vcenter", cV === "center", () => setV("center"))), null));
    }
    const deg = num(c.rotate), [sx = 1, sy = sx] = (c.scale && c.scale !== "none" ? c.scale.split(/\s+/).map(Number) : [1, 1]);
    const scaled = (nx, ny) => (nx === 1 && ny === 1 ? "" : `${nx} ${ny}`);
    // Rotation in degrees ("12,5" is 12.5°); 0 or empty takes it away; another angle CSS knows ("0.25turn") is written as typed.
    const rotateTo = (v) => { const t = typedNumber(v); if (!v || (t && !t.unit && !t.n) || (t?.unit === "deg" && !t.n)) return write("Rotation", { rotate: "" }); if (t && (!t.unit || t.unit === "deg")) return write("Rotation", { rotate: `${dec(t.n)}deg` }); if (CSS.supports("rotate", v)) return write("Rotation", { rotate: v }); notNumber(v); };
    body.push(lbl("Rotation"), g(fld({ name: "Rotation", lead: "angle", key: "rotate", value: `${fmt(deg)}°`, step: "rotate", commit: rotateTo }),
      h("div", { class: "seg" }, ...[["Rotate 90°", "rotate", () => write("Rotation", { rotate: Number(dec((deg + 90) % 360)) ? `${dec((deg + 90) % 360)}deg` : "" })], ["Flip horizontal", "flip-h", () => write("Flip", { scale: scaled(-sx, sy) })], ["Flip vertical", "flip-v", () => write("Flip", { scale: scaled(sx, -sy) })]]
        .map(([label, glyph, run]) => h("button", { type: "button", "aria-label": label, title: label, onclick: run }, icon(glyph, { size: 14 })))), null));
    const sec = part("Position", {}, ...body);
    // Several selected, the align buttons line them up to each other: each is put at the X or Y given, its own constraint kept.
    const at = { left: () => placeH, hcenter: () => placeH, right: () => placeH, top: () => placeV, vcenter: () => placeV, bottom: () => placeV };
    const how = { left: cH === "end" ? "start" : cH, hcenter: cH === "both" ? "both" : "center", right: cH === "start" ? "end" : cH, top: cV === "end" ? "start" : cV, vcenter: cV === "both" ? "both" : "center", bottom: cV === "start" ? "end" : cV };
    const said = { left: "Align left", hcenter: "Align centre", right: "Align right", top: "Align top", vcenter: "Align middle", bottom: "Align bottom" };
    partActs.set(sec, { align: (kind, n) => write(said[kind], at[kind]()(n, how[kind])) });
    out.push(sec);
  }

  // ── Layout: auto layout (flex and grid) and how it is sized
  {
    const inlineish = display.startsWith("inline");
    const flow = !flex && !grid ? "none" : grid ? "grid" : row ? "horizontal" : "vertical";
    const setFlow = (to) => write("Flow", to === "none" ? { display: inline("display") ? "" : inlineish ? "inline-block" : "block", "flex-direction": "", "flex-wrap": "" }
      : to === "grid" ? { display: inlineish ? "inline-grid" : "grid", "flex-direction": "", "flex-wrap": "" }
      : { ...(flex ? {} : { display: inlineish ? "inline-flex" : "flex" }), // already flex: only the direction changes
        ...(to === "vertical" ? { "flex-direction": "column" } : inline("flex-direction") ? { "flex-direction": "" } : (c["flex-direction"] || "").startsWith("column") ? { "flex-direction": "row" } : {}) });
    const body = [];
    const boxy = !media && (!textLayer || flex || grid); // a text layer has no auto layout of its own, unless it was given one
    if (boxy) {
      const wrap = (c["flex-wrap"] || "") === "wrap";
      body.push(lbl("Flow"), h("div", { class: "g" }, span2(seg("Flow", [["No auto layout", "flow-none", flow === "none", () => setFlow("none"), "No auto layout · its layers follow one another as the page lays them out"], ["Vertical layout", "flow-vertical", flow === "vertical", () => setFlow("vertical")],
        ["Horizontal layout", "flow-horizontal", flow === "horizontal", () => setFlow("horizontal")], ["Grid", "flow-grid", flow === "grid", () => setFlow("grid")]])),
        flow === "horizontal" ? ico("Wrap", "wrap", () => write("Wrap", { "flex-wrap": wrap ? (inline("flex-wrap") ? "" : "nowrap") : "wrap" }), wrap) : h("span", {})));
    }
    const LIMIT = { "min-width": ["Min W", "Min width · it never gets narrower than this"], "max-width": ["Max W", "Max width · it never gets wider than this"],
      "min-height": ["Min H", "Min height · it never gets shorter than this"], "max-height": ["Max H", "Max height · it never gets taller than this"] };
    const initial = limitless, limited = (prop) => hasLimit(el, c, prop);
    // Add writes the size in force, as Figma does, and gives the keyboard to the new field. Remove takes the declaration away,
    // or, where the classes set the limit, writes the initial value over it (as Fill's − writes transparent).
    const limit = (prop, size) => {
      const label = LIMIT[prop][1].split(" · ")[0];
      if (!limited(prop)) { keepFocus = { key: prop, until: Date.now() + 2500 }; return write(label, { [prop]: `${dec(Math.max(0, size))}px` }); }
      write(label, { [prop]: inline(prop) ? "" : prop.startsWith("min") ? "auto" : "none" });
    };
    const limitField = (prop) => {
      const own = inline(prop) && !initial(prop, inline(prop));
      const label = LIMIT[prop][1].split(" · ")[0];
      return fld({ name: label, lead: LIMIT[prop][0], key: prop, value: own ? len(inline(prop)) : "", placeholder: fmt(c[prop] || ""), title: LIMIT[prop][1], kind: kindOf(label.toLowerCase(), "spacing"),
        chip: chipOf(prop, inline(prop)), detach: () => write(`Detach ${label}`, { [prop]: c[prop] }),
        commit: (v) => (v === "" ? limit(prop, 0) : write(LIMIT[prop][1].split(" · ")[0], { [prop]: asToken(pixels(v)) })) });
    };
    // Resizing, as Figma says it: Fixed, Hug contents, Fill container.
    const size = (axis) => {
      const W = axis === "W", dim = W ? "width" : "height", now = round(W ? look?.w ?? 0 : look?.h ?? 0), mode = (W ? look?.sizeW : look?.sizeH) || "fixed";
      const main = (parent === "row" && W) || (parent === "column" && !W), grows = num(c["flex-grow"]) > 0;
      // The field shows the box as drawn, its padding and border in it. A layer that sizes its content box (no
      // box-sizing: border-box) is written that much smaller, so the size typed is the size it becomes.
      const frame = (W ? look?.bx : look?.by) || 0;
      // Fixed or Hug in its parent's auto layout has to hold: the layer no longer grows, and does not start from a basis
      // of 0, which "flex: 1" sets and which a typed width cannot overcome.
      const holds = () => {
        const basis = String(c["flex-basis"] || "auto").trim(), zero = basis !== "auto" && basis !== "content";
        if (!main || (!grows && !zero)) return {};
        if (inline("flex")) return { flex: "none" };
        return { ...(grows ? { "flex-grow": "0", "flex-shrink": "0" } : {}), ...(zero ? { "flex-basis": "auto" } : {}) };
      };
      const to = (m, value = now) => {
        const ch = {};
        if (m === "fixed") Object.assign(ch, { [dim]: typeof value !== "number" ? value : value < 0 ? `${value}px` : `${dec(Math.max(0, value - frame))}px` }, holds());
        if (m === "hug") Object.assign(ch, { [dim]: "fit-content" }, holds());
        if (m === "fill") {
          if (main) { ch["flex-grow"] = "1"; ch["flex-basis"] = "0px"; ch[W ? "min-width" : "min-height"] = "0px"; if (inline(dim)) ch[dim] = ""; }
          else if (parent === "row" || parent === "column" || parent === "grid") { ch[parent === "grid" && W ? "justify-self" : "align-self"] = "stretch"; ch[dim] = "auto"; }
          else ch[dim] = W && /^(block|flex|grid|table|list-item)$/.test(display) ? "auto" : "100%";
        }
        write(`${W ? "Width" : "Height"}`, ch);
      };
      // The menu says the mode in full and, under a hairline, adds or removes a minimum and a maximum, as Figma's W and H
      // menus do (2026-12-04). Those two run and the select goes back to the mode: they are actions, not modes.
      const word = W ? "width" : "height", has = (k) => limited(`${k}-${dim}`);
      const modes = h("select", { class: "mode", "aria-label": `${W ? "Width" : "Height"} resizing`, onchange: (e) => { const v = e.target.value; e.target.value = mode; if (v === "min" || v === "max") return limit(`${v}-${dim}`, now - frame); to(v); } },
        h("option", { value: "fixed", "data-menu": `Fixed ${word}` }, `Fixed ${word}`), h("option", { value: "hug", "data-menu": "Hug contents" }, "Hug contents"), h("option", { value: "fill", "data-menu": "Fill container", disabled: parent === "none" || abs }, "Fill container"),
        h("hr"), h("option", { value: "min" }, has("min") ? `Clear min ${word}` : `Add min ${word}…`), h("option", { value: "max" }, has("max") ? `Clear max ${word}` : `Add max ${word}…`));
      modes.value = mode;
      // The mode is a quiet word at the field's end, "Fixed", "Hug" or "Fill"; pointed at or focused, a chevron takes its
      // place, and the value never moves (owner, 2026-12-05: "on hovering, replace them with the chevron … this brings more
      // space for the value"; ux spec item 4, V6). The select lies over the word, unseen: a press on the word or the chevron
      // is a press on it, and it keeps the keys, the name and the value ("Width resizing", "Hug contents").
      const trail = h("span", { class: "size" }, h("span", { class: "word", "aria-hidden": "true" }, { fixed: "Fixed", hug: "Hug", fill: "Fill" }[mode]), icon("chevron-down", { size: 12 }), modes);
      // Empty removes the declaration (the layer goes back to its classes); pixels are fixed; another unit ("50%", "2rem")
      // is written as typed; a keyword or a token as written, if CSS takes it.
      const typed = (v) => { const t = typedNumber(v); return v === "" ? write(W ? "Width" : "Height", { [dim]: "" }) : t ? to("fixed", !t.unit || t.unit === "px" ? t.n : `${t.n}${t.unit}`) : write(W ? "Width" : "Height", { [dim]: asToken(v) }); };
      // Set here as a length in pixels (Fixed), the field says what is set, by the number rule, as Figma does: 143.39 typed
      // shows 143.39, not the drawn box snapped to 1/64 px (143.38). Hug, Fill or nothing set: the box as measured (2026-12-04).
      const set = mode === "fixed" ? /^(-?\d*\.?\d+)px$/.exec(inline(dim).trim()) : null, shown = set ? Number(set[1]) + frame : now;
      return fld({ name: W ? "Width" : "Height", lead: axis, key: dim, value: fmt(shown), title: `${W ? "Width" : "Height"} · ${{ fixed: "fixed", hug: "hugs its contents", fill: "fills its parent" }[mode]}`, commit: typed, extra: trail });
    };
    body.push(lbl("Resizing"), g(size("W"), size("H"), null));
    // Min and max W and H: shown under W and H when one is set, here or by the classes (its value then in force, dimmed).
    // An initial value (min auto or 0, max none) is no limit, so it does not show: Fill's own min-width: 0 among them.
    for (const k of ["min", "max"]) {
      const W = `${k}-width`, H = `${k}-height`;
      const shows = (p) => limited(p) || !!opts.limits?.has(p);
      if (shows(W) || shows(H)) body.push(g(shows(W) ? limitField(W) : null, shows(H) ? limitField(H) : null, null));
    }
    if (flex && !media) {
      // Alignment: one press on the 3 × 3 grid sets both axes, as Figma's does. Gap "Auto" spreads them (space-between).
      const A = ["flex-start", "center", "flex-end"], at = (v) => ({ start: 0, "flex-start": 0, normal: 0, stretch: 0, left: 0, top: 0, center: 1, end: 2, "flex-end": 2, right: 2, bottom: 2 })[String(v || "").trim()] ?? 0;
      const jc = (inline("justify-content") || c["justify-content"] || "").trim(), ai = (inline("align-items") || c["align-items"] || "").trim(), spread = /space-(between|around|evenly)/.test(jc);
      const colOf = row ? at(jc) : at(ai), rowOf = row ? at(ai) : at(jc);
      const cells = [];
      // Gap Auto (owner, 2026-12-05: "the auto layout alignment is broken when the gap is auto"; ux spec item 1). The children
      // are spread, so only the cross axis is chosen: the row of the grid that says it (a column, in a vertical flow) is one
      // spread glyph, one bar in each of its cells, and a press anywhere in a row writes only align-items, keeping the spread.
      // Pointing at another row shows its three bars, dimmed. Every glyph is a 12 × 12 box centred in its cell.
      for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) {
        const line = row ? r : k, on = spread ? line === (row ? rowOf : colOf) : row ? r === rowOf && k === colOf : k === colOf && r === rowOf;
        const label = spread ? `Align ${(row ? ["top", "middle", "bottom"] : ["left", "centre", "right"])[line]}` : `Align ${["top", "middle", "bottom"][r]} ${["left", "centre", "right"][k]}`;
        const glyph = spread ? h("span", { class: `bars one ${row ? "row" : "col"} a${line} b${row ? k : r}${on ? "" : " ghost"}` }, h("i"))
          : on ? h("span", { class: `bars ${row ? "row" : "col"} a${line}` }, h("i"), h("i"), h("i")) : null;
        cells.push(h("button", { type: "button", class: on ? "on" : "", "data-line": String(line), "aria-label": label, title: label.replace(/^Align /, "").replace(/^./, (x) => x.toUpperCase()), "aria-pressed": String(on),
          onclick: () => write("Alignment", spread ? { "align-items": A[line] } : row ? { "justify-content": A[k], "align-items": A[r] } : { "justify-content": A[r], "align-items": A[k] }) }, glyph));
      }
      const gapProp = row ? "column-gap" : "row-gap", gapNow = inline("gap") || inline(gapProp);
      // Auto off, by the menu or by a gap typed over Auto (ux review, step 1): back to the layer's own justify-content from
      // before the toggle turned Auto on (none: the classes' again), else flex-start, which ends a spread of the classes or
      // one written on the layer before.
      const autoOff = () => { const own = inline("justify-content"), was = beforeAuto.get(el); beforeAuto.delete(el); return was != null && /^space-between$/.test(own.trim()) ? was : "flex-start"; };
      // In Auto the field reads Auto, as Figma's gap, and takes a number like its neighbours: the number ends Auto, one step.
      // "Auto", nothing, or Auto left as it was, writes nothing.
      const gap = fld({ name: "Gap", lead: row ? "gap" : "gap-v", key: "gap", value: spread ? "Auto" : len(gapNow), placeholder: /^\d/.test(c[gapProp] || "") ? fmt(c[gapProp]) : "0", kind: kindOf("gap", "spacing"),
        chip: spread ? null : chipOf(gapProp, gapNow), detach: () => write("Detach gap", inline("gap") ? { gap: c[gapProp] } : { [gapProp]: c[gapProp] }),
        commit: (v) => {
          if (!spread) return write("Gap", { gap: v === "" ? "" : asToken(pixels(v)), [gapProp]: "" });
          if (v === "" || /^auto$/i.test(v)) return;
          write("Gap", { gap: asToken(pixels(v)), [gapProp]: "", "justify-content": autoOff() });
        },
        // Auto is in the field's menu, as Figma's gap (review 2, 2026-12-04): one row, checked when on; chosen again, it is off.
        // Closed, the menu is its chevron only: the field's value already reads Auto.
        extra: (() => {
          const s = h("select", { class: "mode", "aria-label": "Gap auto", title: spread ? "Gap: Auto, spread across the space" : "Gap: fixed",
            // Off in one press, wherever Auto came from (fe diagnosis 1c, 2026-12-05): autoOff.
            onchange: (e) => {
              e.target.value = spread ? "auto" : "";
              if (spread) return write("Gap", { "justify-content": autoOff() });
              beforeAuto.set(el, inline("justify-content")); write("Gap", { "justify-content": "space-between" });
            } },
            h("option", { value: "", hidden: true }, ""), h("option", { value: "auto", "data-menu": "Auto", "data-again": "" }, ""));
          s.value = spread ? "auto" : "";
          // As W's and H's (ux review of step 2, D; V6): no chevron at rest, so the value or the chip has the field's room; on
          // hover or focus a chevron over the field's right end, the select lying over it unseen.
          return h("span", { class: "size over" }, icon("chevron-down", { size: 12 }), s);
        })() });
      // Focused in Auto, the word is all selected, ready to be typed over (a press keeps that selection).
      if (spread) { const i = gap.querySelector("input"); let fresh = false; i.addEventListener("focus", () => { i.select(); fresh = true; }); i.addEventListener("mouseup", (e) => { if (fresh) e.preventDefault(); fresh = false; }); }
      // Top-aligned: the grid is taller than the Gap field, and both labels share a line (fe diagnosis 1a, 2026-12-05).
      body.push(h("div", { class: "g top" }, h("div", {}, lbl("Alignment"), h("div", { class: spread ? "grid9 spread" : "grid9", role: "group", "aria-label": "Alignment", "data-field": "Alignment" }, ...cells)), h("div", {}, lbl("Gap"), gap), h("span", {})));
    }
    if (grid && !media) {
      const count = (v) => (v && v !== "none" ? shorthand(v).length : 0);
      // Columns: a whole number from 1 to 100; anything else leaves them as they are.
      const columns = (v) => { const t = typedNumber(v); if (!t || t.unit || !Number.isInteger(t.n) || t.n < 1 || t.n > 100) return v && notify(`Columns take a whole number from 1 to 100; “${v}” was not used.`); write("Columns", { "grid-template-columns": `repeat(${t.n}, minmax(0, 1fr))` }); };
      body.push(g(fld({ name: "Columns", lead: "flow-horizontal", key: "grid-template-columns", value: String(count(c["grid-template-columns"]) || 1), commit: columns }),
        fld({ name: "Gap", lead: "gap", key: "gap", value: len(inline("gap")), placeholder: /^\d/.test(c["column-gap"] || "") ? fmt(c["column-gap"]) : "0", kind: kindOf("gap", "spacing"),
          chip: chipOf("column-gap", inline("gap") || inline("column-gap")), detach: () => write("Detach gap", inline("gap") ? { gap: c["column-gap"] } : { "column-gap": c["column-gap"] }), commit: (v) => write("Gap", { gap: v === "" ? "" : asToken(pixels(v)) }) }), null));
    }
    if (boxy) {
      // Padding: across and down; or each side.
      const now = inline("padding") ? fourSides(inline("padding")) : null, inForce = ["top", "right", "bottom", "left"].map((s) => c[`padding-${s}`] || "0px");
      // Each side's token, as written here or by the classes; a side the classes bind stays bound when another is changed.
      const chips = ["top", "right", "bottom", "left"].map((k, i) => chipOf(`padding-${k}`, now ? now[i] : inline(`padding-${k}`)));
      const sides = now || inForce.map((v, i) => (chips[i] ? `var(${chips[i].name})` : v)), setSides = (next, label = "Padding") => write(label, { padding: shortest(next.map((v) => asToken(pixels(String(v).trim())) || "0px")) });
      const pair = (a, b) => (a === b ? a : "Mixed"), shown = len;
      const across = pair(sides[3], sides[1]), down = pair(sides[0], sides[2]), each = openParts.has("padding");
      /** The chip of a field that covers some sides: their one token, when they share it. */
      const chipFor = (at) => { const list = at.map((i) => chips[i]); return list.every((x) => x && x.name === list[0].name) ? { ...list[0], own: list.every((x) => x.own) } : null; };
      const pad = (name, lead, key, value, placeholder, apply, at) => fld({ name, lead, key, value: now ? shown(value) : "", placeholder: shown(placeholder), step: "padding", kind: kindOf("padding", "spacing"),
        chip: chipFor(at), detach: () => setSides(sides.map((v, i) => (at.includes(i) ? inForce[i] : v)), "Detach padding"),
        commit: (v) => v !== "" && apply(v) }); // a side emptied stays as it was: one side cannot be taken out of the shorthand
      body.push(lbl("Padding"), g(
        ...(each ? [pad("Padding left", "pad-l", "padding-left", sides[3], inForce[3], (v) => setSides([sides[0], sides[1], sides[2], v]), [3]), pad("Padding top", "pad-t", "padding-top", sides[0], inForce[0], (v) => setSides([v, sides[1], sides[2], sides[3]]), [0])]
          : [pad("Padding horizontal", "pad-h", "padding-x", across, pair(inForce[3], inForce[1]), (v) => setSides([sides[0], v, sides[2], v]), [3, 1]), pad("Padding vertical", "pad-v", "padding-y", down, pair(inForce[0], inForce[2]), (v) => setSides([v, sides[1], v, sides[3]]), [0, 2])]),
        ico("Padding: each side", "padding", () => { each ? openParts.delete("padding") : openParts.add("padding"); renderRight(); }, each, { "data-ui": "" })));
      if (each) body.push(g(pad("Padding right", "pad-r", "padding-right", sides[1], inForce[1], (v) => setSides([sides[0], v, sides[2], sides[3]]), [1]), pad("Padding bottom", "pad-b", "padding-bottom", sides[2], inForce[2], (v) => setSides([sides[0], sides[1], v, sides[3]]), [2]), null));
      const clip = /hidden|clip/.test(c.overflow || "");
      const box = h("input", { type: "checkbox", "aria-label": "Clip content", onchange: () => write("Clip content", { overflow: clip ? (inline("overflow") ? "" : "visible") : "hidden" }) });
      box.checked = clip;
      body.push(h("label", { class: "check", "data-field": "Clip content" }, box, h("span", {}, "Clip content")));
    }
    const sec = part((flex || grid) && !media ? "Auto layout" : "Layout", {}, ...body); // auto layout is added from Flow: no second way in the header (owner, 2026-12-04)
    sec.dataset.flow = flow; // several selected: Alignment and Gap only when they all flow alike
    out.push(sec);
  }

  // ── Appearance: opacity and corner radius
  {
    // Opacity as a percent, whether CSS has it as 0.875 or as 87.5%: shown by the number rule, written as typed (87.5 is 0.875).
    const op = inline("opacity"), percentOf = (v) => { const t = typedNumber(v); return !t ? 100 : t.unit === "%" ? t.n : t.n * 100; }, opNow = percentOf(op || c.opacity || "1");
    const opacityTo = (v) => {
      if (v === "") return op && write("Opacity", { opacity: "" }); // clearing removes the declaration
      const t = typedNumber(v);
      if (!t || (t.unit && t.unit !== "%")) return notNumber(v);
      const n = Math.min(100, Math.max(0, t.n));
      write("Opacity", { opacity: n < 100 ? String(Number((n / 100).toFixed(4))) : op ? "" : num(c.opacity) < 1 ? "1" : "" });
    };
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"], nowR = inline("border-radius"), radii = corners.map((k) => c[`border-${k}-radius`] || "0px");
    const one = radii.every((r) => r === radii[0]), each = openParts.has("radius"), rToken = tokenIn(nowR);
    const setCorners = (next, label = "Radius") => write(label, { "border-radius": shortest([next[0], next[1], next[2], next[3]].map((v) => asToken(pixels(String(v).trim())) || "0px")) });
    // Each corner's token, as written here or by the classes (exact tokens); one chip for the four when they share one.
    const r4own = nowR ? fourSides(nowR) : null, rChips = corners.map((k, i) => chipOf(`border-${k}-radius`, r4own ? r4own[i] : inline(`border-${k}-radius`)));
    const rChip = rChips.every((x) => x && x.name === rChips[0].name) ? { ...rChips[0], own: rChips.every((x) => x.own) } : null;
    const r4 = r4own || radii.map((v, i) => (rChips[i] ? `var(${rChips[i].name})` : v)); // a corner the classes bind stays bound when another is changed
    const opacityField = fld({ name: "Opacity", lead: "opacity", key: "opacity", value: `${fmt(opNow)}%`, step: "opacity%", commit: opacityTo });
    const body = iconEl ? [h("div", { class: "g labels" }, lbl("Opacity"), h("span", {}), h("span", {})), g(opacityField, null, null)] : [h("div", { class: "g labels" }, lbl("Opacity"), lbl("Corner radius"), h("span", {})), g(
      opacityField,
      fld({ name: "Radius", lead: "radius", key: "border-radius", value: rToken ? tokenShort(rToken) : nowR && !/\s/.test(nowR) ? fmt(nowR) : nowR ? "Mixed" : "", placeholder: one ? fmt(radii[0]) : "Mixed", step: "border-radius", kind: kindOf("corner radius", "radius"),
        chip: rChip, detach: () => setCorners(radii, "Detach radius"),
        commit: (v) => write("Radius", { "border-radius": v === "" ? "" : asToken(pixels(v)) }) }),
      ico("Independent corners", "corners", () => { each ? openParts.delete("radius") : openParts.add("radius"); renderRight(); }, each, { "data-ui": "" }))];
    if (each && !iconEl) {
      const corner = (i, name, lead) => fld({ name, lead, key: `radius-${i}`, value: nowR ? len(r4[i]) : "", placeholder: fmt(radii[i]), step: "border-radius", kind: kindOf("corner radius", "radius"),
        chip: rChips[i], detach: () => setCorners(r4.map((v, k) => (k === i ? radii[i] : v)), "Detach radius"), commit: (v) => { if (v === "") return; /* a corner emptied stays as it was */ const next = r4.slice(); next[i] = v; setCorners(next); } });
      body.push(g(corner(0, "Radius top left", "r-tl"), corner(1, "Radius top right", "r-tr"), null), g(corner(3, "Radius bottom left", "r-bl"), corner(2, "Radius bottom right", "r-br"), null));
    }
    out.push(part("Appearance", {}, ...body));
  }

  // ── Typography: the design system's text style, how the text is aligned, and its details on request
  if (texty) {
    const styles = (state.ds.tokens || []).filter((n) => n.startsWith("--text-")).map((n) => {
      const m = /^(\d{3})?\s*([\d.]+)px\s*\/\s*([\d.]+)(px)?/.exec((c[n] || "").trim());
      return { name: n.slice(7), token: n, size: m ? fmt(num(m[2])) : "", lh: m ? (m[4] ? fmt(num(m[3])) : `${dec(num(m[3]) * 100)}%`) : "" }; // a ratio as %, as the Line height field shows it
    });
    const style = styles.find((s) => el.classList.contains(s.name)) || styles.find((s) => tokenIn(inline("font")) === s.token) || null;
    const lhOwn = typedNumber(inline("line-height")), sizeNow = `${fmt(c["font-size"] || "")}/${lhOwn && !lhOwn.unit ? `${dec(lhOwn.n * 100)}%` : fmt(c["line-height"] || "")}`;
    const body = [];
    if (styles.length) {
      const groups = new Map();
      for (const s of styles) { const top = s.name.split(/[./-]/)[0]; groups.has(top) || groups.set(top, []); groups.get(top).push(s); }
      const pick = h("select", { "aria-label": "Text style", onchange: (e) => {
        const to = e.target.value;
        edit(screen, el, `${layer.name} text style`, () => {
          for (const s of styles) el.classList.remove(s.name);
          if (to) el.classList.add(to);
          if (!el.classList.length) el.removeAttribute("class");
          restyle(el, { font: "", "font-family": "", "font-size": "", "font-weight": "", "line-height": "", "letter-spacing": "" });
        });
      } }, h("option", { value: "" }, `No style · ${sizeNow}`), ...[...groups].map(([top, list]) => h("optgroup", { label: top }, ...list.map((s) => h("option", { value: s.name }, `${s.name.replace(/\./g, "/")} · ${s.size}/${s.lh}`)))));
      pick.value = style ? style.name : "";
      body.push(h("div", { class: "g full" }, h("label", { class: "fld pick style", "data-field": "Text style", title: style ? `The design system's text style ${style.name}` : "No text style of the design system: its own sizes" }, h("span", { class: "lead ag" }, "Ag"), pick), h("span", {})));
    }
    // The details are always shown on a text with sizes of its own (they say what it has): their button then says so, and does not pretend to toggle.
    const ownType = ["font-family", "font-size", "font-weight", "line-height", "letter-spacing"].some((p) => inline(p));
    const ta = (inline("text-align") || c["text-align"] || "").replace(/^start$/, "left").replace(/^end$/, "right"), details = openParts.has("type") || !styles.length || ownType || !!opts.details;
    const align = (v) => () => write("Text align", { "text-align": ta === v && inline("text-align") ? "" : v });
    body.push(lbl("Alignment"), h("div", { class: "g" }, span2(seg("Text align", [["Align left", "text-left", ta === "left", align("left")], ["Align centre", "text-center", ta === "center", align("center")],
      ["Align right", "text-right", ta === "right", align("right")], ["Justify", "text-justify", ta === "justify", align("justify")]])),
      styles.length ? ico("Type details", "tune", () => { openParts.has("type") ? openParts.delete("type") : openParts.add("type"); renderRight(); }, details, ownType ? { disabled: true, title: "Type details: shown while this text has its own font, size, weight, line height or letter spacing", "data-ui": "" } : { "data-ui": "" }) : h("span", {})));
    if (details) {
      // Line height: a ratio (1.3333) shows as a percent (133.33%) and a percent typed is written back as the ratio, so it
      // still inherits as one, as Figma's % does. A bare number is pixels, always (2026-12-04: no more "below 4 is a ratio").
      // Letter spacing: em shows as a percent of the size (0.012em is 1.2%) and a percent typed is written as em; normal is 0%.
      const ratioShown = (v) => { const t = typedNumber(v); return t && !t.unit ? `${dec(t.n * 100)}%` : fmt(v); };
      const emShown = (v) => { const t = typedNumber(v); return /^normal$/i.test(String(v).trim()) ? "0%" : t?.unit === "em" ? `${dec(t.n * 100)}%` : fmt(v); };
      const looksNumeric = (v) => /^[+-]?[\d.,]/.test(v); // "1e3", "12px5": meant as a number, and not one
      const lineHeightTo = (v) => {
        const t = typedNumber(v), set = (x) => write("Line height", { "line-height": x });
        if (v === "") return set("");
        if (/^auto$/i.test(v)) return set("normal");
        if (!t) return looksNumeric(v) ? notNumber(v) : set(asToken(v));
        if (t.unit === "%") return set(String(Number((t.n / 100).toFixed(4))));
        if (!t.unit) return set(`${t.n}px`);
        set(`${t.n}${t.unit}`);
      };
      const spacingTo = (v) => {
        const t = typedNumber(v), set = (x) => write("Letter spacing", { "letter-spacing": x });
        if (v === "") return set("");
        if (/^auto$/i.test(v)) return set("normal");
        if (!t) return looksNumeric(v) ? notNumber(v) : set(asToken(v));
        set(t.unit === "%" ? `${Number((t.n / 100).toFixed(4))}em` : pixels(v));
      };
      // Weight by name, as Figma's (2026-12-04): the weights the font has, asked of the frame (fontsOf); all nine where the
      // frame has no face of it (a system font). The weight in force is always there. What is written is the number.
      const WEIGHTS = { 100: "Thin", 200: "Extra Light", 300: "Light", 400: "Regular", 500: "Medium", 600: "Semi Bold", 700: "Bold", 800: "Extra Bold", 900: "Black" };
      const firstFamily = (stack) => (splitTop(stack || "", ",")[0] || "").trim().replace(/^(["'])(.*)\1$/, "$2");
      const family = firstFamily(c["font-family"]).toLowerCase(), wNow = String(Math.round(num(c["font-weight"]) || 400)), wOwn = inline("font-weight");
      const has = new Set();
      for (const [f, w, st] of faces) {
        if (f.toLowerCase() !== family || st !== "normal") continue;
        const [a, b = a] = w.replace(/^normal$/, "400").replace(/^bold$/, "700").split(/\s+/).map(Number);
        for (let n = Math.ceil(a / 100) * 100; n <= b; n += 100) if (n >= 100 && n <= 900) has.add(n);
      }
      const weights = [...new Set([...(has.size ? has : Object.keys(WEIGHTS).map(Number)), Number(wNow)])].sort((a, b) => a - b);
      const weight = h("select", { "aria-label": "Weight", class: wOwn ? "" : "unset", onchange: (e) => write("Weight", { "font-weight": e.target.value === "reset" ? "" : e.target.value }) },
        ...weights.map((n) => h("option", { value: String(n) }, WEIGHTS[n] || String(n))), ...(wOwn ? [h("hr"), h("option", { value: "reset" }, "Reset weight")] : []));
      weight.value = wNow;
      // Font family: the design system's family tokens (--font-*), never Baker's fonts or the Mac's. Closed, the field says the
      // token bound, or else the first family in force; the menu names each token with its first family on the right.
      const famOwn = inline("font-family"), stackNow = String(c["font-family"] || "").trim();
      const families = (state.ds.tokens || []).filter((n) => n.startsWith("--font-") && (c[n] || "").trim() && !typedNumber((c[n] || "").trim())).map((n) => [n, (c[n] || "").trim()]); // not --font-size-*: a family is no number
      // The family token the CSS uses, set here or by the classes (exact tokens: no more matching the stack by value).
      const famChip = ((x) => (x && families.some(([n]) => n === x.name) ? x : null))(chipOf("font-family", famOwn)), inForce = famChip?.name || null;
      let familyField;
      if (!families.length) {
        familyField = h("label", { class: "fld pick off", "data-field": "Font", title: "This design system names no fonts. Set font-family in Inspect › CSS." },
          h("span", { class: "lead" }, "Aa"), h("select", { "aria-label": "Font", disabled: true }, h("option", {}, firstFamily(stackNow) || "—")));
      } else {
        const pick = h("select", { "aria-label": "Font", class: famChip ? (famChip.own ? "token" : "token inherit") : famOwn ? "" : "unset", onchange: (e) => write("Font", { "font-family": e.target.value === "reset" ? "" : `var(${e.target.value})` }) },
          ...(inForce ? [] : [h("option", { value: "", hidden: true }, firstFamily(famOwn || stackNow) || "—")]),
          ...families.map(([n, v]) => h("option", { value: n, "data-menu": tokenShort(n), "data-hint": firstFamily(v) }, tokenShort(n))),
          ...(famOwn ? [h("hr"), h("option", { value: "reset" }, "Reset font")] : []));
        pick.value = inForce || "";
        familyField = h("label", { class: "fld pick", "data-field": "Font", title: famChip ? chipTitle(famChip, (v) => firstFamily(v)) : famOwn || stackNow }, h("span", { class: "lead" }, "Aa"), pick,
          famChip ? detachBtn(() => write("Detach font", { "font-family": stackNow })) : null);
      }
      body.push(h("div", { class: "g full" }, familyField, h("span", {})),
        h("div", { class: "g labels" }, lbl("Weight"), lbl("Size"), h("span", {})),
        g(h("label", { class: "fld pick", "data-field": "Weight" }, weight),
          fld({ name: "Font size", lead: "", key: "font-size", ...shownAs("font-size"), placeholder: fmt(c["font-size"] || ""), step: "font-size", kind: kindOf("font size", "type"),
            chip: chipOf("font-size", inline("font-size")), detach: () => write("Detach font size", { "font-size": c["font-size"] }), commit: (v) => write("Font size", { "font-size": v === "" ? "" : asToken(pixels(v)) }) }), null),
        h("div", { class: "g labels" }, lbl("Line height"), lbl("Letter spacing"), h("span", {})),
        g(fld({ name: "Line height", lead: "", key: "line-height", ...shownAs("line-height", ratioShown), placeholder: fmt(c["line-height"] || ""), step: "line-height", kind: kindOf("line height", "type", "length", false), title: inline("line-height") ? `line-height: ${inline("line-height")}` : `line-height in force: ${c["line-height"] || ""}`,
            chip: chipOf("line-height", inline("line-height")), detach: () => write("Detach line height", { "line-height": c["line-height"] }), commit: lineHeightTo }),
          fld({ name: "Letter spacing", lead: "", key: "letter-spacing", ...shownAs("letter-spacing", emShown), placeholder: emShown(c["letter-spacing"] || ""), step: "letter-spacing", kind: kindOf("letter spacing", "type", "length", false),
            chip: chipOf("letter-spacing", inline("letter-spacing")), detach: () => write("Detach letter spacing", { "letter-spacing": c["letter-spacing"] }), commit: spacingTo }), null));
    }
    out.push(part("Typography", {}, ...body));
  }

  // ── Fill: the colour of a text layer's text, or of a box's background
  {
    // An icon's fill is its colour, as a text's is (its shapes draw in currentColor); one that draws its own colours has its
    // Fill off, and says why (F7).
    const inked = textLayer || iconEl, ownInk = iconEl && !inkOf(el, c);
    const prop = inked ? "color" : "background-color", now = inline(prop), value = now || c[prop] || "", has = inked || !clear(value);
    const set = (v, label = "Fill") => write(label, { [prop]: v });
    const remove = inked ? null : () => write("Fill", { "background-color": now ? "" : "transparent" });
    const fillRow = has ? colorRow("Fill", prop, { value, set, remove, token: chipOf(prop, now), live: (v) => [[el, prop, v]] }) : null;
    if (ownInk) {
      const f = fillRow.querySelector(".fld.color");
      f.classList.add("off"); f.title = OWN_INK;
      for (const x of f.querySelectorAll("input, button")) x.disabled = true;
    }
    const sec = part("Fill", { add: has ? null : () => set("#ffffff"), empty: !has }, ...(fillRow ? [fillRow] : []));
    if (ownInk) sec.dataset.ownInk = ""; // several selected: + passes over it, and says so (mergePart)
    // Mixed fills, + (review 2, 2026-12-04): the key layer's fill as written (a token stays a token), put in each one's own property.
    const chip = chipOf(prop, now);
    if (!ownInk) partActs.set(sec, { take: () => (has ? now || (chip ? `var(${chip.name})` : value) : null), put: (v) => set(v) });
    out.push(sec);
  }

  // ── Stroke: a border, its colour, weight and style. None on an icon (§3): a border draws its box, not its shape.
  if (!iconEl) {
    const has = num(c["border-top-width"]) > 0 && c["border-top-style"] !== "none", own = list.some(([p]) => /^border(-(top|right|bottom|left))?(-(width|style|color))?$/.test(p));
    const strokeToken = tokens.color.find(([n]) => /border|stroke|line|outline/i.test(n))?.[0];
    const body = [];
    if (has) {
      const styleSel = h("select", { "aria-label": "Stroke style", onchange: (e) => write("Stroke style", { "border-style": e.target.value }) }, ...[...new Set(["solid", "dashed", "dotted", c["border-top-style"] || "solid"])].map((v) => h("option", { value: v }, v[0].toUpperCase() + v.slice(1))));
      styleSel.value = c["border-top-style"];
      body.push(colorRow("Stroke", "border-color", { value: inline("border-color") || c["border-top-color"], set: (v, label = "Stroke") => write(label, { "border-color": v }), token: chipOf("border-color", inline("border-color")), live: (v) => [[el, "border-color", v]] }),
        g(h("label", { class: "fld pick", "data-field": "Stroke style" }, styleSel), fld({ name: "Stroke weight", lead: "stroke", key: "border-width", value: len(inline("border-width")), placeholder: fmt(c["border-top-width"] || ""), step: "border-width", kind: kindOf("stroke weight", "spacing"),
          chip: chipOf("border-width", inline("border-width")), detach: () => write("Detach stroke weight", { "border-width": c["border-top-width"] }), commit: (v) => write("Stroke weight", { "border-width": v === "" ? "" : asToken(pixels(v)) }) }), null));
    }
    const fresh = () => write("Stroke", { border: `1px solid ${strokeToken ? `var(${strokeToken})` : "#000000"}` });
    const sec = part("Stroke", { add: has ? null : fresh, remove: has ? () => write("Stroke", { border: own ? "" : "none" }) : null, empty: !has }, ...body);
    // Mixed strokes, +: the key layer's colour, weight and style on each (a token stays a token): its border as written when it
    // is one shorthand, else each part as set, as its token, or as in force.
    const kept = (p, longhand) => { const set = inline(p), ch = chipOf(p, set); return set || (ch ? `var(${ch.name})` : c[longhand] || ""); };
    const whole = list.every(([p]) => p === "border" || !/^border-/.test(p) || /radius/.test(p)) && inline("border");
    partActs.set(sec, { take: () => (!has ? null : whole || `${kept("border-width", "border-top-width")} ${c["border-top-style"] || "solid"} ${kept("border-color", "border-top-color")}`), put: (v) => write("Stroke", { border: v }) });
    out.push(sec);
  }

  // ── Effects: shadows, drop or inner, as X, Y, Blur, Spread and a colour (2026-12-04). A box's are box-shadow, a text
  // layer's text-shadow, an image's or an icon's filter: drop-shadow(). A shadow already there is listed whatever the layer
  // is. filter keeps its other functions where they are. Shown inline, not behind Figma's popover: the owner asked for values
  // that read. No eye toggle: a hidden shadow has no CSS (PLAN:2220). An icon lists only its drop-shadows: a box-shadow draws
  // its box, not its shape, and Inspect still has it (ux ruling 1 of canvas-media-layers-ux.md, 2026-12-16).
  {
    const imageLike = el.localName === "img" || el.localName === "svg" || (!ownText && el.children.length === 1 && el.firstElementChild.localName === "svg");
    const home = textLayer ? "text-shadow" : imageLike ? "filter" : "box-shadow";
    const NAME = { "box-shadow": "box-shadow", "text-shadow": "text-shadow", filter: "filter: drop-shadow()" };
    const listOf = (prop) => { const own = inline(prop), v = own || (c[prop] && c[prop] !== "none" ? c[prop] : ""); return { own, items: prop === "filter" ? shorthand(v) : splitTop(v, ",").filter(Boolean) }; };
    const lists = { "box-shadow": listOf("box-shadow"), "text-shadow": listOf("text-shadow"), filter: listOf("filter") };
    // A whole box-shadow the classes take from a token is that token, one effect, as Figma shows an effect style (exact tokens).
    const shadowChip = lists["box-shadow"].own ? null : chipOf("box-shadow", "");
    if (shadowChip) lists["box-shadow"].items = [`var(${shadowChip.name})`];
    /** One property's list written back whole, inline; emptied, it goes, or is written "none" over what the classes set. */
    const writeList = (prop, items) => write("Effects", { [prop]: items.length ? items.join(prop === "filter" ? " " : ", ") : lists[prop].own ? "" : "none" });
    const LEN = /^-?(\d*\.?\d+)(px|em|rem)?$/i;
    /** "[inset] x y [blur [spread]] colour", the colour first or last; null when it is anything else (calc(), two var()…). */
    const parse = (text, spread) => {
      const parts = shorthand(text), inset = parts.includes("inset"), rest = parts.filter((p) => p !== "inset");
      const lens = rest.filter((p) => LEN.test(p)), colors = rest.filter((p) => !LEN.test(p));
      if (colors.length > 1 || lens.length < 2 || lens.length > (spread ? 4 : 3) || (colors[0] && !(CSS.supports("color", colors[0]) || /^var\(\s*--[\w.-]+\s*\)$/.test(colors[0])))) return null;
      if (colors[0] && rest.indexOf(colors[0]) !== 0 && rest.indexOf(colors[0]) !== rest.length - 1) return null;
      const px = (v) => (/^-?\d*\.?\d+$/.test(v) ? `${v}px` : v);
      return { inset, x: px(lens[0]), y: px(lens[1]), blur: px(lens[2] || "0"), spread: px(lens[3] || "0"), color: colors[0] || "currentcolor" };
    };
    /** Written as Figma's CSS: "[inset ]Xpx Ypx Blurpx Spreadpx colour"; text and image shadows have no spread. */
    const unparse = (s, spread) => [s.inset && "inset", s.x, s.y, s.blur, spread && s.spread, s.color].filter(Boolean).join(" ");
    const effects = [];
    for (const prop of ["box-shadow", "text-shadow", "filter"]) lists[prop].items.forEach((text, at) => {
      if (prop !== "filter") { if (!iconEl) effects.push({ prop, at, text }); return; }
      const m = /^drop-shadow\((.*)\)$/i.exec(text);
      if (m) effects.push({ prop, at, text: m[1].trim() });
    });
    const shadowTokens = (state.ds.tokens || []).filter((n) => /shadow|elevation/i.test(n) && (c[n] || "").trim()).map((n) => [n, c[n].trim()]);
    const put = (e, text) => { const items = lists[e.prop].items.slice(); if (text == null) items.splice(e.at, 1); else items[e.at] = e.prop === "filter" ? `drop-shadow(${text})` : text; writeList(e.prop, items); };
    const body = effects.map((e, i) => {
      // A var() of no system token is an expression, not a token (ux review of step 2, B).
      const raw = tokenIn(e.text), token = raw && (names.has(raw) ? raw : lists[e.prop].items.length === 1 ? usedBy(e.prop) : null);
      const n = i + 1, spread = e.prop === "box-shadow", s = raw ? null : parse(e.text, spread), own = !!lists[e.prop].own;
      const kind = h("select", { "aria-label": `Effect ${n} type`, onchange: (ev) => { if (!s) return; put(e, unparse({ ...s, inset: ev.target.value === "inner" }, spread)); } },
        h("option", { value: "drop" }, "Drop shadow"), h("option", { value: "inner", disabled: !spread, title: spread ? false : "CSS has no inner shadow for text, images and icons" }, "Inner shadow"));
      kind.value = s?.inset ? "inner" : "drop"; kind.disabled = !s;
      // A token or an expression sets the whole shadow, its type with it: the type is not changed here, and says why (F7; ux
      // review of step 1). A box's shadow takes the system's shadow tokens (Choose token); a text's or an image's none, as CSS
      // gives those no spread or inset that a token may hold.
      const why = s ? NAME[e.prop] : token ? "A token sets this shadow: detach the token to change its type" : EXPRESSION;
      if (!s) kind.title = why;
      const shadowKind = kindOf("shadows", "shadow", "shadow", spread);
      const typeField = h("label", { class: "fld pick", "data-field": `Effect ${n}`, title: why }, h("span", { class: "lead" }, icon("effect", { size: 12 })), kind);
      if (s && shadowKind.tokens.length && spread) { // a shadow of its own: Choose token in its type field, written through a hidden input as typed
        typeField.append(h("input", { type: "text", hidden: true, "aria-label": `Effect ${n} token`, "data-key": `effect-${i}`, onchange: (ev) => { const v = ev.target.value.trim(); if (v) put(e, asToken(v)); } }),
          slotBtn("choose", (b) => openTokens(typeField, b)));
        tokenFields.set(typeField, { ...shadowKind, current: null, canChoose: true, choose: (b) => openTokens(typeField, b) });
      }
      const rows = [h("div", { class: "g full" }, typeField, ico(`Remove effect ${n}`, "minus", () => put(e, null)))];
      if (!s) { // a token is the value; what does not read as one shadow is an expression, shown so, and Inspect has it
        const chip = token ? (shadowChip && e.prop === "box-shadow" ? shadowChip : { name: token, own: true, from: null }) : null;
        const value = fld({ name: `Effect ${n} value`, key: `effect-${i}`, value: token ? tokenShort(token) : "Expression", title: token ? NAME[e.prop] : EXPRESSION, kind: shadowKind,
          chip: chip && { ...chip, title: chipTitle(chip, shadowWords) }, detach: () => { const items = lists[e.prop].items; put(e, items.length === 1 ? c[e.prop] : (c[token] || "").trim()); },
          commit: (v) => put(e, v === "" ? null : asToken(v)) });
        if (!chip) { const input = value.querySelector("input"); input.readOnly = true; input.classList.add("expr"); }
        rows.push(h("div", { class: "g full" }, value, h("span", {})));
        return h("div", { class: "effect" }, ...rows);
      }
      // A number set on the layer shows as its value; one from its classes as the value in force, dimmed, until it is changed.
      const num1 = (name, k, lead, step) => fld({ name: `Effect ${n} ${name}`, lead, key: `effect-${i}-${k}`, value: own ? fmt(s[k]) : "", placeholder: fmt(s[k]), step, title: NAME[e.prop],
        commit: (v) => { if (v === "") return; const t = typedNumber(v); if (!t) return notNumber(v); put(e, unparse({ ...s, [k]: `${k === "blur" ? Math.max(0, t.n) : t.n}${t.unit || "px"}` }, spread)); } });
      rows.push(g(num1("X", "x", "X", "shadow-x"), num1("Y", "y", "Y", "shadow-y"), null),
        h("div", { class: "g labels" }, lbl("Blur"), lbl("Spread"), h("span", {})),
        g(num1("blur", "blur", "", "shadow-blur"), spread ? num1("spread", "spread", "", "shadow-spread") : fld({ name: `Effect ${n} spread`, key: `effect-${i}-spread`, value: "0", off: true, title: "Text, image and icon shadows have no spread in CSS", commit: () => {} }), null),
        // The colour row is the panel's colour control (step 3 gives it Baker's own picker).
        colorRow(`Effect ${n}`, e.prop, { value: s.color, set: (v) => put(e, unparse({ ...s, color: v }, spread)),
          live: (v) => { const items = lists[e.prop].items.slice(), one = unparse({ ...s, color: v }, spread); items[e.at] = e.prop === "filter" ? `drop-shadow(${one})` : one; return [[el, e.prop, items.join(e.prop === "filter" ? " " : ", ")]]; } }));
      return h("div", { class: "effect" }, ...rows);
    });
    // + adds Figma's default drop shadow (X 0, Y 4, Blur 4, Spread 0, black at 25%) to this layer's own property; on a box,
    // the design system's shadow token where it has one.
    const fresh = home === "box-shadow" ? (shadowTokens[0] ? `var(${shadowTokens[0][0]})` : "0px 4px 4px 0px rgba(0, 0, 0, 0.25)") : home === "text-shadow" ? "0px 4px 4px rgba(0, 0, 0, 0.25)" : "drop-shadow(0px 4px 4px rgba(0, 0, 0, 0.25))";
    const add = () => writeList(home, [...lists[home].items, fresh]);
    // Mixed effects, + (review 2, 2026-12-04): every layer's list becomes the key layer's, in its own property: a box's shadow
    // on a text is its text-shadow (no spread, no inset), on an image a drop-shadow(); a token shadow goes only to a box. A
    // filter's other functions stay.
    const putList = (list) => {
      const mine = list.map((e) => { if (e.prop === home) return e.text; const sh = parse(e.text, e.prop === "box-shadow"); return sh ? unparse({ ...sh, inset: home === "box-shadow" && sh.inset }, home === "box-shadow") : null; }).filter(Boolean);
      if (!mine.length) return;
      const changes = {};
      for (const prop of ["box-shadow", "text-shadow", "filter"]) {
        const kept = prop === "filter" ? lists.filter.items.filter((x) => !/^drop-shadow\(/i.test(x)) : [], next = prop === home ? [...kept, ...(home === "filter" ? mine.map((t) => `drop-shadow(${t})`) : mine)] : kept;
        if (next.join() !== lists[prop].items.join()) changes[prop] = next.length ? next.join(prop === "filter" ? " " : ", ") : lists[prop].own ? "" : "none";
      }
      write("Effects", changes);
    };
    const sec = part("Effects", { add, empty: !effects.length }, ...body);
    partActs.set(sec, { take: () => (effects.length ? effects.map((e) => ({ prop: e.prop, text: e.text })) : null), put: putList });
    out.push(sec);
  }

  // ── Selection colours: every colour drawn in this layer and inside it; changing one changes it wherever it is
  // Several layers: the colours of them all, shown once (opts.selection); a changed one is changed in every layer that uses it.
  if (!opts.twin) {
    const groups = opts.selection || new Map([...colorGroupsOf(screen, el, look, named)].map(([k, g]) => [k, { ...g, layers: [{ screen, el, name: layer.name, uses: g.uses }] }]));
    if (opts.selection ? groups.size > 1 : groups.size > 1 || (groups.size && el.children.length)) {
      const rows = [...groups.values()].slice(0, 12).map(({ n, token, uses, layers }, i) => {
        const ownVar = (node, prop) => tokenIn(declarations(node.getAttribute("style") || "").findLast(([p]) => p === prop)?.[1]);
        const value = token && uses.every(([node, prop]) => ownVar(node, prop)) ? `var(${token})` : n; // set on every one of them: the chip as set
        return colorRow(`Selection colour ${n}`, "color", { value, token: token ? { name: token, own: false, from: null } : null, pick: `Selection ${i}`,
          set: (v) => together(() => { for (const one of layers) edit(one.screen, one.el, `${one.name} selection colour`, () => { for (const [node, prop] of one.uses) restyle(node, { [prop]: v }); }); }),
          live: (v) => uses.map(([node, prop]) => [node, prop, v]) });
      });
      out.push(part("Selection colors", {}, ...rows, groups.size > 12 ? h("p", { class: "note" }, `and ${groups.size - 12} more`) : null));
    }
  }
  return out;
}

/** Takes a layer's link off, by On tap's None or by its arrow's end dropped off any frame (owner, 2026-12-07, "The `href` link
 *  removed by hand", decision 6 (a)): its data-go, and its href when linkOf reads that href alone as a screen's link, so what is
 *  drawn as an arrow is what goes. A web address, a mailto:, a #… or a file that is not a page (".pdf") is left as it is. An <a>
 *  may lose its link look and its keyboard focus with it: accepted, and undo puts both attributes back. */
const unlink = (el) => {
  el.removeAttribute("data-go");
  if (linkOf({ getAttribute: (n) => (n === "href" ? el.getAttribute("href") : null) })) el.removeAttribute("href");
};
// ── A component's links on its instances (component links spec, 2026-12-17; owner "ok" to Q1–Q4) ──
// A link on a layer of a component's frame is carried to its instances when the component is saved (writeOutComponents); a link
// set on an instance's layer is that instance's own, an override, and wins. Which one a layer has is read by the rule the save
// writes (overridesOf, against the component as its instances were written from), so the panel never disagrees with the file.
// Matched by instance and key (data-bk-instance, data-bk-of), never by a class or a name (D1).
const hrefLink = (v) => !!v && !!linkOf({ getAttribute: (n) => (n === "href" ? v : null) });
/** A layer inside an instance of one of the file's components, and its link against the component's: { name, master, wrap,
 *  key, part, own, href }. part: the component's same element as the instance was written from (null when the component lost
 *  it); own: the link is this instance's (its data-go, or an href that is a screen's link, is an override); href: the override
 *  is in its href. null for any other layer: the instance itself, a component's own frame, a component no longer in the file. */
function linkTie(screen, el, cache = null) {
  // In the layer form (C19) the instance's own element is its component's top element: it takes its own On tap, as Figma's
  // instance does, recorded as its root override (attrs.data-go) and shown as “This instance”; only the main's own top element,
  // its frame's Start, refuses one (applyLink). An instance inside another instance is a layer of the outer one, as before.
  const self = el?.hasAttribute?.(INSTANCE) && el.hasAttribute(OF) && !el.parentElement?.closest(`[${INSTANCE}]`);
  const wrap = self ? el : el?.parentElement?.closest(`[${INSTANCE}]`), key = el?.getAttribute(OF);
  if (!wrap || !key) return null;
  const name = wrap.getAttribute(INSTANCE), master = componentNamed(name);
  if (!master || master === screen) return null;
  const from = fromBodyIn(screen, master), part = partByKey(from, key);
  let all = cache?.get(wrap);
  if (!all) { all = overridesOf(wrap, from); cache?.set(wrap, all); }
  const attrs = all[key]?.attrs || {}, href = "href" in attrs && (hrefLink(el.getAttribute("href")) || hrefLink(part?.getAttribute("href")));
  return { name, master, wrap, key, part, own: "data-go" in attrs || href, href };
}
/** Where a link goes, as a sentence names it: a screen by its name, Back, or None. */
const linkName = (to) => { if (!to) return "None"; if (to === "back") return "Back"; const dest = linkScreen(to); return dest ? nameOf(dest.file).label : to; };
/** Put on an instance's layer the link its component's same layer has, as written from: its data-go or none, and its href when
 *  the override was there. */
function linkFromPart(el, tie) {
  const go = tie.part?.getAttribute("data-go");
  go ? el.setAttribute("data-go", go) : el.removeAttribute("data-go");
  if (!tie.href) return;
  const href = tie.part?.getAttribute("href");
  href != null ? el.setAttribute("href", href) : el.removeAttribute("href");
}
/** Reset to <component> (§4): one step on this instance, the selection kept (C7); it follows into its states as any edit. */
function resetLink(screen, el, tie, layer) {
  linkEdit(screen, el, `Reset link on ${layer} to ${tie.name}`, () => linkFromPart(el, tie));
}
/** Apply to <component> (§2): the instance's link written on the component's same layer, and this instance put back to the
 *  component's link as written from, in one step; the other instances follow at the save (writeOutComponents). */
function applyLink(screen, el, tie, layer) {
  const { name, master, key } = tie;
  if (heldOf(master.file)) return void notify(HELD_FIRST);
  if (tie.part?.parentElement?.localName === "body") return void notify(`${name} itself can’t take a link. Set it on a layer inside ${name}.`); // the component's root: its frame's Start (departure 4)
  const target = partByKey(master.doc.body, key);
  if (!target) return void notify(`${name} no longer has this layer, so its link can’t be set there. Edit ${name} first.`);
  const go = el.getAttribute("data-go"), href = tie.href ? el.getAttribute("href") : undefined;
  snapshot(master, target); // gives it an id when its frame was never drawn (a component on another page), so undo finds it
  const group = editGroup;
  editGroup = Date.now() + Math.random();
  try {
    linkEdit(master, target, `Apply link on ${layer} to ${name}`, () => {
      go ? target.setAttribute("data-go", go) : target.removeAttribute("data-go");
      if (href !== undefined) href != null ? target.setAttribute("href", href) : target.removeAttribute("href");
    }, null, true); // the component is drawn again where it is; the selection stays on this instance's layer (C7)
    linkEdit(screen, el, `Apply link on ${layer} to ${name}`, () => linkFromPart(el, tie));
  } finally { editGroup = group; }
}

/** The Prototype tab (proto-spec.md step 2, 2026-12-07), as Figma's: where a tap on the selected layer goes when the file is
 *  played in focus mode (owner, 2026-12-03). One layer, not the screen's root: On tap, moved here from Design as it was, the
 *  same field and the same undo step. One screen or frame, or its root: its Start; nothing: the page's Start (step 5).
 *  Several: what to select. A layer inside an instance says whether its link is its component's or its own (component links
 *  spec §3), with Reset and Apply for its own. */
function prototypeParts(sel) {
  const say = (text) => h("p", { class: "empty" }, text);
  if (state.multi?.length > 1) return [say(state.multi.some((m) => m.el) ? "Select one layer to set where a tap on it goes." : "Select one screen to set the start.")];
  if (!sel) return [startSection(null), deviceSection()];
  const screen = sel.item.frame.screen, el = sel.el;
  if (!el || el === rootOf(screen)) return [startSection(screen.file)];
  const layer = findLayer(layersOf(screen), el);
  const now = linkOf(el) || ""; // the one rule a tap and the arrows follow (frames.js), so the field says what is drawn (ux review of step 4)
  const options = [["", "None"], ["back", "Back: the screen before"], ...state.screens.filter((s) => s !== screen).map((s) => [s.file.replace(/\.html$/, ""), shownName(s)])];
  if (now && !options.some(([v]) => v === now)) options.push([now, `${now} (not in this file)`]);
  const pick = h("select", { "aria-label": "On tap, go to", onchange: (e) => {
    // None takes the link off as an arrow's end dropped off a frame does: the same writes (unlink), the same step and name.
    if (!e.target.value) return void linkEdit(screen, el, `Remove link from ${layer.name}`, () => unlink(el));
    // A screen set here is named as the drag names it, "Link to <screen>" (F11, ux review of the href step, 2026-12-07).
    const v = e.target.value, dest = state.screens.find((s) => s.file.replace(/\.html$/, "") === v), at = state.done, told = $("toast").textContent;
    linkEdit(screen, el, v === "back" ? "Link to the screen before" : `Link to ${dest ? nameOf(dest.file).label : v}`, () => el.setAttribute("data-go", v));
    firstLinkStart(screen, now, at, told); // the first link on a page with no start sets it, in this step (step 5, L)
  } },
    ...options.map(([v, label]) => h("option", { value: v, selected: v === now }, label)));
  const tie = isDrawn(el) ? null : linkTie(screen, el);
  // After Reset or Apply the keyboard stays on the field, though the row it was pressed in goes (§12, F2).
  const keep = (run) => () => { pick.focus({ preventScroll: true }); run(); };
  const tap = [h("section", { class: "fig", "data-part": "On tap", "aria-label": tie ? (tie.own ? "On tap, this instance’s own" : `On tap, from ${tie.name}`) : null },
    h("header", {}, h("h2", {}, "On tap"), h("span", { class: "spacer" }), tie && h("span", { class: "tag" }, tie.own ? "This instance" : `From ${tie.name}`)),
    // The note keeps the room of the taller of its two sentences (the other one hidden in its ::after, data-room), so a Reset or
    // an Apply never moves the field under it (L1; suite36 §3).
    tie && (() => { const own = `This instance’s own link. ${tie.name}’s: ${linkName(linkOf(tie.part))}.`, set = `Set on ${tie.name}. Choose here for this instance only.`;
      return h("p", { class: "note", "data-room": tie.own ? set : own }, h("span", {}, tie.own ? own : set)); })(),
    h("label", { class: "fld wide", "data-field": "On tap", title: "Where a tap on this layer goes when the file is played in focus mode" }, h("span", { class: "lead" }, icon("link", { size: 12 })), pick),
    tie?.own && h("div", { class: "actions" },
      h("button", { type: "button", class: "quiet", id: "reset-link", title: `Use ${tie.name}’s link: ${linkName(linkOf(tie.part))}`, onclick: keep(() => resetLink(screen, el, tie, layer.name)) }, `Reset to ${tie.name}`),
      h("button", { type: "button", class: "quiet", id: "apply-link", title: `Make this the link on ${tie.name} too`, onclick: keep(() => applyLink(screen, el, tie, layer.name)) }, `Apply to ${tie.name}`)))];
  return isDrawn(el) ? lockDrawn(tap) : tap; // no link from a part the system's script drew (C15 §6); its holder's works as ever
}

/** The Inspect tab's code-level layout of a layer: what Design does not show as Figma would. */
function codeLayout(screen, el, layer, computed) {
  const c = computed || {}, list = declarations(el.getAttribute("style") || ""), inline = (prop) => (list.findLast(([p]) => p === prop) || [])[1] || "";
  const write = (label, changes) => {
    for (const [p, v] of Object.entries(changes)) if (v && cssIgnored(p, String(v))) { notify(`“${v}” is not a value for ${p}; nothing was changed.`); return renderRight(); }
    edit(screen, el, `${layer.name} ${label.toLowerCase()}`, () => restyle(el, changes));
  };
  const choose = (label, prop, options) => {
    const now = inline(prop), select = h("select", { "aria-label": `${label} (${prop})`, class: now ? "" : "unset", title: `${prop}: ${now || c[prop] || ""}`, onchange: (e) => write(label, { [prop]: e.target.value }) },
      h("option", { value: "" }, c[prop] || "—"), ...(options.includes(now) || !now ? options : [now, ...options]).map((v) => h("option", { value: v }, v)));
    select.value = now;
    return h("div", { class: "row", "data-field": label, title: prop }, h("span", {}, label), select);
  };
  const text = (label, prop, sides = false) => {
    const now = inline(prop), inForce = sides ? ["top", "right", "bottom", "left"].map((s) => c[`${prop}-${s}`] || "0px") : null;
    const input = h("input", { type: "text", "aria-label": `${label} (${prop})`, "data-key": prop, value: now, placeholder: sides ? shortest(inForce) : c[prop] || "", spellcheck: "false", title: `${prop}: ${now || (sides ? shortest(inForce) : c[prop] || "")}`, // the whole value, where the field cuts it list: sides ? "tokens-length" : false,
      onchange: (e) => write(label, { [prop]: e.target.value.trim() === "" ? "" : sides ? shortest(fourSides(e.target.value).map((v) => pixels(v))) : e.target.value.trim() }),
      onkeydown: (e) => { if (e.key === "Enter") return e.target.blur(); if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return; const from = e.target.value || e.target.placeholder, next = stepped(prop === "z-index" && /^auto$/i.test(from) ? "0" : from, prop, e); /* a stacking order not set steps from 0 */ if (next == null) return; e.preventDefault(); keepFocus = { key: prop, until: Date.now() + 2500 }; write(label, { [prop]: next }); } });
    return h("div", { class: "row", "data-field": label, title: prop }, h("span", {}, label), input);
  };
  return h("section", { id: "code-layout" }, h("h2", {}, "Layout"),
    choose("Display", "display", ["block", "flex", "grid", "inline", "inline-block", "inline-flex", "none"]),
    choose("Position", "position", ["static", "relative", "absolute", "sticky"]),
    text("Margin", "margin", true), text("Z-index", "z-index"),
    choose("Overflow", "overflow", ["visible", "hidden", "auto", "scroll"]));
}

function classSection(screen, el, layer) {
  const add = h("input", { type: "text", placeholder: "Add a class", "aria-label": "Add a class", spellcheck: "false" });
  const apply = () => {
    const names = add.value.split(/\s+/).filter((n) => /^[^\s"'<>=`]+$/.test(n) && !el.classList.contains(n));
    if (names.length) edit(screen, el, `${layer.name} class`, () => el.classList.add(...names));
  };
  add.addEventListener("change", apply);
  add.addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); });
  return h("section", { id: "classes" }, h("h2", {}, "Classes"),
    h("div", { class: "classes" }, ...[...el.classList].map((c) => h("code", {}, c, h("button", { "aria-label": `Remove class ${c}`, title: "Remove", onclick: () => edit(screen, el, `${layer.name} class`, () => {
      el.classList.remove(c);
      if (!el.classList.length) el.removeAttribute("class");
    }) }, icon("close", { size: 12 }))))),
    h("div", { class: "pair one" }, add));
}

/** Why an attribute may not be set, or null. The same line the gate for model output draws. */
function attributeRefused(name, value) {
  const n = name.toLowerCase();
  if (!/^[a-z_:][-a-z0-9_:.]*$/i.test(name)) return "That is not a valid attribute name.";
  if (n.startsWith("on") || n === "srcdoc") return `${name} can run script, so Claudesign does not set it.`;
  if (["href", "src", "action", "formaction", "xlink:href"].includes(n) && /^\s*(javascript|vbscript):/i.test(value)) return "A script URL can run script, so Claudesign does not set it.";
  if (n === "class" || n === "style" || n === LAYER || n.startsWith("data-bk-")) return `${name} is edited in its own section.`;
  return null;
}

function attributeSection(screen, el, layer) {
  const list = [...el.attributes].filter((a) => a.name !== "class" && a.name !== "style" && a.name !== LAYER && !a.name.startsWith("data-bk-"));
  const out = h("section", { id: "attributes" }, h("h2", {}, "Attributes"));
  const line = (attr) => {
    const whole = attr ? `${attr.name}="${attr.value}"` : false;
    const name = h("input", { type: "text", value: attr?.name || "", placeholder: "name", "aria-label": "Attribute name", spellcheck: "false", title: whole });
    const val = h("input", { type: "text", value: attr?.value || "", placeholder: "value", "aria-label": attr ? `Value of ${attr.name}` : "Attribute value", spellcheck: "false", title: whole });
    const save = () => {
      const n = name.value.trim(), v = val.value.trim(); // a space typed at either end is not kept: type="button " is not a button
      if (!n) { if (attr) edit(screen, el, `${layer.name} ${attr.name}`, () => el.removeAttribute(attr.name)); return; } // clearing the name removes it
      if (attr && n === attr.name && v === attr.value) return;
      const why = attributeRefused(n, v);
      if (why) { notify(why); renderRight(); return; }
      edit(screen, el, `${layer.name} ${n}`, () => { if (attr && attr.name !== n) el.removeAttribute(attr.name); el.setAttribute(n, v); });
    };
    // A new attribute is added when its name is committed; an empty value is a valid value.
    for (const input of attr ? [name, val] : [val, name]) { input.addEventListener("change", () => { if (attr || name.value.trim()) save(); }); input.addEventListener("keydown", (e) => { if (e.key === "Enter") e.target.blur(); }); }
    return h("div", { class: "pair" }, name, val, attr ? h("button", { "aria-label": `Remove ${attr.name}`, title: "Remove", onclick: () => edit(screen, el, `${layer.name} ${attr.name}`, () => el.removeAttribute(attr.name)) }, icon("close", { size: 12 })) : h("span", {}));
  };
  for (const a of list) out.append(line(a));
  out.append(line(null));
  out.style.setProperty("--name-ch", String(Math.max(8, ...list.map((a) => a.name.length))));
  return out;
}

// ── Icons and images ────────────────────────────────────────────────────────
// Works on plain markup: an icon is any inline <svg>, an image is any <img>. What can be picked
// comes from the design system's asset list; nothing here knows a particular design system.
let picking = null; // { el, kind: "icon" | "image", standIn: boolean } — the open picker
const svgUri = (svg) => `data:image/svg+xml,${encodeURIComponent((/\sxmlns=/.test(svg) ? svg : svg.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"')).replace(/currentColor/g, "#8c8c8c"))}`;
const parseOne = (screen, html) => { const t = screen.doc.createElement("template"); t.innerHTML = html; return t.content.firstElementChild; };

function loadAssets() {
  if (state.assets || state.assetsLoading) return;
  state.assetsLoading = true;
  getJson(`/api/assets?profile=${encodeURIComponent(state.ds.id)}`).then((a) => { state.assets = a; }, () => { state.assets = { icons: [], images: [], missing: { icons: 0, images: 0 }, failed: true }; })
    .finally(() => { state.assetsLoading = false; renderRight(); });
}

function useAsset(screen, layerEl_, asset) {
  const { el, kind, standIn } = picking, run = layerEl_?.hasAttribute?.(INSTANCE) ? asPart : (f) => f(); // from an instance's own Icons section: as before Q1
  picking = null;
  if (kind === "icon") {
    const fresh = parseOne(screen, asset.svg);
    if (!fresh || fresh.localName !== "svg") return;
    if (standIn) {
      if (!fresh.hasAttribute("aria-hidden")) fresh.setAttribute("aria-hidden", "true");
      return void replace(screen, el, fresh, `Icon ${asset.name}`);
    }
    // Keep the icon's own element (its size, class and labelling); change what it draws.
    return void run(() => edit(screen, el, `Icon ${asset.name}`, () => {
      for (const name of ["viewBox", "data-icon"]) fresh.hasAttribute(name) ? el.setAttribute(name, fresh.getAttribute(name)) : el.removeAttribute(name);
      el.replaceChildren(...fresh.childNodes);
    }));
  }
  const src = asset.url;
  if (standIn) return void replace(screen, el, parseOne(screen, `<img src="${src}" alt="">`), `Image ${asset.name}`);
  run(() => edit(screen, el, `Image ${asset.name}`, () => el.setAttribute("src", src)));
}

function assetSection(screen, layer) {
  const { icons, images } = ownedMedia(layer);
  if (!icons.length && !images.length && !layer.proto) return null;
  const out = h("section", { id: "assets" }, h("h2", {}, "Icons and images"));
  if (!state.assets) { loadAssets(); out.append(h("p", { class: "empty" }, "Loading…")); return out; }
  const a = state.assets;
  const open = (el, kind, standIn = false) => { picking = picking?.el === el && picking.kind === kind ? null : { el, kind, standIn }; renderRight(); };
  const grid = (kind) => {
    const list = kind === "icon" ? a.icons : a.images, missing = kind === "icon" ? a.missing.icons : a.missing.images;
    const box = h("div", { class: "asset-grid", "data-kind": kind }, ...list.map((x) => h("button", { title: x.name, "aria-label": x.name, onclick: () => useAsset(screen, layer.el, x) },
      h("img", { src: kind === "icon" ? svgUri(x.svg) : x.url, alt: "" }))));
    const note = !list.length ? `This design system snapshot has no ${kind}s to pick from.` : missing ? `${list.length} of ${list.length + missing} ${kind}s are in this snapshot.` : "";
    return [box, note && h("p", { class: "note" }, note)];
  };
  const line = (el, kind, label, thumb) => {
    out.append(h("div", { class: "asset" }, thumb && h("img", { src: thumb, alt: "" }), h("span", {}, label), h("button", { onclick: () => open(el, kind) }, picking?.el === el ? "Close" : "Change")));
    if (picking?.el === el && !picking.standIn) out.append(...grid(kind));
  };
  for (const el of icons) line(el, "icon", el.getAttribute("data-icon") || "icon", svgUri(el.outerHTML));
  for (const el of images) {
    const src = el.getAttribute("src") || "", known = a.images.find((x) => x.url === src);
    line(el, "image", known?.name || el.getAttribute("alt") || "image", known || /^data:image\//.test(src) ? src : null);
  }
  if (layer.proto) {
    out.append(h("div", { class: "actions" },
      h("button", { onclick: () => open(layer.el, "icon", true) }, "Replace with an icon"), h("button", { onclick: () => open(layer.el, "image", true) }, "Replace with an image")));
    if (picking?.el === layer.el && picking.standIn) out.append(...grid(picking.kind));
  }
  return out;
}

// ── History ─────────────────────────────────────────────────────────────────
// Every save keeps a revision. Restoring one puts its screen back on the canvas as an ordinary
// edit: it can be undone, and it is not on disk until saved (which adds a revision of its own).
const when = (iso) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
const screenQuery = (screen) => `flow=${encodeURIComponent(state.flow)}&file=${encodeURIComponent(screen.file)}`;

function historySection(screen) {
  const out = h("section", { id: "history" }, h("h2", {}, "History"));
  if (!screen.revisions) {
    out.append(h("p", { class: "empty" }, "Loading…"));
    loadRevisions(screen);
    return out;
  }
  const { revisions, failed } = screen.revisions, current = serialize(screen);
  const entry = (label, id, note) => h("div", { class: "revision", "data-revision": id }, h("span", {}, label), note ? h("span", { class: "note-inline" }, note)
    : h("button", { onclick: () => restore(screen, id, label), ...(refusedVersions.has(`${screen.file}|${id}`) && VERSION_OFF) }, "Restore")); // a version refused once is off for the session; a press still says why (#39, ux review)
  // The newest revision is the file on disk: it is "current" only while the canvas matches it.
  // Who saved it, where there are accounts, and whether it was saved along the way or by saying "save now".
  revisions.forEach((r, i) => out.append(entry([when(r.savedAt), r.by, r.auto && "as you worked"].filter(Boolean).join(" · "), r.id, i === 0 && current === screen.saved ? "current" : "")));
  if (failed) out.append(h("p", { class: "note warn" }, "The history could not be read."));
  else if (!revisions.length) out.append(h("p", { class: "empty" }, "No saved versions yet."));
  return out;
}

/** Read a screen's revisions, then show them in place. A save made while they were read reads them again. */
function loadRevisions(screen) {
  if (screen.revisionsLoading) return;
  screen.revisionsLoading = true;
  const at = screen.saved;
  getJson(`/api/revisions?${screenQuery(screen)}`).then((r) => { screen.revisions = r; }, () => { screen.revisions = { revisions: [], failed: true }; })
    .finally(() => { screen.revisionsLoading = false; if (screen.saved !== at) { screen.revisions = null; loadRevisions(screen); } else redrawHistory(screen); });
}
/** Inspect's History again, in place, when it is showing (after a save, or once its list is read): only its list, never the
 *  panel, so a field above it (Name, W, H), its caret, selection and composition are untouched. The section and its title stay
 *  (so its fold and a keyboard on the title stay); the scroll is kept; a keyboard on an entry goes back to the same revision,
 *  its ring only if it had one (F2). Until the new list is read, the last one stays: no "Loading…" between saves. */
function redrawHistory(screen) {
  const sel = state.sel;
  if (tabNow() !== "inspect" || !sel || sel.el || sel.item.frame.screen !== screen || state.multi?.length > 1 || looking() || batch) return;
  const right = $("right"), old = right.querySelector(":scope > #history");
  if (!old) return;
  if (!screen.revisions) return void loadRevisions(screen);
  const had = document.activeElement, mine = old.contains(had) && had.parentElement !== old, ring = mine && had.matches(":focus-visible");
  const id = mine ? had.closest("[data-revision]")?.dataset.revision : null, top = right.scrollTop;
  old.replaceChildren(old.firstElementChild, ...[...historySection(screen).children].slice(1));
  right.scrollTop = top;
  if (id != null) [...old.querySelectorAll("[data-revision]")].find((r) => r.dataset.revision === id)?.querySelector("button")?.focus({ preventScroll: true, focusVisible: ring });
}
/** What a save's answer changes on screen besides the status word and the tabs' dots (renderEdits), each in place (2026-12-13):
 *  a page row's "Unsaved" dot, for each page whose screens are all saved, and Inspect's History. Nothing else is drawn again,
 *  so a field being typed in (a Design field, a rename in the pages) keeps its text, caret, selection and composition. */
function savedInPlace() {
  for (const row of $("edit-pane").querySelectorAll(".page-row[data-page]")) {
    const page = state.pages?.find((p) => p.id === row.dataset.page);
    if (page && !state.screens.some((s) => filesOf(page).has(s.file) && s.touched && serialize(s) !== s.saved)) row.querySelector(":scope > .dot")?.remove();
  }
  if (state.sel) redrawHistory(state.sel.item.frame.screen);
  // An instance's link reads as its own or as its component's against the component as saved (linkTie, fromBody). The save that
  // wrote a component out to its instances ran before that component's saved text changed, so the links are read again once it
  // has landed: a carried link is no longer drawn as the instance's own (C16, C18), and On tap says “From …” again. The panel is
  // drawn again only on Prototype with a layer of an instance selected, and never under a field being typed in.
  if (!componentFrames().length) return;
  syncLinks();
  if (tabNow() === "prototype" && state.sel?.el?.parentElement?.closest(`[${INSTANCE}]`) && !document.activeElement?.matches?.("input, textarea, [contenteditable]")) renderRight();
}

/** Versions the restore gate refused this session (file|id): their Restore is off, its label kept (F11), why in its tooltip. */
const refusedVersions = new Set(), VERSION_OFF = { "aria-disabled": "true", title: "This version holds code, so it can’t be restored." };
async function restore(screen, id, label) {
  let html;
  try { html = (await getJson(`/api/revision?${screenQuery(screen)}&id=${encodeURIComponent(id)}`)).html; }
  catch (e) { notify(stoppedWhile(e) ? `That version couldn’t be read. ${STOPPED_WHILE}` : failedWhy(e, "That version couldn’t be read. Try again.") || `That version couldn’t be read (${e.message}).`); return; }
  // Through the save gate's rule (#39): a version that holds code is not put on the canvas, and says why; words alone are joined.
  const gate = gateText(html);
  if (gate.why) {
    refusedVersions.add(`${screen.file}|${id}`);
    for (const row of $("right").querySelectorAll(".revision[data-revision]")) if (row.dataset.revision === id) { const b = row.querySelector("button"); if (b) for (const [k, v] of Object.entries(VERSION_OFF)) b.setAttribute(k, v); }
    return void notify([`That version wasn’t restored. ${WHY_ONE}`, reasonLine(gate.why)].filter(Boolean).join(" "));
  }
  html = gate.html;
  // The screen is the element in <body>; the file shell around it is the same in every version.
  const rootOf = (doc) => [...doc.body.children].find((c) => c.localName !== "script");
  const next = rootOf(new DOMParser().parseFromString(html, "text/html")), now = rootOf(screen.doc);
  if (!next || !now) { notify("That version has no screen in it."); return; }
  if (!replace(screen, now, screen.doc.importNode(next, true), `Restore ${label}`, null)) notify("The canvas already shows that version.");
}

// ── Arrange: reorder, duplicate, insert ─────────────────────────────────────
// These change the parent's children, so the parent is the recorded element.
// ⌘[ and ⌘] move a layer one place in Layers' order: past the nearest sibling Layers shows (a layer, or what holds one), passing
// over what it doesn't (a script, a style, a template), so “already first” or “already last” is said only when it is true
// (canvas-next-specs.md §3, B2). The same words as the arrows (move.js).
/** Every element Layers shows for a screen. */
function listedEls(screen) {
  const out = new Set(), walk = (list) => { for (const l of list) { out.add(l.el); walk(l.children); } };
  walk(layersOf(screen));
  return out;
}
/** The sibling a layer passes in Layers' order, or null when it is already first (dir −1) or last (dir 1). */
function shownSibling(el, dir, listed) {
  for (let n = dir < 0 ? el.previousElementSibling : el.nextElementSibling; n; n = dir < 0 ? n.previousElementSibling : n.nextElementSibling)
    if (listed.has(n) || [...listed].some((l) => n.contains(l))) return n;
  return null;
}
function move(screen, el, dir, name) {
  const other = shownSibling(el, dir, listedEls(screen));
  if (!other) return void notify((dir < 0 ? MOVE_WORDS.first : MOVE_WORDS.last)(name)); // nothing moved (V11), and said (F6)
  const at = state.done;
  edit(screen, el.parentElement, `Move ${name}`, () => (dir < 0 ? other.before(el) : other.after(el)), el);
  codeOfStep(at, el);
}

function duplicate(screen, el, name) {
  const copy = el.cloneNode(true);
  // An id must stay unique in the document; the copy doesn't take the original's.
  for (const n of [copy, ...copy.querySelectorAll("[id]")]) n.removeAttribute("id");
  const at = state.done;
  edit(screen, el.parentElement, `Duplicate ${name}`, () => el.after(copy), copy);
  codeOfStep(at, el);
  return copy;
}

// A whole screen or frame selected takes none of them, and says so (canvas-next-specs.md §3, B1). ⌫ on a frame deletes it and on a
// held screen says HELD_DELETE before this (the keys); SCREEN_DELETE is HELD_DELETE's first sentence. ⌘[ and ⌘] say the arrows' words.
const SCREEN_ARRANGE = { duplicate: "Select a layer in the screen to duplicate it.", delete: "Screens can’t be deleted on the canvas.", up: MOVE_WORDS.screen, down: MOVE_WORDS.screen };
const ROOT_ARRANGE = "The screen’s root can’t be duplicated or deleted.";
/** Move, duplicate or delete the selected layer: what the arrange shortcuts do. */
function arrange(action) {
  if (looking() || focus) return; // a mode for looking takes no editing key and says nothing of it (C9; canvas-next-specs.md §3, B4)
  const sel = state.sel;
  if (!sel) return;
  if (state.multi?.length > 1) return arrangeMany(action);
  if (!sel.el) return void notify(SCREEN_ARRANGE[action]);
  const drawn = drawnSelected();
  if (drawn) return void refuseDrawn(drawn, true); // nothing moved, copied or deleted, not even the others selected (C15 §6)
  const screen = sel.item.frame.screen, el = sel.el, layer = findLayer(layersOf(screen), el);
  if (!layer) return;
  // An instance's texts can be changed, not moved, copied or deleted: its structure is the component's (as in Figma).
  const wrap = el.parentElement?.closest(`[${INSTANCE}]`);
  if (wrap) return void notify(`This is part of ${wrap.getAttribute(INSTANCE)}. Change it on ${wrap.getAttribute(INSTANCE)}.`);
  if (action === "up" || action === "down") return move(screen, el, action === "up" ? -1 : 1, layer.name);
  if (el.parentElement === screen.doc.body) { notify(ROOT_ARRANGE); return; }
  if (action === "duplicate") return duplicate(screen, el, layer.name);
  // Removing a layer is an edit like any other: one undoable step, nothing on disk until Save.
  const parent = el.parentElement;
  const at = state.done;
  edit(screen, parent, `Delete ${layer.name}`, () => el.remove(), parent);
  codeOfStep(at, el);
  notify(`Deleted ${layer.name}.`, ["⌘Z", "to undo"]);
}

// ── Several layers selected: ⌫, ⌘D, ⌘[ and ⌘] act on all of them (canvas-next-specs.md §4, B3; H1, F6) ──
// As Figma: every selected layer is acted on, and a layer whose ancestor is selected goes with it. If any of them can't take the
// act, none is, and the first reason is said (C15 §6's rule; Figma doesn't say). One undo step across screens (together); its
// steps carry the selection, so ⌘Z puts back the layers and the selection on all of them (C7).
/** A selected layer as a key that outlives its element: its screen, its theme and its id. */
const selKey = (m) => ({ file: m.item.frame.screen.file, theme: m.item.frame.theme, id: idOf(m.item.frame.screen, m.el) });
/** Keys back to { item, id }: the canvas item of that screen in that theme, else in any theme. */
const keyedItems = (keys) => keys.map((k) => ({ id: k.id, item: canvas.items.find((it) => it.frame.screen.file === k.file && it.frame.theme === k.theme) || canvas.items.find((it) => it.frame.screen.file === k.file) }))
  .filter((k) => k.item && k.id);
/** The layers an act takes, in the order selected: each element once (a screen in two themes is one document), none inside another. */
function actedOn(list) {
  const out = [];
  for (const m of list) if (!out.some((o) => o.el === m.el) && findLayer(layersOf(m.item.frame.screen), m.el)) out.push(m);
  return out.filter((m) => !out.some((o) => o !== m && o.el.contains(m.el)));
}
/** Why one of them can't take the act, in the words that exist (§4.1), or "". */
function cantArrange(m, action) {
  const wrap = m.el.parentElement?.closest(`[${INSTANCE}]`);
  if (wrap) return PART_OF(wrap.getAttribute(INSTANCE));
  if ((action === "duplicate" || action === "delete") && m.el.parentElement === m.item.frame.screen.doc.body) return ROOT_ARRANGE;
  return "";
}
const layerName = (m) => findLayer(layersOf(m.item.frame.screen), m.el)?.name || "";
function arrangeMany(action) {
  const from = state.multi;
  if (from.some((m) => !m.el)) return void notify(SCREEN_ARRANGE[action]); // a screen or frame among them keeps B1's words (§4.4)
  const drawn = drawnSelected();
  if (drawn) return void refuseDrawn(drawn, true); // nothing moved, copied or deleted (C15 §6)
  const list = actedOn(from);
  if (!list.length) return;
  for (const m of list) { const why = cantArrange(m, action); if (why) return void notify(why); }
  const before = from.map(selKey), start = state.done, n = list.length, one = n === 1 ? layerName(list[0]) : "";
  let label, after = null;
  if (action === "up" || action === "down") {
    const dir = action === "up" ? -1 : 1, { moved, stuck } = moveMany(list, dir);
    const first = dir < 0, all = first ? "first" : "last";
    if (!moved.length) return void notify(n === 1 ? (first ? MOVE_WORDS.first : MOVE_WORDS.last)(one) : `These layers are already ${all}.`); // nothing written (V11)
    if (stuck.length) notify(stuck.length === 1 ? `${layerName(stuck[0])} is already ${all}; the others moved.` : `${stuck.length} are already ${all}; the others moved.`);
    label = moved.length === 1 ? `Move ${layerName(moved[0])}` : `Move ${moved.length} layers ${first ? "earlier" : "later"}`;
  } else if (action === "duplicate") {
    after = [];
    together(() => { for (const m of list) { const copy = duplicate(m.item.frame.screen, m.el, layerName(m)); after.push({ item: m.item, id: idOf(m.item.frame.screen, copy) }); } }, false, after);
    label = n === 1 ? `Duplicate ${one}` : `Duplicate ${n} layers`;
  } else {
    // As one delete does: the key layer's parent is selected after (a departure from Figma, which selects nothing).
    const key = list.find((m) => m.el === state.sel.el || m.el.contains(state.sel.el)) || list.at(-1), parent = key.el.parentElement;
    after = [];
    together(() => {
      for (const m of list) { const at = state.done; edit(m.item.frame.screen, m.el.parentElement, `Delete ${layerName(m)}`, () => m.el.remove(), m.el.parentElement); codeOfStep(at, m.el); }
      after.push({ item: key.item, id: idOf(key.item.frame.screen, parent) });
    }, false, after);
    label = n === 1 ? `Delete ${one}` : `Delete ${n} layers`;
    if (state.done > start) notify(n === 1 ? `Deleted ${one}.` : `Deleted ${n} layers.`, ["⌘Z", "to undo"]);
  }
  const sel = { before, after: after ? after.map((a) => ({ file: a.item.frame.screen.file, theme: a.item.frame.theme, id: a.id })) : before };
  for (const s of state.history.slice(start, state.done)) { if (!s.followed) s.label = label; s.sel = sel; }
}
/** ⌘[ or ⌘] on several: each one place within its own parent, in Layers' order (B2's rule). Selected siblings move as a block: in
 *  the order of the move, a layer whose place is held by a selected sibling that couldn't move stays beside it. One undo step. */
function moveMany(list, dir) {
  const moved = [], stuck = [], held = new Set(), byParent = new Map(), listed = new Map();
  for (const m of list) byParent.set(m.el.parentElement, [...(byParent.get(m.el.parentElement) || []), m]);
  together(() => {
    for (const [parent, ms] of byParent) {
      const at = (m) => [...parent.children].indexOf(m.el), screen = ms[0].item.frame.screen;
      ms.sort((a, b) => (at(a) - at(b)) * -dir); // towards the start: the first one first; towards the end: the last one first
      if (!listed.has(screen)) listed.set(screen, listedEls(screen));
      for (const m of ms) {
        const other = shownSibling(m.el, dir, listed.get(screen));
        if (!other || held.has(other)) { held.add(m.el); stuck.push(m); continue; }
        const was = state.done;
        edit(screen, parent, `Move ${layerName(m)}`, () => (dir < 0 ? other.before(m.el) : other.after(m.el)), m.el);
        if (state.done > was) moved.push(m); else { held.add(m.el); stuck.push(m); }
      }
    }
  }, false);
  return { moved, stuck };
}

// ── Move a layer on the canvas (CF1; canvas-cf1-ux.md; PRINCIPLES C13, owner 2026-12-16) ──────────────────────────────
// A layer in flow moves only by reorder among its siblings: a drag shows where it goes and release moves the element in the
// markup, or an arrow on its parent's main axis moves it one place; no position CSS is written. A layer set to Absolute
// position (absolute or fixed) moves freely: a drag moves it live and release writes its anchored side in whole px, or an arrow
// nudges it 1 px (⇧ 10 px). Each is one undo step, a run of nudges one step, and the selection stays on the layer (V8, C7).
// What is measured comes from the frame and is only read (C8); the rules are move.js's.
let liveMove = null;
// While a free drag's preview is on the frame, a save, a re-read and a model's write wait for its release or Esc (CF1-c): a
// preview never reaches a save, an export or a sync (D3). The source is not touched until release.
const moveSettled = () => (liveMove ? liveMove.done : Promise.resolve());
const SIDES4 = ["left", "right", "top", "bottom"], SIDES6 = [...SIDES4, "width", "height"];
/** The layer's own declarations for its sides, as written in its style attribute. */
const ownSides = (el) => Object.fromEntries(declarations(el.getAttribute("style") || "").filter(([p]) => SIDES6.includes(p)));
/** The token in force on each side, as the CSS uses it (V3), from the frame's answer. */
const sideTokens = (named) => Object.fromEntries(SIDES4.map((p) => [p, named?.values?.[p]?.names?.[0] || null]).filter(([, v]) => v));
/** A side in another unit is rewritten in px, and Baker says so once per layer (F6). */
const toldUnits = new Set();
function tellUnits(screen, el, units) {
  const key = `${screen.file}|${idOf(screen, el)}`;
  if (!units.length || toldUnits.has(key)) return;
  toldUnits.add(key);
  notify(units.map(([axis, value]) => MOVE_WORDS.unit(axis, value)).join(" "));
}
/** Said once per selection: the cross-axis arrow, the first or the last place (CF1-b). */
let toldMove = { el: null, said: new Set() };
function sayOnce(el, what, words) {
  if (toldMove.el !== el) toldMove = { el, said: new Set() };
  if (toldMove.said.has(what)) return;
  toldMove.said.add(what);
  notify(words);
}
/** Why the selection can't move now, in the designer's words; "" when it can; null when nothing is said (nothing selected, a
 *  drag on a whole screen, a place for looking, Comments). A layer on a stuck screen can't be measured: it says so (A11). */
function moveReason(key) {
  if (looking() || state.view !== "editor" || state.ui === "comments" || focus) return null;
  const sel = state.sel, el = sel?.el || null, screen = sel?.item.frame.screen, drawn = !!el && (isDrawn(el) || outsideScreen(el));
  const wrap = el && !drawn ? el.parentElement?.closest(`[${INSTANCE}]`) : null;
  const why = whyNot({ selected: !!sel, several: state.multi?.length > 1, layer: !!el, held: !!sel?.item.held, heldWords: MOVE_WORDS.held, drawn, drawnWords: DRAWN,
    instance: wrap ? wrap.getAttribute(INSTANCE) : "", root: !!el && !drawn && el.parentElement === screen.doc.body, key });
  return why === "" && sel.item.frame.stuck ? STUCK_LAYER : why;
}
/** A drag on a whole screen moves nothing, and says why once per open of the file: a drag is meant, but on a screen it is often a
 *  missed pan or a missed layer, so not on every drag (canvas-next-specs.md §3, B8; F6). A departure from Figma, where a frame
 *  moves freely: Baker lays screens out itself. A held screen says its own words (moveReason). */
let screenDragTold = false; // false again on each open of a file (openFlowNow)
function tellScreenDrag() {
  if (screenDragTold || looking() || state.view !== "editor" || state.ui === "comments" || focus || !state.sel || state.sel.el || state.sel.item.held) return;
  screenDragTold = true;
  notify(MOVE_WORDS.screenDrag);
}
/** A drag past its threshold (canvas.js): what the press selected moves, once the press's own pick is done (C1, C2). */
async function startMove() {
  await pressesDone;
  const why = moveReason(false);
  if (why) { notify(why); return { refused: true }; }
  if (why === null && !typing) tellScreenDrag();
  if (why === null || typing) return null;
  const { item, el } = state.sel, frame = item.frame, screen = frame.screen;
  const own = await stylesOf(frame, el, ["display", "position"]);
  if (state.sel?.el !== el) return null;
  if (!own) { notify(SILENT_ONE); return { refused: true }; }
  const name = findLayer(layersOf(screen), el)?.name || "";
  return /^(absolute|fixed)$/.test(own.position) ? freeDrag(item, el, name) : reorderDrag(item, el, name, own);
}
canvas.onMoveStart = startMove;
/** A layer in flow: its box follows the pointer as a ghost and a line marks where it goes among its siblings in flow; nothing
 *  moves in the frame until release, which moves the element in the markup (canvas-cf1-ux.md §1.2). */
/** The siblings that take a place in the flow with el: layers, drawn, shown, not placed absolutely, and el itself. Only layers
 *  move among layers. The drag's list and the arrows' (CF1-a, CF1-b). */
async function flowOf(frame, el) {
  const layers = layersOf(frame.screen), kids = [...el.parentElement.children].filter((c) => c === el || findLayer(layers, c));
  const [rects, kinds] = await Promise.all([rectsOf(frame, kids), Promise.all(kids.map((c) => stylesOf(frame, c, ["position", "display"])))]);
  return kids.map((c, i) => ({ el: c, r: rects?.[i], k: kinds[i] })).filter((g) => g.el === el || (g.r && (g.r.width || g.r.height) && g.k && g.k.display !== "none" && !/^(absolute|fixed)$/.test(g.k.position)));
}
async function reorderDrag(item, el, name, own) {
  const frame = item.frame, screen = frame.screen, parent = el.parentElement;
  const [ps, box, flow] = await Promise.all([stylesOf(frame, parent, PARENT_PROPS), rectOf(frame, parent), flowOf(frame, el)]);
  if (state.sel?.el !== el) return null;
  if (!ps || !box) { notify(SILENT_ONE); return { refused: true }; }
  const layout = layoutOf(ps, own);
  const self = flow.findIndex((g) => g.el === el), r0 = flow[self].r || state.sel.rect;
  if (!r0) { notify(SILENT_ONE); return { refused: true }; } // its box wasn’t given: the frame didn’t answer, as for its parent above (F6)
  const n = (p) => parseFloat(ps[p]) || 0, l = n("border-left-width") + n("padding-left"), t = n("border-top-width") + n("padding-top");
  const inner = { x: box.x + l, y: box.y + t, width: Math.max(0, box.width - l - n("border-right-width") - n("padding-right")), height: Math.max(0, box.height - t - n("border-bottom-width") - n("padding-bottom")) };
  let slot = null;
  return {
    to({ dx, dy, x, y }) {
      slot = slotAt(layout, flow.map((g) => g.r || r0), self, { x, y }, inner);
      canvas.moving = { item, parentEl: parent, parent: box, ghost: { ...r0, x: r0.x + dx, y: r0.y + dy }, line: slot.line };
      canvas.draw();
    },
    end() {
      canvas.moving = null; canvas.draw();
      if (!slot || ownSlot(slot.index, self) || !screen.doc.contains(el) || el.parentElement !== parent) return;
      const at = state.done, i = slot.index, to = i < flow.length ? flow[i].el : flow.at(-1).el;
      if (to.parentElement !== parent) return;
      edit(screen, parent, `Move ${name}`, () => (i < flow.length ? to.before(el) : to.after(el)), el);
      codeOfStep(at, el);
    },
    cancel() { canvas.moving = null; canvas.draw(); },
  };
}
/** X and Y in the Position section show the live values of a free drag, their value only: the panel is not drawn again (L1). */
function liveXY(x, y) {
  for (const [key, v] of [["x", x], ["y", y]]) { const input = $("right").querySelector(`.fig[data-part="Position"] input[data-key="${key}"]`); if (input && document.activeElement !== input) input.value = fmt(round(v)); }
}
/** A layer placed absolutely: it moves live in its frame under the pointer, the anchored side set as a preview to exactly what
 *  release writes; Esc puts its style back as it was (canvas-cf1-ux.md §1.3, §1.4). */
async function freeDrag(item, el, name) {
  const frame = item.frame, screen = frame.screen;
  const [look, named] = await Promise.all([inspectOf(frame, el), tokensOf(frame, el, SIDES4)]);
  if (state.sel?.el !== el) return null;
  if (!look) { notify(SILENT_ONE); return { refused: true }; }
  const plan = freePlan({ look, inline: ownSides(el), tokens: sideTokens(named) });
  if (plan.why) { notify(plan.why); return { refused: true }; }
  tellUnits(screen, el, plan.units);
  const was = Object.fromEntries(SIDES6.map((p) => [p, ownSides(el)[p] || ""])), r0 = state.sel.rect ? { ...state.sel.rect } : null;
  const frames = canvas.items.filter((it) => it.frame.screen === screen && !it.held);
  for (const it of frames) if (it.bitmapUrl) canvas.dropBitmap(it);
  canvas.settle();
  const show = (changes) => { for (const it of frames) preview(it.frame, Object.entries(changes).map(([p, v]) => [el, p, v])); };
  let decls = null, dd = [0, 0], settle = null;
  const mine = (liveMove = { done: new Promise((r) => (settle = r)) });
  const live = (dx, dy) => {
    decls = freeMove(plan, dx, dy); dd = [dx, dy];
    show(decls);
    if (state.sel?.el === el && r0) state.sel.rect = { ...r0, x: r0.x + dx, y: r0.y + dy };
    liveXY(look.x + dx, look.y + dy); canvas.draw();
  };
  const putBack = () => { show(was); if (state.sel?.el === el && r0) state.sel.rect = r0; liveXY(look.x, look.y); canvas.draw(); };
  const done = () => { if (liveMove === mine) liveMove = null; settle(); queueSave(); };
  return {
    to({ dx, dy, shift }) {
      let x = Math.round(dx), y = Math.round(dy);
      if (shift) { if (Math.abs(dx) >= Math.abs(dy)) y = 0; else x = 0; }
      if (!decls || x !== dd[0] || y !== dd[1]) live(x, y);
    },
    end() {
      if (!decls || (!dd[0] && !dd[1]) || !screen.doc.contains(el)) { putBack(); return done(); }
      done();
      edit(screen, el, `Move ${name}`, () => restyle(el, decls));
    },
    cancel() { putBack(); done(); },
  };
}
// The arrows (CF1-b, CF1-c; canvas-cf1-ux.md §2): presses act in turn, each once the one before is done.
let moveRun = null, arrowTurn = Promise.resolve();
// A nudge run ends with a press anywhere, or with any other key (a change of selection by Tab or Enter, a field's edit).
addEventListener("pointerdown", () => { moveRun = null; }, true);
addEventListener("keydown", (e) => { if (moveRun && e.key !== moveRun.key && !["Shift", "Meta", "Alt", "Control"].includes(e.key)) moveRun = null; }, true);
function arrowKey(e) {
  const press = { key: e.key, shift: e.shiftKey, t: performance.now() };
  arrowTurn = arrowTurn.then(() => arrowMove(press)).catch((err) => { queueMicrotask(() => { throw err; }); });
}
async function arrowMove(p) {
  const why = moveReason(true);
  if (why) return void notify(why);
  if (why === null || typing) return;
  const { item, el } = state.sel, frame = item.frame, screen = frame.screen, name = findLayer(layersOf(screen), el)?.name || "";
  if (sameRun(moveRun, { key: p.key, el, t: p.t, done: state.done })) return nudge(moveRun, p, screen, el, name);
  moveRun = null;
  const own = await stylesOf(frame, el, ["display", "position"]);
  if (state.sel?.el !== el) return;
  if (!own) return void notify(SILENT_ONE);
  if (/^(absolute|fixed)$/.test(own.position)) {
    const [look, named] = await Promise.all([inspectOf(frame, el), tokensOf(frame, el, SIDES4)]);
    if (state.sel?.el !== el) return;
    if (!look) return void notify(SILENT_ONE);
    const plan = freePlan({ look, inline: ownSides(el), tokens: sideTokens(named) });
    if (plan.why) return void notify(plan.why);
    tellUnits(screen, el, plan.units);
    moveRun = { key: p.key, el, t: p.t, done: state.done, plan, d: [0, 0], group: Date.now() + Math.random() };
    return nudge(moveRun, p, screen, el, name);
  }
  const ps = await stylesOf(frame, el.parentElement, PARENT_PROPS);
  if (state.sel?.el !== el) return;
  if (!ps) return void notify(SILENT_ONE);
  const layout = layoutOf(ps, own), dir = arrowDir(layout, p.key);
  if (!dir) return sayOnce(el, "cross", MOVE_WORDS.cross(name, layout.keys));
  // The next sibling in the drag's flow list, so a script, a wrapper that is no layer or a hidden or absolute sibling beside it
  // never makes it “already first” (F6, F7). ← and ↑ go towards the start as seen, and their words go with them.
  const flow = await flowOf(frame, el);
  if (state.sel?.el !== el) return;
  const other = flow[flow.findIndex((g) => g.el === el) + dir]?.el, start = towardsStart(p.key);
  if (!other || other.parentElement !== el.parentElement) return sayOnce(el, start ? "first" : "last", (start ? MOVE_WORDS.first : MOVE_WORDS.last)(name));
  const at = state.done;
  edit(screen, el.parentElement, `Move ${name}`, () => (dir < 0 ? other.before(el) : other.after(el)), el);
  codeOfStep(at, el);
}
/** One nudge of a run: 1 px, ⇧ 10 px, from where the run started, every press of the run in one undo step. */
function nudge(run, p, screen, el, name) {
  const [axis, sign] = { ArrowUp: [1, -1], ArrowDown: [1, 1], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[p.key];
  run.d[axis] += sign * (p.shift ? 10 : 1);
  const decls = freeMove(run.plan, run.d[0], run.d[1]), group = editGroup;
  editGroup = run.group;
  try { edit(screen, el, `Move ${name}`, () => restyle(el, decls)); } finally { editGroup = group; }
  Object.assign(run, { t: p.t, done: state.done });
}

/** The DS's own markup for a component: its README example, else the first one in its preview. */
const starters = new Map();
async function starterOf(component) {
  if (!starters.has(component.name)) {
    let html = component.starter;
    if (!html && component.rootClass) {
      const res = component.preview ? await fetch(component.preview) : { ok: false };
      const first = res.ok && new DOMParser().parseFromString(await res.text(), "text/html").querySelector("." + CSS.escape(component.rootClass));
      html = first ? first.outerHTML : null;
    }
    starters.set(component.name, html);
  }
  return starters.get(component.name);
}

async function insertAfter(screen, el, component) {
  const html = await starterOf(component);
  if (!html) { notify(`The design system has no example markup for ${component.name}.`); return; }
  const t = screen.doc.createElement("template");
  t.innerHTML = html;
  const nodes = [...t.content.children];
  if (nodes.length) edit(screen, el.parentElement, `Insert ${component.name}`, () => el.after(...nodes), nodes[0]);
}

/** Undo and redo put a whole element back. A selection inside it stays on the same layer of what is put back
 *  (making a child absolute writes on its parent too; undoing that must not move the selection to the parent). */
function putBack(screen, id, html) {
  const was = state.sel?.item.frame.screen === screen ? state.sel.el : null, put = restoreElement(screen, id, html);
  if (!was || was.isConnected) return put;
  const wid = screen.ids.get(was);
  // A layer inside an instance written out again has new nodes with new ids: it is the same key in the same instance (sameIn's rule).
  const key = was.getAttribute(OF), owner = key && ownerOf(was), oid = owner && screen.ids.get(owner);
  const twin = (wid && [put, ...put.querySelectorAll("*")].find((n) => screen.ids.get(n) === wid)) // the element itself, or one inside it
    || (oid && [...put.querySelectorAll(`[${OF}="${CSS.escape(key)}"]`)].find((n) => screen.ids.get(ownerOf(n)) === oid)) || null;
  // Kept on it even when the step is drawn quietly (a "Followed" write-out redone after the step that selects): C7.
  if (twin) state.sel.el = twin;
  return twin || put;
}

// With several layers selected, a step is undone and redone as it was made: each screen drawn once, the layers kept.
// A step of the several-layer arrange keys carries the selection before and after it (sel): its undo selects every layer it put back,
// its redo what it selected (§4 of canvas-next-specs.md, C7). Not read while a text is edited or a page step runs (nothing is undone then).
function undo() { const keys = !typing && !pageBusy && state.history[state.done - 1]?.sel?.before; if (manyLayers() || keys) together(undoNow, false, keys ? keyedItems(keys) : null); else undoNow(); }
function redo() { const keys = !typing && !pageBusy && state.history[state.done]?.sel?.after; if (manyLayers() || keys) together(redoNow, false, keys ? keyedItems(keys) : null); else redoNow(); }
function undoNow() {
  commitEdit(); // what was typed is a step: the one undone
  if (!state.done) return; // nothing to undo: nothing said, as Figma (canvas-next-specs.md §3, C4)
  if (pageBusy) return void notify(PAGE_BUSY);
  if (state.history[state.done - 1].gap) return gapReached();
  if (state.history[state.done - 1].pageStep) return void ((state.history.moved ||= new Set()).add(state.history[state.done - 1]), pageStep(state.history[--state.done], false));
  const moved = (state.history.moved ||= new Set()); // for the chat's note of what was undone (tellEdits)
  let step = state.history[--state.done]; moved.add(step);
  refresh(step.screen, putBack(step.screen, step.id, step.before), false, quietOf(step)); startEffect(step, false); wroteFrom(step, false);
  while (step.group && state.done && state.history[state.done - 1].group === step.group) { step = state.history[--state.done]; moved.add(step); refresh(step.screen, putBack(step.screen, step.id, step.before), false, quietOf(step)); startEffect(step, false); wroteFrom(step, false); }
}

function redoNow() {
  commitEdit();
  if (state.done >= state.history.length) return;
  if (pageBusy) return void notify(PAGE_BUSY);
  const moved = (state.history.moved ||= new Set());
  if (state.history[state.done].pageStep) return void (moved.add(state.history[state.done]), pageStep(state.history[state.done++], true));
  let step = state.history[state.done++]; moved.add(step);
  refresh(step.screen, putBack(step.screen, step.id, step.after), false, step.quiet || (BY_MODEL.test(step.label || "") ? "model" : false)); startEffect(step, true); wroteFrom(step, true);
  while (step.group && state.done < state.history.length && state.history[state.done].group === step.group) { step = state.history[state.done++]; moved.add(step); refresh(step.screen, putBack(step.screen, step.id, step.after), false, quietOf(step)); startEffect(step, true); wroteFrom(step, true); }
}
/** A "Followed" step undone or redone: its instances show its component as they were written from then, or to (fromBody). */
function wroteFrom(step, forward) { if (step.from) step.from.master.writtenFrom = forward ? step.from.after : step.from.before; if (step.shown) shownAgain(step.shown, forward); }
/** A save's follow of a screen kept through a pull (writeOutComponents): undone, its instances show the old version, which the
 *  next save follows from again; redone, they show the new one. */
function shownAgain({ screen, file, text }, forward) { if (forward) screen.shownFrom?.delete(file); else (screen.shownFrom ||= new Map()).set(file, text); }
/** ⌘Z at a gap marker undoes nothing: it says once whose steps were cleared, and the marker goes, so the next ⌘Z goes on to the
 *  earlier steps (canvas-undo-gap-ux.md). The selection stays (C7). */
function gapReached() {
  const [gap] = state.history.splice(--state.done, 1), files = [...gap.files];
  notify(files.length === 1 ? `Undo steps on “${nameOf(files[0]).label}” were cleared when it was rewritten. Its older versions are in Inspect › History.`
    : `Undo steps on ${files.length} screens were cleared when they were rewritten. Their older versions are in Inspect › History.`, state.done ? ["⌘Z", "Undo earlier steps"] : null);
  renderEdits();
}
/** How an undone or redone step is drawn: a followed one quietly, and one made quietly (Apply's write on the component: the
 *  selection stays on the instance's layer, C7); a model's (a prompt's, a Fix's, a Fix all's) as the model's, so it leaves the
 *  designer's selection where it is, as the run did (C6, C7); a hand step's as before, its layer selected. */
const quietOf = (step) => step.followed || step.quiet || (BY_MODEL.test(step.label || "") ? "model" : false);

const unsaved = () => state.screens.filter((s) => s.touched && serialize(s) !== s.saved);

// Changes are saved as the designer works: a moment after the last one, when leaving a file, and when the window is
// put away. ⌘S saves at once and marks a step in the file's history. (It can be turned off for a browser by setting
// baker.autosave to false in its storage, which is how the checks of the editor's own unsaved states run.)
const autosaving = () => store.get("baker.autosave", true) !== false && !looking();
let saveTimer = 0, saveFailed = false;
function queueSave(delay = 1200) {
  clearTimeout(saveTimer);
  if (autosaving() && state.view === "editor" && unsaved().length) saveTimer = setTimeout(() => (typing || liveMove ? queueSave(delay) : save({ auto: true })), delay); // not while a text is edited: after
}
function renderEdits(note = "", chat = true) {
  const list = unsaved(), n = list.length, refused = refusedIn(state.screens), sig = refused.map((s) => `${s.file}|${s.refused.why.join()}`).join(";");
  if (chat || sig !== refusedSig) renderChat(); // an "Undo" offered on a message holds only while its step is the latest (a save changes no step: chat false); a refusal's line in an answer comes and goes with it (#39 §4)
  refusedSig = sig;
  renderTabs(); // a tab carries a dot while its flow has unsaved edits
  // A refused screen holds the line while it is refused, autosave on or off (#39 §2); its reason and the way out in the tooltip (F6).
  const edits = $("edits");
  edits.textContent = refused.length ? (refused.length === 1 ? `“${nameOf(refused[0].file).label}” isn’t saved` : `${refused.length} screens aren’t saved`)
    : !n ? note : !autosaving() ? `${n} unsaved ${n === 1 ? "screen" : "screens"}` : saveFailed ? "Not saved yet: trying again" : "Saving…";
  if (refused.length) edits.title = [reasonLine(refused[0].refused.why), WAY_OUT].filter(Boolean).join(" "); else edits.removeAttribute("title");
  // A chat that waited for a screen the gate refused is written once that screen is back as it was saved (an undo, a restore).
  if (state.flow && chatHeld.has(state.flow) && !answerUnsaved(state.flow)) { chatHeld.delete(state.flow); queueChatSave(state.flow, 0); }
  // Autosave tries again after a change, never on a timer for a refusal: the same markup would be refused again (§2).
  if (list.some((s) => !(s.refused && s.refused.html === serialize(s)))) queueSave(saveFailed ? 10000 : 1200);
}
// ── The save gate (#39; owner, 2026-12-15; canvas-39-save-gate-ux.md) ──
// A refused screen keeps `refused: { why, html, told }` in page memory only (D3), as Shell's held screen keeps `held`. It stays
// unsaved, so its dots and Share's note stay as they are. The refusal ends when a save of it passes, when it is back as saved
// (undone, restored) or when it is closed: refusedIn drops it then. Its key changing is not a new refusal (`told` is kept).
let refusedSig = "";
/** A screen held at open (it holds code, so it has no document and is kept out of state.screens): { text, why } from state.held,
 *  file → held, or null. Every held read goes through here. */
const heldOf = (file) => (file && state.held?.get(file)) || null;

// ── Held screens: the open side (#39; owner, 2026-12-15, "take all three recommendations"; shell-39-spec.md, held-gaps) ──
// A screen whose file fails the round check when it is read is held (openFlowNow: keep, then check). It is kept out of
// state.screens, so no save, check, model or export path meets it as a screen; the canvas draws its place, a card says why,
// and "Take the code out" makes it a normal screen, unsaved, as one undo step whose undo writes the file's own bytes back.
/** A held screen as the page keeps it: its text from disk and the round check's why (agreed with Shell); besides them its
 *  <title>, read with DOMParser (inert: nothing runs, nothing is fetched, nothing joins the page; C8, held-gaps §6), and the
 *  stand-in screen its place is drawn for, with no document. takeCodeOut's answer is kept on it once asked (out). */
function heldEntry(file, text, why) {
  return { text, why, title: titleOfDoc(new DOMParser().parseFromString(text, "text/html")), screen: { file, held: true } };
}
/** A link's screen (focus, Play, the arrows): a screen of the file, else a held one's stand-in, by screenByLink's rule (its own
 *  name first, then a state of it). A held screen is gone to as any screen (held-gaps §4). */
function linkScreen(to) {
  const held = [...(state.held || new Map()).keys()], of = (f) => state.held.get(f).screen;
  const exact = state.screens.find((s) => s.file === `${to}.html`) || (held.includes(`${to}.html`) && of(`${to}.html`));
  if (exact) return exact;
  const f = held.find((x) => x.startsWith(`${to}--`));
  return state.screens.find((s) => s.file.startsWith(`${to}--`)) || (f && of(f)) || null;
}
/** The card (§2, §3): title, lead, one line per reason; then, on the canvas and in the panel, "Take the code out" (disabled,
 *  with why, when takeCodeOut gives up: F7); in focus and Play, or for someone only looking, a last line and no button. */
/** A still card over a place (the held card, #39 §2; the stuck card, frame-block Addendum 1, A1): its head (the info icon and
 *  the title, which is also its name), its lines, an optional last line and an optional button. mark: the attribute that says
 *  which card it is ({ "data-held": file } or { "data-stuck": file }). */
function stillCard(where, item, { title, mark, lines, last = "", button = null }) {
  const stop = (e) => e.stopPropagation(); // a press on the card is not a press on the canvas: the selection stays (§5)
  // A middle press, or a press with Space held, pans the canvas through a card on it, as anywhere on the canvas (H1; ux review,
  // 2026-12-15).
  const press = (e) => { if (where === "canvas" && (e.button === 1 || canvas.spaceHeld)) return; stop(e); };
  // A right-click never opens the browser's menu (F4, L3). On the canvas it opens the place's own menu, as on its box (F10).
  const menu = (e) => { e.preventDefault(); stop(e); if (where === "canvas" && item) frameMenu(item, e.clientX, e.clientY); };
  // On the canvas the card is for the pointer: its button is out of the tab order, which C4's Tab owns there (C5); the keyboard's
  // way to it is the Design panel's copy (frame-block A12, rule 4). In focus, a shared link and the panel it is a normal button.
  if (button && where === "canvas") button.tabIndex = -1;
  return h("div", { class: "held-card", role: "group", "aria-label": title, ...mark, onpointerdown: press, onclick: stop, ondblclick: stop, oncontextmenu: menu },
    h("div", { class: "held-head" }, icon("info", { size: 16 }), h("h3", {}, title)),
    h("div", { class: "held-body" }, ...lines.map((line) => h("p", {}, line)), last ? h("p", { class: "held-last" }, last) : null),
    button);
}
function heldCard(file, where, item = null) {
  const x = heldOf(file), name = nameOf(file).label, out = (x.out ??= takeCodeOut(x.text)), cant = out.html === null;
  const last = where === "focus" ? HELD_FOCUS : where === "shared" ? HELD_SHARED : cant ? HELD_CANT : "";
  const take = where === "focus" || where === "shared" ? null : h("button", { type: "button", class: "held-take", title: cant ? HELD_CANT : HELD_TIP, "aria-label": `Take the code out of “${name}”`, ...(cant && { "aria-disabled": "true" }), onclick: (e) => takeOut(file, e.currentTarget) }, HELD_BUTTON);
  return stillCard(where, item, { title: HELD_TITLE, mark: { "data-held": file }, lines: [HELD_LEAD, ...heldReasons(x.why)], last, button: take });
}
// A screen that keeps trying to leave (frame-block Addendum 1; owner, 2026-12-16, "3"): past the one redraw in 10 s, its frame is
// stuck (frames.js) and covered by this card instead of the browser's page (L3). "Show again" draws it once more under the same
// 10 s, busy until the new document has loaded (F5); it writes nothing, so it is offered everywhere, focus and a shared link too.
const STUCK_TITLE = "This screen keeps trying to leave";
const STUCK_LEAD = "It tries to open another page each time it’s shown. A screen can’t leave Claudesign, so Claudesign stopped showing it.";
const STUCK_SAFE = "Nothing in the file was changed.";
const STUCK_BUTTON = "Show again", STUCK_TIP = "Shows the screen once more. If it tries to leave again, this card comes back.";
// The panels on a stuck screen's layers (frame-block A11), each line followed by its Show again (A12, rule 2).
const stuckLine = (frame) => [h("p", { class: "empty" }, reloading(frame) ? RELOAD_LAYER : STUCK_LAYER), againButton([frame], `Show “${nameOf(frame.screen.file).label}” again`, reloading(frame) ? RELOAD_TIP : STUCK_TIP)];
const STUCK_LAYER = "This screen keeps trying to leave, so Claudesign can’t read this layer’s values.";
const STUCK_ONE_OF = "1 of the selected layers is on a screen that keeps trying to leave. Its values aren’t shown or changed here.";
const STUCK_ALL = "The selected layers are on a screen that keeps trying to leave, so Claudesign can’t read their values.";
const stuckKOf = (k) => `${k} of the selected layers are on a screen that keeps trying to leave. Their values aren’t shown or changed here.`;
// A screen that keeps reloading itself (frameblock-formleft-design.md, R4, 2026-12-17): stuck by the same 10 s (frames.js,
// frame.stuck "reload"), with its own words. One sentence shorter than leaving's: Baker forbids no reload, only the loop. Show
// again and its name are the same for both kinds (F11).
const RELOAD_TITLE = "This screen keeps reloading";
const RELOAD_LEAD = "It reloads itself over and over, so Claudesign stopped showing it.";
const RELOAD_TIP = "Shows the screen once more. If it reloads again, this card comes back.";
const RELOAD_LAYER = "This screen keeps reloading, so Claudesign can’t read this layer’s values.";
const RELOAD_ONE_OF = "1 of the selected layers is on a screen that keeps reloading. Its values aren’t shown or changed here.";
const RELOAD_ALL = "The selected layers are on a screen that keeps reloading, so Claudesign can’t read their values.";
const reloadKOf = (k) => `${k} of the selected layers are on a screen that keeps reloading. Their values aren’t shown or changed here.`;
// Layers on a leaving screen and on a reloading one in one selection (R4).
const MIXED_ALL = "The selected layers are on screens Claudesign stopped showing, so Claudesign can’t read their values.";
const mixedKOf = (k) => `${k} of the selected layers are on screens Claudesign stopped showing. Their values aren’t shown or changed here.`;
const reloading = (frame) => frame.stuck === "reload";
// A screen whose frame didn't load within 8 s (frames.js, frame.unloaded; canvas-free-variants-spec.md §1, ux's words): its
// layers can't be read, so a hover outlines it whole and a press selects it whole (C1). The first press on it says why, once per
// screen per open (F6); Design, with it selected, says it and offers Show again; a hover says nothing. Not covered: nothing
// says it keeps trying to leave. Nothing is written (C8).
const UNLOADED_TOAST = (name) => `“${name}” didn’t finish loading, so its layers can’t be selected. Show again tries once more.`;
const UNLOADED_LINE = "This screen didn’t finish loading, so Claudesign can’t read its layers.";
const UNLOADED_TIP = "Shows the screen once more.";
/** The press's telling: once per screen (its file) per open, kept with the leaving screens' (blockSeen). */
function tellUnloaded(item) {
  if (blockSeen.flow !== state.flow) Object.assign(blockSeen, { flow: state.flow, told: new Set(), unnamed: false });
  const file = item.frame.screen.file, key = `unloaded|${file}`;
  if (blockSeen.told.has(key)) return;
  blockSeen.told.add(key);
  notify(UNLOADED_TOAST(nameOf(file).label));
}
/** A screen not loaded, where a press or a key would look for a layer in it (the editor, Select). */
const unloadedHere = (item) => !!item?.frame?.unloaded && !item.held && !item.frame.stuck && !looking() && state.view === "editor" && state.ui !== "comments" && !focus;
// Show again, wherever it is pressed (the canvas card, focus, the panel's card or line): every button that shows one of these
// frames is busy together, and a frame is shown again once at a time, each under its own 10 s (A12, rule 3). Pressed from the
// panel, the keyboard is kept: on the panel's tabs while the screen shows, back on the button if the card returns
// (followShowFocus).
const showing = new Set();
let showFocus = null; // { frames, until, placed }: the panel's Show again had the keyboard when it was pressed
function showAgain(frames, button) {
  frames = frames.filter((f) => (f.stuck || f.unloaded) && !showing.has(f)); // a screen not loaded is shown again the same way (§1)
  if (!frames.length) return;
  if (button && document.activeElement === button && $("right")?.contains(button)) showFocus = { frames, until: Date.now() + 12000, placed: null };
  const all = [...document.querySelectorAll("button.held-take")].filter((b) => b.showsAgain?.some((f) => frames.includes(f)));
  for (const f of frames) showing.add(f);
  return whileBusy(busyTogether(all), () => Promise.all(frames.map((f) => renderFrame(f)))).finally(() => { for (const f of frames) showing.delete(f); });
}
/** A Show again button for these frames: name, its screen-reader name; title, its tooltip. */
function againButton(frames, name, title = null) {
  return Object.assign(h("button", { type: "button", class: "held-take", title, "aria-label": name, onclick: (e) => showAgain(frames, e.currentTarget) }, STUCK_BUTTON), { showsAgain: frames });
}
/** After the panel is drawn: the keyboard that pressed its Show again is put on the panel's tab while the screen shows (not lost
 *  to the page), and back on the button when the card returns; given up once it is elsewhere, or after 12 s. */
function followShowFocus() {
  const f = showFocus, right = $("right");
  if (!f || !right) return;
  if (Date.now() > f.until) return void (showFocus = null);
  const now = document.activeElement, lost = !now || now === document.body;
  if (!lost && now !== f.placed && !now.showsAgain?.some((x) => f.frames.includes(x))) return void (showFocus = null); // the keyboard went on
  const again = [...right.querySelectorAll("button.held-take")].find((b) => b.showsAgain?.some((x) => f.frames.includes(x)));
  if (again) { if (now !== again && (lost || now === f.placed)) { again.focus({ preventScroll: true }); showFocus = null; } return; }
  if (lost) { f.placed = right.querySelector('[role="tab"][aria-selected="true"]'); f.placed?.focus({ preventScroll: true }); }
}
function stuckCard(frame, where, item = null) {
  const file = frame.screen.file;
  const again = reloading(frame);
  return stillCard(where, item, { title: again ? RELOAD_TITLE : STUCK_TITLE, mark: { "data-stuck": file }, lines: [again ? RELOAD_LEAD : STUCK_LEAD, STUCK_SAFE], button: againButton([frame], `Show “${nameOf(file).label}” again`, again ? RELOAD_TIP : STUCK_TIP) });
}
/** The cards over the stage, one per held place and one per stuck place (frame-block A6), in screen space (not scaled with zoom),
 *  centred on the place's box and shown only while it fits with 8 px to spare (canvas.heldCardFits); otherwise the canvas draws
 *  "Holds code" or "Keeps leaving". Placed on every view change, and when a frame is stuck or shown again. */
function placeHeldCards() {
  const layer = $("held-cards") || $("stage").appendChild(h("div", { id: "held-cards" }));
  for (const it of canvas.items) it.el?.classList.toggle("stuck", !!it.frame.stuck); // its frame hidden, not removed: put back, it would run again
  const want = state.view === "editor" ? canvas.items.filter((it) => it.held || it.frame.stuck) : [], left = new Map([...layer.children].map((c) => [c.dataset.key, c]));
  let redraw = false;
  for (const it of want) {
    const file = it.frame.screen.file, stuck = !it.held, key = `${stuck ? "stuck|" : ""}${file}|${it.frame.theme}`;
    const sig = JSON.stringify(stuck ? [looking(), it.name, "stuck", it.frame.stuck] : [looking(), it.name, heldOf(file)?.why, heldOf(file)?.out?.html === null]); // drawn again when what it says changes
    let card = left.get(key);
    left.delete(key);
    if (!card || card.dataset.sig !== sig) {
      const next = Object.assign(stuck ? stuckCard(it.frame, looking() ? "shared" : "canvas", it) : heldCard(file, looking() ? "shared" : "canvas", it), { tabIndex: -1 });
      Object.assign(next.dataset, { key, sig });
      if (card) card.replaceWith(next); else layer.append(next);
      card = next;
    }
    const size = [card.offsetWidth, card.offsetHeight], was = it.cardSize && canvas.heldCardFits(it);
    it.cardSize = size;
    const fits = canvas.heldCardFits(it), z = canvas.view.z;
    if (fits !== was) redraw = true;
    card.hidden = !fits; // hidden, it is still measured: [hidden] here is visibility, not display (styles.css)
    card.style.left = `${Math.round(canvas.view.x + (it.x + it.w / 2) * z - size[0] / 2)}px`;
    card.style.top = `${Math.round(canvas.view.y + (it.y + it.h / 2) * z - size[1] / 2)}px`;
  }
  for (const c of left.values()) c.remove();
  if (redraw) canvas.draw();
}
/** "Take the code out" (§5): the held place becomes a normal screen, unsaved, as one page step that writes on its undo
 *  (heldSet). takeCodeOut's markup is a fixed point of the round check, so its save passes the gate. A press while it is
 *  disabled does nothing (its tooltip says why, F7); a second press meanwhile is busy.js's. */
function takeOut(file, button) {
  const x = heldOf(file), out = x && (x.out ??= takeCodeOut(x.text));
  if (!x || looking() || pageBusy || out.html === null) return;
  return whileBusy(button, async () => {
    const name = nameOf(file).label, screen = parseScreen(file, out.html);
    screen.layers = null; stampLayers(screen); screen.layers = null;
    Object.assign(screen, { stamped: true, loadedFrom: x.text, source: "baker", bitmaps: {}, edited: true });
    const step = { pageStep: true, heldStep: true, file, held: x, screen, label: `Take the code out of “${name}”` };
    pageBusy = true;
    try {
      if (!(await heldSet(step, true))) return;
      state.history.length = state.done; state.history.push(step); state.done++;
    } finally { pageBusy = false; }
    renderEdits(); notify(tookOut(name, out));
  });
}
/** The take-out's step, done (forward: taken out, unsaved; the disk holds the held text until the next save writes the clean
 *  one) or undone: the held text is written back, byte for byte, by its own write and not the gate (V12's exception), unless
 *  nothing was written since (then the disk already holds it); the card comes back and nothing is unsaved. If the write
 *  fails, nothing changes in the page either, and the toast says why. The selection stays on the place or its frame (C7). */
async function heldSet(step, forward) {
  const { file, held: x, screen } = step;
  if (forward) {
    state.held.delete(file);
    Object.assign(screen, { saved: x.text, touched: true });
    if (!state.screens.includes(screen)) state.screens.push(screen);
  } else {
    clearTimeout(saveTimer);
    while (saving) await saving.catch(() => {}); // an autosave of the clean text in flight lands first, then is undone
    if (screen.saved !== x.text) {
      const why = await putHeldBack(file, x.text);
      if (why) { notify(notPutBack(nameOf(file).label, why)); queueSave(); return false; }
    }
    state.screens = state.screens.filter((s) => s !== screen);
    delete screen.refused;
    state.held.set(file, x);
  }
  build({ still: true }); renderLeft(); queueSave();
  return true;
}
/** The file's own bytes from the open, written back by the undo of a take-out ("Undoing ‘Take the code out’ puts the file back
 *  exactly as it was opened", V12). POST /api/screen/put-back {flow, file, html} (Model, 60b1d67): written only when the bytes
 *  are the disk's now or one of the screen's kept versions, exactly; else 409 not-kept, its reason in the body (read, never
 *  written here: its words are under ux review). Held bytes never go through /api/save, even for a while (D11; coordinator,
 *  2026-12-15): until that route reaches canvas the server answers 404 or 405 for it, and that is a refused put-back, with
 *  its own reason. "" when written, else why (F6). putHeldBack: putBack is the undo of an element's. */
/** Why a put-back is refused where the route is not on the server yet. */
const NOT_YET = "It can’t be written back yet.";
async function putHeldBack(file, text) {
  try {
    session ||= (await getJson("/api/session")).token;
    const res = await fetch("/api/screen/put-back", { method: "POST", headers: { "content-type": "application/json", "x-baker-token": session }, body: JSON.stringify({ flow: state.flow, file, html: text }) });
    if (res.status === 404 || res.status === 405) return NOT_YET;
    return res.ok ? "" : await refusal(res);
  } catch { return NO_ANSWER; }
}
/** A screen a model is never given (D12, #39): Shell's held screen, or one whose markup holds code now (refused at a save, or
 *  about to be). Read by the round check, memoized by text; `words` alone is not code. */
const modelKept = (screen) => !!screen && (!!heldOf(screen.file) || (!!screen.doc && !!holdsCode(serialize(screen))));
/** Where a screen is left out of a request, after "not changed: " (F6). */
const MODEL_KEPT = "it holds code that could run when it’s opened again";
/** The reason Review, Fix and Send give for such a screen (F7): the gate's why and its way out (§1). */
const modelKeptWhy = (screen) => (heldOf(screen?.file) ? "Take the code out first." : `${WHY_ONE} ${WAY_OUT}`);
const stillUnsaved = (s) => !!s?.doc && s.touched && serialize(s) !== s.saved;
/** The screens of a list refused at their last save and still unsaved; a refusal that has ended is dropped on the way. */
function refusedIn(screens) {
  const out = [];
  for (const s of screens || []) if (s.refused) { if (stillUnsaved(s)) out.push(s); else delete s.refused; }
  return out;
}
const screenLabel = (s) => nameOf(s.file).label;
/** The short form, for a caller that writes its own lead (saveOpenFiles, saveBeforeGone, a page change, an export: §1). */
const refusedShort = (s) => `“${screenLabel(s)}” can’t be saved: it holds code that could run when it’s opened again.`;
/** The latest model answer in the chat that is about a screen: its step, a Fix all's screen, or a build's. */
function answerAbout(screen) {
  if (!screen || !state.flow) return null;
  for (const m of [...chat()].reverse()) {
    if (m.role !== "model" || m.pending) continue;
    if (m.step?.screen === screen || (isRepair(m) && m.repair.screens.some((x) => x.screen === screen)) || (isBuild(m) && m.built.includes(screen.file))) return m;
  }
  return null;
}
/** Whether the latest answer of all shows this screen's refusal: the designer is looking at the chat, so autosave says nothing (§4). */
const shownInChat = (screen) => { const last = state.flow ? [...chat()].reverse().find((m) => m.role === "model" && !m.pending && m.kind !== "research") : null; /* a web search answers no screen */ return !!last && answerAbout(screen) === last; };
/** The line an answer's row (or a prompt answer with no rows) shows while its screen is refused (§4), or "". */
const refusedRow = (screen) => (screen?.refused && stillUnsaved(screen) ? ["Not saved: it holds code that could run when it’s opened again.", reasonLine(screen.refused.why), KEEP_ONE].filter(Boolean).join(" ") : "");
/** Say a refusal (§1, §2): ⌘S every time; autosave once per screen per refusal, and not for a screen the latest answer shows. */
function tellRefused(refused, auto) {
  if (auto && !refused.some(({ screen }) => !screen.refused?.told && !shownInChat(screen))) return;
  for (const { screen } of refused) if (screen.refused) screen.refused.told = true;
  const n = refused.length, first = screenLabel(refused[0].screen);
  notify(n === 1 ? `“${first}” ${auto ? "isn’t" : "wasn’t"} saved. ${WHY_ONE} ${KEEP_ONE}` : `“${first}” and ${n - 1} other ${n - 1 === 1 ? "screen" : "screens"} aren’t saved. ${WHY_MANY} ${KEEP_MANY}`, ["⌘Z", "Undo"]);
}
addEventListener("visibilitychange", () => { if (document.hidden && autosaving() && state.view === "editor" && unsaved().length) save({ auto: true }); });

// Save writes each changed screen to the file's folder.
let session = null;
let saving = null; // the save in flight: one at a time, so a slow one is never overtaken by an older copy
async function save({ auto = false } = {}) {
  if (!auto) commitEdit(); // saved by hand (⌘S): what is being typed is saved too; along the way, the editing goes on
  clearTimeout(saveTimer);
  // A free drag's preview is never saved: the save waits for its release or Esc (CF1-c, D3).
  await moveSettled();
  if (saving) { await saving; if (!unsaved().length) return; }
  writeOutComponents(); // a component saved now reaches its instances in the same save
  // What is saved is fixed now, before anything is waited for: the file and the screens as they are at this moment,
  // even if another tab is in front by the time the server answers.
  const flow = state.flow, work = unsaved().map((screen) => ({ screen, html: serialize(screen) }));
  if (!flow || !work.length) return;
  saving = (async () => {
    try {
      const refused = await writeScreens(flow, work, auto);
      saveFailed = false; // a refusal is not a failure: no back-off, no "trying again" (#39 §2)
      if (refused.length) tellRefused(refused, auto);
      renderEdits("Saved", false); savedInPlace(); // never the panels: a field being typed in is left as it is (2026-12-13). A refused screen holds the line instead of "Saved"
    } catch (e) {
      // A save made by hand says at once that it failed. One made along the way says so once and tries again. The file is
      // named, then the server's reason as its own sentence (C1b, 2026-12-12); with no answer at all, that Baker isn't answering.
      if (!auto || !saveFailed) {
        const title = flowTitle(flow), why = e.res ? await refusal(e.res) : NO_ANSWER;
        notify(`${!title ? "Your changes weren’t saved." : auto ? `“${title}” isn’t saved yet.` : `“${title}” wasn’t saved.`} ${why}`);
      }
      saveFailed = auto && e.res?.headers.get("x-baker-reason") !== "held"; // the server held it (422): the same markup would be held again, so no "trying again" (#39 §2)
      renderEdits("", false);
    }
  })();
  try { await saving; } finally { saving = null; }
  // Written meanwhile and kept off while edits were unsaved (staleIfAway): read now, the view and the selection kept (C6).
  if (staleOnDisk.has(flow) && inEditorOf(flow) && !unsaved().length) await openFlow(flow, true, true);
}
/** Write a file's changed screens, one request each: the same for the file in front and for one in a tab behind it.
 *  Each passes the save gate first (#39): a screen whose markup would hold code after a save and an open gets no request, keeps
 *  the disk's last good file and is `refused` (V12); the others are still written, screen by screen (owner, 2026-12-15). Words
 *  the gate alone calls code are joined in the live document and written (never while that screen's text is edited: then the
 *  next save does it). Resolves the refused, [{ screen, why }]. Throws at the first the server does not write; that refusal
 *  carries the server's answer (res), and the screens refused before it (refused). */
async function writeScreens(flow, work, auto) {
  session ||= (await getJson("/api/session")).token;
  const refused = [];
  try {
    for (const { screen, html: was } of work) {
      if (heldOf(screen.file) || !screen.doc) continue; // a held screen is never written (shell-39-spec.md §5)
      const gate = gateScreen(screen.doc, was, () => serialize(screen), { join: typing?.screen !== screen });
      if (gate.later) continue;
      if (gate.why) { screen.refused = { why: gate.why, html: was, told: !!screen.refused?.told }; refused.push({ screen, why: gate.why }); continue; }
      const html = gate.html;
      const res = await fetch("/api/save", { method: "POST", headers: { "content-type": "application/json", "x-baker-token": session }, body: JSON.stringify({ flow, file: screen.file, html, auto }) });
      if (!res.ok) throw Object.assign(new Error(`${screen.file}: ${res.status}`), { res });
      screen.saved = html; screen.source = "baker"; delete screen.refused;
      screen.revisions = null; // there is a new one: list them again when asked
      diskNewer.get(flow)?.delete(screen.file); // the designer's version is on disk now: nothing more is said (C7, “A”)
    }
  } catch (e) { throw Object.assign(e, { refused }); }
  if (chatHeld.delete(flow)) queueChatSave(flow, 0); // the chat that waited for these screens (held again while one is refused: answerUnsaved)
  return refused;
}
/** The words for screens kept as the designer had them when a model rewrote them on disk (C7, “A”; ux ruling of 2026-12-16,
 *  canvas-keep-mine-ux.md §4 and §5). One place, so a rewording drops in. */
const KEPT_MINE = {
  one: (name) => `“${name}” was rebuilt while you had unsaved changes. Saving keeps your version; the build is in Inspect › History.`,
  many: (n) => `${n} screens were rebuilt while you had unsaved changes. Saving keeps your versions; each build is in its screen’s Inspect › History.`,
  pulled: (names) => (names.length === 1 && names[0] ? `“${names[0]}” kept your unsaved changes. Saving keeps your version; the canvas’s version is in its history.`
    : `${names.length} screens kept your unsaved changes. Saving keeps your versions; the canvas’s versions are in their history.`),
  brought: (n) => `${n} ${n === 1 ? "screen was" : "screens were"} brought back from the canvas. Claudesign’s earlier versions are in each screen’s history.`,
  row: "edited on the canvas · it has unsaved changes here: saving keeps yours, and the canvas’s version goes to its history",
  building: (name) => `${name ? `“${name}”` : "This screen"} is still being built. Open Inspect › History once the build is done.`,
  gone: (name) => `${name ? `“${name}”` : "This screen"} is no longer in this file, so its history can’t be shown.`,
};
/** What a save says when the server never answered (the fetch was rejected: Baker stopped or is restarting). */
const NO_ANSWER = "Claudesign isn’t answering. Wait a moment, then try again.";
/** A model is at work on this open file: a request, a build or a fix that may still change its screens. */
const modelAt = (ref) => (chats.get(ref) || []).some((m) => m.pending) || (fixing && (ref === state.flow ? state.screens : sessions.get(ref)?.screens || []).some((s) => s.fixLog?.some((e) => e.status === "fixing")));
/** Save every open file with unsaved edits, before what needs them on disk (Shell's change of files folder: owner, 2026-12-08,
 *  "Change… saves any unsaved edits first"). The file in front first, then the others in tab order, each as it is now.
 *  Nothing is said here: the caller says why. Resolves null when all are saved, or { title, why } for the first that is not;
 *  the rest are not tried. With a model at work on any of them nothing is saved: half its change would be written (C6). */
export async function saveOpenFiles() {
  const files = tabs.filter((r) => !r.startsWith(DS));
  const working = files.find(modelAt);
  if (working) return { title: flowTitle(working), why: "A model is working on it. Wait or stop it, then try again." };
  await finishEdit(); // a text being edited is written first, with the keys still on their way to it
  while (writing.size) await Promise.allSettled([...writing]); // design.bake writes in flight (written), one started meanwhile too
  clearTimeout(saveTimer);
  while (saving) await saving.catch(() => {}); // one save at a time: one in flight ends first
  for (const ref of [state.flow, ...files.filter((r) => r !== state.flow)]) {
    const front = ref === state.flow, screens = front ? state.screens : sessions.get(ref)?.screens;
    if (!ref || !screens) continue;
    if (front) writeOutComponents(); // as ⌘S does: a component saved now reaches its instances in the same save
    const work = screens.filter((x) => x.touched && serialize(x) !== x.saved).map((screen) => ({ screen, html: serialize(screen) }));
    if (!work.length) continue;
    let why = "";
    saving = writeScreens(ref, work, true).then((refused) => { if (refused.length) why = refusedShort(refused[0].screen); }, async (e) => { why = e.res ? await refusal(e.res) : NO_ANSWER; }); // a refused screen: the short form (#39 §1)
    try { await saving; } finally { saving = null; }
    if (front) { if (!why) saveFailed = false; renderEdits(why ? "" : "Saved", false); savedInPlace(); } else renderTabs();
    if (why) return { title: flowTitle(ref), why }; // the bare reason: Shell's folder row writes the lead
  }
  return null;
}
// Export downloads the flow as it is on disk. Unsaved edits would silently be left out, so it
// asks for a save first rather than exporting something other than what is on the canvas.
// ── Sharing ─────────────────────────────────────────────────────────────────
// A file is shared as a link to it as last saved, where people can leave comments pinned to a
// screen. The comments come back here: as pins on the canvas and as a list in the Share dialog.
// The comments themselves are in the sidebar (Comments) and on the canvas, the same for the designer and for whoever
// has the link: a numbered pin where each was placed, a list beside it, each leading to the other.
const comments = { list: [], lit: null, draft: null, where: new Map() }; // lit: the comment that is open; draft: { file, x, y, layer? } where the next one will go; where: id → where its layer is now
const commentUrl = () => (VIEW ? `/s/${VIEW}/comments` : `/api/share?flow=${encodeURIComponent(state.flow)}`);
// A comment placed on a layer follows that layer: when the layer moves (an edit above it, a prompt that rearranges the
// screen), the pin moves with it. The comment keeps what the layer is (where in the screen, its tag, classes and the
// start of its text) and where on it the pin sits. If the layer is no longer there the pin stays at the point it was
// placed, in grey, and the comment says so. A comment from the Claude canvas has a layer and no point of its own (the
// canvas anchors to an element): its pin is wherever the layer is, and with the layer gone it is listed without one.
const sigOf = (el) => `${(el.getAttribute("class") || "").trim().replace(/\s+/g, " ").slice(0, 60)}|${(el.textContent || "").trim().replace(/\s+/g, " ").slice(0, 40)}`.replace(/[\u0000-\u001f]/g, " ");
function anchorOf(screen, el, name) {
  const path = [];
  for (let n = el; n && n !== screen.doc.body; n = n.parentElement) path.unshift([...n.parentElement.children].indexOf(n));
  const id = el.getAttribute(LAYER);
  return path.length <= 40 && path.every((i) => i >= 0 && i < 2000) ? { ...(id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id) ? { id } : {}), path, tag: el.localName, sig: sigOf(el), name: String(name || "").replace(/[\u0000-\u001f]/g, " ").slice(0, 80) } : null;
}
/** The layer a comment was placed on, in the screen as it is now: where it was, or wherever the same layer went. */
function layerFor(screen, a) {
  // By its own name, if it has one: exact, wherever it went. Otherwise (an older comment, a layer whose name was lost) by where and what it is.
  if (a.id && /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(a.id)) {
    const named = screen.doc.querySelector(`[${LAYER}="${a.id}"]`); if (named) return named;
    // A layer made part of a component's instance (Create component, §3.1): its id is now its key in the instance, if only one has it.
    const keyed = screen.doc.querySelectorAll(`[${OF}="${a.id}"]`); if (keyed.length === 1) return keyed[0];
  }
  let at = screen.doc.body;
  for (const i of a.path) at = at?.children[i];
  if (at?.localName !== a.tag) at = null;
  if (at && sigOf(at) === a.sig) return at;
  // A twin with an id of its own other than the comment's is another layer, never the one the comment was on: that one, moved,
  // would have been found by its id above. So a pin on a part that is gone (dropped by Replace with component…) stays at its
  // point, its layer gone, and never jumps to a same-tag, same-words layer elsewhere (ux ruling 4, 2026-12-18).
  const twins = [...screen.doc.body.getElementsByTagName(a.tag)].filter((el) => sigOf(el) === a.sig && !(a.id && el.hasAttribute(LAYER) && el.getAttribute(LAYER) !== a.id));
  if (twins.length === 1) return twins[0]; // it moved
  // Still in its place but changed: the same classes with other words, or the same words restyled. Anything else there is another layer.
  const [cls, words] = [a.sig.slice(0, a.sig.indexOf("|")), a.sig.slice(a.sig.indexOf("|") + 1)], now = at ? sigOf(at) : "";
  if (at && ((cls && now.slice(0, now.indexOf("|")) === cls) || (words && now.slice(now.indexOf("|") + 1) === words))) return at;
  return twins[0] || null;
}
const spotOf = (c) => { const w = c.layer && comments.where.get(c.id); return w && w.x != null ? w : c; };
// A comment from the Claude canvas that is on no layer Baker can find in its screen (the canvas's anchor is kept raw, with
// why) or on the screen as a whole, and has no point: it has no pin, and says why where it is listed and in its card (C8, ux
// spec 2026-12-15; F6, D4). Known from the comment itself, so the line is there at the first render (L1).
const NO_PIN = { "no-layer": "Left on a layer Claudesign can’t find in this screen, so it has no pin.", unreadable: "Left on a layer Claudesign can’t find in this screen, so it has no pin.", "no-anchor": "Left on the screen as a whole, so it has no pin." };
const noPinWhy = (c) => (!c.layer && c.x == null && Object.hasOwn(NO_PIN, c.claude?.anchor?.why || "") && NO_PIN[c.claude.anchor.why]) || "";
/** A comment known to have no pin now: one with no point, on no layer or on one found gone. One whose layer is not placed yet
 *  (its frame not drawn) is not known: its card waits for its pin, as before. */
const pinless = (c) => spotOf(c).x == null && (!c.layer || !!comments.where.get(c.id)?.gone);
/** The rows' state that changes without a new render: a layer found gone (placePins), the page a comment is on, named in
 *  its row's tooltip while another page is shown (spec, case B), and the open thread's mark, so a row opened keeps its
 *  element and the keyboard on it. */
function markRows() {
  for (const row of $("comment-list").querySelectorAll("[data-comment]")) {
    const c = comments.list.find((x) => x.id === row.dataset.comment), on = row.querySelector(".on");
    row.classList.toggle("lit", row.dataset.comment === comments.lit);
    row.classList.toggle("adrift", !!comments.where.get(row.dataset.comment)?.gone || !!(c && noPinWhy(c)));
    const page = c && state.pages?.length > 1 && state.pages.find((p) => filesOf(p).has(c.screen));
    if (on) on.title = on.textContent + (page && page.id !== state.page && page.name ? ` · ${page.name}` : "");
  }
}
let followSeq = 0, followTimer = 0;
const followLayers = () => { clearTimeout(followTimer); followTimer = setTimeout(placePins, 120); };
async function placePins() {
  const mine = ++followSeq, flow = state.flow, next = new Map(), clamp = (v) => Math.min(1, Math.max(0, v));
  const spotKey = () => { const c = comments.lit && comments.list.find((x) => x.id === comments.lit), p = c && spotOf(c); return p ? `${p.x},${p.y}` : ""; };
  const files = new Map();
  for (const c of comments.list) if (c.layer && !c.resolved) files.set(c.screen, [...(files.get(c.screen) || []), c]);
  for (const [file, list] of files) {
    const items = canvas.items.filter((i) => i.frame.screen.file === file), item = items.find((i) => !i.bitmap) || items[0];
    if (!item || item.held) continue; // a held place has no layers: its comments stay at their stored spot (#39 §6)
    const els = list.map((c) => layerFor(item.frame.screen, c.layer)), drawn = els.filter(Boolean), rects = drawn.length ? await rectsOf(item.frame, drawn) : [];
    if (mine !== followSeq || state.flow !== flow) return;
    list.forEach((c, i) => {
      const r = els[i] && rects[drawn.indexOf(els[i])];
      if (!els[i]) next.set(c.id, { gone: true });
      else if (r && (r.width || r.height)) next.set(c.id, { x: clamp((r.x + c.layer.lx * r.width) / state.device.width), y: clamp((r.y + c.layer.ly * r.height) / state.device.height) });
      else if (comments.where.has(c.id)) next.set(c.id, comments.where.get(c.id)); // its frame is not drawn just now: where it was last seen
    });
  }
  const was = spotKey();
  comments.where = next;
  markRows();
  syncPins(false);
  if (spotKey() !== was) followThread(); // the open thread's pin is known now, or moved
}
// The open thread's card follows its pin once the pin is worked out, which is after the frame is drawn: a comment on a layer
// opened from another page had its card left at the point it was placed, over its own pin, or hidden when it had no point (qa,
// 2026-12-08, item 6). Not while the pointer is on the card or the keyboard in it (L1): then once both have left it.
let threadLate = false;
function followThread() {
  const card = $("pin-thread");
  threadLate = !card.hidden && card.matches(":hover, :focus-within");
  if (!threadLate) placePops();
}
for (const type of ["pointerleave", "focusout"]) $("pin-thread").addEventListener(type, () => { if (threadLate) setTimeout(followThread, 0); });
function syncPins(follow = true) {
  canvas.pins = spotsHidden ? [] : comments.list.map((c, i) => ({ id: c.id, file: c.screen, x: spotOf(c).x, y: spotOf(c).y, n: i + 1, lit: c.id === comments.lit, gone: !!comments.where.get(c.id)?.gone, off: c.resolved || spotOf(c).x == null })).filter((p) => !p.off);
  if (follow) followLayers();
  if (comments.draft) canvas.pins.push({ ...comments.draft, n: "+", lit: true, draft: true });
  canvas.draw();
}
async function loadComments(ref) {
  const share = await getJson(VIEW ? `/s/${VIEW}/comments` : `/api/share?flow=${encodeURIComponent(ref)}`).catch(() => null);
  if (share && state.flow === ref) { comments.list = share.comments; if (!VIEW) state.shareToken = share.token || null; renderComments(); }
  return share;
}
/** The comment whose pin is under a point of a screen, if any. */
function pinAt(item, x, y) {
  const reach = 12 / canvas.view.z;
  return spotsHidden ? null : comments.list.find((c) => !c.resolved && spotOf(c).x != null && c.screen === item.frame.screen.file && Math.hypot(spotOf(c).x * state.device.width - x, spotOf(c).y * state.device.height - y) <= reach) || null;
}
function openComment(c) {
  comments.lit = c.id; comments.draft = null;
  if (state.ui !== "comments") setMode("comments");
  renderComments();
  $("comment-list").querySelector(`[data-comment="${CSS.escape(c.id)}"]`)?.scrollIntoView({ block: "nearest" });
}
function placeDraft(item, x, y) {
  const clamp = (v) => Math.min(1, Math.max(0, v));
  const draft = comments.draft = { file: item.frame.screen.file, x: clamp(x / state.device.width), y: clamp(y / state.device.height) };
  comments.lit = null;
  renderComments();
  // The layer under the spot, so the comment follows it. Found a moment later; a comment posted before that is pinned to the point.
  if (!item.held && !item.frame.stuck) hitTest(item.frame, x, y).then(async (chain) => { // a held place has no layers: the comment is pinned to the point
    const screen = item.frame.screen, layers = layersOf(screen), el = chain.find((e) => e !== screen.doc.body && !isDrawn(e) && findLayer(layers, e)); // on a drawn part: its holder, at the place pressed (C15 §7)
    const r = el && await rectOf(item.frame, el), anchor = r && r.width && r.height && anchorOf(screen, el, findLayer(layers, el).name);
    if (!anchor || comments.draft !== draft) return;
    draft.layer = { ...anchor, lx: clamp((x - r.x) / r.width), ly: clamp((y - r.y) / r.height) };
    $("comment-where").textContent = $("comment-where").title = `On ${nameOf(draft.file).label} · ${anchor.name || "Layer"}: it stays with that layer`;
  }).catch(() => {});
  setTimeout(() => $("comment-text").focus(), 0); // after the click that placed it has finished: a press on the canvas takes the focus first
}
// Comments as Figma has them (owner, 2026-12-03): a comment is written where it goes, in a box next to its pin, and read
// there too, its thread in a card at the pin; the sidebar lists them, each with who said it, when, and how many replied.
const AVATAR = ["#0d99ff", "#f24822", "#14ae5c", "#9747ff", "#ffa629", "#e5484d", "#0fa958", "#7b61ff"];
const avatar = (name) => { const n = String(name || "?"), k = [...n].reduce((a, ch) => (a * 31 + ch.codePointAt(0)) >>> 0, 7); return h("span", { class: "avatar", style: `background:${AVATAR[k % AVATAR.length]}`, "aria-hidden": "true" }, (n.trim()[0] || "?").toUpperCase()); };
const fullTime = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); };
/** "just now", "5 minutes ago", "1 month ago". */
function ago(iso) {
  const t = Date.parse(iso); if (!t) return "";
  const s = (t - Date.now()) / 1000, say = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, n] of [["year", 31536000], ["month", 2592000], ["week", 604800], ["day", 86400], ["hour", 3600], ["minute", 60]]) if (Math.abs(s) >= n) return say.format(Math.round(s / n), unit);
  return "just now";
}
/** Where a comment is: "<Screen> · <State> · <Layer>". The layer's name is read now, from the layer it is on; the name kept
 *  with it only while its screen is not here to read; none once the layer is gone (the comment says so). (Names review, 2026-12-06.) */
function whereSaid(c) {
  const screen = state.screens.find((s) => s.file === c.screen);
  let layer = null;
  if (c.layer && screen) { const el = layerFor(screen, c.layer), at = el && layerEl(screen, el); layer = at ? findLayer(layersOf(screen), at)?.name || null : null; }
  else if (c.layer) layer = c.layer.name || null;
  return [nameOf(c.screen).label, layer].filter(Boolean).join(" · ");
}
async function resolveComment(c) {
  const res = await post("/api/comment/resolve", { flow: state.flow, id: c.id, resolved: !c.resolved });
  if (res.ok) { comments.list = (await res.json()).comments; renderComments(); } else notify(`It could not be done: ${await refusal(res)}`);
}
function openThread(c) {
  const page = state.pages?.find((p) => filesOf(p).has(c.screen));
  if (page && page.id !== state.page) showPage(page.id); // a comment on another page takes you there
  comments.lit = c.id; comments.draft = null; renderComments();
  const item = canvas.items.find((i) => i.frame.screen.file === c.screen);
  if (item) canvas.focus(item);
}
/** What the comment list and the open thread's card show, each as one string, so a read that changes nothing draws nothing.
 *  Every read (the file opening, Comment chosen, the 15 s poll) drew the whole list and the card again, and the designer lost a
 *  press on Resolve or a row, the keyboard, a busy Resolve and the hover (a fault found, 2026-12-16; F7, F6, F2, F5, L1).
 *  rows: one string per comment, in order, from what its row shows; card: the open thread's, or "". The time words ("5 minutes
 *  ago") and the open thread's mark are not in them: they change in place (freshTimes, markRows). What the canvas knows comes
 *  in `seen`: where(c) (whereSaid), pinWhy(c) (noPinWhy), gone(c) (its layer found gone), viewer (looking()). */
function commentSigs(list, lit, seen) {
  const repliesOf = (c) => (Array.isArray(c.replies) ? c.replies : []);
  const rows = list.map((c, i) => JSON.stringify([c.id, i, c.name, !!c.claude, c.at, c.text, !!c.resolved, !!c.layer, c.x == null, seen.pinWhy(c), seen.where(c), repliesOf(c).length, !!seen.viewer]));
  const at = list.findIndex((c) => c.id === lit), c = list[at];
  const card = c ? JSON.stringify([c.id, at, c.name, !!c.claude, c.at, c.text, !!c.resolved, seen.where(c), !!seen.gone(c), seen.pinWhy(c), !!seen.viewer, repliesOf(c).map((r) => [r.name, r.at, r.text])]) : "";
  return { rows, card };
}
// A press held on the list or on the open thread's card (the pointer down, or Space down on a button, until it is let go):
// a row or card swapped before the press ends fires no click, so what changed waits and is drawn once, after the click, when
// the press ends (F7, F6). A press only, as Share's entries since c903dc6: never the pointer resting on it (a hover hold kept
// controls off there: F6, F7). A Resolve that is busy keeps its row, or its card, until its request ends (F5).
let commentsPress = null, commentsLate = false;
const drawnSig = new WeakMap(); // a row or card → the string it was drawn from (commentSigs)
for (const box of [$("comment-list"), $("pin-thread")]) {
  box.addEventListener("pointerdown", (e) => { if (e.button === 0) commentsPress = box; }, true);
  // Space presses a button on its key's release (Enter on its press, and a row opens on Space's press: neither needs a hold).
  box.addEventListener("keydown", (e) => { if (e.key === " " && !e.repeat && e.target.closest?.("button")) commentsPress = box; }, true);
}
const commentsLetUp = () => {
  if (!commentsPress) return;
  commentsPress = null;
  if (commentsLate) requestAnimationFrame(() => { if (commentsLate && !commentsPress) renderComments(); }); // after the press's click
};
for (const type of ["pointerup", "pointercancel"]) addEventListener(type, commentsLetUp, true);
addEventListener("keyup", (e) => { if (e.key === " ") commentsLetUp(); }, true);
addEventListener("blur", (e) => { if (e.target === window) commentsLetUp(); }); // the window left mid-press: no up comes
const busyResolve = (el) => !!el?.querySelector('.resolve[aria-busy="true"]');
/** The time words of what is drawn, said again in place. */
const freshTimes = () => { for (const el of document.querySelectorAll("#comment-list .when[data-at], #pin-thread .when[data-at]")) { const t = ago(el.dataset.at); if (el.textContent !== t) el.textContent = t; } };
/** The control the keyboard is on in a row or the card, to give it back once that is drawn again (F2: keyboard focus only). */
const keyboardIn = (box) => {
  const a = document.activeElement;
  if (!a || !box.contains(a) || !a.matches(":focus-visible")) return null;
  return { row: a.closest("[data-comment]")?.dataset.comment || "", control: a.classList.contains("resolve") ? ".resolve" : a.classList.contains("close") ? ".close" : "" };
};
const giveKeyboardBack = (box, was) => {
  if (!was || (document.activeElement && document.activeElement !== document.body)) return;
  const row = was.row ? box.querySelector(`[data-comment="${CSS.escape(was.row)}"]`) : box;
  const el = row && (was.control ? row.querySelector(was.control) : was.row ? row : null);
  if (el && !el.disabled) el.focus({ preventScroll: true });
};
function renderComments() {
  commentsLate = false;
  const seen = { where: whereSaid, pinWhy: noPinWhy, gone: (c) => comments.where.get(c.id)?.gone, viewer: looking() };
  const sigs = commentSigs(comments.list, comments.lit, seen);
  const say = (name, at, text, claude) => h("div", { class: "t-entry" }, avatar(name), h("div", { class: "t-body" },
    h("div", { class: "where" }, h("b", {}, name), claude && h("span", { class: "from", title: "Said on the file's Claude canvas" }, "Claude"), h("span", { class: "when", title: fullTime(at), "data-at": at }, ago(at))),
    h("p", {}, text)));
  // A row or card kept as it is holds the comment it was drawn with: its controls read the comment as it is now, by its id.
  const now = (id) => comments.list.find((x) => x.id === id);
  const resolveButton = (c) => !looking() && h("button", { type: "button", class: "quiet resolve", "aria-pressed": String(!!c.resolved), title: c.resolved ? "Reopen" : "Resolve", "aria-label": c.resolved ? "Reopen" : "Resolve",
    // An icon: its name while busy (F9).
    onclick: (e) => { e.stopPropagation(); const cur = now(c.id); if (cur) whileBusy(e.currentTarget, () => resolveComment(cur), cur.resolved ? "Reopening…" : "Resolving…").finally(() => renderComments()); } }, icon("check", { size: 14 }));
  const rowOf = (c, i) => {
    const replies = Array.isArray(c.replies) ? c.replies : [];
    const row = h("div", { class: ["comment", c.resolved && "done"].filter(Boolean).join(" "), "data-comment": c.id, tabindex: "0", role: "button", "aria-label": `Comment ${i + 1} by ${c.name}`,
        onclick: () => { const cur = now(c.id); if (cur) openThread(cur); }, onkeydown: (e) => { if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) { e.preventDefault(); const cur = now(c.id); if (cur) openThread(cur); } } },
      h("div", { class: "c-head" }, avatar(c.name), h("span", { class: "spacer" }), resolveButton(c)),
      h("span", { class: "on", title: `#${i + 1} · ${whereSaid(c)}` }, `#${i + 1} · ${whereSaid(c)}`),
      h("div", { class: "where" }, h("b", {}, c.name), c.claude && h("span", { class: "from", title: "Said on the file's Claude canvas" }, "Claude"), h("span", { class: "when", title: fullTime(c.at), "data-at": c.at }, ago(c.at))),
      h("p", {}, c.text),
      c.layer ? h("span", { class: "gone" }, c.x == null ? "The layer it was on is no longer there." : "The layer it was on is no longer there: the pin is where it was placed.") : noPinWhy(c) ? h("span", { class: "gone" }, noPinWhy(c)) : null,
      replies.length > 0 && h("span", { class: "replies" }, `${replies.length} ${replies.length === 1 ? "reply" : "replies"}`));
    drawnSig.set(row, sigs.rows[i]);
    return row;
  };
  // The list, row by row by the comment's id: a row whose string is the same is the same element, never moved unless the
  // order changed, so its press, keyboard, hover and busy state stay, and so does the list's scroll (L5).
  const list = $("comment-list");
  if (!comments.list.length) {
    if (list.querySelector("[data-comment]") || !list.querySelector(".empty")) {
      if (commentsPress === list) commentsLate = true;
      else list.replaceChildren(h("p", { class: "empty" }, "No comments yet."), h("p", { class: "empty" }, "Click a spot on a screen to say something about it. A numbered pin stays there, for you and for everyone who has this file's link."));
    }
  } else {
    const old = new Map([...list.querySelectorAll(":scope > [data-comment]")].map((el) => [el.dataset.comment, el]));
    const keep = comments.list.map((c, i) => {
      const was = old.get(c.id);
      if (was && drawnSig.get(was) === sigs.rows[i]) return was;
      if (was && busyResolve(was)) { commentsLate = true; return was; } // drawn when its request ends (whileBusy, then renderComments)
      return null;
    });
    const same = keep.every(Boolean) && list.children.length === keep.length && keep.every((el, i) => list.children[i] === el);
    if (!same && commentsPress === list) commentsLate = true;
    else if (!same) {
      const kb = keyboardIn(list), rows = keep.map((el, i) => el || rowOf(comments.list[i], i)), stays = new Set(rows);
      for (const el of [...list.children]) if (!stays.has(el)) el.remove();
      let at = list.firstElementChild;
      for (const el of rows) { if (el === at) at = el.nextElementSibling; else list.insertBefore(el, at); }
      giveKeyboardBack(list, kb);
    }
  }
  markRows();
  // The thread of the open comment, in a card at its pin: drawn again only when what it shows changed.
  const at = comments.list.findIndex((c) => c.id === comments.lit), c = comments.list[at];
  const thread = $("pin-thread"), card = thread.firstElementChild;
  const sameThread = !!card && !!c && card.dataset.thread === c.id, changed = (card ? drawnSig.get(card) : "") !== sigs.card;
  if (changed && (commentsPress === thread || (sameThread && busyResolve(card)))) commentsLate = true;
  else if (changed) {
    const kb = sameThread ? keyboardIn(thread) : null;
    const next = c ? h("div", { class: "pin-card", role: "dialog", "aria-label": `Comment ${at + 1}`, "data-thread": c.id },
      h("header", {}, h("span", { class: "t-where", title: `#${at + 1} · ${whereSaid(c)}` }, `#${at + 1} · ${whereSaid(c)}`), h("span", { class: "spacer" }), resolveButton(c),
        h("button", { type: "button", class: "quiet close", title: "Close (Esc)", "aria-label": "Close", onclick: () => { comments.lit = null; renderComments(); } }, icon("close", { size: 14 }))),
      h("div", { class: "t-list" }, say(c.name, c.at, c.text, c.claude), comments.where.get(c.id)?.gone ? h("p", { class: "gone-note" }, "The layer it was on is no longer there.") : noPinWhy(c) ? h("p", { class: "gone-note" }, noPinWhy(c)) : null,
        ...(Array.isArray(c.replies) ? c.replies : []).map((r) => h("div", { class: "reply" }, say(r.name, r.at, r.text, false))))) : null;
    if (next) drawnSig.set(next, sigs.card);
    thread.replaceChildren(...(next ? [next] : []));
    giveKeyboardBack(thread, kb);
  }
  freshTimes();
  const d = comments.draft;
  $("comment-where").textContent = $("comment-where").title = d ? (d.layer ? `On ${nameOf(d.file).label} · ${d.layer.name || "Layer"}: it stays with that layer` : `On ${nameOf(d.file).label}, where the + pin is`) : "";
  $("comment-text").disabled = !d;
  $("comment-post").disabled = !d || !$("comment-text").value.trim();
  syncPins();
  placePops();
}
/** The composer and the open thread, kept next to their pin as the canvas moves; out of the way when the pin is not in view. */
function placePops() {
  const listed = getComputedStyle($("side")).display !== "none" && getComputedStyle($("comments-pane")).display !== "none";
  const st = $("stage").getBoundingClientRect(), v = canvas.visible(), { x: vx, y: vy, z } = canvas.view;
  const pointOf = (file, sx, sy) => { const item = canvas.items.find((i) => i.frame.screen.file === file); return item && sx != null ? { x: st.left + vx + (item.x + sx * item.w) * z, y: st.top + vy + (item.y + sy * item.h) * z } : null; };
  const put = (pop, pt, gap, thread = false) => {
    // In view: on the stage and not under a panel's own box (a pin below the tools keeps its pop); placed in visible().
    const inView = pt && pt.x >= st.left && pt.x <= st.right && pt.y >= st.top && pt.y <= st.bottom && !canvas.covered(pt.x - st.left, pt.y - st.top);
    pop.hidden = !listed || !inView || !pop.firstElementChild;
    if (pop.hidden) return;
    const r = pop.getBoundingClientRect(), from = st.left + v.x + 8, to = st.left + v.x + v.w - 8;
    // Beside the pin, on the side with room; under it when neither side has (a narrow canvas between the chat and the sidebar).
    let left = pt.x + gap, top = pt.y - 20;
    if (left + r.width > to) { if (pt.x - gap - r.width >= from) left = pt.x - gap - r.width; else { left = Math.min(pt.x, to - r.width); top = pt.y + 12; } }
    // A thread's card never lies over its pin (9 px around the point; qa, 2026-12-08): pulled up into the window from under a
    // pin near the foot, its top came 2 px below the pin's centre. With no room under the pin it opens above it, 12 px over
    // the pin's top; with no room there either, beside it, on the side with more room, whatever the canvas's edge.
    if (thread && top === pt.y + 12 && top + r.height > innerHeight - 8) {
      if (pt.y - 9 - 12 - r.height >= st.top + 8) top = pt.y - 9 - 12 - r.height;
      else { left = pt.x - from > to - pt.x ? pt.x - gap - r.width : pt.x + gap; top = pt.y - 20; pop.style.left = left + "px"; pop.style.top = Math.max(st.top + 8, Math.min(top, innerHeight - r.height - 8)) + "px"; return; }
    }
    pop.style.left = Math.max(from, left) + "px";
    pop.style.top = Math.max(st.top + 8, Math.min(top, innerHeight - r.height - 8)) + "px";
  };
  const d = comments.draft, lit = comments.list.find((c) => c.id === comments.lit);
  put($("pin-composer"), d && pointOf(d.file, d.x, d.y), 40);
  // A thread with no pin still opens, so its replies can be read (D4): beside its frame, at the frame's top-right corner, with
  // no pin drawn (C8, ux spec 2026-12-15).
  put($("pin-thread"), !d && lit && !lit.resolved && (pinless(lit) ? pointOf(lit.screen, 1, 0) : pointOf(lit.screen, spotOf(lit).x, spotOf(lit).y)), 18, true);
}
$("comment-post").append(icon("send", { size: 14 }));
// As in Figma, the first Esc on an open card closes only the card: Comment mode and the selection stay, and the next Esc is
// the editor's, which returns on a handled key (owner, 2026-12-15, "now"; C5).
addEventListener("keydown", (e) => { if (e.key === "Escape" && comments.lit && !$("pin-thread").hidden && !e.target.closest?.("input, textarea, select, dialog")) { e.preventDefault(); comments.lit = null; renderComments(); } });
const postComment = () => comments.draft && $("comment-text").value.trim() && whileBusy($("comment-post"), postCommentNow, "Posting…").then(() => { $("comment-post").disabled = !comments.draft || !$("comment-text").value.trim(); }); // busy while it is posted, then as the box says
async function postCommentNow() {
  const d = comments.draft, text = $("comment-text").value.trim(), name = ""; // the server signs it
  if (!d || !text) return;
  const body = { screen: d.file, x: d.x, y: d.y, layer: d.layer || null, text, name };
  let res;
  try { res = VIEW ? await fetch(`/s/${VIEW}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) : await post("/api/comment/add", { flow: state.flow, ...body }); }
  catch { return notify("The comment was not kept: Claudesign did not answer. Check that it is still running."); }
  if (!res.ok) return notify(res.status === 404 && VIEW ? "This link has been stopped: the comment was not kept." : `The comment was not kept: ${await refusal(res)}`);
  comments.list = (await res.json()).comments;
  comments.draft = null; comments.lit = comments.list.at(-1)?.id || null;
  $("comment-text").value = ""; $("comment-text").style.height = "auto";
  renderComments();
  $("comment-list").lastElementChild?.scrollIntoView({ block: "nearest" });
}
$("comment-form").addEventListener("submit", (e) => { e.preventDefault(); postComment(); });
$("comment-text").addEventListener("input", (e) => { e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 160) + "px"; $("comment-post").disabled = !comments.draft || !e.target.value.trim(); });
$("comment-text").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); postComment(); } else if (e.key === "Escape") { comments.draft = null; renderComments(); e.target.blur(); } });
// Someone else may be commenting on the same file: look again now and then while the comments are in view.
setInterval(() => { if (state.view === "editor" && state.flow && !document.hidden && state.ui === "comments" && !comments.draft) loadComments(state.flow); }, 15000);

/** The Share dialog of a file: its link (made, copied, stopped), the file to download, and the comments left on the link. */
/** A design system's view link, as a file's: made, copied and stopped here. Whoever opens it sees the system as saved. */
async function systemShareDialog(id) {
  if (!id || DS_VIEW) return;
  const d = $("manage"), said = h("p", { class: "hint", id: "share-said", role: "status" });
  const name = state.profiles.find((p) => p.id === id)?.name || systemEditors.get(id)?.name() || id;
  const local = location.hostname === "127.0.0.1" || location.hostname === "localhost";
  const ask = () => getJson(`/api/system/share?id=${encodeURIComponent(id)}`).catch(() => null);
  const paint = (share) => {
    if (!share) return d.replaceChildren(h("form", { method: "dialog" }, h("h2", {}, "Share"), h("p", { class: "error" }, "This design system's link could not be read."), h("div", { class: "buttons" }, h("button", { type: "submit", class: "primary" }, "Close"))));
    const link = share.token ? `${location.origin}/d/${share.token}` : "";
    // Busy on the button pressed while the link is made or stopped (busy.js, F5): a second press does nothing; a failure says why on Share's line (F6).
    const set = (on, button) => whileBusy(button, async () => {
      let res;
      try { res = await post("/api/system/share", { id, on }); } catch { res = null; }
      if (!res || !res.ok) { said.textContent = res ? `It could not be done: ${await refusal(res)}` : "It could not be done: Claudesign did not answer. Check that it is still running."; return; }
      paint(await ask()); d.querySelector("#share-said").textContent = on ? "The link is ready." : "The link is stopped. It no longer opens anything.";
    });
    const copy = async () => { d.querySelector("#share-said").textContent = (await copyText(link)) ? "Copied." : "Select the link and copy it (⌘C)."; };
    const dirty = systemEditors.get(id)?.dirty();
    const note = (id, kind, text) => h("p", { class: `share-note ${kind}`, id }, icon("info", { size: 14 }), h("span", {}, text));
    const card = share.builtIn
      ? h("section", { class: "share-card", id: "share-card" }, h("div", { class: "share-row" }, h("span", { class: "share-glyph" }, icon("link", { size: 16 })),
          h("div", { class: "share-copy" }, h("strong", {}, "No link needed"), h("span", { class: "hint" }, "This design system comes with Claudesign: every Claudesign has it, so it needs no link."))))
      : share.token
        ? h("section", { class: "share-card", id: "share-card" },
            h("div", { class: "share-row" }, h("span", { class: "share-glyph on" }, icon("link", { size: 16 })),
              h("div", { class: "share-copy" }, h("strong", {}, "Anyone with the link"), h("span", { class: "hint" }, "can look at it as last saved; nothing can be changed through it, and its chat is not shown.")),
              h("button", { type: "button", id: "share-stop", class: "quiet", onclick: (e) => set(false, e.currentTarget) }, "Stop sharing")),
            h("div", { class: "share-link" }, h("input", { type: "text", id: "share-link", readonly: true, value: link, "aria-label": "Link to this design system", onfocus: (e) => e.target.select() }),
              h("button", { type: "button", id: "share-copy", class: "primary", onclick: copy }, icon("copy", { size: 14 }), "Copy link")))
        : h("section", { class: "share-card", id: "share-card" }, h("div", { class: "share-row" }, h("span", { class: "share-glyph" }, icon("link", { size: 16 })),
            h("div", { class: "share-copy" }, h("strong", {}, "No link yet"), h("span", { class: "hint" }, "Make a link to this design system. Whoever opens it sees it as last saved: its overview, guidelines, assets, colours, type and components.")),
            h("button", { type: "button", id: "share-make", class: "primary", onclick: (e) => set(true, e.currentTarget) }, "Create link")));
    const notes = [!share.builtIn && local && note("share-here", "info", "This Claudesign runs on this computer only, so for now the link opens only here. It works for others once Claudesign runs on a shared server."),
      dirty ? note("share-unsaved", "warn", "It has unsaved changes: the link shows them once you save (⌘S).") : null].filter(Boolean);
    d.replaceChildren(h("form", { method: "dialog", id: "system-share", class: "share-dialog" },
      h("header", { class: "share-head" }, h("div", {}, h("h2", {}, "Share"), h("p", { class: "share-name", title: name }, name)),
        h("button", { type: "submit", class: "dlg-close", "aria-label": "Close", title: "Close (Esc)" }, icon("close", { size: 16 }))),
      card, notes.length ? h("div", { class: "share-notes" }, ...notes) : null, said));
  };
  paint(await ask());
  if (!d.open) d.showModal();
}
/** The name a frame goes by in a link's wording. */
const frameTitle = (file) => nameOf(file).label;
async function shareDialog(ref = state.flow, at = null) {
  if (!ref) return;
  const d = $("manage"), said = h("p", { class: "hint", id: "share-said", role: "status" });
  // Link to the selection (owner, 2026-12-03): the link opens at what is selected (the frame, else the page shown when the
  // file has more than one), or at the place a “Copy link” asked for, which also ticks it. Unticked, it is the whole file.
  const now = ref === state.flow ? whereNow() : {}, sel = at || (now.frame || now.page ? now : null);
  let linkSel = !!at;
  const placeOf = () => (linkSel && sel ? sel : {});
  let shown = null; // what the dialog shows now, to paint again when the destinations or the model state move
  const here = location.hostname === "127.0.0.1" || location.hostname === "localhost";
  const alive = () => d.open && d.querySelector("#share-said") === said; // this Share, still open
  const when = (at) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

  // ── Publish to: the places the server lists (app/destinations/), in its order (owner, 2026-12-06: "Alphabetical") ──
  // This part names no destination: each one's name, words and ways on come from the server, and a sync is a job there
  // that Share follows (PRINCIPLES F5, F6). What only one destination has (the Claude canvas's Pull and Get comments) is
  // that destination's own, in `own` below, by its id.
  let dests = null, destsRead = true; // the list as last read; false when it could not be read
  const busy = new Map(); // id → { what, since }: a button pressed whose answer has not come yet
  const told = new Map(); // id → what its status line says: a result or a reason, kept across repaints
  const typed = new Map(); // id → the version name being typed
  const lines = new Map(); // id → its status line, kept as one element so a screen reader hears each change once
  const watching = new Set(); // ids whose sync was started here: its end is said
  let own = () => ({}); // the destination's own parts, set by paint (they read the file's share record)
  let whyOf = () => null; // a destination's own reason it can't be used now ({ key, line, say, act }), or null; set by paint
  let back = null; // the id of a button to give the focus back to once it is enabled again
  // Whether each one can be used here is asked once Share is open; if Baker does not answer, Sync waits, says why, and Share asks again (F7).
  let unchecked = false;
  const UNCHECKED = "Claudesign did not answer whether this can sync from here", UNCHECKED_SAID = "Claudesign did not answer whether this can sync from here. This updates by itself when it does.";
  const going = (job) => !!job && (job.state === "running" || job.state === "waiting");
  const keyOf = (dest) => dest.words?.key || dest.id;
  const busyOf = (dest) => busy.get(dest.id) || (going(dest.job) ? { what: "sync", since: Date.parse(dest.job.startedAt) || Date.now() } : null);
  const WAIT = { sync: "Wait for the sync to finish", pull: "Wait for the pull to finish", comments: "Wait for the comments to be brought in", connect: "Wait for it to open" };
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  // A button of an entry shows busy through busy.js, as every control of Baker (F5): disabled from the press, its width held,
  // a spinner after 180 ms with its one word, or alone when both do not fit (F11: "Sync" never becomes "Syncing…"). An entry
  // is drawn again while its sync runs (each time the server says something new), so the busy state is held by the button
  // shown now: the one drawn before is let go, and the new one shows the spinner at once when the one before did, or when the
  // press was more than 180 ms ago (a sync already running when Share opened). It ends when the press's work or the sync ends.
  const held = new Map(); // id → { el, done }: the entry's busy button now, and the end of its busy state
  const spun = new Set(); // ids whose spinner has shown in this busy spell
  const hold = (id, el, since) => {
    const was = held.get(id);
    if (was?.el === el || !el.isConnected || !alive()) return;
    if (was) { held.delete(id); was.done(); }
    const t = busyTogether([el]), x = { el, done: () => {} };
    let on = false;
    const show = () => { if (!on) { on = true; spun.add(id); t.show(); } };
    held.set(id, x);
    whileBusy({ busy: t.busy, start: () => { t.start(); if (spun.has(id) || Date.now() - since >= SHOW_AFTER) show(); }, show, end: t.end }, () => new Promise((r) => { x.done = r; }));
  };
  /** After a paint: a busy button no longer shown is let go; an entry no longer busy starts its next busy spell afresh. */
  const letGo = () => {
    for (const [id, x] of held) if (!x.el.isConnected || !alive()) { held.delete(id); x.done(); }
    for (const id of spun) { const dest = dests?.find((y) => y.id === id); if (!dest || !busyOf(dest)) spun.delete(id); }
  };
  d.addEventListener("close", () => { for (const x of held.values()) x.done(); held.clear(); }, { once: true });
  /** A button of an entry that can be busy: the one pressed is held busy (above), never disabled, so it keeps the focus (F2;
   *  busy.js); the entry's others are disabled meanwhile, with why (F7). */
  const busyButton = (dest, what, props, text) => {
    const b = busyOf(dest), on = b?.what === what;
    const el = h("button", { ...props, type: "button", disabled: !!props.disabled || (!!b && !on), title: b && !on ? WAIT[b.what] : props.title }, text);
    if (on) queueMicrotask(() => hold(dest.id, el, b.since)); // once it is in the dialog, where its width can be read
    return el;
  };
  const press = (dest, what) => {
    busy.set(dest.id, { what, since: Date.now() }); back = `${keyOf(dest)}-${what}`;
    repaintEntry(dest.id);
  };
  // `act`: an inline button after the words (a reason's way on, C3 §3); kept as it is while its action is the same, so its
  // focus and busy state stay. A line that has said a reason is held at one line of 18 px until Share closes, with a reason and
  // empty alike, so nothing under it moves (L1; ux review of C3): its words in their own span, cut with "…", the whole in its
  // title (`full`, else the words) (V2), the button never cut.
  const lineOf = (dest, text, since, act = null, full = null) => {
    let el = lines.get(dest.id);
    if (!el) lines.set(dest.id, (el = h("p", { class: "hint share-dest-said", id: `${keyOf(dest)}-said`, role: "status" })));
    if (act) el.classList.add("held");
    const held = el.classList.contains("held"), first = el.firstChild;
    const now = first?.nodeType === 3 ? first.nodeValue : first?.classList?.contains("share-words") ? first.textContent : "";
    const shows = el.querySelector(".share-since"), had = el.querySelector(".share-act");
    if (now !== text || (!!text && held !== (first?.nodeType !== 3)) || !!shows !== (since != null) || (had?.dataset.action || "") !== (act?.dataset.action || ""))
      el.replaceChildren(...(text ? [held ? h("span", { class: "share-words" }, text) : text] : []), ...(act ? [act] : []), ...(since != null ? [h("span", { class: "share-since", "aria-hidden": "true", "data-from": String(since) }, ` · ${clock(Date.now() - since)}`)] : []));
    else if (shows) shows.dataset.from = String(since);
    if (held && text) el.title = full || text; else el.removeAttribute("title");
    return el;
  };
  // An entry's own status line: the progress while a sync runs, with the time since the press, then the result or the reason.
  // [text, since, act, full], as lineOf takes them; why: the destination's own reason (whyOf).
  const lineArgs = (dest, why) => {
    const w = dest.words || {}, id = dest.id, synced = !!dest.status?.synced, b = busyOf(dest), job = dest.job;
    const since = going(job) || b?.what === "sync" ? busyOf(dest).since : null;
    const text = job?.state === "waiting" ? (job.firstTime ? w.waitingFirst : w.waiting) || "Waiting for you to finish it in the window that opened."
      : job?.state === "running" ? (job.first ? w.first : w.syncing) || "Syncing…"
      : b?.what === "sync" ? (synced ? w.syncing : w.first) || "Syncing…" : why && dest.available !== false ? why.line : told.get(id) || (unchecked && dest.available === null ? UNCHECKED_SAID : "");
    // Model's line, one line; the whole in its title
    const reason = why && dest.available !== false && !job && !b && text === why.line;
    return [text, since, reason ? why.act : null, reason ? why.say : null]; // act: the reason's way on, after its words
  };
  const reasons = new Map(); // id → the reason its entry was last drawn with (reasonSig): a model-state change repaints only an entry whose reason moved
  const reasonSig = (why) => (why ? JSON.stringify([why.key, why.line, why.say, why.act?.dataset.action || "", why.act?.textContent || "", why.act?.title || ""]) : "");
  const destEntry = (dest) => {
    const w = dest.words || {}, key = keyOf(dest), id = dest.id, mine = own(dest), st = dest.status || {}, synced = !!st.synced, b = busyOf(dest), job = dest.job;
    const head = h("div", { class: "share-row" }, h("span", { class: "share-glyph", "aria-hidden": "true" }, icon(w.icon || "link", { size: 16 })),
      h("div", { class: "share-copy" }, h("h3", { id: `${key}-name` }, dest.label, h("span", { class: "share-badge" }, dest.way === "two" ? "Two ways" : "One way")),
        h("span", { class: "hint" }, synced ? (st.syncedAt ? `Last synced ${when(st.syncedAt)}${st.label ? " · " + st.label : ""}` : "Synced") : "Not synced yet")),
      synced && dest.offers?.open && st.url ? h("a", { href: st.url, target: "_blank", rel: "noopener noreferrer", id: `${key}-link`, class: "share-open", title: w.openTitle }, w.open || "Open", icon("open", { size: 12 })) : null);
    const about = synced ? (w.way ? h("p", { class: "hint", id: `${key}-way` }, w.way) : null) : w.about ? h("p", { class: "hint" }, w.about) : null;
    let row;
    if (dest.available === false) {
      // It cannot be used here: why, and the way on when there is one. While a way on shows, Share asks again (watch).
      const way = w.setup?.[dest.reason], why = w.unavailable?.[dest.reason] || dest.message || "It cannot be synced from here.";
      row = way ? h("div", { class: "share-link", id: `${key}-row` }, h("p", { class: "hint" }, why),
        way.label ? busyButton(dest, "connect", { id: `${key}-connect`, class: "primary", onclick: () => (way.href ? window.open(way.href, "_blank", "noopener") : connectTo(dest)) }, way.label) : null)
        : h("p", { class: "hint", id: `${key}-how` }, why);
    } else row = mine.row || mine.setup || h("div", { class: "share-link", id: `${key}-row` },
      dest.offers?.label ? h("input", { type: "text", id: `${key}-label`, maxlength: "60", "aria-label": "A name for this version", placeholder: "A name for this version (optional)", value: typed.get(id) || "", disabled: !!b, title: b ? WAIT[b.what] : null,
        oninput: (e) => typed.set(id, e.target.value), onkeydown: (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); syncTo(id); } } }) : null,
      // One word in every state and entry, so the button never changes width (owner, 2026-12-06: "\"Sync\" in both"); its
      // full name, for screen readers, is the destination's own.
      // Off for a reason the model state gives (mine.why, C3 §3): shown, aria-disabled, the reason in its tooltip; a press does nothing.
      dest.offers?.sync ? busyButton(dest, "sync", { id: `${key}-sync`, class: "primary", title: mine.why ? mine.why.say : unchecked && dest.available === null ? UNCHECKED : w.syncTitle, disabled: unchecked && dest.available === null, "aria-disabled": mine.why ? "true" : null, "aria-label": w.sync || `Sync to ${dest.label}`, onclick: () => syncTo(id) }, "Sync") : null,
      ...(mine.actions || []));
    reasons.set(id, reasonSig(mine.why));
    return h("div", { class: "share-dest", id: `share-${key}`, role: "listitem", "aria-labelledby": `${key}-name` }, head, about, ...(mine.notes || []), row, lineOf(dest, ...lineArgs(dest, mine.why)),
      dest.offers?.forget && synced ? h("button", { type: "button", class: "quiet share-forget", id: `${key}-forget`, disabled: !!b, title: b ? WAIT[b.what] : w.forgetTitle, onclick: () => forgetAt(dest) }, w.forget || "Forget") : null);
  };
  const refocus = (id) => { const el = id && d.querySelector(`#${CSS.escape(id)}`); if (el && !el.disabled && el !== document.activeElement) el.focus({ preventScroll: true }); };
  // The focus goes back to the button pressed once it is enabled again, unless it was put somewhere else meanwhile.
  const giveBack = () => {
    if (!back || busy.size) return;
    const a = document.activeElement;
    if (a && a !== document.body && a !== d) { back = null; return; }
    const el = d.querySelector(`#${CSS.escape(back)}`);
    if (el && !el.disabled) { back = null; el.focus({ preventScroll: true }); }
  };
  // An entry is never replaced under a press (the pointer down, or Space down on one of its buttons, until it is let go):
  // a press whose button is swapped before it ends fires no click, sends nothing and says nothing (F7, F6). Meanwhile its
  // status line is said in place (F5, F6), and the entry is drawn once, with the state as it is then, when the press ends.
  // Nothing else holds a repaint: not the pointer resting on the entry (a hold there kept Sync and Get comments off after Claude
  // Code turned ready, and the Site's Sync from showing after Sign in: F6, F7), nor the keyboard focus, kept by id across a
  // repaint. (The coordinating session, 2026-12-16, from QA's trace on 02cf205: 7 of 18 presses on Pull and Get comments lost;
  // the hover hold of e66404d taken back the same day, on QA's full run.)
  let pressing = null; // the entry a press is held down in
  const waiting = new Set(); // ids whose repaint waits for the press to end
  const entryOf = (dest) => dest && d.querySelector(`#share-${CSS.escape(keyOf(dest))}`);
  function repaintEntry(id) {
    const dest = dests?.find((x) => x.id === id), old = entryOf(dest);
    if (!old) return;
    if (old === pressing) {
      waiting.add(id);
      lineOf(dest, ...lineArgs(dest, whyOf(dest))); // said in place (the same element: lines)
      return;
    }
    waiting.delete(id);
    const a = document.activeElement, f = old.contains(a) ? a.id : "", onAct = f && a.classList.contains("share-act");
    old.replaceWith(destEntry(dest));
    letGo(); refocus(f); giveBack();
    // The reason's button gone with the keyboard on it: the keyboard goes to the entry's Sync (C3 §5).
    const now = entryOf(dest);
    if (onAct && now && !now.querySelector(".share-act")) now.querySelector('button[id$="-sync"]')?.focus({ preventScroll: true });
  }
  const flush = () => requestAnimationFrame(() => {
    if (!alive()) return;
    for (const id of [...waiting]) { const el = entryOf(dests?.find((x) => x.id === id)); if (!el) waiting.delete(id); else if (el !== pressing) repaintEntry(id); }
  });
  const pressEnds = new AbortController();
  d.addEventListener("close", () => pressEnds.abort(), { once: true });
  const on = { signal: pressEnds.signal, capture: true };
  d.addEventListener("pointerdown", (e) => { if (e.button === 0 && alive()) pressing = e.target.closest?.(".share-dest") || null; }, on);
  // Space presses a button on its key's release (Enter on the key's press, so it needs no hold).
  d.addEventListener("keydown", (e) => { if (e.key === " " && alive() && e.target.closest?.("button") && !e.repeat) pressing = e.target.closest(".share-dest") || null; }, on);
  const letUp = () => { if (!pressing) return; pressing = null; flush(); };
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, letUp, on);
  window.addEventListener("keyup", (e) => { if (e.key === " ") letUp(); }, on);
  window.addEventListener("blur", (e) => { if (e.target === window) letUp(); }, on); // the window left mid-press: no up comes
  /** Takes in the list as the server now has it: a sync that ended since says how (its result or reason). True when one ended. */
  const take = (list) => {
    let ended = false;
    for (const x of list) {
      const was = dests?.find((y) => y.id === x.id);
      if (was && was.available === false && (x.available !== false || x.reason !== was.reason) && !going(x.job)) told.delete(x.id); // a way on was taken: what it said is done
      if (!x.job || going(x.job)) continue;
      // The server reports an end once, in the first reply that sees it (one that ended while Share was closed included),
      // and never a "done" beside an entry that holds nothing: what it says stays on the status line until something replaces it.
      told.set(x.id, x.job.message || (x.job.state === "done" ? "Synced." : "It was not published."));
      if (x.job.state === "done") typed.delete(x.id);
      if (going(was?.job) || watching.has(x.id)) { watching.delete(x.id); ended = true; }
    }
    return ended;
  };
  /** Paints what changed: the whole dialog when a sync ended (the file's records changed with it), else the entries that changed. */
  const apply = async (list) => {
    if (!list || !alive()) return;
    const plain = (x) => JSON.stringify({ ...x, job: x.job && { ...x.job, elapsedMs: 0 } });
    const before = dests, ended = take(list);
    if (unchecked && list.every((x) => x.available !== null)) unchecked = false; // asked again, answered: the entries change below
    dests = list; destsRead = true;
    if (ended) { const share = await loadComments(ref); if (alive()) paint(share || shown); }
    else if (!before || before.length !== list.length) paint(shown);
    else list.forEach((x, i) => { if (plain(x) !== plain(before[i])) repaintEntry(x.id); });
    watch();
  };
  const read = (fresh) => getJson(`/api/destinations?flow=${encodeURIComponent(ref)}${fresh ? "&fresh=1" : ""}`).then((o) => o.destinations, () => null);
  // While a sync runs, ask every 2 s; while a way on is shown (a sign-in in Terminal or the browser), every 3 s. Stops when Share closes.
  let watched = false;
  function watch() {
    if (watched) return;
    watched = true;
    (async () => {
      while (alive()) {
        const running = dests?.some((x) => going(x.job)), setup = unchecked || dests?.some((x) => x.available === false && x.words?.setup?.[x.reason]);
        if (!running && !setup) break;
        await new Promise((r) => setTimeout(r, running ? 2000 : 3000));
        if (!alive()) break;
        await apply(await read(!running));
      }
      watched = false;
    })();
  }
  // A destination route refuses in JSON with its reason and one whole sentence in `message` (dev-server.mjs, refused(); the
  // ChatGPT Site's 503 offline as well as the 409s): that sentence as it is, never the body (W1), and with no "It was not
  // published:" before it, as the 409s always read. refusal() is asked on every refusal, so the page log keeps its "refused"
  // entry; the copy is read before it takes the body (Settings' call() does the same, check-s4-call-message.mjs). JSON with no
  // sentence of its own (no route sends one today) is never shown either (W1, W3): the route's own sentence for a refusal with
  // none, alone, as the server says it (`said`: sync, forget or connect; REFUSED_SAID, model-words.mjs).
  const replyOf = async (res, fail, said) => {
    if (!res) return `${fail}: Claudesign did not answer. Check that it is still running.`;
    const copy = /json/.test(res.headers.get("content-type") || "") ? res.clone() : null;
    let parsed = false;
    const why = await refusal(res), o = copy ? await copy.json().then((v) => ((parsed = true), v), () => null) : null;
    if (typeof o?.message === "string" && o.message.trim()) return o.message;
    return parsed ? REFUSED_SAID[said] : `${fail}: ${stopped(why)}`;
  };
  async function syncTo(id) {
    const dest = dests?.find((x) => x.id === id);
    if (!dest || busyOf(dest) || own(dest).why) return; // off for a reason: its line and tooltip say why (C3 §3)
    told.delete(id); press(dest, "sync");
    if (state.flow === ref && autosaving() && unsaved().length) await save({ auto: true }); // what is published is the file as saved
    let res;
    try { res = await post("/api/destination/sync", { destination: id, flow: ref, label: (typed.get(id) || "").trim().slice(0, 60) }); } catch { res = null; }
    busy.delete(id);
    if (!alive()) return;
    if (!res || !res.ok) {
      told.set(id, await replyOf(res, "It was not published", "sync"));
      await apply(await read(true));
      if (dests?.find((x) => x.id === id)?.available === false) told.delete(id); // its row says why, with the way on
      repaintEntry(id); giveBack(); return;
    }
    const out = await res.json().catch(() => null);
    watching.add(id);
    await apply(out?.destination ? dests.map((x) => (x.id === id ? out.destination : x)) : await read(false));
  }
  async function forgetAt(dest) {
    let res;
    try { res = await post("/api/destination/forget", { destination: dest.id, flow: ref }); } catch { res = null; }
    if (!alive()) return;
    if (!res || !res.ok) { told.set(dest.id, await replyOf(res, "It could not be done", "forget")); return repaintEntry(dest.id); }
    told.delete(dest.id); back = `${keyOf(dest)}-sync`;
    const out = await res.json().catch(() => null);
    if (out?.destination) dests = dests.map((x) => (x.id === dest.id ? out.destination : x));
    paint((await loadComments(ref)) || shown);
    giveBack();
  }
  async function connectTo(dest) {
    press(dest, "connect");
    let res;
    try { res = await post("/api/destination/connect", { destination: dest.id }); } catch { res = null; }
    busy.delete(dest.id);
    if (!alive()) return;
    told.set(dest.id, res && res.ok ? (await res.json().catch(() => ({}))).message || "" : await replyOf(res, "It could not be opened", "connect"));
    repaintEntry(dest.id); watch();
  }

  // The model state moved while Share is open: only an entry whose own reason changed is drawn again, and never under a press
  // (repaintEntry). The state moves up to ~10 times a second under load; the
  // whole dialog drawn each time swapped Pull and Get comments under a press (QA's trace, 2026-12-16). The focus is kept, and
  // the reason's button leaving with the keyboard on it gives the keyboard to the entry's Sync (C3 §5, in repaintEntry).
  const unwatchModel = onModelState(() => {
    if (!shown) return; // not painted yet: its first paint reads the state
    if (!alive()) return unwatchModel();
    for (const dest of dests || []) if (reasonSig(whyOf(dest)) !== (reasons.get(dest.id) ?? "")) repaintEntry(dest.id);
  });
  d.addEventListener("close", () => unwatchModel(), { once: true });
  const paint = (share) => {
    shown = share;
    if (!share) return d.replaceChildren(h("form", { method: "dialog" }, h("h2", {}, "Share"), h("p", { class: "error" }, "This file could not be read."), h("div", { class: "buttons" }, h("button", { type: "submit", class: "primary" }, "Close"))));
    const link = share.token ? linkTo(share.token, placeOf()) : "";
    // Busy on the button pressed while the link is made or stopped (busy.js, F5): a second press does nothing; a failure says why on Share's line (F6).
    const set = (on, button) => whileBusy(button, async () => {
      let res;
      try { res = await post("/api/share", { flow: ref, on }); } catch { res = null; }
      if (!res || !res.ok) { said.textContent = res ? `It could not be done: ${await refusal(res)}` : "It could not be done: Claudesign did not answer. Check that it is still running."; return; }
      said.textContent = on ? "The link is ready." : "The link is stopped. It no longer opens anything."; paint(await loadComments(ref));
    });
    const copy = async () => { try { await navigator.clipboard.writeText(d.querySelector("#share-link")?.value || link); said.textContent = "Copied."; } catch { d.querySelector("#share-link").select(); said.textContent = "Select the link and copy it (⌘C)."; } };
    // Download: the export is fetched, then saved, so the button is busy for the real wait (busy.js, F5) and a second press
    // does nothing; a failure says why on Share's line (F6).
    const download = (button) => whileBusy(button, async () => {
      said.textContent = "";
      let res = null;
      try { res = await fetch(`/api/export?flow=${encodeURIComponent(ref)}`); } catch {}
      const file = res?.ok ? await res.blob().catch(() => null) : null;
      if (!file) { said.textContent = res && !res.ok ? `It could not be downloaded: ${stopped(await refusal(res))}` : "It could not be downloaded: Claudesign did not answer. Check that it is still running."; return; }
      const a = h("a", { href: URL.createObjectURL(file), download: `${ref.split("/")[1]}.html` }); // the name ⌘E and the server give the same export
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    });
    // ── The Claude canvas's own: Pull, Get comments and the connect row, as they were; their words go to its status line ──
    const CANVAS = "claude-canvas";
    // ── Whether Claude Code can sync a canvas now (C3 §3): its `artifacts` entry alone, in Settings' accountOf order. No entry or
    // checking: as ready (nothing off; the server still refuses with its reason, F6). Offline, then the entry's own reason. ──
    const canvasWhy = () => {
      const ms = modelState(), e = ms?.programs?.["claude-code"]?.artifacts;
      if (!e || (e.status === "unknown" && (!e.reason || e.reason === "checking"))) return null;
      const key = ms.network?.status === "offline" ? "offline" : e.status !== "ready" ? e.reason : null;
      return key ? reasonOf(key, { name: "Claude Code", noSwitch: true }, "artifact-act") : null; // only Claude Code can sync a canvas
    };
    // Every other destination publishes over the network too (the ChatGPT Site, through Codex): with the network learned
    // offline, its Sync is off as the canvas's is, in the same words and with the same way on (M2, F7). Its own program's state
    // stays the server's to say (its entry's available and reason). Model squad, 2026-12-16.
    const netWhy = (dest) => (modelState()?.network?.status === "offline" ? reasonOf("offline", { name: dest.label }, `${keyOf(dest)}-act`) : null);
    /** A reason in Model's words, with its way on as a button after them (C3 §3). */
    const reasonOf = (key, who, id) => {
      const w = wordsFor(key, who);
      const act = w.action !== "none" && w.label ? h("button", { type: "button", class: "share-act", id, "data-action": w.action, title: w.todo || null,
        onclick: (e) => {
          const b = e.currentTarget;
          if (b.getAttribute("aria-busy") === "true") return;
          if (w.action === "check-again") whileBusy(b, async () => { const s = await dashboard.openAction("check-again"); if (s?.refused) notify(s.refused); }); // in place (F5); a refused check says why, in the dialog (F6)
          else { d.close(); dashboard.openAction(w.action); } // Settings, over the editor as it is (as Connect Claude did)
        } }, w.label) : null;
      return { key, line: w.line || sayFor(key, who), say: sayFor(key, who), act };
    };
    const tell = (text) => { told.set(CANVAS, text); repaintEntry(CANVAS); };
    const stillNone = (again) => `No word from Claude after 10 minutes. If Terminal is still working, this updates when you open Share again; otherwise ${again}.`;
    // Pull: Claude Code reads the canvas; Baker shows what would change, and changes nothing until Apply.
    const pullButton = (dest, why) => busyButton(dest, "pull", { id: "artifact-pull", disabled: !share.canSync, "aria-disabled": why ? "true" : null, title: why ? why.say : "Brings what was edited on the Claude canvas back into Claudesign: you see what would change first", onclick: async () => {
      if (busyOf(dest) || own(dest).why) return; // off for a reason (C3 §3)
      told.set(CANVAS, "Reading the canvas…"); press(dest, "pull");
      let res;
      try { res = await post("/api/artifact/pull", { flow: ref }); } catch { res = null; }
      if (!res || !res.ok) { busy.delete(CANVAS); tell(res ? await refusal(res) : "Nothing was pulled: Claudesign did not answer."); return; }
      const out = await res.json();
      if (out.started === "terminal") {
        tell(out.first ? "A Terminal window opened with Claude Code. This first time it asks whether to trust Claudesign's folder: say yes." : "Reading the canvas in the background… this dialog updates when it is done.");
        for (let i = 0; i < 300 && alive(); i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const now = await getJson(`/api/share?flow=${encodeURIComponent(ref)}`).catch(() => null);
          if (now?.pull && alive()) { busy.delete(CANVAS); told.delete(CANVAS); paint(now); return; } // the review says what was found
        }
        busy.delete(CANVAS);
        if (alive()) tell(stillNone("pull again"));
        return;
      }
      busy.delete(CANVAS); told.delete(CANVAS);
      if (alive()) paint(await loadComments(ref));
    } }, "Pull from Claude");
    // Get comments: Claude Code reads the canvas's comment threads; Baker keeps them with the file, on their screens.
    const gotComments = (o) => (o.added || o.updated || o.removed ? [o.added && `${o.added} new`, o.updated && `${o.updated} changed`, o.removed && `${o.removed} gone from the canvas`].filter(Boolean).join(", ") : "nothing new")
      + (o.elsewhere ? `. ${o.elsewhere} ${o.elsewhere === 1 ? "is" : "are"} not on one of this file's screens, so ${o.elsewhere === 1 ? "it stays" : "they stay"} on the canvas only` : "") + ".";
    const commentsButton = (dest, why) => busyButton(dest, "comments", { id: "artifact-comments", disabled: !share.canSync, "aria-disabled": why ? "true" : null, title: why ? why.say : "Brings the comments left on the Claude canvas into Claudesign, on their screens, under Comments", onclick: async () => {
      if (busyOf(dest) || own(dest).why) return; // off for a reason (C3 §3)
      told.set(CANVAS, "Reading the canvas's comments…"); press(dest, "comments");
      let res;
      try { res = await post("/api/artifact/comments", { flow: ref }); } catch { res = null; }
      if (!res || !res.ok) { busy.delete(CANVAS); tell(res ? await refusal(res) : "No comments were brought in: Claudesign did not answer."); return; }
      const out = await res.json();
      if (out.started === "terminal") {
        // Its end is a new result (a new `at`), or Baker's command failing (a new `failed.at`), said at once rather than after the
        // 10 minutes (C8; F6). The result before stays as it was when it fails.
        const before = share.canvasComments?.at || "", failedBefore = share.canvasComments?.failed?.at || "";
        tell(out.first ? "A Terminal window opened with Claude Code. This first time it asks whether to trust Claudesign's folder: say yes." : "Reading the canvas's comments in the background… this dialog updates when it is done.");
        for (let i = 0; i < 300 && alive(); i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const now = await getJson(`/api/share?flow=${encodeURIComponent(ref)}`).catch(() => null);
          const failed = now?.canvasComments?.failed;
          if (failed?.at && failed.at !== failedBefore && typeof failed.why === "string" && failed.why && alive()) { busy.delete(CANVAS); told.set(CANVAS, failed.why); paint(await loadComments(ref)); return; }
          if (now?.canvasComments?.at && now.canvasComments.at !== before && alive()) { busy.delete(CANVAS); told.set(CANVAS, `Comments from the canvas: ${gotComments(now.canvasComments)}`); paint(await loadComments(ref)); return; }
        }
        busy.delete(CANVAS);
        if (alive()) tell(stillNone("get comments again"));
        return;
      }
      busy.delete(CANVAS); told.set(CANVAS, `Comments from the canvas: ${gotComments(out)}`);
      if (alive()) paint(await loadComments(ref));
    } }, "Get comments");
    const STATUS = { canvas: "edited on the canvas", both: "edited on the canvas and in Claudesign: the canvas’s version replaces Claudesign’s, which stays in the screen’s history", unsaved: KEPT_MINE.row };
    // A screen with unsaved changes here keeps them at Apply (C7, “A”): its row says so before (F14), in place of canvas or both.
    const unsavedHere = (file) => ref === state.flow && stillUnsaved(state.screens.find((s) => s.file === file));
    const pullReview = (pull) => {
      const rows = pull.items.filter((x) => x.status !== "same");
      // Each screen by its name, as everywhere in Baker (names.mjs); a file not open here, by its file name made readable.
      const named = (file) => { const stem = file.replace(/\.html$/, ""); return ref === state.flow ? nameOf(file).label : stem.includes("--") ? `${readable(slugOf(stem))} · ${readable(stateOf(stem))}` : readable(stem); };
      const ticks = rows.map((x) => h("input", { type: "checkbox", checked: true, value: x.file, "aria-label": named(x.file) }));
      const finish = async (files, drop) => {
        // Which of them have unsaved changes is decided before the save: saved first, they would read as saved and the canvas would
        // replace them, the opposite of “A” (ux ruling §5). They are kept as the designer has them, autosave on or off.
        const mine = new Set(drop ? [] : files.filter(unsavedHere));
        if (state.flow === ref && autosaving() && unsaved().length) await save({ auto: true }); // what is applied replaces the file as saved
        const res = await post("/api/artifact/apply", drop ? { flow: ref, files: [], drop: true } : { flow: ref, files });
        if (!res.ok) { tell(`It could not be done: ${await refusal(res)}`); return; }
        const out = await res.json();
        // The screens on the canvas are now the ones on disk; the view stays (C6). One with unsaved edits is kept as the designer has
        // it, by the same rule as a build's (C7, “A”): its save writes their version, the canvas's stays a revision in its history.
        // This line says it, and no toast (ux ruling §1).
        const read = out.applied && state.flow === ref ? await openFlow(ref, true, true, { pull: true, mine }) : null;
        const keptNow = (read?.kept || []).filter((f) => files.includes(f)), brought = out.applied - keptNow.length;
        told.set(CANVAS, drop || !out.applied ? "Nothing was changed." : [brought > 0 && KEPT_MINE.brought(brought), keptNow.length && KEPT_MINE.pulled(keptNow.map((f) => nameOf(f).label))].filter(Boolean).join(" "));
        paint(await loadComments(ref));
      };
      return h("div", { class: "pull-review", id: "pull-review" },
        pull.dsNote ? h("p", { class: "hint pull-note", id: "pull-ds-note" }, pull.dsNote) : null, // pulled with another version of the design system: said above the rows
        pull.ds ? h("p", { class: "hint" }, pull.ds) // the server's whole sentence
          : rows.length ? h("p", { class: "hint" }, `Edited on the canvas since the last sync (${rows.length}):`) : h("p", { class: "hint" }, "Nothing was edited on the canvas since the last sync."),
        ...rows.map((x, i) => h("label", { class: "pull-row" }, ticks[i], h("span", {}, named(x.file)), h("span", { class: "hint" }, ` · ${STATUS[unsavedHere(x.file) ? "unsaved" : x.status]}${x.missing?.length ? x.missing.length === 1 ? " · 1 picture is not brought back: Claudesign has no copy of it" : ` · ${x.missing.length} pictures are not brought back: Claudesign has no copy of them` : ""}`))),
        ...pull.notes.map((n) => h("p", { class: "hint pull-note" }, n)),
        h("div", { class: "share-link" },
          h("button", { type: "button", id: "artifact-discard", onclick: () => finish([], true) }, rows.length ? "Discard" : "Close"),
          rows.length && !pull.ds ? h("button", { type: "button", id: "artifact-apply", class: "primary", onclick: () => finish(ticks.filter((c) => c.checked).map((c) => c.value), false) }, "Apply") : null));
    };
    whyOf = (dest) => (dest.id === CANVAS ? canvasWhy() : netWhy(dest));
    own = (dest) => dest.id !== CANVAS ? { why: whyOf(dest) } : (() => { const why = whyOf(dest); return {
      // Syncing uses Claude Code on this computer: not ready, or offline, its entry says so in Model's words with the way on,
      // and Sync, Pull and Get comments are off (C3 §3; the setup row that read /api/claude is gone).
      why,
      notes: share.artifact && share.canvasComments?.at ? [h("p", { class: "hint", id: "artifact-comments-at" }, `Its comments were last brought in ${when(share.canvasComments.at)}: they are under Comments, marked Claude.`)] : [], // none yet when only a failure is kept (W3)
      row: share.artifact && share.pull ? pullReview(share.pull) : null,
      actions: [share.artifact && share.twoWay ? pullButton(dest, why) : null, share.artifact ? commentsButton(dest, why) : null],
    }; })();
    const dirty = state.flow === ref && unsaved().length, open = share.comments.filter((c) => !c.resolved).length;
    const note = (id, kind, text) => h("p", { class: `share-note ${kind}`, id }, icon(kind === "comments" ? "comments" : "info", { size: 14 }), h("span", {}, text));
    const toggle = h("label", { class: `share-sel${sel ? "" : " off"}`, title: sel ? "The link opens there, selected" : "Select a frame on the canvas to link to it" },
      h("input", { type: "checkbox", id: "share-at", checked: linkSel && !!sel, disabled: !sel, onchange: (e) => { linkSel = e.target.checked; const i = d.querySelector("#share-link"); if (i && share.token) i.value = linkTo(share.token, placeOf()); said.textContent = ""; } }),
      h("span", {}, "Link to the selection"),
      h("span", { class: "what", id: "share-at-what" }, sel ? (sel.frame ? `Frame “${frameTitle(sel.frame)}”` : `Page “${pageTitle(sel.page)}”`) : "Nothing selected"));
    const linkCard = share.token
      ? h("section", { class: "share-card", id: "share-card" },
          h("div", { class: "share-row" }, h("span", { class: "share-glyph on" }, icon("link", { size: 16 })),
            h("div", { class: "share-copy" }, h("strong", {}, "Anyone with the link"), h("span", { class: "hint" }, "can view and comment on the file as last saved")),
            h("button", { type: "button", id: "share-stop", class: "quiet", onclick: (e) => set(false, e.currentTarget) }, "Stop sharing")),
          h("div", { class: "share-link" }, h("input", { type: "text", id: "share-link", readonly: true, value: link, "aria-label": "Link to this file", onfocus: (e) => e.target.select() }),
            h("button", { type: "button", id: "share-copy", class: "primary", onclick: copy }, icon("copy", { size: 14 }), "Copy link")),
          toggle)
      : h("section", { class: "share-card", id: "share-card" },
          h("div", { class: "share-row" }, h("span", { class: "share-glyph" }, icon("link", { size: 16 })),
            h("div", { class: "share-copy" }, h("strong", {}, "No link yet"), h("span", { class: "hint" }, "Make a link to this file. Whoever opens it sees every screen as last saved, can switch theme, and can leave comments on a screen.")),
            h("button", { type: "button", id: "share-make", class: "primary", onclick: (e) => set(true, e.currentTarget) }, "Create link")),
          toggle);
    const notes = [here && note("share-here", "info", "This Claudesign runs on this computer only, so for now the link opens only here. It works for others once Claudesign runs on a shared server."),
      dirty ? note("share-unsaved", "warn", `${dirty} ${dirty === 1 ? "screen has" : "screens have"} unsaved edits: the link shows them once you save (⌘S).`) : null,
      share.comments.length ? note("share-comments", "comments", `${open} open ${open === 1 ? "comment" : "comments"}, ${share.comments.length} in all: under Comments in the sidebar, pinned to the canvas.`) : null].filter(Boolean);
    const publish = dests?.length
      ? [h("span", { class: "share-dests-label", id: "share-dests-label" }, "Publish to"), h("div", { class: "share-card share-dests", role: "list", "aria-labelledby": "share-dests-label" }, ...dests.map(destEntry))]
      : !destsRead ? [h("p", { class: "hint share-dests-label" }, "Where this file can be published could not be read. Close Share and open it again.")] : [];
    const foot = h("footer", { class: "share-foot" }, h("span", { class: "label" }, "Export"),
      h("button", { type: "button", id: "share-download", title: "One file that holds every screen: for sending where this Claudesign can’t be reached (⌘E in the file)", onclick: (e) => download(e.currentTarget) }, icon("download", { size: 14 }), "Download"),
      ...((held) => [ // off while a screen of the file is held: the export page draws every screen in frames that run (#39 §6); they keep their labels (F11), why in their tooltip, and a press does nothing (ux ruling 2026-12-15)
        h("button", { type: "button", id: "share-pictures", title: held || "A PNG of every screen as last saved, in one zip file. Opens the file in a new tab, which saves them.", ...(held && { "aria-disabled": "true" }), onclick: () => ((ref === state.flow ? heldPictureWhy() : "") ? undefined : window.open(`/api/export?flow=${encodeURIComponent(ref)}&show=1#pictures`, "_blank", "noopener")) }, icon("image", { size: 14 }), "Pictures"),
        h("button", { type: "button", id: "share-print", title: held || "Print, or save as a PDF: one screen to a page", ...(held && { "aria-disabled": "true" }), onclick: () => ((ref === state.flow ? heldPictureWhy() : "") ? undefined : window.open(`/api/export?flow=${encodeURIComponent(ref)}&show=1#print`, "_blank", "noopener")) }, icon("print", { size: 14 }), "Print")])((ref === state.flow ? heldPictureWhy() : "")));
    const f = d.contains(document.activeElement) ? document.activeElement.id : "";
    d.replaceChildren(h("form", { method: "dialog", class: "share-dialog" },
      h("header", { class: "share-head" }, h("div", {}, h("h2", {}, "Share"), h("p", { class: "share-name", title: flowTitle(ref) }, flowTitle(ref))),
        h("button", { type: "submit", class: "dlg-close", "aria-label": "Close", title: "Close (Esc)" }, icon("close", { size: 16 }))),
      linkCard, notes.length ? h("div", { class: "share-notes" }, ...notes) : null, ...publish, said, foot));
    letGo(); refocus(f); giveBack();
  };
  // Opened at once with what the file and the destinations' records say; whether each can be used here (Codex or Claude
  // Code take a moment to say) follows, and the entries change in place.
  const [share, quick] = await Promise.all([loadComments(ref), getJson(`/api/destinations?flow=${encodeURIComponent(ref)}&quick=1`).then((o) => o.destinations, () => null)]);
  destsRead = !!quick;
  if (quick) { take(quick); dests = quick; }
  paint(share);
  if (!d.open) d.showModal();
  // The page's copy of the model state can be up to 30 s old (model-state.js reads it every 30 s): a state the server learned
  // and left meanwhile (a call that said Claude Code was signed out, then its own check found it signed in) would keep Sync off
  // with a reason that is no longer true (F7). An entry off for a reason from that copy asks the server once more as Share
  // opens; the entry changes in place when the answer moves (unwatchModel). Suite32's files :1304, 2026-12-17.
  if ((dests || []).some((x) => whyOf(x))) checkNow().catch(() => {});
  watch();
  // The time since a sync was pressed, each second, while Share is open.
  const ticker = setInterval(() => {
    if (!alive()) return clearInterval(ticker);
    for (const el of d.querySelectorAll(".share-dest-said .share-since[data-from]")) el.textContent = ` · ${clock(Date.now() - Number(el.dataset.from))}`;
  }, 1000);
  const full = await read(true);
  if (alive()) { if (full) await apply(full); else if (!dests) { destsRead = false; paint(shown); } else { unchecked = true; paint(shown); watch(); } }
}

let exporting = false; // ⌘E pressed again while an export runs does nothing (ux review of step 5, A; PRINCIPLES F5)
async function exportFlow() {
  if (exporting) return;
  exporting = true;
  try {
    if (autosaving() && unsaved().length) await save({ auto: true }); // the export is the file as saved: bring that up to date first
    // A held screen first (held-gaps §5): the export is the file as on disk, and a held screen's file holds code. Then a refused one.
    const held = [...(state.held?.keys() || [])].filter((f) => heldOf(f));
    if (held.length) { notify(held.length === 1 ? `The flow can’t be exported while “${nameOf(held[0]).label}” holds code. Take the code out of it first.` : `The flow can’t be exported while ${held.length} screens in it hold code. Take the code out of them first.`); return; }
    const refused = refusedIn(state.screens);
    if (refused.length) { notify(`“${screenLabel(refused[0])}” isn’t saved, so the flow wasn’t exported. ${WHY_ONE}`, ["⌘Z", "Undo"]); return; } // #39 §2: nothing done (words, ux review 2026-12-15)
    const n = unsaved().length;
    if (n) { notify(`Save first: ${n} ${n === 1 ? "screen has" : "screens have"} edits the export would leave out.`); return; }
    if (!state.screens.length) { notify("This flow has no built screens to export."); return; }
    // ⌘E has no button to show it busy: the bar under the top bar does (after 180 ms, as busy.js), until the file is downloaded.
    busy(true);
    let res = null;
    try { res = await fetch(`/api/export?flow=${encodeURIComponent(state.flow)}`); } catch {}
    const file = res?.ok ? await res.blob().catch(() => null) : null;
    busy(false);
    if (!file) return notify(`The flow could not be exported: ${res && !res.ok ? await refusal(res) : "Claudesign did not answer. Check that it is still running."}`);
    const a = h("a", { href: URL.createObjectURL(file), download: `${state.flow.split("/")[1]}.html` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  } finally { exporting = false; }
}
addEventListener("beforeunload", (e) => { if ([...systemEditors.values()].some((x) => x.dirty()) || unsaved().length || [...sessions].some(([ref, s]) => ref !== state.flow && dirtyIn(s))) e.preventDefault(); });
/** The Mac app started Baker's server again under this page, kept with its unsaved edits (Shell, shell-keep-edits-spec.md §3;
 *  owner, 2026-12-17, "take all"; settings.js calls it on { do: "server", state: "started" }). The token is per run: the old
 *  one is let go here and in model-state.js, or every write after the restart is refused as from a page out of date. A model
 *  request that is still pending died with the old server: its block settles (F15). With autosave on, what is unsaved is
 *  saved once, the retry autosave promised; else nothing is written until the designer saves. Nothing else changes (C7). */
function serverRestarted() {
  session = null;
  forgetToken();
  let settled = false;
  for (const list of chats.values()) for (const m of list) {
    if (!m.pending) continue;
    // The restart's words win, whichever path the stopped run then settles on (its Stop words, a build's count): the designer
    // didn't press Stop (F15, F6; Canvas's ruling, 2026-12-17). Its text and error are held, so a later assignment changes nothing.
    for (const [key, value] of [["text", "Claudesign stopped while this was running."], ["error", true]]) Object.defineProperty(m, key, { get: () => value, set: () => {}, enumerable: true, configurable: true });
    m.restarted = true;
    m.stop?.(); // the run itself is stopped, so its own finally frees its seat (the composer) and a build spends nothing more (F15, F5; Canvas's review)
    settleSteps(m.steps, "");
    Object.assign(m, { pending: false, stop: null, worked: Date.now() - (m.since || Date.now()) });
    settled = true;
  }
  if (settled && state.view === "editor") renderChat();
  // Each chat's save that failed while the server was down was swallowed and never queued again: sent again now, only what
  // differs from what was saved (F16; Canvas's review). A design system's chat the same, in its editor.
  for (const ref of chats.keys()) queueChatSave(ref, 0);
  for (const editor of systemEditors.values()) editor.keepChatAgain?.();
  if (autosaving() && unsaved().length) save({ auto: true }).catch((e) => logToBaker("save after a restart failed", String(e?.message || e))); // a refusal is said by save itself
}
/** The open files with edits not saved, by name, by beforeunload's rule: the file in front first. Read only, for the server-stopped
 *  dialog's sentence (settings.js; Shell, 2026-12-17). Design systems are read from systemDrafts there. */
const unsavedFiles = () => [...(state.flow && unsaved().length ? [flowTitle(state.flow)] : []), ...[...sessions].filter(([ref, s]) => ref !== state.flow && dirtyIn(s)).map(([ref]) => flowTitle(ref))];

// ── Shortcuts ───────────────────────────────────────────────────────────────
// Actions on the document have no buttons: they are keys, listed under "?". Each place lists its own keys: the dashboard's
// there, the editor's in a file (a design system's page shows the editor's, as before). A key means one thing in one place
// (C5; Shell's audit, 2026-12-07, P12 of 2026-12-16).
const SHORTCUTS = { editor: [
  ["⌘Z", "Undo"], ["⇧⌘Z", "Redo"], ["⌘S", "Save now, as a step in the history (changes are saved as you go)"], ["⌘E", "Export the flow as one file"], ["⇧⌘S", "Share: a link to view and comment"], ["⌘L", "Copy link to the selected frame, else to the page"], ["⌘R", "Rename the selected screen or frame"],
  ["⌘K", "Write a prompt"], ["V", "Select"], ["E", "Edit: layers and properties"], ["⇧E", "Prototype: links and the start screen"], ["⌥⌘↵", "Play from the selected screen, else from the start"], ["C", "Comment"], ["⌘\\", "Show or hide the side bars"], ["⇧C", "Show or hide comments"], ["⌥ Hover", "Measure the distance to the selection"],
  ["⌘[", "Move the layer earlier"], ["⌘]", "Move the layer later"], ["⌘D", "Duplicate the layer"], ["⌥⌘K", "Make the selected layer a component"], ["⌥⌘A", "Select the matching layers in the other screens"], ["⌫", "Delete the layer"],
  ["↑ ↓ ← →", "Move the layer one place, or 1 px if it’s placed absolutely"], ["⇧ ↑ ↓ ← →", "Move a layer placed absolutely 10 px"], ["Drag", "Move the layer: among its siblings, or freely if it’s placed absolutely"],
  ["Esc", "Step out of the selection"], ["Double-click", "Go one level in; on a selected text, edit it"], ["Enter", "Select the layers inside; on a text, edit it with all its words selected"], ["⇧Enter", "Select the parent"], ["Tab", "Select the next layer at the same level"], ["⇧Tab", "Select the previous layer at the same level"], ["⌘ Hover", "Point at the innermost layer; ⌘-click selects it"], ["Esc", "Stop editing the text"], ...("EyeDropper" in window ? [["I", "Pick a colour from the screen, colour picker open (Chrome)"]] : []), ["⇧1", "Fit everything"], ["⇧2", "Zoom to the selected screen"], ["⌘0", "Zoom to 100%"],
  ["Scroll", "Pan"], ["⌘ Scroll", "Zoom"], ["Space drag", "Pan"], ["?", "Show this list"],
], dashboard: [ // dashboard.js's keys on its cards and rows
  ["Enter", "Open the file, folder or design system"], ["⌘A", "Select all"], ["⇧ Click", "Select a range"], ["⌘ Click", "Add to the selection, or remove from it"], ["Esc", "Clear the selection"],
  ["F2", "Rename"], ["⌫", "Move to the Trash; in the Trash, delete forever"], ["Right-click", "Open, rename, move or delete a file or folder"], ["?", "Show this list"],
] };
function showShortcuts() {
  const d = $("shortcuts"), list = state.view === "dashboard" ? SHORTCUTS.dashboard : SHORTCUTS.editor;
  d.replaceChildren(h("form", { method: "dialog" }, h("h2", {}, "Keyboard shortcuts"),
    h("table", {}, h("tbody", {}, ...list.filter(([, what]) => !looking() || /^(Fit|Zoom|Pan|Show this list|Copy link|Show or hide)/.test(what)).map(([keys, what]) => h("tr", {}, h("td", {}, h("kbd", {}, keys)), h("td", {}, what))))),
    // Something not working: a report of this Baker to send to whoever helps (its versions, Claude Code's state, the log).
    looking() ? null : h("div", { class: "report" }, h("h3", {}, "Something not working?"),
      h("p", { class: "hint" }, "Save a report and send it to whoever helps you with Claudesign. It says which Claudesign, macOS and Claude Code this is, and what went wrong lately. It holds no design and no prompt, and not whose Claude account it is."),
      h("a", { class: "button", id: "save-report", href: `/api/report?ua=${encodeURIComponent(navigator.userAgent)}&view=${encodeURIComponent(`${innerWidth}x${innerHeight} at ${devicePixelRatio}x`)}`, download: "" }, "Save a report")),
    h("div", { class: "buttons" }, h("button", { type: "submit", class: "primary" }, "Close"))));
  d.showModal();
}
$("help").addEventListener("click", showShortcuts);
// ⌘A with the focus in the side panel and not in a field selects nothing there (owner, 2026-12-05: it highlighted the
// section titles as a box behind each).
// Also after a press on the panel's empty space, which leaves the keyboard on the page (ux review, step 1).
let pressedInRight = false;
addEventListener("pointerdown", (e) => { pressedInRight = !!e.target.closest?.("#right"); }, true);
addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.code !== "KeyA" || e.target.closest?.("input, textarea, [contenteditable]:not([contenteditable='false'])")) return;
  if (e.target.closest?.("#right") || (pressedInRight && (e.target === document.body || e.target === document.documentElement))) e.preventDefault();
});

addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return;
  const field = e.target.closest?.("input, select, textarea");
  const mod = e.metaKey || e.ctrlKey;
  if (looking()) { if (!field && !mod && e.key === "?") showShortcuts(); if (!field && mod && e.code === "KeyL" && state.view === "editor") { e.preventDefault(); copyLinkHere(); } if (mod && e.code === "Backslash" && state.view === "editor") { e.preventDefault(); showChrome(chromeHidden); } return; } // a viewer has the canvas's own keys (pan, zoom, fit), and Copy link

  if (state.view === "dashboard") { if (!field && !mod && e.key === "?") showShortcuts(); return; }
  if (state.view === "system") {
    // A design system's page has its own two keys: save, and go to the prompt.
    const editor = systemEditors.get(state.system);
      if (mod && e.shiftKey && e.code === "KeyS") { e.preventDefault(); return void systemShareDialog(state.system); }
    if (mod && e.code === "KeyS") { e.preventDefault(); document.activeElement?.blur?.(); if (editor?.dirty()) editor.save(); }
    else if (mod && e.code === "KeyK") { e.preventDefault(); editor?.focusPrompt(); }
    else if (!field && !mod && e.key === "?") showShortcuts();
    return;
  }
  if (mod && e.shiftKey && e.code === "KeyS") { e.preventDefault(); return void shareDialog(); }
  if (mod && e.code === "KeyS") { e.preventDefault(); document.activeElement?.blur?.(); return void save(); }
  // ⌘R renames, never reloads the file (C5); in a field (the name being typed, the prompt) it does nothing.
  if (mod && e.code === "KeyR" && !e.shiftKey && !e.altKey) { e.preventDefault(); if (!field) startRename(); return; }
  if (mod && e.code === "KeyK" && !e.altKey) { e.preventDefault(); setMode("chat"); return void $("prompt-text").focus(); } // ⌥⌘K is Create component (below), never the prompt
  if (mod && e.code === "Backslash") { e.preventDefault(); return void showChrome(chromeHidden); }
  // ⌥⌘↵ plays (proto-spec.md step 5, I; Figma's Present key): on the canvas in any tool; never while a field (the prompt, empty
  // or not), a menu or a text being edited has the keyboard (C5), and with focus open it does nothing.
  if (mod && e.altKey && e.key === "Enter") {
    if (field || typing || focus || state.view !== "editor" || e.target.closest?.("[contenteditable]:not([contenteditable='false']), .menu") || document.querySelector(".menu")) return;
    e.preventDefault(); return void playKey();
  }
  // A field keeps its own keys while it has text; the empty prompt box hands them to the canvas,
  // so a prompt's result can be undone without clicking away first.
  // A select has no undo of its own: ⌘Z and ⇧⌘Z still undo there (a Design select keeps the focus after its menu closes).
  if (field && !(field.id === "prompt-text" && !field.value) && !(field.localName === "select" && mod && e.code === "KeyZ")) return;
  if (mod && e.code === "KeyZ") { e.preventDefault(); if (!e.shiftKey && cancelAbs()) return; return void (e.shiftKey ? redo() : undo()); }
  if (mod && e.code === "KeyE") { e.preventDefault(); return void exportFlow(); }
  if (mod && e.code === "KeyL") { e.preventDefault(); return void copyLinkHere(); }
  if (mod && e.code === "BracketLeft") { e.preventDefault(); return void arrange("up"); }
  if (mod && e.code === "BracketRight") { e.preventDefault(); return void arrange("down"); }
  if (mod && e.code === "KeyD") { e.preventDefault(); return void arrange("duplicate"); }
  // ⌥⌘K (Figma's): Create component, where ⌘D acts (C5). Read by its code: ⌥ makes its key “˚”. Never while a field has the
  // keyboard, the empty prompt included (the guard above lets the empty prompt through for ⌘Z), nor a text being edited, nor
  // with a menu open (suite39, 2026-12-18).
  if (mod && e.altKey && e.code === "KeyK") { e.preventDefault(); if (!field && !typing && !e.target.closest?.(".menu, [contenteditable]:not([contenteditable='false'])") && !document.querySelector(".menu")) createComponent(); return; }
  // ⌥⌘A (Figma's): Select matching layers, where ⌥⌘K acts (C5); not in Comment mode, focus or a shared link, where it says nothing
  // (C9). Read by its code: ⌥ makes its key “å”. ⌘A keeps its meaning.
  if (mod && e.altKey && e.code === "KeyA") { e.preventDefault(); if (!field && !typing && !focus && !looking() && state.ui !== "comments" && !e.target.closest?.(".menu, [contenteditable]:not([contenteditable='false'])") && !document.querySelector(".menu")) selectMatching(); return; }
  if (field || mod) return;
  // Enter, ⇧Enter, Tab and ⇧Tab move the selection (C4; ux spec item 10): with the keyboard on the page, the canvas or a
  // layer's row; never in a field, on a button, in a menu or the prompt (C5), where they keep their own meaning. Taken only
  // when they act: Tab with nothing to move to moves the focus, as ever. A text being edited has its own keys (frames.js).
  // In focus or Play (focus, open for both) Tab and Enter are the page's own, to reach and press the focus card's Show again: the canvas behind is hidden (C5; frame-block A12, rule 5).
  if ((e.key === "Enter" || e.key === "Tab") && !(focus && (e.key === "Tab" || e.key === "Enter")) && !e.altKey && state.sel && !typing && (e.target === document.body || e.target === document.documentElement || e.target.closest?.("#stage, .item.layer"))) {
    const row = !!e.target.closest?.(".item.layer");
    if (e.key === "Enter" ? (e.shiftKey ? selectParent() : selectInside()) : selectSibling(e.shiftKey ? -1 : 1)) {
      e.preventDefault();
      if (row && !typing) (rowOf.get(state.sel?.el) || document.body).focus?.({ preventScroll: true }); // the keyboard stays in the list
    }
    return;
  }
  // ⌫ and Delete delete only with the keyboard on the canvas (canvasKey, as Space) or a layer's row: on a button, a tab, a link or
  // a menu item they do nothing, never a delete the autosave would write (C5; Shell's audit, 2026-12-13). Still prevented there,
  // so ⌫ never goes Back in WebKit.
  if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); if (!canvasKey(e) && !(canvasShown() && e.target.closest?.(".item.layer"))) return; if (state.sel && !state.sel.el && frameOf(state.sel.item.frame.screen.file)) return void deleteFrame(state.sel.item); if (state.sel && !state.sel.el && state.sel.item.held) return void notify(HELD_DELETE); return void arrange("delete"); } // a held app screen: nothing deleted, it says why; the selection and focus stay (#39 §5, owner 2026-12-15)
  // ↑ ↓ ← → move the selected layer (CF1-b, CF1-c; canvas-cf1-ux.md §2): only with the keyboard on the canvas (canvasKey, as ⌫),
  // never on a Layers row (a button: the tree keeps ←→), in a field, a menu, a dialog, focus mode or a text being edited (C5).
  if (/^Arrow(Up|Down|Left|Right)$/.test(e.key) && !e.altKey) { if (!canvasKey(e) || typing) return; e.preventDefault(); return void arrowKey(e); }
  // The tools of the canvas: none while a menu or focus mode has the keyboard (canvasShown, C5). A tool key from a button
  // just pressed is still the canvas's (Chrome leaves the keyboard on a pressed button; Figma's tool keys work after a press too).
  if (!canvasShown()) return void (e.key === "?" && showShortcuts());
  if (e.code === "KeyV") return void setMode("chat");
  if (e.code === "KeyE" && e.shiftKey) return void prototypeKey();
  if (e.code === "KeyE") return void setMode("edit");
  if (e.code === "KeyC" && e.shiftKey) return void showSpots(spotsHidden);
  if (e.code === "KeyC") return void setMode("comments");
  if (e.key === "?") showShortcuts();
});

// ── Selection ───────────────────────────────────────────────────────────────
/** The nearest layer element at or above `el` that is still in the screen, or null. */
function layerEl(screen, el) {
  if (isDrawn(el)) return findLayer(layersOf(screen), el) ? el : layerEl(screen, screen.byId.get(holderOf(drawnOfEl.get(el).address))); // a drawn part (C15) while it is listed; gone, its holder
  if (!el || !screen.doc.contains(el)) return null;
  const layers = layersOf(screen);
  while (el && !findLayer(layers, el)) el = el.parentElement;
  return el || null;
}

// ── Which layer a hover, a click and the keys take (owner, 2026-12-05; ux spec items 10 and 11; PRINCIPLES C1-C4) ──
// Figma's rule: over a screen, its level 1; once a layer is selected, its siblings and its ancestors' siblings, the deepest one
// under the pointer, and inside the selection, the selection itself: its children are reached by a double-click or Enter, one
// level at a time (owner, 2026-12-07, "Follow Figma"). ⌘ held: the innermost. A layer that only wraps the screen (the
// same box as what holds it, with layers inside, and beside it nothing in the flow) is passed through, by geometry and
// structure, never by its name: hover never outlines the whole screen (owner, 2026-12-06).
const parentMaps = new WeakMap();
/** A layer's parent layer as the layers list shows it: null for a top layer; undefined for what is no layer. */
function parentOf(screen, el) {
  const layers = layersOf(screen);
  let map = parentMaps.get(layers);
  if (!map) { map = new Map(); const walk = (list, p) => { for (const l of list) { map.set(l.el, p); walk(l.children, l.el); } }; walk(layers, null); parentMaps.set(layers, map); }
  return map.get(el);
}
/** The child layers of a layer, or of the screen (null), in the list's order. */
const childrenOf = (screen, el) => (el ? findLayer(layersOf(screen), el)?.children || [] : layersOf(screen)).map((l) => l.el);
const wrapCache = new WeakMap();
/** The layers that only wrap the screen. From the top, a layer with layers inside whose box is the box of what holds it (the
 *  screen, then that layer), ±1 px each side, is passed through when everything beside it is out of the flow (positioned
 *  fixed, absolute or sticky, or drawn with no box), or when it is out of the flow itself: a design system's scroll area beside its fixed
 *  footer, a sheet's or a dialog's layer over the screen (owner, 2026-12-06); or when it fills what in-flow bars above and below
 *  it leave (Kit's scroll area; below). Then the same is asked of its own layers. Kept
 *  per layer tree and frame size. */
async function wrappersOf(item) {
  const layers = layersOf(item.frame.screen), key = `${item.w}x${item.h}`, got = wrapCache.get(layers);
  if (got?.key === key) return got.set;
  const set = new Set(), same = (a, b) => !!a && Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.x + a.width - b.x - b.width) <= 1 && Math.abs(a.y + a.height - b.y - b.height) <= 1;
  let sure = true;
  const out = async (l, r) => !r || (!r.width && !r.height) || /^(fixed|absolute|sticky)$/.test((await stylesOf(item.frame, l.el, ["position"]))?.position || "");
  // A layer between bars (ux review of step 4, B): every layer here is in the flow and as wide as what holds them, and they
  // stack, each where the one before ends give or take the holder's row-gap, from its top to its bottom (Kit's scroll area
  // between its header and footer). The tallest of them, with layers inside, is what the bars leave; it is passed. Asked of the
  // layers in the flow only: one out of it beside them (a sheet over the screen) does not change what is beneath (qa, 2026-12-06).
  const filler = async (list, rects, box) => {
    if (list.length < 2 || rects.some((r) => !r || Math.abs(r.x - box.x) > 1 || Math.abs(r.x + r.width - box.x - box.width) > 1)) return null;
    const holder = list[0].el.parentElement, cs = holder && list.every((l) => l.el.parentElement === holder) ? await stylesOf(item.frame, holder, ["display", "row-gap"]) : null;
    const gap = /flex|grid/.test(cs?.display || "") ? parseFloat(cs["row-gap"]) || 0 : 0;
    const order = list.map((l, i) => ({ l, r: rects[i] })).sort((a, b) => a.r.y - b.r.y);
    let at = box.y;
    for (const [k, { r }] of order.entries()) { if (Math.abs(r.y - (k ? at + gap : at)) > 1) return null; at = r.y + r.height; }
    if (Math.abs(at - (box.y + box.height)) > 1) return null;
    const [first, second] = [...order].sort((a, b) => b.r.height - a.r.height);
    return first.l.children.length && first.r.height > second.r.height ? first.l : null;
  };
  const walk = async (list, box) => {
    const rects = await rectsOf(item.frame, list.map((l) => l.el));
    if (rects.every((r) => !r)) { sure = false; return; } // not drawn yet: asked again next time
    const full = list.filter((l, i) => l.children.length && same(rects[i], box));
    const away = list.length > 1 ? await Promise.all(list.map((l, i) => out(l, rects[i]))) : [false];
    for (const one of full) {
      const i = list.indexOf(one);
      if (away[i] || list.every((_, k) => k === i || away[k])) { set.add(one.el); await walk(one.children, rects[i]); }
    }
    // Then the layers in the flow, with or without a full-box layer out of it passed beside them: one between bars.
    const inFlow = list.filter((_, i) => !away[i]);
    if (inFlow.some((l) => set.has(l.el))) return;
    const fill = await filler(inFlow, inFlow.map((l) => rects[list.indexOf(l)]), box);
    if (fill) { set.add(fill.el); await walk(fill.children, rects[list.indexOf(fill)]); }
  };
  await walk(layers, { x: 0, y: 0, width: item.w, height: item.h });
  if (sure) wrapCache.set(layers, { key, set });
  return set;
}
/** A screen's level 1: its layers, each one that only wraps it replaced by its own layers (the layers beside it stay). */
async function levelOne(item) {
  const pass = await wrappersOf(item), flat = (list) => list.flatMap((l) => (pass.has(l.el) ? flat(l.children) : [l.el]));
  return flat(layersOf(item.frame.screen));
}
/** The layer a hover or a click takes from a hit chain (innermost first), or null (the screen itself). */
async function targetAt(item, chain, inner = false) {
  const screen = item.frame.screen, layers = layersOf(screen), hit = chain.find((e) => findLayer(layers, e)) || null;
  if (!hit || inner) return hit;
  const pass = await wrappersOf(item), path = [];
  for (let p = hit; p; p = parentOf(screen, p)) path.unshift(p);
  // The context: the selection's ancestors, not the selection itself, so a press inside it keeps it (2026-12-07).
  const context = new Set([null, ...pass]);
  for (let p = state.sel?.item === item && state.sel.el ? parentOf(screen, state.sel.el) : null; p; p = parentOf(screen, p)) context.add(p);
  let target = null;
  for (const el of path) if (!pass.has(el) && context.has(parentOf(screen, el))) target = el;
  return target;
}

// The keys that move the selection (C4; ux spec item 10). Each returns whether it acted, so the key is taken only then.
/** Layers chosen by a key: one selected, or several; Select hands over to Edit as a click does. The list shows the first. */
function chooseLayers(list) {
  if (!list.length) return false;
  if (state.ui === "chat") { cameFrom = "chat"; setMode("edit", "pick"); }
  if (list.length === 1) select(list[0].item, list[0].el); else setMany(list);
  return true;
}
/** Enter: the layers inside (a text: edited, all its words selected); a screen's level 1; several layers: the children of each. */
function selectInside() {
  const sel = state.sel, many = state.multi?.length > 1 ? state.multi : null;
  if (many) return many.every((m) => m.el) && chooseLayers(many.flatMap((m) => childrenOf(m.item.frame.screen, m.el).map((el) => ({ item: m.item, el }))));
  if (!sel.el && unloadedHere(sel.item)) { tellUnloaded(sel.item); return false; } // not loaded: no layer to go into (§1)
  if (sel.item.bitmap && state.ui !== "comments") { enterLive(sel.item); return true; } // a screen shown as its picture: drawn live, then Enter (§3.1)
  if (sel.el) {
    if (editable(sel.item, sel.el) === sel.el) return startEdit(sel.item, sel.el, null);
    return chooseLayers(childrenOf(sel.item.frame.screen, sel.el).map((el) => ({ item: sel.item, el })));
  }
  if (state.ui === "comments") return false; // Comments selects no layer
  // A held place has no layers (#39 §5), a stuck one's frame can't answer (frame-block A5): Enter says why, as a double-click does,
  // and is not taken (canvas-next-specs.md §3, C1 and C2, replacing “Enter on a held place does nothing”).
  const why = insideWhy(sel.item);
  if (why) { notify(why); return false; }
  const item = sel.item;
  levelOne(item).then((els) => { if (state.sel?.item === item && !state.sel.el) chooseLayers(els.map((el) => ({ item, el }))); });
  return true;
}
/** ⇧Enter: the parent, as the list shows it (a top layer's: its screen); several: their parents, once each. */
// A parent that only wraps the screen is passed, as a hover passes it (targetAt): ⇧Enter on a level-1 layer selects the screen.
const passedNow = (item) => { const got = wrapCache.get(layersOf(item.frame.screen)); return got?.key === `${item.w}x${item.h}` ? got.set : null; };
function selectParent(again = false) {
  if (!state.sel) return false;
  const many = state.multi?.length > 1 ? state.multi : null, items = [...new Set((many || [state.sel]).map((m) => m.item))];
  if (!again && items.some((it) => !passedNow(it))) { Promise.all(items.map(wrappersOf)).then(() => selectParent(true)); return !!(many ? many.every((m) => m.el) : state.sel.el); } // measured first, then the same key
  const of = (m) => { const screen = m.item.frame.screen, pass = passedNow(m.item) || new Set(); let p = parentOf(screen, m.el); while (p && pass.has(p)) p = parentOf(screen, p); return { item: m.item, el: p || null }; };
  if (many) { if (!many.every((m) => m.el)) return false; const out = many.map(of); return out.every((m) => m.el) ? chooseLayers(out) : (setMany(out), true); }
  if (!state.sel.el) return false;
  const up = of(state.sel);
  if (up.el) return chooseLayers([up]);
  select(up.item); return true;
}
/** Tab and ⇧Tab: the next or the previous layer at the same level, round from the last to the first; a screen's: the next
 *  screen on the page. Several selected: nothing. */
function selectSibling(dir) {
  const sel = state.sel;
  if (state.multi?.length > 1) return false;
  const wrap = (list, at) => list[(list.indexOf(at) + dir + list.length) % list.length];
  if (sel.el) { const screen = sel.item.frame.screen, list = childrenOf(screen, parentOf(screen, sel.el) || null); return list.length > 1 && chooseLayers([{ item: sel.item, el: wrap(list, sel.el) }]); }
  const items = canvas.items;
  if (items.length < 2 || !items.includes(sel.item)) return false;
  select(wrap(items, sel.item)); return true;
}

// ── Several selected at once ──
// Shift-click adds a screen (or, from a selected layer, a layer) to the selection or takes it out; a drag over the empty
// canvas takes the screens it touches. state.multi holds them when there are two or more; state.sel stays the last one, so
// everything that works on one selection still has one. A prompt then changes them: screens together, in one call (up to 8
// a call); layers each in turn. ⌘-click is as it was: the innermost layer.
let selectingMany = false;
function setMany(list) {
  const seen = [], out = [];
  for (const m of list) { const k = seen.find((s) => s.item === m.item && s.el === m.el); if (!k) { seen.push(m); out.push({ item: m.item, el: m.el || null }); } }
  if (out.length < 2) { state.multi = []; canvas.also = []; return select(out[0]?.item || null, out[0]?.el || null); }
  selectingMany = true;
  try { select(out.at(-1).item, out.at(-1).el); } finally { selectingMany = false; }
  state.multi = out;
  if (out.every((m) => m.el)) measureMany(out);
  canvas.also = out.map((m) => ({ item: m.item, rect: null, el: m.el }));
  for (const a of canvas.also) if (a.el) rectOf(a.item.frame, a.el).then((rect) => { a.rect = rect; canvas.draw(); }, () => {});
  relinkFor(); // every selected instance's carried arrows (Q2)
  canvas.draw(); renderLeft(); renderRight(); renderReviewButton(); renderPrompt(); // the list again: every selected row marked, the first in view
}
function onMarquee(items, add) {
  if (state.ui === "comments") return;
  if (!items.length) { if (!add) { select(null); if (cameFrom) setMode(cameFrom, "back"); } return; }
  if (state.ui === "chat") { cameFrom = "chat"; setMode("edit", "pick"); }
  const cur = !add ? [] : state.multi?.length ? state.multi.filter((m) => !m.el) : state.sel && !state.sel.el ? [{ item: state.sel.item, el: null }] : [];
  setMany([...cur, ...items.map((item) => ({ item, el: null }))]);
}
// ── Select matching layers, ⌥⌘A (canvas-next-specs.md §2; ux, 2026-12-19; Figma's rule) ──
// A layer's match in another screen or frame of the page shown has the same name as Layers shows it, the same names on the way
// up (the screen itself need not match), and the same place: at each step, the n-th layer of that name. So a screen holds at most
// one. Names are Layers' own, never classes (D1). A screen in a titled section matches only within it; one outside, only outside
// (Figma's rule). Held screens and stuck frames have no live layers: skipped, and said (D8, L3). The view doesn't move.
const MATCH_WORDS = {
  none: "Select a layer to find its matches.",
  screen: "Select a layer inside a screen to find its matches.",
  one: (name) => `No other layer matches “${name}” on this page.`,
  many: "No other layer matches these on this page.",
  held: (n) => (n === 1 ? "1 held screen wasn’t searched." : `${n} held screens weren’t searched.`),
};
/** Where a layer sits in Layers, from the screen down: each step its name and its place among its siblings of that name. Null:
 *  not listed. */
function layerPath(list, el, out = []) {
  const seen = new Map();
  for (const l of list) {
    const n = seen.get(l.name) || 0, step = [...out, [l.name, n]];
    seen.set(l.name, n + 1);
    if (l.el === el) return step;
    const deeper = layerPath(l.children, el, step);
    if (deeper) return deeper;
  }
  return null;
}
/** The layer at that place in another screen's Layers, or null. */
function layerAt(list, path) {
  let here = list, found = null;
  for (const [name, n] of path) { found = here.filter((l) => l.name === name)[n]; if (!found) return null; here = found.children; }
  return found;
}
/** The section a file matches in: a titled section's id, or "" outside sections (an untitled one; a file in none is in the first,
 *  as build places it). */
const matchScope = (file) => { const secs = shownPage()?.sections || [], sec = secs.find((s) => s.frames?.some((f) => f.file === file)) || secs[0]; return sec?.title ? sec.id : ""; };
/** What ⌥⌘A selects: { picks, skipped } (the matches, then what was selected, the key layer last), or { why } with nothing to do. */
function matchingLayers(list = state.multi?.length > 1 ? state.multi : state.sel ? [state.sel] : []) {
  if (!list.length) return { why: MATCH_WORDS.none };
  const layers = list.filter((m) => m.el);
  if (!layers.length) return { why: MATCH_WORDS.screen };
  const items = new Map(); // each screen of the page shown, once: the frame drawn first
  for (const it of canvas.items) if (!it.bitmap && onPage(it.frame.screen.file) && !items.has(it.frame.screen)) items.set(it.frame.screen, it);
  const found = [], skipped = new Set(), taken = (el) => found.some((m) => m.el === el) || list.some((m) => m.el === el);
  let name = "";
  for (const m of layers) {
    const from = m.item.frame.screen, path = from.doc && layerPath(layersOf(from), m.el), scope = matchScope(from.file);
    if (!path) continue;
    name ||= path.at(-1)[0];
    for (const [screen, it] of items) {
      if (screen === from || matchScope(screen.file) !== scope) continue; // its own screen: the layer itself (rule 3)
      if (it.held || it.frame.stuck || !screen.doc) { skipped.add(screen); continue; }
      const l = layerAt(layersOf(screen), path);
      if (l && !taken(l.el)) found.push({ item: it, el: l.el });
    }
  }
  const held = skipped.size ? ` ${MATCH_WORDS.held(skipped.size)}` : "";
  if (!found.length) return { why: (layers.length > 1 ? MATCH_WORDS.many : MATCH_WORDS.one(name)) + held };
  return { picks: [...found, ...list], skipped: skipped.size };
}
function selectMatching() {
  const r = matchingLayers();
  if (r.why) return void notify(r.why); // nothing selected or written (V11)
  setMany(r.picks);
  if (r.skipped) notify(MATCH_WORDS.held(r.skipped));
}
// What the canvas outlines in the component colour: a component's frame and its layers, an instance and its layers.
canvas.isStart = (item) => state.view === "editor" && !looking() && startOf(pageOfFile(item.frame.screen.file)) === item.frame.screen.file; // the marker: not on a shared link (step 5, K)
canvas.isComponent = (item, el) => !!frameOf(item.frame.screen.file)?.component || !!el?.closest?.(`[${INSTANCE}]`);
function select(item, el = null) {
  if (typing && !(item === typing.item && el === typing.el)) commitEdit(); // another selection: the text being edited is written
  if (!selectingMany) { state.multi = []; canvas.also = []; } // one thing selected: the others are let go
  // Only ever select a real layer: an edit or an undo may have replaced the element meanwhile.
  if (item) el = layerEl(item.frame.screen, el);
  if (el && item.frame.screen.closed?.size) for (let p = parentOf(item.frame.screen, el); p; p = parentOf(item.frame.screen, p)) item.frame.screen.closed.delete(idOf(item.frame.screen, p)); // open what it sits inside: its layers above, a drawn part's holder too (C15)
  if (state.sel?.el !== el) picking = null; // an open picker belongs to the layer it was opened on
  const sel = (state.sel = item ? { item, el, rect: null } : null);
  // A layer on a stuck screen (frame-block A11): its frame can't answer, so it is not asked; the panel says why at once (unread).
  if (sel?.el && item.frame.stuck) sel.unread = true;
  ++hoverSeq; state.hover = null; canvas.hover = null; // what was pointed at may have moved or gone
  canvas.selection = sel;
  markAddress();
  renderReviewButton(); placeMarkers(); relinkFor(); // an instance's carried arrows come and go with its selection (Q2)
  canvas.draw(); renderLeft(); renderRight(); renderPrompt(); syncFindingRows(); // the chat's finding rows: which is current
  // A frame that does not answer in time (busy: a loaded machine, a screen just drawn again) is asked again while the layer is
  // still selected, up to 10 times: else the panel stayed on Measuring… for good after a write (qa under load, 2026-12-08:
  // the alignment grid gone after a press, V8).
  const measureSel = (tries) => Promise.all([rectOf(item.frame, el), stylesOf(item.frame, el, [...CSS_READ, ...(state.ds.tokens || [])]), inspectOf(item.frame, el), fontsOf(item.frame), tokensOf(item.frame, el, TOKEN_PROPS, true)]).then(([rect, computed, look, faces, named]) => {
    if (state.sel !== sel) return;
    if (!computed && item.frame.stuck) { sel.unread = true; if (!manyLayers()) renderRight(); return; } // stuck while asked: not asked again (A11)
    if (!computed && tries < 10 && (item.frame.screen.doc.contains(el) || isDrawn(el))) return measureSel(tries + 1);
    sel.silent = !computed; // asked 10 times with no answer: the panel says why (N5, F6), never Measuring… for good
    sel.rect = rect;
    sel.computed = computed;
    sel.layout = look;
    sel.faces = faces;
    sel.named = named;
    canvas.draw(); if (!manyLayers()) renderRight(); // several layers: the panel waits for all of them (measureMany)
  });
  if (sel?.el) remeasure.set(sel, () => measureSel(1)); // read again when its frame is shown again (frameStuck)
  if (sel?.el && !sel.unread) measureSel(1);
}
const remeasure = new WeakMap(); // a selection → its measure, for frameStuck

// ── Hover: what a click would select ────────────────────────────────────────
// Shown before the click, on the canvas (an outline and a name) and in the layer list (its row),
// whichever of the two the pointer is over. It follows the rule of a click exactly (C1): targetAt, Figma's level rule; ⌘
// held, the innermost layer. Over a screen's name, the screen.
let hoverSeq = 0; // a newer question makes an older answer stale
let hoverFrom = "canvas"; // which side is pointing: the canvas or the list. Leaving one must not clear what the other shows.
const rowOf = new Map(); // layer element → its row in the list, for the list's side of the highlight
function setHover(hover) {
  const was = state.hover;
  if ((was?.item || null) === (hover?.item || null) && (was?.el || null) === (hover?.el || null)) return;
  state.hover = hover;
  canvas.hover = hover && { item: hover.item, rect: hover.rect, name: hover.name, el: hover.el || null };
  if (was?.el) rowOf.get(was.el)?.classList.remove("hovered");
  if (hover?.el) rowOf.get(hover.el)?.classList.add("hovered");
  canvas.draw();
}
/** Point at a layer from the list. */
async function hoverLayer(item, el, name) {
  hoverFrom = "list";
  if (item.frame.stuck) { ++hoverSeq; return setHover(null); } // its frame can't answer and is not asked (A11): no outline; its row's own hover shows
  const mine = ++hoverSeq, rect = await rectOf(item.frame, el);
  if (mine === hoverSeq) setHover(rect ? { item, el, rect, name } : null);
}
async function onHover(item, x, y, deep, byName = false, inner = false, shift = false) {
  // The pointer left the canvas (or is over none of its frames): only the canvas's own hover goes.
  if (!item) { if (hoverFrom === "canvas") { ++hoverSeq; setHover(null); } return; }
  hoverFrom = "canvas";
  const mine = ++hoverSeq;
  if (byName || (!deep && state.sel?.item !== item) || item.frame?.unloaded || item.held || item.frame.stuck) return setHover({ item, el: null }); // over its name: the screen as a whole; a held place has no layers (#39 §5); nor one not loaded (§1)
  // A screen shown as its picture is pointed at by the boxes kept from its live frame, with nothing asked of the frame (§3.2).
  // Not measured yet: no outline, never the whole screen, until its boxes are in; it is measured first, and the hover is
  // taken again then if the pointer hasn't moved.
  let chain;
  if (item.bitmap) {
    chain = keptChain(item, x, y);
    if (!chain) { waitBoxes(item.frame, [item, x, y, deep, byName, inner, shift], mine); return setHover(null); }
  } else {
    window.__hits = (window.__hits || 0) + 1; // counted, so the checks can see it stays one per animation frame
    chain = await hitTest(item.frame, x, y);
    if (mine !== hoverSeq) return;
  }
  const layers = layersOf(item.frame.screen), el = await targetAt(item, chain, inner);
  if (mine !== hoverSeq) return;
  // Over a screen's blank, nothing (Figma: a frame is selected by its name; ux review of step 4, A). A screen with no layers
  // is still pointed at whole. The selected layer is already outlined.
  if (!el) return setHover(layers.length ? null : { item, el: null });
  // The selected layer is already outlined. With several selected and ⇧ held, it is outlined as the others are: a ⇧-press there
  // takes it out (C1, N6).
  if (el === state.sel?.el && !(shift && state.multi?.length > 1)) return setHover(null);
  if (state.hover?.el === el) return; // still the same layer: nothing to ask or draw
  const rect = item.bitmap ? keptBox(item, el) : await rectOf(item.frame, el);
  if (mine === hoverSeq) setHover(rect ? { item, el, rect, name: findLayer(layers, el).name } : { item, el: null });
}

// Presses and double-clicks on the canvas act one after the other, each once the one before is done: two fast presses
// would otherwise both read the selection as it was before either (⇧: a layer and its ancestor selected together; ux review,
// 2026-12-07). A press with nothing before it starts at once, as it did. A double-click acts on what was selected before its
// first press (onDouble): what each press found selected is kept, for the last two presses.
let pressedFrom = [], pressesDone = Promise.resolve();
const inTurn = (act) => {
  const run = pressesDone.then(act);
  pressesDone = run.catch((e) => { queueMicrotask(() => { throw e; }); }); // a failure is still reported, and the next goes on
  return run;
};
function onPick(...args) {
  // Keys typed from this press on are its own, held from now while a text is edited or about to be (see held): it is done in
  // turn, after what came before it, and they must not go to that (qa under load, 2026-12-08: keys typed after a press went
  // into the text a double-click before it was opening).
  const hold = typing || held ? holdKeys(lastPress) : null;
  return inTurn(() => {
    pressedFrom = [pressedFrom.at(-1), state.sel && !(state.multi?.length > 1) ? { item: state.sel.item, el: state.sel.el } : null];
    return pickNow(hold, ...args);
  });
}
async function pickNow(hold, item, x, y, deep, byName = false, shift = false, inner = false) {
  // A press while a text is edited ends it, once what is under the press is known and the frame has typed every key it was
  // given (finishEdit); its frame is drawn again after. On another text, that one is edited, the caret where it was pressed
  // (Figma); on anything else, it is selected. Keys typed until the next text's editing opens are held and typed into it.
  if (!hold && typing) hold = holdKeys();
  let live = false; // this press holds its screen live (§3.1)
  try {
    let chain = null, ended = null;
    if (typing) {
      if (item && !byName && !item.bitmap && !item.frame?.unloaded && !item.held && !item.frame.stuck) chain = await hitTest(item.frame, x, y);
      ended = (await finishEdit(hold?.at))?.redraw || Promise.resolve(); // keys typed before this press are the text's (its time)
    }
    // A click on a comment's pin opens that comment, whatever the sidebar shows.
    const pin = item && pinAt(item, x, y);
    if (pin) return openComment(pin);
    // In Comments, a click on a screen places a comment there. Layers are not picked: nothing is being edited.
    if (state.ui === "comments") {
      select(item || null);
      if (item) placeDraft(item, x, y); else { comments.draft = null; comments.lit = null; renderComments(); } // after the selection, so the comment box keeps the focus
      return;
    }
    if (shift && !item) return; // Shift on the empty canvas keeps what is selected
    if (shift) {
      if (state.ui === "chat") { cameFrom = "chat"; setMode("edit", "pick"); }
      const cur = state.multi?.length ? state.multi : state.sel ? [{ item: state.sel.item, el: state.sel.el }] : [];
      // A selection of layers grows by layers; one of screens (or nothing yet) by screens.
      let el = null;
      // The hover target, also with nothing or screens selected (ux review of step 4, C); a screen with no layers is added whole.
      if (!byName && !item.bitmap && !item.frame?.unloaded && !item.held && !item.frame.stuck) { el = await targetAt(item, chain || await hitTest(item.frame, x, y), inner); if (!el && layersOf(item.frame.screen).length) return; }
      if (!byName && unloadedHere(item)) tellUnloaded(item); // added whole, as a hover outlines it (§1)
      const same = (m) => m.item === item && m.el === el;
      // ⇧ on the one layer selected acts as a plain press: C2 keeps it, and ⇧ never empties the selection (owner, 2026-12-16,
      // "yes as the plain click"); ⇧⌘ on it too, when the innermost layer is the one selected (N6). With only one layer selected,
      // a press takes that layer only from inside it. With several, ⇧ still takes out the one pressed, and ⇧⌘ still takes the innermost.
      if (el && cur.length === 1 && same(cur[0])) return;
      return setMany(cur.some(same) ? cur.filter((m) => !same(m)) : [...cur.filter((m) => !!m.el === !!el), { item, el }]);
    }
    if (!item) { select(null); if (cameFrom) setMode(cameFrom, "back"); return; } // the selection let go: back to where the press came from
    if (state.ui === "chat") { cameFrom = "chat"; setMode("edit", "pick"); }
    if (byName || item.held || item.frame.stuck) return select(item); // a press on a screen's name selects the screen, also from a layer inside it; a held place is selected whole (#39 §5)
    if (item.frame.unloaded) { select(item); if (unloadedHere(item)) tellUnloaded(item); return; } // not loaded: selected whole, as a hover outlines it (C1), and said once (§1)
    if (!deep && state.sel?.item !== item) return select(item);
    // A screen shown as its picture (zoomed out, or off screen) is drawn live at once and then asked, so a press takes the layer
    // under it at any zoom, as in Figma (canvas-next-specs.md §3.1 and its follow-up; H1). The point is the press's own, taken
    // before the swap. A frame that doesn't answer: SILENT_ONE, the screen selected whole, as before.
    if (item.bitmap) {
      const guess = keptChain(item, x, y); // what the hover showed from the kept boxes (§3.2): the live answer wins, and a difference is counted
      live = holdLive(item);
      chain = await hitTest(item.frame, x, y, true);
      if (!chain) { notify(SILENT_ONE); return select(item); }
      if (guess) { boxStats.presses++; if ((guess[0] || null) !== (chain.find((e) => findLayer(layersOf(item.frame.screen), e)) || null)) boxStats.miss++; }
    }
    chain ||= await hitTest(item.frame, x, y);
    const layers = layersOf(item.frame.screen), el = await targetAt(item, chain, inner);
    if (!el && layers.length && !item.bitmap) { select(null); if (cameFrom) setMode(cameFrom, "back"); return; } // a screen's blank: as the empty canvas (A)
    select(item, el);
    // A press on another text while one is edited edits that one, the caret where it was pressed, whatever its depth.
    // An icon or an image inside a text is a layer of its own, yet a press on it here edits that text (C10; ux ruling 5 of
    // canvas-media-layers-ux.md, 2026-12-16), the caret beside it on the side nearer the press.
    const hit = chain.find((e) => findLayer(layers, e)) || null, media = hit && /^(svg|img)$/.test(hit.localName) && hit.parentElement ? hit : null;
    const next = ended && (editable(item, hit) || (media && editable(item, media.parentElement)));
    let at = { x, y };
    if (next && media) { const r = await rectOf(item.frame, media); if (r) at = { x: x < r.x + r.width / 2 ? r.x - 1 : r.x + r.width + 1, y: r.y + r.height / 2 }; }
    if (next) { await ended; if (state.sel?.item === item && state.sel.el === el) startEdit(item, next, at, hold); } // still what this press selected
  } finally { if (live) liveHolds--; if (hold) letGo(hold); }
}

// ── A screen shown as its picture, gone into (canvas-next-specs.md §3.1, B7 corrected; ux, 2026-12-19) ──
// Below LIVE_Z or off screen a screen shows its picture (canvas.settle). A press, a double-click or Enter on it draws it live at
// once, whatever the zoom, and it stays live while it or a layer in it is selected: canvas.keepLive keeps it out of the picture
// swap. It goes back to its picture at the next settle after the selection leaves it. No motion: a redraw, not a move (F8). The
// view doesn't move or zoom.
let liveItem = null, liveHolds = 0; // the screen gone into; acts on it still running (each holds it live until it ends)
canvas.keepLive = (it) => it === liveItem && (liveHolds > 0 || state.sel?.item === it || !!state.multi?.some((m) => m.item === it));
/** Hold a screen live from now (until liveHolds is given back), drawn live at once. */
function holdLive(item) {
  liveItem = item; liveHolds++;
  canvas.settle();
  return true;
}
/** Enter on a screen shown as its picture, or on a layer of one: drawn live, and once its frame answers Enter acts as on a live
 *  screen (C4). A frame that doesn't answer: SILENT_ONE, nothing selected inside. */
async function enterLive(item) {
  holdLive(item);
  try {
    const answer = await hitTest(item.frame, 0, 0, true);
    if (state.sel?.item !== item) return; // the designer chose something else meanwhile
    if (!answer) return void notify(SILENT_ONE);
    if (!item.bitmap) selectInside();
  } finally { liveHolds--; }
}

// ── The layer boxes kept for a screen shown as its picture (canvas-next-specs.md §3.2, C1 after §3.1; ux, 2026-12-19) ──
// A press on a picture selects the layer under it (§3.1), so a hover there must outline that same layer (C1) without drawing
// the screen live, which is the cost the picture swap exists to avoid. Every screen's layer boxes are measured from its own
// frame, which is laid out even while it shows its picture (its document is only hidden; see measureLinks), once per drawing
// of its document (a load: an open, an edit, a re-read, a size or a theme), in idle time, one screen at a time, so the canvas
// stays responsive (coordinator, 2026-12-19: no screen is ever left unmeasured). Reading only (C8); page memory only (D3).
// They are good while the screen's layer tree and size are the ones measured: an edit, a re-read, a size or a theme change
// makes new ones. A hover over a picture takes C2's level and C3's pass-through from them (targetAt, with wrappersOf's own
// kept answer); before a screen's boxes are in, it draws no outline, never the whole screen, and that screen is measured
// first. A press still draws the screen live and asks it (§3.1); the live answer wins, and a difference is counted.
const keptBoxes = new WeakMap(); // frame → { layers, size, boxes: Map(layer element → { x, y, width, height } in frame px, or null: not drawn) }
const boxStats = (window.__boxStats = { measured: 0, ms: [], waits: [], miss: 0, presses: 0, count: {}, names: {} }); // for the checks and the H4 measure: per screen, its time and its boxes; hovers that waited; presses that disagreed
// Each frame is counted by an id of its own (frame.boxId), its title beside it (names): titles repeat (a file's screens under one
// name; suite55's 40 screens had 7), and an unmeasured screen must not hide behind a measured one of the same name.
let boxIds = 0;
const boxQueue = new Set(); // frames to measure, the first first
let boxRunning = false, boxWait = null; // a hover waiting for a screen's boxes: { frame, args, seq, t0 }
const boxTries = new WeakMap(); // frame → tries since its last drawing whose layer tree changed while it was measured
// WebKit (the Mac app) has no requestIdleCallback: a short wait stands in for it.
const whenIdle = (f) => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 1000 }) : setTimeout(f, 50));
const sizeOf = (item) => `${item.w}x${item.h}`;
/** A screen's kept boxes, while they are of its layer tree, size and C3 answer; else null. */
function boxesOf(item) {
  const k = keptBoxes.get(item.frame), layers = layersOf(item.frame.screen);
  return k && k.layers === layers && k.size === sizeOf(item) && (!k.boxes.size || wrapCache.get(layers)?.key === k.size) ? k : null; // no layers: nothing for C3 to keep
}
/** What a point of a picture is over, from its kept boxes, as hitTest's chain (innermost first): the deepest layer whose box
 *  holds the point, the later in the markup on a tie; [] over its blank; null when its boxes aren't known. */
function keptChain(item, x, y) {
  const k = boxesOf(item), screen = item.frame.screen;
  if (!k) return null;
  let best = null, depth = -1;
  for (const [el, r] of k.boxes) {
    if (!r || !(r.width > 0 && r.height > 0) || x < r.x || x > r.x + r.width || y < r.y || y > r.y + r.height) continue;
    let d = 0;
    for (let p = parentOf(screen, el); p; p = parentOf(screen, p)) d++;
    if (d >= depth) { depth = d; best = el; }
  }
  return best ? [best] : [];
}
const keptBox = (item, el) => boxesOf(item)?.boxes.get(el) || null;
/** Measure a frame's boxes on every drawing of its document, and now. */
function watchBoxes(frame) {
  if (!frame.iframe) return;
  if (!frame.boxesWatched) { frame.boxesWatched = true; frame.iframe.addEventListener("load", () => { boxTries.delete(frame); queueBoxes(frame); }); }
  queueBoxes(frame);
}
function queueBoxes(frame, first = false) {
  if (first) { const rest = [...boxQueue].filter((f) => f !== frame); boxQueue.clear(); boxQueue.add(frame); for (const f of rest) boxQueue.add(f); } else boxQueue.add(frame);
  if (!boxRunning) { boxRunning = true; whenIdle(nextBoxes); }
}
// Several screens a turn, measured together (each one's question is answered in its own frame; here each turn only posts and
// files the answers: 2–3 ms a screen in suite56), the screen pointed at first, then those on the stage, then the rest in order.
// suite56: one screen a turn left the last screens of a 40-screen file unmeasured for 655 ms after open in Chromium and 2,226 ms
// in WebKit (its 50 ms timer), while a hover over their pictures showed nothing and a press selected (C1).
const BOX_BATCH = 6;
/** Whether a frame's screen is on the stage now (canvas.settle's own test). */
function onStage(frame) {
  try {
    const it = canvas.items.find((i) => i.frame === frame), { w, h } = canvas.size, { x, y, z } = canvas.view;
    if (!it) return false;
    const l = x + it.x * z, t = y + it.y * z;
    return !(l > w || t > h || l + it.w * z < 0 || t + it.h * z < 0);
  } catch { return false; } // the stage can't be read: the queue's own order
}
async function nextBoxes() {
  if (!boxQueue.size) { boxRunning = false; return; }
  // Whatever one screen's turn does, even a throw, the others go on, and so does the queue (suite54: a stopped queue left every
  // screen after it unmeasured for good, and a hover over their pictures never outlined: C1).
  try {
    const all = [...boxQueue], head = boxWait && all[0] === boxWait.frame ? [all[0]] : [];
    const rest = all.filter((f) => !head.includes(f)), shown = rest.filter(onStage);
    const batch = [...head, ...shown, ...rest.filter((f) => !shown.includes(f))].slice(0, BOX_BATCH);
    for (const f of batch) boxQueue.delete(f);
    await Promise.all(batch.map(boxTurn));
  } finally { whenIdle(nextBoxes); }
}
async function boxTurn(frame) {
  try {
    const item = canvas.items.find((it) => it.frame === frame && !it.held);
    // A frame not in the page yet, or covered (stuck), can't answer: its load queues it again.
    let got = !!item && (boxesOf(item) ? true : frame.iframe?.isConnected && !frame.stuck ? await measureBoxes(item) : false);
    // Its layer tree changed while it was measured (a design system's parts read after a drawing; an edit): measured again
    // at once, up to 3 more times, then left for its next drawing, so nothing loops (suite54).
    if (got === "changed") { const n = (boxTries.get(frame) || 0) + 1; boxTries.set(frame, n); if (n <= 3) queueBoxes(frame); got = false; } else if (got) boxTries.delete(frame);
    const w = boxWait;
    if (w?.frame === frame && got) { boxWait = null; boxStats.waits.push(Math.round(performance.now() - w.t0)); if (w.seq === hoverSeq) onHover(...w.args); }
  } catch { /* this screen waits for its next drawing, or its next turn */ }
}
/** Every layer's box, read from the frame in one question, with C3's pass-through kept beside it (wrappersOf). */
async function measureBoxes(item) {
  const t0 = performance.now(), screen = item.frame.screen, layers = layersOf(screen), size = sizeOf(item), els = [];
  const walk = (list) => { for (const l of list) { els.push(l.el); walk(l.children); } };
  walk(layers);
  const rects = await rectsOf(item.frame, els);
  if (layersOf(screen) !== layers) return "changed"; // its tree was rebuilt meanwhile: nextBoxes measures it again
  if (els.length && rects.every((r) => !r)) return false; // not drawn yet: its load queues it again
  // A screen with no layers has nothing to pass through, and wrappersOf keeps no answer for it: it is measured all the same
  // (0 boxes), so a hover over its picture finds its blank and outlines it whole, as a press selects it whole (suite54).
  if (els.length) await wrappersOf(item);
  if (layersOf(screen) !== layers) return "changed";
  if (els.length && wrapCache.get(layers)?.key !== size) return false;
  keptBoxes.set(item.frame, { layers, size, boxes: new Map(els.map((el, i) => [el, rects[i]])) });
  boxStats.measured++; boxStats.ms.push(Math.round(performance.now() - t0)); item.frame.boxId ||= ++boxIds; boxStats.count[item.frame.boxId] = els.length; boxStats.names[item.frame.boxId] = item.frame.iframe.title;
  return true;
}
/** A hover over a picture whose boxes aren't in: that screen is measured first, and the hover taken again once they are. */
function waitBoxes(frame, args, seq) {
  if (boxWait?.frame !== frame) boxWait = { frame, args, seq, t0: performance.now() }; else Object.assign(boxWait, { args, seq });
  queueBoxes(frame, true);
}

// ── A text edited on the canvas (owner, 2026-12-05; item-text-edit.md, spec-text-edit.md) ──────────────────────────────────
// A double-click on a selected text, or Enter with one selected, edits it where it is drawn: the frame's own copy takes the typing
// (frames.js), so the design system's font, size, colour and wrapping hold, and the screen reflows as it is typed. Its content
// comes back on each change. The editing ends with Esc (the text stays selected), a press anywhere else, a key of Baker's that
// acts on the file, or anything that changes the screen; it is then one edit, as any other: one undo step (none when nothing
// changed), followed into the states that had the same text, a "By hand" note for the model. Only its words and line breaks
// are written into the source: what else is inside it (b, em, a; an icon, a layer) is the same element, with its attributes.
let typing = null; // { item, screen, el, nodes, nbsp }
// Keys typed as an editing opens (qa, 2026-12-07; "nothing typed may be lost"). A text's editing opens a moment after what
// starts it: a press that ends another editing (its frame is drawn again first), a double-click, Enter. Meanwhile the keyboard
// is still Baker's: what is typed would act as canvas keys (C5) or be lost. So from what starts it, every key is held here as
// it was pressed (a character, Enter, Backspace, Delete, the arrows, Home, End, Esc; ⇧ and ⌥ with them), and the frame is
// given them, in order, with the editing. A key that still reaches the page after that (the keyboard on its way to the frame)
// is passed on in order (typeText), and the frame keeps what it gets itself until those are in (frames.js, "took"). When
// nothing is edited after all, what was held is pressed here, as it would have been. Keys in a field are not held, nor keys
// with ⌘ or Ctrl, but those a text being edited gives a meaning to (frames.js, KEYS and CMD_HELD: Baker's that end an editing,
// ⌘S, ⌘E, ⌘K; select all, undo and redo, the ⌘ arrows and deletions; those that do nothing in a text): they go the same way, so
// each acts after every key typed before it (qa under load, 2026-12-08). A paste is held as its text. A press opens a hold of
// its own (onPick): what is typed after it is never given to an editing opened before it. Keys that reached a frame with no
// editing were typed before any the page holds since (Chrome runs each frame in a process of its own and sends it keys until it
// learns that a press took the keyboard back): they go first (strayKeys; qa, 2026-12-08, "BC" as "CB").
let held = null; // the latest hold, { keys: [{ k, c, s, a, n, t }], frame, edit, stray } from what starts an editing; with frame, until that editing ends
const holdKeys = (at = null) => (held = { keys: [], frame: null, edit: null, stray: 0, at }); // at: the time of the press that opened it
// The time of the latest press, on the clock every document shares (the probe stamps its keys on it): a key that reaches the page
// from a frame after a press, but was typed before it, is the text's being edited then (onStrayKeys; suite74, panel :124).
let lastPress = null;
addEventListener("pointerdown", (e) => { lastPress = e.timeStamp + performance.timeOrigin; }, true);
const CMD_KEYS = ["KeyS", "KeyE", "KeyK", "KeyA", "KeyZ", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Backspace", "Delete", "KeyD", "BracketLeft", "BracketRight", "KeyB", "KeyI", "KeyU"];
/** A held key pressed in the page, as it would have been (a paste's text: nothing, the canvas takes none). */
function pressHere({ k, c, s, a, n }) {
  if (k === "text") return;
  (document.activeElement || document.body).dispatchEvent(new KeyboardEvent("keydown", k === "cmd" ? { key: n || c.replace(/^Key/, "").toLowerCase(), code: c, metaKey: true, shiftKey: s, bubbles: true, cancelable: true } : { key: k, code: c, shiftKey: s, altKey: a, bubbles: true, cancelable: true }));
}
/** The hold of something that edited nothing after all: its keys are pressed in the page, as they would have been. */
function letGo(hold) {
  if (hold.edit) return; // it went to an editing (which ends it)
  if (held === hold) held = null;
  for (const key of hold.keys) pressHere(key);
}
const HELD_KEYS = new Set(["Enter", "Backspace", "Delete", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "Escape"]);
const holding = (e) => !!held && e.isTrusted && (e.target === catchEl || !e.target.closest?.("input, textarea, select, [contenteditable]"));
const holdKey = (key) => { if (held.frame) { typeText(held.frame, [key]); held.edit?.given?.push(key); } else held.keys.push(key); };
// The catch field (ime-catch.js): focused while a text's editing waits for its frame, so an input method composes there; its
// word joins the hold. Baker's own, never in a screen.
const catchEl = h("textarea", { id: "ime-catch", tabindex: "-1", "aria-label": "Text", autocomplete: "off", autocorrect: "off", autocapitalize: "off", spellcheck: "false" });
document.body.append(catchEl);
const ime = imeCatch(catchEl, { hold: (k) => { if (held) holdKey(k); }, give: (f) => { if (held?.frame === f) giveKeyboard(f); }, esc: () => { if (held) holdKey({ k: "Escape", c: "Escape", s: false, a: false }); } });
/** The catch field at the text's caret point on the canvas (the press, or the text's start for Enter), named as Layers names it. */
function catchFor(item, t, at) {
  const r = canvas.stage.getBoundingClientRect(), v = canvas.view, rect = state.sel?.el === t ? state.sel.rect : null;
  const px = at?.x ?? rect?.x ?? 0, py = at?.y ?? rect?.y ?? 0;
  ime.open(Math.min(innerWidth - 2, Math.max(0, r.left + (item.x + px) * v.z + v.x)), Math.min(innerHeight - 2, Math.max(0, r.top + (item.y + py) * v.z + v.y)), findLayer(layersOf(item.frame.screen), t)?.name || "Text");
}
addEventListener("keydown", (e) => {
  if (!holding(e) || e.isComposing || e.keyCode === 229) return;
  const cmd = (e.metaKey || e.ctrlKey) && !e.altKey && CMD_KEYS.includes(e.code);
  if ((e.metaKey || e.ctrlKey) && !cmd) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!cmd && !HELD_KEYS.has(e.key) && [...e.key].length !== 1) return; // Tab and the like: nothing, as in a text being edited
  holdKey(cmd ? { k: "cmd", c: e.code, s: e.shiftKey, n: e.key } : { k: e.key, c: e.code, s: e.shiftKey, a: e.altKey });
}, true);
addEventListener("paste", (e) => {
  if (!holding(e)) return;
  const t = e.clipboardData?.getData("text/plain") || "";
  e.preventDefault(); e.stopImmediatePropagation();
  if (t) holdKey({ k: "text", t });
}, true);
/** Keys for the press's hold: kept until it has a frame (before what it holds, as strays), or given to the frame it has.
 *  Nothing opening: they were typed for a text no longer edited (its frame kept the keyboard after a change ended the
 *  editing). Never Baker's keys: a Backspace meant for the text would delete the layer. As before, nothing is done. */
function strayInto(keys) {
  if (held && !held.frame) { held.keys.splice(held.stray, 0, ...keys); held.stray += keys.length; }
  else if (held) typeText(held.frame, keys);
}
onStrayKeys((frame, keys) => {
  // Typed before the press that opened the newest hold, in the frame of the text still edited: that text's, given to it before
  // the press ends it (its "type" goes ahead of the press's "finish"). Not the next text's (“Cz1234” for “Sâxyz”, suite74). Once
  // its "finish" is sent, a "type" would come after it: such keys are kept for that text (late), and the frame, ending, asks
  // for them first (onFinishing). What it never confirms is dealt with when the text is written (commitEdit, keysLeft).
  const at = held?.at, mine = Number.isFinite(at) && typing && typing.item.frame === frame && held.edit !== typing ? keys.filter((k) => k.at <= at) : [];
  if (mine.length) { if (typing.finishing) (typing.late ||= []).push(...mine); else typeText(frame, mine); keys = keys.filter((k) => !mine.includes(k)); if (!keys.length) return; }
  strayInto(keys);
});
// The frame of the text being ended asks for the keys kept for it ("finishing"): given once, in the order they came. They stay
// the page's (handed) until the frame's last word says how many it took (heard); the frame answered, so the wait starts again.
onFinishing((frame) => {
  const t = typing;
  if (!t || t.item.frame !== frame) return [];
  clearTimeout(t.timer); waitAwake(t, () => { if (typing === t) commitEdit(); }, 1000);
  const keys = (t.late || []).splice(0);
  (t.handed ||= []).push(...keys);
  return keys;
});
/** Why a double-click or Enter can't go into a screen while editing: a held one, a stuck one (canvas-next-specs.md §3, B7, C1,
 *  C2); "" otherwise, also in a mode for looking and in Comments, which say nothing (C9). */
const insideWhy = (item) => (!item || looking() || state.view !== "editor" || state.ui === "comments" || focus ? ""
  : item.held ? "Take the code out to work on this screen." : item.frame?.stuck ? "Press Show again to work on this screen." : "");
const canType = (item) => !looking() && state.view === "editor" && state.ui !== "comments" && !focus && !!item && !item.frame?.unloaded && !item.held && !item.frame.stuck; // a screen shown as its picture goes in: its press drew it live (§3.1)
/** What inside a text stays as it is while it is edited: whatever is not part of its words (an icon, a layer, an instance). */
function keptIn(t) {
  const out = [], walk = (el) => { for (const c of el.children) { if (c.localName === "br") continue; if (partOfText(c)) walk(c); else out.push(c); } };
  walk(t);
  return out;
}
/** The text el is (or is in) that can be edited here, or null. A text in an instance with formatting inside is the
 *  component's (D2): refused, and said so when asked by the designer (say). */
function editable(item, el, say = false) {
  const screen = item.frame.screen, t = el && screen.doc.contains(el) ? textOf(el) : null;
  if (!t || (t.hasAttribute(INSTANCE) && formOf(t) !== "layer") || layerEl(screen, t) !== t) return null; // an instance that is one text, in the layer form, edits its words: its own text override
  const wrap = t.closest(`[${INSTANCE}]`);
  if (wrap && !onlyText(t)) { if (say) notify(`This text has formatting inside. Change it on ${wrap.getAttribute(INSTANCE)}.`); return null; }
  return t;
}
/** Start editing a text: the caret at a point of the frame (frame px), or, with none, all its words selected. hold: the keys
 *  held since what started it (holdKeys); with none, they are held from now. */
function startEdit(item, el, at = null, hold = null) {
  const t = canType(item) && editable(item, el, true);
  if (!t) return false;
  if (typing) commitEdit();
  if (state.sel?.item !== item || state.sel?.el !== t || state.multi?.length) select(item, t);
  // words: as editing began, to name it if it is lost (lostText); given: the keys the page gave its frame.
  const mine = (typing = { item, screen: item.frame.screen, el: t, nodes: null, nbsp: t.textContent.includes("\u00a0"), words: allWords(t), given: [] });
  const keys = hold || holdKeys();
  keys.edit = mine;
  // The frame is given the keys held so far with the editing, and the keyboard with it, as soon as it is drawn (an input
  // method composes only in a focused text: Telex, 2026-12-07). Keys that reach the page meanwhile go after them (typeText).
  // Not the keyboard when a press came after what started it: what is typed now is that press's (onPick).
  if (!editText(item.frame, t, keptIn(t), at, (m) => heard(mine, m), () => { keys.frame = item.frame; if (held === keys) keys.handing = true; const k = keys.keys.splice(0); mine.given.push(...k); return k; })) { typing = null; keys.edit = null; return false; }
  canvas.editing = { item }; canvas.draw();
  // The keyboard waits in the catch field until the frame has the text open (its first word, heard): before, its document has
  // no text field focused, and an input method there gives raw keys (ux ruling (a)).
  if (held === keys) catchFor(item, t, at);
  return true;
}
/** What the frame says of the text being edited: its content and box as typed; Esc or a key of Baker's pressed in it. */
function heard(t, m) {
  if (typing !== t) return;
  if (held?.edit === t && held.handing) { held.handing = false; ime.handOver(t.item.frame); } // the text is open there: its keyboard
  if (m.nodes) t.nodes = m.nodes;
  if (m.rect && state.sel?.el === t.el && state.sel.item === t.item) { state.sel.rect = m.rect; canvas.draw(); }
  if (m.done) {
    if (t.handed) t.handed.splice(0, Number.isInteger(m.late) ? m.late : 0); // what its frame took of the keys handed to it
    commitEdit(true);
    if (document.activeElement === t.item.frame.iframe) t.item.frame.iframe.blur(); // the keyboard back with Baker
  }
  // The key as if pressed here: Save, Share, Export and the prompt after the text is written; the chrome, Copy link and
  // zoom while it is still edited.
  if (m.key) document.body.dispatchEvent(new KeyboardEvent("keydown", { code: m.key.code, key: { Equal: m.key.shift ? "+" : "=", Minus: "-", Digit0: "0", Backslash: "\\" }[m.key.code] || m.key.code.slice(3).toLowerCase(), metaKey: true, shiftKey: m.key.shift, bubbles: true, cancelable: true }));
}
/** End the editing: what was typed is written as one edit. Returns its redraw, or null when nothing changed. */
function commitEdit(answered = false) { // answered: by the frame's last word (heard)
  const t = typing;
  if (!t) return null;
  const open = ime.shut(); // a word still being composed in the catch field
  if (open && !answered) (t.handed ||= []).push({ k: "text", t: open }); // ended with no press (a redraw, a leave): it reached no text, so it is said with Copy (keysLeft), never lost; after the frame's last word (an Esc) it was cancelled
  typing = null; canvas.editing = null; $("stage").classList.remove("typing");
  if (held?.edit === t) held = null; // the keys of the editing that ended
  stopText(t.item.frame);
  canvas.draw();
  const gone = !t.screen.doc.contains(t.el);
  const redraw = !t.nodes || gone ? null : edit(t.screen, t.el, `${findLayer(layersOf(t.screen), t.el)?.name || "Text"} text`, () => writeText(t), null, "keep") || null;
  const left = keysLeft(t, answered, gone || !t.nodes);
  if (gone || !t.nodes) lostText(t, gone, left);
  t.finished?.({ redraw });
  return redraw;
}
/** Keys kept for a text that ended: handed to its frame and not taken, then never handed. With the frame's last word (answered),
 *  what it didn't take (after an Esc among them) goes into the press's hold, as before. Without it, nothing confirms what the
 *  frame typed, so they go into neither text and are said, with Copy (ux's ruling (b), canvas-unconfirmed-keys-ruling.md, F6). */
function keysLeft(t, answered, lost = false) { // lost: lostText says them, with its own (returned)
  const left = [...(t.handed?.splice(0) || []), ...(t.late?.splice(0) || [])];
  if (!left.length) return [];
  if (answered) strayInto(left); else if (lost) return left; else missedKeys(t, left);
  return [];
}
const MISSED = {
  typed: (words, typed) => `What you typed last didn’t reach “${words}”: “${typed}”.`,
  none: (words) => `Your last keys didn’t reach “${words}”, so nothing was typed there.`,
  copied: "Copied.",
  notCopied: "It couldn’t be copied. Type it again where it belongs.",
};
/** Said at once, every time (not one of F6's once-per-kind refusals): {words}, the text's words as Layers shows them, up to 24
 *  characters; {typed}, the keys that type something, in order, as their values (an input method's text included, its raw keys
 *  for a composition: a named limit), up to 40. Each cut ends in “…”, the whole in the tooltip (V2). Copy writes nothing, moves
 *  no focus (the toast gives it back where it came from) and adds no undo step. */
function missedKeys(t, keys) {
  const cut = (v, n) => { const ch = [...v]; return ch.length > n ? `${ch.slice(0, n).join("")}…` : v; };
  const whole = allWords(t.el) || findLayer(layersOf(t.screen), t.el)?.name || "Text";
  const typed = keys.map((k) => (k.k === "text" ? (typeof k.t === "string" ? k.t : "") : k.k !== "cmd" && [...k.k].length === 1 ? k.k : "")).join("");
  const words = cut(whole, 24);
  if (!typed) { const full = MISSED.none(whole), said = MISSED.none(words); return notify(said, null, null, said === full ? "" : full); }
  const full = MISSED.typed(whole, typed), said = MISSED.typed(words, cut(typed, 40));
  notify(said, null, { label: "Copy", run: async () => { notify((await copyText(typed)) ? MISSED.copied : MISSED.notCopied); keepTyping(); } }, said === full ? "" : full);
}
const TEXT_LOST = {
  gone: (words) => `What you typed in “${words}” couldn’t be kept: that text is no longer on the screen.`,
  none: (words) => `What you typed in “${words}” didn’t reach it, so nothing changed there.`,
  copied: "Copied.",
  notCopied: "It couldn’t be copied. Type it again where it belongs.",
};
/** A text that ended with nothing written: no longer on the screen (gone), or its frame never reported. No ordinary path leads
 *  here (every redraw, rewrite and re-read writes the text first); said as (b) is, writing nothing and adding no step (ux's
 *  rulings on b3ec699, C7, F6). {words}: its words as editing began, 24 characters, or its layer name. Gone: said only when its
 *  frame reported words other than those, and Copy gives them. Never reported: Copy when the keys the page gave it type
 *  something. */
function lostText(t, gone, extra = []) { // extra: keys never confirmed (keysLeft), offered after what was typed in it
  const cut = (v, n) => { const ch = [...v]; return ch.length > n ? `${ch.slice(0, n).join("")}…` : v; };
  const flat = (list) => (Array.isArray(list) ? list : []).map((n) => (typeof n === "string" ? n : n && "b" in n ? " " : n && Array.isArray(n.c) ? flat(n.c) : "")).join("");
  const whole = t.words || findLayer(layersOf(t.screen), t.el)?.name || "Text", words = cut(whole, 24);
  const typed = gone ? flat(t.nodes).replace(/\s+/g, " ").trim()
    : (t.given || []).map((k) => (k.k === "text" ? (typeof k.t === "string" ? k.t : "") : k.k !== "cmd" && [...k.k].length === 1 ? k.k : "")).join("");
  if (gone && typed === (t.words || "")) { if (extra.length) missedKeys(t, extra); return; } // nothing typed in it: only (b)'s keys
  // Copy gives everything not kept, in typing order: what was typed in it, then the keys never confirmed (one toast, not two).
  const all = typed + extra.map((k) => (k.k === "text" ? (typeof k.t === "string" ? k.t : "") : k.k !== "cmd" && [...k.k].length === 1 ? k.k : "")).join("");
  const full = (gone ? TEXT_LOST.gone : TEXT_LOST.none)(whole), said = (gone ? TEXT_LOST.gone : TEXT_LOST.none)(words);
  notify(said, null, all ? { label: "Copy", run: async () => { notify((await copyText(all)) ? TEXT_LOST.copied : TEXT_LOST.notCopied); keepTyping(); } } : null, said === full ? "" : full);
}
/** The keyboard back to the text being edited, if a Copy took it (copyText's stand-in field, when the clipboard is refused). */
function keepTyping() {
  const f = typing?.item.frame.iframe;
  if (f?.isConnected && document.activeElement !== f) f.focus();
}
/** fn after ms of the page's own time, its timer on t.timer: one that runs late because the page was busy (a frame's answer
 *  waiting behind it) starts again, at most 5 times (the coordinator, 2026-12-20: the page alone decides, on its own clock). */
function waitAwake(t, fn, ms, tries = 5) {
  const due = performance.now() + ms;
  t.timer = setTimeout(() => { if (tries > 0 && performance.now() - due > 250) waitAwake(t, fn, ms, tries - 1); else fn(); }, ms);
}
/** End the editing once the frame has typed every key it holds or was given: keys typed just before a press elsewhere may still
 *  be on their way to it, or kept there until the shell's "flush" (qa under load, 2026-12-08: a letter lost). It is asked for
 *  its last word, then the text is written (commitEdit), whichever way the editing ends meanwhile. Resolves to { redraw }.
 *  A frame that does not answer within 1 s has what it said last written. */
function finishEdit(at = null) { // at: the time of the press that ends it
  const t = typing;
  if (!t) return Promise.resolve({ redraw: null });
  t.finishing ||= new Promise((resolve) => {
    t.finished = resolve;
    waitAwake(t, () => { if (typing === t) commitEdit(); }, 1000);
    if (held?.edit === t) ime.shut(true); // a word being composed in the catch field is the text's, ahead of its finish
    finishText(t.item.frame, at);
  });
  return t.finishing;
}
/** The text's content as typed, into its source: words and line breaks; the elements it had, the same ones; those kept, kept. */
function writeText(t) {
  const { screen, el } = t, doc = screen.doc, used = new Set(), kept = new Set(keptIn(el));
  // Where each kept element is, before the words change: by the elements beside it, and in characters.
  const was = new Map([...kept].map((k) => { const r = doc.createRange(); r.setStart(el, 0); r.setEndBefore(k); return [k, { prev: k.previousElementSibling, next: k.nextElementSibling, at: r.toString().length }]; }));
  // Typed at the end of a line or after a space, a space is a no-break one; the text had none, so none is written.
  const words = (v) => (t.nbsp ? v : v.replace(/\u00a0/g, " "));
  const own = (id) => { const n = id && screen.byId.get(id); if (!n || n === el || !el.contains(n) || used.has(n)) return null; used.add(n); return n; };
  const make = (list) => list.flatMap((n) => {
    if (typeof n === "string") return n ? [doc.createTextNode(words(n))] : [];
    if ("m" in n) return [doc.createComment(n.m)];
    if ("b" in n) { const br = own(n.b); return [br?.localName === "br" ? br : doc.createElement("br")]; }
    if ("k" in n) { const k = own(n.k); return k && kept.has(k) ? [k] : []; }
    const e = own(n.e);
    if (!e) return make(n.c); // not one of its elements: its words only
    if (kept.has(e)) return [e];
    e.replaceChildren(...make(n.c));
    return [e];
  });
  let next = make(t.nodes);
  // Emptied, the browser leaves a line break to hold the caret: the text is kept, empty (D4).
  if (next.every((n) => (n.nodeType === 3 && !n.data.trim()) || (n.nodeType === 1 && n.localName === "br" && !n.parentNode))) next = [];
  el.replaceChildren(...next);
  // Never lost, never moved (ux review, 2026-12-05): one the frame did not send back is put back where it was, beside the
  // element it was beside, else at the same count of characters; not at the end.
  for (const k of [...kept].filter((k) => !used.has(k)).sort((a, b) => was.get(a).at - was.get(b).at)) {
    const w = was.get(k);
    if (w.next && el.contains(w.next)) w.next.before(k);
    else if (w.prev && el.contains(w.prev)) w.prev.after(k);
    else putAtChars(el, k, w.at);
  }
}
/** Put node k into el at a count of characters of its words (a text node split there), or at its end past them. */
function putAtChars(el, k, n) {
  const walk = el.ownerDocument.createTreeWalker(el, 4 /* text */);
  let seen = 0;
  for (let t = walk.nextNode(); t; t = walk.nextNode()) {
    if (seen + t.data.length >= n) { const at = n - seen; if (at <= 0) t.before(k); else if (at >= t.data.length) t.after(k); else t.splitText(at).before(k); return; }
    seen += t.data.length;
  }
  el.append(k);
}
/** A double-click on a screen (owner, 2026-12-07, dblclick-spec.md): its presses select as presses do; then a text that was
 *  selected before its first press is edited, the caret where it was clicked; else it goes one level in, from what is
 *  selected to its layer under the pointer (a layer that only wraps the screen passed), and a text reached so is only
 *  selected. ⌘ held: the presses took the innermost layer, and nothing more is done; ⇧ held: the presses add or take out.
 *  Every second press of a run is one (the canvas), so a fast double-double-click goes two levels; it acts in turn with the
 *  presses (inTurn), after its two. */
function onDouble(item, x, y, inner = false, shift = false) {
  if (shift || typing) return;
  if (unloadedHere(item)) return void tellUnloaded(item); // not loaded: its presses selected it whole; said once (§1)
  if (!canType(item)) return void (insideWhy(item) && notify(insideWhy(item))); // a held or stuck screen says why (§3, B7)
  const hold = holdKeys(); // it may edit a text: keys typed from here are held for it
  return inTurn(async () => { try { await doubleNow(item, x, y, inner, hold); } finally { letGo(hold); } });
}
async function doubleNow(item, x, y, inner, hold) {
  const from = pressedFrom[0], sel = state.sel;
  if (typing || !canType(item) || sel?.item !== item || !sel.el || state.multi?.length > 1) return;
  if (from?.item === item && from.el === sel.el && isDrawn(sel.el) && textOf(sel.el) === sel.el) return void drawnText(sel.el); // a drawn text is never edited (C10, C15 §3); a drawn part with parts inside goes one level in, as any layer
  if (from?.item === item && from.el === sel.el && textOf(sel.el) === sel.el) return void startEdit(item, sel.el, { x, y }, hold);
  if (inner) return;
  const screen = item.frame.screen, layers = layersOf(screen), [chain, pass] = await Promise.all([hitTest(item.frame, x, y), wrappersOf(item)]);
  if (state.sel !== sel || typing) return;
  const path = [];
  for (let p = chain.find((e) => findLayer(layers, e)) || null; p; p = parentOf(screen, p)) path.unshift(p);
  const at = path.indexOf(sel.el), next = at < 0 ? null : path.slice(at + 1).find((e) => !pass.has(e));
  if (next) select(item, next);
}
/** A press, a double or triple press, or a drag on the text being edited: where the caret goes, or what is selected. */
function onTextPress(item, x, y, how) {
  if (typing?.item === item) { item.frame.iframe.focus(); caretText(item.frame, how, x, y); }
}
// A press anywhere but on a screen ends the editing first (on a screen, the canvas or onPick does), so a control pressed acts
// on the text as written. A press of the middle button pans: the editing goes on.
addEventListener("pointerdown", (e) => {
  if (!typing) return;
  if (e.target.closest?.("#toast")) return; // the toast's Copy acts on its own words: the text goes on (suite75, panel :128)
  const stage = $("stage"), on = stage.contains(e.target);
  if (on && e.button === 1) return;
  // Mid-composition in the catch field, the press commits the word as composed so far, as a native field does (the coordinator,
  // 2026-12-20): into the text's own hold before the press makes its own, and the frame types it before its finish.
  const word = held?.edit === typing && ime.composing() && ime.shut(true);
  if (on) { const r = stage.getBoundingClientRect(); if (e.button === 0 && canvas.itemAt(e.clientX - r.left, e.clientY - r.top)) return; }
  if (word) finishEdit(); // its last word confirms the word, then the text is written
  else commitEdit();
}, true);

/** The component's frame, selected on its page. */
function openComponent(master) {
  const page = state.pages.find((p) => filesOf(p).has(master.file));
  if (page && page.id !== state.page) showPage(page.id);
  const item = canvas.items.find((it) => it.frame.screen === master);
  if (item) { select(item); canvas.focus(item); }
  else notify(`Can’t find ${frameOf(master.file)?.component || nameOf(master.file).label}’s frame in this file.`); // canvas-next-specs.md §3, B9
}
/** A frame's panel: its name and size, to change; Delete. */
function frameSection(f, item) {
  const field = (label, value, commit, attrs = {}) => { const input = h("input", { type: attrs.type || "text", value: String(value), "aria-label": label, ...attrs }); input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); input.blur(); } }); input.addEventListener("change", () => commit(input.value)); return input; };
  return h("section", { class: "frame-props" }, h("h2", {}, "Frame"),
    h("div", { class: "row" }, h("span", {}, "Name"), field("Frame name", f.name ?? "", (v) => (v.trim() ? frameEdit(f, { name: v.trim() }, `Rename frame “${f.name}” to “${v.trim()}”`) : renderRight()), { id: "frame-name-field", maxlength: "80" })),
    // A size that is empty, or not one the server takes (a whole number from 40 to 4000), shows again as it was.
    h("div", { class: "row" }, h("span", {}, "Size"), h("span", { class: "frame-wh" },
      field("Width", f.width, (v) => (typedNumber(v) ? frameEdit(f, { width: typedNumber(v).n, height: f.height }, `Frame “${f.name}” width`) : renderRight()), { type: "number", id: "frame-w-field", min: "40", max: "4000" }), h("span", {}, "×"),
      field("Height", f.height, (v) => (typedNumber(v) ? frameEdit(f, { width: f.width, height: typedNumber(v).n }, `Frame “${f.name}” height`) : renderRight()), { type: "number", id: "frame-h-field", min: "40", max: "4000" }))),
    item.frame.theme !== "default" && state.ds.themes && h("div", { class: "row" }, h("span", {}, "Theme"), h("span", {}, item.frame.theme)),
    ...(() => { // a component's frame, or one of its variant frames (§4.2, §4.4): its variant set's fields and Add variant
      const at = variantPlace(f), set = at?.set, own = set?.props[0].options.find((o) => o.frame === f.file);
      return [
        f.variant && at ? h("div", { class: "row" }, h("span", {}, "Component"), h("span", { title: SET_WORDS.componentTip(at.component) }, at.component)) // a variant frame is its component's, not one of its own
          : h("div", { class: "row" }, h("span", {}, "Component"), field("Component name", f.component || "", (v) => setComponent(f, v.trim()), { id: "frame-component-field", maxlength: "40", placeholder: "Not a component", spellcheck: "false" })),
        at && addsVariant(item) && h("div", { class: "row" }, h("span", {}), h("button", { type: "button", class: "quiet", id: "add-variant", onclick: () => addVariant(item) }, "Add variant")),
        set && h("div", { class: "row" }, h("span", {}, "Property"), field("Property", set.props[0].name, (v) => renameProperty(f, v), { id: "variant-property-field", spellcheck: "false" })),
        set && own && h("div", { class: "row" }, h("span", {}, "Value"), field("Value", own.value, (v) => renameVariant(f, v), { id: "variant-value-field", spellcheck: "false" })),
      ];
    })(),
    f.component && h("p", { class: "note" }, `${instancesOf(f.component)} ${instancesOf(f.component) === 1 ? "instance" : "instances"} in this file. A model asked to use ${f.component} puts an instance of it; when this frame is saved, every instance follows it.`),
    h("div", { class: "row" }, h("span", {}, "File"), h("span", {}, f.file)),
    h("div", { class: "actions" }, h("button", { type: "button", id: "frame-delete", class: "quiet danger", onclick: () => deleteFrame(item) }, "Delete frame")));
}

// ── Focus ───────────────────────────────────────────────────────────────────
// One screen or frame alone, live and to be used as on a device: taps, scrolling, its own script (owner, 2026-12-02, after
// Claude's design canvas). The canvas makes way for it; a bar holds Back and its name, Download, and Fit / Fill.
let focus = null; // { item, frame, el, fill }
// Focus is also where a file is played as a prototype (owner, 2026-12-03): a tap on a linked layer (data-go="<screen>", or a
// link to a screen's file) shows that screen in its place; "back" goes to the one before. Links are Baker's, written on the
// layer, so the screen's markup and look stay as they are. The bar has no ← of its own (owner, 2026-12-05: "remove it"):
// the way out is "‹ name" and Esc; the way back while playing is the prototype's own back link.
const screenByLink = (to) => state.screens.find((s) => s.file === `${to}.html`) || state.screens.find((s) => s.file.startsWith(`${to}--`)) || null;
const shownName = (screen) => canvas.items.find((i) => i.frame.screen === screen)?.name || nameOf(screen.file).label;
function openFocus(item) {
  if (focus) closeFocus();
  // The page's preview device, for the whole time focus is open: a screen reached by a tap, by back or on another page takes
  // the same size, as Figma's device is one for the whole presentation (proto-spec.md item 3, F). None: each screen at the
  // file's screen size, each frame at its own, as before.
  const device = previewOf(pageOfFile(item.frame.screen.file) || shownPage()), at = device ? `, at ${device.name} ${sizeText(device)}` : "";
  const fit = h("button", { type: "button", role: "radio", "aria-checked": "true", onclick: () => size(false) }, "Fit"), fill = h("button", { type: "button", role: "radio", "aria-checked": "false", onclick: () => size(true) }, "Fill");
  const title = h("span", {}), box = h("div", { class: "focus-frame" }), view = h("div", { class: "focus-view" }, box);
  const el = h("div", { id: "focus", role: "dialog", tabindex: "-1", "aria-label": `Focus: ${item.name}${at}` },
    h("div", { class: "focus-bar" },
      h("button", { type: "button", class: "quiet focus-back", id: "focus-back", title: "Back to the canvas (Esc)", onclick: closeFocus }, icon("chevron-left", { size: 14 }), title),
      h("span", { class: "spacer" }),
      // The size it is looked at, as quiet text: not a control and not a way out (C9). A long name ends in "…", the size kept (V2).
      device && h("span", { class: "focus-device", id: "focus-device", title: "Set on the Prototype tab, with nothing selected" }, h("span", {}, device.name), h("span", {}, ` · ${sizeText(device)}`)),
      ((why) => h("button", { type: "button", class: "quiet focus-act", id: "focus-download", title: why || "Download a picture of it", "aria-label": "Download a picture of it", ...(why && { "aria-disabled": "true" }), onclick: (e) => (heldPictureWhy(focus.item.frame.screen.file) ? undefined : downloadPicture(focus.item, e.currentTarget)) }, icon("download", { size: 16 })))(heldPictureWhy(item.frame.screen.file)), // off while the file has a held screen: why in its tooltip, a press does nothing, as the frame name's icon (#39 §6, F7; ux ruling 2026-12-15)
      h("div", { class: "segmented focus-size", role: "radiogroup", "aria-label": "Size" }, fit, fill)),
    view);
  document.body.append(el);
  let W = 0, H = 0;
  function size(toFill) {
    focus.fill = toFill; fit.setAttribute("aria-checked", String(!toFill)); fill.setAttribute("aria-checked", String(toFill));
    const r = view.getBoundingClientRect(), pad = 32, s = toFill ? (r.width - pad * 2) / W : Math.min((r.width - pad * 2) / W, (r.height - pad * 2) / H);
    box.style.width = W * s + "px"; box.style.height = H * s + "px";
    if (focus.frame) focus.frame.iframe.style.transform = `scale(${s})`; // a held screen has no frame: its card
    focus.s = s;
    view.classList.toggle("filled", toFill);
    unhint(); // the boxes were for the old size
  }
  // A missed tap shows where the screen's linked layers are (proto-spec-step1 §3-4): at once, then it fades out over 1000 ms on
  // --ease-fade, as Figma's; under reduced motion it stays 750 ms and goes, with no fade. Baker's own layer over the frame,
  // outside it: it takes no tap and writes nothing into the screen. It ends at once when its boxes would be wrong.
  let hints = null, hintTimer = 0;
  function unhint() { clearTimeout(hintTimer); hints?.remove(); hints = null; }
  function hint(boxes) {
    unhint();
    if (!boxes.length || !focus) return; // a screen with no links: nothing, as in Figma
    const px = (v) => Math.round(v * focus.s);
    hints = h("div", { class: "focus-hints", "aria-hidden": "true" }, ...boxes.map(([x, y, w, ht]) => {
      const l = px(x), t = px(y);
      return h("div", { style: `left:${l}px;top:${t}px;width:${px(x + w) - l}px;height:${px(y + ht) - t}px` });
    }));
    box.append(hints);
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!still) { getComputedStyle(hints).opacity; hints.classList.add("fading"); } // drawn at 1 first, then the fade starts
    hintTimer = setTimeout(unhint, still ? 750 : 1000);
  }
  // A press and release on the ground around the screen (not the bar), 5 px or less apart, is a miss too, as in Figma.
  let ground = null;
  view.addEventListener("pointerdown", (e) => { ground = e.target === view && e.isPrimary && e.button === 0 ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null; });
  view.addEventListener("pointerup", (e) => {
    const g = ground, frame = focus?.frame; ground = null;
    if (!g || !frame || e.target !== view || e.pointerId !== g.id || Math.round(Math.hypot(e.clientX - g.x, e.clientY - g.y)) > 5) return;
    linkBoxes(frame).then((b) => { if (b && focus?.frame === frame) hint(b); });
  });
  // One screen shown: its frame, at its own size (a frame's, or the file's screen size), playable. With a preview device, at
  // the device's width and height, a free-size frame too, and made with the device's root style as the canvas makes a frame
  // with the file's: laid out at that size, not a picture scaled (item 3, F; decision 3). The canvas's device is put back at
  // once, so its frames, their bitmaps and the arrows' boxes stay as they are (C8).
  function show(screen, onCanvas) {
    if (focus.frame) destroyFrame(focus.frame);
    unhint();
    if (screen.held) { // held (#39 §6, held-gaps §4): its card, centred, with no button and no links; the trail and the way out as for any screen
      const f = frameOf(screen.file);
      if (device) { W = device.width; H = device.height; } else { W = onCanvas?.w || f?.width || DEVICE.width; H = onCanvas?.h || f?.height || DEVICE.height; }
      box.replaceChildren(heldCard(screen.file, looking() ? "shared" : "focus"));
      focus.frame = null; focus.screen = screen;
      focus.item = onCanvas || canvas.items.find((i) => i.frame.screen === screen) || focus.item;
      title.textContent = shownName(screen); el.setAttribute("aria-label", `Focus: ${title.textContent}${at}`); $("focus-back").title = `${title.textContent}: back to the canvas (Esc)`;
      return void size(focus.fill);
    }
    if (device) useProfile(state.ds, device);
    let frame;
    try { frame = createFrame(screen, item.frame.theme); } finally { if (device) useProfile(state.ds, state.device); }
    frame.iframe.removeAttribute("scrolling"); // here it scrolls, as on a device
    const f = frameOf(screen.file);
    if (device) { W = device.width; H = device.height; } else { W = onCanvas?.w || f?.width || DEVICE.width; H = onCanvas?.h || f?.height || DEVICE.height; }
    Object.assign(frame.iframe.style, { width: W + "px", height: H + "px" });
    box.replaceChildren(frame.iframe);
    focus.frame = frame; focus.screen = screen;
    focus.item = onCanvas || canvas.items.find((i) => i.frame.screen === screen) || focus.item;
    title.textContent = shownName(screen); el.setAttribute("aria-label", `Focus: ${title.textContent}${at}`); $("focus-back").title = `${title.textContent}: back to the canvas (Esc)`; // the whole name, cut past half the bar
    // A miss in the frame: its move (frame px) at this scale is 5 window px or less, rounded (6 or more is a drag). A scroll
    // in the frame ends the hint.
    // Esc in the frame leaves focus, as on the bar.
    play(frame, go, {
      onMiss: (boxes, moved) => { if (focus?.frame === frame && Math.round(moved * focus.s) <= 5) hint(boxes); },
      onScrolled: () => { if (focus?.frame === frame) unhint(); },
      onEscape: () => { if (focus?.frame === frame) closeFocus(); },
    });
    size(focus.fill);
  }
  function go(to) {
    if (!focus) return;
    if (to === "back") { const back = focus.trail.pop(); if (back) show(back); return; }
    const next = linkScreen(to); // a held screen is gone to as any (held-gaps §4)
    if (!next) return notify(`This goes to “${to}”, which is not a screen in this file.`);
    if (next === focus.screen) return;
    focus.trail.push(focus.screen); show(next);
  }
  // A stuck frame (frame-block A6): the still card, centred, over its frame, hidden, not removed; taken out when it is shown again,
  // the keyboard back with focus if the card had it.
  function cover(frame) {
    if (focus?.frame !== frame) return;
    frame.iframe.style.visibility = frame.stuck ? "hidden" : "";
    const card = box.querySelector(":scope > [data-stuck]");
    if (frame.stuck) { if (!card) box.append(stuckCard(frame, looking() ? "shared" : "focus")); return; }
    if (card?.contains(document.activeElement)) el.focus({ preventScroll: true });
    card?.remove();
  }
  focus = { item, frame: null, screen: null, el, size, fill: false, trail: [], go, s: 1, cover };
  show(item.frame.screen, item);
  canvas.draw(); // no arrows in focus
  // The keyboard is in focus mode, with no ring: it is always opened by a pointer (F2). Tab then reaches "‹ name" with its ring.
  el.focus({ preventScroll: true });
}
function closeFocus() {
  if (!focus) return;
  if (focus.frame) destroyFrame(focus.frame);
  focus.el.remove(); focus = null;
  canvas.draw();
}
addEventListener("resize", () => focus && focus.size(focus.fill));
addEventListener("keydown", (e) => { if (focus && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeFocus(); } }, true);
/** A picture of one screen, as it is saved: drawn by the file's export, where the screen carries its whole design system. */
// Busy where it was asked: Focus's Download button, or the download icon drawn on the screen's label.
const downloadPicture = (item, button = null) => { const why = heldPictureWhy(item?.frame.screen.file); return why ? notify(why) : whileBusy(button || canvas.busyIcon(item, "download"), () => drawPicture(item), "Drawing the picture…"); }; // an icon button: its name while busy (F9)
/** Why no picture or print of the open file can be drawn now (#39 §6), or "": the export is the whole file as on disk, drawn in a
 *  frame that runs scripts, so while any screen of the file is held (heldOf) nothing of it is drawn. `file`: the screen asked for. */
function heldPictureWhy(file = null) {
  const held = [...(state.held?.keys() || [])];
  if (!held.length) return "";
  if (heldOf(file)) return "Take the code out first.";
  return held.length === 1 ? `Pictures can’t be drawn while “${nameOf(held[0]).label}” holds code. Take the code out of it first.` : `Pictures can’t be drawn while ${held.length} screens in this file hold code. Take the code out of them first.`;
}
/** A file name made of a designer's name, as Figma names an export after its frame (settled by the lead, 2026-12-06): diacritics and
 *  spaces kept ("Chọn thời hạn · Default"); only what a file name can't hold (/ \ : * ? " < > | and control characters)
 *  becomes "-". Empty after that: the fallback (the file's stem). */
const fileNameOf = (name, fallback) => String(name ?? "").replace(/[\/\\:*?"<>|\u0000-\u001f\u007f]/g, "-").replace(/\s+/g, " ").trim() || fallback;
async function drawPicture(item) {
  const screen = item.frame.screen, held = heldPictureWhy(screen.file);
  if (held) return void notify(held); // a press that got here anyway (a key, a stale menu): nothing fetched, no frame (#39 §6)
  if (screen.touched && serialize(screen) !== screen.saved) await save({ auto: true }); // the picture is of what is saved
  const stale = stillUnsaved(screen) && !!screen.refused; // refused at that save: drawn from its last saved version, and said (§6)
  notify("Drawing the picture…");
  let png = null, heldBy = null;
  try {
    const res = await fetch(`/api/export?flow=${encodeURIComponent(state.flow)}`);
    // The server holds a screen the page did not (Model's D11: 409, x-baker-reason: held, its sentence naming the screen): said as
    // the page's own refusal, and the busy state ends (F6). Nothing is drawn.
    if (res.status === 409 && res.headers.get("x-baker-reason") === "held") { heldBy = (await res.text().catch(() => "")).replace(/\s+/g, " ").trim(); throw new Error("held"); }
    const html = await res.text();
    const frame = h("iframe", { sandbox: "allow-scripts", style: "position:fixed;left:-10000px;top:0;width:1200px;height:900px;border:0" });
    png = await new Promise((resolve) => {
      const timer = setTimeout(() => done(null), 30000);
      const done = (v) => { clearTimeout(timer); removeEventListener("message", hear); frame.remove(); resolve(v); };
      const hear = (e) => { if (e.source === frame.contentWindow && e.data?.bakerPictureDone === screen.file) done(e.data.png); };
      addEventListener("message", hear);
      frame.addEventListener("load", () => frame.contentWindow.postMessage({ bakerPicture: screen.file, theme: item.frame.theme === "default" ? "" : item.frame.theme }, "*"), { once: true });
      frame.srcdoc = html; document.body.append(frame);
    });
  } catch {}
  if (heldBy !== null) return notify(heldBy ? `No picture was drawn. ${heldBy}` : "Pictures can’t be drawn while a screen in this file holds code. Take the code out of it first."); // words, ux review 2026-12-15
  if (!png) return notify("The picture could not be drawn. Try again, or export the file and save its pictures there.");
  const a = h("a", { href: URL.createObjectURL(new Blob([png], { type: "image/png" })), download: `${fileNameOf(item.name.replace(/^❖ /, ""), screen.file.replace(/\.html$/, ""))}.png` });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  notify(stale ? "Picture saved, from its last saved version: its latest changes aren’t saved." : "Picture saved.");
}

// Esc steps out: from a layer to its screen, from a screen to nothing selected, and from there back to the view the
// selection was made from.
addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || state.view !== "editor" || e.defaultPrevented || e.target.closest?.("input, select, textarea, dialog, .menu")) return;
  // In Comments with no card open (the card's own Esc closes it first), Esc goes back to Select and leaves the selection as it
  // is, as Figma's comment mode returns to Move; the Escs after it step out as above (owner, 2026-12-15, "2nd esc follows figma").
  if (state.ui === "comments") return setMode("chat", "back");
  if (state.multi?.length) return select(null), void (cameFrom && setMode(cameFrom, "back")); // several selected: all let go at once
  if (state.sel?.el) return select(state.sel.item);
  if (state.sel) return select(null), void (cameFrom && setMode(cameFrom, "back"));
  // Nothing selected: Esc leaves Edit for Select, the view it is entered from (Comments left above).
  if (state.ui !== "chat") setMode(cameFrom || "chat", "back");
});

// ── Left panel: screens and layers ──────────────────────────────────────────
/** What kind of thing a layer is, for its icon: the design system's component, a stand-in, an icon, an image, text, or a container. */
function layerKind(l) {
  if (l.proto) return "stand-in";
  if (l.known) return "component";
  if (l.el.localName === "svg") return "glyph";
  if (["img", "picture", "video", "canvas"].includes(l.el.localName)) return "image";
  if (l.isText) return "text"; // a text with an icon or a layer inside is still a text
  if (l.children.length) return "container";
  if ([...l.el.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) return "text"; // words of its own, not just a name for readers
  return l.el.querySelector("svg, img") && !l.el.textContent.trim() ? (l.el.querySelector("svg") ? "glyph" : "image") : "container";
}

function renderLeft() {
  const left = $("edit-pane"), sel = state.sel;
  document.body.toggleAttribute("data-pages", (state.pages?.length || 0) > 1); // someone only looking has the pages only when there is more than one
  // The file's pages (owner, 2026-12-02: the screens are selected on the canvas; the list is of pages, as in Claude's artifacts).
  const screens = h("section", { class: "pages" }, h("h2", {}, "Pages"));
  const canChange = !VIEW && !looking();
  for (const page of state.pages || []) {
    const on = page.id === state.page, unsaved = state.screens.some((s) => filesOf(page).has(s.file) && s.touched && serialize(s) !== s.saved);
    const more = h("button", { type: "button", class: "more", "aria-label": `${page.name}: more`, title: canChange ? "Copy link, rename, duplicate or delete" : "Copy link to page", onclick: (e) => { e.stopPropagation(); pageMenu(page, e.currentTarget); } }, icon("more", { size: 14 }));
    screens.append(h("div", { class: "item page-row", role: "button", tabindex: "0", "data-page": page.id, "aria-current": String(on), onclick: () => showPage(page.id), onkeydown: (e) => { if (e.key === "Enter") showPage(page.id); },
      oncontextmenu: (e) => { e.preventDefault(); pageMenu(page, e.currentTarget, byPointer(e)); }, // what has a more button opens the same menu on a right-click
      ondblclick: () => canChange && renamePage(page) },
      icon("file", { size: 14 }), h("span", { class: "name" }, page.name), unsaved && h("span", { class: "dot", title: "Unsaved" }), on && icon("check", { size: 14 }), more || ""));
    // The page shown: its sections under it, each with its menu (Add frame, Rename, Delete), then Add section.
    if (on && canChange) {
      for (const section of page.sections) screens.append(h("div", { class: "item section-row", "data-section": section.id, ondblclick: () => renameSection(section), oncontextmenu: (e) => { e.preventDefault(); sectionMenu(section, e.currentTarget, byPointer(e)); } },
        h("span", { class: "name" }, section.title || "Untitled section"), h("span", { class: "count" }, String(section.frames.length)),
        h("button", { type: "button", class: "more", "aria-label": `${section.title || "Untitled section"}: more`, title: "Add frame, rename or delete", onclick: (e) => { e.stopPropagation(); sectionMenu(section, e.currentTarget); } }, icon("more", { size: 14 }))));
      screens.append(h("button", { type: "button", class: "item new-section", id: "new-section", onclick: () => sectionChange("/api/section/create", {}, () => "Section added: give it a heading, then add frames to it.") }, icon("plus", { size: 12 }), h("span", { class: "name" }, "Add section")));
    }
  }
  if (canChange && state.pages?.length) screens.append(h("button", { type: "button", class: "item new-page", id: "new-page", onclick: () => pageChange("/api/page/create", {}, (o) => `“${o.name}” added.`) }, icon("plus", { size: 14 }), h("span", { class: "name" }, "New page")));
  if (!state.pages?.length) screens.append(h("p", { class: "empty" }, state.flow ? "This file has one page." : "No file open."));

  const layers = h("section", {}, h("h2", {}, "Layers"));
  const own = state.sel && !looking() && !state.sel.item.held ? ownLayers(state.sel.item.frame.screen) : new Set(); // what this state changed from its default
  rowOf.clear();
  if (!sel) layers.append(h("p", { class: "empty" }, "Select a screen."));
  else if (sel.item.held) layers.append(h("button", { type: "button", class: "item layer", "aria-selected": "true", title: HELD_TITLE, style: "--depth:0", onclick: () => select(sel.item) }, h("span", { class: "twisty" }), icon("screen"), h("span", { class: "name" }, sel.item.name))); // a held screen under its name, with no children (#39 §5)
  else {
    // A layer with layers inside it can be closed. What is closed is kept with the screen, by the
    // layer's id, so it survives an edit that replaces the element, and a switch of tab.
    const screen = sel.item.frame.screen, closed = (screen.closed ||= new Set());
    const toggle = (l, open) => {
      const id = idOf(screen, l.el);
      (open ?? closed.has(id)) ? closed.delete(id) : closed.add(id);
      renderLeft();
      rowOf.get(l.el)?.focus();
    };
    const add = (list, depth) => {
      for (const l of list) {
        const kids = l.children.length > 0, shut = kids && closed.has(idOf(screen, l.el));
        // The twisty opens and closes; a layer without layers inside keeps its place empty so names line up.
        const twisty = kids ? h("span", { class: "twisty", role: "button", "aria-label": shut ? "Expand" : "Collapse", title: shut ? "Expand (→)" : "Collapse (←)",
          onclick: (e) => { e.stopPropagation(); toggle(l); } }, icon(shut ? "chevron-right" : "chevron-down", { size: 10 })) : h("span", { class: "twisty" });
        const row = h("button", {
          // A part the system's script drew: its tone and this reason are its only mark (C15 §2, §10 decision 4).
          class: (state.hover?.el === l.el ? "item layer hovered" : "item layer") + (own.has(l.el) ? " own" : "") + (l.drawn ? " drawn" : ""), title: l.drawn ? DRAWN : own.has(l.el) ? "Changed in this state: it no longer follows the default" : null, style: `--depth:${depth}`, "aria-selected": String(sel.el === l.el || !!state.multi?.some((m) => m.el === l.el)), "aria-expanded": kids ? String(!shut) : null,
          // As in any tree: → opens, ← closes.
          onkeydown: (e) => { if (kids && ((e.key === "ArrowRight" && shut) || (e.key === "ArrowLeft" && !shut))) { e.preventDefault(); toggle(l, e.key === "ArrowRight"); } },
          onpointerenter: () => (sel.el === l.el ? (hoverFrom = "list", ++hoverSeq, setHover(null)) : hoverLayer(sel.item, l.el, l.name)), onpointerleave: () => { ++hoverSeq; setHover(null); },
          onclick: () => select(sel.item, l.el),
          // A right-click selects the layer as a press on its row does (one of several selected keeps them), then opens the canvas's
          // menu at the pointer (§8.2, Figma's layers panel); the picker it opens gives the keyboard back to this row.
          oncontextmenu: (e) => { e.preventDefault(); if (!(sel.el === l.el || (state.multi?.length > 1 && state.multi.some((m) => m.el === l.el)))) select(sel.item, l.el); frameMenu(sel.item, e.clientX, e.clientY, rowOf.get(l.el)); },
        }, twisty, icon(layerKind(l)), h("span", { class: l.known ? "name" : "name part", title: l.name.length > 24 ? l.name : null }, l.name), l.proto && h("span", { class: "tag" }, "Placeholder"), l.instance && h("span", { class: "tag instance" }, "Instance"), (l.text || l.isText) && h("span", { class: "text" }, l.text || "Empty"), l.drawn && h("span", { class: "sr" }, `, ${DRAWN}`)); // an emptied text is kept (D4); a long name (a placeholder's description) whole in its tooltip
        row.dataset.kind = layerKind(l);
        rowOf.set(l.el, row);
        layers.append(row);
        if (!shut) add(l.children, depth + 1);
      }
    };
    add(layersOf(sel.item.frame.screen), 0);
  }
  const scroll = [...left.children].map((c) => c.scrollTop);
  left.replaceChildren(screens, layers);
  [screens, layers].forEach((c, i) => { c.scrollTop = scroll[i] || 0; });
  for (const c of [screens, layers]) c.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
}

// ── Right panel: inspector ──────────────────────────────────────────────────
/** How a state stands to its screen's default: the default says who follows it; a state says what it changes. */
function statesSection(screen) {
  const all = state.screens.filter((s) => slugOf(s.file) === slugOf(screen.file));
  if (all.length < 2) return null;
  const base = defaultOf(screen);
  if (base === screen) return h("section", { id: "states" }, h("h2", {}, "States"), h("p", { class: "note" }, following() ? `This is the default of ${all.length} states. A change to a layer here follows into every state where that layer is still the same.` : `This is the default of ${all.length} states. Changes here stay here: following is turned off.`));
  const own = [...ownLayers(screen)], layers = layersOf(screen), item = canvas.items.find((i) => i.frame.screen === screen);
  const S = nameOf(screen.file).screen, D = nameOf(base.file).state; // the screen and its default state, as the designer reads them (names review, 2026-12-06)
  return h("section", { id: "states" }, h("h2", {}, "States"),
    h("p", { class: "note" }, own.length ? `A state of ${S}. It changes ${own.length} ${own.length === 1 ? "layer" : "layers"}; the rest follows “${D}”.` : `A state of ${S}, the same as “${D}” so far.`),
    ...own.slice(0, 12).map((el) => h("button", { type: "button", class: "fit-item", title: "Select this layer", onclick: () => item && select(item, el) }, findLayer(layers, el)?.name || "Layer")));
}
/** A screen's own account of whether it keeps to the design system: nothing off, or each thing that is, leading to its layer;
 *  then its layout faults as drawn (the selected frame's frame.layout: its last good answer, undefined before the first; and
 *  frame.layoutFailed when its latest run couldn't be measured; C2 step 5). With `el` (a selected layer; owner, 2026-12-12, K1 A), only the findings that lead to that
 *  layer, and nothing when it has none. C2 step 3 (ux spec canvas-c2-step3-ux.md): Parts listed, and the Layout group. */
// What Design last drew for one selection, group by group (§8): a finding the new check no longer has is fixed and stays in its
// place with its last words, a new one is added at the end of its group, so nothing moves under the pointer (L1). Forgotten
// when the selection changes. Holds no element: a fixed row finds its layer by its own name (data-layer).
let fitDrawn = { place: null, groups: new Map() };
// The groups in the order they are drawn (§1): the system's six, Parts first (known at once, the most visible), then Layout,
// which comes late and so goes last, at the end of the panel, where its rows push nothing (L1).
const FIT_GROUPS = { part: "Parts", class: "Classes", colour: "Colours", size: "Sizes", style: "Own styles", placeholder: "Placeholders", layout: "Layout" };
// Every row's words are the check's one table, Model's check-words.mjs (CHECK_WORDS, checkLine; ux spec §1a, 2026-12-12): Canvas
// keeps no words of its own for a finding. toCheck maps a finding to that table's shape: { code, component, measured, expected }.
// A code the table doesn't know shows its group's words, never nothing (F6).
const GROUP_WORDS = { part: "Part out of place", layout: "Layout fault" };
const LOOSE = { img: "picture", picture: "picture", video: "video" };
/** A finding in the table's shape. Layout's: its kind, what was measured (with its detail: side, in, edge, above, gap, axis) and
 *  what was allowed (with the system's margin). fit.js's: its code. A picture, an icon or a video put straight in is part-loose,
 *  led by its component (Model's yes to C2, 2026-12-12); fit.js gives an svg's finding on the component itself (el === ownerEl).
 *  component: the system's name for it. */
function toCheck(f, component = "") {
  if (!FIT_GROUPS[f.kind]) return { code: f.kind, measured: { value: f.measured, ...f.detail }, expected: { value: f.allowed, margin: f.detail?.margin } };
  if (f.kind === "part") {
    if (f.words) return { code: "part-text", component };
    if (f.unmarked) return { code: "part-unmarked", component };
    const what = f.el === f.ownerEl ? "icon" : LOOSE[f.el.localName];
    return what ? { code: "part-loose", component, measured: { what } } : { code: "part-tag", component };
  }
  return { code: { class: "class-unknown", style: "style-element", colour: "style-colour", size: "style-size", placeholder: "placeholder" }[f.kind] };
}
/** The check's open findings for one screen, or one layer of it, from one of its frames (`item`): pure, it draws nothing and
 *  keeps nothing, so Design's and Inspect's sections (checkRows, with fitDrawn) and a build answer in the chat (C2 step 6, with
 *  its own memory) read the same keys and words. { all, name, open: key → { group, f, words, text, at, tag, gone }, failed,
 *  layoutId, layerId }; null while the system's rules aren't read yet. */
function checkFound(screen, item, el = null) {
  // Layout is the selected frame's (C2 step 5, ux §4): its last good answer (frame.layout) and whether its latest run failed
  // (frame.layoutFailed), kept apart, so a failure leaves the last rows open (ux §1, F6). A theme shows a screen in two frames.
  const frame = item?.frame, all = fitFor(screen), measured = Array.isArray(frame?.layout) ? frame.layout : [];
  // No design system: Baker's built-in plain profile, the one a file has when it has none (as the dashboard tells it).
  const system = !!state.ds && state.ds.id !== "plain";
  if (!all && system) return null; // the system's rules not read yet: as before. With none, a "Check" section with Layout only (P4 a, the owner's pick, 2026-12-12)
  const mine = (f) => { const t = findingTarget({ screen, item, f }); return !t.gone && t.el === el; };
  const fit = all ? (el ? all.filter(mine) : all) : [], laid = el ? measured.filter(mine) : measured;
  const name = (system && state.ds.name) || "the design system";
  // Each in a designer's words, led by the layer it is on (W1, names spec §4): [layer, words]. The code it reads (the class, the
  // property and its value) is Inspect's (V10; its Check section is step 4).
  const layerName = (at) => layerNameOf(screen, layerEl(screen, at));
  // A layout finding's layer, and the other one's, as the screen is now: by the id taken when it was measured, so a change waiting
  // for its check (an undo puts new elements in with the same ids) never reads as gone (ux §3). Null: the layer is gone.
  const atNow = (f) => (FIT_GROUPS[f.kind] || !f.layer ? f.el : layerById(screen, f.layer)), otherNow = (f) => (f.otherLayer ? layerById(screen, f.otherLayer) : f.other);
  // A component by the system's own name for it, else its layer's, never a class (D1); "" leaves the table's own word.
  const componentName = (cls, at) => (system && state.ds.components?.find((c) => c.rootClass === cls)?.name) || layerName(at);
  // [lead, the rest]: the line from the table; its lead is the name it was given, only when the line starts with that name and
  // ": ". A component leads part-text and part-loose, a layer the rest. Nothing is cut out of the line by guessing.
  const said = (f, group) => {
    const component = f.kind === "part" ? componentName(f.owner, f.ownerEl) : "", c = toCheck(f, component);
    if (!system && c.expected) delete c.expected.margin; // no system: a margin is never said (P4, V3)
    const layer = layerName(atNow(f)), lead = c.code === "part-text" || c.code === "part-loose" ? component : layer;
    const line = checkLine(c, { layerName: layer, otherName: f.other ? layerName(otherNow(f)) : "", system: system ? name : "" }); // no system: no margin said (P4)
    if (!line) return ["", GROUP_WORDS[group] || FIT_GROUPS[group]];
    return lead && line.startsWith(`${lead}: `) ? [lead, line.slice(lead.length + 2)] : ["", line];
  };
  const layerId = (f) => (f.kind === "style" ? "" : layerIdOf(layerEl(screen, f.el)));
  // Inspect's code for a row (§3): the element the finding is on as written, by the head's rule, and its start tag; none for a
  // whole-screen finding.
  const written = (f) => {
    const at = f.kind !== "style" && f.el;
    if (!at) return { at: "", tag: "" };
    if (findLayer(layersOf(screen), at)?.instance) return { at: "instance", tag: "" };
    return { at: [at.localName, ...at.classList].join("."), tag: `<${at.localName}${at.classList.length ? ` class="${at.getAttribute("class").trim()}"` : ""}>` };
  };
  // key → { group, f, words }; a key met twice is told apart by its count. Layout's key holds no number, so a re-measure that
  // moves a figure keeps the row where it is (§1).
  const open = new Map(), seen = new Map();
  const put = (group, key, f, words) => { const n = (seen.get(key) || 0) + 1; seen.set(key, n); open.set(n > 1 ? `${key}#${n}` : key, { group, f, words, text: f.text || GROUP_WORDS[group] || FIT_GROUPS[group], ...written(group === "layout" ? { ...f, el: atNow(f) } : f), gone: group === "layout" && !!f.el && !atNow(f) }); }; // a layout finding's code from its layer as it is now (an undo puts a new element in)
  const layoutId = (f) => f.layer ?? layerIdOf(layerEl(screen, f.el)), otherId = (f) => (f.other ? f.otherLayer ?? layerIdOf(layerEl(screen, f.other)) : "");
  for (const f of fit) if (FIT_GROUPS[f.kind] && f.kind !== "layout") put(f.kind, `${f.kind}|${layerId(f)}|${f.code || f.owner || ""}|${f.words ? "w" : ""}`, f, said(f, f.kind));
  for (const f of laid) put("layout", `layout|${f.kind}|${layoutId(f)}|${otherId(f)}|${f.detail?.side || f.detail?.edge || ""}`, f, said(f, "layout")); // never left out (F6)
  return { all, name, open, failed: !!frame?.layoutFailed, layoutId, layerId };
}
/** The check's rows for one selection, shared by Design's section and Inspect's (C2 step 4, ux spec §2): the same keys, order,
 *  groups and fixed rows in both tabs, kept per selection in fitDrawn. Null where neither tab shows a section. */
function checkRows(screen, item, el = null) {
  const found = checkFound(screen, item, el);
  if (!found) return null;
  const { all, name, open, failed, layoutId, layerId } = found, frame = item?.frame;
  const place = `${screen.file}|${frame?.theme ?? ""}|${el ? idOf(screen, el) : ""}`; // per frame: the other theme's frame is another selection (ux §4)
  if (fitDrawn.place !== place) fitDrawn = { place, groups: new Map() };
  for (const group of Object.keys(FIT_GROUPS)) {
    const was = fitDrawn.groups.get(group) || [];
    const now = (o) => ({ words: o.words, text: o.text, at: o.at, tag: o.tag }); // a fixed row keeps its last words and code
    const rows = was.map((e) => (open.has(e.key) && !open.get(e.key).gone ? { ...e, ...now(open.get(e.key)) } : e)); // a row whose layer is gone keeps its last words (ux §3)
    for (const [key, o] of open) if (o.group === group && !o.gone && !was.some((e) => e.key === key)) rows.push({ key, ...now(o), layer: o.group === "layout" ? layoutId(o.f) : layerId(o.f), named: o.group === "layout" ? !!o.f.el : o.f.kind !== "style" }); // never a new row for a layer already gone (F7, W3): a drawn one keeps "gone"
    if (rows.length) fitDrawn.groups.set(group, rows);
  }
  const groups = Object.keys(FIT_GROUPS).filter((k) => (all || k === "layout") && fitDrawn.groups.get(k)?.length); // failed: its latest run didn't answer, said once at the end (F6), gone when a later run answers
  if (el && !groups.length) return null;
  if (!all && !groups.length) return null; // no system and nothing laid out wrong: nothing to say
  // The count is of the system's open findings only, never Layout's: a layout fault isn't a step outside the system, and the late
  // group arriving must not rewrap the line (§1, L1). With every row fixed it reads "Built only from …" above them.
  const counted = [...open.values()].filter((o) => o.group !== "layout").length;
  // A row's finding while the check still has it; else fixed, leading to its layer by its name while that layer is there.
  const srcOf = (e) => (open.has(e.key) ? { src: { screen, item, f: open.get(e.key).f } } : { fixed: true, src: { screen, item, check: true, f: { layer: e.layer, named: e.named } } });
  return { all, name, groups, rows: (k) => fitDrawn.groups.get(k), srcOf, counted, layoutShown: groups.includes("layout"), failed };
}
// The count line, said alike in both tabs.
const fitLine = (c) => (c.all ? (c.counted ? h("p", { class: "fit-line off" }, `${c.counted} ${c.counted === 1 ? "thing steps" : "things step"} outside ${c.name}`) : h("p", { class: "fit-line ok" }, `Built only from ${c.name}`)) : null);
// What a check section shows, as one string: an answer that changes none of it redraws nothing (C2 step 5, ux §3 and §5).
const checkDrawn = new WeakMap(); // section → what it shows
const checkSig = (c) => JSON.stringify([c.counted, c.failed, c.layoutShown, c.groups.map((k) => [k, c.rows(k).length, c.rows(k).slice(0, 12).map((e) => { const s = c.srcOf(e); return [e.key, e.words, e.text, e.at, e.tag, !!s.fixed, findingTarget(s.src).gone || ""]; })])]);
function fitSection(screen, item, el = null) {
  const c = checkRows(screen, item, el);
  if (!c) return null;
  const { all, groups, layoutShown, failed } = c, print = fingerprints();
  const rowOf = (e) => findingRow({ key: e.key, words: e.words, own: !!el, ...c.srcOf(e) }, print);
  return drawnAs(c, h("section", { id: "fit" }, h("h2", {}, all ? "Design system" : "Check"), fitLine(c),
    ...groups.flatMap((k) => {
      const rows = c.rows(k), id = `fit-${k}`; // fixed rows keep their place and count towards the 12
      return [h("h3", { id }, FIT_GROUPS[k]), h("ul", { "aria-labelledby": id }, ...rows.slice(0, 12).map(rowOf)), rows.length > 12 ? h("p", { class: "note" }, `and ${rows.length - 12} more`) : null];
    }),
    h("p", { class: "note" }, !all ? "Measured from the screen as drawn. Fix one by prompt or by hand." // no system (P4): nothing is read from its code
      : layoutShown ? "Read from the screen’s own code, and its layout from the screen as drawn. Fix one by prompt or by hand."
      : groups.length ? "Read from the screen’s own code. Fix one by prompt or by hand." : "Read from the screen’s own code: its classes and values. How it looks is for a review."),
    failed ? h("p", { class: "note" }, "The layout couldn’t be measured this time.") : null));
}
const drawnAs = (c, section) => (checkDrawn.set(section, checkSig(c)), section);
/** Inspect's Check (C2 step 4, ux spec canvas-c2-step4-ux.md): the same rows as Design's section, for the same selection, each
 *  the element as written and the check's own text in code (fit.js's or layout.js's; Canvas writes none of its words). Its
 *  last section, titled "Check" with or without a system; its text and chips can be selected, its titles and notes can't (L3). */
function checkSection(screen, item, el = null) {
  const c = checkRows(screen, item, el);
  if (!c) return null;
  return drawnAs(c, h("section", { id: "check" }, h("h2", {}, "Check"), fitLine(c),
    ...c.groups.flatMap((k) => {
      const rows = c.rows(k), id = `check-${k}`;
      return [h("h3", { id }, FIT_GROUPS[k]), h("ul", { "aria-labelledby": id }, ...rows.slice(0, 12).map((e) => checkRow(e, c.srcOf(e)))), rows.length > 12 ? h("p", { class: "note" }, `and ${rows.length - 12} more`) : null];
    }),
    c.failed ? h("p", { class: "note" }, "The layout couldn’t be measured this time.") : null));
}

// ── The check's answers (C2 step 5; canvas-c2-step5-ux.md) ──
// Each canvas frame's layout is checked by frames.js as each of its documents is drawn (watchLayout, in build()). An answer is
// kept on its frame: the findings, each with the id of the layer it is on taken now (and the other layer's), so a row finds its
// layer by that id while the next check is due (ux §3); a failure apart (layoutFailed), the last rows kept open (ux §1). Only an
// answer for the selected frame draws anything, and only its check section, in place (ux §5). It never selects or moves (C6).
function layoutAnswered(frame, found) {
  if (found) {
    const screen = frame.screen;
    frame.layout = found.map((f) => ({ ...f, layer: layerIdOf(layerEl(screen, f.el)), ...(f.otherPath !== undefined ? { otherLayer: layerIdOf(layerEl(screen, f.other)) } : {}) }));
    frame.layoutFailed = false;
  } else frame.layoutFailed = true;
  redrawCheck(frame);
  paintBuilds(); // a build answer listing this screen says so, in place (C2 step 6, §7)
}
// The queue's order: the selected frame, then the other frames of its screen (its other theme), then the canvas's order (ux §4).
// None starts while the canvas moves: the world carries will-change while it pans or zooms (canvas.js apply, until it is idle).
// None for someone only looking (no inspector): their checks wait, and run if they are made an editor with the file open.
layoutRunsWith({
  held: () => looking() || $("world").style.willChange === "transform",
  rank: (frame) => { const at = state.sel?.item.frame; if (frame === at) return 0; const i = canvas.items.findIndex((it) => it.frame === frame); return (at && frame.screen === at.screen ? 1 : 2) * 1e6 + (i < 0 ? 1e5 : i); },
});
/** The selected frame's check section again, in place (Design's #fit, Inspect's #check), when what it shows has changed: never
 *  the whole panel, so a field, its caret and its selection are untouched. Scroll, fold, the keyboard on a row (its ring only
 *  if it had one, F2) and the row pointed at (its outline, C1) are kept. No live region: a row's state is read when visited. */
function redrawCheck(frame) {
  const sel = state.sel, tab = tabNow(), id = tab === "design" ? "fit" : tab === "inspect" ? "check" : null;
  if (!id || !sel || sel.item.frame !== frame || state.multi?.length > 1 || looking() || batch || focus) return;
  const right = $("right"), old = right.querySelector(`:scope > #${id}`);
  const neu = (id === "fit" ? fitSection : checkSection)(frame.screen, sel.item, sel.el || null);
  if ((!old && !neu) || (old && neu && checkDrawn.get(old) === checkDrawn.get(neu))) return; // nothing it shows has changed
  const had = document.activeElement, mine = !!old && old.contains(had), ring = mine && had.matches(":focus-visible");
  const key = mine ? had.closest("[data-finding]")?.dataset.finding : null, onHead = mine && had.localName === "h2" && had.parentElement === old;
  const pointed = old?.querySelector(id === "fit" ? ".finding-row:hover" : ".check-go:hover")?.closest("[data-finding]")?.dataset.finding ?? null;
  const top = right.scrollTop, rowBy = (k) => neu && [...neu.querySelectorAll("[data-finding]")].find((r) => r.dataset.finding === k);
  if (old && neu) old.replaceWith(neu); else if (neu) right.append(neu); else old.remove();
  if (neu) { if (id === "check") foldSection(neu); fitChips(neu); }
  right.scrollTop = top;
  const to = onHead ? neu?.querySelector(":scope > h2") : key ? rowBy(key)?.querySelector(id === "fit" ? ":scope > .finding-go" : ":scope > .check-go") : null;
  if (to) to.focus({ preventScroll: true, focusVisible: ring });
  if (pointed !== null) { const li = rowBy(pointed); if (li) hoverFinding(li, true); else hoverFinding(null, false); }
}
/** One row of Inspect's Check (§3–§5): the mark, the element as written (cut in the middle, its start tag in the tooltip), the
 *  check's text, wrapped and never cut (Q2), and in the action column a select button that shows on hover or keyboard focus,
 *  its room kept (V6, V7, L1). The button's hover outlines what its press selects (C1); the text's draws nothing. */
function checkRow(e, { src, fixed = false }) {
  const t = findingTarget(src), gone = t.gone || "", done = !gone && fixed;
  const name = gone ? "" : layerNameOf(t.screen, t.el), label = name ? `Select ${name}` : "Select the layer it is on";
  const go = !gone && !t.el ? null : h("button", { type: "button", class: "ico check-go", "aria-label": label, title: gone || label, ...(gone ? { "aria-disabled": "true" } : {}), // not disabled: it keeps the keyboard and its tooltip
    onclick: () => { if (!gone) pressFinding(src, li); },
    onpointerenter: () => hoverFinding(li, true), onpointerleave: () => hoverFinding(li, false),
    onfocus: (ev) => { if (ev.currentTarget.matches(":focus-visible")) hoverFinding(li, true); }, onblur: () => hoverFinding(li, false),
    // Space is the button's own: the canvas's pan-while-held would take its keydown and so cancel the press (C5).
    onkeydown: (ev) => { if (ev.code === "Space") ev.stopPropagation(); } }, icon("select", 12));
  // with-at: led by the element as written (a class, not :has(), which an older WebKit lacks), so its mark and button sit on the chip's line
  const li = h("li", { class: `check-row${e.at ? " with-at" : ""}${fixed || gone ? " fixed" : ""}${gone ? " gone" : ""}`, "data-finding": e.key },
    fixed || gone ? h("span", { class: "mark", role: "img", "aria-label": "Fixed" }, icon("check", { size: 12 })) : h("span", { class: "mark", "aria-hidden": "true" }, h("span", { class: "dot" })),
    h("div", { class: "check-body" },
      e.at ? h("code", { class: "check-at", "data-name": e.at === "instance" ? null : e.at, title: e.tag || "An instance of a component of this file" }, e.at) : null,
      h("p", { class: "check-text" }, e.text)),
    go);
  rowData.set(li, { src, key: e.key, fixed: done });
  return li;
}
const row = (label, value, cls) => h("div", { class: "row" }, h("span", {}, label), h("span", cls ? { class: cls } : {}, String(value)));
// Properties and Text rows as Design fields (ux, 2026-12-20, build ruling 5; existing styles.css rules only): the name above
// (.lbl), the field in a .g.full row with the 24 px action column, empty, so right edges line up (V7). A dropdown is .fld.pick,
// so select.js sizes its menu to the field, 4 px under it (L6); off is .fld.off with the reason in its title (F7). A boolean is
// label.check, its name beside it, as Clip content.
const figRow = (name, fld) => [h("p", { class: "lbl" }, name), h("div", { class: "g full" }, fld, h("span", {}))];
const figField = (name, control, title, { off = false, pick = false } = {}) => h("label", { class: ["fld", pick && "pick", off && "off"].filter(Boolean).join(" "), "data-field": name, title }, control);
const figCheck = (name, box, title) => h("div", { class: "g full checkrow" }, h("label", { class: "check", "data-field": name, title }, box, h("span", {}, name)), h("span", {}));
const figSection = (title, rows) => h("section", { class: "fig props", "data-part": title }, h("header", {}, h("h2", {}, title), h("span", { class: "spacer" })), ...rows);
// Its title is the whole value, when drawn and after each commit, so a value cut with "…" at rest is read whole (V2); empty, none (W3).
const textInput = (value, commit) => h("input", { type: "text", value, title: value || false, onchange: (e) => { const v = e.target.value; if (v) e.target.title = v; else e.target.removeAttribute("title"); commit(v); }, onkeydown: (e) => { if (e.key === "Enter") e.target.blur(); } });

/** A property chosen in Design's Properties. On an instance's own element (canvas-free-variants-spec.md §3B): what the value sets
 *  is written on this instance only, as its overrides per class, attribute and declaration (C23, C24), one undo step with the
 *  selection kept (C7); a choice that would change its structure (an option that replaces the content, a part made or taken away)
 *  is refused, nothing written, with Detach in its words (C24, F6); the value it has writes nothing (V11); the instance's own
 *  changes a variant replaced are counted and said once. Anywhere else, the props file's write as before. */
function chooseProp(screen, el, node, p, value) {
  const name = el.getAttribute(INSTANCE), master = name && componentNamed(name);
  if (!master) return edit(screen, el, `${node.name} ${p.name}`, () => state.engine.write(el, node, p.name, value));
  if (state.engine.read(el, node)[p.name] === value) return;
  if (structural(state.engine, el, node, p, value)) return void notify(INSTANCE_SHAPE(name));
  const before = overridesOf(el, resetBaseOf(screen, el, master));
  edit(screen, el, `${name} ${p.name}`, () => state.engine.write(el, node, p.name, value));
  if (p.type === "text") return; // the words typed are the change, not a variant over it
  const n = droppedBy(before, overridesOf(el, resetBaseOf(screen, el, master)));
  if (n) sayReplaced(n, p.type === "boolean" ? p.name : String(value), p.type === "boolean" ? (value ? "on" : "off") : undefined);
}
/** A variant's replaced changes said: at once for one instance; inside together() (several selected), gathered and said once,
 *  summed, counting only the instances that lost a change (ux, build ruling 4): one alone keeps the one-instance sentence. */
function sayReplaced(n, value, turned) {
  if (batch) (batch.replaced ||= []).push({ n, value, turned }); else notify(REPLACED(n, value, turned));
}
/** One property of a schema node: a control when it can be edited, plain text when it can't. off: why every control is off
 *  (an instance inside another, C17; an instance in the older form), the values still read. */
function propControl(screen, el, node, p, value, off = "") {
  const why = state.engine.locked(el, node, p);
  if (why || p.type === "slot") return figRow(p.name, figField(p.name, h("input", { type: "text", "aria-label": p.name, value: value === "" || value == null ? "—" : String(value), disabled: true }), why || undefined, { off: true }));
  const set = (v) => chooseProp(screen, el, node, p, v);
  if (p.type === "enum") {
    // An instance whose own changes agree with no value reads “—” (V9, select.unset), until a value is chosen. A long value ends
    // in “…”; the field's tooltip has it whole (V2).
    const none = value == null, select = h("select", { "aria-label": p.name, class: none ? "unset" : false, disabled: !!off, onchange: (e) => set(e.target.value) },
      ...(none ? [h("option", { value: "", hidden: true }, "—")] : []), ...p.options.map((o) => h("option", { value: o.value }, o.value))); // named: its menu says what it is
    select.value = none ? "" : value;
    return figRow(p.name, figField(p.name, select, off || (none ? NO_MATCH(p.name) : String(value)), { off: !!off, pick: true }));
  }
  if (p.type === "boolean") {
    const box = h("input", { type: "checkbox", "aria-label": p.name, disabled: !!off, title: off || false, onchange: (e) => set(e.target.checked) }); // as Clip content: Design's one boolean control
    box.checked = value;
    return [figCheck(p.name, box, off || undefined)];
  }
  const input = textInput(value, set);
  if (off) { input.readOnly = true; input.tabIndex = -1; input.title = off; }
  return figRow(p.name, figField(p.name, input, off || undefined, { off: !!off }));
}
/** A Baker-made component's Variant row (spec §4.5): its set's property, its values in the file's order in Baker's own dropdown
 *  (select.js), the value the instance shows; a choice writes the instance from that value's frame (chooseVariant, one step).
 *  off: why it is off (C17's words inside another instance, the older form's while wrapped), as propControl's. */
function variantControl(screen, wrap, set, off = "") {
  const p = set.props[0], shown = variantOf(wrap), select = h("select", { "aria-label": p.name, disabled: !!off, onchange: (e) => chooseVariant(screen, wrap, e.target.value) }, ...p.options.map((o) => h("option", { value: o.value }, o.value)));
  select.value = shown;
  return figRow(p.name, figField(p.name, select, off || shown, { off: !!off, pick: true }));
}
const metrics = (pairs, attrs = {}) => h("div", { class: "metrics", ...attrs }, ...pairs.map(([k, v]) => h("span", {}, h("i", {}, k), String(v))));

/** After the inspector is drawn: its sections can be folded (remembered in this browser, by
 *  their title), and a field that was just stepped with the arrow keys gets the keyboard back. */
// The titles of folded and opened sections, as kept (read again at each flip: a section drawn again alone, the check's after its
// run, flips with what the others last kept; C2 step 5).
const foldedNow = () => [new Set(store.get("baker.folded", []).filter((t) => typeof t === "string")), new Set(store.get("baker.opened", []).filter((t) => typeof t === "string"))];
/** One Inspect section's fold, by its title: its chevron, the title as a button, its state as kept. */
function foldSection(section) {
  const head = section.querySelector(":scope > h2");
  if (!head) return;
  const title = head.textContent;
  const fold = (shut) => { section.classList.toggle("folded", shut); head.setAttribute("aria-expanded", String(!shut)); head.querySelector("svg.icon")?.replaceWith(icon(shut ? "chevron-right" : "chevron-down", { size: 10 })); };
  const flip = () => { const [folded, opened] = foldedNow(), shut = !section.classList.contains("folded"); shut ? (folded.add(title), opened.delete(title)) : (folded.delete(title), opened.add(title)); store.set("baker.folded", [...folded]); store.set("baker.opened", [...opened]); fold(shut); };
  head.prepend(icon("chevron-down", { size: 10 }));
  head.tabIndex = 0; head.setAttribute("role", "button"); head.classList.add("fold");
  head.addEventListener("click", flip);
  head.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); flip(); } });
  fold(foldedNow()[0].has(title));
}
function dressRight() {
  // Inspect's sections fold, as Figma's do; Design's are always open (it has + and − for what a layer may have).
  const right = $("right");
  if (right.dataset.tab === "inspect") [...right.querySelectorAll(":scope > section")].slice(1).forEach(foldSection); // the first says what is selected: it stays
  // By its key, or by where it is (css): the input after Detach, the chip after a token is chosen (2026-12-05).
  if (keepFocus && Date.now() < keepFocus.until) {
    const field = keepFocus.css ? right.querySelector(keepFocus.css) : [...right.querySelectorAll("[data-key]")].find((i) => i.dataset.key === keepFocus.key);
    if (field) { field.focus(); field.select?.(); }
  }
}

// ── Several layers in the Design tab (spec-step4, 2026-12-04) ──
// Figma's way: the sections every selected layer has; "Mixed" where their values differ; a value typed is written to each
// through that layer's own panel (its own property, constraint, sizing case), and ↑ ↓ step each from its own value. Each
// layer's panel is drawn as a twin, never shown, and the first one's once more to be shown: what is done on a control of the
// shown one is done on the same control of every twin, as one step (together). Properties for at most 50 layers.
const MANY_MAX = 50;
// A screen that doesn't answer when its layer is read (N5, F6; words approved by the coordinator, 2026-12-16): said, nothing changed.
const SILENT_ONE = "This screen isn’t answering, so its values can’t be read. Nothing was changed. Select the layer again to try once more.";
const SILENT_ALL = "These screens aren’t answering, so their values can’t be read. Nothing was changed. Select the layers again to try once more.";
/** The note over several layers when some of them weren't read: two names at most, then how many more. */
const silentMany = (names) => names.length === 1 ? `“${names[0]}” is on a screen that isn’t answering. Its values aren’t shown or changed here.`
  : `${names.length === 2 ? `“${names[0]}” and “${names[1]}”` : `“${names[0]}”, “${names[1]}” and ${names.length - 2} more`} are on screens that aren’t answering. Their values aren’t shown or changed here.`;
let pickAfter = null; // { many, part }: the picker to open once the panel is drawn again
// A layer on a stuck screen (frame-block A11) is not asked: unread, unless it was read before it was stuck (the same markup, so
// not stale), it is left out of the shared values and of what the controls write (renderMany), and read again when its frame is
// shown again (frameStuck). A frame that isn't stuck and doesn't answer is silent (N5): left out and named the same way.
function measureMany(list) {
  if (list.length > MANY_MAX) return;
  const asked = list.map((m) => !m.item.frame.stuck);
  list.forEach((m, i) => { if (!asked[i] && !m.computed) m.unread = true; });
  if (!asked.some(Boolean)) return void (list.ready = true); // nothing to ask: the panel says why at once
  Promise.all(list.map((m, i) => (!asked[i] ? null : Promise.all([stylesOf(m.item.frame, m.el, [...CSS_READ, ...(state.ds.tokens || [])]), inspectOf(m.item.frame, m.el), fontsOf(m.item.frame), tokensOf(m.item.frame, m.el, TOKEN_PROPS, true)]).catch(() => [null, null, [], null]))))
    .then((answers) => {
      if (state.multi !== list) return; // a newer selection: these answers are stale
      answers.forEach((answer, i) => {
        if (!answer) return; // not asked
        const [computed, look, faces, named] = answer;
        if (!computed && list[i].item.frame.stuck) { if (!list[i].computed) list[i].unread = true; return; } // never drawn from {} (A11)
        // A frame that isn't stuck and didn't answer: silent, left out and named by renderMany, never drawn from {} (N5, F6).
        if (!computed) { Object.assign(list[i], { unread: false, silent: true }); return; }
        Object.assign(list[i], { unread: false, silent: false, computed, look, faces: faces || [], named });
      });
      list.ready = true;
      renderRight();
    });
}
function renderMany(right) {
  const list = state.multi, n = list.length, note = (text) => h("p", { class: "empty" }, text);
  const kinds = new Set(list.map((m) => (findLayer(layersOf(m.item.frame.screen), m.el)?.instance ? "instance" : m.el.localName)));
  const head = h("section", { class: "fig head", id: "layer-head" }, h("header", {}, h("h2", {}, `${n} layers`), h("span", { class: "spacer" }),
    h("code", { class: "kind", title: kinds.size === 1 ? "The element in the screen's markup" : "They are different elements" }, kinds.size === 1 ? [...kinds][0] : "mixed")));
  if (tabNow() === "inspect") right.replaceChildren(inspectorTabs(), head, note("Inspect shows one layer at a time."));
  // Design has no head (owner, 2026-12-05: "the element info on the property bar is not helpful"): the names are in the
  // layers list. Inspect, the code view, keeps it.
  else if (n > MANY_MAX) right.replaceChildren(inspectorTabs(), note(`Properties are shown for up to ${MANY_MAX} layers. A prompt still changes all ${n}.`), note("A prompt changes each of them in turn. Shift-click adds one or takes it out; Esc lets them all go."));
  else if (!list.ready) right.replaceChildren(inspectorTabs(), h("p", { class: "empty measuring" }, "Measuring…"));
  else {
    // Layers on a stuck screen (A11) or on one that didn't answer (N5): left out of the values and the controls, and said first;
    // the selection itself is unchanged.
    const read = list.filter((m) => !m.unread && !m.silent), k = list.filter((m) => m.unread).length, silent = list.filter((m) => m.silent && !m.unread);
    // All of them: one Show again for every stuck screen (A12; none while they are being read again); some: none, the others' values are there.
    const stuck = [...new Set(list.map((m) => m.item.frame))].filter((f) => f.stuck);
    // Their words by why their screens were stopped: leaving, reloading (R4), or both.
    const why = new Set(list.filter((m) => m.unread).map((m) => (reloading(m.item.frame) ? "reload" : "leave")));
    const [oneOf, kOf, all] = why.size > 1 ? [STUCK_ONE_OF, mixedKOf, MIXED_ALL] : why.has("reload") ? [RELOAD_ONE_OF, reloadKOf, RELOAD_ALL] : [STUCK_ONE_OF, stuckKOf, STUCK_ALL];
    const stuckNote = k ? [note(k === 1 ? oneOf : kOf(k))] : [];
    const silentNote = silent.length ? [note(silentMany(silent.map((m) => findLayer(layersOf(m.item.frame.screen), m.el)?.name || m.el.localName)))] : [];
    if (!read.length && !silent.length) right.replaceChildren(inspectorTabs(), note(all), stuck.length ? againButton(stuck, "Show these screens again") : null);
    else if (!read.length && !k) right.replaceChildren(inspectorTabs(), note(SILENT_ALL));
    else if (!read.length) right.replaceChildren(inspectorTabs(), ...stuckNote, ...silentNote, stuck.length ? againButton(stuck, "Show these screens again") : null);
    else right.replaceChildren(inspectorTabs(), ...stuckNote, ...silentNote, ...manyParts(read));
  }
  dressRight();
  // After + over Mixed fills or strokes, the picker on the row they now share.
  if (list.ready && pickAfter && pickAfter.many === manyKey()) { const sw = right.querySelector(`[data-part="${pickAfter.part}"] .fld.color .swatch`); pickAfter = null; if (sw && !picker.isOpen()) sw.click(); }
}
/** The sections the selected layers share, merged. */
function manyParts(list) {
  const layers = list.map((m) => ({ m, screen: m.item.frame.screen, el: m.el, layer: findLayer(layersOf(m.item.frame.screen), m.el) || { name: m.el.localName } }));
  // Drawn alike for all: a min or max row one of them has (the others' cell counts as different); the type details one needs.
  const limits = new Set(["min-width", "max-width", "min-height", "max-height"].filter((p) => layers.some(({ el, m }) => hasLimit(el, m.computed, p))));
  const details = layers.some(({ el }) => declarations(el.getAttribute("style") || "").some(([p]) => /^(font-family|font-size|font-weight|line-height|letter-spacing)$/.test(p)));
  // Selection colours: the colours of them all, each with the layers that use it.
  const selection = new Map();
  for (const { screen, el, layer, m } of layers) for (const [k, g] of colorGroupsOf(screen, el, m.look, m.named)) {
    selection.has(k) || selection.set(k, { n: g.n, token: g.token, uses: [], layers: [] });
    const all = selection.get(k); all.uses.push(...g.uses); all.layers.push({ screen, el, name: layer.name, uses: g.uses });
  }
  // A component's properties, when they are all the same component.
  const found = layers.map(({ el }) => state.engine.nodeFor(el));
  const schema = found.every((f, i) => f && f.root === layers[i].el && f.node === found[0].node);
  // Instances of one component with a set made by hand (§4.5): a Variant row each, first, merged as the others (Mixed).
  const one = layers[0].el.getAttribute(INSTANCE), bset = one && layers.every(({ el }) => el.getAttribute(INSTANCE) === one) ? bakerVariants(one) : null;
  // An instance's rows are its chooser's, as for one (spec §3B); a part of another instance is off with C17's words, so the
  // shared row is off with them (F7).
  const props = (i) => { const { screen, el } = layers[i], node = schema ? found[i].node : null, values = node ? state.engine.read(el, node) : {}, part = partOfInstance(el), off = part ? PART_OF(part.getAttribute(INSTANCE)) : "";
    return figSection("Properties", [...(bset ? variantControl(screen, el, bset, off) : []), ...(!schema ? [] : (el.hasAttribute(INSTANCE) ? chooserProps(node) : node.props).flatMap((p) => propControl(screen, el, node, p, values[p.name], off)))]); };
  const panel = (i, opts) => [...(schema || bset ? [props(i)] : []), ...designParts(layers[i].screen, layers[i].el, layers[i].layer, layers[i].m.computed, layers[i].m.look, layers[i].m.faces, layers[i].m.named, opts)];
  const twins = layers.map((_, i) => panel(i, { limits, details, twin: true }));
  const shown = panel(0, { limits, details, selection });
  const partOf = (sec) => (sec.dataset?.part === "Auto layout" ? "Layout" : sec.dataset?.part);
  const byPart = twins.map((parts) => new Map(parts.filter((x) => x.dataset?.part).map((x) => [partOf(x), x])));
  const out = [];
  for (const sec of shown) {
    const part = partOf(sec);
    if (!part || part === "Selection colors") { out.push(sec); continue; } // the colours, already of them all
    const secs = byPart.map((m) => m.get(part));
    if (secs.some((x) => !x)) continue; // a section not every layer has
    mergePart(sec, secs, layers);
    out.push(sec);
  }
  return out;
}
// A control is found again in each twin by its field and its name: "Width|input|text|Width".
const CONTROLS = "input, select, button, span.locked";
const controlKey = (c) => [c.closest("[data-field]")?.dataset.field || "", c.localName, c.type || "", c.classList.contains("swatch") ? "swatch" : c.getAttribute("aria-label") || ""].join("|");
/** Take a control out of the shown panel, with what only it was there for; a cell of a row keeps its place, empty. */
function dropControl(node) {
  const others = (box) => [...box.querySelectorAll(CONTROLS)].some((c) => !node.contains(c));
  while (node.parentElement && !node.parentElement.matches(".g, section") && !others(node.parentElement)) node = node.parentElement;
  if (node.parentElement?.matches(".g")) node.replaceWith(h("span", {})); else node.remove();
}
function mergePart(sec, secs, layers) {
  const part = sec.dataset.part === "Auto layout" ? "Layout" : sec.dataset.part, acts = secs.map((x) => partActs.get(x)), header = sec.querySelector(":scope > header");
  const button = (label, glyph, run, naming = true) => h("button", { type: "button", class: "ico", "aria-label": label, title: label, "data-many": "", onclick: () => together(run, naming) }, icon(glyph, { size: 14 }));
  // + over Mixed (review 2, 2026-12-04): the key layer's own value on every one, the key being the last selected (the one the
  // panel would show alone), else the first that has one; never a default. Then the picker opens on the shared row.
  const putKey = (part) => { const key = [acts.at(-1), ...acts].find((a) => a?.take() != null); if (!key) return; const v = key.take(); acts.forEach((a) => a?.put(v)); if (part !== "Effects") pickAfter = { many: manyKey(), part }; };
  const said = (text) => h("p", { class: "note mixed" }, text); // one row tall, at the fields' left edge
  // Fill and Stroke: where their colour differs, or some have one and others not, the row is "Mixed fills" (strokes) and +,
  // which puts one value on all, as Figma's "Click + to replace mixed content". A stroke's − takes it from all that have one.
  // An icon that draws its own colours keeps them (F6; ux ruling 4, 2026-12-16): + passes over it and says how many were kept;
  // when every one is such an icon, the row stays off, with no +, as on one (F7). A departure from Figma, which would fill them.
  const kept = part === "Fill" ? secs.filter((x) => x.dataset.ownInk != null).length : 0;
  if ((part === "Fill" && kept < secs.length) || part === "Stroke") {
    const has = secs.map((x) => !x.classList.contains("empty")), colour = (x) => [...x.querySelectorAll(".fld.color input")].map((i) => i.value).join("|");
    if (new Set(secs.map((x, i) => (has[i] ? colour(x) : ""))).size > 1) {
      header.querySelectorAll(".ico").forEach((b) => b.remove());
      header.append(button(`Add ${part.toLowerCase()}`, "plus", () => { putKey(part); if (kept) notify(kept === 1 ? "1 icon kept its own colours." : `${kept} icons kept their own colours.`); }, part.toLowerCase())); // "3 layers fill"
      if (part === "Stroke") header.append(button("Remove stroke", "minus", () => secs.forEach((x) => x.querySelector(':scope > header [aria-label="Remove stroke"]')?.dispatchEvent(new MouseEvent("click")))));
      sec.classList.remove("empty");
      const note = said(part === "Fill" ? "Mixed fills" : "Mixed strokes");
      if (part === "Stroke" && has.every(Boolean)) sec.querySelector(".fld.color").closest(".g").replaceWith(note); // its style and weight stay, shared or Mixed
      else { [...sec.children].forEach((x) => x !== header && x.remove()); sec.append(note); }
    }
  }
  // Effects: the rows when every layer has the same list; else "Mixed effects" and +, which makes each list one default shadow.
  if (part === "Effects") {
    const list = (x) => [...x.querySelectorAll("input, select")].map((i) => (i.localName === "select" ? i.value : i.value || i.placeholder)).join("|");
    if (new Set(secs.map(list)).size > 1) {
      header.querySelectorAll(".ico").forEach((b) => b.remove());
      header.append(button("Add effects", "plus", () => putKey("Effects"), "effects"));
      sec.querySelectorAll(".effect").forEach((x) => x.remove()); sec.classList.remove("empty");
      sec.append(said("Mixed effects"));
    }
  }
  // Position: X, Y, the align buttons and the constraints only when every one is placed absolutely in the same parent; then the
  // align buttons line them up to each other (Align left: each left at the leftmost left). Rotation and the flips act on each.
  if (part === "Position") {
    const abs = layers.every(({ m }) => /absolute|fixed/.test(m.look?.position || m.computed?.position || ""));
    const one = layers.every(({ screen, el }) => screen === layers[0].screen && el.parentElement === layers[0].el.parentElement);
    const aligns = [...sec.querySelectorAll('[data-field="Align horizontally"] button, [data-field="Align vertically"] button')];
    // The absolute toggle (review 2, 2026-12-04): pressed when all are absolute, not when none is; some: "mixed", and a press makes
    // the others absolute where they are (each its own way); pressed for all, a press puts them all back. One step: "N layers position".
    const toggle = sec.querySelector("[data-abs]"), toggles = secs.map((x) => x.querySelector("[data-abs]"));
    if (toggle && toggles.every(Boolean)) {
      const on = toggles.map((t) => t.getAttribute("aria-pressed") === "true"), all = on.every(Boolean), none = !on.some(Boolean);
      const label = all ? "Put them back in their parents' layout" : none ? "Absolute position: take them out of their parents' layout" : "Absolute position: take them all out of their parents' layout";
      toggle.replaceWith(h("button", { type: "button", class: "ico", "aria-label": label, title: label, "aria-pressed": all ? "true" : none ? "false" : "mixed", "data-many": "",
        onclick: async () => {
          // Each layer's box measured first (the toggle's own measure), then all written in one step (V8): the writes share one group
          // even if the selection changed while they were measured. A press while any is measured is the same press.
          const acts = toggles.map((t) => absActs.get(t)), go = on.map((v) => all || !v);
          if (!acts.every(Boolean)) return together(() => toggles.forEach((t, i) => { if (go[i]) t.dispatchEvent(new MouseEvent("click")); }), "position");
          if (acts.some((a, i) => go[i] && a.pending())) return;
          const press = { cancelled: false };
          absWaiting.add(press);
          let ms;
          try { ms = all ? [] : await Promise.all(acts.map((a, i) => (go[i] ? a.measure() : null))); } finally { absWaiting.delete(press); }
          if (press.cancelled) return; // ⌘Z while they were measured
          const was = editGroup; editGroup = Date.now() + Math.random();
          try { together(() => acts.forEach((a, i) => { if (go[i]) a.write(all ? null : ms[i]); }), "position"); } finally { editGroup = was; }
        } }, icon("absolute", { size: 14 })));
    }
    if (!abs || !one) {
      const why = !abs ? "Some of them are placed by their parent's auto layout" : "They are in different parents";
      for (const f of sec.querySelectorAll('[data-field="X"], [data-field="Y"]')) { f.classList.add("off"); f.title = why; f.querySelector("input").disabled = true; }
      for (const b of aligns) b.disabled = true;
      aligns[0]?.closest(".g").setAttribute("title", why);
      for (const c of sec.querySelectorAll(".cons select, .cons button")) { c.disabled = true; c.closest(".fld")?.classList.add("off"); }
      sec.querySelector(".cons")?.setAttribute("title", why);
    } else {
      const box = layers.map(({ m }) => ({ x: m.look?.x ?? 0, y: m.look?.y ?? 0, w: m.look?.w ?? 0, h: m.look?.h ?? 0 }));
      const L = Math.min(...box.map((b) => b.x)), R = Math.max(...box.map((b) => b.x + b.w)), T = Math.min(...box.map((b) => b.y)), B = Math.max(...box.map((b) => b.y + b.h));
      const to = { left: () => L, hcenter: (b) => (L + R) / 2 - b.w / 2, right: (b) => R - b.w, top: () => T, vcenter: (b) => (T + B) / 2 - b.h / 2, bottom: (b) => B - b.h };
      const KIND = { "Align left": "left", "Align horizontal centres": "hcenter", "Align right": "right", "Align top": "top", "Align vertical centres": "vcenter", "Align bottom": "bottom" };
      for (const b of aligns) { // a copy: without the shown layer's own press, which aligns it to its parent
        const k = KIND[b.getAttribute("aria-label")], mine = b.cloneNode(true);
        mine.dataset.many = ""; mine.addEventListener("click", () => together(() => box.forEach((x, i) => acts[i]?.align(k, to[k](x)))));
        b.replaceWith(mine);
      }
    }
  }
  // Layout: Alignment and Gap only when they all flow alike; the title "Layout" unless all are in auto layout.
  if (part === "Layout") {
    if (new Set(secs.map((x) => x.dataset.flow)).size > 1) for (const f of [...sec.querySelectorAll('[data-field="Alignment"], [data-field="Gap"]')]) dropControl(f);
    if (secs.some((x) => x.dataset.part !== "Auto layout")) header.querySelector("h2").textContent = "Layout";
  }
  mergeControls(sec, secs);
  // A colour row shared by all: the picker writes each of them, and draws a moving colour on each.
  for (const f of sec.querySelectorAll(".fld.color[data-pick]")) {
    const pick = f.dataset.pick, keys = layers.map(({ screen, el }) => `${screen.file}|${idOf(screen, el)}|${pick}`), rows = keys.map((k) => colorRows.get(k));
    if (rows.every(Boolean)) colorRows.set(keys[0], { ...rows[0], set: (css, label) => together(() => rows.forEach((r) => r.set(css, label))), live: (css) => rows.flatMap((r) => r.live?.(css) || []) });
  }
  // Rows left with nothing in them go, with the label over them.
  for (const r of [...sec.querySelectorAll(".g:not(.labels)")]) if (!r.querySelector(CONTROLS)) r.remove();
  for (const r of [...sec.querySelectorAll(".g.labels")]) if (!r.nextElementSibling?.matches(".g:not(.labels)")) r.remove();
  for (const l of [...sec.querySelectorAll(":scope > .lbl")]) if (!l.nextElementSibling || l.nextElementSibling.matches(".lbl, .g:has(> label.check)")) l.remove(); // a boolean's row has its name beside it, never a label over it
}
/** Each control of the shown section against the same one in every twin: shared, or Mixed; there in all, or taken out. */
function mergeControls(sec, secs) {
  const maps = secs.map((x) => { const map = new Map(); for (const c of x.querySelectorAll(CONTROLS)) { const k = controlKey(c); if (!map.has(k)) map.set(k, c); } return map; });
  const unpress = new Set(), offWhy = new Map(); // a control turned off here: the reason its twin gives, put on once it is merged (F7)
  for (const c of [...sec.querySelectorAll(CONTROLS)]) {
    if (!sec.contains(c) || c.dataset.many != null) continue; // gone with its field; or made here for all of them
    if (c.matches(".chip, .choose")) continue; // they open a list for the field, whose input says whether the layers differ
    const twins = maps.map((m) => m.get(controlKey(c)));
    if (twins.some((t) => !t)) { if (c.classList.contains("detach")) c.remove(); else dropControl(c.closest("[data-field]") || c); continue; }
    if (!c.disabled && twins.some((t) => t.disabled)) {
      // Off because one of the layers can't take it: its twin's own reason (on the control, or on its field) goes with it, so a
      // control off for several selected says why, as it does for one (F7; canvas-silent-refusals.md, item 1).
      const off = twins.find((t) => t.disabled), why = off.title || off.closest(".fld")?.title || "";
      c.disabled = true; if (c.localName === "input") c.closest(".fld")?.classList.add("off");
      if (why) offWhy.set(c, why);
    }
    const differ = (of) => new Set(twins.map(of)).size > 1;
    if (c.localName === "span") { if (differ((t) => t.textContent)) c.textContent = "Mixed"; }
    else if (c.localName === "button") { if (c.hasAttribute("aria-pressed") && differ((t) => t.getAttribute("aria-pressed"))) unpress.add(c.closest("[data-field]") || c); }
    else if (c.localName === "select") {
      for (const o of c.options) if (twins.some((t) => [...t.options].some((x) => x.value === o.value && x.disabled))) o.disabled = true; // Fill: off when any cannot fill
      if (differ((t) => `${t.value}|${t.selectedOptions[0]?.textContent || ""}`)) {
        // A mode beside a number that already reads Mixed is its chevron only: not "W Mixed Mixed" (review 2, 2026-12-04).
        const quiet = c.classList.contains("mode") && !!c.closest(".fld")?.querySelector("input.mixed");
        const o = h("option", { value: "", hidden: true, disabled: true }, quiet && !c.closest(".size") ? "" : "Mixed"); // in W and H the word is the span: the control still says Mixed
        c.prepend(o); o.selected = true;
        c.classList.remove("token", "inherit", "unset"); c.classList.add("mixed");
        // W's and H's word says Mixed, whole; beside a number that reads Mixed, nothing: the chevron comes on hover (V6).
        const word = c.closest(".size")?.querySelector(".word");
        if (word) word.textContent = quiet ? "" : "Mixed";
        else if (c.classList.contains("mode") && !quiet && !c.closest(".size")) c.style.minWidth = "calc(6ch + 20px)";
        const f = c.closest(".fld"); f?.querySelector(".detach")?.remove(); if (f?.title && c.closest(".fld.pick")) f.title = "";
      }
    } else if (c.type === "checkbox") { // Mixed: a click turns it on for all, the tri-state way (Figma's); it sits unchecked under the look (2026-12-04)
      if (differ((t) => t.checked)) { c.indeterminate = true; c.checked = false; c.dataset.mixed = ""; }
    }
    else {
      const shown = (i) => (i.classList.contains("token") ? `token ${i.value}` : i.value || i.placeholder);
      if (!differ(shown)) { if (!c.value && twins.some((t) => t.value)) c.value = c.placeholder; continue; } // set on some, in force on others, the same: as set
      const f = c.closest(".fld"), chip = c.classList.contains("token");
      Object.assign(c, { value: "Mixed", placeholder: "", title: "", hidden: false, readOnly: false });
      c.classList.remove("token", "inherit", "expr"); c.classList.add("mixed"); c.style.minWidth = "5.5ch"; c.style.removeProperty("--chip");
      f?.querySelector(".detach")?.remove(); f?.querySelector(".chip")?.remove(); if (chip && f) f.title = "";
      // Mixed, the field offers Choose token, which binds every one of them (ux spec item 3).
      const acts = f && tokenFields.get(f);
      if (acts?.canChoose && !f.querySelector(".choose")) f.insertBefore(slotBtn("choose", (b) => acts.choose(b)), c.nextSibling);
      // Focus selects it, so what is typed replaces it.
      let fresh = false;
      c.addEventListener("focus", () => { fresh = true; c.select(); });
      c.addEventListener("mouseup", (e) => { if (fresh) e.preventDefault(); fresh = false; });
    }
  }
  for (const [c, why] of offWhy) { if (!sec.contains(c)) continue; c.title = why; const f = c.localName === "input" && c.closest(".fld"); if (f) f.title = why; } // after Mixed, which empties a title; the field, with its input off
  for (const u of unpress) for (const b of u.matches("button") ? [u] : u.querySelectorAll("button[aria-pressed]")) { b.setAttribute("aria-pressed", "false"); b.classList.remove("on"); b.querySelector(".bars")?.remove(); }
  // What is done on the shown one is done on each twin's, as one step.
  const twinsOf = (c) => maps.map((m) => m.get(controlKey(c))).filter(Boolean);
  const routed = (c) => c && sec.contains(c) && c.dataset.many == null && c.dataset.ui == null; // ui: how the panel shows (each side, each corner), not a write
  sec.addEventListener("change", (e) => {
    const c = e.target;
    if (!routed(c) || !/^(input|select)$/.test(c.localName)) return;
    e.stopPropagation();
    const was = state.done;
    if (c.type === "checkbox") { const on = c.dataset.mixed != null || c.checked; together(() => { for (const t of twinsOf(c)) if (t.checked !== on) { t.checked = on; t.dispatchEvent(new Event("change")); } }); }
    else if (c.localName === "select") {
      const v = c.value, said = c.selectedOptions[0]?.textContent || v;
      together(() => { for (const t of twinsOf(c)) {
        let o = [...t.options].find((x) => x.value === v);
        if (o && /^(min|max)$/.test(v) && o.textContent !== said) continue; // "Clear min width" goes to those that have one, "Add" to those that don't
        if (!o) t.append((o = h("option", { value: v }, said))); // a weight its font lacks, a screen that is its own: written all the same
        if (o.disabled || (c.classList.contains("mixed") && t.value === v)) continue; // over Mixed: only those not on it already
        t.value = v; t.dispatchEvent(new Event("change"));
      } });
    } else {
      const v = c.value.trim();
      // Nothing typed over Mixed, or the word itself: nothing is written.
      if (!/^mixed$/i.test(v) && !(c.classList.contains("mixed") && !v)) together(() => { for (const t of twinsOf(c)) { t.value = v; t.dispatchEvent(new Event("change")); } });
    }
    if (state.done === was) renderRight(); // nothing written: the fields show again what they had
  }, true);
  sec.addEventListener("keydown", (e) => {
    const c = e.target;
    if (!routed(c) || c.localName !== "input" || c.type !== "text" || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.stopPropagation(); e.preventDefault();
    together(() => { for (const t of twinsOf(c)) t.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, shiftKey: e.shiftKey, altKey: e.altKey, cancelable: true })); }); // each from its own value
  }, true);
  sec.addEventListener("click", (e) => {
    const c = e.target.closest?.("button");
    if (!routed(c) || c.classList.contains("swatch")) return; // the swatch opens the picker, which writes them all
    e.stopPropagation(); e.preventDefault();
    if (c.disabled) return;
    // A toggle on for only some of them (shown off, Mixed) is turned on for the others; one on for all is pressed for all.
    const off = c.getAttribute("aria-pressed") === "false";
    together(() => { for (const t of twinsOf(c)) if (!t.disabled && !(off && t.getAttribute("aria-pressed") === "true")) t.dispatchEvent(new MouseEvent("click", { shiftKey: e.shiftKey, altKey: e.altKey })); });
  }, true);
}

/** Design | Prototype | Inspect, as Figma's panel is headed (owner, 2026-12-03; Prototype, proto-spec.md step 2, 2026-12-07):
 *  what a designer changes, where a tap goes, the code beneath it. The tab chosen is kept; anything else kept reads as Design. */
const INSPECTOR_TABS = [["design", "Design"], ["prototype", "Prototype"], ["inspect", "Inspect"]];
const tabNow = () => state.tab || (state.tab = INSPECTOR_TABS.some(([id]) => id === store.get("baker.tab", "design")) ? store.get("baker.tab", "design") : "design");
const showInspectorTab = (id) => { state.tab = id; store.set("baker.tab", id); renderRight(); canvas.draw(); }; // the arrows show with Prototype only
function inspectorTabs() {
  const TABS = INSPECTOR_TABS, go = (id, focus = false) => { showInspectorTab(id); if (focus) $(`tab-${id}`)?.focus(); };
  return h("div", { id: "inspector-tabs", role: "tablist", "aria-label": "Inspector" }, ...TABS.map(([id, title], i) => h("button", { type: "button", role: "tab", id: `tab-${id}`, "aria-selected": String(tabNow() === id), tabindex: tabNow() === id ? "0" : "-1",
    onclick: () => go(id), onkeydown: (e) => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); go(TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length][0], true); } } }, title)));
}
/** ⇧E (proto-spec.md step 2): the Edit tool with the Prototype tab; with both already, back to Design (Figma's Shift E). */
function prototypeKey() {
  if (state.ui === "edit" && tabNow() === "prototype") return showInspectorTab("design");
  if (state.ui !== "edit") setMode("edit");
  showInspectorTab("prototype");
}
// ── The arrows between frames (proto-spec.md step 3) ──
// While the Prototype tab is open, every link of every frame on the page shown is drawn on the canvas: from its layer to the
// frame it goes to, or to a node beside its frame (back, another page, a screen not in the file). Which links a frame has is
// read from its screen's source by the rule a tap follows (frames.js linkOf), again after every change, so a link set, removed,
// undone or written by the model is drawn in the next frame. Where each layer is drawn comes from its frame: asked each time
// the frame's document loads (an edit draws it again) and on every build (a page, a frame resized), and kept, so a frame shown
// as a picture below 40% keeps the boxes of its last load. A frame does not have to be on screen to answer: shown as a picture,
// its document is only hidden, and still laid out. Asking writes nothing into a screen (C8).
canvas.showLinks = () => state.view === "editor" && state.ui === "edit" && tabNow() === "prototype" && !focus && !looking();
const linkBoxesOf = new WeakMap(); // frame → Map(layer id → its box [x, y, w, h] in frame px, or null: not shown), its last answer
function measureLinks(frame) {
  if (!frame.linksWatched) { frame.linksWatched = true; frame.iframe.addEventListener("load", () => measureLinks(frame)); }
  linkMap(frame).then((got) => {
    if (!got || !canvas.items.some((it) => it.frame === frame)) return;
    linkBoxesOf.set(frame, new Map(got.map((g) => [g.id, g.box])));
    syncLinks();
  });
}
// A link an instance carries from its component is drawn only while that instance, or a layer in it, is selected, as Figma draws
// inherited connections (owner, 2026-12-17, Q2 of the component links spec); the component's own and an instance's own always are.
let linkWraps = new Set();
/** The instances that hold a selected layer (or are selected), every one around it. */
function selectedWraps() {
  const out = new Set(), list = state.multi?.length ? state.multi : state.sel ? [state.sel] : [];
  for (const m of list) for (let w = m.el?.closest?.(`[${INSTANCE}]`); w; w = w.parentElement?.closest(`[${INSTANCE}]`)) out.add(w);
  return out;
}
/** A selection that moves into, out of or between instances draws the arrows again. */
function relinkFor() {
  const now = selectedWraps();
  if (now.size !== linkWraps.size || [...now].some((w) => !linkWraps.has(w))) syncLinks();
}
function syncLinks() {
  const out = [], wraps = (linkWraps = selectedWraps()), tied = new Map();
  for (const item of canvas.items) {
    const frame = item.frame, screen = frame.screen, boxes = linkBoxesOf.get(frame);
    if (item.held) continue; // no document: no links of its own
    for (const source of screen.doc.querySelectorAll("[data-go], a[href]")) {
      const to = linkOf(source);
      if (!to) continue;
      const tie = linkTie(screen, source, tied), from = tie && !tie.own ? tie.name : "";
      if (from && !wraps.has(tie.wrap)) continue; // carried from its component, and its instance not selected (Q2)
      const id = screen.ids.get(source), box = boxes && id ? boxes.get(id) : undefined;
      if (box === null) continue; // its frame does not show it
      const el = layerEl(screen, source) || source, layer = findLayer(layersOf(screen), el)?.name || "Layer";
      const link = { item, el, source, box: box || null, target: null, node: null, tag: "", title: "" }; // source: what carries the link (step 4 writes there)
      const dest = to === "back" ? null : linkScreen(to); // a held screen is gone to as any (held-gaps §4)
      const there = dest && (canvas.items.find((i) => i.frame.screen === dest && i.frame.theme === frame.theme) || canvas.items.find((i) => i.frame.screen === dest));
      const page = dest && !there ? state.pages?.find((p) => p.id !== state.page && filesOf(p).has(dest.file)) : null;
      if (to === "back") Object.assign(link, { node: "back", title: `${layer} → Back` });
      else if (there) Object.assign(link, { target: there, title: `${layer} → ${there.name}` });
      else if (page) { const head = labelOf(dest, frame.theme, false).name, tag = `${head} on ${page.name}`; Object.assign(link, { node: "page", head, tag, title: `${layer} → ${tag}` }); }
      else if (!dest) Object.assign(link, { node: "missing", tag: "Not in this file", title: `${layer} → Not in this file` });
      else continue; // a screen of this page that is not on the canvas (a blank one, kept off it): nothing to point at
      if (from) link.title += ` · from ${from}`; // drawn as any arrow; its title says where it comes from (§3)
      out.push(link);
    }
  }
  canvas.links = out;
  if (canvas.arrowHover) canvas.arrowHover = out.find((l) => Canvas.sameLink(l, canvas.arrowHover)) || null;
  canvas.draw();
}
/** A press on an arrow: its link's layer is selected, as a press on the layer selects it (⇧: added, or taken out); the view
 *  stays where it is (C6). */
function onArrow(link, shift) {
  if (!shift) return select(link.item, link.el);
  const el = layerEl(link.item.frame.screen, link.el), cur = state.multi?.length ? state.multi : state.sel ? [{ item: state.sel.item, el: state.sel.el }] : [];
  const same = (m) => m.item === link.item && m.el === el;
  setMany(cur.some(same) ? cur.filter((m) => !same(m)) : [...cur.filter((m) => !!m.el === !!el), { item: link.item, el }]);
}
canvas.onArrow = onArrow;
// ── Drag from a layer to a frame (proto-spec.md step 4) ──
// The canvas draws the handle and the line (canvas.js); here is where a handle may be and what a drop writes. A handle is only
// where On tap is offered (prototypeParts): one layer, not the screen's root, for someone who can edit (showLinks). A drop
// writes as On tap does: data-go on the layer, one undo step, followed into the states as any edit, so it is real markup in
// the file (V8, D3). Reading the boxes it is drawn from writes nothing (C8).
canvas.linkable = (item, el) => canvas.showLinks() && !!el && el !== rootOf(item.frame.screen) && item.frame.screen.doc.contains(el) && !(state.multi?.length > 1);
/** A drop. from: { item, el, link } (link: the arrow whose end was dragged, else a new link from el); to: a frame of the page,
 *  "own" (a frame of the layer's own screen), or null (the empty canvas, a heading). Returns false when it refuses the drop
 *  (and says why), so the canvas removes the line at once rather than fading it over the arrow that stays. */
canvas.onLink = (from, to) => {
  const screen = from.item.frame.screen, source = from.link ? from.link.source : from.el;
  if (!source || !screen.doc.contains(source)) return false; // an undo meanwhile took the layer away: nothing to write on
  if (to === "own") return void notify("A layer can't link to the screen it's on."), false;
  const layer = findLayer(layersOf(screen), layerEl(screen, source) || source)?.name || "Layer";
  if (!to) { // an arrow's end dropped off any frame: its link goes (data-go, and an href to a screen: unlink), and On tap reads None
    if (!from.link) return; // a new line dropped there writes nothing
    return void linkEdit(screen, source, `Remove link from ${layer}`, () => unlink(source));
  }
  if (to.held) return void notify(HELD_FIRST), false; // no link to a held place until its code is out (#39 §5)
  const dest = to.frame.screen, stem = dest.file.replace(/\.html$/, "");
  if (from.link && linkOf(source) === stem) return; // dropped on the frame it already goes to: nothing written
  if (!from.link) select(from.item, from.el); // the layer is selected, and On tap shows where it now goes
  // The first link on a page with no start sets it, in the same undo step (proto-spec.md step 5, L).
  const had = linkOf(source) || "", at = state.done, told = $("toast").textContent;
  linkEdit(screen, source, `Link to ${nameOf(dest.file).label}`, () => source.setAttribute("data-go", stem));
  firstLinkStart(screen, had, at, told);
};

// The panel keeps its place, as Figma's does (owner's report, 2026-12-05): drawn again for the same selection and tab (a value
// written, a field focused, a menu, the picker, a measure answer), it stays where it was scrolled. Only a full panel says where
// that is: one drawn while the layer is measured again is short, so it is held at the full one's height meanwhile, and the
// browser does not put it back to the top. Each tab keeps its own place for the selection: back on Design, it is where Design
// was; first opened, a tab is at its top (ux review, 2026-12-05). Another selection opens both at the top.
let place = { key: null, tab: null, at: {} }; // at: for each tab, { top, height }
// The file read again (C6, L5): the panel's place, kept for the layer that was selected, found again by its data-layer, since its
// element and id may be new. Taken just before the reading; used by the first panel drawn for that layer, else dropped after it.
let placeCarry = null;
function carryPlace() {
  const right = $("right"), sel = state.sel, layer = sel ? (sel.el ? sel.el.getAttribute(LAYER) : "") : null;
  if (layer == null || manyLayers() || place.key !== placeKey()) return null;
  if (place.tab && !right.querySelector(":scope .measuring")) place.at[place.tab] = { top: right.scrollTop, height: right.scrollHeight }; // where it is scrolled now
  return { file: sel.item.frame.screen.file, layer, place };
}
const carried = (key) => {
  const c = placeCarry, sel = state.sel;
  if (!c || !sel || manyLayers() || sel.item.frame.screen.file !== c.file || (sel.el ? sel.el.getAttribute(LAYER) : "") !== c.layer) return null;
  placeCarry = null;
  return { ...c.place, key };
};
const placeKey = () => { const sel = state.sel, screen = sel?.item.frame.screen; return manyKey() || (sel ? `${screen.file}|${sel.el ? idOf(screen, sel.el) : ""}` : ""); };
function renderRight() {
  if (VIEW || state.access === "viewer") return; /* someone only looking has no inspector: nothing is read for it */
  if (batch) return; // several layers being changed: drawn once, after (together)
  const right = $("right"), key = placeKey(), tab = tabNow(), had = document.activeElement;
  if (had && had !== right && right.contains(had) && had.matches("input, select, button")) panelFocus = { key: controlKey(had), place: key, until: Date.now() + 2500 };
  if (key !== place.key) place = carried(key) || { key, tab: null, at: {} };
  else if (place.tab && !right.querySelector(":scope .measuring")) place.at[place.tab] = { top: right.scrollTop, height: right.scrollHeight };
  const moved = place.tab !== tab;
  place.tab = tab;
  drawRight(right);
  fitChips(right);
  queueMicrotask(() => tokenList.follow()); // the token list follows its field, or goes with it
  refocus(right, key);
  const at = place.at[tab];
  if (!at) { if (moved) right.scrollTop = 0; return applyFindingAt(right, key); }
  const hold = right.querySelector(":scope .measuring") && h("div", { class: "hold", "aria-hidden": "true" });
  if (hold) { hold.style.height = `${at.height}px`; right.append(hold); }
  right.scrollTop = at.top;
  applyFindingAt(right, key); // a finding's press opens Design at its section (L5's one exception)
}
function refocus(right, key) {
  const want = panelFocus;
  if (!want) return;
  if (Date.now() > want.until || want.place !== key) return void (panelFocus = null);
  const now = document.activeElement;
  if (now && now !== document.body) { if (right.contains(now)) panelFocus = null; return; } // the keyboard is somewhere already
  const c = [...right.querySelectorAll("input, select, button")].find((x) => !x.disabled && controlKey(x) === want.key);
  if (c) { c.focus({ preventScroll: true }); panelFocus = null; }
}
function drawRight(right) {
  colorRows.clear(); queueMicrotask(followPicker); // the colour picker follows its row, once the panel is drawn
  queueMicrotask(followShowFocus); // a Show again pressed here keeps the keyboard (A12, rule 3)
  const sel = state.sel;
  // The tabs show whenever the panel does, with nothing selected too (proto-spec.md step 2): the tab is the one chosen.
  right.dataset.tab = tabNow();
  // A held place (#39 §5): the card in place of the properties, with the same button: the keyboard's way to it (C4, C5).
  if (sel?.item.held && !(state.multi?.length > 1)) { right.replaceChildren(inspectorTabs(), h("section", { class: "held-panel" }, heldCard(sel.item.frame.screen.file, "panel"))); return dressRight(); }
  // A stuck screen selected whole (frame-block A12, rule 1): its card here too, the keyboard's way to Show again (the canvas's is the pointer's).
  if (sel?.item.frame.stuck && !sel.el && !(state.multi?.length > 1)) { right.replaceChildren(inspectorTabs(), h("section", { class: "held-panel" }, stuckCard(sel.item.frame, "panel"))); return dressRight(); }
  if (tabNow() === "prototype") { right.replaceChildren(inspectorTabs(), ...prototypeParts(sel)); return dressRight(); }
  if (manyLayers()) return renderMany(right);
  if (state.multi?.length > 1) {
    const layers = state.multi.some((m) => m.el);
    return right.replaceChildren(inspectorTabs(), h("section", {}, h("h2", {}, `${state.multi.length} ${layers ? "layers" : "screens"} selected`),
      h("p", { class: "empty" }, "A prompt changes each of them in turn. Shift-click adds one or takes it out; Esc lets them all go."),
      ...state.multi.slice(0, 40).map((m) => row(layers ? "Layer" : "Screen", m.el ? (findLayer(layersOf(m.item.frame.screen), m.el)?.name || "layer") + " · " + m.item.name : m.item.name))));
  }
  // Nothing selected: what to do, under the tab that names the panel (its own "Design" heading would say it twice).
  if (!sel) return right.replaceChildren(inspectorTabs(), h("p", { class: "empty" }, "Select a screen, then click inside it to change a layer."));
  const screen = sel.item.frame.screen;

  if (!sel.el) {
    const layers = layersOf(screen);
    const count = (list) => list.reduce((n, l) => n + 1 + count(l.children), 0);
    // The file and its slugs are code: Inspect says them, Design does not (review item 11, 2026-12-04).
    const code = tabNow() === "inspect";
    const head = frameOf(screen.file) ? frameSection(frameOf(screen.file), sel.item) : h("section", {}, h("h2", {}, "Frame"), code && row("File", screen.file), code && row("Screen", slugOf(screen.file)), code && row("State", stateOf(screen.file)),
      state.ds.themes && row("Theme", sel.item.frame.theme),
      // Not fields: a screen's size is the file's screen size (owner, 2026-12-04), so they read as set elsewhere.
      metrics([["W", DEVICE.width], ["H", DEVICE.height]], { class: "metrics off", title: $("device")?.hidden ? "The design system's screen size" : "Set by the screen size in the top bar" }));
    // Not loaded (§1): the line and its Show again first in Design; the rest is read from the markup, as it is.
    const unloaded = sel.item.frame.unloaded && !looking() ? h("section", { class: "unloaded" }, h("p", { class: "empty" }, UNLOADED_LINE), againButton([sel.item.frame], `Show “${nameOf(screen.file).label}” again`, UNLOADED_TIP)) : null;
    right.replaceChildren(inspectorTabs(), ...(tabNow() === "design" ? [unloaded, head, statesSection(screen), fitSection(screen, sel.item)].filter(Boolean) : [head, historySection(screen),
      h("section", {}, h("h2", {}, "Content"), row("Layers", count(layers)), state.ds.standIn && row("Placeholders", screen.doc.querySelectorAll(`[${state.ds.standIn}]`).length), row("Design system", [state.ds.name, state.ds.release].filter(Boolean).join(" ") || "none"),
        state.saved?.[screen.file]?.release && row("Last saved with", `release ${state.saved[screen.file].release}${state.ds.release && state.saved[screen.file].release !== state.ds.release ? ` · the system is now ${state.ds.release}` : ""}`)), checkSection(screen, sel.item)]).filter(Boolean)); // Check last (C2 step 4) // what is not there is left out, not written as "null"
    return dressRight();
  }

  const el = sel.el, layer = findLayer(layersOf(screen), el);
  const base = defaultOf(screen), twin = base !== screen && !looking() ? sameIn(base, el) : null;
  // What is selected heads Inspect: its name and what it is (an instance, a placeholder, an element of the markup). The code is
  // here, not in its name (V10): the element as written, tag and classes, cut in the middle (V2), the start tag in its tooltip.
  const written = layer.instance ? "instance" : [el.localName, ...el.classList].join("."), startTag = `<${el.localName}${el.classList.length ? ` class="${el.getAttribute("class").trim()}"` : ""}>`;
  const head = h("section", { class: "fig head", id: "layer-head" }, h("header", {}, h("h2", {}, layer.name), h("span", { class: "spacer" }), h("code", { class: "kind", "data-name": layer.instance ? null : written, title: layer.instance ? "An instance of a component of this file" : `The element in the screen's markup: ${startTag}` }, written)),
    layer.proto && row("Placeholder", (el.getAttribute(state.ds.standIn) || "").replace(/\s+/g, " ").trim() === layer.name ? "Yes" : el.getAttribute(state.ds.standIn) || "Yes")); // its description is already its name
  if (tabNow() === "inspect") {
    // The box as Design says it: X and Y in its parent, its own size before any rotation; by the number rule.
    const box = sel.layout || (sel.rect && { x: sel.rect.x, y: sel.rect.y, w: sel.rect.width, h: sel.rect.height });
    // A part the system's script drew (C15 §5, V10): the element and its classes, and why it is in no markup. Nothing here writes.
    if (isDrawn(el) && !sel.unread) { // on a stuck screen the reason line and its Show again win (frame-block A11, A12; Canvas, 2026-12-16)
      head.querySelector("code.kind")?.setAttribute("title", startTag);
      head.append(h("p", { class: "note" }, "Not in the screen’s markup: the design system’s script adds it when the screen runs."));
      right.replaceChildren(inspectorTabs(), head, box ? h("section", { id: "box", title: "X and Y from its parent's top left; its size before any rotation, as Design shows them" }, h("h2", {}, "Box"), metrics([["X", fmt(box.x)], ["Y", fmt(box.y)], ["W", fmt(box.w)], ["H", fmt(box.h)]])) : h("p", { class: "empty" }, sel.silent ? SILENT_ONE : "Measuring…"),
        el.classList.length ? h("section", { id: "classes" }, h("h2", {}, "Classes"), h("div", { class: "classes" }, ...[...el.classList].map((c) => h("code", {}, c)))) : null);
      return dressRight();
    }
    const code = [codeLayout(screen, el, layer, sel.computed), styleSection(screen, el, layer), classSection(screen, el, layer), attributeSection(screen, el, layer)], part = partOfInstance(el);
    if (part) lockDrawn(code, PART_OF(part.getAttribute(INSTANCE))); // read only: a part of an instance takes its link and its words, nothing else (Q1)
    else if (layer.instance && turnsIntoLayer(el)) lockDrawn(code, OLDER_FORM(el.getAttribute(INSTANCE)));
    right.replaceChildren(inspectorTabs(), head, ...(box ? [h("section", { id: "box", title: "X and Y from its parent's top left; its size before any rotation, as Design shows them" }, h("h2", {}, "Box"), metrics([["X", fmt(box.x)], ["Y", fmt(box.y)], ["W", fmt(box.w)], ["H", fmt(box.h)]]))] : sel.unread ? stuckLine(sel.item.frame) : [h("p", { class: "empty" }, sel.silent ? SILENT_ONE : "Measuring…")]),
      ...code, checkSection(screen, sel.item, el));
    return dressRight();
  }
  const out = [inspectorTabs(), twin && twin.outerHTML !== el.outerHTML && h("section", { id: "own-layer" }, h("h2", {}, "This state"), h("p", { class: "note" }, `Changed in this state. In “${nameOf(base.file).state}” it is different, and changes made there no longer reach it.`),
      h("button", { type: "button", class: "quiet", id: "reset-layer", title: `Reset to ${nameOf(base.file).state}`, onclick: () => { const copy = screen.doc.importNode(twin, true); replace(screen, el, copy, `Reset ${layer.name} to ${nameOf(base.file).state}`, copy); } }, `Reset to ${nameOf(base.file).state}`))];
  // The head (name, element, Stand-in) is Inspect's only (owner, 2026-12-05: "the element info on the property bar is not
  // helpful, pls hide it"). The name is in the layers list; an instance says so in its Component section.


  // An instance, or a text in one (D2): what it is an instance of, and the way to its component.
  const wrap = layer.instance ? el : el.parentElement?.closest(`[${INSTANCE}]`), part = isDrawn(el) ? null : partOfInstance(el); // part: a layer inside an instance, no text (Q1)
  if (wrap) {
    const name = wrap.getAttribute(INSTANCE), master = componentNamed(name), outer = partOfInstance(wrap), own = master && hasOwnContent(wrap, bodyOfComponent(name, wrap)); // outer: an instance nested in another is that one's structure; own: its own layers inside, left as written
    out.push(h("section", { id: "instance" }, h("h2", {}, "Component"),
      h("p", { class: "note" }, own ? OPEN_WORDS.section(name) : master ? `An instance of ${name}: it follows the component, and keeps what was changed on it here.` : `${name} is not a component of this file any more.`),
      h("div", { class: "actions" },
        master && h("button", { type: "button", id: "edit-component", onclick: () => openComponent(master) }, "Edit component"),
        h("button", { type: "button", class: "quiet", id: "detach-instance", disabled: !!outer, title: outer ? PART_OF(outer.getAttribute(INSTANCE)) : null, onclick: () => edit(screen, wrap, `Detach ${name}`, () => detach(wrap, bodyOfComponent)) }, "Detach"),
        master && !own && resetButton(screen, wrap, name, master, outer)))); // Reset would write the component over its own layers
  }
  // A system component's properties (its props file): for an instance, its variant chooser, right under the Component section
  // (spec §3B), its rows enums and booleans first, then texts; off with C17's words inside another instance, and with the older
  // form's words while it is wrapped (the system's root is then the wrap's one top element); absent with no props file (D1).
  const ofMain = layer.instance && !part ? componentNamed(wrap.getAttribute(INSTANCE)) : null;
  const older = ofMain && wrap.children.length === 1 && formOf(wrap, fromBodyIn(screen, ofMain)) === "wrap" ? wrap.firstElementChild : null;
  const propsEl = isDrawn(el) ? null : layer.instance ? (older && state.engine.nodeFor(older)?.root === older ? older : el) : part ? null : el;
  const found = propsEl ? state.engine.nodeFor(propsEl) : null, hasProps = !!found && found.root === propsEl && found.node.props.length > 0;
  const propsOff = !hasProps || !layer.instance ? "" : part ? PART_OF(part.getAttribute(INSTANCE)) : propsEl !== el ? OLDER_FORM(wrap.getAttribute(INSTANCE)) : "";
  // A Baker-made component's set (§4.5): its Variant row first in the same section, off as the props file's rows are.
  const bset = layer.instance && !isDrawn(el) ? bakerVariants(wrap.getAttribute(INSTANCE)) : null;
  const bOff = !bset ? "" : part ? PART_OF(part.getAttribute(INSTANCE)) : ofMain && formOf(wrap, fromBodyIn(screen, ofMain)) === "wrap" ? OLDER_FORM(wrap.getAttribute(INSTANCE)) : "";
  const propsSection = (hasProps || bset) && (() => { const values = hasProps ? state.engine.read(propsEl, found.node) : {}; return figSection("Properties", [...(bset ? variantControl(screen, wrap, bset, bOff) : []), ...(!hasProps ? [] : (layer.instance ? chooserProps(found.node) : found.node.props).flatMap((p) => propControl(screen, propsEl, found.node, p, values[p.name], propsOff)))]); })();
  if (propsSection && layer.instance) out.push(propsSection);
  if (isDrawn(el) && !sel.unread) out.push(h("section", { id: "drawn-note" }, h("p", { class: "note" }, DRAWN))); // the reason at the top, not only on a hover (C15 §5)
  // An instance's own Icons section lists its icons and images as it did when its layers were its texts (before Q1), so a swap
  // there stays an override of it; a part of it has none.
  const media = isDrawn(el) || part ? null : assetSection(screen, layer.instance ? { ...layer, children: textsOf(layer.children) } : layer); // no swap for a drawn part (C15 §5)
  if (media) out.push(media);

  if (hasProps) { if (!layer.instance) out.push(propsSection); } else { // an instance with a set and no props file keeps its texts here
    // No schema for this component yet: the text it owns is what can be edited. A text that is a layer is one field, never
    // its parts (review, 2026-12-05: a <b> alone was offered).
    const parts = layer.isText ? [el] : textParts(layer);
    // Each text is named by what it is, from its element (2026-12-04): a label, a heading, a paragraph…; repeated names are
    // numbered in the order of the markup. The row's title is the element as the code has it ("span.lbl").
    const MEANS = { label: "Label", h1: "Heading", h2: "Heading", h3: "Heading", h4: "Heading", h5: "Heading", h6: "Heading", p: "Paragraph", button: "Button", a: "Link", li: "List item" }, seen = new Map();
    if (parts.length) out.push(figSection("Text", parts.flatMap((part) => {
      const kind = part === el ? "Text" : MEANS[part.localName] || "Text", count = (seen.get(kind) || 0) + 1, name = count > 1 ? `${kind} ${count}` : kind;
      seen.set(kind, count);
      // A text with line breaks or formatting inside is edited on the canvas, where they are kept (owner, 2026-12-05): here it
      // is read, all its words. In an instance, one with formatting is the component's (D2).
      if (!onlyText(part) || part.querySelector("br")) {
        const wrap = !onlyText(part) && part.parentElement?.closest(`[${INSTANCE}]`), says = wrap ? `This text has formatting inside. Change it on ${wrap.getAttribute(INSTANCE)}.` : "Double-click it on the canvas to edit";
        const input = textInput(allWords(part), () => {}); input.readOnly = true; input.tabIndex = -1; input.title = says;
        return figRow(name, figField(name, input, says, { off: true }));
      }
      return figRow(name, figField(name, textInput(part.textContent.replace(/\s+/g, " ").trim(), (v) => edit(screen, part, `${layer.name} ${name.toLowerCase()}`, () => { part.textContent = v; })), [part.localName, ...part.classList].join(".")));
    })));
  }
  // A layer on a stuck screen (A11): the sections read from its frame are not drawn, the reason is; those read from the file stay.
  // One whose frame didn't answer (N5): the same, with its own reason. A part of an instance: why its style is not changed here.
  if (part) out.push(h("p", { class: "empty", id: "instance-part" }, PART_OF(part.getAttribute(INSTANCE))));
  else out.push(...(sel.computed ? designParts(screen, el, layer, sel.computed, sel.layout, sel.faces, sel.named) : sel.unread ? stuckLine(sel.item.frame) : sel.silent ? [h("p", { class: "empty" }, SILENT_ONE)] : [h("p", { class: "empty measuring" }, "Measuring…")]));
  // Read only, every field with its reason (C15 §5; §10 decision 3). The tabs are the panel's, not the part's: they stay usable.
  if (isDrawn(el) && !sel.unread) lockDrawn(out.filter((n) => n && n.id !== "inspector-tabs"));
  else if (layer.instance && turnsIntoLayer(el)) lockDrawn(out.filter((n) => n && n.id !== "inspector-tabs" && n.id !== "instance"), OLDER_FORM(el.getAttribute(INSTANCE))); // its Component section stays usable
  out.push(fitSection(screen, sel.item, el)); // last: a row that comes while editing moves nothing below (K1 A). A review is the chat's, never Design's (C2 step 2, §7)
  right.replaceChildren(...out.filter(Boolean)); // what is not there is left out, not written as the word "null"
  dressRight();
}

/** Say something to the designer in the status line, and keep it there long enough to read. */
let noticeUntil = 0;
let toastEl = null; // kept: a dialog that holds it may replace its own content (Shell 3.4)
let toastWatched = false, toastFrom = null; // the element the keyboard came to the toast's action from (P7)
/** `hint`: what the designer can do about it, as [keys, words], shown beside the message: ["⌘Z", "to undo"]. */
// ── A picture from the internet (C3 §4.2): the frame's policy refuses every picture that isn't Baker's own (img-src: this
// address, data:, blob:), so a remote address in the screen's own markup is exactly a picture refused. Read from the inert
// document, never the frame: reading writes nothing (C8). The design system's own files are its view's note (§4.1). Said once
// per screen per open of the file, the screens of a build in one toast; a screen that gets one later by an edit says it then.
const remoteSeen = { flow: null, scanned: new Set(), told: new Set() }; // files read, files said; reset when another file opens
const REMOTE_ADDRESS = /^\s*(?:https?:)?\/\//i;
const remoteAddress = (v) => { if (!v || !REMOTE_ADDRESS.test(v)) return false; try { return new URL(v.trim(), location.href).origin !== location.origin; } catch { return false; } };
const remoteUrls = (css) => [...css.replace(/@font-face\s*\{[^}]*\}/gi, "").replace(/@import[^;]*;/gi, "").matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi)].some((m) => remoteAddress(m[2])); // fonts are the system's (§4.1)
function remotePicture(screen) {
  const doc = screen.doc, srcset = (v) => (v || "").split(",").some((part) => remoteAddress(part.trim().split(/\s+/)[0]));
  for (const el of doc.querySelectorAll("img, input[type=image], picture source, image, [style*='url(' i], style")) {
    const tag = el.localName;
    if (tag === "style") { if (remoteUrls(el.textContent)) return true; continue; }
    if ((tag === "img" || tag === "input") && (remoteAddress(el.getAttribute("src")) || srcset(el.getAttribute("srcset")))) return true;
    if (tag === "source" && srcset(el.getAttribute("srcset"))) return true;
    if (tag === "image" && (remoteAddress(el.getAttribute("href")) || remoteAddress(el.getAttributeNS("http://www.w3.org/1999/xlink", "href")))) return true;
    if (el.hasAttribute("style") && remoteUrls(el.getAttribute("style"))) return true;
  }
  return false;
}
// ── A screen that tries to open another page (claudesign-frame-block-ux.md §3, option B; owner, 2026-12-16, "yes, B now, A
// later"). frames.js finds the frame the page's policy refused and draws it again; this says so in the toast, once per screen
// per open of the file, as remoteSeen does: Focus and Play share the file's set, and a shared link's lasts as long as the page.
// One name per screen, whichever theme's frame tried. A refusal no frame was found for (WebKit) is said once per open too,
// unnamed. Frames of no screen of the open file (the dashboard's thumbnails) and other views (a design system's page says its
// own) are not told. A text being edited in the frame is written first, as commitEdit writes it; when that draws the screen
// again, frames.js does not. Nothing is written (C8).
const blockSeen = { flow: null, told: new Set(), unnamed: false }; // files said, and whether the unnamed line was; reset on each open of a file (openFlowNow sets flow to null)
// Two more kinds (frameblock-formleft-design.md, R2 to R4, 2026-12-17): a screen's own form submit, refused by the sandbox, and a
// screen stopped because it keeps reloading itself. Each kind is its own news: told once per screen, per kind, per open (owner,
// 2026-12-17, "take all"), a batch of one kind in one toast, never two kinds in one sentence. A form's toast names no unnamed
// case: its frame is always found.
const BLOCK_WORDS = {
  leave: [(name) => `“${name}” tried to open another page. A screen can’t leave Claudesign, so it stays here.`, (n) => `${n} screens tried to open other pages. A screen can’t leave Claudesign, so they stay here.`],
  form: [(name) => `“${name}” tried to send a form. A screen can’t send anything out of Claudesign, so nothing was sent.`, (n) => `${n} screens tried to send forms. A screen can’t send anything out of Claudesign, so nothing was sent.`],
  reload: [(name) => `“${name}” keeps reloading itself, so Claudesign stopped showing it.`, (n) => `${n} screens keep reloading themselves, so Claudesign stopped showing them.`],
};
function tellFrameBlocked({ frames, unnamed, kind = "leave" }) {
  if (blockSeen.flow !== state.flow) Object.assign(blockSeen, { flow: state.flow, told: new Set(), unnamed: false });
  if (state.view !== "editor") return;
  if (!Object.hasOwn(BLOCK_WORDS, kind)) return;
  if (unnamed) {
    if (kind !== "leave" || blockSeen.unnamed) return;
    blockSeen.unnamed = true;
    return notify("A screen tried to open another page. A screen can’t leave Claudesign, so it stays here.");
  }
  const key = (file) => `${kind}|${file}`;
  const files = [...new Set(frames.filter((f) => state.screens.includes(f.screen)).map((f) => f.screen.file))].filter((file) => !blockSeen.told.has(key(file)));
  if (!files.length) return;
  for (const file of files) blockSeen.told.add(key(file));
  const [one, many] = BLOCK_WORDS[kind];
  notify(files.length === 1 ? one(nameOf(files[0]).label) : many(files.length));
}
/** A frame stuck or shown again (frames.js, frame-block A3): its place on the canvas, its card in focus; a frame of neither (a
 *  dashboard thumbnail) is only hidden, its box's own look showing. */
function frameStuck(frame) {
  const placed = canvas.items.some((it) => it.frame === frame);
  if (focus?.frame === frame) focus.cover(frame);
  else if (!placed) frame.iframe.style.visibility = frame.stuck ? "hidden" : "";
  if (placed) { placeHeldCards(); canvas.draw(); }
  // Shown again with an unread layer of it selected (A11): read again on its own; the selection, scroll, tab and folds stay. A
  // frame that becomes stuck keeps what was read: the same markup, not stale.
  const sel = state.sel;
  if (sel && !sel.el && sel.item.frame === frame && !manyLayers()) return renderRight(); // selected whole: its card in the panel, or its Frame again (A12)
  if (frame.stuck) return;
  if (manyLayers()) { if (state.multi.some((m) => m.unread && m.item.frame === frame)) measureMany(state.multi); }
  else if (sel?.unread && sel.item.frame === frame) { sel.unread = false; renderRight(); remeasure.get(sel)?.(); }
}
onFrameBlocked({ before: (frame) => typing?.item.frame === frame && !!commitEdit(), told: tellFrameBlocked, stuck: frameStuck });
// A screen not loaded, or loaded at last (frames.js, §1): its Design line comes or goes if it is selected whole; a hover on it is
// taken again at the pointer's next move.
onFrameUnloaded((frame) => { if (frame.unloaded) frame.settle?.(); const sel = state.sel; if (sel && !sel.el && sel.item.frame === frame && !(state.multi?.length > 1)) renderRight(); });
/** screens: those just drawn (a build) or just changed (edited: read again even if read before). */
function tellRemotePictures(screens, edited = false) {
  if (remoteSeen.flow !== state.flow) Object.assign(remoteSeen, { flow: state.flow, scanned: new Set(), told: new Set() });
  const found = [];
  for (const screen of screens) {
    if (!screen?.doc || remoteSeen.told.has(screen.file) || (!edited && remoteSeen.scanned.has(screen.file))) continue;
    remoteSeen.scanned.add(screen.file);
    if (remotePicture(screen)) { remoteSeen.told.add(screen.file); found.push(screen); }
  }
  if (!found.length) return;
  const one = found.length === 1 ? nameOf(found[0].file).label : null;
  notify(VIEW ? (one ? `A picture on “${one}” is from the internet, so it isn’t shown.` : `Pictures on ${found.length} screens are from the internet, so they aren’t shown.`) // a shared link can't be edited
    : one ? `A picture on “${one}” is from the internet, so Claudesign doesn’t show it. Replace it with one from this computer to see it.`
      : `Pictures on ${found.length} screens are from the internet, so Claudesign doesn’t show them. Replace them with ones from this computer to see them.`);
}

/** `action`: one button in the toast, { label, run }, as Figma's Undo after a delete (P7, for Shell's Delete; 2026-12-16). A
 *  press, or Enter or Space with the keyboard on it, closes the toast first and then runs it, so a toast that run shows is
 *  its own. The toast takes no focus: Tab reaches the button, and it stays while the keyboard is on it. */
function notify(text, hint = null, action = null, title = "") { // title: the message's tooltip, when the toast shows it cut (V2)
  const toast = (toastEl ||= $("toast"));
  if (!toastWatched) { toastWatched = true; toast.addEventListener("focusin", (e) => { if (!toast.contains(e.relatedTarget)) toastFrom = e.relatedTarget; }); } // where the keyboard came from
  const had = toast.contains(document.activeElement) ? document.activeElement : null, ring = !!had?.matches(":focus-visible");
  // The keyboard goes back where it came from when the toast it was on closes or is replaced, never to the page (as F3's menus).
  const giveBack = () => { if (had && !toast.contains(document.activeElement) && toastFrom?.isConnected) toastFrom.focus({ preventScroll: true, focusVisible: ring }); };
  // Over an open modal dialog the toast goes inside it, into the top layer, at the same place and in the same style (F6, Shell
  // 3.4); it goes back when that dialog closes. Outside, it would be under the dialog's backdrop.
  const over = [...document.querySelectorAll("dialog[open]")].filter((d) => d.matches(":modal")).pop();
  if (over && toast.parentNode !== over) { over.append(toast); over.addEventListener("close", () => { if (toast.parentNode === over || !toast.isConnected) document.body.append(toast); }, { once: true }); }
  if (!over && toast.parentNode !== document.body) document.body.append(toast); // its dialog left without a close (removed, replaced)
  const label = typeof action?.run === "function" ? String(action.label ?? "").trim() : ""; // no label or no run: no button (W3, F7)
  toast.replaceChildren(h("span", title ? { title } : {}, text), ...(hint ? [h("span", { class: "hint" }, h("kbd", {}, hint[0]), " " + hint[1])] : []), // no hint: nothing, not the word "null"
    ...(label ? [h("button", { type: "button", class: "action", onmousedown: (e) => { if (typing) e.preventDefault(); }, onclick: () => { // a text being edited keeps the keyboard
      const back = toast.contains(document.activeElement), on = back && document.activeElement.matches(":focus-visible");
      clearTimeout(noticeUntil); toast.hidden = true;
      if (back && toastFrom?.isConnected) toastFrom.focus({ preventScroll: true, focusVisible: on });
      action.run();
    } }, label)] : []));
  giveBack();
  toast.hidden = false;
  clearTimeout(noticeUntil);
  // Long enough to be read (F6): 6 s, or 300 ms a word (200 words a minute) when longer, the hint and the action included. It
  // stays while the keyboard is on its button, and closes a second after the keyboard leaves.
  const close = () => { if (toast.contains(document.activeElement)) noticeUntil = setTimeout(close, 1000); else toast.hidden = true; };
  noticeUntil = setTimeout(close, Math.max(6000, toast.textContent.trim().split(/\s+/).length * 300));
}
window.baker.notify = notify; // for the checks: a toast with an action before Shell's Delete gives one (P7)

function renderStatus() {
  // What the numbers are is in the line itself, and in its tooltip.
  $("zoom-level").textContent = `${Math.round(canvas.view.z * 100)}%`;
  $("status").textContent = `${canvas.live ?? 0} of ${canvas.items.length} live · ${[state.ds.name, state.ds.release].filter(Boolean).join(" ")}`;
}

// A press outside a dialog, on what dims the page, closes it, as Esc does. Only a press that also began there: a text
// selection dragged out of a field and let go outside closes nothing.
let pressedOutside = null;
const outsideOf = (d, e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
addEventListener("pointerdown", (e) => { const d = e.target; pressedOutside = d instanceof HTMLDialogElement && d.open && outsideOf(d, e) ? d : null; }, true);
addEventListener("click", (e) => { const d = pressedOutside; pressedOutside = null; if (!d || e.target !== d || !d.open || !outsideOf(d, e)) return; if (d.dispatchEvent(new Event("cancel", { cancelable: true }))) d.close(); });

// Zoom, at the canvas's corner: a step out, the level (its menu holds every way to zoom, with its keys), a step in.
const zoomBy = (factor) => { const v = canvas.visible(); canvas.zoomAt(v.cx, v.cy, canvas.view.z * factor); };
const zoomTo = (z) => { const v = canvas.visible(); canvas.zoomAt(v.cx, v.cy, z); };
let zoomMenu = null;
const closeZoomMenu = () => { if (!zoomMenu) return; zoomMenu.remove(); zoomMenu = null; $("zoom-level").setAttribute("aria-expanded", "false"); };
addEventListener("pointerdown", (e) => { if (zoomMenu && !zoomMenu.contains(e.target) && !$("zoom-level").contains(e.target)) closeZoomMenu(); }, true);
addEventListener("blur", closeZoomMenu);
$("zoom-out").append(icon("minus", { size: 14 })); $("zoom-in").append(icon("plus", { size: 14 }));
$("zoom-out").addEventListener("click", () => zoomBy(1 / 1.25));
$("zoom-in").addEventListener("click", () => zoomBy(1.25));
$("zoom-level").addEventListener("click", () => {
  if (zoomMenu) return closeZoomMenu();
  const keys = (...k) => h("span", { class: "keys" }, ...k.map((x) => h("kbd", {}, x)));
  const entries = [["Zoom in", () => zoomBy(1.25), keys("⌘", "+")], ["Zoom out", () => zoomBy(1 / 1.25), keys("⌘", "−")], ["Zoom to fit", () => canvas.fit(), keys("⇧", "1")],
    ["Zoom to selection", canvas.selection ? () => canvas.focus(canvas.selection.item) : null, keys("⇧", "2")], ["Zoom to 50%", () => zoomTo(0.5)], ["Zoom to 100%", () => zoomTo(1), keys("⌘", "0")], ["Zoom to 200%", () => zoomTo(2)],
    [spotsHidden ? "Show comment and review spots" : "Hide comment and review spots", () => showSpots(spotsHidden), keys("⇧", "C")]];
  zoomMenu = h("div", { class: "menu", id: "zoom-menu", role: "menu" },
    ...entries.map(([label, run, k]) => h("button", { type: "button", role: "menuitem", disabled: !run, onclick: () => { closeZoomMenu(); run(); } }, h("span", {}, label), k)),
    h("p", { class: "menu-note", title: $("status").title }, $("status").textContent));
  document.body.append(zoomMenu);
  const at = $("zoom").getBoundingClientRect(), r = zoomMenu.getBoundingClientRect();
  zoomMenu.style.left = `${Math.max(4, at.right - r.width)}px`; zoomMenu.style.top = `${Math.max(4, at.top - r.height - 6)}px`;
  $("zoom-level").setAttribute("aria-expanded", "true");
  const items = [...zoomMenu.querySelectorAll("button:not(:disabled)")];
  zoomMenu.addEventListener("keydown", (k) => {
    if (k.key === "Escape" || k.key === "Tab") { k.preventDefault(); k.stopPropagation(); closeZoomMenu(); $("zoom-level").focus(); }
    if (k.key !== "ArrowDown" && k.key !== "ArrowUp") return;
    k.preventDefault();
    items[(items.indexOf(document.activeElement) + (k.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  });
  items[0]?.focus();
});
// ⌘+ and ⌘− zoom the canvas, not the whole window, while a file is open.
addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.altKey || state.view !== "editor") return;
  if (e.key === "=" || e.key === "+") { e.preventDefault(); zoomBy(1.25); } else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomBy(1 / 1.25); }
});

// In the Baker app the bar is the window's title bar: it leaves room for the window's buttons (styles.css), and the
// window is moved by it. A press on the bar itself, not on anything in it, asks the app to drag; a double press, to do
// what a title bar's double-click does on this Mac.
if (document.documentElement.dataset.shell === "mac" && window.webkit?.messageHandlers?.baker) {
  $("toolbar").addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.target.closest("button, select, input, a, .tab, [role='button'], [role='radio']")) return;
    e.preventDefault();
    window.webkit.messageHandlers.baker.postMessage(e.detail === 2 ? "zoom" : "drag");
  });
}

// ⌫ never leaves Baker (Shell's audit, 2026-12-13). WebKit goes Back on a Backspace nothing took: on a button, a select, a card,
// in a dialog, or on the page itself. One stop, the last listener of all (on the window, bubbling, after every other): a field,
// the editor's delete, the dashboard's trash or a chip has acted on it, or prevented it, first. All text editing is left alone,
// and so are ⌘⌫ and ⌥⌫. The frames have stops of their own: a playing screen's (frames.js), a system's preview (system-editor.js).
const typesText = (t) => !!t?.closest?.("textarea, [contenteditable]:not([contenteditable='false'])") || (t?.localName === "input" && !t.readOnly && !/^(button|checkbox|radio|range|color|file|submit|reset|image|hidden)$/.test(t.type));
addEventListener("keydown", (e) => { if (e.key === "Backspace" && !e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && !typesText(e.target)) e.preventDefault(); });

// The splash leaves when the page is ready, and not before it has been seen: a flash of it would be worse than none.
const endSplash = () => { const s = $("splash"); if (!s) return; setTimeout(() => { s.classList.add("gone"); setTimeout(() => s.remove(), 320); }, Math.max(0, 650 - performance.now())); };
start().catch((e) => { const why = failedWhy(e, "Claudesign couldn’t start. Reload the page, then try again."); $("status").textContent = why || `Failed to start: ${e.message}`; notify(why || `Claudesign failed to start: ${e.message}`); }).finally(endSplash);

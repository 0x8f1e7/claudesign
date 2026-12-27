// The dashboard: where files are found, opened and made. Two levels: projects (folders, each with
// a design system) and the flows in them (files). It reads what the server lists and opens a flow
// in a tab. Files and folders are managed from a card's menu (right-click, or the menu key) and by
// key on the focused card: rename, move to another folder, delete to the Trash, restore from it.

import { askDeleteSystem, deletedWords } from "./delete-system.js";
import { copySystem, copiedWords } from "./system-copy.js";
import { whileBusy, together } from "./busy.js";
import { reasonLine } from "./save-gate.mjs";
import { damaged, unchecked } from "./round-check.mjs";
import { pullEndedWords } from "./pull-ending.mjs";
import { icon } from "./icons.js";
import { folderShows, folderLine, sheetPlaces, pictureAddress, sheetShape, sheetFit, PLAIN_RATIO, nearIn } from "./folder-card.js";
import { REQUEST_MAX, overWords, paintCount } from "./request-limit.js";
import { viewRect, zoomOf } from "./view-rect.js";
import { openChipMenu, chip } from "./chip-menu.js";
import { modelChip } from "./model-menu.js";
import { start as startModelState, checkNow, readNow, modelState, onModelState, chosen, OFF } from "./model-state.js";
import { ACTION_TARGET, wordsFor, sayFor } from "./model-words.mjs";
import { initSettings, keepCut, homePath, ownClose } from "./settings.js";
import { initFirstRun } from "./first-run.js";
import { chatgptSite } from "./settings-models.js";
import { cut28, nameList, pictureShown, pictureEntry } from "./missing-words.mjs";

/** "3 minutes ago", for a card. */
function ago(iso) {
  if (!iso) return "";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  for (const [unit, size] of [["minute", 60], ["hour", 3600], ["day", 86400], ["month", 2592000], ["year", 31536000]].reverse()) {
    if (s >= size) { const n = Math.floor(s / size); return `${n} ${unit}${n === 1 ? "" : "s"} ago`; }
  }
  return "just now";
}

// Pictures an import of a file's zip left out, and pictures a duplicate couldn't copy (ux, shell-zip-v2-words-ux.md, 2026-12-21;
// the server's leftOut.pictures and missingPictures, [{ screen, name?, src, shown?, reason }], shell df4c6c5). The list rule and
// the words both sides use are missing-words.mjs's, shared with Canvas's save and ⌘E lines (app.js, MISSING_WORDS); the
// sentences here are Shell's own. A picture is named by its alt (`shown`), else it is “A picture” and never named in the cut
// list; a screen by its label (`name`), else its stem made readable, never empty quotes (W3). Counts are entries, so one picture on two screens
// is 2; a name is listed once. The text cuts names at 28 with “…” and names two at most; the tooltip has every entry whole (V2).
/** A refused picture's reason, as one and as several (ux §0). */
/** A card's picture fitted whole in its box (C25): one scale for both axes, never above 100%, centred; never cut or stretched. */
const fitIn = (bw, bh, w, h) => { const s = Math.min(bw / w, bh / h, 1); return { s, x: (bw - w * s) / 2, y: (bh - h * s) / 2 }; };
// The frame is out of the dashboard's zoom (z), as a design system's previews are: under a zoomed box WebKit laid a frame's page
// out on a viewport z times wider than it painted, so a screen was cut at its right and bottom. So its place and scale, worked out
// in the box's own pixels, are made up by z, and the screen inside lays out at its own width in both engines.
const placeIn = (box, t) => { const f = fitIn(box.clientWidth, box.clientHeight, t.width, t.height), z = zoomOf(box) || 1; Object.assign(t.iframe.style, { zoom: String(1 / z), left: `${f.x * z}px`, top: `${f.y * z}px`, transform: `scale(${f.s * z})` }); };
const PICTURE_WHY = {
  code: ["it has code in it", "they have code in them"],
  size: ["it is larger than 10 MB", "they are larger than 10 MB"],
  type: ["it isn’t a PNG, JPG, GIF, WebP or SVG", "they aren’t PNG, JPG, GIF, WebP or SVG pictures"],
  unread: ["Claudesign could not read it", "Claudesign could not read them"],
};
const pictureReadable = (s) => { const t = s.replace(/^[-_]+/, "").replace(/[-_]+/g, " ").trim(); return t ? t[0].toUpperCase() + t.slice(1) : ""; };
/** The screen an entry is on, as the designer reads it: its label, else its stem made readable (“Slug · State” for a state). */
function pictureScreen(m) {
  if (typeof m?.name === "string" && m.name.trim()) return m.name.trim();
  const stem = String(m?.screen ?? "").split("/").pop().replace(/\.html$/, ""), at = stem.indexOf("--");
  return (at > 0 ? [pictureReadable(stem.slice(0, at)), pictureReadable(stem.slice(at + 2))].filter(Boolean).join(" · ") : pictureReadable(stem)) || stem || "Screen";
}
/** One group's sentence. words: { one(pic, screen) with pic "" when unnamed, several(n, list) }. The text lists the names (each
 *  once); the tooltip (cut false) lists every entry: “{shown}” on “{screen}”, or A picture on “{screen}”. */
function pictureGroupSaid(list, words, cut) {
  if (list.length === 1) return words.one(cut28(pictureShown(list[0]), cut), cut28(pictureScreen(list[0]), cut));
  if (!cut) return words.several(list.length, list.map((m) => pictureEntry(m, pictureScreen(m))).join(", "));
  const names = [...new Set(list.map(pictureShown).filter(Boolean))], unnamed = list.filter((m) => !pictureShown(m)).length;
  return words.several(list.length, nameList(names, { cut: true, total: names.length + unnamed }));
}
const listed = (list) => (list ? `: ${list}` : "");
const thePicture = (pic) => (pic ? `The picture “${pic}”` : "A picture");
/** What an import left out of the pictures (ux §1): refused by reason, then those whose name couldn't be read, then those not in
 *  the zip. → sentences. */
function picturesLeftSaid(pictures, cut = true) {
  const list = Array.isArray(pictures) ? pictures.filter((m) => m && typeof m === "object") : [], said = [];
  for (const reason of ["code", "size", "type", "unread"]) {
    const these = list.filter((m) => m.reason === reason), [one, several] = PICTURE_WHY[reason];
    if (these.length) said.push(pictureGroupSaid(these, { one: (pic, screen) => `${pic ? `The picture “${pic}” on “${screen}”` : `A picture on “${screen}”`} was left out because ${one}.`, several: (n, l) => `${n} pictures were left out because ${several}${listed(l)}.` }, cut));
  }
  const unnamed = list.filter((m) => m.reason === "name").length; // it has no screen: counted, never named
  if (unnamed) said.push(unnamed === 1 ? "1 picture was left out because Claudesign could not read its name." : `${unnamed} pictures were left out because Claudesign could not read their names.`);
  const missing = list.filter((m) => m.reason === "missing");
  if (missing.length) said.push(pictureGroupSaid(missing, { one: (pic, screen) => `${pic ? `The picture “${pic}” on “${screen}”` : `A picture on “${screen}”`} wasn’t in the zip, so it won’t show.`, several: (n, l) => `${n} pictures weren’t in the zip, so they won’t show${listed(l)}.` }, cut));
  return said;
}
/** A duplicate's pictures it couldn't copy, for one file (ux §2): those its original doesn't keep, then those refused, by reason.
 *  original: the original's title. → { text, full }, "" when there are none. */
function copyPicturesSaid(missing, original) {
  const list = Array.isArray(missing) ? missing.filter((m) => m && typeof m === "object") : [];
  const say = (cut) => {
    const said = [], gone = list.filter((m) => m.reason === "missing");
    if (gone.length) said.push(pictureGroupSaid(gone, { one: (pic, screen) => `${thePicture(pic)} on “${screen}” isn’t kept in “${original}”, so it won’t show in either file.`, several: (n, l) => `${n} pictures aren’t kept in “${original}”, so they won’t show in either file${listed(l)}.` }, cut));
    for (const reason of ["code", "size", "type", "unread"]) {
      const these = list.filter((m) => m.reason === reason), [one, several] = PICTURE_WHY[reason];
      if (these.length) said.push(pictureGroupSaid(these, { one: (pic, screen) => `${thePicture(pic)} on “${screen}” wasn’t copied because ${one}, so it won’t show in the copy.`, several: (n, l) => `${n} pictures weren’t copied because ${several}, so they won’t show in the copy${listed(l)}.` }, cut));
    }
    return said.join(" ");
  };
  return { text: say(true), full: say(false) };
}
/** Several files duplicated (ux §2): one sentence for every picture the copies couldn't take, listing the copies by name; the
 *  tooltip has every entry, “{shown}” on “{screen}” in “{copy}”. made: the server's [{ name, missingPictures? }]. */
function copiesPicturesSaid(made) {
  const all = (made || []).flatMap((m) => (Array.isArray(m?.missingPictures) ? m.missingPictures.filter((p) => p && typeof p === "object").map((p) => ({ p, copy: String(m.name ?? "") })) : []));
  const n = all.length;
  if (!n) return { text: "", full: "" };
  const head = `${n} ${n === 1 ? "picture" : "pictures"} couldn’t be copied, so ${n === 1 ? "it" : "they"} won’t show in the copies`;
  const copies = [...new Set(all.map((e) => e.copy).filter(Boolean))];
  return {
    text: `${head}${listed(nameList(copies, { cut: true }))}.`,
    full: `${head}: ${all.map(({ p, copy }) => `${pictureEntry(p, pictureScreen(p))}${copy ? ` in “${copy}”` : ""}`).join(", ")}.`,
  };
}

// ── A file whose list of pages or screens can't be used (found fault, 2026-12-22; ux's ruling): its card's words ──
// /api/flows gives only the card's `state`; the sentence is built here with the server's words for an open (dev-server.mjs,
// listsSaid, kind "open"), so the card's tooltip and the press's toast say what the open itself would. One table: change both.
const LISTS_CANT = { "pages-unreadable": "pages", "screens-unreadable": "screens", "both-damaged": "pages and screens", "pages-damaged": "pages", "screens-damaged": "screens" };
const CANT_OPEN = "Can’t be opened"; // in the card's subline in place of “Edited …”, and in the list's Design system column
/** Why the file `name` can't be opened, for a card's `state`, as one sentence; "" for a healthy card. A state this page doesn't
 *  know still can't be opened, and says only that (W3). */
function cantOpenSaid(state, name) {
  if (!state || typeof state !== "string") return "";
  const list = LISTS_CANT[state];
  if (!list) return `“${name}” can’t be opened.`;
  if (state === "both-damaged") return `“${name}” can’t be opened. Its lists of pages and screens are damaged, so Claudesign can’t tell what it holds. Claudesign left the file as it is.`;
  if (state.endsWith("-unreadable")) return `“${name}” can’t be opened. Claudesign isn’t allowed to read its list of ${list}. Check that this Mac lets Claudesign read the files folder, then try again.`;
  return `“${name}” can’t be opened. Its list of ${list} is damaged, so Claudesign can’t tell ${list === "pages" ? "which pages and frames it has" : "which screens it has or their order"}. Claudesign left the file as it is.`;
}
// ── end of the card's words ──

/** The title Files, Recents and search show while the files folder's list couldn't be read (shell-read-errors, 2026-12-27), “just
 *  now” only for a cause that may pass (record-damage.mjs); the server's reason is its line. */
const FILES_UNREAD = (passing) => `Claudesign couldn’t read your files folder${passing ? " just now" : ""}.`;

/** deps: { h, projects(), recents(), filesUnread() → { why, missing } while the files folder's list couldn't be read, else null, thumbnail(ref) → { iframe, width, height, dispose } | null, open(ref), newFile(projectId), newFolder(),
 *    dialog, post, getJson, refusal, notify, refresh(), busy(test) → true if a file it matches has unsaved edits or a model request
 *    at work (and says so), busyWhy(test) → "unsaved", "request" or null (app.js's busyOf: which, so a row or a dialog says it),
 *    moved(from, to), gone(test), drafts() and saveFiles() (app.js's systemDrafts and saveOpenFiles: Settings saves first, 3.4),
 *    withReason(lead, why) (app.js: a failure's lead and its reason as its own sentence, the one join rule),
 *    asSentence(why) (app.js: a reason as a sentence, the rule withReason joins by; failedSentences groups by it) } */
export function initDashboard(root, deps) {
  const { h } = deps;
  const view = { folder: null, sub: null, query: "", layout: "grid", recents: false, trash: false, trashed: null, systems: false, systemList: null, system: null }; // sub: the subfolder shown inside the folder, by id
  try { if (localStorage.getItem("baker.layout") === "list") view.layout = "list"; } catch {}
  let landed = false, left = null; // shown since the page loaded; the view left for it (resume)
  let importing = null; // { name } of a file's zip while it is imported (Shell S1)
  let shownFolder = null; // the folder the dashboard shows (draw), or null
  let startGate = null; // the new-file page's readiness subscription, while it is shown
  // What the designer last used, the pointer or the keys: a dialog opened after a press or a drop shows no focus ring until a key is pressed (F2).
  let byPointer = false;
  for (const [type, pointer] of [["pointerdown", true], ["drop", true], ["keydown", false]]) addEventListener(type, () => { byPointer = pointer; }, true);

  // A thumbnail is the flow's first screen, live, started when its card comes near the viewport. A card still shown is kept
  // across redraws (keepCards in draw), and its thumbnail with it: a search key, the clear or a redraw never blanks a picture
  // already drawn (L1). A picture is drawn again only when what it shows changed (pics), and the old one stays over the new
  // one until the new one has loaded. A thumbnail is disposed when its box leaves the page (draw's sweep).
  const drawn = new Map(); // a box → the thumbnail drawn in it ({ iframe, width, height, dispose }, with .want and, while swapped, .old)
  const pics = new WeakMap(); // a box → what its picture shows: the file, when it was edited, its design system and release
  const asked = new WeakMap(); // a box → the picture being fetched for it
  // Rooted at the main shown, as the folder sheets' (nearIn): with the window as root, .dash-main's clip cut off the 200 px margin,
  // so a thumbnail started only once its card was on screen. Made again when a view opened anew brings a new main.
  let near = null;
  const nearSeen = (entries, seen) => { for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); picture(e.target); } };
  function picture(box) {
    const want = pics.get(box);
    if (asked.get(box) === want) return;
    asked.set(box, want);
    const current = () => box.isConnected && pics.get(box) === want;
    // A first screen held by the round check ({ held: true, why }, #39 §9.1), none sent (null), or none read: a still placeholder,
    // not an endless sheen (F5, F6), as a file with no screens. A held one says why in its tooltip (shell-39-spec.md §3, F6, W1).
    const still = (held) => {
      if (asked.get(box) === want) asked.delete(box);
      if (!current()) return;
      unpicture(box); box.replaceChildren(); box.classList.add("none");
      if (held) box.title = held.words ? held.words : unchecked(held.why) ? ["The preview wasn’t drawn: Claudesign couldn’t check this screen."] : [`The preview wasn’t drawn${damaged(held.why) ? "" : ": this screen holds code"}.`, reasonLine(held.why || []), "Open the file to take it out."].filter(Boolean).join(" "); else box.removeAttribute("title");
      pictured(box);
    };
    deps.thumbnail(box.dataset.ref).then((t) => {
      if (!t || t.held) { still(t?.held ? t : null); return t?.dispose?.(); }
      if (asked.get(box) === want) asked.delete(box);
      if (!current()) return t.dispose();
      box.removeAttribute("title"); // drawn now: what held it is gone
      const old = drawn.get(box);
      if (old?.old) { old.old.dispose(); delete old.old; }
      t.want = want;
      drawn.set(box, t);
      // Fitted whole and centred in the box (C25), so a new picture can lie under the old one while it loads.
      t.iframe.style.cssText = `position:absolute;top:0;left:0;width:${t.width}px;height:${t.height}px;transform-origin:0 0;border:0;pointer-events:none`;
      placeIn(box, t);
      t.iframe.tabIndex = -1;
      t.iframe.setAttribute("aria-hidden", "true");
      let done = false;
      const shown = () => { if (done) return; done = true; box.classList.add("ready"); if (t.old) { t.old.dispose(); delete t.old; } pictured(box); };
      t.iframe.addEventListener("load", shown, { once: true });
      setTimeout(shown, 5000);
      if (old) { t.old = old; box.prepend(t.iframe); } else box.replaceChildren(t.iframe);
      sized.observe(box);
    }, () => still(null));
  }
  /** Take a box's thumbnail out and dispose it (and one it was replacing). */
  function unpicture(box) {
    const t = drawn.get(box);
    if (!t) return;
    drawn.delete(box); sized.unobserve(box); box.classList.remove("ready");
    t.old?.dispose(); t.dispose();
  }
  // A thumbnail is scaled again whenever its card's width changes (the window, the grid's columns), at once, with no
  // transition (S4a §3.5, W9; L1). Figma's grid rescales its thumbnails live too.
  const sized = new ResizeObserver((entries) => {
    for (const e of entries) { const t = drawn.get(e.target); for (const x of [t, t?.old]) if (x) placeIn(e.target, x); }
  });

  const flowsOf = (p) => p.cards.map((c) => ({ ...c, ref: `${p.id}/${c.name}`, project: p }));

  /** The small "more" control on a card: the same menu as a right-click, for those who would not think to right-click. */
  const moreButton = (title) => h("span", { class: "more", role: "button", tabindex: "-1", "aria-label": `More for ${title}`, title: "More",
    onclick: (e) => { e.stopPropagation(); const r = viewRect(e.currentTarget); cardMenu(e.currentTarget.closest("button"), r.left, r.bottom + 4); } }, icon("more"));
  // Dragging a file is done with the pointer itself, not the browser's drag-and-drop: a card is a
  // button, and a button does not start a browser drag. A press that moves more than a few pixels
  // becomes a drag; the place under the pointer that can take the file is marked; letting go files it.
  let dragged = null; // the file being dragged: { ref, project, place, title }
  let justDragged = false; // the click that ends a drag must not open the file
  const drops = new WeakMap(); // element → { project, place, name }: where a file can be dropped
  const fitsDrop = (d) => !!d && !!dragged && dragged.project === d.project && dragged.place !== d.place;
  function startDrag(e, f) {
    if (e.button !== 0) return;
    const x0 = e.clientX, y0 = e.clientY;
    let ghost = null, over = null;
    const mark = (el) => { if (over !== el) { over?.classList.remove("drop"); over = el; over?.classList.add("drop"); } };
    const move = (ev) => {
      if (!dragged) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        dragged = { ref: f.ref, project: f.project.id, place: f.folder ?? null, title: f.title || f.name };
        ghost = h("div", { class: "drag-ghost" }, icon("file"), dragged.title);
        document.body.append(ghost);
        root.classList.add("dragging");
      }
      ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 12}px)`;
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest("[data-drop]") || null;
      mark(el && fitsDrop(drops.get(el)) ? el : null);
    };
    const up = async () => {
      removeEventListener("pointermove", move, true); removeEventListener("pointerup", up, true); removeEventListener("pointercancel", up, true);
      if (!dragged) return; // a press that did not move: an ordinary click
      const it = dragged, to = over && drops.get(over);
      ghost?.remove(); mark(null); root.classList.remove("dragging"); dragged = null;
      justDragged = true; setTimeout(() => { justDragged = false; }, 0);
      if (!to) return;
      const r = await call("/api/flow/place", { flow: it.ref, folder: to.place || "" });
      if (r.why) return notify(withReason(`“${it.title}” wasn’t moved.`, r.why));
      await deps.refresh();
      notify(`“${it.title}” moved to ${to.name}.`);
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
  }
  // A drag ends in a click on whatever is under the pointer: swallowed, so nothing opens.
  root.addEventListener("click", (e) => { if (justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);

  /** A press on a file's card or row: open it, or, when a list of the file's can't be used (its `state`), say why in a toast and
   *  open nothing (ux's ruling, 2026-12-22; F6, F7): the open would only be refused. An unreadable list may be read once the Mac
   *  lets Baker read the folder, so its toast has Try Again, as the sentence says. One press does it all (ux, 2026-12-22, F7):
   *  Files is read again, then the file opens if its card is healthy now (this press's healthy path), its toast says the new
   *  reason if not (Try Again again on an unreadable list), or it says the file is gone. The wait shows on the bar under the top
   *  bar, as Undo's does (F5): Canvas's notify closes the toast at its button's press, so there is no button left to hold. A
   *  second Try Again for the same file while one runs does nothing (busyWith).
   *  A card drawn healthy may be out of date: the file damaged since Files was read. An open that is refused then reads Files
   *  again (the card redraws) and says why as a press on that card would, or that the file is gone; a file still healthy says
   *  ELSE, and Files that can't be read says so (F6; lead, 2026-12-22). The bar shows from the press to the end, and a second
   *  press on the same file while it runs does nothing. An open that succeeds is returned as it is. */
  function openFile(f) {
    const title = f.title || f.name, why = f.state ? cantOpenSaid(f.state, title) : "";
    if (!why) return busyWith(`open:${f.ref}`, null, async () => {
      try { return await deps.open(f.ref); }
      catch {
        const again = await cardAgain(f.ref);
        if (again.failed) return notify(NOT_ANSWERED);
        if (!again.card) return notify(goneSaid(title));
        if (again.card.state) return openFile({ ...again.card, ref: f.ref }); // the toast of a press on that card
        return notify(ELSE);
      }
    });
    const again = String(f.state).endsWith("-unreadable") ? { label: "Try Again", run: () => busyWith(`again:${f.ref}`, null, async () => {
      const got = await cardAgain(f.ref);
      if (got.failed) return notify(NOT_ANSWERED);
      if (!got.card) return notify(goneSaid(title));
      return openFile({ ...got.card, ref: f.ref }); // held on the bar until the open has ended
    }) } : null;
    notify(why, null, again, why); // the whole sentence in its tooltip too, when the toast cuts it (V2)
  }
  /** Files read again (the dashboard redraws), then a file's fresh card: { card }, null when it is gone, or { failed } when Files
   *  couldn't be read. */
  async function cardAgain(ref) {
    try { await deps.refresh(); } catch { return { failed: true }; }
    const [id, name] = ref.split("/");
    return { card: deps.projects().find((p) => p.id === id)?.cards.find((x) => x.name === name) || null };
  }
  const NOT_ANSWERED = "Claudesign did not answer. Check that it is still running.", goneSaid = (title) => `“${title}” can’t be opened: it was moved or deleted.`;
  /** The server's sentences for a system that couldn't be read (missingSystem.unread, an import's system.unread): whole sentences, as
   *  sent; anything else is left out (W3). */
  const unreadSaid = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim()) : []);
  function fileCard(f) {
    // Behind its design system: the file was last saved with an older release than the system is at now.
    // An imported file whose design system this Baker does not have (Shell S1): "Needs <System>" in place of the system's
    // name, read from the file, until that system is added or another is chosen. It shows meanwhile with its folder's system,
    // so "behind" (measured against that one) is not said.
    // While a system can't be read, the file's system isn't known yet, not missing (shell-read-errors, 2026-12-27; F6): the server's
    // sentences in the same place, the first shown and all of them in the tooltip (V2).
    const unread = unreadSaid(f.missingSystem?.unread);
    const needs = unread.length ? h("span", { class: "needs", title: unread.join(" ") }, unread[0]) : f.missingSystem?.name ? h("span", { class: "needs", title: `It uses ${[f.missingSystem.name, f.missingSystem.release].filter(Boolean).join(" ")}, which this Claudesign does not have. Add it from Design systems, and the file shows with it.` }, `Needs ${f.missingSystem.name}`) : null;
    const now = deps.systemRelease?.(f.profile || f.project.profile) || "" /* the file's own design system, not its folder's */, behind = !needs && f.savedWith && now && f.savedWith !== now ? `saved with ${f.savedWith}, system is ${now}` : "";
    // A file whose list of pages or screens can't be used: “Can’t be opened” in place of “Edited …”, the reason in its tooltip (V2).
    const why = f.state ? cantOpenSaid(f.state, f.title || f.name) : "", cant = why ? h("span", { class: "cant-open", title: why }, CANT_OPEN) : null;
    const edited = [needs || (f.profileName && f.profile !== "plain" ? f.profileName : ""), cant || (f.editedAt ? `Edited ${ago(f.editedAt)}` : ""), behind].filter(Boolean); // the file's own design system, first
    // Where the file is filed: said in Search and Recents (and always in a list), where files of many places sit together.
    const where = [f.project.name, ...pathOf(f.project, f.folder ?? null).map((x) => x.name)].join(" / ");
    const mixed = !!view.query.trim() || view.recents;
    // A file of the folder being shown can be dragged onto a subfolder, or onto a step of the breadcrumb.
    const drag = mixed || f.project.readOnly ? {} : { onpointerdown: (e) => startDrag(e, f) };
    if (view.layout === "list") {
      return h("button", { class: "file-row", "data-ref": f.ref, ...drag, onclick: () => openFile(f) },
        h("span", { class: "name" }, icon("file"), h("span", {}, f.title || f.name)), h("span", { class: "where", title: where }, where), h("span", {}, `${f.states} ${f.states === 1 ? "screen" : "screens"}`), // the whole path in its tooltip (V2)
        cant ? h("span", { class: "cant-open", title: why }, CANT_OPEN) : needs ? h("span", { title: needs.title }, needs.textContent) : h("span", { title: behind }, [f.profileName && f.profile !== "plain" ? f.profileName : "", behind && "behind"].filter(Boolean).join(" · ") || "—"), h("span", {}, f.editedAt ? ago(f.editedAt) : "—"), moreButton(f.title || f.name));
    }
    const thumb = h("div", why ? { class: "thumb none", "data-ref": f.ref } : { class: f.states ? "thumb" : "thumb none", "data-ref": f.ref }); // no screens, or a file that can't be opened: a still placeholder, no sheen (F5, F6)
    pics.set(thumb, [f.ref, f.editedAt, f.states, f.profile || f.project.profile, now, f.state || ""].join("|")); // drawn when it comes near (draw); a state that changes changes it (refill)
    // The card may be kept across redraws with this one's content (keepCards): its press and drag read the file it shows now.
    const card = h("button", { class: "file-card", "data-ref": f.ref, onpointerdown: (e) => { const x = acts.get(card); if (x.drag) startDrag(e, x.f); }, onclick: () => openFile(acts.get(card).f) },
      h("span", { class: "name" }, icon("file"), h("span", {}, f.title || f.name)), h("span", { class: "sub" }, ...[mixed && where, ...edited, f.states ? "" : "Nothing designed yet"].filter(Boolean).flatMap((x, i) => (i ? [" · ", x] : [x]))), thumb, moreButton(f.title || f.name));
    acts.set(card, { f, drag: !mixed && !f.project.readOnly });
    return card;
  }
  const acts = new WeakMap(); // a file's card → { f, drag }: the file it shows and whether it can be dragged

  // Subfolders are an arrangement kept with the project (its "folders": { id, name, parent }); a file
  // names the one it is in. Files stay where they are on disk, so a file's address never changes.
  const subsOf = (p, parent) => (p.folders || []).filter((x) => (x.parent ?? null) === parent);
  const filesIn = (p, id) => p.cards.filter((c) => (c.folder ?? null) === id);
  const filesUnder = (p, id) => [...filesIn(p, id), ...subsOf(p, id).flatMap((x) => filesUnder(p, x.id))]; // countIn's files, as a list
  const countIn = (p, id) => filesIn(p, id).length + subsOf(p, id).reduce((n, x) => n + countIn(p, x.id), 0);
  /** The names from the project's top down to a subfolder: ["Drafts", "Old"]. */
  const pathOf = (p, id) => { const out = []; for (let x = (p.folders || []).find((y) => y.id === id); x; x = (p.folders || []).find((y) => y.id === x.parent)) out.unshift(x); return out; };
  const inside = (p, id, of) => pathOf(p, id).some((x) => x.id === of); // is \`id\` the folder \`of\` or under it

  /** Make an element a place to drop the dragged file: \`place\` is a subfolder's id, or null for the folder's top. */
  function dropTarget(el, p, place, name) {
    el.setAttribute("data-drop", "");
    drops.set(el, { project: p.id, place, name });
    return el;
  }

  /** The items of a page. As a list: one table, its columns named and in line down every row. As a grid: folders first,
   *  small (a folder has nothing to preview), then files with their previews. */
  function listing(items, list, trash) {
    if (list) return h("div", { class: trash ? "file-list trash" : "file-list" }, h("div", { class: "file-head", "aria-hidden": "true" }, ...(trash ? ["Name", "Was in", "Deleted", ""] : ["Name", "Location", "Contents", "Design system", "Edited"]).map((t) => h("span", {}, t))), ...items);
    const folders = items.filter((el) => el.classList?.contains("folder")), rest = items.filter((el) => !el.classList?.contains("folder"));
    if (!folders.length) return h("div", { class: "file-groups" }, h("div", { class: "file-grid" }, ...items)); // one shape with folders or without, so a redraw keeps the grid (keepCards)
    return h("div", { class: "file-groups" }, h("h2", { class: "group-label" }, "Folders"), h("div", { class: "folder-grid" }, ...folders),
      ...(rest.length ? [h("h2", { class: "group-label" }, "Files"), h("div", { class: "file-grid" }, ...rest)] : []));
  }

  function subCard(x, p) {
    const n = countIn(p, x.id), count = `${n} ${n === 1 ? "file" : "files"}`;
    // Location: the place that holds it, in files' own words (its folder and the path to its parent), never its own name.
    const where = [p.name, ...pathOf(p, x.parent ?? null).map((y) => y.name)].join(" / ");
    return dropTarget(h("button", { class: view.layout === "list" ? "file-row folder" : "file-card folder", "data-sub": x.id, "data-project": p.id, onclick: () => show({ folder: p.id, sub: x.id }) },
      ...(view.layout === "list" ? [h("span", { class: "name" }, icon("folder"), h("span", {}, x.name)), h("span", { class: "where", title: where }, where), h("span", {}, count), h("span", {}, "—"), h("span", {}, "—")]
        : folderFace(p, h("span", { class: "name" }, icon("folder"), h("span", { title: x.name }, x.name)), filesIn(p, x.id), subsOf(p, x.id), filesUnder(p, x.id), false)), moreButton(x.name)), p, x.id, x.name);
  }

  function folderCard(p) {
    const count = `${p.cards.length} ${p.cards.length === 1 ? "file" : "files"}`;
    return h("button", { class: view.layout === "list" ? "file-row folder" : "file-card folder", "data-folder": p.id, onclick: () => show({ folder: p.id }) },
      ...(view.layout === "list" ? [h("span", { class: "name" }, icon("folder"), h("span", {}, p.name)), h("span", { class: "where", title: "Files" }, "Files"), h("span", {}, count), h("span", {}, "—"), h("span", {}, "—")] // Location: only the top level holds it
        : folderFace(p, h("span", { class: "name" }, icon("folder"), h("span", { title: p.name }, p.name)), filesIn(p, null), subsOf(p, null), p.cards, !!p.readOnly)), moreButton(p.name)); // all its files, as the count before
  }

  // A folder's card in the grid (shell-start-empty-folders-spec.md §16; ux's approved drawing): its picture box first, then its name
  // and its sub line (folder-card.js: the files counted with its subfolders', as before, its own subfolders; a folder has no design
  // system of its own). The box: the back, up to three sheets of its own latest files' kept pictures in their frames' shape, or two
  // small folders when it has no files of its own, the pocket, and a lock when it is only viewed. A sheet's picture is
  // fetched only when its card comes near the view (sheetNear, 200 px, as the thumbnails); none is drawn here (card-picture.js
  // draws them after a write in an editor). The box is hidden from screen readers: the card's name and sub line say it (F9).
  function folderFace(p, name, files, subs, all, readOnly) {
    const shows = folderShows(files, subs, all), line = folderLine(shows, readOnly);
    const sub = h("span", { class: "sub" }, ...line.flatMap((x, i) => [...(i ? [" · "] : []), x.warn ? h("span", { class: "warn" }, x.text) : x.text]));
    const places = sheetPlaces(shows.sheets.length), inOrder = [...shows.sheets].reverse(); // paint order: the latest last, in front
    const sheets = inOrder.map((x, i) => {
      const at = places[i], shape = x.picture ? sheetShape(x.size) : null;
      const k = sheetFit(at, shape ? shape.a : PLAIN_RATIO); // its turned box inside the back, 4 px clear (styles.css --sw)
      const el = h("div", { class: x.picture ? "sheet" : "sheet plain", style: `--side:${at.side};--r:${at.r}deg;--s:${at.s};--back:${at.back};--k:${k.toFixed(4)}${shape ? `;--a:${shape.a.toFixed(4)}` : ""}` });
      if (x.picture) {
        const img = h("img", { alt: "", "data-src": pictureAddress(`${p.id}/${x.name}`, x.picture), decoding: "async", draggable: "false" });
        Object.assign(img.style, shape.img); // the fitted frame fills the sheet (528 × 400 whole for a picture kept without its size)
        img.addEventListener("load", () => sheetShown(img), { once: true });
        img.addEventListener("error", () => { el.classList.add("plain"); img.remove(); }, { once: true }); // gone since the listing: a plain sheet
        el.append(img);
      }
      if (x.cant) el.append(h("span", { class: "bad" }, "!"));
      return el;
    });
    const minis = [{ left: "26%", top: 43, r: -5 }, { left: "48%", top: 33, r: 4 }].slice(0, shows.minis)
      .map((m) => h("div", { class: "mini", style: `left:${m.left};top:${m.top}px;--r:${m.r}deg` }, h("div", { class: "back" }), h("div", { class: "pocket" })));
    const lock = readOnly ? icon("lock") : null;
    lock?.classList.add("lock");
    const fold = h("div", { class: "folder-art", "aria-hidden": "true", "data-sig": JSON.stringify([shows.sheets, shows.minis, readOnly]) }, h("div", { class: "back" }), ...sheets, ...minis, h("div", { class: "pocket" }), ...(lock ? [lock] : []));
    return [fold, name, sub]; // the picture box first, then the name and the sub line under it (ux's approved drawing)
  }
  /** A sheet's picture has loaded: it fades in (its shape was set when the card was made, from the frame's size: sheetShape). */
  function sheetShown(img) { img.parentElement?.classList.add("ready"); }
  let sheetNear = null; // rooted at the main shown (nearIn): made again when a view opened anew brings a new one
  const sheetSeen = (entries, seen) => { for (const e of entries) if (e.isIntersecting) { seen.unobserve(e.target); e.target.src = e.target.dataset.src; } };

  // ── Managing files ──
  const { dialog, post, refusal, notify, withReason, asSentence } = deps;
  /** Ask the server for a change: { data } or { why } it was refused. */
  async function call(url, body) {
    try {
      const res = await post(url, body);
      return res.ok ? { data: await res.json() } : { why: await refusal(res) };
    } catch { return { why: "Claudesign did not answer. Check that it is still running" }; }
  }
  /** What a card stands for: { kind: "file" | "folder" | "sub", ref?, id?, title, project }, { kind: "system", id, title, system }
   *  (a design system's card, S4a: it has no project and is never selected), or null. */
  function itemOf(el) {
    const card = el?.closest?.("[data-ref], [data-folder], [data-sub], [data-system], [data-trash]");
    if (!card || !root.contains(card)) return null;
    if (card.dataset.trash) { const item = trashOf(card.dataset.trash); return item ? { kind: "trash", id: item.id, title: item.title, item } : null; } // a Trash row (S4a §3.1)
    if (card.dataset.system) { const s = systemOf(card.dataset.system); return s ? { kind: "system", id: s.id, title: s.name, system: s } : null; }
    const projects = deps.projects();
    if (card.dataset.sub) {
      const project = projects.find((p) => p.id === (card.dataset.project || view.folder)), x = project?.folders.find((y) => y.id === card.dataset.sub); // a folder inside Files is shown at the root, where none is open
      return x ? { kind: "sub", id: x.id, parent: x.parent ?? null, title: x.name, project } : null;
    }
    if (card.dataset.folder) { const project = projects.find((p) => p.id === card.dataset.folder); return project ? { kind: "folder", title: project.name, project } : null; }
    const [id, name] = card.dataset.ref.split("/"), project = projects.find((p) => p.id === id), c = project?.cards.find((x) => x.name === name);
    return c ? { kind: "file", ref: card.dataset.ref, place: c.folder ?? null, title: c.title || c.name, project } : null;
  }
  const within = (t) => (t.kind === "file" ? (ref) => ref === t.ref : (ref) => ref.startsWith(t.project.id + "/"));

  /** A small dialog with one field. go() returns why it could not be done, or nothing when it was. While it is asked, its
   *  button is busy (busy.js): doing, the "…ing" word it then shows. */
  function ask(title, field, label, go, doing = "", { danger = false, landing = null } = {}) { // danger: the submit is the dangerous button (S4a P6); landing() → where the focus goes after a done answer
    // The foot's one slot, as the delete dialog's (shell-followups-spec.md §1): always there and empty at rest, so a refusal
    // moves nothing (L1); a live region that gains text is announced (role alert); two lines at most, the whole in its tooltip.
    const error = h("p", { class: "error", role: "alert", id: "ask-error" });
    const button = h("button", { type: "submit", class: danger ? "danger" : "primary" }, label);
    // What opened it: the card a menu was opened on (its entry is gone by now), else the control that has the focus. Closed by
    // Esc or Cancel, the focus goes back there (F2, F7); if it was drawn again meanwhile, to the same row; if it is gone, to the
    // view's first control, never the body. A done answer, after the redraw: where the action says (landing: a new folder's
    // card), else the same row (renamed), else the row after it (moved away), else the view's first control.
    const active = document.activeElement, opener = menuOpener || (active && active !== document.body && !dialog.contains(active) ? active : null);
    const rowKey = (n) => { const k = n && ["ref", "sub", "folder", "trash"].find((x) => n.dataset?.[x] != null); return k ? `[data-${k}="${CSS.escape(n.dataset[k])}"]` : ""; };
    const rowOf = opener?.closest?.("[data-ref], [data-sub], [data-folder], [data-trash]") || null;
    let next = rowOf?.nextElementSibling; while (next && !rowKey(next)) next = next.nextElementSibling;
    const again = rowKey(rowOf), after = rowKey(next);
    let answered = false;
    const giveBack = () => {
      const placed = landing?.(), now = document.activeElement;
      if (answered && !placed && now && now !== document.body && now.isConnected && !dialog.contains(now)) return; // the browser gave it back to a control still there
      const to = placed || (opener?.isConnected && opener) || (again && root.querySelector(again)) || (answered && after && root.querySelector(after))
        || root.querySelector(".dash-main button:not(:disabled), button:not(:disabled)");
      to?.focus({ preventScroll: true, focusVisible: !byPointer });
    };
    const control = field?.matches?.("input, select") ? field : field?.querySelector?.("input, select") || null; // a hint is no control
    let frame = 0;
    /** The slot's words and tooltip; while it says something, the submit and the field's control are described by it. */
    const say = (text) => {
      cancelAnimationFrame(frame);
      error.textContent = text;
      if (text) error.title = text; else error.removeAttribute("title");
      for (const n of [button, control]) if (n) { if (text) n.setAttribute("aria-describedby", error.id); else n.removeAttribute("aria-describedby"); }
    };
    control?.addEventListener(control.matches("select") ? "change" : "input", () => say("")); // the next edit clears it
    const submit = async (e) => {
      e.preventDefault();
      say(""); // emptied at the press, and the reason written a frame later: the same words again are a change, announced again
      const why = await whileBusy(button, async () => { const why = await go(); if (!why) { answered = true; dialog.close(); } return why; }, doing);
      if (why) frame = requestAnimationFrame(() => say(why)); // after the busy state, which keeps the focus (F5)
    };
    dialog.replaceChildren(h("form", { method: "dialog", class: "ask", onsubmit: submit }, h("h2", {}, title), field,
      h("div", { class: "foot" }, error, h("div", { class: "buttons" }, h("button", { type: "button", onclick: () => dialog.close() }, "Cancel"), button))));
    // The focus ring only after a key (F2), as the other dialogs here: WebKit draws one on a button focused from script (Cancel,
    // Empty Trash) even when the dialog was opened with the pointer.
    dialog.dataset.ring = byPointer ? "off" : "key";
    const keyed = () => { dialog.dataset.ring = "key"; }, pressed = () => { dialog.dataset.ring = "off"; };
    dialog.addEventListener("keydown", keyed); dialog.addEventListener("pointerdown", pressed);
    ownClose(dialog, (gone) => { dialog.removeEventListener("keydown", keyed); dialog.removeEventListener("pointerdown", pressed); if (gone) return; delete dialog.dataset.ring; giveBack(); });
    dialog.showModal();
  }

  /** Renaming changes the name shown. The address (and the folder on disk) stays, so tabs and recents keep working. */
  function rename(t) {
    const input = h("input", { type: "text", "aria-label": "Name", maxlength: "80", value: t.title });
    ask(t.kind === "file" ? "Rename file" : "Rename folder", input, "Rename", async () => {
      const name = input.value.trim();
      if (!name) return "Give it a name.";
      if (name === t.title) return null;
      const r = await call(...(t.kind === "file" ? ["/api/flow/rename", { flow: t.ref, title: name }] : t.kind === "sub" ? ["/api/folder/rename", { project: t.project.id, folder: t.id, name }] : ["/api/project/rename", { project: t.project.id, name }]));
      if (r.why) return withReason("It wasn’t renamed.", r.why);
      await deps.refresh();
    }, "Renaming…");
    input.select();
  }

  /** A file moves only between folders of one design system: it is written with that system's kit. */
  function move(t) {
    const p = t.project, here = t.kind === "file" ? t.place : t.parent;
    // Inside the project: its top and every subfolder, except where it is now (and, for a subfolder, itself and what is under it).
    const places = [null, ...(p.folders || []).map((x) => x.id)].filter((id) => id !== here && !(t.kind === "sub" && id && inside(p, id, t.id)))
      .map((id) => ({ value: "place:" + (id || ""), label: [p.name, ...pathOf(p, id).map((x) => x.name)].join(" / ") }));
    // A file can also go to another folder of its design system; it lands at that folder's top.
    // Files' own folders are places too: the file moves to Files, then is filed in the one chosen.
    const others = t.kind === "file" ? deps.projects().filter((o) => !o.readOnly && o.id !== p.id).flatMap((o) => [{ value: "project:" + o.id, label: o.root ? "Files (top level)" : o.name },
      ...(o.root ? (o.folders || []).map((x) => ({ value: `project:${o.id}:${x.id}`, label: ["Files", ...pathOf(o, x.id).map((y) => y.name)].join(" / ") })) : [])]) : [];
    const options = [...places, ...others].sort((a, b) => a.label.localeCompare(b.label));
    if (!options.length) return notify(t.kind === "file" ? "There is nowhere to move it: no subfolder here, and no other folder." : "There is nowhere else to move this folder.");
    const where = h("select", { "aria-label": "Folder" }, ...options.map((o) => h("option", { value: o.value }, o.label)));
    ask(`Move “${t.title}”`, h("label", { class: "field" }, h("span", {}, "To folder"), where), "Move", async () => {
      const [kind, id] = [where.value.slice(0, where.value.indexOf(":")), where.value.slice(where.value.indexOf(":") + 1)];
      const label = options.find((o) => o.value === where.value).label;
      if (kind === "project") {
        if (deps.busy(within(t))) return deps.busyWhy?.(within(t)) === "request" ? "It has a request in progress. Wait for it or stop it in its chat, then move it." : "It is open with unsaved edits. Save or undo them first.";
        const [project, sub] = id.split(":");
        const r = await call("/api/flow/move", { flow: t.ref, project });
        if (r.why) return withReason("It wasn’t moved.", r.why);
        deps.moved(t.ref, r.data.moved);
        if (sub) {
          const placed = await call("/api/flow/place", { flow: r.data.moved, folder: sub });
          // Done in part: the file is in Files now, at a new address. The dialog closes at once, so no second press can send the old
          // one (F7); the list is read again, and what happened is said where the designer is looking (F6).
          if (placed.why) {
            const folder = pathOf(deps.projects().find((o) => o.id === project) || {}, sub).at(-1)?.name || label.split(" / ").pop();
            dialog.close();
            await deps.refresh();
            notify(withReason(`“${t.title}” moved to Files, but it isn’t in “${folder}”.`, placed.why)); // a toast names the file (ux ruling 1)
            return;
          }
        }
      } else {
        // Filing inside the project changes no address: an open tab and unsaved edits are untouched.
        const r = await call(...(t.kind === "file" ? ["/api/flow/place", { flow: t.ref, folder: id }] : ["/api/folder/move", { project: p.id, folder: t.id, parent: id }]));
        if (r.why) return withReason("It wasn’t moved.", r.why);
      }
      await deps.refresh();
      notify(`Moved to ${label}.`);
    }, "Moving…");
  }

  /** A subfolder inside the folder (or subfolder) shown. */
  function newSub(p) {
    const input = h("input", { type: "text", "aria-label": "Folder name", maxlength: "80", placeholder: "Folder name" });
    let made = "";
    ask(`New folder in ${[p.name, ...pathOf(p, view.sub).map((x) => x.name)].join(" / ")}`, input, "Create", async () => {
      const name = input.value.trim();
      if (!name) return "Give it a name.";
      const r = await call("/api/folder/create", { project: p.id, parent: view.sub || "", name });
      if (r.why) return withReason("It wasn’t created.", r.why);
      made = typeof r.data?.folder === "string" ? r.data.folder : "";
      await deps.refresh();
    }, "Creating…", { landing: () => (made && root.querySelector(`.dash-main [data-sub="${CSS.escape(made)}"]`)) || null }); // the new folder's card, if drawn
    input.focus();
  }

  /** The more button of a thing's card, which shows it busy while it is deleted (no other control stays to show it). */
  const moreOf = (t) => root.querySelector(t.kind === "trash" ? `[data-trash="${CSS.escape(t.id)}"] .more` : t.kind === "file" ? `[data-ref="${CSS.escape(t.ref)}"] .more` : t.kind === "sub" ? `[data-sub="${CSS.escape(t.id)}"] .more` : `[data-folder="${CSS.escape(t.project.id)}"] .more`);
  /** Deleting moves it to the Trash; nothing leaves the disk. */
  const trash = (t) => whileBusy(moreOf(t), () => trashNow(t), "Deleting…"); // the more button is an icon: its name while busy (F9)
  async function trashNow(t) {
    if (t.kind === "sub") {
      // A subfolder is only an arrangement: there is nothing of it to put in the Trash, and what
      // is in it must not go unseen. So only an empty one is removed (the server holds the same line).
      if (countIn(t.project, t.id) || subsOf(t.project, t.id).length) return notify(`“${t.title}” is not empty. Move or delete what is in it first.`);
      const r = await call("/api/folder/delete", { project: t.project.id, folder: t.id });
      if (r.why) return notify(withReason(`“${t.title}” wasn’t deleted.`, r.why));
      await deps.refresh();
      return notify(`The empty folder “${t.title}” was removed.`);
    }
    if (deps.busy(within(t))) return;
    const r = await call(...(t.kind === "file" ? ["/api/flow/delete", { flow: t.ref }] : ["/api/project/delete", { project: t.project.id }]));
    if (r.why) return notify(withReason(`“${t.title}” wasn’t deleted.`, r.why));
    deps.gone(within(t));
    if (t.kind === "folder" && view.folder === t.project.id) view.folder = null;
    await deps.refresh();
    notify(`“${t.title}” is in the Trash. It can be restored from there.`, null, undoOf([r.data?.trashed], t.title));
  }
  /** Undo in a delete's toast, as Figma's: what that delete put in the Trash comes
   *  back where it was, in one step, said as Restore says it (F6). The button is the toast's (Canvas's notify): it goes when the
   *  toast does, and the keyboard goes back where it came from. The bar shows the wait (F5): the toast closes at the press. An
   *  empty subfolder removed has nothing in the Trash, so its toast has no Undo. */
  const undoOf = (ids, title) => {
    const got = ids.filter((id) => typeof id === "string" && id);
    return got.length ? { label: "Undo", run: () => onBar(() => undoTrash(got, title)) } : null;
  };
  async function undoTrash(ids, title) {
    let back = 0; const why = [];
    // The last deleted first: a folder before a file that was in it.
    for (const id of [...ids].reverse()) { const r = await call("/api/trash/restore", { id }); if (r.why) why.push(/[.!?]$/.test(r.why) ? r.why : r.why + "."); else back++; }
    await deps.refresh();
    await loadTrash();
    const n = ids.length;
    if (n === 1) return notify(back ? `“${title}” is back.` : `“${title}” wasn’t brought back. ${why[0]}`);
    notify(back === n ? `${n} items are back.` : `${back} of ${n} are back. ${why[0]}`);
  }

  // ── The Trash (S4a §3.1, W7): one list, rows selected as files are, Restore and Delete forever from the menu, the bar and ⌫ ──
  async function loadTrash() {
    const got = await deps.getJson("/api/trash").then((r) => (Array.isArray(r?.items) ? r.items : null), () => null);
    view.trashFailed = !got; // a list that couldn't be read says so (F6), not “The Trash is empty”
    view.trashed = got || [];
    if (view.trash) render();
  }
  const trashOf = (id) => (view.trashed || []).find((x) => x.id === id) || null;
  /** Why Restore can't bring one item back, by the server's restoreWhy: Restore's tooltip, and the row's. */
  function restoreTip(it) {
    if (it.restoreWhy === "owner") return "Only its folder’s owner can bring it back";
    if (it.restoreWhy === "folder-in-trash") return "Its folder is in the Trash: restore the folder first";
    if (it.restoreWhy === "folder-gone") return "Its folder was deleted forever, so it can’t be brought back";
    if (it.restoreWhy === "taken") {
      const by = it.takenBy ? `, “${it.takenBy}”,` : "";
      return it.kind === "project" ? `Another folder${by} is in its place now, so it can’t be brought back while that folder is there`
        : `Another file${by} is in its place now. Move that file to another folder, then restore this one`;
    }
    return "";
  }
  const TO_FILES = "Its folder was deleted forever, so it comes back at the top of Files";
  const FOREVER_NO = "Only its folder’s owner can delete it forever";
  /** What Restore does for these items: the ones it brings back (a file whose folder is selected with it counts), folders first;
   *  and, when none, the reason (the one they share, or the general one). */
  function restorePlan(items, menu = false) {
    const ids = new Set(items.map((x) => x.id));
    const go = items.filter((x) => x.canRestore || (x.restoreWhy === "folder-in-trash" && x.folderItem && ids.has(x.folderItem)))
      .sort((a, b) => (a.kind === "project" ? 0 : 1) - (b.kind === "project" ? 0 : 1));
    const tips = [...new Set(items.filter((x) => !go.includes(x)).map(restoreTip))];
    const why = go.length ? "" : tips.length === 1 ? tips[0] : "None of these can be brought back now. Point at each to see why";
    // The menu of one such file says what its Restore to Files does; the bar, and the menu of several, keep one Restore (F11).
    const tip = go.some((x) => x.restoreTo === "files") ? (items.length === 1 && menu ? TO_FILES : "Files whose folder was deleted forever come back at the top of Files") : "";
    return { go, why, tip };
  }
  const OTHERS = { owner: "Only a folder’s owner can bring back the others.", "folder-in-trash": "The others’ folders are in the Trash: restore those first.",
    "folder-gone": "The others’ folders were deleted forever.", taken: "Other items are in the others’ places now." };
  /** Restore, one or many: one request each, in order, then the list read again and one toast. */
  async function restoreTrash(items) {
    const { go } = restorePlan(items), n = items.length, left = items.filter((x) => !go.includes(x)), refused = [];
    let back = 0, top = 0, links = 0;
    for (const it of go) {
      const r = await call("/api/trash/restore", it.restoreTo === "files" ? { id: it.id, to: "files" } : { id: it.id });
      if (r.why) { refused.push(`“${it.title}” wasn’t brought back. ${/[.!?]$/.test(r.why) ? r.why : r.why + "."}`); continue; }
      back++; if (r.data?.to === "files") top++; links += Number(r.data?.shared) || 0;
    }
    picked.clear();
    await deps.refresh();
    await loadTrash();
    const said = [];
    if (back) {
      if (n === 1) said.push(`“${items[0].title}” is back${top ? ", at the top of Files" : ""}.`);
      else {
        said.push(back === n ? `${n} items are back.` : `${back} of ${n} are back.`);
        if (top) said.push(top === 1 ? "1 is at the top of Files: its folder was deleted forever." : `${top} are at the top of Files: their folders were deleted forever.`);
        if (left.length) { const whys = [...new Set(left.map((x) => x.restoreWhy))]; said.push(whys.length === 1 && OTHERS[whys[0]] ? OTHERS[whys[0]] : "The others can’t be brought back now. Point at each in the Trash to see why."); }
      }
      if (links) said.push(n === 1 ? "Its share link works again." : links === 1 ? "1 share link works again." : `${links} share links work again.`);
    }
    said.push(...refused);
    if (said.length) notify(said.join(" "));
  }
  /** Delete forever, one or many, or the whole Trash: asked first in the shared dialog, its button the dangerous one (P6, F13). */
  function deleteForever(items) {
    const can = items.filter((x) => x.canDelete);
    if (!can.length) return;
    const names = can.slice(0, 5).map((i) => "“" + i.title + "”").join(", ") + (can.length > 5 ? ` and ${can.length - 5} more` : "");
    ask(can.length === 1 ? `Delete “${can[0].title}” forever?` : `Delete ${can.length} items forever?`,
      h("p", { class: "hint" }, `${names}. This can’t be undone.`), "Delete forever", async () => {
        const r = await call("/api/trash/empty", { ids: can.map((i) => i.id) });
        if (r.why) return withReason(can.length === 1 ? "It wasn’t deleted." : "They weren’t deleted.", r.why); // the heading says “forever”
        const k = Array.isArray(r.data?.removed) ? r.data.removed.length : 0, n = items.length;
        picked.clear();
        await loadTrash();
        notify(k === n ? (n === 1 ? `“${items[0].title}” was deleted forever.` : `${n} items were deleted forever.`) : `${k} of ${n} were deleted forever. Only a folder’s owner can delete the others.`);
      }, "Deleting…", { danger: true });
    dialog.querySelector('button[type="button"]')?.focus(); // Cancel has the keyboard: Enter must not delete
  }
  /** The menu of a Trash row: Restore (or Restore to Files) and Delete forever; with several selected and pressed among them, for all of them. */
  function trashMenu(card, t, x, y) {
    const many = pickedItems().filter((p) => p.kind === "trash");
    const items = many.length > 1 && picked.has(keyOf(t)) ? many.map((p) => p.item) : [t.item], one = items.length === 1;
    const plan = restorePlan(items, true), deletable = items.some((it) => it.canDelete);
    openMenu(x, y, [
      ...(one ? [] : [[`${items.length} selected`, "", null]]),
      [one && items[0].restoreTo === "files" ? "Restore to Files" : "Restore", "", plan.go.length ? () => whileBusy(moreOf(t), () => restoreTrash(items), "Restoring…") : null, plan.why || plan.tip],
      ["Delete forever", "⌫", deletable ? () => deleteForever(items) : null, deletable ? "" : FOREVER_NO, true]], card);
  }

  // The menu on a card.
  let menu = null, menuFor = null; // the menu open, and the card (or control) it was opened on
  let menuOpener = null; // while a menu entry runs: the card (or control) its menu was opened on, for a dialog it opens (ask)
  const closeMenu = () => { menu?.remove(); menu = null; menuFor = null; };
  const MENU_ICON = { Open: "open", "Share…": "share", Rename: "rename", "Move to…": "move", Delete: "trash", "Details…": "info", "Make an editable copy": "copy", Duplicate: "copy", "Download as a zip": "download", Restore: "restore", "Restore to Files": "restore", "Delete forever": "trash" };
  function openMenu(x, y, entries, back) {
    closeMenu();
    menuFor = back || null;
    // An entry: [label, hint, run (none: disabled), tooltip (why it is disabled, or what it does), destroys (F13: red)].
    menu = h("div", { class: "menu", role: "menu", style: `left:${x}px;top:${y}px` }, ...entries.map(([label, hint, run, tip, destroys]) =>
      h("button", { type: "button", role: "menuitem", ...(destroys ? { class: "danger" } : {}), disabled: !run, title: tip || null, onclick: () => { closeMenu(); menuOpener = back || null; try { run(); } finally { menuOpener = null; } } }, h("span", {}, MENU_ICON[label] && icon(MENU_ICON[label]), label), hint && h("kbd", {}, hint))));
    document.body.append(menu);
    const r = menu.getBoundingClientRect(); // keep it on screen
    if (r.right > innerWidth - 4) menu.style.left = `${Math.max(4, innerWidth - r.width - 4)}px`;
    if (r.bottom > innerHeight - 4) menu.style.top = `${Math.max(4, innerHeight - r.height - 4)}px`;
    const items = [...menu.querySelectorAll("button:not(:disabled)")];
    menu.addEventListener("keydown", (e) => {
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); closeMenu(); back?.focus(); }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      items[(items.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    });
    items[0]?.focus();
  }
  addEventListener("pointerdown", (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
  addEventListener("blur", closeMenu);
  root.addEventListener("scroll", closeMenu, true);

  /** Who may do what in a folder: its owner, the people given a role, and whether everyone signed in may look or edit. */
  async function accessDialog(project) {
    const error = h("p", { class: "error", hidden: true });
    const say = (why) => { error.textContent = why; error.hidden = !why; };
    const got = await deps.getJson(`/api/project/access?project=${encodeURIComponent(project.id)}`).catch(() => null);
    if (!got) return notify("Only the folder's owner can see who has access.");
    const a = { owner: got.owner, everyone: got.everyone, members: Object.entries(got.members).map(([email, role]) => ({ email, role })) };
    const isEmail = (v) => /^[^\s@<>"',;]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(v);
    const paint = () => {
      const owner = h("input", { type: "email", id: "access-owner", "aria-label": "Owner", value: a.owner, placeholder: "name@company", spellcheck: "false", oninput: (e) => { a.owner = e.target.value.trim().toLowerCase(); } });
      const everyone = h("select", { id: "access-everyone", "aria-label": "Everyone who is signed in", onchange: (e) => { a.everyone = e.target.value; } },
        ...[["none", "No access"], ["view", "Can view and comment"], ["edit", "Can edit"]].map(([v, t]) => h("option", { value: v, selected: a.everyone === v }, t)));
      const email = h("input", { type: "email", id: "access-email", "aria-label": "Email to add", placeholder: "name@company", spellcheck: "false" });
      const role = h("select", { id: "access-role", "aria-label": "Role" }, h("option", { value: "editor" }, "Can edit"), h("option", { value: "viewer" }, "Can view and comment"));
      const add = () => {
        const v = email.value.trim().toLowerCase();
        if (!isEmail(v)) { email.focus(); return say("Give the person's email."); }
        if (v === a.owner || a.members.some((m) => m.email === v)) return say("That person is already listed.");
        say(""); a.members.push({ email: v, role: role.value }); paint();
      };
      email.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); add(); } });
      dialog.replaceChildren(h("form", { method: "dialog", onsubmit: save }, h("h2", {}, `Access to “${project.name}”`),
        h("p", { class: "hint" }, "Its files and subfolders follow it. A viewer can open the files and comment; an editor can change them; the owner also decides who has access. Administrators can always open it."),
        h("label", { class: "field" }, h("span", {}, "Owner"), owner),
        h("label", { class: "field" }, h("span", {}, "Everyone signed in"), everyone),
        h("div", { class: "access-list", id: "access-members" }, ...(a.members.length ? a.members.map((m, i) => h("div", { class: "access-row", "data-member": m.email }, h("span", { class: "who" }, m.email),
          h("select", { "aria-label": `Role of ${m.email}`, onchange: (e) => { m.role = e.target.value; } }, h("option", { value: "editor", selected: m.role === "editor" }, "Can edit"), h("option", { value: "viewer", selected: m.role === "viewer" }, "Can view and comment")),
          h("button", { type: "button", class: "drop-row", "aria-label": `Remove ${m.email}`, title: "Remove", onclick: () => { a.members.splice(i, 1); paint(); } }, icon("close", { size: 12 }))))
          : [h("p", { class: "hint" }, "Nobody else has been given a role yet.")])),
        h("div", { class: "access-add" }, email, role, h("button", { type: "button", id: "access-add", onclick: add }, "Add")),
        error,
        h("div", { class: "buttons" }, h("button", { type: "button", onclick: () => dialog.close() }, "Cancel"), h("button", { type: "submit", class: "primary", id: "access-save" }, "Save"))));
    };
    const save = async (e) => {
      e.preventDefault(); say("");
      if (!isEmail(a.owner)) return say("A folder needs an owner: give an email.");
      const r = await call("/api/project/access", { project: project.id, owner: a.owner, everyone: a.everyone, members: a.members });
      if (r.why) return say(withReason("It wasn’t saved.", r.why));
      dialog.close();
      await deps.refresh();
      notify(`Access to “${project.name}” was saved.`);
    };
    paint();
    if (!dialog.open) dialog.showModal();
  }
  const cardFocus = (card) => card.focus({ preventScroll: true, focusVisible: !byPointer }); // the menu closed: the keyboard is the card's again (spec §4)
  function cardMenu(card, x, y) {
    const t = itemOf(card);
    if (!t) return;
    if (t.kind === "system") return systemMenu(card, t.system, x, y);
    if (t.kind === "trash") return trashMenu(card, t, x, y);
    const many = pickedItems();
    const files = many.every((x) => x.kind === "file"); // Duplicate is for files only: with a folder among them it says so (F7, #31 spec §1)
    if (many.length > 1 && picked.has(keyOf(t))) return openMenu(x, y, [[`${many.length} selected`, "", null], ["Duplicate", "", files ? () => { cardFocus(card); duplicateMany(many); } : null, files ? null : "Only files can be duplicated."], ["Move to…", "", () => moveMany(many)], ["Delete", "⌫", () => trashMany(many), null, true]], card);
    const open = ["Open", "", () => card.click()];
    // Who has access is the owner's to decide (and only where there are accounts).
    const access = t.kind === "folder" && deps.me().signedIn && t.project.role === "owner" ? [["Access…", "", () => accessDialog(t.project)]] : [];
    openMenu(x, y, t.project.readOnly ? [open, [deps.me().signedIn ? "You can view and comment" : "You can view", "", null], ...access]
      : [open, ...access, ...(t.kind === "file" ? [["Share…", "", () => deps.share(t.ref)]] : []), ["Rename", "F2", () => rename(t)], ...(t.kind === "file" ? [["Duplicate", "", () => { cardFocus(card); duplicateMany([t]); }]] : []), ...(t.kind !== "folder" ? [["Move to…", "", () => move(t)]] : []), ["Delete", "⌫", () => trash(t), null, true]], card);
  }
  root.addEventListener("contextmenu", (e) => {
    const card = itemOf(e.target) && e.target.closest("button");
    if (!card) return;
    e.preventDefault();
    const box = viewRect(card), byKey = e.clientX === 0 && e.clientY === 0; // the menu key, not the pointer
    cardMenu(card, byKey ? box.left + 16 : e.clientX, byKey ? box.top + 16 : e.clientY);
  });
  // ── Selecting ──
  // A click selects a file or a folder; a double click (or Enter) opens it. ⌘-click adds or takes one, Shift-click takes
  // the run from the last one, ⌘A takes all that is shown. What is selected can be moved or deleted together, from the
  // bar that appears, the menu, or the keys. Going to another place drops the selection.
  const picked = new Set(); let anchor = null, opening = false, bar = null;
  const keyOf = (t) => (t.kind === "trash" ? "trash:" + t.id : t.kind === "file" ? "file:" + t.ref : t.kind === "folder" ? "folder:" + t.project.id : "sub:" + t.project.id + "/" + t.id);
  const cards = () => [...root.querySelectorAll(".dash-main button[data-ref], .dash-main button[data-folder], .dash-main button[data-sub], .dash-main button[data-trash]")];
  const pickedItems = () => cards().map((c) => itemOf(c)).filter((t) => t && picked.has(keyOf(t)));
  function markPicked() {
    const shown = new Set();
    for (const c of cards()) { const t = itemOf(c), on = !!t && picked.has(keyOf(t)); c.classList.toggle("picked", on); c.setAttribute("aria-pressed", String(on)); if (t) shown.add(keyOf(t)); }
    for (const k of [...picked]) if (!shown.has(k)) picked.delete(k); // what is no longer shown is no longer selected
    bar?.remove(); bar = null;
    const items = pickedItems();
    if (!items.length) return;
    if (items[0].kind === "trash") { // the Trash's bar: Restore and Delete forever, no Move (S4a §3.1)
      const all = items.map((t) => t.item), plan = restorePlan(all), deletable = all.some((it) => it.canDelete);
      bar = h("div", { class: "pick-bar", role: "toolbar", "aria-label": "Selected items" },
        h("span", { class: "count" }, items.length === 1 ? "1 selected" : `${items.length} selected`),
        h("button", { type: "button", id: "pick-restore", disabled: !plan.go.length, title: plan.why || plan.tip, onclick: (e) => whileBusy(e.currentTarget, () => restoreTrash(pickedItems().map((t) => t.item)), "Restoring…") }, icon("restore"), "Restore"),
        h("button", { type: "button", id: "pick-forever", disabled: !deletable, title: deletable ? "" : FOREVER_NO, onclick: () => deleteForever(pickedItems().map((t) => t.item)) }, icon("trash"), "Delete forever"),
        h("button", { type: "button", id: "pick-clear", class: "quiet", title: "Clear the selection (Esc)", "aria-label": "Clear the selection", onclick: () => { picked.clear(); markPicked(); } }, icon("close", { size: 12 })));
      return root.append(bar);
    }
    const locked = items.every((t) => t.project.readOnly);
    bar = h("div", { class: "pick-bar", role: "toolbar", "aria-label": "Selected items" },
      h("span", { class: "count" }, items.length === 1 ? "1 selected" : `${items.length} selected`),
      items.length === 1 ? h("button", { type: "button", id: "pick-open", onclick: () => openCard(cards().find((c) => { const t = itemOf(c); return t && keyOf(t) === keyOf(items[0]); })) }, icon("open"), "Open") : null,
      h("button", { type: "button", id: "pick-move", disabled: locked, title: locked ? "You can only view this folder" : "", onclick: () => moveMany(pickedItems()) }, icon("move"), "Move to…"),
      h("button", { type: "button", id: "pick-delete", disabled: locked, title: locked ? "You can only view this folder" : "", onclick: () => trashMany(pickedItems()) }, icon("trash"), "Delete"),
      h("button", { type: "button", id: "pick-clear", class: "quiet", title: "Clear the selection (Esc)", "aria-label": "Clear the selection", onclick: () => { picked.clear(); markPicked(); } }, icon("close", { size: 12 })));
    root.append(bar);
  }
  /** Open what a card stands for: its own press, let through. */
  function openCard(card) { if (!card) return; picked.clear(); opening = true; try { card.click(); } finally { opening = false; } }
  root.addEventListener("click", (e) => {
    if (opening || justDragged || e.target.closest?.(".more, .pick-bar")) return;
    const card = e.target.closest?.("button[data-ref], button[data-folder], button[data-sub], button[data-trash]"), t = card && root.querySelector(".dash-main")?.contains(card) ? itemOf(card) : null;
    if (!t) { // a press on the empty page lets the selection go
      if (picked.size && e.target.closest?.(".dash-main") && !e.target.closest("button, a, input, select, textarea, label")) { picked.clear(); markPicked(); }
      return;
    }
    // The keyboard (Enter or Space on the card): its own press goes on to the card. A click() from inside this one did nothing
    // in either engine (an element's click() is ignored while its click is being dispatched), so the card never opened.
    if (e.detail === 0) { if (t.kind !== "trash") picked.clear(); return; } // a Trash row opens nothing: Enter leaves it as it is
    e.stopPropagation(); e.preventDefault();
    const k = keyOf(t), keys = cards().map((c) => { const x = itemOf(c); return x ? keyOf(x) : ""; });
    if (e.shiftKey && anchor && keys.includes(anchor)) {
      const [a, b] = [keys.indexOf(anchor), keys.indexOf(k)].sort((x, y) => x - y);
      if (!(e.metaKey || e.ctrlKey)) picked.clear();
      for (const x of keys.slice(a, b + 1)) if (x) picked.add(x);
    } else if (e.metaKey || e.ctrlKey) { if (picked.has(k)) picked.delete(k); else picked.add(k); anchor = k; }
    else { picked.clear(); picked.add(k); anchor = k; }
    markPicked();
    // The keys after a press (S4a §3.1): WebKit gives a pressed button no focus, so Esc, ⌫, F2 and ⌘A went to the page, not
    // here, and ⌫ went back a page. The press puts the keyboard on the card, with no ring until a key (F2). A card that has the
    // keyboard with its ring (after Esc, say) loses the ring to the press too: Chrome keeps it, WebKit drops it.
    if (document.activeElement !== card || card.matches(":focus-visible")) { if (document.activeElement === card) card.blur(); card.focus({ preventScroll: true, focusVisible: false }); }
  }, true);
  root.addEventListener("dblclick", (e) => {
    const card = e.target.closest?.("button[data-ref], button[data-folder], button[data-sub]");
    if (card && !e.target.closest(".more") && root.querySelector(".dash-main")?.contains(card) && itemOf(card)) { e.preventDefault(); openCard(card); } // a Trash row isn't one of these: it opens nothing
  });
  // ── Several items, some refused (shell-followups-spec.md §2): one toast, capped ──
  /** The plural of each reason that says “it” and reads the same for several: Shell's own, and the server's known ones (§2.2). */
  const PLURAL = new Map([
    ["It’s open with unsaved edits.", "They’re open with unsaved edits."],
    ["It has a request in progress.", "They have requests in progress."],
    ["It’s read-only.", "They’re read-only."],
    ["It isn’t empty.", "They aren’t empty."],
    ["It’s in a folder you can only view.", "They’re in a folder you can only view."],
    ["A screen in it holds code.", "Each has a screen that holds code."],
    ["It was moved or deleted outside Claudesign.", "They were moved or deleted outside Claudesign."],
    ["Its file was moved or deleted outside Claudesign.", "Their files were moved or deleted outside Claudesign."],
    ["Claudesign can’t change files there. Allow it in Get Info.", "Claudesign can’t change files there. Allow it in Get Info."],
  ]);
  /** A title in quotes; cut (V2): over 28 characters it ends in “…”, 28 in all. */
  const cutTitle = (v, cut) => `“${cut && v.length > 28 ? `${v.slice(0, 27)}…` : v}”`;
  /** The lead, then the items left: grouped by a reason that reads the same in the plural (an “it” reason not in the table stays
   *  alone), the largest group first, ties as tried; two groups at most written out (three names for one, two each for two,
   *  then “and {k} more”), the rest counted. full: every group and every name, uncut, for the tooltip (V2). */
  function failedSentences(verb, failed, lead = "") {
    const groups = new Map();
    failed.forEach((f, i) => {
      const why = asSentence(f.why), plural = PLURAL.get(why) ?? (/\b(it|its|itself)\b/i.test(why) ? null : why);
      const key = plural == null ? `#${i}` : `=${why}`;
      if (!groups.has(key)) groups.set(key, { why, plural, titles: [] });
      groups.get(key).titles.push(String(f.title ?? ""));
    });
    const all = [...groups.values()].sort((a, b) => b.titles.length - a.titles.length); // a stable sort: ties keep the order tried
    const sentence = (g, max, cut) => {
      const names = g.titles.slice(0, max).map((t) => cutTitle(t, cut)), more = g.titles.length - names.length;
      const list = andList(more > 0 ? [...names, `${more} more`] : names);
      return g.titles.length === 1 ? withReason(`${list} wasn’t ${verb}.`, g.why) : withReason(`${list} weren’t ${verb}.`, g.plural);
    };
    const shown = all.slice(0, 2), rest = all.slice(2).reduce((k, g) => k + g.titles.length, 0);
    const text = [lead, ...shown.map((g) => sentence(g, shown.length === 1 ? 3 : 2, true)), rest === 1 ? `1 other wasn’t ${verb}.` : rest ? `${rest} others weren’t ${verb}.` : ""];
    return { text: text.filter(Boolean).join(" "), full: [lead, ...all.map((g) => sentence(g, Infinity, false))].filter(Boolean).join(" ") };
  }
  /** Several things to the Trash at once. What cannot go is left, and said. */
  async function trashMany(items) {
    if (items.length === 1) { picked.clear(); return trash(items[0]); }
    return whileBusy(together(items.map(moreOf), "Deleting…"), () => trashManyNow(items));
  }
  async function trashManyNow(items) {
    let done = 0; const failed = [], trashed = [];
    for (const t of items) {
      const no = (why) => failed.push({ title: t.title, why }); // each item left, said in one capped toast (failedSentences)
      if (t.project.readOnly) { no("It’s read-only."); continue; }
      if (t.kind === "sub") {
        if (countIn(t.project, t.id) || subsOf(t.project, t.id).length) { no("It isn’t empty."); continue; }
        const r = await call("/api/folder/delete", { project: t.project.id, folder: t.id });
        if (r.why) no(r.why); else done++;
        continue;
      }
      if (deps.busy(within(t))) { no(deps.busyWhy?.(within(t)) === "request" ? "It has a request in progress." : "It’s open with unsaved edits."); continue; }
      const r = await call(...(t.kind === "file" ? ["/api/flow/delete", { flow: t.ref }] : ["/api/project/delete", { project: t.project.id }]));
      if (r.why) { no(r.why); continue; }
      deps.gone(within(t)); done++; trashed.push([r.data?.trashed, t.title]);
    }
    picked.clear();
    await deps.refresh();
    const said = failedSentences("deleted", failed, `${done} ${done === 1 ? "item is" : "items are"} in the Trash${done ? ", and can be restored from there" : ""}.`);
    notify(said.text, null,
      undoOf(trashed.map(([id]) => id), trashed.length === 1 ? trashed[0][1] : ""), said.full !== said.text ? said.full : ""); // Undo: what went to the Trash; an empty subfolder removed is not in it
  }
  /** Several files (and subfolders) to one place. A top-level folder is not moved: it is where things are moved to. */
  function moveMany(items) {
    if (items.length === 1 && items[0].kind !== "folder") return move(items[0]);
    const files = items.filter((t) => t.kind === "file" && !t.project.readOnly), subs = items.filter((t) => t.kind === "sub" && !t.project.readOnly), all = [...files, ...subs];
    if (!all.length) return notify("Nothing selected can be moved: a top-level folder stays where it is, and what you can only view cannot be rearranged.");
    const one = new Set(all.map((t) => t.project.id)).size === 1 ? all[0].project : null;
    // Inside the folder they are all in: its top and its subfolders (not a selected subfolder, nor what is under one).
    const places = one ? [null, ...(one.folders || []).map((x) => x.id)].filter((id) => !subs.some((s) => id && inside(one, id, s.id)))
      .map((id) => ({ value: "place:" + (id || ""), label: [one.root ? "Files" : one.name, ...pathOf(one, id).map((x) => x.name)].join(" / ") })) : [];
    // Files can also go to another folder; they land at its top. A subfolder stays in its own folder.
    const others = subs.length ? [] : deps.projects().filter((o) => !o.readOnly && o.id !== one?.id).map((o) => ({ value: "project:" + o.id, label: o.root ? "Files (top level)" : o.name }));
    const options = [...places, ...others].sort((a, b) => a.label.localeCompare(b.label));
    if (!options.length) return notify("There is nowhere to move them.");
    const where = h("select", { "aria-label": "Folder" }, ...options.map((o) => h("option", { value: o.value }, o.label)));
    ask(`Move ${all.length} ${all.length === 1 ? "item" : "items"}`, h("label", { class: "field" }, h("span", {}, "To folder"), where), "Move", async () => {
      const kind = where.value.slice(0, where.value.indexOf(":")), id = where.value.slice(where.value.indexOf(":") + 1), label = options.find((o) => o.value === where.value).label;
      let done = 0; const failed = [];
      for (const t of all) {
        const no = (why) => failed.push({ title: t.title, why }); // each item left, said in one capped toast (failedSentences)
        if (kind === "project") {
          if (deps.busy(within(t))) { no(deps.busyWhy?.(within(t)) === "request" ? "It has a request in progress." : "It’s open with unsaved edits."); continue; }
          const r = await call("/api/flow/move", { flow: t.ref, project: id });
          if (r.why) { no(r.why); continue; }
          deps.moved(t.ref, r.data.moved); done++;
        } else {
          if ((t.kind === "file" ? t.place : t.parent) === (id || null)) { done++; continue; } // already there
          const r = await call(...(t.kind === "file" ? ["/api/flow/place", { flow: t.ref, folder: id }] : ["/api/folder/move", { project: t.project.id, folder: t.id, parent: id }]));
          if (r.why) no(r.why); else done++;
        }
      }
      picked.clear();
      await deps.refresh();
      const said = failedSentences("moved", failed, `${done} moved to ${label}.`);
      notify(said.text, null, null, said.full !== said.text ? said.full : "");
    });
  }
  /** Duplicate files (#31, shell-duplicate-spec.md): each copy is made beside its original as “Copy of {name}”, by the server,
   *  which refuses a file with a held screen by name (D11) and writes nothing for it. The copies become the selection, the first
   *  brought just into view, and only their cards rise (keepCards). No undo: Delete on the copy is the way back (spec §7). */
  function duplicateMany(items) {
    if (items.length === 1) return whileBusy(moreOf(items[0]), () => duplicateNow(items), "Duplicating…"); // the more button is an icon: its name while busy (F9)
    return whileBusy(together(items.map(moreOf), "Duplicating…"), () => duplicateNow(items));
  }
  async function duplicateNow(items) {
    const one = items.length === 1, failed = [], go = [];
    const no = (title, why) => failed.push({ title, why }); // each item left, said in one capped toast (failedSentences)
    for (const t of items) {
      if (t.kind !== "file") { no(t.title, "Only files can be duplicated."); continue; }
      if (t.project.readOnly) { no(t.title, "It’s in a folder you can only view."); continue; }
      if (deps.busy(within(t))) { if (one) return; no(t.title, deps.busyWhy?.(within(t)) === "request" ? "It has a request in progress." : "It’s open with unsaved edits."); continue; } // a copy of the disk would leave those edits out, or miss what a request is writing (F6); one file: busy says so
      go.push(t);
    }
    let made = [], refused = [];
    if (go.length) {
      let res;
      try { res = await post("/api/flow/duplicate", { flows: go.map((t) => t.ref) }); } catch { return notify(NO_ANSWER); }
      if (!res.ok) return notify(withReason(go.length === 1 ? `“${go[0].title}” wasn’t duplicated.` : "The files weren’t duplicated.", await refusal(res)));
      ({ made = [], refused = [] } = await res.json().catch(() => ({})));
    }
    const titleOf = (ref) => items.find((t) => t.ref === ref)?.title;
    for (const r of refused) {
      const title = r.title || titleOf(r.from);
      no(title, r.reason === "held" ? "A screen in it holds code." : r.reason === "view-only" ? "It’s in a folder you can only view." : r.why);
    }
    if (made.length) await deps.refresh();
    // The copies become the selection; one not listed here (Recents, a Search it doesn't match) leaves the selection as it was.
    const cardOf = (ref) => root.querySelector(`.dash-main [data-ref="${CSS.escape(ref)}"]`), shown = made.filter((m) => cardOf(m.created));
    if (shown.length) {
      picked.clear(); for (const m of shown) picked.add("file:" + m.created);
      anchor = "file:" + shown[0].created;
      markPicked();
      const first = cardOf(shown[0].created);
      cardFocus(first); // a ring only when the menu was run from the keys (F2)
      // Only if it is out of view (L5), measured where it comes to rest: its rise starts 6px low, so for the measure the rise is
      // put at its end, then back where it was, in the same task (nothing is painted between).
      const rise = first.getAnimations?.().find((a) => a.animationName === "rise"), was = rise?.currentTime;
      if (rise) { rise.pause(); rise.currentTime = rise.effect.getComputedTiming().endTime; }
      first.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
      if (rise) { rise.currentTime = was ?? 0; rise.play(); }
    }
    if (one) {
      const m = made[0], r = refused[0];
      if (m) {
        const t = items[0], place = [t.project.name, ...pathOf(t.project, t.place).map((x) => x.name)].join(" / ");
        const lead = `“${m.name}” is a copy of “${m.title || t.title}”${shown.length ? "" : `, in ${place}`}.`;
        if (!m.missingPictures?.length) return notify(lead);
        const lost = copyPicturesSaid(m.missingPictures, m.title || t.title); // the pictures it couldn't copy (ux §2)
        return notify([lead, lost.text].filter(Boolean).join(" "), null, null, lost.full !== lost.text ? [lead, lost.full].filter(Boolean).join(" ") : "");
      }
      if (r) return notify(r.reason === "held" ? `“${r.title || items[0].title}” wasn’t duplicated. ${r.why}` : withReason(`“${r.title || items[0].title}” wasn’t duplicated.`, r.why));
      if (failed.length) return notify(withReason(`“${failed[0].title}” wasn’t duplicated.`, failed[0].why));
      return;
    }
    const lead = made.length ? `${made.length} ${made.length === 1 ? "file" : "files"} duplicated.` : "No files duplicated.";
    const lost = made.some((m) => m?.missingPictures?.length) ? copiesPicturesSaid(made) : null; // the pictures the copies couldn't take (ux §2)
    const head = lost?.text ? `${lead} ${lost.text}` : lead, said = failedSentences("duplicated", failed, head);
    const full = lost?.full ? `${lead} ${lost.full}${said.full.slice(head.length)}` : said.full; // the tooltip's lead lists every picture (full starts with head)
    notify(said.text, null, null, full !== said.text ? full : "");
  }
  root.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea") || e.altKey) return;
    if ((e.metaKey || e.ctrlKey) && e.code === "KeyA" && cards().length && !view.creating) { e.preventDefault(); for (const c of cards()) { const t = itemOf(c); if (t) picked.add(keyOf(t)); } return markPicked(); }
    if (e.metaKey || e.ctrlKey) return;
    // A design system's card (S4a §2.1): Enter and Space open it (its own press), the menu key and ⇧F10 open its menu, and ⌫ or
    // Delete asks to delete it where Delete is offered.
    const sys = e.target.closest?.("button[data-system]");
    if (sys) {
      const s = systemOf(sys.dataset.system);
      if (!s) return;
      if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { e.preventDefault(); const r = viewRect(sys); return systemMenu(sys, s, r.left + 16, r.top + 16); }
      // Space, here: the canvas takes Space on the window for its pan (canvas.js) and stops a button's own Space press.
      if (e.key === " " && !e.repeat) { e.preventDefault(); return deps.openSystem(s.id); }
      // ⌫ on a card means Delete, and nothing where Delete isn't offered: never the browser's own (WebKit goes back a page on it).
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); if (canDelete(s)) removeSystem(s); }
      return;
    }
    if (e.key === "Escape" && picked.size) { e.preventDefault(); picked.clear(); return markPicked(); }
    // The Trash: ⌫ or Delete asks Delete forever for what is selected (or the row with the keyboard); the menu key and ⇧F10 open
    // the row's menu. Nothing else: a trashed item isn't renamed or opened.
    const row = e.target.closest?.("button[data-trash]"), inTrash = pickedItems().filter((t) => t.kind === "trash");
    if (row || inTrash.length) {
      const t = itemOf(row) || inTrash[0];
      if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) { if (!row || !t) return; e.preventDefault(); const r = viewRect(row); return cardMenu(row, r.left + 16, r.top + 16); }
      if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); const items = (inTrash.length ? inTrash : t ? [t] : []).map((x) => x.item); if (items.length) deleteForever(items); }
      return;
    }
    // A file's or a folder's card or row: the menu key and ⇧F10 open its menu, as the Trash's rows do (its ⋯ takes no Tab stop).
    const card = e.target.closest?.("button[data-ref], button[data-folder], button[data-sub]");
    if (card && (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey))) { e.preventDefault(); const r = viewRect(card); return cardMenu(card, r.left + 16, r.top + 16); }
    const many = pickedItems();
    if (many.length > 1) { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); trashMany(many); } return; }
    const t = many[0] || itemOf(document.activeElement);
    if (!t) return;
    // A card in a folder the person can only view: F2 and ⌫ change nothing and say why (S4a §3.4b, F6).
    if (t.project.readOnly) { if (e.key === "F2" || e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); notify("You can only view this folder."); } return; }
    if (e.key === "F2") { e.preventDefault(); rename(t); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); picked.clear(); trash(t); }
  });
  // An Esc with nothing to close on Files, any of its views, is marked handled and changes nothing: the Mac app's WebKit gives
  // an Esc no one handled back to macOS, which beeps, as the
  // canvas's Esc in Select does (app.js). It runs on the window, after every handler above and the page's own, and leaves alone
  // an Esc one of them took, an Esc in a field (the field's own, C5), and an Esc while a dialog, menu or popover is open, whose
  // own cancel a preventDefault here would stop (2026-12-21, the Share dialog on the canvas).
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || document.body.dataset.view !== "dashboard") return;
    if (e.target.closest?.("input, select, textarea, [contenteditable], dialog, .menu") || document.querySelector("dialog[open], .menu, .color-pop, .web-pop")) return;
    e.preventDefault();
  });

  /** Empty Trash: Delete forever for every item listed at that moment, the same dialog (S4a §3.1). */
  const emptyTrash = () => deleteForever(view.trashed || []);

  // ── Design systems: what Baker can design with, and adding one (Shell S4a, shell-s4a-spec.md §2) ──
  // A card says what a system is and where it is used; its menu (⋯, a right-click, the menu key) opens it, shows its Details,
  // makes an editable copy, downloads it as a zip, or deletes it. What a person may not do is left out of the menu.
  const NO_ANSWER = "Claudesign isn’t answering. Wait a moment, then try again.", ELSE = "Something went wrong. Wait a moment, then try again.";
  let systemsSig = "", waitTimer = 0;
  const isWaiting = (s) => s?.waiting === true && s.origin?.way === "artifact"; // made from a Claude artifact whose files have not arrived yet (Q1)
  /** Read the list. force: draw it whatever it holds (a page shown, a change made); otherwise only when it changed (the poll). */
  async function loadSystems(force = true) {
    const got = await deps.getJson("/api/systems").catch(() => null);
    const was = view.systemList;
    view.systemsFailed = !got;
    view.systemList = got?.systems || [];
    view.canPull = got?.canPull !== false; // not sent (an older server): the pull is the server's to refuse
    const sig = JSON.stringify(view.systemList), changed = sig !== systemsSig;
    systemsSig = sig;
    // A system that was waiting and is filled in now: the lists that offer systems (New file) are read again.
    if (was && was.some((s) => isWaiting(s) && view.systemList.some((x) => x.id === s.id && !isWaiting(x)))) await deps.systemsChanged();
    clearTimeout(waitTimer);
    if (view.systemList.some(isWaiting)) waitTimer = setTimeout(() => { if (view.systems) loadSystems(false); }, 2500); // the card fills in when its files arrive
    if (view.systems && (force || changed)) render();
    return changed;
  }
  const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
  const systemOf = (id) => (view.systemList || []).find((x) => x.id === id) || null;
  const hasFiles = (s) => s.id !== "plain" && !isWaiting(s);
  // The view's own rule (system-editor.js), from the list's own flags: a copy is offered for a read-only system the server can
  // copy (canCopy) that has its files, to an administrator.
  const canCopy = (s) => s.canCopy === true && s.editable === false && hasFiles(s) && !!deps.me().admin;
  const canDelete = (s) => !s.builtIn && !!deps.me().admin;
  // The unsaved dot beside a system's name, as on its tab, until its changes are saved or discarded (ux, canvas-chat-queue-marker-ux.md
  // §4.11, 2026-12-26). It is read after the name, so the card's name is “Kit, unsaved”.
  const unsavedDot = () => h("span", { class: "dot", title: "Unsaved" }, h("span", { class: "sr" }, ", unsaved"));
  /** Each card's dot as its system is now, put in or taken out in place: the list isn't drawn again, so nothing else moves (L1). */
  function systemsUnsaved() {
    for (const card of root.querySelectorAll("button[data-system]")) {
      const dot = card.querySelector(".name > .dot"), on = !!deps.unsavedSystem?.(card.getAttribute("data-system"));
      if (on && !dot) card.querySelector(".name").append(unsavedDot()); else if (!on) dot?.remove();
    }
  }
  function systemCard(s) {
    const tail = s.builtIn ? "Part of Claudesign" : s.lastChange?.at ? `Changed ${ago(s.lastChange.at)}` : "Added";
    const first = isWaiting(s) ? "Waiting for its Claude artifact" : [s.release && `Release ${s.release}`, tail].filter(Boolean).join(" · ");
    const used = s.usedBy === 1 ? "Used in 1 file" : s.usedBy ? `Used in ${s.usedBy} files` : "Not used in any file";
    const line = (text, cls = "sub") => h("span", { class: cls, title: text }, text); // ends in "…"; the whole line in its tooltip (V2)
    return h("button", { class: "file-card system", "data-system": s.id, onclick: () => deps.openSystem(s.id) },
      h("span", { class: "name", title: s.name }, icon("component"), h("span", {}, s.name), deps.unsavedSystem?.(s.id) && unsavedDot()),
      line(first), line(`${count(s.tokens || 0, "token")} · ${count((s.components || []).length, "component")}`), line(used),
      (s.notes || []).length > 0 && line(count(s.notes.length, "note"), "sub warn"),
      moreButton(s.name));
  }
  /** The card's menu (§2.2), the same from ⋯, a right-click and the keys (F10). Each action gives the focus back to the card first,
   *  so a dialog it opens returns there (F3). */
  function systemMenu(card, s, x, y) {
    const then = (run) => () => { card.focus({ preventScroll: true }); run(); };
    openMenu(x, y, [["Open", "", then(() => deps.openSystem(s.id))], ["Details…", "", then(() => showSystem(s))],
      ...(canCopy(s) ? [["Make an editable copy", "", then(() => makeCopy(s))]] : []),
      ...(hasFiles(s) ? [["Download as a zip", "", then(() => downloadZip(s))]] : []),
      ...(canDelete(s) ? [["Delete", "⌫", then(() => removeSystem(s)), null, true]] : [])], card);
  }
  // Busy on what has no button (a menu item, closed at once): the bar under the top bar (#busy; busy.js shows it after 180 ms,
  // for at least 300 ms). The page's own count (app.js) may hold it too: it is let go only if it was not on before.
  let barCount = 0, barHad = false;
  async function onBar(work) {
    const body = document.body;
    if (!barCount++) barHad = body.hasAttribute("data-busy");
    body.setAttribute("data-busy", "");
    try { return await work(); } finally { if (!--barCount && !barHad) body.removeAttribute("data-busy"); }
  }
  const doing = new Set(); // what is under way, by action and system: a second press while it is does nothing more (the bar shows it)
  async function busyWith(key, button, work) {
    if (doing.has(key)) return undefined;
    doing.add(key);
    try { return await (button ? whileBusy(button, work) : onBar(work)); } finally { doing.delete(key); }
  }
  /** §2.4: the copy opens in its own tab, as from the view. */
  async function makeCopy(s) {
    const r = await busyWith(`copy:${s.id}`, null, async () => {
      const out = await copySystem({ post, refusal, withReason, system: s });
      if (!out.why || out.unread) { await deps.systemsChanged(); await loadSystems(false); } // unread: the copy may have been made; drawn again only if it was
      return out;
    });
    if (!r) return;
    if (r.why) return notify(r.why);
    notify(copiedWords(r.name));
    deps.openSystem(r.created);
  }
  /** §2.5: fetched, then saved as "{name}.zip", so a refusal is said and never saved as a page (M2: nothing leaves Baker). The
   *  download is the result: no toast. button: Details' own, busy itself; from the menu, the bar. */
  const ZIP_SAID = ["It has no files to download.", "It’s too large to download as one zip."], ZIP_STATUS = { 404: ZIP_SAID[0], 413: ZIP_SAID[1] };
  async function downloadZip(s, button = null) {
    const lead = `“${s.name}” wasn’t downloaded.`;
    const got = await busyWith(`zip:${s.id}`, button, async () => {
      let res = null;
      try { res = await fetch(`/api/system/export?id=${encodeURIComponent(s.id)}`); } catch { return { why: `${lead} ${NO_ANSWER}` }; }
      if (!res.ok) { const held = res.headers.get("x-baker-reason") === "held", said = await refusal(res); return { why: `${lead} ${held || ZIP_SAID.includes(said) ? said : ZIP_STATUS[res.status] || ELSE}` }; } // held: the server's sentence names the file
      const file = await res.blob().catch(() => null);
      return file ? { file } : { why: `${lead} ${NO_ANSWER}` };
    });
    if (!got) return;
    if (got.why) return notify(got.why);
    const a = h("a", { href: URL.createObjectURL(got.file), download: `${s.name.replace(/[/\\:]/g, "").trim() || s.id}.zip` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  /** §2.6: asked in the shared dialog (delete-system.js); the toast is its one sentence. */
  async function removeSystem(s) {
    const at = (view.systemList || []).findIndex((x) => x.id === s.id);
    const done = await askDeleteSystem({ h, post: deps.post, refusal: deps.refusal, withReason, system: s, notify });
    // Closed with nothing: the list is read again, since a refused answer may still have deleted it. It is drawn again only if
    // it changed, so a card keeps the focus the dialog gave back and an open menu stays open (L1, F3).
    if (!done) { if (await loadSystems(false)) refocus(at); return; }
    deps.systemGone(s.id);
    await deps.systemsChanged(); await loadSystems(false); refocus(at);
    notify(deletedWords({ name: s.name, files: done.files }));
  }
  /** After a card is gone, the focus goes to the card now in its place (or the last), else New design system: never the page. */
  function refocus(at) {
    const a = document.activeElement;
    if (a && a !== document.body && a.isConnected) return; // still on a control that is there
    const cards = [...root.querySelectorAll("button[data-system]")];
    (cards[Math.min(Math.max(at, 0), cards.length - 1)] || root.querySelector("#add-system:not(:disabled)"))?.focus();
  }
  /** "Came from" (§2.3): the origin the server keeps, else read from what an older system has. */
  function cameFrom(s) {
    if (s.builtIn) return "Part of Claudesign";
    const o = s.origin || {}, note = s.lastChange?.note || "";
    // "files": an older system whose folder or zip was never kept (the server's word for it).
    const WAYS = { "built-in": "Part of Claudesign", scratch: "Made in Claudesign", stylesheet: "Made in Claudesign from a stylesheet", folder: "Added from a folder", zip: "Added from a zip", files: "Added from a folder or a zip", artifact: "Follows a Claude artifact" };
    if (o.way === "copy") return o.from ? `A copy of “${o.from}”` : "";
    if (WAYS[o.way]) return WAYS[o.way];
    if (s.source?.follows) return WAYS.artifact;
    const copied = note.match(/^Copied from (.+?)\.?$/);
    if (copied) return `A copy of “${copied[1]}”`;
    if (/^Started in Claudesign/.test(note)) return WAYS.scratch;
    if (/^Made in Claudesign from a stylesheet/.test(note)) return WAYS.stylesheet;
    return "Added from a folder or a zip";
  }
  /** Details (§2.3): what a system holds, where it came from, and the files that use it, each opened by a press. */
  function showSystem(s) {
    const line = (label, value) => value && h("tr", {}, h("th", {}, label), h("td", {}, value));
    // What its import left out, kept beside “Came from”: the toast's own
    // words, uncut; the cell wraps (dialog td). No record, or one that isn't plain data, is no row (W3).
    const left = leftOutOf(s.origin?.leftOut);
    const lc = s.lastChange, when = lc?.at ? new Date(lc.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";
    const last = lc && [when, lc.by, lc.via && `by ${lc.via}` !== lc.by && `via ${lc.via}`].filter(Boolean).join(" "); // by: worded by the server (“by you”, “by another account”, “by Baker”; D7)
    const used = s.usedBy || 0;
    // The files the person may open, most recently edited first (the server's order, at most 200); then those past the 200, and
    // those the person can't open (usedHidden), each on its own line.
    const files = (s.usedIn || []).filter((f) => f && typeof f === "object" && f.ref && f.title), hidden = Math.max(0, s.usedHidden || 0), more = Math.max(0, used - hidden - files.length);
    const names = (s.usedIn || []).some((f) => typeof f === "string"); // an older server's shape: names only, nothing to open, so no list
    const list = used > 0 && !names && h("div", { class: "used-in", role: "list", "aria-label": "Files that use it" },
      ...files.map((f) => h("div", { role: "listitem" }, h("button", { type: "button", class: "used-file", "data-ref": f.ref, title: [f.title, f.place].filter(Boolean).join(" · "),
        onclick: () => { dialog.close(); deps.open(f.ref); } }, icon("file"), h("span", { class: "title" }, f.title), f.place && h("span", { class: "place" }, f.place)))),
      more > 0 && h("p", { class: "more", role: "listitem" }, `and ${more} more`), hidden > 0 && h("p", { class: "more", role: "listitem" }, `and ${hidden} more you can’t open`));
    dialog.replaceChildren(h("form", { method: "dialog", class: "system-details" }, h("h2", {}, s.name),
      h("table", {}, h("tbody", {},
        line("Release", s.release), line("Came from", cameFrom(s)), line("When added", left && leftOutWords(left, false)), line("Last change", last), line("What changed", lc?.note),
        line("Themes", (s.themes || []).join(", ")), line("Screen sizes", (s.devices || []).join(", ")), line("Tokens", String(s.tokens || 0)),
        line("Components", (s.components || []).length ? `${s.components.length}: ${s.components.join(", ")}` : "None yet"),
        line("Used in", used === 1 ? "1 file" : used ? `${used} files` : "No file uses it yet."))),
      list, ...(s.notes || []).map((n) => h("p", { class: "note warn" }, n)),
      h("div", { class: "buttons" }, hasFiles(s) && h("button", { type: "button", id: "download-system", onclick: (e) => downloadZip(s, e.currentTarget) }, "Download as a zip"),
        canDelete(s) && h("button", { type: "button", id: "remove-system", onclick: () => { dialog.close(); removeSystem(s); } }, "Delete"),
        h("button", { type: "submit", class: "primary" }, "Close"))));
    dialog.showModal();
  }

  // ── Settings (Shell S3, settings.js): the files folder, the accounts, the models (step 3.2: the Models page and its model
  // dialog moved into Settings ▸ Models, settings-models.js). The Claude account and the folder, both at the sidebar's foot,
  // open it. The foot's Claude row follows the model state (model-state.js) in place, with no redraw (L1; S3-B2): it no longer
  // reads /api/claude once at load. The state is begun here, where the foot is (one's own computer);
  // start() does nothing when it has begun already.
  const loadPlace = async () => { view.place = view.place || await deps.getJson("/api/place").catch(() => null); render(); return view.place; };
  let checklist = null; // the first-run list (4b.2, checklist.js), where it was loaded
  let shapeNow = { empty: false, key: "" }; // the view as last drawn, for the checklist's form (draw)
  const settings = initSettings({ h, dialog, post, refusal, notify, getJson: deps.getJson, me: deps.me, byPointer: () => byPointer, place: () => view.place, loadPlace, modelsChanged: deps.modelsChanged,
    drafts: deps.drafts, saveFiles: deps.saveFiles, hush: deps.hush, pictures: deps.pictures, modelAt: deps.modelAt, savingChat: deps.savingChat, unsavedFiles: deps.unsavedFiles, restarted: deps.restarted, checklist: () => checklist });
  settings.onFoot((text) => { const el = root.querySelector("#claude-account span"); if (el && el.textContent !== text) el.textContent = text; });
  /** Where a model's action leads (S3 step 3.3, spec §4), read from ACTION_TARGET: Settings ▸ Accounts at the account's row, or
   *  Settings ▸ Models at the model (else the first ChatGPT-account model for sign-in-chatgpt, else the head and Add model).
   *  It lands only and never presses the target's button: Terminal or a browser opens on the designer's own press. Settings
   *  opens over whatever shows (the editor's view and selection stay, C6), or moves to the target when open; another dialog
   *  open is said in a toast (§1.2). check-again checks now and gives its promise (the caller shows its own busy); stop calls
   *  the caller's stop. none and an action not in the table lead nowhere; the second is logged. */
  function openAction(action, { model, stop } = {}) {
    const to = typeof action === "string" && Object.hasOwn(ACTION_TARGET, action) ? ACTION_TARGET[action] : undefined;
    if (to === undefined) { deps.log?.("unknown action", String(action)); return null; }
    // A check the server refused (model-state.js gives `refused`: this page's token is out of date) says why in a toast; it
    // is absent on a server or model-state.js without it (F6).
    if (to === "here") return action === "check-again" ? checkNow({ network: true }).then((s) => { if (s?.refused) notify(s.refused); return s; }) : action === "stop" && typeof stop === "function" ? stop() : null;
    if (to === "accounts:claude-code") return settings.open({ tab: "accounts", row: "claude" });
    // Without ChatGPT Sites on this server there is no ChatGPT row: Settings ▸ Models, at the model (brief §3).
    // Not known yet (no state read): Accounts, where its slot is decided on the first answer.
    if (to === "accounts:chatgpt") { const site = chatgptSite(); return site ? settings.open({ tab: "accounts", row: "chatgpt" }) : site === null ? settings.open({ tab: "accounts" }) : settings.open({ tab: "models", models: { model } }); }
    if (to === "models") return settings.open({ tab: "models", models: { model, chatgpt: action === "sign-in-chatgpt" } });
    if (to !== null) deps.log?.("action with no place", `${action}: ${to}`);
    return null;
  }
  // Claudesign's first run (first-run.js) shows only where the server says it is due (the export's BAKER_FIRST_RUN sets
  // /api/place's `firstRun`); step 3's card is Settings' own (agentRows, "Connect your AI", with one row, Claude Code).
  // The first-run checklist (4b.2; shell-first-run-spec.md §1.1, Claudesign's terms a–c): loaded by a dynamic import inside a
  // try, only where /api/place has no `firstRun` (Claudesign's export sets it and shows its own first run, and leaves the file
  // out, so the import throws there and nothing shows). On one's own computer only, as Settings is.
  if (!deps.me().signedIn) {
    startModelState();
    loadPlace().then(async (place) => {
      if (!place) return;
      if (place.firstRun != null) {
        initFirstRun({ h, place, post, refusal, notify, projects: deps.projects, systems: deps.systems, rootFolder: deps.rootFolder,
          startEmpty: deps.startEmpty, addSystem, me: deps.me, agentRows: typeof settings?.agentRows === "function" ? settings.agentRows : undefined });
        return;
      }
      try {
        checklist = (await import("./checklist.js")).initChecklist({ h, place: () => view.place, post, refusal, notify, noAnswer: NO_ANSWER,
          projects: deps.projects, systems: deps.systems, me: deps.me, model: deps.model, addSystem, newFile: () => deps.newFile(null),
          agentRows: settings.agentRows, modelsOff: () => wordsFor("models-off").line, changed: settings.checklistChanged,
          // From the editor or a design system's page the dashboard shows as the Home tab shows it: by its own press.
          home: () => document.querySelector("#tabs .tab.home > button.open")?.click(),
          shape: () => shapeNow });
      } catch {}
    });
  }

  /** A design system's summary, with Remove: asked for from its own page. */
  async function systemDetails(id) {
    if (!view.systemList) view.systemList = await deps.getJson("/api/systems").then((r) => r.systems, () => []);
    const s = view.systemList.find((x) => x.id === id);
    if (s) showSystem(s);
  }

  const TEXT_FILE = /\.(md|txt|json|css|js|html|ts|svg)$/i;
  /** What the system or a tool put in a folder, not the designer: left out without a word (shell-import-left-out-spec.md §3.4,
   *  the default until the owner rules on its Conflict 1). The page's one list; the server keeps the same for a zip. */
  const CLUTTER_DIRS = new Set(["__MACOSX", ".git", "node_modules"]), CLUTTER_NAME = /^(\.DS_Store|\._.*|Thumbs\.db)$/;
  const isClutter = (rel) => { const segs = rel.split("/"); return segs.slice(0, -1).some((x) => CLUTTER_DIRS.has(x)) || CLUTTER_NAME.test(segs.at(-1)); };
  /** The files of a chosen folder, as the server takes them: { files, left }. Clutter is left behind unsaid; a hidden file and one
   *  over 6 MB are left behind here and counted in `left` ({ count, reasons, names }, as the server's leftOut), so the toast says
   *  them (§4). Over 4,200 files or 30 MB is a refusal: it throws with `why` "count" or "size" (§7). */
  async function folderFiles(list) {
    const out = [], skipped = { hidden: [], large: [] }; let total = 0;
    for (const file of list) {
      const rel = file.webkitRelativePath || file.name;
      if (isClutter(rel)) continue;
      const why = rel.split("/").some((seg) => seg.startsWith(".")) ? "hidden" : file.size > 6 * 1024 * 1024 ? "large" : "";
      if (why) { skipped[why].push(rel.split("/").pop()); continue; }
      total += file.size;
      if (out.length >= 4200) throw Object.assign(new Error("over 4,200 files"), { why: "count" });
      if (total > 30 * 1024 * 1024) throw Object.assign(new Error("over 30 MB"), { why: "size" });
      if (TEXT_FILE.test(rel)) out.push({ path: rel, text: await file.text() });
      else { const bytes = new Uint8Array(await file.arrayBuffer()); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); out.push({ path: rel, base64: btoa(bin) }); }
    }
    const reasons = Object.fromEntries(Object.entries(skipped).filter(([, v]) => v.length).map(([k, v]) => [k, v.length]));
    return { files: out, left: { count: skipped.hidden.length + skipped.large.length, reasons, names: pickNames(skipped, 3) } };
  }
  // ── What an import left out (shell-import-left-out-spec.md §3): said in the “was added” toast, after the add, before the notes ──
  const LEFT_KEYS = ["kind", "large", "deep", "name", "outside", "hidden", "unread"]; // §3.1's order: ties in a mixed list go by it
  /** Each reason: its sentence after one file, its words before the names of several, its clause in a mixed list (§3.1). */
  const LEFT_WORDS = {
    kind: ["Claudesign doesn’t take this kind of file.", "Claudesign doesn’t take their kind:", (n) => `${n} ${n === 1 ? "is" : "are"} of a kind Claudesign doesn’t take`],
    large: ["It’s over 6 MB.", "Each is over 6 MB:", (n) => `${n} ${n === 1 ? "is" : "are"} over 6 MB`],
    deep: ["It’s in too many folders.", "They’re in too many folders:", (n) => `${n} ${n === 1 ? "is" : "are"} in too many folders`],
    name: ["Claudesign can’t use its name.", "Claudesign can’t use their names:", (n) => (n === 1 ? "1 has a name Claudesign can’t use" : `${n} have names Claudesign can’t use`)],
    outside: ["It’s outside the design system’s folder.", "They’re outside the design system’s folder:", (n) => `${n} ${n === 1 ? "is" : "are"} outside the design system’s folder`],
    hidden: ["It’s hidden.", "They’re hidden:", (n) => `${n} ${n === 1 ? "is" : "are"} hidden`],
    unread: ["Claudesign couldn’t read it.", "Claudesign couldn’t read them:", (n) => `${n} couldn’t be read`],
  };
  /** A file's name in quotes; cut (V2, §3.3): over 32 characters, its middle gives way to “…” and its last 12 stay, so it says its kind. */
  const fileName = (v, cut) => `“${cut && v.length > 32 ? `${v.slice(0, 19)}…${v.slice(-12)}` : v}”`;
  const andList = (xs) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
  /** Up to `max` names from { reason: [names] }: one per reason first, the largest reason first, then the rest in order (§3.3). */
  function pickNames(byReason, max) {
    const keys = Object.keys(byReason).filter((k) => byReason[k].length).sort((a, b) => byReason[b].length - byReason[a].length || LEFT_KEYS.indexOf(a) - LEFT_KEYS.indexOf(b));
    return [...keys.map((k) => byReason[k][0]), ...keys.flatMap((k) => byReason[k].slice(1))].slice(0, max);
  }
  /** The server's leftOut (merged with the page's own skips there since shell-followups-spec.md §3.2), or what Details keeps,
   *  as { count, reasons, names }; null when nothing was left out or what came isn't plain data (W3). Several parts: counts add;
   *  names are the first part's first, up to 3, each the file's name only (W1). */
  function leftOutOf(...parts) {
    const got = parts.filter((p) => p && typeof p === "object" && Number.isInteger(p.count) && p.count > 0);
    if (!got.length) return null;
    const reasons = {};
    for (const p of got) for (const k of LEFT_KEYS) { const n = p.reasons?.[k]; if (Number.isInteger(n) && n > 0) reasons[k] = (reasons[k] || 0) + n; }
    const names = got.flatMap((p) => (Array.isArray(p.names) ? p.names : [])).filter((x) => typeof x === "string" && x.trim()).map((x) => x.split("/").pop()).filter(Boolean).slice(0, 3);
    return { count: got.reduce((n, p) => n + p.count, 0), reasons, names };
  }
  /** What was left out, in §3.2's sentences. cut: the names as the toast shows them; uncut for its tooltip. */
  function leftOutWords(left, cut = true) {
    const keys = LEFT_KEYS.filter((k) => left.reasons[k] > 0).sort((a, b) => left.reasons[b] - left.reasons[a] || LEFT_KEYS.indexOf(a) - LEFT_KEYS.indexOf(b));
    const n = left.count, names = left.names.slice(0, 3).map((x) => fileName(x, cut)), more = n - names.length;
    const list = names.length ? andList(more > 0 ? [...names, `${more} more`] : names) : "";
    if (n === 1) return `${names[0] || "1 file"} was left out.${keys.length === 1 ? ` ${LEFT_WORDS[keys[0]][0]}` : ""}`;
    const head = `${n} files were left out.`;
    if (keys.length === 1) return `${head} ${list ? `${LEFT_WORDS[keys[0]][1]} ${list}.` : LEFT_WORDS[keys[0]][1].replace(/:$/, ".")}`;
    if (keys.length > 1) return `${head} ${andList(keys.map((k) => LEFT_WORDS[k][2](left.reasons[k])))}${list ? `: ${list}` : ""}.`;
    return head;
  }
  /** New design system (S4a §2.7: B1, B2, W5, P5). One dialog, anchored at its top so the fold grows it downwards only (L1); two
   *  ways as Baker's own radio cards, the other ways behind Baker's own disclosure; one status slot in the foot, so a refusal or
   *  the wait never moves Cancel or Create (L1). Everything but the artifact way works offline (M2). */
  const ADD_SAID = ["Claudesign already has a design system with this name.", "Its name needs a letter from A to Z or a number.", "No design system was found in it.", "Its design system has no name.",
    "Claudesign can’t read it as a design system.", "The zip can’t be opened.", "It has over 4,200 files, more than a design system can hold.", "Its files come to over 60 MB, more than a design system can hold.",
    "Claudesign can’t change files there. Allow it in Get Info.", "Only on the computer Claudesign runs on.", "Only on a Mac."]; // the last two: the pull's (slice(-2) below)
  /** The pull's own refusals (pullSystem, Model's code), read into the dialog's words. Nothing else it refuses is a name clash. */
  const PULL_SAID = [[/^A shared Claudesign cannot fetch/, "Only on the computer Claudesign runs on."], [/only on a Mac/i, "Only on a Mac."]];
  /** Only these read a 409 as a taken name (B3); the pull's 409s are its own refusals. */
  const NAMED = new Set(["/api/system/create", "/api/system/import", "/api/system/import-zip"]);
  /** A request of the dialog: { data }, or { why }: the reason as it is shown after the lead (§7), a model's refusal in Model's
   *  words (x-baker-reason), or the shared sentences. */
  async function addRequest(url, body) {
    let res;
    try { res = await post(url, body); } catch { return { why: NO_ANSWER }; }
    if (res.ok) {
      // A 200 whose body can't be read, or a made system without its id and name, is no success to name: it is said as the shared
      // sentence, and the list is read again, since the server may have made it (F6, W3).
      const data = await res.json().catch(() => null);
      if (NAMED.has(url) && !(typeof data?.created === "string" && data.created && typeof data.name === "string" && data.name)) {
        await deps.systemsChanged(); await loadSystems(false); // drawn again only if it changed
        return { why: ELSE };
      }
      return { data: data || {} };
    }
    const reason = res.headers.get("x-baker-reason"), said = await refusal(res);
    // A model's refusal (the artifact way's gate): Model's line for its key, read from Model's table. The todo and its action
    // are the off state's, in the Link row, once the state is read again (ux, 2026-12-13).
    if (reason === "held" || reason === "marked") return { why: said, reason }; // a component that holds code, or Baker’s own marks: the server names it (D11, F6)
    if (reason) { const w = wordsFor(reason, { name: "Claude Code" }); return { why: w.line || said, reason }; }
    if (!NAMED.has(url)) { const known = ADD_SAID.slice(-2).find((x) => x === said) || PULL_SAID.find(([re]) => re.test(said))?.[1]; return { why: known || ELSE }; }
    return { why: ADD_SAID.includes(said) ? said : res.status === 409 ? ADD_SAID[0] : ELSE, taken: res.status === 409 && (said === ADD_SAID[0] || !ADD_SAID.includes(said)) };
  }
  /** A name taken (B3's 409) by a card in the list still waiting for its artifact (a wait that timed out, or was closed): the way
   *  out is said. The ux-designer's words (2026-12-13, shortened in the review to fit two lines); every other 409 keeps B3's
   *  sentence. A long name pushes its end into "…", and the whole is in the slot's tooltip. */
  const STILL_WAITING = "A card with this name is waiting for its artifact. Delete or update that card.";
  /** A refusal's lead inside the dialog: the Name field already shows the name (ux, 2026-12-13), so a long one never pushes the
   *  reason into "…". Toasts keep the name. */
  const ADD_LEAD = "It wasn’t added.";
  const sameName = (a) => String(a || "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  const waitingNamed = (nm) => (view.systemList || []).some((s) => isWaiting(s) && sameName(s.name) === sameName(nm));
  const MB = 1024 * 1024, sizeOf = (n) => (n < MB ? `${Math.max(1, Math.round(n / 1024))} KB` : `${Math.round((n / MB) * 10) / 10} MB`);
  /** then: called with the added system's data once it is added (Claudesign's first run); a press passes its event, which is ignored. */
  function addSystem(then) {
    let way = "scratch", closed = false, waiting = null, sheetFiles = [], rowKey = "";
    const status = h("p", { class: "status", id: "system-status" });
    /** The one slot: an error (the default), or the wait, in text-2 and not as an error (B2). An error names the control it
     *  answers (by): that control gets the focus, set here since WebKit on a Mac gives a pressed button none, and reads the
     *  sentence again through aria-describedby; the reference goes when the slot is cleared or says something else. */
    const say = (text, kind = "error", by = null) => {
      status.setAttribute("role", kind === "wait" ? "status" : "alert");
      status.className = `status ${kind === "wait" ? "wait" : "error"}`;
      status.textContent = text || ""; status.title = text || "";
      for (const el of dialog.querySelectorAll('[aria-describedby="system-status"]')) el.removeAttribute("aria-describedby");
      if (text && kind !== "wait" && by) { by.setAttribute("aria-describedby", "system-status"); by.focus(); }
    };
    /** data.leftOut: what was left out, the page's own folder skips merged in by the server (shell-followups-spec.md §3.2). */
    const added = async (data) => {
      dialog.close();
      await deps.systemsChanged(); await loadSystems();
      // The toast names one note: the server's sentence for the components it didn't read when there is one (F6), so other notes
      // never hide it; else the first, as before. It is among the notes already, so it isn't counted twice.
      const lo = typeof data.componentsLeftOutSaid === "string" ? data.componentsLeftOutSaid.trim() : "", list = Array.isArray(data.notes) ? data.notes : [];
      const all = lo && !list.includes(lo) ? [lo, ...list] : list, left = leftOutOf(data.leftOut), notes = all.length ? count(all.length, "note") + ": " + (lo || all[0]) : "";
      const held = typeof data.held?.said === "string" ? data.held.said.trim() : ""; // other HTML that holds code: kept, not shown, said once here
      if (!left && !held) notify(`“${data.name}” was added. ${notes || "New files can use it now."}`); // nothing left out: as before (W3)
      else {
        // The add, what was kept held, what was left out, then the notes (§2); the message's tooltip is the whole of it with every name uncut (V2).
        const said = (cut) => [`“${data.name}” was added.`, held, left && leftOutWords(left, cut), notes].filter(Boolean).join(" ");
        notify(said(true), null, null, said(false));
      }
      if (typeof then === "function") then(data);
    };
    const name = h("input", { type: "text", id: "system-name", maxlength: "80", autocomplete: "off", spellcheck: "false" });
    const link = h("input", { type: "text", inputmode: "url", id: "system-artifact", autocomplete: "off", spellcheck: "false", maxlength: "400", placeholder: "claude.ai/artifact/…" });
    const linkField = h("label", { class: "field" }, h("span", {}, "Link"), link);
    const linkRow = h("div", { class: "link-row", id: "system-link-row" });
    const createButton = h("button", { type: "submit", class: "primary", id: "system-create" }, "Create");

    // How to start: Baker's radio cards (F4), one Tab stop, the arrow keys move and choose.
    const WAYS = [["scratch", "Start from scratch", "A small set of tokens to replace, then your own components."], ["artifact", "From a Claude artifact", "It follows the artifact. Make a copy to change it in Claudesign."]];
    const wayButtons = WAYS.map(([id, title, text]) => h("button", { type: "button", class: "way", role: "radio", id: `system-way-${id}`, "data-way": id, onclick: (e) => choose(id, e.detail > 0) },
      h("strong", {}, title), h("span", {}, text)));
    const wayKeys = (e) => {
      const order = WAYS.map(([id]) => id), at = order.indexOf(way);
      const to = ["ArrowDown", "ArrowRight"].includes(e.key) ? order[(at + 1) % order.length] : ["ArrowUp", "ArrowLeft"].includes(e.key) ? order[(at + order.length - 1) % order.length] : null;
      if (!to) return;
      e.preventDefault(); choose(to, false);
      wayButtons[order.indexOf(to)].focus();
    };
    /** Why the artifact way can't be used now (B2), or null: on a shared Baker the pull can't run; otherwise Model's state, live.
     *  Before the state's first answer it is on, and Create's gate on the server decides. */
    const off = () => {
      if (view.canPull === false) return { line: "Only on the computer Claudesign runs on.", todo: null, action: "none", label: null };
      const st = modelState(), e = st?.programs?.["claude-code"]?.artifacts;
      if (!e) return null;
      const reason = st.network?.status === "offline" ? "offline" : OFF.includes(e.status) ? e.reason : null;
      return reason ? wordsFor(reason, { name: "Claude Code" }) : null;
    };
    /** The card, the link row and Create, as the way and the state are now. The row keeps a text field's height whatever it holds
     *  (L1): the Link field under the artifact way, the hint under Start from scratch. It is built again only when what it
     *  holds changes, so a field being typed in keeps the keyboard. */
    const paint = () => {
      const o = off();
      for (const b of wayButtons) { const on = b.dataset.way === way; b.setAttribute("aria-checked", String(on)); b.tabIndex = on ? 0 : -1; }
      wayButtons[1].querySelector("span").textContent = o?.line || WAYS[1][2];
      const key = way === "scratch" ? "scratch" : o ? `off:${o.line}|${o.todo}|${o.label}` : "link";
      if (key !== rowKey) {
        rowKey = key;
        linkRow.replaceChildren(...(way === "scratch" ? [h("p", { class: "hint" }, "Starts with 8 colours, 3 text styles, 4 spaces and 3 radii.")]
          : !o ? [linkField]
          : [o.todo && h("span", { class: "todo", title: o.todo }, o.todo), o.label && h("button", { type: "button", id: "system-action", onclick: (e) => act(o.action, e.currentTarget) }, o.label)].filter(Boolean)));
      }
      if (createButton.getAttribute("aria-busy") !== "true") createButton.disabled = way === "artifact" && !!o;
      if (way === "artifact" && o) createButton.title = o.line; else createButton.removeAttribute("title"); // F7
    };
    const choose = (id, pressed) => { way = id; say(""); paint(); if (pressed && id === "artifact" && !off()) link.focus(); };
    // A changed name or link clears a refusal (not the wait's sentence), as a change of way does.
    for (const field of [name, link]) field.addEventListener("input", () => { if (status.classList.contains("error") && status.textContent) say(""); });
    /** Model's action (S3's openAction): Check again works here, busy on its button; one that opens Settings closes this first,
     *  with nothing made, as Share's Connect Claude does. */
    const act = (action, button) => {
      if (ACTION_TARGET[action] === "here") return whileBusy(button, () => checkNow({ network: true })).then((s) => { if (s?.refused) say(s.refused, "error", button); }); // a refused check: why, in the dialog's line (F6)
      dialog.close(); openAction(action);
    };

    // Other ways to start, behind Baker's own disclosure (W5).
    const folder = h("input", { type: "file", id: "system-folder", webkitdirectory: true, multiple: true, hidden: true, "aria-label": "A design system’s folder" });
    const zipFile = h("input", { type: "file", id: "system-zip", accept: ".zip,application/zip", hidden: true, "aria-label": "A design system’s zip file" });
    const sheets = h("input", { type: "file", id: "system-css", accept: ".css,text/css", multiple: true, hidden: true, "aria-label": "Stylesheets" });
    const chooseFolder = h("button", { type: "button", id: "choose-folder", onclick: () => folder.click() }, icon("folder"), "Choose folder…");
    const chooseZip = h("button", { type: "button", id: "choose-zip", onclick: () => zipFile.click() }, icon("file"), "Choose zip…");
    const chooseCss = h("button", { type: "button", id: "choose-css", onclick: () => sheets.click() }, icon("attach"), "Choose stylesheets…");
    const picked = h("span", { class: "picked", id: "system-css-picked", hidden: true });
    const clear = h("button", { type: "button", class: "clear", id: "system-css-clear", hidden: true, title: "Clear the stylesheets", "aria-label": "Clear the stylesheets",
      onclick: () => { sheetFiles = []; paintSheets(); chooseCss.focus(); } }, icon("close", { size: 12 }));
    const paintSheets = () => {
      const n = sheetFiles.length;
      picked.textContent = n === 1 ? sheetFiles[0].name : n ? `${n} stylesheets · ${sizeOf(sheetFiles.reduce((t, f) => t + f.size, 0))}` : "";
      picked.title = sheetFiles.map((f) => f.name).join("\n");
      picked.hidden = clear.hidden = !n;
    };
    sheets.addEventListener("change", () => { sheetFiles = [...sheets.files]; sheets.value = ""; paintSheets(); });
    const moreBox = h("div", { id: "system-more", hidden: true },
      h("p", { class: "hint" }, "From its files, laid out as Claude’s Design System artifact lays them out: the folder that holds “project”, or a zip of it. Its name comes from its files."),
      h("div", { class: "from-files" }, chooseFolder, chooseZip, folder, zipFile),
      h("div", { class: "field sheets" }, h("span", {}, "From a stylesheet"), chooseCss, picked, clear, sheets),
      h("p", { class: "hint" }, "With a stylesheet and Start from scratch, the colours and lengths it declares become the tokens."));
    const disclose = h("button", { type: "button", class: "disclose", id: "system-disclose", "aria-expanded": "false", "aria-controls": "system-more",
      onclick: () => { const open = moreBox.hidden; moreBox.hidden = !open; disclose.setAttribute("aria-expanded", String(open)); } }, icon("chevron-right", { size: 12 }), "Other ways to start");

    // A folder or a zip starts adding as soon as it is chosen, busy on its button; its name comes from its files. What it came to
    // is said once the spinner stops (F5).
    // A throw inside ends as the shared sentence after the lead (F6), never as silence; whileBusy gives the button back either way.
    const fromFiles = async (button, work) => { say(""); const why = await whileBusy(button, work).catch(() => `${ADD_LEAD} ${ELSE}`); if (why) say(why, "error", button); };
    const lead = ADD_LEAD;
    folder.addEventListener("change", () => fromFiles(chooseFolder, async () => {
      let files;
      // Too many files, or too large together: a refusal, nothing added (§7); anything else thrown is the shared sentence.
      try { files = await folderFiles(folder.files); } catch (e) { return withReason(lead, e?.why === "count" ? "It has over 4,200 files, more than a design system can hold." : e?.why === "size" ? "Its files come to over 30 MB, more than a design system can hold." : ELSE); } finally { folder.value = ""; }
      if (!files.files.length) return "The folder has no files Claudesign can read.";
      // What the page left behind goes with the files, so the server keeps the whole record (§3.2); none, and the body is as before.
      const r = await addRequest("/api/system/import", files.left.count ? { files: files.files, left: files.left } : { files: files.files });
      if (r.why) return `${lead} ${r.why}`;
      await added(r.data);
    }));
    zipFile.addEventListener("change", () => {
      const file = zipFile.files[0];
      zipFile.value = "";
      if (!file) return;
      fromFiles(chooseZip, async () => {
        if (file.size > 30 * MB) return withReason(lead, "The zip is over 30 MB.");
        const bytes = new Uint8Array(await file.arrayBuffer());
        let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const r = await addRequest("/api/system/import-zip", { zip: btoa(bin) });
        if (r.why) return `${lead} ${r.why}`;
        await added(r.data);
      });
    });

    /** From a Claude artifact: made, then fetched by Claude Code in Terminal while Create stays busy and the slot says so. The page
     *  asks every 2.5 s; after 12.5 minutes with nothing, it says so (F6). Closing the dialog meanwhile keeps the system (Q1).
     *  The server says when the fetch ended without its files (S4-B2, 2026-12-15): its window closed or what came could not be
     *  taken in, or its name is another system's (B3). The wait stops at that answer, not at the 12.5 minutes. */
    async function fromArtifact(nm) {
      let url = link.value.trim();
      if (url && !/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) url = `https://${url}`; // the placeholder's form, without its scheme
      try { const u = new URL(url); url = u.origin + u.pathname; } catch {} // the key and the part after # are never kept
      if (!/^https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]{6,80}$/.test(url)) return { why: "That isn’t a Claude artifact’s link. Copy it from the artifact’s page.", focus: link };
      const lead = ADD_LEAD;
      const made = await addRequest("/api/system/create", { name: nm, kind: "artifact", css: "", url });
      if (made.why) return { why: `${lead} ${made.taken && waitingNamed(nm) ? STILL_WAITING : made.why}`, reason: made.reason };
      const id = made.data.created;
      const pull = await addRequest("/api/system/pull", { id });
      if (pull.why) { // refused just after a create that passed: what was made goes (B2), and the list is read again
        await post("/api/system/remove", { id }).catch(() => null);
        await deps.systemsChanged(); await loadSystems(false);
        return { why: `${lead} ${pull.why}`, reason: pull.reason };
      }
      waiting = { id, name: made.data.name || nm };
      say("Claude Code is fetching its files in Terminal. Approve saving them when it asks.", "wait");
      let ended = null; // how the server says the fetch ended: pull { state: "ended", why: "closed"|"failed"|"taken"|"held", said? }
      for (let i = 0; i < 300 && !closed; i++) {
        await new Promise((done) => setTimeout(done, 2500));
        if (closed) return {};
        const now = await deps.getJson(`/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
        if (!now?.source?.pulledAt && now?.pull?.state === "ended") { ended = now.pull; break; }
        if (!now?.source?.pulledAt) continue;
        waiting = null; dialog.close();
        await deps.systemsChanged(); await loadSystems();
        // Pages kept that hold code (Model's source.keptHeld) stop a copy, so the way out is the artifact (ux, 2026-12-21; F6, F7).
        const keptHeld = typeof now.source?.keptHeld === "string" ? now.source.keptHeld.trim() : "";
        notify(keptHeld ? `“${now.name || nm}” was added from its Claude artifact. ${keptHeld} It follows the artifact: take the code out there, then update.`
          : `“${now.name || nm}” was added from its Claude artifact. It follows the artifact: make a copy to change it in Claudesign.`);
        if (typeof then === "function") then({ created: id, name: now.name || nm }); // the first run goes on with it, and stays in front
        else deps.openSystem(id);
        return {};
      }
      if (closed) return {};
      waiting = null;
      return { why: `${lead} ${pullEndedWords(ended, ADD_SAID[0])}` }; // what the server recorded, never more (F6): held names the component
    }
    async function createNow() {
      const nm = name.value.trim();
      if (!nm) return { why: "Give it a name.", focus: name };
      if (way === "artifact") return fromArtifact(nm);
      if (sheetFiles.reduce((t, f) => t + f.size, 0) > 2 * MB) return { why: "The stylesheets are over 2 MB together." };
      const css = (await Promise.all(sheetFiles.map((f) => f.text()))).join("\n");
      const r = await addRequest("/api/system/create", { name: nm, kind: css.trim() ? "css" : "empty", css });
      if (r.why) return { why: `${ADD_LEAD} ${r.taken && waitingNamed(nm) ? STILL_WAITING : r.why}` };
      await added(r.data);
      return {};
    }
    const create = async (e) => {
      e.preventDefault();
      if (createButton.disabled) return;
      say("");
      const r = await whileBusy(createButton, createNow).catch(() => ({ why: `${ADD_LEAD} ${ELSE}` })); // a throw inside: said, not silent (F6)
      if (!r || closed) return;
      if (r.why && r.reason) return gateRefused(r.why);
      if (r.why) say(r.why, "error", r.focus || createButton); // a field to fix (a name, a link), else Create, pressed
      else r.focus?.focus();
    };
    /** The gate refused (ux, 2026-12-13): the slot keeps "It wasn’t added. {line}"; the state is read again, once (a read, never a
     *  model call), so the dialog falls into B2's off state in place. The focus goes to the row's action, else the artifact way
     *  (an action of none), never to a disabled Create; and if the state still reads ready, to Create, which can be pressed again. */
    async function gateRefused(text) {
      say(text);
      await readNow().catch(() => null);
      if (closed) return;
      paint();
      const o = way === "artifact" ? off() : null;
      say(text, "error", !o ? createButton : linkRow.querySelector("#system-action") || wayButtons[1]);
    }

    dialog.setAttribute("aria-labelledby", "system-new-title"); // the dialog's name; the system's own is in the Name field
    dialog.replaceChildren(h("form", { method: "dialog", class: "system-new", onsubmit: create }, h("h2", { id: "system-new-title" }, "New design system"),
      h("label", { class: "field" }, h("span", {}, "Name"), name),
      h("div", { class: "ways", role: "radiogroup", "aria-label": "How to start", onkeydown: wayKeys }, ...wayButtons),
      linkRow, disclose, moreBox,
      h("div", { class: "foot" }, status, h("div", { class: "buttons" }, h("button", { type: "button", id: "system-cancel", onclick: () => dialog.close() }, "Cancel"), createButton))));
    paint();
    const stopState = onModelState(paint); // ready while the dialog is open: the card, the row and Create change in place
    // The focus ring only after a key (F2): a dialog opened by a press shows none until a key is pressed.
    dialog.dataset.ring = byPointer ? "off" : "key";
    const keyed = () => { dialog.dataset.ring = "key"; }, pressed = () => { dialog.dataset.ring = "off"; };
    dialog.addEventListener("keydown", keyed); dialog.addEventListener("pointerdown", pressed);
    ownClose(dialog, (gone) => {
      closed = true; stopState();
      dialog.removeEventListener("keydown", keyed); dialog.removeEventListener("pointerdown", pressed);
      if (gone) return;
      delete dialog.dataset.ring;
      dialog.removeAttribute("aria-labelledby");
      if (!waiting) return;
      notify(`“${waiting.name}” is added when Claude Code finishes in Terminal.`); // Q1: it stays, as a card that fills in
      loadSystems();
    });
    dialog.showModal();
    name.focus();
  }

  // ── Importing a file's zip (Shell S1, ux spec shell-s1-spec.md) ──
  // One .zip at a time, by Import… or by dropping it on the files. It lands where New file would put a file (a dropped one: on
  // the subfolder or breadcrumb step under the pointer), comes in whole, and opens. Nothing here calls a model or leaves Baker (M2).
  const ZIP_MAX = 37747968; // the import's bound: a 48 MB request holds a zip of this size in base64 (server contract)
  const zipPicker = h("input", { type: "file", id: "import-zip", accept: ".zip,application/zip", hidden: true, "aria-label": "A Claudesign file's zip" });
  zipPicker.addEventListener("change", () => { const file = zipPicker.files[0]; zipPicker.value = ""; const at = importHere(); if (file && at && !at.readOnly) takeZip(file, at); });
  document.body.append(zipPicker);

  /** Where an import from here lands: { project (null: Files' top, made when first needed), sub }, { readOnly }, or null where none is taken. */
  function importHere() {
    const q = view.query.trim();
    if (view.creating || (view.systems && !q)) return null;
    if (!q && !view.recents && !view.trash && shownFolder) return shownFolder.readOnly ? { readOnly: true } : { project: shownFolder, sub: view.sub };
    return { project: deps.projects().find((p) => p.root && !p.readOnly) || null, sub: null };
  }
  /** A place as the breadcrumb names it, its last two steps at most: "Files", "Files / Drafts", "Drafts / Old". */
  const placeName = (p, sub) => ["Files", ...(p && !p.root ? [p.name] : []), ...(p ? pathOf(p, sub).map((x) => x.name) : [])].slice(-2).join(" / ");
  const quoted = (s) => `“${s}”`;
  const sentence = (s) => { const t = String(s || "").trim(); return t ? t[0].toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : ".") : ""; };

  /** The zip's bytes as base64, for the request (as Add design system sends its zip). */
  const base64 = (file) => new Promise((done, fail) => { const r = new FileReader(); r.onload = () => done(String(r.result).slice(String(r.result).indexOf(",") + 1)); r.onerror = () => fail(r.error); r.readAsDataURL(file); });

  /** Import…'s busy state, held by the button shown now: the dashboard can be drawn again while a file comes in (the first
   *  file kept in Files makes Files' top, and the list is read again), and the button drawn then is born busy, with the
   *  spinner when it was showing, so a second press stays blocked and the width is held (F5, F11). As Share's entries do. */
  let importHeld = null;
  function importBusy() {
    let el = null, t = null, shown = false;
    const take = () => {
      const now = root.querySelector("#import-file");
      if (!now || now === el) return false;
      el = now; t = together([now], "Importing…"); t.start();
      if (shown) t.show();
      return true;
    };
    importHeld = { take };
    return { busy: () => false /* importing says it: takeZip is not entered twice */, start: take, show: () => { shown = true; if (!take()) t?.show(); },
      end: () => { importHeld = null; t?.end(); t = el = null; }, gone: () => !root.querySelector("#import-file") };
  }
  /** Import one chosen or dropped file into a place: refused with its reason, or brought in and opened. */
  async function takeZip(file, at) {
    if (importing) return notify(`Wait for ${quoted(importing.name)} to finish importing.`);
    if (!/\.zip$/i.test(file.name)) return notify(`${quoted(file.name)} is not a .zip. Import takes a Claudesign file's .zip.`);
    if (file.size > ZIP_MAX) return notify(`${quoted(file.name)} was not imported. It is larger than 36 MB.`);
    importing = { name: file.name };
    let made = null;
    try {
      // What it came to is said once the spinner stops (whileBusy resolves after its hold): a refusal is returned, not said here.
      made = await whileBusy(importBusy(), async () => {
        const project = at.project?.id || (await deps.rootFolder()); // Files' top is made the first time a file is kept there (and says so if it cannot be)
        if (!project) return null;
        const zip = await base64(file).catch(() => null);
        if (zip == null) return { why: `${quoted(file.name)} was not imported. It could not be read.` };
        let res;
        try { res = await post("/api/flow/import", { project, ...(at.sub ? { folder: at.sub } : {}), zip }); }
        catch { return { why: "Claudesign did not answer. Check that it is still running." }; }
        if (res.ok) return res.json();
        return { why: `${quoted(file.name)} was not imported. ${res.status === 413 ? "It is larger than 36 MB." : sentence(await refusal(res))}` };
      }, "Importing…");
    } finally { importing = null; }
    if (made?.why) return notify(made.why);
    if (!made?.created) return;
    await deps.refresh();
    const sys = made.system || {}, needs = sys.needs || {};
    // Its system can't be told while one of this Baker's can't be read: the server's sentences, and no “does not have” or choice of
    // another system, which would say what isn't known (F6).
    const unread = sys.state === "missing" ? unreadSaid(sys.unread) : [];
    if (unread.length) return opened(made, unread);
    const n2 = `${quoted(made.name)} uses ${[needs.name, needs.release].filter(Boolean).join(" ")}, which this Claudesign does not have. Add it from Design systems, and the file shows with it.`;
    if (sys.state === "missing" && needs.name) {
      // This Baker's systems, as the new-file page lists them; "no design system" is left out ("Leave it for now" stands for it).
      const order = deps.systems().map((p) => p.id), rank = (id) => (order.includes(id) ? order.indexOf(id) : order.length);
      const choices = (sys.choices || []).filter((c) => c?.id && c.id !== "plain").sort((a, b) => rank(a.id) - rank(b.id));
      if (choices.length) return chooseSystem(made, needs, choices, n2);
      return opened(made, [n2]);
    }
    const r = sys.state === "matched" && sys.release?.file && sys.release?.here ? sys.release : null; // said only when the release differs
    return opened(made, r ? [`${quoted(made.name)} was last saved with ${sys.name} ${r.file}. This Claudesign has ${r.here}, so it shows with ${r.here}.`] : []);
  }
  /** What was left out of the zip, in the designer's words (N3, N4): which screens and why, then which pictures (zip v2, ux §1),
   *  then how many other items. cut false: the pictures named whole and every one listed, for the toast's tooltip (V2). */
  function leftOutSaid(left = {}, cut = true) {
    const said = [], screens = Array.isArray(left.screens) ? left.screens : [];
    const why = { code: ["it could run code", "they could run code"], size: ["it is larger than 2 MB", "they are larger than 2 MB"], page: ["it is on none of the file’s pages", "they are on none of the file’s pages"], unread: ["Claudesign could not read it", "Claudesign could not read them"] };
    for (const reason of ["code", "size", "page", "unread", "name"]) {
      const these = screens.filter((s) => s?.reason === reason), n = these.length;
      if (!n) continue;
      const head = `${n} ${n === 1 ? "screen was" : "screens were"} left out because`;
      if (reason === "name") { said.push(`${head} Claudesign could not read ${n === 1 ? "its name" : "their names"}.`); continue; } // no name: it would be a path (W1)
      const names = these.map((s) => s.name).filter(Boolean), shown = names.slice(0, 3), more = n - shown.length;
      said.push(`${head} ${why[reason][n === 1 ? 0 : 1]}${shown.length ? `: ${shown.join(", ")}${more ? ` and ${more} more` : ""}` : ""}.`);
    }
    said.push(...picturesLeftSaid(left.pictures, cut));
    // Other items count the pictures no screen uses too, so they are what the file doesn't use, not what isn't part of a Baker file.
    const other = Number(left.other) || 0;
    if (other) said.push(other === 1 ? "1 other item in the zip isn’t used by the file and was left out." : `${other} other items in the zip aren’t used by the file and were left out.`);
    return said;
  }
  /** The file is in the list: open it in a tab, then say what there is to say (nothing, when it all came in as it was). */
  async function opened(made, before = []) {
    await deps.open(made.created);
    const text = [...before, ...leftOutSaid(made.leftOut)].join(" "), full = [...before, ...leftOutSaid(made.leftOut, false)].join(" ");
    if (text) notify(text, null, null, full !== text ? full : "");
  }
  /** No design system of this Baker matches the file's: leave it for now (checked: Baker never guesses), or use one of this
   *  Baker's. The file is already in its place, so the one button is Open; Esc or the backdrop leave it in the list, unopened. */
  function chooseSystem(made, needs, choices, n2) {
    const error = h("p", { class: "error", hidden: true }), open = h("button", { type: "submit", class: "primary", id: "import-open" }, "Open");
    let n = 0, done = false;
    const way = (value, title, text, checked) => {
      const id = `import-way-${n++}`;
      return h("label", { class: "way" }, h("input", { type: "radio", name: "import-system", value, checked, "aria-labelledby": `${id}-name`, "aria-describedby": text ? `${id}-text` : null }),
        h("span", {}, h("strong", { id: `${id}-name` }, title), text ? h("small", { id: `${id}-text` }, text) : null));
    };
    const submit = (e) => {
      e.preventDefault();
      const profile = dialog.querySelector('input[name="import-system"]:checked')?.value || "";
      if (!profile) { done = true; dialog.close(); return opened(made, []); } // left for now: nothing to keep
      return whileBusy(open, () => { error.hidden = true; return call("/api/flow/import/system", { flow: made.created, profile }); }, "Opening…").then(async (r) => {
        if (!r) return; // pressed while busy
        if (r.why) { error.textContent = sentence(r.why); error.hidden = false; return; } // said as the spinner stops
        done = true; dialog.close();
        await deps.refresh();
        await opened(made, []);
      });
    };
    dialog.replaceChildren(h("form", { method: "dialog", onsubmit: submit }, h("h2", { id: "import-title" }, `${quoted(made.name)} needs a design system`),
      h("p", { class: "hint" }, `It was made with ${[needs.name, needs.release].filter(Boolean).join(" ")}, which this Claudesign does not have.`),
      h("div", { class: "ways", role: "radiogroup", "aria-labelledby": "import-title" },
        way("", "Leave it for now", `It keeps ${needs.name}. Until you add it from Design systems, its screens show without its styles.`, true),
        h("h3", {}, "Or use one of this Claudesign's design systems"),
        ...choices.map((c) => way(c.id, c.name, c.release ? `Release ${c.release}` : "", false))),
      error, h("div", { class: "buttons" }, open)));
    dialog.setAttribute("aria-labelledby", "import-title");
    // The checked radio has the focus at once, so ↑↓ and Enter work; after a pointer action its ring waits for the first key.
    // The dialog says which it is itself: WebKit does not count a radio reached by ↑↓ as keyboard focus (:focus-visible).
    dialog.dataset.ring = byPointer ? "off" : "key";
    const keyed = () => { dialog.dataset.ring = "key"; }, pressed = () => { dialog.dataset.ring = "off"; };
    dialog.addEventListener("keydown", keyed); dialog.addEventListener("pointerdown", pressed);
    const cancel = (e) => { if (open.getAttribute("aria-busy") === "true") e.preventDefault(); }; // not while the choice is being kept
    dialog.addEventListener("cancel", cancel);
    ownClose(dialog, (gone) => {
      dialog.removeEventListener("cancel", cancel); dialog.removeEventListener("keydown", keyed); dialog.removeEventListener("pointerdown", pressed);
      if (gone) return;
      dialog.removeAttribute("aria-labelledby"); delete dialog.dataset.ring;
      if (done) return;
      const text = [n2, ...leftOutSaid(made.leftOut)].join(" "), full = [n2, ...leftOutSaid(made.leftOut, false)].join(" ");
      notify(text, null, null, full !== text ? full : ""); // left for now, in the list and not opened
      root.querySelector("#import-file")?.focus();
    });
    dialog.showModal();
    dialog.querySelector('input[name="import-system"]:checked')?.focus();
  }

  // The drop. Only a drag from outside the page (Files); a card's own drag is the pointer's, not HTML drag-and-drop. The ring
  // and the pill are one fixed layer over the main column: they take no room, and nothing under them moves (L1). Anywhere a
  // zip is not taken (the editor included), the pointer says so and the drop is held, so the window never opens what was dropped.
  // Over the editor's own places (its bar and tabs, the Layers panel, the property panel, the tools, the view box, the zoom) the
  // same layer, with no ring, is centred on the place and says where pictures go (canvas-image-drop-ux.md §0, §1.3, §3.2; owner,
  // 2026-12-21). The canvas and the editor's chat are Canvas's, and the prompts take their own drop: whoever takes a drop calls
  // preventDefault first, and this listener, in the bubble phase only, steps aside when it finds it done.
  const ring = h("span", { class: "ring" }), pill = h("span", { class: "pill" });
  const dropLayer = h("div", { class: "import-drop", "aria-hidden": "true" }, ring, pill);
  let dropDepth = 0, dropMark = null, dropBox = null; // dropBox: the editor's place the layer is over, or null for the Files column
  /** Over Baker's own places beside the canvas: { refuse, region } (the pill's words, and the place it is centred on), or null
   *  where Canvas or a prompt answers (the canvas, the editor's chat, a system's page, a prompt) or nothing is Shell's. */
  function placeAt(target, view) {
    const body = document.body.dataset;
    if (view === "system") {
      // A design system's tab. Its prompt takes files while the system can be changed (a running request included) and then
      // takes the drag itself; a system that can only be viewed takes none (system-editor.js), and that reason comes first
      // everywhere on the tab. Its chat says where files go; its bars say where its pictures come from; its page is Canvas's.
      const side = document.getElementById("sys-side"), field = side?.querySelector("#sys-prompt");
      const viewOnly = !!field && field.disabled && !side.querySelector("#sys-send.stop");
      const region = target.closest("#sys-side, #toolbar, #zoom, #view-box");
      if (!region) return null;
      if (viewOnly) return { refuse: "You can only view this design system, so nothing can be added.", region };
      if (region !== side) return { refuse: "A design system’s pictures come from its own files.", region };
      return target.closest(".sys-prompt") ? null : { refuse: "Drop files on the prompt to send them with a request.", region };
    }
    if (view !== "editor" || target.closest("#prompt, #stage")) return null;
    const refuse = body.role === "viewer" ? "This link is view only, so nothing can be added."
      : body.access === "viewer" ? "You can only view this file, so nothing can be added." : "Drop pictures on the canvas to add them.";
    if (target.closest("#left, #chat-resize")) { const left = document.getElementById("left"); return body.left === "layers" && left ? { refuse, region: left } : null; }
    const region = target.closest("#toolbar, #side, #mode, #view-box, #zoom");
    return region ? { refuse, region } : null;
  }
  /** What a drag over this element would do: null (not taken here), { readOnly }, { project, sub, el? }, or { refuse, region }. */
  function dropAt(target) {
    if (!(target instanceof Element)) return null;
    const view = document.body.dataset.view;
    if (view === "editor" || view === "system") return placeAt(target, view);
    if (view !== "dashboard" || !root.contains(target)) return null;
    const at = importHere();
    if (!at || !target.closest(".dash-main, .pick-bar")) return null;
    if (at.readOnly) return at;
    const el = target.closest("[data-drop]"), d = el && drops.get(el);
    if (d) { const project = deps.projects().find((p) => p.id === d.project); return project?.readOnly ? { readOnly: true } : project ? { project, sub: d.place ?? null, el } : null; }
    return target.closest("header") ? null : at;
  }
  function placeDropLayer() {
    const main = dropBox || root.querySelector(".dash-main");
    if (!main) return;
    if (!dropLayer.isConnected) document.body.append(dropLayer);
    const r = viewRect(main), z = zoomOf(dropLayer); // the layer is drawn at the interface's zoom; the column's box is in the window's pixels
    let left = r.left / z + 8, width = r.width / z - 16, top = r.top / z + 8, height = r.height / z - 16;
    if (dropBox) {
      // Only the part of the place inside the window counts, 8px in on every side: a place that runs past the window's edge
      // (a panel wider than a narrow window) never takes the layer or the pill out of it.
      const right = Math.min(left + width, innerWidth / z - 8), bottom = Math.min(top + height, innerHeight / z - 8);
      left = Math.max(8, left); top = Math.max(8, top); width = Math.max(0, right - left); height = bottom - top;
      // A place narrower than the pill's words (the zoom, the tools) widens the layer about its centre, kept 8px inside the window.
      pill.style.maxWidth = "none";
      const need = viewRect(pill).width / z + 32, room = innerWidth / z - 16;
      pill.style.maxWidth = "";
      if (width < need) { const mid = left + width / 2; width = Math.min(need, room); left = Math.min(Math.max(8, mid - width / 2), 8 + room - width); }
    }
    Object.assign(dropLayer.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${Math.max(0, height)}px` });
  }
  function showDrop(t) {
    const mark = t?.el || null;
    if (dropMark !== mark) { dropMark?.classList.remove("drop"); dropMark = mark; mark?.classList.add("drop"); }
    if (!t) return dropLayer.classList.remove("on");
    dropLayer.classList.toggle("no-ring", !!t.readOnly || !!t.el || !!t.refuse);
    pill.textContent = t.refuse || (t.readOnly ? "You can only view this folder, so nothing can be imported here." : `Drop to import into ${placeName(t.project, t.sub)}`);
    const box = t.region || null;
    if (!dropLayer.classList.contains("on") || box !== dropBox) { dropBox = box; placeDropLayer(); }
    dropLayer.classList.add("on");
  }
  const fileDrag = (e) => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
  addEventListener("dragenter", (e) => { if (fileDrag(e)) dropDepth++; });
  addEventListener("dragleave", (e) => { if (fileDrag(e) && --dropDepth <= 0) { dropDepth = 0; showDrop(null); } }); // the drag left the window
  addEventListener("dragend", () => { dropDepth = 0; showDrop(null); });
  addEventListener("resize", () => { if (dropLayer.classList.contains("on")) placeDropLayer(); });
  addEventListener("dragover", (e) => {
    if (!fileDrag(e)) return;
    if (e.defaultPrevented) return showDrop(null); // a place with a drop of its own (a prompt's attach, Canvas's): its answer, not Shell's pill
    const t = dropAt(e.target);
    showDrop(t);
    e.preventDefault();
    e.dataTransfer.dropEffect = t && !t.readOnly && !t.refuse ? "copy" : "none"; // a refusal: the not-allowed pointer, and no drop fires
  });
  addEventListener("drop", (e) => {
    if (!fileDrag(e)) return;
    dropDepth = 0;
    const t = dropAt(e.target);
    showDrop(null);
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (!t || t.readOnly || t.refuse) return; // the pill said why
    if (importing) return notify(`Wait for ${quoted(importing.name)} to finish importing.`);
    // In this order: one item, not a folder, then (takeZip) a .zip and not too large.
    const items = [...(e.dataTransfer.items || [])].filter((i) => i.kind === "file"), files = [...(e.dataTransfer.files || [])];
    if (items.length > 1 || files.length > 1) return notify("Import one .zip at a time.");
    const file = files[0], entry = items[0]?.webkitGetAsEntry?.();
    if (!file) return;
    if (entry?.isDirectory || (!file.type && !file.size && !/\.[^./]+$/.test(file.name))) return notify(`${quoted(file.name)} is a folder. Import takes a Claudesign file's .zip.`);
    takeZip(file, t);
  });

  /** A Trash row: a button that selects, as a file's row does, and opens nothing. "Was in" is the server's fromPath; "—" where
   *  the place can't be named, and for a file that comes back at the top of Files. */
  function trashRow(item) {
    const was = item.restoreTo !== "files" && Array.isArray(item.fromPath) && item.fromPath.length ? item.fromPath.join(" / ") : "—";
    return h("button", { type: "button", class: "file-row trash", "data-trash": item.id, title: item.canRestore ? "Restore it to open it" : restoreTip(item) || "Restore it to open it" },
      h("span", { class: "name" }, icon(item.kind === "project" ? "folder" : "file"), h("span", {}, item.title)), h("span", { class: "where" }, was),
      h("span", {}, item.deletedAt ? ago(item.deletedAt) : ""), moreButton(item.title));
  }

  /** Draw the page again. The new-file box is made anew each time, so what it held is put back: the text is kept in
   *  `start`; the focus and the caret are kept here. Without this a redraw a moment after the page opens (the models and
   *  the folders arriving) took the focus from the box while the request was being typed or pasted, and Enter did nothing. */
  function render() {
    const was = document.activeElement, held = was && was.id === "start-text" && root.contains(was) ? [was.selectionStart, was.selectionEnd, was.scrollTop] : null;
    draw();
    markPicked();
    checklist?.update(); // its steps follow the folder's files and systems (§4.2)
    importHeld?.take(); // a file coming in: the new Import… is busy as the one it replaces
    const box = held && root.querySelector("#start-text");
    if (box) { box.focus({ preventScroll: true }); try { box.setSelectionRange(held[0], held[1]); } catch {} box.scrollTop = held[2]; }
  }
  // The search field is made once and stays in the page across redraws, with the side bar that holds it: a field made anew on
  // each key lost its caret (Chrome typed backwards, WebKit kept the last letter, composition broke). Its value follows view.query.
  let searchField = null, searchBox = null; // the box holds the field and its clear button, and is the node kept across redraws

  // A card still shown is kept across redraws, with its thumbnail (owner, 2026-12-16, the card rise): a card made anew played
  // its entry again (rise: it faded and rose 6px under the pointer, L1, F8) and its picture went blank until drawn again. So a
  // card enters, and rises, only when it first appears: a view opened (show, `fresh`) or a card added (New file, Import, a
  // copy). A card that comes back because the search changed does not rise (`still`), as Figma's file browser does not
  // animate its results (H1). A card that played its rise is still from then on, so moving or showing it again never replays it.
  let fresh = true; // the next draw makes every card anew: a view is opened
  let drawnQuery = ""; // the search the page was last drawn with
  // The list's scroll as it was left (L5; Shell, 2026-12-20, check-reload-return case S): back from a file or a design system
  // to the view it was opened from, the list is where it was, though show() makes the main area anew (`fresh`). It is read on
  // each scroll while the dashboard shows (a hidden list reads 0), and put back by the draw that places the new main area, in
  // the same task, so before the first paint and with no jump (L1); the file left is then brought into view if the list
  // changed. A view opened from the side bar, a crumb or a card starts at the top (L5's new selection), and a scroll kept for
  // another view is forgotten there. Not kept across a reload: no rule asks for it.
  let leftAt = null, backTo = null; // { key, top }: the list's scroll as last read; the one the next draw of its view puts back (+ ref, the file left)
  const placeKey = () => JSON.stringify([view.folder, view.sub, !!view.recents, !!view.trash, !!view.systems, view.query, !!view.creating]);
  const noteScroll = (main) => { if (main?.classList?.contains("dash-main") && document.body.dataset.view === "dashboard" && main.clientHeight) leftAt = { key: placeKey(), top: main.scrollTop }; };
  root.addEventListener("scroll", (e) => noteScroll(e.target), true);
  /** After a draw: the scroll kept for this view, put back once its list is drawn (Design systems and Trash wait for theirs). */
  function putBack() {
    if (!backTo || shapeNow.loading) return;
    const b = backTo, main = root.querySelector(":scope > .dash-main");
    backTo = null;
    if (!main || b.key !== placeKey()) return;
    main.scrollTop = b.top;
    // "nearest" moves nothing when the row is already in view.
    const row = b.ref && main.querySelector(`button[data-ref="${CSS.escape(b.ref)}"]`);
    row?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  }
  const sigs = new WeakMap(); // a card → its markup as it was made, to tell a card that changed from one that did not
  const cardKey = (el) => (el.dataset?.ref ? `file:${el.dataset.ref}` : el.dataset?.sub ? `sub:${el.dataset.project}/${el.dataset.sub}` : el.dataset?.folder ? `folder:${el.dataset.folder}` : el.dataset?.system ? `system:${el.dataset.system}` : "");
  root.addEventListener("animationend", (e) => { if (e.animationName === "rise" && e.target.classList?.contains("file-card")) e.target.classList.add("still"); });
  /** The live grid `live` takes the cards of `made`: a card already shown stays the same node, its content brought up to date. */
  function keepCards(live, made, entering) {
    const shown = [...live.children].filter((c) => !ghosts.has(c));
    const was = new Map(shown.map((c) => [cardKey(c), c])), at = new Map(shown.map((c, i) => [c, i]));
    const pairs = [...made.children].map((c) => {
      const old = was.get(cardKey(c));
      return [c, !cardKey(c) || !old || old.tagName !== c.tagName || old.className.split(" ")[0] !== c.className.split(" ")[0] || !old.querySelector(":scope > .thumb") !== !c.querySelector(":scope > .thumb") ? null : old];
    });
    // The kept cards that stay where they are: the longest run already in order. The others move (order).
    const kept = pairs.filter(([, old]) => old).map(([, old]) => old), stay = new Set(longestRise(kept.map((old) => at.get(old))).map((i) => kept[i]));
    order(live, pairs.map(([c, old]) => {
      if (!old) { if (entering) c.classList.add("still"); return c; }
      if (!stay.has(old) && !live.moveBefore && ghostFor(old, c)) return c; // moved where a move reloads its picture: see ghostFor
      if (sigs.get(old) !== sigs.get(c)) refill(old, c);
      return old;
    }), stay);
  }
  // A kept card whose place changes is moved. Chrome's moveBefore keeps its picture's frame; elsewhere (WebKit, the Mac app) a
  // frame taken out of the page and put back loads again, and the picture went blank once (L1). There the card is not moved:
  // the card made for its new place goes in the list (so the order of the page, the keys and screen readers is the order shown),
  // and the old card stays in the page, out of the flow, over the new one, inert and hidden from screen readers, with its
  // picture, until the new card's picture has loaded (as a picture redrawn keeps the old one over the new one: picture). Not
  // CSS order, which would leave Tab, a screen reader and a Shift-click range in the old order; and a frame of another origin
  // cannot be copied to a still image.
  const ghosts = new Map(); // an old card left over its new one → { card, box, timer }
  function ghostFor(old, c) {
    const was = old.querySelector(":scope > .thumb"), box = c.querySelector(":scope > .thumb");
    if (!was?.classList.contains("ready") || !drawn.has(was) || !box || box.classList.contains("none")) return false; // no picture to keep
    if (old.querySelector('[aria-busy="true"]')) return false; // a busy control keeps its node (F5, F2): the card moves
    if (old === menuFor) closeMenu();
    const focused = old.contains(document.activeElement);
    for (const a of [...old.attributes]) if (a.name.startsWith("data-")) old.removeAttribute(a.name); // no longer found as the file's card
    old.classList.add("ghost"); old.inert = true; old.tabIndex = -1; old.setAttribute("aria-hidden", "true");
    old.style.cssText = "position:absolute;left:0;top:0;margin:0;box-sizing:border-box;z-index:1;pointer-events:none;transition:none;transform:none";
    old.parentElement.style.position = "relative"; // laid out from the grid, inside the main area's scroll, so it scrolls with its card
    c.classList.add("still");
    ghosts.set(old, { card: c, box, focused, timer: setTimeout(() => unghost(old), 5000) });
    return true;
  }
  /** Lay each old card over its new one (at the end of draw, once the page is in place), or take it away. */
  function layGhosts() {
    for (const [g, x] of ghosts) {
      if (!g.isConnected || !x.card.isConnected || !root.querySelector(".dash-main")?.contains(x.card)) { unghost(g); continue; }
      if (x.focused) { x.focused = false; x.card.focus({ preventScroll: true, focusVisible: !byPointer }); }
      // The window's pixels per CSS pixel are measured on the old card itself (moved by 100px), not read from offsetWidth: engines
      // disagree on what a box inside the --ui zoom reports (view-rect.js), and a ratio of two such reads put the old card off its
      // new one in WebKit, so it was not seen over it (check-card-rise 6, 2026-12-16).
      g.style.left = g.style.top = "0px";
      const o = g.getBoundingClientRect();
      g.style.left = g.style.top = "100px";
      const m = g.getBoundingClientRect(), fx = (m.left - o.left) / 100 || 1, fy = (m.top - o.top) / 100 || 1, r = x.card.getBoundingClientRect();
      g.style.width = `${r.width / fx}px`; g.style.height = `${r.height / fy}px`;
      g.style.left = `${(r.left - o.left) / fx}px`; g.style.top = `${(r.top - o.top) / fy}px`;
      if (x.box.classList.contains("ready") || x.box.classList.contains("none")) unghost(g); // its picture is there already
    }
  }
  function unghost(g) {
    const x = ghosts.get(g);
    if (!x) return;
    ghosts.delete(g); clearTimeout(x.timer);
    const box = g.querySelector(":scope > .thumb");
    if (box) unpicture(box);
    g.remove();
  }
  /** The new picture of `box` is drawn (or none will be): the old card over it goes. */
  const pictured = (box) => { for (const [g, x] of ghosts) if (x.box === box) unghost(g); };
  addEventListener("resize", () => { for (const g of [...ghosts.keys()]) unghost(g); }); // laid out for one width
  /** A kept card takes a newer card's attributes, content and actions, and keeps its own thumbnail box (and picture). */
  function refill(old, c) {
    if (old === menuFor) closeMenu(); // its actions were made for what the card showed
    sigs.set(old, sigs.get(c));
    if (acts.has(c)) acts.set(old, acts.get(c));
    if (drops.has(c)) drops.set(old, drops.get(c)); else drops.delete(old);
    for (const a of [...old.attributes]) if (a.name !== "class" && a.name !== "aria-pressed" && !c.hasAttribute(a.name)) old.removeAttribute(a.name); // aria-pressed and .picked: markPicked
    for (const a of c.attributes) if (a.name !== "class") old.setAttribute(a.name, a.value);
    old.className = c.className + (old.classList.contains("still") ? " still" : "");
    const box = old.querySelector(":scope > .thumb"), next = c.querySelector(":scope > .thumb");
    if (box && next && pics.get(box) !== pics.get(next)) {
      pics.set(box, pics.get(next));
      if (next.classList.contains("none")) { unpicture(box); box.replaceChildren(); box.removeAttribute("title"); } // no screens now: draw() asks for nothing
      box.className = next.className + (drawn.has(box) ? " ready" : ""); // a picture drawn stays until the new one has loaded (picture)
    }
    // A control busy in it (the more button while its Delete or Duplicate runs) is kept, not replaced: busy holds its press and
    // its focus until it ends (F5, F2).
    const busy = [...old.children].filter((x) => x.getAttribute("aria-busy") === "true"), same = (a, b) => a.className.split(" ")[0] === b.className.split(" ")[0];
    // A folder's picture box that shows the same sheets is kept, with its pictures: a redraw never blanks them (L1).
    const fold = old.querySelector(":scope > .folder-art"), nextFold = c.querySelector(":scope > .folder-art"), keepFold = !!fold && !!nextFold && fold.dataset.sig === nextFold.dataset.sig;
    order(old, [...c.childNodes].map((n) => (n === next && box ? box : n === nextFold && keepFold ? fold : (n.nodeType === 1 && busy.find((b) => same(b, n))) || n)));
  }
  /** Make `want` the children of `parent`, moving as few of those already there as can be: a node taken out of the page and put
   *  back plays its entry again and loads its frames again. The longest run already in order stays; the rest is put around it.
   *  Chrome's moveBefore moves a node without taking it out; elsewhere a card moved is marked still, and its picture reloads. */
  function order(parent, want, keep = null) {
    const wanted = new Set(want);
    for (const c of [...parent.childNodes]) if (!wanted.has(c) && !ghosts.has(c)) c.remove(); // an old card over its new one stays until that one's picture has loaded
    const at = new Map([...parent.childNodes].filter((c) => !ghosts.has(c)).map((c, i) => [c, i])), there = want.filter((c) => at.has(c));
    const stay = keep || new Set(longestRise(there.map((c) => at.get(c))).map((i) => there[i])); // keep: the run keepCards chose
    let next = null; // from the end: each node goes just before the one that follows it
    for (let i = want.length - 1; i >= 0; i--) {
      const c = want[i];
      if (!stay.has(c)) {
        let moved = false;
        if (at.has(c)) { if (c.classList?.contains("file-card")) c.classList.add("still"); try { if (parent.moveBefore) { parent.moveBefore(c, next); moved = true; } } catch {} }
        if (!moved) parent.insertBefore(c, next);
      }
      next = c;
    }
  }
  /** The places in `xs` of a longest increasing run (not necessarily adjacent). */
  function longestRise(xs) {
    const tails = [], prev = [];
    xs.forEach((x, i) => {
      let lo = 0, hi = tails.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (xs[tails[m]] < x) lo = m + 1; else hi = m; }
      prev[i] = lo ? tails[lo - 1] : -1; tails[lo] = i;
    });
    const out = [];
    for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = prev[i]) out.unshift(i);
    return out;
  }

  function draw() {
    // A menu stays open through a redraw that leaves its card as it was, where it was (L1): a refresh after another action (a copy
    // made, a file come in) no longer closes a menu just opened. Its card made anew, changed (refill), gone or moved: it closes.
    const held = menu && menuFor?.isConnected ? { card: menuFor, at: viewRect(menuFor) } : null;
    if (!held) closeMenu();
    near?.disconnect(); // asked again below, for every box shown that still needs its picture
    const entering = view.query !== drawnQuery; // cards that come because the search changed do not rise (H1)
    // The place that holds the files kept at the root (Files) is not shown as a folder: its files and its folders are listed
    // at the root, and one of its folders opens under "Files" alone. (Decided 2026-12-02: one way of keeping files; a new
    // folder at the root is a folder inside Files.)
    const projects = deps.projects(), found = projects.find((p) => p.id === view.folder) || null, top = projects.find((p) => p.root && !p.readOnly) || null;
    const inTop = !!found?.root && (found.folders || []).some((x) => x.id === view.sub), folder = found && (!found.root || inTop) ? found : null;
    if (found?.root && !inTop) view.folder = null;
    if (!folder || !(folder.folders || []).some((x) => x.id === view.sub)) view.sub = null; // the subfolder is gone
    shownFolder = folder;
    const q = view.query.trim().toLowerCase();
    const everything = projects.flatMap(flowsOf);

    // What the main area lists, and under which heading.
    let crumbs, items, empty;
    let page = null; // a whole page in place of the list of cards
    if (view.systems && !q) {
      crumbs = [h("span", { class: "here" }, "Design systems")];
      items = (view.systemList || []).filter((x) => x.id !== "plain").map(systemCard); // "no design system" is a choice for a folder, not a design system
      // A list that could not be read says so (F6), not “No design systems yet”.
      empty = !view.systemList ? { line: "Loading…" } : view.systemsFailed ? { line: NO_ANSWER } : deps.me().admin
        ? { tile: "component", title: "No design systems yet", line: "Screens are built from a design system’s own stylesheet and components.", act: "system" }
        : { tile: "component", title: "No design systems yet", line: "An administrator can add one." };
    } else if (view.trash && !q) {
      crumbs = [h("span", { class: "here" }, "Trash")];
      items = (view.trashed || []).map(trashRow);
      empty = !view.trashed ? { line: "Loading…" } : view.trashFailed ? { line: NO_ANSWER } : { tile: "trash", title: "The Trash is empty", line: "Files and folders you delete are kept here." };
    } else if (q) {
      crumbs = [h("span", { class: "here" }, `Search: ${view.query.trim()}`)];
      // Folders, then subfolders, then files, in one grid or list, as Figma's search lists folders with files (H1). Design systems
      // are not searched (Figma doesn't list libraries there either).
      const named = (x) => x.name.toLowerCase().includes(q);
      items = [...projects.filter((p) => !p.root && named(p)).map(folderCard),
        ...projects.filter((p) => !p.root || p === top).flatMap((p) => (p.folders || []).filter(named).map((x) => subCard(x, p))),
        ...everything.filter((f) => `${f.title} ${f.name} ${f.project.name}`.toLowerCase().includes(q)).map(fileCard)];
      empty = { tile: "search", title: "No matches", line: "Search looks for names of files and folders, in every folder." };
    } else if (view.recents) {
      crumbs = [h("span", { class: "here" }, "Recents")];
      items = deps.recents().map((ref) => everything.find((f) => f.ref === ref)).filter(Boolean).map(fileCard);
      empty = { tile: "recents", title: "No recent files", line: "Files you open are listed here.", act: "file" };
    } else if (folder) {
      const trail = [...(folder.root ? [] : [{ name: folder.name, go: { folder: folder.id } }]), ...pathOf(folder, view.sub).map((x) => ({ name: x.name, go: { folder: folder.id, sub: x.id } }))];
      crumbs = [h("button", { onclick: () => show({ folder: null }) }, "Files"), ...trail.flatMap((step, i) => [h("span", { class: "sep" }, "/"),
        i === trail.length - 1 ? h("span", { class: "here" }, step.name) : dropTarget(h("button", { onclick: () => show(step.go) }, step.name), folder, step.go.sub ?? null, step.name)])];
      items = [...subsOf(folder, view.sub).map((x) => subCard(x, folder)), ...flowsOf(folder).filter((f) => (f.folder ?? null) === view.sub).map(fileCard)];
      const here = view.sub ? pathOf(folder, view.sub).at(-1)?.name ?? folder.name : folder.name;
      empty = folder.readOnly ? { tile: "folder", title: "No files here yet", line: "You can only view this folder." }
        : { tile: "folder", title: ["No files in “", here, "”"], line: "Files you make here are kept in this folder.", act: "file" };
    } else {
      crumbs = [h("span", { class: "here" }, "Files")];
      items = [...projects.filter((p) => !p.root).map(folderCard), ...(top ? [...subsOf(top, null).map((x) => subCard(x, top)), ...flowsOf(top).filter((f) => (f.folder ?? null) === null).map(fileCard)] : [])];
      empty = { tile: "file", title: "No files yet", line: "Make one from a request, or start with an empty screen.", act: "file" };
    }

    // The files folder's list couldn't be read: Files, Recents and search say why, as Trash and Design systems do when theirs
    // can't be (F6), never “No files yet”. A folder that is missing says that sentence alone. Nothing to make here: no button.
    const unread = deps.filesUnread?.();
    if (unread && (q || (!view.systems && !view.trash && (view.recents || !folder)))) {
      items = [];
      empty = unread.missing ? { tile: "folder", title: unread.why, wrap: true } : { tile: "folder", title: FILES_UNREAD(unread.passing), line: unread.why, wrap: true };
    }

    // What this view is, for the first-run checklist's form (shell-checklist-overlap-ruling.md §2): empty where the empty block
    // shows (never the new-file page), loading while Trash or Design systems wait for their list (not a resting empty view,
    // ux §6, 4), and one key per view, so the form changes on a view change only (L1).
    shapeNow = { empty: !view.creating && !page && !items.length, loading: !q && ((view.systems && !view.systemList) || (view.trash && !view.trashed)), key: JSON.stringify([view.folder, view.sub, !!view.recents, !!view.trash, !!view.systems, q, !!view.creating]) };
    if (!searchField) {
      searchField = h("input", { type: "search", placeholder: "Search", "aria-label": "Search", title: "Search files and folders by name, in every folder" });
      // Baker's own clear, not the system's (F4): shown only with text; the field keeps its room for it at all times (L1).
      const clear = h("button", { type: "button", class: "clear", hidden: true, "aria-label": "Clear search (Esc)", title: "Clear search (Esc)",
        onclick: () => { emptied(); searchField.focus(); } }, icon("close", { size: 12 }));
      const emptied = () => { searchField.value = ""; view.query = ""; render(); };
      searchField.addEventListener("input", () => { view.query = searchField.value; render(); });
      searchField.addEventListener("keydown", (e) => { if (e.key === "Escape" && searchField.value && !e.isComposing) { e.preventDefault(); emptied(); } }); // the focus stays
      searchBox = h("div", { class: "dash-search" }, searchField, clear);
    }
    const search = searchBox;
    if (searchField.value !== view.query) searchField.value = view.query;
    search.lastElementChild.hidden = !searchField.value;
    // Everything but the field is replaced around it: removing it, even to put it back, would take its focus and caret.
    const place = (side, main) => {
      for (const c of main.querySelectorAll(".file-card")) sigs.set(c, c.outerHTML); // as made, before anything marks it
      const kept = search.parentNode;
      if (!kept || kept.parentNode !== root) { side.prepend(search); return root.replaceChildren(side, main); }
      while (search.previousSibling) search.previousSibling.remove();
      while (search.nextSibling) search.nextSibling.remove();
      kept.append(...side.childNodes);
      // The main area is kept, with its scroll (L5), when it showed cards and shows cards again: the grids are brought up to date
      // in place (keepCards), and the rest around them is made anew. A view opened (fresh) is made anew, every card rising.
      const was = [...root.children].find((c) => c !== kept && c.classList.contains("dash-main")), from = !fresh && was?.querySelector(":scope > .file-groups"), to = main.querySelector(":scope > .file-groups");
      if (from && to) {
        const part = (el, cls) => (cls === "folder-grid" || cls === "file-grid" ? el.querySelector(`:scope > .${cls}`) : null);
        order(from, [...to.children].map((c) => { const live = part(from, c.className); if (!live) return c; keepCards(live, c, entering); return live; }));
        was.className = main.className;
        order(was, [...main.childNodes].map((c) => (c === to ? from : c)));
        main = was;
      } else if (!fresh && entering) for (const c of main.querySelectorAll(".file-card")) c.classList.add("still"); // back from “No matches”
      for (const c of [...root.children]) if (c !== kept && c !== main) c.remove();
      if (main !== was) root.append(main);
    };
    // The header's two New buttons, made by one function so an empty view's own copy (P13) is the same button: class, label,
    // icon and handler; only its id differs.
    const newFileButton = (id) => h("button", { id, class: "primary", title: "New file: from a request, or empty", onclick: () => deps.newFile(folder && !folder.readOnly ? folder.id : null) }, icon("plus", { size: 14 }), "New file");
    const newSystemButton = (id) => h("button", { id, class: "primary", disabled: !deps.me().admin, title: !deps.me().admin ? "Only an administrator can add a design system" : "New design system: from scratch, a Claude artifact, a folder, a zip or a stylesheet", onclick: addSystem }, icon("plus", { size: 14 }), "New design system");
    // An empty view (P13, shell-first-run-spec.md §6; owner, 2026-12-17): a centred block that leads with the view's New action,
    // as Figma's empty file browser does (H1). A tile, a title, a line, and the header's own primary button where the view can
    // make something; Loading… and a list that couldn't be read are the line alone. No word names the app: Claudesign shows the
    // same block. A folder's name in the title is cut with “…” and is whole in the tooltip (V2).
    const emptyBlock = (e) => {
      const title = e.title && (Array.isArray(e.title)
        ? h("p", { class: "title", title: e.title.join("") }, e.title[0], h("span", { class: "name" }, e.title[1]), e.title[2])
        : h("p", { class: e.wrap ? "title wrap" : "title" }, e.title)); // wrap: a sentence as the title, on two lines rather than cut
      // Its room (.dash-empty-room) gives way to the first-run checklist while it is open: the block is centred left of the panel
      // (shell-first-run-spec.md §6, the ruling of 2026-12-19).
      return h("div", { class: "dash-empty-room" }, h("div", { class: "dash-empty" },
        e.tile && h("span", { class: "tile", "aria-hidden": "true" }, icon(e.tile)),
        title, e.line && h("p", { class: "line" }, e.line),
        e.act === "file" ? newFileButton("empty-new-file") : e.act === "system" ? newSystemButton("empty-add-system") : null));
    };
    const nav = (label, glyph, on, go) => h("button", { class: "nav", "aria-current": on ? "page" : "false", onclick: go }, icon(glyph), label);
    const layout = (name, label) => h("button", { role: "radio", "aria-checked": String(view.layout === name), "aria-label": `${label} view`, title: `${label} view`, onclick: () => {
      view.layout = name;
      try { localStorage.setItem("baker.layout", name); } catch {}
      render();
    } }, icon(name));

    place(
      h("aside", { class: "dash-side" },
        nav("Recents", "recents", view.recents && !q, () => show({ recents: true })),
        nav("Files", "folder", !view.recents && !view.trash && !view.systems && !q, () => show({ folder: null })),
        nav("Design systems", "component", view.systems && !q, () => show({ systems: true })),
        nav("Trash", "trash", view.trash && !q, () => show({ trash: true })),
        // At the foot: whose Claude account syncs files to artifacts, and where this Baker keeps its files. (On a shared Baker neither is this page's.)
        !deps.me().signedIn && h("div", { class: "dash-foot" },
          h("button", { class: "nav", id: "open-settings", title: document.documentElement.dataset.shell === "mac" ? "Settings (⌘,)" : "Settings", onclick: () => settings.open() }, icon("tune"), h("span", {}, "Settings")),
          h("button", { class: "nav", id: "claude-account", title: "Your Claude account. Opens Settings.", onclick: () => openAction("setup-claude") /* every Claude Code action lands on its Accounts row */ }, icon("chat"), h("span", {}, settings.claudeFoot())),
          view.place?.files && h("button", { type: "button", class: "place", id: "files-place", title: `${view.place.files}\nChange it in Settings`, onclick: () => settings.open({ tab: "general", row: "folder" }) },
            icon("folder", { size: 12 }), keepCut(h("span", {}), homePath(view.place.files))))),
      h("div", { class: view.creating ? "dash-main creating" : "dash-main" },
        view.creating ? startBox() : null,
        h("header", {}, h("h1", {}, ...crumbs), h("span", { class: "spacer" }),
          // The Trash offers only Empty Trash (S4a §3.1): nothing is made, imported or laid out there.
          ...(view.trash && !q ? [(view.trashed || []).length > 0 && h("button", { id: "empty-trash", disabled: !view.trashed.some((x) => x.canDelete), title: view.trashed.some((x) => x.canDelete) ? "Delete everything in the Trash forever" : "Only a folder’s owner can delete these forever", onclick: emptyTrash }, icon("trash"), "Empty Trash")]
          : view.systems && !q ? [newSystemButton("add-system")] : [
          newFileButton("new-file"),
          // A Baker file from its .zip (Shell S1): where New file would put one. Busy while it comes in, whether chosen here or dropped.
          h("button", { id: "import-file", type: "button", disabled: !!folder?.readOnly && !q && !view.recents && !view.trash,
            title: folder?.readOnly && !q && !view.recents && !view.trash ? "You can only view this folder" : "Import a Claudesign file from its .zip. You can also drop the .zip on your files.",
            onclick: () => { if (!importing) zipPicker.click(); } }, icon("download"), "Import…"),
          // At the root a new folder is a top-level one (it carries a design system); inside one it is a subfolder.
          h("button", { id: "new-folder", disabled: !!folder?.readOnly && !q && !view.recents && !view.trash, title: folder?.readOnly ? "You can only view this folder" : "",
            onclick: (e) => whileBusy(e.currentTarget, async () => {
              if (folder && !folder.readOnly && !q && !view.recents && !view.trash) return newSub(folder);
              // Anywhere else, a new folder is a folder at the root: inside Files, made first if there is none yet.
              const id = await deps.rootFolder();
              const root = id && deps.projects().find((p) => p.id === id);
              if (!root) return;
              show({ folder: null }); newSub(root);
            }) }, icon("folder"), "New folder"),
          h("div", { class: "segmented icons", role: "radiogroup", "aria-label": "Layout" }, layout("grid", "Grid"), layout("list", "List"))])),
        page ? page : items.length ? listing(items, (view.layout === "list" && !(view.systems && !q)) || (view.trash && !q), view.trash && !q) : emptyBlock(empty)));
    fresh = false; drawnQuery = view.query;
    putBack();
    if (menu && held) { const now = held.card.isConnected && root.querySelector(".dash-main")?.contains(held.card) ? viewRect(held.card) : null; if (!now || Math.abs(now.top - held.at.top) > 0.5 || Math.abs(now.left - held.at.left) > 0.5) closeMenu(); }
    layGhosts();
    for (const box of [...drawn.keys()]) if (!box.isConnected) unpicture(box); // a card no longer shown: its thumbnail goes
    const shownMain = root.querySelector(":scope > .dash-main");
    if (shownMain) near = nearIn(shownMain, near, (o) => new IntersectionObserver(nearSeen, o));
    for (const box of shownMain ? shownMain.querySelectorAll(".file-card .thumb:not(.none)") : []) if (drawn.get(box)?.want !== pics.get(box) && asked.get(box) !== pics.get(box)) near.observe(box);
    if (shownMain) sheetNear = nearIn(shownMain, sheetNear, (o) => new IntersectionObserver(sheetSeen, o));
    for (const img of shownMain ? shownMain.querySelectorAll(".folder-art img[data-src]:not([src])") : []) sheetNear.observe(img); // a folder's sheets, near the view
  }

  // The new-file page: one box to say what to design,
  // with the “+” to attach what to work from, the design system chip and the model and effort chip; under it, where the file is
  // kept and Go to canvas. Every "new file" control opens it. What is typed stays while the page is redrawn.
  const start = { text: "", files: [], system: "", error: "", folder: null, making: false };
  let startChip = null; // the page's model and effort chip while it is shown: painted again when the models are read (modelsRead)
  function startBox() {
    const list = deps.projects().filter((p) => !p.readOnly); // a view-only folder is not offered
    // No maxlength: a paste is kept whole, and the count says when it is over what Baker can send (ux, 2026-12-23).
    const box = h("textarea", { id: "start-text", rows: "2", "aria-label": "What to design", title: "Enter starts it, Shift+Enter starts a new line", placeholder: "Describe a screen or a flow" });
    box.value = start.text;
    const menuDeps = { h, icon };
    // Where the file is kept: Files, a folder of Files as "Files / name" (its place "<Files' id>:<folder id>"), or a folder kept the
    // older way, by its name. Started from home, Recents or the Trash: Files. Started inside a folder: that folder (Q3).
    const top = list.find((p) => p.root), inFiles = (parent, trail) => (top ? subsOf(top, parent).flatMap((x) => [{ place: `${top.id}:${x.id}`, text: [...trail, x.name].join(" / ") }, ...inFiles(x.id, [...trail, x.name])]) : []);
    const places = [{ place: "", text: "Files" }, ...inFiles(null, ["Files"]), ...list.filter((p) => !p.root).map((p) => ({ place: p.id, text: p.name }))];
    let where = list.some((p) => !p.root && p.id === view.creating?.folder) ? view.creating.folder : top && view.creating?.folder === top.id && view.folder === top.id && view.sub ? `${top.id}:${view.sub}` : "";
    // A folder inside Files is where the dashboard stands while the file is made: the new file is filed there when it is made.
    const toPlace = (to) => { where = to; const [id, sub] = to.split(":"); view.folder = sub ? id : null; view.sub = sub || null; if (view.creating) view.creating.folder = id || null; sayWhere(); };
    const folderChip = chip(menuDeps, { id: "start-folder", title: "Where the file is kept. Files is the top level, outside any folder.",
      onOpen: (el) => openChipMenu(menuDeps, el, { label: "Folder", rows: () => places.map((p) => ({ key: p.place || "files", text: p.text, checked: p.place === where, act: () => toPlace(p.place) })) }) });
    const sayWhere = () => { const t = places.find((p) => p.place === where)?.text || "Files"; folderChip.say(`In ${t}`, `Folder: ${t}`); };
    sayWhere();
    // The design system: Freestyle at each open, none chosen for the designer (Q1; owner, 2026-12-26). The file keeps the one
    // chosen wherever it is moved. Its size is the system's first, said on Go to canvas (Q4); it is changed in the file.
    const systems = deps.systems(), others = systems.filter((p) => p.id !== "plain");
    const systemNow = () => (systems.some((p) => p.id === start.system) ? start.system : "plain");
    const systemChip = chip(menuDeps, { id: "start-system", title: "The design system this file is built from. The file keeps it wherever it is moved.",
      onOpen: (el) => openChipMenu(menuDeps, el, { label: "Design system", rows: () => [
        { key: "plain", text: "Freestyle", sub: "Plain HTML, no design system", checked: systemNow() === "plain", act: () => toSystem("plain") },
        ...(others.length ? [{ divider: true }, { heading: "Design systems" }] : []),
        ...others.map((p) => ({ key: p.id, text: p.name, checked: systemNow() === p.id, act: () => toSystem(p.id) }))] }) });
    const saySystem = () => { const id = systemNow(), name = id === "plain" ? "Freestyle" : systems.find((p) => p.id === id)?.name || id; systemChip.say(name, `Design system: ${name}`); };
    let size = null; // the chosen system's first size, once read: { id, name, width, height }
    const sizeOf = async (id) => (await deps.loadProfile(id).catch(() => null))?.devices?.[0] || null;
    const readSize = async () => { const id = systemNow(), d = await sizeOf(id); if (systemNow() === id) { size = d; paintGate(); } };
    const toSystem = (id) => { start.system = id; size = null; saySystem(); readSize(); };
    saySystem();
    // Where the file goes, by id: the folder chosen, or the top level (made the first time a file is kept there).
    const place = async () => where.split(":")[0] || (await deps.rootFolder());
    const leave = () => { start.folder = where.split(":")[0] || null; start.text = ""; start.error = ""; start.system = ""; box.value = ""; view.creating = null; };
    // Once the file is made, what was sent is let go: the text only if the box still holds it, and only the files sent. What was
    // typed or added while the file was made stays for the next new file (Shell, 2026-12-23).
    const letGo = (sent, files) => {
      const text = start.text.trim() === sent ? "" : start.text, more = start.files.filter((f) => !files.includes(f));
      leave(); start.text = box.value = text; start.files.splice(0, start.files.length, ...more);
    };
    // One new file at a time. The mark is on `start`, not on the buttons as drawn, so a page drawn again meanwhile (the first file
    // kept at the top level makes its folder; Back, then New file) starts no second file and no second paid call (Shell, 2026-12-23).
    // It names the button pressed and its word, for a page drawn meanwhile, and `done` settles when the mark clears.
    const making = async (by, label, fn) => {
      if (start.making) return;
      let done; start.making = { by, label, done: new Promise((r) => { done = r; }) };
      try { return await fn(); } finally { start.making = false; done(); paintGate(); }
    };
    const go = h("button", { type: "submit", id: "start-send" }, icon("send"), h("span", { class: "sr" }, "Build it now"));
    const hint = h("p", { class: "hint", id: "start-hint" });
    // The request's count, from 200 under what Baker can send, in the row's free space after its spacer, so nothing moves when it
    // shows (L1); a screen reader hears once when it goes over (request-limit.js).
    const count = h("span", { class: "count", id: "start-count", "aria-hidden": "true", hidden: true }), overHeard = h("span", { class: "sr", id: "start-over", "aria-live": "polite" });
    // Readiness is the chosen model's (deps.model: the page's state.model), read live; before the first answer it is "checking",
    // which turns nothing off. With no model ready, Send and Enter are off with Model's reason, and Go to canvas is the filled
    // button (4b.1, owner 2026-12-15).
    const on = () => chosen(deps.model?.().id);
    const off = () => OFF.includes(on().status);
    const why = () => sayFor(on().reason, { name: deps.model?.().name });
    // How far the request is over what Baker can send (request-limit.js); 0 when it isn't. The count paints it (paintGate).
    const overBy = () => Math.max(0, box.value.trim().length - REQUEST_MAX);
    let overLine = false; // Enter over the limit has said so in the hint, until the request is short enough again
    const blocked = () => !box.value.trim() || off() || overBy() > 0; // one rule for Send and Enter (C5, F7)
    // The one model and effort menu (model-menu.js), for the whole file: what a new file's first request runs on.
    const modelOf = modelChip({ h, icon, id: "start-model", names: deps.modelNames, read: () => deps.modelNow(), choose: (c) => { deps.chooseModel(c); paintGate(); }, add: () => openAction("open-models") });
    startChip = modelOf;
    // Go to canvas: the file made by hand, Untitled, with nothing on its canvas (item 3). Words typed are never its name: they go
    // whole and unsent into its composer, the files as chips; the box is let go only once
    // the file is made, and a refusal leaves it as it was. With nothing typed or attached, the file is just made.
    const toCanvas = h("button", { type: "button", id: "start-empty",
      onclick: (e) => (busyNow() ? undefined : whileBusy(e.currentTarget, () => making("empty", "Creating…", async () => {
        const words = box.value.trim(), files = [...start.files], profile = systemNow(), device = (size || (await sizeOf(profile)))?.id, project = await place();
        if (!project) return;
        const made = words || files.length ? await deps.startQuick({ request: words, project, profile, device, files, send: false }) : await deps.startEmpty({ name: "", project, profile, device, unique: true });
        if (made) letGo(words, files);
      }), "Creating…")) }, "Go to canvas");
    const busyNow = () => start.making || go.getAttribute("aria-busy") === "true";
    // The hint: Model's reason and its action with no model ready; how far over the limit after Enter. Drawn again only when it
    // changes, so a focused action keeps the keyboard.
    let hintKey = "";
    const paintHint = () => {
      const o = off() ? wordsFor(on().reason, { name: deps.model?.().name }) : null, text = overLine && overBy() ? overWords(overBy()) : o ? why() : "";
      const key = `${text}|${o?.label || ""}`;
      if (key === hintKey) return;
      hintKey = key;
      hint.replaceChildren(text, ...(o?.label ? [" ", h("button", { type: "button", class: "quiet", id: "start-action", onclick: (e) => (ACTION_TARGET[o.action] === "here" ? whileBusy(e.currentTarget, () => checkNow({ network: true })).then((s) => { if (s?.refused) notify(s.refused); }) /* a refused check: why, in a toast (F6) */ : openAction(o.action)) }, o.label)] : []));
    };
    /** Readiness as it is now: which button is filled, what is off and why. Only colours change, never a size or a place (L1). */
    const paintGate = () => {
      const isOff = off(), stop = blocked(), over = paintCount(count, overHeard, box.value.trim().length);
      if (!over) overLine = false;
      toCanvas.classList.toggle("primary", isOff);
      if (!busyNow()) go.disabled = stop;
      // Disabled always says why (F7): over the limit, by how much; Model's reason when off; with nothing typed, what to do first.
      go.title = over ? overWords(over) : isOff ? why() : stop ? "Type what to design first" : "Build it now (Enter)";
      toCanvas.title = size ? `Make the file and open its empty canvas. Its size is ${size.name} · ${size.width} × ${size.height}, the design system’s first; change it in the file.` : "Make the file and open its empty canvas";
      modelOf.paint();
      paintHint();
    };
    // Drawn while a new file is being made: the button pressed is drawn busy until the mark clears, then the buttons are painted
    // for what the box holds then (F5, F7; Shell, 2026-12-23). After the page is in place, so its width is held as drawn.
    if (start.making) { const m = start.making, b = { go, empty: toCanvas }[m.by]; if (b) queueMicrotask(() => whileBusy(b, () => m.done, m.label).then(paintGate, paintGate)); }
    const files = h("div", { class: "files", id: "start-files" });
    const paint = () => { paintGate();
      files.replaceChildren(...start.files.map((a, i) => h("span", { class: "file" }, a.kind === "image" ? h("img", { src: `data:${a.type};base64,${a.data}`, alt: "" }) : icon("doc"), h("span", { class: "name" }, a.name),
        h("button", { type: "button", "aria-label": `Remove ${a.name}`, title: "Remove", onclick: () => { start.files.splice(i, 1); paint(); } }, icon("close", { size: 12 }))))); };
    const take = async (list) => { await deps.takeFiles(list, start.files); paint(); };
    const pick = h("input", { type: "file", hidden: true, multiple: true, id: "start-file", onchange: (e) => { take([...e.target.files]); e.target.value = ""; } });
    // The “+”: the file chat's control and words, with the one row that works before the file exists (F11). Reading a page,
    // searching the web and making a picture wait for the file, so their rows are not drawn (F7).
    const plus = h("button", { type: "button", class: "tool", id: "start-attach", "aria-haspopup": "menu", "aria-expanded": "false", title: "Attach files", "aria-label": "Attach files",
      onclick: () => openChipMenu(menuDeps, plus, { label: "Attach files", rows: () => [{ key: "attach", text: "Attach files…", act: () => pick.click() }] }) }, icon("plus"));
    // Send and Enter: nothing with the model off, the hint says why. The file is made at once and the request is the first
    // message of its chat (Plan first left this page, Q2: a request that needs planning is asked about in the file's chat).
    const send = async () => {
      const request = box.value.trim();
      // Enter over the limit: nothing is sent, and the hint says why, once (ux, 2026-12-23).
      if (overBy() && !overLine) { overLine = true; paintHint(); }
      if (blocked() || busyNow()) return;
      return making("go", "Asking…", async () => {
        const project = await whileBusy(go, place, "Asking…"); // the folder it goes in is found or made first: Send is busy meanwhile, "Asking…" its name (F9)
        if (!project) return;
        const profile = systemNow(), device = (size || (await sizeOf(profile)))?.id, o = { request, project, profile, device, files: [...start.files] };
        // The request and its files are let go only once the file is made: a refusal leaves them here, said (Shell, 2026-12-23).
        const made = await whileBusy(go, () => deps.startQuick(o), "Asking…");
        if (made) letGo(request, o.files);
      });
    };
    box.addEventListener("input", () => { start.text = box.value; paintGate(); box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight, 200) + "px"; });
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    box.addEventListener("paste", (e) => { const got = [...(e.clipboardData?.files || [])]; if (got.length) { e.preventDefault(); take(got); } });
    paint(); readSize();
    // Readiness while the page is shown: a change repaints the gate in place. Dropped when the page is left (Back, Esc, a start,
    // or the page drawn again), and by itself once its form is no longer in the page.
    startGate?.();
    const stopModel = onModelState(() => (form.isConnected ? paintGate() : drop()));
    const drop = () => { stopModel(); if (startChip === modelOf) startChip = null; if (startGate === drop) startGate = null; };
    startGate = drop;
    const form = h("form", { class: "start", id: "start", autocomplete: "off", onsubmit: (e) => { e.preventDefault(); send(); }, onkeydown: (e) => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); view.creating = null; render(); } } }, // handled: no beep in the Mac app
      h("p", { class: "start-top" }, h("button", { type: "button", class: "quiet", id: "start-back", title: "Back to your files (Esc)", onclick: () => { view.creating = null; render(); } }, "← Back")),
      h("h2", {}, "What do you want to design?"),
      start.error ? h("p", { class: "error", id: "start-error" }, start.error) : null,
      h("div", { class: "bar" }, files, box, h("div", { class: "under", id: "start-run" },
        plus, pick, systemChip.el, h("span", { class: "spacer" }), count, overHeard, modelOf.el, go)),
      h("div", { class: "start-row", id: "start-row" }, folderChip.el, h("span", { class: "spacer" }), toCanvas),
      hint);
    return form;
  }

  /** Show the dashboard at a folder, at the root, or on Recents. { models: true } opens Settings ▸ Models over the dashboard as
   *  it is, as openAction("open-models") does. back (resume only): { ref }, the file left or null; the view it lands on gets
   *  its kept scroll back when it is the one that scroll was read in. */
  function show(at = {}, back = null) {
    if (at.models) { openAction("open-models"); const { models, ...rest } = at; if (!Object.keys(rest).length) return; at = rest; }
    landed = true; fresh = true;
    const kept = leftAt; leftAt = backTo = null;
    picked.clear(); anchor = null;
    view.creating = at.creating || null;
    view.folder = at.folder ?? null;
    view.sub = at.sub ?? null;
    view.recents = !!at.recents;
    view.trash = !!at.trash;
    view.systems = !!at.systems;
    if (view.systems) { view.systemList = null; loadSystems(); } else clearTimeout(waitTimer);
    view.query = "";
    if (view.trash) { view.trashed = null; loadTrash(); }
    if (deps.filesUnread?.() && !view.systems && !view.trash) deps.refresh().catch(() => {}); // Files or Recents pressed again reads the list again; it draws what it finds
    if (back && kept?.key === placeKey()) backTo = { ...kept, ref: back.ref };
    render();
  }

  /** Back on the dashboard: the page it was on (a folder, Recents, Design systems, Trash), read again. */
  /** New file: its own page, ready to type in, with the folder it was asked from (none: the top level). */
  function startAt(project, more = {}) {
    // A request that comes back (a refused plan, Change request) goes first, and what was typed or added here since stays after
    // it: neither is lost (Shell, 2026-12-23).
    if (more.text !== undefined) { const since = start.text.trim(); start.text = since && since !== more.text.trim() ? `${more.text}\n\n${since}` : more.text; }
    if (Array.isArray(more.files) && more.files.length) start.files.splice(0, start.files.length, ...more.files, ...start.files.filter((f) => !more.files.includes(f))); // its files first, then any added since
    start.error = more.error || "";
    // From a "new file" control: where it was pressed (a folder, or nowhere: the top level). Back from a plan: where it was started.
    view.creating = { folder: project === undefined ? start.folder : project || null };
    view.systems = view.trash = false; view.query = "";
    render();
    // What was typed before is still there (a request is not lost by going back): it comes selected, so typing or pasting
    // a new one replaces it and does not join onto it.
    const box = root.querySelector("#start-text");
    box?.focus(); if (box?.value) box.select();
  }
  // After a reload the dashboard has no place of its own yet (S4a §3.4, L5): leaving a file lands on the folder that holds it,
  // as if it had been opened from there, and leaving a design system lands on Design systems. The view being left is the one
  // the page's data-view held before "dashboard"; the file being left is this window's own, read from its address while the
  // editor shows it. Not the head of Recents: that is shared by every window, and another one may have opened a file since.
  let mine = null;
  const views = new MutationObserver((records) => {
    for (const r of records) left = r.oldValue;
    if (document.body.dataset.view === "editor") mine = new URL(location.href).searchParams.get("flow") || mine;
  });
  views.observe(document.body, { attributes: true, attributeFilter: ["data-view"], attributeOldValue: true });
  const resume = () => {
    for (const r of views.takeRecords()) left = r.oldValue;
    if (!landed && left === "system") return show({ systems: true });
    const f = !landed && left === "editor" ? deps.projects().flatMap(flowsOf).find((x) => x.ref === (mine || deps.recents()[0])) : null;
    if (f) return show({ folder: f.project.id, sub: f.folder ?? null }); // a file at the top of Files: draw() shows Files
    show({ folder: view.folder, sub: view.sub, recents: view.recents, trash: view.trash, systems: view.systems, creating: view.creating }, { ref: left === "editor" ? mine : null }); // the new-file page stays open through a redraw; the list's scroll as left
  };
  /** Rename a file from elsewhere in the app (its tab): the same dialog as on its card. */
  function renameFile(ref) {
    const [id, name] = ref.split("/"), project = deps.projects().find((p) => p.id === id), c = project?.cards.find((x) => x.name === name);
    if (!c) return notify("That file is not in Claudesign's list any more.");
    if (project.readOnly) return notify("You can only view this file.");
    rename({ kind: "file", ref, place: c.folder ?? null, title: c.title || c.name, project });
  }
  return { typed: () => !!start.text.trim() || start.files.length > 0, // the new-file page's request or its files: what a reload would lose (Shell, 2026-12-23)
    systemsUnsaved, // a design system became unsaved, or was saved or discarded: its card's dot (app.js)
    modelsRead: () => startChip?.paint(), // the models were read again: the start page's model chip says what is chosen now
    openAction, show, resume, startAt, render, renameFile, folder: () => view.folder, sub: () => (view.recents || view.trash || view.systems || view.query.trim() ? null : view.sub), systemDetails };
}

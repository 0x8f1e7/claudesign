// The dashboard: where files are found, opened and made. Two levels: projects (folders, each with
// a design system) and the flows in them (files). It reads what the server lists and opens a flow
// in a tab. Files and folders are managed from a card's menu (right-click, or the menu key) and by
// key on the focused card: rename, move to another folder, delete to the Trash, restore from it.

import { askDeleteSystem } from "./delete-system.js";
import { whileBusy, together } from "./busy.js";
import { icon } from "./icons.js";
import { viewRect, zoomOf } from "./view-rect.js";
import { start as startModelState, checkNow } from "./model-state.js";
import { ACTION_TARGET } from "./model-words.mjs";
import { initSettings, keepCut, homePath } from "./settings.js";
import { initFirstRun } from "./first-run.js";
import { chatgptSite } from "./settings-models.js";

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

/** deps: { h, projects(), recents(), thumbnail(ref) → { iframe, width, height, dispose } | null, open(ref), newFile(projectId), newFolder(),
 *    dialog, post, getJson, refusal, notify, refresh(), busy(test) → true if an open file it matches has unsaved edits (and says so),
 *    moved(from, to), gone(test), drafts() and saveFiles() (app.js's systemDrafts and saveOpenFiles: Settings saves first, 3.4) } */
export function initDashboard(root, deps) {
  const { h } = deps;
  const view = { folder: null, sub: null, query: "", layout: "grid", recents: false, trash: false, trashed: null, systems: false, systemList: null, system: null }; // sub: the subfolder shown inside the folder, by id
  try { if (localStorage.getItem("baker.layout") === "list") view.layout = "list"; } catch {}
  let thumbs = [];
  let importing = null; // { name } of a file's zip while it is imported (Shell S1)
  let shownFolder = null; // the folder the dashboard shows (draw), or null
  // What the designer last used, the pointer or the keys: a dialog opened after a press or a drop shows no focus ring until a key is pressed (F2).
  let byPointer = false;
  for (const [type, pointer] of [["pointerdown", true], ["drop", true], ["keydown", false]]) addEventListener(type, () => { byPointer = pointer; }, true);

  // A thumbnail is the flow's first screen, live, started when its card comes near the viewport.
  const near = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      near.unobserve(e.target);
      const box = e.target;
      deps.thumbnail(box.dataset.ref).then((t) => {
        if (!t || !box.isConnected) return t?.dispose();
        thumbs.push(t);
        const scale = box.clientWidth / t.width;
        t.iframe.style.cssText = `width:${t.width}px;height:${t.height}px;transform:scale(${scale});transform-origin:0 0;border:0;pointer-events:none`;
        t.iframe.tabIndex = -1;
        t.iframe.setAttribute("aria-hidden", "true");
        t.iframe.addEventListener("load", () => box.classList.add("ready"), { once: true });
        setTimeout(() => box.classList.add("ready"), 5000);
        box.replaceChildren(t.iframe);
      }, () => {});
    }
  }, { rootMargin: "200px" });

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
      if (r.why) return notify(`It could not be moved: ${r.why}`);
      await deps.refresh();
      notify(`“${it.title}” moved to ${to.name}.`);
    };
    addEventListener("pointermove", move, true); addEventListener("pointerup", up, true); addEventListener("pointercancel", up, true);
  }
  // A drag ends in a click on whatever is under the pointer: swallowed, so nothing opens.
  root.addEventListener("click", (e) => { if (justDragged) { e.stopPropagation(); e.preventDefault(); } }, true);

  function fileCard(f) {
    // Behind its design system: the file was last saved with an older release than the system is at now.
    // An imported file whose design system this Baker does not have (Shell S1): "Needs <System>" in place of the system's
    // name, read from the file, until that system is added or another is chosen. It shows meanwhile with its folder's system,
    // so "behind" (measured against that one) is not said.
    const needs = f.missingSystem?.name ? h("span", { class: "needs", title: `It uses ${[f.missingSystem.name, f.missingSystem.release].filter(Boolean).join(" ")}, which this Claudesign does not have. Add it from Design systems, and the file shows with it.` }, `Needs ${f.missingSystem.name}`) : null;
    const now = deps.systemRelease?.(f.profile || f.project.profile) || "" /* the file's own design system, not its folder's */, behind = !needs && f.savedWith && now && f.savedWith !== now ? `saved with ${f.savedWith}, system is ${now}` : "";
    const edited = [needs || (f.profileName && f.profile !== "plain" ? f.profileName : ""), f.editedAt ? `Edited ${ago(f.editedAt)}` : "", behind].filter(Boolean); // the file's own design system, first
    // Where the file is filed: said in Search and Recents (and always in a list), where files of many places sit together.
    const where = [f.project.name, ...pathOf(f.project, f.folder ?? null).map((x) => x.name)].join(" / ");
    const mixed = !!view.query.trim() || view.recents;
    // A file of the folder being shown can be dragged onto a subfolder, or onto a step of the breadcrumb.
    const drag = mixed || f.project.readOnly ? {} : { onpointerdown: (e) => startDrag(e, f) };
    if (view.layout === "list") {
      return h("button", { class: "file-row", "data-ref": f.ref, ...drag, onclick: () => deps.open(f.ref) },
        h("span", { class: "name" }, icon("file"), h("span", {}, f.title || f.name)), h("span", { class: "where" }, where), h("span", {}, `${f.states} ${f.states === 1 ? "screen" : "screens"}`),
        needs ? h("span", { title: needs.title }, needs.textContent) : h("span", { title: behind }, [f.profileName && f.profile !== "plain" ? f.profileName : "", behind && "behind"].filter(Boolean).join(" · ") || "—"), h("span", {}, f.editedAt ? ago(f.editedAt) : "—"), moreButton(f.title || f.name));
    }
    const thumb = h("div", { class: "thumb", "data-ref": f.ref });
    if (f.states) near.observe(thumb);
    return h("button", { class: "file-card", "data-ref": f.ref, ...drag, onclick: () => deps.open(f.ref) },
      h("span", { class: "name" }, icon("file"), h("span", {}, f.title || f.name)), h("span", { class: "sub" }, ...[mixed && where, ...edited, f.states ? "" : "No screens yet"].filter(Boolean).flatMap((x, i) => (i ? [" · ", x] : [x]))), thumb, moreButton(f.title || f.name));
  }

  // Subfolders are an arrangement kept with the project (its "folders": { id, name, parent }); a file
  // names the one it is in. Files stay where they are on disk, so a file's address never changes.
  const subsOf = (p, parent) => (p.folders || []).filter((x) => (x.parent ?? null) === parent);
  const filesIn = (p, id) => p.cards.filter((c) => (c.folder ?? null) === id);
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
    if (list) return h("div", { class: "file-list" }, !trash && h("div", { class: "file-head", "aria-hidden": "true" }, ...["Name", "Location", "Contents", "Design system", "Edited"].map((t) => h("span", {}, t))), ...items);
    const folders = items.filter((el) => el.classList?.contains("folder")), rest = items.filter((el) => !el.classList?.contains("folder"));
    if (!folders.length) return h("div", { class: "file-grid" }, ...items);
    return h("div", { class: "file-groups" }, h("h2", { class: "group-label" }, "Folders"), h("div", { class: "folder-grid" }, ...folders),
      ...(rest.length ? [h("h2", { class: "group-label" }, "Files"), h("div", { class: "file-grid" }, ...rest)] : []));
  }

  function subCard(x, p) {
    const n = countIn(p, x.id), count = `${n} ${n === 1 ? "file" : "files"}`;
    return dropTarget(h("button", { class: view.layout === "list" ? "file-row folder" : "file-card folder", "data-sub": x.id, "data-project": p.id, onclick: () => show({ folder: p.id, sub: x.id }) },
      h("span", { class: "name" }, icon("folder"), h("span", {}, x.name)), ...(view.layout === "list" ? [h("span", { class: "where" }, "Folder"), h("span", {}, count), h("span", {}, "—"), h("span", {}, "—")] : [h("span", { class: "sub" }, count)]), moreButton(x.name)), p, x.id, x.name);
  }

  function folderCard(p) {
    const count = `${p.cards.length} ${p.cards.length === 1 ? "file" : "files"}`;
    const sub = [count, p.readOnly ? "view only" : ""].filter(Boolean).join(" · "); // a folder has no design system of its own
    return h("button", { class: view.layout === "list" ? "file-row folder" : "file-card folder", "data-folder": p.id, onclick: () => show({ folder: p.id }) },
      h("span", { class: "name" }, icon("folder"), h("span", {}, p.name)), ...(view.layout === "list" ? [h("span", { class: "where" }, "Folder"), h("span", {}, count), h("span", {}, "—"), h("span", {}, "—")] : [h("span", { class: "sub" }, sub)]), moreButton(p.name));
  }

  // ── Managing files ──
  const { dialog, post, refusal, notify } = deps;
  /** Ask the server for a change: { data } or { why } it was refused. */
  async function call(url, body) {
    try {
      const res = await post(url, body);
      return res.ok ? { data: await res.json() } : { why: await refusal(res) };
    } catch { return { why: "Claudesign did not answer. Check that it is still running" }; }
  }
  /** What a card stands for: { kind: "file" | "folder" | "sub", ref?, id?, title, project }, or null. */
  function itemOf(el) {
    const card = el?.closest?.("[data-ref], [data-folder], [data-sub]");
    if (!card || !root.contains(card)) return null;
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
  function ask(title, field, label, go, doing = "") {
    const error = h("p", { class: "error", hidden: true });
    const submit = (e) => {
      e.preventDefault();
      return whileBusy(e.currentTarget.querySelector('button[type="submit"]'), async () => {
        const why = await go();
        if (why) { error.textContent = why; error.hidden = false; } else dialog.close();
      }, doing);
    };
    dialog.replaceChildren(h("form", { method: "dialog", onsubmit: submit }, h("h2", {}, title), field, error,
      h("div", { class: "buttons" }, h("button", { type: "button", onclick: () => dialog.close() }, "Cancel"), h("button", { type: "submit", class: "primary" }, label))));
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
      if (r.why) return `It could not be renamed: ${r.why}`;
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
        if (deps.busy(within(t))) return "It is open with unsaved edits. Save or undo them first.";
        const [project, sub] = id.split(":");
        const r = await call("/api/flow/move", { flow: t.ref, project });
        if (r.why) return `It could not be moved: ${r.why}`;
        deps.moved(t.ref, r.data.moved);
        if (sub) { const placed = await call("/api/flow/place", { flow: r.data.moved, folder: sub }); if (placed.why) return `It moved to Files, but could not be put in that folder: ${placed.why}`; }
      } else {
        // Filing inside the project changes no address: an open tab and unsaved edits are untouched.
        const r = await call(...(t.kind === "file" ? ["/api/flow/place", { flow: t.ref, folder: id }] : ["/api/folder/move", { project: p.id, folder: t.id, parent: id }]));
        if (r.why) return `It could not be moved: ${r.why}`;
      }
      await deps.refresh();
      notify(`Moved to ${label}.`);
    }, "Moving…");
  }

  /** A subfolder inside the folder (or subfolder) shown. */
  function newSub(p) {
    const input = h("input", { type: "text", "aria-label": "Folder name", maxlength: "80", placeholder: "Folder name" });
    ask(`New folder in ${[p.name, ...pathOf(p, view.sub).map((x) => x.name)].join(" / ")}`, input, "Create", async () => {
      const name = input.value.trim();
      if (!name) return "Give it a name.";
      const r = await call("/api/folder/create", { project: p.id, parent: view.sub || "", name });
      if (r.why) return `It could not be created: ${r.why}`;
      await deps.refresh();
    }, "Creating…");
    input.focus();
  }

  /** The more button of a thing's card, which shows it busy while it is deleted (no other control stays to show it). */
  const moreOf = (t) => root.querySelector(t.kind === "file" ? `[data-ref="${CSS.escape(t.ref)}"] .more` : t.kind === "sub" ? `[data-sub="${CSS.escape(t.id)}"] .more` : `[data-folder="${CSS.escape(t.project.id)}"] .more`);
  /** Deleting moves it to the Trash; nothing leaves the disk. */
  const trash = (t) => whileBusy(moreOf(t), () => trashNow(t));
  async function trashNow(t) {
    if (t.kind === "sub") {
      // A subfolder is only an arrangement: there is nothing of it to put in the Trash, and what
      // is in it must not go unseen. So only an empty one is removed (the server holds the same line).
      if (countIn(t.project, t.id) || subsOf(t.project, t.id).length) return notify(`“${t.title}” is not empty. Move or delete what is in it first.`);
      const r = await call("/api/folder/delete", { project: t.project.id, folder: t.id });
      if (r.why) return notify(`It could not be deleted: ${r.why}`);
      await deps.refresh();
      return notify(`The empty folder “${t.title}” was removed.`);
    }
    if (deps.busy(within(t))) return;
    const r = await call(...(t.kind === "file" ? ["/api/flow/delete", { flow: t.ref }] : ["/api/project/delete", { project: t.project.id }]));
    if (r.why) return notify(`It could not be deleted: ${r.why}`);
    deps.gone(within(t));
    if (t.kind === "folder" && view.folder === t.project.id) view.folder = null;
    await deps.refresh();
    notify(`“${t.title}” is in the Trash. It can be restored from there.`);
  }

  async function loadTrash() {
    view.trashed = await deps.getJson("/api/trash").then((r) => r.items, () => []);
    if (view.trash) render();
  }
  const restore = (item, button) => whileBusy(button, () => restoreNow(item), "Restoring…");
  async function restoreNow(item) {
    const r = await call("/api/trash/restore", { id: item.id });
    if (r.why) return notify(`It could not be restored: ${r.why}`);
    await deps.refresh();
    await loadTrash();
    notify(`“${item.title}” is back.`);
  }

  // The menu on a card.
  let menu = null;
  const closeMenu = () => { menu?.remove(); menu = null; };
  const MENU_ICON = { Open: "open", "Share…": "share", Rename: "rename", "Move to…": "move", Delete: "trash" };
  function openMenu(x, y, entries, back) {
    closeMenu();
    menu = h("div", { class: "menu", role: "menu", style: `left:${x}px;top:${y}px` }, ...entries.map(([label, hint, run]) =>
      h("button", { type: "button", role: "menuitem", disabled: !run, onclick: () => { closeMenu(); run(); } }, h("span", {}, MENU_ICON[label] && icon(MENU_ICON[label]), label), hint && h("kbd", {}, hint))));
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
      if (r.why) return say(`It could not be saved: ${r.why}`);
      dialog.close();
      await deps.refresh();
      notify(`Access to “${project.name}” was saved.`);
    };
    paint();
    if (!dialog.open) dialog.showModal();
  }
  function cardMenu(card, x, y) {
    const t = itemOf(card);
    if (!t) return;
    const many = pickedItems();
    if (many.length > 1 && picked.has(keyOf(t))) return openMenu(x, y, [[`${many.length} selected`, "", null], ["Move to…", "", () => moveMany(many)], ["Delete", "⌫", () => trashMany(many)]], card);
    const open = ["Open", "", () => card.click()];
    // Who has access is the owner's to decide (and only where there are accounts).
    const access = t.kind === "folder" && deps.me().signedIn && t.project.role === "owner" ? [["Access…", "", () => accessDialog(t.project)]] : [];
    openMenu(x, y, t.project.readOnly ? [open, [deps.me().signedIn ? "You can view and comment" : "You can view", "", null], ...access]
      : [open, ...access, ...(t.kind === "file" ? [["Share…", "", () => deps.share(t.ref)]] : []), ["Rename", "F2", () => rename(t)], ...(t.kind !== "folder" ? [["Move to…", "", () => move(t)]] : []), ["Delete", "⌫", () => trash(t)]], card);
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
  const keyOf = (t) => (t.kind === "file" ? "file:" + t.ref : t.kind === "folder" ? "folder:" + t.project.id : "sub:" + t.project.id + "/" + t.id);
  const cards = () => [...root.querySelectorAll(".dash-main button[data-ref], .dash-main button[data-folder], .dash-main button[data-sub]")];
  const pickedItems = () => cards().map((c) => itemOf(c)).filter((t) => t && picked.has(keyOf(t)));
  function markPicked() {
    const shown = new Set();
    for (const c of cards()) { const t = itemOf(c), on = !!t && picked.has(keyOf(t)); c.classList.toggle("picked", on); c.setAttribute("aria-pressed", String(on)); if (t) shown.add(keyOf(t)); }
    for (const k of [...picked]) if (!shown.has(k)) picked.delete(k); // what is no longer shown is no longer selected
    bar?.remove(); bar = null;
    const items = pickedItems();
    if (!items.length) return;
    const locked = items.every((t) => t.project.readOnly);
    bar = h("div", { class: "pick-bar", role: "toolbar", "aria-label": "Selected items" },
      h("span", { class: "count" }, items.length === 1 ? "1 selected" : `${items.length} selected`),
      items.length === 1 ? h("button", { type: "button", id: "pick-open", onclick: () => openCard(cards().find((c) => { const t = itemOf(c); return t && keyOf(t) === keyOf(items[0]); })) }, icon("open"), "Open") : null,
      h("button", { type: "button", id: "pick-move", disabled: locked, onclick: () => moveMany(pickedItems()) }, icon("move"), "Move to…"),
      h("button", { type: "button", id: "pick-delete", disabled: locked, onclick: () => trashMany(pickedItems()) }, icon("trash"), "Delete"),
      h("button", { type: "button", id: "pick-clear", class: "quiet", title: "Clear the selection (Esc)", "aria-label": "Clear the selection", onclick: () => { picked.clear(); markPicked(); } }, icon("close", { size: 12 })));
    root.append(bar);
  }
  /** Open what a card stands for: its own press, let through. */
  function openCard(card) { if (!card) return; picked.clear(); opening = true; try { card.click(); } finally { opening = false; } }
  root.addEventListener("click", (e) => {
    if (opening || justDragged || e.target.closest?.(".more, .pick-bar")) return;
    const card = e.target.closest?.("button[data-ref], button[data-folder], button[data-sub]"), t = card && root.querySelector(".dash-main")?.contains(card) ? itemOf(card) : null;
    if (!t) { // a press on the empty page lets the selection go
      if (picked.size && e.target.closest?.(".dash-main") && !e.target.closest("button, a, input, select, textarea, label")) { picked.clear(); markPicked(); }
      return;
    }
    // The keyboard (Enter or Space on the card): its own press goes on to the card. A click() from inside this one did nothing
    // in either engine (an element's click() is ignored while its click is being dispatched), so the card never opened.
    if (e.detail === 0) { picked.clear(); return; }
    e.stopPropagation(); e.preventDefault();
    const k = keyOf(t), keys = cards().map((c) => { const x = itemOf(c); return x ? keyOf(x) : ""; });
    if (e.shiftKey && anchor && keys.includes(anchor)) {
      const [a, b] = [keys.indexOf(anchor), keys.indexOf(k)].sort((x, y) => x - y);
      if (!(e.metaKey || e.ctrlKey)) picked.clear();
      for (const x of keys.slice(a, b + 1)) if (x) picked.add(x);
    } else if (e.metaKey || e.ctrlKey) { if (picked.has(k)) picked.delete(k); else picked.add(k); anchor = k; }
    else { picked.clear(); picked.add(k); anchor = k; }
    markPicked();
  }, true);
  root.addEventListener("dblclick", (e) => {
    const card = e.target.closest?.("button[data-ref], button[data-folder], button[data-sub]");
    if (card && !e.target.closest(".more") && root.querySelector(".dash-main")?.contains(card) && itemOf(card)) { e.preventDefault(); openCard(card); }
  });
  /** Several things to the Trash at once. What cannot go is left, and said. */
  async function trashMany(items) {
    if (items.length === 1) { picked.clear(); return trash(items[0]); }
    return whileBusy(together(items.map(moreOf)), () => trashManyNow(items));
  }
  async function trashManyNow(items) {
    let done = 0; const left = [];
    for (const t of items) {
      if (t.project.readOnly) { left.push(`“${t.title}” is read-only`); continue; }
      if (t.kind === "sub") {
        if (countIn(t.project, t.id) || subsOf(t.project, t.id).length) { left.push(`“${t.title}” is not empty`); continue; }
        const r = await call("/api/folder/delete", { project: t.project.id, folder: t.id });
        if (r.why) left.push(`“${t.title}”: ${r.why}`); else done++;
        continue;
      }
      if (deps.busy(within(t))) { left.push(`“${t.title}” is open with unsaved edits`); continue; }
      const r = await call(...(t.kind === "file" ? ["/api/flow/delete", { flow: t.ref }] : ["/api/project/delete", { project: t.project.id }]));
      if (r.why) { left.push(`“${t.title}”: ${r.why}`); continue; }
      deps.gone(within(t)); done++;
    }
    picked.clear();
    await deps.refresh();
    notify(`${done} ${done === 1 ? "item is" : "items are"} in the Trash${done ? ", and can be restored from there" : ""}.${left.length ? ` Left where ${left.length === 1 ? "it was" : "they were"}: ${left.join("; ")}.` : ""}`);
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
      let done = 0; const left = [];
      for (const t of all) {
        if (kind === "project") {
          if (deps.busy(within(t))) { left.push(`“${t.title}” is open with unsaved edits`); continue; }
          const r = await call("/api/flow/move", { flow: t.ref, project: id });
          if (r.why) { left.push(`“${t.title}”: ${r.why}`); continue; }
          deps.moved(t.ref, r.data.moved); done++;
        } else {
          if ((t.kind === "file" ? t.place : t.parent) === (id || null)) { done++; continue; } // already there
          const r = await call(...(t.kind === "file" ? ["/api/flow/place", { flow: t.ref, folder: id }] : ["/api/folder/move", { project: t.project.id, folder: t.id, parent: id }]));
          if (r.why) left.push(`“${t.title}”: ${r.why}`); else done++;
        }
      }
      picked.clear();
      await deps.refresh();
      notify(`${done} moved to ${label}.${left.length ? ` Left where ${left.length === 1 ? "it was" : "they were"}: ${left.join("; ")}.` : ""}`);
    });
  }
  root.addEventListener("keydown", (e) => {
    if (e.target.closest("input, select, textarea") || e.altKey) return;
    if ((e.metaKey || e.ctrlKey) && e.code === "KeyA" && cards().length && !view.creating) { e.preventDefault(); for (const c of cards()) { const t = itemOf(c); if (t) picked.add(keyOf(t)); } return markPicked(); }
    if (e.metaKey || e.ctrlKey) return;
    if (e.key === "Escape" && picked.size) { e.preventDefault(); picked.clear(); return markPicked(); }
    const many = pickedItems();
    if (many.length > 1) { if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); trashMany(many); } return; }
    const t = many[0] || itemOf(document.activeElement);
    if (!t || t.project.readOnly) return;
    if (e.key === "F2") { e.preventDefault(); rename(t); }
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); picked.clear(); trash(t); }
  });

  /** Remove what the Trash holds from disk. Asked first, naming how many and that it is for good; only the items listed at that moment go. */
  function emptyTrash() {
    const items = view.trashed || [];
    if (!items.length) return;
    const names = items.slice(0, 5).map((i) => "“" + i.title + "”").join(", ") + (items.length > 5 ? ` and ${items.length - 5} more` : "");
    ask(items.length === 1 ? "Delete 1 item for good?" : `Delete ${items.length} items for good?`,
      h("p", { class: "hint" }, `${names}. This removes ${items.length === 1 ? "it" : "them"} from the drive. It cannot be undone.`), "Delete for good", async () => {
        const r = await call("/api/trash/empty", { ids: items.map((i) => i.id) });
        if (r.why) return `The Trash could not be emptied: ${r.why}`;
        await loadTrash();
        notify(r.data.removed.length === 1 ? "1 item was deleted for good." : `${r.data.removed.length} items were deleted for good.`);
      }, "Deleting…");
    dialog.querySelector('button[type="button"]')?.focus(); // Cancel has the keyboard: Enter must not delete
  }

  // ── Design systems: what Baker can design with, and adding one ──
  async function loadSystems() {
    view.systemList = await deps.getJson("/api/systems").then((r) => r.systems, () => []);
    if (view.systems) render();
  }
  const count = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
  function systemCard(s) {
    const origin = s.builtIn ? "Part of Claudesign" : s.lastChange?.at ? `Changed ${ago(s.lastChange.at)}${s.lastChange.by ? " by " + s.lastChange.by : ""}` : "Added";
    return h("button", { class: "file-card system", "data-system": s.id, onclick: () => deps.openSystem(s.id) },
      h("span", { class: "name" }, icon("component"), h("span", {}, s.name)),
      h("span", { class: "sub" }, [s.release && `Release ${s.release}`, origin].filter(Boolean).join(" · ")),
      h("span", { class: "sub" }, [count(s.tokens, "token"), count(s.components.length, "component"), s.themes.length > 1 && s.themes.join(" / "), `used by ${count(s.usedBy, "file")}`].filter(Boolean).join(" · ")),
      s.notes.length > 0 && h("span", { class: "sub warn" }, count(s.notes.length, "note")));
  }
  /** What a design system holds, and (for one that was added and no file uses) setting it aside. */
  function showSystem(s) {
    const error = h("p", { class: "error", hidden: true });
    const line = (label, value) => value && h("tr", {}, h("th", {}, label), h("td", {}, value));
    const remove = async () => {
      dialog.close();
      const done = await askDeleteSystem({ h, post: deps.post, refusal: deps.refusal, system: s });
      if (!done) return;
      const r = { data: done };
      deps.systemGone(s.id);
      await deps.systemsChanged(); await loadSystems();
      notify(`“${s.name}” was set aside. Its files are kept, under ${r.data.keptAt} in the design systems folder.`);
    };
    dialog.replaceChildren(h("form", { method: "dialog" }, h("h2", {}, s.name),
      h("table", {}, h("tbody", {},
        line("Release", s.release), line("Came from", s.builtIn ? "Part of Claudesign" : "A folder in the design systems folder"),
        line("Last change", s.lastChange && [s.lastChange.at && new Date(s.lastChange.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }), s.lastChange.by, s.lastChange.via && "via " + s.lastChange.via].filter(Boolean).join(" · ")),
        line("What changed", s.lastChange?.note), line("Themes", s.themes.join(", ")), line("Screen sizes", s.devices.join(", ")), line("Tokens", String(s.tokens)),
        line("Components", s.components.length ? `${s.components.length}: ${s.components.join(", ")}` : "None yet"), line("Used by", count(s.usedBy, "file")))),
      ...s.notes.map((n) => h("p", { class: "note warn" }, n)), error,
      h("div", { class: "buttons" }, s.id !== "plain" && h("a", { class: "button", id: "download-system", href: `/api/system/export?id=${encodeURIComponent(s.id)}`, download: `${s.id}.zip`, title: "Every file of this design system in one zip: to hand to someone, or to add to another Claudesign" }, "Download as a zip"),
        !s.builtIn && h("button", { type: "button", id: "remove-system", title: s.usedBy ? "Delete it from Claudesign: files use it, and Claudesign asks first" : "Delete it from Claudesign: its files are set aside, not destroyed", onclick: remove }, "Delete"),
        h("button", { type: "submit", class: "primary" }, "Close"))));
    dialog.showModal();
  }

  // ── Settings (Shell S3, settings.js): the files folder, the accounts, the models (step 3.2: the Models page and its model
  // dialog moved into Settings ▸ Models, settings-models.js). The Claude account and the folder, both at the sidebar's foot,
  // open it. The foot's Claude row follows the model state (model-state.js) in place, with no redraw (L1; S3-B2): it no longer
  // reads /api/claude once at load. The state is begun here, where the foot is (one's own computer);
  // start() does nothing when it has begun already.
  const loadPlace = async () => { view.place = view.place || await deps.getJson("/api/place").catch(() => null); render(); return view.place; };
  const settings = initSettings({ h, dialog, post, refusal, notify, getJson: deps.getJson, me: deps.me, byPointer: () => byPointer, place: () => view.place, loadPlace, modelsChanged: deps.modelsChanged,
    drafts: deps.drafts, saveFiles: deps.saveFiles });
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
    if (to === "here") return action === "check-again" ? checkNow({ network: true }) : action === "stop" && typeof stop === "function" ? stop() : null;
    if (to === "accounts:claude-code") return settings.open({ tab: "accounts", row: "claude" });
    // Without ChatGPT Sites on this server there is no ChatGPT row: Settings ▸ Models, at the model (brief §3).
    // Not known yet (no state read): Accounts, where its slot is decided on the first answer.
    if (to === "accounts:chatgpt") { const site = chatgptSite(); return site ? settings.open({ tab: "accounts", row: "chatgpt" }) : site === null ? settings.open({ tab: "accounts" }) : settings.open({ tab: "models", models: { model } }); }
    if (to === "models") return settings.open({ tab: "models", models: { model, chatgpt: action === "sign-in-chatgpt" } });
    if (to !== null) deps.log?.("action with no place", `${action}: ${to}`);
    return null;
  }
  // Claudesign's first run (first-run.js): it shows only where the server says it is due (the export's BAKER_FIRST_RUN).
  // Step 3's Claude row is Settings' own (mountClaudeRow), passed only once Settings gives it.
  if (!deps.me().signedIn) { startModelState(); loadPlace().then((place) => initFirstRun({ h, place, post, notify, projects: deps.projects, systems: deps.systems, rootFolder: deps.rootFolder,
    startEmpty: deps.startEmpty, addSystem, me: deps.me, claudeRow: typeof settings?.mountClaudeRow === "function" ? settings.mountClaudeRow : undefined })); }

  /** A design system's summary, with Remove: asked for from its own page. */
  async function systemDetails(id) {
    if (!view.systemList) view.systemList = await deps.getJson("/api/systems").then((r) => r.systems, () => []);
    const s = view.systemList.find((x) => x.id === id);
    if (s) showSystem(s);
  }

  const TEXT_FILE = /\.(md|txt|json|css|js|html|ts|svg)$/i;
  /** The files of a chosen folder, as the server takes them. Hidden files and very large ones are left behind here already. */
  async function folderFiles(list) {
    const out = []; let total = 0;
    for (const file of list) {
      const rel = file.webkitRelativePath || file.name;
      if (rel.split("/").some((seg) => seg.startsWith(".") || seg === "node_modules") || file.size > 6 * 1024 * 1024) continue;
      total += file.size;
      if (out.length >= 4200 || total > 30 * 1024 * 1024) throw new Error("the folder is too large to be a design system (more than 4,200 files or 30 MB)");
      if (TEXT_FILE.test(rel)) out.push({ path: rel, text: await file.text() });
      else { const bytes = new Uint8Array(await file.arrayBuffer()); let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); out.push({ path: rel, base64: btoa(bin) }); }
    }
    return out;
  }
  /** then: called with the added system's data once it is added (the first run); a press passes its event, which is ignored. */
  function addSystem(then) {
    const error = h("p", { class: "error", hidden: true });
    const say = (why) => { error.textContent = why; error.hidden = !why; };
    const added = async (data) => {
      dialog.close();
      await deps.systemsChanged(); await loadSystems();
      notify(`“${data.name}” was added. ${data.notes.length ? count(data.notes.length, "note") + ": " + data.notes[0] : "New files can use it now."}`);
      if (typeof then === "function") then(data);
    };
    const folder = h("input", { type: "file", id: "system-folder", webkitdirectory: true, multiple: true, hidden: true, "aria-label": "A design system's folder" });
    folder.addEventListener("change", () => whileBusy(dialog.querySelector(".buttons.start button"), async () => {
      say("");
      try {
        const files = await folderFiles(folder.files);
        if (!files.length) return say("That folder has no files Claudesign can read.");
        const r = await call("/api/system/import", { files });
        r.why ? say(`It could not be added: ${r.why}`) : await added(r.data);
      } catch (e) { say(`It could not be added: ${e.message}`); }
      folder.value = "";
    }, "Adding…"));
    const zipFile = h("input", { type: "file", id: "system-zip", accept: ".zip,application/zip", hidden: true, "aria-label": "A design system's zip file" });
    zipFile.addEventListener("change", () => whileBusy(dialog.querySelector("#choose-zip"), async () => {
      say("");
      const file = zipFile.files[0];
      zipFile.value = "";
      if (!file) return;
      if (file.size > 30 * 1024 * 1024) return say("That zip is too large to be a design system (more than 30 MB).");
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      const r = await call("/api/system/import-zip", { zip: btoa(bin) });
      r.why ? say(`It could not be added: ${r.why}`) : await added(r.data);
    }, "Adding…"));
    // Two ways to start: from scratch, or from a design system kept as a Claude artifact.
    const link = h("input", { type: "url", id: "system-artifact", "aria-label": "Link to the Claude artifact", placeholder: "https://claude.ai/artifact/…", spellcheck: "false", maxlength: "400" });
    const linkField = h("label", { class: "field", hidden: true }, h("span", {}, "Link"), link);
    const way = (value, title, text, checked) => h("label", { class: "way" }, h("input", { type: "radio", name: "system-way", value, checked, onchange: () => { linkField.hidden = value !== "artifact"; say(""); if (value === "artifact") link.focus(); } }), h("span", {}, h("strong", {}, title), h("small", {}, text)));
    const fromArtifact = async () => {
      // The link as the address bar has it: its key and the part after # are not part of the address, and are never kept.
      let url = link.value.trim(); try { const u = new URL(url); url = u.origin + u.pathname; } catch {}
      if (!/^https:\/\/claude\.ai\/(?:code\/)?artifact\/[A-Za-z0-9-]{6,80}$/.test(url)) { link.focus(); return say("That is not the link of a Claude artifact. Copy it from the artifact's page."); }
      const made = await call("/api/system/create", { name: name.value.trim(), kind: "artifact", css: "", url });
      if (made.why) return say(`It could not be added: ${made.why}`);
      const id = made.data.created, pull = await call("/api/system/pull", { id });
      await deps.systemsChanged(); await loadSystems();
      if (pull.why) { dialog.close(); notify(`“${made.data.name}” is linked to the artifact, but its files could not be fetched: ${pull.why}. Open it and use Update from artifact.`); return; }
      say("A Terminal window opened with Claude Code. Approve saving the files there when it asks; the design system opens here when it is done.");
      for (let i = 0; i < 300 && dialog.open; i++) {
        await new Promise((done) => setTimeout(done, 2500));
        const now = await deps.getJson(`/api/system?id=${encodeURIComponent(id)}`).catch(() => null);
        if (now?.source?.pulledAt) { dialog.close(); await deps.systemsChanged(); await loadSystems(); notify(`“${now.name}” was added from its Claude artifact. It follows the artifact: make a copy to change it in Claudesign.`);
          if (typeof then === "function") return then({ created: id, name: now.name }); // the first run goes on with it, and stays in front
          return deps.openSystem(id); }
      }
    };
    const name = h("input", { type: "text", "aria-label": "Design system name", maxlength: "80", placeholder: "Name" });
    const sheets = h("input", { type: "file", id: "system-css", accept: ".css,text/css", multiple: true, "aria-label": "Stylesheets" });
    const create = (e) => { e.preventDefault(); return whileBusy(e.currentTarget.querySelector('button[type="submit"]'), () => createNow(), "Creating…"); };
    const createNow = async () => {
      say("");
      if (!name.value.trim()) { name.focus(); return say("Give it a name."); }
      if (dialog.querySelector('input[name="system-way"]:checked')?.value === "artifact") return fromArtifact();
      const css = (await Promise.all([...sheets.files].map((f) => f.text()))).join("\n");
      if (css.length > 2 * 1024 * 1024) return say("Those stylesheets are too large (more than 2 MB together).");
      const r = await call("/api/system/create", { name: name.value.trim(), kind: css.trim() ? "css" : "empty", css });
      r.why ? say(`It could not be added: ${r.why}`) : await added(r.data);
    };
    dialog.replaceChildren(h("form", { method: "dialog", onsubmit: create }, h("h2", {}, "New design system"),
      h("label", { class: "field" }, h("span", {}, "Name"), name),
      h("div", { class: "ways", role: "radiogroup", "aria-label": "How to start" },
        way("scratch", "Start from scratch", "A small set of tokens to replace, then your own components.", true),
        way("artifact", "From a Claude artifact", "A design system kept as a Claude artifact. It follows the artifact; a copy of it can be changed here.", false)),
      linkField,
      h("details", { class: "more-ways" }, h("summary", {}, "Other ways to start"),
        h("p", { class: "hint" }, "From its files, in the layout of Claude's Design System artifact: the folder that holds “project”, or a zip of it."),
        h("div", { class: "buttons start" }, h("button", { type: "button", onclick: () => folder.click() }, icon("folder"), "Choose folder…"), h("button", { type: "button", id: "choose-zip", onclick: () => zipFile.click() }, icon("file"), "Choose zip…"), folder, zipFile),
        h("label", { class: "field" }, h("span", {}, "From a stylesheet"), sheets),
        h("p", { class: "hint" }, "With a stylesheet and Start from scratch, the colours and lengths it declares on its root become the tokens.")),
      error, h("div", { class: "buttons" }, h("button", { type: "button", onclick: () => dialog.close() }, "Cancel"), h("button", { type: "submit", class: "primary" }, "Create"))));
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
  /** What was left out of the zip, in the designer's words (N3, N4): which screens and why, then how many other items. */
  function leftOutSaid(left = {}) {
    const said = [], screens = Array.isArray(left.screens) ? left.screens : [];
    const why = { code: ["it could run code", "they could run code"], size: ["it is larger than 2 MB", "they are larger than 2 MB"], page: ["it is on none of the file's pages", "they are on none of the file's pages"], unread: ["Claudesign could not read it", "Claudesign could not read them"] };
    for (const reason of ["code", "size", "page", "unread", "name"]) {
      const these = screens.filter((s) => s?.reason === reason), n = these.length;
      if (!n) continue;
      const head = `${n} ${n === 1 ? "screen was" : "screens were"} left out because`;
      if (reason === "name") { said.push(`${head} Claudesign could not read ${n === 1 ? "its name" : "their names"}.`); continue; } // no name: it would be a path (W1)
      const names = these.map((s) => s.name).filter(Boolean), shown = names.slice(0, 3), more = n - shown.length;
      said.push(`${head} ${why[reason][n === 1 ? 0 : 1]}${shown.length ? `: ${shown.join(", ")}${more ? ` and ${more} more` : ""}` : ""}.`);
    }
    const other = Number(left.other) || 0;
    if (other) said.push(other === 1 ? "1 other item in the zip is not part of a Claudesign file and was left out." : `${other} other items in the zip are not part of a Claudesign file and were left out.`);
    return said;
  }
  /** The file is in the list: open it in a tab, then say what there is to say (nothing, when it all came in as it was). */
  async function opened(made, before = []) {
    await deps.open(made.created);
    const said = [...before, ...leftOutSaid(made.leftOut)];
    if (said.length) notify(said.join(" "));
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
    dialog.addEventListener("close", () => {
      dialog.removeEventListener("cancel", cancel); dialog.removeEventListener("keydown", keyed); dialog.removeEventListener("pointerdown", pressed); dialog.removeAttribute("aria-labelledby"); delete dialog.dataset.ring;
      if (done) return;
      notify([n2, ...leftOutSaid(made.leftOut)].join(" ")); // left for now, in the list and not opened
      root.querySelector("#import-file")?.focus();
    }, { once: true });
    dialog.showModal();
    dialog.querySelector('input[name="import-system"]:checked')?.focus();
  }

  // The drop. Only a drag from outside the page (Files); a card's own drag is the pointer's, not HTML drag-and-drop. The ring
  // and the pill are one fixed layer over the main column: they take no room, and nothing under them moves (L1). Anywhere a
  // zip is not taken (the editor included), the pointer says so and the drop is held, so the window never opens what was dropped.
  const ring = h("span", { class: "ring" }), pill = h("span", { class: "pill" });
  const dropLayer = h("div", { class: "import-drop", "aria-hidden": "true" }, ring, pill);
  let dropDepth = 0, dropMark = null;
  /** What a drag over this element would do: null (not taken here), { readOnly }, or { project, sub, el? }. */
  function dropAt(target) {
    if (document.body.dataset.view !== "dashboard" || !(target instanceof Element) || !root.contains(target)) return null;
    const at = importHere();
    if (!at || !target.closest(".dash-main, .pick-bar")) return null;
    if (at.readOnly) return at;
    const el = target.closest("[data-drop]"), d = el && drops.get(el);
    if (d) { const project = deps.projects().find((p) => p.id === d.project); return project?.readOnly ? { readOnly: true } : project ? { project, sub: d.place ?? null, el } : null; }
    return target.closest("header") ? null : at;
  }
  function placeDropLayer() {
    const main = root.querySelector(".dash-main");
    if (!main) return;
    if (!dropLayer.isConnected) document.body.append(dropLayer);
    const r = viewRect(main), z = zoomOf(dropLayer); // the layer is drawn at the interface's zoom; the column's box is in the window's pixels
    Object.assign(dropLayer.style, { left: `${r.left / z + 8}px`, top: `${r.top / z + 8}px`, width: `${r.width / z - 16}px`, height: `${r.height / z - 16}px` });
  }
  function showDrop(t) {
    const mark = t?.el || null;
    if (dropMark !== mark) { dropMark?.classList.remove("drop"); dropMark = mark; mark?.classList.add("drop"); }
    if (!t) return dropLayer.classList.remove("on");
    if (!dropLayer.classList.contains("on")) placeDropLayer();
    dropLayer.classList.toggle("no-ring", !!t.readOnly || !!t.el);
    pill.textContent = t.readOnly ? "You can only view this folder, so nothing can be imported here." : `Drop to import into ${placeName(t.project, t.sub)}`;
    dropLayer.classList.add("on");
  }
  const fileDrag = (e) => !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes("Files");
  addEventListener("dragenter", (e) => { if (fileDrag(e)) dropDepth++; });
  addEventListener("dragleave", (e) => { if (fileDrag(e) && --dropDepth <= 0) { dropDepth = 0; showDrop(null); } }); // the drag left the window
  addEventListener("dragend", () => { dropDepth = 0; showDrop(null); });
  addEventListener("resize", () => { if (dropLayer.classList.contains("on")) placeDropLayer(); });
  addEventListener("dragover", (e) => {
    if (!fileDrag(e)) return;
    const t = dropAt(e.target);
    showDrop(t);
    if (e.defaultPrevented) return; // a place with a drop of its own (the prompt's attach)
    e.preventDefault();
    e.dataTransfer.dropEffect = t && !t.readOnly ? "copy" : "none";
  });
  addEventListener("drop", (e) => {
    if (!fileDrag(e)) return;
    dropDepth = 0;
    const t = dropAt(e.target);
    showDrop(null);
    if (e.defaultPrevented) return;
    e.preventDefault();
    if (!t || t.readOnly) return; // the pill said why
    if (importing) return notify(`Wait for ${quoted(importing.name)} to finish importing.`);
    // In this order: one item, not a folder, then (takeZip) a .zip and not too large.
    const items = [...(e.dataTransfer.items || [])].filter((i) => i.kind === "file"), files = [...(e.dataTransfer.files || [])];
    if (items.length > 1 || files.length > 1) return notify("Import one .zip at a time.");
    const file = files[0], entry = items[0]?.webkitGetAsEntry?.();
    if (!file) return;
    if (entry?.isDirectory || (!file.type && !file.size && !/\.[^./]+$/.test(file.name))) return notify(`${quoted(file.name)} is a folder. Import takes a Claudesign file's .zip.`);
    takeZip(file, t);
  });

  function trashRow(item) {
    const from = item.kind === "flow" ? `File · from ${deps.projects().find((p) => p.id === item.from.split("/")[0])?.name || item.from.split("/")[0]}` : "Folder";
    return h("div", { class: "file-row trash", "data-trash": item.id }, h("span", { class: "name" }, item.title), h("span", {}, from),
      h("span", {}, item.deletedAt ? `Deleted ${ago(item.deletedAt)}` : ""), h("button", { type: "button", onclick: (e) => restore(item, e.currentTarget) }, "Restore"));
  }

  /** Draw the page again. The new-file box is made anew each time, so what it held is put back: the text is kept in
   *  `start`; the focus and the caret are kept here. Without this a redraw a moment after the page opens (the models and
   *  the folders arriving) took the focus from the box while the request was being typed or pasted, and Enter did nothing. */
  function render() {
    const was = document.activeElement, held = was && was.id === "start-text" && root.contains(was) ? [was.selectionStart, was.selectionEnd, was.scrollTop] : null;
    draw();
    markPicked();
    importHeld?.take(); // a file coming in: the new Import… is busy as the one it replaces
    const box = held && root.querySelector("#start-text");
    if (box) { box.focus({ preventScroll: true }); try { box.setSelectionRange(held[0], held[1]); } catch {} box.scrollTop = held[2]; }
  }
  // The search field is made once and stays in the page across redraws, with the side bar that holds it: a field made anew on
  // each key lost its caret (Chrome typed backwards, WebKit kept the last letter, composition broke). Its value follows view.query.
  let searchField = null;
  function draw() {
    closeMenu();
    for (const t of thumbs) t.dispose();
    thumbs = [];
    near.disconnect();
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
      empty = view.systemList ? "No design system yet." : "Loading…";
    } else if (view.trash && !q) {
      crumbs = [h("span", { class: "here" }, "Trash")];
      items = (view.trashed || []).map(trashRow);
      empty = view.trashed ? "The Trash is empty." : "Loading…";
    } else if (q) {
      crumbs = [h("span", { class: "here" }, `Search: ${view.query.trim()}`)];
      items = everything.filter((f) => `${f.title} ${f.name} ${f.project.name}`.toLowerCase().includes(q)).map(fileCard);
      empty = "No file matches.";
    } else if (view.recents) {
      crumbs = [h("span", { class: "here" }, "Recents")];
      items = deps.recents().map((ref) => everything.find((f) => f.ref === ref)).filter(Boolean).map(fileCard);
      empty = "Files you open will be listed here.";
    } else if (folder) {
      const trail = [...(folder.root ? [] : [{ name: folder.name, go: { folder: folder.id } }]), ...pathOf(folder, view.sub).map((x) => ({ name: x.name, go: { folder: folder.id, sub: x.id } }))];
      crumbs = [h("button", { onclick: () => show({ folder: null }) }, "Files"), ...trail.flatMap((step, i) => [h("span", { class: "sep" }, "/"),
        i === trail.length - 1 ? h("span", { class: "here" }, step.name) : dropTarget(h("button", { onclick: () => show(step.go) }, step.name), folder, step.go.sub ?? null, step.name)])];
      items = [...subsOf(folder, view.sub).map((x) => subCard(x, folder)), ...flowsOf(folder).filter((f) => (f.folder ?? null) === view.sub).map(fileCard)];
      empty = folder.readOnly ? "No files here yet." : "No files yet. Start one with New file.";
    } else {
      crumbs = [h("span", { class: "here" }, "Files")];
      items = [...projects.filter((p) => !p.root).map(folderCard), ...(top ? [...subsOf(top, null).map((x) => subCard(x, top)), ...flowsOf(top).filter((f) => (f.folder ?? null) === null).map(fileCard)] : [])];
      empty = "Nothing here yet. Start with New file.";
    }

    if (!searchField) {
      searchField = h("input", { type: "search", placeholder: "Search", "aria-label": "Search files", title: "Search files by name, in every folder" });
      searchField.addEventListener("input", () => { view.query = searchField.value; render(); });
    }
    const search = searchField;
    if (search.value !== view.query) search.value = view.query;
    // Everything but the field is replaced around it: removing it, even to put it back, would take its focus and caret.
    const place = (side, main) => {
      const kept = search.parentNode;
      if (!kept || kept.parentNode !== root) { side.prepend(search); return root.replaceChildren(side, main); }
      while (search.previousSibling) search.previousSibling.remove();
      while (search.nextSibling) search.nextSibling.remove();
      kept.append(...side.childNodes);
      for (const c of [...root.children]) if (c !== kept) c.remove();
      root.append(main);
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
          ...(view.systems && !q ? [h("button", { id: "add-system", class: "primary", disabled: !deps.me().admin, title: !deps.me().admin ? "Only an administrator can add a design system" : "Add a design system: from a folder, from a stylesheet, or empty", onclick: addSystem }, icon("plus", { size: 14 }), "Add design system")] : [
          h("button", { id: "new-file", class: "primary", title: "New file: from a request, or empty", onclick: () => deps.newFile(folder && !folder.readOnly ? folder.id : null) }, icon("plus", { size: 14 }), "New file"),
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
          view.trash && !q && (view.trashed || []).length > 0 && h("button", { id: "empty-trash", title: "Delete everything in the Trash for good", onclick: emptyTrash }, icon("trash"), "Empty Trash"),
          h("div", { class: "segmented icons", role: "radiogroup", "aria-label": "Layout" }, layout("grid", "Grid"), layout("list", "List"))])),
        page ? page : items.length ? listing(items, (view.layout === "list" && !(view.systems && !q)) || (view.trash && !q), view.trash && !q) : h("p", { class: "empty" }, empty)));
  }

  // The new-file page: say what to design, attach what to work from, and choose where the file is kept, the design system
  // it is built from, its screen size, the model and effort, and how to start (Quick, or Plan first). Every "new file"
  // control opens it. What is typed stays while the page is redrawn.
  const start = { text: "", files: [], system: "", size: "", error: "", folder: null };
  function startBox() {
    const list = deps.projects().filter((p) => !p.readOnly);
    const box = h("textarea", { id: "start-text", rows: "2", maxlength: "4000", "aria-label": "What to design", title: "Enter starts it, Shift+Enter starts a new line", placeholder: "Describe a screen or a flow" });
    box.value = start.text;
    // Files' own folders are offered as "Files / name" (their value is "<Files' id>:<folder id>"), then any folder kept the older way.
    const top = list.find((p) => p.root), inFiles = (parent, trail) => top ? subsOf(top, parent).flatMap((x) => [h("option", { value: `${top.id}:${x.id}` }, [...trail, x.name].join(" / ")), ...inFiles(x.id, [...trail, x.name])]) : [];
    const where = h("select", { id: "start-folder", "aria-label": "Folder", title: "Where the file is kept. Files is the top level, outside any folder." }, h("option", { value: "" }, "Files"), ...inFiles(null, ["Files"]), ...list.filter((p) => !p.root).map((p) => h("option", { value: p.id }, p.name)));
    // Inside a folder: that folder. Otherwise the one last chosen, on this computer; no design system is preferred over another.
    // Started from home: the top level. Started inside a folder: that folder. Either can be changed here.
    where.value = list.some((p) => !p.root && p.id === view.creating?.folder) ? view.creating.folder : top && view.creating?.folder === top.id && view.folder === top.id && view.sub ? `${top.id}:${view.sub}` : "";
    // A folder inside Files is where the dashboard stands while the file is made: the new file is filed there when it is made.
    where.addEventListener("change", () => { const [id, sub] = where.value.split(":"); view.folder = sub ? id : null; view.sub = sub || null; if (view.creating) view.creating.folder = id || null; });
    // The design system the chosen folder builds from, said beside it: several may be in use.
    // The design system is the file's own, chosen here: the one used last, on this computer. Then the screen size, one of that system's.
    const systems = deps.systems(), keptSystem = (() => { try { return localStorage.getItem("baker.system") || ""; } catch { return ""; } })();
    const system = h("select", { id: "start-system", "aria-label": "Design system", title: "The design system this file is built from. The file keeps it wherever it is moved." }, ...systems.map((p) => h("option", { value: p.id }, p.name)));
    system.value = (systems.find((p) => p.id === start.system) || systems.find((p) => p.id === keptSystem) || systems.find((p) => p.id !== "plain") || systems[0] || {}).id || "";
    const size = h("select", { id: "start-size", "aria-label": "Screen size", title: "The screen size the file is designed for" });
    const sizes = async () => {
      const id = system.value; start.system = id;
      const p = id ? await deps.loadProfile(id).catch(() => null) : null;
      if (!p || system.value !== id) return;
      const keep = start.size; // none chosen: the system's first size
      size.replaceChildren(...p.devices.map((d) => h("option", { value: d.id }, `${d.name} · ${d.width} × ${d.height}`)));
      if (p.devices.some((d) => d.id === keep)) size.value = keep;
    };
    system.addEventListener("change", () => { try { localStorage.setItem("baker.system", system.value); } catch {} sizes(); });
    size.addEventListener("change", () => { start.size = size.value; });
    sizes();
    // Where the file goes, by id: the folder chosen, or the top level (made the first time a file is kept there).
    const place = async () => where.value.split(":")[0] || (await deps.rootFolder());
    const leave = () => { start.folder = where.value.split(":")[0] || null; start.text = ""; start.error = ""; start.size = ""; box.value = ""; view.creating = null; };
    // Two ways to start: Quick makes the file at once and talks it through there; Plan first writes a brief to approve. The choice is kept on this computer.
    const way = () => { try { return localStorage.getItem("baker.start") === "plan" ? "plan" : "quick"; } catch { return "quick"; } };
    const go = h("button", { type: "submit", id: "start-send" }, icon("send"), h("span", { class: "sr" }));
    const hint = h("p", { class: "hint", id: "start-hint" });
    // What starting it this way has cost before (spec-cost-estimate.md §4): Quick plans, then builds; Plan first writes the plan.
    const cost = deps.costLine?.(() => ({ what: way() === "plan" ? "plan" : "quick" })) || null;
    const ways = h("div", { class: "ways", id: "start-way", role: "radiogroup", "aria-label": "How to start" },
      ...[["quick", "Quick", "Make the file now and build in its chat. Claudesign asks you as it goes."], ["plan", "Plan first", "Claudesign writes a plan of the screens and their states for you to approve before anything is built."]].map(([id, label, title]) =>
        h("button", { type: "button", role: "radio", "data-way": id, title, onclick: () => { try { localStorage.setItem("baker.start", id); } catch {} sayWay(); } }, label)));
    const sayWay = () => { const w = way(); for (const b of ways.children) b.setAttribute("aria-checked", String(b.dataset.way === w));
      go.title = w === "plan" ? "Plan the screens (Enter)" : "Build it now (Enter)"; go.querySelector(".sr").textContent = w === "plan" ? "Plan the screens" : "Build it now";
      cost?.redraw();
      hint.textContent = w === "plan" ? "Claudesign plans the screens and their states first and shows you the plan. Nothing is built until you approve it." : "Claudesign makes the file and starts building at once. It asks you in the chat when it needs to know more, and you refine from there."; };
    sayWay();
    const files = h("div", { class: "files", id: "start-files" });
    const paint = () => { go.disabled = !box.value.trim();
      files.replaceChildren(...start.files.map((a, i) => h("span", { class: "file" }, a.kind === "image" ? h("img", { src: `data:${a.type};base64,${a.data}`, alt: "" }) : icon("doc"), h("span", { class: "name" }, a.name),
        h("button", { type: "button", "aria-label": `Remove ${a.name}`, title: "Remove", onclick: () => { start.files.splice(i, 1); paint(); } }, icon("close", { size: 12 }))))); };
    const take = async (list) => { await deps.takeFiles(list, start.files); paint(); };
    const pick = h("input", { type: "file", hidden: true, multiple: true, id: "start-file", onchange: (e) => { take([...e.target.files]); e.target.value = ""; } });
    const send = async () => {
      const request = box.value.trim();
      if (!request || !system.value || go.getAttribute("aria-busy") === "true") return;
      const project = await whileBusy(go, place); // the folder it goes in is found or made first: the button is busy meanwhile
      if (!project) return;
      const o = { request, project, profile: system.value, device: size.value, files: start.files.splice(0) }, plan = way() === "plan";
      leave(); render(); // home again under the plan's dialog; a quick start opens the file
      if (plan) deps.startFlow(o); else deps.startQuick(o);
    };
    box.addEventListener("input", () => { start.text = box.value; go.disabled = !box.value.trim(); box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight, 200) + "px"; });
    box.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } });
    box.addEventListener("paste", (e) => { const got = [...(e.clipboardData?.files || [])]; if (got.length) { e.preventDefault(); take(got); } });
    const idea = (label, text) => h("button", { type: "button", class: "starter", onclick: () => { box.value = start.text = text; box.dispatchEvent(new Event("input")); box.focus(); } }, label);
    paint();
    return h("form", { class: "start", id: "start", autocomplete: "off", onsubmit: (e) => { e.preventDefault(); send(); }, onkeydown: (e) => { if (e.key === "Escape" && !e.defaultPrevented) { view.creating = null; render(); } } },
      h("p", { class: "start-top" }, h("button", { type: "button", class: "quiet", id: "start-back", title: "Back to your files (Esc)", onclick: () => { view.creating = null; render(); } }, "← Back")),
      h("h2", {}, "What do you want to design?"),
      start.error ? h("p", { class: "error", id: "start-error" }, start.error) : null,
      h("div", { class: "bar" }, files, box, h("div", { class: "under" },
        h("button", { type: "button", class: "tool", id: "start-attach", title: "Attach a screenshot or notes to work from", "aria-label": "Attach a screenshot or notes", onclick: () => pick.click() }, icon("attach")), pick,
        where, system, size, h("span", { class: "spacer" })),
        h("div", { class: "under", id: "start-run" }, h("span", { class: "start-model", id: "start-model" }, deps.modelPicker?.() || null), h("span", { class: "spacer" }), ways, go)),
      h("div", { id: "start-cost" }, cost),
      h("p", { class: "start-more" }, h("button", { type: "button", class: "quiet", id: "start-empty", title: "One empty screen, named by what you typed, to design by prompt and by hand", onclick: (e) => whileBusy(e.currentTarget, async () => { const name = box.value.trim(), project = await place(); if (!project) return; const o = { name, project, profile: system.value, device: size.value }; if (await deps.startEmpty(o)) leave(); }, "Creating…") }, "Start with an empty screen")),
      h("div", { class: "starters" }, idea("A new flow, every state", "Resetting a password: enter the email, confirm, and the result. Include the empty, loading and error states."),
        idea("Recreate a screenshot", "Recreate the attached screenshot with our components and tokens. Keep its content; fix what breaks our rules."), idea("One screen", "A screen that shows a profile: photo, name, recent activity, and a way to edit it.")),
      hint);
  }

  /** Show the dashboard at a folder, at the root, or on Recents. { models: true } opens Settings ▸ Models over the dashboard as
   *  it is, as openAction("open-models") does. */
  function show(at = {}) {
    if (at.models) { openAction("open-models"); const { models, ...rest } = at; if (!Object.keys(rest).length) return; at = rest; }
    picked.clear(); anchor = null;
    view.creating = at.creating || null;
    view.folder = at.folder ?? null;
    view.sub = at.sub ?? null;
    view.recents = !!at.recents;
    view.trash = !!at.trash;
    view.systems = !!at.systems;
    if (view.systems) { view.systemList = null; loadSystems(); }
    view.query = "";
    if (view.trash) { view.trashed = null; loadTrash(); }
    render();
  }

  /** Back on the dashboard: the page it was on (a folder, Recents, Design systems, Trash), read again. */
  /** New file: its own page, ready to type in, with the folder it was asked from (none: the top level). */
  function startAt(project, more = {}) {
    if (more.text !== undefined) start.text = more.text;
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
  const resume = () => show({ folder: view.folder, sub: view.sub, recents: view.recents, trash: view.trash, systems: view.systems, creating: view.creating }); // the new-file page stays open through a redraw
  /** Rename a file from elsewhere in the app (its tab): the same dialog as on its card. */
  function renameFile(ref) {
    const [id, name] = ref.split("/"), project = deps.projects().find((p) => p.id === id), c = project?.cards.find((x) => x.name === name);
    if (!c) return notify("That file is not in Claudesign's list any more.");
    if (project.readOnly) return notify("You can only view this file.");
    rename({ kind: "file", ref, place: c.folder ?? null, title: c.title || c.name, project });
  }
  return { openAction, show, resume, startAt, render, renameFile, folder: () => view.folder, sub: () => (view.recents || view.trash || view.systems || view.query.trim() ? null : view.sub), systemDetails };
}

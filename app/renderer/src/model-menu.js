// The one model and effort menu: one chip, “{model} · {effort}”, in place of the three selects, on the start page, in a file's chat and in a design
// system's chat. Shell builds it and puts it on the start page; Canvas puts it in the chats (shell-model-menu-api.md).
//
// The menu: the models under each provider's heading, a check on the chosen one; a model that isn't ready is listed, disabled,
// with its state at the row's end (“Needs a key”, “Not connected”) and its reason in the tooltip (F7). Then Effort: Default
// first, then the chosen model's levels. Last, “Add a model…”.
// F3, named departure (coordinator, 2026-12-26): the menu stays open after a model and closes after an effort; the model counts
// as soon as it is pressed, so Esc or a press outside keeps it; a model with no levels closes the menu on its press. While it is
// open the Effort part keeps the height of the longest list among the models listed, so no row moves when it changes (L1).

import { openChipMenu, chip } from "./chip-menu.js";
import { NOT_SET_UP } from "./model-state.js";
import { wordsFor, sayFor } from "./model-words.mjs";

export const MODEL_MENU_WORDS = Object.freeze({ name: "Model and effort", effort: "Effort", byDefault: "Default", add: "Add a model…", none: "Model",
  tip: (kind) => `Which model answers, and how hard it thinks. Remembered for ${kind}.` });
const ROW = 28, HEADING = 24; // a row's height and a heading's, as styles.css draws them in .chip-menu: the Effort part's room is counted in them

/** A model's own name, short where it offers a choice of its own (Claude Code: the choice is its rows). */
const shortName = (m) => (m.variants ? m.name.replace(/\s*\(.*\)\s*$/, "") || m.name : m.name);
const isOff = (m) => NOT_SET_UP.includes(m.status);
/** The variant chosen, as the model takes it: one it doesn't offer is its default (""). */
const variantOf = (m, variant) => (m?.variants?.includes(variant) ? variant : "");
const effortOf = (m, effort) => (m?.efforts?.includes(effort) ? effort : "");

/** What the chip says: { text, name }. The model alone at its default effort, and a model with no levels by its name (W3). */
export function modelWords({ models = [], model, variant, effort }, names) {
  const m = models.find((x) => x.id === model);
  if (!m) return { text: MODEL_MENU_WORDS.none, name: MODEL_MENU_WORDS.name };
  const v = variantOf(m, variant), e = effortOf(m, effort);
  const who = m.variants ? names.variant[v || m.model] || v || m.model || shortName(m) : m.name, how = e ? names.effort[e] || e : "";
  return { text: how ? `${who} · ${how}` : who, name: `${MODEL_MENU_WORDS.name}: ${who}${how ? `, ${how}` : ""}` };
}

/** The menu's rows for what is chosen now. choose({ model, variant, effort }) keeps a choice; add() opens Settings ▸ Models. */
export function modelRows({ models = [], model, variant, effort }, { names, choose, add }) {
  const rows = [], kinds = [];
  for (const m of models) if (!kinds.includes(m.kind)) kinds.push(m.kind);
  const now = models.find((x) => x.id === model), levels = (m) => (m && !isOff(m) && m.efforts?.length ? m.efforts.length + 1 : 0);
  for (const kind of kinds) {
    rows.push({ heading: kind || shortName(models.find((x) => x.kind === kind)) });
    for (const m of models.filter((x) => x.kind === kind)) {
      if (isOff(m)) { const w = wordsFor(m.reason, { name: m.name }); rows.push({ key: m.id, text: shortName(m), note: w?.state || "", disabled: true, title: sayFor(m.reason, { name: m.name }), checked: m.id === model }); continue; } // the choice is kept while it is off (C6)
      const keepEffort = (to) => effortOf(to, effort);
      if (!m.variants) { rows.push({ key: m.id, text: m.name, checked: m.id === model, act: () => { choose({ model: m.id, variant: "", effort: keepEffort(m) }); return levels(m) ? "keep" : undefined; } }); continue; }
      for (const v of [m.model, ...m.variants.filter((x) => x !== m.model)].filter(Boolean)) {
        rows.push({ key: `${m.id}|${v}`, text: names.variant[v] || v, note: v === m.model ? MODEL_MENU_WORDS.byDefault : "", checked: m.id === model && (variantOf(m, variant) || m.model) === v,
          act: () => { choose({ model: m.id, variant: v === m.model ? "" : v, effort: keepEffort(m) }); return levels(m) ? "keep" : undefined; } });
      }
    }
  }
  const most = Math.max(0, ...models.map(levels)), here = levels(now);
  if (most) {
    rows.push({ divider: true });
    if (here) {
      rows.push({ heading: MODEL_MENU_WORDS.effort });
      for (const e of ["", ...now.efforts]) rows.push({ key: `effort|${e}`, text: e ? names.effort[e] || e : MODEL_MENU_WORDS.byDefault, checked: effortOf(now, effort) === e, act: () => { choose({ model: now.id, variant: variantOf(now, variant), effort: e }); } });
    }
    const left = here ? (most - here) * ROW : HEADING + most * ROW; // the room the longest list takes, so nothing below moves (L1)
    if (left) rows.push({ room: left });
  }
  rows.push({ divider: true }, { key: "add", text: MODEL_MENU_WORDS.add, act: () => { add(); } });
  return rows;
}

/**
 * The chip and its menu. Takes:
 *   h, icon        Baker's own (app.js, icons.js);
 *   read()         → { models, model, variant, effort, kind }: what is chosen now, for the kind of request (kind: its words,
 *                  “the whole file”); models as /api/models gives them;
 *   choose(c)      keeps a choice, c = { model, variant, effort } ("" is the default), as the caller remembers it per kind;
 *   add()          opens Settings ▸ Models;
 *   names          { variant: VARIANT, effort: EFFORT }: the words for each variant and level (app.js);
 *   up             open over the chip (a chat), not under it (the start page);
 *   id             the chip's id.
 * Gives back { el, paint, close }: the button to place; paint() redraws its words for what is chosen now (call it when the models
 * or their states change); close() closes its menu if open.
 */
export function modelChip({ h, icon, read, choose, add, names, up = false, id }) {
  let menu = null;
  const rows = () => modelRows(read(), { names, choose: (c) => { choose(c); paint(); }, add: () => { menu?.close(false); add(); } });
  const c = chip({ h, icon }, { id, onOpen: (el) => { menu = openChipMenu({ h, icon }, el, { label: MODEL_MENU_WORDS.name, rows, up, end: true, onClose: () => { menu = null; } }); } });
  const paint = () => { const now = read(), w = modelWords(now, names); c.say(w.text, w.name); c.el.title = MODEL_MENU_WORDS.tip(now.kind || "the whole file"); c.el.classList.add("model-chip"); };
  paint();
  return { el: c.el, paint, close: () => menu?.close(false) };
}

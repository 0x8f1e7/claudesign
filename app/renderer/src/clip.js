// Copy, cut and paste of layers: the rules and the words. app.js reads the clipboard, asks the frames and writes; nothing here touches a screen.
//
// What proves a clip is this Baker's own: Baker never takes markup from the clipboard, because any page or app can put anything there
// (D8, D10). A copy keeps its markup itself, in this window and, for another window of the same browser, in Baker's own local storage
// (its origin only: a screen's frame has none). The clipboard carries the layers' words, and as HTML the same words in one element
// marked with the copy's random id. A paste reads only that id: it names a copy Baker keeps, or none. An id in an attribute, not a
// clipboard type of Baker's own: WebKit writes no custom type to the system's clipboard as such, and an attribute lives through its
// cleaning of HTML. HTML with no such id is somebody else's and gives its words only.

import { tiesOk, dressOk, FILE_WORDS } from "./clip-files.js";
export * from "./clip-files.js"; // a paste into another file: what stays linked, and its words

export const CLIP = "data-baker-clip";
export const WORDS = {
  folder: FILE_WORDS.folder,
  menu: "Press ⌘V to paste what was copied in another window.",
  copyScreen: "Select a layer in the screen to copy it.",
  cutScreen: "Select a layer in the screen to cut it.",
  cutRoot: "The screen’s root can’t be cut.",
  comments: "Leave Comment mode to paste.",
  refused: (why) => `It wasn’t pasted. ${why}`,
  look: (name, screen) => `Some of ${name}’s look came from ${screen}’s own styles, which stay there.`,
  back: (name, page, n = 1) => `${name} ${n > 1 ? "are" : "is"} back on page “${page}”.`,
  again: (name, page, n = 1) => `${name} ${n > 1 ? "were" : "was"} cut again on page “${page}”.`,
  // ux's rulings on the build (features-ux-deltas.md, end of part 2).
  here: "The clipboard didn’t take it, so paste it before you leave this window.",
  full: "Claudesign couldn’t keep this copy for other windows, so paste it in this one.",
  gone: "Claudesign can’t find that copy here. Paste it in the window it was copied in, or copy it again.",
  since: "Press ⌘V to paste: something else may have been copied since.",
  left: "The page changed before the paste finished, so nothing was pasted. Paste it again.",
  cutLeft: "The page changed before the cut finished, so nothing was cut.",
  broke: "The paste didn’t finish, so nothing was changed. Try again.",
  brokeAfter: "The paste may not be complete. ⌘Z takes it back.",
  typed: "What you typed meanwhile wasn’t kept.", // after either, when letters typed after an Enter went with it
  unsent: "The paste didn’t finish. Select the layer you want, then send.", // a Send that waited for it
  elsewhere: "After the paste, your press selected something else. Select the layer you want, then send.",
  cutBroke: "The cut didn’t finish, so nothing was changed. Try again.",
  cutBrokeAfter: "The cut may not be complete. ⌘Z takes it back.",
  pasting: (what) => `Pasting ${what}…`, // the busy chip's
  stayed: (name, page) => `The paste didn’t finish, but its frame “${name}” is still on page “${page}”. Delete it if you don’t need it.`,
  silent: "This screen isn’t answering, so nothing was pasted. Try again.",
  noRoot: "Select a layer in this screen to paste beside it: the screen has several layers at its top.",
  unmeasured: "Claudesign couldn’t measure what was copied. Select a screen or a layer to paste it into.",
  words: "The words didn’t reach the clipboard.",
  long: "The text was long, so only its first 20,000 characters were pasted.",
};
export const TEXT_MAX = 20000; // as a paste into a text on the canvas (frames.js)
const ID = /^[0-9a-z]{24}$/;
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** The HTML form a copy puts on the clipboard: its words only, marked with its id. No markup of the file, no working data (D3, D7). */
export const clipHtml = (id, words) => `<div ${CLIP}="${id}">${String(words).split("\n").map(esc).join("<br>")}</div>`;
/** The id of the copy an HTML form names, or null: it is no copy of Baker's. */
export function clipId(html) {
  const id = new RegExp(`<[a-z][^<>]*\\s${CLIP}="([^"<>]*)"`, "i").exec(String(html || ""))?.[1]?.toLowerCase();
  return id && ID.test(id) ? id : null;
}
/** A kept copy read back from the browser's storage, as plain data, or null when it isn't one, whole: all a paste reads of it is checked
 *  here, so none of it can fail once something is written. */
export function cleanClip(c) {
  if (!c || typeof c !== "object" || !ID.test(c.id) || !Number.isFinite(c.at) || typeof c.file !== "string" || typeof c.words !== "string" || [c.system, c.systemName].some((v) => v !== undefined && typeof v !== "string") || !Array.isArray(c.layers) || !c.layers.length) return null;
  const box = (b, keys) => b === null || (!!b && typeof b === "object" && keys.every((k) => Number.isFinite(b[k]))), texts = ["html", "name", "file", "screen", "layer", "position"];
  return c.layers.every((l) => l && typeof l === "object" && texts.every((k) => typeof l[k] === "string") && Array.isArray(l.styles) && l.styles.every((x) => typeof x === "string") && Array.isArray(l.made)
    && l.made.every((m) => m === null || (!!m && typeof m === "object" && typeof m.of === "string" && !!m.own && typeof m.own === "object")) && tiesOk(l.ties) && dressOk(l.dress) && (l.drawn === undefined || Number.isInteger(l.drawn)) && (l.hid === undefined || typeof l.hid === "boolean") && box(l.look, ["x", "y", "w", "h"]) && box(l.trial, []) && box(l.rect, ["x", "y", "width", "height"])) ? c : null;
}
/** What a paste is of, from what the clipboard holds: "layers" (clip, of this file or another), "folder" (a copy of another files folder),
 *  "gone" (one this Baker doesn't keep, or of another file and kept by an older one, which didn't keep what that takes), "pictures", "svg", "text", or "none". Never the words of a copy of layers when the layers can't be pasted.
 *  read: { html, text, files }; kept(id): the copy of that id, or null; last: the latest copy; after: pasted with ⇧, which in Chrome
 *  gives the words only, so words that are the latest copy's are that copy; own: this window's copy that never reached the clipboard;
 *  place: the files folder open here, as the server marks it (one way): a file at the same address in another folder is another file. */
export function pasteOf({ html = "", text = "", files = [] }, { file, place = "", kept, last = null, after = false, own = null }) {
  const here = (c) => (c.place && place && c.place !== place ? { kind: "folder" } : c.file === file || c.layers.every((l) => l.ties) ? { kind: "layers", clip: c } : { kind: "gone" });
  if (own) return here(own);
  const id = clipId(html), clip = id ? kept(id) : after && !html && !files.length && last && lines(text) === lines(last.words) ? last : null;
  if (id || clip) return clip ? here(clip) : { kind: "gone" };
  if (files.length) return { kind: "pictures" };
  if (/^\s*<svg[\s>]/i.test(text)) return { kind: "svg" };
  return text.trim() ? { kind: "text" } : { kind: "none" };
}
const lines = (t) => String(t).replace(/\r\n?/g, "\n").trim();

/** Where a paste goes for one selected layer (§3.1): "into" it, last, or "after" it. root: the screen's top layer; self: the copied layer
 *  itself, or a copy just pasted; free: empty and positioned (the frame's answer). A control that holds only texts, icons and
 *  pictures is never gone into, as a drag doesn't enter it (CF2). */
export const placeFor = ({ holdsNone, isText, instance, self, root, layers, plainControl, free }) =>
  holdsNone || isText || instance || self ? "after" : root ? "into" : plainControl ? "after" : layers || free ? "into" : "after";

/** Where layers go in a parent that places what it holds absolutely: at the left and top each had, moved together to its centre when
 *  none of them would be seen in it. boxes: { x, y, w, h } or null (never measured); room: its size (pw, ph). → [{ x, y }]. */
export function landTogether(boxes, room) {
  const had = boxes.filter(Boolean);
  if (!had.length) return boxes.map(() => ({ x: 0, y: 0 }));
  const l = Math.min(...had.map((b) => b.x)), t = Math.min(...had.map((b) => b.y)), r = Math.max(...had.map((b) => b.x + b.w)), b = Math.max(...had.map((q) => q.y + q.h));
  const seen = r > 0 && b > 0 && l < room.pw && t < room.ph;
  const dx = seen ? 0 : Math.round((room.pw - (r - l)) / 2 - l), dy = seen ? 0 : Math.round((room.ph - (b - t)) / 2 - t);
  return boxes.map((q) => (q ? { x: q.x + dx, y: q.y + dy } : { x: 0, y: 0 }));
}
/** The box of a text not drawn yet, near enough to centre it: 8 px a character, 20 px a line. */
export function textBox(text, max = 360) {
  const rows = String(text).split("\n"), w = Math.min(max, Math.max(1, ...rows.map((r) => [...r].length)) * 8);
  return { w, h: 20 * rows.reduce((n, r) => n + Math.max(1, Math.ceil(([...r].length * 8) / max)), 0) };
}

/** The frame a paste with nothing selected makes: the size of what is pasted, at least 40 and at most 4,000 px a side (a frame's own limits),
 *  and where each layer is in it: as they were to each other on their screen, those of another screen under them. Null: one was never
 *  measured. layers: { file, rect }. → { w, h, at: [{ x, y }] }. */
export function frameAround(layers) {
  if (layers.some((l) => !l.rect)) return null;
  const at = [], side = (n) => Math.max(40, Math.min(4000, Math.ceil(n)));
  let w = 0, h = 0;
  for (const file of new Set(layers.map((l) => l.file))) {
    const all = layers.map((l, i) => [l.rect, i]).filter(([, i]) => layers[i].file === file), x = Math.min(...all.map(([r]) => r.x)), y = Math.min(...all.map(([r]) => r.y)), top = h;
    for (const [r, i] of all) { at[i] = { x: Math.round(r.x - x), y: Math.round(top + r.y - y) }; w = Math.max(w, r.x - x + r.width); h = Math.max(h, top + r.y - y + r.height); }
  }
  return { w: side(w), h: side(h), at };
}

// ── A copied layer's ids in the screen it goes into ──
const POINTS = ["for", "headers", "list", "form", "itemref", "popovertarget", "commandfor", "aria-labelledby", "aria-describedby", "aria-controls", "aria-owns", "aria-flowto", "aria-activedescendant", "aria-details", "aria-errormessage"];
const every = (nodes) => nodes.flatMap((n) => [n, ...n.querySelectorAll("*")]);
const reg = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** One value of an attribute that may name an id, with the ids in `to` (old → new) named by their new ones. */
function pointed(name, value, to) {
  if (POINTS.includes(name)) return value.split(/(\s+)/).map((w) => to.get(w) ?? w).join("");
  if (/(^|:)href$/.test(name)) return value[0] === "#" && to.has(value.slice(1)) ? `#${to.get(value.slice(1))}` : value;
  return value.replace(/url\(\s*(["']?)#([^"')\s]+)\1\s*\)/g, (all, q, id) => (to.has(id) ? `url(${q}#${to.get(id)}${q})` : all));
}
/** Every id of these elements that the screen has already is given a new one, any other is kept (D4); what points at a renewed one inside
 *  them points at the new one: their attributes, an instance's own changes, and their own <style>. An `id` nothing in them points at is
 *  taken away, as ⌘D does. layers, ids: what the screen has, added to; name(): a new layer id. layer: the attribute; overrides: an
 *  instance's. Written on the elements given only. */
export function renewIds(nodes, { layers, ids, name, layer, overrides }) {
  const all = every(nodes), newLayers = new Map(), newIds = new Map(), left = new Set();
  for (const n of all) {
    const id = n.getAttribute(layer);
    if (id && layers.has(id)) { let next; do next = name(); while (layers.has(next)); newLayers.set(id, next); n.setAttribute(layer, next); layers.add(next); } else if (id) layers.add(id);
  }
  const text = all.map((n) => `${[...n.attributes].filter((a) => a.name !== "id").map((a) => a.value).join(" ")} ${n.localName === "style" ? n.textContent : ""}`).join(" ");
  const own = new Set(all.map((n) => n.getAttribute("id")).filter(Boolean));
  for (const id of own) {
    if (!ids.has(id)) continue;
    if (!new RegExp(`(^|[\\s#"'])${reg(id)}($|[\\s"')\\],:{.>+~\\\\])`).test(text)) { left.add(id); continue; }
    let i = 2; while (ids.has(`${id}-${i}`) || own.has(`${id}-${i}`)) i++;
    newIds.set(id, `${id}-${i}`);
  }
  for (const n of all) {
    const id = n.getAttribute("id");
    if (id && left.has(id)) n.removeAttribute("id"); else if (id && newIds.has(id)) n.setAttribute("id", newIds.get(id));
    if (id && n.hasAttribute("id")) ids.add(n.getAttribute("id"));
  }
  if (!newIds.size && !newLayers.size) return;
  for (const n of all) {
    if (newIds.size) for (const a of [...n.attributes]) {
      if (a.name === "id" || a.name === overrides) continue;
      const v = pointed(a.name, a.value, newIds);
      if (v !== a.value) n.setAttribute(a.name, v);
    }
    const kept = newIds.size && n.getAttribute(overrides);
    if (kept) try {
      const o = JSON.parse(kept);
      for (const part of Object.values(o)) for (const box of [part?.attrs, part?.style]) for (const [k, v] of Object.entries(box && typeof box === "object" ? box : {})) if (typeof v === "string") box[k] = pointed(k, v, newIds);
      if (JSON.stringify(o) !== JSON.stringify(JSON.parse(kept))) n.setAttribute(overrides, JSON.stringify(o));
    } catch {} // not Baker's to mend: the round check says what it is
    if (n.localName === "style") {
      let css = n.textContent;
      for (const [a, b] of newLayers) css = css.replace(new RegExp(`(\\[${layer}=["']?)${reg(a)}(["']?\\])`, "g"), `$1${b}$2`);
      for (const [a, b] of newIds) css = css.replace(new RegExp(`#${reg(a)}(?![\\w-])`, "g"), `#${b}`);
      if (css !== n.textContent) n.textContent = css;
    }
  }
}

/** The selectors a stylesheet's text writes rules for, those in @media and the like included. Read from the text: a screen's document is
 *  inert and gives no rules. */
export function selectorsOf(css) {
  const out = [], text = String(css).replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [, head] of text.matchAll(/([^{};]*)\{/g)) { const s = head.trim(); if (s && s[0] !== "@" && !/^(from|to|[\d.]+%)(\s*,\s*(from|to|[\d.]+%))*$/i.test(s)) out.push(s); }
  return out;
}
/** Whether a stylesheet's text has a rule for this layer or something in it, its state (:hover) aside. */
export function styles(css, el) {
  return selectorsOf(css).some((s) => {
    const still = s.replace(/::[\w-]+(\([^)]*\))?/g, "").replace(/:(hover|active|focus|focus-visible|focus-within|visited|link|target|checked|disabled|enabled)\b/g, "").split(",").map((x) => x.trim()).filter((x) => x && !/^(html|body|:root|\*)$/i.test(x) && !/[>+~]$/.test(x)).join(", ");
    try { return !!still && (el.matches(still) || !!el.querySelector(still)); } catch { return false; }
  });
}

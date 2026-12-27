// Baker's own icons (UX-3). Drawn for Baker: no icon package is installed, and Baker's chrome
// belongs to no design system. One manner throughout: a 16 × 16 box, 1.5px strokes with round
// ends and joins, no fill, drawn in the current text colour. A few shapes are solid on purpose
// (the dots of "more", the dark half of "both themes") and say so with fill="currentColor".
//
// An icon is decoration next to a label, or the label itself. As the label it must be given a
// name: icon("trash", { label: "Delete" }) is announced; icon("trash") is hidden from a reader.

import { HUGE } from "./icons-huge.js";
// Most icons are Hugeicons (stroke, rounded), copied into icons-huge.js: one family, drawn on a 24 × 24 box. The ones
// below are Baker's own: what Hugeicons has no fitting icon for (padding, margin, gap, radius, stretch), and the
// solid square of Stop. An icon Baker names is looked up there first, then here.
const OWN_FIRST = new Set(["stop", "minus", "share"]);
const solid = 'fill="currentColor" stroke="none"';
const rects = (...list) => list.map(([x, y, w, h, r = 0.75]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}"/>`).join("");
const filled = (box) => rects(box).replace("/>", ' fill="currentColor"/>');
const FOLDER = "M1.75 4.25a1 1 0 0 1 1-1h3.1l1.4 1.5h6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z";

export const ICONS = {
  // ── Places and files
  recents: '<circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/>',
  folder: `<path d="${FOLDER}"/>`,
  // A folder only viewed (shell-start-empty-folders-spec.md §16, state 9): ux's drawing of 2026-12-26, in Baker's own manner (16 units).
  lock: '<rect x="3.5" y="7.5" width="9" height="6" rx="1.5"/><path d="M5.5 7.5V5.5a2.5 2.5 0 0 1 5 0v2"/>',
  file: '<path d="M4 1.75h5l3.25 3.25v8.25a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2.75a1 1 0 0 1 1-1z"/><path d="M9 1.75V5h3.25"/>',
  trash: '<path d="M2.5 4.25h11M6 4.25V2.75h4v1.5M3.75 4.25l.6 8.6a1 1 0 0 0 1 .9h5.3a1 1 0 0 0 1-.9l.6-8.6M6.5 7v4M9.5 7v4"/>',
  search: '<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25l3.25 3.25"/>',
  grid: rects([2.25, 2.25, 4.5, 4.5, 1], [9.25, 2.25, 4.5, 4.5, 1], [2.25, 9.25, 4.5, 4.5, 1], [9.25, 9.25, 4.5, 4.5, 1]),
  list: '<path d="M2.5 4h11M2.5 8h11M2.5 12h11"/>',
  // ── Small controls
  plus: '<path d="M8 3v10M3 8h10"/>',
  close: '<path d="M4 4l8 8M12 4l-8 8"/>',
  more: `<circle cx="3.5" cy="8" r="1.15" ${solid}/><circle cx="8" cy="8" r="1.15" ${solid}/><circle cx="12.5" cy="8" r="1.15" ${solid}/>`,
  help: `<circle cx="8" cy="8" r="6.25"/><path d="M6.2 6.3a1.85 1.85 0 1 1 2.75 1.6c-.6.35-.95.75-.95 1.35"/><circle cx="8" cy="11.35" r="0.7" ${solid}/>`,
  "chevron-right": '<path d="M6 3.5L10.5 8 6 12.5"/>',
  "chevron-left": '<path d="M10 3.5L5.5 8 10 12.5"/>',
  expand: '<path d="M9.5 2.5h4v4M13.5 2.5L9 7M6.5 13.5h-4v-4M2.5 13.5L7 9"/>',
  download: '<path d="M8 2.5v7.5M4.75 6.75L8 10l3.25-3.25M2.5 11.5v1a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1"/>',
  "chevron-down": '<path d="M3.5 6L8 10.5 12.5 6"/>',
  // ── What a card's menu does
  open: '<path d="M6.5 3.25H3.75a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V9.5M9 2.75h4.25V7M13.25 2.75L7.5 8.5"/>',
  rename: '<path d="M10.6 2.9l2.5 2.5-7.6 7.6-3 .5.5-3zM9.25 4.25l2.5 2.5"/>',
  move: `<path d="${FOLDER}"/><path d="M5.75 9h4.25M8.5 7.25L10.25 9 8.5 10.75"/>`,
  restore: '<path d="M2.75 8a5.25 5.25 0 1 0 1.6-3.75M2.5 2.25v2.9h2.9"/>',
  // ── Themes and screen sizes
  light: '<circle cx="8" cy="8" r="3"/><path d="M8 1.25v1.5M8 13.25v1.5M1.25 8h1.5M13.25 8h1.5M3.23 3.23l1.06 1.06M11.71 11.71l1.06 1.06M3.23 12.77l1.06-1.06M11.71 4.29l1.06-1.06"/>',
  dark: '<path d="M13.25 9.4A5.75 5.75 0 1 1 6.6 2.75a4.5 4.5 0 0 0 6.65 6.65z"/>',
  both: `<circle cx="8" cy="8" r="6.25"/><path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" ${solid}/>`,
  phone: '<rect x="4.25" y="1.75" width="7.5" height="12.5" rx="1.5"/><path d="M7 11.75h2"/>',
  tablet: '<rect x="2.75" y="1.75" width="10.5" height="12.5" rx="1.5"/><path d="M7 11.75h2"/>',
  desktop: '<rect x="1.75" y="2.75" width="12.5" height="8" rx="1"/><path d="M5.5 13.75h5M8 10.75v3"/>',
  // ── The two ways to work
  comments: '<path d="M8 2.5c3.2 0 5.75 2.1 5.75 4.75S11.2 12 8 12c-.6 0-1.2-.07-1.75-.2L3.5 13.5l.6-2.6C3 10 2.25 8.7 2.25 7.25 2.25 4.6 4.8 2.5 8 2.5z"/>',
  tune: '<path d="M2.5 4.5h5.5M12 4.5h1.5M2.5 11.5h1.5M8 11.5h5.5"/><circle cx="10" cy="4.5" r="1.75"/><circle cx="6" cy="11.5" r="1.75"/>',
  select: '<path d="M3.5 2.5l9 4.25-3.75 1.5L7.25 12z"/>',
  chat: '<path d="M2.25 3.75a1 1 0 0 1 1-1h9.5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1H7l-3 2.5v-2.5h-.75a1 1 0 0 1-1-1z"/>',
  edit: '<path d="M3.5 2.5l3.2 10.25 1.6-4.2 4.2-1.6z"/>',
  // ── Kinds of layer
  screen: '<rect x="3.25" y="1.75" width="9.5" height="12.5" rx="1.5"/><path d="M3.25 4.5h9.5"/>',
  component: '<path d="M8 1.75l2.5 2.5L8 6.75l-2.5-2.5zM8 9.25l2.5 2.5-2.5 2.5-2.5-2.5zM1.75 8l2.5-2.5L6.75 8l-2.5 2.5zM9.25 8l2.5-2.5 2.5 2.5-2.5 2.5z"/>',
  container: '<path d="M4.5 1.75v12.5M11.5 1.75v12.5M1.75 4.5h12.5M1.75 11.5h12.5"/>',
  text: '<path d="M3.25 4.25V3h9.5v1.25M8 3v10M6.25 13h3.5"/>',
  image: '<rect x="2.25" y="2.75" width="11.5" height="10.5" rx="1"/><circle cx="5.75" cy="6.1" r="1.05"/><path d="M2.5 11.5l3.25-3 2.5 2.25 2-1.75 3.25 3"/>',
  glyph: '<path d="M8 2l1.8 3.7 4.1.6-3 2.9.7 4.1L8 11.4l-3.6 1.9.7-4.1-3-2.9 4.1-.6z"/>',
  "stand-in": `<rect x="2.25" y="2.25" width="11.5" height="11.5" rx="1.5" stroke-dasharray="2 2"/><path d="M6.55 6.5a1.5 1.5 0 1 1 2.2 1.3c-.5.3-.75.6-.75 1.1"/><circle cx="8" cy="10.9" r="0.65" ${solid}/>`,
  // ── Layout: the direction things flow, and how they sit across and along it
  row: '<path d="M2.5 8h11M9.75 4.25L13.5 8l-3.75 3.75"/>',
  column: '<path d="M8 2.5v11M4.25 9.75L8 13.5l3.75-3.75"/>',
  "align-start": `<path d="M2 2.75h12"/>${rects([4, 5, 3, 8], [9, 5, 3, 5])}`,
  "align-center": `<path d="M2 8h1.25M7.75 8h.5M12.75 8H14"/>${rects([4, 3.5, 3, 9], [9, 5.25, 3, 5.5])}`,
  "align-end": `<path d="M2 13.25h12"/>${rects([4, 3, 3, 8], [9, 6, 3, 5])}`,
  "align-stretch": `<path d="M2 2.25h12M2 13.75h12"/>${rects([4, 4.5, 3, 7], [9, 4.5, 3, 7])}`,
  "justify-start": `<path d="M2.75 2v12"/>${rects([5, 4.5, 3, 7], [9.5, 4.5, 3, 7])}`,
  "justify-center": `<path d="M8 2v1.5M8 12.5V14"/>${rects([3.5, 4.5, 3, 7], [9.5, 4.5, 3, 7])}`,
  "justify-end": `<path d="M13.25 2v12"/>${rects([3.5, 4.5, 3, 7], [8, 4.5, 3, 7])}`,
  "justify-between": `<path d="M2.25 2v12M13.75 2v12"/>${rects([4.25, 4.5, 2.75, 7], [9, 4.5, 2.75, 7])}`,
  // ── Text
  "text-left": '<path d="M2.5 3.5h11M2.5 6.5h7M2.5 9.5h11M2.5 12.5h7"/>',
  "text-center": '<path d="M2.5 3.5h11M4.5 6.5h7M2.5 9.5h11M4.5 12.5h7"/>',
  "text-right": '<path d="M2.5 3.5h11M6.5 6.5h7M2.5 9.5h11M6.5 12.5h7"/>',
  "text-justify": '<path d="M2.5 3.5h11M2.5 6.5h11M2.5 9.5h11M2.5 12.5h11"/>',
  // ── The properties a field stands for
  width: '<path d="M2.5 8h11M5 5.5L2.5 8 5 10.5M11 5.5L13.5 8 11 10.5"/>',
  height: '<path d="M8 2.5v11M5.5 5L8 2.5 10.5 5M5.5 11L8 13.5l2.5-2.5"/>',
  padding: `<rect x="2.25" y="2.25" width="11.5" height="11.5" rx="1.5"/><rect x="5.75" y="5.75" width="4.5" height="4.5" rx="0.5" ${solid}/>`,
  margin: '<rect x="4.75" y="4.75" width="6.5" height="6.5" rx="1"/><path d="M8 1.5v1.5M8 13v1.5M1.5 8H3M13 8h1.5"/>',
  gap: `${rects([1.75, 3.25, 3.5, 9.5], [10.75, 3.25, 3.5, 9.5])}<path d="M7 8h2"/>`,
  radius: '<path d="M2.75 13.25V7.5A4.75 4.75 0 0 1 7.5 2.75h5.75"/>',
  // ── The Design panel's, drawn after Figma's (owner, 2026-12-03): aligning in the parent, placing, flow, sides, corners
  "al-left": `<path d="M2.75 2v12"/>${rects([5, 4, 8.25, 2.75], [5, 9.25, 5, 2.75])}`,
  "al-hcenter": `<path d="M8 2v12"/>${rects([3, 4, 10, 2.75], [4.75, 9.25, 6.5, 2.75])}`,
  "al-right": `<path d="M13.25 2v12"/>${rects([2.75, 4, 8.25, 2.75], [6, 9.25, 5, 2.75])}`,
  "al-top": `<path d="M2 2.75h12"/>${rects([4, 5, 2.75, 8.25], [9.25, 5, 2.75, 5])}`,
  "al-vcenter": `<path d="M2 8h12"/>${rects([4, 3, 2.75, 10], [9.25, 4.75, 2.75, 6.5])}`,
  "al-bottom": `<path d="M2 13.25h12"/>${rects([4, 2.75, 2.75, 8.25], [9.25, 6, 2.75, 5])}`,
  absolute: `<rect x="2.25" y="2.25" width="11.5" height="11.5" rx="1.5" stroke-dasharray="2 2"/><path d="M5.5 5.25h5M8 5.25v6"/>`,
  angle: '<path d="M3 3v10h10M3 8.5a4.5 4.5 0 0 1 4.5 4.5"/>',
  rotate: '<path d="M12.75 8a4.75 4.75 0 1 1-1.4-3.35"/><path d="M12 1.75v3h-3"/>',
  "flip-h": '<path d="M8 2v12" stroke-dasharray="1.5 1.5"/><path d="M6 4.5L2.5 11.5H6zM10 4.5l3.5 7H10z"/>',
  "flip-v": '<path d="M2 8h12" stroke-dasharray="1.5 1.5"/><path d="M4.5 6L11.5 2.5V6zM4.5 10l7 3.5V10z"/>',
  "flow-none": rects([2.25, 2.25, 5, 5], [8.75, 8.75, 5, 5]),
  "flow-vertical": `${rects([4, 2, 8, 4.5], [4, 9.5, 8, 4.5])}`,
  "flow-horizontal": `${rects([2, 4, 4.5, 8], [9.5, 4, 4.5, 8])}`,
  "flow-grid": rects([2.25, 2.25, 4.75, 4.75], [9, 2.25, 4.75, 4.75], [2.25, 9, 4.75, 4.75], [9, 9, 4.75, 4.75]),
  wrap: '<path d="M2.5 4h8.5a2.75 2.75 0 0 1 0 5.5H5"/><path d="M7 7.5l-2 2 2 2"/><path d="M2.5 12.5h1"/>',
  "gap-v": `${rects([3.25, 1.75, 9.5, 3.5], [3.25, 10.75, 9.5, 3.5])}<path d="M8 7v2"/>`,
  "pad-h": `<path d="M2.75 2.5v11M13.25 2.5v11"/>${rects([5.5, 4.5, 5, 7])}`,
  "pad-v": `<path d="M2.5 2.75h11M2.5 13.25h11"/>${rects([4.5, 5.5, 7, 5])}`,
  "pad-l": `<path d="M2.75 2.5v11"/>${rects([5.5, 4.5, 7.5, 7])}`,
  "pad-t": `<path d="M2.5 2.75h11"/>${rects([4.5, 5.5, 7, 7.5])}`,
  "pad-r": `<path d="M13.25 2.5v11"/>${rects([3, 4.5, 7.5, 7])}`,
  "pad-b": `<path d="M2.5 13.25h11"/>${rects([4.5, 3, 7, 7.5])}`,
  // A margin is the padding's glyph turned out: the box filled, the space outside it dashed (2026-12-24).
  "mar-h": `<path d="M2.75 2.5v11M13.25 2.5v11" stroke-dasharray="2 2"/>${filled([5.5, 4.5, 5, 7])}`,
  "mar-v": `<path d="M2.5 2.75h11M2.5 13.25h11" stroke-dasharray="2 2"/>${filled([4.5, 5.5, 7, 5])}`,
  "mar-l": `<path d="M2.75 2.5v11" stroke-dasharray="2 2"/>${filled([5.5, 4.5, 7.5, 7])}`,
  "mar-t": `<path d="M2.5 2.75h11" stroke-dasharray="2 2"/>${filled([4.5, 5.5, 7, 7.5])}`,
  "mar-r": `<path d="M13.25 2.5v11" stroke-dasharray="2 2"/>${filled([3, 4.5, 7.5, 7])}`,
  "mar-b": `<path d="M2.5 13.25h11" stroke-dasharray="2 2"/>${filled([4.5, 3, 7, 7.5])}`,
  // absolute's dashed square, its bottom side solid.
  "stroke-sides": '<path d="M2.25 11V3.75a1.5 1.5 0 0 1 1.5-1.5h8.5a1.5 1.5 0 0 1 1.5 1.5V11" stroke-dasharray="2 2"/><path d="M2.25 13.75h11.5"/>',
  corners: '<path d="M2.75 6.25v-2.5a1 1 0 0 1 1-1h2.5M9.75 2.75h2.5a1 1 0 0 1 1 1v2.5M13.25 9.75v2.5a1 1 0 0 1-1 1h-2.5M6.25 13.25h-2.5a1 1 0 0 1-1-1v-2.5"/>',
  "r-tl": '<path d="M3.25 13V7.5a4.25 4.25 0 0 1 4.25-4.25H13"/>',
  "r-tr": '<path d="M12.75 13V7.5A4.25 4.25 0 0 0 8.5 3.25H3"/>',
  "r-br": '<path d="M12.75 3v5.5a4.25 4.25 0 0 1-4.25 4.25H3"/>',
  "r-bl": '<path d="M3.25 3v5.5a4.25 4.25 0 0 0 4.25 4.25H13"/>',
  stroke: '<path d="M2.5 4h11"/><path d="M2.5 8h11" stroke-width="2.25"/><path d="M2.5 12.5h11" stroke-width="3"/>',
  effect: '<rect x="2.25" y="2.25" width="9" height="9" rx="1.5"/><path d="M13.75 5.5v7a1.25 1.25 0 0 1-1.25 1.25h-7"/>',
  opacity: '<path d="M8 2.25c2.4 2.9 4 4.9 4 7a4 4 0 0 1-8 0c0-2.1 1.6-4.1 4-7z"/>',
  send: '<path d="M8 13V3.25M3.75 7.5L8 3.25l4.25 4.25"/>',
  minus: '<path d="M3.5 8h9"/>',
  share: '<path d="M8 10V2.5M5.25 5 8 2.25 10.75 5M3.25 8.75v3a1.5 1.5 0 0 0 1.5 1.5h6.5a1.5 1.5 0 0 0 1.5-1.5v-3"/>',
  stop: `<rect x="4.25" y="4.25" width="7.5" height="7.5" rx="1.75" ${solid}/>`,
  copy: '<rect x="5.75" y="5.75" width="7.5" height="7.5" rx="1.5"/><path d="M10.25 5.5V4a1.25 1.25 0 0 0-1.25-1.25H4A1.25 1.25 0 0 0 2.75 4v5A1.25 1.25 0 0 0 4 10.25h1.5"/>',
  check: '<path d="M3.5 8.5l3 3 6-6.5"/>',
  layers: '<path d="M8 2.25l5.75 3L8 8.25l-5.75-3z"/><path d="M2.25 8.25L8 11.25l5.75-3"/><path d="M2.25 11L8 14l5.75-3"/>',
  home: '<path d="M2.75 7.25L8 2.75l5.25 4.5v5.5a1 1 0 0 1-1 1h-2.5v-4h-3.5v4h-2.5a1 1 0 0 1-1-1z"/>',
  undo: '<path d="M5.75 3.5L2.75 6.5l3 3M3 6.5h6.25a3.5 3.5 0 0 1 0 7H6.5"/>',
  doc: '<path d="M4 1.75h4.75l3.25 3.25v9.25H4z"/><path d="M8.75 1.75V5H12"/>',
  attach: '<path d="M12.6 7.6l-4.5 4.5a2.75 2.75 0 0 1-3.9-3.9l5-5a1.85 1.85 0 0 1 2.6 2.6l-4.9 4.9a.95.95 0 0 1-1.35-1.35l4.4-4.4"/>',
  link: '<path d="M6.9 9.1a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.7.7"/><path d="M9.1 6.9a2.6 2.6 0 0 0-3.7 0L3.2 9.1a2.6 2.6 0 0 0 3.7 3.7l.7-.7"/>',
  download: '<path d="M8 2.5v7.75M4.75 7.25 8 10.5l3.25-3.25"/><path d="M2.75 11.25v1.5c0 .41.34.75.75.75h9c.41 0 .75-.34.75-.75v-1.5"/>',
  print: '<path d="M4.75 5.75v-3h6.5v3"/><path d="M4.75 11.5h-1.5a.75.75 0 0 1-.75-.75v-4.25c0-.41.34-.75.75-.75h9.5c.41 0 .75.34.75.75v4.25c0 .41-.34.75-.75.75h-1.5"/><path d="M4.75 9.25h6.5v4.5h-6.5z"/>',
  info: '<circle cx="8" cy="8" r="5.75"/><path d="M8 7.25v3.5M8 5.25v.01"/>',
  "arrow-left": '<path d="M12.75 8h-9.5M7 4.25 3.25 8 7 11.75"/>',
  play: '<path d="M5.5 3.5v9l7-4.5z"/>', // Play, and filled, the start marker on the canvas (proto-spec.md step 5, H and K)
};

/** The markup of an icon, for building a page as text. */
export function iconMarkup(name, { size = 16, label = "" } = {}) {
  const huge = OWN_FIRST.has(name) ? null : HUGE[name], shape = huge || ICONS[name];
  if (!shape) throw new Error(`no icon named ${name}`);
  const named = label ? `role="img" aria-label="${label.replace(/[&"<>]/g, "")}"` : 'aria-hidden="true"';
  // A Hugeicon is drawn on 24 units with a 1.5 line; shown at 16px or less that line is under a pixel, so it is drawn a little heavier.
  const box = huge ? 'viewBox="0 0 24 24"' : 'viewBox="0 0 16 16"', line = huge ? (size <= 14 ? "2" : "1.75") : "1.5";
  return `<svg class="icon" data-icon-name="${name}" width="${size}" height="${size}" ${box} fill="none" stroke="currentColor" stroke-width="${line}" stroke-linecap="round" stroke-linejoin="round" ${named}>${shape}</svg>`;
}

/** An icon's drawing data for a canvas, by the same lookup as iconMarkup: its box (24 for a Hugeicon, 16 for Baker's own) and
 *  the d of each of its paths. */
export function iconPaths(name) {
  const huge = OWN_FIRST.has(name) ? null : HUGE[name], shape = huge || ICONS[name];
  if (!shape) throw new Error(`no icon named ${name}`);
  return { box: huge ? 24 : 16, d: [...shape.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]) };
}

/** An icon as an element. With a label it is announced by that name; without one it is decoration. */
export function icon(name, options) {
  const t = document.createElement("template");
  t.innerHTML = iconMarkup(name, options);
  return t.content.firstElementChild;
}

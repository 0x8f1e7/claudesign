// The frames a Claude canvas sync can't show whole, because the canvas's copy of a screen takes its body and not the styles in its
// page's <head> (head-styles.mjs): said on the sync's result line, after the pictures' sentence (ux, 2026-12-23,
// canvas-style-left-out-words.md; F6, F14). The only place these words are written. Nothing here changes what is sent, or what the
// Claude that publishes it reads. The ChatGPT Site has nothing to say of them: its export carries them.

import { headStyles } from "./head-styles.mjs";
import { cut28 } from "./renderer/src/missing-words.mjs"; // a name on a line of text, cut at 28

/** Whether a frame's head styles stay behind: any at all, today. (The one place to ask how long they are, if some are sent.) */
const staysBehind = (styles) => styles.replace(/<[^>]*>/g, "").trim() !== "";

/** The files among `screens` ([{ file, html }]: screens, components' mains and variants alike) whose own styles a sync leaves out. */
export const leftOutStyles = (screens) => screens.filter(({ html }) => { const open = String(html).search(/<body[^>]*>/i); return open > 0 && staysBehind(headStyles(String(html).slice(0, open))); }).map((s) => s.file);

const frames = (n) => `${n} ${n === 1 ? "frame" : "frames"} can look different on the canvas`;
/** With `most` names at most, each once and in quotes; {k} counts the frames not named. */
function named(names, most) {
  const n = names.length, shown = [...new Set(names)].slice(0, most).map((v) => `“${cut28(v, true)}”`), more = n - shown.length;
  if (!shown.length) return `${frames(n)}.`;
  const list = more ? [...shown, `${more} more`] : shown;
  return `${frames(n)}, because Claudesign doesn’t send all of ${n === 1 ? "its" : "their"} styles: ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`}.`;
}
/** The sentence for these frames (their names as Layers shows them) within `max` characters: with three names, then two, one, then
 *  the count alone, which is given even when it doesn't fit, so it is never left unsaid. "" for none. */
export function stylesSentence(names, max = Infinity) {
  if (!Array.isArray(names) || !names.length) return "";
  return [3, 2, 1].map((most) => named(names, most)).find((s) => s.length <= max) ?? named(names, 0);
}
/** The room its shortest form needs on a line, its space included, for what stands before it to leave; 0 for none. */
export const stylesRoom = (names) => (names?.length ? named(names, 0).length + 1 : 0);
/** A finished sync's line with the sentence after it, within the job's 400 characters (destinations/index.mjs); as it was for none. */
export function withStylesLeftOut(line, names, max = 400) {
  const said = stylesSentence(names, max - line.length - 1);
  return said ? `${line} ${said}` : line;
}

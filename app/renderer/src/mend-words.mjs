// What a save says of the addresses it put back and those it couldn't (mend.mjs; ux, canvas-repair-words.md, 2026-12-23). One
// function, from two lists, so ⌘S and an autosave say the same. Plain functions: no page needed, so a Node check reads them.
import { cut28 } from "./missing-words.mjs";

const KINDS = [["picture", "pictures"], ["font", "fonts"], ["link", "links"], ["file", "files"]]; // the order repairs are counted in
const FIRST = ["link", "picture", "font", "file"]; // the order what is left is named in
const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);
const others = (n, one, many) => (n === 1 ? `1 other ${one}` : `${n} other ${many}`);
const capital = (t) => t[0].toUpperCase() + t.slice(1);

/**
 * @param {{ screen: string, mended: { kind: string, name?: string }[], left: { kind: string, name?: string, again?: boolean }[] }[]} screens
 *   each saved screen by its name, with what was put back and what wasn't. again: setting it once more helps (the save after wouldn't
 *   damage it anew).
 * @returns {{ text: string, full: string } | null} full: every name whole, and each part with its screen when there are several.
 */
export function mendWords(screens) {
  const mended = screens.flatMap((s) => s.mended.map((p) => ({ ...p, screen: s.screen }))), left = screens.flatMap((s) => s.left.map((p) => ({ ...p, screen: s.screen }))).sort((a, b) => FIRST.indexOf(a.kind) - FIRST.indexOf(b.kind));
  if (!mended.length && !left.length) return null;
  const on = screens.filter((s) => s.mended.length).map((s) => s.screen);
  const part = (p, cut) => (p.name ? `the ${p.kind} “${cut28(p.name, cut)}”` : `a ${p.kind}`);
  const say = (cut) => {
    const out = [], q = (v) => `“${cut28(v, cut)}”`;
    if (mended.length) {
      const what = list(KINDS.map(([one, many]) => { const n = mended.filter((p) => p.kind === one).length; return n === 1 ? `a ${one}` : n ? `${n} ${many}` : ""; }).filter(Boolean));
      out.push(on.length === 1 ? `Claudesign repaired ${q(on[0])}: an earlier save had damaged ${what}.` : `Claudesign repaired ${q(on[0])} and ${others(on.length - 1, "screen", "screens")}: earlier saves had damaged ${what}.`);
    }
    if (left.length) {
      const p = left[0], n = left.length - 1, link = p.kind === "link", again = left.every((x) => x.again) ? ` Set ${n ? "them" : "it"} again.` : "", rest = n ? ` and ${others(n, "part", "parts")}` : "";
      if (mended.length) out.push(`It can’t repair ${part(p, cut)}${p.screen === on[0] ? "" : ` on ${q(p.screen)}`}${rest}${!n && link ? ", which opens a wrong address" : ""}.${again}`);
      else if (n) out.push(`${capital(part(p, cut))} on ${q(p.screen)}${rest} were damaged by an earlier save, and Claudesign can’t repair them.${again}`);
      else out.push(`${capital(part(p, cut))} on ${q(p.screen)} ${link ? "opens a wrong address: an earlier save damaged it" : "is damaged: an earlier save did it"}, and Claudesign can’t repair it.${again}`);
    }
    return out.join(" ");
  };
  const each = (parts) => parts.map((p) => `${part(p, false)} on “${p.screen}”`).join(", ");
  const all = mended.length + left.length > 1 ? [mended.length ? `Repaired: ${each(mended)}.` : "", left.length ? `Not repaired: ${each(left)}.` : ""].filter(Boolean).join(" ") : "";
  return { text: say(true), full: [say(false), all].filter(Boolean).join(" ") };
}

// A record Baker keeps (a file's Claude canvas record, its ChatGPT Site's, the ChatGPT sign-in's store) that is there and can't be read, or
// that reads and is damaged (found fault, 2026-12-27; canvas-read-errors.md A4, A5). Either was taken for “none”, and Baker then wrote a new one
// over it. Now the caller refuses, with nothing written over the record, and says why in these words (W1: no path, no code; the shape of
// Canvas's unreadSaid for a screen). A failed write keeps main's diskWhy. Small on purpose: the words and the one copy, nothing else.
import fs from "node:fs/promises";
import path from "node:path";

/** The disk's own sentences, the one place they are written: dev-server.mjs's WHY takes these (diskWhy, for a write that failed), and
 *  unreadWhy the ones a read can meet. */
export const DISK = {
  full: "The disk is full. Free some space, then try again.",
  denied: "Claudesign can’t change files there. Allow it in Get Info.", // a write this Mac refuses (Shell, 2026-12-09)
  readDenied: "Claudesign isn’t allowed to open files there. Allow it in Get Info.", // its twin for a read (ux)
  noFiles: "Your files folder is missing. Put it back, then try again.",
  other: "Something went wrong. Wait a moment, then try again.",
};
const AGAIN = "Wait a moment, then try again.";
/** The reason after a read that failed with `e`, a sentence by itself: this Mac's refusal, which lasts; a full disk; else a passing or unknown
 *  cause (no e too). unreadWhy ends with it. */
export const readReason = (e) => (e?.code === "EACCES" || e?.code === "EPERM" ? DISK.readDenied : e?.code === "ENOSPC" ? DISK.full : AGAIN);
/** A record that is there and can't be read: `it` names the record as the designer reads it (“this file’s record of its Claude canvas”),
 *  `so` what that stopped (“nothing was synced”), `e` the read's error, which picks the reason. */
export const unreadWhy = (it, so, e) => { const why = readReason(e); return `Claudesign couldn’t read ${it}${why === AGAIN ? " just now" : ""}, so ${so}. ${why}`; }; // “just now” only for a passing cause: a permission or a full disk lasts (ux)
/** A record that reads and is damaged (not JSON, not the right kind): waiting won't mend it, so no “try again”. `kept`: a copy was really
 *  made beside it (keepDamagedCopy), and only then is it said. */
export const damagedWhy = (it, so, kept) => `Claudesign couldn’t read ${it}: it’s damaged, so ${so}.${kept ? " It was kept as it is, with a copy beside it." : ""}`;

const KEPT = 3;
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
const COPY = /^\.[^/\\]+-damaged-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z\.json$/;
/** Whether a base name is one keepDamagedCopy writes, `.<name>-damaged-<ISO time>.json` (the time with “-” for “:” and “.”), and nothing
 *  looser: the one rule, for a path that must leave such a copy out. */
export const isDamagedCopy = (name) => typeof name === "string" && COPY.test(name);
/** The copies of `target` (`<dir>/<name>.json`) kept beside it, oldest first. */
const copiesOf = async (target) => {
  const head = `.${path.basename(target).replace(/\.json$/, "")}-damaged-`;
  const names = await fs.readdir(path.dirname(target)).catch(() => []);
  return names.filter((f) => isDamagedCopy(f) && f.startsWith(head) && /^\d/.test(f.slice(head.length))).sort();
};
/** Keep a damaged record's text once beside it, under a dated dot-name (`.<name>-damaged-<time>.json`, the form of a damaged chat's copy,
 *  .chat-unreadable-…): a dot path is never read as the record, and a zip, a copy, a share, an export and a sync leave it out. The same text is
 *  kept once; at most 3 copies, the oldest going first. The record itself is never touched. Asked only by a write that refuses (a view writes
 *  nothing, C8). → the copy's name, or null when none was made now (no text, or the same text kept already: damagedCopiesOf). Throws what
 *  failed to write. `mode`: the copy's mode from its birth (the wx write's own), for a record that holds what isn't for others (0o600); left
 *  out, the default mode, as before. */
export async function keepDamagedCopy(target, text, { mode } = {}) {
  if (typeof text !== "string" || !text.trim()) return null;
  const dir = path.dirname(target);
  for (const f of await copiesOf(target)) if ((await fs.readFile(path.join(dir, f), "utf8").catch(() => null)) === text) return null;
  const name = `.${path.basename(target).replace(/\.json$/, "")}-damaged-${stamp()}.json`;
  await fs.writeFile(path.join(dir, name), text, { encoding: "utf8", flag: "wx", ...(Number.isInteger(mode) && mode >= 0 && mode <= 0o777 ? { mode } : {}) });
  const all = await copiesOf(target);
  for (const f of all.slice(0, Math.max(0, all.length - KEPT))) await fs.rm(path.join(dir, f), { force: true }).catch(() => {});
  return name;
}
export { copiesOf as damagedCopiesOf };

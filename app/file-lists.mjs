// A file's two lists, design.bake (its pages) and screens.json (its screens), as Baker reads them (found fault, 2026-12-22, H5).
// The one set of rules, used by the server (dev-server.mjs) and by count-file-lists.mjs, which counts a files folder without
// starting Baker. It only reads: readFile, readdir and stat, never a write.
//
// design.bake and screens.json that couldn't be read, or were damaged, were read as empty: the open itself then wrote a one-page
// list over the file's own, and its other pages, its device and its system's record were lost behind a 200. Now only a missing
// list is empty; a damaged one (empty, blank, cut short, not JSON, not the right kind) is kept as it is, and one that can't be
// read is left alone; the open and every write refuse, with the reason in x-baker-reason: pages-unreadable, screens-unreadable,
// both-damaged, pages-damaged or screens-damaged (an unreadable list wins, pages before screens).
// A read that fails for a moment (a file a synced folder is still bringing down, or another program holds) is tried 3 times
// over about 1 s first; a missing file, one Baker may not read and a damaged one are never tried again.
import fs from "node:fs/promises";
import path from "node:path";

export const BAKE = "design.bake", BAKE_WAS = "flow.json", PLAN = "screens.json";
export const PAGE_ID = /^p[a-z0-9]{1,12}$/;
export const cleanPages = (v) => (Array.isArray(v) ? v.filter((p) => p && typeof p === "object" && PAGE_ID.test(p.id) && typeof p.name === "string" && Array.isArray(p.sections)) : []);
export const flowName = (v) => (typeof v === "string" && /^[a-z0-9][a-z0-9_-]*$/i.test(v) ? v : null);
export const projectId = (v) => (typeof v === "string" && /^[a-z0-9][a-z0-9-]{0,59}$/.test(v) ? v : null);

const PASSING = new Set(["EAGAIN", "EBUSY", "ETIMEDOUT", "EINTR"]);
const passingRead = (e) => PASSING.has(e?.code) || (process.platform === "darwin" && e?.errno === -11); // EDEADLK: Node names it “Unknown system error -11”
async function settled(read) {
  for (let i = 0; ; i++) {
    try { return await read(); }
    catch (e) { if (i >= 2 || !passingRead(e)) throw e; await new Promise((r) => setTimeout(r, 300 * (i + 1))); }
  }
}
const readSettled = (file, encoding = "utf8") => settled(() => fs.readFile(file, encoding));
const orNone = (e) => { if (e?.code === "ENOENT") return null; throw e; };
/** A file's text (its bytes with `encoding` null), or null when there is none (ENOENT). One that is there and can't be read (no permission, an
 *  error of the disk's, a synced file still arriving) throws its error, after a passing one is tried twice more: never “not there”, so the
 *  caller refuses, with diskWhy's words where it has none of its own, and writes nothing over it. */
export const readThere = (file, encoding = "utf8") => readSettled(file, encoding).catch(orNone);
/** What a folder holds (fs.readdir, with its options), or null when there is no folder; by readThere's rule: one that is there and can't be
 *  listed throws, and is never taken for an empty one. */
export const listThere = (dir, options) => settled(() => fs.readdir(dir, options)).catch(orNone);
/** One list: { value } (null when missing) or { bad: "damaged" | "unreadable" }. */
async function listState(file, right) {
  let raw;
  try { raw = await readSettled(file); } catch (e) { return e?.code === "ENOENT" ? { value: null } : { bad: "unreadable" }; }
  let v;
  try { v = JSON.parse(raw); } catch { return { bad: "damaged" }; }
  return right(v) ? { value: v } : { bad: "damaged" };
}
const metaShape = (m) => !!m && typeof m === "object" && !Array.isArray(m);
const there = (p) => fs.stat(p).then(() => true, () => false);
/** design.bake's state, for the file in folder `dir`. flow.json stands in only while design.bake is missing, and is read by the
 *  same rule. With a pages/ folder, a document whose `pages` keeps no usable page is damaged, not empty; so is any file whose
 *  pages/ holds a page other than p1, or whose root history/ is there to be moved. `layout` false: the move
 *  into pages/ itself, whose own pages/ folder, made a moment before, is not read as damage. */
export async function pagesStateAt(dir, layout = true) {
  let got = await listState(path.join(dir, BAKE), metaShape);
  if (got.bad) return got;
  if (!got.value) got = await listState(path.join(dir, BAKE_WAS), metaShape);
  if (got.bad) return got;
  // A file in pages/ whose document lists no page is damaged: read as one to move into pages/ (toPages), its root history/
  // (a deleted page's or frame's, kept for undo) was moved under p1 and its pages listed again as one (found fault, 2026-12-22).
  // Not damaged, and moved as main moves it: a document with no `pages` key at all beside pages/ that holds only p1 and no root
  // history/. A real Baker writes that: main's import of a zip without pages (its screens put on p1), and a move into pages/
  // stopped after its folders moved and before design.bake was written. Both are healed by the next open, as on main.
  if (layout && !cleanPages(got.value?.pages).length) {
    const folders = await fs.readdir(path.join(dir, "pages"), { withFileTypes: true }).catch(() => null);
    if (folders && ((got.value && Object.hasOwn(got.value, "pages")) || folders.some((d) => d.isDirectory() && PAGE_ID.test(d.name) && d.name !== "p1") || (await there(path.join(dir, "history"))))) return { bad: "damaged" };
  }
  return { value: got.value || {} };
}
/** The file's state: { reason } when a list can't be used, else { meta } (design.bake as it is, {} when missing) and `plan`
 *  (screens.json's list, null when missing). */
export async function fileStateAt(dir, layout = true) {
  const [p, sc] = await Promise.all([pagesStateAt(dir, layout), listState(path.join(dir, PLAN), Array.isArray)]);
  const reason = p.bad === "unreadable" ? "pages-unreadable" : sc.bad === "unreadable" ? "screens-unreadable" : p.bad && sc.bad ? "both-damaged" : p.bad ? "pages-damaged" : sc.bad ? "screens-damaged" : null;
  return reason ? { reason } : { meta: p.value || {}, plan: sc.value };
}
export const REASONS = ["pages-unreadable", "screens-unreadable", "both-damaged", "pages-damaged", "screens-damaged"];

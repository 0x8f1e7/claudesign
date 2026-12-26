// Claudesign's own temporary folders. A model call, a sync, a pull, comments, research and a picture each work in a folder
// of their own in the system's temporary folder, and remove it when they end (their own `finally`). What a server killed outright
// or crashed leaves behind is found by its name and removed at the next start, and only that:
// - The name says who made it: baker-<kind>-<pid>-<run>-XXXXXX, the server's process id and 8 hex characters drawn once when it
//   starts. Another Baker (the Mac app's, a check's server) has another pid and run, so its folders never match this one's.
// - At exit (a quit's drain ends in process.exit, an exit), the folders this server still holds are removed, by exact path.
// - At start: only directly in the temporary folder, only names in that grammar, only a real directory (lstat, no symlink) owned by
//   this user whose parent is exactly the temporary folder, at least 10 minutes old, and whose pid is no longer running, asked
//   again just before the removal. A live pid (even a reused one) is left: the safe side. What can't be read is left and counted.
//   Older folders named before this (baker-model-XXXXXX, no pid) are counted, never removed: nothing proves whose they are.
// Never anything under ~/.claude/projects.
import fs from "node:fs/promises";
import { rmSync, lstatSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

export const RUN = randomBytes(4).toString("hex");
const KIND = /^[a-z]+(?:-[a-z]+)*$/;
export const OWN_NAME = /^baker-([a-z]+(?:-[a-z]+)*)-(\d{1,10})-([0-9a-f]{8})-[A-Za-z0-9]{6}$/;
export const OLD_NAME = /^baker-(?:sync|pull|comments|model|research|picture|codex-check)-[A-Za-z0-9]{6}$/;
const held = new Set();

/** A new folder of this server's own, in the temporary folder: its path. */
export async function ownTemp(kind) {
  if (!KIND.test(kind) || kind.length > 24) throw new Error("a temporary folder's kind is letters and “-”");
  const made = await fs.mkdtemp(path.join(os.tmpdir(), `baker-${kind}-${process.pid}-${RUN}-`));
  const dir = await fs.realpath(made).catch(() => made); // the real path, as picture-run and research compare it
  held.add(dir);
  return dir;
}
/** Removes one of this server's own folders; one that can't be removed now is tried again at exit. */
export async function dropTemp(dir) {
  if (!dir) return;
  try { await fs.rm(dir, { recursive: true, force: true }); held.delete(dir); } catch {}
}
export const heldTemps = () => [...held];
process.on("exit", () => { for (const dir of held) { try { rmSync(dir, { recursive: true, force: true }); } catch {} } });

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e?.code !== "ESRCH"; } };

/** The start's sweep: { removed, left, old }. root and now are for the checks; minAgeMs 10 minutes. */
export function sweepTemps({ root = os.tmpdir(), minAgeMs = 600000, now = Date.now() } = {}) {
  const out = { removed: 0, left: 0, old: 0 };
  let names;
  try { names = readdirSync(root); } catch { return out; }
  const uid = typeof process.getuid === "function" ? process.getuid() : null;
  const fits = (p) => {
    const st = lstatSync(p);
    return st.isDirectory() && !st.isSymbolicLink() && (uid == null || st.uid === uid) && path.dirname(p) === root && now - st.mtimeMs >= minAgeMs;
  };
  for (const name of names) {
    if (!name.startsWith("baker-")) continue;
    const m = OWN_NAME.exec(name);
    if (!m) { if (OLD_NAME.test(name)) out.old++; continue; }
    const pid = Number(m[2]);
    if (pid === process.pid || alive(pid)) continue;
    const p = path.join(root, name);
    try {
      if (!fits(p)) continue;
      if (alive(pid) || !fits(p)) continue; // asked again just before
      rmSync(p, { recursive: true });
      out.removed++;
    } catch { out.left++; }
  }
  return out;
}

// Share's destinations: the places a file is published to from Baker.
// This part names no product. Each destination is one module in this folder, with the same
// shape, and Share lists whatever modules are here: a new destination is a new module, not edits across Baker.
//
// A destination module's default export:
//   id                      a short name, [a-z0-9-]
//   label                   its name in Share
//   way(flow)               "one" or "two": whether edits there can come back
//   offers(flow)            { sync, pull, comments, open, forget, label }: what Share may offer for it
//   available(who, fresh)   { ok: true } or { ok: false, reason, message }: whether it can be used here, and why not
//   gate(who)               optional: asked first when a sync starts, before anything is written (MS-3 §5): null to go on,
//                           or { code, reason, message } to refuse with that status (the network, as the model state reads it)
//   ready(flow)             optional: throws a refusal when what it keeps of the file can't be used (read, damaged); asked before the gate
//   status(flow)            { synced: false } or { synced: true, url, syncedAt, label }: what it holds of the file
//   sync(flow, run)         publishes the file as saved; resolves to { message } when done here, or { waiting: "terminal",
//                           firstTime } when the person finishes it in a window of its own; throws a refusal (below)
//   settled(flow, job)      optional: for a waiting job, { message } once it is done, a refusal once it failed, else null
//   done(flow, job)         optional: the window's sync reported back (Baker's own command, report.mjs); as sync
//   forget(flow)            optional: Baker forgets what it holds of the file (the destination keeps it)
//   connect(who)            optional: starts the destination's own sign-in
//   timeoutMs, timedOut     how long a sync is watched, and what is said when it ends with no word
//   words(flow)             optional: Share's words for it (its ids' prefix, glyph, description, buttons, progress, and a
//                           way on and the words for each reason it cannot be used); what is left out, Share says in its
//                           own plain words
//
// A refusal is an Error with a `reason` (a short code the page may word itself) and a message written for the designer.
//
// A sync runs as a job that outlives the request: Share asks for it, closes, opens again and still sees it running, with
// when it started, until it ends in a result or a reason. Its end is in one reply only, the first to
// see it; after that the entry's job is null. Forget drops it.

import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import crypto from "node:crypto";
import { readThere } from "../file-lists.mjs";
import { unreadWhy, damagedWhy, keepDamagedCopy } from "../record-damage.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const WATCH = 10 * 60 * 1000;

export const refusal = (reason, message, code) => Object.assign(new Error(message), { reason, refusal: true }, code ? { code } : {});

/** The destinations in this folder (and in `extra`, a folder a check may add), each checked for its shape. */
export async function loadDestinations(ctx, extra = process.env.BAKER_DESTINATIONS || "") {
  const found = [];
  for (const dir of [HERE, ...(extra ? [path.resolve(extra)] : [])]) {
    for (const name of (await fs.readdir(dir).catch(() => [])).filter((n) => n.endsWith(".mjs") && !["index.mjs", "report.mjs"].includes(n)).sort()) {
      const mod = (await import(pathToFileURL(path.join(dir, name)).href)).default;
      if (!mod || !ID.test(mod.id || "") || typeof mod.label !== "string" || typeof mod.sync !== "function" || typeof mod.status !== "function" || found.some((d) => d.id === mod.id)) continue;
      found.push(typeof mod.init === "function" ? (await mod.init(ctx)) || mod : mod);
    }
  }
  // Listed by name, so the order favours none and never changes while Share is open.
  found.sort((a, b) => a.label.localeCompare(b.label, "en"));
  return makeRegistry(found, ctx);
}

function makeRegistry(list, ctx) {
  const jobs = new Map(); // `${id}\0${flow}` → the file's last sync to that destination
  const key = (id, flow) => `${id}\u0000${flow}`;
  const get = (id) => list.find((d) => d.id === id) || null;

  const end = (job, state, out) => {
    if (job.state !== "running" && job.state !== "waiting") return;
    job.state = state; job.endedAt = Date.now(); job.said = false;
    job.reason = state === "done" ? null : out?.reason || "failed";
    job.message = String(out?.message || (state === "done" ? "" : "It was not published: something went wrong in Claudesign.")).replace(/[\u0000-\u001f<>]/g, " ").slice(0, 400);
  };
  /** A waiting job may have ended outside Baker's sight (a window's sync recorded, a window closed), or run out of time. */
  async function settle(dest, job) {
    if (job.state !== "running" && job.state !== "waiting" && job.state !== "timed-out") return;
    if (job.state !== "running" && typeof dest.settled === "function") {
      try { const out = await dest.settled(job.flow, job); if (out) { if (job.state === "timed-out") job.state = "waiting"; end(job, "done", out); return; } }
      catch (e) { if (job.state === "timed-out") job.state = "waiting"; end(job, "failed", e); return; }
    }
    // Only a sync waiting on a window is watched here: one run by Baker itself ends by its own time limit, with its own words.
    if (job.state === "waiting" && Date.now() - job.startedAt > (dest.timeoutMs || WATCH)) { end(job, "timed-out", { reason: "timed-out", message: dest.timedOut || "No word after 10 minutes." }); }
  }
  const view = (job) => job && { state: job.state, route: job.route || null, first: job.first, firstTime: !!job.firstTime, startedAt: new Date(job.startedAt).toISOString(), endedAt: job.endedAt ? new Date(job.endedAt).toISOString() : null,
    elapsedMs: (job.endedAt || Date.now()) - job.startedAt, reason: job.reason || null, message: job.message || "" };

  /** The job as one reply reports it. Running and waiting, every time; ended, in the one reply that first reports the end
   *  (decided and marked in one step, so two replies never both carry it), then null: a result is said once per job, not
   *  once per page or per Share. A timed-out job that ends later is a new end, said again. */
  const report = (job) => {
    if (!job) return null;
    if (job.state === "running" || job.state === "waiting") return view(job);
    if (job.said) return null;
    job.said = true;
    return view(job);
  };

  /** One destination as Share shows it for a file. */
  // `quick` leaves out whether it can be used here (available: null), which may take a moment to ask: Share paints at once
  // with what Baker holds, then asks again in full.
  async function entry(dest, flow, who, fresh, quick = false) {
    const job = jobs.get(key(dest.id, flow)) || null;
    if (job) await settle(dest, job);
    // The job is read before what the destination holds: a sync records the file before it ends, so a "done" read here
    // is always matched by the status read after it.
    let said = report(job);
    const [can, status] = await Promise.all([quick ? null : dest.available(who, fresh).catch(() => ({ ok: false, reason: "failed", message: "" })), dest.status(flow).catch(() => ({ synced: false }))]);
    // Never "Published" or "Synced" beside an entry that holds nothing (its record was removed since): that end is not said.
    if (said?.state === "done" && !status?.synced) said = null;
    const words = typeof dest.words === "function" ? await dest.words(flow) : null;
    return { id: dest.id, label: dest.label, way: await dest.way(flow), offers: await dest.offers(flow), available: can ? can.ok === true : null, ...(!can || can.ok ? {} : { reason: can.reason, message: can.message || "" }), status, job: said, words };
  }

  return {
    list: () => list,
    get,
    entries: (flow, who, fresh = false, quick = false) => Promise.all(list.map((d) => entry(d, flow, who, fresh, quick))),
    entry: (id, flow, who) => entry(get(id), flow, who, false),
    /** Start a sync; its result comes later, read from the job. */
    async start(id, flow, label, who, origin, replace) { // replace: the yes to the destination's own question (asks), passed on as it is
      const dest = get(id);
      if (typeof dest.ready === "function") await dest.ready(flow); // what it keeps of the file, read first: one it can't read or that is damaged is refused before anything is asked or run
      const shut = typeof dest.gate === "function" ? await dest.gate(who) : null;
      if (shut) throw refusal(shut.reason, shut.message, shut.code);
      const can = await dest.available(who, true);
      if (!can.ok) throw refusal(can.reason, can.message);
      const was = jobs.get(key(id, flow));
      if (was) await settle(dest, was);
      if (was && (was.state === "running" || was.state === "waiting")) throw refusal("busy", "This file is being synced there already. Wait for it to finish.");
      const job = { destination: id, flow, label, state: "running", startedAt: Date.now(), first: !(await dest.status(flow).catch(() => ({ synced: false }))).synced, route: "here" };
      jobs.set(key(id, flow), job);
      Promise.resolve().then(() => dest.sync(flow, { label, who, origin, job, replace })).then((out) => {
        if (out?.waiting) { if (job.state === "running") { job.state = "waiting"; job.route = out.waiting; job.firstTime = !!out.firstTime; } }
        else end(job, "done", out);
      }, (e) => end(job, "failed", e.refusal ? e : { reason: "failed" }));
      return job;
    },
    /** The window's sync has reported back. */
    async done(id, flow) {
      const dest = get(id), job = jobs.get(key(id, flow));
      if (!job || (job.state !== "waiting" && job.state !== "timed-out") || typeof dest.done !== "function") throw refusal("not-asked", "Claudesign did not ask for this sync.");
      if (job.state === "timed-out") job.state = "waiting";
      try { end(job, "done", await dest.done(flow, job)); } catch (e) { end(job, "failed", e.refusal ? e : { reason: "failed" }); }
      return job;
    },
    async forget(id, flow) {
      const dest = get(id);
      if (typeof dest.forget !== "function") throw refusal("not-offered", "There is nothing to forget here.");
      const was = jobs.get(key(id, flow));
      if (was) await settle(dest, was);
      if (was && (was.state === "running" || was.state === "waiting")) throw refusal("busy", "This file is being synced there. Wait for it to finish, then forget it.");
      await dest.forget(flow);
      jobs.delete(key(id, flow)); // its last sync goes with what Baker held: nothing of it is said again
    },
    view,
    ctx,
  };
}

// ── What destination modules share ──────────────────────────────────────────

/** The record Baker keeps of a file at a destination, beside the file's other records (it follows a rename or a move). */
export const recordFile = (ctx, id, flow) => ctx.inFiles(flow, `published-${id}.json`);
// Only a record that isn't there is “never synced” (found fault, 2026-12-27): read as none, a sync made a second Site and wrote its record over the
// first. One that is there and can't be read throws a refusal ("record-unreadable"); one that reads but isn't a record of this destination (not
// JSON, not an object, another destination, or not what the destination itself asks of one) throws "record-damaged", once a copy of it is kept beside it (record-damage.mjs keepDamagedCopy, on a sync's read only). Either way
// nothing is laid out, run or written, and the record stays as it is.
// The destination gives its own words for the record (called) and its own rule for it (valid): this code names none. keepCopy: a sync's read; a view
// (status) writes nothing (C8).
export async function readRecord(ctx, id, flow, { keepCopy = false, called = "this file’s record of this sync", valid = null } = {}) {
  const file = recordFile(ctx, id, flow);
  const text = await readThere(file).catch((e) => { throw refusal("record-unreadable", unreadWhy(called, "nothing was synced", e)); });
  if (text == null) return null;
  let r = null;
  try { r = JSON.parse(text); } catch {}
  if (r && typeof r === "object" && !Array.isArray(r) && r.destination === id && (!valid || valid(r))) return r;
  const kept = keepCopy && !!text.trim() && (await keepDamagedCopy(file, text).then(() => true, () => false)); // a copy is beside it now
  throw refusal("record-damaged", damagedWhy(called, "nothing was synced", kept));
}
/** Written whole (a temporary file beside it, then a rename), so a read never finds it empty or half written. */
export async function writeRecord(ctx, id, flow, record) {
  await fs.mkdir(ctx.inFiles(flow), { recursive: true });
  const file = recordFile(ctx, id, flow), tmp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try { await fs.writeFile(tmp, JSON.stringify({ destination: id, ...record }, null, 1) + "\n", "utf8"); await fs.rename(tmp, file); }
  catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}
export const forgetRecord = (ctx, id, flow) => fs.rm(recordFile(ctx, id, flow), { force: true });

/** The folder a destination lays a file out in, outside the file's own folder: one root per destination (one folder for a
 *  window's program to trust once), a folder per file inside it. */
export const rootOf = (ctx, id) => path.join(ctx.workDir(), "publish", id);
export const folderOf = (ctx, id, flow) => path.join(rootOf(ctx, id), flow.replace("/", "--"));

/** A word for a shell, quoted only if it needs it. */
export const shellWord = (p) => (/^[A-Za-z0-9_\/.@:+,=-]+$/.test(p) ? p : `'${String(p).replace(/'/g, "'\\''")}'`);

/** Open a command file in a Terminal window (macOS); behind what the person is doing when `behind`. `open` is waited on (3 s at
 *  most; still handing over by then reads as opened): resolves false when Terminal couldn't be opened, so the caller says so
 *  (F6, "no-terminal") rather than waiting on a window that never came. True with BAKER_NO_TERMINAL: nothing is opened and
 *  the caller goes on as before. BAKER_OPEN, an absolute path, stands in for /usr/bin/open (the checks). Every Terminal
 *  window Baker opens goes through this one (#46a and its follow-ups, 2026-12-16). */
export function openTerminal(file, behind = false) {
  if (process.env.BAKER_NO_TERMINAL) return Promise.resolve(true);
  const bin = /^\/[A-Za-z0-9._\/-]+$/.test(process.env.BAKER_OPEN || "") ? process.env.BAKER_OPEN : "/usr/bin/open";
  return new Promise((resolve) => {
    let child;
    try { child = spawn(bin, [...(behind ? ["-g"] : []), "-a", "Terminal", file], { stdio: "ignore", detached: true }); } catch { return resolve(false); }
    const timer = setTimeout(() => { child.unref(); resolve(true); }, 3000); // still handing over: the window is on its way
    child.on("error", () => { clearTimeout(timer); resolve(false); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}
/** End a window's program and close only that window: the one on the terminal its command noted (sync.tty, sync.pid). */
export async function closeTerminal(dir) {
  if (process.env.BAKER_NO_TERMINAL) return;
  const pid = Number((await fs.readFile(path.join(dir, "sync.pid"), "utf8").catch(() => "")).trim()), tty = (await fs.readFile(path.join(dir, "sync.tty"), "utf8").catch(() => "")).trim();
  setTimeout(() => {
    if (Number.isInteger(pid) && pid > 1) { try { process.kill(pid); } catch {} }
    if (/^\/dev\/ttys\d{1,4}$/.test(tty)) setTimeout(() => { const c = spawn("/usr/bin/osascript", ["-e", `tell application "Terminal" to close (every window whose tty of selected tab is "${tty}") saving no`], { stdio: "ignore" }); c.on("error", () => {}); }, 1500);
  }, 2500);
}
/** Whether a window's program is still running: false once its process is gone, null when it cannot be told. */
export async function windowAlive(dir) {
  const pid = Number((await fs.readFile(path.join(dir, "sync.pid"), "utf8").catch(() => "")).trim());
  if (!Number.isInteger(pid) || pid <= 1) return null;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

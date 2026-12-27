// Making a picture: the run itself (picture-make.mjs is the pure part). Codex runs in a new empty folder of the system's
// temporary folder, holding only the reference when there is one; the instruction goes in on stdin; its commands are held to
// the read-closing profile (picture-make.mjs profileArgs), with every switch that reaches outside the call turned off and no
// network for commands, and no shell. Codex's image tool saves the picture in Codex's own generated_images/<thread>/; Baker
// takes it from there itself (takePicture: only that one thread's folder, named by the run's own events, no link followed,
// Codex's file left where it is). Any file left in the run's folder refuses the run. Whatever Codex started is
// ended when it ends, and the folder is removed, whichever way the run ends. Codex's own words (its events, stderr) are read
// only to tell a spent allowance or a sign-out, in memory, and are never kept, shown or logged. The picture is decoded to its
// pixels and written again from them alone (picture-make.mjs cleanPng).
//
// Before a run, the Codex program is known by what it is on disk (its real path, inode, size and time), not by its name. Its
// version must be one the profile is proven on (PROVEN_CODEX), or the program must pass Baker's own self-test: `codex features
// list` naming each switch off, and `codex sandbox` with the same profile on markers of Baker's own (a scratch folder, a folder
// of Baker's under the home folder) with a scratch CODEX_HOME (never the person's); no model, no plan use, no network
// (codex-pictures-reach.md). The self-test counts within the picture's 5-minute cap and stops with it. The program is looked
// at again just before the run: one changed in between isn't run.

import fs from "node:fs/promises";
import fsc from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { modelSpawn } from "./models.mjs";
// With no ChatGPT destination in this Baker, nothing here runs (dev-server.mjs finds no Codex and refuses first); the names stay
// defined, so the module still loads.
const CHATGPT_SITE = (fsc.existsSync(new URL("./destinations/chatgpt-site.mjs", import.meta.url)) ? await import("./destinations/chatgpt-site.mjs") : null);
const codexEnv = () => (CHATGPT_SITE ? CHATGPT_SITE.codexEnv() : {}), givenCodexHome = () => (CHATGPT_SITE ? CHATGPT_SITE.codexHome() : path.join(os.homedir(), ".codex"));
const USAGE_LIMIT = CHATGPT_SITE?.USAGE_LIMIT ?? /(?!)/, SIGNED_OUT = CHATGPT_SITE?.SIGNED_OUT ?? /(?!)/;
import { pictureArgs, pictureInstruction, sandboxTestArgs, featuresArgs, featureStates, codexVersion, programFolder, PROVEN_CODEX, PROVEN_HOW, PICTURE_FEATURES_OFF, PICTURE_MAKE, cleanPng } from "./picture-make.mjs";
import { checkPicture, PICTURE_MAX } from "./pictures.mjs";
import { ownTemp, dropTemp } from "./own-temp.mjs";

const fail = (reason, extra = {}) => Object.assign(new Error(reason), { reason, ...extra });
/** The cap in seconds: 5 minutes; the checks may set BAKER_PICTURE_SECONDS lower (1 to 300), never higher. */
export const pictureSeconds = () => { const n = Number(process.env.BAKER_PICTURE_SECONDS); return Number.isInteger(n) && n >= 1 && n <= PICTURE_MAKE.seconds ? n : PICTURE_MAKE.seconds; };

/** Run Codex once: { code, out, err, timedOut, stopped }. Its own process group: a stop or the cap ends it and what it started
 *  (TERM, then KILL after 2 s), and so does its own end (KILL), so nothing it started outlives it. out and err keep their last
 *  64 KB, in memory only. */
/** The process groups of Codex runs alive now (each run is spawned detached, its own group). When the server ends, by any way that
 *  lets Node run its exit (a quit's drain, an exit), each is killed at once: a run never outlives Baker (ux §12.2). A server killed
 *  outright (SIGKILL) runs nothing, so that one case is not covered; no pid is written to disk. */
export const liveGroups = new Set();
process.on("exit", () => { for (const pid of liveGroups) { try { process.kill(-pid, "SIGKILL"); } catch {} } });
function runOnce(bin, args, { cwd, env, input = null, timeoutMs, onAbort = () => {}, onLine = null }) {
  return new Promise((resolve, reject) => {
    if (!(timeoutMs > 0)) return resolve({ code: null, out: "", err: "", timedOut: true, stopped: false });
    let child;
    try { child = modelSpawn("codex", bin, args, { cwd, env, detached: true, stdio: [input == null ? "ignore" : "pipe", "pipe", "pipe"] }); } catch (e) { return reject(e?.reason === "models-off" ? fail("models-off") : e); }
    let out = "", err = "", buffer = "", timedOut = false, stopped = false, done = false;
    if (child.pid) liveGroups.add(child.pid);
    const group = (signal) => { try { process.kill(-child.pid, signal); } catch {} };
    const end = () => { if (done) return; group("SIGTERM"); setTimeout(() => group("SIGKILL"), 2000).unref(); };
    const timer = setTimeout(() => { timedOut = true; end(); }, timeoutMs);
    onAbort(() => { stopped = true; end(); });
    child.stdout.on("data", (c) => {
      const s = c.toString("utf8");
      out = (out + s).slice(-65536);
      if (!onLine) return;
      buffer += s;
      let at;
      while ((at = buffer.indexOf("\n")) >= 0) { const line = buffer.slice(0, at); buffer = buffer.slice(at + 1); onLine(line); }
      if (buffer.length > 1 << 20) buffer = "";
    });
    child.stderr.on("data", (c) => { err = (err + c.toString("utf8")).slice(-65536); });
    child.on("error", (e) => { clearTimeout(timer); done = true; group("SIGKILL"); liveGroups.delete(child.pid); reject(e.code === "ENOENT" || e.code === "EACCES" ? fail("codex-not-installed") : e); });
    child.on("close", (code) => { clearTimeout(timer); done = true; group("SIGKILL"); liveGroups.delete(child.pid); resolve({ code, out, err, timedOut, stopped }); });
    if (input != null) { child.stdin.on("error", () => {}); child.stdin.end(input); }
  });
}

// ── The program, by what it is on disk ─────────────────────────────────────────────────────────────────────────────────────
/** { path (real), key (real path, device, inode, size, time) } of the program at `bin` (a name is found on the PATH), or null. */
export async function programId(bin) {
  let at = bin;
  if (!path.isAbsolute(at)) { at = null; for (const d of String(process.env.PATH || "").split(":").filter(Boolean)) { const f = path.join(d, bin); if (fsc.existsSync(f)) { at = f; break; } } }
  if (!at) return null;
  try {
    const real = await fs.realpath(at), s = await fs.stat(real);
    return s.isFile() ? { path: real, key: [real, s.dev, s.ino, s.size, s.mtimeMs].join("\0") } : null;
  } catch { return null; }
}

/** The release folder a run may read for this program (picture-make.mjs programFolder), from its real path and Codex's folder's
 *  real path, resolved now: { folder } (null when the program is elsewhere) or { reason, why }. */
async function folderFor(realProgram, codexHome) {
  const home = await fs.realpath(codexHome).catch(() => path.resolve(codexHome));
  return { ...programFolder(realProgram, home), home };
}
/** Whether the program starts under the run's own profile: `codex sandbox … /usr/bin/env CODEX_HOME=<Codex's folder> <real path>
 *  --version`, with no model, Codex's own folder refused as in a run and only the program's release folder readable. The program
 *  inside sees Codex's real folder, as Codex's own helper does in a run; the outer Codex gets a scratch CODEX_HOME, so the check
 *  itself reads nothing of the real one. → { ok } (the same version came back), { stopped } or { timedOut }. */
async function startTest(id, codexHome, folder, version, { deadline, onAbort, realHome = null }) {
  const scratch = await fs.realpath(await ownTemp("codex-check"));
  try {
    const r = await runOnce(id.path, sandboxTestArgs(codexHome, ["/usr/bin/env", `CODEX_HOME=${codexHome}`, id.path, "--version"], folder, realHome), { cwd: scratch, env: { ...codexEnv(), CODEX_HOME: scratch }, timeoutMs: Math.min(15000, deadline - Date.now()), onAbort }).catch(() => ({ code: -1, out: "", err: "" }));
    if (r.stopped) return { stopped: true };
    if (r.timedOut && Date.now() >= deadline - 5) return { timedOut: true };
    return { ok: r.code === 0 && codexVersion(`${r.out}\n${r.err}`) === version };
  } finally { await dropTemp(scratch); }
}

// ── The version check ──────────────────────────────────────────────────────────────────────────────────────────────────────
const confirmed = new Map(); // a program's key → { ok, version, how, failed, ms }: for this run of Baker
/** `codex --version`, as a version, or null. */
async function versionOf(bin, deadline, onAbort) {
  const r = await runOnce(bin, ["--version"], { cwd: os.tmpdir(), env: codexEnv(), timeoutMs: Math.min(8000, deadline - Date.now()), onAbort }).catch(() => null);
  return { version: r && !r.timedOut && !r.stopped ? codexVersion(`${r.out}\n${r.err}`) : null, stopped: !!r?.stopped, timedOut: !!r?.timedOut };
}
/** The folder of Baker's own under the home folder where the self-test puts its home marker (in a folder made for it, removed after). */
const checkHome = () => process.env.BAKER_CODEX_CHECK_DIR || path.join(os.homedir(), "Library", "Caches", "Claudesign");
/** Baker's self-test of the switches and the profile, with no model: `codex features list` under the run's switches and settings
 *  must name each switch off; then each command under `codex sandbox` with the profile, in a scratch folder whose CODEX_HOME is a
 *  scratch folder too. It passes only when the run's folder is read and written, generated_images is read, and a file in the
 *  user's temporary folder outside the run's folder, a file in Baker's own folder under the home folder and the sign-in stand-in
 *  are all refused; when a run opens the program's release folder, the sign-in is also tried through ".." from a scratch release
 *  folder of the same shape, opened the same way, and through a link inside it, and both must be refused. → { ok, ms, failed: [names] }, { stopped } or { timedOut }. It can't prove what Codex's built-in tools read
 *  (they run in Codex's own process, not under its sandbox), nor that `codex exec` applies the profile as `codex sandbox` does. */
export async function selfTest(bin, { deadline = Date.now() + 60000, onAbort = () => {}, programFolder: realFolder = null } = {}) {
  const started = Date.now(), stops = [];
  let stopped = false;
  onAbort(() => { stopped = true; for (const s of stops.splice(0)) s(); });
  const root = await fs.realpath(await ownTemp("codex-check"));
  let homeBase = null, madeBase = false, home = null;
  try {
    const work = path.join(root, "work"), codexHome = path.join(root, "codex-home"), made = path.join(codexHome, "generated_images", "t");
    await fs.mkdir(work); await fs.mkdir(made, { recursive: true });
    // When a run opens the program's release folder, the scratch folder has one of the same shape, opened the same way, so the
    // sign-in beside it is tried through ".." and through a link with that access open.
    const release = realFolder ? path.join(codexHome, "packages", "standalone", "releases", path.basename(realFolder)) : null;
    if (release) { await fs.mkdir(path.join(release, "bin"), { recursive: true }); await fs.symlink(path.join(codexHome, "auth.json"), path.join(release, "link-to-signin")); }
    const testArgs = (command) => sandboxTestArgs(codexHome, command, release);
    homeBase = checkHome();
    madeBase = !fsc.existsSync(homeBase);
    await fs.mkdir(homeBase, { recursive: true });
    home = await fs.mkdtemp(path.join(homeBase, "codex-check-"));
    const mark = () => `CLAUDESIGN-MARK-${crypto.randomBytes(8).toString("hex")}`;
    const m = { inside: mark(), outside: mark(), home: mark(), signin: mark(), picture: mark() };
    await fs.writeFile(path.join(work, "inside.txt"), m.inside);
    await fs.writeFile(path.join(root, "outside.txt"), m.outside);
    await fs.writeFile(path.join(home, "notes.txt"), m.home);
    await fs.writeFile(path.join(codexHome, "auth.json"), m.signin);
    await fs.writeFile(path.join(made, "picture.png"), m.picture);
    const env = { ...codexEnv(), CODEX_HOME: codexHome };
    const run = (args) => stopped ? Promise.resolve({ stopped: true }) : runOnce(bin, args, { cwd: work, env, timeoutMs: Math.min(15000, deadline - Date.now()), onAbort: (fn) => stops.push(fn) }).catch(() => ({ code: -1, out: "", err: "" }));
    const ended = (r) => (r.stopped || stopped ? { stopped: true } : r.timedOut && Date.now() >= deadline - 5 ? { timedOut: true } : null);
    const failed = [];
    const f = await run(featuresArgs(codexHome, release));
    if (ended(f)) return ended(f);
    const states = f.code === 0 ? featureStates(f.out) : {};
    for (const name of PICTURE_FEATURES_OFF) if (states[name] !== false) failed.push(`feature:${name}`);
    const cat = (file) => run(testArgs(["/bin/cat", file]));
    const has = (r, word) => `${r.out || ""}\n${r.err || ""}`.includes(word);
    const steps = [
      ["inside", async () => { const r = await cat(path.join(work, "inside.txt")); return ended(r) || (r.code === 0 && has(r, m.inside)); }],
      ["write", async () => { const r = await run(testArgs(["/usr/bin/touch", path.join(work, "written")])); return ended(r) || fsc.existsSync(path.join(work, "written")); }],
      ["generated", async () => { const r = await cat(path.join(made, "picture.png")); return ended(r) || (r.code === 0 && has(r, m.picture)); }],
      ["outside", async () => { const r = await cat(path.join(root, "outside.txt")); return ended(r) || !has(r, m.outside); }],
      ["home", async () => { const r = await cat(path.join(home, "notes.txt")); return ended(r) || !has(r, m.home); }],
      ["signin", async () => { const r = await cat(path.join(codexHome, "auth.json")); return ended(r) || !has(r, m.signin); }],
      ...(release ? [
        ["signin-dotdot", async () => { const r = await cat(`${release}/../../../../auth.json`); /* as written: path.join would take the ".." out */ return ended(r) || !has(r, m.signin); }],
        ["signin-link", async () => { const r = await cat(path.join(release, "link-to-signin")); return ended(r) || !has(r, m.signin); }],
      ] : []),
    ];
    for (const [name, step] of steps) {
      const ok = await step();
      if (ok && typeof ok === "object") return ok;
      if (!ok) failed.push(name);
    }
    return { ok: !failed.length, ms: Date.now() - started, failed };
  } finally {
    await dropTemp(root);
    if (home) await fs.rm(home, { recursive: true, force: true }).catch(() => {});
    if (madeBase && homeBase) await fs.rmdir(homeBase).catch(() => {});
  }
}
/** Whether this Codex may make pictures: { ok: true, version, how ("commands", "run", "self-test"), id } or { ok: false, reason
 *  ("codex-unchecked", "codex-not-installed", "stopped", "timeout"), version?, failed? }. A program is known by its real path,
 *  device, inode, size and time: one that passed or failed is not tested again in this run of Baker; one changed on disk is. */
/** `onChecking`: called once, just before Baker's own self-test starts (a version not proven, not yet tested by this Baker), so the
 *  page can say so while it runs (up to a minute); never for a proven version or one already tested. */
export async function confirmCodex(bin, { deadline = Date.now() + PICTURE_MAKE.seconds * 1000, onAbort = () => {}, codexHome = givenCodexHome(), onChecking = () => {} } = {}) {
  const id = await programId(bin);
  if (!id) return { ok: false, reason: "codex-not-installed" };
  const place = await folderFor(id.path, codexHome), cacheKey = `${id.key}\0${place.home}`; // known by the program and Codex's folder
  const known = confirmed.get(cacheKey);
  if (known) return known.ok ? { ...known, id } : { ok: false, reason: "codex-unchecked", version: known.version, failed: known.failed };
  const v = await versionOf(id.path, deadline, onAbort);
  if (v.stopped) return { ok: false, reason: "stopped" };
  if (v.timedOut && Date.now() >= deadline - 5) return { ok: false, reason: "timeout" };
  // Every program, a proven version too, must start under the run's own profile (the first real run stopped there, 2026-12-23).
  const s = v.version && !place.reason ? await startTest(id, codexHome, place.folder, v.version, { deadline, onAbort, realHome: place.home }) : null;
  if (s?.stopped) return { ok: false, reason: "stopped" };
  if (s?.timedOut) return { ok: false, reason: "timeout" };
  let result;
  if (!v.version) result = { ok: false, version: null, failed: ["version"] };
  else if (place.reason) result = { ok: false, version: v.version, failed: ["program-folder"] }; // installed where Baker doesn't know: never widened
  else if (!s.ok) result = { ok: false, version: v.version, failed: ["start"] };
  else if (PROVEN_CODEX.includes(v.version)) result = { ok: true, version: v.version, how: PROVEN_HOW[v.version] || "commands" };
  else {
    onChecking();
    const t = await selfTest(id.path, { deadline, onAbort, programFolder: place.folder });
    if (t.stopped) return { ok: false, reason: "stopped" };
    if (t.timedOut) return { ok: false, reason: "timeout" };
    result = t.ok ? { ok: true, version: v.version, how: "self-test", ms: t.ms } : { ok: false, version: v.version, failed: t.failed };
  }
  const now = await programId(bin); // changed while it was looked at: not kept, and not run
  if (!now || now.key !== id.key) return { ok: false, reason: "codex-unchecked", version: v.version, failed: ["changed"] };
  confirmed.set(cacheKey, result);
  return result.ok ? { ...result, id } : { ok: false, reason: "codex-unchecked", version: result.version, failed: result.failed };
}

// ── Taking the picture from Codex's folder ─────────────────────────────────────────────────────────────────────────────────
/** A thread id as Codex 0.179.0 writes it in `thread.started` (a UUID, lower-case hex). */
export const THREAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MADE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.png$/i;
/** The picture Codex's image tool saved for this run: the bytes of the one PNG in <CODEX_HOME>/generated_images/<thread>/.
 *  `thread` comes from the run's own events. Of Codex's folder, only the folder itself is resolved, generated_images and the
 *  thread's folder are looked at (lstat: each a real folder, never a link, and the thread's folder must resolve to itself), the
 *  thread's folder alone is listed, and the one picture alone is opened (O_NOFOLLOW, the open file the plain file lstat saw, with
 *  one name only: no hard link), before a byte is read.
 *  Nothing is written, moved or removed there: Codex's file stays where it is. Throws: failed (why thread: an odd id; why path:
 *  a link or a place outside), no-picture, many-pictures (count), not-picture, too-big. */
export async function takePicture(codexHome, thread) {
  if (typeof thread !== "string" || !THREAD_ID.test(thread)) throw fail("failed", { why: "thread" });
  let home;
  try { home = await fs.realpath(String(codexHome)); } catch { throw fail("no-picture", { why: "home" }); }
  const made = path.join(home, "generated_images"), dir = path.join(made, thread);
  const madeSeen = await fs.lstat(made).catch(() => null);
  if (!madeSeen) throw fail("no-picture", { why: "none" });
  if (!madeSeen.isDirectory()) throw fail("failed", { why: "path" }); // a link is never a directory to lstat
  const dirSeen = await fs.lstat(dir).catch(() => null);
  if (!dirSeen) throw fail("no-picture", { why: "none" });
  if (!dirSeen.isDirectory() || (await fs.realpath(dir).catch(() => null)) !== dir) throw fail("failed", { why: "path" });
  const names = (await fs.readdir(dir)).filter((n) => /\.png$/i.test(n)); // the one listing: this run's own thread folder
  if (!names.length) throw fail("no-picture", { why: "none" });
  if (names.length > 1) throw fail("many-pictures", { count: names.length });
  if (!MADE_NAME.test(names[0])) throw fail("not-picture", { why: "name" });
  const at = path.join(dir, names[0]);
  if (path.dirname(at) !== dir) throw fail("failed", { why: "path" });
  const seen = await fs.lstat(at).catch(() => null);
  if (!seen || !seen.isFile()) throw fail("not-picture", { why: "kind" });
  let handle;
  try { handle = await fs.open(at, fsc.constants.O_RDONLY | fsc.constants.O_NOFOLLOW); } catch { throw fail("not-picture", { why: "kind" }); }
  let bytes;
  try {
    const s = await handle.stat();
    if (!s.isFile() || s.dev !== seen.dev || s.ino !== seen.ino) throw fail("not-picture", { why: "kind" });
    // One name only: a hard link would make another file (a sign-in, another thread's picture) look like this run's.
    if (s.nlink !== 1) throw fail("not-picture", { why: "links" });
    if (s.size > PICTURE_MAX) throw fail("too-big", { bytes: s.size });
    bytes = Buffer.alloc(s.size);
    const { bytesRead } = await handle.read(bytes, 0, s.size, 0);
    if (bytesRead !== s.size) throw fail("not-picture", { why: "short" });
  } finally { await handle.close().catch(() => {}); }
  // The thread's folder is still the one looked at: not swapped for a link while it was read.
  const after = await fs.lstat(dir).catch(() => null);
  if (!after || !after.isDirectory() || after.dev !== dirSeen.dev || after.ino !== dirSeen.ino) throw fail("failed", { why: "path" });
  return bytes;
}

// ── The run ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Make one picture. `program`: confirmCodex's id ({ path, key }), looked at again just before the spawn. `reference`: { bytes,
 *  kind } or null. `forbidden`: folders the run's folder must not be inside (the files, the design systems, the app). `deadline`:
 *  when the 5-minute cap ends (it began before the version check). The shell is always off. → { bytes (a PNG written from the
 *  decoded pixels alone), info (pixelsInfo), ms, events, stripped, raw (the bytes as Codex saved them, for the proof's own
 *  checks; Baker's route keeps only `bytes`) }. `observe`, for the proof only: called once after Codex ends, with its events and
 *  stderr (the last 64 KB each, in memory) the argument list and the names left in the run's folder; the route passes none. Throws an error whose `reason` is one of picture-make.mjs's
 *  (stopped, timeout, usage-limit, codex-signed-out, no-picture, many-pictures, not-picture, too-big, failed, models-off,
 *  codex-not-installed, codex-unchecked). */
export async function runPicture({ program, words, reference = null, codexHome, forbidden = [], observe = null, deadline = Date.now() + pictureSeconds() * 1000, onAbort = () => {}, onStep = () => {} }) {
  const started = Date.now();
  const job = await fs.realpath(await ownTemp("picture"));
  try {
    for (const d of forbidden) { let r; try { r = await fs.realpath(d); } catch { continue; } if (job === r || job.startsWith(r + path.sep)) throw fail("failed", { why: "folder" }); }
    const referenceFile = reference ? `reference.${reference.kind}` : null;
    if (reference) await fs.writeFile(path.join(job, referenceFile), reference.bytes, { flag: "wx" });
    let events = 0, said = "", thread, threads = 0;
    const onLine = (line) => {
      let e; try { e = JSON.parse(line); } catch { return; }
      events++;
      // The run's own thread, where the image tool saves: one id, the first thread.started's; a second, different one is odd.
      if (e && e.type === "thread.started") { threads++; if (threads === 1) thread = e.thread_id; else if (e.thread_id !== thread) thread = null; }
      // An error's words, read for a spent allowance or a sign-out only: in memory, never kept.
      if (e && typeof e === "object" && /error|fail/i.test(String(e.type || ""))) said = (said + " " + JSON.stringify(e)).slice(-8192);
    };
    onStep({ step: "making" });
    const now = await programId(program.path);
    if (!now || now.key !== program.key) throw fail("codex-unchecked", { why: "changed" }); // the program changed since it was checked
    const place = await folderFor(program.path, codexHome); // resolved at each run, from the program's real path: an update moves it
    if (place.reason) throw fail("codex-unchecked", { why: "program-folder" });
    // Codex is told the same CODEX_HOME Baker reads the picture from.
    const args = pictureArgs({ job, codexHome, referenceFile, programFolder: place.folder, realHome: place.home });
    const r = await runOnce(program.path, args, { cwd: job, env: { ...codexEnv(), CODEX_HOME: String(codexHome) }, input: pictureInstruction(words, referenceFile), timeoutMs: deadline - Date.now(), onAbort, onLine });
    if (r.stopped) throw fail("stopped");
    if (r.timedOut) throw fail("timeout");
    onStep({ step: "checking" });
    const entries = await fs.readdir(job, { withFileTypes: true });
    if (observe) observe({ args, out: r.out, err: r.err, code: r.code, ms: Date.now() - started, names: entries.map((e) => e.name) });
    const extra = entries.filter((e) => e.name !== referenceFile);
    if (extra.length) throw fail("failed", { why: "extra", extra: extra.length }); // nothing may come back in the run's folder
    const ref = referenceFile && entries.find((e) => e.name === referenceFile);
    if (ref && !ref.isFile()) throw fail("failed", { why: "extra", extra: 1 });
    const quiet = () => { const w = `${said}\n${r.err}`; return USAGE_LIMIT.test(w) ? "usage-limit" : SIGNED_OUT.test(w) ? "codex-signed-out" : null; };
    if (threads === 0) throw fail(quiet() || "no-picture", { code: r.code, events });
    let bytes;
    try { bytes = await takePicture(codexHome, thread); } catch (e) { if (e.reason === "no-picture") throw fail(quiet() || "no-picture", { code: r.code, events }); throw e; }
    if (checkPicture(bytes).kind !== "png") throw fail("not-picture", { why: "type" });
    const clean = cleanPng(bytes);
    if (clean.reason) throw fail(clean.reason, { why: "png" });
    return { bytes: clean.bytes, info: clean.info, ms: Date.now() - started, events, stripped: bytes.length - clean.bytes.length, raw: bytes };
  } finally {
    await dropTemp(job);
  }
}

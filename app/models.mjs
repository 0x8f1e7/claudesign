// Model providers. Baker asks a model one kind of thing: here is a system text, an input text
// and a JSON schema; give back an object that fits the schema. Which model answers, and how it
// is reached, is a provider's business. Four kinds exist:
//
//   chatgpt      "Sign in with ChatGPT": the account signed in on this server pays with its plan (chatgpt.mjs)
//   claude-cli   the Claude Code command line, run headless with no tools
//   codex-cli    OpenAI's Codex command line, run headless in its read-only sandbox: it answers with
//                the ChatGPT account its owner signed in with, so there is no key to keep
//   anthropic    the Anthropic API (platform.claude.com), asked by Baker itself: no Claude Code in between, so a request
//                carries only Baker's own instructions (cached) and the material, billed to the key's Console account
//   openai       any server that speaks the OpenAI chat-completions API: OpenAI itself, a company
//                gateway, or a model running on this machine or the intranet
//
// Providers are listed on the server, in a JSON file (see models.example.json). The page chooses
// among them by id. It can also add one, within two lines that keep the server safe:
//
//   - An address never comes from the page. A model is added from a preset whose address is fixed
//     here (OpenAI, Gemini), or from the addresses the person running the server has allowed
//     (BAKER_MODEL_HOSTS). Otherwise the page could make the server call anything it can reach.
//   - A key never passes through the page. It is put on the server by its owner: in an
//     environment variable, or (macOS) in the system keychain with one terminal command. Baker
//     reads it when it asks the model; it is never written to a file, a log or a reply, and the
//     page learns only whether one is there.
//
// Every provider returns the same thing: { output, costUsd, ms, model }.

import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { account as chatgptAccount, hosts as chatgptHosts, runChatGPT, strict, usedBefore as chatgptUsedBefore } from "./chatgpt.mjs";
import { KIND_LABEL, sayFor, wordsFor } from "./renderer/src/model-words.mjs"; // the words, shared with the page (MS-3 §4)
import { webReads } from "./web-read.mjs"; // whether this Baker reads web pages (`webReads` in the state); web-read.mjs imports realModels from here

const KINDS = ["claude-cli", "codex-cli", "chatgpt", "anthropic", "openai"];
let home = null; // the list's file: what an account's sign-in is kept beside
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** What a model can be added from. An address is fixed here, or chosen from the server's own list (custom). */
export const PRESETS = {
  claude: { ...KIND_LABEL.claude, type: "claude-cli", key: false, models: ["sonnet", "opus", "haiku", "fable"] },
  anthropic: { ...KIND_LABEL.anthropic, type: "anthropic", baseUrl: "https://api.anthropic.com/v1", key: true, models: [] },
  chatgpt: { ...KIND_LABEL.chatgpt, type: "chatgpt", key: false, models: [] },
  codex: { ...KIND_LABEL.codex, type: "codex-cli", key: false, models: [] },
  openai: { ...KIND_LABEL.openai, type: "openai", baseUrl: "https://api.openai.com/v1", key: true, models: [] },
  gemini: { ...KIND_LABEL.gemini, type: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", key: true, models: [] },
  custom: { ...KIND_LABEL.custom, type: "openai", key: null, models: [] },
}; // labels and hints: model-words.mjs KIND_LABEL, worded for this computer (S3-W4)
/** The addresses a custom model may use: set by whoever runs the server, never by the page. */
export function allowedHosts() {
  return String(process.env.BAKER_MODEL_HOSTS || "").split(",").map((v) => v.trim()).filter(Boolean).flatMap((v) => {
    try { const u = new URL(v); return u.protocol === "https:" || u.protocol === "http:" ? [u.href.replace(/\/+$/, "")] : []; } catch { return []; }
  }).slice(0, 20);
}
export const locked = () => /^(1|true|yes)$/i.test(process.env.BAKER_MODELS_LOCKED || ""); // the list is fixed on this server
// ── Real model calls are off unless Baker is told (MS-7; owner, 2026-12-12) ──
// A real model program (claude, codex, ant) and a model host that is not on this computer are used only when whoever runs
// Baker sets BAKER_REAL_MODELS=1 (the Mac app does). Everything else works without it: a stand-in given by path, a model on
// this computer, and all the work done by hand (M2). Refused, a start or a call says models-off, never "not installed" or
// offline (F6).
/** The one reader of BAKER_REAL_MODELS, at call time (the checks change it while running). Only "1" turns models on. */
export const realModels = () => process.env.BAKER_REAL_MODELS === "1";
const PROGRAM_DIRS = () => [...String(process.env.PATH || "").split(":").filter((d) => path.isAbsolute(d)), path.join(os.homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
/** Whether `bin` would run the real `name` (claude, codex or ant). Judged by the file, never by its name: the real claude's
 *  realpath ends in its version, and the ChatGPT Site turns the plain name into a path. It is not real only when all hold:
 *  an absolute path; missing (nothing would run, so "not installed" stays true) or a script (#!); and not the same file as
 *  the `name` found on PATH, ~/.local/bin, /opt/homebrew/bin or /usr/local/bin. A script that itself runs the real program
 *  gets through: deliberate (every stand-in is a script), not an accident. */
export function realProgram(bin, name) {
  if (typeof bin !== "string" || !path.isAbsolute(bin)) return true; // the plain name is always the real one
  // Codex's own folders and the program are compared by their real paths, taken before anything is opened: a folder reached
  // through a link (a linked home, /var → /private/var, another spelling of a name) is still Codex's.
  const inside = insideOf(codexHomes(), { unknown: name === "codex" }); // a Codex folder that can't be known refuses only Codex
  const own = ownPlace(bin);
  if (own === null || inside(path.resolve(bin)) || inside(own)) return true; // its own place is in Codex's folder (or can't be known)
  let real;
  try { real = realPath(bin); } catch {
    try { fsSync.lstatSync(bin); } catch (e) { if (e?.code === "ENOENT") return false; } // nothing there: nothing would run ("not installed")
    return true; // there, but where it leads can't be known (a link to nowhere, a loop): counted as inside, never opened
  }
  if (inside(real)) return true; // in Codex's own folder: never opened here, and judged real (never started while models are off)
  try {
    const fd = fsSync.openSync(real, "r"), head = Buffer.alloc(2);
    try { fsSync.readSync(fd, head, 0, 2, 0); } finally { fsSync.closeSync(fd); }
    if (head.toString("latin1") !== "#!") return true; // a program (the real ones are Mach-O), or a copy of one
  } catch { return true; } // unreadable: judged real
  for (const dir of PROGRAM_DIRS()) { try { if (realPath(path.join(dir, name)) === real) return true; } catch {} }
  return false;
}
/** Whether `url` is on this computer: its hostname is localhost, 127.x.x.x or [::1], nothing else (not *.localhost, which a
 *  hosts file can send anywhere; not 0.0.0.0, [::ffff:127.0.0.1] or any name). */
export function localHost(url) {
  let h;
  try { h = new URL(url).hostname.toLowerCase(); } catch { return false; }
  return h === "localhost" || h === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h);
}
/** A real model program that may not be started now. */
export const programOff = (bin, name) => !realModels() && realProgram(bin, name);
/** A model host that may not be reached now. */
export const hostOff = (url) => !realModels() && !localHost(url);
/** A Terminal window that would run claude, codex or Claude Code's installer: its script runs the plain name, which no stand-in
 *  reaches, so it is refused while models are off, unless no window opens (BAKER_NO_TERMINAL). */
export const terminalOff = () => !realModels() && !process.env.BAKER_NO_TERMINAL;
/** What a refused start or call throws: the words key models-off. */
export const modelsOffError = () => Object.assign(new Error("models off"), { reason: "models-off", code: "MODELS_OFF" });
/** The guarded spawn of a model program (claude, codex, ant): throws models-off instead of starting a real one. */
export function modelSpawn(name, bin, args, opts) {
  if (programOff(bin, name)) throw modelsOffError();
  // Claude Code keeps no session folder of a call Baker starts (~/.claude/projects): nothing in Baker resumes one. Only where the version is known and has the flag; otherwise the call is as before.
  if (name === "claude" && args[0] === "-p" && !args.includes("--no-session-persistence") && knowsNoPersistence(bin)) args = ["-p", "--no-session-persistence", ...args.slice(1)];
  return spawn(bin, args, opts);
}
/** `--no-session-persistence` (print mode): on Claude Code 2.1.353, the version it was proven on (its `--help`, 2026-12-26). */
export const NO_PERSISTENCE_SINCE = [2, 1, 353];
const pathVersions = new Map();
/** The version of the Claude Code program bin runs, read from where it is installed and never by starting it: a “versions” folder
 *  in its real path (versions/2.1.353/… or versions/bundles/2.1.353@…/…), or the package.json beside it (or one folder up) when its
 *  name is Claude Code's. [x, y, z], or null when none of these says it. Cached by the real path and its change time. */
export function claudeVersionOf(bin) {
  try {
    let found = bin;
    if (!bin.includes("/")) found = (process.env.PATH || "").split(path.delimiter).filter(Boolean).map((d) => path.join(d, bin)).find((p) => { try { fsSync.accessSync(p, fsSync.constants.X_OK); return fsSync.statSync(p).isFile(); } catch { return false; } });
    if (!found) return null;
    const real = fsSync.realpathSync(found), key = `${real}|${fsSync.statSync(real).mtimeMs}`;
    if (pathVersions.has(key)) return pathVersions.get(key);
    const parts = real.split(path.sep), at = parts.lastIndexOf("versions"), X = /^(\d+)\.(\d+)\.(\d+)(?:@|$)/;
    let v = null;
    if (at >= 0) { const m = X.exec(parts[at + 1] || "") || (parts[at + 1] === "bundles" ? X.exec(parts[at + 2] || "") : null); if (m) v = m.slice(1, 4).map(Number); }
    if (!v) for (const dir of [path.dirname(real), path.dirname(path.dirname(real))]) {
      try { const pkg = JSON.parse(fsSync.readFileSync(path.join(dir, "package.json"), "utf8")); const m = pkg?.name === "@anthropic-ai/claude-code" && typeof pkg.version === "string" ? /^(\d+)\.(\d+)\.(\d+)/.exec(pkg.version) : null; if (m) { v = m.slice(1, 4).map(Number); break; } } catch {}
    }
    pathVersions.set(key, v);
    return v;
  } catch { return null; }
}
export function knowsNoPersistence(bin) {
  const v = claudeVersionOf(bin), [a, b, c] = NO_PERSISTENCE_SINCE;
  return !!v && (v[0] - a || v[1] - b || v[2] - c) >= 0;
}
/** The guarded fetch to a model host: rejects with models-off instead of leaving this computer. */
export const modelFetch = (url, init) => (hostOff(String(url)) ? Promise.reject(modelsOffError()) : fetch(url, init));
/** Whether a provider's requests would be refused now: its program is the real one, or its host is not on this computer. */
export function providerOff(p) {
  if (realModels()) return false;
  if (p.type === "claude-cli") return realProgram(process.env.BAKER_CLAUDE || "claude", "claude");
  if (p.type === "codex-cli") return realProgram(codexBin(), "codex");
  if (p.type === "chatgpt") return chatgptHosts().some((u) => !localHost(u)); // both its hosts must be on this computer
  return !localHost(p.baseUrl);
}

const keyVar = (id) => `BAKER_KEY_${id.toUpperCase().replace(/-/g, "_")}`;
const KEYCHAIN_SERVICE = "baker-model";

/** The providers to offer. With no file there is one: Claude Code, as set by BAKER_CLAUDE and BAKER_MODEL. */
export async function loadProviders(file) {
  home = file;
  const fallback = [{ id: "claude", name: "Claude (Claude Code)", type: "claude-cli", model: process.env.BAKER_MODEL || "sonnet", fallback: true }]; // fallback: offered because none is listed (describe and the state say so; never on a listed model)
  let list;
  try { list = JSON.parse(await fs.readFile(file, "utf8")); } catch { return fallback; }
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || typeof p !== "object" || !ID.test(p.id) || !KINDS.includes(p.type) || typeof p.model !== "string" || !p.model || out.some((o) => o.id === p.id)) continue;
    const provider = { id: p.id, name: typeof p.name === "string" && p.name ? p.name.slice(0, 60) : p.id, type: p.type, model: p.model.slice(0, 100) };
    if (p.type === "anthropic") {
      // Fixed: the key goes to Anthropic and nowhere else. (Whoever runs the server may point it at a stand-in; the checks do.)
      provider.baseUrl = process.env.BAKER_ANTHROPIC_URL || PRESETS.anthropic.baseUrl;
      provider.keyEnv = typeof p.keyEnv === "string" && /^[A-Z][A-Z0-9_]*$/.test(p.keyEnv) ? p.keyEnv : null;
      provider.key = "owner";
    }
    if (p.type === "openai") {
      let url;
      try { url = new URL(p.baseUrl); } catch { continue; }
      if (url.protocol !== "https:" && url.protocol !== "http:") continue;
      provider.baseUrl = url.href.replace(/\/+$/, "");
      provider.keyEnv = typeof p.keyEnv === "string" && /^[A-Z][A-Z0-9_]*$/.test(p.keyEnv) ? p.keyEnv : null;
      // "owner": the key is put on the server by its owner, under this model's id (a variable, or the keychain).
      provider.key = p.key === "owner" ? "owner" : null;
    }
    out.push(provider);
  }
  return out.length ? out : fallback;
}

// ── Keys ────────────────────────────────────────────────────────────────────
const held = new Map(); // id → { key, at }: a key found in the keychain, kept in memory for a minute (a call's; a check reads afresh)
/** The keychain's own tool. BAKER_SECURITY stands in for it (the checks: a script that never touches a keychain); only a plain
 *  absolute path is taken, as it is also written into the Terminal script that adds a key. */
export const securityBin = () => (/^\/[A-Za-z0-9._\/-]+$/.test(process.env.BAKER_SECURITY || "") ? process.env.BAKER_SECURITY : "/usr/bin/security");
/** The key of a provider that needs one, or null. Never logged, never returned to the page. fresh: read the keychain again
 *  (a check: a key added or replaced in Terminal is seen at once, and a refused one never outlives its refusal). */
async function keyOf(p, { fresh = false } = {}) {
  if (p.keyEnv) return process.env[p.keyEnv] || null;
  if (p.key !== "owner") return null;
  if (process.env[keyVar(p.id)]) return process.env[keyVar(p.id)];
  if (process.platform !== "darwin") return null;
  const kept = held.get(p.id);
  if (!fresh && kept && Date.now() - kept.at < 60000) return kept.key;
  // The system keychain, read with its own tool: an argument array, no shell, the id already checked against ID.
  const key = await new Promise((resolve) => {
    const child = spawn(securityBin(), ["find-generic-password", "-s", KEYCHAIN_SERVICE, "-a", p.id, "-w"], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => { child.kill(); resolve(null); }, 5000);
    child.stdout.on("data", (c) => { if (out.length < 4096) out += c; });
    child.on("error", () => { clearTimeout(timer); resolve(null); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0 && out.trim() ? out.trim() : null); });
  });
  if (key) held.set(p.id, { key, at: Date.now() }); else held.delete(p.id);
  return key;
}
export const needsKey = (p) => p.type === "anthropic" || (p.type === "openai" && (!!p.keyEnv || p.key === "owner"));
/** Whether Baker can have this model's key added in Terminal (K7): a key its owner puts in this Mac's keychain under the
 *  model's id, with no variable that would be read before it (an operator's keyEnv, or BAKER_KEY_<ID>). One rule for the
 *  route and for describe. */
export const canAddKey = (p) => !!p && p.key === "owner" && !p.keyEnv && !process.env[keyVar(p.id)] && process.platform === "darwin";
/** A key reason as the designer can act on it: key-missing and key-refused for a key Baker can't have added (canAddKey false:
 *  set by whoever runs Baker) are their "-elsewhere" twins, whose words name who sets it and offer nothing to press (MS-6c). */
const keyReason = (p, reason) => ((reason === "key-missing" || reason === "key-refused") && !canAddKey(p) ? `${reason}-elsewhere` : reason);
/** A key was just added in Terminal (or is about to be): forget what was held of it, and ask again at the next look. */
export function forgetKey(id) {
  held.delete(id);
  const k = S.keys.get(id);
  if (k) S.keys.set(id, { ...k, at: 0 });
}
/** The script Terminal runs to add a model's key to this Mac's keychain (K7). `security` asks for the key itself (-w last, no
 *  value) and echoes nothing; -U replaces a key that is there. Only the listed provider's id goes in (ID: lowercase letters,
 *  digits and hyphens), single-quoted; never its name, which is free text. */
export function keyScript(id) {
  if (!ID.test(id)) throw new Error("bad id");
  return [
    "#!/bin/zsh",
    `echo "Claudesign: the key for the model '${id}'."`,
    `echo "Paste the key and press Return. Nothing shows as you type. It goes into this computer's keychain, and Claudesign never shows it."`,
    "echo",
    `if ${securityBin()} add-generic-password -U -s ${KEYCHAIN_SERVICE} -a '${id}' -w; then`,
    `  echo; echo "Done. Go back to Claudesign: it updates by itself. You can close this window."`,
    "else",
    `  echo; echo "The key was not saved. Go back to Claudesign and press Add key in Terminal again. You can close this window."`,
    "fi",
    "",
  ].join("\n");
}

/** How Baker signs a request to the Anthropic API: the model's own key (its variable or the keychain), else the usual
 *  ANTHROPIC_API_KEY, else a Console sign-in made with Anthropic's command line (ant auth login), whose short-lived token
 *  it prints. Returns headers, or null when there is none. */
let antHeld = null; // { token, at }
async function anthropicAuth(p, { fresh = false } = {}) {
  const key = (await keyOf(p, { fresh })) || process.env.ANTHROPIC_API_KEY || null;
  if (key) return { "x-api-key": key };
  if (antHeld && Date.now() - antHeld.at < 60000) return { authorization: `Bearer ${antHeld.token}` };
  if (programOff(process.env.BAKER_ANT || "ant", "ant")) return null; // MS-7: the real ant prints a real token; not asked
  const token = await new Promise((resolve) => {
    const child = modelSpawn("ant", process.env.BAKER_ANT || "ant", ["auth", "print-credentials", "--access-token"], { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => { child.kill(); resolve(null); }, 5000);
    child.stdout.on("data", (c) => { if (out.length < 8192) out += c; });
    child.on("error", () => { clearTimeout(timer); resolve(null); });
    child.on("close", (code) => { clearTimeout(timer); resolve(code === 0 && /^\S+$/.test(out.trim()) ? out.trim() : null); });
  });
  antHeld = token ? { token, at: Date.now() } : null;
  return token ? { authorization: `Bearer ${token}` } : null;
}

// ── A ChatGPT account, through Codex ────────────────────────────────────────
// Codex keeps the sign-in itself; Baker only asks it whether there is one. Fixed commands, an
// argument array, no shell: nothing from a request reaches them.
const codexBin = () => process.env.BAKER_CODEX || "codex";
let signingIn = null;
/** Start Codex's own sign-in: it opens the browser of the person at this machine. Baker sees no password and no token. */
export async function startSignIn(file, id) {
  const p = (await loadProviders(file)).find((x) => x.id === id);
  if (!p || p.type !== "codex-cli") return { refuse: [404, "No such model to sign in to"] };
  if ((S.codex = await checkCodex()).off) { changed(); return { refuse: [409, sayFor("models-off")], reason: "models-off" }; } // MS-7: nothing is started
  if (!S.codex.installed) { changed(); return { refuse: [409, sayFor("codex-not-installed", { where: "settings" })], reason: "codex-not-installed" }; }
  if (signingIn) signingIn.kill();
  const child = signingIn = modelSpawn("codex", codexBin(), ["login"], { stdio: "ignore" });
  const timer = setTimeout(() => child.kill(), 5 * 60 * 1000); // a sign-in nobody finishes does not stay around
  // Its end is written into the state at once (MS-3 §3): Codex is asked again, a local question.
  const over = () => { clearTimeout(timer); if (signingIn === child) signingIn = null; checkCodex().then((v) => { S.codex = v; changed(); }); };
  child.on("error", over); child.on("close", over);
  return { id };
}

// ── Trusting this Mac's certificates (MS-3, M-c; owner, 2026-12-07) ─────────
// Baker's own calls (the Anthropic API, an OpenAI-compatible server, Sign in with ChatGPT, the connection check) trust
// what this Mac trusts as well as Node's own list. On a Mac whose network inspects TLS with a root the Mac trusts (a
// company gateway), a call with Node's list alone fails on the certificate, and Baker would blame the network for its
// own bug. Once, before the first outside call, never at start-up: Node's "default" list (its own roots, and
// NODE_EXTRA_CA_CERTS) plus the Mac's ("system"), each certificate once. A Node without these functions is left as it is.
let trust = null; // what was done, once: { set, roots } or { set: false, why }
export function trustThisMac() {
  if (trust) return trust;
  if (typeof tls.setDefaultCACertificates !== "function" || typeof tls.getCACertificates !== "function") return (trust = { set: false, why: "this Node can't" });
  try {
    const der = (pem) => String(pem).replace(/-----[^-]+-----|\s/g, ""), seen = new Set(), all = [];
    for (const pem of [...tls.getCACertificates("default"), ...tls.getCACertificates("system")]) if (!seen.has(der(pem))) { seen.add(der(pem)); all.push(pem); }
    tls.setDefaultCACertificates(all);
    trust = { set: true, roots: all.length };
  } catch (e) { trust = { set: false, why: String(e?.message || e).slice(0, 200) }; }
  return trust;
}

// ── Whether a model can be used: one state (MS-3, spec §1–§3, §5) ─────────────
// Found without a model call, a token or a private endpoint (M1): Claude Code and Codex are asked who is signed in, keys
// are looked up as a request would, the network is read from this computer's interfaces, and a connection check (a TLS
// handshake that sends no HTTP byte) runs only when someone presses Check again or a request meets a learned offline.
// Never on a timer. Everything is kept in memory and answered at once; stale parts are asked again in the background.
const FRESH_MS = 60000, FORCE_GAP_MS = 2000, PROBE_MS = 3000;
const S = {
  version: Date.now(), sig: "", checkedAt: null,
  claude: null,   // { at, bin, installed, signedIn (null: the check failed), authMethod, apiProvider, email, organization, plan, canPublish, why }
  codex: null,    // { at, bin, installed, signedIn, method: "chatgpt" | "key" | null, plugin, failed }
  found: null,    // { at, bin, found, ran, failed, off, usedBefore }: Codex as "Connect your AI" finds it (findCodex), never by its sign-in
  asking: { claude: null, codex: null }, // the programs' own check in flight (checkPrograms), one per program
  chatgpt: null,  // { at, signedIn, email, why }: Baker's own ChatGPT sign-in, read where it keeps it
  keys: new Map(), // provider id → { at, has }: a key looked up the slow way (the keychain, Anthropic's command line)
  network: { status: "unknown", reason: null, checkedAt: null, from: null },
  hosts: new Map(), // host → { ok, reason, at }: a host that failed while others answered
  iface: null,    // the interfaces' last reading: "outside" | "maybe-offline"
  busy: null,     // { kind, flow, system, since } while a model request holds the one lock
  running: null,  // the check in flight
  forcedAt: 0,
  // Learned from calls (spec §3): kept until what ends each is seen.
  lastOnline: null,      // { at, host }: the last host that answered (a call or a connection check)
  answered: new Map(),   // provider id → ms of its last answered call; survives the 60 s refresh
  limits: new Map(),     // provider id → { reason, until, at }: "may be reached" for 15 min; disables nothing
  refusedKeys: new Map(), // provider id → SHA-256 of the key that was refused, in memory only
  old: null,             // { at, version }: Claude Code said it is too old; version is `claude --version` when learned
};
const LIMIT_MS = 15 * 60 * 1000, WATCH_MS = 15000, AGAIN_MS = 3000;
const word = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, "").slice(0, n) : "");
const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
const LOOPBACK = (host) => { const h = String(host || "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase(); return h === "localhost" || h.endsWith(".localhost") || h === "::1" || /^127\./.test(h); };
/** A fixed model program (`name`: claude or codex), run with fixed words from the home folder: { missing } | { timedOut } |
 *  { code, out, err } | { off } (MS-7: a real one while models are off, never started). */
function ask(name, bin, args, ms) {
  return new Promise((resolve) => {
    let child;
    try { child = modelSpawn(name, bin, args, { cwd: os.homedir(), stdio: ["ignore", "pipe", "pipe"] }); } catch (e) { return resolve(e?.reason === "models-off" ? { off: true } : { missing: true }); }
    let out = "", err = "", over = false;
    const timer = setTimeout(() => { over = true; child.kill(); }, ms);
    child.stdout.on("data", (c) => { if (out.length < 65536) out += c; });
    child.stderr.on("data", (c) => { if (err.length < 4096) err += c; });
    child.on("error", (e) => { clearTimeout(timer); resolve(e.code === "ENOENT" ? { missing: true } : { failed: true, err: e.code || "" }); });
    child.on("close", (code) => { clearTimeout(timer); resolve(over ? { timedOut: true } : { code, out, err }); });
  });
}
const claudeAuthBin = () => process.env.BAKER_CLAUDE_AUTH || process.env.BAKER_CLAUDE || "claude";
/** Claude Code: who is signed in, by its own `auth status` (spec §2). The whole answer stays here, in memory: whose
 *  account it is goes only to /api/claude, never to the state. `ms` at most (20 s for the state's own check; "Connect your
 *  AI" gives less, CONNECT_CLAUDE_MS); past that the check failed (not "signed out"). `offline`: what it said on failing reads
 *  as no network; `expiresAt`: when its sign-in ends (ms), if it said. */
async function checkClaude(ms = 20000) {
  const bin = claudeAuthBin();
  if (programOff(bin, "claude")) return { at: Date.now(), bin, off: true, installed: null, signedIn: null }; // MS-7: not asked, and never read as not installed
  const r = await ask("claude", bin, ["auth", "status", "--json"], ms), at = Date.now();
  if (r.off) return { at, bin, off: true, installed: null, signedIn: null };
  if (r.missing) return { at, bin, installed: false, signedIn: false };
  if (r.timedOut || r.failed) return { at, bin, installed: true, signedIn: null, why: "Claude Code took too long to say who is signed in." };
  let a = null;
  try { a = JSON.parse(r.out); } catch {}
  if (!a || typeof a !== "object") return { at, bin, installed: true, signedIn: null, offline: CLAUDE_OFFLINE.test(`${r.out}\n${r.err}`), why: word(r.err.split("\n")[0], 200) || "Claude Code did not say who is signed in" };
  const signedIn = a.loggedIn === true;
  return { at, bin, installed: true, signedIn, authMethod: word(a.authMethod, 40), apiProvider: word(a.apiProvider, 40), email: word(a.email, 200), organization: word(a.orgName, 120), plan: word(a.subscriptionType, 40),
    expiresAt: whenOf(a.loginExpiresAt),
    canPublish: signedIn && a.authMethod === "claude.ai" }; // only an account signed in to claude.ai can publish an artifact; a key cannot
}
/** A time as a program states it, in ms: an ISO date, or a number of ms (seconds when it is too small to be ms). null otherwise. */
function whenOf(v) {
  if (typeof v === "number" && Number.isFinite(v) && v > 0) return v < 1e12 ? v * 1000 : v;
  if (typeof v === "string" && v.trim()) { const t = /^\d+$/.test(v.trim()) ? whenOf(Number(v.trim())) : Date.parse(v); return Number.isFinite(t) && t > 0 ? t : null; }
  return null;
}
/** Codex: `codex login status`, by its exit code and its words (signed in with ChatGPT or with a key); and whether OpenAI's
 *  Sites plugin is in its plugin folder (its manifest only). Never its sign-in file. */
async function checkCodex() {
  const bin = codexBin();
  if (programOff(bin, "codex")) return { at: Date.now(), bin, off: true, installed: null, signedIn: null }; // MS-7: not asked
  const r = await ask("codex", bin, ["login", "status"], 8000), at = Date.now();
  if (r.off) return { at, bin, off: true, installed: null, signedIn: null };
  if (r.missing) return { at, bin, installed: false, signedIn: false };
  if (r.timedOut || r.failed) return { at, bin, installed: true, signedIn: null, failed: true };
  const said = `${r.out}\n${r.err}`, signedIn = r.code === 0, method = !signedIn ? null : /logged in using chatgpt/i.test(said) ? "chatgpt" : /api key/i.test(said) ? "key" : null;
  return { at, bin, installed: true, signedIn, method, plugin: method === "chatgpt" ? await hasSitesPlugin() : null };
}
async function hasSitesPlugin() {
  const cache = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "plugins", "cache");
  for (const market of await fs.readdir(cache).catch(() => [])) for (const version of await fs.readdir(path.join(cache, market, "sites")).catch(() => [])) {
    try { const m = JSON.parse(await fs.readFile(path.join(cache, market, "sites", version, ".codex-plugin", "plugin.json"), "utf8")); if (m?.name === "sites" && m.author?.name === "OpenAI") return true; } catch {}
  }
  return false;
}
// ── "Connect your AI": the programs on this computer, and nothing else (shell-connect-agent-spec.md §7; Model, 2026-12-15) ──
// Asked by GET /api/model/state?programs=…: Claude Code by its own `auth status --json` (no token read), Codex by where it is
// (on PATH, or an app bundle) and its `--version`. Never a key, the keychain, `ant`, `codex login status`, the Sites plugin, a
// connection check, the state's whole check (checkAll) or a model call, and nothing in Codex's own folder (~/.codex,
// CODEX_HOME) is read or run: none of these can raise a macOS prompt. Codex's sign-in can't be learned within that, so it is
// never claimed: only Baker's own record of a past ChatGPT sign-in (usedBefore), read without the keychain.
// Bounds: `claude auth status --json` answered in 0.67 s on the owner's Mac (Model, 2026-12-15, one run); 6 s is about nine
// times that, so a slow start (a first run, a busy Mac) still answers, and a hung or offline one ends as "couldn't check"
// well before the state's own 20 s, which stays as it is. `codex --version` is not measured: 3 s for a local question.
const CONNECT_CLAUDE_MS = 6000, CONNECT_CODEX_MS = 3000, CONNECT_JOIN_MS = 8000;
export const PROGRAM_IDS = ["claude-code", "codex"];
const CODEX_APPS = () => ["/Applications/Codex.app", path.join(os.homedir(), "Applications", "Codex.app")];
/** A real path, as the system gives it (links followed, each name as spelled on disk). Throws when it can't be resolved. */
const realPath = (p) => (fsSync.realpathSync.native || fsSync.realpathSync)(p);
/** A folder's real path, also when it isn't there yet: its nearest folder that is there, resolved, and the rest as written.
 *  null when it can't be resolved for another reason (no access, a loop): such a folder holds everything (insideOf). */
function realFolder(d) {
  let cur = path.resolve(d);
  const rest = [];
  for (;;) {
    try { return path.join(realPath(cur), ...rest); } catch (e) { if (e?.code !== "ENOENT") return null; }
    const up = path.dirname(cur);
    if (up === cur) return null;
    rest.unshift(path.basename(cur)); cur = up;
  }
}
/** Where an entry itself is, its folder resolved and its own name kept (a final link not followed); null when unknown. */
const ownPlace = (p) => { const r = realFolder(path.dirname(path.resolve(p))); return r === null ? null : path.join(r, path.basename(p)); };
/** A folder's identity (device and inode), however it is spelled; null when it isn't a folder that is there. */
const folderId = (p) => { try { const st = fsSync.statSync(p); return st.isDirectory() ? `${st.dev}:${st.ino}` : null; } catch { return null; } };
/** Folders as written and by real path, the identity of each that is there, and `unknown` when one can't be known (not an
 *  absolute path, or not resolvable). */
function homesOf(dirs) {
  const paths = new Set(), ids = new Set();
  let unknown = false;
  for (const d of dirs) {
    if (typeof d !== "string" || !path.isAbsolute(d)) { unknown = true; continue; }
    paths.add(path.resolve(d));
    const real = realFolder(d);
    if (real === null) { unknown = true; continue; }
    paths.add(real);
    const id = folderId(real);
    if (id) ids.add(id);
  }
  return { paths: [...paths], ids, unknown };
}
/** Codex's own folders: never read, listed or run from on the connect route. A CODEX_HOME that isn't an absolute path (relative,
 *  or a literal “~”) depends on where Codex is started: it can't be known. */
const codexHomes = () => homesOf([process.env.CODEX_HOME, path.join(os.homedir(), ".codex")].filter((d) => typeof d === "string" && d !== ""));
/** Whether a place is in one of `homes`: by path (as written or real), or by identity, the place or a folder above it being one
 *  of them however it is spelled (a firmlink such as /System/Volumes/Data… keeps its spelling in a real path). `unknown`: whether
 *  a folder that can't be known counts as holding everything (for Codex's own program only). */
const insideOf = (homes, { unknown = true } = {}) => (p) => {
  if (unknown && homes.unknown) return true;
  if (homes.paths.some((h) => p === h || p.startsWith(h + path.sep))) return true;
  if (!homes.ids.size) return false;
  for (let cur = path.resolve(p); ; cur = path.dirname(cur)) {
    const id = folderId(cur);
    if (id && homes.ids.has(id)) return true;
    if (path.dirname(cur) === cur) return false;
  }
};
/** Where `bin` is, by metadata only and never inside Codex's own folders (`homes`): { where, real } for a program (`real`: the
 *  file its links end at, null when they lead into those folders, so it is not run), { app } for an app bundle, or null. An
 *  absolute `bin` is the only place looked at; a plain name is looked for in `dirs` (PATH), then in `apps`. */
export function locateCodex({ bin, dirs, apps, homes }) {
  const inside = insideOf(Array.isArray(homes) ? homesOf(homes) : homes);
  // A place by its real path, taken before it is run: { where, real }, or real null when it leads into Codex's folders or where
  // it leads can't be known (found, never run); null when nothing is there.
  const resolve = (p) => {
    const where = path.resolve(p);
    const own = ownPlace(where);
    if (own === null || inside(where) || inside(own)) return null; // a place in Codex's folder never counts
    let real;
    try { real = realPath(where); } catch (e) {
      try { fsSync.lstatSync(where); } catch { return null; } // nothing there
      return e?.code === "ENOENT" ? null : { where, real: null }; // a link to nowhere runs nothing; a loop or no access counts as inside
    }
    if (inside(real)) return { where, real: null }; // a link into it is found, not run
    let st; try { st = fsSync.statSync(real); } catch { return null; }
    return st.isFile() ? { where, real } : null;
  };
  const outside = (d) => { const r = path.resolve(d); if (inside(r)) return null; let real; try { real = realPath(r); } catch { return null; } return inside(real) ? null : real; };
  if (path.isAbsolute(bin)) return resolve(bin);
  if (!/^[A-Za-z0-9._-]+$/.test(bin)) return null;
  for (const dir of dirs) { if (!path.isAbsolute(dir) || !outside(dir)) continue; const spot = resolve(path.join(dir, bin)); if (spot) return spot; }
  const app = apps.find((a) => { const r = outside(a); if (!r) return false; try { return fsSync.statSync(r).isDirectory(); } catch { return false; } });
  return app ? { app } : null;
}
/** Codex for the connect route: { at, bin, found, ran, failed, usedBefore } | { at, bin, off } (MS-7). An app bundle is not
 *  run (a window could open), nor a link into Codex's folder; a program on PATH answers `--version`, or the check failed. */
async function findCodex(file) {
  const bin = codexBin(), at = Date.now();
  if (programOff(bin, "codex")) return { at, bin, off: true }; // MS-7: the plain name while models are off; nothing is looked up
  const spot = locateCodex({ bin, dirs: String(process.env.PATH || "").split(":"), apps: path.isAbsolute(bin) ? [] : CODEX_APPS(), homes: codexHomes() });
  const usedBefore = await chatgptUsedBefore(file).catch(() => null);
  if (!spot) return { at, bin, found: false, usedBefore };
  if (spot.app || !spot.real) return { at, bin, found: true, ran: false, usedBefore };
  const r = await ask("codex", spot.real, ["--version"], CONNECT_CODEX_MS);
  if (r.off) return { at: Date.now(), bin, off: true };
  if (r.missing) return { at: Date.now(), bin, found: false, usedBefore };
  return { at: Date.now(), bin, found: true, ran: true, failed: !!(r.timedOut || r.failed || r.code !== 0), usedBefore };
}
/** Start the asked programs' own check (`which`: PROGRAM_IDS, one or both), or join the one in flight: never awaited here.
 *  Claude Code's answer is the state's (S.claude, shared with Settings); Codex's is kept apart (S.found), so Settings' own
 *  check (`codex login status`, the Sites plugin) and the ChatGPT Site's gate are unchanged. */
export function checkPrograms(file, which) {
  if (which.includes("claude-code") && !S.asking.claude) {
    S.asking.claude = Promise.all([checkClaude(CONNECT_CLAUDE_MS).then((v) => { S.claude = v; }), S.old ? checkOld() : null]).catch(() => {}).finally(() => { S.asking.claude = null; changed(); });
  }
  if (which.includes("codex") && !S.asking.codex) {
    S.asking.codex = findCodex(file).then((v) => { S.found = v; }).catch(() => {}).finally(() => { S.asking.codex = null; changed(); });
  }
  changed();
}
/** Wait (CONNECT_JOIN_MS at most) until one of the asked programs' checks in flight ends; starts nothing. */
async function joinPrograms(which) {
  const flying = [which.includes("claude-code") && S.asking.claude, which.includes("codex") && S.asking.codex].filter(Boolean);
  if (!flying.length) return;
  let timer;
  await Promise.race([...flying, new Promise((r) => { timer = setTimeout(r, CONNECT_JOIN_MS); })]);
  clearTimeout(timer);
}
/** No network, as this computer knows it without sending anything: learned offline, or no outside address. */
const netDown = () => S.network.status === "offline" || S.iface === "maybe-offline";
/** Claude Code as the connect row reads it: the state's own status, with an ended sign-in (signed-out, claude-expired), a
 *  key login (ready, claude-key-account) and a failed check with no network (unknown, offline) told apart. */
function claudeConnect() {
  const own = claudeProgram(), c = S.claude;
  if (own.reason === "check-failed" && (c?.offline || netDown())) return { ...own, reason: "offline" };
  // Expired only when Claude Code says it is signed out and its sign-in ended in the past: it refreshes its own sign-in, so a
  // past date while it says signed in may still work, and reads ready (coordinating lead, 2026-12-15).
  if (own.reason === "claude-signed-out" && c?.expiresAt && c.expiresAt <= Date.now()) return { ...own, reason: "claude-expired" };
  if (own.status === "ready" && c.authMethod !== "claude.ai") return { ...own, reason: "claude-key-account" };
  return own;
}
/** Codex as the connect row reads it: found (found, codex-found), not found, couldn't check, models off, from the newer of
 *  the connect route's finding and Settings' own check (whether its program started). Never ready or signed out. */
function codexConnect() {
  if (programOff(codexBin(), "codex")) return { status: "not-set-up", reason: "models-off", checkedAt: null };
  const f = S.found?.bin === codexBin() ? S.found : null, c = S.codex?.bin === codexBin() ? S.codex : null;
  const use = f && (!c || f.at >= c.at) ? f : c ? { at: c.at, off: c.off, found: c.installed } : null;
  if (!use) return { status: "unknown", reason: "checking", checkedAt: null };
  const at = iso(use.at);
  if (use.off) return { status: "not-set-up", reason: "models-off", checkedAt: at };
  if (!use.found) return { status: "not-installed", reason: "codex-not-installed", checkedAt: at };
  if (use.failed) return { status: "unknown", reason: netDown() ? "offline" : "check-failed", checkedAt: at };
  return { status: "found", reason: "codex-found", checkedAt: at };
}
/** A key put in the environment is seen at once; the keychain and Anthropic's command line are asked in the check. */
const envKey = (p) => !!((p.keyEnv && process.env[p.keyEnv]) || (p.key === "owner" && !p.keyEnv && process.env[keyVar(p.id)]) || (p.type === "anthropic" && !p.keyEnv && process.env.ANTHROPIC_API_KEY));
async function checkKey(p) {
  const key = p.type === "anthropic" ? await anthropicAuth(p, { fresh: true }).catch(() => null) : await keyOf(p, { fresh: true }).catch(() => null); // a check reads the keychain afresh (K7)
  S.keys.set(p.id, { at: Date.now(), has: !!key });
  if (S.refusedKeys.has(p.id) && fingerprint(key) !== S.refusedKeys.get(p.id)) S.refusedKeys.delete(p.id); // another key: not the one refused
}
/** The fingerprint of a key put in the environment, as the call that was refused read it (the Anthropic API's as its header). */
function envFingerprint(p) {
  const v = (p.keyEnv && process.env[p.keyEnv]) || (p.key === "owner" && !p.keyEnv && process.env[keyVar(p.id)]) || (p.type === "anthropic" && !p.keyEnv && process.env.ANTHROPIC_API_KEY) || null;
  return fingerprint(p.type === "anthropic" && v ? { "x-api-key": v } : v);
}
/** A key as one SHA-256, in memory only: never sent, never logged. Only told apart from another key. */
const fingerprint = (key) => (key ? crypto.createHash("sha256").update(typeof key === "string" ? key : JSON.stringify(key)).digest("hex") : null);
const keyNeeded = (p) => p.type === "anthropic" || needsKey(p);
function keyStatus(p) {
  if (!keyNeeded(p) || envKey(p)) return "ok";
  const k = S.keys.get(p.id);
  return !k ? "unknown" : k.has ? "ok" : "missing";
}

/** The host a provider's requests go to, for the connection check; null when there is none to check (a loopback address
 *  is never offline, C9; Claude Code set up for a cloud other than Anthropic's is not Baker's to check). */
function hostOf(p) {
  if (process.env.BAKER_PROBE_TO === "none") return null; // the checks: no connection check at all, nothing leaves this computer
  let url = null;
  // A program that goes through a proxy (Claude Code and Codex read HTTPS_PROXY; Baker's own fetch does not) is not checked
  // directly: a handshake with its host could fail where the program's own way out works, and the watchdog would stop it.
  const proxied = !!(process.env.HTTPS_PROXY || process.env.https_proxy);
  if (p.type === "claude-cli") { if ((S.claude?.apiProvider && S.claude.apiProvider !== "firstParty") || proxied) return null; url = process.env.ANTHROPIC_BASE_URL || "https://api.anthropic.com"; }
  else if (p.type === "codex-cli") { if (proxied) return null; url = "https://chatgpt.com"; }
  else if (p.type === "chatgpt") url = process.env.BAKER_CHATGPT_API || "https://api.openai.com/v1";
  else url = p.baseUrl || null;
  let u;
  try { u = new URL(url); } catch { return null; }
  // Only an https address can be checked with a TLS handshake; a model on plain http (a gateway, the intranet) is not watched.
  return u.protocol !== "https:" || LOOPBACK(u.host) ? null : u.host;
}
const TLS_CODES = /^(UNABLE_TO_GET_ISSUER_CERT_LOCALLY|UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_.*|ERR_TLS_CERT_ALTNAME_INVALID|HOSTNAME_MISMATCH)$/;
/** One connection check (M-b): a TLS handshake with `host`, sending a ClientHello that names the host and no HTTP byte,
 *  trusting what Baker's calls trust (Node's and this Mac's roots, M-c). 3 s at most (M-d). → { ok, reason, code, ms }.
 *  BAKER_PROBE_TO ("address:port") sends it elsewhere, under the same name: for the checks only. */
export function probe(host) {
  trustThisMac();
  const started = Date.now(), [name, port = "443"] = host.split(/:(?=\d+$)/);
  const to = /^[A-Za-z0-9.:[\]-]+:\d+$/.test(process.env.BAKER_PROBE_TO || "") ? process.env.BAKER_PROBE_TO.split(/:(?=\d+$)/) : [name, port];
  // MS-7: while models are off, nothing is sent to a model's host, and a check not made says nothing of the network ({ skipped }).
  if (hostOff(`https://${to[0].includes(":") && !to[0].startsWith("[") ? `[${to[0]}]` : to[0]}/`)) return Promise.resolve({ ok: false, skipped: true, code: null, reason: null, ms: 0 });
  return new Promise((resolve) => {
    let done = false;
    const end = (ok, code = null) => { if (done) return; done = true; clearTimeout(timer); socket.destroy(); resolve({ ok, code, reason: ok ? null : TLS_CODES.test(code || "") ? "network-filter" : "offline", ms: Date.now() - started }); };
    let socket;
    const timer = setTimeout(() => end(false, "ETIMEDOUT"), PROBE_MS);
    try { socket = tls.connect({ host: to[0].replace(/^\[|\]$/g, ""), port: Number(to[1]), servername: /^[\d.]+$|:/.test(name) ? undefined : name }); } catch (e) { socket = { destroy() {} }; return end(false, e.code || "ERROR"); }
    socket.once("secureConnect", () => end(true));
    socket.once("error", (e) => end(false, e.code || "ERROR"));
  });
}

/** What this computer's interfaces say (D1, M-i): an address outside the computer, or none ("maybe offline"). Local, sends
 *  nothing. A change from none to an outside address clears a learned offline; the interfaces never set it.
 *  BAKER_INTERFACES ("outside" | "maybe-offline") stands in for them: for the checks only. */
function readInterfaces() {
  let now = process.env.BAKER_INTERFACES;
  if (now !== "outside" && now !== "maybe-offline") {
    now = "maybe-offline";
    for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (!a.internal && !(a.family === "IPv6" && /^fe80/i.test(a.address)) && !/^169\.254\./.test(a.address)) now = "outside";
  }
  const before = S.iface;
  S.iface = now;
  if (S.network.status === "offline") { if (before === "maybe-offline" && now === "outside") clearOffline("interfaces"); }
  else if (now === "maybe-offline") S.network = { status: "unknown", reason: "maybe-offline", checkedAt: iso(Date.now()), from: "interfaces" };
  else if (S.network.reason === "maybe-offline") S.network = { status: "unknown", reason: null, checkedAt: iso(Date.now()), from: "interfaces" };
  changed();
}
function clearOffline(from) {
  S.network = { status: "unknown", reason: S.iface === "maybe-offline" ? "maybe-offline" : null, checkedAt: iso(Date.now()), from };
  S.hosts.clear();
  changed();
}
/** What one round of connection checks showed: online if any host answered; offline (or blocked by the network's filter)
 *  if none did; a host that failed while another answered is unreachable on its own. */
function learnNetwork(results) {
  const at = Date.now();
  if (!results.length) return;
  if (results.some((r) => r.ok)) {
    S.network = { status: "online", reason: null, checkedAt: iso(at), from: "probe" };
    S.lastOnline = { at, host: results.find((r) => r.ok).host };
    S.hosts.clear();
    for (const r of results) if (!r.ok) S.hosts.set(r.host, { ok: false, reason: r.reason === "network-filter" ? "network-filter" : "unreachable", at });
  } else S.network = { status: "offline", reason: results.some((r) => r.reason === "network-filter") ? "network-filter" : "offline", checkedAt: iso(at), from: "probe" };
  changed();
}
const probeAll = async (hosts) => learnNetwork((await Promise.all([...new Set(hosts)].map(async (host) => ({ host, ...(await probe(host)) })))).filter((r) => !r.skipped));

/** Ask everything again: both programs, Baker's own ChatGPT sign-in and every key. One at a time: a second ask joins it. */
function checkAll(file) {
  if (S.running) return S.running;
  S.running = (async () => {
    const providers = await loadProviders(file);
    const jobs = [checkClaude().then((v) => { S.claude = v; }), checkCodex().then((v) => { S.codex = v; })];
    if (providers.some((p) => p.type === "chatgpt")) jobs.push(chatgptAccount(file).then((a) => { S.chatgpt = { ...a, at: Date.now() }; }));
    for (const p of providers) if (keyNeeded(p) && !envKey(p)) jobs.push(checkKey(p));
    if (S.old) jobs.push(checkOld()); // while update-needed is held: has Claude Code changed since it was learned?
    await Promise.all(jobs.map((j) => j.catch(() => {})));
    S.checkedAt = Date.now();
  })().finally(() => { S.running = null; changed(); });
  changed();
  return S.running;
}
const isStale = (providers) => !S.claude || !S.codex || Date.now() - Math.min(S.claude.at, S.codex.at) > FRESH_MS || S.claude.bin !== claudeAuthBin() || S.codex.bin !== codexBin()
  || !!S.claude.off !== programOff(claudeAuthBin(), "claude") || !!S.codex.off !== programOff(codexBin(), "codex") // MS-7: models turned on or off since
  || providers.some((p) => (p.type === "chatgpt" && (!S.chatgpt || Date.now() - S.chatgpt.at > FRESH_MS)) || (keyNeeded(p) && !envKey(p) && (!S.keys.has(p.id) || Date.now() - S.keys.get(p.id).at > FRESH_MS)));
/** The check the server starts by itself: after it listens (never before, M2), and when a GET finds the state stale. Not awaited. */
export async function refreshIfStale(file) {
  if (!S.running && isStale(await loadProviders(file))) checkAll(file).catch(() => {});
}
/** A forced check (?wait=1, Check again, /api/claude?fresh=1): every program and key again, whatever its age, joined into
 *  the one in flight and not repeated within 2 s. Never a connection check (D1). */
export function forceCheck(file) {
  if (S.running) return S.running;
  if (Date.now() - S.forcedAt < FORCE_GAP_MS && S.claude?.bin === claudeAuthBin() && S.codex?.bin === codexBin() && !!S.claude?.off === programOff(claudeAuthBin(), "claude") && !!S.codex?.off === programOff(codexBin(), "codex")) return Promise.resolve();
  S.forcedAt = Date.now();
  return checkAll(file);
}
/** POST /api/model/check: the forced check; with network, one connection check of each host the listed models use (3 s at
 *  most), which clears a learned offline when it connects and learns it when it fails; without, a learned offline is
 *  cleared and nothing leaves this computer (L-g). */
export async function checkNow(file, { network }) {
  readInterfaces();
  if (!network) { if (S.network.status === "offline" || S.hosts.size) clearOffline("page"); return forceCheck(file); }
  const providers = await loadProviders(file);
  const hosts = providers.map(hostOf).filter(Boolean);
  await Promise.all([forceCheck(file), hosts.length ? probeAll(hosts) : null]);
}
/** One more thing to know: a sign-in, a key or a model added or removed, written at once with a local look (spec §3).
 *  With no id: Baker's own ChatGPT sign-in (its callback, its sign-out), read only while a ChatGPT model is listed: the
 *  callback answers any visit, and with none listed (so no sign-in under way: one starts only from a listed model) there is
 *  nothing to know, and the keychain is not asked (2026-12-14). */
export async function recheckProvider(file, id) {
  const providers = await loadProviders(file), p = id ? providers.find((x) => x.id === id) : null;
  if ((!id && providers.some((x) => x.type === "chatgpt")) || p?.type === "chatgpt") S.chatgpt = { ...(await chatgptAccount(file)), at: Date.now() };
  if (p && keyNeeded(p) && !envKey(p)) await checkKey(p);
  if (id && !p) S.keys.delete(id);
  changed();
}
/** Claude Code's state needs asking again (a sign-in, an install or an update started in Terminal). */
export function forgetClaude() { if (S.claude) S.claude = { ...S.claude, at: 0 }; }
/** `claude --version`, while update-needed is held (0.12 s): the first reading is the one it was learned at; a different one
 *  later ends it. */
async function checkOld() {
  if (programOff(process.env.BAKER_CLAUDE || "claude", "claude")) return; // MS-7: not asked
  const r = await ask("claude", process.env.BAKER_CLAUDE || "claude", ["--version"], 5000);
  const v = r.code === 0 ? word(r.out.trim().split("\n")[0], 80) : null;
  if (!S.old || !v) return;
  if (S.old.version == null) S.old = { ...S.old, version: v };
  else if (v !== S.old.version) { S.old = null; changed(); }
}
/** Claude Code's own update, run in Terminal (/api/claude/update), reported success at `atMs`: update-needed ends. */
export function claudeUpdated(atMs) { if (S.old && atMs > S.old.at) { S.old = null; changed(); } }

// The words a status is read by are keys (model-words.mjs, MS-3 §4); the state carries no sentence.
const OFF = ["not-installed", "signed-out", "not-set-up", "update-needed", "offline"];
// models-off (MS-7) is read at call time, before anything learned: it is the first reason, for every provider.
function claudeProgram() {
  if (programOff(claudeAuthBin(), "claude")) return { status: "not-set-up", reason: "models-off", checkedAt: null };
  const c = S.claude;
  if (!c || c.bin !== claudeAuthBin()) return { status: "unknown", reason: "checking", checkedAt: null };
  const at = iso(c.at);
  return !c.installed ? { status: "not-installed", reason: "claude-not-installed", checkedAt: at } : c.signedIn === null ? { status: "unknown", reason: "check-failed", checkedAt: at }
    : !c.signedIn ? { status: "signed-out", reason: "claude-signed-out", checkedAt: at } : S.old ? { status: "update-needed", reason: "claude-old", checkedAt: at } : { status: "ready", reason: null, checkedAt: at };
}
function codexProgram() {
  if (programOff(codexBin(), "codex")) return { status: "not-set-up", reason: "models-off", checkedAt: null };
  const c = S.codex;
  if (!c || c.bin !== codexBin()) return { status: "unknown", reason: "checking", checkedAt: null };
  const at = iso(c.at);
  return !c.installed ? { status: "not-installed", reason: "codex-not-installed", checkedAt: at } : c.signedIn === null ? { status: "unknown", reason: "check-failed", checkedAt: at }
    : !c.signedIn ? { status: "signed-out", reason: "codex-signed-out", checkedAt: at } : { status: "ready", reason: null, checkedAt: at };
}
/** Codex as “Make a picture…” needs it: null when it is installed and signed
 *  in with a ChatGPT account, else the reason (models-off, codex-not-installed, codex-signed-out, signed-in-with-key, failed).
 *  A picture uses the plan, never a key, so a key sign-in refuses (ux §1, reason 4). Asked fresh when the state doesn't know
 *  or is older than 8 seconds (as the Site's own check): a sign-out in Terminal since is said before a run, not after it. */
export async function codexForPictures() {
  if (programOff(codexBin(), "codex")) return "models-off";
  if (!S.codex || S.codex.bin !== codexBin() || S.codex.signedIn === null || (S.codex.signedIn && !S.codex.method) || Date.now() - (S.codex.at || 0) > 8000) { S.codex = await checkCodex(); changed(); }
  const c = S.codex;
  return c.off ? "models-off" : !c.installed ? "codex-not-installed" : c.signedIn === null ? "failed" : !c.signedIn ? "codex-signed-out" : c.method === "key" ? "signed-in-with-key" : null;
}
/** Offline for this host: the network learned offline (not yet cleared), or this host failed while others answered. */
function offlineFor(host) {
  if (!host) return null;
  if (S.network.status === "offline") return S.network.reason || "offline";
  return S.hosts.get(host)?.reason || null;
}
/** A provider's status, the first that applies (spec §1): its program or account, its key, offline, then unknown, then ready. */
function entryOf(p) {
  const program = p.type === "claude-cli" ? "claude-code" : p.type === "codex-cli" ? "codex" : null;
  const base = { id: p.id, name: p.name, type: p.type, ...(p.fallback === true ? { fallback: true } : {}), program, from: "check", until: null, answeredAt: iso(S.answered.get(p.id)) };
  const own = program === "claude-code" ? claudeProgram() : program === "codex" ? codexProgram() : null;
  const at = own?.checkedAt ?? iso(p.type === "chatgpt" ? S.chatgpt?.at : S.keys.get(p.id)?.at) ?? null;
  const is = (status, reason, from = "check") => ({ ...base, status, reason, checkedAt: at, from });
  const ownFrom = program === "claude-code" ? S.claude?.from : program === "codex" ? S.codex?.from : S.chatgpt?.from;
  // 0. models off (MS-7); 1. its program not installed or signed out; 2. no key, or a refused one; 3. update-needed;
  // 4. offline; 5. a limit; 6. unknown; 7. ready (spec §1).
  if (own?.reason === "models-off" || providerOff(p)) return is("not-set-up", "models-off");
  if (own && (own.status === "not-installed" || own.status === "signed-out")) return is(own.status, own.reason, ownFrom || "check");
  if (p.type === "chatgpt" && S.chatgpt && !S.chatgpt.signedIn) return is("signed-out", "chatgpt-signed-out", ownFrom || "check");
  const key = keyStatus(p);
  if (key === "missing") return is("not-set-up", keyReason(p, "key-missing"), S.keys.get(p.id)?.from || "check");
  if (S.refusedKeys.has(p.id) && envKey(p) && envFingerprint(p) !== S.refusedKeys.get(p.id)) S.refusedKeys.delete(p.id); // a key in the environment, changed since
  if (S.refusedKeys.has(p.id)) return is("not-set-up", keyReason(p, "key-refused"), "call");
  if (own?.status === "update-needed") return is("update-needed", own.reason, "call");
  const off = offlineFor(hostOf(p));
  if (off) return is("offline", off, S.network.from === "call" ? "call" : "check");
  const limit = limitOf(p.id);
  if (limit) return { ...is("limit", limit.reason, "call"), until: limit.until };
  if (own && own.status === "unknown") return is("unknown", own.reason);
  if ((p.type === "chatgpt" && !S.chatgpt) || key === "unknown") return is("unknown", "checking");
  return is("ready", null);
}
/** A limit learned from a call, held 15 min (D2); null once it has passed. */
function limitOf(id) {
  const l = S.limits.get(id);
  if (l && Date.now() - l.at > LIMIT_MS) { S.limits.delete(id); return null; }
  return l || null;
}
/** Whether a provider is set up (MS-3 §1, S5): what it lacks is something only its owner can do. `update-needed` is set up
 *  but gated; unknown is set up. Read from the state: no program is asked here. */
export const ready = (p) => !["not-installed", "signed-out", "not-set-up"].includes(entryOf(p).status);
function programs() {
  const claude = claudeProgram(), codex = codexProgram(), anthropic = hostOf({ type: "claude-cli" }) ?? "api.anthropic.com";
  const derived = (own, extra) => (own.status !== "ready" ? { status: own.status, reason: own.reason } : extra() || { status: "ready", reason: null });
  // Each program's own status is the connect row's (claudeConnect, codexConnect), with `asking` while its own check runs;
  // `artifacts` and `sites` are Settings' and the gates' as they were. No email, organization or plan.
  const used = S.found?.bin === codexBin() && typeof S.found.usedBefore === "boolean" ? { usedBefore: S.found.usedBefore } : {};
  return {
    "claude-code": { ...claudeConnect(), asking: !!S.asking.claude, artifacts: derived(claude, () => (S.claude.authMethod !== "claude.ai" ? { status: "signed-out", reason: "claude-key-account" } : offlineFor(anthropic) ? { status: "offline", reason: offlineFor(anthropic) } : null)) },
    codex: { ...codexConnect(), asking: !!S.asking.codex, ...used, sites: derived(codex, () => (S.codex.method === "key" ? { status: "signed-out", reason: "codex-key-account" } : !S.codex.plugin ? { status: "not-set-up", reason: "codex-no-plugin" } : offlineFor("chatgpt.com") ? { status: "offline", reason: offlineFor("chatgpt.com") } : null)) },
    ...(process.platform === "darwin" ? {} : { terminal: false }), // off macOS no Terminal opens to install, sign in or update (spec §2)
  };
}
/** The version moves when anything a page draws from changes (not when a time alone does): compare with !==. */
function changed() {
  const sig = JSON.stringify([claudeProgram(), codexProgram(), claudeConnect(), codexConnect(), !!S.asking.claude, !!S.asking.codex, S.found?.usedBefore ?? null, S.chatgpt?.signedIn ?? null, [...S.keys].map(([id, k]) => [id, k.has]), S.network.status, S.network.reason, [...S.hosts], S.busy, !!S.running,
    [...S.limits].map(([id, l]) => [id, l.reason, l.until]), [...S.refusedKeys.keys()], !!S.old, [...S.answered]].map((x) => (x && typeof x === "object" && "checkedAt" in x ? { ...x, checkedAt: 0 } : x)));
  if (sig !== S.sig) { S.sig = sig; S.version = Math.max(S.version + 1, Date.now()); }
}
/** GET /api/model/state (spec §1): answered from memory; a stale part is asked again in the background. `programs` only for
 *  a Baker on one's own computer. No email, organization or plan, ever. `programs: which` (one's own computer only, "Connect
 *  your AI"): the asked programs' own check is started or joined instead, and nothing else is asked (no checkAll); with
 *  `join`, the answer waits for one of them to end and starts nothing. The answer is the whole state either way. */
export async function modelState(file, { local, programs: which = null, join = false }) {
  readInterfaces();
  const providers = await loadProviders(file);
  if (which && local) { if (join) await joinPrograms(which); else checkPrograms(file, which); }
  else if (!S.running && isStale(providers)) checkAll(file).catch(() => {});
  const entries = providers.map(entryOf);
  changed(); // a limit that has passed, or a key changed in the environment, ends as the entries are read: the version moves
  return { version: S.version, checkedAt: iso(S.checkedAt), checking: !!S.running, network: { ...S.network }, busy: S.busy, webReads: webReads(), ...(local ? { programs: programs() } : {}), providers: entries };
}
/** The one model request running, for the state (C4); null when none. */
export function setBusy(busy) { S.busy = busy ? { kind: busy.kind || null, flow: busy.flow || null, system: busy.system || null, since: new Date().toISOString() } : null; changed(); }
/** The gate's first half (spec §5): a provider its owner must set up first is refused with 409 and its reason, before
 *  anything is sent or written. null: it may go on (unknown and limit go on). */
export function refusalOf(p) {
  const e = entryOf(p);
  return ["not-installed", "signed-out", "not-set-up", "update-needed"].includes(e.status) ? { code: 409, reason: e.reason } : null;
}
/** The gate's second half (M-h): while offline is learned for this provider's host, one connection check is awaited. It
 *  fails (10–20 ms offline): 503 and the reason, nothing spawned. It connects (about 0.13 s): offline is cleared and the
 *  request goes. A stale guess never refuses, and nothing is probed when offline is not learned. */
export async function offlineGate(p) {
  readInterfaces();
  const host = hostOf(p);
  return offlineFor(host) ? checkHost(host) : null;
}
/** One connection check of `host`, awaited, and what it showed written into the state: null when it connected, else
 *  { code: 503, reason }. */
async function checkHost(host) {
  const r = await probe(host);
  if (r.skipped) return null; // MS-7: not checked, so nothing is learned; the request's own gate refuses what is off
  if (r.ok) { learnOnline(host, "probe"); return null; }
  return { code: 503, reason: learnHostFailed(host, r.reason, "probe") };
}
/** `host` could not be reached for `reason` ("offline" or "network-filter"): the network is offline, unless another host
 *  answered within the last minute, when only this one is unreachable (or filtered). Gives the reason the state now has. */
function learnHostFailed(host, reason, from) {
  const now = Date.now();
  if (S.network.status !== "offline" && S.lastOnline && S.lastOnline.host !== host && now - S.lastOnline.at < FRESH_MS) S.hosts.set(host, { ok: false, reason: reason === "network-filter" ? "network-filter" : "unreachable", at: now });
  else S.network = { status: "offline", reason: reason === "network-filter" ? "network-filter" : "offline", checkedAt: iso(now), from };
  changed();
  return offlineFor(host) || reason;
}
/** A host answered (a connection check or a call): the network is online and a learned offline ends (spec §3). */
function learnOnline(host, from) {
  S.network = { status: "online", reason: null, checkedAt: iso(Date.now()), from };
  S.hosts.delete(host);
  S.lastOnline = { at: Date.now(), host };
  changed();
}
/** The gate of the Claude canvas's sync, pull and comments, a design system's pull and publish (`artifacts`), and the ChatGPT
 *  Site (`sites`), before anything is written (spec §5, §9 (a)): what its owner must set up first is 409 with its reason;
 *  then the network as offlineGate does. `always`: one connection check whatever is learned (a design system's pull and
 *  publish, the owner's (a)). `programs: false` leaves the program to the caller's own check (the ChatGPT Site asks Codex
 *  itself, fresh, as Share always has). null: it may go on. */
// `terminal`: the action runs in a Terminal window, whose script runs the plain `claude` (MS-7: refused while models are off,
// whatever stand-in the state's check reads, unless no window opens).
export async function programGate(which, { always = false, programs: own = true, terminal = false } = {}) {
  readInterfaces();
  if (terminal && terminalOff()) return { code: 409, reason: "models-off" };
  if (which === "artifacts" && !terminal && programOff(process.env.BAKER_CLAUDE || "claude", "claude")) return { code: 409, reason: "models-off" }; // unattended, Claude Code itself is run
  const entry = which === "sites" ? programs().codex.sites : programs()["claude-code"].artifacts;
  if (own && ["not-installed", "signed-out", "not-set-up", "update-needed"].includes(entry.status)) return { code: 409, reason: entry.reason };
  const host = which === "sites" ? hostOf({ type: "codex-cli" }) : hostOf({ type: "claude-cli" });
  if (!host || (!always && !offlineFor(host))) return null;
  return checkHost(host);
}

// ── Learning from calls (spec §3, §5): what a call showed is written into the state, from: "call" ──
const NET_OFFLINE = /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|ENETDOWN|UND_ERR_CONNECT_TIMEOUT)$/;
/** A failed fetch's network cause, by its code (Node gives `fetch failed` with the code in e.cause): "network filter" for a
 *  certificate this computer does not trust, "offline" for no route, no name or no connection; null for anything else. */
function networkCause(e) {
  const codes = [e?.code, e?.cause?.code, e?.cause?.cause?.code, ...(Array.isArray(e?.cause?.errors) ? e.cause.errors.map((x) => x?.code) : [])].filter((c) => typeof c === "string");
  if (codes.some((c) => TLS_CODES.test(c))) return "network filter";
  if (codes.some((c) => NET_OFFLINE.test(c))) return "offline";
  return !codes.length && e?.name === "TypeError" && /fetch failed/i.test(String(e?.message)) ? "offline" : null;
}
/** What a call's failure is, as a words key (model-words.mjs): one table for every provider. */
const FAILURE = { timeout: "timeout", "not configured": "key-missing", "not authorized": "key-refused", "signed out": "chatgpt-signed-out", "usage limit": "chatgpt-limit",
  "no pictures": "no-pictures", "no documents": "no-documents", "not eligible": "not-eligible", "claude signed out": "claude-signed-out", "claude model": "model-not-on-plan",
  "claude limit": "claude-limit", "claude budget": "budget", "claude old": "claude-old", "claude form": "form", "api credit": "api-credit", "api model": "model-not-on-plan",
  "api limit": "api-limit", "models off": "models-off", refused: "refused", offline: "offline", "network filter": "network-filter", stopped: "stopped", "no result": "no-answer" };
export function failureReason(p, e) {
  if (typeof e?.reason === "string") return e.reason;
  if (e?.message === "not installed") return p?.type === "codex-cli" ? "codex-not-installed" : "claude-not-installed";
  if (/^status 429$/.test(String(e?.message))) return "api-limit"; // an OpenAI-compatible server's rate limit
  return FAILURE[e?.message] || (networkCause(e) === "network filter" ? "network-filter" : networkCause(e) ? "offline" : "no-answer");
}
/** A call failed with `reason`: write what it showed, and give the reason as the state now words it (offline may be
 *  unreachable, when another host answered within the last minute). */
async function learnFailure(p, reason, e) {
  const now = Date.now(), host = hostOf(p);
  if (reason === "offline" || reason === "network-filter") {
    if (!host) return reason === "offline" ? "unreachable" : reason; // a model on this computer (or not Baker's to check): never "this computer is offline"
    return learnHostFailed(host, reason, "call");
  }
  if (reason === "claude-signed-out" && S.claude) S.claude = { ...S.claude, signedIn: false, from: "call" };
  else if (reason === "claude-not-installed" && S.claude) S.claude = { ...S.claude, installed: false, signedIn: false, from: "call" };
  else if (reason === "codex-not-installed" && S.codex) S.codex = { ...S.codex, installed: false, signedIn: false, from: "call" };
  else if (reason === "chatgpt-signed-out" && S.chatgpt) S.chatgpt = { ...S.chatgpt, signedIn: false, from: "call" };
  else if (reason === "key-missing" && keyNeeded(p) && !envKey(p)) S.keys.set(p.id, { at: now, has: false, from: "call" });
  else if (reason === "key-refused" && keyNeeded(p)) { S.refusedKeys.set(p.id, fingerprint(p.type === "anthropic" ? await anthropicAuth(p).catch(() => null) : await keyOf(p).catch(() => null)) || "none"); held.delete(p.id); } // the refused key is not kept: the next call reads the keychain again
  else if (reason === "claude-old") { S.old = { at: now, version: null }; checkOld().catch(() => {}); }
  else if (["claude-limit", "chatgpt-limit", "api-limit", "api-credit"].includes(reason)) S.limits.set(p.id, { reason, until: typeof e?.until === "string" && e.until ? e.until : null, at: now });
  changed();
  return keyReason(p, reason);
}
/** A call answered: the provider is ready, the network online, and what was learned against it ends (spec §3, C13). */
function learnAnswer(p) {
  S.answered.set(p.id, Date.now());
  S.limits.delete(p.id);
  S.refusedKeys.delete(p.id);
  if (p.type === "claude-cli") { S.old = null; if (S.claude && S.claude.signedIn !== true) S.claude = { ...S.claude, installed: true, signedIn: true, from: "call" }; }
  if (p.type === "codex-cli" && S.codex && S.codex.signedIn !== true) S.codex = { ...S.codex, installed: true, signedIn: true, from: "call" };
  if (p.type === "chatgpt" && S.chatgpt && !S.chatgpt.signedIn) S.chatgpt = { ...S.chatgpt, signedIn: true, from: "call" };
  const host = hostOf(p);
  if (host) learnOnline(host, "call"); else changed();
}
/** What Claude Code showed in a Claude canvas action (dev-server.mjs askClaudeCode), learned as a call to it would be:
 *  `reason` a words key, or null when it answered. A limit is learned, and ended by an answer, for each Claude Code model
 *  (one account; spec §3). */
export async function learnClaudeCode(file, reason, { until = null } = {}) {
  const providers = (await loadProviders(file)).filter((p) => p.type === "claude-cli"), stand = providers[0] || { id: "", type: "claude-cli" };
  if (!reason) { S.old = null; for (const p of providers) S.limits.delete(p.id); if (S.claude && S.claude.signedIn !== true) S.claude = { ...S.claude, installed: true, signedIn: true, from: "call" }; const host = hostOf(stand); if (host) learnOnline(host, "call"); else changed(); return null; }
  if (reason === "claude-limit") { for (const p of providers) S.limits.set(p.id, { reason, until, at: Date.now() }); changed(); return reason; }
  return learnFailure(stand, reason, { until });
}
/** The watchdog for Claude Code run by Baker outside a model request (a Claude canvas action): as a request's. */
export const watchClaudeCode = (cut) => watchConnection({ id: "", type: "claude-cli" }, cut);
/** The watchdog (spec §5, M-g): one connection check of the provider's host as the request starts (not awaited), then one
 *  every 15 s while it runs; a failure is checked again after 3 s, and two in a row stop the request with the reason the
 *  state then has. Never on a timer otherwise (D1). A model on this computer is never watched. */
function watchConnection(p, cut) {
  const host = hostOf(p);
  let timer = null, over = !host, failed = false;
  const round = async () => {
    if (over) return;
    const r = await probe(host);
    if (over) return;
    if (r.skipped) { over = true; return; } // MS-7: not watched while models are off; never "offline"
    if (r.ok) { failed = false; learnOnline(host, "probe"); timer = setTimeout(round, WATCH_MS); return; }
    if (!failed) { failed = true; timer = setTimeout(round, AGAIN_MS); return; }
    over = true;
    cut(learnHostFailed(host, r.reason || "offline", "probe"));
  };
  if (!over) round();
  return { stop() { over = true; clearTimeout(timer); } };
}
/** Claude Code's account, for /api/claude and a comment's signer only (S6): from the state's check, never asked here.
 *  Before the first check, unknown; a failed check says so (signedIn null), never "signed out". */
export function claudeIdentity() {
  if (programOff(claudeAuthBin(), "claude")) return { installed: null, signedIn: null, reason: "models-off", why: wordsFor("models-off").line }; // MS-7: never "not installed"
  const c = S.claude;
  if (!c || c.bin !== claudeAuthBin()) return { installed: null, signedIn: null, reason: "checking" };
  // Baker's words, never what Claude Code wrote (S6, S3-W6): offline when the network is known to be down.
  if (c.signedIn === null) { const reason = S.network.status === "offline" ? "offline" : "check-failed"; return { installed: c.installed, signedIn: null, reason, why: wordsFor(reason, { name: "Claude" }).line }; }
  return { installed: c.installed, signedIn: c.signedIn, ...(c.installed ? { email: c.email, organization: c.organization, plan: c.plan, canPublish: c.canPublish } : {}) };
}

// ── MS-2: which Claude account ──
// Baker keeps, beside a file's canvas (artifact.json) and a design system's artifact (source.json), the account that last
// synced, pulled, published or updated it: never its email, only a one-way fingerprint of it, so a zipped, shared or exported
// file names nobody. The account is Claude Code's own `auth status` (checkClaude), never a token, a cookie, a ~/.claude file
// or a private endpoint. The fingerprint is a salted SHA-256 of the email, cut to 128 bits: it tells two accounts apart and
// cannot be read back, though someone who already has an email can test it against a fingerprint (named in the build's report).
const ACCOUNT = /^[0-9a-f]{32}$/;
export const fingerprintOf = (email) => (typeof email === "string" && email.trim() ? crypto.createHash("sha256").update(`baker/claude-account/1\n${email.trim().toLowerCase()}`).digest("hex").slice(0, 32) : null);
/** The fingerprint of the account a check found signed in, or null: not signed in, signed in with no email (a key), the check
 *  failed or not made yet, models off, or a check of another program. */
const signedInAccount = (c) => (c && !c.off && c.installed === true && c.signedIn === true && c.bin === claudeAuthBin() && !programOff(claudeAuthBin(), "claude") ? fingerprintOf(c.email) : null);
/** A kept fingerprint, or null for anything else (no record, one from before MS-2, a hand-edited value). */
export const accountOfRecord = (record) => { const v = typeof record === "string" ? record : record && typeof record === "object" ? record.account : null; return typeof v === "string" && ACCOUNT.test(v) ? v : null; };
/** Whether `record` (artifact.json's or source.json's object, or its `account` alone) was last synced from another Claude
 *  account than the one signed in now. From the state's last answer, never asked again: instant and offline (M2). False
 *  whenever either side is unknown: no record (linked only, or synced before MS-2), signed out, no email, the check failed
 *  or not made yet. Only a known record and a known, different account say true. */
export function accountMismatch(record) {
  const kept = accountOfRecord(record);
  if (!kept) return false;
  const now = signedInAccount(S.claude);
  return !!now && now !== kept;
}
/** The account to keep after a successful sync, pull, publish or update: Claude Code's `auth status` read again now (local,
 *  no model, at most 20 s), so a sign-in made since the last check is not missed; null when it cannot be told. The state
 *  takes the fresh answer too. */
export async function accountNow() {
  const c = await checkClaude().catch(() => null);
  if (c) { S.claude = c; changed(); }
  return signedInAccount(c);
}


export const CLAUDE_MODELS = ["sonnet", "opus", "haiku"], CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/** The Anthropic API's current models, and what each costs per million tokens (input, output, a cached read), as
 *  Anthropic lists them (2026-11). A cache write costs 1.25 times the input. */
export const ANTHROPIC_PRICES = { "claude-sonnet-5-5": [2, 10, 0.1], "claude-opus-5-5": [4, 20, 0.2], "claude-haiku-5-5": [0.1, 0.5, 0.01], "claude-fable-5-2": [8, 40, 0.2] };
export const ANTHROPIC_MODELS = Object.keys(ANTHROPIC_PRICES);
PRESETS.anthropic.models = ANTHROPIC_MODELS;
/** A Claude model's family word, from its id ("opus", "claude-opus-5-5" → "Opus"); null for any other model. */
export const familyOf = (model) => { const m = /(opus|sonnet|haiku|fable)/i.exec(String(model || "")); return m ? m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() : null; };
/** What the page may know about a provider: its name, kind and state. No address, no key, no name of a variable an operator chose. */
export async function describe(p, { file = true, local = false } = {}) {
  const host = p.baseUrl ? new URL(p.baseUrl).host : "";
  const kind = p.type === "claude-cli" ? "Claude Code" : p.type === "anthropic" ? "Anthropic API" : p.type === "chatgpt" ? "ChatGPT account" : p.type === "codex-cli" ? KIND_LABEL.codex.label : host === "api.openai.com" ? "OpenAI" : host === "generativelanguage.googleapis.com" ? "Google Gemini" : "OpenAI-compatible";
  // Read from the state (MS-3): nothing is asked here, no program is run (S5).
  const e = entryOf(p), isReady = ready(p);
  // Claude Code answers with whichever of its models is asked for, at an effort: the page may offer those (its documented
  // --model aliases and --effort levels). Other kinds answer with the one model they were set up with.
  return { ...(p.type === "claude-cli" ? { variants: CLAUDE_MODELS, efforts: CLAUDE_EFFORTS } : p.type === "anthropic" ? { variants: ANTHROPIC_MODELS, efforts: CLAUDE_EFFORTS } : {}), id: p.id, name: p.name, model: p.model, ready: isReady, kind, needsKey: needsKey(p), removable: file && p.fallback !== true, ...(p.fallback === true ? { fallback: true } : {}), // fallback: Claude Code offered because no model is listed; never removable (taking it off is refused)
    status: e.status, reason: e.reason, takes: [...(p.type !== "codex-cli" ? ["pictures"] : []), ...(p.type === "claude-cli" || p.type === "anthropic" ? ["documents"] : [])], // what runModel takes beside the words
    // An account to sign in to, and whether the program that holds it is installed (null: not checked yet).
    // direct: the sign-in is Baker's own (Sign in with ChatGPT), with whose account it is and why the last try failed.
    account: p.type === "codex-cli" ? { installed: S.codex && S.codex.bin === codexBin() ? S.codex.installed : null } : p.type === "chatgpt" ? { installed: true, direct: true, email: S.chatgpt?.email || "", why: S.chatgpt?.why || "", needsApp: S.chatgpt?.needsApp === true } : null,
    // Whether Add key in Terminal can be used here (K7): the server's own person, on a Mac, a key Baker looks up under the model's id.
    // No command or variable name goes to the page (W1, S3 §3.6): the key is given only through Add key in Terminal.
    addKey: local && canAddKey(p) && !isReady && e.reason !== "models-off" }; // only while its key is missing or refused (scope §5); a key is no way on while models are off (MS-7)
}

// ── The list, changed from the page ─────────────────────────────────────────
const readList = async (file) => { try { const l = JSON.parse(await fs.readFile(file, "utf8")); return Array.isArray(l) ? l : null; } catch { return null; } };
/** The list as a change starts from it (found fault, 2026-12-22): only a missing models.json is none ({ list: null }, and the
 *  change starts from what is offered). One that can't be read, or reads but isn't a list, is never written over: the change
 *  is refused with the reason, which the models settings show after “The model wasn’t added.” and the like, and the file is
 *  kept as it is. → { list } or { refuse: [status, why] }. */
async function listToWrite(file) {
  let raw;
  try { raw = await fs.readFile(file, "utf8"); }
  catch (e) { return e?.code === "ENOENT" ? { list: null } : { refuse: [500, LIST_WORDS.unread] }; }
  let list;
  try { list = JSON.parse(raw); } catch { list = null; }
  return Array.isArray(list) ? { list } : { refuse: [409, LIST_WORDS.damaged] };
}
const LIST_WORDS = {
  unread: "the list of models couldn’t be read, so nothing was changed.",
  damaged: "the list of models is damaged, so it was kept as it is and nothing was changed.",
};
// Written whole, as dev-server.mjs's writeWhole writes a record (a hidden file beside it, renamed over it, removed on failure):
// every request reads the list outside any turn (loadProviders), and a plain writeFile empties it first, so one read at that
// instant found no list, fell back to Claude Code alone, and an add made then wrote that back, every other model lost
// (found fault, 2026-12-22). This module can't import dev-server.mjs, so the form is repeated here.
const writeList = async (file, list) => {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  // The list can hold keys: the temp is made owner-only and then takes the list's own mode, never a wider one.
  const mode = await fs.stat(file).then((st) => st.mode & 0o777, () => 0o600);
  try { await fs.writeFile(tmp, JSON.stringify(list, null, 2) + "\n", { encoding: "utf8", mode: 0o600 }); await fs.chmod(tmp, mode); await fs.rename(tmp, file); }
  catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
};
const slug = (v) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
/** Whether the list comes from a file (false: there is none, and Baker offers Claude Code by itself). */
export const hasFile = async (file) => (await readList(file)) != null;

/** Add a model from a preset. Returns { id } or { refuse: [status, why] }. Nothing in it is an address or a key from the page. */
export async function addProvider(file, { name, preset, model, host, key }) {
  const from = Object.hasOwn(PRESETS, preset) ? PRESETS[preset] : null;
  const shown = typeof name === "string" && name.trim() && name.trim().length <= 60 && !/[\u0000-\u001f<>]/.test(name) ? name.trim() : null;
  // A ChatGPT account has a model of its own choosing: none need be named.
  const modelId = typeof model === "string" && /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,99}$/.test(model.trim()) ? model.trim() : (from?.type === "codex-cli" || from?.type === "chatgpt") && model === "" ? "default" : null;
  if (!from || !shown || !modelId) return { refuse: [400, "Bad request"] };
  const id = slug(shown);
  if (!ID.test(id)) return { refuse: [400, "That name can’t be used for a model"] };
  // Start from what is offered now, so adding the first model does not lose Claude Code.
  const had = await listToWrite(file);
  if (had.refuse) return had;
  const current = await loadProviders(file), list = had.list || current.map((p) => ({ id: p.id, name: p.name, type: p.type, model: p.model }));
  if (current.some((p) => p.id === id)) return { refuse: [409, "A model with this name is already listed"] };
  const entry = { id, name: shown, type: from.type, model: modelId };
  if (from.type === "anthropic") entry.key = "owner";
  if (from.type === "openai") {
    if (preset === "custom") {
      if (typeof host !== "string" || !allowedHosts().includes(host)) return { refuse: [400, "That address is not one this server allows"] };
      entry.baseUrl = host;
      if (key === true) entry.key = "owner";
    } else { entry.baseUrl = from.baseUrl; entry.key = "owner"; }
  }
  await writeList(file, [...list, entry]);
  return { id };
}
/** Take a model off the list. */
export async function removeProvider(file, id) {
  const had = await listToWrite(file);
  if (had.refuse) return had;
  const list = had.list;
  if (!list) return { refuse: [403, "This is the model Claudesign offers when none is listed"] };
  if (!list.some((p) => p && p.id === id)) return { refuse: [404, "No such model"] };
  await writeList(file, list.filter((p) => !p || p.id !== id));
  held.delete(id);
  return { id };
}
/** Put a model first: the first one that is ready is the one a file starts with. */
export async function makeDefault(file, id) {
  const had = await listToWrite(file);
  if (had.refuse) return had;
  const current = await loadProviders(file);
  if (!current.some((p) => p.id === id)) return { refuse: [404, "No such model"] };
  const list = had.list || current.map((p) => ({ id: p.id, name: p.name, type: p.type, model: p.model }));
  await writeList(file, [list.find((p) => p && p.id === id), ...list.filter((p) => !p || p.id !== id)]);
  return { id };
}

/** Ask `provider`. `onAbort(fn)` registers a way to stop the request if the page gives up. */
// `images`: pictures that go with the request, [{ mediaType, data (base64) }], already checked by the caller.
// 'readDir': a folder the model may read while it works (a design system's own files), and nothing else. Only Claude Code
// can be held to one folder, so only it is given the folder; every other kind answers from the request alone, as before.
// `onStep(p)`: what the model is doing, as it does it: { read: { tool, target } } (Claude Code reading the design system's
// folder), { phase } (the Anthropic API thinking, then writing). Only for the page to show; nothing depends on it.
// A failure is thrown with `reason`, a words key (model-words.mjs), and is written into the model state as a call showed it,
// as an answer is (spec §3). The page giving up gives "stopped" and teaches nothing; the watchdog stopping it gives the
// network's reason.
export async function runModel(provider, { system, input, schema, cwd, seconds, usd, onAbort: giveUp, images = [], readDir = null, onStep = () => {} }) {
  const started = Date.now();
  if (providerOff(provider)) throw modelsOffError(); // MS-7: the backstop, for a stale state or a script that calls this directly
  if (images.some((i) => i.mediaType === "application/pdf") && provider.type !== "claude-cli" && provider.type !== "anthropic") throw Object.assign(new Error("no documents"), { reason: "no-documents" }); // a PDF goes as a document, which only Claude is known to take
  if (images.length && provider.type === "codex-cli") throw Object.assign(new Error("no pictures"), { reason: "no-pictures" }); // Baker has no checked way to hand Codex a picture
  let stopped = false, cut = null;
  const stops = [];
  const onAbort = (fn) => { stops.push(fn); giveUp(() => { stopped = true; fn(); }); };
  const watch = watchConnection(provider, (reason) => { cut = reason; for (const stop of stops) { try { stop(); } catch {} } });
  try {
    const out = provider.type === "claude-cli" ? await runClaude(provider, { system, input, schema, cwd, seconds, usd, onAbort, images, readDir, onStep })
      : provider.type === "codex-cli" ? await runCodex(provider, { system, input, schema, cwd, seconds, onAbort })
      : provider.type === "anthropic" ? await runAnthropic(provider, { system, input, schema, seconds, usd, onAbort, images, onStep })
      : provider.type === "chatgpt" ? await runChatGPT(provider, { system, input, schema, seconds, onAbort, modelsFile: home, images })
      : await runOpenAI(provider, { system, input, schema, seconds, onAbort, images });
    learnAnswer(provider);
    return { ...out, ms: out.ms ?? Date.now() - started, model: out.model || provider.model };
  } catch (e0) {
    const e = e0 && typeof e0 === "object" ? e0 : new Error(String(e0));
    if (cut) { e.reason = cut; e.cut = true; } // the watchdog: two failed connection checks in a row
    else if (stopped) e.reason = "stopped";
    else e.reason = await learnFailure(provider, failureReason(provider, e), e).catch(() => keyReason(provider, failureReason(provider, e)));
    throw e;
  } finally {
    watch.stop();
  }
}

// ── Claude Code, headless ───────────────────────────────────────────────────
function runClaude(provider, { system, input, schema, cwd, seconds, usd, onAbort, images = [], readDir = null, onStep = () => {} }) {
  return new Promise((resolve, reject) => {
    // An argument array, never a shell string; request content goes in on stdin. No tools, no
    // connectors, no settings, and an empty working folder: the model can only answer.
    // With a folder to read: the three tools that read and find, nothing that writes, runs or fetches. --restricted holds
    // them to the working folder (empty) and that one folder, symlinks out of it included; a question nobody can answer
    // (--permission-prompts none) is a refusal. Tried on 2026-12-01: a file outside, /etc/hosts and a symlink out were refused.
    // With pictures, or with a folder to read, it answers as a stream of lines: a picture goes in as one; a read comes out as
    // one, as it happens, for the page to show (onStep).
    const stream = images.length > 0 || !!readDir;
    const tools = readDir ? ["--restricted", "--tools", "Read,Glob,Grep", "--permission-prompts", "none", "--add-dir", readDir] : ["--tools", ""];
    const child = modelSpawn("claude", process.env.BAKER_CLAUDE || "claude", ["-p", "--system-prompt", system, ...tools, "--strict-mcp-config", "--setting-sources", "", "--model", provider.model,
      "--max-budget-usd", usd, ...(CLAUDE_EFFORTS.includes(provider.effort) ? ["--effort", provider.effort] : []), ...(images.length ? ["--input-format", "stream-json"] : []), ...(stream ? ["--output-format", "stream-json", "--verbose"] : ["--output-format", "json"]), "--json-schema", JSON.stringify(schema)], { cwd, stdio: ["pipe", "pipe", "pipe"] });
    const chunks = []; let size = 0;
    const timer = setTimeout(() => { child.kill(); reject(new Error("timeout")); }, seconds * 1000);
    onAbort(() => child.kill());
    let line = "";
    const told = (text) => { // one line of the stream: a read of the folder is told as it is made
      let m; try { m = JSON.parse(text); } catch { return; }
      if (m?.type !== "assistant" || !Array.isArray(m.message?.content)) return;
      for (const c of m.message.content) {
        if (c?.type !== "tool_use" || !["Read", "Glob", "Grep"].includes(c.name) || !c.input) continue;
        const where = (p) => (typeof p === "string" && readDir && path.resolve(p).startsWith(path.resolve(readDir) + path.sep) ? path.relative(readDir, path.resolve(p)) : typeof p === "string" ? path.basename(p) : "");
        const target = c.name === "Read" ? where(c.input.file_path) : [c.input.pattern, c.input.path && where(c.input.path)].filter(Boolean).join(" in ");
        if (target) { try { onStep({ read: { tool: c.name, target: String(target).slice(0, 200) } }); } catch {} }
      }
    };
    child.stdout.on("data", (c) => {
      size += c.length; if (size < 8 * 1024 * 1024) chunks.push(c);
      if (!readDir || line.length > 1024 * 1024) return;
      line += c.toString("utf8");
      let at;
      while ((at = line.indexOf("\n")) >= 0) { const one = line.slice(0, at); line = line.slice(at + 1); if (one.includes('"tool_use"')) told(one); }
    });
    let errText = "";
    child.stderr.on("data", (c) => { if (errText.length < 8000) errText += c; }); // why it stopped, when it says so there
    child.on("error", (e) => { clearTimeout(timer); reject(e.code === "ENOENT" ? new Error("not installed") : e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      let result;
      const said = Buffer.concat(chunks).toString("utf8");
      try {
        if (stream) { for (const line of said.split("\n")) { if (!line.startsWith("{")) continue; let m; try { m = JSON.parse(line); } catch { continue; } if (m && m.type === "result") result = m; } if (!result) throw new Error("no result"); }
        else result = JSON.parse(said);
      } catch { return reject(claudeFailure(null, errText, code)); }
      if (result.is_error || !result.structured_output || typeof result.structured_output !== "object") return reject(claudeFailure(result, errText, code));
      // What the request used, as Claude Code reports it: what was read new, what was reused from a moment ago (a tenth of the price), what was written.
      const u = result.usage && typeof result.usage === "object" ? result.usage : null, n = (v) => (Number.isFinite(v) ? v : 0);
      const tokens = u ? { in: n(u.input_tokens) + n(u.cache_creation_input_tokens), cached: n(u.cache_read_input_tokens), out: n(u.output_tokens) } : null;
      resolve({ output: result.structured_output, costUsd: typeof result.total_cost_usd === "number" ? result.total_cost_usd : null, ms: typeof result.duration_ms === "number" ? result.duration_ms : null, tokens,
        turns: Number.isInteger(result.num_turns) ? result.num_turns : null }); // more than one: it used its tools (read the design system) before answering
    });
    child.stdin.on("error", () => {});
    child.stdin.end(images.length ? JSON.stringify({ type: "user", message: { role: "user", content: [{ type: "text", text: input }, ...images.map((i) => ({ type: i.mediaType === "application/pdf" ? "document" : "image", source: { type: "base64", media_type: i.mediaType, data: i.data } }))] }, parent_tool_use_id: null }) + "\n" : input);
  });
}

// ── Web research: Claude Code with WebSearch and nothing else ─────────────────────
// One call per question, the designer's own act ("Search the web…"). It holds nothing from the file: the bare question on stdin,
// an empty folder made for the call (the caller's), no --add-dir, no MCP, no settings, and none of Baker's own environment
// (BAKER_*: the files folder's path, among others). It is plain Claude Code: its own default system prompt, no schema; Baker adds only the tool, budget and time.
// The tools are checked in the stream's first line, on every call: anything but these and the call is stopped and its answer
// never used (F6).
/** The built-ins a research call may list (its `system/init` tools). EndConversation is there unless the list is empty (Docs
 *  check, 2026-12-16; the paid test's plain arm listed WebSearch alone). Any other name stops the call. */
export const RESEARCH_TOOLS = Object.freeze(["WebSearch", "EndConversation"]);
/** `--permission-prompts none` came in Claude Code 2.1.259 (Docs check): given when `claude --version` says that or later, or
 *  when it can't be read (the read mode has given it since 2026-12-01, so a Claude Code Baker already runs takes it). Asked once
 *  per program for 10 minutes. */
const PERMISSION_PROMPTS_SINCE = [2, 1, 259], versions = new Map();
async function knowsPermissionPrompts(bin) {
  const had = versions.get(bin);
  if (had && Date.now() - had.at < 600000) return had.knows;
  const r = await ask("claude", bin, ["--version"], 5000);
  const m = r.code === 0 ? /(\d+)\.(\d+)\.(\d+)/.exec(r.out || "") : null;
  const v = m ? m.slice(1, 4).map(Number) : null;
  const [a, b, c] = PERMISSION_PROMPTS_SINCE, knows = !v || (v[0] - a || v[1] - b || v[2] - c) >= 0;
  versions.set(bin, { at: Date.now(), knows });
  return knows;
}
/** The argument list of a research call, exactly (the checks compare it; the paid test's plain arm): no --system-prompt, no
 *  --append-system-prompt, no --json-schema, no --add-dir, no --max-turns. Model omitted when the provider names none (Claude
 *  Code's own default). No --effort: the default effort, as every call since Q2. */
export const researchArgs = ({ model, usd, permissionPrompts }) => ["-p", "--tools", "WebSearch", "--allowedTools", "WebSearch", "--disallowedTools", "mcp__*",
  "--strict-mcp-config", "--setting-sources", "", ...(permissionPrompts ? ["--permission-prompts", "none"] : []), ...(model ? ["--model", model] : []), "--max-budget-usd", usd,
  "--output-format", "stream-json", "--verbose"];
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._\[\]-]{0,79}$/;
/** Ask Claude Code one research question (runModel's guard, watchdog and learning around researchClaude). input: the bare
 *  question, nothing else (what the paid test measured). → { text (its result's `result`: the answer, Markdown), results
 *  (what the call's WebSearch results held: [{ url, title? }]), searches (WebSearch calls made), searchRequests (the stream's
 *  usage count, or null), costUsd, ms, turns, model }. A failure is thrown with `reason`: a words key, or `unavailable` (no
 *  WebSearch for this account or region) or `tools` (it listed a tool it may not have). */
export async function runResearch(provider, { input, cwd, seconds, usd, onAbort: giveUp, onStep = () => {} }) {
  const started = Date.now();
  if (provider?.type !== "claude-cli") throw Object.assign(new Error("not claude code"), { reason: "no-model" });
  if (providerOff(provider)) throw modelsOffError(); // MS-7
  let stopped = false, cut = null;
  const stops = [];
  const onAbort = (fn) => { stops.push(fn); giveUp(() => { stopped = true; fn(); }); };
  const watch = watchConnection(provider, (reason) => { cut = reason; for (const stop of stops) { try { stop(); } catch {} } });
  try {
    const bin = process.env.BAKER_CLAUDE || "claude";
    const permissionPrompts = await knowsPermissionPrompts(bin);
    const model = typeof provider.model === "string" && MODEL_NAME.test(provider.model) ? provider.model : null;
    const out = await researchClaude(bin, researchArgs({ model, usd, permissionPrompts }), { input, cwd, seconds, onAbort, onStep });
    learnAnswer(provider);
    return { ...out, ms: out.ms ?? Date.now() - started, model: model || null };
  } catch (e0) {
    const e = e0 && typeof e0 === "object" ? e0 : new Error(String(e0));
    if (e.reason === "unavailable" || e.reason === "tools") throw e; // its own: says nothing of the connection
    if (cut) { e.reason = cut; e.cut = true; }
    else if (stopped) e.reason = "stopped";
    else e.reason = await learnFailure(provider, failureReason(provider, e), e).catch(() => failureReason(provider, e));
    throw e;
  } finally {
    watch.stop();
  }
}
/** Every web address in a value (a search result's text or its structured form), with its title where the result gives one:
 *  out, address → title ("" for none). The structured form (`tool_use_result.results[].content`) and the text form's `Links:`
 *  line both hold [{ title, url }] (seen in Claude Code 2.1.353's own WebSearch results); any other http(s) address in a
 *  string is kept with no title. A title is the result's words, cleaned again where it is used (web-research.mjs). */
function addressesIn(v, out, depth = 0) {
  if (depth > 8 || out.size > 2000) return;
  const add = (url, title) => { const u = url.trim(); if (!u) return; const t = typeof title === "string" ? title.slice(0, 1000) : ""; if (!out.has(u) || (!out.get(u) && t)) out.set(u, t); };
  if (typeof v === "string") {
    for (const line of v.split("\n")) if (line.startsWith("Links: ")) { try { addressesIn(JSON.parse(line.slice(7)), out, depth + 1); } catch {} }
    for (const m of v.matchAll(/https?:\/\/[^\s"'<>\\`\])}]+/g)) add(m[0].replace(/[.,;:!?]+$/, ""));
    return;
  }
  if (Array.isArray(v)) { for (const x of v.slice(0, 500)) addressesIn(x, out, depth + 1); return; }
  if (v && typeof v === "object") {
    if (typeof v.url === "string") add(v.url, v.title);
    for (const [k, x] of Object.entries(v)) if (k !== "url" && k !== "title") addressesIn(x, out, depth + 1);
  }
}
/** What a WebSearch result says when search is not offered to this account or region ("only available in the US", and the like). */
const SEARCH_UNAVAILABLE = /only available in|not available (?:in|for|on)|isn['’]t available|unavailable|not supported in|not enabled/i;
const TOOL_USE_ID = /^[A-Za-z0-9_-]{1,120}$/; // a tool use's id as Claude Code streams it (toolu_…, srvtoolu_…)
function researchClaude(bin, args, { input, cwd, seconds, onAbort, onStep }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("BAKER_"))); // none of Baker's own settings or paths
    const child = modelSpawn("claude", bin, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    const fail = (e) => { if (settled) return; settled = true; clearTimeout(timer); try { child.kill(); } catch {} reject(e); };
    const timer = setTimeout(() => fail(new Error("timeout")), seconds * 1000);
    onAbort(() => child.kill());
    const searches = new Map(), results = new Map(), refusedSearch = []; // searches: each WebSearch tool use's id → the query its line said
    let init = null, result = null, line = "", size = 0, writing = false;
    const step = (p) => { try { onStep(p); } catch {} };
    const take = (text) => {
      if (!text.startsWith("{")) return;
      let m; try { m = JSON.parse(text); } catch { return; }
      if (!m || typeof m !== "object") return;
      if (m.type === "system" && m.subtype === "init" && !init) {
        init = { tools: Array.isArray(m.tools) ? m.tools.map(String) : null, mcp: Array.isArray(m.mcp_servers) ? m.mcp_servers.length : 0 };
        const extra = init.tools ? init.tools.filter((t) => !RESEARCH_TOOLS.includes(t)) : ["(no list)"];
        if (extra.length || init.mcp) return fail(Object.assign(new Error("research tools"), { reason: "tools", tools: (init.tools || []).slice(0, 40) }));
        if (!init.tools.includes("WebSearch")) return fail(Object.assign(new Error("no web search"), { reason: "unavailable" }));
        return;
      }
      if (!init) return; // nothing is read before the tools were seen
      if (m.type === "assistant" && Array.isArray(m.message?.content)) {
        for (const c of m.message.content) {
          if (c?.type === "tool_use" && c.name === "WebSearch" && typeof c.id === "string") {
            // The tool use's id goes with its line, so a query that comes in a later event for the same search redraws the same
            // row (spec §14.3, L1). It goes only to this request's progress lines: never logged, kept or sent anywhere else.
            const query = typeof c.input?.query === "string" ? c.input.query.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, 300) : "";
            const id = TOOL_USE_ID.test(c.id) ? c.id : null;
            if (!searches.has(c.id)) { searches.set(c.id, query); step({ search: { ...(id && { id }), query } }); }
            else if (id && query && query !== searches.get(c.id)) { searches.set(c.id, query); step({ search: { id, query } }); }
          } else if (searches.size && !writing && c?.type === "text") { writing = true; step({ phase: "writing" }); }
        }
      } else if (m.type === "user") {
        const content = Array.isArray(m.message?.content) ? m.message.content : [];
        for (const c of content) {
          if (c?.type !== "tool_result" || !searches.has(c.tool_use_id)) continue;
          if (c.is_error) { const said = typeof c.content === "string" ? c.content : JSON.stringify(c.content || ""); if (SEARCH_UNAVAILABLE.test(said)) refusedSearch.push(c.tool_use_id); continue; }
          addressesIn(c.content, results);
          if (m.tool_use_result !== undefined) addressesIn(m.tool_use_result, results); // the structured form, where Claude Code gives it
        }
      } else if (m.type === "result") result = m;
    };
    child.stdout.on("data", (c) => {
      if (settled) return;
      size += c.length;
      if (size > 16 * 1024 * 1024) return fail(new Error("no result"));
      line += c.toString("utf8");
      let at;
      while (!settled && (at = line.indexOf("\n")) >= 0) { const one = line.slice(0, at).trim(); line = line.slice(at + 1); take(one); }
    });
    let errText = "";
    child.stderr.on("data", (c) => { if (errText.length < 8000) errText += c; });
    child.on("error", (e) => fail(e.code === "ENOENT" ? new Error("not installed") : e));
    child.on("close", (code) => {
      if (settled) return;
      if (line.trim()) take(line.trim());
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (!result) return reject(claudeFailure(null, errText, code));
      if (!init) return reject(Object.assign(new Error("research tools"), { reason: "tools", tools: null })); // its tools were never shown: not used
      if (result.is_error || typeof result.result !== "string") { // the answer is the result's own text (no schema)
        if (searches.size && refusedSearch.length === searches.size) return reject(Object.assign(new Error("no web search"), { reason: "unavailable" }));
        return reject(claudeFailure(result, errText, code));
      }
      if (searches.size && refusedSearch.length === searches.size && !results.size) return reject(Object.assign(new Error("no web search"), { reason: "unavailable" }));
      if (!writing && searches.size) step({ phase: "writing" });
      const u = result.usage && typeof result.usage === "object" ? result.usage : null, n = (v) => (Number.isFinite(v) ? v : 0);
      const requests = u?.server_tool_use && Number.isFinite(u.server_tool_use.web_search_requests) ? u.server_tool_use.web_search_requests : null;
      resolve({ text: result.result, results: [...results].map(([url, title]) => (title ? { url, title } : { url })), searches: searches.size, searchRequests: requests,
        costUsd: typeof result.total_cost_usd === "number" ? result.total_cost_usd : null, ms: typeof result.duration_ms === "number" ? result.duration_ms : null,
        tokens: u ? { in: n(u.input_tokens) + n(u.cache_creation_input_tokens), cached: n(u.cache_read_input_tokens), out: n(u.output_tokens) } : null,
        turns: Number.isInteger(result.num_turns) ? result.num_turns : null });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

/** Why Claude Code gave no answer, as it said it: its result's own words (it answers "Not logged in · Please run /login"
 *  and the like as an error result), else the first line it wrote to stderr. The message is a reason Baker knows
 *  (dev-server.mjs WHY), the detail what Claude Code said, for the person and for the log. */
// What Claude Code says when it is signed out, its plan's usage is used up, or it is older than Baker needs: read in its
// result, its api_error and its stderr. One set, for a model call here and for the Claude canvas (dev-server.mjs canvasReason).
export const CLAUDE_SIGNED_OUT = /not logged in|please run \/login|invalid api key|oauth token (has )?expired|authentication_error/i;
export const CLAUDE_LIMIT = /rate.?limit|usage limit|limit reached|overloaded|529|429/i;
export const CLAUDE_OLD = /unknown option|unrecognized option|unknown argument/i;
// What a program says when it cannot reach its service (spec §5): no network, no name, no route. Read in Claude Code's
// result and stderr, and in Codex's stderr. A certificate this computer does not trust is this network's filter.
export const CLAUDE_OFFLINE = /connection error|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|getaddrinfo|fetch failed/i;
export const CLAUDE_TLS = /SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|self[- ]signed certificate|unable to get local issuer certificate/i;
/** When a limit ends, only as the program stated it ("resets 5pm", "limit reached|<seconds>"), else null (C8, D2). */
export function limitUntil(said) {
  const text = String(said || "");
  const at = /limit reached\|(\d{10})\b/i.exec(text);
  if (at) { const d = new Date(Number(at[1]) * 1000); return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }); }
  const m = /\bresets?\s+(?:at\s+)?(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?![\d:])/i.exec(text);
  return m ? m[1].replace(/\s+/g, "").toLowerCase() : null;
}
function claudeFailure(result, stderr, code) {
  const said = (typeof result?.result === "string" ? result.result : "").trim();
  const errLine = String(stderr || "").split("\n").map((l) => l.trim()).find((l) => l && !/^\s*at\s/.test(l)) || "";
  const all = `${said} ${result?.api_error || ""} ${result?.subtype || ""} ${stderr || ""}`;
  const reason = result?.api_error === "no_credential" || CLAUDE_SIGNED_OUT.test(all) ? "claude signed out"
    : CLAUDE_TLS.test(all) ? "network filter"
    : CLAUDE_OFFLINE.test(all) ? "offline"
    : /max_budget|budget/i.test(String(result?.subtype || "")) ? "claude budget"
    : /unrecognized_model|model.*(not (available|found|supported)|does not exist)|not available on your plan|upgrade.*(opus|plan)/i.test(all) ? "claude model"
    : CLAUDE_LIMIT.test(all) ? "claude limit"
    : CLAUDE_OLD.test(all) ? "claude old"
    : result && !result.is_error ? "claude form" : "no result";
  const e = new Error(reason);
  if (reason === "claude limit") e.until = limitUntil(all);
  e.detail = (said || errLine || (result ? `It stopped (${result.subtype || "no answer"}).` : `It stopped with code ${code}.`)).replace(/\s+/g, " ").slice(0, 300);
  e.log = { code, subtype: result?.subtype || null, apiError: result?.api_error || null, said: said.slice(0, 500), stderr: String(stderr || "").slice(-1500) };
  return e;
}

// ── Codex, headless ─────────────────────────────────────────────────────────
async function runCodex(provider, { system, input, schema, cwd, seconds, onAbort }) {
  const schemaFile = path.join(cwd, "answer.schema.json");
  await fs.writeFile(schemaFile, JSON.stringify(strict(schema)), "utf8");
  return new Promise((resolve, reject) => {
    // Codex is an agent: it is held to its read-only sandbox, in a folder that holds nothing but the
    // schema, and told to answer once. The instructions and the material go in on stdin ("-"). --ignore-user-config
    // leaves out the person's own Codex settings and MCP servers (lean, as Claude's --strict-mcp-config --setting-sources "");
    // the sign-in stays.
    const child = modelSpawn("codex", codexBin(), ["exec", "--skip-git-repo-check", "--sandbox", "read-only", "--ignore-user-config", "--output-schema", schemaFile,
      ...(provider.model !== "default" ? ["--model", provider.model] : []), "-"], { cwd, stdio: ["pipe", "pipe", "pipe"] });
    const chunks = []; let size = 0;
    const timer = setTimeout(() => { child.kill(); reject(new Error("timeout")); }, seconds * 1000);
    onAbort(() => child.kill());
    child.stdout.on("data", (c) => { size += c.length; if (size < 8 * 1024 * 1024) chunks.push(c); });
    let err = "";
    child.stderr.on("data", (c) => { err = (err + c.toString("utf8")).slice(-4096); }); // its progress: only its end, in memory, read for a network cause
    child.on("error", (e) => { clearTimeout(timer); reject(e.code === "ENOENT" ? new Error("not installed") : e); });
    child.on("close", () => {
      clearTimeout(timer);
      let output;
      const failed = () => new Error(CLAUDE_TLS.test(err) ? "network filter" : CLAUDE_OFFLINE.test(err) ? "offline" : "no result");
      try { output = JSON.parse(Buffer.concat(chunks).toString("utf8").trim()); } catch { return reject(failed()); }
      if (!output || typeof output !== "object" || Array.isArray(output)) return reject(new Error("no result"));
      resolve({ output, costUsd: null }); // an account's use is not billed by the request
    });
    child.stdin.on("error", () => {});
    child.stdin.end(`${system}\n\nDo not run commands, read files or search: everything you need is below. Answer once, through the output schema.\n\n${input}`);
  });
}

// ── OpenAI-compatible chat completions ──────────────────────────────────────
/** M-1: what the designer is told when the model read clearly less than Baker sent (W1). Shown in the chat with the answer. */
export const INPUT_CUT_WORDS = "The model may not have read all of this request: it reported reading much less than Claudesign sent, so its answer may rest on only part of it. A model set up to take longer requests avoids this.";
// Usual tokenizers average 3 to 5 characters a token on prose, markup and code (an estimate, not measured here; other
// languages and pictures only add tokens), so 8 a token is a floor a tokenizer difference should not cross. Below it by
// more than CUT_MARGIN tokens, the request was cut. Nothing is said for a small request, or when the server reports nothing.
const CUT_CHARS_PER_TOKEN = 8, CUT_MARGIN = 256;
/** The characters of text in a chat request's messages (pictures not counted: they only add to what the server reports). */
const textChars = (messages) => (messages || []).reduce((n, m) => n + (typeof m.content === "string" ? m.content.length
  : Array.isArray(m.content) ? m.content.reduce((k, p) => k + (p?.type === "text" && typeof p.text === "string" ? p.text.length : 0), 0) : 0), 0);
/** { reported, floor } when the server's usage.prompt_tokens is clearly below what `chars` of text can be; else null.
 *  Absent, zero or not a number: null (Ollama and others may not report it). */
export function inputCut(usage, chars) {
  const reported = usage && typeof usage === "object" ? usage.prompt_tokens : undefined;
  if (!Number.isFinite(reported) || reported <= 0) return null;
  const floor = Math.floor((Number(chars) || 0) / CUT_CHARS_PER_TOKEN);
  return reported + CUT_MARGIN <= floor ? { reported, floor } : null;
}
async function runOpenAI(provider, { system, input, schema, seconds, onAbort, images = [] }) {
  trustThisMac(); // before its first outside call (M-c)
  // Pictures go beside the text as image parts (data: addresses: nothing is fetched from anywhere).
  const user = images.length ? [{ type: "text", text: input }, ...images.map((i) => ({ type: "image_url", image_url: { url: `data:${i.mediaType};base64,${i.data}` } }))] : input;
  const key = await keyOf(provider);
  if (needsKey(provider) && !key) throw new Error("not configured");
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), seconds * 1000);
  onAbort(() => control.abort());
  const headers = { "content-type": "application/json" };
  if (key) headers.authorization = `Bearer ${key}`;
  let sent = 0; // the characters of text in the request last sent (M-1): what the model says it read is set against it
  const ask = (body) => { sent = textChars(body.messages); return modelFetch(`${provider.baseUrl}/chat/completions`, { method: "POST", headers, signal: control.signal, redirect: "error", body: JSON.stringify({ model: provider.model, ...body }) }); };
  try {
    // First with the schema enforced by the server. A server that only knows "answer in JSON"
    // refuses that; then ask again with the schema written into the instructions instead.
    let res = await ask({ messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: { type: "json_schema", json_schema: { name: "result", strict: true, schema } } });
    if (res.status === 400 || res.status === 422) {
      res = await ask({ messages: [{ role: "system", content: `${system}\n\nAnswer with one JSON object and nothing else. It must fit this JSON schema:\n${JSON.stringify(schema)}` }, { role: "user", content: user }],
        response_format: { type: "json_object" } });
    }
    if (!res.ok) throw new Error(res.status === 401 || res.status === 403 ? "not authorized" : `status ${res.status}`);
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    let output;
    try { output = JSON.parse(typeof content === "string" ? content : ""); } catch { throw new Error("no result"); }
    if (!output || typeof output !== "object" || Array.isArray(output)) throw new Error("no result");
    // The schema is the contract: a server that did not enforce it may have left a field out.
    for (const key of schema.required || []) if (!(key in output)) throw new Error("no result");
    // M-1: a server whose context is smaller than the request (a local model's default, often) may drop part of it and
    // answer anyway. When it says how much it read, and that is clearly less than was sent, the designer is told (F6).
    const cut = inputCut(data?.usage, sent);
    return { output, costUsd: null, ...(cut ? { note: INPUT_CUT_WORDS, cut } : {}) }; // the API reports tokens, not money
  } catch (e) {
    throw e.name === "AbortError" ? new Error("timeout") : e;
  } finally {
    clearTimeout(timer);
  }
}

// ── The Anthropic API ───────────────────────────────────────────────────────
/** A schema as the API's structured outputs take it: every object closed (additionalProperties false), and the
 *  constraints it does not take (lengths, bounds, counts above one) left out. Baker checks what it needs itself. */
function forAnthropic(schema) {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(forAnthropic);
  const out = {};
  for (const [k, v] of Object.entries(schema)) {
    if (["minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "maxItems", "uniqueItems", "pattern", "format"].includes(k)) continue;
    if (k === "minItems" && !(v === 0 || v === 1)) continue;
    out[k] = k === "properties" && v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([n, s]) => [n, forAnthropic(s)]))
      : k === "items" || k === "anyOf" || k === "oneOf" || k === "allOf" ? forAnthropic(v) : v;
  }
  if (out.type === "object" || out.properties) out.additionalProperties = false;
  return out;
}

/** One request to the Messages API, streamed (a long answer is not cut by a timeout on the way), read to its end.
 *  The instructions are the cached part: the same for every request of a kind, so a second request within five minutes
 *  pays the model's cache-read price for them (ANTHROPIC_PRICES, its third figure). Pictures and PDFs go beside the text
 *  as content blocks. The answer is held to the schema. */
async function runAnthropic(provider, { system, input, schema, seconds, usd, onAbort, images = [], onStep = () => {} }) {
  trustThisMac(); // before its first outside call (M-c)
  const auth = await anthropicAuth(provider);
  if (!auth) throw new Error("not configured");
  const price = ANTHROPIC_PRICES[provider.model] || null;
  // Baker's limit for one request, as the most it may write (what it reads is small beside it, and cached).
  const maxTokens = price ? Math.max(4096, Math.min(64000, Math.floor((Number(usd) || 1) / price[1] * 1e6))) : 32000;
  // Claude Opus 5.5, Sonnet 5.5 and Fable 5.2 may decline a request their safety checks flag; with fallbacks the API
  // answers it with another model in the same request instead (Anthropic chooses which). Haiku has none.
  const fallbacks = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"].includes(provider.model);
  const body = (withFallbacks) => JSON.stringify({
    model: provider.model, max_tokens: maxTokens, stream: true,
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: [...images.map((i) => ({ type: i.mediaType === "application/pdf" ? "document" : "image", source: { type: "base64", media_type: i.mediaType, data: i.data } })), { type: "text", text: input }] }],
    output_config: { format: { type: "json_schema", schema: forAnthropic(schema) }, ...(CLAUDE_EFFORTS.includes(provider.effort) ? { effort: provider.effort } : {}) },
    ...(withFallbacks ? { fallbacks: "default" } : {}) });
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), seconds * 1000);
  onAbort(() => control.abort());
  const ask = (withFallbacks) => modelFetch(`${provider.baseUrl}/messages`, { method: "POST", redirect: "error", signal: control.signal,
    headers: { ...auth, "content-type": "application/json", "anthropic-version": "2026-10-21", ...(withFallbacks ? { "anthropic-beta": "server-side-fallback-2026-07-01" } : {}) }, body: body(withFallbacks) });
  try {
    let res = await ask(fallbacks), said = "";
    if (!res.ok) said = await res.text().catch(() => "");
    // An account or a model that does not take fallbacks is asked once more without them.
    if (fallbacks && res.status === 400 && /fallback/i.test(said)) { res = await ask(false); said = res.ok ? "" : await res.text().catch(() => ""); }
    if (!res.ok) throw anthropicFailure(res.status, said);
    let text = "", stop = null, model = provider.model, usage = {}, buffer = "", failed = null, phase = "";
    const phaseIs = (p) => { if (p !== phase) { phase = p; try { onStep({ phase: p }); } catch {} } };
    const take = (u) => { if (u && typeof u === "object") for (const [k, v] of Object.entries(u)) if (Number.isFinite(v)) usage[k] = v; };
    const decoder = new TextDecoder();
    for await (const chunk of res.body) {
      buffer += decoder.decode(chunk, { stream: true });
      let at;
      while ((at = buffer.indexOf("\n\n")) >= 0) {
        const event = buffer.slice(0, at); buffer = buffer.slice(at + 2);
        const line = event.split("\n").find((l) => l.startsWith("data:"));
        if (!line) continue;
        let e; try { e = JSON.parse(line.slice(5)); } catch { continue; }
        if (e.type === "message_start") { take(e.message?.usage); if (typeof e.message?.model === "string") model = e.message.model; }
        // Another model took over after a decline: what was written before it is not the answer.
        else if (e.type === "content_block_start" && e.content_block?.type === "fallback") { text = ""; if (typeof e.content_block.to?.model === "string") model = e.content_block.to.model; }
        else if (e.type === "content_block_start" && e.content_block?.type === "thinking") phaseIs("Thinking");
        else if (e.type === "content_block_start" && e.content_block?.type === "text") phaseIs("Writing the answer");
        else if (e.type === "content_block_delta" && e.delta?.type === "text_delta") text += e.delta.text;
        else if (e.type === "message_delta") { take(e.usage); if (e.delta?.stop_reason) stop = e.delta.stop_reason; }
        else if (e.type === "error") failed = e.error || {};
      }
    }
    if (failed) throw anthropicFailure(failed.type === "overloaded_error" ? 529 : 500, JSON.stringify({ error: failed }));
    const n = (k) => usage[k] || 0;
    const tokens = { in: n("input_tokens") + n("cache_creation_input_tokens"), cached: n("cache_read_input_tokens"), out: n("output_tokens") };
    const rate = ANTHROPIC_PRICES[model] || price;
    const costUsd = rate ? (n("input_tokens") * rate[0] + n("cache_creation_input_tokens") * rate[0] * 1.25 + n("cache_read_input_tokens") * rate[2] + n("output_tokens") * rate[1]) / 1e6 : null;
    if (stop === "refusal") { const e = new Error("refused"); e.detail = "It declined this request."; throw e; }
    if (stop === "max_tokens") { const e = new Error("claude budget"); e.log = { tokens }; throw e; }
    let output;
    try { output = JSON.parse(text); } catch { throw new Error("claude form"); }
    if (!output || typeof output !== "object" || Array.isArray(output)) throw new Error("claude form");
    for (const key of schema.required || []) if (!(key in output)) throw new Error("claude form");
    return { output, costUsd, tokens, model };
  } catch (e) {
    throw e.name === "AbortError" ? new Error("timeout") : e;
  } finally {
    clearTimeout(timer);
  }
}

/** Why the API gave no answer, as a reason Baker knows (dev-server.mjs WHY), with the API's own words as the detail. */
function anthropicFailure(status, said) {
  let error = {};
  try { error = JSON.parse(said)?.error || {}; } catch {}
  const message = typeof error.message === "string" ? error.message : "";
  const reason = status === 401 || status === 403 ? "not authorized"
    : /credit balance|billing|spend limit/i.test(message) ? "api credit"
    : status === 404 || /model/i.test(message) && status === 400 ? "api model"
    : status === 429 || status === 529 || error.type === "overloaded_error" ? "api limit" : "no result";
  const e = new Error(reason);
  e.detail = (message || `It answered with status ${status}.`).replace(/\s+/g, " ").slice(0, 300);
  e.said = "The Anthropic API";
  e.log = { status, type: error.type || null };
  return e;
}

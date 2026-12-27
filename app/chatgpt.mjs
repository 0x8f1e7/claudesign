// "Sign in with ChatGPT" (developers.openai.com/siwc, the open-source token-sharing flow): the
// person at this machine signs in on OpenAI's page, and Baker may then ask a model with their
// ChatGPT plan paying. Written by hand over HTTPS; there is no key and no client secret.
//
// Lines held here:
//   - Every address is fixed in this file (or, for the checks, set by whoever starts the server).
//     Nothing from a request chooses where the server calls.
//   - The sign-in is the standard authorization-code flow with PKCE, state and nonce. The code is
//     exchanged on the server; the ID token's signature, issuer, audience, expiry and nonce are checked.
//   - Tokens never reach the page, a log or a reply. On macOS they are kept in the system keychain;
//     elsewhere, and in a copy of Baker without its Mac app (tokenFile, below), in a file only the server's user can read. What is not secret (the client id OpenAI
//     issued, this host's id, whose account it is) is kept beside the list of models.
//
// OpenAI's pages do not say whether an answer in a JSON schema is accepted in this mode, so a
// request is made with the schema enforced first and, if that is refused, with the schema written
// into the instructions (the same fallback the OpenAI-compatible kind has).

import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import crypto from "node:crypto";
import { constants as fsConstants, existsSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { hostOff, modelFetch, modelsOffError, trustThisMac } from "./models.mjs";
import { readThere } from "./file-lists.mjs";
import { unreadWhy } from "./record-damage.mjs";

/** Every call that leaves this computer trusts this Mac's certificates as well as Node's (models.mjs trustThisMac, MS-3 M-c).
 *  It is the guarded fetch (MS-7): while models are off, none of the six calls (sign-in, refresh, discovery, keys, sign-out,
 *  models, a request) reaches a host that is not on this computer. */
const outside = (url, init) => (trustThisMac(), modelFetch(url, init));

const AUTH = () => (process.env.BAKER_CHATGPT_AUTH || "https://auth.openai.com").replace(/\/+$/, "");
const API = () => (process.env.BAKER_CHATGPT_API || "https://api.openai.com/v1").replace(/\/+$/, "");
/** Both hosts a ChatGPT sign-in and its requests go to (models.mjs: both must be on this computer while models are off). */
export const hosts = () => [AUTH(), API()];
const RESOURCE = "https://api.openai.com/v1";
const SCOPES = "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct";
const PLAN_SCOPE = "chatgpt.tokens.use.direct";
const CALLBACK = "/auth/callback"; // the path OpenAI's pages give; only the port may differ
export const CALLBACK_PATH = CALLBACK;
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
const sameText = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ── What is kept ────────────────────────────────────────────────────────────
const stateFile = (modelsFile) => path.join(path.dirname(modelsFile), "chatgpt.json");
async function readState(modelsFile) {
  try { const v = JSON.parse(await fs.readFile(stateFile(modelsFile), "utf8")); return v && typeof v === "object" && !Array.isArray(v) ? v : {}; } catch { return {}; }
}
async function writeState(modelsFile, state) {
  const file = stateFile(modelsFile), tmp = file + "." + crypto.randomUUID();
  try {
    await fs.writeFile(tmp, JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

/** Where the tokens are: a file (0600) when one is named, off macOS, or in a copy of Baker without its Mac app (noMacApp);
 *  the system keychain otherwise. */
const tokenFile = (modelsFile) => process.env.BAKER_CHATGPT_STORE || (process.platform !== "darwin" || noMacApp() ? defaultStore(modelsFile) : null);
const defaultStore = (modelsFile) => path.join(path.dirname(modelsFile), ".chatgpt-tokens.json");
// The packaged app supplies its signed helper. A source checkout can also run the Swift file directly, but only when whoever
// starts it asks for that (BAKER_CHATGPT_SWIFT=1) and only where this Mac's developer tools are already installed: on a Mac
// without them, /usr/bin/swift opens Apple's dialog offering to install them. Otherwise nothing is run, and the sign-in says it
// needs the app (words: ux-designer, 2026-12-14).
// Why the opt-in (coordinating lead, 2026-12-14): the keychain item is the person's own, saved by the Mac app's helper. A server
// started from a source checkout (a check, a script, a squad's preview) would otherwise reach that same item with another
// program, so macOS may ask for their password in the middle of a check, and a sign-out there would delete their sign-in.
const keychainSource = fileURLToPath(new URL("./shell/ChatGPTKeychain.swift", import.meta.url));
// A copy of Baker without its Mac app (Claudesign, the public export, ships no app/shell/; owner, 2026-12-15) has no way to
// the keychain by design, so its tokens go to a file beside the models, as off macOS, and nothing asks the keychain. It is
// told by three facts, each of which keeps Baker as it was: no helper named (the Mac app names its helper), not inside a Mac
// app (the packaged app carries no app/shell/ either), and no Swift helper's source beside this file (a Baker checkout: its
// checks, scripts and previews keep the rule above and say sign-in needs the app). Decided once, when the module loads.
const inMacApp = /\.app\/Contents\/Resources\//.test(fileURLToPath(import.meta.url));
const shellHere = existsSync(keychainSource);
const noMacApp = () => !process.env.BAKER_CHATGPT_KEYCHAIN && !inMacApp && !shellHere;
const NEEDS_APP = "Signing in with ChatGPT isn’t available on this computer. Add a model with a key instead.";
/** The developer folder Apple's command-line shims would use, read from the disk in their order (DEVELOPER_DIR, the folder
 *  `xcode-select -s` chose, Xcode in Applications, the Command Line Tools), and only when Swift is installed in it; else null.
 *  Nothing is run to find out: the shims (swift, xcrun) are what open the install dialog. The folders can be named for a check. */
export async function developerTools({ env = process.env.DEVELOPER_DIR, link = "/var/db/xcode_select_link", xcode = "/Applications/Xcode.app/Contents/Developer", tools = "/Library/Developer/CommandLineTools" } = {}) {
  const isDir = (p) => fs.stat(p).then((s) => s.isDirectory(), () => false);
  let dir = env || (await fs.readlink(link).catch(() => null)) || ((await isDir(xcode)) ? xcode : tools);
  if (!path.isAbsolute(dir)) return null;
  if (await isDir(path.join(dir, "Contents", "Developer"))) dir = path.join(dir, "Contents", "Developer"); // an Xcode named by its .app
  for (const swift of [path.join(dir, "usr", "bin", "swift"), path.join(dir, "Toolchains", "XcodeDefault.xctoolchain", "usr", "bin", "swift")]) {
    if (await fs.stat(swift).then((s) => s.isFile(), () => false) && await fs.access(swift, fsConstants.X_OK).then(() => true, () => false)) return dir;
  }
  return null;
}
let tools = null; // decided once per process
/** How the keychain is reached: { helper } from the app, { swift: developer folder } in a source checkout that asked for it, or
 *  null: neither. */
async function keychainWay() {
  const helper = process.env.BAKER_CHATGPT_KEYCHAIN;
  if (helper) return { helper };
  if (process.env.BAKER_CHATGPT_SWIFT !== "1") return null; // the Swift file only when asked for (above)
  const dir = await (tools ||= developerTools());
  return dir ? { swift: dir } : null;
}
/** Whether ChatGPT sign-in needs the Mac app here: the tokens go to the keychain and there is no way to reach it. */
const needsApp = async (modelsFile) => !tokenFile(modelsFile) && !(await keychainWay());
async function keychain(operation, input = "") {
  const way = await keychainWay();
  if (!way) throw Object.assign(new Error("Keychain unreachable"), { needsApp: true }); // nothing is run
  return new Promise((resolve, reject) => {
    // The shim is pinned to the folder found above, so it runs the Swift found there and never looks elsewhere.
    const child = execFile(way.helper || "/usr/bin/swift", way.helper ? [operation] : [keychainSource, operation],
      { timeout: 60000, maxBuffer: 1024 * 1024, ...(way.swift ? { env: { ...process.env, DEVELOPER_DIR: way.swift } } : {}) }, (error, stdout, stderr) => {
        if (error) {
          const status = /^OSStatus (-?\d+)$/.exec(stderr.trim())?.[1];
          reject(Object.assign(new Error("Keychain operation failed"), { keychainStatus: status }));
        } else resolve(stdout.trim());
      });
    child.stdin.on("error", () => {}); // The process exit reports a failed write.
    child.stdin.end(input);
  });
}
// What the person reads when the keychain did not keep a sign-in, by macOS's answer (words: ux-designer, 2026-12-14). No code
// or number reaches the screen (W1): −128 the person said no to macOS's prompt, −25308 macOS could not ask (locked, in
// practice), −25293 macOS refused the change (a wrong password, or the item's access); any other answer, or none, one sentence.
const KEPT_NOT = {
  "-128": "ChatGPT approved the sign-in, but Claudesign could not keep it in the keychain because you said no when macOS asked. Sign in again and allow it.",
  "-25308": "ChatGPT approved the sign-in, but Claudesign could not keep it in the keychain because it is locked. Log out of your Mac and back in, then sign in again.",
  "-25293": "ChatGPT approved the sign-in, but Claudesign could not keep it in the keychain because macOS did not let this Claudesign change the sign-in saved there before. Sign in again and, when macOS asks, enter your Mac’s password.",
  other: "ChatGPT approved the sign-in, but Claudesign could not keep it in the keychain. Sign in again.",
};
let held = null; // the tokens as last read or written, so the keychain is not asked on every request
async function readTokens(modelsFile) {
  if (held && held.for === modelsFile) return held.tokens;
  const file = tokenFile(modelsFile);
  let text = null;
  // A store file that is there and can't be read is never “signed out” (found fault, 2026-12-27): nothing is kept of the read, and the caller
  // says why; a sign-out then removes nothing. Only a missing file is no sign-in.
  if (file) text = await readThere(file).catch((e) => { throw Object.assign(new Error("store unreadable"), { storeUnread: e }); });
  // A keychain read that failed (locked, refused, a helper that didn't answer) is the same (B14): never kept as “signed out”, so the next read asks
  // again. No helper at all (needsApp) is no sign-in here, as before.
  else { const out = await keychain("read").catch((e) => { if (e?.needsApp) return null; throw Object.assign(new Error("store unreadable"), { storeUnread: e }); }); text = out ? Buffer.from(out.trim(), "base64").toString("utf8") : null; }
  let tokens = null;
  try { const v = JSON.parse(text); if (v && typeof v.refresh_token === "string" && typeof v.access_token === "string") tokens = v; } catch {}
  held = { for: modelsFile, tokens };
  return tokens;
}
/** A sign-in counts only while the settings hold its account: tokens left in the keychain without one (a save of the
 *  settings and its cleanup both failed) are not a sign-in, and no request uses them. The next sign-in writes over them. */
const counted = (tokens, state) => (tokens && typeof state.account?.sub === "string" ? tokens : null);
async function writeTokens(modelsFile, tokens) {
  const file = tokenFile(modelsFile);
  if (file) {
    if (!tokens) await fs.rm(file, { force: true });
    else {
      if (file === defaultStore(modelsFile)) await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 }); // a folder made here is the user's alone; one that is there is left as it is
      const tmp = `${file}.${crypto.randomBytes(6).toString("hex")}`; await fs.writeFile(tmp, JSON.stringify(tokens), { mode: 0o600 }); await fs.rename(tmp, file); // written whole, or not at all
    }
  } else if (!tokens) await keychain("delete");
  else await keychain("write", Buffer.from(JSON.stringify(tokens)).toString("base64"));
  held = { for: modelsFile, tokens: tokens || null };
}

// ── OpenAI's sign-in service ────────────────────────────────────────────────
const form = (fields) => new URLSearchParams(Object.entries(fields).filter(([, v]) => v != null)).toString();
async function tokenRequest(fields) {
  const res = await outside(`${AUTH()}/api/accounts/oauth/token`, { method: "POST", redirect: "error", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body: form(fields), signal: AbortSignal.timeout(30000) });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok || !data || typeof data.access_token !== "string") { const e = new Error("token"); e.code = typeof data?.error === "string" ? data.error : typeof data?.error?.code === "string" ? data.error.code : `status ${res.status}`; throw e; }
  return data;
}
let discovery = null;
/** OpenAI's own description of its sign-in service: where its signing keys and its revocation endpoint are. Both must be on that same service. */
async function discover() {
  if (discovery && discovery.for === AUTH() && Date.now() - discovery.at < 3600000) return discovery;
  const res = await outside(`${AUTH()}/.well-known/openid-configuration`, { redirect: "error", signal: AbortSignal.timeout(15000) });
  const doc = await res.json();
  const own = (v) => { try { return new URL(v).origin === new URL(AUTH()).origin ? v : null; } catch { return null; } };
  return (discovery = { for: AUTH(), at: Date.now(), jwks: own(doc.jwks_uri), revoke: own(doc.revocation_endpoint) });
}
/** The claims of an ID token whose signature, issuer, audience, expiry and nonce all hold. Throws otherwise. */
async function verifyIdToken(idToken, { clientId, nonce }) {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new Error("id token");
  const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")), claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  if (header.alg !== "RS256") throw new Error("id token"); // one algorithm, named here: never the token's own choice
  const { jwks } = await discover();
  if (!jwks) throw new Error("id token");
  const keys = (await (await outside(jwks, { redirect: "error", signal: AbortSignal.timeout(15000) })).json()).keys || [];
  const jwk = keys.find((k) => k.kty === "RSA" && (!header.kid || k.kid === header.kid));
  if (!jwk) throw new Error("id token");
  const ok = crypto.createVerify("RSA-SHA256").update(`${parts[0]}.${parts[1]}`).verify(crypto.createPublicKey({ key: jwk, format: "jwk" }), Buffer.from(parts[2], "base64url"));
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ok || claims.iss !== AUTH() || !aud.includes(clientId) || !(claims.exp * 1000 > Date.now()) || (nonce != null && !sameText(claims.nonce, nonce)) || typeof claims.sub !== "string") throw new Error("id token");
  return claims;
}

// ── Signing in ──────────────────────────────────────────────────────────────
let pending = null; // one sign-in at a time: { state, nonce, verifier, redirectUri, clientId, modelsFile, at }
let lastOutcome = null; // what the last sign-in came to, for the page that is waiting: { ok, why, at }
/** Start a sign-in: the address to open in the browser. `port` is this server's own. */
export async function beginSignIn(modelsFile, port) {
  if (hostOff(AUTH())) throw modelsOffError(); // MS-7: the route refuses first; this is the backstop
  if (await needsApp(modelsFile)) throw Object.assign(new Error("needs the app"), { why: NEEDS_APP }); // before anything is written or opened
  const state = await readState(modelsFile);
  if (!state.hostId) { state.hostId = `urn:uuid:${crypto.randomUUID()}`; await writeState(modelsFile, state); } // this host's own id, chosen once
  const verifier = b64url(crypto.randomBytes(48));
  pending = { state: b64url(crypto.randomBytes(24)), nonce: b64url(crypto.randomBytes(24)), verifier, redirectUri: `http://127.0.0.1:${port}${CALLBACK}`, clientId: state.clientId || null, modelsFile, at: Date.now() };
  lastOutcome = null;
  const url = new URL(`${AUTH()}/api/accounts/authorize`);
  const q = { client_id: pending.clientId || "dynamic_agent_client", ...(pending.clientId ? {} : { agent_name_hint: "Claudesign" }), ext_agent_host_id: state.hostId, response_type: "code", redirect_uri: pending.redirectUri,
    scope: SCOPES, resource: RESOURCE, state: pending.state, nonce: pending.nonce, code_challenge_method: "S256", code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()) };
  for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
  return url.href;
}
/** Open an address in the browser of the person at this machine. A fixed command and an address built here. */
export function openInBrowser(url) {
  if (process.env.BAKER_NO_BROWSER || hostOff(url)) return false; // MS-7: no sign-in page of a model's host while models are off
  const command = process.platform === "darwin" ? "/usr/bin/open" : process.platform === "linux" ? "xdg-open" : null;
  if (!command) return false;
  try { const child = spawn(command, [url], { stdio: "ignore", detached: true }); child.on("error", () => {}); child.unref(); return true; } catch { return false; }
}
/** The browser comes back here from OpenAI. Returns { ok } or { why } for the page that says so; never a token. */
export async function finishSignIn(query) {
  const p = pending;
  const fail = (why) => { lastOutcome = { ok: false, why, at: Date.now() }; return lastOutcome; };
  // The state is checked before anything in the answer is used.
  if (!p || Date.now() - p.at > 10 * 60 * 1000 || !sameText(query.get("state") || "", p.state)) return { ok: false, why: "This sign-in was not started from Claudesign, or it took too long. Start it again from Models in Claudesign's Settings." };
  pending = null;
  if (query.get("error")) return fail(query.get("error") === "access_denied" ? "The sign-in was cancelled." : "ChatGPT did not complete the sign-in.");
  const code = query.get("code"), issued = query.get("client_id");
  if (!code) return fail("ChatGPT sent no sign-in code.");
  if (p.clientId ? issued && issued !== p.clientId : !issued || !/^[A-Za-z0-9_.:-]{1,200}$/.test(issued)) return fail("ChatGPT did not register Claudesign: no client id came back.");
  const clientId = p.clientId || issued;
  let tokens, claims;
  try { tokens = await tokenRequest({ grant_type: "authorization_code", client_id: clientId, code, code_verifier: p.verifier, redirect_uri: p.redirectUri, resource: RESOURCE }); }
  catch (e) { return fail(`ChatGPT refused the sign-in (${String(e.code || "no answer").slice(0, 60)}).`); }
  try { claims = await verifyIdToken(tokens.id_token, { clientId, nonce: p.nonce }); } catch { return fail("The sign-in could not be verified as coming from ChatGPT."); }
  const granted = String(tokens.scope || query.get("scope") || "").split(/\s+/);
  if (!granted.includes(PLAN_SCOPE) || typeof tokens.refresh_token !== "string") return fail("You are signed in, but this account did not allow its ChatGPT plan to be used here. Go, Plus, Pro and Business plans can; a workspace may need its administrator to allow it.");
  try {
    await writeTokens(p.modelsFile, { access_token: tokens.access_token, refresh_token: tokens.refresh_token, id_token: tokens.id_token, expires_at: Date.now() + (Number(tokens.expires_in) || 3600) * 1000, scope: granted.join(" ") });
  } catch (error) {
    return fail(tokenFile(p.modelsFile) ? "ChatGPT approved the sign-in, but Claudesign could not save the credentials file." : error.needsApp ? NEEDS_APP : KEPT_NOT[error.keychainStatus] || KEPT_NOT.other);
  }
  try {
    const state = await readState(p.modelsFile);
    await writeState(p.modelsFile, { ...state, clientId, account: { sub: claims.sub, email: typeof claims.email === "string" ? claims.email.slice(0, 200) : "" } });
  } catch {
    try { await writeTokens(p.modelsFile, null); }
    catch { held = { for: p.modelsFile, tokens: null }; return fail("ChatGPT approved the sign-in, but Claudesign could not save your account in its settings, so you are not signed in. Signing in again replaces the sign-in left in the keychain."); }
    return fail("ChatGPT approved the sign-in, but Claudesign could not save your account in its settings, so you are not signed in. Sign in again.");
  }
  slugs = null;
  lastOutcome = { ok: true, at: Date.now() };
  return lastOutcome;
}
const SIGN_IN = "your ChatGPT sign-in"; // the store, as the designer reads it (record-damage.mjs words)
/** Whether an account is signed in, and whose. A store this Mac can't read now: not signed in here, and why (unread). */
export async function account(modelsFile) {
  let read;
  try { read = await readTokens(modelsFile); }
  catch (e) { if (!e.storeUnread) throw e; return { signedIn: false, email: "", why: unreadWhy(SIGN_IN, "ChatGPT can’t be used now", e.storeUnread), needsApp: await needsApp(modelsFile), unread: true }; }
  const state = await readState(modelsFile), tokens = counted(read, state), app = await needsApp(modelsFile);
  const recent = !tokens && lastOutcome && !lastOutcome.ok && Date.now() - lastOutcome.at < 10 * 60 * 1000 ? lastOutcome.why : "";
  // needsApp: Sign in can't work here (no helper, and no Swift asked for with the developer tools); why then says so, at rest.
  return { signedIn: !!tokens, email: tokens ? state.account?.email || "" : "", why: recent || (!tokens && app ? NEEDS_APP : ""), needsApp: app };
}
/** Baker's own record of a ChatGPT sign-in, for "Connect your AI" (Model, 2026-12-15), read without the keychain and without
 *  reading a token: true when the settings hold an account and the token file is there (only its size is looked at); false
 *  when not; null when the sign-in is kept in the keychain, which can't be asked here (it may prompt macOS). */
export async function usedBefore(modelsFile) {
  const file = tokenFile(modelsFile);
  if (!file) return null;
  if (typeof (await readState(modelsFile)).account?.sub !== "string") return false;
  return fs.stat(file).then((st) => st.isFile() && st.size > 0, () => false);
}
// Sign-out when the keychain kept the sign-in (words: ux-designer, 2026-12-14): it is still signed in here, so the row stays
// signed in with Sign out in reach. "ended": ChatGPT confirmed it ended the sign-in. "kept": it did not; for −128 and −25308
// the sentence says why, as a sign-in's does.
const NOT_REMOVED = {
  ended: "ChatGPT ended the sign-in, but Claudesign could not remove it from the keychain. Sign out again.",
  kept: "It wasn’t signed out. Claudesign could not remove the sign-in from the keychain. Sign out again.",
  "-128": "It wasn’t signed out. Claudesign could not remove the sign-in from the keychain because you said no when macOS asked. Sign out again.",
  "-25308": "It wasn’t signed out. Claudesign could not remove the sign-in from the keychain because it is locked. Sign out again.",
};
/** Sign out: ask OpenAI to revoke the sign-in, then forget it here. Says whether the revocation was confirmed. When it can't
 *  be forgotten here, it is still signed in: { revoked, signedIn: true, why }, the tokens kept as they are (F6). */
export async function signOut(modelsFile) {
  let tokens;
  try { tokens = await readTokens(modelsFile); }
  catch (e) { if (!e.storeUnread) throw e; return { revoked: false, signedIn: true, why: unreadWhy(SIGN_IN, "it wasn’t signed out", e.storeUnread) }; } // nothing revoked or removed
  const state = await readState(modelsFile);
  let revoked = false;
  if (tokens && state.clientId) {
    try {
      const { revoke } = await discover();
      if (revoke) revoked = (await outside(revoke, { method: "POST", redirect: "error", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form({ token: tokens.refresh_token, token_type_hint: "refresh_token", client_id: state.clientId }), signal: AbortSignal.timeout(15000) })).ok;
    } catch {}
  }
  try { await writeTokens(modelsFile, null); }
  catch (error) {
    if (error.needsApp) return { revoked, why: NEEDS_APP }; // nothing could be read or removed: there is no way to the keychain
    const status = error.keychainStatus;
    return { revoked, signedIn: true, why: revoked ? NOT_REMOVED.ended : status === "-128" || status === "-25308" ? NOT_REMOVED[status] : NOT_REMOVED.kept };
  }
  // Once forgotten, whose account it was goes too, so a sign-in left in the keychain later is never counted as this one (counted).
  if (state.account) { const { account: _, ...rest } = state; await writeState(modelsFile, rest).catch(() => {}); }
  slugs = null;
  return { revoked };
}

// ── Asking a model ──────────────────────────────────────────────────────────
const SIGN_IN_AGAIN = new Set(["invalid_grant", "invalid_refresh_token", "token_expired", "refresh_token_expired", "refresh_token_invalidated", "refresh_token_reused"]);
let refreshing = null; // one refresh at a time: the refresh token is replaced by each use
async function accessToken(modelsFile, force = false) {
  const tokens = counted(await readTokens(modelsFile).catch((e) => { if (e.storeUnread) return null; throw e; }), await readState(modelsFile)); // a model call writes nothing: unread, it is refused as signed out, as before
  if (!tokens) throw new Error("signed out");
  if (!force && tokens.expires_at - Date.now() > 60000) return tokens.access_token;
  refreshing ||= (async () => {
    const state = await readState(modelsFile);
    try {
      const next = await tokenRequest({ grant_type: "refresh_token", client_id: state.clientId, refresh_token: tokens.refresh_token, resource: RESOURCE });
      const kept = { access_token: next.access_token, refresh_token: typeof next.refresh_token === "string" ? next.refresh_token : tokens.refresh_token, id_token: next.id_token || tokens.id_token,
        expires_at: Date.now() + (Number(next.expires_in) || 3600) * 1000, scope: typeof next.scope === "string" ? next.scope : tokens.scope };
      await writeTokens(modelsFile, kept);
      return kept.access_token;
    } catch (e) {
      // Only an answer that says the sign-in is over ends it here; a network failure keeps it.
      if (SIGN_IN_AGAIN.has(e.code)) { await writeTokens(modelsFile, null).catch(() => {}); throw new Error("signed out"); }
      throw new Error("no result");
    }
  })().finally(() => { refreshing = null; });
  return refreshing;
}
let slugs = null;
/** The models this account may use, as OpenAI lists them (in its order). */
export async function listModels(modelsFile) {
  if (slugs && slugs.for === modelsFile && Date.now() - slugs.at < 10 * 60 * 1000) return slugs.list;
  const res = await outside(`${API()}/models`, { redirect: "error", headers: { authorization: `Bearer ${await accessToken(modelsFile)}` }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(res.status === 401 ? "signed out" : "no result");
  const data = await res.json();
  const list = (Array.isArray(data.models) ? data.models : []).filter((m) => m && m.visibility === "list" && typeof m.slug === "string" && /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,99}$/.test(m.slug)).map((m) => m.slug);
  slugs = { for: modelsFile, at: Date.now(), list };
  return list;
}
/** OpenAI's structured answers want every object closed and every property required. */
export function strict(schema) {
  if (!schema || typeof schema !== "object") return schema;
  if (Array.isArray(schema)) return schema.map(strict);
  const out = Object.fromEntries(Object.entries(schema).map(([k, v]) => [k, k === "properties" && v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([n, s]) => [n, strict(s)])) : k === "items" ? strict(v) : v]));
  if (out.type === "object" && out.properties) { out.additionalProperties = false; out.required = Object.keys(out.properties); }
  return out;
}
const CODES = { subscription_sharing_usage_limit_exceeded: "usage limit", subscription_sharing_user_not_eligible: "not eligible", subscription_sharing_invalid_user: "signed out" };
/** One request to the Responses API, read to its end. Resolves with the text; throws a word withModel knows, or "refused" when the request's own shape was not accepted. */
async function respond(token, body, signal) {
  const res = await outside(`${API()}/responses`, { method: "POST", redirect: "error", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "text/event-stream" }, body: JSON.stringify({ ...body, store: false, stream: true }), signal });
  if (!res.ok) {
    let code = "";
    try { const data = await res.json(); code = typeof data?.error?.code === "string" ? data.error.code : ""; } catch {}
    throw new Error(CODES[code] || (res.status === 401 ? "unauthorized" : res.status === 400 || res.status === 422 ? "refused" : res.status === 403 ? "not eligible" : res.status === 429 ? "usage limit" : "no result"));
  }
  // The answer arrives as a stream of events; it counts only once the stream says it completed.
  let text = "", buffer = "", done = false, size = 0;
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > 16 * 1024 * 1024) throw new Error("no result");
    buffer += decoder.decode(chunk, { stream: true });
    let at;
    while ((at = buffer.search(/\r?\n\r?\n/)) >= 0) {
      const block = buffer.slice(0, at); buffer = buffer.slice(at).replace(/^\r?\n\r?\n/, "");
      const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!data || data === "[DONE]") continue;
      let event;
      try { event = JSON.parse(data); } catch { continue; }
      if (event.type === "response.output_text.delta" && typeof event.delta === "string") text += event.delta;
      else if (event.type === "response.completed") done = true;
      else if (event.type === "response.failed" || event.type === "response.incomplete" || event.type === "error") {
        const code = event.response?.error?.code || event.error?.code || "";
        throw new Error(CODES[code] || (code === "subscription_sharing_unsupported_capability" ? "refused" : "no result"));
      }
    }
  }
  if (!done) throw new Error("no result");
  return text;
}
/** Ask the signed-in account's model. Same contract as the other providers: { output, costUsd }. */
export async function runChatGPT(provider, { system, input, schema, seconds, onAbort, modelsFile, images = [] }) {
  const user = images.length ? [{ type: "input_text", text: input }, ...images.map((i) => ({ type: "input_image", image_url: `data:${i.mediaType};base64,${i.data}` }))] : input;
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), seconds * 1000);
  onAbort(() => control.abort());
  try {
    let token = await accessToken(modelsFile);
    const model = provider.model !== "default" ? provider.model : (await listModels(modelsFile))[0];
    if (!model) throw new Error("not eligible");
    // The instructions go in as a developer message: this mode refuses a message whose role is "system".
    const ask = (instructions, format) => respond(token, { model, input: [{ role: "developer", content: instructions }, { role: "user", content: user }], ...(format ? { text: { format } } : {}) }, control.signal);
    const enforced = () => ask(system, { type: "json_schema", name: "result", strict: true, schema: strict(schema) });
    const written = () => ask(`${system}\n\nAnswer with one JSON object and nothing else: no words before or after it, no code fence. It must fit this JSON schema:\n${JSON.stringify(schema)}`, null);
    let text;
    try { text = await enforced(); }
    catch (e) {
      if (e.message === "unauthorized") { token = await accessToken(modelsFile, true); text = await enforced().catch((again) => { if (again.message === "refused") return written(); throw again.message === "unauthorized" ? new Error("signed out") : again; }); }
      else if (e.message === "refused") text = await written();
      else throw e;
    }
    let output;
    try { output = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, "")); } catch { throw new Error("no result"); }
    if (!output || typeof output !== "object" || Array.isArray(output)) throw new Error("no result");
    for (const key of schema.required || []) if (!(key in output)) throw new Error("no result");
    return { output, costUsd: null, model }; // the plan pays; nothing is billed by the request
  } catch (e) {
    throw e.name === "AbortError" || e.name === "TimeoutError" ? new Error("timeout") : e.message === "unauthorized" ? new Error("signed out") : e;
  } finally {
    clearTimeout(timer);
  }
}

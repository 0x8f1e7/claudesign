// Whether a model can be used, as the page knows it (MS-3 §3; spec-ms3-readiness.md v3, with M-e and L-a … L-h). One copy of
// the server's state (GET /api/model/state), read by whoever draws it (the picker, the Models page, the composer's guards);
// Model owns this module, Canvas and Shell only read it. It never sees a request's answer: Canvas's post calls checkNow() when
// an answer carries a reason (C-a).
//
// Importing it does nothing (C-b). start() begins it, called only on a page that is not a shared link (VIEW, DS_VIEW are refused
// the route). After start():
// - it asks once, never awaited by anything done by hand (M2), then every 30 s. The poll is a plain GET: it forces no check.
//   Its tick reads visibilityState and skips while hidden, since a hidden page keeps running timers in the Mac app (§8);
// - coming back to the window (focus, or visibilitychange to visible) forces a check (GET ?wait=1), so a sign-in done in
//   Terminal shows. A focus counts only after a blur that did not go into a frame: a press from a screen on the canvas back into
//   the page is not coming back (M-e);
// - no automatic trigger (focus, visibilitychange, the window's offline) forces a check within 10 s of the last forced one (M-e).
//   follow(), the repeat of a `checking: true` answer, and explicit presses (checkNow) are never held back;
// - the window's online posts {network: false}: the server clears a learned offline, with nothing sent outside this computer
//   (L-g). online and offline fire in Chrome only, never in the Mac app (M-j), so nothing relies on them.
// A `checking: true` answer is asked again once, with checkNow().

import { CHECK_REFUSED } from "./model-words.mjs";

/** The statuses that turn a request off (§6). `unknown` and `limit` never do. */
export const OFF = ["not-installed", "signed-out", "not-set-up", "update-needed", "offline"];
/** The statuses only the model's owner can end (`ready` in /api/models: "set up"): an option with one cannot be chosen. */
export const NOT_SET_UP = ["not-installed", "signed-out", "not-set-up"];

const POLL_MS = 30000, AUTO_FLOOR_MS = 10000, FOLLOW_MS = 3000, FOLLOW_FOR_MS = 5 * 60000;
let last = null; // the last answer the server gave, as plain data
const subs = new Set();
let started = false, lastForced = -Infinity, cameFromOutside = false, token = null;
/** The Mac app started Baker's server again under this page (Shell, shell-keep-edits-spec.md §3; 2026-12-17): the token is per
 *  run, so the old one is let go and the next check reads the new one; kept, every check would be refused. */
export function forgetToken() { token = null; }
const inFlight = new Map(); // one check of each kind at a time: "wait" (GET ?wait=1), "net" ({network: true}), "clear" ({network: false})
let following = null; // { timer, until }

/** The last answer: { version, checkedAt, checking, network, busy, programs?, providers }; null before the first. */
export const modelState = () => last;

/** fn(state) whenever the state's version moves. Gives the way to stop listening. */
export function onModelState(fn) { subs.add(fn); return () => subs.delete(fn); }

/** The entry of the provider a model id names (its base, before "|"). `no-model` when the list is empty or the id is no longer
 *  listed (C-c: only here). Before the first answer nothing is known yet: `checking`, which turns nothing off. */
export function chosen(id) {
  if (!last) return { status: "unknown", reason: "checking" };
  const base = typeof id === "string" ? id.split("|")[0] : "";
  return (base && last.providers.find((p) => p.id === base)) || { status: "not-set-up", reason: "no-model" };
}

/** Ask the server again. With no argument, every program and key is asked again (GET ?wait=1, no connection check: D1).
 *  {network: true} is an explicit press (Check again, Add on the artifact way): the same, plus one connection check of at most
 *  3 s (L-a). {network: false} clears a learned offline and probes nothing (L-g). One of each in flight; gives the state.
 *  When the server refused the page's token twice (a 403, then a fresh token and a 403 again), it gives the last state with
 *  `refused`: CHECK_REFUSED's sentence, for the caller to say where the press was (F6). */
export function checkNow({ network } = {}) { return force(network === true ? "net" : network === false ? "clear" : "wait"); }

/** The plain read, now: the state as the server holds it, asking no program, key or connection again. For what the server has
 *  just learned from a call it answered (Try it's outcome), so its readers need not wait for the 30 s poll. Gives the state. */
export async function readNow() { await read(); return last; }

/** While a Terminal or browser step waits (Accounts, onboarding), a check every 3 s, never held back by the 10 s floor, for at
 *  most 5 min. follow(false) stops it. Gives the way to stop. */
export function follow(on = true) {
  if (following) { clearInterval(following.timer); following = null; }
  if (!on) return () => {};
  const until = Date.now() + FOLLOW_FOR_MS;
  const timer = setInterval(() => { if (Date.now() > until) { follow(false); return; } force("wait"); }, FOLLOW_MS);
  following = { timer, until };
  return () => { if (following?.timer === timer) follow(false); };
}

/** "Connect your AI" (shell-connect-agent-spec.md §7): ask only the programs on this computer, `which` one or both of
 *  "claude-code" and "codex" (GET /api/model/state?programs=…). Never a key, the keychain or a forced check. The first answer
 *  comes at once, with each program's `asking`; then it follows (&join=1, which starts nothing) until none asked is asking,
 *  each answer told to onModelState as it comes, so each row ends on its own. One run per list at a time; a second call joins
 *  it. Gives the state. Its answers never ask again on `checking` (that would be ?wait=1, every key). */
const programRuns = new Map();
export function checkPrograms(which = ["claude-code", "codex"]) {
  const list = ["claude-code", "codex"].filter((id) => Array.isArray(which) && which.includes(id)).join(",");
  if (!list) return Promise.resolve(last);
  if (programRuns.has(list)) return programRuns.get(list);
  const get = async (join) => { const res = await fetch(`/api/model/state?programs=${list}${join ? "&join=1" : ""}`); if (res.ok) take(await res.json(), true); return res.ok; };
  const asking = () => list.split(",").some((id) => last?.programs?.[id]?.asking);
  const run = (async () => {
    try { if (await get(false)) for (let i = 0; i < 8 && asking(); i++) if (!(await get(true))) break; } catch {} // Baker not answering: the last answer stands
    finally { programRuns.delete(list); }
    return last;
  })();
  programRuns.set(list, run);
  return run;
}

/** Begin: the first read, the 30 s poll and the window's triggers. Once per page; a later call does nothing. */
export function start() {
  if (started) return;
  started = true;
  read();
  setInterval(() => { if (document.visibilityState === "visible") read(); }, POLL_MS);
  // A blur counts as leaving only when the focus did not go into a frame (a screen on the canvas). When it does, the frame is
  // the active element at once in Chrome; it is read again after the event, in case an engine sets it later.
  addEventListener("blur", () => {
    const outside = () => document.activeElement?.localName !== "iframe";
    cameFromOutside = outside();
    setTimeout(() => { if (!outside()) cameFromOutside = false; }, 0);
  });
  addEventListener("focus", () => { const back = cameFromOutside; cameFromOutside = false; if (back) auto(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") auto(); });
  addEventListener("online", () => { force("clear"); });
  addEventListener("offline", () => { auto(); });
}

// ── Inside ──
/** An automatic trigger: a forced check, unless one started within the last 10 s (M-e). */
function auto() { if (performance.now() - lastForced >= AUTO_FLOOR_MS) force("wait"); }

/** The plain read: the state from the server's memory, at once. Forces nothing. */
async function read() {
  try { const res = await fetch("/api/model/state"); if (res.ok) take(await res.json()); } catch {} // Baker not answering: the last answer stands
}

function force(kind, again = false) {
  if (inFlight.has(kind)) return inFlight.get(kind);
  lastForced = performance.now();
  const run = (async () => {
    let refused = "";
    try {
      let res;
      if (kind === "wait") res = await fetch("/api/model/state?wait=1");
      else {
        const post = async () => {
          token ||= (await (await fetch("/api/session")).json()).token;
          return fetch("/api/model/check", { method: "POST", headers: { "content-type": "application/json", "x-baker-token": token }, body: JSON.stringify({ network: kind === "net" }) });
        };
        res = await post();
        // A 403 is a token from an earlier run of Baker's server (it is per run): the server started again under this page with
        // no `started` to forgetToken(), as in a browser, or while this check was in flight. The token is read again once and the
        // check sent once more; a second 403 keeps the last answer, and the promise carries why (F6). No other status is retried.
        if (res.status === 403) { token = null; res = await post(); if (res.status === 403) refused = CHECK_REFUSED; }
      }
      if (res.ok) take(await res.json(), again);
    } catch {} // Baker not answering: the last answer stands
    finally { inFlight.delete(kind); }
    return refused ? { ...last, refused } : last;
  })();
  inFlight.set(kind, run);
  return run;
}

/** Keep an answer when it is the state's shape (plain data from our own server, read as such); tell the readers when its version
 *  moved. `checking: true` is asked again once, past the floor. The server's version only goes up, so an answer older than the
 *  one kept (a read, a poll and a forced check can cross in flight) is dropped whole: not kept, not told, not asked again
 *  (MS-6c, lead, 2026-12-12). An equal version is kept untold: its `checking` may differ. */
function take(s, again = false) {
  if (!s || typeof s !== "object" || typeof s.version !== "number" || !Array.isArray(s.providers)) return;
  if (last && s.version < last.version) return;
  const moved = !last || last.version !== s.version;
  last = s;
  if (moved) for (const fn of [...subs]) { try { fn(s); } catch (e) { setTimeout(() => { throw e; }); } }
  if (s.checking && !again) setTimeout(() => force("wait", true)); // after this one has left the flight, so it is not joined
}

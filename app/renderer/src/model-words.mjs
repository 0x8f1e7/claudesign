// Baker's words for whether a model can be used, and for why a request to one did not happen (MS-3 §4; the words are the
// ux-designer's final ones, 2026-12-07). One module for the server and the page: plain like names.mjs, with no Node API, no
// DOM, no top-level await, named exports only, importing nothing. Callers branch on a status and draw these words; a null
// field is drawn as nothing (W3), and "Ready" is drawn only for status "ready", never as the fallback for missing words.

/** Where a todo sends the designer, put in before its full stop: Settings, where the models are from Shell's S3 (step 3.2). */
export const PLACE = " in Settings";
/** Where each action goes (§9 (b); Shell's S3 §6 item 3, as Model agreed): Settings ▸ Accounts at an account's row
 *  ("accounts:claude-code", "accounts:chatgpt"), Settings ▸ Models ("models": at the model when one is given), in place
 *  ("here"), or nowhere (null: no control). Shell's openAction (dashboard.js) reads it. */
export const ACTION_TARGET = {
  "setup-claude": "accounts:claude-code", "sign-in-claude": "accounts:claude-code", "update-claude": "accounts:claude-code",
  "setup-codex": "accounts:chatgpt", "sign-in-codex": "accounts:chatgpt", "sign-in-chatgpt": "models", "open-models": "models",
  "check-again": "here", stop: "here", none: null,
};
/** Whether an action opens Settings (Accounts or Models): its todo then takes the place. */
const opensSettings = (action) => { const to = ACTION_TARGET[action]; return to === "models" || (typeof to === "string" && to.startsWith("accounts:")); };
/** A button's label for an action drawn inline: the same wherever it is (F11). An action places a fixed control; it is never a
 *  label taken from the reason. `none` has no control. */
export const ACTION_LABEL = {
  "setup-claude": "Set up", "setup-codex": "Set up",
  "sign-in-claude": "Sign in", "sign-in-codex": "Sign in", "sign-in-chatgpt": "Sign in",
  "update-claude": "Update", "open-models": "Open Settings", "check-again": "Check again", stop: "Stop", none: null,
};
/** The kinds a model is added as (models.mjs PRESETS reads these): worded for this computer (S3-W4). */
export const KIND_LABEL = {
  claude: { label: "Claude (Claude Code on this computer)", hint: "Uses the Claude account Claude Code is signed in with on this computer. No key." },
  anthropic: { label: "Anthropic API (Claude, with a Console key)", hint: "Claudesign asks Claude itself, without Claude Code: each request carries only Claudesign’s instructions and your design, and the instructions are cached between requests. Billed to the key’s Console account (platform.claude.com), not to a Claude plan." },
  chatgpt: { label: "ChatGPT (your ChatGPT account)", hint: "Sign in with ChatGPT: your plan pays. No key." },
  codex: { label: "ChatGPT through Codex", hint: "Uses the ChatGPT account Codex is signed in with on this computer. No key. Leave the model id empty for the account’s own choice." },
  openai: { label: "OpenAI", hint: "The model id as OpenAI names it." },
  gemini: { label: "Google Gemini", hint: "Through Google’s OpenAI-compatible address. The model id as Google names it." },
  custom: { label: "OpenAI-compatible (a gateway or a local model)", hint: "One of the addresses this server allows." },
};

const w = (status, state, tag, line, todo, action) => ({ status, state, tag, line, todo, action });
/** Every reason: { status, state, tag, line, todo, action }. A todo is stored without its place (wordsFor adds it). */
export const MODEL_WORDS = {
  checking: w("unknown", "Checking…", "checking", null, null, "none"),
  "maybe-offline": w(null, null, null, null, null, "none"),
  "check-failed": w("unknown", "Couldn’t check", "couldn’t check", "Claudesign couldn’t check {name} just now.", "Check again in a moment.", "check-again"),
  "claude-not-installed": w("not-installed", "Not connected", "not set up", "Claude Code isn’t installed on this computer.", "Set up Claude Code.", "setup-claude"),
  "claude-signed-out": w("signed-out", "Not connected", "not signed in", "Claude Code isn’t signed in on this computer.", "Sign in to Claude Code.", "sign-in-claude"),
  "claude-key-account": w("signed-out", "Uses a key", "uses a key", "Claude Code is signed in with a key, which can’t use Claude artifacts.", "Sign in with your Claude account.", "sign-in-claude"),
  "claude-other-account": w(null, null, null, "This artifact belongs to another Claude account.", "Sign in with that account.", "sign-in-claude"),
  // "Connect your AI" (shell-connect-agent-spec.md §2, §7): the connect route's own reasons. The found line for ChatGPT is
  // Shell's, chosen by usedBefore, so codex-found has none here.
  "claude-expired": w("signed-out", "Not connected", "sign-in expired", "Claude Code’s sign-in on this computer has expired.", "Sign in to Claude Code.", "sign-in-claude"),
  "codex-found": w("found", "Found", "found", null, null, "none"),
  "claude-old": w("update-needed", "Needs an update", "needs update", "Claude Code on this computer needs an update.", "Update Claude Code.", "update-claude"),
  "codex-not-installed": w("not-installed", "Not connected", "not set up", "ChatGPT isn’t set up on this computer.", "Set up ChatGPT.", "setup-codex"),
  "codex-signed-out": w("signed-out", "Not connected", "not signed in", "ChatGPT isn’t signed in on this computer.", "Sign in to ChatGPT.", "sign-in-codex"),
  "codex-key-account": w("signed-out", "Uses a key", "uses a key", "ChatGPT is signed in with a key, which can’t publish a ChatGPT Site.", "Sign in with your ChatGPT account.", "sign-in-codex"),
  "codex-no-plugin": w("not-set-up", "Needs the Sites plugin", "no Sites plugin", "ChatGPT doesn’t have OpenAI’s Sites plugin yet.", "Add the Sites plugin in Codex, then check again.", "check-again"),
  "chatgpt-signed-out": w("signed-out", "Not connected", "not signed in", "{name} isn’t signed in.", "Sign in with ChatGPT.", "sign-in-chatgpt"),
  "key-missing": w("not-set-up", "Needs a key", "no key", "{name} has no key yet.", "Add its key.", "open-models"),
  "key-refused": w("not-set-up", "Key not accepted", "key not accepted", "The key for {name} wasn’t accepted.", "Add its key again.", "open-models"),
  "no-model": w("not-set-up", "No model", null, "No model is set up.", "Add a model.", "open-models"),
  // Real model calls are off in this Baker (MS-7, BAKER_REAL_MODELS): the first reason for every provider; nothing to press.
  "models-off": w("not-set-up", "Models off", "models off", "Models are off in this Claudesign.", "Whoever runs Claudesign can turn them on.", "none"),
  offline: w("offline", "Offline", "offline", "This computer is offline.", "Keep designing by hand, and check again once you’re online.", "check-again"),
  unreachable: w("offline", "Can’t be reached", "can’t be reached", "{name} can’t be reached from this network.", "Check your connection or VPN.", "check-again"),
  "network-filter": w("offline", "Blocked by network", "blocked by network", "{name} is blocked by this network’s filter.", "Sign in to this network if it asks, or use another one.", "check-again"),
  "claude-limit": w("limit", "Limit may be reached", "may be at limit", "The usage limit for {name} may be reached.", "Wait a while, or choose another model.", "none"),
  "chatgpt-limit": w("limit", "Limit may be reached", "may be at limit", "The usage limit for {name} may be reached.", "Wait a while, or choose another model.", "none"),
  "api-limit": w("limit", "Busy right now", "busy", "{name} is busy right now.", "Wait a moment, then try again.", "none"),
  "api-credit": w("limit", "No credit", "no credit", "The account for {name} has no credit left.", "Add credit to its account, or add another model.", "open-models"),
  busy: w(null, "Working", null, "Another request to the model is running.", "Wait for it to finish, or stop it where it’s running.", "none"),
  "busy-here": w(null, null, null, null, "Wait for the request that’s running to finish, or stop it.", "stop"),
  "not-local": w(null, null, null, "This works only in Claudesign on your own computer.", null, "none"),
  // Add key in Terminal's refusals (K7, POST /api/model/key): failure-only, as not-local.
  "key-not-needed": w(null, null, null, "{name} doesn’t need a key.", null, "none"),
  "key-set-elsewhere": w(null, null, null, "Its key is set by whoever runs Claudesign.", null, "none"),
  "no-terminal": w(null, null, null, "Terminal couldn’t be opened on this computer.", null, "none"),
  // Failure-only: no state, no tag, no control.
  timeout: w(null, null, null, "The model took too long to answer.", "Try again.", "none"),
  stopped: w(null, null, null, "Stopped. Nothing was changed.", null, "none"),
  refused: w(null, null, null, "The model declined this request.", "Change the request, or choose another model.", "none"),
  form: w(null, null, null, "The model answered, but not in a form Claudesign can use.", "Try again.", "none"),
  budget: w(null, null, null, "The request reached Claudesign’s limit for one request before it was done.", "Ask for a smaller change, or choose a smaller model.", "none"),
  "model-not-on-plan": w(null, null, null, "This account’s plan doesn’t include that model.", "Choose another model under the prompt.", "none"),
  "no-pictures": w(null, null, null, "{name} can’t be given pictures from Claudesign.", "Remove the picture, or choose another model.", "none"),
  "no-documents": w(null, null, null, "{name} can’t be given a PDF from Claudesign.", "Remove the PDF, attach its text instead, or choose another model.", "none"),
  "not-eligible": w(null, null, null, "This ChatGPT account can’t use its plan here: the plan, the workspace or the region doesn’t allow it.", "Choose another model.", "none"),
  "no-answer": w(null, null, null, "The model didn’t answer.", "Try again; if it happens again, save a report (the ? button) and send it.", "none"),
};
// A key Baker can't have added (models.mjs keyReason: set by whoever runs Baker): the same state, tag and line as the key's
// own reason, and who sets it as the todo, with nothing to press and no place (lead, 2026-12-12, MS-6c).
for (const k of ["key-missing", "key-refused"]) MODEL_WORDS[`${k}-elsewhere`] = { ...MODEL_WORDS[k], todo: MODEL_WORDS["key-set-elsewhere"].line, action: "none" };
/** Lines with a detail in them, used only when the detail is there (W3: never "until about ."). */
const WITH = {
  "claude-limit": { until: "The usage limit for {name} is reached until about {until}." },
  "chatgpt-limit": { until: "The usage limit for {name} is reached until about {until}." },
  busy: { file: "A request to the model is running in {file}." },
  budget: { usd: "The request reached Claudesign’s limit of {usd} for one request before it was done." },
};
/** Todos for where no other model can be chosen (`noSwitch`: a Claude canvas action, which only Claude Code can do; lead,
 *  2026-12-08). Every other caller keeps the key's own todo. */
const NO_SWITCH = { "claude-limit": "Wait a while, then try again." };

const present = (v) => typeof v === "string" && v.trim() !== "" && !/^(null|undefined)$/i.test(v.trim());
/** Dollars as a designer reads them: at most 2 decimals, a "$" before ("$2", "$0.5"); null when it is not a positive amount. */
const dollars = (usd) => { const n = typeof usd === "number" ? usd : typeof usd === "string" && usd.trim() ? Number(usd) : NaN; return Number.isFinite(n) && n > 0 ? `$${Math.round(n * 100) / 100}` : null; };

/** Check again refused twice for a token from an earlier run of Baker's server (model-state.js; a 403, then a fresh token and a
 *  403 again): the state shown is the last one. Worded as the page's other out-of-date refusal (app.js refusal()). */
export const CHECK_REFUSED = "Claudesign couldn’t check again, because this page is out of date. Reload it, then try again.";

/** What each destination route (Share's Sync, a window's report of it, Forget, Sign in) says when a refusal came with no words
 *  of its own (W1, F6: never an empty message, nor the raw body; Shell's find, 2026-12-16). The server sends it (dev-server.mjs,
 *  refused()); Share's replyOf shows it for a refusal that reaches the page with none. */
export const REFUSED_SAID = {
  sync: "It wasn’t synced, and Claudesign couldn’t tell why. Try again; if it happens again, save a report (the ? button) and send it.",
  done: "Claudesign couldn’t take this sync’s result. Sync again; if it happens again, save a report (the ? button) and send it.",
  forget: "Claudesign couldn’t forget it. Try again; if it happens again, save a report (the ? button) and send it.",
  connect: "Sign-in couldn’t be started. Try again; if it happens again, save a report (the ? button) and send it.",
};

/** The words for a reason: { state, tag, line, todo, action, label }. An unknown key gives no-answer's words. `name` is the
 *  model's name as /api/models gives it ("this model" when missing, "This model" at a sentence's start); `where: "settings"`
 *  leaves the place off (the designer is on that page); `until` (a time the program stated), `file` and `usd` fill the
 *  lines that take them, and are left out when missing; `noSwitch` gives the todo for where no other model can be chosen. */
export function wordsFor(reason, { name, where, until, file, usd, noSwitch } = {}) {
  const key = typeof reason === "string" && Object.hasOwn(MODEL_WORDS, reason) ? reason : "no-answer";
  const words = MODEL_WORDS[key], more = WITH[key] || {};
  const who = present(name) ? name.trim() : null;
  const fill = (t) => (t == null ? null : t.replace(/^\{name\}/, () => who || "This model").replace(/\{name\}/g, () => who || "this model"));
  let line = words.line;
  if (more.until && present(until)) line = more.until.replace("{until}", () => until.trim());
  else if (more.file && present(file)) line = more.file.replace("{file}", () => file.trim());
  else if (more.usd && dollars(usd)) line = more.usd.replace("{usd}", () => dollars(usd));
  let todo = noSwitch && NO_SWITCH[key] ? NO_SWITCH[key] : words.todo;
  if (todo && where !== "settings" && opensSettings(words.action)) todo = todo.replace(/\.$/, () => `${PLACE}.`);
  return { state: words.state, tag: words.tag, line: fill(line), todo: fill(todo), action: words.action, label: ACTION_LABEL[words.action] ?? null };
}
/** A reason as one sentence or two: its line, then its todo; "" for a reason with neither (checking, maybe-offline). */
export function sayFor(reason, opts = {}) {
  const { line, todo } = wordsFor(reason, opts);
  return [line, todo].filter(Boolean).join(" ");
}

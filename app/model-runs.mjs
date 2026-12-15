// The record of model calls on this computer, and the rates an estimate is made from (cost before sending, 2026-12-07).
//
// One line per model call that answered: what kind of request made it, which provider type, model and effort, how many
// screens and how much material it was given, and what it used, cost and took. Never a prompt, a design, or the name of
// a file, folder, screen, provider or person: the same rule as the log. Also one line per sync or publish that ran a
// program (MS-3 C): its kind, how it ended (outcome), what it took, and its cost when the program said it. It is kept in the files folder's .baker (beside
// baker.log and models.json in the app), never in a file's own folder, so it is never shared, exported or synced.
//
// Rates are measured, never assumed: per kind, provider type, model and effort, from the last WINDOW calls with a cost.
// Fewer than LEAST give no figure at all (owner, 2026-12-07: "Not enough runs yet"), and no figure is borrowed from
// another model. A sync's rate is its own kind's: it never counts toward a prompt's, a build's or a review's.

import fs from "node:fs/promises";
import path from "node:path";

/** The kinds of request that call a model, each named for its call site, and what a rate of it measures: a screen (the
 *  call's cost over the screens it was given), or one call. */
export const RUN_KINDS = {
  planner: "call",          // /api/file/ask: the whole file, planned
  "grouped-edit": "screen", // /api/prompt/many: several screens in one call
  "screen-edit": "call",    // /api/prompt, a screen
  "layer-edit": "call",     // /api/prompt, a layer
  "flow-build": "screen",   // /api/build/flow: several states built in one call
  "screen-build": "screen", // /api/build: one state
  brief: "call",            // /api/brief
  review: "call",           // /api/critique
  "design-system": "call",  // /api/system/ask
  "model-test": "call",     // /api/model/test
  repair: "screen",         // /api/repair: Fix all, the check's findings on several screens in one call (item 7 D)
  // Syncs and publishes (MS-3 C): a program that uses a model to carry a file or a design system somewhere. Not design
  // work and no estimate is drawn for them; they are here so what they spend is on the record. Each line has its outcome.
  "canvas-sync": "call",    // a file to its Claude canvas (Share, destinations/claude-canvas.mjs)
  "site-sync": "call",      // a file to its ChatGPT Site (Share, destinations/chatgpt-site.mjs)
  "system-publish": "call", // a design system to its Claude artifact (/api/system/publish)
};
/** The kinds that carry an outcome: a sync or a publish is recorded however it ended, a model call only when it answered. */
export const SYNC_KINDS = new Set(["canvas-sync", "site-sync", "system-publish"]);
export const OUTCOMES = ["done", "failed", "stopped", "timed-out"];
export const RATES = { window: 20, least: 3, keep: 50, lines: 2000 };
const TYPES = ["claude-cli", "codex-cli", "chatgpt", "anthropic", "openai"];

const count = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const amount = (v) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1000 ? v : null);
/** A line as it may be kept: only known fields, each checked; null when it is not one. */
function clean(r, efforts) {
  if (!r || typeof r !== "object" || Array.isArray(r)) return null;
  if (!Object.hasOwn(RUN_KINDS, r.kind) || !TYPES.includes(r.type) || typeof r.model !== "string" || !r.model || r.model.length > 100 || /[\u0000-\u001f]/.test(r.model)) return null;
  const effort = r.effort == null ? "" : r.effort;
  if (effort !== "" && !efforts.includes(effort)) return null;
  const t = r.tokens && typeof r.tokens === "object" && !Array.isArray(r.tokens) ? r.tokens : null;
  const tokens = t && [t.in, t.cached, t.out].every((n) => count(n, 1e9) != null) ? { in: t.in, cached: t.cached, out: t.out } : null;
  const at = typeof r.at === "string" && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(r.at) ? r.at : null;
  if (!at) return null;
  if (SYNC_KINDS.has(r.kind) && !OUTCOMES.includes(r.outcome)) return null;
  return { at, kind: r.kind, type: r.type, model: r.model, effort, screens: count(r.screens, 1000) ?? 0, chars: count(r.chars, 1e9) ?? 0, pictures: count(r.pictures, 100) ?? 0,
    ...(tokens ? { tokens } : {}), costUsd: amount(r.costUsd), ms: count(r.ms, 1e8), turns: count(r.turns, 10000), ...(SYNC_KINDS.has(r.kind) ? { outcome: r.outcome } : {}) };
}
const groupOf = (r) => JSON.stringify([r.kind, r.type, r.model, r.effort]);

/** The record kept at `file`. `efforts`: the efforts a call may name. `log(kind, data)`: where a failure is told. */
export function modelRuns(file, { efforts = [], log = () => {} } = {}) {
  let lines = [], broken = false, loading = null, writing = Promise.resolve(), queued = false;
  const load = () => loading ||= (async () => {
    let text = "";
    try { text = await fs.readFile(file, "utf8"); } catch (e) { if (e.code !== "ENOENT") { broken = true; log("model record unreadable", { reason: e.code || "read" }); } }
    const read = [];
    for (const l of text.split("\n")) { if (!l.trim()) continue; let r; try { r = clean(JSON.parse(l), efforts); } catch { r = null; } if (r) read.push(r); }
    lines = trim([...read, ...lines]); // a call that answered while the record was read comes after what was there
  })();
  /** The last `keep` of each group and `lines` in all, oldest first. */
  function trim(list) {
    const seen = new Map(), out = [];
    for (let i = list.length - 1; i >= 0 && out.length < RATES.lines; i--) {
      const g = groupOf(list[i]), n = seen.get(g) || 0;
      if (n >= RATES.keep) continue;
      seen.set(g, n + 1); out.push(list[i]);
    }
    return out.reverse();
  }
  // Written whole each time (at most 2,000 short lines), to a new file that then takes the old one's place: never half a
  // record. Only once what was there has been read, and never over a record that could not be read.
  const persist = () => {
    if (queued) return;
    queued = true;
    writing = writing.then(load).then(async () => {
      queued = false;
      if (broken) return;
      try {
        await fs.mkdir(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        await fs.writeFile(tmp, lines.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
        await fs.rename(tmp, file);
      } catch (e) { log("model record not written", { reason: e.code || "write" }); }
    });
  };
  return {
    /** Add a call that answered. In memory at once (the next read of the rates has it), on disk soon after. */
    add(r) {
      const line = clean({ ...r, at: new Date().toISOString() }, efforts);
      if (!line) return;
      lines = trim([...lines, line]);
      persist();
    },
    /** The rates, or null when the record is there but could not be read. */
    async rates() {
      await load();
      if (broken) return null;
      const groups = new Map();
      for (const r of lines) { if (r.costUsd == null || (RUN_KINDS[r.kind] === "screen" && !r.screens)) continue; const g = groupOf(r); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(r); }
      const rates = [];
      for (const list of groups.values()) {
        const last = list.slice(-RATES.window), { kind, type, model, effort } = last[0];
        const values = last.map((r) => (RUN_KINDS[kind] === "screen" ? r.costUsd / r.screens : r.costUsd)).sort((a, b) => a - b);
        rates.push({ kind, type, model, effort, count: values.length, ...(values.length >= RATES.least ? range(values) : {}) });
      }
      return { window: RATES.window, least: RATES.least, kinds: Object.fromEntries(Object.entries(RUN_KINDS).map(([k, per]) => [k, { per }])), rates };
    },
    /** For the checks: wait until what was added is on disk. */
    flushed: () => load().then(() => writing),
  };
}
/** The lowest to the highest; with 10 or more, the 10th to the 90th percentile (linear between closest ranks, as
 *  PERCENTILE.INC), so one outlier does not set the range (scope, 2026-12-06). `values` sorted, ascending. */
function range(values) {
  const n = values.length, at = (p) => { const x = (n - 1) * p, i = Math.floor(x); return i + 1 < n ? values[i] + (values[i + 1] - values[i]) * (x - i) : values[i]; };
  const round = (v) => Math.round(v * 1e6) / 1e6;
  return n >= 10 ? { low: round(at(0.1)), high: round(at(0.9)) } : { low: round(values[0]), high: round(values[n - 1]) };
}

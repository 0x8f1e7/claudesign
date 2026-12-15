// Cost before sending (owner, 2026-12-07; ux spec-cost-estimate.md). Before a request that may touch several screens, a quiet
// line says what such a request has cost on this computer, for the model in use and the one beside it (Opus, then Sonnet),
// with the rest in the run note's card on hover or focus. The same line sits in three places: the file's composer, the
// new-file page and the brief dialog. The figures are the server's measured rates (GET /api/estimate/rates; backend contract
// of 2026-12-07) times a count the page knows: nothing is asked per keystroke, and no model is called.
// A review's fix round is the exception to the pair: one figure, the round as it is sent, with no model beside it (owner,
// 2026-12-13, "Yes to all"; ux model-fix-round-estimate-spec.md).
// The page passes its own h(); nothing here knows where the line is.

import { icon } from "./icons.js";

/** The rates as the server sends them, checked as plain data. False when they are not a table of rates. */
export function readRates(json) {
  if (!json || typeof json !== "object" || !Array.isArray(json.rates) || !Array.isArray(json.providers)) return false;
  const num = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;
  const str = (v) => (typeof v === "string" ? v : "");
  const least = Number.isInteger(json.least) && json.least > 0 ? json.least : 3, rates = new Map();
  for (const r of json.rates) {
    if (!r || typeof r !== "object" || !str(r.kind) || !str(r.type)) continue;
    const count = Number.isInteger(r.count) && r.count > 0 ? r.count : 0;
    if (count >= least && !(num(r.low) && num(r.high))) continue; // enough runs without figures is not a rate: left out, never "4 of the 3 needed"
    rates.set([r.kind, r.type, str(r.model), str(r.effort)].join("|"), count >= least ? { count, low: Math.min(r.low, r.high), high: Math.max(r.low, r.high) } : { count });
  }
  const providers = new Map();
  for (const p of json.providers) {
    if (!p || typeof p !== "object" || !str(p.id)) continue;
    const families = p.families && typeof p.families === "object" ? Object.fromEntries(Object.entries(p.families).filter(([, v]) => typeof v === "string" && /^[A-Z][a-z]{1,15}$/.test(v))) : {};
    providers.set(p.id, { type: str(p.type), mode: ["dollars", "plan", "none"].includes(p.mode) ? p.mode : "none", compare: Array.isArray(p.compare) ? p.compare.filter((m) => typeof m === "string") : [], families });
  }
  return { least, rates, providers };
}

/** A sum of dollars as Baker writes it (as under each answer): "$0.15–0.24", "$0.15", "up to $0.03", "under $0.01". Null for
 *  anything that is not a figure, so "$0.00", NaN or an empty figure is never shown (W3). words: the same for a screen reader. */
export function money(low, high) {
  if (![low, high].every((v) => typeof v === "number" && Number.isFinite(v) && v >= 0)) return null;
  const a = Math.min(low, high).toFixed(2), b = Math.max(low, high).toFixed(2);
  if (b === "0.00") return { text: "under $0.01", words: "under $0.01" };
  if (a === "0.00") return { text: `up to $${b}`, words: `up to $${b}` };
  if (a === b) return { text: `$${a}`, words: `$${a}` };
  return { text: `$${a}–${b}`, words: `$${a} to $${b}` };
}

const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
/** A count a fix round is asked with: a whole number, rounded down; anything that is not a number counts as 0. */
const whole = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
/** The asks Baker knows. Any other (misspelt, empty, none) draws nothing: it used to fall through to a figure made from no run. */
const KNOWN = ["screens", "layers", "file", "quick", "plan", "build", "review", "repair", "try", "fix-round"];
/** The parts of a fix round, in the order they are said everywhere: layer fixes, screen fixes, the review. A part with a count
 *  of 0 is not in the round: no row, no word, no rate needed. Null with no fix to send, or when the choice a part goes with
 *  was not given. */
function roundOf(ask, choices) {
  const a = whole(ask.layers), b = whole(ask.screens), k = whole(ask.critics);
  if (a + b === 0) return null;
  const pick = (c) => (c && typeof c === "object" ? { variant: typeof c.variant === "string" ? c.variant : "", effort: typeof c.effort === "string" ? c.effort : "" } : null);
  const parts = [
    { n: a, kind: "layer-edit", choice: pick(choices?.layer), words: a === 1 ? "1 fix to a layer" : `${a} fixes to layers`, per: "a fix" },
    { n: b, kind: "screen-edit", choice: pick(choices?.screen), words: b === 1 ? "1 fix to the whole screen" : `${b} fixes to the whole screen`, per: "a fix" },
    { n: k, kind: "review", choice: pick(choices?.screen), words: `A review by ${plural(k, "reviewer")}`, per: "a reviewer", review: true },
  ].filter((x) => x.n > 0);
  return parts.every((x) => x.choice) ? parts : null;
}

/** What the line and its card say. null: nothing (the line is empty and takes no width).
 *  table: readRates' answer, null while it has not come, false when it could not be read.
 *  provider: the model chosen, as /api/models lists it ({ id, model, kind }); variant, effort: as the request would send them.
 *  ask: { what: "screens" | "layers" | "file" | "quick" | "plan" | "build" | "review" | "repair" | "try", count }. efforts: the picker's words for an effort.
 *  Try it ("try", Settings ▸ Models) is one call to the model as it is set up, with no variant or effort: only that model's
 *  own Try its give it a figure, never another model's (owner, 2026-12-08, K4 "Keep the rule"). Its views carry `try`.
 *  A review's count is its reviewers: one /api/critique call each, recorded as kind "review". A repair's (Fix all, /api/repair)
 *  count is its screens, and its findings, when the page gives them, are said in the card.
 *  A fix round (a review answer's Fix all; MS-1b, ux model-fix-round-estimate-spec.md) is { what: "fix-round", layers, screens,
 *  critics }: the findings sent as a layer's request, those sent as a screen's, and the reviewers of the review after them.
 *  Each part is priced from its own kind's rate (layer-edit, screen-edit, review) with the choice it is sent with, so a round
 *  takes two: choices: { layer: { variant, effort }, screen: { variant, effort } }, the screen's being the review's too. A
 *  round reads only choices, never variant and effort, and no other ask reads choices. One figure for the round: from the
 *  fixes alone to the fixes and the review. A part with too few runs gives no figure for the whole round; a round with no
 *  fix, or with no choice given for a part it sends, draws nothing, as an ask Baker does not know. */
export function estimate({ table, provider, variant = "", effort = "", ask, efforts = {}, choices = null }) {
  if (!provider || !ask || !KNOWN.includes(ask.what)) return null;
  if (ask.what === "review" && !(Math.floor(ask.count || 0) > 0)) return null; // no reviewers: no review, so no line
  const round = ask.what === "fix-round" ? roundOf(ask, choices) : null;
  if (ask.what === "fix-round" && !round) return null; // no fix to send: no round, so no line
  if (table === null) return null; // not read yet: the line waits, empty; its place is kept by whoever holds it
  const tried = ask.what === "try" ? (view, kind) => ({ ...view, try: kind }) : (view) => view;
  if (table === false) return tried({ parts: [{ text: "No estimate right now" }], wide: ["Claudesign couldn’t read the record of your past runs on this computer."] }, "unread");
  const p = table.providers.get(provider.id);
  if (p?.mode === "plan") return tried({ parts: [{ text: "Your ChatGPT plan pays" }], chevron: false, wide: ["ChatGPT doesn’t charge per request: Claudesign’s requests use your plan’s allowance."] }, "plan");
  if (!p || p.mode !== "dollars") {
    const name = ["OpenAI", "Google Gemini"].includes(provider.kind) ? provider.kind : ""; // a gateway's own name is not known to be a company's
    return tried({ parts: [{ text: "No estimate for this model" }], wide: [`Claudesign isn’t told what this model costs, so it can’t estimate it. Its cost shows ${name ? `on your ${name} account` : "on that account"}.`] }, "none");
  }
  if (ask.what === "try") {
    // Only the model Try it asks, as it is set up: no pair beside it. Its own record of Try its, kind model-test (one call).
    const model = variant || provider.model || "", family = p.families[model] || null, r = table.rates.get(["model-test", p.type, model, effort].join("|")) || { count: 0 };
    const who = typeof provider.name === "string" && provider.name.trim() ? provider.name.trim() : "the model";
    if (r.low == null) {
      const body = `Not enough runs yet: ${r.count ? `${r.count} of the ${table.least} needed` : "none so far"}.`;
      return { try: "few", prefix: "Try it", parts: [{ text: "Not enough runs yet" }], rows: [{ family, use: true, figure: null, body }], wide: [`Claudesign estimates from your own runs on this computer, once a model has ${table.least} of this kind of request.`] };
    }
    const m = money(r.low, r.high), basis = `from your last ${plural(r.count, "run")}`;
    return { try: "figure", prefix: "Try it", parts: [{ family, use: true, text: m.text, words: m.words }], rows: [{ family, use: true, figure: m, basis }], wide: [`To ask ${who} one small thing. From your own runs on this computer.`] };
  }
  const has = (r) => r.low != null;
  const short = (r) => `Not enough runs yet: ${r.count ? `${r.count} of the ${table.least} needed` : "none so far"}.`;
  if (round) {
    // A row a part, not a row a model: each part has its own rate, count, runs and effort, and every row is "in use", since
    // every part is what a press sends. The line names a Claude model only when that one model makes the whole figure.
    const parts = round.map((x) => { const model = x.choice.variant || provider.model || "", e = x.choice.effort; return { ...x, family: p.families[model] || "", at: efforts[e] ? `, at ${efforts[e]} effort` : "", rate: table.rates.get([x.kind, p.type, model, e].join("|")) || { count: 0 } }; });
    if (parts.some((x) => !x.family)) return { parts: [{ text: "No estimate for this model" }], wide: ["Claudesign can only estimate a Claude model it knows."] };
    // Too few runs of one part: no figure for the round, and only the parts that are short have a row, so no dollar is in the card.
    const few = parts.filter((x) => !has(x.rate));
    if (few.length) return { parts: [{ text: "Not enough runs yet" }], rows: few.map((x) => ({ family: x.family, use: true, figure: null, body: `${x.words}${x.at}. ${short(x.rate)}` })), wide: [`Claudesign estimates a fix round from your own runs on this computer, once every part of it has ${table.least} runs with its own Claude model and effort.`] };
    // The low end is the fixes alone, the high end the fixes and the review: it runs only if a fix changed the screen, so its
    // own row is "up to", and the rows add up to the line.
    const sum = (list, end) => list.reduce((s, x) => s + x.n * x.rate[end], 0);
    const m = money(sum(parts.filter((x) => !x.review), "low"), sum(parts, "high")), one = parts.every((x) => x.family === parts[0].family);
    const rows = parts.map((x) => ({ family: x.family, use: true, figure: money(x.review ? 0 : x.n * x.rate.low, x.n * x.rate.high), basis: [`${x.words}${x.at}`, `${money(x.rate.low, x.rate.high).text} ${x.per}`, `from your last ${plural(x.rate.count, "run")}`].join(" · ") }));
    const covers = parts.some((x) => x.review) ? "For one fix round: from only the fixes (the low end) to the fixes and the review (the high end). The review runs only if a fix changes the screen. From your own runs on this computer." : "For one fix round: the fixes alone. No review follows: this file has no reviewers. From your own runs on this computer.";
    return { parts: [{ ...(one ? { family: parts[0].family } : {}), use: true, text: m.text, words: m.words }], rows, wide: [covers] };
  }
  // The models side by side: the provider's own pair, in its order; the one in use marked. One in use that is not of the pair
  // (Haiku, Fable) comes first; one of the same family as one of the pair takes that one's place.
  const used = variant || provider.model || "", usedFamily = p.families[used] || "";
  let models = [...p.compare];
  if (usedFamily && !models.includes(used)) {
    const same = models.findIndex((m) => p.families[m] === usedFamily);
    if (same >= 0) models[same] = used; else models = [used, ...models];
  }
  models = models.filter((m) => p.families[m]);
  if (!models.length) return { parts: [{ text: "No estimate for this model" }], wide: ["Claudesign can only estimate a Claude model it knows."] };
  const n = Math.max(0, Math.floor(ask.count || 0)), at = efforts[effort] ? `, at ${efforts[effort]} effort` : ""; // "Effort" (none chosen) is left out of the words
  const rate = (kind, model) => table.rates.get([kind, p.type, model, effort].join("|")) || { count: 0 };
  const runs = (...list) => `from your last ${plural(list.reduce((s, r) => s + r.count, 0), "run")}`;
  // The build rate a screen: states built together where this model does that, else one at a time (contract: flow-build
  // when it has a figure). Both are this model's own runs.
  const building = (model) => { const f = rate("flow-build", model); return has(f) ? f : rate("screen-build", model); };
  const each = (model, line) => { const b = building(model), m = has(b) ? money(b.low, b.high) : null; return { rate: b, text: m ? line(m.text) : null }; };
  const rows = models.map((model) => {
    const family = p.families[model], use = model === used && !!usedFamily;
    let need = [], low = 0, high = 0, basis = [], plus = false, counted = [], borrowed = false;
    if (ask.what === "screens" || ask.what === "layers") {
      const r = rate(ask.what === "screens" ? "grouped-edit" : "layer-edit", model);
      need = [r]; counted = [r]; low = r.low * n; high = r.high * n;
      if (has(r)) basis.push(`${money(r.low, r.high).text} a ${ask.what === "screens" ? "screen" : "layer"}`);
    } else if (ask.what === "file" || ask.what === "quick") {
      const plan = rate("planner", model), edit = rate("grouped-edit", model), whole = ask.what === "file" && n > 0;
      need = whole ? [plan, edit] : [plan]; counted = [...need]; plus = true;
      low = plan.low; high = plan.high + (whole ? edit.high * n : 0);
      const adds = each(model, (m) => (ask.what === "quick" ? `${m} for each screen it builds` : `${m} more for each screen it adds`));
      if (adds.text) counted.push(adds.rate);
      basis.push(adds.text || (ask.what === "quick" ? "Screens it builds: not enough runs yet" : "Screens it adds: not enough runs yet"));
    } else if (ask.what === "plan") {
      const r = rate("brief", model);
      need = [r]; counted = [r]; low = r.low; high = r.high;
    } else if (ask.what === "build") {
      const r = building(model);
      need = [r]; counted = [r]; low = r.low * n; high = r.high * n;
      if (has(r)) basis.push(`${money(r.low, r.high).text} a state`);
    } else if (ask.what === "review") {
      // One call a reviewer. The edits a review leads to are not in it. A round of them (Fix all on the review's answer) has
      // its own estimate, "fix-round" above, where a round's fixes are first estimated; a single Fix shows none.
      const r = rate("review", model);
      need = [r]; counted = [r]; low = r.low * n; high = r.high * n;
      if (has(r)) basis.push(`${money(r.low, r.high).text} a reviewer`);
    } else if (ask.what === "repair") {
      // Fix all: its own rate a screen once it has enough runs; before that, the nearest kind's, a grouped edit (several screens
      // changed in one call), and the card says so (contract-item7-repair.md §5).
      const own = rate("repair", model), edit = rate("grouped-edit", model), r = has(own) ? own : has(edit) ? edit : own;
      borrowed = !has(own) && has(edit);
      need = [r]; counted = [r]; low = r.low * n; high = r.high * n;
      if (has(r)) basis.push(`${money(r.low, r.high).text} a screen${borrowed ? ", from your edits of screens" : ""}`);
    }
    const missing = need.find((r) => !has(r));
    const figure = missing ? null : money(low, high);
    if (!figure) return { family, use, figure: null, body: short(missing || { count: Math.min(...need.map((r) => r.count)) }) };
    return { family, use, borrowed, figure: { text: figure.text + (plus ? "+" : ""), words: figure.words + (plus ? ", and more for screens it adds" : "") }, basis: [...basis, runs(...counted)].join(" · ") };
  });
  const prefix = ask.what === "plan" ? "Writing the plan" : ask.what === "build" ? `Building ${plural(n, "state")}` : ask.what === "review" ? plural(n, "reviewer") : ask.what === "repair" ? plural(n, "screen") : "";
  if (rows.every((r) => !r.figure)) return { parts: [{ text: "Not enough runs yet" }], rows, wide: [`Claudesign estimates from your own runs on this computer, once a model has ${table.least} of this kind of request.`] };
  const wide = {
    screens: `To change ${plural(n, "screen")}${at}. From your own runs on this computer.`,
    layers: `To change ${plural(n, "layer")}${at}. From your own runs on this computer.`,
    file: n > 0 ? `From only planning (the low end) to planning and changing all ${plural(n, "screen")} (the high end)${at}. From your own runs on this computer.` : "Quick plans the file, then builds what the plan asks for.",
    quick: "Quick plans the file, then builds what the plan asks for.",
    plan: "The build is estimated when you approve the plan, once the number of screens is known.",
    build: `To build ${plural(n, "state")}${at}. From your own runs on this computer.`,
    review: `To review this screen with ${plural(n, "reviewer")}${at}. From your own runs on this computer.`,
    repair: `To fix ${Math.floor(ask.findings) > 0 ? plural(Math.floor(ask.findings), "thing") : "what the check found"} on ${plural(n, "screen")} in one request${at}. From your own runs on this computer.`,
  }[ask.what];
  const marked = rows.some((r) => r.use);
  const parts = rows.map((r, i) => ({ family: r.family, use: r.use, text: r.figure ? r.figure.text : "not enough runs yet", words: r.figure ? r.figure.words : "not enough runs yet", drop: marked ? !r.use : i > 0 }));
  const fewer = rows.some((r) => r.figure && r.borrowed) ? [`Claudesign has fewer than ${table.least} runs of Fix all yet: this is from your edits of screens.`] : [];
  return { prefix, parts, rows, wide: [wide, ...fewer] };
}

/** Try it's two strings (Shell S3 §3.3), from estimate(…, ask: { what: "try" }): its title, and the hint at the right of its
 *  menu item (null: none, W3). A view of another kind, or none, says only what Try it does. */
export function tryWords(view) {
  const ask = "Ask it one small thing";
  if (!view || typeof view.try !== "string") return { title: `${ask}.`, hint: null };
  if (view.try === "figure") { const r = view.rows[0]; return { title: `${ask}: ${r.figure.text}, ${r.basis}.`, hint: r.figure.text }; }
  if (view.try === "few") return { title: `${ask}. ${view.rows[0].body}`, hint: null };
  if (view.try === "plan") return { title: `${ask}. Your ChatGPT plan pays.`, hint: null };
  if (view.try === "none") return { title: `${ask}. Claudesign isn’t told what this model costs.`, hint: null };
  return { title: `${ask}. No estimate right now.`, hint: null }; // unread: the record couldn't be read
}

/** Draw a line (or nothing) into el, which keeps its place. Drawn again only when what it says changes, so typing or a redraw
 *  never closes an open card. anchor: the card's side, "right" (the composer, the new-file page) or "left" (the brief). */
export function paintCost(h, el, view, { anchor = "right" } = {}) {
  const key = JSON.stringify(view);
  if (el.dataset.key === key) return false;
  el.dataset.key = key;
  el.classList.add("cost-est", anchor);
  if (!view) { el.replaceChildren(); el.removeAttribute("tabindex"); el.removeAttribute("role"); el.removeAttribute("aria-label"); el.removeAttribute("aria-describedby"); return true; }
  const id = el.id ? `${el.id}-card` : (el.dataset.card ||= `cost-card-${Math.random().toString(36).slice(2, 8)}`);
  // The line: the model in use in the text colour, the rest quieter; a model not in use can leave a narrow line (fitCost).
  // A fix round on two Claude models is one figure with no family: in the in-use look, and read by its words ("to", no dash).
  const text = h("span", { class: "cost-text" }, view.prefix ? h("span", { class: "cost-words" }, `${view.prefix}: `) : null);
  view.parts.forEach((part, i) => {
    if (i > 0) text.append(h("span", { class: "cost-sep" }, " · "));
    const body = part.family ? h("span", { class: part.use ? "cost-part use" : "cost-part" }, part.text === "not enough runs yet" ? `${part.family}: ${part.text}` : `${part.family} ${part.text}`) : h("span", { class: part.use ? "cost-part use" : "cost-part" }, part.text);
    if (part.drop) body.dataset.drop = "";
    text.append(body);
  });
  // The card: a row a model (a fix round: a row a part), the model's family as its label ("in use" under it), the range and
  // what it is from; then what the range covers. The run note's card (chat-kit.js runNote), not a copy of it.
  const card = h("div", { class: "note-card", role: "tooltip", id },
    ...(view.rows || []).map((r) => h("div", { class: "nrow" }, h("span", { class: "nlabel" }, r.family, r.use ? h("span", { class: "cost-use" }, "in use") : null),
      h("div", {}, r.figure ? h("p", {}, h("strong", {}, r.figure.text)) : null, h("p", {}, r.figure ? r.basis : r.body)))),
    ...view.wide.map((w) => h("div", { class: "nrow wide" }, h("p", {}, w))));
  const words = view.parts.map((part) => (part.family ? `${part.family}${part.use ? ", in use" : ""}, ${part.words}` : part.words || part.text)).join("; ");
  el.setAttribute("tabindex", "0"); el.setAttribute("role", "note");
  el.setAttribute("aria-label", `Estimated cost: ${view.prefix ? view.prefix + ", " : ""}${words}`);
  el.setAttribute("aria-describedby", id);
  el.replaceChildren(...[text, view.chevron === false ? null : icon("chevron-down", { size: 12 }), card].filter(Boolean));
  if (!el.dataset.placed) { // above the line, unless there is no room there: then below (runNote's place)
    el.dataset.placed = "1";
    const place = () => { const c = el.querySelector(".note-card"); if (!c) return; const box = (el.closest("dialog, #left, .dash-main") || document.body).getBoundingClientRect(); el.classList.toggle("below", el.getBoundingClientRect().top - box.top < c.offsetHeight + 12); };
    el.addEventListener("mouseenter", place); el.addEventListener("focus", place);
  }
  return true;
}

/** A narrow line gives way: the models not in use leave it from its end until it fits in room (CSS px), and stay in the card.
 *  The model in use never leaves. A separator shows only between two models still on the line. Widths are read as computed
 *  CSS px, which the page's zoom does not change (as reviewRoom). */
export function fitCost(el, room) {
  const parts = [...el.querySelectorAll(".cost-part")], drops = parts.filter((p) => "drop" in p.dataset);
  const seps = () => { let before = false; for (const p of parts) { const sep = p.previousElementSibling?.classList.contains("cost-sep") ? p.previousElementSibling : null; if (sep) sep.hidden = p.hidden || !before; before ||= !p.hidden; } };
  for (const p of parts) p.hidden = false;
  seps();
  const width = () => parseFloat(getComputedStyle(el).width) || 0;
  for (let i = drops.length - 1; i >= 0 && width() > room; i -= 1) { drops[i].hidden = true; seps(); }
}

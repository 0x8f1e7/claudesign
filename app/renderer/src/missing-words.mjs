// What the page says about pictures a file doesn't keep, shared by Canvas's save and ⌘E lines (app.js, MISSING_WORDS) and Shell's
// zip and Duplicate lines (dashboard.js): one list rule and the words both use, so the two read alike (ux,
// shell-zip-v2-words-ux.md §0, 2026-12-21). Each side keeps its own sentences. A picture is named by its alt (`shown`), else it
// is “A picture” and never named in a cut list. A name is listed once; {k} counts what isn't named. The text cuts names at 28
// with “…” and names two at most; the tooltip has every name whole (V2). Plain functions: no page needed, so Node checks import it.

/** A name cut at 28 with “…” when `cut`, else whole. */
export const cut28 = (v, cut) => { const ch = [...v]; return cut && ch.length > 28 ? `${ch.slice(0, 27).join("")}…` : v; };

/** “a”, “b” and {k} more: each name once, at most two when `cut` (else all, whole); "" when none is named. total: what the list
 *  stands for (names and unnamed entries), so {k} counts what isn't named; by default the names alone. others: the list Baker
 *  was given was cut (⌘E's header), so it ends “and others”, never a number it wasn't given (F6). */
export function nameList(names, { cut = false, total, others = false } = {}) {
  const distinct = [...new Set(names)], shown = (cut ? distinct.slice(0, 2) : distinct).map((v) => `“${cut28(v, cut)}”`);
  const more = (total ?? distinct.length) - shown.length;
  if (!shown.length) return "";
  const all = others ? [...shown, "others"] : more > 0 ? [...shown, `${more} more`] : shown;
  return all.length === 1 ? all[0] : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`;
}

/** A picture's name as the designer reads it: its alt, trimmed, or "" when it has none. */
export const pictureShown = (m) => (typeof m?.shown === "string" && m.shown.trim() ? m.shown.trim() : "");

/** One entry of a tooltip's whole list: “{shown}” on “{screen}”, or A picture on “{screen}”. */
export const pictureEntry = (m, screen) => `${pictureShown(m) ? `“${pictureShown(m)}”` : "A picture"} on “${screen}”`;

// ⌘E's two other kinds of left-out entry (Canvas's x-baker-missing, ux, 2026-12-21): { kind: "change", screen, component, n },
// n overrides on that component's instances aren't drawn because the component no longer has the part; { kind: "held", screen,
// component }, a placeholder written out with its own layers. A picture has no kind. They are said after the pictures, changes
// first, then held, each kind in the header's order; a component is named bare, as Layers names it, a screen in “ ”. A change or
// held entry with no component name is skipped (W3): Canvas's exportFlow never sends one. A kind this Baker doesn't know is said
// last, after held, as other parts that may not show as they do in Baker, never skipped (F6; ux, 2026-12-21). The numbers are
// what arrived: a cut list ends the tooltip with “and others” and claims no total it wasn't given (F6).

/** Whether a change or held entry holds together: a screen, and for a change a whole count above 0. Any other kind passes: it is
 *  said as an other part, with its screen when it has a usable one. */
export const kindEntryOk = (m) => (m?.kind !== "change" && m?.kind !== "held") || (typeof m.screen === "string" && (m.kind !== "change" || (Number.isInteger(m.n) && m.n > 0)));

/** A component's name as the designer reads it, trimmed, or "" when it has none. */
export const componentShown = (m) => (typeof m?.component === "string" && m.component.trim() ? m.component.trim() : "");

/** A, A and B, or A, B and others: each name once, at most two, each cut at 28 when `cut`. */
const components = (names, cut) => {
  const d = [...new Set(names)], [a, b] = d.slice(0, 2).map((v) => cut28(v, cut));
  return d.length === 1 ? a : d.length === 2 ? `${a} and ${b}` : `${a}, ${b} and others`;
};

/** The change, held and other-part sentences of one export, in that order, and their tooltip lines (each entry once, names whole).
 *  entries: the header's list (pictures and other kinds are passed over); screen: a screen's file → its name as Layers shows it.
 *  opens: the first sentence opens the Site's line with no lead, so its “in it” is “on the Site” (“of it”, “of the Site”). */
export function kindsSaid(entries, screen, opens = false) {
  const ok = (kind) => (entries || []).filter((m) => m?.kind === kind && kindEntryOk(m) && componentShown(m));
  const change = ok("change"), held = ok("held"), text = [], lines = [];
  const inIt = () => (opens && !text.length ? "on the Site" : "in it"), ofIt = () => (opens && !text.length ? "of the Site" : "of it");
  // The file's design system missing (kind "system", first in the header; ux, shell-train-words.md, 2026-12-23): “the export”,
  // or “the Site” when the sentence opens the Site's line.
  const lost = (entries || []).find((m) => m?.kind === "system");
  if (lost) {
    const s = typeof lost.system === "string" && lost.system.trim() ? lost.system.trim() : "";
    text.push(`${s ? cut28(s, true) : "This file’s design system"} isn’t in Claudesign, so ${opens && !text.length ? "the Site" : "the export"} shows its screens without their look.`);
    lines.push(`${s || "This file’s design system"} isn’t in Claudesign`);
  }
  if (change.length) { // folded by component across screens; k is the sum of n
    const sums = new Map();
    for (const m of change) sums.set(componentShown(m), (sums.get(componentShown(m)) || 0) + m.n);
    const k = [...sums.values()].reduce((a, b) => a + b, 0), c = cut28([...sums.keys()][0], true), one = k === 1;
    text.push(sums.size === 1
      ? `${k} ${one ? "change" : "changes"} to ${c} ${one ? "isn’t" : "aren’t"} shown ${inIt()}: ${c} has nothing in ${one ? "its" : "their"} place now.`
      : `${k} changes to ${components([...sums.keys()], true)} aren’t shown ${inIt()}: those components have nothing in their place now.`);
    lines.push(...change.map((m) => `${componentShown(m)} on “${screen(m.screen)}”: ${m.n} ${m.n === 1 ? "change" : "changes"} not shown`));
  }
  if (held.length) { // a component's places are the screens it is held on
    const places = new Map();
    for (const m of held) { const c = componentShown(m); if (!places.has(c)) places.set(c, []); if (!places.get(c).includes(m.screen)) places.get(c).push(m.screen); }
    const [first] = places.keys(), c = cut28(first, true), at = places.get(first);
    text.push(places.size > 1
      ? `${components([...places.keys()], true)} show their own layers in some places ${inIt()}, not their components’.`
      : at.length === 1 ? `${c} on “${cut28(screen(at[0]), true)}” shows its own layers ${inIt()}, not ${c}’s.` : `${c} shows its own layers in ${at.length} places ${inIt()}, not ${c}’s.`);
    lines.push(...held.map((m) => `${componentShown(m)} on “${screen(m.screen)}”: its own layers, not ${componentShown(m)}’s`));
  }
  const other = (entries || []).filter((m) => m && m.kind != null && m.kind !== "change" && m.kind !== "held" && m.kind !== "system"); // a kind this Baker doesn't know
  if (other.length) {
    text.push(other.length === 1 ? `1 other part ${ofIt()} may not show as it does in Claudesign.` : `${other.length} other parts ${ofIt()} may not show as they do in Claudesign.`);
    lines.push(...other.map((m) => (typeof m.screen === "string" && m.screen.trim() ? `Something on “${screen(m.screen)}” this Claudesign can’t describe` : "Something this Claudesign can’t describe")));
  }
  return { text, lines };
}

/** ⌘E's picture sentence without its lead, shared by ⌘E (app.js, MISSING_WORDS.exported, after “Exported.”) and the ChatGPT Site's
 *  line (siteLine): {n} pictures aren't {at}, because they aren't kept in this file: {list}. at: “in it” after a lead that names
 *  “it”, “on the Site” when the sentence opens the Site's line (ux, 2026-12-21). */
export const picturesSaid = (n, list, at = "in it") => `${n} ${n === 1 ? "picture isn’t" : "pictures aren’t"} ${at}, because ${n === 1 ? "it isn’t" : "they aren’t"} kept in this file${list ? `: ${list}` : ""}.`;

/** The Site's close when a sentence had to be left out of its line (ux, 2026-12-21): 36 characters as a JS string (ux counted 37). */
export const SITE_MORE = "There’s more that isn’t listed here.";

/** The ChatGPT Site sync's one line about what its export left out (ux, 2026-12-21): at most 400 characters, no tooltip, so V2's
 *  whole list has nowhere to go and whole sentences are dropped from the end instead. entries and count: x-baker-missing's
 *  { missing, count }, as ⌘E reads them. The sentences are ⌘E's, in its order (pictures, changes, held, others), with its counts
 *  and names: a pictures-only list cut by the server counts the received total and ends its names with “and others”; a list with
 *  other kinds counts the pictures it holds (F6: no number Baker wasn't given). lead: the sync's own result, naming “it”; with
 *  none, the first sentence says “on the Site” for “in it”. screen: a screen's file → its name as Layers shows it; by default its
 *  file's stem, never its path (W1). A sentence is never cut: when the next one wouldn't fit beside the close (its length + 1 for
 *  its space), it and the rest are dropped and the close ends the line. A list the server cut (count above the entries received)
 *  ends with the same close too, since the Site has no tooltip to say it (F6; lead, 2026-12-21), and the reserve holds; the close
 *  comes once at most, and with nothing dropped or cut there is none. If even the first can't fit, the line is the lead and the
 *  close, and every sentence is dropped. → { text, dropped, cut }: dropped counts the sentences left out, cut says the list was
 *  cut; text is "" when there is nothing to say, no lead and no cut (W3). Lengths are JS string lengths. */
export function siteLine(entries, count, { lead, screen } = {}) {
  const MAX = 400, list = Array.isArray(entries) ? entries : [];
  const head = typeof lead === "string" ? lead.trim() : "", name = typeof screen === "function" ? screen : (f) => String(f).split("/").pop().replace(/\.html$/, "");
  const pics = list.filter((m) => m && m.kind == null && typeof m.src === "string" && typeof m.screen === "string"), named = pics.map(pictureShown).filter(Boolean);
  const kinds = list.some((m) => m?.kind != null), total = Number.isInteger(count) && count >= list.length ? count : list.length;
  const n = kinds ? pics.length : total, opens = !head, said = [];
  if (n > 0) said.push(picturesSaid(n, nameList(named, { cut: true, others: !kinds && total > list.length }), opens ? "on the Site" : "in it"));
  said.push(...kindsSaid(list, name, opens && !said.length).text);
  const line = (parts) => [head, ...parts].filter(Boolean).join(" "), cut = total > list.length;
  if (!cut && line(said).length <= MAX) return { text: line(said), dropped: 0, cut };
  const kept = [];
  for (const s of said) { if (line([...kept, s]).length + SITE_MORE.length + 1 > MAX) break; kept.push(s); }
  return { text: line([...kept, SITE_MORE]), dropped: said.length - kept.length, cut };
}

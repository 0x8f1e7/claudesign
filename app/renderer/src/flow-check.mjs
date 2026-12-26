// The check's links (item 19, rows 1–3; item19-checks-plan.md, measured in measure-checks.mjs; the coordinator's decisions,
// 2026-12-26). Read from markup alone, never from a frame: what each screen links to, as the file holds it. No model is asked and
// nothing is written (C8). Pure: it is given the pages and each screen's links, and returns what is wrong, so the page and the
// Node check run the same code.
//   none    a link naming a screen that is in no page of the file ("back" never is one)
//   orphan  in a page with at least one link, a screen not reached from the start (the page's start, else its first screen)
//   noBack  a reached screen from which the start of its own page can't be reached again; dead: it has no link at all, not even
//           Back (Play stops there)
// A screen is its stem: its states ("01-a--default", "01-a--error") are one screen, reached when any of them is. Each link is an
// edge; a link to a screen of another page enters that page; Back goes to every screen that links to this one. A held screen's
// links count: the caller reads them from its inert markup.

/** A screen's stem: its file without ".html" and without its state. */
export const stemOf = (file) => String(file).replace(/\.html$/, "").split("--")[0];

/** pages: [{ id, start, files }] in the file's order (files: the page's screens in order; start: the page's start file or null).
 *  files: every file a link may name, in linkScreen's order (the screens first, then the held ones). linksOf(file) → [{ el, to }]
 *  for every screen of every page, held ones included (to: "back", or a link's name). Returns
 *  { none: [{ file, el, to }], orphan: Set(stem), noBack: Map(stem → dead), touched: Set(stem), every: Map(page id → whether
 *    each of its screens has a link in or out), start: Map(page id → its start's stem) }. */
export function flowFindings(pages, files, linksOf) {
  const exact = new Map(files.map((f) => [f.replace(/\.html$/, ""), f]));
  // linkScreen's rule: the file of that name, else the first state of that screen.
  const target = (to) => { const f = exact.get(to) || files.find((x) => x.startsWith(`${to}--`)); return f ? stemOf(f) : null; };
  const pageOf = new Map(), none = [], edges = new Map(), into = new Map(), backs = new Set(), linked = new Set(), touched = new Set(), anyLink = new Set();
  const edge = (map, a, b) => (map.get(a) || map.set(a, new Set()).get(a)).add(b);
  for (const p of pages) for (const f of p.files) if (!pageOf.has(stemOf(f))) pageOf.set(stemOf(f), p.id);
  for (const p of pages) for (const f of p.files) {
    const s = stemOf(f);
    for (const { el, to } of linksOf(f) || []) {
      linked.add(s); touched.add(s); anyLink.add(p.id);
      if (to === "back") { backs.add(s); continue; }
      const t = target(to);
      if (!t) { none.push({ file: f, el, to }); continue; }
      edge(edges, s, t); edge(into, t, s); touched.add(t);
    }
  }
  // Back: to every screen that links in (by a link of its own, not by another Back).
  for (const s of backs) for (const from of into.get(s) || []) edge(edges, s, from);
  const reach = (from) => { const seen = new Set([from]), todo = [from]; while (todo.length) for (const n of edges.get(todo.pop()) || []) if (!seen.has(n)) { seen.add(n); todo.push(n); } return seen; };
  const start = new Map(), reached = new Set();
  for (const p of pages) {
    if (!anyLink.has(p.id) || !p.files.length) continue; // a page with no link claims no flow: it says nothing
    const st = stemOf(p.start && p.files.includes(p.start) ? p.start : p.files[0]);
    start.set(p.id, st);
    for (const n of reach(st)) reached.add(n);
  }
  const orphan = new Set(), noBack = new Map(), every = new Map();
  for (const p of pages) {
    every.set(p.id, p.files.length > 0 && p.files.every((f) => touched.has(stemOf(f))));
    if (!start.has(p.id)) continue;
    const st = start.get(p.id);
    for (const s of new Set(p.files.map(stemOf))) {
      if (s === st || pageOf.get(s) !== p.id) continue;
      if (!reached.has(s)) orphan.add(s);
      else if (!reach(s).has(st)) noBack.set(s, !linked.has(s));
    }
  }
  return { none, orphan, noBack, touched, every, start };
}

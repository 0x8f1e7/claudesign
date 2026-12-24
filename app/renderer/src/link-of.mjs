// What a linked layer names: the one rule, for the page (frames.js re-exports it, and gives its text to a frame's probe) and for
// the server (instance-fill.mjs: a page's copy points its links at the copies, 2026-12-24). Self-contained: its text runs alone.

/** What a linked layer names, or null: a screen's file without ".html", or "back" (its data-go, else its href). The one rule for
 *  a tap that goes, for the hint of what can be tapped (C1) and for the arrows between frames (proto-spec.md step 3): the shell
 *  uses it on a screen's source, and the probe is given its text, so the two can never differ. Self-contained for that. */
export const linkOf = (el) => {
  if (!el || !el.getAttribute) return null;
  const go = el.getAttribute("data-go") || (el.getAttribute("href") || "").replace(/^\.?\//, "").replace(/\.html$/, "");
  return go && /^[a-z0-9][a-z0-9-]{0,80}$/.test(go) ? go : null;
};

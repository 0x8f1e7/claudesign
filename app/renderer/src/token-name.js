// A token's name in the room it has (owner, 2026-12-05; ux spec item 2): cut in the middle, the last segment kept whole, as
// names of one family differ at their end (space-xsm, space-sm), where an end cut showed "space-…" for both. The first
// segment and as many more as fit, then "…", then the last: "background-surface-primary" → "background-…-primary". When even
// that is too long, "…-primary", then "…-primar…". The whole name is always in the tooltip, which the caller sets.

/** The element shows `name`, cut so that it fits its own width. Measured on the element itself, in its own font. */
export function fitName(el, name) {
  name = String(name);
  el.textContent = name;
  if (!el.clientWidth || fits(el)) return name; // not laid out (a hidden panel): nothing to measure against
  const parts = name.split(/([-._/])/); // segments and the separators between them: [s0, "-", s1, "-", s2]
  const n = (parts.length + 1) / 2, last = parts[parts.length - 1], sep = n > 1 ? parts[parts.length - 2] : "";
  const tries = [];
  for (let k = n - 2; k >= 1; k--) tries.push(parts.slice(0, 2 * k).join("") + "…" + sep + last);
  if (n > 1) tries.push("…" + sep + last);
  for (const t of tries) { el.textContent = t; if (fits(el)) return t; }
  // The last segment alone does not fit: it is cut at its end ("…-primar…"); a name of one segment, at its end ("navigat…").
  const head = n > 1 ? "…" + sep : "";
  let lo = 0, hi = last.length - 1;
  while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); el.textContent = head + last.slice(0, mid) + "…"; if (fits(el)) lo = mid; else hi = mid - 1; }
  el.textContent = head + last.slice(0, lo) + "…";
  return el.textContent;
}
// The text's own width against the content box, both as drawn (fractional, zoom included). scrollWidth and clientWidth are whole
// pixels: under the panel's zoom WebKit rounds one up and the other down, so even an empty chip "did not fit" (sre, 2026-12-06).
// The padding and border are scaled by the zoom: drawn width over the computed width, which is fractional too (offsetWidth is not).
function fits(el) {
  const range = document.createRange(); range.selectNodeContents(el);
  const text = range.getBoundingClientRect().width, box = el.getBoundingClientRect(), cs = getComputedStyle(el);
  const edges = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth);
  const laid = parseFloat(cs.width) + (cs.boxSizing === "border-box" ? 0 : edges);
  const scale = laid ? box.width / laid : 1;
  const inner = box.width - scale * edges;
  // Up to 0.5 CSS px over still fits: the advance of the last glyph, not ink, shows no clip (kt-space-md in Gap is 0.13 over;
  // step 2 review D wants it whole). Scaled by the zoom like the padding. qa, 2026-12-06.
  return text <= inner + 0.5 * scale;
}

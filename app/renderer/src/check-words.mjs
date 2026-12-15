// The check's findings in the designer's words (item 7 D; contract-item7-repair.md §1, words: spec-item7-repair.md §2, final,
// ux-designer, 2026-12-07). One row per finding, led by its layer's name and a colon, one sentence, no full stop (W1). Numbers
// follow the number rule, with no unit (V1). A figure read from the system is said only when the check read it (V3). Code
// (classes, properties, values, tags) is never here: it is in Inspect (V10). What is missing is left out (W3).
// The words are this one table: a change of words is a change of CHECK_WORDS only. The page imports it; the model's own lines
// are the server's (REPAIR_SAYS), never these.

/** Each code's words. {layer} is the lead and its colon; the other {names} are filled by checkLine. A function picks a variant. */
export const CHECK_WORDS = {
  // With no figure, each line that says one has a variant without it (W3: no blank word; Canvas's C4, Model's yes, 2026-12-12).
  "overflow-x": (side, list, has) => !side ? `{layer}runs ${has ? "{value} " : ""}past the side of the screen or its list`
    : list ? `{layer}runs ${has ? "{value} " : ""}past the ${side} side of its list` : `{layer}runs ${has ? "{value} " : ""}past the screen’s ${side} edge`,
  clipped: (has) => has ? "{layer}a layer around it cuts off {value} of it" : "{layer}a layer around it cuts part of it off",
  overlap: (has) => has ? "{layer}overlaps {other} by {value}" : "{layer}overlaps {other}",
  "text-cut": (has) => has ? "{layer}its words don't fit and are cut; they need {measured} and have {expected}" : "{layer}its words don't fit and are cut",
  // With no figure (no expected value): "…, but sits away from it" (Canvas's UX, 2026-12-08).
  pinned: (edge, above, diff) => !diff ? `{layer}pinned to the ${edge ? `${edge} of the screen` : "screen's edge"}, but sits away from it`
    : !edge ? "{layer}pinned to the screen's edge, but sits {diff} away from it" : `{layer}pinned to the ${edge} of the screen, but sits {diff} ${above ? "above" : "below"} it`,
  "empty-part": (sized) => sized ? "{layer}has no size of its own, so it's drawn {value} wide" : "{layer}drawn at no size, so it doesn't show",
  // An unknown side: "the screen's edge" (confirmed by Canvas's UX, 2026-12-08), never a side guessed.
  "touches-side": (side, margin) => `{layer}against the screen's ${!side ? "edge" : side === "both" ? "left and right edges" : `${side} edge`}${margin ? ", where {system} keeps a margin of {margin}" : ", with no margin"}`,
  "no-gap": "{layer}touches {other} with no space between them",
  "keypad-foot": (has) => has ? "{layer}this number pad stops {above} short of the screen’s bottom" : "{layer}this number pad stops short of the screen’s bottom",
  "part-text": "{component}: words beside its parts, in none of them",
  "part-tag": "{layer}inside {component} but in none of its parts",
  "part-unmarked": "{layer}not marked as a part of {component}, so it misses the style its preview gives it",
  // A picture, an icon or a video put straight inside a component, outside its parts: it is no layer of its own, so its component
  // leads (Canvas's C2, Model's yes, 2026-12-12). what: "picture", "icon" or "video"; anything else is "a layer" (W3).
  "part-loose": (what) => `{component}: ${{ picture: "a picture", icon: "an icon or drawing", video: "a video" }[what] || "a layer"} straight inside it, in none of its parts`,
  "class-unknown": "{layer}a class {system} doesn’t have",
  "style-element": "Styles written in this screen, not the design system’s",
  "style-colour": "{layer}a colour not from a token",
  "style-size": "{layer}a size not from a token",
  placeholder: "{layer}a placeholder, still to be replaced", // fit.js's placeholder kind (Canvas's C3, Model's yes, 2026-12-12)
  // Reserved, not built (contract conflict 3).
  "part-container": "{component}: not inside the container its preview gives it, so it has none of that container's spacing",
};

const FALLBACK = { other: "another layer", component: "its component", system: "the design system" };
/** A number as a designer reads it: at most 2 decimals, trailing zeros dropped, no unit, never "-0". "" when not a number. */
export const figure = (v) => { const n = Math.round(Number(v) * 100) / 100; return Number.isFinite(n) ? String(Object.is(n, -0) ? 0 : n) : ""; };
const plain = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const upper = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);

/** One finding's row. f: the finding (contract §1: code, component, measured, expected), every measured flat: overflow-x
 *  { value, side, in }, pinned { value, edge }, touches-side { side, radius }, no-gap { gap, axis }, keypad-foot { above }.
 *  layerName, otherName: as the layers panel names them ("" or missing: the lead goes, or "another layer"); system: the system's
 *  name. A side, edge or figure not given takes the general wording, never a guess (W3). "" for a code it does not know. */
export function checkLine(f, { layerName = "", otherName = "", system = "" } = {}) {
  const words = f && Object.hasOwn(CHECK_WORDS, f.code) ? CHECK_WORDS[f.code] : null;
  if (!words) return "";
  const m = f.measured && typeof f.measured === "object" ? f.measured : {}, e = f.expected && typeof f.expected === "object" ? f.expected : null;
  const has = (v) => v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v));
  const side = ["left", "right"].includes(m.side) ? m.side : null, edge = ["top", "bottom"].includes(m.edge) ? m.edge : null;
  let text = words;
  if (typeof words === "function") {
    if (f.code === "overflow-x") text = words(side, m.in === "list", has(m.value));
    else if (f.code === "clipped" || f.code === "overlap") text = words(has(m.value));
    else if (f.code === "keypad-foot") text = words(has(m.above));
    else if (f.code === "part-loose") text = words(["picture", "icon", "video"].includes(m.what) ? m.what : null);
    else if (f.code === "pinned") text = words(edge, (Number(m.value) > Number(e?.value)) === (edge === "bottom"), has(m.value) && has(e?.value));
    else if (f.code === "empty-part") text = words(Number(m.value) >= 1);
    else if (f.code === "text-cut") text = words(has(m.value) && has(e?.value));
    else if (f.code === "touches-side") text = words(["left", "right", "both"].includes(m.side) ? m.side : null, !!e && has(e.margin) && Number(e.margin) > 0);
  }
  const layer = plain(layerName), values = {
    layer: layer ? `${layer}: ` : "", other: plain(otherName) || FALLBACK.other, component: plain(f.component) || FALLBACK.component, system: plain(system) || FALLBACK.system,
    value: figure(m.value), measured: figure(m.value), expected: figure(e?.value), diff: figure(Math.abs(Number(m.value) - Number(e?.value))),
    margin: figure(e?.margin), above: figure(m.above),
  };
  // One pass: what a name holds ("Xin chào {name}") is never read as a placeholder. A lead given by name, a layer's or a
  // component's, keeps it as written ("iOS switch"); only a fallback lead ("its component") or no lead starts with a capital
  // (Canvas's C5, Model's yes, 2026-12-12).
  const line = text.replace(/\{(\w+)\}/g, (all, k) => (Object.hasOwn(values, k) ? values[k] : ""));
  const named = (layer && text.startsWith("{layer}")) || (plain(f.component) && text.startsWith("{component}"));
  return named ? line : upper(line);
}

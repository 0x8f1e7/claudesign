// A component's variants made by hand in the file (canvas-free-variants-spec.md §4; owner, 2026-12-19, Q-V2 by hand, Q-A).
// The set lives on the frames in design.bake, never in a screen (D6): the main has variants { property, value }, each variant
// frame variant { of: the main's file, value } (the server's shape, dev-server.mjs, fc2b9f7). The values' order is the frames'
// order in the file, the main first. Pure: it reads the frame entries it is given and writes nothing.

export const PROPERTY = "Variant", DEFAULT = "Default";
export const SET_WORDS = {
  empty: "A variant needs a name.",
  long: "A variant needs a name of up to 40 characters.", // the server's words, said by the page first (F6, V11)
  property: "A property needs a name.", // the Property field's own refusal, read as the Value field's (§4.4 gives none)
  propertyLong: "A property needs a name of up to 40 characters.", // ux's words: said by the page; the server's refusal is a backstop (V11)
  componentTip: (name) => `Rename it on ${name}’s main frame.`, // a variant frame's plain-text Component (F7), ux's words
  hasVariants: "Delete its variants first, or detach its instances.",
  taken: (value) => `Another variant is already called “${value}”.`,
  // ux's words (§4.5), its one-instance form read the same way.
  backToDefault: (n, name, value) => `${n} ${n === 1 ? "instance" : "instances"} of ${name} now ${n === 1 ? "shows" : "show"} “${value}”.`,
};
const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);

/** The set of the component named `name`, read as Design's chooser reads a system's props (spec §3.2), or null when it has none:
 *  { name, baker: true, main, props: [{ name, type: "enum", options: [{ value, frame }] }] }. frames: every frame entry of the
 *  file, in its order. */
export function setOf(frames, name) {
  const main = frames.find((f) => f.component === name && isObj(f.variants));
  if (!main) return null;
  const options = [{ value: main.variants.value, frame: main.file }, ...frames.filter((f) => f !== main && isObj(f.variant) && f.variant.of === main.file).map((f) => ({ value: f.variant.value, frame: f.file }))];
  return { name, baker: true, main: main.file, props: [{ name: main.variants.property, type: "enum", options }] };
}
/** What a frame is in a set: { main, component, set, value } for a component's frame or one of its variant frames (set null and
 *  value null for a main with no variants yet), else null. */
export function placeIn(frames, file) {
  const f = frames.find((x) => x.file === file);
  if (!f) return null;
  const main = f.component ? f : isObj(f.variant) ? frames.find((x) => x.file === f.variant.of && x.component) : null;
  if (!main) return null;
  const set = setOf(frames, main.component);
  return { main: main.file, component: main.component, set, value: set ? (f === main ? main.variants.value : f.variant.value) : null };
}
/** The option an instance shows for its data-bk-variant (attr; null when it has none): the one of that value, else the default.
 *  gone: it names a value the set no longer has. */
export function shownOption(set, attr) {
  const options = set.props[0].options, found = attr == null ? null : options.find((o) => o.value === attr);
  return { option: found || options[0], gone: attr != null && !found };
}
/** The value Add variant gives: "Variant 2", "Variant 3"…, the first number free in the set. */
export function nextValue(set) {
  const taken = new Set((set?.props[0].options || []).map((o) => o.value));
  let n = 2;
  while (taken.has(`${PROPERTY} ${n}`)) n++;
  return `${PROPERTY} ${n}`;
}
/** A variant frame's name: "{Component} · {value}". The main keeps its own. */
export const frameName = (component, value) => `${component} · ${value}`;
/** Why a value can't be given to `own` (a frame's file) in its set: the words, "" when it can, null when it is unchanged (nothing
 *  is written, V11). Trimmed as the server trims it; its 40-character cap is the server's to say. */
export function valueWhy(set, value, own) {
  const v = String(value ?? "").trim();
  if (!v) return SET_WORDS.empty;
  if ([...v].length > 40) return SET_WORDS.long; // characters, as the server counts them
  const options = set?.props[0].options || [], mine = options.find((o) => o.frame === own);
  if (mine && mine.value === v) return null;
  return options.some((o) => o.frame !== own && o.value === v) ? SET_WORDS.taken(v) : "";
}

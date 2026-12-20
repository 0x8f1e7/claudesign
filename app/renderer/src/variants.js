// Variants on an instance (canvas-free-variants-spec.md §3, part B; owner, 2026-12-19). A system's variants are what its own
// props file declares (props/<Component>.props.json, read by the props engine; Q-V1: props files only), never guessed from a
// class name (D1). Choosing one writes what its value sets on the instance's own element, as overrides per class, attribute and
// declaration (C23, C24). A chosen variant is not an override Reset lists: the instance is read, for Reset, against its
// component with the chosen variants on its top element (variantBase), so Reset all changes keeps the variant, as Figma does,
// and only the chooser takes it back (C24's sub-line, owner, 2026-12-19, Q-B).
//
// Plain DOM work, no page: Node checks it (app/check-variants-node.mjs).

import { rootOf } from "./instances.js";

const VARIANT = new Set(["enum", "boolean"]);
const j = JSON.stringify;

/** The words (W1, W4). */
/** turned: "on" or "off" for a boolean, which says which way it went (ux, 2026-12-19): “… replaced by turning “fullWidth” on.” */
export const REPLACED = (n, value, turned) => `${n} ${n === 1 ? "change on this instance was" : "changes on this instance were"} replaced by ${turned ? `turning “${value}” ${turned}` : `“${value}”`}.`;
/** Several instances in one choice, summed (ux, build ruling 4): n changes on k instances, k of them having lost one (k ≥ 2). */
export const REPLACED_MANY = (n, k, value, turned) => `${n} changes on ${k} instances were replaced by ${turned ? `turning “${value}” ${turned}` : `“${value}”`}.`;
export const NO_MATCH = (prop) => `This instance’s changes match none of ${prop}’s values.`;

/** A component's properties as the chooser lists them: enums and booleans first, then texts, each in the file's order (Figma puts
 *  variant properties above the others). A slot is read only and has no row here. */
export const chooserProps = (node) => [...node.props.filter((p) => VARIANT.has(p.type)), ...node.props.filter((p) => p.type === "text")];

/** Whether writing value to prop changes the element's structure: an option that replaces the content or puts it back, a part
 *  made or taken away. On an instance that is refused (C24): its layers come from its component. A class or an attribute is not. */
export function structural(engine, root, node, prop, value) {
  if (prop.type === "enum") {
    const now = engine.read(root, node)[prop.name], prev = prop.options.find((o) => o.value === now), next = prop.options.find((o) => o.value === value);
    if (!next) return false;
    if (!!next.content !== !!prev?.content) return true;
    for (const key of new Set(prop.options.flatMap((o) => o.ensure || []))) if ((next.ensure || []).includes(key) !== !!engine.find(root, node, key)) return true;
    return false;
  }
  if (prop.type === "text") {
    if (engine.stashed(root, node, prop)) return false; // kept in an attribute while the content is replaced
    if (!engine.textTarget(root, node, prop)) return true; // the part would be made
    return value === "" && !!prop.optional && !!(Array.isArray(prop.at) ? prop.at[0] : prop.at); // the part would be taken away
  }
  return false;
}

/** The instance's chosen values: its enums (null where none agrees with its markup) and booleans. */
export function variantValues(engine, root, node) {
  const all = engine.read(root, node);
  return Object.fromEntries(node.props.filter((p) => VARIANT.has(p.type)).map((p) => [p.name, all[p.name]]));
}

/** A copy of a component's body with the chosen values written on its top element: what an instance is read against for Reset.
 *  A value equal to the component's, none (null), a read-only property or one that would change structure is left as the
 *  component has it. The body given is never written (C8). Without one top element or a node of the props file, the copy is the
 *  component as it is. */
export function variantBase(engine, body, values) {
  const copy = body.cloneNode(true), top = rootOf(copy), found = top && engine.nodeFor(top);
  if (!found || found.root !== top) return copy;
  const node = found.node, mine = engine.read(top, node);
  for (const p of node.props) {
    const v = values?.[p.name];
    if (!VARIANT.has(p.type) || p.readOnly || v == null || v === mine[p.name] || engine.locked(top, node, p) || structural(engine, top, node, p, v)) continue;
    engine.write(top, node, p.name, v);
  }
  return copy;
}

/** An instance's overrides as one entry per change: a declaration, a class added or taken away, an attribute, a text. */
function entries(o) {
  const out = new Map();
  for (const [k, e] of Object.entries(o || {})) {
    if (!e || typeof e !== "object") continue;
    if (e.lines) out.set(`${k}|text`, j(e.lines)); else if (e.text != null) out.set(`${k}|text`, j(e.text));
    for (const [n, v] of Object.entries(e.style || {})) out.set(`${k}|style|${n}`, j(v));
    for (const [n, v] of Object.entries(e.attrs || {})) out.set(`${k}|attr|${n}`, j(v));
    for (const c of e.classes?.add || []) out.set(`${k}|+${c}`, "");
    for (const c of e.classes?.remove || []) out.set(`${k}|-${c}`, "");
  }
  return out;
}
/** How many of the instance's own changes a choice replaced: those in before that after no longer has as they were. */
export function droppedBy(before, after) {
  const a = entries(after);
  return [...entries(before)].filter(([k, v]) => a.get(k) !== v).length;
}

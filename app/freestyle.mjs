// What a file with no design system is told. A file whose design system has components is told
// exactly what it was told before, byte for byte: these apply only where hasParts is false.

/** Whether a profile has components: a design system to build from. Plain HTML has none. */
export const hasParts = async (profile) => ((await Promise.resolve(profile?.info?.()).catch(() => null))?.components || []).length > 0;

// Whole lines left out (matched by their start), then words replaced, in order.
const DROP = [
  "- If a design system's components are given below, plan with them, not around them.",
  "- The design system's guidelines on layout and content, if given below, outrank your habits:",
  "- Where the brief and a component's reference disagree on what a component or template holds,",
  "- If the plan names a template for this screen (in <build> or <planned>), the screen is that template:",
  "- If the reference material below shows a design system's components, build with them",
  "- Build with the design system's components and templates",
  "- If the plan names a template for a state, that state is that template;",
  "- Where the brief and the design system disagree on what a template or component holds",
];
const SWAP = [
  ["A file is a flow: screens, each in one or more states, each state one HTML page built from a design system.", "A file is a flow: screens, each in one or more states, each state one HTML page."],
  ["You are given the file's brief (if it has one), the design system's components, the components made in this file", "You are given the file's brief (if it has one), the components made in this file"],
  ["it has its own size and holds anything built from the design system: an idea", "it has its own size and holds anything: an idea"],
  ["That model has the design system's full references and each screen's markup; you have the components by name, with what each is for, and the screens' outlines.", "That model has each screen's markup; you have the screens' outlines."],
  ["- add: a new screen, or a new state of an existing screen, built from the design system.", "- add: a new screen, or a new state of an existing screen."],
  ["- frame: a new frame on the page, built from the design system.", "- frame: a new frame on the page."],
  ["make its root the element the design system's shell or guidelines name for a screen, not the empty element you were given.", "make its root one element at least as tall as the screen, not the empty element you were given."],
  ["a planner, who saw each screen's outline but not the design system's references or the markup,", "a planner, who saw each screen's outline but not the markup,"],
  ["- A <step> was written for this request, by a planner who did not have the design system's references; you have them. What a step gives as the designer's decision is decided: carry it out and do not ask about it. Where a step disagrees with a template or a rule of the design system on something the designer did not decide, or leaves a small thing open, the design system wins: follow its template and rules, make the choice a designer of this system would make, keep the screen's own content, and say in that screen's note what you chose and why.",
   "- A <step> was written for this request, by a planner who did not see the markup; you have it. What a step gives as the designer's decision is decided: carry it out and do not ask about it. Where a step leaves a small thing open, make the choice that fits the file's other screens, keep the screen's own content, and say in that screen's note what you chose and why."],
  ["<alone>This instruction was written by a planner for one step of a larger request, and the planner did not have the design system's references; you do. What the instruction gives as the designer's decision is decided: carry it out and do not ask about it. Where the instruction disagrees with a template or a rule of the design system on something the designer did not decide, or leaves a small thing open, the design system wins: follow its template and rules, make the choice a designer of this system would make, keep the screen's own content, and say in summary what you chose and why.",
   "<alone>This instruction was written by a planner for one step of a larger request, and the planner did not see the markup; you do. What the instruction gives as the designer's decision is decided: carry it out and do not ask about it. Where it leaves a small thing open, make the choice that fits the file's other screens, keep the screen's own content, and say in summary what you chose and why."],
  ["- You cannot open image files. Take icons from the design system's own files; for a photo or logo you were not given, leave a labelled placeholder box.", "- You cannot open image files. Draw icons as inline SVG; for a photo or logo you were not given, leave a labelled placeholder box."],
  ["- A design system's component keeps its own element: a button stays a <button>, never an <a> dressed as one. Do not link the screens to each other.", "- A button stays a <button>, never an <a> dressed as one. Do not link the screens to each other."],
  ["A design system's component keeps its own element: a button stays a <button>, never an <a> dressed as one.", "A button stays a <button>, never an <a> dressed as one."],
];

/** text as a file with no design system is told it. Every DROP and SWAP is text Baker's own prompts hold; one that no longer
 *  matches changes nothing (check-freestyle-node.mjs finds each in its prompt). */
export function freeText(text) {
  let out = String(text).split("\n").filter((l) => !DROP.some((d) => l.startsWith(d))).join("\n");
  for (const [was, now] of SWAP) out = out.split(was).join(now);
  return out;
}
export const FREE_DROP = DROP, FREE_SWAP = SWAP;

/** The planner's answer schema as a file with no design system is given it (the coordinator, 2026-12-26, part of item 6): only the
 *  descriptions of an action's template and components change; fields, types and required stay. components says empty, not the
 *  file's own components, because the server keeps only names of the system's components there. */
export const FREE_TEMPLATE = "Empty: this file has no templates.", FREE_COMPONENTS = "Empty: this file has no design system.";
export function freeFileSchema(schema) {
  const out = JSON.parse(JSON.stringify(schema)), p = out?.properties?.actions?.items?.properties;
  if (p?.template) p.template.description = FREE_TEMPLATE;
  if (p?.components) p.components.description = FREE_COMPONENTS;
  return out;
}

// The examples of an empty chat and of the start page (canvas-chat-queue-marker-ux.md §2.9; owner, 2026-12-26). A press puts an example's
// words in the box. While the box holds words of the designer's own they are off with the reason, so a press never writes over them.
// Files, pages and answers added are not words: they stay, and the example joins them. Every set of examples is made here.
export const CLEAR_FIRST = "Clear the box to use an example.";
const texts = new Set(); // every example's words: standing in a box unchanged, they are not the designer's, and another example takes their place
const shown = new WeakMap(); // a box → its examples' row, as last drawn
const heard = new WeakSet(); // the boxes that paint their examples as they are typed in

const ownWords = (field) => !!field.value.trim() && !texts.has(field.value);
/** The examples of a box as it stands now: aria-disabled, never disabled, so the keyboard stays on one and its reason shows in WebKit
 *  too (F7); its title is its description for a screen reader. For a box whose words changed with no key: sent, or another file's. */
export function paintExamples(field) {
  const off = ownWords(field);
  for (const b of shown.get(field)?.children || []) {
    if (off) { b.setAttribute("aria-disabled", "true"); b.title = CLEAR_FIRST; } else { b.removeAttribute("aria-disabled"); b.removeAttribute("title"); }
  }
}
/** A row of examples for a box. list: [label, words] each, or the words alone where they are the label. after: what follows a press, in
 *  place of the keyboard going to the box. The box is read again at the press, so letters still being composed (Telex) count. */
export function examples(h, field, list, after = () => field.focus()) {
  const row = h("div", { class: "starters" }, ...list.map((x) => {
    const [label, words] = typeof x === "string" ? [x, x] : x; texts.add(words);
    return h("button", { type: "button", class: "starter", onclick: () => {
      if (ownWords(field)) return paintExamples(field);
      field.value = words; field.dispatchEvent(new Event("input")); after();
    } }, label);
  }));
  shown.set(field, row);
  if (!heard.has(field)) { heard.add(field); field.addEventListener("input", () => paintExamples(field)); }
  paintExamples(field);
  return row;
}

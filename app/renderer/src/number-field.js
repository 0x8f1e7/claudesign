// The Design panel's number fields under the hand: a press
// selects the whole value as it is released, unless it drew a range (3 px or more); a second press places the caret; Tab selects.
// A dimmed value (in force, not set here) is real text while its field has the keyboard, so “16” can be edited into “16+4”; left
// as it was it is dimmed again and nothing is written. All on the panel, not in each field, so every redraw's new fields have it.

/** The fields that hold a number, and a colour's hex: input → { name, read }: its name in words, and how one layer reads what is
 *  typed (a hex takes no sum; a drawn frame's size has no read, it reads its own). */
export const numberFields = new WeakMap();
const lent = new WeakMap(); // input → the dimmed value it has as text for now
const THRESHOLD = 3; // px, as the canvas's drags
/** A dimmed value left as it was, or emptied: there is nothing to write or to take away (V11). */
export const leftDimmed = (input) => lent.has(input) && ["", lent.get(input)].includes(input.value.trim());

export function watchNumbers(panel, win = window) {
  const doc = win.document, takes = (t) => numberFields.has(t) && !t.readOnly && !t.disabled;
  let press = null, away = null; // the press that gives a field the keyboard; the field that had it as the window was left
  win.addEventListener("mousedown", (e) => { press = takes(e.target) && doc.activeElement !== e.target ? { input: e.target, x: e.clientX, y: e.clientY, menu: e.button !== 0 || e.ctrlKey } : null; }, true);
  win.addEventListener("mouseup", (e) => {
    const p = press; press = null;
    if (!p || p.menu || doc.activeElement !== p.input || Math.hypot(e.clientX - p.x, e.clientY - p.y) >= THRESHOLD) return;
    e.preventDefault(); // else the browser puts the caret where it was released
    p.input.select();
  }, true);
  panel.addEventListener("focusin", (e) => {
    const input = e.target, back = away === input; away = null;
    if (!takes(input) || back) return; // back to the window: as it was left
    if (!input.value && input.placeholder) { lent.set(input, input.placeholder); input.value = input.placeholder; }
    if (press?.input !== input) input.select(); // by a key, or by its label or its glyph
  });
  panel.addEventListener("focusout", (e) => {
    const input = e.target;
    if (!numberFields.has(input)) return;
    if (doc.activeElement === input) { away = input; return; } // the window is left, not the field: the page still has it as the active one
    if (leftDimmed(input)) { input.value = ""; lent.delete(input); }
  });
}

// One dropdown for the whole of Baker's own interface. A <select> stays what it is (its value, its change event, its
// label, its look as a field), but pressing it opens Baker's menu, the same one a right click opens, and not the list the
// system draws, which looks like another application. Screens on the canvas are separate documents: they are not touched.
//
// Keys: on the field, Enter, Space, the arrows, ⌥↓ ⌥↑ and F4 open the list; a letter does nothing. In the list, arrows, Home and End move, a letter jumps
// to the next option that starts with it, Enter or Space chooses, Esc or Tab closes and leaves the focus on the field.
// In the side panel a second Esc leaves the field, so the canvas has the keys again (ux spec, 2026-12-05).
//
// A field that is only a dropdown (Baker's .fld with a select and no text input: Stroke style, Text style, On tap…) is the
// dropdown as a whole: a press on its lead, its padding or its chevron opens it, not only a press on the words.

import { viewRect } from "./view-rect.js";

export function initSelects({ h, icon }) {
  let menu = null, owner = null, at = null; // at: the open menu's field, and where it was when the menu was put against it
  const close = (back = false) => { menu?.remove(); menu = at = null; const was = owner; owner = null; was?.removeAttribute("aria-expanded"); if (back) was?.focus(); };
  const choose = (select, option) => {
    close(true);
    // The same option again is no change, but for one that acts each time it is chosen (data-again: Gap's Auto turns off).
    if (select.value === option.value && select.selectedIndex === option.index && option.dataset.again == null) return;
    select.selectedIndex = option.index;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  function open(select) {
    close();
    const options = [...select.options].filter((o) => !o.hidden);
    if (!options.length) return;
    owner = select; select.setAttribute("aria-expanded", "true");
    const rows = [];
    let group = null;
    // An <hr> in the select is a hairline in the menu, where it stands (2026-12-04). An option may say more in the menu than
    // the closed field does (data-menu: "Fixed width" for "Fixed"), and carry a hint on the right in the menu's quiet colour
    // (data-hint: a font token's family), as a shortcut sits in Baker's other menus. Its title is the row's.
    for (const o of select.querySelectorAll("option, hr")) {
      if (o.localName === "hr") { if (rows.length && rows.at(-1).localName !== "hr") rows.push(h("hr", { role: "separator" })); continue; }
      if (o.hidden) continue;
      const g = o.parentElement?.localName === "optgroup" ? o.parentElement : null;
      if (g && g !== group) rows.push(h("div", { class: "group", role: "presentation" }, g.label));
      group = g;
      rows.push(h("button", { type: "button", role: "option", "aria-selected": String(o.selected), disabled: o.disabled, title: o.title || false, "data-index": String(o.index), onclick: () => choose(select, o) },
        h("span", {}, o.dataset.menu || o.label || o.textContent), o.dataset.hint ? h("kbd", {}, o.dataset.hint) : null, o.selected ? icon("check", { size: 14 }) : null));
    }
    if (rows.at(-1)?.localName === "hr") rows.pop();
    menu = h("div", { class: "menu select-menu", role: "listbox", "aria-label": select.getAttribute("aria-label") || select.title || "Options" }, ...rows);
    // Inside an open dialog the menu must be in it: a dialog is drawn above everything outside it.
    (select.closest("dialog[open]") || document.body).append(menu);
    // Where the menu is put may be scaled (a dialog takes the interface's zoom) and may place it from its own corner (a
    // dialog is a box of its own for what is fixed inside it): the menu measures that place first, then is set in it, so it
    // opens under its field wherever the field is. Everything below is in the window's pixels until it is written.
    // (Its opening animation scales it: held off while it is measured, then played.)
    menu.style.animation = "none"; menu.style.left = menu.style.top = "0px"; Object.assign(menu.style, { boxSizing: "border-box", width: "100px", minWidth: "0", maxWidth: "none" }); // exactly 100 of its own pixels
    const origin = viewRect(menu), scale = origin.width / 100 || 1;
    Object.assign(menu.style, { boxSizing: "", width: "", minWidth: "", maxWidth: "" });
    const css = (px) => px / scale + "px";
    // The field is what it opens from: in the Design panel a select is one part of a field (W's Fixed / Hug / Fill sits
    // beside its number), and the menu goes 4px under the whole field, as wide as it.
    // In a field it is exactly the field's width, edge to edge, and a row too long for it ends in "…" with its whole text in
    // its title; the hint on its right (a size, a font's family) stays whole (ux review of item 3, 2026-12-08, L6 and V2).
    // A select on its own (the chat's model and effort, the top bar) is at least 160 px and as wide as what it lists.
    const field = select.closest(".fld") || select, r = viewRect(field);
    at = { field, x: r.left, y: r.top };
    if (field === select) menu.style.minWidth = css(Math.max(160, Math.round(r.width)));
    else { const w = css(Math.round(r.width)); Object.assign(menu.style, { boxSizing: "border-box", width: w, minWidth: w, maxWidth: w }); }
    if (field !== select) for (const b of menu.querySelectorAll("button[role=option]")) {
      const words = b.querySelector(":scope > span");
      if (words && words.scrollWidth > words.clientWidth + 0.5) b.title = b.title ? `${words.textContent}\n${b.title}` : words.textContent;
    }
    const m = viewRect(menu), below = innerHeight - r.bottom - 8, above = r.top - 8;
    const up = m.height > below && above > below;
    const room = Math.max(120, Math.min(420, up ? above : below));
    menu.style.maxHeight = css(room);
    const height = Math.min(m.height, room);
    menu.style.left = css(Math.max(4, Math.min(r.left, innerWidth - m.width - 4)) - origin.left);
    menu.style.top = css((up ? r.top - height - 4 : r.bottom + 4) - origin.top);
    menu.style.animation = "";
    const items = [...menu.querySelectorAll("button:not(:disabled)")], now = items.find((b) => b.getAttribute("aria-selected") === "true") || items[0];
    now?.focus({ preventScroll: true }); now?.scrollIntoView({ block: "nearest" });
    let typed = "", typedAt = 0;
    menu.addEventListener("keydown", (e) => {
      const at = items.indexOf(document.activeElement);
      const go = (i) => { e.preventDefault(); items[Math.max(0, Math.min(items.length - 1, i))]?.focus(); };
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(true); }
      if (e.key === "Tab") { e.preventDefault(); return close(true); }
      if (e.key === "ArrowDown") return go(at + 1);
      if (e.key === "ArrowUp") return go(at - 1);
      if (e.key === "Home") return go(0);
      if (e.key === "End") return go(items.length - 1);
      if (e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey) {
        typed = Date.now() - typedAt > 700 ? e.key : typed + e.key; typedAt = Date.now();
        const hit = items.find((b, i) => i > (typed.length === 1 ? at : at - 1) && b.textContent.toLowerCase().startsWith(typed.toLowerCase())) || items.find((b) => b.textContent.toLowerCase().startsWith(typed.toLowerCase()));
        if (hit) { e.preventDefault(); hit.focus(); }
      }
    });
  }
  const own = (t) => { const s = t?.closest?.("select"); return s && !s.multiple && !s.disabled && s.size <= 1 ? s : null; };
  /** The select a press on a field that is only a dropdown stands for; not a press on a button in it (Detach, Choose token).
   *  A hidden input (an effect's, that a chosen token is written through) is no value to type: the field is still a dropdown.
   *  A bound field's value is its chip: a press on its lead reaches the chip, which opens the token list (ux review of step 3). */
  const fieldOf = (t) => { const f = t?.closest?.(".fld"); return f && !f.querySelector(":scope > .chip, input:not([hidden])") && !t.closest("button") ? own(f.querySelector("select")) : null; };
  // The press that would open the system's list opens Baker's instead. The field takes the focus where it is: scrolled
  // into view, its scroller's scroll would close the menu it is opening (a field partly out of view opened only on the
  // second press).
  document.addEventListener("mousedown", (e) => {
    const select = e.button === 0 ? own(e.target) || fieldOf(e.target) : null;
    if (select) { e.preventDefault(); if (owner === select) return close(true); select.focus({ preventScroll: true }); return open(select); }
    if (menu && !menu.contains(e.target)) close();
  }, true);
  // The field's label would give its select the focus on the click that follows the press, out of the menu just opened.
  document.addEventListener("click", (e) => { if (e.button === 0 && !own(e.target) && fieldOf(e.target)) e.preventDefault(); }, true);
  document.addEventListener("keydown", (e) => {
    const select = own(e.target);
    if (!select || e.metaKey || e.ctrlKey) return;
    // ⌥↓ and ⌥↑ open the system's list in Chrome and WebKit: Baker's instead (F4). Any other ⌥ key is left to the page.
    if (e.altKey) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(select); } return; }
    if (["Enter", " ", "ArrowDown", "ArrowUp", "F4"].includes(e.key)) { e.preventDefault(); open(select); }
    else if (e.key === "Escape" && !menu && select.closest("#right")) { e.preventDefault(); select.blur(); }
    // A letter on the closed field changes nothing (F3, F4): the browser's own type-ahead would choose an option and write it
    //. The field has the keyboard, so it is no canvas key either (C5).
    else if ([...e.key].length === 1) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  addEventListener("blur", () => close());
  addEventListener("resize", () => close());
  // A scroll closes the menu when it moves the field the menu stands against, and only then (L6): the chat on its way to its newest
  // message, or any other list beside the field, leaves it open. A field no longer drawn has moved too.
  document.addEventListener("scroll", (e) => {
    if (!menu || menu.contains(e.target) || !at) return;
    const r = viewRect(at.field);
    if (!at.field.isConnected || Math.abs(r.left - at.x) >= 1 || Math.abs(r.top - at.y) >= 1) close();
  }, true);
  return { close };
}

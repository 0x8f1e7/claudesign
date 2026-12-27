// A menu that opens from a chip: the start page's “+”, folder and design system chips, and the one model and effort menu
// (model-menu.js) wherever it stands. Baker's own .menu (F4), radius 8 with rows of 4, at least 220 px wide: wider than a short
// chip, a named departure from L6 shared with Canvas (shell-start-empty-folders-spec.md, “Conflicts” 4). It opens 4 px under its
// chip, or 4 px over it where the composer sits low (up), or on the other side when that has the room, and stays inside the window.
//
// Keys and closing follow F3: ↑↓, Home and End move, Enter or Space chooses, Esc, Tab or a press outside closes, and the focus goes
// back to the chip. A row whose act answers "keep" leaves the menu open and drawn again from rows(), the pressed row keeping the
// focus: the model menu keeps it open after a model, the named departure from F3 (coordinator, 2026-12-26).
//
// Rows: { heading } a small grey title; { divider: true } a hairline; { room } empty room of that height in px, so nothing below
// it moves (L1); { key, text, sub, note, checked, disabled, title, act } a row, checked when `checked` is true (a radio row when
// `checked` is a boolean), its note grey at its end, its sub a grey line under it.

import { viewRect } from "./view-rect.js";

let open = null; // the one menu open: { el, anchor, close }

/** Opens the menu of `anchor`, or closes it when it is the one open (a second press on the chip). → { close, redraw } or null. */
export function openChipMenu({ h, icon }, anchor, { label, rows, up = false, end = false, onClose } = {}) {
  if (open?.anchor === anchor) { open.close(true); return null; }
  open?.close(false);
  const el = h("div", { class: "menu chip-menu", role: "menu", "aria-label": label || anchor.getAttribute("aria-label") || "Options" });
  const draw = (focusKey) => {
    el.replaceChildren(...rows().map((r) => {
      if (r.heading) return h("div", { class: "group", role: "presentation" }, r.heading);
      if (r.divider) return h("hr", { role: "separator" });
      if (r.room != null) return h("div", { class: "room", "aria-hidden": "true", style: `height:${r.room}px` });
      const radio = typeof r.checked === "boolean";
      return h("button", { type: "button", role: radio ? "menuitemradio" : "menuitem", ...(radio && { "aria-checked": String(r.checked) }), disabled: !!r.disabled, title: r.title || false, "data-key": r.key || r.text,
        ...(r.sub && { class: "two" }), onclick: () => choose(r) },
        h("span", { class: "check", "aria-hidden": "true" }, r.checked ? icon("check", { size: 14 }) : null),
        h("span", { class: "words" }, h("span", { class: "text" }, r.text), r.sub ? h("span", { class: "sub" }, r.sub) : null),
        r.note ? h("span", { class: "note" }, r.note) : null);
    }));
    const items = buttons(), now = items.find((b) => b.dataset.key === focusKey) || items.find((b) => b.getAttribute("aria-checked") === "true") || items[0];
    now?.focus({ preventScroll: true });
  };
  const buttons = () => [...el.querySelectorAll("button:not(:disabled)")];
  const choose = (r) => {
    if (r.disabled) return;
    const kept = r.act?.() === "keep";
    if (kept && el.isConnected) draw(r.key || r.text); else close(true);
  };
  const close = (back) => {
    if (open?.el !== el) return;
    open = null; el.remove(); anchor.setAttribute("aria-expanded", "false");
    document.removeEventListener("mousedown", outside, true); removeEventListener("blur", away); removeEventListener("resize", away);
    if (back) anchor.focus();
    onClose?.();
  };
  const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(false); };
  const away = () => close(false);
  el.addEventListener("keydown", (e) => {
    const items = buttons(), at = items.indexOf(document.activeElement), go = (i) => { e.preventDefault(); items[Math.max(0, Math.min(items.length - 1, i))]?.focus(); };
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return close(true); }
    if (e.key === "Tab") { e.preventDefault(); return close(true); }
    if (e.key === "ArrowDown") return go(at + 1);
    if (e.key === "ArrowUp") return go(at < 0 ? items.length - 1 : at - 1);
    if (e.key === "Home") return go(0);
    if (e.key === "End") return go(items.length - 1);
  });
  open = { el, anchor, close };
  anchor.setAttribute("aria-expanded", "true");
  // Inside an open dialog the menu is in it: a dialog is drawn above everything outside it. Placed as select.js places its menu:
  // measured in its own pixels first (the interface may be zoomed), then set against the chip.
  (anchor.closest("dialog[open]") || document.body).append(el);
  draw();
  el.style.animation = "none"; el.style.left = el.style.top = "0px"; Object.assign(el.style, { boxSizing: "border-box", width: "100px", minWidth: "0", maxWidth: "none" });
  const origin = viewRect(el), scale = origin.width / 100 || 1;
  Object.assign(el.style, { boxSizing: "", width: "", minWidth: "", maxWidth: "" });
  const css = (px) => px / scale + "px", r = viewRect(anchor), m = viewRect(el);
  const left = Math.max(4, Math.min(end ? r.right - m.width : r.left, innerWidth - m.width - 4));
  // On the side asked for (under, or over with up), or on the other side when it doesn't fit there and the other has more room,
  // as select.js does. A menu taller than its side's room scrolls in it, 4 px from the chip either way: it is never moved over
  // its own chip to stay in the window (L6; check-s4-dashboard's P2 found the start page's model menu there at 1024 × 700).
  const below = innerHeight - r.bottom - 8, above = r.top - 8;
  const over = up ? !(m.height > above && below > above) : m.height > below && above > below;
  const room = Math.max(120, over ? above : below), height = Math.min(m.height, room);
  if (m.height > room) el.style.maxHeight = css(room);
  const top = over ? r.top - height - 4 : r.bottom + 4;
  el.style.left = css(left - origin.left); el.style.top = css(top - origin.top);
  el.style.transformOrigin = `${end ? "right" : "left"} ${over ? "bottom" : "top"}`;
  if (m.height > room && el.contains(document.activeElement)) document.activeElement.scrollIntoView({ block: "nearest" }); // the chosen row, in view
  el.style.animation = "";
  document.addEventListener("mousedown", outside, true); addEventListener("blur", away); addEventListener("resize", away);
  return { close: (back = false) => close(back), redraw: () => draw(document.activeElement?.dataset?.key) };
}

/** A chip: its words, then a 16 px chevron. A press, Enter or Space opens its menu (a button does both). */
export function chip({ h, icon }, { id, label, title, onOpen }) {
  const words = h("span", { class: "words" });
  const el = h("button", { type: "button", class: "menu-chip", id, "aria-haspopup": "menu", "aria-expanded": "false", "aria-label": label || false, title: title || false, onclick: () => onOpen(el) }, words, icon("chevron-down", { size: 16 }));
  return { el, say: (text, name) => { words.textContent = text; if (name) el.setAttribute("aria-label", name); } };
}

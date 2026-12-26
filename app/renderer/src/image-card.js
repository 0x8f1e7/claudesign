// A picture's Fill: how a picture is read from the markup, and the card its Image row opens, beside the Design panel in the
// colour picker's place and on its surface. The card knows no layer and no edit: it asks what to show (view) and says what was chosen;
// the page writes it, one undo step each. Opening it writes nothing (C8), and it never asks for an address outside Baker (M4).

import { bareToAsset } from "./picture-path.mjs";
import { placeCard } from "./color-picker.js";

export const IMAGE_WORDS = {
  row: "Image", mixed: "Mixed", size: "Image size", replace: "Replace…", replacing: "Replacing…", from: (system) => `From ${system || "the design system"}`,
  named: (alt) => `Fill: image${alt ? `, ${alt}` : ""}`,
  lost: "This picture can’t be found.", remote: "This picture is from the internet, so Claudesign doesn’t show it.", css: "This picture is set in CSS. Inspect has it.",
  gone: "The layer is gone, so its picture wasn’t replaced.",
};
/** How a picture fills its box, in Figma's words. The last two are only read: shown while they are in force, never offered. */
export const IMAGE_SIZES = [["cover", "Fill"], ["contain", "Fit"], ["fill", "Stretched"], ["none", "Own size"]];

const first = (srcset) => (srcset || "").trim().split(/\s+/)[0].replace(/,+$/, "");
/** The address an <img> has, as written: its src, else the first of its srcset, else of its <picture>'s first source. */
export const srcOf = (img) => (img.getAttribute("src") || "").trim() || first(img.getAttribute("srcset")) || (img.parentElement?.localName === "picture" ? first(img.parentElement.querySelector("source")?.getAttribute("srcset")) : "");
/** The first picture a background-image draws, or "": a gradient is none. */
export const cssPicture = (value) => { const m = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/i.exec(value || ""); return m ? (m[1] ?? m[2] ?? m[3] ?? "") : ""; };
/** An address as Baker may ask for it: { src } when it is Baker's own, as a frame resolves it (against the root), else { why }: "remote",
 *  never asked for, or "lost". remote: the page's own rule for an address of another place (remoteAddress). */
export function pictureAddress(raw, remote, origin) {
  if (!raw) return { why: "lost" };
  if (remote(raw)) return { why: "remote" };
  if (/^(data:image\/|blob:)/i.test(raw)) return { src: raw };
  let u; try { u = new URL(bareToAsset(raw), `${origin}/`); } catch { return { why: "lost" }; }
  return u.origin === origin && !u.pathname.startsWith("/api/") ? { src: u.pathname + u.search } : { why: "lost" }; // no picture is kept under /api/
}
/** Which of the four a picture is drawn as. fit: its object-fit in force; w, h: its content box; own: its own size, null while not known. */
export function pictureMode(fit, w, h, own) {
  if (fit === "cover" || fit === "contain" || fit === "none") return fit;
  if (!own?.w || !own.h || !(w > 0) || !(h > 0)) return fit === "scale-down" ? "contain" : "cover"; // nothing says it is stretched
  if (fit === "scale-down") return own.w <= w && own.h <= h ? "none" : "contain";
  return Math.abs((w * own.h) / own.w - h) <= 1 || Math.abs((h * own.w) / own.h - w) <= 1 ? "cover" : "fill";
}

/** What Baker's page knows of a picture: { state: "wait" | "ok" | "lost", w, h }. Asked for once an address (Baker's own only); moved()
 *  is told when the answer comes. One that wasn't found is asked for again after a while: its file may have come back. */
export function pictureLooks(win = window) {
  const kept = new Map();
  const ask = (src, p) => {
    const img = new win.Image();
    const done = (state) => { const was = p.state, wait = p.wait; Object.assign(p, { state, at: Date.now(), w: state === "ok" ? img.naturalWidth : 0, h: state === "ok" ? img.naturalHeight : 0, wait: null }); if (was !== state) for (const f of wait) f(); };
    p.wait = new Set(); img.onload = () => done("ok"); img.onerror = () => done("lost"); img.src = src;
  };
  return (src, moved = null) => {
    let p = kept.get(src);
    if (!p) { if (kept.size > 200) kept.clear(); kept.set(src, (p = { state: "wait", w: 0, h: 0, at: 0, wait: null })); ask(src, p); }
    else if (p.state === "lost" && !p.wait && Date.now() - p.at > 3000) ask(src, p);
    if (moved) p.wait?.add(moved);
    return p;
  };
}

/** The card. One is open at a time. deps: h, icon, whileBusy, accept (the file kinds the chooser offers). */
export function imageCard({ h, icon, whileBusy, accept }, win = window) {
  let now = null; // the open card's state and parts

  /** opts: { key, byPointer: opened by a mouse press; anchor(): the row, found again after each redraw; side(): the panel; view(): what to show now, { src, line, size, sizes,
   *  images: [{ name, url }], note, from, off }; onSize(value); onReplace(file) → a promise; onImage(image); onUndo(redo); onClose(focusBack) }
   *  size: the one in force, null when several pictures differ; sizes: those in force; off: why Replace… can't be used. */
  function open(opts) {
    close();
    const st = (now = { ...opts, images: null });
    const size = h("select", { "aria-label": IMAGE_WORDS.size, onchange: () => { if (size.value) st.onSize(size.value); } });
    const shown = h("div", { class: "ic-shown" }), line = h("p", { class: "cp-empty" });
    const file = h("input", { type: "file", accept: accept(), hidden: true, tabindex: "-1", "aria-hidden": "true", onchange: () => { const f = file.files[0]; file.value = ""; if (f) whileBusy(replace, () => st.onReplace(f), IMAGE_WORDS.replacing); } });
    const replace = h("button", { type: "button", class: "ic-replace", onclick: () => { if (replace.getAttribute("aria-busy") !== "true") file.click(); } }, IMAGE_WORDS.replace);
    const from = h("div", { class: "ic-from" });
    const card = h("div", { class: "color-picker image-card", role: "dialog", tabindex: "-1", "aria-label": IMAGE_WORDS.row }, // tabindex: WebKit gives a pressed button no focus, so the card takes it, and Esc, Tab and ⌘Z stay the card's
      h("header", {}, h("b", {}, IMAGE_WORDS.row), h("span", { class: "spacer" }), h("button", { type: "button", class: "ico", "aria-label": "Close", title: "Close", onclick: () => close("button") }, icon("close", { size: 12 }))),
      h("div", { class: "cp-body" }, h("label", { class: "fld pick" }, size), shown, line, replace, file, from));
    st.host = h("div", { class: "pin-pop color-pop" }, card); st.card = card;
    win.document.body.append(st.host);

    const body = shown.parentElement;
    st.draw = () => {
      const was = `${line.hidden}|${!!st.images?.length}`, v = st.view(), sizes = [...(v.size ? [] : [""]), ...IMAGE_SIZES.map(([k]) => k).filter((k) => /^co/.test(k) || v.sizes.includes(k))], names = Object.fromEntries(IMAGE_SIZES);
      if (st.sizes !== sizes.join()) { st.sizes = sizes.join(); size.replaceChildren(...sizes.map((k) => h("option", { value: k, hidden: !k, disabled: !k }, k ? names[k] : IMAGE_WORDS.mixed))); }
      size.value = v.size || "";
      size.classList.toggle("mixed", !v.size);
      if (st.src !== v.src) { st.src = v.src; shown.classList.toggle("miss", !v.src); shown.replaceChildren(v.src ? h("img", { src: v.src, alt: "" }) : icon("image", { size: 24 })); }
      line.hidden = !v.line; line.textContent = v.line || "";
      replace.disabled = !!v.off; replace.title = v.off || "";
      if (st.images !== v.images) {
        st.images = v.images; from.hidden = !v.images.length;
        from.replaceChildren(h("p", {}, IMAGE_WORDS.from(v.from)), h("div", { class: "asset-grid", "data-kind": "image" }, ...v.images.map((x) => h("button", { type: "button", title: x.name, "aria-label": x.name, onclick: () => st.onImage(x) }, h("img", { src: x.url, alt: "" })))), v.note ? h("p", { class: "ic-note" }, v.note) : "");
      }
      // Placed again only when it grew or shrank: a choice made in it never moves it under the pointer (L1), nor its scroll (L5).
      if (!st.scale || was !== `${line.hidden}|${!!v.images.length}`) { const at = body.scrollTop; placeCard(st); body.scrollTop = at; }
    };

    card.addEventListener("keydown", (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.code === "KeyZ") { e.preventDefault(); e.stopPropagation(); const undo = st.onUndo; close(); return undo(e.shiftKey); } // as the colour picker
      if (!mod || !/^(Key[SEKR]|Backslash)$/.test(e.code)) e.stopPropagation(); // the card has the keyboard: ⌫ and the like are not the canvas's (C5)
      if (e.key === "Escape") { e.preventDefault(); return close("escape"); }
      if (e.key === "Tab") { // the focus goes round inside the card
        const all = [...card.querySelectorAll("button, select")].filter((x) => !x.disabled && x.offsetParent), i = all.indexOf(win.document.activeElement);
        e.preventDefault(); all[e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i === all.length - 1 ? 0 : i + 1)]?.focus();
      }
    });
    // Its dropdown has the keyboard from the start, and shows it only after a key (F2), as the dialogs do.
    card.dataset.ring = st.byPointer ? "off" : "key";
    card.addEventListener("keydown", () => { card.dataset.ring = "key"; }, true);
    card.addEventListener("pointerdown", () => { card.dataset.ring = "off"; }, true);
    st.draw();
    size.focus({ preventScroll: true });
  }
  function close(how = null) {
    const st = now;
    if (!st) return;
    now = null;
    const had = st.host.contains(win.document.activeElement);
    st.host.remove();
    st.onClose(!!how || had);
  }
  win.addEventListener("resize", () => now && placeCard(now));
  // A press outside closes it, and still does what it does; not one on its own row, which toggles it, nor on the menu it opened.
  win.addEventListener("pointerdown", (e) => { const t = e.target; if (now && !now.host.contains(t) && !t.closest?.(".select-menu") && !now.anchor()?.contains(t)) close(); }, true);
  return { open, close, update: () => now?.draw(), isOpen: () => !!now, key: () => now?.key };
}

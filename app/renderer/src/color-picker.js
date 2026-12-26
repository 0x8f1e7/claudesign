// Baker's own colour picker. A popover beside the Design panel: Custom (saturation and brightness, hue, opacity, the colour typed as
// Hex, RGB or HSL) and Tokens (the design system's colours). It knows no layer and no edit: it is given a colour and the
// tokens, and says what was chosen as CSS, while it moves (preview) and once it is settled (commit). The page decides what
// a commit writes and makes one undo step of all of them.
//
// Spelled as Baker writes a colour: #rrggbb when opaque, rgba() with the alpha to 4 decimals when see-through, var(--x) for a
// token, color-mix(in srgb, var(--x) N%, transparent) for a token made see-through.

import { viewRect } from "./view-rect.js";

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
/** The panel's number rule: at most 2 decimals, trailing zeros dropped. */
const dec = (n) => String(Math.round(n * 100) / 100);
const hex2 = (n) => n.toString(16).padStart(2, "0");
const hexOf = ([r, g, b]) => (hex2(r) + hex2(g) + hex2(b)).toUpperCase();
function hsvToRgb(h, s, v) { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)].map((x) => Math.round(x * 255)); }
function rgbToHsv([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) { h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, max ? d / max : 0, max];
}
function hslToRgb(h, s, l) { const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)].map((x) => Math.round(x * 255)); }
function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  const [h] = rgbToHsv([r * 255, g * 255, b * 255]);
  return [h, d ? d / (1 - Math.abs(2 * l - 1)) : 0, l];
}
/** A colour as Baker writes it: #rrggbb, or rgba(r, g, b, a) when see-through. */
export const cssColor = (rgb, a) => (a >= 1 ? `#${hexOf(rgb).toLowerCase()}` : `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${Number(a.toFixed(4))})`);
/** A token, at an opacity. */
export const cssToken = (name, a) => (a >= 1 ? `var(${name})` : `color-mix(in srgb, var(${name}) ${dec(a * 100)}%, transparent)`);
/** "#rrggbb" or "rgba(r, g, b, a)" (the canvas's spelling) → { rgb, a }, or null. */
export function parseColor(v) {
  let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(String(v || "").trim());
  if (m) return { rgb: m.slice(1, 4).map((x) => parseInt(x, 16)), a: 1 };
  m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/i.exec(String(v || "").trim());
  return m ? { rgb: m.slice(1, 4).map((x) => clamp(Math.round(Number(x)), 0, 255)), a: m[4] == null ? 1 : clamp(Number(m[4]), 0, 1) } : null;
}
/** Hex as typed: 3, 6 or 8 digits, with "#" or not. → { rgb, a } or null. */
function typedHex(text) {
  let t = String(text).trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(t)) t = t.replace(/./g, "$&$&");
  if (!/^([0-9a-f]{6}|[0-9a-f]{8})$/i.test(t)) return null;
  return { rgb: [0, 2, 4].map((i) => parseInt(t.slice(i, i + 2), 16)), a: t.length === 8 ? parseInt(t.slice(6), 16) / 255 : null };
}
/** A number as typed, "87,5" or "87.5%" → 87.5, or null. */
const typedNum = (text) => { const m = /^\s*(-?\d*(?:[.,]\d*)?)\s*(%|°)?\s*$/.exec(String(text)); return m && m[1] && m[1] !== "-" && m[1] !== "." ? Number(m[1].replace(",", ".")) : null; };

// ── Placement (spec: Figma's place, left of the panel at the row's height; else under the row, else over it; always 8px inside the
// window). In the window's pixels, written in the host's, which is not scaled. The Image card stands there too (image-card.js).
/** st: { anchor(): the row, side(): the panel, host, card, scale: kept here once measured }. */
export function placeCard(st) {
  const { host, card } = st, anchor = st.anchor(), side = st.side();
  if (!anchor) return;
  card.style.maxHeight = "";
  // Its size from layout, not from its rect: the opening animation scales it for a moment. The scale of the interface
  // (zoom) is measured once, before that animation starts.
  if (!st.scale) { card.style.animation = "none"; st.scale = viewRect(card).width / card.offsetWidth || 1; card.style.animation = ""; }
  const a = viewRect(anchor), sr = side ? viewRect(side) : null, scale = st.scale, W = card.offsetWidth * scale, H = Math.min((card.offsetHeight + 1) * scale, innerHeight - 16); // its height may be a fraction more than offsetHeight says
  card.style.maxHeight = `${(innerHeight - 16) / scale}px`;
  let left, top, origin;
  if (sr && sr.left - 8 - W >= 8) { left = sr.left - 8 - W; top = a.top; origin = "top right"; }
  else {
    left = a.right - W; origin = "top left";
    top = a.bottom + 4 + H <= innerHeight - 8 ? a.bottom + 4 : a.top - 4 - H >= 8 ? a.top - 4 - H : a.bottom + 4;
  }
  left = clamp(left, 8, innerWidth - W - 8); top = clamp(top, 8, innerHeight - H - 8);
  host.style.left = `${left}px`; host.style.top = `${top}px`;
  card.style.transformOrigin = origin;
}

/** The picker. One is open at a time. `deps`: h, icon, store, notify. */
export function colorPicker({ h, icon, store, notify }) {
  let now = null; // the open picker's state and parts

  /** Open beside `anchor()` (the colour row's field, found again by the page after each redraw), left of `side`.
   *  opts: { title, color: { rgb, a }, token, tokens: [[name, { rgb, a }, usage]], tab, onPreview(css), onCommit(css), onClose(), onUndo(redo) }
   *  tab: "tokens" when it is opened from the row's token chip or its Choose token (2026-12-05); else Tokens for a token, Custom for a colour. */
  function open(opts) {
    close();
    const [h0, s0, v0] = rgbToHsv(opts.color.rgb);
    const st = (now = { ...opts, hsv: [h0, s0, v0], a: opts.color.a, token: opts.token || null, pending: null, timer: 0, tab: opts.tab || (opts.token ? "tokens" : "custom"), query: "" });
    const model = () => (["hex", "rgb", "hsl"].includes(store.get("baker.colorModel", "hex")) ? store.get("baker.colorModel", "hex") : "hex");

    // ── Parts
    const tabBtn = (id, label) => h("button", { type: "button", role: "tab", id: `cp-tab-${id}`, "aria-controls": `cp-${id}`, onclick: () => showTab(id, true),
      onkeydown: (e) => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); showTab(id === "custom" ? "tokens" : "custom", true); } } }, label);
    const tabs = h("div", { class: "cp-tabs", role: "tablist", "aria-label": "Colour" }, tabBtn("custom", "Custom"), tabBtn("tokens", "Tokens"));
    const head = h("header", {}, tabs, h("span", { class: "spacer" }), h("button", { type: "button", class: "ico", "aria-label": "Close", title: "Close", onclick: () => close("button") }, icon("close", { size: 12 })));

    const handle = h("span", { class: "cp-handle" });
    const area = h("div", { class: "cp-area", role: "slider", tabindex: "0", "aria-label": "Saturation and brightness" }, handle);
    const hueThumb = h("span", { class: "cp-handle" }), alphaThumb = h("span", { class: "cp-handle" });
    const hue = h("div", { class: "cp-strip cp-hue", role: "slider", tabindex: "0", "aria-label": "Hue", "aria-valuemin": "0", "aria-valuemax": "360" }, hueThumb);
    const alpha = h("div", { class: "cp-strip cp-alpha", role: "slider", tabindex: "0", "aria-label": "Opacity", "aria-valuemin": "0", "aria-valuemax": "100" }, h("i"), alphaThumb);
    // The engine's eyedropper (Chrome's EyeDropper API); WebKit, so the Mac app, has none, and shows no button.
    const dropper = "EyeDropper" in window ? h("button", { type: "button", class: "ico cp-dropper", "aria-label": "Pick a colour from the screen", title: "Pick a colour from the screen (I)", onclick: () => pickFromScreen() }, icon("eyedropper", { size: 16 })) : null;
    const modelSel = h("select", { "aria-label": "Colour model", onchange: (e) => { store.set("baker.colorModel", e.target.value); drawValues(); } },
      h("option", { value: "hex" }, "Hex"), h("option", { value: "rgb" }, "RGB"), h("option", { value: "hsl" }, "HSL"));
    const valueBox = h("div", { class: "fld cp-value" });
    const opacityIn = h("input", { type: "text", class: "cp-opacity-in", "aria-label": "Opacity", spellcheck: "false" });
    const custom = h("div", { class: "cp-body", id: "cp-custom", role: "tabpanel", "aria-labelledby": "cp-tab-custom" }, area,
      h("div", { class: "cp-sliders" }, dropper, h("div", { class: "cp-strips" }, hue, alpha)),
      h("div", { class: "cp-values" }, h("label", { class: "fld pick cp-model" }, modelSel), valueBox, h("label", { class: "fld cp-opacity" }, opacityIn)));
    const search = h("input", { type: "text", "aria-label": "Search tokens", placeholder: "Search tokens", spellcheck: "false", oninput: (e) => { st.query = e.target.value; drawTokens(); } });
    const list = h("div", { class: "cp-list", role: "listbox", "aria-label": "Colour tokens" });
    const tokensPane = h("div", { class: "cp-body", id: "cp-tokens", role: "tabpanel", "aria-labelledby": "cp-tab-tokens" });
    const card = h("div", { class: "color-picker", role: "dialog", "aria-label": opts.title }, head, custom, tokensPane);
    const host = h("div", { class: "pin-pop color-pop" }, card);
    st.host = host; st.card = card;
    document.body.append(host);

    // ── Drawing
    const rgbNow = () => hsvToRgb(...st.hsv);
    function drawCustom() {
      const [hh, s, v] = st.hsv, rgb = rgbNow(), css = `rgb(${rgb.join(", ")})`;
      area.style.setProperty("--hue", `hsl(${hh} 100% 50%)`);
      handle.style.cssText = `left: ${s * 100}%; top: ${(1 - v) * 100}%; background: ${css}`;
      hueThumb.style.cssText = `left: ${(hh / 360) * 100}%; background: hsl(${hh} 100% 50%)`;
      alpha.style.setProperty("--c", css);
      alphaThumb.style.cssText = `left: ${st.a * 100}%; background: linear-gradient(${cssColor(rgb, st.a)}, ${cssColor(rgb, st.a)}), var(--checker)`;
      area.setAttribute("aria-valuetext", `Saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`);
      hue.setAttribute("aria-valuenow", String(Math.round(hh))); hue.setAttribute("aria-valuetext", `${Math.round(hh)}°`);
      alpha.setAttribute("aria-valuenow", String(Math.round(st.a * 100))); alpha.setAttribute("aria-valuetext", `${dec(st.a * 100)}%`);
      drawValues();
    }
    /** One value field; `shown` is what it says now, so Esc can put it back and an unchanged blur writes nothing. */
    const valueIn = (label, shown, apply, cls = "") => {
      const input = h("input", { type: "text", class: cls, "aria-label": label, value: shown, spellcheck: "false", "data-shown": shown,
        onchange: (e) => { if (e.target.value.trim() === shown) return; if (apply(e.target.value) === false) e.target.value = shown; } });
      return input;
    };
    function drawValues() {
      const rgb = rgbNow(), m = model();
      modelSel.value = m;
      const focused = document.activeElement && valueBox.contains(document.activeElement) ? [...valueBox.querySelectorAll("input")].indexOf(document.activeElement) : -1;
      if (m === "hex") valueBox.replaceChildren(valueIn("Hex", hexOf(rgb), (t) => { const c = typedHex(t); if (!c) return bad(t, "a hex colour"); setRgb(c.rgb, c.a ?? st.a); }, "cp-hex"));
      else {
        const parts = m === "rgb" ? rgb.map(String) : (() => { const [hh, s, l] = rgbToHsl(rgb); return [String(Math.round(hh)), String(Math.round(s * 100)), String(Math.round(l * 100))]; })();
        const names = m === "rgb" ? ["Red", "Green", "Blue"] : ["Hue", "Saturation", "Lightness"], max = m === "rgb" ? [255, 255, 255] : [360, 100, 100];
        const kids = [];
        parts.forEach((p, i) => {
          if (i) kids.push(h("span", { class: "sep" }));
          kids.push(valueIn(names[i], p, (t) => {
            const n = typedNum(t);
            if (n == null) return bad(t, "a number");
            const next = parts.map(Number); next[i] = clamp(n, 0, max[i]);
            if (m === "rgb") setRgb(next.map(Math.round), st.a);
            else { st.hsv = rgbToHsv(hslToRgb(next[0], next[1] / 100, next[2] / 100)); st.hsv[0] = next[0] % 360; changed(); }
          }));
        });
        valueBox.replaceChildren(...kids);
      }
      const shownA = `${dec(st.a * 100)}%`;
      opacityIn.value = opacityIn.dataset.shown = shownA;
      if (focused >= 0) valueBox.querySelectorAll("input")[focused]?.focus();
    }
    opacityIn.addEventListener("change", () => {
      const shown = opacityIn.dataset.shown;
      if (opacityIn.value.trim() === shown) return;
      const n = typedNum(opacityIn.value);
      if (n == null) { bad(opacityIn.value, "a number"); opacityIn.value = shown; return; }
      st.a = clamp(n, 0, 100) / 100; changed();
    });
    const bad = (t, what) => { if (String(t).trim()) notify(`“${String(t).trim()}” is not ${what}; nothing was changed.`); return false; };

    function drawTokens() {
      const all = st.tokens || [];
      if (!all.length) { tokensPane.replaceChildren(h("p", { class: "cp-empty" }, "This design system has no colour tokens.")); return; }
      if (!tokensPane.contains(search)) tokensPane.replaceChildren(h("label", { class: "fld cp-search" }, h("span", { class: "lead" }, icon("search", { size: 12 })), search), list);
      const q = st.query.trim().toLowerCase().replace(/^--/, "").replace(/^#/, "");
      const hits = all.filter(([name, c]) => !q || name.toLowerCase().replace(/^--/, "").includes(q) || hexOf(c.rgb).toLowerCase().includes(q));
      if (!hits.length) return list.replaceChildren(h("p", { class: "cp-empty" }, `No token matches “${st.query.trim()}”.`));
      list.replaceChildren(...hits.map(([name, c, usage]) => {
        const on = name === st.token, swatch = cssColor(c.rgb, c.a);
        return h("div", { class: "cp-row", role: "option", tabindex: "-1", "aria-selected": String(on), "data-token": name, title: usage || false, onclick: () => chooseToken(name, c) },
          h("span", { class: "cp-sw", style: `--o: #${hexOf(c.rgb)}; --c: ${swatch}` }), h("span", { class: "name" }, name.replace(/^--/, "")), h("span", { class: "hex" }, hexOf(c.rgb)), h("span", { class: "tick" }, on ? icon("check", { size: 14 }) : null));
      }));
    }
    function showTab(id, focus = false) {
      st.tab = id;
      for (const [b, pane] of [[tabs.children[0], custom], [tabs.children[1], tokensPane]]) {
        const on = (b === tabs.children[0]) === (id === "custom");
        b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; pane.hidden = !on;
      }
      if (id === "tokens") drawTokens();
      if (focus) (id === "custom" ? area : tokensPane.querySelector("input") || tokensPane).focus({ preventScroll: true });
      place();
    }

    // ── Changes
    function setRgb(rgb, a) { const hsv = rgbToHsv(rgb); if (hsv[1] === 0 || hsv[2] === 0) hsv[0] = st.hsv[0]; if (hsv[2] === 0) hsv[1] = st.hsv[1]; st.hsv = hsv; st.a = clamp(a, 0, 1); changed(); }
    /** A settled change (typed, chosen): written now. */
    function changed() { st.token = null; drawCustom(); commit(cssColor(rgbNow(), st.a)); }
    /** A moving change (a drag, an arrow key): drawn on the screen at once, at most once a frame, written when it settles. */
    let frame = 0;
    function moving(settleIn = 0) {
      st.token = null; drawCustom();
      st.pending = cssColor(rgbNow(), st.a);
      if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (st.pending && now === st) st.onPreview(st.pending); });
      clearTimeout(st.timer);
      if (settleIn) st.timer = setTimeout(flush, settleIn);
    }
    function commit(css) { clearTimeout(st.timer); st.pending = null; st.onCommit(css); }
    function flush() { if (st.pending) commit(st.pending); }
    function chooseToken(name, c) {
      st.token = name;
      const [hh, s, v] = rgbToHsv(c.rgb);
      st.hsv = [s && v ? hh : st.hsv[0], v ? s : st.hsv[1], v];
      drawCustom(); drawTokens();
      commit(cssToken(name, st.a));
      list.querySelector(`[data-token="${CSS.escape(name)}"]`)?.focus({ preventScroll: true });
    }
    async function pickFromScreen() {
      if (!("EyeDropper" in window)) return;
      try { const r = await new window.EyeDropper().open(); const c = typedHex(r.sRGBHex) || parseColor(r.sRGBHex); if (c && now === st) setRgb(c.rgb, st.a); } catch { /* Esc: nothing changes */ }
    }

    // ── Dragging the area and the strips
    const drag = (el, at) => el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault(); el.focus({ preventScroll: true }); el.setPointerCapture(e.pointerId);
      const move = (ev) => { const r = el.getBoundingClientRect(); at(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)); moving(); };
      const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); flush(); };
      el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
      move(e);
    });
    drag(area, (x, y) => { st.hsv = [st.hsv[0], x, 1 - y]; });
    drag(hue, (x) => { st.hsv = [Math.min(359.99, x * 360), st.hsv[1], st.hsv[2]]; });
    drag(alpha, (x) => { st.a = Math.round(x * 100) / 100; });
    // Arrow keys on them: by 1, Shift 10. Written a moment after the last press, as one change.
    const keys = (el, step) => el.addEventListener("keydown", (e) => {
      const by = e.shiftKey ? 10 : 1, d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key];
      if (!d) return;
      e.preventDefault(); step(d[0], d[1]); moving(400);
    });
    keys(area, (dx, dy) => { st.hsv = [st.hsv[0], clamp(st.hsv[1] + dx / 100, 0, 1), clamp(st.hsv[2] + dy / 100, 0, 1)]; });
    keys(hue, (dx, dy) => { st.hsv = [clamp(st.hsv[0] + (dx || dy), 0, 359.99), st.hsv[1], st.hsv[2]]; });
    keys(alpha, (dx, dy) => { st.a = clamp(Math.round(st.a * 100 + (dx || dy)) / 100, 0, 1); });

    // ── Keys of the picker as a whole
    card.addEventListener("keydown", (e) => {
      const t = e.target, typing = t.localName === "input";
      if ((e.metaKey || e.ctrlKey) && e.code === "KeyZ") { e.preventDefault(); e.stopPropagation(); const redo = e.shiftKey, undo = st.onUndo; close(); return undo(redo); }
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        if (typing && t.dataset.shown != null && t.value !== t.dataset.shown) { t.value = t.dataset.shown; return; } // the first Esc ends the edit
        if (typing && t === search && search.value) { search.value = st.query = ""; return drawTokens(); }
        return close("escape");
      }
      if (e.key === "Enter" && typing) { e.preventDefault(); if (t.dataset.shown != null && t.value !== t.dataset.shown) t.dispatchEvent(new Event("change")); return; } // written, and the picker stays
      if (e.key === "Tab") { // the focus goes round inside the picker
        const all = [...card.querySelectorAll("button, input, select, [tabindex='0'], .cp-row[tabindex]")].filter((x) => !x.disabled && x.offsetParent && x.tabIndex >= 0);
        const i = all.indexOf(document.activeElement), next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i === all.length - 1 ? 0 : i + 1);
        e.preventDefault(); all[next]?.focus(); return;
      }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "i" || e.key === "I") && dropper) { e.preventDefault(); return void pickFromScreen(); }
      // The token list: ↓ from the search to the first row; ↑ ↓ Home End move; Enter chooses; typing goes back to the search.
      const rows = [...list.querySelectorAll(".cp-row")];
      if (t === search && e.key === "ArrowDown" && rows.length) { e.preventDefault(); return rows[0].focus(); }
      if (t.classList?.contains("cp-row")) {
        const i = rows.indexOf(t), go = (n) => { e.preventDefault(); rows[clamp(n, 0, rows.length - 1)].focus(); };
        if (e.key === "ArrowDown") return go(i + 1);
        if (e.key === "ArrowUp") return i === 0 ? (e.preventDefault(), search.focus()) : go(i - 1);
        if (e.key === "Home") return go(0);
        if (e.key === "End") return go(rows.length - 1);
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); return t.click(); }
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) search.focus(); // the key then types into it
      }
    });

    /** Where it stands: placeCard, above. */
    function place() { if (now === st) placeCard(st); }
    st.place = place; st.drawTokens = drawTokens; st.showTab = showTab;
    showTab(st.tab);
    drawCustom();
    place();
    showTab(st.tab, true);
    return api;
  }

  /** Close: what was moving is written first. `how`: "escape" puts the focus back on the swatch. */
  function close(how = null) {
    const st = now;
    if (!st) return;
    clearTimeout(st.timer);
    if (st.pending) { const css = st.pending; st.pending = null; st.onCommit(css); }
    now = null;
    const hadFocus = st.host.contains(document.activeElement);
    st.host.remove();
    st.onClose(how === "escape" || how === "button" || hadFocus);
  }
  /** The page drew the panel again: the row's tokens and the token in use may have changed. */
  function update({ token, tokens }) {
    if (!now) return;
    now.tokens = tokens;
    if (token !== undefined && !now.pending) now.token = token;
    if (now.tab !== "tokens") return;
    const on = document.activeElement?.dataset?.token; // the row with the focus keeps it
    now.drawTokens();
    if (on) now.card.querySelector(`.cp-row[data-token="${CSS.escape(on)}"]`)?.focus({ preventScroll: true });
  }
  const api = { open, close, update, isOpen: () => !!now, key: () => now?.key, place: () => now?.place?.(), tab: () => now?.tab, showTab: (id) => now?.showTab(id, true) };
  addEventListener("resize", () => now?.place?.());
  // A press outside closes it, and still does what it does (selects on the canvas, opens a field). Not a press on its own
  // swatch, token chip or Choose token, which toggle it, nor on a menu it opened (the colour model's).
  addEventListener("pointerdown", (e) => {
    const t = e.target;
    if (!now || now.host.contains(t) || t.closest?.(".select-menu") || t.closest?.(".swatch, .chip, .choose") && now.anchor()?.contains(t)) return;
    close();
  }, true);
  return api;
}

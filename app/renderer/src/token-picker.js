// Baker's token list, for a field of the Design panel that takes a token other than a colour. The colour picker's card without its tabs: a search, then the design system's tokens for that property, each
// with its value here, the one bound ticked. It knows no layer and no edit: it says which token was chosen, and the page
// writes it (one undo step) and puts the keyboard on the field's chip. Colours keep their own picker's Tokens tab.
//
// Keys, as the colour picker's list: ↓ from the search to the first row; ↑ ↓ Home End move; typing goes back to the search;
// Enter or a press chooses; Esc clears the search, else closes and gives the keyboard back to what opened it. A press
// outside closes it and changes nothing.

import { viewRect } from "./view-rect.js";
import { fitName } from "./token-name.js";

const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

/** The list. One is open at a time. `deps`: h, icon. */
export function tokenPicker({ h, icon }) {
  let now = null;
  let shut = null; // the key of the list the last press closed: an opener that is drawn on the canvas doesn't open it again with it

  /** opts: { key, what: the property in words ("corner radius"), tokens: [[name, shown, title]], current: "--x" or null,
   *  anchor(): the field, found again after each redraw; side(): the panel; opener(): what opened it;
   *  spot(): in place of the field and the panel, a point of the window it opens at (a handle on the canvas): { x (its middle), top, bottom,
   *  over (above it first) }, or null once it has none; keeps(e): a press outside that
   *  leaves it open, as it is; onChoose(name); onClose(focusBack) } */
  function open(opts) {
    close();
    const st = (now = { ...opts, query: "" });
    const search = h("input", { type: "text", "aria-label": "Search tokens", placeholder: "Search tokens", spellcheck: "false", oninput: (e) => { st.query = e.target.value; draw(); } });
    const list = h("div", { class: "cp-list", role: "listbox", "aria-label": `Tokens for ${opts.what}` });
    const head = h("header", {}, h("span", { class: "tp-title" }, "Tokens"), h("span", { class: "spacer" }),
      h("button", { type: "button", class: "ico", "aria-label": "Close", title: "Close", onclick: () => close("button") }, icon("close", { size: 12 })));
    const body = h("div", { class: "cp-body" });
    const card = h("div", { class: "color-picker token-picker", role: "dialog", "aria-label": `Tokens for ${opts.what}` }, head, body);
    const host = h("div", { class: "pin-pop color-pop" }, card);
    st.host = host; st.card = card;
    document.body.append(host);

    function draw() {
      const all = st.tokens || [];
      if (!all.length) return body.replaceChildren(h("p", { class: "cp-empty" }, `This design system has no tokens for ${st.what}.`));
      if (!body.contains(search)) body.replaceChildren(h("label", { class: "fld cp-search" }, h("span", { class: "lead" }, icon("search", { size: 12 })), search), list);
      const q = st.query.trim().toLowerCase().replace(/^(var\(\s*)?--/, "");
      const hits = all.filter(([name, shown]) => !q || name.toLowerCase().replace(/^--/, "").includes(q) || String(shown).toLowerCase() === q);
      if (!hits.length) return list.replaceChildren(h("p", { class: "cp-empty" }, `No token matches “${st.query.trim()}”.`));
      list.replaceChildren(...hits.map(([name, shown, title]) => {
        const on = name === st.current, short = name.replace(/^--/, "");
        return h("div", { class: "cp-row", role: "option", tabindex: "-1", "aria-selected": String(on), "data-token": name, title: title || short, onclick: () => choose(name) },
          h("span", { class: "name", "data-name": short }, short), shown ? h("span", { class: "val" }, shown) : null, h("span", { class: "tick" }, on ? icon("check", { size: 14 }) : null));
      }));
      for (const n of list.querySelectorAll(".name")) fitName(n, n.dataset.name); // cut in the middle, as a chip is
    }
    function choose(name) {
      if (now !== st) return;
      const same = name === st.current;
      close(same ? "escape" : "chosen"); // the token already bound: nothing is written, the keyboard goes back
      if (!same) st.onChoose(name);
    }

    card.addEventListener("keydown", (e) => {
      const t = e.target, rows = [...list.querySelectorAll(".cp-row")];
      if (e.key === "Escape") {
        e.preventDefault(); e.stopPropagation();
        if (t === search && search.value) { search.value = st.query = ""; return draw(); }
        return close("escape");
      }
      if (e.key === "Tab") { // the keyboard goes round inside the card
        const all = [...card.querySelectorAll("button, input, .cp-row")].filter((x) => !x.disabled && x.offsetParent);
        const i = all.indexOf(document.activeElement), next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : (i === all.length - 1 ? 0 : i + 1);
        e.preventDefault(); return all[next]?.focus();
      }
      if (t === search && e.key === "ArrowDown" && rows.length) { e.preventDefault(); return rows[0].focus(); }
      if (t === search && e.key === "Enter") { e.preventDefault(); if (rows.length === 1) choose(rows[0].dataset.token); return; } // one hit: Enter takes it
      if (t.classList?.contains("cp-row")) {
        const i = rows.indexOf(t), go = (n) => { e.preventDefault(); rows[clamp(n, 0, rows.length - 1)].focus(); };
        if (e.key === "ArrowDown") return go(i + 1);
        if (e.key === "ArrowUp") return i === 0 ? (e.preventDefault(), search.focus()) : go(i - 1);
        if (e.key === "Home") return go(0);
        if (e.key === "End") return go(rows.length - 1);
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); return choose(t.dataset.token); }
        if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) search.focus(); // the key then types into it
      }
    });

    // Placed as the colour picker is: left of the panel at the field's height, 8px from it; else under the field, else over
    // it; always 8px inside the window. In the window's pixels, written in the host's, which is not scaled.
    function place() {
      if (now !== st) return;
      const anchor = st.spot ? null : st.anchor(), side = st.spot ? null : st.side(), spot = st.spot?.();
      if (!anchor && !spot) return close();
      card.style.maxHeight = "";
      if (!st.scale) { card.style.animation = "none"; st.scale = viewRect(card).width / card.offsetWidth || 1; card.style.animation = ""; }
      const a = spot || viewRect(anchor), sr = side ? viewRect(side) : null, scale = st.scale, W = card.offsetWidth * scale, H = Math.min((card.offsetHeight + 1) * scale, innerHeight - 16);
      card.style.maxHeight = `${(innerHeight - 16) / scale}px`;
      let left, top, origin;
      if (spot) { // centred on it, 4px from it: under it, or over it where that is asked first, the other way where there is no room
        const under = a.bottom + 4, above = a.top - 4 - Math.min(card.offsetHeight * scale, H), fits = { under: under + H <= innerHeight - 8, above: above >= 8 }, up = a.over ? fits.above || !fits.under : !fits.under && fits.above;
        left = a.x - W / 2; top = up ? above : under; origin = up ? "bottom center" : "top center";
      } else if (sr && sr.left - 8 - W >= 8) { left = sr.left - 8 - W; top = a.top; origin = "top right"; }
      else {
        left = a.right - W; origin = "top left";
        top = a.bottom + 4 + H <= innerHeight - 8 ? a.bottom + 4 : a.top - 4 - H >= 8 ? a.top - 4 - H : a.bottom + 4;
      }
      left = clamp(left, 8, innerWidth - W - 8); top = clamp(top, 8, innerHeight - H - 8);
      host.style.left = `${left}px`; host.style.top = `${top}px`;
      card.style.transformOrigin = origin;
    }
    st.place = place;
    draw();
    place();
    const on = list.querySelector('.cp-row[aria-selected="true"]');
    on?.scrollIntoView({ block: "nearest" });
    (search.isConnected ? search : card.querySelector(".ico")).focus({ preventScroll: true });
    return api;
  }

  /** Close. `how`: "escape" or "button" give the keyboard back to the opener; "chosen" leaves it to the page. */
  function close(how = null) {
    const st = now;
    if (!st) return;
    now = null;
    st.host.remove();
    st.onClose(how === "escape" || how === "button"); // a press outside: the keyboard goes where the press went
  }
  /** The page drew the panel again: the field is still there, or the list goes. */
  function follow() { if (now && !(now.spot || now.anchor)()) close(); else now?.place?.(); }
  const api = { open, close, follow, isOpen: () => !!now, key: () => now?.key, shut: () => shut };
  addEventListener("resize", () => now?.place?.());
  // A press outside closes it, and still does what it does. Not a press on what opened it, which toggles it.
  addEventListener("pointerdown", (e) => {
    const t = e.target;
    shut = null;
    if (!now || now.host.contains(t) || now.opener?.()?.contains(t) || now.keeps?.(e)) return;
    shut = now.key;
    close();
  }, true);
  return api;
}

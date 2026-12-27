// The one busy state of Baker's controls. Every action that waits on the server or a model goes through whileBusy:
// - at the press, the control is busy (aria-busy only, never disabled or aria-disabled, so it keeps the focus and its ring: F2)
//   and its width is held; a second press does nothing (the press guard below). A field is read-only meanwhile; a select is
//   disabled, the one exception, as nothing else stops a native list from opening;
// - after 180 ms, the delay of the bar under the top bar (styles.css #busy), so a fast answer shows nothing, a 12 px spinner:
//   before the "…ing" label on a text button, in place of the icon on an icon button, over the right end of a field;
// - a spinner once shown stays at least 300 ms (owner, 2026-12-07, an addition to F5), so a borderline answer never flashes;
//   the control stays busy meanwhile, and whileBusy resolves when it ends, so the result shows as the spinner stops;
// - at the end, the control is as it was. What happened (the result, or why not) is said by the action itself, where it was.
// A text button keeps its width: when the spinner and the "…ing" label do not fit in it, the spinner shows alone and the
// label stays its name for a screen reader. An icon button passes its "…ing" label, which is its name while busy: aria-busy is
// not announced reliably (VoiceOver), so the name carries the state (F9); end() puts back the name it had. What is not an element (an icon drawn on the canvas) passes its own
// { busy(), start(), show(), end(), gone()? }.
// The two times are states.css's --busy-after and --busy-min, read once; the numbers here are only for a page without it.

const cssMs = (name, fallback) => { const v = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(name).trim(); const n = parseFloat(v); return Number.isFinite(n) ? (/ms$/.test(v) ? n : /s$/.test(v) ? n * 1000 : n) : fallback; };
export const SHOW_AFTER = cssMs("--busy-after", 180);
export const SHOWN_AT_LEAST = cssMs("--busy-min", 300);
// macOS's default double-click interval, for a view that a redraw may put under the pointer (newflow.js keeps its own copy).
// The chat's Stop doesn't use it: Stop sets aside only the rest of the double click that sent the request, by its click
// count, and stops on any other press at once (app.js, the prompt's submit; 2026-12-19, F6, F7).
export const SECOND_PRESS = 500;
/** Whether a key or a click is the person's own: a real key, a press, or Enter, Space or a screen reader's press on a button (each a real
 *  click). */
export const realPress = (e) => e?.isTrusted === true;
/** Whether a keydown is the chat’s Enter, the one that acts: Enter with no ⇧ that doesn’t end a word being composed. An input method
 *  (macOS’s Telex, VNI) composes until Space or Enter: the keydown that ends the word comes isComposing and does nothing (Chrome),
 *  and the Enter given after the word (WebKit: keyCode 229, isComposing false) acts, once. The prompt and the fields that act on Enter
 *  beside it (the “+” menu’s web and picture fields, the Make card’s) use this one rule (the coordinator, 2026-12-26). */
export const enterActs = (e) => e?.key === "Enter" && !e.shiftKey && !e.isComposing;

// The bar under the top bar (#busy) is the busy state of what has no button (opening a file, ⌘E). The page sets
// body[data-busy] while it waits; the bar shows (body[data-busy-shown]) after the same delay, for at least the same time.
if (typeof document !== "undefined" && document.body) {
  let shownAt = 0, timer = null;
  const body = document.body;
  new MutationObserver(() => {
    clearTimeout(timer); timer = null;
    if (body.hasAttribute("data-busy")) {
      if (!body.hasAttribute("data-busy-shown")) timer = setTimeout(() => { shownAt = performance.now(); body.setAttribute("data-busy-shown", ""); }, SHOW_AFTER);
    } else if (body.hasAttribute("data-busy-shown")) {
      timer = setTimeout(() => { if (!body.hasAttribute("data-busy")) body.removeAttribute("data-busy-shown"); }, Math.max(0, shownAt + SHOWN_AT_LEAST - performance.now()));
    }
  }).observe(body, { attributes: true, attributeFilter: ["data-busy"] });
}

// An SVG, not a bordered box: Chrome snaps a 1.5 px border to 1 px; a stroke stays 1.5, as the canvas ring and the icons (ux review
// of step 5, D). The head is a quarter of the ring (2π × 5.25 = 32.99).
const SVG = "http://www.w3.org/2000/svg";
export const spinner = () => {
  const s = document.createElementNS(SVG, "svg"), ring = (cls) => { const c = document.createElementNS(SVG, "circle"); c.setAttribute("class", cls); c.setAttribute("cx", "6"); c.setAttribute("cy", "6"); c.setAttribute("r", "5.25"); return c; };
  s.setAttribute("class", "spin"); s.setAttribute("viewBox", "0 0 12 12"); s.setAttribute("width", "12"); s.setAttribute("height", "12"); s.setAttribute("aria-hidden", "true");
  const head = ring("head"); head.setAttribute("stroke-dasharray", "8.25 24.74");
  s.append(ring("track"), head);
  return s;
};
const isField = (el) => el.localName === "input" || el.localName === "textarea";

// The press guard, once for the page: a press on a busy control, or inside one, does nothing, whatever its handler checks.
// Enter and Space on a button arrive as a click, so the keyboard is covered. In the capture phase on window, before any
// handler; never pointer-events: none, which would let the press fall through to the card or row under the button.
if (typeof window !== "undefined") {
  window.addEventListener("click", (e) => { if (e.target?.closest?.('[aria-busy="true"]')) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}
const beside = (el) => isField(el) || el.localName === "select"; // the spinner goes after it, not in it
/** An icon button's icon (no word of its own beside it), or null: a text button, a field. */
const iconOf = (el) => {
  if (beside(el)) return null;
  const svg = el.querySelector(":scope > svg.icon, :scope > .icon");
  const text = [...el.childNodes].some((n) => n.nodeType === 3 ? n.data.trim() : n.nodeType === 1 && !n.matches("svg, .icon, .sr, kbd") && n.textContent.trim());
  return !text && svg ? svg : null;
};

/** What busy does to an element, and how it is undone. */
function elementTarget(el, label) {
  let kept = null;
  return {
    busy: () => el.getAttribute("aria-busy") === "true",
    gone: () => !el.isConnected, // drawn again or removed: nothing left to hold
    start() {
      const cs = getComputedStyle(el);
      kept = { width: el.style.width, disabled: el.disabled, readOnly: el.readOnly, ariaLabel: el.getAttribute("aria-label"), kids: null, spin: null };
      el.style.width = cs.width; // held: the row around it does not move
      el.setAttribute("aria-busy", "true"); // busy, and nothing else: disabled and aria-disabled are left as they are (§4)
      // An icon button's "…ing" word is its name from the same moment it is busy, never its idle name while busy (F9). A text
      // button keeps its word as its name until the spinner shows.
      if (label && iconOf(el)) el.setAttribute("aria-label", label);
      if (isField(el)) el.readOnly = true; // a field keeps the keyboard and what was typed
      else if (el.localName === "select") el.disabled = true; // the one exception: a press guard can't stop a native list
    },
    show() {
      if (!el.isConnected) return;
      const spin = (kept.spin = spinner());
      // A field's spinner sits over its right end, out of the flow: the field keeps its width, and nothing beside it moves.
      if (beside(el)) { spin.classList.add("beside"); el.after(spin); Object.assign(spin.style, { left: `${el.offsetLeft + el.offsetWidth - 20}px`, top: `${el.offsetTop + (el.offsetHeight - 12) / 2}px` }); return; }
      // An icon button: the spinner in the icon's place; its "…ing" word, when given, has been its name since start() (Post says
      // "Posting…").
      const svg = iconOf(el);
      if (svg) { svg.replaceWith(spin); kept.svg = svg; return; }
      kept.kids = [...el.childNodes];
      const word = document.createElement("span"); word.className = "busy-label"; word.textContent = label || el.textContent.trim();
      if (!kept.ariaLabel) el.setAttribute("aria-label", word.textContent);
      el.classList.add("busy-text");
      el.replaceChildren(spin, word);
      if (el.scrollWidth > el.clientWidth + 0.5 || word.scrollWidth > word.clientWidth + 0.5) { word.remove(); el.classList.add("busy-only"); } // too narrow for the word: the spinner alone
    },
    end() {
      const k = kept; kept = null;
      if (!k) return;
      if (k.spin?.isConnected && k.svg) k.spin.replaceWith(k.svg);
      else if (k.spin && beside(el)) k.spin.remove();
      else if (k.kids && el.firstChild === k.spin) el.replaceChildren(...k.kids); // unless it was drawn again meanwhile
      el.classList.remove("busy-text", "busy-only");
      if (k.ariaLabel == null) el.removeAttribute("aria-label"); else el.setAttribute("aria-label", k.ariaLabel);
      el.style.width = k.width;
      el.removeAttribute("aria-busy");
      if (isField(el)) el.readOnly = k.readOnly;
      else if (el.localName === "select") el.disabled = k.disabled;
    },
  };
}

/** Several elements busy as one (several cards sent to the Trash at once). */
export const together = (els, label = "") => { const all = els.filter(Boolean).map((el) => elementTarget(el, label)); return { busy: () => all.some((t) => t.busy()), start: () => all.forEach((t) => t.start()), show: () => all.forEach((t) => t.show()), end: () => all.forEach((t) => t.end()), gone: () => all.every((t) => t.gone()) }; };

/** Run work() with target busy. target: an element (a button, a field), or { busy(), start(), show(), end(), gone()? };
 *  label: the "…ing" word a text button shows ("Creating…"). A press while it is busy does nothing (resolves undefined).
 *  Resolves with what work() resolves, once the spinner (if it showed) has been up SHOWN_AT_LEAST; a failure of work() is
 *  passed on, after the control is back. */
export async function whileBusy(target, work, label = "") {
  if (!target) return work();
  const t = typeof Element !== "undefined" && target instanceof Element ? elementTarget(target, label) : target;
  if (t.busy()) return undefined;
  t.start();
  let shownAt = 0;
  const timer = setTimeout(() => { t.show(); shownAt = performance.now(); }, SHOW_AFTER);
  try { return await work(); }
  finally {
    clearTimeout(timer);
    // Held, still busy, until it has been up long enough; at once if the control is no longer there.
    for (let left; shownAt && (left = shownAt + SHOWN_AT_LEAST - performance.now()) > 0 && !t.gone?.();) await new Promise((r) => setTimeout(r, Math.min(left, 50)));
    t.end();
  }
}

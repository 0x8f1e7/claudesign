// The page's catch field (ux ruling (a), 2026-12-20, canvas-ime-window-ruling.md). From the start of a text's editing until its
// screen's frame takes the keyboard, the page holds what is typed (cf14a42). An input method (Telex, VNI, the accent picker,
// dictation) composes only in a focused text field, so a word typed in that window came as raw keys (“Vieejt”). The page focuses
// this field instead (from the press itself when a press opens the text, so a word composed at once after it lands; 2026-12-22): what is composed in it joins the ordered hold as text with no keydown, and the keys pressed in it are held
// as on the page. A composition open when the frame is ready keeps the keyboard here until it ends, so a word is never split
// across the two documents. As in a native text field on macOS (the coordinator, 2026-12-20): a press mid-composition commits
// the word as composed so far (shut(true)); only Esc cancels it, and Esc also ends the editing (esc). The field always ends empty; nothing of it reaches a save, the markup or a model (D3, C8).
// Nothing is drawn (L3, F2): 1 × 1 px, transparent (styles.css, #ime-catch).

/** el: the field (a textarea in Baker's page). hold(key): into the open hold, in order ({ k: "text", t }). give(frame): the
 *  keyboard to that frame. esc(): Esc cancelled a composition here; the editing ends as on any Esc. */
export function imeCatch(el, { hold, give, esc = () => {} }) {
  let composing = false, pending = null, closed = true, shown = "", drop = false; // shown: the word as the last update showed it
  const empty = () => { el.value = ""; };
  el.addEventListener("compositionstart", () => { composing = true; shown = ""; drop = false; });
  el.addEventListener("compositionupdate", (e) => { if (typeof e.data === "string") shown = e.data; });
  el.addEventListener("compositionend", (e) => {
    if (!composing) { drop = false; return; } // of a word already taken (shut) or cancelled: told late, with the field open again for a newer press, it would be held twice
    composing = false;
    const t = typeof e.data === "string" && e.data ? e.data : el.value;
    empty(); shown = "";
    if (closed || drop) { drop = false; return; } // committed by a press (held there), cancelled by Esc, or after the editing
    if (t) hold({ k: "text", t });
    if (pending) { const f = pending; pending = null; give(f); } // the frame was ready mid-word: the keyboard after the word
  });
  // Text with no keydown and no composition (the accent picker, dictation): into the hold, never into the field.
  el.addEventListener("beforeinput", (e) => {
    if (composing || e.isComposing) return; // the input method's own: it ends at compositionend
    if (e.cancelable) e.preventDefault();
    if (!closed && (e.inputType === "insertText" || e.inputType === "insertReplacementText") && typeof e.data === "string" && e.data) hold({ k: "text", t: e.data });
  });
  el.addEventListener("input", () => { if (composing) shown = el.value || shown; else empty(); });
  // Esc in a composition: the input method's key (the page's own hold leaves it), so heard here. The word is cancelled, never
  // held, and the editing ends as on any Esc.
  el.addEventListener("keydown", (e) => {
    if (closed || e.key !== "Escape" || !(composing || e.isComposing)) return;
    e.preventDefault();
    composing = false; drop = true; shown = ""; pending = null; empty();
    esc();
  });
  return {
    /** At the text's caret point (page px), named for the text as Layers shows it. Open already (from the press on, before the text it
     *  opens is ready), it is only moved and named: a word being composed goes on. */
    open(x, y, label) {
      Object.assign(el.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
      el.setAttribute("aria-label", label);
      if (!closed && el.ownerDocument.activeElement === el) return;
      empty(); composing = false; pending = null; closed = false;
      el.focus({ preventScroll: true });
    },
    /** The frame is ready: the keyboard goes to it now (true), or once the open composition ends (false). */
    handOver(frame) {
      if (!closed && composing && el.ownerDocument.activeElement === el) { pending = frame; return false; }
      closed = true; pending = null; empty();
      give(frame);
      return true;
    },
    /** The editing ends: empty, and the keyboard taken back from it. A word being composed, as the last update showed it, is
     *  returned ("" when none); with commit (a press) it goes into the hold first. Its own end, after, adds nothing. */
    shut(commit = false) {
      const word = !closed && composing && (shown || el.value) || "";
      closed = true; pending = null; composing = false; shown = ""; empty();
      if (commit && word) hold({ k: "text", t: word });
      if (el.ownerDocument.activeElement === el) el.blur(); // a composition still open ends here: dropped (closed)
      return word;
    },
    composing: () => composing,
  };
}

// The page's catch field (ux ruling (a), 2026-12-20, canvas-ime-window-ruling.md). From the start of a text's editing until its
// screen's frame takes the keyboard, the page holds what is typed (cf14a42). An input method (Telex, VNI, the accent picker,
// dictation) composes only in a focused text field, so a word typed in that window came as raw keys (“Vieejt”). The page focuses
// this field instead (from the press itself when a press opens the text, so a word composed at once after it lands; 2026-12-22): what is composed in it joins the ordered hold as text with no keydown, and the keys pressed in it are held
// as on the page. A composition open when the frame is ready keeps the keyboard here until it ends, so a word is never split
// across the two documents. As in a native text field on macOS (2026-12-20): a press mid-composition commits
// the word as composed so far (shut(true)); only Esc cancels it, and Esc also ends the editing (esc). The field always ends empty; nothing of it reaches a save, the markup or a model (D3, C8).
// The keyboard is never given in the task that heard the frame is ready, or that ended a composition (2026-12-26): Chrome puts text sent with no
// keydown, and a composition, where the page's focus is when it comes to handle them. With the focus moved in that task to a frame of another
// process, what was waiting behind it landed nowhere (“Lại” read “Li” under load; a plain key isn't lost so). A task of its own comes after it.
// Nothing is drawn (L3, F2): 1 × 1 px, transparent (styles.css, #ime-catch).

/** el: the field (a textarea in Baker's page). hold(key): into the open hold, in order ({ k: "text", t }). give(frame): the
 *  keyboard to that frame. esc(): Esc cancelled a composition here; the editing ends as on any Esc. over(): a word ended here, held
 *  already (or taken back to nothing). */
export function imeCatch(el, { hold, give, esc = () => {}, over = () => {} }) {
  let composing = false, pending = null, closed = true, shown = "", drop = false, turn = 0; // shown: the word as the last update showed it; turn: the task that gives the keyboard
  const empty = () => { el.value = ""; };
  const cancel = () => { clearTimeout(turn); turn = 0; pending = null; };
  /** The keyboard to the frame waiting for it, in a task of its own. A composition begun by then keeps it until its end, which asks again. */
  const giveSoon = () => {
    clearTimeout(turn);
    turn = setTimeout(() => {
      turn = 0;
      if (composing && el.ownerDocument.activeElement === el) return;
      const f = pending; pending = null; empty();
      give(f);
      closed = el.ownerDocument.activeElement !== el; // not given (a press came since, app.js): the field is that press's, and stays open for it
    }, 0);
  };
  el.addEventListener("compositionstart", () => { composing = true; shown = ""; drop = false; });
  el.addEventListener("compositionupdate", (e) => { if (typeof e.data === "string") shown = e.data; });
  el.addEventListener("compositionend", (e) => {
    if (!composing) { drop = false; empty(); return; } // of a word already taken (shut) or cancelled: told late, with the field open again for a newer press, it would be held twice; what the browser put in the field for it goes
    composing = false;
    const t = typeof e.data === "string" && e.data ? e.data : el.value;
    empty(); shown = "";
    if (closed || drop) { drop = false; return; } // committed by a press (held there), cancelled by Esc, or after the editing
    if (t) hold({ k: "text", t });
    over();
    if (pending) giveSoon(); // the frame was ready mid-word: the keyboard after the word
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
    composing = false; drop = true; shown = ""; cancel(); empty();
    esc();
  });
  return {
    /** At the text's caret point (page px), named for the text as Layers shows it. Open already (from the press on, before the text it
     *  opens is ready), it is only moved and named: a word being composed goes on. A frame still to be given the keyboard isn't: this is another's. */
    open(x, y, label) {
      Object.assign(el.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px` });
      el.setAttribute("aria-label", label);
      cancel();
      if (!closed && el.ownerDocument.activeElement === el) return;
      empty(); composing = false; closed = false;
      el.focus({ preventScroll: true });
    },
    /** The frame is ready: the keyboard goes to it in the next task (true), or once the open composition ends (false). */
    handOver(frame) {
      pending = frame;
      if (!closed && composing && el.ownerDocument.activeElement === el) return false;
      giveSoon();
      return true;
    },
    /** The keyboard is about to go to this frame, in the next task: what the frame says meanwhile is heard as if it had it (heard, app.js). */
    giving: (frame) => !!turn && pending === frame,
    /** The editing ends: empty, and the keyboard taken back from it. A word being composed, as the last update showed it, is
     *  returned ("" when none); with commit (a press) it goes into the hold first. Its own end, after, adds nothing. */
    shut(commit = false) {
      const word = !closed && composing && (shown || el.value) || "";
      closed = true; cancel(); composing = false; shown = ""; empty();
      if (commit && word) hold({ k: "text", t: word });
      if (el.ownerDocument.activeElement === el) el.blur(); // a composition still open ends here: dropped (closed)
      return word;
    },
    /** A word is being composed here. Not when the field lost the keyboard with no end told: nothing would ever end that wait. */
    composing: () => composing && el.ownerDocument.activeElement === el,
  };
}

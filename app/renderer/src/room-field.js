// The number field that opens on a handle of a padding or a gap pressed without a drag, and the token list in its place where the value is a
// token.
// It decides no value: a side's own field of the Design panel, built for the layer as it is now and never shown (panel), reads what is
// typed, steps it, refuses it and writes it. Here is where the field stands, its keys, and when it goes. Opening it writes nothing.
import { roomHandles, sameRoom, fieldSpot, listSpot, FIELD, ROOM_WORDS } from "./room-handles.mjs";
import { typedNumber, sumOf, NUMBER_SAYS } from "./number-sum.mjs";

const AFTER_WORD = 60; // ms

/** host: h, canvas, list (the token list, token-picker.js), say (the toast), mark() (how many steps there are to undo), key() (what is selected),
 *  on(item, el) → { item, el, sel, room, old }: the layer pressed, how it was last measured, what its handles are drawn from, and whether that
 *  was before the last write; null when there is nothing to open (it says why itself);
 *  still(at): whether that layer is the one selected and may have handles; at follows it;
 *  panel(at, name): its field, { input, read, nudge, token, tokens, what }; null when the layer is gone, {} when it has no such field;
 *  type(input, text) → whether CSS refused it; choose(input, token): written as typed there, and as a token chosen from the list. */
export function roomField(host, win = window) {
  const { h, canvas, list } = host, doc = win.document;
  let now = null; // { at, handle, input (null for the list), ruler, was (the value as it opened, or as it was last written), opened (its width then), word }
  const shown = (own) => own.input.value || own.input.placeholder; // a value the classes give is real text here
  const plain = (text) => !!(typedNumber(text) || sumOf(text)); // no word an input method may still be on

  // ── Where ──
  const seen = () => { const { x, y, z } = canvas.view, { item } = now.at, { w, h: high } = canvas.size; return { ox: x + item.x * z, oy: y + item.y * z, z, stage: { w, h: high } }; };
  /** The handle where it is at this zoom, from what it was drawn from as this opened: ↑ and ↓ move the layer, never the field (L1). */
  const handleNow = () => roomHandles({ ...now.at.room, z: canvas.view.z, any: true }).find((x) => sameRoom(x, now.handle)) || null;
  const wide = () => { const { input, ruler } = now; ruler.textContent = input.value; return Math.min(FIELD.most, Math.max(FIELD.width, Math.ceil(ruler.getBoundingClientRect().width) + 13)); }; // 5 + 5, the edge's 2, the caret's 1
  function place() {
    if (!now) return;
    if (!now.input) return void list.follow();
    const handle = handleNow(), width = wide(), spot = handle && fieldSpot(handle, { ...seen(), r: now.at.room.r, opened: (now.opened ||= width), width, cover: canvas.cover() || [] });
    if (!spot) return end(true); // off the stage, or too far out: as a press elsewhere
    const s = canvas.stage.getBoundingClientRect();
    Object.assign(now.input.style, { left: `${s.left + spot.left}px`, top: `${s.top + spot.top}px`, width: `${width}px` });
  }

  // ── What is typed ──
  const what = () => (now.handle.what === "gap" ? "gap" : "padding");
  /** Its value is a token by now (a model's answer, an undo, a file read again): there is no field for one (V4). It goes; words typed, or an
   *  arrow (asked), are said to be refused, as the panel says it (F6). */
  function bound(own, asked = now.input.value.trim() !== now.was) { if (asked) host.say(NUMBER_SAYS.typed(now.handle.field, own.token.replace(/^--/, ""))); end(false); }
  /** What was typed, written the panel's way. → whether it may close: not when it was refused, which is said (F6). */
  function write(text) {
    if (text === now.was) return true; // V11
    const own = host.panel(now.at, now.handle.field);
    if (!own?.input) { host.say((own ? ROOM_WORDS.other : ROOM_WORDS.gone)(what())); return true; }
    if (own.token) { host.say(NUMBER_SAYS.typed(now.handle.field, own.token.replace(/^--/, ""))); return true; }
    if (!text && (what() === "padding" || !own.input.value)) return true; // emptied: a side stays as it was, and a value of the classes is not the layer's to take away
    const { why } = own.read(text) || {}, mark = host.mark(), refused = host.type(own.input, text);
    return host.mark() !== mark || !(why || refused);
  }
  /** The value in force, back in the field and selected. */
  function fill() {
    const own = host.panel(now.at, now.handle.field);
    if (own?.input) now.input.value = now.was = shown(own);
    place(); now?.input?.select();
  }
  function enter() { if (write(now.input.value.trim())) end(false); else fill(); }
  function end(writes) {
    const s = now;
    if (!s || s.ending) return;
    if (!s.input) return void list.close();
    s.ending = true;
    try { if (writes) write(s.input.value.trim()); } finally {
      now = null; canvas.roomOpen = null;
      s.input.remove(); s.ruler.remove(); // the keyboard goes to the canvas
      canvas.draw(); canvas.pointAgain(false);
    }
  }
  /** Pressed just after a write, where its handle is comes with the first read since: it is put there then, and never moved after (L1). */
  const readAgain = (mine) => (room) => { if (now === mine && mine.at.old) { mine.at.old = false; mine.at.room = room; place(); } };
  function openField(at, handle, own) {
    const input = h("input", { type: "text", class: "room-field", "aria-label": handle.field, spellcheck: "false", value: shown(own) });
    const ruler = h("span", { class: "room-ruler", "aria-hidden": "true" }), mine = (now = { at, handle, input, ruler, was: shown(own), opened: 0, word: false });
    input.addEventListener("keydown", (e) => {
      if (now !== mine) return;
      const word = e.isComposing || e.keyCode === 229;
      if (e.key === "Enter" || e.key === "Tab") {
        // One Enter (Telex composes until it): in WebKit the Enter that ends a word comes after it, and acts, as in the chat (busy.js). In
        // Chrome it comes before, and is the word's; over a number, which no input method has more to say on, it acts just after the word has
        // ended (below), unless the browser gives the key again by then: that one acts, and is never the canvas's.
        mine.word = e.isComposing;
        if (e.isComposing) return;
        e.preventDefault(); e.stopPropagation();
        if (!e.repeat) enter();
        return;
      }
      mine.word = false;
      if (word) return; // an Esc or an arrow of a word being composed is the word's
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return end(false); } // handled: C4 doesn't step up
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault(); // over Auto it does nothing, the caret neither
      const from = host.panel(at, handle.field), mark = host.mark();
      if (!from?.input) return;
      if (from.token) return bound(from, true);
      from.nudge(e, input.value);
      if (host.mark() !== mark) fill();
    });
    input.addEventListener("compositionend", () => { if (mine.word) win.setTimeout(() => { if (now === mine && mine.word && plain(input.value)) enter(); mine.word = false; }, AFTER_WORD); });
    input.addEventListener("input", place);
    // The pointer is on it after the press: a turn of the wheel or a pinch there is the canvas's, as beside it.
    input.addEventListener("wheel", (e) => { e.preventDefault(); canvas.stage.dispatchEvent(new win.WheelEvent("wheel", e)); }, { passive: false });
    // A press outside writes it, then does what it does. Another window isn't outside: the page still has it as the active one.
    input.addEventListener("blur", () => { if (now === mine && doc.activeElement !== input) end(true); });
    doc.body.append(input, ruler);
    canvas.roomOpen = { handle, bare: true, read: readAgain(mine), leave: () => end(true) };
    place(); canvas.draw();
    if (now !== mine) return;
    input.focus({ preventScroll: true }); input.select();
  }
  /** Where the value is a token there is no field (V4): the token list the panel's chip opens, at the handle. */
  function openList(at, handle, own, key) {
    list.close();
    const mine = (now = { at, handle, input: null });
    canvas.roomOpen = { handle, bare: false, read: readAgain(mine), leave: () => list.close() };
    list.open({ key, what: own.what, tokens: own.tokens, current: own.token, anchor: () => null, side: () => null, opener: () => null, keeps: (e) => canvas.pressGoesOn(e),
      spot() {
        const on = now === mine && handleNow(), p = on && listSpot(on, seen()), s = p && canvas.stage.getBoundingClientRect();
        return p && { x: s.left + p.x, top: s.top + p.top, bottom: s.top + p.bottom, over: p.over };
      },
      onChoose(token) { const field = host.panel(at, handle.field); field?.input ? host.choose(field.input, token) : host.say((field ? ROOM_WORDS.other : ROOM_WORDS.gone)(handle.what === "gap" ? "gap" : "padding")); },
      onClose() { if (now === mine) now = null; canvas.roomOpen = null; canvas.draw(); canvas.pointAgain(false); } });
    canvas.draw();
  }

  win.addEventListener("resize", () => place());
  return {
    /** A handle pressed without a drag (canvas.js, onRoomPress): not the later presses of a double press, which leave what is open as it is. */
    press(item, el, handle) {
      end(true);
      const key = `handle|${host.key()}|${handle.field}|${handle.pair || ""}`;
      if (list.shut() === key) return; // the press has just closed its list
      const at = host.on(item, el), own = at && host.panel(at, handle.field);
      if (own?.input) own.token ? openList(at, handle, own, key) : openField(at, handle, own);
    },
    /** The panel was drawn again: with another layer selected, or this one no longer to be changed here, it goes as a press elsewhere has it; its value
     *  on a token by now, the field goes. */
    follow() {
      if (!now || now.ending) return;
      if (!host.still(now.at)) return end(true);
      const own = now.input && host.panel(now.at, now.handle.field);
      if (own?.token) bound(own);
    },
    place,
    isOpen: () => !!now,
  };
}

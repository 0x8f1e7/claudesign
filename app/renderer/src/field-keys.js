// The keys pressed in a field of the side panel while the panel is drawn again. A field's write draws the panel anew: “Measuring…”, then the
// layer's new values. Until a field is back the keyboard is on the page, and there ↑ moved the layer and ⌫ deleted it. Now every plain key from
// the write until a field of the new panel has the keyboard is kept here, never the canvas's, and is then done in that field, in order:
//   ↑ and ↓: one step of as many as came. All that one key held down wrote is one ⌘Z; pressed again, it is a step of its own.
//   Figures, letters, ⌫, Enter, Esc, Tab: as there. Words go only into a property's value; a field that takes words gets nothing.
//   ⌘S and ⌘Z: in their turn, once, also when no field comes back. The ⌘ keys that act on a layer: nothing. An input method's keys: never made again.
// A press anywhere drops what is kept, and acts at once. When no field comes back (its layer gone, another tab, a screen that doesn't answer) the
// wait ends by itself and drops it too; a key still held then is nobody's until it is let go. A key held on the canvas is never touched.
const LIMIT = 2500, LOOK = 100; // ms: as long as the panel gives a field its keyboard back (keepFocus); how often it is seen whether it still can
const FIELDS = 'input[type="text"], input[type="number"], .chip', VALUES = "input[data-key], .room-field";
const MODIFIERS = ["Shift", "Alt", "Control", "Meta", "CapsLock"], ON_LAYERS = /^(Key[ACDVX]|Bracket(Left|Right)|Backspace|Delete|Arrow(Up|Down|Left|Right)|⌥Key[ABK])$/; // with ⌘

/** panel: the side panel. host: done() how many steps the file has; group() the undo group of the last one; inGroup(group, run) what run writes
 *  joins that group (null: a step of its own); undo(redo). → { steps }: how many times the arrow being done was pressed; else 1. */
export function fieldKeys(panel, host, win = window) {
  const doc = win.document, began = new Set(); // the keys that went down in a field, or here, until they are let go
  let own = null; // the field that has the keyboard, or had it as the panel was drawn again
  let wrote = 0; // when a field wrote, until one of the panel drawn since has the keyboard
  let run = null; // ↑ or ↓ held: { key, group }
  let tabbed = null; // Tab pressed in a field, until the keyboard is in the next one: { from, at: the next one's place, done }
  let kept = [], playing = false, steps = 1, timer = 0;

  const isField = (t) => !!t?.matches?.(panel.contains(t) ? FIELDS : ".room-field");
  const onPage = () => !doc.activeElement || doc.activeElement === doc.body;
  const measuring = () => !!panel.querySelector(".measuring");
  const waits = () => !!own && (wrote ? isField(own) || !own.isConnected : !own.isConnected && onPage() && measuring()); // a dropdown still there has its own keys
  const lost = () => !!own && !own.isConnected && onPage() && !measuring(); // the panel is drawn, and no field is back
  const take = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

  function wait(since) {
    wrote = since; win.clearTimeout(timer);
    timer = win.setTimeout(() => { if (wrote) lost() || Date.now() - wrote >= LIMIT ? finish() : wait(wrote); }, LOOK);
  }
  /** Nothing is waited for any more: what was kept is dropped, but for ⌘S and ⌘Z. */
  function finish() {
    const rest = kept.filter((k) => k.mod);
    win.clearTimeout(timer); kept = []; wrote = 0; own = null;
    for (const k of rest) command(k, doc.body);
  }
  /** The key pressed again, on `to`. → whether something there took it. */
  function send(to, { key, code, shiftKey, altKey, metaKey, ctrlKey }, n = 1) {
    playing = true; steps = n;
    try { return !to.dispatchEvent(new win.KeyboardEvent("keydown", { key, code, shiftKey, altKey, metaKey, ctrlKey, bubbles: true, cancelable: true })); } finally { playing = false; steps = 1; }
  }
  const command = (k, to) => (k.code === "KeyZ" ? host.undo(k.shiftKey) : send(to, k));
  /** What act writes is waited for, unless the panel was drawn meanwhile and the field is back. → whether it wrote. */
  function writes(act, inPanel = true) {
    const done = host.done(); if (inPanel) wrote = Date.now();
    act();
    if (host.done() === done) wrote = 0; else if (wrote) wait(wrote);
    return host.done() !== done;
  }
  /** ↑ or ↓ in a field, n presses of it. → whether the field took it. */
  function step(to, k, n) {
    if (!k.repeat || run?.key !== k.key) run = { key: k.key, group: null };
    const mine = run, group = mine.group && mine.group === host.group() ? mine.group : null; // another step since, or an undo: from here on, a step of its own
    let taken = false;
    if (writes(() => host.inGroup(group, () => { taken = send(to, k, n); }), panel.contains(to))) mine.group = host.group();
    return taken;
  }
  /** A key done in the field, as the browser would have. */
  function press(k) {
    const to = own;
    if (k.mod && k.code === "KeyZ") return void writes(() => command(k, to));
    if (k.n) return void step(to, k, k.n);
    if (to.matches("button") && (k.key === "Enter" || k.key === " ")) return void to.click(); // a token's chip opens its list
    if (k.mod || k.key === "Enter" || k.key === "Escape") { own = null; wrote = 0; } // it leaves the field: nothing more is waited for, and what follows would be the canvas's, and is dropped
    if (send(to, k) || !own) return;
    if (k.key === "Tab") return tab(to, k.shiftKey);
    if (!to.matches(VALUES)) return; // a chip isn't typed into (V4), nor are words half given to a name
    if (k.key === "Backspace" || k.key === "Delete") doc.execCommand(k.key === "Delete" ? "forwardDelete" : "delete");
    else if ([...k.key].length === 1 && !k.altKey) doc.execCommand("insertText", false, k.key);
  }
  function play() {
    while (kept.length && own && !waits() && doc.activeElement === own) press(kept.shift());
    if (kept.length && !waits()) finish();
  }

  const stops = () => [...panel.querySelectorAll("input, select, .chip")].filter((x) => !x.disabled && !x.hidden && x.offsetParent);
  const leaves = (from, back) => { const all = stops(); tabbed = { from, at: Math.max(0, Math.min(all.length - 1, all.indexOf(from) + (back ? -1 : 1))), done: host.done() }; }; // before the first or past the last: that one
  /** Tab, which no page can press for a browser: the next field of the panel, a dropdown or a token's chip. */
  function tab(from, back) {
    leaves(from, back);
    stops()[tabbed.at]?.focus();
    settle();
  }
  /** The panel drawn again inside the Tab (a value refused) took the next field away before it had the keyboard: the one in its place has it.
   *  → whether the keyboard was given back so. */
  function settle() {
    const to = tabbed && !tabbed.from.isConnected && onPage() && !measuring() ? stops()[tabbed.at] : null;
    to?.focus(); tabbed = null;
    return !!to;
  }

  function keep(e, mod) {
    if (e.isComposing || e.keyCode === 229 || MODIFIERS.includes(e.key)) return void e.stopImmediatePropagation(); // a modifier alone is no key; heard, the panel would not give the keyboard back
    const { key, code, shiftKey, altKey, metaKey, ctrlKey, repeat } = e;
    if (mod && (altKey || !/^Key[SZ]$/.test(code))) return void (ON_LAYERS.test((altKey ? "⌥" : "") + code) && take(e)); // ⌘K, ⌘E, ⌘0: theirs, as from a field
    take(e); began.add(code);
    if (mod && repeat) return; // held down, ⌘S and ⌘Z are done once
    const last = kept.at(-1), arrow = !mod && /^Arrow(Up|Down)$/.test(key);
    if (arrow && repeat && last?.n && last.key === key && last.shiftKey === shiftKey && last.altKey === altKey) last.n++;
    else kept.push({ key, code, shiftKey, altKey, metaKey, ctrlKey, repeat, mod, n: arrow ? 1 : 0 });
  }

  win.addEventListener("keydown", (e) => {
    if (playing) return;
    const back = settle(), mod = e.metaKey || e.ctrlKey, gone = !!wrote && lost(), waiting = back || waits();
    if (waiting) { if (!back && !wrote) wait(Date.now()); keep(e, mod); }
    if (back && !wrote) return play(); // this key was on its way to the page, and is that field's
    if (gone) finish();
    if (waiting) return;
    if (e.repeat && began.has(e.code) && onPage()) return take(e);
    if (!e.repeat) began.delete(e.code);
    if (!isField(e.target) || e.isComposing || e.keyCode === 229) return;
    own = mod && e.code === "KeyS" ? null : e.target; // ⌘S, Enter and Esc leave the field for the canvas, and so does Tab the one on a handle
    if (mod || MODIFIERS.includes(e.key)) return;
    began.add(e.code);
    if (e.key === "Enter" || e.key === "Escape" || (e.key === "Tab" && !panel.contains(own))) own = null;
    else if (e.key === "Tab") { leaves(own, e.shiftKey); win.setTimeout(settle, 0); }
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") { if (step(own, e, 1)) e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  win.addEventListener("keyup", (e) => { began.delete(e.code); }, true); win.addEventListener("blur", (e) => { if (e.target === win) began.clear(); }, true);
  win.addEventListener("pointerdown", () => { tabbed = null; finish(); }, true);
  win.addEventListener("focusin", (e) => {
    const to = e.target;
    if (to === own) return; // the window left and come back to
    const byTab = !!tabbed, ahead = (byTab && host.done() !== tabbed.done) || (!!wrote && !!own?.isConnected); tabbed = null; // ahead: the field left by Tab wrote, and the panel is still to be drawn
    if (!isField(to) && !(panel.contains(to) && (byTab || ahead || waits()))) return finish();
    own = to; wrote = ahead ? wrote || Date.now() : 0;
    if (wrote) wait(wrote);
    if (kept.length) win.queueMicrotask(play);
  }, true);
  return { get steps() { return steps; } };
}

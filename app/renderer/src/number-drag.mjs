// A number changed by a drag on its field's icon, letter or label. One step every 2 px, ⇧ by 10, ⌥ by a tenth, the arrows' own steps and limits. The layer changes
// live in its frames and nothing is written until release, which writes what typing the number writes, once. Esc, another window, a
// second button, the panel drawn again or any step made meanwhile end it with everything as it was.
// A token goes from token to token of its field's list, in order of value and never by name (D1), never to a raw number; ↑ and ↓ on
// its chip do the same.
// The first half is pure; the second (numberDrag) is the hand on the panel, and asks its host for all it does to the page.
import { typedNumber, NUMBER_SAYS, leftSays } from "./number-sum.mjs";

const THRESHOLD = 3, EACH = 2, EACH_TOKEN = 12, EACH_COLUMN = 8; // px on the screen
const COLUMNS = "grid-template-columns";
export const DRAG_SAYS = {
  auto: "Auto. Type a number to set it.",
  alone: (field, token) => `${field} is the token ${token}. Detach it to drag it.`,
  may: (field) => `${field} may come from a token. Detach it to drag it.`,
  unordered: (field, token) => `${field} is the token ${token}. These tokens have no order to step through. Press it to choose another.`,
};

/** The size of a step from a value: 1, ⇧ 10, ⌥ 0.1; a tenth of that in rem and em. Columns are whole. */
export const stepSize = (text, step, { shift = false, alt = false } = {}) => (shift ? 10 : alt && step !== COLUMNS ? 0.1 : 1) * (/r?em$/i.test(String(text).trim()) ? 0.1 : 1);
/** A value n steps on, stopping where ↑ and ↓ stop (stepped, the arrows' own rule); columns stay from 1 to 100. */
export function moveBy(text, step, n, keys, stepped) {
  const e = { key: n > 0 ? "ArrowUp" : "ArrowDown", shiftKey: !!keys.shift, altKey: !!keys.alt && step !== COLUMNS };
  let now = String(text);
  for (let i = Math.abs(n); i > 0; i--) {
    const next = stepped(now, step, e);
    if (next == null || (step === COLUMNS && !(parseFloat(next) >= 1 && parseFloat(next) <= 100))) break;
    now = next;
  }
  return now;
}

/** The tokens a field offers, by name: names, those of the value's type in the system's order; families, each one's. Its own family's (“spacing”),
 *  every one in a system with no families at all, none in one that has others only. bound, the token on it now, is always among them: with
 *  its own family where those don't hold it. The panel's lists, and a drag on the canvas, go by this one rule. */
export function tokensOffered(names, families, family, bound = null) {
  const own = names.filter((n) => families[n] === family), all = own.length ? own : Object.keys(families).length ? [] : names;
  if (!bound || all.includes(bound)) return all;
  const kin = families[bound] ? names.filter((n) => families[n] === families[bound]) : names;
  return kin.includes(bound) ? kin : [bound, ...kin];
}
const LENGTH = /^(-?\d*\.?\d+)(px|rem|em|%)?$/i;
const lengthOf = (v) => { const m = LENGTH.exec(String(v || "").trim()); return m && { n: Number(m[1]), unit: (m[2] || "").toLowerCase() }; };
/** Whether a token's value has an order: a length or a number, not a colour, a font or a shadow. */
export const hasOrder = (v) => !!lengthOf(v);
/** The tokens a drag or ↑ ↓ goes through, in order of value: names, as the field's list offers them in the system's order; valueOf, a
 *  token's value here; at, the place of the current one, -1 when the list doesn't hold it. Of equal values the first is kept, the
 *  current one standing for its own. Only values in one unit can be told apart (0 is 0 in any): the current one's, or the unit most
 *  of them have when it is 0. */
export function tokenSteps(names, valueOf, current) {
  const all = names.map((name) => ({ name, ...lengthOf(valueOf(name)) })).filter((t) => Number.isFinite(t.n)), mine = all.find((t) => t.name === current);
  if (!mine) return { names: [], at: -1 };
  const many = new Map(); for (const t of all) if (t.n) many.set(t.unit, (many.get(t.unit) || 0) + 1);
  const unit = mine.n ? mine.unit : [...many].sort((a, b) => b[1] - a[1])[0]?.[0], by = new Map([[mine.n, mine]]);
  for (const t of all) if ((!t.n || t.unit === unit) && !by.has(t.n)) by.set(t.n, t);
  const list = [...by.values()].sort((a, b) => a.n - b.n);
  return { names: list.map((t) => t.name), at: list.indexOf(mine) };
}

// Declarations that say one thing together: a shorthand set or taken away changes the others, so they are drawn again with it.
const family = (p) => (p.startsWith("--") ? p : /^(row-|column-)?gap$/.test(p) ? "gap" : /^(top|right|bottom|left|inset)\b/.test(p) ? "inset" : p === "line-height" ? "font" : p.split("-")[0]);
/** What to draw on a live layer for its style to go from one list of declarations to another: [[property, value]], "" taking one
 *  away. Those taken away first, or a shorthand just set would lose a side to them. What doesn't change isn't touched. */
export function styleSteps(from, to) {
  const was = new Map(from), now = new Map(to), changed = new Set();
  for (const [p, v] of was) if (now.get(p) !== v) changed.add(family(p));
  for (const [p, v] of now) if (was.get(p) !== v) changed.add(family(p));
  return [...[...was.keys()].filter((p) => !now.has(p)).map((p) => [p, ""]), ...[...now].filter(([p]) => changed.has(family(p)))];
}


/** The hand on the panel. A field that can be dragged has, beside its name and its read (numberFields), drag: { step, now, parts, token,
 *  tokens(), value(name), back (its tokens go from the biggest: a right or bottom side), alone (its token is the only one it lists), commit, at: [screen, el] }; over several layers, twins(): the same field of each.
 *  host: field(input); place() what is selected; ready() the panel shows what is written; mark() the step the file is at; stepped; steps() how many presses the arrow being done stands for;
 *  trying(run) what run would write, [[screen, el, changes]], nothing written; styled(el, changes) the declarations a layer would then
 *  have; there(screen, el) the layer is still in it; draw(screen, el, steps) them on its frames; live(screens), before the first; drawnBack(screens), those a write left out are
 *  drawn from the file; settled(screens), put back; follow() the outline and the size after what is drawn; hold() until the function it
 *  gives is called, saves and a model's work wait; write(run, token); typed(name, text, run); keepChip(name); fit(field); say(words).
 *  Gives drawn(), called when the panel is drawn again, and dragging(), the name of the field being dragged. */
export function numberDrag(panel, host, win = window) {
  const doc = win.document, root = doc.documentElement;
  let press = null, drag = null, eat = false; // eat: the click that ends a drag gives its field no keyboard
  const inputOf = (field) => field?.querySelector("input[data-key]"), chipOf = (field) => field.querySelector(".chip"), dragOf = (field) => host.field(inputOf(field))?.drag;
  const short = (name) => name.replace(/^--/, "");
  /** What a drag on a field does: "token", "number", "mixed"; "auto", no handle but a word; null, none. */
  const kindOf = (field) => {
    const input = inputOf(field), d = dragOf(field);
    if (!d || input.disabled || input.readOnly || field.classList.contains("off")) return null;
    if (chipOf(field)) return d.alone || hasOrder(d.value(d.token)) ? "token" : null; // alone: no other token is offered there, whatever its value, and a drag says so
    const text = input.classList.contains("mixed") ? "Mixed" : d.now;
    return /^mixed$/i.test(text) ? "mixed" : /^auto$/i.test(text) ? "auto" : typedNumber(text) ? "number" : null;
  };
  const byName = (name, near = panel) => [...near.querySelectorAll(".fld")].find((f) => f.dataset.field === name && dragOf(f));
  /** The handles of a panel just drawn: the icon or letter of a field, and the label that stands over it alone (data-of). */
  function mark() {
    const dress = (node, field) => {
      const kind = field && kindOf(field), on = !!kind && kind !== "auto";
      node.classList.toggle("drag", on); node.classList.toggle("still", kind === "auto");
      if (kind === "auto" && !field.dataset.under && !field.dataset.may) node.title = DRAG_SAYS.auto; // over a token a number isn't taken: the field's own tooltip says so
    };
    for (const field of panel.querySelectorAll(".fld")) { const lead = field.querySelector(".lead"); if (lead) dress(lead, field); }
    for (const label of panel.querySelectorAll(".lbl[data-of]")) dress(label, byName(label.dataset.of, label.closest("section") || panel));
  }
  const fieldAt = (t) => { const on = t?.closest?.(".drag"); return !on || !panel.contains(on) ? null : on.dataset.of ? byName(on.dataset.of, on.closest("section") || panel) : on.closest(".fld"); };

  // ── The drag
  /** The file is as the drag found it: no step since, its layers still in their screens. alive: and the panel too. */
  const untouched = () => host.mark() === drag.mark && drag.items.every((it) => host.there(...it.d.at));
  const alive = () => drag.field.isConnected && host.place() === drag.place && untouched();
  /** What each layer takes part with, or why it can't; null when the drag can't begin, which is said (F6). */
  function planOf(field, kind) {
    const f = host.field(inputOf(field)), fields = (f.twins?.() || [f]).filter((x) => x?.drag);
    if (kind === "token") {
      const items = fields.map((x) => { const t = tokenSteps(x.drag.tokens(), x.drag.value, x.drag.token); return { d: x.drag, ...(x.drag.back ? { names: t.names.reverse(), at: t.names.length - 1 - t.at } : t) }; });
      if (items.some((t) => t.names.length < 2)) return void host.say(DRAG_SAYS.alone(f.name, short(f.drag.token)));
      return { items: items.map((t) => ({ d: t.d, list: t.names, at: t.at, base: t.names[t.at], text: t.names[t.at] })), left: [], of: fields.length };
    }
    const reads = fields.map((x) => x.read("Mixed+1")), odd = reads.find((r) => /^(number|units|below)$/.test(r.why)), left = reads.map((r) => r.why).filter(Boolean), items = [];
    if (odd) return void host.say(odd.why === "below" ? NUMBER_SAYS.below(f.name) : NUMBER_SAYS[odd.why]("+1"));
    if (left.length === fields.length) return void host.say(fields.length > 1 ? leftSays(left, fields.length) : reads[0].among ? NUMBER_SAYS.among(...reads[0].among) : reads[0].why === "may" ? DRAG_SAYS.may(f.name) : leftSays(left, 1));
    fields.forEach((x, i) => { if (reads[i].why) return; const d = x.drag, base = d.now === "Mixed" ? [...d.parts] : d.now; items.push({ d, base, text: base }); });
    return { items, left, of: fields.length };
  }
  function begin(e) {
    if (!host.ready()) return; // a value typed in another field is being written: the drag begins once the panel shows it
    const had = doc.activeElement;
    if (had && had !== doc.body && panel.contains(had)) { had.blur(); if (!host.ready()) return; } // what was typed there is written, as by any press elsewhere
    if (host.place() !== press.place) return void (press = null);
    const here = press.field.isConnected, field = here ? press.field : byName(press.name), kind = field && kindOf(field), at = press;
    eat = true; press = null;
    const plan = kind && kind !== "auto" && planOf(field, kind);
    if (!plan) return;
    const input = inputOf(field), chip = chipOf(field), word = field.querySelector(".size .word"), step = dragOf(field).step, x = here ? at.x : e.clientX;
    drag = { ...plan, kind, field, input, chip, word, step, id: at.id, place: at.place, mark: host.mark(), px: kind === "token" ? EACH_TOKEN : step === COLUMNS ? EACH_COLUMN : EACH, x0: x, x, by: 0, by0: 0, keys: { shift: e.shiftKey, alt: e.altKey }, frame: 0, drawn: new Map(),
      was: { value: input.value, room: input.style.minWidth, chip: chip && [chip.textContent, chip.dataset.name, chip.className, chip.getAttribute("aria-label")], word: word?.textContent }, end: host.hold() };
    for (const it of drag.items) it.from = it.base; // where the steps are counted from: moves on when ⇧ or ⌥ changes
    root.classList.add("number-drag"); field.classList.add("dragging");
    try { (here && at.on.isConnected ? at.on : field).setPointerCapture(at.id); } catch {} // the pointer already let go
    host.live([...new Set(drag.items.map((it) => it.d.at[0]))]);
    go(e);
  }
  const same = (it) => JSON.stringify(it.text) === JSON.stringify(it.base), still = () => drag.items.every(same);
  function go(e) {
    const keys = { shift: e.shiftKey, alt: e.altKey }, first = drag.items[0];
    if (drag.kind !== "token" && (keys.shift !== drag.keys.shift || keys.alt !== drag.keys.alt)) { // from the value now
      for (const it of drag.items) it.from = it.text;
      drag.x0 = drag.x; drag.by0 = drag.by; drag.keys = keys;
    }
    drag.x = e.clientX;
    const n = Math.trunc((drag.x - drag.x0) / drag.px), was = JSON.stringify(drag.items.map((it) => it.text));
    for (const it of drag.items) it.text = it.list ? it.list[Math.min(it.list.length - 1, Math.max(0, it.at + n))] : Array.isArray(it.from) ? it.from.map((v) => moveBy(v, it.d.step, n, drag.keys, host.stepped)) : moveBy(it.from, it.d.step, n, drag.keys, host.stepped);
    if (drag.kind === "mixed") drag.by = drag.by0 + n * stepSize([first.from].flat()[0], drag.step, drag.keys);
    if (JSON.stringify(drag.items.map((it) => it.text)) === was) return;
    show();
    drag.frame ||= win.requestAnimationFrame(paint);
  }
  /** The field while it is dragged: its value, its token's name, or by how much each layer changes; the rest of the panel waits. */
  function show() {
    const { input, chip, word, was, items } = drag, back = still();
    if (word) word.textContent = back ? was.word : "Fixed";
    if (chip) {
      const name = back ? was.chip[1] : short(items[0].text);
      chip.textContent = back ? was.chip[0] : name; chip.dataset.name = name; chip.className = back ? was.chip[2] : "chip";
      chip.setAttribute("aria-label", back ? was.chip[3] : `${host.field(input).name}: ${name}, token`);
      return host.fit(drag.field);
    }
    const by = Math.round(drag.by * 100) / 100, text = drag.kind === "mixed" ? `${by > 0 ? "+" : ""}${by}` : items[0].text;
    input.value = back ? was.value : text;
    if (drag.kind === "number") input.style.minWidth = back ? was.room : `${Math.min(10, text.length) + 0.5}ch`; // as fld gives it: a number is never cut
  }
  const commit = (it) => it.d.commit(it.list ? `var(${it.text})` : it.text, true);
  /** The layers as they are now in their frames, once a frame. Nothing is written (C8). */
  function paint() {
    if (!drag) return;
    drag.frame = 0;
    if (!alive()) return cancel();
    draw((it) => (same(it) ? null : host.trying(() => commit(it))));
    host.follow();
  }
  function draw(changesOf) {
    for (const it of drag.items) {
      const [screen, el] = it.d.at, tried = changesOf(it), to = host.styled(el, tried ? Object.assign({}, ...tried.map(([, , c]) => c)) : null);
      const steps = styleSteps(drag.drawn.get(el) || host.styled(el, null), to);
      drag.drawn.set(el, to);
      if (steps.length) host.draw(screen, el, steps);
    }
  }
  /** The drag is over: the pointer, the window and the field are let go, and what waited goes on. */
  function over() {
    const d = drag;
    if (d.frame) win.cancelAnimationFrame(d.frame);
    d.screens = [...new Set(d.items.map((it) => it.d.at[0]))];
    root.classList.remove("number-drag"); d.field.classList.remove("dragging");
    drag = null; d.end();
    return d;
  }
  function cancel() {
    if (!drag) return;
    const mine = untouched(); // else its frames are drawn from the file: what is on them may be another layer's by now
    for (const it of drag.items) it.text = it.base;
    show();
    if (mine) draw(() => null);
    const d = over();
    mine ? host.settled(d.screens) : host.drawnBack(d.screens);
    host.follow();
  }
  function release(e) {
    go(e);
    if (still() || !alive()) return cancel();
    const d = over(), name = host.field(d.input).name;
    host.write(() => { for (const it of d.items) if (!same(it)) host.typed(name, [it.text].flat().join(" "), () => commit(it)); }, d.kind === "token");
    host.drawnBack(d.screens);
    if (host.mark() === d.mark) { drag = d; for (const it of d.items) it.text = it.base; show(); drag = null; } // refused, and said: the field as it was
    else if (d.left.length) host.say(leftSays(d.left, d.of));
    host.follow();
  }

  win.addEventListener("pointerdown", () => { press = null; eat = false; }, true);
  panel.addEventListener("pointerdown", (e) => {
    const field = drag || e.button !== 0 || e.ctrlKey ? null : fieldAt(e.target);
    if (field) press = { field, name: field.dataset.field, place: host.place(), on: e.target, id: e.pointerId, x: e.clientX };
  });
  // A press on a label gives its field the keyboard, as one on its icon does by itself; a token's opens its list, the same.
  panel.addEventListener("click", (e) => { const label = e.target.closest?.(".lbl.drag"), field = label && fieldAt(label); if (field) (chipOf(field) ? chipOf(field).click() : inputOf(field).focus()); });
  win.addEventListener("pointermove", (e) => {
    const now = drag || press;
    if (!now || e.pointerId !== now.id) return;
    if (e.buttons & ~1) { eat = true; press = null; return cancel(); } // a second button
    if (!(e.buttons & 1)) { press = null; return drag && release(e); } // let go where nothing told us
    if (drag) return go(e);
    if (Math.abs(e.clientX - press.x) >= THRESHOLD) begin(e);
  }, true);
  win.addEventListener("pointerup", (e) => { press = null; if (drag && e.pointerId === drag.id) release(e); }, true);
  win.addEventListener("pointercancel", (e) => { if (press?.id === e.pointerId) press = null; if (drag?.id === e.pointerId) cancel(); }, true);
  win.addEventListener("lostpointercapture", (e) => { if (drag?.id === e.pointerId) cancel(); }, true);
  win.addEventListener("mousedown", (e) => { if (drag && e.button) { e.preventDefault(); e.stopImmediatePropagation(); cancel(); } }, true);
  win.addEventListener("contextmenu", (e) => { if (drag || eat) { e.preventDefault(); e.stopImmediatePropagation(); cancel(); } }, true);
  win.addEventListener("click", (e) => { if (eat && e.detail !== 0) { eat = false; e.preventDefault(); e.stopImmediatePropagation(); } }, true); // detail 0: a click by a key
  win.addEventListener("blur", (e) => { if (e.target === win || e.target === doc) { press = null; cancel(); } }, true);
  // The Esc is the drag's: the layer stays selected, and the Mac app doesn't beep (C4, C5).
  win.addEventListener("keydown", (e) => { if (drag && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); cancel(); } }, true);
  // ↑ and ↓ on a token's chip: the next token of its list, one step each; at either end nothing. Never the canvas's (C5).
  panel.addEventListener("keydown", (e) => {
    const chip = (e.key === "ArrowUp" || e.key === "ArrowDown") && !e.metaKey && !e.ctrlKey && e.target.closest?.(".chip"), field = chip && chip.closest(".fld");
    if (!field) return;
    e.preventDefault(); e.stopPropagation();
    const f = host.field(inputOf(field)), d = field.classList.contains("color") ? null : f?.drag;
    if (!d || !(d.alone || hasOrder(d.value(d.token)))) return void host.say(DRAG_SAYS.unordered(field.dataset.field.replace(/^(Selection colour) .*|^(Effect \d+) value$/, "$1$2"), chip.dataset.name));
    if (!host.ready()) return; // the last step is still being drawn
    const plan = planOf(field, "token"), by = (e.key === "ArrowUp" ? 1 : -1) * host.steps(); // held while the panel was drawn again: as many as came (field-keys.js)
    if (!plan) return;
    for (const it of plan.items) it.text = it.list[Math.max(0, Math.min(it.list.length - 1, it.at + by))];
    if (plan.items.every(same)) return;
    host.keepChip(f.name);
    host.write(() => { for (const it of plan.items) if (!same(it)) commit(it); }, true);
  });
  return { drawn() { cancel(); mark(); }, dragging: () => drag?.field.dataset.field || null };
}

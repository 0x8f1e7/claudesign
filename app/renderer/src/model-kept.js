// What a model changes in an instance that only its component can change. An answer can add, remove, move, split or retag the
// elements inside an instance, change words that stand beside other layers, or take its tie away: none of it can be kept as the
// instance's own change, so the next open lost it without a word (found fault, 2026-12-22). Here the instance keeps its
// component's layers and its link, with the words, classes, styles and attributes the answer changed on them as its own changes,
// and the designer's own; what the model made of it is handed back whole, for the one button that detaches it and uses it.
//
// Pure, on elements in no screen: nothing here reads the page or writes a file. app.js puts the answer in (putModel), draws the
// rows (keptNodes) and keeps the model's version for as long as the file is open. The words are all here, in one place.

import { INSTANCE, SRC, OF, OVERRIDES, VARIANT, declarationsOf, isPlace, onlyText, overridesOf, fillInstance, hasOwnContent, isPlaceholder, rootKeyOf, rootOf, keysNow, partByKey, ownerOf, detach } from "./instances.js";

const LAYER = "data-layer", nested = (el) => !!el.parentElement?.closest(`[${INSTANCE}]`), skipped = (n) => /^(script|noscript)$/i.test(n.localName);

// ── The words (ux, 2026-12-22) ──
const things = (list) => { const names = new Set(list.map((k) => k.name)), n = list.length, name = list[0].name;
  return n === 1 ? [`an instance of ${name}`, "its component"] : names.size === 1 ? [`${n} instances of ${name}`, "their component"] : [`${n} instances`, "their components"]; };
export const KEPT_WORDS = {
  none: "The model’s change wasn’t applied.", // the answer's text, when nothing else of it was applied: its summary would claim a change
  step: "only the component can change that", // why a step for that layer, or a screen's note, reads not done
  /** A screen left whole, as Baker can't tell where something of the designer's belongs in it: the answer's text, or the step's reason (§1). */
  whole(list) { const w = list.find((k) => k.whole); if (w) return w.beside ? KEPT_WORDS.beside(w) : KEPT_WORDS.apart; const names = [...new Set(list.map((k) => k.name))], why = "Nothing was applied to this screen: with the model’s version, something on it would have been lost or be there twice."; return !names.length ? `${why} Ask again to have another try.` : `${why} To get the rest, ask again and say to leave ${names.length === 1 ? `${names[0]} as it is` : names.length === 2 ? `${names[0]} and ${names[1]} as they are` : "its instances as they are"}.`; },
  apart: "This screen changed while the model worked. The two versions couldn’t be put together without losing something or having it twice, so the screen was left as it was.", // the answer waits behind its button; kept in the chat, so true without it
  // A screen nobody touched, refused with those that were (k.beside, their names); k.tied: the screens something was moved between.
  beside: ({ beside: b, tied }) => `${b.length === 1 ? b[0] : "Other screens in this request"} changed while the model worked. ${tied ? `The model moved something between ${b.length === 1 ? "it" : "them"} and this screen, so` : "So"} this screen was left as it was too.`,
  tied: (names) => names.length === 2 ? `The model moved something between ${names.join(" and ")}. Use its version of both or of neither: with only one, something would be lost or be there twice.` : "The model moved something between these screens. Use its version of all of them or of none: with only some, something would be lost or be there twice.",
  here: (k) => `The model’s version is here while this file is open. Using it replaces everything changed ${k.root ? "on the screen" : "in this layer"} since the request.`,
  /** The lead over the rows. alone: nothing else of the answer was applied, so `none` just said it; rest: the rest was applied. */
  lead(all, { rest = false, alone = false } = {}) {
    const list = all.filter((k) => !k.whole), here = list.length < all.length ? [KEPT_WORDS.here(all.find((k) => k.whole && k.root) || all.find((k) => k.whole)), all.some((k) => k.tied) && KEPT_WORDS.tied(all.find((k) => k.tied).tied)].filter(Boolean).join(" ") : ""; if (!list.length) return here;
    const [what, whose] = things(list);
    return [`The model changed parts of ${what} that only ${whose} can change.`, !alone && "Those changes weren’t applied.", rest && "The rest was applied.", `Using the model’s version detaches ${list.length === 1 ? "it" : "that instance"}.`, here].filter(Boolean).join(" ");
  },
  /** The one line the chat keeps after the file is closed. used: how many now have the model's version. */
  saved(all, { rest = false, used = 0 } = {}) {
    const list = all.filter((k) => !k.whole); if (!list.length) return used ? "The model’s version was put in afterwards." : ""; // a refused screen's own sentence stands
    const [what, whose] = things(list), one = list.length === 1;
    return [`The model changed parts of ${what} that only ${whose} can change.`, one && used ? "It now has the model’s version, detached." : "Those changes weren’t applied.", rest && "The rest was applied.",
      !one && used > 0 && `${used} of the instances now ${used === 1 ? "has" : "have"} the model’s version, detached.`].filter(Boolean).join(" ");
  },
  /** The same thing changed while the model worked, by the designer or on disk (F6: never said to be theirs), and that stands. alone: nothing else of the answer was applied. */
  yours: (alone) => (alone ? "The model’s change wasn’t applied: the same thing changed while it worked, so it was left as it is." : "Some of the same things changed while the model worked, so they were left as they are."),
  fold: (list) => `${list.length} ${list.every((k) => k.root) ? "screens" : list.some((k) => k.whole) ? "versions" : "instances"}`,
  row: (k, screen = "") => k.whole ? (k.root || !screen ? k.name : `${k.name} · ${screen}`) : `${k.name}${k.words ? ` “${cut(k.words)}”` : ""}${screen ? ` · ${screen}` : ""}`,
  button: "Use the model’s version",
  buttonName: (k, screen) => k.root ? `Use the model’s version of ${k.name}` : `Use the model’s version of ${k.name}${k.words ? ` “${cut(k.words)}”` : ""} on ${screen}`,
  buttonTip: (k) => k.whole ? `Puts in the model’s version of ${k.name} and replaces everything changed there since the request. ⌘Z takes it back. ${k.tied ? `${KEPT_WORDS.tied(k.tied)} ` : ""}Nothing is sent to the model.` : `Detaches this ${k.name} and puts in the model’s version. Nothing is sent to the model.`,
  label: (k) => `Use the model’s version of ${k.name}`,
  offered: "Linked to its component", used: "Detached, with the model’s version", usedTip: "The model’s version is in use. ⌘Z takes it back.",
  lacks: "A component in it isn’t in this file any more.", notUsed: "Not in use", inUse: "The model’s version is in use",
  told: (k, screen = "") => k.whole ? `${k.root ? k.name : `${k.name} on ${screen}`} now has the model’s version.` : `${k.name} is detached, with the model’s version.`,
  gone: "Its screen isn’t in this file any more.", held: "Its screen holds code. Take the code out first.", missing: "It’s no longer on this screen.",
  detached: "It’s already detached.", undone: "The request was undone.", changed: "It has changed since, and the model’s version would replace that.",
  astray: "It can’t be put in as the screen is now: something on it would be lost or be there twice.",
};
const cut = (v) => { const c = [...v]; return c.length > 24 ? `${c.slice(0, 23).join("").trimEnd()}…` : v; };

/** What the model is told of it at the start of that answer, in the conversation. still: the instances still without its change, { name, screen } each. "" with none. */
export function KEPT_TOLD(still) {
  if (!still.length) return "";
  if (still.length === 1) return `Not applied on ${still[0].screen}: the layers or loose words added, removed, moved or retagged inside its ${still[0].name} instance. It kept ${still[0].name}'s own.`;
  return `Not applied: the layers or loose words added, removed, moved or retagged inside ${still.length} instances (${[...new Set(still.map((k) => k.name))].join(", ")}). They kept their components' own.`;
}

// ── Reading an instance ──
const direct = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join(" ").replace(/\s+/g, " ").trim();
const parts = (el) => { const out = [], walk = (n) => { for (const c of n.children) { if (skipped(c)) continue; out.push(c); if (!c.hasAttribute(INSTANCE)) walk(c); } }; walk(el); return out; };
/** An element as another is compared with: its attributes in any order, Baker's own left out (and, asked, where it sits). */
function read(el, { keys = false, place = true, loose = false } = {}) { // loose: however its markup is spaced
  const style = declarationsOf(el.getAttribute("style") || "");
  if (!place) for (const p of [...style.keys()]) if (isPlace(p)) style.delete(p);
  const attrs = [...el.attributes].filter((a) => a.name !== "style" && a.name !== LAYER && (!a.name.startsWith("data-bk-") || (keys && (a.name === OF || a.name === INSTANCE)))).map((a) => `${a.name}=${JSON.stringify(a.value)}`).sort();
  return `<${el.localName} ${attrs.join(" ")} ${[...style].map(([k, v]) => `${k}:${v}`).join(";")}>${[...el.childNodes].map((n) => (n.nodeType === 3 ? (loose ? n.data.replace(/\s+/g, " ").trim() : n.data) : n.nodeType === 1 ? read(n, { keys, loose }) : "")).join("")}</>`;
}
/** What only the component can change of an instance, as text: its elements, which of the component's each is, their order, and
 *  the words that stand beside other elements. A text's own words, a class, a style or an attribute is not in it: those are the
 *  instance's own to change, on the parts of an instance inside it too (stored as “its key/the part's”, overridesOf); which component and
 *  variant that one is of is not. keys: false when the answer has none: then what an instance inside holds is read whole, as nothing tells
 *  whose a word in it is. */
function shape(el, keys = true, top = true) {
  const of = keys && !top ? `:${el.getAttribute(OF) || ""}` : "";
  const kind = !top && el.hasAttribute(INSTANCE) ? `[${el.getAttribute(INSTANCE)}|${el.getAttribute(VARIANT) || ""}]` : "";
  if (kind && !keys && !onlyText(el)) return `${el.localName}{${[...el.childNodes].map((n) => (n.nodeType === 3 ? n.data.replace(/\s+/g, " ").trim() : n.nodeType === 1 ? read(n, { loose: true }) : "")).join("")}}`;
  if (onlyText(el)) return `${el.localName}${of}${kind}`;
  return `${el.localName}${of}${kind}(${direct(el)}|${[...el.children].filter((c) => !skipped(c) && c.localName !== "br").map((c) => shape(c, keys, false)).join(",")})`;
}
/** An instance as it is now, for “changed since”: all of it but its own id, where it sits, and what a save writes beside it. */
export const printOf = (el) => read(el, { keys: true, place: false });
/** Whether an answer wrote changes on an instance inside `now` (its data-bk-overrides, RULE.instance) that it wasn't sent: this one stores none of
 *  them. One left out says nothing. */
const askedInside = (now, sent) => { const inner = (el) => [...el.querySelectorAll(`[${INSTANCE}]`)], was = inner(sent), at = (c, el) => { const way = []; for (let n = c; n && n !== el; n = n.parentElement) if (n.hasAttribute(INSTANCE)) way.push(n.getAttribute(OF) || "?"); return way.join(); };
  return inner(now).some((c, i) => { const way = at(c, now), s = way.includes("?") ? was[i] : was.find((x) => at(x, sent) === way); return Object.keys(jsonOf(c)).length > 0 && JSON.stringify(jsonOf(c)) !== JSON.stringify(s ? jsonOf(s) : {}); }); };
const wordsIn = (el) => (el.textContent || "").replace(/\s+/g, " ").trim();
const outermost = (el) => [el, ...el.querySelectorAll(`[${INSTANCE}]`)].filter((n) => n.hasAttribute(INSTANCE) && !nested(n));
const jsonOf = (el) => { try { const o = JSON.parse(el.getAttribute(OVERRIDES) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch { return {}; } };

// ── An instance's own changes, one by one ──
// An override is read as single changes, so three versions of one instance can be compared: the words of an element, each attribute,
// each declaration, each class name. Map("key\nkind\nname" → its value as JSON).
const changesIn = (over) => {
  const out = new Map(), put = (k, kind, name, v) => out.set(`${k}\n${kind}\n${name}`, JSON.stringify(v));
  for (const [k, o] of Object.entries(over)) {
    if (!o || typeof o !== "object") continue;
    if (Array.isArray(o.lines)) put(k, "words", "", o.lines); else if (o.text != null) put(k, "words", "", [String(o.text)]);
    for (const kind of ["attrs", "style"]) for (const [n, v] of Object.entries(o[kind] || {})) put(k, kind, n, v);
    for (const how of ["add", "remove"]) for (const n of o.classes?.[how] || []) put(k, "classes", n, how);
  }
  return out;
};
const asOverrides = (changes) => {
  const out = {};
  for (const [id, json] of changes) {
    const [k, kind, name] = id.split("\n"), v = JSON.parse(json), o = (out[k] ||= {});
    if (kind === "words") { if (v.length > 1) o.lines = v; else o.text = v[0]; }
    else if (kind === "classes") ((o.classes ||= {})[v] ||= []).push(name);
    else (o[kind] ||= {})[name] = v;
  }
  return out;
};
/** Whether data-bk-overrides, as written, speaks of this change; a whole class or style in it speaks of every name. */
const speaksOf = (json, id) => {
  const [k, kind, name] = id.split("\n"), o = json[k];
  if (!o || typeof o !== "object") return false;
  if (kind === "words") return o.text != null || Array.isArray(o.lines);
  if (kind === "classes") return o.attrs?.class !== undefined || !!o.classes?.add?.includes?.(name) || !!o.classes?.remove?.includes?.(name);
  return (!!o[kind] && name in o[kind]) || (kind === "style" && o.attrs?.style !== undefined);
};
const ownNames = (...els) => new Set(els.flatMap((el) => [...el.attributes].map((a) => a.name)).filter((n) => n !== LAYER && !n.startsWith("data-bk-")));
const classesOf = (el) => (el.getAttribute("class") || "").split(/\s+/).filter(Boolean);
const putStyle = (el, style) => { if (style.size) el.setAttribute("style", [...style].map(([p, v]) => `${p}: ${v}`).join("; ")); else el.removeAttribute("style"); };
/** `to`'s style with what `now` changed on `sent`; one the designer changed since is theirs. only: which declarations. drop: false when a missing one says nothing. */
function mergeStyle(to, sent, now, { only = () => true, drop = true } = {}) {
  const [a, b, c] = [to, sent, now].map((el) => declarationsOf(el.getAttribute("style") || ""));
  for (const p of new Set([...b.keys(), ...c.keys()])) if (only(p) && b.get(p) !== c.get(p) && a.get(p) === b.get(p)) { if (c.has(p)) a.set(p, c.get(p)); else if (drop) a.delete(p); }
  return a;
}
/** What `now` changed on `sent`, put on `to` where the designer hasn't changed it since, element by element: three copies of one instance with the same layers in the same places. */
function mergeSame(to, sent, now) {
  for (const n of ownNames(sent, now)) {
    if (sent.getAttribute(n) === now.getAttribute(n)) continue;
    if (n === "style") putStyle(to, mergeStyle(to, sent, now));
    else if (n === "class") { const b = classesOf(sent), c = classesOf(now), names = [...new Set([...classesOf(to).filter((x) => c.includes(x) || !b.includes(x)), ...c.filter((x) => !b.includes(x))])]; if (names.length) to.setAttribute("class", names.join(" ")); else to.removeAttribute("class"); }
    else if (to.getAttribute(n) !== sent.getAttribute(n)) continue; // the designer's since
    else if (now.hasAttribute(n)) to.setAttribute(n, now.getAttribute(n)); else to.removeAttribute(n);
  }
  if (onlyText(now)) { if (now.innerHTML !== sent.innerHTML && to.innerHTML === sent.innerHTML) to.replaceChildren(...[...now.childNodes].map((n) => n.cloneNode(true))); return to; }
  const [a, b, c] = [to, sent, now].map((el) => [...el.children].filter((x) => !skipped(x) && x.localName !== "br"));
  a.forEach((x, i) => mergeSame(x, b[i], c[i]));
  return to;
}

/** An empty instance in an answer (RULE.fileComponents has a model write one so), where the instance around it has its own of that component and
 *  it isn't there: it is that one, as it was sent. Any other is one more, a change only the component can make. */
function ownOnes(now, given) {
  const TIE = [INSTANCE, SRC, VARIANT], tie = (n) => TIE.map((a) => n.getAttribute(a)).join("|"), inside = (el) => [...el.querySelectorAll(`[${INSTANCE}]`)].filter((n) => ownerOf(n) === el);
  const here = new Set(inside(now).map((n) => n.getAttribute(OF))), own = inside(given).filter((n) => n.hasAttribute(OF) && !here.has(n.getAttribute(OF)));
  for (const n of inside(now)) {
    if (!isPlaceholder(n) || n.textContent.trim() || [...n.attributes].some((a) => a.name !== LAYER && !TIE.includes(a.name))) continue;
    const i = own.findIndex((x) => tie(x) === tie(n));
    if (i >= 0) n.replaceWith(own.splice(i, 1)[0].cloneNode(true));
  }
}
/** The part an instance shows for a stored change's key, from its own by key (at); in an instance inside it, “its key/the part's”. */
function partAt(at, id) {
  const [first, ...way] = id.split("/");
  return way.reduce((n, k) => n && ([...n.querySelectorAll(`[${OF}]`)].find((c) => c.getAttribute(OF) === k && ownerOf(c) === n) || null), at.get(first) || null);
}
const outside = (el, root) => { for (let n = el; n; n = n.parentElement) { if (n !== el && n.hasAttribute(INSTANCE)) return false; if (n === root) return true; } return true; };
const allOf = (root) => [root, ...root.querySelectorAll("*")].filter((n) => outside(n, root) && !skipped(n));
/** `what` into `p`, whose words are those around `n` in its parent, between the same words. earlier: the layers before n, as they are in p. */
function amongWords(what, n, p, earlier) {
  const lead = [...n.parentElement.childNodes]; let left = lead.slice(0, lead.indexOf(n)).reduce((s, x) => s + (x.nodeType === 3 ? x.data.length : 0), 0);
  for (const c of [...p.childNodes]) {
    if (c.nodeType === 3) {
      if (left < c.data.length) { if (left) { p.insertBefore(p.ownerDocument.createTextNode(c.data.slice(0, left)), c); c.data = c.data.slice(left); } p.insertBefore(what, c); return true; }
      left -= c.data.length;
    } else if (!left && !earlier.has(c)) { p.insertBefore(what, c); return true; }
  }
  p.append(what); return true;
}
/** `node` into `into`, a later form of the tree `from`, where `el` is in `from`: after the sibling before it, before the one after it, or
 *  in its parent. A parent that is gone is put back around it, unless something it held is elsewhere now: then the answer took the wrapper away.
 *  put: what was put back already (from's element → into's). Among words, it goes between the same words; false: they are other words now,
 *  so its place there can't be told (it is put beside its neighbours). */
function placeAs(node, el, from, into, put = new Map()) {
  const kind = (n) => `${n.localName}.${n.getAttribute("class") || ""}`;
  const at = (n) => {
    if (n === from) return into;
    if (put.has(n)) return put.get(n);
    const id = n.getAttribute(LAYER);
    if (id) return allOf(into).find((x) => x.getAttribute(LAYER) === id) || null;
    const p = at(n.parentElement), like = (x) => !x.hasAttribute(LAYER) && kind(x) === kind(n);
    return (p && !p.hasAttribute(INSTANCE) && [...p.children].filter(like)[[...n.parentElement.children].filter(like).indexOf(n)]) || null;
  };
  for (let n = el, what = node; ; ) {
    const parent = n.parentElement, p = at(parent), all = [...parent.children], i = all.indexOf(n), ok = (x) => x && x !== into && x !== what && (!p || x.parentElement === p);
    const words = (el) => [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.data).join(""), among = p && !p.hasAttribute(INSTANCE) && !!words(parent).trim();
    if (among && words(p) === words(parent)) return amongWords(what, n, p, new Set(all.slice(0, i).map(at)));
    const before = all.slice(0, i).reverse().map(at).find(ok), after = !before && all.slice(i + 1).map(at).find(ok);
    if (before) return before.after(what), !among;
    if (after) return after.before(what), !among;
    if (p) { const lead = [...parent.childNodes].slice(0, [...parent.childNodes].indexOf(n)).some((x) => x.nodeType === 3 && x.data.trim()), first = !i && !lead && p.childNodes[0]; first ? p.insertBefore(what, first) : p.append(what); return !among; } // first, unless words stood before it
    if (!all.some(at)) { const shell = parent.cloneNode(false); shell.append(what); put.set(parent, shell); what = shell; }
    n = parent;
  }
}
/** The layers of `old`, an instance, that `now`, what the answer made of it, hasn't got and `next`, the answer, has outside every instance:
 *  by their key; or, their key left out, as they were, where `was` had no such layer. */
function movedOut(old, now, next, was) {
  const there = new Set(parts(now).map((c) => c.getAttribute(OF))), had = allOf(was), out = [];
  const keyless = there.size === 1 && there.has(null); // no key left in it: only a key found outside tells
  const free = allOf(next).filter((n) => n !== next && !n.hasAttribute(INSTANCE));
  for (const part of parts(old)) {
    const key = part.getAttribute(OF);
    if (key === null || part.localName === "br" || there.has(key) || had.some((n) => n.getAttribute(OF) === key) || out.some((o) => o.getAttribute(OF) === key || o.querySelector(`[${OF}="${key}"]`))) continue;
    const as = read(part), isNew = (n) => !had.some((w) => (n.hasAttribute(LAYER) && w.getAttribute(LAYER) === n.getAttribute(LAYER)) || read(w) === as);
    const el = free.find((n) => n.getAttribute(OF) === key) || (!keyless && free.find((n) => !n.hasAttribute(OF) && read(n) === as && isNew(n)));
    if (el && !out.some((o) => o.contains(el))) out.push(el);
  }
  return out.filter((el) => !out.some((o) => o !== el && o.contains(el)));
}
// ── The backstop ──
// Under every rule here, one count (review, 2026-12-22; D4, F6): what stood on the screens the answer is about, against what the answer
// holds and what the screens end up with, all of them together. Each layer of the designer's outside instances, each instance, and each
// word of its own on one, that the answer still holds somewhere, a version kept out included, is on a screen in the end, as often as
// before unless the answer itself copied it. What is missing goes back where it was; where that can't be done surely, the answer isn't
// put in that screen at all. What the answer holds nowhere was taken away.
const flat = (v) => v.replace(/\s+/g, " ").trim();
/** Every word under an element, its texts apart by a space. skip(el): what isn't read. */
const textOf = (root, skip = () => false) => { const out = [], walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) out.push(c.data); else if (c.nodeType === 1 && !/^(script|noscript|style)$/i.test(c.localName) && !skip(c)) walk(c); } }; if (!skip(root)) walk(root); return flat(out.join(" ")); };
const LETTER = /[\p{L}\p{N}]/u;
/** How often words stand in a text, as whole words. */
const count = (text, w) => { let n = 0; for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) { const a = text[i - 1], b = text[i + w.length]; if (!(a && LETTER.test(a) && LETTER.test(w[0])) && !(b && LETTER.test(b) && LETTER.test(w.at(-1)))) n++; } return n; };
/** An element's words, each text's by itself. */
const leaves = (el) => { const l = [el, ...el.querySelectorAll("*")].filter((n) => !skipped(n) && onlyText(n)).map((n) => textOf(n)).filter(Boolean); return l.length ? l : [textOf(el)]; };
/** The words data-bk-overrides puts on an instance. */
const wordsAsked = (el) => Object.values(jsonOf(el)).filter((o) => o && typeof o === "object").map((o) => flat(Array.isArray(o.lines) ? o.lines.join(" ") : String(o.text ?? ""))).filter(Boolean);
/** A layer with no words: a picture by its address, an icon by what it draws, any other by its tag; "" for one with words or layers. */
const pictureOf = (el) => (el.localName === "br" || el.parentElement?.closest("svg") ? "" : el.localName === "svg" ? `svg ${[...el.children].map((c) => read(c)).join("")}` : el.firstElementChild || el.textContent.trim() ? "" : `${el.localName} ${el.getAttribute("src") || ""}`);
const picturesIn = (root) => [root, ...root.querySelectorAll("*")].filter((n) => !skipped(n)).map(pictureOf).filter(Boolean);
const idsIn = (root) => new Set([root, ...root.querySelectorAll(`[${LAYER}]`)].map((n) => n.getAttribute(LAYER)).filter(Boolean));

/** What the net under a version's button counts by: the screen as this answer leaves it (as it was, when it is refused), and the answer. */
function countOf(x, k, items) {
  const left = x.back ? x.was : x.next, all = (y) => sumOf([tally(y.answer), askedOf(y.answer)]);
  k.count = { then: tally(left), thenRest: tally(left, { skip: (n) => n.getAttribute(LAYER) === k.layer }), raw: all(x), all: sumOf(items.map(all)) };
}
/** The items of one answer, settled one by one: { was, raw (as the model sent it), next, kept, fresh (instances the answer added) }. → each
 *  with next right by the count, back: true where it is `was` again; and each version with what its button moves (versionIn). */
function backstop(items, bodyOf) {
  const sentLayer = (x, id) => (id && x.sent && allOf(x.given || x.sent).find((n) => n.getAttribute(LAYER) === id)) || null;
  if (!items.some((x) => x.kept.length)) return;
  const all = items.filter((x) => x.was), sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
  const find = (x, el) => (el === x.was ? (x.next.hasAttribute(INSTANCE) && !el.hasAttribute(INSTANCE) ? null : x.next) : el.hasAttribute(LAYER) ? allOf(x.next).find((n) => n.getAttribute(LAYER) === el.getAttribute(LAYER)) || null : null);
  // What stood there: words, each with the layer or the instance it is of; pictures; names.
  const things = [];
  for (const x of all) for (const el of allOf(x.was)) {
    if (el.hasAttribute(INSTANCE)) {
      const body = bodyOf(x, el), own = !body || hasOwnContent(el, body) ? parts(el).filter((p) => onlyText(p) && !p.hasAttribute(INSTANCE)).map((p) => textOf(p)) : Object.values(overridesOf(el, body)).map((o) => flat(Array.isArray(o.lines) ? o.lines.join(" ") : String(o.text ?? "")));
      for (const w of new Set(own)) if (w) things.push({ x, el, w, own: true });
    } else {
      for (const w of onlyText(el) ? [textOf(el)] : [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => flat(n.data))) if (w && !el.closest("svg")) things.push({ x, el, w });
      const p = pictureOf(el); if (p) things.push({ x, el, p });
    }
  }
  // A layer of an instance the answer copied inside it is the answer's copy: read once. asked: words it wrote in data-bk-overrides anew.
  const copies = (root) => { const out = new Set(); for (const w of [root, ...root.querySelectorAll(`[${INSTANCE}]`)]) if (w.hasAttribute(INSTANCE)) { const met = new Map(); for (const p of parts(w)) { const k = p.getAttribute(OF); if (k === null) continue; if (met.has(k) && met.get(k) === textOf(p)) out.add(p); else met.set(k, textOf(p)); } }
    return out; };
  // Of an instance the answer added, the component's own words are no one's.
  const givenIn = (x) => { const out = copies(x.raw), old = new Set(x.pairs.map(x.rawOf)); for (const w of outermost(x.raw)) { const body = old.has(w) ? null : x.bodyOf(w); if (body) for (const p of parts(w)) { const k = p.getAttribute(OF), its = k !== null && partByKey(body, k); if (its && onlyText(p) && textOf(p) === textOf(its)) out.add(p); } } return (n) => out.has(n); };
  const askedIn = (root) => [root, ...root.querySelectorAll(`[${OVERRIDES}]`)].flatMap(wordsAsked);
  const before = all.map((x) => textOf(x.was)), sent = items.map((x) => textOf(x.raw, givenIn(x))), stood = new Set(items.flatMap((x) => [x.was, x.sent]).filter(Boolean).flatMap(askedIn)), more = items.map((x) => askedIn(x.raw).filter((w) => !stood.has(w)).join(" \n "));
  const once = (f) => { const seen = new Map(); return (w) => { if (!seen.has(w)) seen.set(w, f(w)); return seen.get(w); }; }; // a word is counted once in what doesn't change
  const S = once((w) => sum(before, (t) => count(t, w))), A = once((w) => sum(sent, (t) => count(t, w))), P = (list, p) => sum(list, (l) => l.filter((q) => q === p).length);
  const picsWas = all.map((x) => picturesIn(x.was)), picsRaw = items.map((x) => picturesIn(x.raw));
  let own, pics; // the screens as they end up: their words, of an instance the answer added its own alone; their pictures
  const look = () => {
    pics = items.map((x) => picturesIn(x.next));
    own = items.map((x) => [textOf(x.next, (n) => n.hasAttribute(INSTANCE) && x.fresh.has(n)), ...[...x.fresh].filter((n) => x.next === n || x.next.contains(n)).flatMap(wordsAsked)].join(" \n "));
  };
  const lacks = (t) => (t.w ? sum(own, (v) => count(v, t.w)) < Math.min(S(t.w), A(t.w)) : P(pics, t.p) < Math.min(P(picsWas, t.p), P(picsRaw, t.p)));
  const twice = (w) => sum(own, (v) => count(v, w)) > Math.max(S(w), A(w) + sum(more, (v) => count(v, w)));
  const giveUp = (x) => { if (x.was && !x.back) { x.back = true; x.next = x.was.cloneNode(true); x.fresh = new Set(); look(); } };
  look();
  // A component's layer the answer moved out of its instance is in the instance again: it leaves the place it was given, when that is the
  // designer's own layer. In a new one it would leave it empty.
  for (const x of all) for (const k of x.kept) if (k.old) for (const y of items) for (const el of movedOut(k.old, k.now, y.next, y.was || x.was)) {
    const w = textOf(el), mine = el.parentElement === y.next || (y.was && idsIn(y.was).has(el.parentElement.getAttribute(LAYER)));
    if (w && !twice(w)) continue;
    if (!mine) { giveUp(y); break; }
    el.remove(); look();
  }
  // What went only into a version kept out: back where it was, whole.
  for (const x of all) {
    const put = new Map(), done = new Set(), names = idsIn(x.raw), other = items.filter((y) => y !== x).map((y) => [idsIn(y.raw), y.was ? idsIn(y.was) : new Set()]);
    const back = (el) => {
      const there = find(x, el);
      if (el === x.was || (x.next.hasAttribute(INSTANCE) && !x.was.hasAttribute(INSTANCE))) return giveUp(x);
      const node = el.cloneNode(true), here = idsIn(x.next);
      if (there) { // it is there, without these words of it
        there.replaceWith(node);
        if (el.hasAttribute(INSTANCE) && !x.kept.some((k) => k.layer === el.getAttribute(LAYER))) { const v = [x.raw, ...x.raw.querySelectorAll(`[${LAYER}]`)].find((n) => n.getAttribute(LAYER) === el.getAttribute(LAYER)) || there; x.kept.push({ name: el.getAttribute(INSTANCE), src: el.getAttribute(SRC), layer: el.getAttribute(LAYER), words: wordsIn(el), html: v.outerHTML, now: v, old: el, ...(x.sent && sentLayer(x, el.getAttribute(LAYER)) && printOf(sentLayer(x, el.getAttribute(LAYER))) !== printOf(el) ? { since: true } : {}) }); }
      } else {
        for (const n of [...node.querySelectorAll(`[${LAYER}]`)]) if (here.has(n.getAttribute(LAYER))) n.remove(); // a layer of it the answer put elsewhere is there
        if (placeAs(node, el, x.was, x.next, put) === false) return giveUp(x); // the words around it are others now
      }
      put.set(el, node); done.add(el); look();
    };
    for (const el of allOf(x.was)) {
      if (x.back) break;
      if (el.parentElement && done.has(el.parentElement)) { done.add(el); continue; }
      const id = el.getAttribute(LAYER);
      if (id && !find(x, el) && (names.has(id) || other.some(([a, b]) => a.has(id) && !b.has(id)))) { back(el); continue; }
      for (const t of things) if (t.el === el && !x.back && lacks(t) && !(find(x, el) && (t.w ? count(textOf(find(x, el)), t.w) : pictureOf(find(x, el)) === t.p))) { back(el); break; }
    }
  }
  // Counted again. Not as it should be: the screens it concerns are left as the designer has them; if that isn't enough, all of them.
  const wrong = () => things.filter((t) => lacks(t) || (t.w && twice(t.w)));
  for (const t of wrong()) for (const x of all) if (x === t.x || (t.w && count(textOf(x.was), t.w) !== count(textOf(x.raw), t.w))) giveUp(x);
  if (wrong().length) all.forEach(giveUp);
  // What a version's button moves with it.
  for (const x of all) for (const k of x.kept) if (k.old) {
    const its = (n) => !n.hasAttribute(OF) && parts(k.old).some((p) => p.localName === n.localName && textOf(p) === textOf(n)); // a layer of the component's, its key left out
    const inIt = [k.now, ...k.now.querySelectorAll("*")], had = new Set(parts(k.old).map((p) => p.getAttribute(OF))), inner = new Set(parts(k.old).filter((p) => p.hasAttribute(INSTANCE)).map((p) => `${p.getAttribute(OF)} ${p.getAttribute(INSTANCE)}`)), said = x.said ? x.said(k) : new Set(allOf(x.raw).map((n) => n.getAttribute(LAYER))), done = new Set(), used = new Set();
    for (const el of allOf(x.was)) {
      if (el.parentElement && done.has(el.parentElement)) { done.add(el); continue; }
      const id = el.getAttribute(LAYER), w = textOf(el);
      if (!id || el === x.was || el.contains(k.old) || id === k.layer) continue;
      const left = said.has(id) && allOf(x.raw).find((n) => n.getAttribute(LAYER) === id); // the answer has it in its place still, with words of it
      if (said.has(id) && !(left && w && leaves(el).every((v) => !count(textOf(left), v)))) continue;
      const at = inIt.findIndex((n, i) => i && !used.has(n) && (n.getAttribute(LAYER) === id || (!n.hasAttribute(LAYER) && !its(n) && !(n.hasAttribute(OF) && had.has(n.getAttribute(OF)) && (!n.hasAttribute(INSTANCE) || inner.has(`${n.getAttribute(OF)} ${n.getAttribute(INSTANCE)}`))) && (w ? textOf(n) === w : !!pictureOf(el) && pictureOf(n) === pictureOf(el)))));
      if (at > 0) { (k.ins ||= []).push({ id, at, as: [sentLayer(x, id) || el, left].filter(Boolean).map((n) => read(n)), ...(left && !onlyText(el) ? { left, stood: read(find(x, el) || el) } : {}) }); done.add(el); used.add(inIt[at]); }
    }
    if (x.sent) { const here = idsIn(x.was); inIt.forEach((n, i) => { const id = n.getAttribute(LAYER); if (i && id && !here.has(id) && sentLayer(x, id)) (k.ins ||= []).push({ id, at: i, as: [] }); }); } // one the designer deleted while the model worked
    if (k.ins) { const out = new Set([x, ...items].flatMap((y) => [...idsIn(y.raw)])), now = idsIn(k.now); k.else = [...idsIn(x.was)].filter((id) => out.has(id) && !now.has(id)); } // the answer has these, not in this version
    k.ins?.sort((a, b) => a.at - b.at); // the outer one first (versionIn)
    const outs = movedOut(k.old, k.now, x.raw, x.was).filter((el) => x.back || !x.next.querySelector(`[${OF}="${el.getAttribute(OF)}"]`) || !allOf(x.next).some((n) => n.getAttribute(OF) === el.getAttribute(OF)));
    if (outs.length) k.outs = outs.map((el) => ({ el, from: x.raw }));
    countOf(x, k, items);
  }
  // What a copy's layer became outside it: a plain layer.
  for (const x of items) { const had = new Set(x.was ? allOf(x.was).map((n) => n.getAttribute(OF)) : []); for (const n of allOf(x.next)) if (n.hasAttribute(OF) && !n.hasAttribute(INSTANCE) && !had.has(n.getAttribute(OF))) n.removeAttribute(OF); }
}

// ── The net (coordinator, 2026-12-26): one promise, for an answer put in and for the button ──
// What stands on the screens after holds every layer and every word of the designer's and of the answer's, each as often as they have it,
// but what one of them took out; else nothing is written, and one sentence says so. It knows nothing of how the two were put together:
// it counts what was sent, what the designer has, what the answer has and what came of them, whatever a rule above made of it.
const WORD = /[\p{L}\p{N}\p{M}]+|[^\s\p{L}\p{N}\p{M}]/gu;
const add = (m, key, n = 1) => { if (n) m.set(key, (m.get(key) || 0) + n); return m; };
const askedOf = (root) => { const m = new Map(); for (const n of [root, ...root.querySelectorAll(`[${OVERRIDES}]`)]) for (const w of wordsAsked(n)) for (const x of w.match(WORD) || []) add(m, x); return m; };
/** What an element holds, each with how often: every word, every picture by its address, every link by where it goes; and, asked, every
 *  layer by its name and every instance by its component's, those in no instance. skip(el): left out with all in it. bodyOf: a component's
 *  own words and links on an instance of it are no one's, and left out; so are those of an older version of it (older). */
function tally(root, { skip = () => false, bodyOf = null, names = false, older = null } = {}) {
  const m = new Map(), its = new Set();
  if (bodyOf) for (const w of outermost(root)) { const body = bodyOf(w); if (body) for (const p of parts(w)) { const k = p.getAttribute(OF), own = k !== null && partByKey(body, k); if (onlyText(p) && ((own && textOf(p) === textOf(own)) || older?.has(`${k} ${textOf(p)}`))) its.add(p); } }
  const walk = (n, inside) => {
    if (/^(script|noscript|style)$/i.test(n.localName) || skip(n) || its.has(n)) return;
    if (names && !inside) { if (n !== root && n.hasAttribute(LAYER)) add(m, `layer ${n.getAttribute(LAYER)}`); if (n.hasAttribute(INSTANCE)) add(m, `instance ${n.getAttribute(INSTANCE)}`); }
    const to = n.getAttribute("data-go") || n.getAttribute("href"), pic = pictureOf(n), within = inside || n.hasAttribute(INSTANCE);
    if (to && to !== "#" && !(within && bodyOf)) add(m, `link ${to}`);
    if (/^(img|svg|video|picture|canvas|input) /.test(pic)) return void add(m, pic); // a box left empty is no picture
    for (const c of n.childNodes) if (c.nodeType === 3) (c.data.match(WORD) || []).forEach((w) => add(m, w)); else if (c.nodeType === 1) walk(c, within);
  };
  walk(root, false); return m;
}
const sumOf = (list) => { const m = new Map(); for (const x of list) for (const [k, n] of x) add(m, k, n); return m; };
/** The least there may be of one thing: sent s times, the designer has w, the answer a. What one took out is out; what one added is there. */
const least = (w, s, a) => (w < s && a < s ? Math.max(0, w + a - s) : Math.min(w, a + Math.max(0, w - s)));
const most = (w, s, a) => Math.max(w, a + w - s);
/** The words of each line that has layers in it, by its name. */
const linesIn = (root) => { const m = new Map(); for (const n of allOf(root)) if (n.hasAttribute(LAYER) && !n.hasAttribute(INSTANCE) && n.firstElementChild && direct(n)) m.set(n.getAttribute(LAYER), textOf(n).match(WORD) || []); return m; };
/** Whether a line's words are in an order that neither has: two of them the other way round than in one, and not so in the other. */
function outOfOrder(line, a, b) {
  const at = (l) => { const m = new Map(), twice = new Set(); (l || []).forEach((w, i) => (m.has(w) ? twice.add(w) : m.set(w, i))); for (const w of twice) m.delete(w); return m; }, [A, B] = [at(a), at(b)], own = [...at(line).keys()];
  const turned = (X, Y, u, v) => X.has(u) && X.has(v) && X.get(u) > X.get(v) && !(Y.has(u) && Y.has(v) && Y.get(u) < Y.get(v));
  return own.some((u, i) => own.slice(i + 1, own.length > 600 ? i + 2 : undefined).some( /* a very long one: each with the next */(v) => turned(A, B, u, v) || turned(B, A, u, v)));
}
/** One answer's screens against the promise: each { was, sent, raw (the answer), next, kept, back, yours, bodyOf }. → the items it isn't
 *  kept for; none: all is well. The answer's own words count where it was put in and nothing of the designer's stands over it: on the
 *  screen, or in a version its button has. */
function broken(items) {
  // Words an instance had when it was sent, where it has its component's now: it followed the component since.
  const olderIn = (x) => { const out = new Set(); if (x.sent && x.was) for (const w of outermost(x.was)) { const s = outermost(x.sent).find((n) => n.getAttribute(LAYER) === w.getAttribute(LAYER)), body = s && x.bodyOf(w); if (body) for (const p of parts(w)) { const k = p.getAttribute(OF), own = k !== null && partByKey(body, k), then = own && onlyText(p) && textOf(p) === textOf(own) && parts(s).find((q) => q.getAttribute(OF) === k); if (then && onlyText(then) && textOf(then) !== textOf(p)) out.add(`${k} ${textOf(then)}`); } } return out; };
  // Each instance is read as the screen's own of that name is: that one may show an older version of its component.
  const bodyIn = (x) => { const m = new Map((x.was ? outermost(x.was) : []).map((w) => [`${w.getAttribute(INSTANCE)} ${w.getAttribute(LAYER)}`, w])); return (w) => x.bodyOf(m.get(`${w.getAttribute(INSTANCE)} ${w.getAttribute(LAYER)}`) || w); };
  const of = (f) => sumOf(items.map(f)), none = new Map(), read1 = (x, el) => (el ? tally(el, { bodyOf: bodyIn(x), names: true, older: olderIn(x) }) : none);
  for (const x of items) x.net = { W: read1(x, x.was), S: read1(x, x.sent || x.was), A: read1(x, x.answer), R: read1(x, x.raw), N: read1(x, x.next) }; // A: as the model sent it, whatever the merge left out of it
  const asked = of((x) => { const had = askedOf(x.sent || x.was || x.raw.ownerDocument.createElement("i")), m = new Map(); for (const [k, n] of askedOf(x.raw)) add(m, k, Math.max(0, n - (had.get(k) || 0))); return m; });
  // An instance the answer sent back with no keys: nothing tells its component's words in it, so they aren't read as another's still there.
  // Nor is a word it asked another for, in data-bk-overrides, with the old one still drawn.
  const rewrote = (x) => outermost(x.raw).flatMap((w) => { const json = jsonOf(w), had = new Set([x.sent, x.was].filter(Boolean).flatMap((r) => [r, ...r.querySelectorAll(`[${OVERRIDES}]`)]).flatMap(wordsAsked)); return parts(w).filter((p) => { const o = json[p.getAttribute(OF)], v = o && typeof o === "object" && (o.text ?? o.lines) != null ? flat(Array.isArray(o.lines) ? o.lines.join(" ") : String(o.text ?? "")) : ""; return v && v !== textOf(p) && !had.has(v); }).map((p) => tally(p)); });
  const loose = of((x) => sumOf(x.kept.filter((k) => ![...k.now.querySelectorAll("*")].some((c) => c.hasAttribute(OF))).map((k) => { const body = x.bodyOf(k.old || k.now); return body ? tally(body) : none; }).concat(rewrote(x))));
  const [W, S, A, N] = ["W", "S", "A", "N"].map((k) => of((x) => x.net[k])), bad = new Set(), n = (m, k) => m.get(k) || 0;
  for (const k of new Set([...W.keys(), ...N.keys()])) if (n(N, k) < least(n(W, k), n(S, k), Math.max(0, n(A, k) - n(loose, k))) || (n(N, k) > Math.max(k.startsWith("layer ") && !n(S, k) ? 1 : 0, most(n(W, k), n(S, k), n(A, k)) + n(asked, k)) && !k.startsWith("instance "))) bad.add(k); // a layer's name Baker gave: once
  const put = items.filter((x) => !x.back && !x.yours);
  if (put.length) { const sum = (f) => sumOf(put.map(f)), [w, s, a] = ["W", "S", "R"].map((k) => sum((x) => x.net[k])), held = sum((x) => sumOf([tally(x.next, { bodyOf: bodyIn(x), skip: (n) => n.hasAttribute(INSTANCE) && x.kept.some((k) => k.layer && k.layer === n.getAttribute(LAYER)) }), ...x.kept.map((k) => tally(k.now, { bodyOf: bodyIn(x) }))])); for (const [k, v] of a) if (!/^(layer|instance) /.test(k) && v > n(s, k) && n(held, k) < least(v, n(s, k), n(w, k))) bad.add(k); }
  const out = new Set(items.filter((x) => [...bad].some((k) => new Set(Object.values(x.net).map((m) => n(m, k))).size > 1)));
  for (const x of items) if (x.was && !x.back) { const [a, b] = [linesIn(x.was), linesIn(x.raw)]; for (const [id, line] of linesIn(x.next)) if (outOfOrder(line, a.get(id), b.get(id))) out.add(x); }
  return bad.size && !out.size ? items : [...out];
}

// ── What the designer did while the model worked, outside instances (third review, 2026-12-26; C6, D4) ──
/** The designer's own changes since `sent` was given to the model, put on `next`, its answer: a layer's words, attributes and styles, one
 *  added, deleted, moved, or detached meanwhile. Theirs stands where the answer changed, moved or removed the same. → { next, sure (false:
 *  not all of what they did could be told or placed, so the answer isn't to be put in), yours (the answer had changed the same) }. An
 *  instance's inside is settle's. */
export function broughtSince(was, sent, next) {
  if (!was || !sent || read(was, { keys: true }) === read(sent, { keys: true })) return { next, sure: true, yours: false };
  const tried = bring(was, sent, sent.cloneNode(true)); // on what was sent, it must give the screen as it is now: else something they did isn't one of these
  const bare = (el) => { const c = el.cloneNode(true); for (const n of [c, ...c.querySelectorAll("*")]) if (n.hasAttribute(INSTANCE) && outside(n, c)) { n.replaceChildren(); for (const a of [...n.attributes]) if (a.name !== INSTANCE && a.name !== LAYER) n.removeAttribute(a.name); } return read(c, { keys: true, loose: true }); };
  const same = !!tried.next && bare(tried.next) === bare(was), { nameless, guessed } = namesBack(sent, next), many = namesIn(next), plain = next.cloneNode(true), got = bring(was, sent, next);
  const words = textOf(was), its = textOf(plain), end = got.next ? textOf(got.next) : "", whole = leaves(was).every((w) => count(end, w) >= Math.min(count(words, w), count(its, w))); // the answer can put a layer's words in another, which the designer changed or deleted
  const sure = same && whole && !!got.next && !guessed.some((g) => theirs(g, was, sent)) && allThere(was, sent, got.next, many, nameless);
  return { next: sure ? got.next : plain, sure, yours: got.yours }; // not sure: a version kept out is what the answer made, with nothing brought to it
}
/** Every name under an element, inside its instances too, with how often. */
const namesIn = (root) => { const m = new Map(); for (const n of root.querySelectorAll(`[${LAYER}]`)) { const id = n.getAttribute(LAYER); m.set(id, (m.get(id) || 0) + 1); } return m; };
/** The outermost of each name outside instances; "": the top one, whatever its id. */
const byName = (root) => { const m = new Map(); for (const n of allOf(root)) { const id = n === root ? "" : n.getAttribute(LAYER); if (id !== null && !m.has(id)) m.set(id, n); } return m; };
const parentName = (n, root) => { for (let p = n.parentElement; p; p = p.parentElement) { if (p === root) return ""; const id = p.getAttribute(LAYER); if (id) return id; } return null; };
/** Whether the designer changed this layer itself: its tag, tie, attributes or own words, not what it holds. */
const changedSelf = (w, s) => w.localName !== s.localName || w.hasAttribute(INSTANCE) !== s.hasAttribute(INSTANCE) || (w.hasAttribute(INSTANCE) ? printOf(w) !== printOf(s) : [...ownNames(w, s)].some((a) => w.getAttribute(a) !== s.getAttribute(a)) || direct(w) !== direct(s));
/** Whether a name given by place alone meets something the designer did, so that a wrong guess would lose it: they deleted or moved the
 *  layer, or changed it. The only one of its tag there, changed by them, is taken for it when their words or their whole layer stand anyway,
 *  or the answer left its words. */
function theirs({ id, only, reworded }, was, sent) {
  const w = byName(was).get(id), s = byName(sent).get(id), beside = (n, m) => [...n.parentElement.children].map((c) => c.getAttribute(LAYER)).filter((x) => x && m.has(x)).join("\n");
  if (!w || parentName(w, was) !== parentName(s, sent) || beside(w, byName(sent)) !== beside(s, byName(was))) return true;
  return changedSelf(w, s) && !(only && (!reworded || direct(w) !== direct(s) || w.hasAttribute(INSTANCE) !== s.hasAttribute(INSTANCE)));
}
/** The names an answer left out, given back where it is plain which layer is meant: the same as it was sent, or the only ones of their tag
 *  left in that place. → nameless: the tags of those that stay without one; guessed: the names given by place alone, which could be wrong. */
function namesBack(sent, next) {
  const guessed = [], has = namesIn(next), walk = (s, n, sure) => {
    const lost = [...s.children].filter((c) => c.hasAttribute(LAYER) && !has.has(c.getAttribute(LAYER))), bare = [...n.children].filter((c) => !c.hasAttribute(LAYER) && !skipped(c) && c.localName !== "br");
    const give = (a, b) => { b.setAttribute(LAYER, a.getAttribute(LAYER)); has.set(a.getAttribute(LAYER), 1); lost.splice(lost.indexOf(a), 1); bare.splice(bare.indexOf(b), 1); };
    if (sure) for (const a of [...lost]) { const b = bare.find((x) => read(x) === read(a)); if (b) give(a, b); }
    if (!sure) for (const tag of new Set(lost.map((a) => a.localName))) { const a = lost.filter((x) => x.localName === tag), b = bare.filter((x) => x.localName === tag); if (a.length === b.length) a.forEach((x, i) => { guessed.push({ id: x.getAttribute(LAYER), only: a.length === 1, reworded: direct(x) !== direct(b[i]) }); give(x, b[i]); }); }
    for (const c of s.children) { const id = c.getAttribute(LAYER), to = id && !c.hasAttribute(INSTANCE) && allOf(next).find((x) => x.getAttribute(LAYER) === id); if (to && !to.hasAttribute(INSTANCE)) walk(c, to, sure); }
  }, plain = !sent.hasAttribute(INSTANCE) && !next.hasAttribute(INSTANCE);
  const alike = () => { for (const [id, s] of byName(sent)) if (id && !has.has(id) && s.textContent.trim()) { // moved, into an instance too: the only one that reads the same
    const as = read(s), l = [...next.querySelectorAll(s.localName)].filter((n) => !n.hasAttribute(LAYER) && !n.hasAttribute(OF) && read(n) === as);
    if (l.length === 1) { l[0].setAttribute(LAYER, id); has.set(id, 1); }
  } };
  if (plain) walk(sent, next, true);
  alike(); // before any guess by place: a layer the answer added isn't the one it moved
  if (plain) { walk(sent, next, false); walk(sent, next, true); }
  return { guessed, nameless: new Set(allOf(next).filter((n) => n !== next && !n.hasAttribute(LAYER) && n.localName !== "br").map((n) => n.localName)) };
}
/** The merge counted: each layer the designer has that they changed or added, or that the answer still held, is there, once; what they
 *  changed as they have it, in the layer they put it in. nameless: a layer put back beside one of its tag without a name could be the same one twice. */
function allThere(was, sent, next, many, nameless) {
  const S = byName(sent), all = namesIn(next), here = byName(next), had = namesIn(was);
  for (const [id, w] of byName(was)) {
    if (!id) continue;
    const s = S.get(id), n = all.get(id) || 0, own = !s || changedSelf(w, s), into = parentName(w, was);
    if (!n && (own || many.has(id))) return false;
    if (into && many.has(into) && (!s || parentName(s, sent) !== into) && here.has(id) && parentName(here.get(id), next) !== into) return false; // put into a layer the answer has elsewhere: it would leave it
    if (n > Math.max(1, many.get(id) || 0, had.get(id) || 0)) return false;
    if (n && own && s && !many.has(id) && nameless.has(w.localName)) return false;
    if (own && !w.hasAttribute(INSTANCE) && here.has(id) && direct(w) !== direct(s || w.ownerDocument.createElement("i")) && direct(here.get(id)) !== direct(w)) return false;
  }
  return true;
}
function bring(was, sent, next) {
  const W = byName(was), S = byName(sent), named = (id) => (id === "" ? next : allOf(next).find((n) => n !== next && n.getAttribute(LAYER) === id) || null), many = namesIn(next);
  let yours = false;
  const its = (n) => n.hasAttribute(INSTANCE), row = (el) => [...el.childNodes].map((c) => (c.nodeType === 3 ? c.data : c.nodeType === 1 ? c.getAttribute(LAYER) || c.localName : "")).join("\n");
  for (const [id, w] of W) {
    const s = S.get(id), n = named(id);
    if (!s || !n) continue;
    if (its(s) !== its(w) || s.localName !== w.localName) { // detached, made an instance or given another tag meanwhile: as they have it
      if (read(n) !== read(s)) yours = true;
      const own = w.cloneNode(true); if (n === next) next = own; else n.replaceWith(own); continue;
    }
    if (its(w)) continue;
    for (const a of ownNames(w, s)) {
      const [x, y, z] = [w, s, n].map((e) => e.getAttribute(a)); if (x === y) continue;
      if (a === "style") { const [p, q, r] = [w, s, n].map((e) => declarationsOf(e.getAttribute("style") || "")); for (const k of new Set([...p.keys(), ...q.keys()])) if (p.get(k) !== q.get(k)) { if (r.get(k) !== q.get(k) && r.get(k) !== p.get(k)) yours = true; if (p.has(k)) r.set(k, p.get(k)); else r.delete(k); } putStyle(n, r); }
      else if (a === "class") { const [p, q, r] = [w, s, n].map(classesOf), names = [...new Set([...r.filter((c) => p.includes(c) || !q.includes(c)), ...p.filter((c) => !q.includes(c))])]; if (names.length) n.setAttribute("class", names.join(" ")); else n.removeAttribute("class"); }
      else { if (z !== y && z !== x) yours = true; if (x === null) n.removeAttribute(a); else n.setAttribute(a, x); }
    }
    if (onlyText(w) && onlyText(s)) {
      if (w.innerHTML === s.innerHTML) continue;
      if (!onlyText(n)) return { next: null, yours }; // the model put layers where they typed
      if (n.innerHTML !== s.innerHTML && n.innerHTML !== w.innerHTML) yours = true;
      n.replaceChildren(...[...w.childNodes].map((c) => c.cloneNode(true)));
    } else if (direct(w) !== direct(s)) { // words beside its layers
      if (row(n) !== row(s)) { if (direct(n) !== direct(s) || [...n.children].some((c) => !c.hasAttribute(LAYER) || !S.has(c.getAttribute(LAYER)))) return { next: null, yours }; }
      const kids = [...n.children]; // the answer's own layers, in the words as they have them
      const away = (c) => c.nodeType === 1 && c.hasAttribute(LAYER) && !named(c.getAttribute(LAYER)) && many.has(c.getAttribute(LAYER)); // in an instance of the answer's
      n.replaceChildren(...[...w.childNodes].filter((c) => !away(c)).map((c) => (c.nodeType === 1 && kids.find((k) => (c.hasAttribute(LAYER) ? k.getAttribute(LAYER) === c.getAttribute(LAYER) : k.localName === c.localName))) || c.cloneNode(true)));
      for (const k of kids) if (k.parentElement !== n && !named(k.getAttribute(LAYER))) n.append(k); // moved or deleted below
    }
  }
  // Added, or moved to another parent, meanwhile: where they have it.
  const put = new Map();
  for (const [id, w] of W) {
    if (!id) continue;
    const s = S.get(id), n = named(id);
    if (!s) { if (n) continue; const p = parentName(w, was); if (p && S.has(p) && !named(p)) continue; // what held it is gone from the answer: below
      const own = w.cloneNode(true);
      for (const c of [...own.querySelectorAll(`[${LAYER}]`)]) if (own.contains(c) && S.has(c.getAttribute(LAYER))) { const at = named(c.getAttribute(LAYER)); if (at) c.replaceWith(at); else if (!nested(c)) c.remove(); } // the answer's own; gone from it, what they did to it comes back below
      placeAs(own, w, was, next, put); put.set(w, own); }
    else if (n && parentName(w, was) !== parentName(s, sent) && parentName(n, next) !== parentName(w, was)) { if (parentName(n, next) !== parentName(s, sent)) yours = true; n.remove(); placeAs(n, w, was, next, put); put.set(w, n); }
  }
  // Deleted meanwhile.
  for (const [id, s] of S) if (id && !W.has(id)) {
    const n = named(id); if (!n) continue;
    if (read(n) !== read(s) && [...n.querySelectorAll("*")].concat(n).some((c) => { const o = c.hasAttribute(LAYER) && S.get(c.getAttribute(LAYER)); return !o || changedSelf(c, o); })) yours = true;
    n.remove();
  }
  // What went with one of those, or that the answer removed though they had changed it: as they have it, where they have it.
  for (const [id, w] of W) {
    if (!id || namesIn(next).has(id)) continue;
    const s = S.get(id); if (s && !many.has(id) && !changedSelf(w, s)) continue;
    const own = w.cloneNode(true), there = namesIn(next);
    for (const c of [...own.querySelectorAll(`[${LAYER}]`)]) { const k = c.getAttribute(LAYER), o = W.get(k), was0 = S.get(k); if (o && own.contains(c) && (there.has(k) || (was0 && !many.has(k)))) c.remove(); }
    placeAs(own, w, was, next, put); put.set(w, own); yours = true;
  }
  // Put in another order meanwhile, among those there before.
  for (const [id, w] of W) {
    const s = S.get(id), n = named(id); if (!s || !n || its(w)) continue;
    const ids = (e) => [...e.children].map((c) => c.getAttribute(LAYER)).filter(Boolean), a = ids(w), b = ids(s), both = a.filter((x) => b.includes(x));
    if (both.join() === b.filter((x) => a.includes(x)).join()) continue;
    for (const x of both) { const c = named(x); if (c && c.parentElement !== n && !c.contains(n)) { n.append(c); yours = true; } } // the answer took one of them elsewhere
    const mine = both.map((x) => [...n.children].find((c) => c.getAttribute(LAYER) === x)).filter(Boolean), spots = mine.map(() => n.ownerDocument.createElement("i"));
    [...n.children].filter((c) => mine.includes(c)).forEach((c, i) => c.replaceWith(spots[i])); spots.forEach((x, i) => x.replaceWith(mine[i]));
  }
  return { next, yours };
}

const TABLED = new Set(["tr", "td", "th", "thead", "tbody", "tfoot", "caption", "col", "colgroup"]); // what the next parse drops or moves when it stands outside its table
const IN = { tr: "table, thead, tbody, tfoot", td: "tr", th: "tr", thead: "table", tbody: "table", tfoot: "table", caption: "table", colgroup: "table", col: "table, colgroup" };
/** Whether a part of a table stands outside its table somewhere under root. */
const looseCells = (root) => [...root.querySelectorAll(Object.keys(IN).join())].some((n) => !n.parentElement.matches(IN[n.localName]));
/** An answer that waits whole behind its button: as the model made it, with nothing brought to it. */
const wait = (x) => { x.unsure = true; x.next = x.answer.cloneNode(true); if (x.sent) namesBack(x.sent, x.next); };
/** What was deleted while the model worked and came back in a box the answer sent without the one it was deleted from: taken out again, the
 *  rest of the answer stays (coordinator, 2026-12-26). Known by its name: it stood on the screen as the model was given it (given, or sent),
 *  and doesn't now; on another screen of the answer only with the same words or picture, and when none of them has it any more. A layer of it
 *  the designer has elsewhere is there once, where they have it; one the answer put or wrote in it stays, in its place. A box of the answer's own that
 *  held nothing else goes with it. A piece of a sentence (a bold, a link, an icon) never goes by itself, which would leave a hole in the words: it goes
 *  with its line, or stays with it. x.again: something of x was taken out. Nothing is touched where nothing came back. */
function takenAgain(items) {
  const idOf = (n) => n.getAttribute(LAYER), on = items.filter((x) => x.was).map((x) => ({ x, here: idsIn(x.was), then: x.given || x.sent ? byName(x.given || x.sent) : new Map() }));
  const same = (n, s) => !!s && n.localName === s.localName && textOf(n) === textOf(s) && pictureOf(n) === pictureOf(s);
  for (const { x, here, then } of on) {
    if (x.unsure) continue; // left as it was anyway
    const root = x.next, all = () => allOf(root).filter((n) => n !== root && n.hasAttribute(LAYER));
    const like = (el, b) => [...el.querySelectorAll(b.localName)].filter((o) => read(o) === read(b)).length;
    const isNew = (b) => (b.hasAttribute(LAYER) ? !here.has(idOf(b)) && !then.has(idOf(b)) : like(root, b) > like(x.was, b)); // with no name: one more like it than the designer has
    const sentAs = (id) => [{ then, x }, ...on].find((y) => y.then.has(id)); // as it was given, on this screen or another of the answer
    // New in a deleted box: a layer with a name nobody had, or with none while every old one of its tag still has its own. Not a piece of an old line.
    const wrote = (c, n) => { const s = sentAs(idOf(n))?.then.get(idOf(n)), has = idsIn(n); if (!s || s.localName !== n.localName || n.hasAttribute(INSTANCE) || c.localName === "br" || TABLED.has(c.localName) || TABLED.has(n.localName)) return false; // the last: out of a deleted row or cell it would stand between the rows
      for (let b = c.parentElement; ; b = b.parentElement) { if (direct(b)) return false; if (b === n) break; }
      return c.hasAttribute(LAYER) ? !here.has(idOf(c)) && !sentAs(idOf(c)) : [...s.querySelectorAll(c.localName)].every((o) => !o.hasAttribute(LAYER) || has.has(idOf(o))); };
    const inLine = (n) => { const y = sentAs(idOf(n)), p = y?.then.get(idOf(n)).parentElement, q = p && byName(y.x.was).get(idOf(p)), at = n.parentElement; return !!p && !!(direct(p) || (q && direct(q))) && (!!direct(at) || (at.hasAttribute(LAYER) && idOf(at) === idOf(p))); }, whole = [];
    const take = (n) => {
      const stays = [], alone = (id) => ![...root.querySelectorAll(`[${LAYER}]`)].some((o) => idOf(o) === id && !n.contains(o));
      for (const c of allOf(n)) if (c !== n && !stays.some((k) => k.contains(c) || (idOf(k) && idOf(k) === idOf(c))) && (c.hasAttribute(LAYER) && here.has(idOf(c)) ? alone(idOf(c)) : wrote(c, n))) stays.push(c);
      if (stays.length && (TABLED.has(n.localName) || stays.some((c) => TABLED.has(c.localName)))) return wait(x); // a layer still on the screen that the answer put in a deleted row, or a row or cell it put in a deleted table: no place for it once that goes
      let box = n.parentElement; for (const c of stays) n.before(c); n.remove(); x.again = true;
      while (box !== root && !box.firstElementChild && !box.textContent.trim() && !box.hasAttribute(INSTANCE) && isNew(box)) { const up = box.parentElement; box.remove(); box = up; }
    };
    const back = (n) => { const id = idOf(n); return then.has(id) ? !here.has(id) : !on.some((y) => y.here.has(id)) && on.some((y) => same(n, y.then.get(id))); };
    for (const n of all()) if (!x.unsure && root.contains(n) && back(n) && !whole.some((k) => k.contains(n))) { if (inLine(n)) whole.push(n); else take(n); }
    // A layer of a deleted one, which the designer had moved elsewhere, and which the answer has in a box of its own too.
    const moved = new Set(); for (const [id, s] of then) if (id && !here.has(id)) for (const c of allOf(s)) if (c !== s && c.hasAttribute(LAYER) && here.has(idOf(c))) moved.add(idOf(c));
    for (const id of moved) {
      const own = [...x.was.querySelectorAll(`[${LAYER}]`)].filter((n) => idOf(n) === id), at = own.map((n) => parentName(n, x.was)); let l = all().filter((n) => idOf(n) === id);
      for (const n of [...l]) if (!x.unsure && l.length > own.length && root.contains(n) && !at.includes(parentName(n, root)) && !inLine(n)) { take(n); l = l.filter((o) => o !== n && root.contains(o)); }
    }
  }
}

/** One answer of a model, for the screens it is about, settled together. Each item: { was (a layer or a whole screen as it is now, or null
 *  for a screen just built), next (what the answer makes of it, in no document), sent (`was` as the model was given it; none: as it is
 *  now), given (optional: the whole of it as the model was given it, where sent is a part of that on the screen as it is now), bodyOf(instance) → its component's body as the instance is read against, or null (nothing is known of it: left as it is), said
 *  (optional: for a version, the names the rest of the answer holds) }. An answer changes what it says otherwise than what it was sent;
 *  all else is the designer's as it is now, a word typed while the model worked included (review, 2026-12-22).
 *  asInstanceOf(el, body, name): Replace with component…'s matching, by structure, for an answer that kept no key. peers(name): the
 *  data-bk-overrides of the file's other instances of a component, parsed, which a copy may carry.
 *  → for each { next, back, kept: [{ name, src, layer, words, html, now, old }] }: the answer with each instance as its component has it, and
 *  what the model made of each; back: nothing of it is to be put in, next is the screen as it was; yours: something the answer changed
 *  too stands as the designer has it. */
export function keepAnswer(list, { asInstanceOf, newId = () => "", peers = () => [] }) {
  const trees = list.flatMap((x) => [x.sent || x.was]).filter(Boolean);
  const known = (name) => [...trees.flatMap((t) => [t, ...t.querySelectorAll(`[${INSTANCE}="${name}"]`)]).filter((n) => n.getAttribute(INSTANCE) === name).map(jsonOf), ...peers(name)];
  const merged = list.map((x) => { const answer = x.next.cloneNode(true), own = broughtSince(x.was, x.sent, x.next); return { ...x, next: own.next, answer, unsure: !own.sure, yours: own.yours, again: false }; });
  takenAgain(merged);
  for (const x of merged) if (x.was && !x.unsure && looseCells(x.next) && !looseCells(x.answer) && !looseCells(x.was)) wait(x); // the merge itself made it: rows the designer still has, whose table the answer took away and whose new one they deleted
  const items = merged.map((x) => { const raw = x.next.cloneNode(true), a = [x.next, ...x.next.querySelectorAll("*")], b = [raw, ...raw.querySelectorAll("*")]; return { was: x.was || null, sent: x.sent || null, given: x.given || null, raw, answer: x.answer, rawOf: (el) => b[a.indexOf(el)], said: x.said, bodyOf: x.bodyOf, unsure: x.unsure, own: x.yours || x.again, ...keepIn(x.was || null, x.next, { bodyOf: x.bodyOf, asInstanceOf, newId, sent: x.sent || null, peers: known }) }; });
  backstop(items, (x, el) => x.bodyOf(el));
  for (const x of items) if (x.unsure && !x.back) { x.back = true; x.next = x.was.cloneNode(true); }
  const leave = (x) => { if (x.was && !x.back) { x.back = true; x.next = x.was.cloneNode(true); } };
  const bad = broken(items); if (bad.length) { bad.forEach(leave); if (broken(items).length) items.forEach(leave); for (const x of items) if (x.back) for (const k of x.kept) if (k.count) countOf(x, k, items); } // the net
  return items.map(({ next, kept, back, yours, own }) => ({ next, kept, back: !!back, yours: yours || own }));
}
/** Of several refused screens: those the answer moved something between, so that one's version alone would lose it or have it twice: a layer,
 *  a picture or a whole line gone from the one and new on the other; never words alone, which any two sentences share.
 *  list: { sent, next (the answer on it), put (it went in) }. */
export function tiedIn(list) {
  const things = (el) => { const m = new Map(); for (const n of [el, ...el.querySelectorAll("*")]) { if (skipped(n)) continue; const id = n.getAttribute(LAYER), src = n.localName === "img" && n.getAttribute("src"), line = [...n.childNodes].some((c) => c.nodeType === 3 && flat(c.data)) && textOf(n); for (const k of [id && `layer ${id}`, src && `img ${src}`, line && `line ${line}`]) if (k) add(m, k, 1); } return m; };
  const all = list.map((x) => { const s = things(x.sent), n = things(x.next), by = (a, b) => new Set([...a].filter(([k, v]) => v > (b.get(k) || 0)).map(([k]) => k)); return { gone: by(s, n), fresh: by(n, s) }; });
  const moved = (a, b) => [...a.gone].some((k) => b.fresh.has(k));
  return list.map((x, i) => !x.put && list.some((y, j) => j !== i && !y.put && (moved(all[i], all[j]) || moved(all[j], all[i]))));
}
/** One of them: its instances, each with its component's layers. fresh: those it added. */
function keepIn(was, next, { bodyOf, asInstanceOf, newId, sent, peers }) {
  let yours = false; // a change of the answer's the designer's own, made since, stands over
  const kept = [], done = new Set(), olds = was ? outermost(was) : [], named = (root, id) => (id && root ? [root, ...root.querySelectorAll(`[${LAYER}="${id}"]`)].filter((n) => n.getAttribute(LAYER) === id) : []);
  const theirs = new Set(was ? allOf(was).map((n) => n.getAttribute(LAYER)).filter(Boolean) : []); // the screen's own layers, its instances included
  const put = (now, el) => { if (now === el) return; if (now === next) next = el; else now.replaceWith(el); };
  const sentOf = (old) => (old === was ? sent : named(sent, old.getAttribute(LAYER))[0]) || old;
  const pairs = olds.map((old) => {
    if (old === was && !next.hasAttribute(LAYER)) return [old, next];
    const all = named(next, old.getAttribute(LAYER)), of = all.filter((n) => n.getAttribute(INSTANCE) === old.getAttribute(INSTANCE) && !nested(n)); // a copy can carry the same name
    return [old, of.find((n) => read(n) === read(sentOf(old))) || of[0] || all[0]];
  });
  for (const p of pairs) if (!p[1]) p[1] = outermost(next).find((n) => n.getAttribute(INSTANCE) === p[0].getAttribute(INSTANCE) && !pairs.some((q) => q[1] === n)) || null; // its id left out
  const mine = new Set();
  for (const [old, now] of pairs) {
    if (!now || nested(now)) continue; // taken out whole, which an answer may do as a hand may; or into another one (backstop)
    const other = now.getAttribute(INSTANCE);
    if (other && other !== old.getAttribute(INSTANCE)) continue; // another component's put in its place: read below, as any new one
    done.add(now);
    if (isPlaceholder(now) && now.hasAttribute(VARIANT) && now.getAttribute(VARIANT) !== old.getAttribute(VARIANT)) continue; // another variant of it asked for, to be filled
    const got = settle(old, now); done.add(got); mine.add(got); put(now, got);
  }
  for (const now of outermost(next)) if (!done.has(now) && !isPlaceholder(now)) {
    if (named(next, now.getAttribute(LAYER)).length > 1) { const id = newId(); if (id) now.setAttribute(LAYER, id); else now.removeAttribute(LAYER); } // a copy with the name of what it was copied from
    put(now, settle(null, now));
  }
  return { next, kept, yours, pairs: pairs.map(([, now]) => now).filter(Boolean), fresh: new Set(outermost(next).filter((n) => !mine.has(n) && !!bodyOf(n))) };

  /** `now` with what the answer wrote in the data-bk-overrides of the instances inside it drawn on them: this one can't store it, and the
   *  version the button puts in would lose it. The same elements in the same places, or that one is left as it is. */
  function drawnInside(now, given) {
    const all = (el) => [...el.querySelectorAll(`[${INSTANCE}]`)], out = now.cloneNode(true), was = given ? all(given) : [];
    for (const n of all(out)) {
      if (!out.contains(n)) continue;
      const json = jsonOf(n), s = was.find((x) => x.getAttribute(OF) === n.getAttribute(OF) && x.getAttribute(INSTANCE) === n.getAttribute(INSTANCE)), body = Object.keys(json).length && JSON.stringify(json) !== JSON.stringify(s ? jsonOf(s) : {}) ? bodyOf(n) : null;
      if (!body || hasOwnContent(n, body)) continue;
      const alone = n.cloneNode(true), over = changesIn(overridesOf(alone, body)), asked = changesIn(json), old = changesIn(s ? jsonOf(s) : {});
      for (const [id, v] of asked) if (old.get(id) !== v) over.set(id, v);
      const el = fillInstance(alone, body, asOverrides(over)).el, count = (x) => x.querySelectorAll("*").length;
      if (count(el) !== count(n) || shape(el) !== shape(n)) continue;
      for (const a of [OF, LAYER]) if (n.hasAttribute(a)) el.setAttribute(a, n.getAttribute(a));
      n.replaceWith(el);
    }
    return out;
  }
  function settle(old, now) {
    const tie = old || now, body = bodyOf(tie), name = tie.getAttribute(INSTANCE), rootKey = body && rootKeyOf(body);
    if (!body) return now;
    const given = old && sentOf(old);
    if (given && given !== now) ownOnes(now, given);
    if (old && now.outerHTML === given.outerHTML) return old.cloneNode(true); // sent back as it was sent
    const wrapped = rootKey === null || (!!old && !old.hasAttribute(OF)); // the older wrapped form, or a component of several top layers
    // Empty: to be filled from its component (RULE.fileComponents); it says nothing of the words. Not one whose layers were all moved out.
    const bare = !now.firstElementChild && !now.textContent.trim() && !(old && movedOut(old, now, next, was).length);
    /** The instance written from its component with these changes of its own, its tie and its place from `from`. */
    const filled = (from, own) => {
      const base = from.cloneNode(false), box = base.ownerDocument.createElement("div");
      for (const a of [INSTANCE, SRC, VARIANT]) if (tie.hasAttribute(a)) base.setAttribute(a, tie.getAttribute(a)); else base.removeAttribute(a);
      if (wrapped) base.removeAttribute(OF); else base.setAttribute(OF, rootKey);
      base.removeAttribute(OVERRIDES);
      box.append(base);
      const el = fillInstance(base, body, own, { form: wrapped ? "wrap" : "layer" }).el;
      el.remove();
      return el;
    };
    /** `el` in the answer's place, and what the model made of the instance kept for the button. */
    const keep = (el) => {
      const layer = tie.getAttribute(LAYER) || newId(), version = bare ? filled(now, {}).outerHTML : drawnInside(now, given).outerHTML;
      if (layer) el.setAttribute(LAYER, layer);
      kept.push({ name, src: tie.getAttribute(SRC), layer, words: wordsIn(el), html: version, now, old, ...(meanwhile() ? { since: true } : {}) });
      return el;
    };
    const own = old ? overridesOf(old, body) : {};
    /** Whether the designer changed the instance after it was sent: what the model made of it hasn't got that. A component changed meanwhile isn't it. */
    const meanwhile = () => {
      if (!given || printOf(old) === printOf(given)) return false;
      const a = changesIn(own), unlike = (b) => a.size !== b.size || [...a].some(([id, v]) => b.get(id) !== v);
      return hasOwnContent(old, body) || (unlike(changesIn(overridesOf(given, body))) && unlike(changesIn(jsonOf(given))));
    };
    // One that had layers of its own already, as written on disk, stays as it is, with what the answer changed on its layers.
    if (old && (hasOwnContent(old, body) || shape(old) !== shape(filled(old, own)))) {
      const is = shape(old), was = shape(given), to = shape(now);
      return !bare && to === is && !askedInside(now, given) ? mergeSame(old.cloneNode(true), was === is ? given : old, now) : keep(old.cloneNode(true));
    }
    const keyNow = keysNow(body), single = !(rootOf(body) || body).firstElementChild;
    /** An instance as its component's keys read it: its element of each key (of two, the one that is as it
     *  was sent, else the first), and what it says otherwise than the component. */
    const says = (from) => {
      const el = from.cloneNode(true), at = new Map(), was = new Map(given && from !== given ? parts(given).map((c) => [keyNow(c.getAttribute(OF) || ""), read(c)]) : []);
      const take = (c, k) => { const key = keyNow(k), one = at.get(key); if (!one) at.set(key, c); else if (was.has(key) && read(one) !== was.get(key) && read(c) === was.get(key)) { one.removeAttribute(OF); at.set(key, c); } else c.removeAttribute(OF); };
      el.setAttribute(INSTANCE, name); el.removeAttribute(OVERRIDES);
      if (rootKey === null) el.removeAttribute(OF);
      else if (el.hasAttribute(OF) || ![...el.children].some((c) => c.getAttribute(OF) === rootKey)) { el.setAttribute(OF, rootKey); take(el, rootKey); }
      for (const c of parts(el)) if (c.hasAttribute(OF)) take(c, c.getAttribute(OF));
      return { at, over: changesIn(overridesOf(el, body)) };
    };
    const keyed = single || parts(now).some((c) => c.hasAttribute(OF)), base = old ? says(given).over : new Map(), final = changesIn(own);
    const put = (id, v) => (v === undefined ? final.delete(id) : final.set(id, v));
    // What the answer's own layers say otherwise than they were sent. A layer it hasn't got, or whose words it split, says nothing of them.
    let same = bare || (!!old && shape(now, keyed) === shape(given, keyed)), over = new Map(), hears = () => false;
    if (bare) { const ph = now.cloneNode(false); ph.removeAttribute(OF); ph.removeAttribute(OVERRIDES); ph.setAttribute(INSTANCE, name); const box = now.ownerDocument.createElement("div"); box.append(ph); over = wrapped ? over : changesIn(overridesOf(fillInstance(ph, body, {}, { form: "layer" }).el, body)); hears = (id) => over.has(id); }
    else if (keyed) { const s = says(now); over = s.over; hears = (id) => { const [k, kind] = id.split("\n"), el = partAt(s.at, k); return !!el && (kind !== "words" || onlyText(el)); }; }
    else { // no key at all in it: matched by structure, as Replace with component… does
      const n = now.cloneNode(true); n.setAttribute(INSTANCE, name); n.removeAttribute(OVERRIDES);
      const made = asInstanceOf(n, body, name), fits = !made.lost && shape(now, false) === shape(made.el, false) && !parts(now).some((c) => theirs.has(c.getAttribute(LAYER)));
      if (fits || !old) { over = changesIn(jsonOf(made.el)); hears = () => true; } // not the same layers: which words are whose can't be told
      same ||= fits;
    }
    const mine = changesIn(own), since = (id) => !!old && mine.get(id) !== base.get(id); // the designer's, changed after it was sent: it stays
    const differs = (id) => hears(id) && over.get(id) !== base.get(id) && !since(id);
    for (const id of new Set([...over.keys(), ...base.keys()])) if (differs(id)) put(id, over.get(id)); else if (since(id) && hears(id) && over.get(id) !== base.get(id) && over.get(id) !== mine.get(id)) yours = true;
    // What it wrote in data-bk-overrides otherwise than it was sent (RULE.instance), where its layers say nothing different. An entry
    // left out says nothing: a model often writes only its own.
    const json = Object.fromEntries(Object.entries(jsonOf(now)).map(([k, o]) => [keyNow(k), o])), sentJson = Object.fromEntries(Object.entries(old ? jsonOf(given) : {}).map(([k, o]) => [keyNow(k), o]));
    if (JSON.stringify(json) !== JSON.stringify(sentJson)) {
      const read = (o) => changesIn(overridesOf(filled(tie, o), body)), a = read(json), b = read(sentJson);
      const all = new Set([...a.keys(), ...b.keys(), ...base.keys()]);
      // A copy carries the entries of what it was copied from: one that stands so on another instance says nothing new, its layers do.
      const others = old ? [] : peers(name).map((o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [keyNow(k), v]))), carried = (id) => hears(id) && others.some((o) => speaksOf(o, id) && read(o).get(id) === a.get(id));
      for (const id of all) if (speaksOf(json, id) && !(speaksOf(sentJson, id) && a.get(id) === b.get(id)) && a.get(id) !== base.get(id) && !differs(id) && !since(id) && !carried(id)) put(id, a.get(id));
    }
    // Where it sits is the designer's now, with what the answer changed of it; a wrap's own attributes the same way.
    let shell = now;
    if (old) {
      shell = old.cloneNode(false);
      const place = mergeStyle(old, given, now, { only: (p) => wrapped || isPlace(p), drop: !bare });
      if (wrapped) { if (!now.hasAttribute(OF) && !given.hasAttribute(OF)) { for (const n of ownNames(given, now)) if (n !== "style" && given.getAttribute(n) !== now.getAttribute(n)) { if (now.hasAttribute(n)) shell.setAttribute(n, now.getAttribute(n)); else if (!bare) shell.removeAttribute(n); } putStyle(shell, place); } }
      else putStyle(shell, new Map([...place].filter(([p]) => isPlace(p))));
    }
    const first = filled(shell, asOverrides(final)), made = filled(shell, overridesOf(first, body)); // in the order a save writes them
    const as = old && read(made) === read(old) ? old.cloneNode(true) : made; // nothing of it changed: byte for byte as it was
    if (old?.hasAttribute(LAYER)) as.setAttribute(LAYER, old.getAttribute(LAYER));
    if (keyed) same ||= shape(now) === shape(made);
    return !same || !now.hasAttribute(INSTANCE) || (old && askedInside(now, given)) ? keep(as) : as; // its layers, or its tie, which the model took; a mark of the tie lost is put back, nothing to offer
  }
}
/** The model's version of an instance as plain layers in its place: `at`, the instance as it is now; `el`, the version, parsed.
 *  Its id stays, and where it sits is where it sits now (a nudge since is the designer's, C24). */
export function versionFor(el, at, k, bodyOf) {
  el.setAttribute(INSTANCE, k.name); // the answer may have taken it: every key goes with it (detach)
  detach(el, bodyOf);
  // An instance inside it stays linked only where the next open would draw it as it is here: another is plain layers too, or that open
  // would undo what the version made of it.
  for (let n, met = new Set(); (n = [...el.querySelectorAll(`[${INSTANCE}]`)].find((x) => !met.has(x) && !nested(x))); met.add(n)) {
    const body = bodyOf(n.getAttribute(INSTANCE), n); if (!body) continue;
    const again = hasOwnContent(n, body) ? null : fillInstance(n.cloneNode(true), body, overridesOf(n, body)).el;
    if (!again || read(again, { loose: true }) !== read(n, { loose: true })) detach(n, bodyOf);
  }
  const style = new Map([...declarationsOf(el.getAttribute("style") || "")].filter(([p]) => !isPlace(p)));
  for (const [p, v] of declarationsOf(at.getAttribute("style") || "")) if (isPlace(p)) style.set(p, v);
  putStyle(el, style);
  if (at.hasAttribute(LAYER)) el.setAttribute(LAYER, at.getAttribute(LAYER));
  return el;
}
/** The net under the button: `before` and `after`, the screen without and with the version of `id` in it. What stands outside that instance
 *  is there as often after, but what the answer took from there; nothing is there oftener than before or in the answer. What other
 *  instances hold is not doubled by it. */
export function pressFits(before, after, id, k) {
  const c = k.count; if (!c) return true;
  const its = (n) => n.getAttribute(LAYER) === id, others = { skip: (n) => n.hasAttribute(INSTANCE) && !its(n) }, n = (m, w) => m.get(w) || 0;
  const [was, rest, now, wasOwn, own] = [tally(before), tally(before, { skip: its }), tally(after), tally(before, others), tally(after, others)];
  if ([...new Set([...rest.keys(), ...own.keys()])].some((w) => n(now, w) < least(n(rest, w), n(c.thenRest, w), n(c.all, w)) || n(own, w) > Math.max(n(wasOwn, w), n(c.raw, w) + Math.max(0, n(was, w) - n(c.then, w))))) return false;
  const [a, b] = [linesIn(before), linesIn(after)]; return ![...b].some(([x, line]) => outOfOrder(line, a.get(x), null));
}
/** What of the screen is in a version, before its keys go: [{ id, there }], by the names and the layers of k.ins. */
export const movedIn = (el, k) => { const all = [el, ...el.querySelectorAll("*")]; return (k.ins || []).map(({ at, ...m }) => ({ ...m, there: all[at] })).filter((x) => x.there); };
/** The model's version where the answer also moved layers in or out of the instance (backstop): `root`, the whole screen's copy, with the
 *  version `el` in `at`'s place. moved: movedIn's; as: how it read as it was sent, and as the answer left it; one that reads otherwise now, or is gone, the designer changed since, and it is as they left it. A layer it moved in is the screen's as it is now, once, or as the model remade it (an instance: always the screen's); one it
 *  moved out goes where the answer had it. */
export function versionIn(root, at, el, k, moved) {
  const find = (id) => allOf(root).find((n) => n !== at && n.getAttribute(LAYER) === id && !n.contains(at)), before = root.cloneNode(true);
  for (const { id, as, left, stood, there } of moved) { // the outer one first: what the screen has in it now comes with it
    if (there === el || !el.contains(there)) continue;
    const now = find(id);
    if (!now) { if (as && !allOf(root).some((n) => n.getAttribute(LAYER) === id)) there.remove(); continue; } // deleted by the designer
    if (left && [...as, stood].includes(read(now))) { // its words alone went into the version: what the answer left of it stays in its place
      const own = root.ownerDocument.importNode(left, true), had = (x) => [...now.querySelectorAll(`[${LAYER}]`)].find((n) => n.getAttribute(LAYER) === x);
      for (const n of [...own.querySelectorAll(`[${LAYER}]`)]) if (own.contains(n)) { const x = n.getAttribute(LAYER), mine = had(x); if (n.hasAttribute(INSTANCE) && mine) n.replaceWith(mine.cloneNode(true)); else if (!mine && find(x)) n.remove(); }
      now.replaceWith(own); there.removeAttribute(LAYER); continue;
    }
    if ((as && !as.includes(read(now))) || (there.getAttribute(LAYER) === id && (now.hasAttribute(INSTANCE) || textOf(there) === textOf(now))) || read(there) === read(now)) there.replaceWith(now); else { now.remove(); there.setAttribute(LAYER, id); }
  }
  for (const n of el.querySelectorAll(`[${LAYER}]`)) if (find(n.getAttribute(LAYER))) n.removeAttribute(LAYER); // a copy of one the answer left there too: named anew, so the screen's keeps its name
  at.replaceWith(el);
  const names = idsIn(root); // one that sat in what the version has, and that the answer put in another: it stays on the screen
  for (const n of allOf(before)) { const id = n.getAttribute(LAYER); if (id && !names.has(id) && (k.else || []).includes(id)) { const own = n.cloneNode(true); for (const c of own.querySelectorAll(`[${LAYER}]`)) if (names.has(c.getAttribute(LAYER))) c.remove(); placeAs(own, n, before, root); for (const x of idsIn(own)) names.add(x); } }
  for (const o of k.outs || []) {
    const n = root.ownerDocument.importNode(o.el, true);
    for (const x of [n, ...n.querySelectorAll("*")]) x.removeAttribute(OF);
    const id = o.from.getAttribute(LAYER); // the answer can be about a part of the screen: there is where it had it
    placeAs(n, o.el, o.from, (id && allOf(root).find((x) => x.getAttribute(LAYER) === id)) || root);
  }
  return root;
}

// Copied layers pasted into another file. A file here is a design system's canvas too. Everything not said here is the paste as within a file (app.js, clip.js).
//
// A name is never a tie (§1, V3): B's own “Card” is another component than A's. So a copy tells, for each instance in it, what it was drawn
// from and what was changed on it, all known at the copy: A may be closed, changed or gone at the paste. An instance stays linked only
// where B has what it was drawn from: a component of the file with the same markup, or a component of the same design system. Every
// other one becomes what Detach gives. It is judged from the outside in: one that stays linked is not opened. What was lost is said, in one
// toast. Nothing here asks a frame or writes a screen.

import { INSTANCE, SRC, OF, OVERRIDES, detach, fillInstance } from "./instances.js";
import { linkOf } from "./link-of.mjs";
import { PICTURE_NAME_SOURCE } from "./picture-path.mjs";

const some = (n, one, many) => (n === 1 ? one : many);
/** The words (§6). name: the layer copied; n: how many things the sentence is of. A, B: the systems' names. */
export const FILE_WORDS = {
  folder: "Layers can’t be pasted from another files folder.",
  hidden: (name, n = 1) => some(n, `${name} doesn’t show here: this file’s styles hide it. It’s in Layers.`, `${n} layers don’t show here: this file’s styles hide them. They’re in Layers.`),
  pictures: (n) => some(n, "1 picture couldn’t be copied into this file, so it won’t show.", `${n} pictures couldn’t be copied into this file, so they won’t show.`),
  picturesHost: (n) => some(n, "1 picture wasn’t copied: a design system’s pictures come from its own files.", `${n} pictures weren’t copied: a design system’s pictures come from its own files.`),
  drawn: (n, A) => some(n, `1 part that ${A} draws by itself didn’t come along.`, `${n} parts that ${A} draws by itself didn’t come along.`),
  system: (name, n, A, B, followed) => some(n, `${name} came from ${A}, so here it’s drawn with ${B}’s styles${followed ? ` and no longer follows ${A}` : ""}.`, `${n} layers came from ${A}, so here they’re drawn with ${B}’s styles${followed ? ` and no longer follow ${A}` : ""}.`),
  systemToPlain: (name, n, A) => some(n, `${name} came from ${A}. This file has no design system, so ${A}’s styles are gone.`, `${n} layers came from ${A}. This file has no design system, so ${A}’s styles are gone.`),
  systemFromPlain: (name, n, B) => `This file uses ${B}, so its styles may change how ${some(n, name, `the ${n} layers`)} ${some(n, "looks", "look")}.`,
  styles: (whose, name, n) => `${whose} own styles change how ${some(n, `${name} looks`, `${n} layers look`)}.`, // whose: “Home’s”, or stylesHere
  stylesMaybe: (whose, name, n) => `${whose} own styles may change how ${some(n, `${name} looks`, `the ${n} layers look`)}.`, // its screen didn't say
  stylesHere: "This file’s", // several screens
  untied: (name, n, components) => some(n, name === components[0] ? `This ${name} no longer follows its component, which isn’t in this file.` : `${name} no longer follows ${components[0]}: that component isn’t in this file.`, components.length === 1 ? `${n} instances no longer follow ${components[0]}: that component isn’t in this file.` : `${n} instances no longer follow their components, which aren’t in this file.`),
  untiedHost: (name, n) => some(n, `${name} is plain layers here: a design system’s component can’t hold an instance.`, `${n} instances are plain layers here: a design system’s component can’t hold them.`),
  names: (n) => some(n, "1 link now goes to this file’s own screen of the same name.", `${n} links now go to this file’s own screens of the same names.`),
  links: (n) => some(n, "1 link points to a screen that isn’t in this file.", `${n} links point to screens that aren’t in this file.`),
  linksHost: (n) => some(n, "1 link was taken off: links to screens are made in a file.", `${n} links were taken off: links to screens are made in a file.`),
  tokens: (n) => some(n, "1 token isn’t in this file, so its value was written instead.", `${n} tokens aren’t in this file, so their values were written instead.`),
  tokensMaybe: (n) => some(n, "1 token may not be in this file, so its value was written instead.", `${n} tokens may not be in this file, so their values were written instead.`), // its screen didn't say
  values: (n) => some(n, "1 token has another value in this file, so the one it had was written instead.", `${n} tokens have other values in this file, so the ones they had were written instead.`),
  more: (n) => some(n, "1 more thing changed.", `${n} more things changed.`),
  otherSystem: "another design system", thisSystem: "this design system", // one with no name (W3)
};
export const NO_SYSTEM = "plain"; // Plain HTML's id: a system of its own, with no components and no styles
const SHOWN = 3;
/** What is said of one paste, in one toast: up to three sentences; with more, the first three and how many more, all of it in the tooltip. */
export function oneToast(sentences) {
  const all = sentences.filter(Boolean), more = all.length - SHOWN;
  return more > 0 ? { text: [...all.slice(0, SHOWN), FILE_WORDS.more(more)].join(" "), title: all.join(" ") } : { text: all.join(" "), title: "" };
}

const held = (root) => [...(root.hasAttribute(INSTANCE) ? [root] : []), ...root.querySelectorAll(`[${INSTANCE}]`)]; // in the markup's order: the outer one first
/** Every instance in a copied layer, in the markup's order: what tell(n, i) says of it, { of, own, name }, asked once those around it are
 *  detached, so its own changes hold what the outer one changed in it; with its component, whether a system's, and its key then (key). of: the
 *  markup it was drawn from, as an id; own: its own changes, null when it holds layers of its own; name: its layer's. Read on a copy of node (C8). */
export function tiesOf(node, bodyOf, tell) {
  const copy = node.cloneNode(true), box = node.ownerDocument.createElement("div");
  box.append(copy);
  return held(copy).map((n, i) => {
    const tie = { component: n.getAttribute(INSTANCE), src: n.getAttribute(SRC), key: n.getAttribute(OF), ...tell(n, i) };
    detach(n, bodyOf);
    return tie;
  });
}
/** A kept copy's ties as plain data of the right shape (cleanClip); undefined: a copy an older Baker kept, which is pasted in its file only. */
export const tiesOk = (ties) => ties === undefined || (Array.isArray(ties) && ties.every((t) => t && typeof t === "object" && ["component", "of", "name"].every((k) => typeof t[k] === "string")
  && [t.src, t.key].every((v) => v === null || typeof v === "string") && (t.own === null || (typeof t.own === "object" && !Array.isArray(t.own)))));

/** The copy as another file takes it: its layers' screens are none of this file's, though they may have the same name. */
export const fromAfar = (clip) => ({ ...clip, layers: clip.layers.map((l) => ({ ...l, file: `${clip.file}|${l.file}` })) });
/** The system components of the same system that this copy's instances would follow. */
export const systemPartsIn = (clip) => [...new Set(clip.layers.flatMap((l) => l.ties.filter((t) => t.src === "system").map((t) => t.component)))];
/** The copy's layers as they go into another file (§1). to: { host: a design system's canvas; same: the same system as the copy's; doc: an inert
 *  document; partOf(n): the id of the markup this file's component of n's name has, for the variant n shows, or ""; fileBody(n): that markup;
 *  bodyOf(name): the system component's body here, or null; here, token, systems: dressUp's }. → { clip, untied: [{ name, component }],
 *  outermost only, in the copy's order; followed: an instance of another system became plain; linked: the system components it now has
 *  instances of; tokens, tokensMaybe, values: how many tokens' values were written, as this file lacks them, as it didn't say whether it has them, or
 *  has them with others }. A layer with some of its look left behind has behind: true. */
export function bringAcross(clip, to) {
  const untied = [], linked = new Set(), counts = noCounts();
  let followed = false;
  const layers = clip.layers.map((l, at) => {
    const t = to.doc.createElement("template"), box = to.doc.createElement("div");
    t.innerHTML = l.html; box.append(t.content.firstElementChild);
    const inside = new Set(), said = new Set(), freed = new Set(); // in an instance that stays linked; in one that is told of; in one that was detached
    const els = every(box.firstElementChild), kept = new Set(); // the elements as the copy had them; those in an instance that stays linked
    let behind = false;
    held(box).forEach((n, i) => {
      if (inside.has(n)) return;
      const tie = l.ties[i], system = n.getAttribute(SRC) === "system", known = tie && tie.component === n.getAttribute(INSTANCE) && tie.src === n.getAttribute(SRC);
      const body = known && !to.host && system && to.same ? to.bodyOf(tie.component) : null, within = held(n).slice(1);
      if (known && !to.host && (body || (!n.hasAttribute(SRC) && tie.of && to.partOf(n) === tie.of))) {
        // Out of an instance that was detached around it, it is one of its own: its own key, and what that one changed in it kept as its own.
        if (freed.has(n)) { if (tie.key === null) n.removeAttribute(OF); else n.setAttribute(OF, tie.key); }
        for (const x of within) inside.add(x);
        const all = new Set(every(n)), { own, changed } = ownWithout(tie.own ?? n.outerHTML, all, els, l, to, tie.own ? counts : noCounts());
        for (const x of all) kept.add(x);
        if (!tie.own) behind ||= changed; // it holds layers of its own, and stays as written (D4), a token this file lacks too
        else if (body || changed) fillInstance(n, body || to.fileBody(n), own);
        else if (freed.has(n)) { if (Object.keys(own).length) n.setAttribute(OVERRIDES, JSON.stringify(own)); else n.removeAttribute(OVERRIDES); }
        if (system) linked.add(tie.component);
        return;
      }
      if (system && !to.same) followed = true;
      else if (!said.has(n)) { untied.push({ name: tie?.name || n.getAttribute(INSTANCE), component: n.getAttribute(INSTANCE) }); for (const x of within) said.add(x); }
      for (const x of within) freed.add(x);
      detach(n);
    });
    const more = dressUp(l, els, kept, to, counts, to.here?.[at]);
    behind = behind || more;
    for (const n of box.querySelectorAll(`[${OF}]`)) if (!n.closest(`[${INSTANCE}]`)) n.removeAttribute(OF); // a key of no instance
    return { ...l, html: box.firstElementChild.outerHTML, made: [], ties: [], behind };
  });
  return { clip: { ...clip, layers }, untied, followed, linked: [...linked], tokens: counts.tokens.size, tokensMaybe: counts.tokensMaybe.size, values: counts.values.size };
}
const noCounts = () => ({ tokens: new Set(), tokensMaybe: new Set(), values: new Set() });
// ── The look and the tokens (§1, §2) ──
/** What a copied layer's screen gave it, as frames.js answered it (dressOf) and as a kept copy has it; null: it didn't answer; undefined: an older copy. */
const words = (l) => Array.isArray(l) && l.every((x) => typeof x === "string"), places = (l) => Array.isArray(l) && l.every((x) => Number.isInteger(x) && x >= 0), told = (l, of) => Array.isArray(l) && l.every((x) => Array.isArray(x) && of(x));
const gave = (x) => (x.length === 4 || (x.length === 5 && words(x[4]))) && words([x[0], x[1], x[3]]) && typeof x[2] === "boolean";
export const dressOk = (d) => d === undefined || d === null || (typeof d === "object" && Number.isInteger(d.count) && typeof d.left === "boolean" && told(d.inherits, gave) && words(d.classes) && words(d.rules)
  && told(d.lost, (x) => x.length === 3 && words(x[0]) && places(x[1]) && words(x[2]))
  && !!d.els && typeof d.els === "object" && Object.values(d.els).every((e) => e && told(e.css, gave) && told(e.vars, (x) => x.length === 3 && words([x[0], x[1]]) && (x[2] === 0 || x[2] === 1))));
/** A value with each var() that value(name) gives a value for written as that value; one it gives null for stays. Its fallback goes with it. */
export function withoutVars(text, value) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const m = /^var\(\s*(--[\w-]+)\s*/i.exec(text.slice(i, i + 120)), before = text[i - 1] || "";
    if (!m || /[\w-]/.test(before)) { out += text[i]; continue; }
    let depth = 1, k = i + 4;
    for (; k < text.length && depth; k++) { if (text[k] === "(") depth++; else if (text[k] === ")") depth--; }
    const v = value(m[1]);
    out += v === null ? `${text.slice(i, i + m[0].length)}${withoutVars(text.slice(i + m[0].length, k), value)}` : v;
    i = k - 1;
  }
  return out;
}
const varsIn = (text) => [...String(text).matchAll(/var\(\s*(--[\w-]+)/gi)].map((m) => m[1]);
const every = (n) => [n, ...n.querySelectorAll("*")];
const NONE = () => ({ off: [], els: {}, inherits: [], lost: [] }), both = (a, b) => a.filter((x) => b.includes(x));
/** What is asked of the screens a copy goes into (knownIn): { names, layers }: the tokens it names, and for each layer what its screen gave it,
 *  whose rules may be there too. ask: whether there is something to ask of that layer. frame: a new frame, which has none of a screen's rules. */
export const askedOf = (clip, frame = false) => ({
  names: [...new Set(clip.layers.flatMap((l) => varsIn([l.html, ...Object.values(l.dress?.els || {}).flatMap((e) => e.css.map((d) => d[1])), ...(l.dress?.inherits || []).map((d) => d[1])].join("\n"))))],
  layers: clip.layers.map(({ html, dress: d }) => { const els = Object.fromEntries(Object.entries(d?.els || {}).filter(([, e]) => e.css.length).map(([i, e]) => [i, e.css])), { count = 0, classes = [], rules = [], inherits = [], lost = [] } = d || {};
    return { html, count, classes, rules, els, inherits, lost, ask: classes.length > 0 || (!frame && (inherits.length > 0 || lost.length > 0 || Object.keys(els).length > 0)) }; }) });
/** What all those screens have of it, told: each one's answer: { names: { token: its value in each, null where it has none }, layers }. A layer's: off:
 *  its classes that mean something else in one of them; els, inherits, lost: by their places in what was asked, what the same rule gives in every
 *  one of them, and what is left behind elsewhere that every one of them has by the same rule too. */
export function inAllOf(all, layers) {
  const names = {};
  for (const [i, t] of all.entries()) for (const [n, v] of Object.entries(t.names)) (names[n] ||= all.map(() => null))[i] = v;
  return { names, layers: layers.map((_, k) => {
    const mine = all.map((t) => t.layers[k]), off = [...new Set(mine.flatMap((m) => m.off))];
    if (!mine.length || mine.some((m) => m.off.length !== off.length)) return { ...NONE(), off }; // with other classes taken off, other rules are for it
    return mine.reduce((a, m) => ({ off, els: Object.fromEntries(Object.entries(a.els).map(([i, l]) => [i, both(l, m.els[i] || [])])), inherits: both(a.inherits, m.inherits), lost: both(a.lost, m.lost) }));
  }) };
}
/** The ids of the rules of its own screen that gave a copied layer its look: the same rule in another file changes nothing (§2.11). */
export const gaveIds = ({ dress: d }) => (d ? [...new Set([...Object.values(d.els).flatMap((e) => e.css.map((x) => x[3])), ...d.inherits.map((x) => x[3]), ...d.lost.flatMap((x) => x[0])].filter(Boolean))] : []);
const plain = (v) => v.replace(/\s+/g, " ").replace(/ ?([,()]) ?/g, "$1").trim();
/** What is written for a token: [a FILE_WORDS key, its value in the copy's file], or null when its name stays. The system's own stays by its name
 *  wherever this file has one of that name; one the screen's own styles gave a value is written when it has another here (§2). known: { v, whose }. */
function insteadOf(name, known, to) {
  const here = to.token(name); // its value in each place; undefined: not told
  if (here && !here.includes(null)) return known?.whose === 1 && here.some((v) => plain(v) !== plain(known.v)) ? ["values", known.v] : null;
  return known && !to.systems(name, known.whose) ? [here ? "tokens" : "tokensMaybe", known.v] : null;
}
const family = (p) => (p.startsWith("--") ? p : p.replace(/^-[a-z]+-/, "").split("-")[0]); // border and border-top-color: one may beat the other
/** The look written on one layer's elements, els as the copy had them: what the same rule gives there already isn't, and its class stays. kept: those in
 *  an instance that stays linked, which take none of it (C23). here: what this file's screens have of it (inAllOf's), undefined when they didn't
 *  tell. to: { token(name): its value in each of them, undefined when not told; systems(name, whose): whether it is the design system's here }.
 *  counts: the names whose value was written, added to. → whether something of its look stays behind; undefined: only its <style>s can tell. */
function dressUp(l, els, kept, to, counts, here) {
  const d = dressed(l, els), off = (d && here?.off) || [], wrote = els.map(() => []);
  let behind = d ? d.left || (d.classes.length > 0 && !here) : undefined;
  els.forEach((el, i) => {
    const e = d?.els[i], had = new Map((e?.vars || []).map(([n, v, whose]) => [n, { v, whose }])), other = (v) => varsIn(v).some((n) => insteadOf(n, had.get(n), to));
    let whole = false; // a shorthand with var() written whole takes what a rule after it had back: that is written too
    const css = [...(i ? [] : (d?.inherits || []).map((x, k) => [x, here?.inherits.includes(k)])), ...(e?.css || []).map((x, k) => [x, here?.els[i]?.includes(k)])]
      .filter(([x, same]) => { const write = whole || !same || other(x[1]); whole ||= write && !!x[4]; return write; }).map(([x]) => x);
    if (kept.has(el)) { if (css.length) behind = true; return; }
    const value = (name) => {
      const known = had.get(name), got = insteadOf(name, known, to);
      if (got) { counts[got[0]].add(name); return got[1]; }
      if (known ? known.whose === 1 && !to.token(name) : !d && !new RegExp(`${name}\\s*:`).test(l.html) && (to.token(name) || [null]).includes(null) && !to.systems(name)) behind = true; // never told what it was, or what it is here
      return null;
    };
    const names = (el.getAttribute("class") || "").split(/\s+/).filter(Boolean), left = names.filter((c) => !off.includes(c));
    if (left.length < names.length) { if (left.length) el.setAttribute("class", left.join(" ")); else el.removeAttribute("class"); }
    if (css.length) { const own = el.getAttribute("style") || ""; el.setAttribute("style", `${css.map(([p, v, important]) => `${p}: ${v}${important ? " !important" : ""}`).join("; ")}${own ? `; ${own}` : ""}`); }
    wrote[i] = css.map(([p]) => family(p));
    for (const a of [...el.attributes]) if (/var\(/i.test(a.value)) { const v = withoutVars(a.value, value); if (v !== a.value) el.setAttribute(a.name, v); }
    if (el.localName === "style" && /var\(/i.test(el.textContent)) { const v = withoutVars(el.textContent, value); if (v !== el.textContent) el.textContent = v; }
  });
  // A hover, say: this file's own rule still gives it, unless what was written beats that rule.
  if (d?.lost.some(([, at, props], k) => !here?.lost.includes(k) || at.some((i) => props.some((p) => wrote[i]?.includes(family(p)))))) behind = true;
  return behind;
}
/** What a copied layer's screen gave it, when it is told of the elements the copy has; else null, as when it didn't answer. */
const dressed = (l, els) => (l.dress?.count === els.length ? l.dress : null);
/** An instance's own changes with the value of each token of A's own screen that this file lacks, or has with another (F6): { own, changed }. els: as
 *  dressUp's. */
function ownWithout(own, inside, els, l, to, counts) {
  const d = dressed(l, els), had = new Map(els.flatMap((x, i) => (inside.has(x) ? d?.els[i]?.vars || [] : [])).map(([n, v, whose]) => [n, { v, whose }]));
  let changed = false;
  const value = (name) => { const got = insteadOf(name, had.get(name), to); if (!got) return null; counts[got[0]].add(name); changed = true; return got[1]; };
  const walk = (v) => (typeof v === "string" ? withoutVars(v, value) : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
  return { own: walk(own), changed };
}

/** What the copy's links are in another file (§3), as they were written (D4): { names, links }, how many go to this file's own screen of that name
 *  (goes(to): whether it has one), and how many to a screen it lacks. off, for a design system's canvas, which has no prototype: takes one off a
 *  layer (On tap's None); then { clip, linksHost }, Back among them, as each use of the component would carry it. */
export function linksOver(clip, { doc, goes, off = null }) {
  const count = { names: 0, links: 0, linksHost: 0 };
  const layers = clip.layers.map((l) => {
    const t = doc.createElement("template");
    t.innerHTML = l.html;
    for (const el of t.content.querySelectorAll("[data-go], a[href]")) {
      const to = linkOf(el);
      if (off) { if (to) count.linksHost++; if (to || el.hasAttribute("data-go")) off(el); } else if (to && to !== "back") count[goes(to) ? "names" : "links"]++;
    }
    return off ? { ...l, html: t.content.firstElementChild.outerHTML } : l;
  });
  return { clip: { ...clip, layers }, ...count };
}
// ── The pictures (§3) ──
// A file keeps its pictures itself (its assets/), so a layer that names one is told apart by its address, wherever it stands: an attribute,
// a style, an instance's own changes, a <style> in the layer. A design system's own is /_blob/<id>. data:, the web and videos are none of these.
const OWN = new RegExp(String.raw`(?<![\w.~:/%-])(?:/_asset/|(?:\./)?assets/)(${PICTURE_NAME_SOURCE})(?![a-z0-9.-])`, "g"), SYSTEMS = /(?<![\w.~:/%-])\/_blob\/([a-f0-9]{32})(?![a-f0-9])/g;
function eachText(root, write) {
  for (const n of every(root)) {
    for (const { name, value } of [...n.attributes]) { const v = write(value); if (v !== value) n.setAttribute(name, v); }
    if (n.localName === "style") { const v = write(n.textContent); if (v !== n.textContent) n.textContent = v; }
  }
}
/** The pictures the copy names, each once: { own: the file's, by name; system: its design system's, by id }. */
export function picturesIn(clip, doc) {
  const own = new Set(), system = new Set();
  for (const l of clip.layers) {
    const t = doc.createElement("template");
    t.innerHTML = l.html;
    eachText(t.content.firstElementChild, (v) => { for (const m of v.matchAll(OWN)) own.add(m[1]); for (const m of v.matchAll(SYSTEMS)) system.add(m[1]); return v; });
  }
  return { own: [...own], system: [...system] };
}
/** The layers' pictures named as this file keeps them. got: { name or id: its name here }; one it hasn't, or by the same name, stays as written. */
export function repicture(nodes, got) {
  const to = (all, name) => (Object.hasOwn(got, name) && got[name] !== name ? `/_asset/${got[name]}` : all);
  for (const n of nodes) eachText(n, (v) => v.replace(OWN, to).replace(SYSTEMS, to));
}
export const PICTURE_NAME = new RegExp(`^${PICTURE_NAME_SOURCE}$`);

/** The words of a count, or "" for none. */
export const countedSay = (key, n) => (n ? FILE_WORDS[key](n) : "");
/** What is said of the kinds (§6), in the table's order: { drawn, system, untied }, each a sentence or "". name: what was copied, in words;
 *  A, B: { id, name }, the systems; host: a design system's canvas. */
export function tiesSaid(clip, { untied, followed }, { name, A, B, host }) {
  const n = clip.layers.length, other = A.id !== B.id, a = A.name || FILE_WORDS.otherSystem, b = B.name || FILE_WORDS.thisSystem, drawn = other ? clip.layers.reduce((k, l) => k + (l.drawn || 0), 0) : 0;
  return {
    drawn: drawn ? FILE_WORDS.drawn(drawn, a) : "",
    system: !other ? "" : A.id === NO_SYSTEM ? FILE_WORDS.systemFromPlain(name, n, b) : B.id === NO_SYSTEM ? FILE_WORDS.systemToPlain(name, n, a) : FILE_WORDS.system(name, n, a, b, followed),
    untied: !untied.length ? "" : host ? FILE_WORDS.untiedHost(untied[0].name, untied.length) : FILE_WORDS.untied(untied[0].name, untied.length, [...new Set(untied.map((u) => u.component))]),
  };
}

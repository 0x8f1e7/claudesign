// How well a screen keeps to its design system, read from the screen's own source. No model is asked.
//
// A screen built with a design system should be made of that system's classes and tokens. What this
// looks for is what steps outside it:
//   placeholder   a stand-in where a real icon or picture is still to come
//   class         a class the design system's stylesheets do not have (a name that was made up, or left over)
//   style         styles written inside the screen (a <style> element), outside the system
//   colour        a colour written by hand on an element, where a token belongs
//   size          a spacing, radius or type size written by hand on an element, where a token belongs
//   part          an element or text straight inside a component, where the stylesheet styles it only inside one of the
//                 component's named parts (an <svg> where <span class="ico"><svg> is expected): nothing sizes or places it;
//                 or an element with words and no class straight inside a component whose stylesheet styles only its named
//                 parts there, neither that element nor every child (<div class="ck-st"><h2> where <h3 class="lbl"> is
//                 expected: the browser's own heading shows). Marked `unmarked` (Model squad, item 7 D, contract conflict 4,
//                 2026-12-07).
// It reads structure, not looks: a screen can pass and still be a poor design. That is what a review is for.

const SKIP = new Set(["script", "template", "svg"]);
const COLOUR = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(/i;
const SIZED = /^(?:padding|margin|gap|row-gap|column-gap|border-radius|font-size)/;

/** Every class name the stylesheets given define. */
export function classesOf(css) {
  return new Set([...String(css).matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]));
}

/** What each class of the stylesheets expects inside it, read from the selectors: Map(class → { parts, tags, inner, any }).
 *  parts: the classes it styles inside itself (".a>.b", ".a .b"); tags: the elements it styles itself (".a svg");
 *  inner: the elements it styles only inside one of its parts (".a .ico svg"); any: it styles every child (".a>*"). */
export function partsOf(css) {
  const out = new Map(), of = (c) => out.get(c) || out.set(c, { parts: new Set(), tags: new Set(), inner: new Set(), any: false }).get(c);
  const text = String(css).replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"\n]*"|'[^'\n]*'/g, '""'); // a string ends on its line: a stray quote must not swallow the rules after it
  for (const block of text.split(/[{};]/)) {
    if (!block.includes(".") || /^\s*@/.test(block)) continue;
    for (const selector of block.replace(/\((?:[^()]|\([^()]*\))*\)/g, "").split(",")) {
      // The compounds of one selector, left to right; only what sits inside (a space or ">") counts, never a sibling.
      const steps = selector.trim().split(/\s*([>+~])\s*|\s+/).filter((x) => x !== undefined && x !== "");
      const chain = [];
      for (let i = 0, inside = true; i < steps.length; i++) {
        if (steps[i] === ">") continue;
        if (steps[i] === "+" || steps[i] === "~") { inside = false; continue; }
        const tag = (steps[i].match(/^[a-z][a-z0-9]*|^\*/) || [""])[0], classes = [...steps[i].matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map((m) => m[1]);
        chain.push({ tag, classes, inside });
        inside = true;
      }
      for (let i = 0; i + 1 < chain.length; i++) {
        const next = chain[i + 1];
        if (!next.inside) continue;
        for (const c of chain[i].classes) {
          const o = of(c);
          if (next.classes.length) { for (const p of next.classes) o.parts.add(p); }
          else if (next.tag === "*") o.any = true;
          else if (next.tag) o.tags.add(next.tag);
          const after = chain[i + 2];
          if (next.classes.length && after && after.inside && !after.classes.length && after.tag && after.tag !== "*") o.inner.add(after.tag);
        }
      }
    }
  }
  return out;
}

/** The classes a screen's own <style> elements define (in their selectors), less the system's: the screen's own parts. `root`: a document or one <style>. */
export function ownClassesOf(root, known) {
  const own = new Set(), styles = root.localName === "style" ? [root] : [...root.querySelectorAll("style")];
  for (const st of styles) {
    const css = (st.textContent || "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "\"\"");
    for (const sel of css.replace(/\{[^{}]*\}/g, "{}").split("{}")) for (const m of sel.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)) if (!known.has(m[1])) own.add(m[1]);
  }
  return own;
}

/** The rules of one <style> that restyle the system outside a part of the screen's own: for each, its first system class as ".name",
 *  else its selector, once each. A selector with a class of the screen's own (ownClassesOf) is the screen's own part; at-rules'
 *  own headers (@font-face, @media) and keyframe steps are not selectors of the screen. */
export function restylesOf(style, known) {
  const own = ownClassesOf(style, known), out = new Set();
  const css = (style.textContent || "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "\"\"");
  for (const head of css.replace(/\{[^{}]*\}/g, "{}").split("{}")) {
    const selectors = head.slice(head.lastIndexOf("{") + 1).replace(/\}/g, "");
    if (/@keyframes/i.test(head.slice(0, head.lastIndexOf("{") + 1)) && !selectors.includes(".")) continue;
    for (const raw of selectors.split(",")) {
      const sel = raw.trim();
      if (!sel || sel.startsWith("@") || /^(?:from|to|[\d.]+%)$/i.test(sel)) continue;
      const classes = [...sel.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]);
      if (classes.some((c) => own.has(c))) continue;
      const sys = classes.find((c) => known.has(c));
      out.add(sys ? `.${sys}` : sel.slice(0, 60));
    }
  }
  return [...out];
}

/** A placeholder still to be replaced: an element with the system's stand-in attribute that holds only its label, or nothing. One
 *  that holds an element is a part the screen makes (a progress bar with its steps), counted by newPartsOf, never a placeholder
 *  (the coordinator's ruling, 2026-12-26, the rule of item 5's picture target). */
const MARKS = new Set(["script", "template", "style", "br"]); // what a label may hold and still be only a label
export const madeStandIn = (el, standIn) => !!standIn && el.hasAttribute(standIn) && [...el.children].some((k) => !MARKS.has(k.localName));
export const isStandInPlaceholder = (el, standIn) => !!standIn && el.hasAttribute(standIn) && !madeStandIn(el, standIn);

/** What in the screen steps outside the design system: [{ kind, el, text, code?, owner? }]. `known`: the system's class names.
 *  text says it in code, for Inspect and the tooltip; the page says it in a designer's words from kind, code (the class, or
 *  "property: value") and owner (the component's class a part is missing from, on ownerEl) (names spec §4). roots: the
 *  system's component root classes, when known: an unmarked part is said of the component first. */
export function fitOf(doc, { known, standIn, parts, roots = null }) {
  const out = [], own = ownClassesOf(doc, known);
  const walk = (el) => {
    if (parts && el !== doc.body && el.children.length && [...el.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim())) {
      const owner = [...el.classList].find((c) => { const p = parts.get(c); return p && p.parts.size > 1 && [...el.children].some((k) => [...k.classList].some((x) => p.parts.has(x))); });
      if (owner) out.push({ kind: "part", el, owner, ownerEl: el, words: true, text: `Text straight inside .${owner}, beside its parts: it belongs in one of them (${[...parts.get(owner).parts].slice(0, 6).map((p) => "." + p).join(", ")})` });
    }
    for (const child of el.children) {
      if (parts && el !== doc.body && !child.classList.length && (child.localName === "svg" || !SKIP.has(child.localName))) {
        // An element the stylesheet styles only inside one of this component's parts, put straight inside the component.
        const mine = [...el.classList].map((c) => [c, parts.get(c)]).filter(([, p]) => p);
        const owner = mine.find(([, p]) => p.inner.has(child.localName));
        if (owner && !mine.some(([, p]) => p.any || p.tags.has(child.localName)))
          out.push({ kind: "part", el: child.localName === "svg" ? el : child, owner: owner[0], ownerEl: el, text: `A <${child.localName}> straight inside .${owner[0]}: it belongs in one of its parts (${[...owner[1].parts].slice(0, 6).map((p) => "." + p).join(", ")})` });
        // An element with words and no class, where the component styles only its named parts (two or more, as the rule above
        // asks: one part on a class is a detail, not a set of parts): nothing of it is the system's. A component's own root class
        // is the owner when it is one. A linked instance of the file's own component is not one: it is whole as it is.
        else if (!owner && child.localName !== "svg" && child.textContent.trim() && !child.hasAttribute("data-bk-instance") && !isStandInPlaceholder(child, standIn) && !mine.some(([, p]) => p.any || p.tags.has(child.localName))) {
          const named = mine.find(([c, p]) => p.parts.size > 1 && roots && roots.has(c)) || mine.find(([, p]) => p.parts.size > 1);
          if (named) out.push({ kind: "part", el: child, owner: named[0], ownerEl: el, unmarked: true, text: `A <${child.localName}> with words straight inside .${named[0]}, marked as none of its parts (${[...named[1].parts].slice(0, 6).map((p) => "." + p).join(", ")})` });
        }
      }
      if (SKIP.has(child.localName)) continue;
      // A screen's own part (7a, D13): a <style> that defines classes of its own holds parts the system doesn't have, made from its
      // tokens, and is no fault; one that only restyles the system's classes still is.
      // Judged per rule, not per <style> (the coordinator, 2026-12-26): a rule on the screen's own classes, or on what sits inside an
      // element carrying one, is no fault; a rule that restyles the system outside a part of its own still is, also beside own rules
      // in one <style>, and the finding names that rule's class (else its selector), so a Fix has no reason to take the element out.
      if (child.localName === "style") { for (const code of restylesOf(child, known)) out.push({ kind: "style", el: child.parentElement, code, text: `Styles written inside this screen restyle ${code}` }); continue; }
      if (isStandInPlaceholder(child, standIn)) { out.push({ kind: "placeholder", el: child, text: `Placeholder: ${child.getAttribute(standIn) || "to be replaced"}` }); continue; }
      for (const c of child.classList) if (!known.has(c) && !own.has(c)) out.push({ kind: "class", el: child, code: c, text: `Class not in the design system: ${c}` });
      for (const d of (child.getAttribute("style") || "").split(";")) {
        const at = d.indexOf(":"), prop = d.slice(0, at).trim().toLowerCase(), value = d.slice(at + 1).trim();
        if (at < 1 || prop.startsWith("--") || /var\(/.test(value)) continue;
        if (COLOUR.test(value)) out.push({ kind: "colour", el: child, code: `${prop}: ${value}`, text: `Colour written by hand: ${prop}: ${value}` });
        else if (SIZED.test(prop) && /\d(?:px|rem|em)\b/.test(value)) out.push({ kind: "size", el: child, code: `${prop}: ${value}`, text: `Size written by hand: ${prop}: ${value}` });
      }
      walk(child);
    }
  };
  walk(doc.body);
  return out;
}

/** What the screen's own <style> elements do for each class of the screen's own: Map(class → { box, words }). box: a rule on the
 *  class itself draws something (a background, a border, a shadow); words: a rule sets how words look on it, or on what sits
 *  inside it with no class. A class that only places things (display, gap, padding, a width) has neither. */
const BOX = /^(?:background(?:-color|-image)?|border(?:-(?:top|right|bottom|left|block|inline)(?:-start|-end)?)?(?:-(?:color|width|style))?|box-shadow|outline)$/, NONE = /^(?:none|0(?:px)?|transparent|inherit|initial|unset)$/i;
const WORDS = /^(?:color|font(?:-\w+)?|letter-spacing|text-(?:transform|decoration|shadow))$/;
function drawnBy(doc, own) {
  const out = new Map([...own].map((c) => [c, { box: false, words: false }]));
  for (const st of doc.querySelectorAll("style")) {
    const css = (st.textContent || "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "\"\"");
    for (const [, selectors, body] of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
      const sets = body.split(";").map((d) => [d.slice(0, d.indexOf(":")).trim().toLowerCase(), d.slice(d.indexOf(":") + 1).trim()]).filter(([k, v]) => k && v);
      const box = sets.some(([k, v]) => BOX.test(k) && !NONE.test(v)), words = sets.some(([k]) => WORDS.test(k));
      if (!box && !words) continue;
      for (const raw of selectors.split(",")) {
        const steps = raw.trim().split(/\s*[>+~]\s*|\s+/), classes = (s) => [...s.matchAll(/\.(-?[A-Za-z_][\w-]*)/g)].map((m) => m[1]), last = classes(steps.at(-1) || "");
        for (const c of last) if (out.has(c)) { const o = out.get(c); o.box ||= box; o.words ||= words; }
        if (!last.length && words) for (const c of steps.slice(0, -1).flatMap(classes)) if (out.has(c)) out.get(c).words = true;
      }
    }
  }
  return out;
}

/** The parts this screen makes itself, that the system doesn't have (D13; ux's 7b spec): the layers, outermost first, in the
 *  screen's order. Read from the screen alone, never guessed from the model's words: a layer that carries a class the screen's own
 *  <style> defines, and that draws something by it (a box, or the look of words it holds). From the outside in, the first such layer
 *  is the part and nothing inside it is another. Passed through, never a part: the screen's outermost layer, a layer that only
 *  places things, a component of the system. A stand-in that holds an element is a part by its mark, whatever it draws (madeStandIn).
 *  Not looked into: a placeholder (isStandInPlaceholder), an instance of the system's component. */
export function newPartsOf(doc, { known, standIn, roots = null }) {
  const own = ownClassesOf(doc, known), out = [];
  if (!own.size && !(standIn && doc.querySelector(`[${standIn}]`))) return out; // a made stand-in counts with no style of the screen's own
  const drawn = drawnBy(doc, own), layers = [...doc.body.children].filter((e) => !SKIP.has(e.localName) && e.localName !== "style" && e.localName !== "link"), top = layers.length === 1 ? layers[0] : null;
  const systems = (el) => el.getAttribute("data-bk-src") === "system" || [...el.classList].some((c) => (roots ? roots.has(c) : known.has(c)));
  const holdsWords = (el) => [...el.childNodes].some((n) => (n.nodeType === 3 ? !!n.nodeValue.trim() : n.nodeType === 1 && !SKIP.has(n.localName) && n.localName !== "style" && !n.classList.length && !n.hasAttribute("data-bk-instance") && holdsWords(n)));
  const walk = (el) => {
    for (const child of el.children) {
      if (SKIP.has(child.localName) || child.localName === "style" || isStandInPlaceholder(child, standIn) || child.getAttribute("data-bk-src") === "system") continue;
      if (child !== top && madeStandIn(child, standIn)) { out.push(child); continue; } // a stand-in that holds elements: one part, by its mark, whatever it draws
      const looks = [...child.classList].map((c) => drawn.get(c)).filter(Boolean);
      if (child !== top && !systems(child) && looks.some((l) => l.box || (l.words && holdsWords(child)))) { out.push(child); continue; }
      walk(child);
    }
  };
  walk(doc.body);
  return out;
}

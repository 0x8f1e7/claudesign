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

/** What in the screen steps outside the design system: [{ kind, el, text, code?, owner? }]. `known`: the system's class names.
 *  text says it in code, for Inspect and the tooltip; the page says it in a designer's words from kind, code (the class, or
 *  "property: value") and owner (the component's class a part is missing from, on ownerEl) (names spec §4). roots: the
 *  system's component root classes, when known: an unmarked part is said of the component first. */
export function fitOf(doc, { known, standIn, parts, roots = null }) {
  const out = [];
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
        else if (!owner && child.localName !== "svg" && child.textContent.trim() && !child.hasAttribute("data-bk-instance") && !(standIn && child.hasAttribute(standIn)) && !mine.some(([, p]) => p.any || p.tags.has(child.localName))) {
          const named = mine.find(([c, p]) => p.parts.size > 1 && roots && roots.has(c)) || mine.find(([, p]) => p.parts.size > 1);
          if (named) out.push({ kind: "part", el: child, owner: named[0], ownerEl: el, unmarked: true, text: `A <${child.localName}> with words straight inside .${named[0]}, marked as none of its parts (${[...named[1].parts].slice(0, 6).map((p) => "." + p).join(", ")})` });
        }
      }
      if (SKIP.has(child.localName)) continue;
      if (child.localName === "style") { out.push({ kind: "style", el: child.parentElement, text: "Styles written inside this screen" }); continue; }
      if (standIn && child.hasAttribute(standIn)) { out.push({ kind: "placeholder", el: child, text: `Placeholder: ${child.getAttribute(standIn) || "to be replaced"}` }); continue; }
      for (const c of child.classList) if (!known.has(c)) out.push({ kind: "class", el: child, code: c, text: `Class not in the design system: ${c}` });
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

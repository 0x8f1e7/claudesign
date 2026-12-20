// Props engine: reads and writes component properties on DS markup, driven by *.props.json.
// Works on any DOM (the inert source document or a live frame); it never touches styles.
//
// Schema (one file per component):
//   nodes[]  { name, root (CSS selector), tree?, props[] }
//   tree     the component's parts in DOM order: { key, sel, make?, children? }.
//            Parts are direct children of their parent part; `make` is the markup for a
//            part the engine may create and remove.
//   props    enum    options[] { value, class?, attrs?, at? } or { value, sets[] { at, class, attrs } },
//                    plus ensure[] (parts that exist only in this option) and
//                    content { html, stash } (the option replaces the root's content)
//            boolean class/attrs/at, or sets[]
//            text    at[] (first existing part wins; omitted = the root), optional, stash
//            slot    at, kinds[] { value, has } — read-only: reports what fills the slot
//   readOnly on any prop: the reason the inspector cannot edit it yet.

const scope = (sel) => sel.split(",").map((s) => `:scope > ${s.trim()}`).join(", ");
const tokens = (s) => (s ? s.split(/\s+/).filter(Boolean) : []);
const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

/** Canonical form for comparing markup: class order, attribute order and whitespace-only text
 *  don't count; Baker-private data-bk-* attributes are ignored. */
export function canon(node) {
  if (node.nodeType === 3) return node.data.trim() ? node.data.replace(/\s+/g, " ").trim() : "";
  if (node.nodeType !== 1) return "";
  const attrs = [];
  for (const a of node.attributes) {
    if (a.name.startsWith("data-bk-")) continue;
    if (a.name === "class") { const c = tokens(a.value).sort().join(" "); if (c) attrs.push(`class="${c}"`); }
    else attrs.push(`${a.name}="${a.value}"`);
  }
  const tag = node.localName;
  return `<${[tag, ...attrs.sort()].join(" ")}>${[...node.childNodes].map(canon).join("")}</${tag}>`;
}

function indexTree(tree, path = [], out = new Map()) {
  for (const def of tree || []) {
    const p = [...path, def];
    out.set(def.key, p);
    indexTree(def.children, p, out);
  }
  return out;
}

export class Engine {
  constructor(files) {
    this.nodes = files.flatMap((f) => f.nodes.map((n) => ({ ...n, component: f.component, parts: indexTree(n.tree) })));
  }

  /** The innermost component node that contains `el`: { node, root } or null. */
  nodeFor(el) {
    let best = null;
    for (const node of this.nodes) {
      const root = el.closest(node.root);
      if (root && (!best || (best.root !== root && best.root.contains(root)))) best = { node, root };
    }
    return best;
  }

  // ── parts ────────────────────────────────────────────────────────────────
  find(root, node, key) {
    if (!key) return root;
    let el = root;
    for (const def of node.parts.get(key) || [null]) {
      el = def && el.querySelector(scope(def.sel));
      if (!el) return null;
    }
    return el;
  }

  ensure(root, node, key) {
    if (!key) return root;
    let el = root, siblings = node.tree || [];
    for (const def of node.parts.get(key)) {
      let next = el.querySelector(scope(def.sel));
      if (!next) {
        if (!def.make) return null;
        const t = el.ownerDocument.createElement("template");
        t.innerHTML = def.make;
        next = t.content.firstElementChild;
        // Keep declared order: insert before the first later sibling that exists.
        const later = siblings.slice(siblings.indexOf(def) + 1).map((d) => el.querySelector(scope(d.sel))).find(Boolean);
        el.insertBefore(next, later || null);
      }
      el = next;
      siblings = def.children || [];
    }
    return el;
  }

  remove(root, node, key) {
    const path = node.parts.get(key);
    const el = this.find(root, node, key);
    if (!el || !path[path.length - 1].make) return;
    let parent = el.parentElement;
    el.remove();
    // An absent column takes no space: drop creatable ancestors left empty.
    for (let i = path.length - 2; i >= 0 && path[i].make && !parent.firstElementChild && !parent.textContent.trim(); i--) {
      const up = parent.parentElement;
      parent.remove();
      parent = up;
    }
  }

  // ── enum / boolean ───────────────────────────────────────────────────────
  sets(prop, opt) {
    return opt.sets || (opt.class || opt.attrs ? [{ at: opt.at ?? prop.at, class: opt.class, attrs: opt.attrs }] : []);
  }

  score(root, node, sets) {
    let n = 0;
    for (const s of sets) {
      const el = this.find(root, node, s.at);
      if (!el) continue; // a part that isn't there can't disagree
      for (const c of tokens(s.class)) { if (!el.classList.contains(c)) return -1; n++; }
      for (const [k, v] of Object.entries(s.attrs || {})) { if (el.getAttribute(k) !== v) return -1; n++; }
    }
    return n;
  }

  apply(root, node, sets, on) {
    for (const s of sets) {
      const el = this.find(root, node, s.at);
      if (!el) continue;
      for (const c of tokens(s.class)) el.classList.toggle(c, on);
      for (const [k, v] of Object.entries(s.attrs || {})) on ? el.setAttribute(k, v) : el.removeAttribute(k);
      if (el.getAttribute("class") === "") el.removeAttribute("class");
    }
  }

  readEnum(root, node, prop) {
    let best = null, bestScore = -1;
    for (const opt of prop.options) {
      const s = this.score(root, node, this.sets(prop, opt));
      if (s > bestScore) { best = opt; bestScore = s; }
    }
    return best ? best.value : null; // null: no option agrees with the markup (an instance's own change), read as none
  }

  writeEnum(root, node, prop, from, to) {
    const prev = prop.options.find((o) => o.value === from), next = prop.options.find((o) => o.value === to);
    if (!next) throw new Error(`${node.name}.${prop.name}: no option "${to}"`);
    for (const opt of prop.options) this.apply(root, node, this.sets(prop, opt), false);
    this.apply(root, node, this.sets(prop, next), true);
    for (const key of new Set(prop.options.flatMap((o) => o.ensure || []))) {
      if ((next.ensure || []).includes(key)) this.ensure(root, node, key);
      else this.remove(root, node, key);
    }
    // An option that replaces the content (a loading spinner) keeps the label it displaced.
    if (next.content && !prev?.content) {
      root.setAttribute(next.content.stash, ownText(root));
      root.innerHTML = next.content.html;
    } else if (!next.content && prev?.content) {
      root.textContent = root.getAttribute(prev.content.stash) || "";
      root.removeAttribute(prev.content.stash);
    }
  }

  // ── text ─────────────────────────────────────────────────────────────────
  textTarget(root, node, prop) {
    for (const key of asList(prop.at)) { const el = this.find(root, node, key); if (el) return el; }
    return prop.at ? null : root;
  }

  /** True while an option that replaced the root's content is active: the text lives in the stash. */
  stashed(root, node, prop) {
    if (!prop.stash) return false;
    if (root.hasAttribute(prop.stash)) return true;
    return node.props.some((q) => q.type === "enum" && q.options.find((o) => o.value === this.readEnum(root, node, q))?.content?.stash === prop.stash);
  }

  readText(root, node, prop) {
    if (this.stashed(root, node, prop)) return root.getAttribute(prop.stash) || "";
    const el = this.textTarget(root, node, prop);
    return !el ? "" : el.localName === "input" ? el.getAttribute("value") || "" : ownText(el);
  }

  writeText(root, node, prop, value) {
    if (this.stashed(root, node, prop)) return root.setAttribute(prop.stash, value);
    const key = asList(prop.at)[0];
    if (value === "" && prop.optional) return key && this.remove(root, node, key);
    const el = this.textTarget(root, node, prop) || this.ensure(root, node, key);
    if (!el) throw new Error(`${node.name}.${prop.name}: part "${key}" is missing and can't be created`);
    if (el.localName === "input") return value ? el.setAttribute("value", value) : el.removeAttribute("value");
    for (const n of [...el.childNodes]) if (n.nodeType === 3) n.remove();
    if (value) el.insertBefore(el.ownerDocument.createTextNode(value), el.firstChild);
  }

  // ── public ───────────────────────────────────────────────────────────────
  /** Why `prop` can't be edited on this instance, or null if it can. */
  locked(root, node, prop) {
    if (prop.readOnly) return prop.readOnly;
    if (prop.type === "text") {
      if (this.stashed(root, node, prop)) return null;
      const el = this.textTarget(root, node, prop);
      if (!el) return this.creatable(node, asList(prop.at)[0]) ? null : "This instance has no such part.";
      const key = asList(prop.at).find((k) => this.find(root, node, k));
      const known = (node.parts.get(key)?.at(-1).children || []).map((d) => d.sel);
      const rich = [...el.children].some((c) => !known.some((sel) => c.matches(sel)));
      return rich ? "Contains nested markup; edit on canvas." : null;
    }
    if (prop.type === "enum" || prop.type === "boolean") {
      const sets = prop.type === "enum" ? prop.options.flatMap((o) => this.sets(prop, o)) : this.sets(prop, prop);
      return sets.some((s) => this.find(root, node, s.at)) || !sets.length ? null : "This instance has no such part.";
    }
    return null;
  }

  creatable(node, key) {
    return !!node.parts.get(key)?.at(-1).make;
  }

  read(root, node) {
    const out = {};
    for (const p of node.props) {
      if (p.type === "enum") out[p.name] = this.readEnum(root, node, p);
      else if (p.type === "boolean") out[p.name] = this.score(root, node, this.sets(p, p)) > 0;
      else if (p.type === "text") out[p.name] = this.readText(root, node, p);
      else if (p.type === "slot") {
        const el = this.find(root, node, p.at);
        out[p.name] = !el ? "none" : (p.kinds.find((k) => el.querySelector(k.has)) || { value: "custom" }).value;
      }
    }
    return out;
  }

  write(root, node, name, value) {
    const prop = node.props.find((p) => p.name === name);
    const why = this.locked(root, node, prop);
    if (why) throw new Error(`${node.name}.${name} is read-only: ${why}`);
    const before = this.read(root, node);
    if (prop.type === "enum") this.writeEnum(root, node, prop, before[name], value);
    else if (prop.type === "boolean") this.apply(root, node, this.sets(prop, prop), !!value);
    else if (prop.type === "text") this.writeText(root, node, prop, value);
    // A part created by this write must pick up the states other props put on it.
    for (const q of node.props) {
      if (q === prop || q.readOnly) continue;
      if (q.type === "enum") { const opt = q.options.find((o) => o.value === before[q.name]); if (opt) this.apply(root, node, this.sets(q, opt), true); }
      else if (q.type === "boolean" && before[q.name]) this.apply(root, node, this.sets(q, q), true);
    }
  }
}

function ownText(el) {
  return [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("").replace(/\s+/g, " ").trim();
}

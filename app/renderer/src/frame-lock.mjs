// The frame lock, the part inside a frame (D10): with the page's own
// policy (dev-server.mjs, PAGE_POLICY), it keeps what a design system brings apart from the app. One module for every frame Baker draws a screen or a system in: the canvas, Play,
// focus, the review's pictures and a shared file (frames.js, frameMarkup), a system's previews (system-editor.js, previewDoc),
// the frame a picture is drawn in (app.js, drawPicture), and the page Share opens for all pictures or to print (dev-server.mjs,
// /api/export), whose frames get it from the page. It is put in the text a frame is given and nowhere else: a save, an
// export and a sync never hold it (D3).
//
// What a screen keeps: its scripts, its handlers and its frames. An embedded page the lock can't take stays blank, and is said.
// A new line here keeps to the style of the ones beside it.

/** How a text is read before it goes into a frame. Self-contained, as frameLock is. */
export function frameText(lock, nonce) {
  "use strict";
  const apply = Reflect.apply, find = String.prototype.indexOf, slice = String.prototype.slice, lower = String.prototype.toLowerCase, code = String.prototype.charCodeAt;
  const WORD = "srcdoc", BIG = "SRCDOC", mark = nonce ? '"' + nonce + '"' : "0";
  const SELF = "<script" + (nonce ? " nonce=" + nonce : "") + ">(" + lock + ")(" + frameText + "," + mark + ");<" + "/script>";
  const at = (s, w, from = 0) => apply(find, s, [w, from]), sub = (s, a, b) => apply(slice, s, [a, b]), small = (s) => apply(lower, s, []);
  const ch = (s, i) => (i >= 0 && i < s.length ? s[i] : "");
  // gap: the five blanks between a tag's parts, as the browser reads them.
  const gap = (c) => c === " " || c === "\n" || c === "\t" || c === "\r" || c === "\f";
  const blank = (c) => c <= " " || c >= "\x7f", edge = (c) => c === "" || blank(c) || c === "/" || c === '"' || c === "'";
  const same = (s, from, n, low = WORD, big = BIG) => { if (from < 0) return false; for (let i = 0; i < n; i++) { const c = ch(s, from + i); if (c !== low[i] && c !== big[i]) return false; } return edge(ch(s, from - 1)); };
  // Two words of a link's rel.
  const hints = (v) => { const low = small(v); return at(low, "dns-prefetch") >= 0 || at(low, "preconnect") >= 0; };
  const unhinted = (v) => {
    for (;;) {
      const low = small(v); let w = "dns-prefetch", i = at(low, w); if (i < 0) { w = "preconnect"; i = at(low, w); }
      if (i < 0) return v;
      if (low.length !== v.length) return ""; // a letter that is two in lower case: the places don't match
      v = sub(v, 0, i) + sub(v, i + w.length, v.length);
    }
  };
  // The value after an equals sign at `eq`, as markup reads it: null when the text ends before it does.
  const valueAt = (s, eq) => {
    let i = eq + 1; while (gap(ch(s, i))) i++;
    if (i >= s.length) return null;
    const q = s[i];
    if (q === '"' || q === "'") { const e = at(s, q, i + 1); return e < 0 ? null : sub(s, i + 1, e); }
    let e = i; while (e < s.length && !gap(s[e]) && s[e] !== ">") if (++e - i > 200) return "&";
    return e < s.length ? sub(s, i, e) : null;
  };
  // From behind a tag's name to its ">".
  const endOf = (s, j) => {
    for (;;) {
      while (gap(ch(s, j)) || ch(s, j) === "/") j++;
      if (j >= s.length || s[j] === ">") return j;
      j++; while (j < s.length && !gap(s[j]) && s[j] !== "/" && s[j] !== ">" && s[j] !== "=") j++;
      let k = j; while (gap(ch(s, k))) k++;
      if (ch(s, k) !== "=") continue;
      j = k + 1; while (gap(ch(s, j))) j++;
      const q = ch(s, j);
      if (q === '"' || q === "'") { j = at(s, q, j + 1); if (j < 0) return s.length; j++; } else while (j < s.length && !gap(s[j]) && s[j] !== ">") j++;
    }
  };
  // Where the attributes of the tags with this name stand, one behind the other.
  const tags = (s, low, name) => {
    const whole = { from: 0, to: s.length, next: null }; if (low.length !== s.length) return whole;
    let found = null, left = 20 * s.length;
    for (let p = 0; p < 2; p++) for (let w = (p ? ":" : "<") + name, i = at(low, w); i >= 0; i = at(low, w, i + 1)) {
      const j = i + w.length, c = ch(s, j); if (c !== "" && !gap(c) && c !== "/" && c !== ">") continue;
      const to = endOf(s, j); found = { from: i, to, next: found };
      left -= to - i + 100; if (left < 0) return whole;
    }
    return found;
  };
  const within = (list, e) => { for (; list; list = list.next) if (e > list.from && e <= list.to) return true; return false; };
  // The targets a press may have: none, or the frame itself.
  const stays = (v) => v === "" || (v.length === 5 && small(v) === "_self");
  // `cut`: the text is a piece of a page.
  const MODE = "shadowrootmode", MODES = "SHADOWROOTMODE";
  const clean = (s, cut = false) => {
    const low = small(s), word = at(low, WORD) >= 0, link = cut || at(low, "<link") >= 0 || at(low, ":link") >= 0;
    const some = (name) => at(low, "<" + name) >= 0 || at(low, ":" + name) >= 0;
    const bases = !cut && some("base") && at(low, "target") >= 0 ? tags(s, low, "base") : null, roots = !cut && some("template") && at(low, MODE) >= 0 ? tags(s, low, "template") : null;
    if (!word && !link && !bases && !roots) return s;
    let out = "", from = 0;
    const lost = (e, v, bad) => { if (v === null ? cut : bad(v) || at(v, "&") >= 0) { out += sub(s, from, e - 1) + "&#" + apply(code, s, [e - 1]) + ";"; from = e; } };
    const hold = (end, eq) => {
      let e = end; while (e > 0 && blank(s[e - 1])) e--;
      if (word && e - 6 >= from && same(s, e - 6, 6)) { out += sub(s, from, e - 1) + "&#99;"; from = e; }
      else if (link && e - 3 >= from && same(s, e - 3, 3, "rel", "REL")) lost(e, eq ? valueAt(s, end) : null, hints);
      else if (e - 6 >= from && same(s, e - 6, 6, "target", "TARGET") && (cut || within(bases, e))) lost(e, eq ? valueAt(s, end) : null, (v) => !stays(v));
      else if (e - 14 >= from && same(s, e - 14, 14, MODE, MODES) && (cut || within(roots, e))) {
        const v = eq ? valueAt(s, end) : null;
        if (v !== null && small(v) === "closed") { const i = at(s, v, end + 1); out += sub(s, from, i) + "open"; from = i + v.length; } else lost(e, v, (v) => small(v) !== "open");
      }
    };
    for (let eq = at(s, "="); eq >= 0; eq = at(s, "=", eq + 1)) hold(eq, true);
    hold(s.length, false);
    return from ? out + sub(s, from, s.length) : s;
  };
  // Whether a piece ends inside one of the names.
  const ends = (s, low, big) => { for (let k = low.length - 1; k > 0; k--) if (s.length >= k && same(s, s.length - k, k, low, big)) return true; return false; };
  const part = (s) => { s = clean(s, true); return ends(s, WORD, BIG) || ends(s, "rel", "REL") || ends(s, "target", "TARGET") || ends(s, MODE, MODES) ? sub(s, 0, s.length - 1) + "&#" + apply(code, s, [s.length - 1]) + ";" : s; };
  const plain = (s) => { s = clean(s); for (let w = 0; w < 2; w++) { const d = w ? "<!ATTLIST" : "<!ENTITY"; for (let i = at(s, d); i >= 0; i = at(s, d, i)) s = sub(s, 0, i + 2) + " " + sub(s, i + 2, s.length); } return s; };
  // The scripts written in a text get the frame's number, where it has one.
  const numbered = (s) => { let out = "", from = 0; const low = small(s); if (low.length !== s.length) return s; for (let i = at(low, "<script"); i >= 0; i = at(low, "<script", i + 7)) { const c = ch(s, i + 7); if (c !== "" && (c === ">" || c === "/" || c <= " ") && at(s, " nonce=" + nonce, i + 7) !== i + 7) { out += sub(s, from, i + 7) + " nonce=" + nonce; from = i + 7; } } return out + sub(s, from, s.length); };
  const doc = (s, front = "") => {
    if (nonce) s = numbered(s);
    let i = 0, end = 0; while (i < s.length && s[i] <= " ") i++;
    if (small(sub(s, i, i + 9)) === "<!doctype") { end = at(s, ">", i) + 1; if (!end) { s += ">"; end = s.length; } }
    return clean(sub(s, 0, end)) + front + SELF + clean(sub(s, end, s.length));
  };
  return { clean, part, plain, doc, numbered, at, small, hints, unhinted, stays };
}

/** The lock itself. Its text runs first in a frame, so it names nothing outside itself. `text`: frameText. `nonce`: the frame's number, or "". */
export function frameLock(text, nonce) {
  "use strict";
  const G = globalThis, apply = Reflect.apply, define = Object.defineProperty, described = Object.getOwnPropertyDescriptor, names = Object.getOwnPropertyNames;
  const { clean, part, plain, doc, numbered, at, small, hints, unhinted, stays } = text(frameLock, nonce), WORD = "srcdoc", HELD = "srcdo&#99;";
  // The wrong form for this browser: nothing is drawn, and the page Share opens asks again.
  if (!nonce && !G.trustedTypes) {
    try { document.write("<plaintext hidden>"); } catch { G.stop(); }
    const to = new URL(G.location.href);
    if (to.searchParams.has("types")) { to.searchParams.delete("types"); G.location.replace(to); }
    return;
  }
  const none = (o, k) => { try { define(o, k, { value: undefined, writable: false, enumerable: false, configurable: false }); } catch {} };
  for (const k of names(G)) if (/^(?:webkit|moz)?RTC/.test(k)) none(G, k);
  for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "mozRTCPeerConnection", "XSLTProcessor"]) none(G, k);
  for (const el of [...document.head.children]) el.remove(); // the lock leaves nothing of itself in the page

  const getter = (C, k) => { const d = C && described(C.prototype, k); return d && d.get; };
  const nodeType = getter(Node, "nodeType"), localName = getter(Element, "localName"), attrName = getter(Attr, "name"), owner = getter(Attr, "ownerElement"), attrValue = getter(Attr, "value"), inside = getter(HTMLTemplateElement, "content");
  const SAYS_NOTHING = "\n;void 0//%0A;void%200";
  if (!nonce && G.trustedTypes) G.trustedTypes.createPolicy("default", {
    createHTML: (s, type, sink) => (at(sink, WORD) >= 0 ? doc(s) : at(sink, "write") >= 0 ? part(s) : at(sink, "DOMParser") >= 0 ? plain(s) : clean(s)),
    createScript: (s, type, sink) => (at(sink, "Location") >= 0 ? s + SAYS_NOTHING : s),
    createScriptURL: (s) => s });
  none(G, "trustedTypes");

  // One of the page's own methods or setters, wrapped.
  const method = (o, k, before) => { const d = o && described(o, k), own = d && d.value; if (typeof own === "function") define(o, k, { ...d, value: { [k](...a) { return before(a, this, own); } }[k] }); };
  const setter = (C, k, text) => { const d = C && described(C.prototype, k); if (d && d.set) define(C.prototype, k, { ...d, set(v) { apply(d.set, this, [text(v, this)]); } }); };
  const said = (v) => (v === null ? "" : `${v}`), protoOf = Object.getPrototypeOf, WRONG = TypeError.prototype;
  // What isn't one of these gives `other`.
  const reading = (get, v, other) => { try { return apply(get, v, []); } catch (e) { if (protoOf(e) !== WRONG) throw e; return other; } };
  const kind = (el) => reading(localName, el, ""), typeOf = (v) => reading(nodeType, v, 0);
  const read = Element.prototype.getAttribute, write = Element.prototype.setAttribute, drop = Element.prototype.removeAttribute, make = Document.prototype.createElement;
  const Weak = WeakSet, has = Weak.prototype.has, add = Weak.prototype.add;

  // Every attribute a script writes goes through here.
  let pressed = null;
  const kept = (n, v, el) => {
    if (n.length !== 3 && n.length !== 6) return v;
    n = small(n);
    if (n === "rel") return hints(v) ? unhinted(v) : v;
    if (n === "target") return !stays(v) && (!el || kind(el) === "base" || (pressed && apply(has, pressed, [el]))) ? "" : v;
    return nonce && n === WORD && (!el || kind(el) === "iframe") ? doc(v) : v;
  };
  const named = (n, v) => (a, self, own) => { if (a.length > v) { a[n] = `${a[n]}`; a[v] = `${a[v]}`; a[v] = kept(a[n], a[v], self); } return apply(own, self, a); };
  method(Element.prototype, "setAttribute", named(0, 1)); method(Element.prototype, "setAttributeNS", named(1, 2));
  const setValue = described(Attr.prototype, "value").set;
  // One that is still another element's is left to the browser.
  const moved = (map) => (a, self, own) => { if (a.length && apply(owner, a[0], []) === null) { const v = apply(attrValue, a[0], []), w = kept(apply(attrName, a[0], []), v, map ? null : self); if (w !== v) apply(setValue, a[0], [w]); } return apply(own, self, a); };
  for (const k of ["setAttributeNode", "setAttributeNodeNS"]) method(Element.prototype, k, moved(false));
  for (const k of ["setNamedItem", "setNamedItemNS"]) method(NamedNodeMap.prototype, k, moved(true));
  setter(HTMLLinkElement, "rel", (v) => unhinted(`${v}`));
  for (const C of [HTMLAnchorElement, HTMLAreaElement, HTMLBaseElement]) setter(C, "target", (v, self) => kept("target", `${v}`, self));
  // An attribute's value is made a text first.
  const value = (text) => (v, self) => { if (apply(nodeType, self, []) !== 2) return v; v = text(v); const el = apply(owner, self, []); return el ? kept(apply(attrName, self, []), v, el) : v; };
  setter(Attr, "value", value((v) => `${v}`)); for (const k of ["nodeValue", "textContent"]) setter(Node, k, value((v) => (v === undefined ? "" : said(v))));
  // A link's relList reads as it is.
  const list = described(HTMLLinkElement.prototype, "relList");
  if (list && list.get) define(HTMLLinkElement.prototype, "relList", { ...list, get() { const v = apply(read, this, ["rel"]), copy = apply(make, document, ["link"]); if (v !== null) apply(write, copy, ["rel", v]); return apply(list.get, copy, []); }, set(v) { apply(write, this, ["rel", unhinted(`${v}`)]); } });

  const first = (i, text) => (a, self, own) => { if (a.length > i) a[i] = text(`${a[i]}`); return apply(own, self, a); };
  // The browser's own ways to clean a text.
  for (const C of [Element, G.ShadowRoot]) method(C && C.prototype, "setHTML", first(0, clean));
  method(Document, "parseHTML", first(0, clean));

  if (nonce) {
    for (const C of [Element, G.ShadowRoot]) { setter(C, "innerHTML", (v) => clean(said(v))); setter(C, "outerHTML", (v) => clean(said(v))); method(C && C.prototype, "setHTMLUnsafe", first(0, clean)); }
    method(Element.prototype, "insertAdjacentHTML", first(1, clean));
    method(Range.prototype, "createContextualFragment", first(0, (s) => clean(numbered(s))));
    method(Document, "parseHTMLUnsafe", first(0, clean));
    method(DOMParser.prototype, "parseFromString", first(0, plain));
    for (const k of ["write", "writeln"]) method(Document.prototype, k, (a, self, own) => { let s = ""; for (let i = 0; i < a.length; i++) s += `${a[i]}`; return apply(own, self, [part(numbered(s))]); });
    method(Document.prototype, "execCommand", (a, self, own) => { if (a.length > 2 && small((a[0] = `${a[0]}`)) === "inserthtml") a[2] = clean(`${a[2]}`); return apply(own, self, a); });
    setter(HTMLIFrameElement, WORD, (v) => doc(`${v}`));
    const run = (el) => { if (apply(localName, el, []) === "script") el.nonce = nonce; return el; };
    for (const k of ["createElement", "createElementNS"]) method(Document.prototype, k, (a, self, own) => run(apply(own, self, a)));
  }

  // A frame written in markup waits for this: it is given its document, by the way above, when it is in the page.
  const put = Element.prototype.setAttribute, all = Element.prototype.querySelectorAll, allIn = Document.prototype.querySelectorAll, allOf = DocumentFragment.prototype.querySelectorAll;
  const later = G.setTimeout, state = getter(Document, "readyState"); // while the page is still read, a frame's document set at once is lost (Chrome 159, a frame written inside a frame)
  const give = (el) => { const v = apply(read, el, [HELD]); if (v === null) return; apply(drop, el, [HELD]); const now = () => apply(put, el, [WORD, v]); if (apply(state, document, []) === "loading") apply(later, G, [now, 0]); else now(); };
  const added = getter(MutationRecord, "addedNodes"), size = getter(NodeList, "length"), each = (list, act) => { const n = apply(size, list, []); for (let i = 0; i < n; i++) act(list[i]); };
  const watch = new MutationObserver((changes) => { for (let i = 0; i < changes.length; i++) each(apply(added, changes[i], []), (n) => { if (typeOf(n) === 1) { if (kind(n) === "iframe") give(n); each(apply(all, n, ["iframe"]), give); } }); });
  // Presses on links.
  const pathOf = Event.prototype.composedPath, prevent = Event.prototype.preventDefault, listen = EventTarget.prototype.addEventListener;
  const send = EventTarget.prototype.dispatchEvent, prevented = getter(Event, "defaultPrevented"), up = getter(Node, "parentNode"), hostOf = getter(G.ShadowRoot, "host"), slotOf = getter(Element, "assignedSlot"), slotOfText = getter(Text, "assignedSlot");
  const typeOfEvent = getter(Event, "type"), matches = Element.prototype.matches, Press = G.PointerEvent || G.MouseEvent, PRESS = { __proto__: null, bubbles: true, cancelable: true, composed: true, view: G };
  // The link's own target is read.
  const begin = () => { if (!pressed) { pressed = new Weak(); apply(later, G, [() => { pressed = null; }, 0]); } each(apply(allIn, document, ["base[target]"]), (b) => { if (!stays(apply(read, b, ["target"]))) apply(write, b, ["target", ""]); }); };
  const under = (el) => { // whether el is a link that leaves the frame; any link is marked as pressed
    const k = kind(el); if (k !== "a" && k !== "area") return false;
    apply(add, pressed, [el]); const v = apply(read, el, ["target"]); return v !== null && !stays(v);
  };
  const press = (e) => {
    let stop = true;
    try { let found = false; begin(); const path = apply(pathOf, e, []); for (let i = 0; i < path.length; i++) if (under(path[i])) found = true; stop = found; } finally { if (stop) apply(prevent, e, []); }
  };
  const hear = () => { apply(listen, G, ["click", press, true]); apply(listen, G, ["auxclick", press, true]); };
  hear();
  const isPress = (e) => { const k = reading(typeOfEvent, e, ""); return k === "click" || k === "auxclick"; };
  // The listener is there.
  const room = (n) => (n > 0 ? room(n - 1) + 1 : 0), ready = () => { room(1000); hear(); };
  // The same after a page is opened again.
  const written = Document.prototype.write;
  method(Document.prototype, "open", (a, self, own) => { ready(); try { return apply(own, self, a); } finally { hear(); } });
  for (const k of ["write", "writeln"]) method(Document.prototype, k, (a, self, own) => {
    for (let i = 0; i < a.length; i++) a[i] = `${a[i]}`;
    ready(); try { apply(written, self, [""]); hear(); return apply(own, self, a); } finally { hear(); }
  });
  method(Event.prototype, "stopImmediatePropagation", (a, self, own) => { if (isPress(self)) press(self); return apply(own, self, a); });
  // Pressed by script: read on the event's own way up.
  const above = (n) => { const t = typeOf(n); let to = null; if (t === 1 && slotOf) to = apply(slotOf, n, []); else if (t === 3 && slotOfText) to = apply(slotOfText, n, []); if (!to) to = apply(up, n, []); return to || (t === 11 ? reading(hostOf, n, null) : null); };
  const leaves = (el) => { let stop = false; begin(); for (let n = el; n; n = above(n)) if (under(n)) stop = true; return stop; };
  const cancelled = (e) => { apply(prevent, e, []); return apply(prevented, e, []); };
  const clicking = new Weak(), forget = Weak.prototype.delete;
  method(HTMLElement.prototype, "click", (a, self, own) => {
    ready(); if (!leaves(self)) return apply(own, self, a);
    if (apply(has, clicking, [self]) || apply(matches, self, [":disabled"])) return; // as the browser's own: none inside itself, none on a control that is off
    apply(add, clicking, [self]);
    try { const e = new Press("click", PRESS); if (cancelled(e)) apply(send, self, [e]); } finally { apply(forget, clicking, [self]); }
  });
  // Every event.
  method(EventTarget.prototype, "dispatchEvent", (a, self, own) => { if (a.length && typeOf(self)) { ready(); if (isPress(a[0]) && leaves(self) && !cancelled(a[0])) return true; } return apply(own, self, a); });
  const observe = MutationObserver.prototype.observe, SEE = { __proto__: null, childList: true, subtree: true };
  apply(observe, watch, [document, SEE]);
  method(Element.prototype, "attachShadow", (a, self, own) => {
    const how = a.length ? a[0] : null;
    if (how && (typeof how === "object" || typeof how === "function")) { const mode = `${how.mode}`; a[0] = { __proto__: how, mode: mode === "closed" ? "open" : mode }; }
    const root = apply(own, self, a); apply(observe, watch, [root, SEE]); return root;
  });

  // Documents a script reads are treated the same.
  const seen = new Weak(), asked = getter(XMLHttpRequest, "responseType"), space = getter(Element, "namespaceURI");
  const look = (root, how) => {
    const again = (k, bad) => (el) => { const v = apply(read, el, [k]); if (v !== null && bad(v)) apply(put, el, [k, v]); };
    each(apply(how, root, ["iframe"]), again(WORD, () => true)); each(apply(how, root, ["link"]), again("rel", hints)); each(apply(how, root, ["base"]), again("target", (v) => !stays(v)));
    each(apply(how, root, ["template"]), (el) => { if (apply(space, el, []) === "http://www.w3.org/1999/xhtml") look(apply(inside, el, []), allOf); }); // an SVG's <template> is none
  };
  for (const k of ["response", "responseXML"]) {
    const d = described(XMLHttpRequest.prototype, k);
    define(XMLHttpRequest.prototype, k, { ...d, get() { const v = apply(d.get, this, []); if (v && (k === "responseXML" || apply(asked, this, []) === "document") && !apply(has, seen, [v])) { look(v, allIn); apply(add, seen, [v]); } return v; } });
  }
}

/** A frame's text with the lock in it: every frame Baker draws gets its text through this, last. `trusted`, `from`: what
 *  the browser has, and where the app's own files come from. */
export function locked(html, trusted = !!globalThis.trustedTypes, from = globalThis.location?.origin) {
  const nonce = trusted ? "" : [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join("");
  const policy = trusted ? "require-trusted-types-for 'script'; trusted-types default" : `script-src-elem ${from} 'nonce-${nonce}'; script-src-attr 'unsafe-inline'`;
  return frameText(frameLock, nonce).doc(html, `<meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

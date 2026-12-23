// The frame lock, the part inside a frame (D10): with the page's own
// policy (dev-server.mjs, PAGE_POLICY), it keeps what a design system brings apart from the app. One module for every frame Baker draws a screen or a system in: the canvas, Play,
// focus, the review's pictures and a shared file (frames.js, frameMarkup), a system's previews (system-editor.js, previewDoc),
// the frame a picture is drawn in (app.js, drawPicture), and the page Share opens for all pictures or to print (dev-server.mjs,
// /api/export), whose frames get it from the page. It is put in the text a frame is given and nowhere else: a save, an
// export and a sync never hold it (D3).
//
// What a screen keeps: its scripts, its handlers and its frames. An embedded page the lock can't take stays blank, and is said.

/** How a text is read before it goes into a frame. Self-contained, as frameLock is. */
export function frameText(lock, nonce) {
  const apply = Reflect.apply, find = String.prototype.indexOf, slice = String.prototype.slice, lower = String.prototype.toLowerCase, code = String.prototype.charCodeAt;
  const WORD = "srcdoc", BIG = "SRCDOC", mark = nonce ? '"' + nonce + '"' : "0";
  const SELF = "<script" + (nonce ? " nonce=" + nonce : "") + ">(" + lock + ")(" + frameText + "," + mark + ");<" + "/script>";
  const at = (s, w, from = 0) => apply(find, s, [w, from]), sub = (s, a, b) => apply(slice, s, [a, b]), small = (s) => apply(lower, s, []);
  const blank = (c) => c <= " " || c >= "\x7f", edge = (c) => c === undefined || blank(c) || c === "/" || c === '"' || c === "'";
  const same = (s, from, n) => { for (let i = 0; i < n; i++) { const c = s[from + i]; if (c !== WORD[i] && c !== BIG[i]) return false; } return edge(s[from - 1]); };
  const clean = (s) => {
    if (at(small(s), WORD) < 0) return s;
    let out = "", from = 0;
    const hold = (end) => { let e = end; while (e > 0 && blank(s[e - 1])) e--; if (e - 6 >= from && same(s, e - 6, 6)) { out += sub(s, from, e - 1) + "&#99;"; from = e; } };
    for (let eq = at(s, "="); eq >= 0; eq = at(s, "=", eq + 1)) hold(eq);
    hold(s.length);
    return from ? out + sub(s, from, s.length) : s;
  };
  const part = (s) => { s = clean(s); for (let k = 5; k > 0; k--) if (s.length >= k && same(s, s.length - k, k)) return sub(s, 0, s.length - 1) + "&#" + apply(code, s, [s.length - 1]) + ";"; return s; };
  const plain = (s) => { s = clean(s); for (let w = 0; w < 2; w++) { const d = w ? "<!ATTLIST" : "<!ENTITY"; for (let i = at(s, d); i >= 0; i = at(s, d, i)) s = sub(s, 0, i + 2) + " " + sub(s, i + 2, s.length); } return s; };
  // The scripts written in a text get the frame's number, where it has one.
  const numbered = (s) => { let out = "", from = 0; const low = small(s); if (low.length !== s.length) return s; for (let i = at(low, "<script"); i >= 0; i = at(low, "<script", i + 7)) { const c = s[i + 7]; if ((c === ">" || c === "/" || c <= " ") && at(s, " nonce=" + nonce, i + 7) !== i + 7) { out += sub(s, from, i + 7) + " nonce=" + nonce; from = i + 7; } } return out + sub(s, from, s.length); };
  const doc = (s, front = "") => {
    if (nonce) s = numbered(s);
    let i = 0, end = 0; while (i < s.length && s[i] <= " ") i++;
    if (small(sub(s, i, i + 9)) === "<!doctype") { end = at(s, ">", i) + 1; if (!end) { s += ">"; end = s.length; } }
    return clean(sub(s, 0, end)) + front + SELF + clean(sub(s, end, s.length));
  };
  return { clean, part, plain, doc, numbered, at, small };
}

/** The lock itself. Its text runs first in a frame, so it names nothing outside itself. `text`: frameText. `nonce`: the frame's number, or "". */
export function frameLock(text, nonce) {
  const G = globalThis, apply = Reflect.apply, define = Object.defineProperty, described = Object.getOwnPropertyDescriptor, names = Object.getOwnPropertyNames;
  const { clean, part, plain, doc, numbered, at, small } = text(frameLock, nonce), WORD = "srcdoc", HELD = "srcdo&#99;";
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
  if (nonce) {
    const said = (v) => (v === null ? "" : `${v}`), isWord = (n) => small(n) === WORD, framed = (el) => el && apply(localName, el, []) === "iframe";
    const first = (i, text) => (a, self, own) => { if (a.length > i) a[i] = text(`${a[i]}`); return apply(own, self, a); };
    for (const C of [Element, G.ShadowRoot]) { setter(C, "innerHTML", (v) => clean(said(v))); setter(C, "outerHTML", (v) => clean(said(v))); method(C && C.prototype, "setHTMLUnsafe", first(0, clean)); }
    method(Element.prototype, "insertAdjacentHTML", first(1, clean));
    method(Range.prototype, "createContextualFragment", first(0, (s) => clean(numbered(s))));
    method(Document, "parseHTMLUnsafe", first(0, clean));
    method(DOMParser.prototype, "parseFromString", first(0, plain));
    for (const k of ["write", "writeln"]) method(Document.prototype, k, (a, self, own) => { let s = ""; for (let i = 0; i < a.length; i++) s += `${a[i]}`; return apply(own, self, [part(numbered(s))]); });
    method(Document.prototype, "execCommand", (a, self, own) => { if (a.length > 2 && small((a[0] = `${a[0]}`)) === "inserthtml") a[2] = clean(`${a[2]}`); return apply(own, self, a); });
    setter(HTMLIFrameElement, WORD, (v) => doc(`${v}`));
    const named = (n, v) => (a, self, own) => { if (a.length > v) { a[n] = `${a[n]}`; a[v] = `${a[v]}`; if (framed(self) && isWord(a[n])) a[v] = doc(a[v]); } return apply(own, self, a); };
    method(Element.prototype, "setAttribute", named(0, 1)); method(Element.prototype, "setAttributeNS", named(1, 2));
    const setValue = described(Attr.prototype, "value").set;
    const moved = (a, self, own) => { try { if (isWord(apply(attrName, a[0], []))) apply(setValue, a[0], [doc(apply(attrValue, a[0], []))]); } catch {} return apply(own, self, a); };
    for (const k of ["setAttributeNode", "setAttributeNodeNS"]) method(Element.prototype, k, moved);
    for (const k of ["setNamedItem", "setNamedItemNS"]) method(NamedNodeMap.prototype, k, moved);
    const value = (v, self) => (apply(nodeType, self, []) === 2 && isWord(apply(attrName, self, [])) && framed(apply(owner, self, [])) ? doc(said(v)) : v);
    setter(Attr, "value", value); setter(Node, "nodeValue", value); setter(Node, "textContent", value);
    const run = (el) => { if (apply(localName, el, []) === "script") el.nonce = nonce; return el; };
    for (const k of ["createElement", "createElementNS"]) method(Document.prototype, k, (a, self, own) => run(apply(own, self, a)));
  }

  // A frame written in markup waits for this: it is given its document, by the way above, when it is in the page.
  const read = Element.prototype.getAttribute, write = Element.prototype.setAttribute, drop = Element.prototype.removeAttribute;
  const all = Element.prototype.querySelectorAll, allIn = Document.prototype.querySelectorAll, allOf = DocumentFragment.prototype.querySelectorAll;
  const later = G.setTimeout, state = getter(Document, "readyState"); // while the page is still read, a frame's document set at once is lost (Chrome 159, a frame written inside a frame)
  const give = (el) => { const v = apply(read, el, [HELD]); if (v === null) return; apply(drop, el, [HELD]); const now = () => apply(write, el, [WORD, v]); if (apply(state, document, []) === "loading") apply(later, G, [now, 0]); else now(); };
  const watch = new MutationObserver((changes) => { for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1) { if (n.localName === "iframe") give(n); for (const f of apply(all, n, ["iframe"])) give(f); } });
  const observe = MutationObserver.prototype.observe, SEE = { childList: true, subtree: true };
  apply(observe, watch, [document, SEE]);
  method(Element.prototype, "attachShadow", (a, self, own) => { const root = apply(own, self, a); apply(observe, watch, [root, SEE]); return root; });

  // Documents a script reads are treated the same.
  const seen = new WeakSet(), typeOf = (v) => { try { return apply(nodeType, v, []); } catch { return 0; } }, has = WeakSet.prototype.has, add = WeakSet.prototype.add;
  const look = (root, how) => {
    const frames = apply(how, root, ["iframe"]), held = apply(how, root, ["template"]);
    for (let i = 0; frames[i]; i++) { const v = apply(read, frames[i], [WORD]); if (v !== null) apply(write, frames[i], [WORD, v]); }
    for (let i = 0; held[i]; i++) { let own = null; try { own = apply(inside, held[i], []); } catch {} if (own) look(own, allOf); } // an SVG's <template> is none
  };
  for (const k of ["response", "responseXML"]) {
    const d = described(XMLHttpRequest.prototype, k);
    define(XMLHttpRequest.prototype, k, { ...d, get() { const v = apply(d.get, this, []); if (v && typeof v === "object" && typeOf(v) === 9 && !apply(has, seen, [v])) { look(v, allIn); apply(add, seen, [v]); } return v; } });
  }
}

/** A frame's text with the lock in it: every frame Baker draws gets its text through this, last. `trusted`, `from`: what
 *  the browser has, and where the app's own files come from. */
export function locked(html, trusted = !!globalThis.trustedTypes, from = globalThis.location?.origin) {
  const nonce = trusted ? "" : [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join("");
  const policy = trusted ? "require-trusted-types-for 'script'; trusted-types default" : `script-src-elem ${from} 'nonce-${nonce}'; script-src-attr 'unsafe-inline'`;
  return frameText(frameLock, nonce).doc(html, `<meta http-equiv="Content-Security-Policy" content="${policy}">`);
}

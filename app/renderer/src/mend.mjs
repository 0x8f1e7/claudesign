// The repair of what a save damaged until 2026-12-23 (V12, D4). A save that joined words (strip-code.mjs, joinText) put its
// invisible joiner into every "data:" and before the "=" of an on… word, in addresses too, which can't hold it: each picture and
// font kept in the screen was parted, and a link opened a wrong address. Here it is taken out again, only there: inside an address
// (an address attribute, a srcset, a url() of a style, the same in an instance's own changes), only where that join put it, and only
// where the join as it is now would not put it back. That is asked of the join itself (joinText, joinValue), so what it learns to
// leave alone is repaired from then on. Words are never touched, nor an address joined so that it can't run (a script's, a page kept
// as data).
// The page mends a screen's document at its save, as an undo step (app.js, mendScreens). The server mends the text of what leaves
// a file (dev-server.mjs): the disk is as it was (C8).
import { ADDRESS_ATTRS, joinText, joinValue } from "./strip-code.mjs";
import { joinWords, roundCheck } from "./round-check.mjs";

const J = "\u2060";
/** Where the older join wrote: 1 a scheme, before its ":"; 2 a name, before its "=". */
const MARK = /((?:java|vb|live)script|data)\u2060(?=:)|([\s/"'](?:on[a-z]+|srcdoc|http-equiv)\s*)\u2060(?==)/gi;
const URLS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi;
/** Attributes whose value is a style, or a style's one value (an svg's own). */
const STYLED = /^(?:style|fill|stroke|filter|mask|clip-path|cursor|marker(?:-start|-mid|-end)?|mask-image|background-image)$/i;
const OVERRIDES = "data-bk-overrides";
const isAddress = (name) => ADDRESS_ATTRS.has(name) || name === "imagesrcset";

/** The addresses in a style's text: [start, end]. */
const urlsIn = (css) => [...css.matchAll(URLS)].map((m) => { const v = m[1] ?? m[2] ?? m[3] ?? "", at = m.index + m[0].indexOf(v, 4); return [at, at + v.length]; });
/** What an address is of, as the designer reads it. link: it is where a press goes. before: the text it stands in, up to it. */
function kindOf(address, link, before) {
  if (link) return "link";
  const type = /^\s*data:([a-z-]+)\/([\w.+-]*)/i.exec(address);
  if (type?.[1].toLowerCase() === "image") return "picture";
  if (/^font$/i.test(type?.[1] || "") || /font/i.test(type?.[2] || "") || before.lastIndexOf("@font-face") > before.lastIndexOf("}")) return "font";
  return type ? "file" : "picture";
}
/** The text without these ranges, [from, to] in order. */
const cut = (text, ranges) => { let out = "", at = 0; for (const [from, to] of ranges) { out += text.slice(at, from); at = to; } return out + text.slice(at); };
/** For each of these ranges, whether the join puts a joiner back there once they are all out. */
function putBack(text, ranges, join) {
  const bare = cut(text, ranges), again = join(bare), back = new Set();
  for (let i = 0, k = 0; k < again.length; k++) { if (again[k] === J && bare[i] !== J) back.add(i); else i++; }
  let out = 0;
  return ranges.map(([from, to]) => { const at = from - out; out += to - from; return back.has(at); });
}
/** A text as it is read, and place(i): where its character i is written in `raw`. units: how `raw` is cut, each read by read(). So a
 *  joiner is taken out of what is written and nothing else in it changes, however it is written. */
function readFrom(raw, units, read) {
  const parts = []; let text = "";
  for (const m of raw.matchAll(units)) { const t = read(m[0]); parts.push({ text: text.length, raw: m.index, length: m[0].length, same: t === m[0] }); text += t; }
  return { text, place: (i) => { const p = parts.filter((x) => x.text <= i).at(-1); return p.same ? [p.raw + i - p.text, p.raw + i - p.text + 1] : [p.raw, p.raw + p.length]; } };
}
/** One text with addresses at these places: { text, gone, mended, left }. gone: the ranges taken out. mended and left:
 *  [{ kind, address }], put back and not (again: false: set once more as it was, the next save would damage it anew).
 *  join: the join, as this text would meet it. record: the text as it stands in a record a save joins whole, { raw, place }. */
function mendAt(text, spans, join, { link = false, record = null } = {}) {
  const inside = [];
  for (const m of text.matchAll(MARK)) { const at = m.index + m[0].length - 1, span = spans.find(([from, to]) => at >= from && at < to); if (span) inside.push({ from: span[0], scheme: m[1], start: m.index, at }); }
  if (!inside.length) return { text, gone: [], mended: [], left: [] };
  // In a record an on… word is what the record reads as: after a line break, written "\n", a save joins none. A scheme's joiner stays when
  // either reading puts one back: what the record hides from the join is an address again once it is drawn.
  const ranges = inside.map((x) => [x.at, x.at + 1]), read = putBack(text, ranges, join), written = record ? putBack(record.raw, ranges.map(([at]) => record.place(at)), join) : read;
  inside.forEach((x, i) => { x.stays = written[i] || (!!x.scheme && read[i]); });
  const mended = [], left = [];
  for (const [from, to] of spans) {
    const here = inside.filter((x) => x.from === from);
    if (!here.length) continue;
    const address = cut(text.slice(from, to), here.map((x) => [x.at - from, x.at - from + 1])), part = { kind: kindOf(address, link, text.slice(0, from)), address };
    // One that stays on the scheme an address starts with is there so that it can't run: no damage.
    if (here.some((x) => x.stays && !(x.scheme && !text.slice(from, x.start).trim()))) left.push({ ...part, again: false });
    else if (here.some((x) => !x.stays)) mended.push(part);
  }
  const gone = inside.filter((x) => !x.stays).map((x) => [x.at, x.at + 1]);
  return { text: cut(text, gone), gone, mended, left };
}

/** Each string a JSON text holds as a value: { keys, raw, at }, the keys down to it, the string as written with its quotes, and where. */
function* stringsIn(json) {
  const open = [];
  for (const m of json.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\],:]/g)) {
    const t = m[0], top = open.at(-1);
    if (t === "{" || t === "[") open.push({ list: t === "[", key: null, named: false });
    else if (t === "}" || t === "]") open.pop();
    else if (t === ",") top.named = false;
    else if (t === ":") top.named = true;
    else if (top && !top.list && !top.named) top.key = JSON.parse(t);
    else yield { keys: open.map((x) => x.key), raw: t, at: m.index };
  }
}
const JSON_UNITS = /\\u[\da-f]{4}|\\.|[^\\]+/gi, jsonUnit = (u) => (u[0] === "\\" ? JSON.parse(`"${u}"`) : u);
/** An instance's own changes, as recorded: the addresses in their attributes and styles. */
function mendOverrides(value) {
  try { JSON.parse(value); } catch { return null; } // no record: nothing of it is drawn
  const gone = [], mended = [], left = [];
  for (const { keys, raw, at } of stringsIn(value)) {
    const [, kind, key] = keys, name = String(key).toLowerCase(), whole = kind === "style" && keys.length === 2; // the older form, read still (C23)
    if (!whole && !((kind === "style" || kind === "attrs") && keys.length === 3)) continue;
    const d = readFrom(raw.slice(0, -1), JSON_UNITS, jsonUnit); // the quote before it too: a save reads it there
    if (!d.text.includes(J)) continue;
    const spans = kind === "attrs" && isAddress(name) ? [[1, d.text.length]] : kind === "style" || STYLED.test(name) ? urlsIn(d.text) : [];
    const r = mendAt(d.text, spans, (t) => joinText(t).text, { link: kind === "attrs" && name === "href" && !/^"\s*data\u2060?:/i.test(d.text), record: { raw, place: d.place } });
    for (const [from] of r.gone) gone.push(d.place(from).map((x) => at + x));
    mended.push(...r.mended); left.push(...r.left);
  }
  return { text: cut(value, gone), gone, mended, left };
}
const some = (r) => (r && (r.mended.length || r.left.length) ? r : null);
/** One attribute's value put back, or null when nothing in it is damaged. tag: its element's name. */
export function mendValue(tag, name, value) {
  const n = name.toLowerCase(), join = (t) => joinValue(n, t).text;
  if (!value.includes(J)) return null;
  if (n === OVERRIDES) return some(mendOverrides(value));
  if (isAddress(n)) return some(mendAt(value, [[0, value.length]], join, { link: (n === "href" && /^(?:a|area)$/i.test(tag)) || n === "action" || n === "formaction" }));
  return STYLED.test(n) ? some(mendAt(value, urlsIn(value), join)) : null;
}
/** A <style>'s text, the same way. */
export const mendStyle = (css) => (css.includes(J) ? some(mendAt(css, urlsIn(css), (t) => joinText(t).text)) : null);

// ── A file's text, as it leaves Baker (the server, which has no parser) ──
const PIECE = /<!--[\s\S]*?-->|<(style)((?:\s[^>]*)?)>([\s\S]*?)(<\/style\s*>)|<(textarea|title|script)\b[\s\S]*?<\/\5\s*>|<([a-z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>/gi;
const VALUE = /([^\s"'>/=]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
const REFS = { quot: '"', apos: "'", amp: "&", lt: "<", gt: ">", nbsp: "\u00a0" };
const HTML_UNITS = /&(?:#\d+|#x[\da-f]+|[a-z]+);|[^&]+|&/gi;
/** A character reference as a browser reads it; one not named here is left as written, which the join reads too. */
const htmlUnit = (u) => {
  if (u[0] !== "&" || u.length < 3) return u;
  if (u[1] !== "#") return REFS[u.slice(1, -1).toLowerCase()] ?? u;
  const n = /x/i.test(u[2]) ? parseInt(u.slice(3), 16) : parseInt(u.slice(2), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : u;
};
/** The text with its parted addresses put back, all else as it is. held(text): the server's text rule; a file it would hold only for
 *  this is given as it was, so nothing that left before is refused now. */
export function mendText(html, held) {
  if (typeof html !== "string" || !html.includes(J)) return html;
  const attrs = (tag, text) => text.replace(VALUE, (m, name, two, one, bare) => {
    const raw = two ?? one ?? bare;
    if (!raw.includes(J)) return m;
    const d = readFrom(raw, HTML_UNITS, htmlUnit), r = mendValue(tag, name, d.text), at = m.length - raw.length - (bare === undefined ? 1 : 0);
    return r ? m.slice(0, at) + cut(raw, r.gone.map(([from, to]) => [d.place(from)[0], d.place(to - 1)[1]])) + m.slice(at + raw.length) : m;
  });
  const out = html.replace(PIECE, (m, style, styleAttrs, css, end, raw, tag, text) => {
    if (style) return `<${style}${attrs(style, styleAttrs)}>${mendStyle(css)?.text ?? css}${end}`;
    return tag && text ? `<${tag}${attrs(tag, text)}${m.slice(1 + tag.length + text.length)}` : m;
  });
  return out !== html && held(out) && !held(html) ? html : out;
}

// ── A screen's document (the page) ──
/** What is damaged in a document, read only. step: the element an undo step can put back (what holds el, for one in a template), or
 *  null for the page's own <html>, <head> and <body>. */
function damaged(doc) {
  const out = [], walk = (root, host) => {
    for (const el of root.querySelectorAll("*")) {
      const step = host || (/^(?:html|head|body)$/.test(el.localName) ? null : el);
      for (const a of [...el.attributes]) { const r = mendValue(el.localName, a.name, a.value); if (r) out.push({ el, step, ...r, write: () => { a.value = r.text; } }); }
      if (el.localName === "style" && !el.children.length) { const r = mendStyle(el.textContent); if (r) out.push({ el, step, ...r, write: () => { el.textContent = r.text; } }); }
      if (el.localName === "template" && el.content) walk(el.content, step);
    }
  };
  walk(doc, null);
  return out;
}
/**
 * What a save can put back in a screen: { steps, mended, left }, or null when nothing is damaged. Reads only (C8).
 * steps: [{ el, write }], the outermost elements that change, each with its writes. mended, left: [{ kind, address, el }], each
 * address once, what the notice counts and names (kind: "picture", "font", "link" or "file"; again: on what is left,
 * whether setting it once more helps).
 * It is tried on a copy first, by the save's own round check. A screen that check would refuse only for the repair is left as it
 * is, all of it named; one it refuses anyway waits for a save that goes through (null).
 */
export function mendOf(doc, html) {
  if (!html.includes(J)) return null;
  const found = damaged(doc);
  if (!found.length) return null;
  const passes = (mend) => {
    const copy = new DOMParser().parseFromString(html, "text/html"), write = () => `<!doctype html>\n${copy.documentElement.outerHTML}`, can = () => damaged(copy).filter((x) => x.step && x.mended.length);
    if (mend) for (const x of can()) x.write();
    let c = roundCheck(write());
    if (!c.ok && c.why.join() === "words") { joinWords(copy); c = roundCheck(write()); if (mend && can().length) return false; } // parted again by the same save
    return c.ok;
  };
  const works = passes(true);
  if (!works && !passes(false)) return null;
  const mended = new Map(), left = new Map(), key = (p) => `${p.kind} ${p.address}`, own = (el) => el.getAttribute(OVERRIDES) !== null;
  for (const x of found) for (const [list, p] of [...x.mended.map((p) => [works && x.step ? mended : left, works && x.step ? p : { ...p, again: true }]), ...x.left.map((p) => [left, p])])
    if (!list.has(key(p)) || (own(list.get(key(p)).el) && !own(x.el))) list.set(key(p), { ...p, el: x.el }); // named by the layer that shows it, not by the instance that records it
  for (const k of left.keys()) mended.delete(k);
  const can = works ? found.filter((x) => x.step && x.mended.length) : [], all = [...new Set(can.map((x) => x.step))], tops = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
  return { steps: tops.map((el) => ({ el, write: () => { for (const x of can) if (el.contains(x.step)) x.write(); } })), mended: [...mended.values()], left: [...left.values()] };
}

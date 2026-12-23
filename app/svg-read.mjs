// An SVG read the way a browser reads one: as XML, element by element, with its names, its attributes and their values as they
// come out. One rule for a design system's pictures (profiles/folder.mjs) and a file's (pictures.mjs).
// Pure; no dependency. It is strict: what it can't read whole is refused by whoever asks, never guessed at. (Canvas, 2026-12-23)
//
// It says what a picture holds that is not a picture.

const WS = "[\\t\\n\\r ]", NAME = "[^\\s\"'<>/=&?!;,()\\[\\]{}|\\\\^`~@#$%*+]+";
const OPEN = new RegExp(`<(${NAME})((?:${WS}+${NAME}${WS}*=${WS}*(?:"[^"<]*"|'[^'<]*'))*)${WS}*(/?)>`, "y");
const ATTR = new RegExp(`(${NAME})${WS}*=${WS}*(?:"([^"<]*)"|'([^'<]*)')`, "g");
const CLOSE = new RegExp(`</(${NAME})${WS}*>`, "y"), PI = /<\?([^\s?]+)((?:(?!\?>)[\s\S])*)\?>/y;
const DOCTYPE = new RegExp(`<!DOCTYPE${WS}+${NAME}(?:${WS}+(?:PUBLIC${WS}+(?:"[^"]*"|'[^']*')${WS}+|SYSTEM${WS}+)(?:"[^"]*"|'[^']*'))?${WS}*(?:\\[([^\\]]*)\\]${WS}*)?>`, "y");
/** What a doctype's own part may hold here: comments, and names for plain text (as drawing programs write their addresses). */
const NAMED = new RegExp(`${WS}+|<!--(?:(?!--)[\\s\\S])*-->|<!ENTITY${WS}+(${NAME})${WS}+(?:"([^"<&%]*)"|'([^'<&%]*)')${WS}*>`, "y");
const PREDEFINED = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
/** The encodings a declaration may name: those in which a tag's letters are the letters read here. */
const PLAIN_ENCODING = /^(?:utf-?8|us-ascii|ascii|iso-?8859-\d{1,2}|latin-?1|windows-125\d|macintosh)$/i;
const DECLARED = /^\s+version\s*=\s*["']1\.\d["'](?:\s+encoding\s*=\s*["']([^"']*)["'])?(?:\s+standalone\s*=\s*["'](?:yes|no)["'])?\s*$/;
const local = (name) => name.slice(name.lastIndexOf(":") + 1).toLowerCase();

/** An SVG document's text → { elements: [{ name, local, ns, attrs: [{ name, local, value }], text }], instructions: [target], subset },
 *  or null when it can't be read whole. */
export function readSvg(source) {
  const t = String(source).replace(/^\uFEFF/, "");
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/.test(t)) return null; // no XML holds one: bytes in another encoding, or broken
  const elements = [], instructions = [], entities = new Map(), open = [];
  let at = 0, subset = false, rooted = false;
  const words = (s) => { // a value or a text with its references read, or null when one names nothing known
    if (!s.includes("&")) return s;
    let bad = false;
    const out = s.replace(/&([^;&]*)(;?)/g, (all, name, end) => {
      const n = /^#x([0-9a-f]+)$/i.exec(name), d = /^#([0-9]+)$/.exec(name), code = n ? parseInt(n[1], 16) : d ? parseInt(d[1], 10) : null;
      if (end && code != null && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code);
      if (end && Object.hasOwn(PREDEFINED, name)) return PREDEFINED[name];
      if (end && entities.has(name)) return entities.get(name);
      bad = true; return "";
    });
    return bad ? null : out;
  };
  const take = (re) => { re.lastIndex = at; const m = re.exec(t); if (m) at = re.lastIndex; return m; };
  while (at < t.length) {
    if (t[at] !== "<") {
      const end = t.indexOf("<", at), raw = t.slice(at, end < 0 ? t.length : end), text = words(raw);
      if (text == null || raw.includes("]]>") || (!open.length && /[^\t\n\r ]/.test(raw))) return null;
      if (open.length) open.at(-1).text += text;
      at += raw.length; continue;
    }
    if (t.startsWith("<!--", at)) { const end = t.indexOf("--", at + 4); if (end < 0 || t[end + 2] !== ">") return null; at = end + 3; continue; }
    if (t.startsWith("<![CDATA[", at)) { const end = t.indexOf("]]>", at); if (end < 0 || !open.length) return null; open.at(-1).text += t.slice(at + 9, end); at = end + 3; continue; }
    if (t.startsWith("<?", at)) {
      const first = at === 0, m = take(PI); if (!m) return null;
      if (/^xml$/i.test(m[1])) { const d = DECLARED.exec(m[2]); if (!first || m[1] !== "xml" || !d || (d[1] && !PLAIN_ENCODING.test(d[1]))) return null; } else instructions.push(m[1].toLowerCase());
      continue;
    }
    if (t.startsWith("<!", at)) {
      const m = !rooted && !subset && take(DOCTYPE); if (!m) return null;
      if (m[1] == null) continue;
      subset = true;
      for (let i = 0; i < m[1].length;) { NAMED.lastIndex = i; const e = NAMED.exec(m[1]); if (!e) return null; if (e[1] && !entities.has(e[1])) entities.set(e[1], e[2] ?? e[3] ?? ""); i = NAMED.lastIndex; }
      continue;
    }
    if (t[at + 1] === "/") { const m = take(CLOSE); if (!m || open.pop()?.name !== m[1]) return null; continue; }
    const m = (open.length || !rooted) && take(OPEN); if (!m) return null;
    rooted = true;
    const attrs = [], names = new Set();
    for (const a of m[2].matchAll(ATTR)) { const value = words(a[2] ?? a[3] ?? ""); if (value == null || names.has(a[1])) return null; names.add(a[1]); attrs.push({ name: a[1], local: local(a[1]), value }); }
    let spaces = open.at(-1)?.spaces || {}; // the namespaces in force
    for (const a of attrs) if (a.name === "xmlns") spaces = { ...spaces, "": a.value }; else if (a.name.startsWith("xmlns:")) spaces = { ...spaces, [a.name.slice(6)]: a.value };
    const el = { name: m[1], local: local(m[1]), ns: spaces[m[1].includes(":") ? m[1].slice(0, m[1].indexOf(":")) : ""] ?? null, attrs, text: "", spaces };
    elements.push(el); if (!m[3]) open.push(el);
  }
  return rooted && !open.length ? { elements, instructions, subset } : null;
}

/** Elements that are not part of a drawing, by their local names. */
const NOT_DRAWN = new Set(["script", "foreignobject", "iframe", "frame", "frameset", "embed", "object", "applet", "portal", "handler", "listener"]);
const OTHER_PAGES = /^https?:\/\/www\.w3\.org\/(?:1999\/xhtml|1999\/xsl\/transform|tr\/wd-xsl)/i;
const SCRIPT_ADDRESS = /^(?:java|vb|live)script:|^data:(?:text\/html|application\/xhtml|text\/xml|application\/xml)/i;
const address = (v) => v.replace(/[\u0000-\u0020]+/g, "");

/** What an SVG holds that is not a drawing: "unread" (it can't be read whole), "code", or null for a plain one. */
export function svgHolds(source) {
  const doc = readSvg(source);
  if (!doc || doc.elements[0].local !== "svg") return "unread";
  if (doc.instructions.some((x) => /stylesheet/.test(x))) return "code";
  for (const el of doc.elements) {
    if (NOT_DRAWN.has(el.local) || OTHER_PAGES.test(el.ns || "")) return "code";
    for (const a of el.attrs) {
      if (/^on./.test(a.local) && !a.name.startsWith("xmlns:")) return "code";
      if (a.local === "attributename" && /^(?:[^:]*:)?on/i.test(a.value.trim())) return "code";
      if (a.value.split(";").some((v) => SCRIPT_ADDRESS.test(address(v)))) return "code";
    }
  }
  return null;
}

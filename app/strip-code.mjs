// What a model may not put in a screen: code that runs. One rule, read the way a browser reads markup, used two ways:
//   runsCode(html): a gate. True when the markup holds anything that could run, in any context at once (an attribute, a
//     comment, a style, SVG), so markup hidden in one of them is still seen. It reads the bytes as they are and never edits.
//   stripCode(html): takes out what would run (elements, attributes, a style's code) and keeps the rest, then passes the
//     result through runsCode: what the stripper could not take out cleanly is refused whole (null), never let through.
// The page's vet() still runs on whatever lands (two locks, not one): this is the server's own.
// It began as Shell's S1 import gate, with the style rules added; S1's own gate is now folded into runsCode (70452fc): a file's
// import calls runsCode(html, { allowShellScript: true }) in dev-server.mjs, so an import passes its system's own script
// (SHELL_SCRIPT) and a model's answer does not.
// Pure: no I/O, no DOM, node and the page alike.

/** The one script a saved screen may carry: its design system's own, as its shell writes it (/profiles/<id>/project/…). */
export const SHELL_SCRIPT = /<script src="\/profiles\/[a-z0-9][a-z0-9-]{0,39}\/project\/(?:[A-Za-z0-9_~][A-Za-z0-9._~-]*\/){0,6}[A-Za-z0-9_~][A-Za-z0-9._~-]*\.js"><\/script>/g;
/** Elements that run code or hold another document. */
export const CODE_ELEMENTS = ["script", "iframe", "frame", "frameset", "object", "embed", "applet", "base", "portal"];
/** Attributes whose value is an address the browser may follow or load. */
const ADDRESS_ATTRS = new Set(["href", "src", "action", "formaction", "xlink:href", "data", "poster", "background", "ping", "cite", "srcset", "lowsrc", "dynsrc", "codebase", "manifest", "to", "values", "from", "by"]);
const SCRIPT_ADDRESS = /(?:java|vb|live)script:|data:text\/html|data:application\/xhtml/i;
const STYLE_CODE = /expression\s*\(|url\s*\(\s*['"]?\s*(?:(?:java|vb|live)script:|data:text\/html)|-moz-binding|(?:^|[^\w-]|-ms-|_)behaviou?r\s*:|@import|javascript:/i;

const NAMED_REFS = { tab: "\t", newline: "\n", colon: ":", sol: "/", lpar: "(", rpar: ")", period: ".", semi: ";", nbsp: " ", quot: '"', apos: "'", amp: "&", lt: "<", gt: ">", bsol: "\\", commat: "@" };
const codePoint = (n) => (Number.isInteger(n) && n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "�");
/** Markup as a browser reads it: character references read, and the tabs and line breaks an address ignores taken out. */
export const readRefs = (s) => String(s).replace(/&#x([0-9a-f]+);?/gi, (_, h) => codePoint(parseInt(h, 16))).replace(/&#(\d+);?/g, (_, d) => codePoint(parseInt(d, 10)))
  .replace(/&([a-z]+);?/gi, (m, n) => NAMED_REFS[n.toLowerCase()] ?? m).replace(/[\t\n\r\u0000]/g, "");
/** A style as CSS reads it: comments out, escapes read, so expr/**\/ession( or \65xpression( is seen. */
const readCss = (s) => readRefs(s).replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "").replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => codePoint(parseInt(h, 16))).replace(/\\(.)/g, "$1");
const styleRuns = (css) => STYLE_CODE.test(readCss(css));

const ELEMENT_RE = new RegExp(`<(?:${CODE_ELEMENTS.join("|")})[\\s/>]`, "i");
/** True when html holds code that could run. allowShellScript: a saved screen's own system script passes (an import). */
export function runsCode(html, { allowShellScript = false } = {}) {
  const raw = String(html), seen = allowShellScript ? raw.replace(SHELL_SCRIPT, "") : raw;
  if (ELEMENT_RE.test(seen)) return true; // a script or an embedded document
  if (/[\s/"'](?:on[a-z]+|srcdoc|http-equiv)\s*=/i.test(raw)) return true; // an event handler, a document in an attribute, a header in the page
  if (SCRIPT_ADDRESS.test(readRefs(raw))) return true; // a script address, however it is written
  // Code hidden in a style: a style attribute's value, and a <style> element's text.
  for (const m of raw.matchAll(/[\s/"']style\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi)) if (styleRuns(m[1])) return true;
  for (const m of raw.matchAll(/<style\b[^>]*>([\s\S]*?)(?:<\/style\s*>|$)/gi)) if (styleRuns(m[1])) return true;
  return false;
}

const TAG_RE = /<([a-zA-Z][\w:-]*)((?:\s+[^\s"'>/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/g;
const ATTR_RE = /([^\s"'>/=]+)(?:\s*=\s*("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
const unquote = (v) => (v == null ? "" : /^["']/.test(v) ? v.slice(1, -1) : v);
/** html without what would run, and what was taken out by name ("<script>", "onclick", "href", "style", "<style>"), each
 *  once; html null when what is left still runs (it is refused whole). */
export function stripCode(html) {
  const taken = new Set();
  let out = String(html);
  // Elements that run or hold a document, with what is inside them; then any left open or alone.
  for (const tag of CODE_ELEMENTS) {
    out = out.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, "gi"), () => { taken.add(`<${tag}>`); return ""; });
    out = out.replace(new RegExp(`<\\/?${tag}\\b[^>]*>`, "gi"), () => { taken.add(`<${tag}>`); return ""; });
  }
  // A <style> element whose text runs code: taken out whole.
  out = out.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (all, css) => (styleRuns(css) ? (taken.add("<style>"), "") : all));
  // Attributes: handlers, documents and headers; an address that is a script; a style that runs code.
  out = out.replace(TAG_RE, (all, name, attrs, self) => {
    let changed = false;
    const kept = attrs.replace(ATTR_RE, (a, key, value) => {
      const k = key.toLowerCase(), v = unquote(value);
      const drop = /^on/.test(k) || k === "srcdoc" || k === "http-equiv" || (ADDRESS_ATTRS.has(k) && SCRIPT_ADDRESS.test(readRefs(v))) || (k === "style" && styleRuns(v)) || SCRIPT_ADDRESS.test(readRefs(v));
      if (!drop) return a;
      changed = true; taken.add(k);
      return "";
    });
    return changed ? `<${name}${kept.replace(/\s+/g, " ").replace(/\s+$/, "")}${self ? " /" : ""}>` : all;
  });
  return { html: runsCode(out) ? null : out, taken: [...taken] };
}

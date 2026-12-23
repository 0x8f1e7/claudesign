// Reading views for a design system's technical files: a Markdown document as formatted text, a stylesheet as
// coloured code. Both build elements from the text; nothing in the text is ever treated as markup, so a document
// cannot bring a script, a style or a picture from outside with it. A link is kept only if it is a plain web address, and not Baker's own.

const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter((k) => k != null)); return n; };

/** Whether a web address is the app's own. A text's link leads out to the web, so one of these is its words only. */
export function isBaker(address, here = location) {
  let to; try { to = new URL(address); } catch { return true; }
  const host = to.hostname.toLowerCase().replace(/\.$/, ""), port = (u) => u.port || (u.protocol === "https:" ? "443" : "80");
  if (port(to) !== port(here)) return host === here.hostname.toLowerCase() && !to.port && !here.port; // the shared address over http, sent on to https
  return host === here.hostname.toLowerCase() || /(?:^|\.)localhost$/.test(host) || /^(?:127(?:\.\d+){3}|0\.0\.0\.0)$/.test(host) || /^\[(?:::1?|::ffff:(?:7f[0-9a-f]{2}:[0-9a-f]{1,4}|0:0))\]$/.test(host);
}

/** A line's own marks: `code`, **strong**, *emphasis*, [text](address). links false: a link is its words only, never an element
 *  that opens anything (the research card, D10). */
function inlineOf(text, links = true) {
  const out = [], re = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push(text.slice(at, m.index));
    if (m[1] != null) out.push(el("code", "", m[1]));
    else if (m[2] != null) out.push(el("strong", "", m[2]));
    else if (m[3] != null) out.push(el("em", "", m[3]));
    else if (links && /^https?:\/\//i.test(m[5]) && !isBaker(m[5])) { const a = el("a", "", m[4]); a.href = m[5]; a.target = "_blank"; a.rel = "noopener noreferrer"; out.push(a); }
    else out.push(m[4]);
    at = re.lastIndex;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** A Markdown document as elements: headings, paragraphs, lists, quotes, tables, rules and code blocks. links: as inline's. */
export function markdown(source, { links = true } = {}) {
  const inline = (text) => inlineOf(text, links);
  const root = el("div", "md"), lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
  let i = 0;
  const cells = (line) => line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = line.match(/^\s*(```|~~~)/);
    if (fence) { const body = []; i++; while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]); i++; root.append(el("pre", "", el("code", "", body.join("\n")))); continue; }
    const head = line.match(/^(#{1,6})\s+(.*)$/);
    if (head) { root.append(el("h" + Math.min(6, head[1].length + 1), "", ...inline(head[2].replace(/\s+#+\s*$/, "")))); i++; continue; }
    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { root.append(el("hr")); i++; continue; }
    if (/^\s*>/.test(line)) { const body = []; while (i < lines.length && /^\s*>/.test(lines[i])) body.push(lines[i++].replace(/^\s*>\s?/, "")); root.append(el("blockquote", "", ...inline(body.join(" ")))); continue; }
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1] || "")) {
      const table = el("table"), headRow = el("tr", "", ...cells(line).map((c) => el("th", "", ...inline(c))));
      table.append(el("thead", "", headRow)); i += 2;
      const body = el("tbody");
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.append(el("tr", "", ...cells(lines[i++]).map((c) => el("td", "", ...inline(c)))));
      table.append(body); root.append(el("div", "md-table", table)); continue;
    }
    const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
    if (ITEM.test(line)) {
      // A list, and the lists inside its items: an item set in by two or more is a list of its own inside the item
      // before it, of its own kind, so bullets under a numbered point stay bullets and the numbering goes on after them.
      const readList = (indent) => {
        const first = lines[i].match(ITEM), list = el(/\d/.test(first[2]) ? "ol" : "ul");
        if (list.localName === "ol" && parseInt(first[2], 10) > 1) list.setAttribute("start", String(parseInt(first[2], 10)));
        while (i < lines.length) {
          const next = lines[i].match(ITEM);
          if (!next) { if (lines[i].trim() && /^\s+/.test(lines[i]) && list.lastChild) { list.lastChild.append(" ", ...inline(lines[i].trim())); i++; continue; } break; }
          const depth = next[1].length;
          if (depth >= indent + 2 && list.lastChild) { list.lastChild.append(readList(depth)); continue; }
          if (depth + 2 <= indent) break; // an item of a list further out
          list.append(el("li", "", ...inline(next[3]))); i++;
        }
        return list;
      };
      root.append(readList(line.match(ITEM)[1].length)); continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*(```|~~~)|\s*>|\s*([-*+]|\d+[.)])\s)/.test(lines[i])) para.push(lines[i++].trim());
    root.append(el("p", "", ...inline(para.join(" "))));
  }
  if (!root.childNodes.length) root.append(el("p", "empty", "Nothing written yet."));
  return root;
}

/** A stylesheet as coloured code: comments, selectors, at-rules, properties and values each in their own tone. */
export function styles(source, limit = 400 * 1024) {
  const text = String(source || ""), shown = text.slice(0, limit), pre = el("pre", "code-view");
  const re = /(\/\*[\s\S]*?\*\/)|(\s+)|(@[\w-]+[^{;]*)|([{}])|([\w-]+)(\s*:\s*)([^;{}]+)(;?)|([^{};]+)/g;
  let depth = 0, m;
  while ((m = re.exec(shown))) {
    if (m[1]) pre.append(el("span", "c-note", m[1]));
    else if (m[2]) pre.append(m[2]);
    else if (m[3]) pre.append(el("span", "c-at", m[3]));
    else if (m[4]) { depth += m[4] === "{" ? 1 : -1; pre.append(m[4]); }
    else if (m[5] && depth > 0 && !/\{\s*$/.test(shown.slice(re.lastIndex, re.lastIndex + 2))) pre.append(el("span", "c-prop", m[5]), m[6], el("span", "c-value", m[7]), m[8] || "");
    else pre.append(el("span", "c-sel", m[0]));
  }
  if (text.length > shown.length) pre.append(el("span", "c-note", `\n/* … ${Math.round((text.length - shown.length) / 1024)} KB more, shown when editing */`));
  return pre;
}

/** What a stylesheet holds, in a line: how many rules, how large. */
export const stylesFacts = (source) => { const text = String(source || ""); return `${(text.replace(/\/\*[\s\S]*?\*\//g, "").match(/\{/g) || []).length} rules · ${text.length < 1024 ? text.length + " B" : Math.round(text.length / 1024) + " KB"}`; };

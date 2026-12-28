// A design system as a folder, in the layout of Claude's Design System artifact. No code.
//
//   <profiles>/<id>/project/design-system.json   the index: its title is the system's name
//   <profiles>/<id>/project/tokens.json          the tokens: the one source (tokens.css is compiled from it)
//   <profiles>/<id>/project/README.md            the brand book: what a model reads first
//   <profiles>/<id>/project/components/<Name>/README.md · preview.html
//   <profiles>/<id>/project/components/bundle.css · bundle.js · lib/*.js
//   <profiles>/<id>/project/fonts/<file>
//   <profiles>/<id>/baker.json                   only what Baker needs and the layout has no place for
//
// So the files of a system made by Claude (or read out of its artifact) are used as they are, and
// a system made here can go back out. baker.json: { devices, layerPrefix, standIn, rules, frameVars, previewNotes, components: { <Name>: { rootClass } } }.
//
// Everything in the folder is data from the system's author: each field is checked, nothing is
// run by the server, only the files named below are served, and a component's preview page is
// served as text, so opening its address shows its source instead of running it on Baker's origin.

import crypto from "node:crypto";
import fs from "node:fs/promises";
import { quietReference } from "../strip-code.mjs"; // what a model reads of the system: Review’s quietCode and block escape, for every call
import path from "node:path";
import { readTokens, tokenNames } from "./tokens.mjs";
import { svgHolds } from "../svg-read.mjs";
import { variantsWhy, variantsLeftOutSaid } from "../system-held.mjs"; // what a component’s variants file may hold
import { readThere, listThere } from "../file-lists.mjs"; // only ENOENT is none: a file or a folder that is there and can't be read throws

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const RESERVED = new Set(["plain"]); // the built-in profile's id
/** What a component is for, in a sentence: the first one of its guidelines, after the heading. */
const summaryOf = (doc) => String(doc || "").replace(/^#.*$/gm, "").replace(/\s+/g, " ").trim().split(/(?<=[.!?])\s/)[0].slice(0, 180);
/** The first element in a page's text that carries a class, whole: from its opening tag to the tag that closes it. "" when there is none. */
const elementOf = (clean, cls) => {
  const open = new RegExp(`<([a-z][a-z0-9-]*)\\b[^>]*\\bclass="(?:[^"]*\\s)?${cls.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&")}(?:\\s[^"]*)?"[^>]*>`, "i").exec(clean);
  if (!open) return "";
  const tags = new RegExp(`<(/?)${open[1]}\\b[^>]*>`, "gi");
  tags.lastIndex = open.index;
  for (let depth = 0, m; (m = tags.exec(clean));) {
    if (m[0].endsWith("/>")) continue;
    depth += m[1] ? -1 : 1;
    if (!depth) return clean.slice(open.index, tags.lastIndex);
  }
  return "";
};
/** An example of a component's markup, from its preview: the component's own element (the first one with its class), with
 *  every part inside it; the page's body where no class is known. A preview page opens with captions and other components,
 *  so its first lines are not the component. Long icon drawings are left out when room is short. Cut at a tag. Text for a
 *  model to copy from; it is never run. */
const exampleOf = (html, rootClass, limit = 900) => {
  if (!html) return "";
  const body = (String(html).match(/<body[^>]*>([\s\S]*?)<\/body>/i) || [null, String(html)])[1];
  const clean = body.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "").replace(/\s+/g, " ").trim();
  let out = (rootClass && elementOf(clean, rootClass)) || clean;
  if (out.length > limit) out = out.replace(/(<path\b[^>]*?\sd=")[^"]{40,}(")/g, "$1…$2");
  if (out.length <= limit) return out;
  const cut = out.slice(0, limit);
  return cut.slice(0, cut.lastIndexOf(">") + 1) + " …";
};
const LIMITS = { json: 2 * 1024 * 1024, css: 2 * 1024 * 1024, js: 6 * 1024 * 1024, text: 64 * 1024, preview: 256 * 1024, components: 200, devices: 8, refs: 6, buildRefs: 12, card: 12000, buildCard: 4000, readme: 24000, markup: 8000, docs: 24, doc: 200 * 1024, docRef: 24000 };
/** What is said when a system has more components than Baker reads (F6, W4): one sentence, wherever it is said. */
export const componentsLeftOutSaid = (n) => `${n} ${n === 1 ? "component wasn’t" : "components weren’t"} read: Claudesign reads up to ${LIMITS.components}.`;
const DOC = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}\.md$/;
const HISTORY_DOC = /changelog|history|release|version/i; // what changed and when: for people, never for a model building a screen
const BUILDING_DOC = /layout|content|writing|voice/i; // what a screen built from nothing has to follow
const COMPONENT = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const PICTURE = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg"]);
const notDrawn = (svg) => svg == null || svgHolds(svg) !== null; // an SVG that holds more than a drawing, or can't be read whole, is not shown or served
const DEVICES = [
  { id: "phone", name: "Phone", width: 390, height: 844, rootStyle: {} },
  { id: "tablet", name: "Tablet", width: 768, height: 1024, rootStyle: {} },
  { id: "desktop", name: "Desktop", width: 1440, height: 900, rootStyle: {} },
];
// A name as the system wrote it, with control characters (C0, DEL, C1) taken out before it is trimmed: one made only of them is
// empty and gets the usual fallback, never an invisible name (W3).
const str = (v, max) => { if (typeof v !== "string") return null; const t = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim(); return t && t.length <= max && !/[<>]/.test(t) ? t : null; };
// Frames load from Baker only (their own policy refuses the rest). A remote @import would also hold up
// the stylesheet, so it is taken out of what is served; a remote url(…) is left and reported.
// The whole statement, to its own ";": the address may be quoted and hold a ";" itself (fonts.googleapis.com/css2?family=Inter:wght@400;500).
const REMOTE_IMPORT = /@import\s+(?:url\(\s*(?:"(?:https?:)?\/\/[^"]*"|'(?:https?:)?\/\/[^']*'|(?:https?:)?\/\/[^)]*)\s*\)|"(?:https?:)?\/\/[^"]*"|'(?:https?:)?\/\/[^']*')[^;]*;/gi;
const REMOTE_URL = /url\(\s*["']?(?:https?:)?\/\//i;
// A system's font files reach Baker's frames (opaque origin, so "null" is allowed) only at an address with this per-run key in
// it, written into its stylesheets as they are served: a page that is not Baker's cannot read them at their plain address
//. Its own key, never the page's token (dev-server.mjs TOKEN);
// it changes at every start and is never written to a file, a save, an export or a sync (D3).
const FONT_KEY = crypto.randomBytes(16).toString("hex");
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
/** baker.json's text as a system's own: the object, or an Error saying what is wrong with it (readSystem's checks, one rule
 *  with a publish to the system's artifact and its read-back). A component's rootClass is checked where the component is read. */
export function bakerOf(raw) {
  const need = (ok, why) => { if (!ok) throw new Error(why); return ok; };
  let baker;
  try { baker = JSON.parse(raw); } catch { throw new Error("baker.json is not valid JSON"); }
  need(baker && typeof baker === "object" && !Array.isArray(baker), "baker.json is not an object");
  need(baker.devices === undefined || (Array.isArray(baker.devices) && baker.devices.length && baker.devices.length <= LIMITS.devices), "baker.json: devices must be a short list");
  for (const d of baker.devices || []) need(d && typeof d === "object" && /^[a-z0-9][a-z0-9-]{0,19}$/.test(d.id) && str(d.name, 40) && Number.isInteger(d.width) && Number.isInteger(d.height) && d.width >= 200 && d.width <= 4000 && d.height >= 200 && d.height <= 4000,
    "baker.json: a device needs an id, a name and a whole width and height between 200 and 4000");
  need(new Set((baker.devices || []).map((d) => d.id)).size === (baker.devices || []).length, "baker.json: two devices share an id");
  need(baker.layerPrefix === undefined || /^[A-Za-z_][A-Za-z0-9_-]{0,30}$/.test(baker.layerPrefix), "baker.json: layerPrefix must be the start of a class name");
  need(baker.standIn === undefined || /^data-[a-z][a-z0-9-]{0,30}$/.test(baker.standIn), "baker.json: standIn must be a data-… attribute");
  const frameVars = baker.frameVars === undefined ? {} : baker.frameVars;
  need(frameVars && typeof frameVars === "object" && !Array.isArray(frameVars) && Object.keys(frameVars).length <= 8
    && Object.entries(frameVars).every(([k, v]) => /^--[a-z][a-z0-9-]{0,40}$/.test(k) && typeof v === "string" && /^\d{1,3}px$/.test(v)), "baker.json: frameVars must be a few custom properties with a length in px, like { \"--safe-top\": \"54px\" }");
  const previewNotes = baker.previewNotes === undefined ? "" : baker.previewNotes;
  need(typeof previewNotes === "string" && previewNotes.length <= 400 && /^[A-Za-z0-9 .,#>_-]*$/.test(previewNotes), "baker.json: previewNotes must be a short list of plain selectors, like \"p.cap, figcaption, thead\"");
  need(baker.rules === undefined || (typeof baker.rules === "string" && RULES.name.test(baker.rules)), "baker.json: rules must be a .md or .txt file beside it");
  return baker;
}
/** The rules file a baker.json names, beside it: its name, and the most of it a publish carries (what a model reads of it is
 *  LIMITS.text; the cap is a document's). */
export const RULES = Object.freeze({ name: /^[A-Za-z0-9_][A-Za-z0-9._-]*\.(md|txt)$/, max: LIMITS.doc });
/** A system's property schemas (props/<Component>.props.json beside project/): the one rule for what is one, read here and by
 *  a publish to the system's artifact and its read-back (dev-server.mjs, CARRIED): its folder, a file's name, how many are
 *  taken (the first, by name), why a file's text is left out (JSON with a nodes list, within the size cap, that holds nothing its
 *  preview couldn't: variantsWhy, system-held.mjs; null when it is one), and what is said of one left out. */
export const PROPS = Object.freeze({
  folder: "props", name: /^[A-Za-z][A-Za-z0-9]{0,59}\.props\.json$/, max: LIMITS.components,
  why(raw) { if (typeof raw !== "string" || raw.length > LIMITS.json) return "unread"; let j; try { j = JSON.parse(raw); } catch { return "unread"; } return j && Array.isArray(j.nodes) ? variantsWhy(j) : "unread"; },
  ok: (raw) => PROPS.why(raw) === null,
  said: (file, why, from) => variantsLeftOutSaid(file.replace(/\.props\.json$/, ""), why, from),
});

/** Read one design-system folder: { profile, notes }, or an Error saying what is wrong with it. Also used to check a folder before it is taken in. */
export async function readSystem(dir, id, { types, under }) {
  const need = (ok, why) => { if (!ok) throw new Error(why); return ok; };
  const project = path.join(dir, "project"), base = `/profiles/${id}/project/`;
  const file = async (rel, max) => { // a file of the system, by its path under project/: its absolute path, or null
    const abs = under(project, rel), stat = abs && (await fs.stat(abs).catch(() => null));
    return stat && stat.isFile() && stat.size <= max ? abs : null;
  };
  const text = async (rel, max) => { const abs = await file(rel, max); return abs ? fs.readFile(abs, "utf8") : null; };
  const json = async (rel, what) => {
    const raw = await text(rel, LIMITS.json);
    if (raw == null) return null;
    try { return JSON.parse(raw); } catch { throw new Error(`${what} is not valid JSON`); }
  };

  // ── The index: without it this is not a design system in the layout.
  const index = await json("design-system.json", "project/design-system.json");
  need(index && typeof index === "object" && !Array.isArray(index), "no project/design-system.json (the index of a design system in the artifact layout)");
  const name = need(str(index.title, 80), "project/design-system.json has no title (the system's name)");
  const notes = [];
  // The pictures the index names (illustrations, logos, icons): kept at project/assets/<group>/<file>, asked for by the id the artifact gave them.
  const blobs = new Map();
  for (const [group, g] of Object.entries(index.assetGroups && typeof index.assetGroups === "object" && !Array.isArray(index.assetGroups) ? index.assetGroups : {})) {
    for (const [key, f] of Object.entries(g && g.files && typeof g.files === "object" ? g.files : {})) {
      if (f && typeof f.blob === "string" && /^[a-f0-9]{32}$/.test(f.blob) && PICTURE.has(path.extname(key).toLowerCase()) && !blobs.has(f.blob)) blobs.set(f.blob, `assets/${group}/${key}`);
    }
  }
  // The same pictures by group, in the order the index gives: the groups, then each group's files. Only what is really in the folder.
  const groupOrder = Array.isArray(index.groups) ? index.groups.map(String) : [], pictureGroups = [];
  for (const [group, g] of Object.entries(index.assetGroups && typeof index.assetGroups === "object" && !Array.isArray(index.assetGroups) ? index.assetGroups : {}).sort((a, b) => ((groupOrder.indexOf(a[1]?.name) + 1) || 99) - ((groupOrder.indexOf(b[1]?.name) + 1) || 99))) {
    const files = g && g.files && typeof g.files === "object" ? g.files : {}, order = Array.isArray(g?.order) ? g.order.map(String) : [], list = [];
    for (const [key, f] of Object.entries(files).sort((a, b) => ((order.indexOf(a[1]?.name) + 1) || 1e6) - ((order.indexOf(b[1]?.name) + 1) || 1e6) || a[0].localeCompare(b[0]))) {
      if (list.length >= 2000 || !f || blobs.get(f.blob) !== `assets/${group}/${key}` || !(await file(`assets/${group}/${key}`, 15 * 1024 * 1024))) continue;
      if (/\.svg$/i.test(key) && notDrawn(await text(`assets/${group}/${key}`, 2 * 1024 * 1024))) continue; // not one Baker serves: not one it lists
      list.push({ key, name: str(String(f.name ?? key), 120) || key, id: f.blob });
    }
    if (list.length) pictureGroups.push({ key: group, name: str(String(g.name ?? group), 60) || group, tile: ["l", "m", "s", "xs"].includes(g.tile) ? g.tile : "m", files: list });
  }
  /** A stored picture, by id: its file; or, for an SVG, its text when it holds nothing that runs (it is served from Baker's own address). */
  const blob = async (id) => {
    const rel = blobs.get(id), abs = rel ? await file(rel, 15 * 1024 * 1024) : null;
    if (!abs || path.extname(abs).toLowerCase() !== ".svg") return abs;
    const body = await fs.readFile(abs, "utf8");
    return notDrawn(body) ? null : { body, type: "image/svg+xml" };
  };

  // ── Tokens: tokens.json is the source. A tokens.css beside it (the artifact's page generates one) is used as it is.
  const tokensJson = await json("tokens.json", "project/tokens.json");
  const tk = tokensJson ? readTokens(tokensJson, { fontUrl: (f) => base + f }) : null;
  if (tk?.dropped) notes.push(`tokens.json: ${tk.dropped} ${tk.dropped === 1 ? "entry was" : "entries were"} left out (a name or value Claudesign does not accept)`);
  const ownTokensCss = await text("tokens.css", LIMITS.css);
  const bundleCss = await text("components/bundle.css", LIMITS.css);
  need(tk || ownTokensCss != null || bundleCss != null, "it has no tokens.json, tokens.css or components/bundle.css: nothing to style a screen with");
  const tokensCss = ownTokensCss ?? tk?.css ?? "";
  const clean = (css) => css.replace(REMOTE_IMPORT, "/* a remote @import was removed: Claudesign's frames make no outside request */");
  let remote = false; // it names files on the internet that Baker does not load (a web font's @import, a url(…)): a yes/no for its view; the files are named in the notes (the log) only
  for (const [rel, css] of [["tokens.css", ownTokensCss], ["components/bundle.css", bundleCss]]) {
    if (css == null) continue;
    if (css.search(REMOTE_IMPORT) >= 0) { remote = true; notes.push(`${rel}: a remote @import is removed when served (frames make no outside request)`); }
    if (REMOTE_URL.test(css.replace(REMOTE_IMPORT, ""))) { remote = true; notes.push(`${rel}: it names a remote file in url(…), which a frame will not load; bring the file into the folder`); }
  }
  const themes = tk && tk.themes.length > 1 ? { attr: "data-theme", values: tk.themes.map((t) => t.id) } : null;
  const tokens = tk ? tk.tokens.map((t) => t.name) : tokenNames(`${tokensCss}\n${bundleCss || ""}`);
  const tokenUsage = tk ? Object.fromEntries(tk.tokens.filter((t) => t.usage).map((t) => [t.name, t.usage])) : {};
  const tokenFamilies = tk ? Object.fromEntries(tk.tokens.filter((t) => t.family).map((t) => [t.name, t.family])) : {}; // a token's family in tokens.json (spacing, radius…): none for a tokens.css alone

  // ── Scripts: the libraries the generated manifest lists, then the bundle. They run only in a screen's sandboxed frame.
  const scripts = [];
  const manifest = await json("manifest.json", "project/manifest.json").catch(() => null);
  for (const lib of (Array.isArray(manifest?.libraries) ? manifest.libraries : []).slice(0, 8)) {
    if (typeof lib?.file === "string" && /^components\/lib\/[A-Za-z0-9_][A-Za-z0-9._-]*\.js$/.test(lib.file) && (await file(lib.file, LIMITS.js))) scripts.push(lib.file);
  }
  if (await file("components/bundle.js", LIMITS.js)) scripts.push("components/bundle.js");

  // ── What only Baker needs.
  // Its settings, components and property schemas: one that is there and can't be read throws, so the system is never read
  // without them, nor given the model its README in place of its rules (canvas-read-errors.md B8; M6). Missing is none, as before.
  const bakerRaw = await readThere(path.join(dir, "baker.json"));
  const baker = bakerRaw != null ? bakerOf(bakerRaw) : {};
  const devices = baker.devices === undefined ? DEVICES : baker.devices.map((d) => ({ id: d.id, name: d.name.trim(), width: d.width, height: d.height, rootStyle: {} }));
  // What a screen's frame sets for the system's own variables: a frame is a picture of a device, with no real status bar
  // or home indicator, so the space the system keeps for them (its safe areas) is said here, once, for every screen.
  const frameVars = baker.frameVars === undefined ? {} : baker.frameVars;
  const frameStyle = Object.entries(frameVars).map(([k, v]) => `;${k}:${v}`).join("");
  // What in a component's preview is a note about it, not the component (a caption, a table's headings, a remark): as
  // selectors. Baker leaves these out when it shows a preview, so the page is the components alone. The files are not
  // touched: the notes stay for whoever reads them, the model among them.
  const previewNotes = baker.previewNotes === undefined ? "" : baker.previewNotes;
  let rules = "";
  if (baker.rules !== undefined) rules = (await fs.readFile(path.join(dir, baker.rules), "utf8").catch(() => need(false, `baker.json: ${baker.rules} can't be read`))).slice(0, LIMITS.text).trim();
  const declared = baker.components && typeof baker.components === "object" && !Array.isArray(baker.components) ? baker.components : {};

  // ── Components: a folder each, with guidelines and a live preview. The Cover is the system's own front page, not a component.
  const components = [];
  // Past the limit a component is not read, but counted, so what was left out is said (F6, W3): the same test as a read
  // one (a README.md with words, or a preview.html), by size alone, so nothing more is read.
  let componentsLeftOut = 0;
  const sizeOf = async (rel, max) => { const abs = await file(rel, max); return abs ? (await fs.stat(abs)).size : null; };
  for (const d of ((await listThere(path.join(project, "components"), { withFileTypes: true })) || []).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!d.isDirectory() || !COMPONENT.test(d.name) || d.name === "Cover") continue;
    if (components.length >= LIMITS.components) { if ((await sizeOf(`components/${d.name}/README.md`, LIMITS.text)) || (await sizeOf(`components/${d.name}/preview.html`, LIMITS.preview)) != null) componentsLeftOut++; continue; }
    const doc = (await text(`components/${d.name}/README.md`, LIMITS.text)) || "";
    const preview = await text(`components/${d.name}/preview.html`, LIMITS.preview);
    if (!doc && preview == null) continue;
    // The class its markup starts from: said in baker.json, else the first class with the system's prefix in its guidelines or its preview.
    const said = declared[d.name]?.rootClass;
    need(said === undefined || /^[A-Za-z_][A-Za-z0-9_-]{0,60}$/.test(said), `baker.json: ${d.name}: rootClass must be a class name`);
    const prefix = baker.layerPrefix, find = prefix && new RegExp(`(?:^|[\\s"'\`.])(${escapeRe(prefix)}[A-Za-z0-9_-]*)`);
    const rootClass = said || (find && ((doc.match(find) || [])[1] || ((preview || "").replace(/<!--[\s\S]*?-->/g, "").match(find) || [])[1])) || null;
    // doc, summary, example and markup are only ever read by a model: each as quietReference gives it (owner, 2026-12-17).
    components.push({ name: d.name, rootClass, blurb: summaryOf(doc), doc: quietReference(doc), preview: preview != null ? `${base}components/${d.name}/preview.html` : null, summary: quietReference(summaryOf(doc)), example: quietReference(exampleOf(preview, rootClass)), markup: quietReference(exampleOf(preview, rootClass, LIMITS.markup)) });
  }
  if (componentsLeftOut) notes.push(componentsLeftOutSaid(componentsLeftOut)); // the log, the import's answer and the system's row

  // ── What a model is told: the system's name and components, Baker's rules for screens if given, else the start of the brand book.
  const readme = ((await text("README.md", 200 * 1024)) || "").trim();
  // What the system writes for people and models; a part a tool generated into the README (an index of its own files) is left out.
  const guidance = rules || readme.split(/\n(?:-{3,}\s*\n+)?##[^\n]*\(generated[^\n]*\n/)[0].trim().slice(0, LIMITS.readme);
  // Its other documents (its foundations: colour, layout, content…): the ones its index lists, in that order, then any other beside the README.
  const listedDocs = Array.isArray(index.docs?.sections) ? index.docs.sections.map((p) => String(p).replace(/^project\//, "")) : [];
  const foundDocs = (await fs.readdir(project).catch(() => [])).filter((f) => DOC.test(f) && f !== "README.md").sort();
  const docs = [];
  for (const f of [...new Set([...listedDocs.filter((f) => foundDocs.includes(f)), ...foundDocs])].slice(0, LIMITS.docs)) {
    const body = await text(f, LIMITS.doc);
    if (body == null) continue;
    docs.push({ file: f, title: str((body.match(/^#\s+(.+)$/m) || [])[1] || "", 80) || f.replace(/\.md$/, "").replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase()), text: body,
      outline: (body.match(/^##\s+.+$/gm) || []).map((l) => l.replace(/^##\s+/, "").trim().slice(0, 60)).slice(0, 14) });
  }
  const docRef = (d) => `<reference name="guideline ${d.title}">\n${quietReference(d.text.slice(0, LIMITS.docRef))}\n</reference>`;
  const promptRules = quietReference([`These screens are written with the design system "${name}". Its stylesheet is already loaded in every screen.`,
    components.length ? `Its components: ${components.map((c) => (c.rootClass ? `${c.name} (.${c.rootClass})` : c.name)).join(", ")}. Prefer them, with the markup their references show.` : "",
    tokens.length ? `Use its tokens (custom properties) for colour, spacing, radius and type, never raw values and never a token name you were not given. Its tokens: ${tokens.slice(0, 400).map((t) => `--${String(t).replace(/^--/, "")}`).join(", ")}.` : "",
    components.length ? "Build with its components first: the references list every one with what it is for, and show their markup. Copy a component's classes, parts and order from its reference; do not write classes of your own for something a component does." : "",
    "Only where the design system has nothing that fits, write plain HTML with a <style> element inside the screen's root element, using its tokens; say in your summary what you could not find a component for.",
    // Two languages, kept apart: what is on a screen, and what is said to the designer.
    "The words on a screen (titles, labels, buttons, messages, sample text) are in the language this design system's content rules call for, if its rules, README or guidelines here name one, whatever language the designer writes to you in. If they name none, keep the language the screen already uses, and for a new screen the designer's. What you say to the designer (a summary, a note, a question) is in the designer's own language: neither language changes the other.",
    guidance && `${rules ? "Its rules for screens" : "From its README"}:\n${guidance}`,
    docs.length ? `Its guidelines, by document (the ones a request is about are given in full in the references):\n${docs.filter((d) => !HISTORY_DOC.test(d.file)).map((d) => `- ${d.title}${d.outline.length ? `: ${d.outline.join(" · ")}` : ""}`).join("\n")}` : ""].filter(Boolean).join("\n"));

  const release = [index.lastChange?.release, tk?.release].map((v) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, 30) : "")).find((v) => /^[A-Za-z0-9][A-Za-z0-9 ._-]*$/.test(v)) || null;
  const fonts = new Set(tk && ownTokensCss == null ? tk.fonts : []);
  for (const f of await fs.readdir(path.join(project, "fonts")).catch(() => [])) if (/^[A-Za-z0-9_][A-Za-z0-9._-]*\.(woff2|woff|ttf|otf)$/.test(f)) fonts.add(`fonts/${f}`);
  const styles = ["tokens.css", ...(bundleCss != null ? ["components/bundle.css"] : [])];
  const shell = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title></title>
${styles.map((f) => `<link rel="stylesheet" href="${base}${f}">`).join("\n")}
</head>
<body style="margin:0;height:100vh${frameStyle}">
<main></main>
${scripts.map((f) => `<script src="${base}${f}"></script>`).join("\n")}
</body>
</html>`;
  const previews = new Set(components.filter((c) => c.preview).map((c) => `components/${c.name}/preview.html`));
  // Property schemas for the inspector (props/<Component>.props.json beside project/): what a component's variants,
  // states and texts are, as the system's own authors wrote them down. Baker derives none; a system without them
  // gets the generic properties only. A schema is data: read as JSON, served as JSON, never run.
  const schemaNames = [], variantsLeftOut = {}; // variantsLeftOut: component → what is said of it (the page's: a model is told nothing of it, M6)
  for (const e of ((await listThere(path.join(dir, PROPS.folder), { withFileTypes: true })) || []).sort((x, y) => (x.name < y.name ? -1 : 1))) {
    if (!e.isFile() || !PROPS.name.test(e.name) || schemaNames.length >= PROPS.max) continue;
    const raw = await fs.readFile(path.join(dir, PROPS.folder, e.name), "utf8").catch(() => null);
    const why = PROPS.why(raw);
    if (why === null) schemaNames.push(e.name); else notes.push(variantsLeftOut[e.name.replace(/\.props\.json$/, "")] = PROPS.said(e.name, why));
  }
  const schemaBase = `/profiles/${id}/props/`;
  // A font's keyed address, and a served stylesheet with each url(…) that names one of the system's fonts put there: tokens.json's
  // absolute address, or a relative one (fonts/x.woff2 from tokens.css, ../fonts/x.woff2 as an export takes it, kit() below).
  const keyed = `/profiles/${id}/_font/${FONT_KEY}/`, top = `/profiles/${id}/`;
  const keyFonts = (css, sheet) => css.replace(/url\(\s*(["']?)([^"')\s]+)\1\s*\)/g, (all, q, u) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(u)) return all;
    let at; try { at = decodeURIComponent(new URL(u, "http://baker" + sheet).pathname); } catch { return all; }
    const rel = at.startsWith(base) ? at.slice(base.length) : at.startsWith(top) ? at.slice(top.length) : null;
    return rel != null && fonts.has(rel) ? `url("${keyed}${rel}")` : all;
  });

  return {
    profile: {
      id, name, variantsLeftOut,
      client: {
        devices, themes,
        layers: baker.layerPrefix ? { classPrefix: baker.layerPrefix } : { all: true },
        previewNotes,
        standIn: baker.standIn || null,
        shell, rootSelector: null, dropLinks: [], fontCss: null, measure: null, schemas: schemaNames.map((n) => schemaBase + n), critics: [], brief: false,
        ...(componentsLeftOut ? { componentsLeftOut, componentsLeftOutSaid: componentsLeftOutSaid(componentsLeftOut) } : {}), // for the page only: what a model is told is unchanged (M6)
      },
      /** What the server sends at an address: resolve(), but a font only at its keyed address, never at its plain one, and the
       *  system's stylesheets with their fonts at the keyed address. resolve() stays as the files are (a sync takes a stylesheet
       *  Baker makes from it), so the key is only ever in this server's answers (D3). */
      async serve(pathname) {
        if (pathname.startsWith(keyed)) { const rel = pathname.slice(keyed.length); return fonts.has(rel) ? under(project, rel) : null; }
        if (pathname.startsWith(base) && fonts.has(pathname.slice(base.length))) return null;
        const hit = await this.resolve(pathname);
        return hit && typeof hit === "object" && /^text\/css/.test(hit.type) && fonts.size ? { ...hit, body: keyFonts(hit.body, pathname) } : hit;
      },
      /** Each font's keyed address, by its path under project/ as `fonts` holds it: for the system's own editor, whose draft
       *  stylesheet is drawn inline and never passes serve() (dev-server.mjs, /api/system, which decides who gets it). Built here,
       *  in memory; never written anywhere (D3). */
      fontAddresses: () => Object.fromEntries([...fonts].map((rel) => [rel, `${keyed}${rel}`])),
      async resolve(pathname) {
        if (pathname.startsWith("/_blob/")) return blob(pathname.slice(7));
        if (pathname.startsWith(schemaBase)) { const n = pathname.slice(schemaBase.length); if (!schemaNames.includes(n)) return null; const raw = await fs.readFile(path.join(dir, "props", n), "utf8"); return { body: PROPS.ok(raw) ? raw : '{"nodes":[]}', type: types[".json"] }; } // one changed since it was read: no variants until it is read again
        if (!pathname.startsWith(base)) return null;
        const rel = pathname.slice(base.length);
        if (rel === "tokens.css") return { body: clean(tokensCss), type: types[".css"] };
        if (rel === "components/bundle.css" && bundleCss != null) return { body: clean(bundleCss), type: types[".css"] };
        // A preview is read by the viewer as text (to take a component's starting markup from); it is never served as a page.
        if (previews.has(rel)) { const body = await text(rel, LIMITS.preview); return body == null ? null : { body, type: "text/plain; charset=utf-8" }; }
        return scripts.includes(rel) || fonts.has(rel) ? under(project, rel) : null;
      },
      // A component's summary: its README's first sentence in the system's words, for Insert's hover (never a model's text).
      info: async () => ({ release, components: components.map((c) => ({ name: c.name, rootClass: c.rootClass, starter: null, preview: c.preview, summary: c.blurb })), tokens, tokenUsage, tokenFamilies,
        from: { layout: "design-system artifact", lastChange: index.lastChange && typeof index.lastChange === "object" ? { by: str(String(index.lastChange.by ?? ""), 200), at: str(String(index.lastChange.at ?? ""), 40), via: str(String(index.lastChange.via ?? ""), 120), note: str(String(index.lastChange.note ?? ""), 280) } : null } }),
      // For the file editor's picker: an icon group's SVGs as markup to put in a screen, every other picture by its address.
      async assets() {
        const icons = [], images = [];
        for (const g of pictureGroups) {
          for (const f of g.files) {
            if (!/^icon/i.test(g.name)) { images.push({ group: g.name, name: f.name, url: `/_blob/${f.id}` }); continue; }
            const hit = /\.svg$/i.test(f.key) && icons.length < 1200 ? await blob(f.id) : null;
            if (hit && typeof hit === "object") { const name = f.name.replace(/\.svg$/i, ""); icons.push({ name, svg: asIcon(hit.body.trim(), name) }); }
          }
        }
        return { icons, images, missing: { icons: 0, images: 0 } };
      },
      pictureGroups: () => pictureGroups.map((g) => ({ name: g.name, tile: g.tile, files: g.files.map((f) => ({ name: f.name, id: f.id })) })),
      assetUrl: blobs.size ? /\/_blob\/[a-f0-9]{32}/g : null,
      async inlineAsset(url) {
        const hit = await blob(url.slice(7));
        if (!hit) return null;
        if (typeof hit === "object") return `data:image/svg+xml;base64,${Buffer.from(hit.body, "utf8").toString("base64")}`;
        const type = (types[path.extname(hit).toLowerCase()] || "").split(";")[0];
        return type ? `data:${type};base64,${(await fs.readFile(hit)).toString("base64")}` : null;
      },
      pictures: blobs.size,
      remote,
      docs: () => docs.map((d) => ({ file: d.file, title: d.title, text: d.text })),
      async kit() {
        // An export stands alone: the system's own fonts go into it as data, wherever its stylesheets name them.
        let css = `${clean(tokensCss)}\n${clean(bundleCss || "")}`;
        const FONT_TYPES = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };
        for (const f of fonts) {
          const abs = await file(f, 15 * 1024 * 1024);
          if (!abs) continue;
          const uri = `data:${FONT_TYPES[path.extname(f).toLowerCase()]};base64,${(await fs.readFile(abs)).toString("base64")}`;
          for (const at of [base + f, `../${f}`]) css = css.split(at).join(uri);
        }
        return {
          css,
          js: (await Promise.all(scripts.map((f) => text(f, LIMITS.js)))).join("\n;\n"),
          // The tags that load the kit's scripts in a screen file: the export supplies the scripts itself.
          strip: scripts.length ? new RegExp(scripts.map((f) => `<script\\s+src="${escapeRe(base + f)}"\\s*>\\s*</script>`).join("|"), "gi") : null,
        };
      },
      promptRules,
      // The folder a model may read while it builds: the system's own files, as they are on disk.
      readDir: project,
      docNames: () => docs.filter((d) => !HISTORY_DOC.test(d.file)).map((d) => d.file),
      /** The guidelines of the components a fragment uses or an instruction names, as reference text. */
      /** build: the request is a screen to build from nothing. Then more components come in full (a screen names more than a change does), each with less of its guidelines, and the catalogue always shows examples.
       *  plan: the request is a flow to plan. Then every component with what it is for (no markup: nothing is built yet) and the guidelines every screen follows. */
      async references(html, instruction, { scope = "screen", build = false, plan = false } = {}) {
        const classes = new Set((String(html).match(/class="([^"]*)"/g) || []).flatMap((c) => c.slice(7, -1).split(/\s+/)));
        const said = String(instruction || "").toLowerCase(), words = (t) => new Set(String(t).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4)), asked = words(said);
        // In full (guidelines and an example): the components already on the screen, the ones the request names, and the ones its words point to.
        const scored = components.filter((c) => c.doc).map((c) => {
          const on = !!c.rootClass && classes.has(c.rootClass), named = said.includes(c.name.toLowerCase());
          const about = words(`${c.name.replace(/([a-z])([A-Z])/g, "$1 $2")} ${c.summary}`), near = [...asked].filter((w) => about.has(w)).length;
          return { c, sure: on || named, score: (on ? 100 : 0) + (named ? 50 : 0) + near };
        }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, build ? LIMITS.buildRefs : LIMITS.refs);
        const full = scored.map(({ c, sure }) => `<reference name="component ${c.name}">\n${c.doc.slice(0, build ? LIMITS.buildCard : sure ? LIMITS.card : 2500)}${c.markup ? `\n\nIts markup, to copy: keep every element, class and the order. Where a drawing reads d="…" it was left out for room: take that icon from the screen or from the system's icons.\n${c.markup}` : ""}\n</reference>`);
        // Always: what the system has. A request that is not about components already here (an empty screen, "build me…")
        // gets an example with each, so the model builds with the system's own markup instead of making one up.
        const building = !plan && (build || (scope !== "layer" && scored.filter((x) => x.sure).length < 3)); // a change to one layer is about what is there: the names are enough
        let room = 48 * 1024;
        const lines = components.map((c) => {
          const head = `- ${c.name}${c.rootClass ? ` (.${c.rootClass})` : ""}${c.summary ? `: ${c.summary}` : ""}`, example = building && c.example && room > c.example.length ? `\n  ${c.example}` : "";
          room -= example.length;
          return head + example;
        });
        const catalogue = components.length ? `<reference name="components of ${name}">\nEvery component of the design system${building ? ", each with an example of its markup" : ""}. Use these before anything of your own.\n${lines.join("\n")}\n</reference>` : "";
        // `standing` is the same for every request of its kind: it goes with the rules, ahead of what changes, so a second request a moment later reuses it.
        // Guidelines: a screen built from nothing gets the ones every screen follows (layout, content), with the catalogue; a request whose words name a document gets that one.
        const usable = docs.filter((d) => !HISTORY_DOC.test(d.file)), always = building || plan ? usable.filter((d) => BUILDING_DOC.test(d.file)).slice(0, 2) : [];
        const named = usable.filter((d) => !always.includes(d) && [...words(`${d.title} ${d.file.replace(/\.md$/, "")}`)].some((w) => asked.has(w))).slice(0, 2);
        return { text: [...full, ...named.map(docRef)].join("\n\n"), standing: [catalogue, ...always.map(docRef)].filter(Boolean).join("\n\n"), components: scored.map((x) => x.c.name), guidelines: [...always, ...named].map((d) => d.title) };
      },
      critics: {},
      brief: null,
      build: null,
    },
    notes,
  };
}

/** An icon as a screen holds it: drawn in one colour, that colour is the text's (currentColor), so the icon takes its
 *  component's colour; and it carries its name (data-icon), as a design system's iconography may ask (for
 *  example: inline the SVG with fill="currentColor" and keep its data-icon name). An icon of several colours is left as drawn. */
export function asIcon(svg, name) {
  let out = svg;
  for (const attr of ["fill", "stroke"]) {
    const paints = new Set([...out.matchAll(new RegExp(`\\s${attr}="([^"]*)"`, "g"))].map((m) => m[1].trim().toLowerCase()).filter((v) => v && v !== "none" && v !== "currentcolor"));
    if (paints.size === 1) out = out.replace(new RegExp(`(\\s${attr}=")([^"]*)(")`, "g"), (m, a, v, z) => (["none", "currentcolor"].includes(v.trim().toLowerCase()) ? m : `${a}currentColor${z}`));
  }
  return /^<svg\b[^>]*\sdata-icon=/.test(out) ? out : out.replace(/^<svg\b/, `<svg data-icon="${name.replace(/[^A-Za-z0-9_.-]/g, "-")}"`);
}

/** Every design system under `root`, as { id: profile }. A folder that is wrong is skipped and reported; it never stops the server.
 *  A `root` that is there and can't be listed throws (never “no systems”, canvas-read-errors.md B7); a missing one has none. */
export async function loadFolderProfiles(root, deps, report = () => {}) {
  const out = {};
  for (const d of ((await listThere(root, { withFileTypes: true })) || []).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!d.isDirectory() || d.name.startsWith(".")) continue;
    if (!ID.test(d.name) || RESERVED.has(d.name)) { report(`design system folder "${d.name}" skipped: the name must be lowercase letters, digits and hyphens, and not "plain"`); continue; }
    try {
      const { profile, notes } = await readSystem(path.join(root, d.name), d.name, deps);
      out[d.name] = profile;
      for (const n of notes) report(`design system "${d.name}": ${n}`);
    } catch (e) { report(`design system folder "${d.name}" skipped: ${e.message}`); }
  }
  return out;
}

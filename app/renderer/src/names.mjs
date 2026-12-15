// A screen's name, as the designer reads it everywhere: "<Screen> · <State>" (names spec, owner's answers 2026-12-06).
// The page and the server name screens by the same rule, in this one file: the page loads it from app/renderer/src, and dev-server.mjs imports it.
//
// - The screen (all states of one stem): the default state's <title>, the part before its last " - " or " · ". With no
//   separator, the whole title. A title that is the file's own name is not a screen's (a blank file's first screen had
//   it). Else the plan's name for that screen (screens.json, "name"). Else the stem, made readable.
// - The state: its own <title>, after the screen's name and the separator ("early-withdrawal", the state's own slug, is
//   read as a slug: "Early withdrawal"). Else its slug, made readable. Two states that
//   would read the same: each whose title part is not its own slug reads its slug instead (a copy that kept its source's
//   title).
// The file names stay what the model is given to address screens; the designer never needs to read them.

const SEP = /\s[-·]\s(?!.*\s[-·]\s)/; // the last " - " or " · ", spaces either side
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", apos: "'", nbsp: " " };
const unesc = (s) => s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m, e) => ENTITIES[e]);
const tidy = (s) => unesc(String(s ?? "")).replace(/\s+/g, " ").trim();
const capital = (s) => (s ? s[0].toLocaleUpperCase() + s.slice(1) : s);
const slugOf = (file) => String(file).replace(/\.html$/, "").split("--")[0];
const stateOf = (file) => String(file).replace(/\.html$/, "").split("--")[1] || "default";
const slugify = (v) => v.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
/** A slug as words: "03-transfer-details" → "Transfer details", "idea-2" → "Idea 2". */
export const readable = (slug) => capital(String(slug).replace(/^\d+-/, "").replace(/-+/g, " ").trim());
/** A page's <title>, as written. "" when it has none. */
export const titleIn = (html) => tidy((String(html ?? "").match(/<title>([^<]*)<\/title>/i) || [])[1] || "");

/** Every screen of a file named. screens: [{ file, title }] (built states, title as in their <title>); plan: screens.json
 *  entries (a planned screen's "name"); fileTitle: the file's own name. → Map(file → { screen, state, label }). */
export function screenNames(screens, { plan = [], fileTitle = "" } = {}) {
  const byStem = new Map(), out = new Map(), own = tidy(fileTitle).toLowerCase();
  const all = [...screens.map((s) => ({ file: s.file, title: tidy(s.title) })), ...plan.filter((e) => e && typeof e.file === "string" && !screens.some((s) => s.file === e.file)).map((e) => ({ file: e.file, title: "" }))];
  for (const s of all) byStem.set(slugOf(s.file), [...(byStem.get(slugOf(s.file)) || []), s]);
  for (const [stem, states] of byStem) {
    const first = states.find((s) => stateOf(s.file) === "default") || states[0];
    const title = first.title && first.title.toLowerCase() !== own ? first.title : "";
    const planned = plan.find((e) => e && slugOf(e.file) === stem && typeof e.name === "string" && tidy(e.name))?.name;
    const screen = capital(title ? title.split(SEP)[0].trim() : "") || capital(tidy(planned || "")) || readable(stem);
    const named = states.map((s) => {
      const [before, after] = s.title.split(SEP);
      const said = after !== undefined && before.trim().toLowerCase() === screen.toLowerCase() ? after.trim() : "";
      const part = said === stateOf(s.file) ? readable(said) : capital(said); // written as its own slug ("early-withdrawal"): read as one (names review H, 2026-12-06)
      return { file: s.file, part, state: part || readable(stateOf(s.file)) };
    });
    for (const n of named) {
      const twins = named.filter((m) => m.state.toLowerCase() === n.state.toLowerCase());
      const state = twins.length > 1 && n.part && slugify(n.part) !== stateOf(n.file) ? readable(stateOf(n.file)) : n.state;
      out.set(n.file, { screen, state, label: `${screen} · ${state}` });
    }
  }
  return out;
}

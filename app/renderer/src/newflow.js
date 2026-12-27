// New project and new flow.
//
// A folder is a place for files; a file carries its own design system. A new file starts as one empty file, designed by prompt and
// by hand; a plan its planner offers waits in the request's block (plan-block.js), and its screens are built here (build). Every
// built screen passes the same gate as a prompt edit. The brief dialog that a request on the home screen once opened is gone
// (spec-plan-in-block.md, 2026-12-26: nothing called it any more).

import { whileBusy } from "./busy.js";

/** The screen file: the profile's file shell around the built root element. */
function screenFile(profile, root, title) {
  const doc = new DOMParser().parseFromString(profile.shell, "text/html");
  doc.title = title;
  const place = profile.rootSelector ? doc.querySelector(profile.rootSelector) : [...doc.body.children].find((c) => c.localName !== "script");
  place.replaceWith(root);
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

/** A file's folder as the server names it from the file's name (dev-server.mjs slugify), to see a name taken before asking. */
const slug = (v) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[đĐ]/g, "d").toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
const folderOf = (v) => slug(v).slice(0, 60);

/** deps: { h, post, refusal, vet, starterOf, failedWhy(e, fallback), withReason(lead, why), loadProfile(id), profiles(), projects(), current(), refresh(), onCreated(ref), keepBuilt(ref, row, root, mates), onDisk(ref), onBuilt(ref, files), log(kind, message), away(ref) } */
export function initNewFlow(dialog, deps) {
  const { h, post, refusal, vet, starterOf, failedWhy = () => "", withReason } = deps;
  const show = (...kids) => dialog.replaceChildren(h("form", { method: "dialog", onsubmit: (e) => e.preventDefault() }, ...kids));
  const close = () => dialog.close();
  const buttons = (...kids) => h("div", { class: "buttons" }, ...kids);

  /** Create a project. Resolves with { id, profile }, or null and shows why not. */
  async function createProject(name, profile, onError) {
    const res = await post("/api/project/create", profile ? { name, profile } : { name });
    if (!res.ok) { onError(res.status === 409 ? "A folder with this name already exists." : withReason("It wasn’t created.", await refusal(res))); return null; }
    const { created } = await res.json();
    await deps.refresh();
    return { id: created, profile };
  }

  function askProject(error = "") {
    const name = h("input", { type: "text", maxlength: "80", "aria-label": "Folder name", placeholder: "Folder name" });
    show(h("h2", {}, "New folder"), h("p", { class: "hint" }, "A folder is a place for files. Each file carries its own design system, chosen when the file is made, so files can move between folders."),
      name, error && h("p", { class: "error" }, error),
      buttons(h("button", { type: "button", onclick: close }, "Cancel"),
        h("button", { type: "submit", class: "primary", onclick: (e) => name.value.trim() && whileBusy(e.currentTarget, async () => { if (await createProject(name.value.trim(), undefined, askProject)) dialog.close(); }, "Creating…") }, "Create folder")));
    name.focus();
  }

  // Said to the designer, not in CSS (W1; names spec §4): the system by its name.
  const notAScreen = (profile) => `What came back is not a screen of ${profile.name || "the design system"}, so it was not kept.`;
  // What the server took out of a state's markup (#39; spec-code-taken-out.md §4.5, Canvas's review of 2026-12-15). Each row keeps
  // `why`, from the server's own entry for its file, never from its `left` lines or vet's words: "code-taken", built with a line
  // under its note; "code-left", nothing of it kept, so the row fails with the page's words (app.js, the rows' readers) and the
  // call's cost still counts. One reason per row: the last call's.
  const whyIn = (d) => (["code-taken", "code-left"].includes(d?.why) ? d.why : "");
  const droppedOf = (out) => (Array.isArray(out?.dropped) ? out.dropped : []);
  // vet is a backstop on a build: a refusal for code reads as the server's "code-left", its words to the log only. Any other refusal
  // ("not a single element") keeps its words. A screen with nothing in it and no entry claims no code.
  const CODE_REFUSED = /^it (contains a script|sets )/;
  const vetted = (row, out) => {
    if (row.why === "code-left") return null;
    if (typeof out.html !== "string" || !out.html.trim()) throw new Error("The model sent back an empty screen.");
    try { return vet({ doc: document.implementation.createHTMLDocument("") }, out.html); } catch (e) {
      if (!CODE_REFUSED.test(e.message)) throw e;
      deps.log?.("build refused for code", `${row.file}: ${e.message}`);
      row.why = "code-left";
      return null;
    }
  };
  // Its instances keep their component's layers, and row.kept has what the model made of each (owner, 2026-12-22; app.js keepBuilt).
  const kept = async (ref, row, root, mates) => { row.kept = []; return deps.keepBuilt ? deps.keepBuilt(ref, row, root, mates) : root; };
  /** What a build of these is given of each, as the server has it: its answer is read against it (keepBuilt). */
  const asGiven = async (ref, rows) => { const now = await deps.onDisk?.(ref); for (const row of rows) row.sent = now?.get(row.file) ?? null; };
  const AWAY = "you opened another file while it worked"; // the progress block's words for a step not reached after a switch (canvas-progress-block-ux.md §2.5)
  /** Build planned states of a file one after another, saying where it is (the canvas and the file's chat follow). Returns each state with what became of it. */
  /** buildRows, however it ends (canvas-progress-block-ux.md §2.7, F15): a throw fails what wasn't built, with a reason, and still
   *  reports the end, so its message settles and its request lets go of the composer (ask.busy), never left until a reload. */
  async function buildSafe(ref, r, profile, name, entries) {
    try { return await buildRows(ref, r, profile, name, entries); }
    catch (e) {
      deps.log?.("build failed", String(e?.stack || e?.message || e).slice(0, 2000));
      // Only what was still to build fails: a row skipped keeps its own reason, and a failed one's old code-left mark goes.
      for (const row of r.rows || []) if (row.status === "waiting" || row.status === "building") { row.status = "failed"; row.why = ""; row.note ||= "The build couldn’t go on. Ask again for this screen."; }
      try { r.render?.(true); } catch (again) { deps.log?.("build end not reported", String(again?.stack || again).slice(0, 2000)); } // a second throw is logged, not thrown
      return r.rows || [];
    }
  }
  // A screen's note the file's brief had no room for (extend's `unkept`), carried by the entry as `unkept`: sent with that screen's
  // build request only, by whichever route builds it, so the build has it all the same (Shell's brief fix, owner's M6 yes 2026-12-22).
  const hasUnkept = (row) => typeof row.unkept === "string" && row.unkept !== "";
  const unkeptOf = (group) => { const notes = Object.fromEntries(group.filter(hasUnkept).map((x) => [x.file, x.unkept])); return Object.keys(notes).length ? { notes } : {}; };
  async function buildRows(ref, r, profile, name, entries) {
    const rows = entries.map((s) => ({ ...s, status: "waiting", note: "", why: "" }));
    const render = (done) => (r.report || deps.onProgress)(ref, { name, rows: rows.map((x) => ({ file: x.file, status: x.status, note: x.note, ...(x.why ? { why: x.why } : {}), ...(x.kept?.length ? { kept: x.kept } : {}), ...(x.back ? { back: true } : {}), ...(x.name ? { name: x.name } : {}) })), spent: r.spent, done, stopping: r.stop && !done, stop: () => { r.stop = true; render(false); }, ...(r.warning ? { warning: r.warning } : {}) });
    // M-1 (F6): a build call's warning that the model may have read only part of it, the first one, told with the build's next report.
    const heed = (p) => { if (typeof p?.warning === "string" && p.warning && !r.warning) r.warning = p.warning; };
    r.rows = rows; r.render = render; // for buildSafe, however this ends
    render(false);

    // A model that reads the design system builds the states together, a few at a time, in one call: one hand, so the
    // screens agree. { each: true } says this model does not; then each is built on its own, below.
    const keep = async (row, out, mates = []) => { // mates: the other screens of the same answer
      const root = vetted(row, out);
      if (!root) return false; // left out for its code: built again on its own, below
      if (profile.rootSelector && !root.matches(profile.rootSelector)) throw new Error(notAScreen(profile));
      const next = await kept(ref, row, root, mates);
      if (row.back) { row.status = "failed"; row.note = row.backWhy; return true; } // left as the designer has it: nothing to write, and no second call for it
      const saved = await post("/api/save", { flow: ref, file: row.file, html: screenFile(profile, next, out.title || row.file) });
      if (!saved.ok) throw new Error(await refusal(saved));
      row.status = "built";
      row.note = [out.protos.length && `${out.protos.length} placeholder${out.protos.length === 1 ? "" : "s"}`, out.notes].filter(Boolean).join(" · "); if (Array.isArray(out.newParts) && out.newParts.length) row.newParts = out.newParts; // 7a: the parts made from the system's look, said in the reply
      return true;
    };
    for (let at = 0, together = rows.length > 1; together && at < rows.length && !r.stop; at += 8) {
      const group = rows.slice(at, at + 8);
      for (const row of group) { row.status = "building"; }
      render(false);
      const off = r.gate?.();
      if (off) { for (const row of group) { row.status = "failed"; row.note = off; } render(false); continue; }
      let res;
      try {
        for (let tries = 0; ; tries++) {
          await asGiven(ref, group);
          res = await post("/api/build/flow", { ...r.as, flow: ref, files: group.map((x) => x.file), ...(r.files?.length ? { attachments: r.files } : {}), ...r.web, ...unkeptOf(group) }, undefined, heed);
          if (res.status !== 409 || tries === 4 || r.stop) break;
          await new Promise((done) => setTimeout(done, 1500));
        }
      } catch (e) { res = { ok: false, status: 0, text: async () => failedWhy(e, "Something went wrong in Claudesign, so this screen wasn’t built.") || e.message }; }
      // A call that did not answer, or a state it did not deliver, is not the end of that state: it is built on its own, below.
      if (!res.ok) { const why = await refusal(res); for (const row of group) { row.status = r.stop ? "failed" : "waiting"; row.note = r.stop ? why : ""; if (!r.stop) row.again = why; } render(false); continue; }
      const out = await res.json();
      if (out.each) { for (const row of group) row.status = "waiting"; break; } // one at a time, below
      r.spent += out.costUsd || 0;
      for (const row of group) {
        const got = out.screens.find((s) => s.file === row.file);
        row.why = whyIn(droppedOf(out).find((d) => d?.file === row.file)); // a state left out for its code is not in screens: its entry says so
        try { if (!got) throw new Error(row.why === "code-left" ? "" : "The model did not send this screen."); if (!(await keep(row, got, group.filter((x) => x !== row).map((x) => ({ row: x, html: out.screens.find((s) => s.file === x.file)?.html })).filter((x) => x.html)))) throw new Error(""); } catch (e) { row.status = "waiting"; row.note = ""; row.again = e.message; } // once more, on its own, keeping why until then
      }
      await deps.onBuilt(ref, group.filter((x) => x.status === "built").map((x) => x.file)); // the screens this call wrote: an unsaved one is kept as the designer has it (C7, “A”)
      render(false);
    }

    for (const row of rows) {
      if (row.status === "built" || row.status === "failed") continue;
      // Stopped, or another file opened before a state the flow call didn't keep is built again: the stop's or the switch's words
      // say why it wasn't built; that it was left out for its code goes to the log only (§4.5, flow cases 6 and 6b).
      const away = !r.stop && row.again !== undefined && !!deps.away?.(ref);
      if (r.stop || away) {
        if (row.why === "code-left") deps.log?.("build left out for code", `${row.file}: not built again, ${away ? "another file was opened" : "the build was stopped"}`);
        row.status = "skipped"; row.why = ""; row.note = away ? (deps.awayWhy?.(ref) || AWAY) : ""; continue; // why the file in front changed, from Canvas's awayWords; AWAY until that lands
      }
      row.status = "building"; row.why = ""; render(false); // this call's reason replaces the flow call's, "" included
      try {
        const off = r.gate?.();
        if (off) throw new Error(off);
        // Example markup for this state's components, from the design system's own material.
        const starters = {};
        for (const name of row.components) {
          const c = profile.components.find((x) => x.name === name);
          const html = c && (await starterOf(c));
          if (html) starters[name] = html;
        }
        // After a request that dropped (the machine slept, the network went), the server may still
        // be letting go of the model for a moment: wait for it rather than fail the next state.
        let res;
        for (let tries = 0; ; tries++) {
          await asGiven(ref, [row]);
          res = await post("/api/build", { ...r.as, flow: ref, file: row.file, starters, ...(r.files?.length ? { attachments: r.files } : {}), ...r.web, ...(hasUnkept(row) ? { note: row.unkept } : {}) }, undefined, heed);
          if (res.status !== 409 || tries === 4 || r.stop) break;
          await new Promise((done) => setTimeout(done, 1500));
        }
        if (!res.ok) throw new Error(await refusal(res));
        const out = await res.json();
        r.spent += out.costUsd || 0; // counted before any refusal: a screen left out for its code still cost its call
        row.why = whyIn(droppedOf(out)[0]);
        const root = vetted(row, out);
        if (!root) throw new Error(""); // left out for its code: the row's readers say so from why
        if (profile.rootSelector && !root.matches(profile.rootSelector)) throw new Error(notAScreen(profile));
        const next = await kept(ref, row, root);
        if (row.back) throw new Error(row.backWhy); // left as the designer has it: nothing to write
        const saved = await post("/api/save", { flow: ref, file: row.file, html: screenFile(profile, next, out.title || row.file) });
        if (!saved.ok) throw new Error(await refusal(saved));
        row.status = "built";
        row.note = [out.protos.length && `${out.protos.length} placeholder${out.protos.length === 1 ? "" : "s"}`, out.notes].filter(Boolean).join(" · "); if (Array.isArray(out.newParts) && out.newParts.length) row.newParts = out.newParts; // 7a: the parts made from the system's look, said in the reply
        await deps.onBuilt(ref, [row.file]);
      } catch (e) {
        row.status = "failed"; row.note = row.why === "code-left" ? "" : failedWhy(e, "Something went wrong in Claudesign, so this screen wasn’t built.") || e.message;
      }
      render(false);
    }
    render(true);
    return rows;
  }

  /** An empty file, straight from the home box: one empty screen, named by what was typed. */
  /** unique: a name already taken gets a number after it instead of a refusal (a quick start should not stop on a name). Resolves true when the file was made and opened.
   *  The number is the lowest free one, "Untitled 2", "Untitled 3", … with no upper bound (4b.1 §5): picked from the folder's
   *  files first, then a taken name (409) tries the next. The name keeps the 80-character rule and its folder the server's 60,
   *  cut before the number. Figma repeats "Untitled"; Baker numbers them because each file is a folder on disk and the server
   *  refuses a taken name. */
  async function startEmpty({ name, project, profile: system, unique = false }) {
    const at = { id: project };
    await deps.loadProfile(system); // the system is loaded as before; no size is taken from it (see the post below)
    const base = (name || "Untitled").split("\n")[0].slice(0, 80);
    const taken = new Set(deps.projects().find((p) => p.id === at.id)?.flows || []);
    let n = 1, called = base;
    const next = () => { n++; let cut = base; while (cut.length > 1 && (`${cut} ${n}`.length > 80 || slug(`${cut} ${n}`).length > 60)) cut = cut.slice(0, -1).trimEnd(); return (called = `${cut} ${n}`); };
    if (unique) while (taken.has(folderOf(called))) next();
    let res;
    // At most 100 tries: a server that keeps refusing ends the busy state with its refusal said, never a loop (ux review, 2026-12-15).
    // A post that throws (no server) is said as a refusal is, and nothing is made (Shell, 2026-12-23). Its reason is the page's
    // own for a server that doesn't answer (NO_ANSWER in app.js).
    try {
      // No size is sent: a new file's size isn't chosen yet, and it reads as the system's first (the server's deviceOf).
      res = await post("/api/flow/blank", { project: at.id, profile: system, name: called });
      for (let tries = 1; unique && res.status === 409 && tries < 100; tries++) res = await post("/api/flow/blank", { project: at.id, profile: system, name: next() });
    } catch (e) { deps.notify(withReason(`“${called}” wasn’t created.`, failedWhy(e, "Claudesign isn’t answering. Wait a moment, then try again."))); return false; }
    if (!res.ok) { deps.notify(res.status === 409 ? "There is already a file with that name here. Type another name in the box first." : withReason(`“${called}” wasn’t created.`, await refusal(res))); return false; }
    await deps.onCreated((await res.json()).created);
    return true;
  }
  /** New states that joined a file's plan: built as a new file's are. `report`: where its progress goes instead of
   *  deps.onProgress (a request's own reply: canvas-progress-block-ux.md §7, no message of its own). `web`: the request's web pages
   *  and web-search answers as its planning call carried them ({ pages, research }, or {} with none), sent with every build call
   *  of this request only, so a request with none sends what it did (owner's M6 yes, 2026-12-24). */
  async function build(ref, entries, files = [], stopper = null, label = "", gate = null, report = null, web = {}) {
    const project = deps.projects().find((p) => p.id === ref.split("/")[0]), profile = await deps.loadProfile((project.cards || []).find((c) => c.name === ref.split("/")[1])?.profile || project.profile), r = { spent: 0, stop: false, files, gate, report, web, as: stopper?.as }; // as: the model of the press, of a request that waited (app.js, AS_MODEL)
    if (stopper) stopper.stop = () => { r.stop = true; };
    const rows = await buildSafe(ref, r, profile, entries.length === 1 ? label || entries[0].file.replace(/\.html$/, "") : `${entries.length} new screens`, entries);
    return { rows, spent: r.spent };
  }
  return { startEmpty, build, openProject() { askProject(); dialog.showModal(); } };
}

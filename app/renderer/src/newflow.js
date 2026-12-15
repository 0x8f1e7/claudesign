// New project and new flow.
//
// A folder is a place for files; a file carries its own design system. A new file starts one of two ways: from a request (request → brief → the designer approves → Baker builds each planned
// state), or as one empty screen to be designed by prompt and by hand. From a request, nothing
// is written before approval, and every built screen passes the same gate as a prompt edit.

import { whileBusy } from "./busy.js";

/** The screen file: the profile's file shell around the built root element. */
function screenFile(profile, root, title) {
  const doc = new DOMParser().parseFromString(profile.shell, "text/html");
  doc.title = title;
  const place = profile.rootSelector ? doc.querySelector(profile.rootSelector) : [...doc.body.children].find((c) => c.localName !== "script");
  place.replaceWith(root);
  return `<!doctype html>\n${doc.documentElement.outerHTML}`;
}

/** deps: { h, post, refusal, vet, starterOf, loadProfile(id), profiles(), projects(), current(), refresh(), onCreated(ref), onBuilt(ref) } */
export function initNewFlow(dialog, deps) {
  const { h, post, refusal, vet, starterOf } = deps;
  const money = (n) => `$${(n || 0).toFixed(2)}`;
  let run = null; // { request, project, profile, plan, spent, stop }

  const show = (...kids) => dialog.replaceChildren(h("form", { method: "dialog", onsubmit: (e) => e.preventDefault() }, ...kids));
  const close = () => { if (run) run.stop = true; dialog.close(); };
  const buttons = (...kids) => h("div", { class: "buttons" }, ...kids);

  /** Create a project. Resolves with { id, profile }, or null and shows why not. */
  async function createProject(name, profile, onError) {
    const res = await post("/api/project/create", profile ? { name, profile } : { name });
    if (!res.ok) { onError(res.status === 409 ? "A folder with this name already exists." : `The folder could not be created: ${await refusal(res)}`); return null; }
    const { created } = await res.json();
    await deps.refresh();
    return { id: created, profile };
  }

  function askProject(error = "") {
    run = null;
    const name = h("input", { type: "text", maxlength: "80", "aria-label": "Folder name", placeholder: "Folder name" });
    show(h("h2", {}, "New folder"), h("p", { class: "hint" }, "A folder is a place for files. Each file carries its own design system, chosen when the file is made, so files can move between folders."),
      name, error && h("p", { class: "error" }, error),
      buttons(h("button", { type: "button", onclick: close }, "Cancel"),
        h("button", { type: "submit", class: "primary", onclick: (e) => name.value.trim() && whileBusy(e.currentTarget, async () => { if (await createProject(name.value.trim(), undefined, askProject)) dialog.close(); }, "Creating…") }, "Create folder")));
    name.focus();
  }

  async function writeBrief(request, answers, spent, project, profile, device, files = []) {
    show(h("h2", {}, "New flow"), h("p", { class: "hint" }, "The model is writing the brief. This takes a minute or two…"), buttons(h("button", { type: "button", onclick: close }, "Cancel")));
    const mine = (run = { request, spent, project, profile, device, files, stop: false }); // files: what was attached to the request, sent with the plan and with every state built from it
    let res;
    // A plan that cannot be written goes back to the new-file page, with the request still typed and why said.
    const back = (message) => { run = null; dialog.close(); deps.backToNew(request, message); };
    try { res = await post("/api/brief", { request, answers, project, profile, device, ...(files.length ? { attachments: files } : {}) }); } catch (e) { return run === mine && back(`The model could not be asked: ${e.message}`); }
    if (run !== mine || mine.stop) return;
    if (!res.ok) return back(`The model could not be asked: ${await refusal(res)}`);
    const plan = await res.json();
    mine.spent += plan.costUsd || 0;
    mine.plan = plan;
    showBrief(mine, answers);
  }

  function showBrief(r, answers) {
    const plan = r.plan, inputs = [];
    const questions = plan.openQuestions.map((q) => {
      const input = h("input", { type: "text", "aria-label": q, placeholder: "Your answer" });
      inputs.push([q, input]);
      return h("label", { class: "question" }, h("span", {}, q), input);
    });
    const collect = () => [answers, ...inputs.filter(([, i]) => i.value.trim()).map(([q, i]) => `Q: ${q}\nA: ${i.value.trim()}`)].filter(Boolean).join("\n\n").slice(0, 4000);
    show(h("h2", {}, plan.name || plan.slug),
      h("p", { class: "hint" }, `${r.project}/${plan.slug} · ${plan.screens.length} states on ${new Set(plan.screens.map((s) => s.screen)).size} screens · brief cost ${money(r.spent)}`),
      h("pre", { class: "summary" }, plan.summary),
      h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Screen"), h("th", {}, "State"), h("th", {}, "Starts from"))),
        h("tbody", {}, ...plan.screens.map((s) => h("tr", {}, h("td", {}, s.screen), h("td", {}, s.state), h("td", {}, s.template))))),
      questions.length ? h("h3", {}, "Open questions") : null, ...questions,
      questions.length ? h("p", { class: "hint" }, "Questions you leave open stay open: the model will not make up their answers, so those parts may come back as placeholders.") : null,
      h("details", {}, h("summary", {}, "Full brief"), h("pre", {}, plan.brief)),
      // What building these states has cost before (spec-cost-estimate.md §5): counted again when the plan is revised.
      deps.costLine ? h("p", { class: "hint brief-cost" }, deps.costLine(() => ({ what: "build", count: plan.screens.length }), { anchor: "left" })) : null,
      buttons(h("button", { type: "button", onclick: close }, "Cancel"),
        h("button", { type: "button", onclick: () => { run = null; dialog.close(); deps.backToNew(r.request, ""); } }, "Change request"),
        questions.length ? h("button", { type: "button", onclick: () => writeBrief(r.request, collect(), r.spent, r.project, r.profile, r.device, r.files) }, "Revise with answers") : null,
        h("button", { type: "submit", class: "primary", onclick: () => approve(r) }, `Approve and build ${plan.screens.length} ${plan.screens.length === 1 ? "state" : "states"}`)));
  }

  async function approve(r) {
    const { plan } = r, ref = `${r.project}/${plan.slug}`;
    const profile = await deps.loadProfile(r.profile);
    const res = await post("/api/flow/create", { flow: ref, device: r.device, profile: r.profile, brief: plan.brief, screens: plan.screens });
    if (!res.ok) return showBriefError(r, res.status === 409 ? `There is already a file named ${plan.slug} here. Change the request, or ask for a different name.` : await refusal(res));
    await deps.onCreated(ref);
    if (run === r) run = null; // the dialog is done with it: closing or reopening the dialog does not stop the build
    dialog.close();
    await buildRows(ref, r, profile, plan.name || plan.slug, plan.screens);
  }
  // Said to the designer, not in CSS (W1; names spec §4): the system by its name.
  const notAScreen = (profile) => `What came back is not a screen of ${profile.name || "the design system"}, so it was not kept.`;
  /** Build planned states of a file one after another, saying where it is (the canvas and the file's chat follow). Returns each state with what became of it. */
  async function buildRows(ref, r, profile, name, entries) {
    const rows = entries.map((s) => ({ ...s, status: "waiting", note: "" }));
    const render = (done) => deps.onProgress(ref, { name, rows: rows.map((x) => ({ file: x.file, status: x.status, note: x.note, ...(x.name ? { name: x.name } : {}) })), spent: r.spent, done, stopping: r.stop && !done, stop: () => { r.stop = true; render(false); } });
    render(false);

    // A model that reads the design system builds the states together, a few at a time, in one call: one hand, so the
    // screens agree. { each: true } says this model does not; then each is built on its own, below.
    const keep = async (row, out) => {
      const root = vet({ doc: document.implementation.createHTMLDocument("") }, out.html);
      if (profile.rootSelector && !root.matches(profile.rootSelector)) throw new Error(notAScreen(profile));
      const saved = await post("/api/save", { flow: ref, file: row.file, html: screenFile(profile, root, out.title || row.file) });
      if (!saved.ok) throw new Error(await refusal(saved));
      row.status = "built";
      row.note = [out.protos.length && `${out.protos.length} placeholder${out.protos.length === 1 ? "" : "s"}`, out.notes].filter(Boolean).join(" · ");
    };
    for (let at = 0, together = rows.length > 1; together && at < rows.length && !r.stop; at += 8) {
      const group = rows.slice(at, at + 8);
      for (const row of group) row.status = "building";
      render(false);
      let res;
      try {
        for (let tries = 0; ; tries++) {
          res = await post("/api/build/flow", { flow: ref, files: group.map((x) => x.file), ...(r.files?.length ? { attachments: r.files } : {}) });
          if (res.status !== 409 || tries === 4 || r.stop) break;
          await new Promise((done) => setTimeout(done, 1500));
        }
      } catch (e) { res = { ok: false, status: 0, text: async () => e.message }; }
      // A call that did not answer, or a state it did not deliver, is not the end of that state: it is built on its own, below.
      if (!res.ok) { const why = await refusal(res); for (const row of group) { row.status = r.stop ? "failed" : "waiting"; row.note = r.stop ? why : ""; } render(false); continue; }
      const out = await res.json();
      if (out.each) { for (const row of group) row.status = "waiting"; break; } // one at a time, below
      r.spent += out.costUsd || 0;
      for (const row of group) {
        const got = out.screens.find((s) => s.file === row.file);
        try { if (!got) throw new Error("The model did not send this screen."); await keep(row, got); } catch (e) { row.status = "waiting"; row.note = ""; row.again = e.message; } // once more, on its own
      }
      await deps.onBuilt(ref);
      render(false);
    }

    for (const row of rows) {
      if (row.status === "built" || row.status === "failed") continue;
      if (r.stop) { row.status = "skipped"; continue; }
      row.status = "building"; render(false);
      try {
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
          res = await post("/api/build", { flow: ref, file: row.file, starters, ...(r.files?.length ? { attachments: r.files } : {}) });
          if (res.status !== 409 || tries === 4 || r.stop) break;
          await new Promise((done) => setTimeout(done, 1500));
        }
        if (!res.ok) throw new Error(await refusal(res));
        const out = await res.json();
        r.spent += out.costUsd || 0;
        const root = vet({ doc: document.implementation.createHTMLDocument("") }, out.html);
        if (profile.rootSelector && !root.matches(profile.rootSelector)) throw new Error(notAScreen(profile));
        const saved = await post("/api/save", { flow: ref, file: row.file, html: screenFile(profile, root, out.title || row.file) });
        if (!saved.ok) throw new Error(await refusal(saved));
        row.status = "built";
        row.note = [out.protos.length && `${out.protos.length} placeholder${out.protos.length === 1 ? "" : "s"}`, out.notes].filter(Boolean).join(" · ");
        await deps.onBuilt(ref);
      } catch (e) {
        row.status = "failed"; row.note = e.message;
      }
      render(false);
    }
    render(true);
    return rows;
  }

  function showBriefError(r, message) {
    showBrief(r, "");
    dialog.querySelector(".buttons").before(h("p", { class: "error" }, message));
  }

  dialog.addEventListener("cancel", () => { if (run) run.stop = true; });
  /** From the home screen's prompt: straight to the plan, in the folder named (or the first that takes files). */
  async function start({ request, project, profile, device, files = [] }) {
    dialog.showModal();
    const system = await deps.loadProfile(profile);
    writeBrief(request, "", 0, project, profile, system.devices.some((d) => d.id === device) ? device : system.devices[0].id, files);
  }
  /** An empty file, straight from the home box: one empty screen, named by what was typed. */
  /** unique: a name already taken gets a number after it instead of a refusal (a quick start should not stop on a name). Resolves true when the file was made and opened. */
  async function startEmpty({ name, project, profile: system, device: size, unique = false }) {
    const at = { id: project };
    const profile = await deps.loadProfile(system), device = profile.devices.some((d) => d.id === size) ? size : profile.devices[0].id;
    const base = (name || "Untitled").split("\n")[0].slice(0, 80);
    let res = await post("/api/flow/blank", { project: at.id, device, profile: system, name: base });
    for (let n = 2; unique && res.status === 409 && n <= 9; n++) res = await post("/api/flow/blank", { project: at.id, device, profile: system, name: `${base.slice(0, 76)} ${n}` });
    if (!res.ok) return deps.notify(res.status === 409 ? "There is already a file with that name here. Type another name in the box first." : `The file could not be made: ${await refusal(res)}`);
    await deps.onCreated((await res.json()).created);
    return true;
  }
  /** New states that joined a file's plan: built as a new file's are. */
  async function build(ref, entries, files = [], stopper = null, label = "") {
    const project = deps.projects().find((p) => p.id === ref.split("/")[0]), profile = await deps.loadProfile((project.cards || []).find((c) => c.name === ref.split("/")[1])?.profile || project.profile), r = { spent: 0, stop: false, files };
    if (stopper) stopper.stop = () => { r.stop = true; };
    const rows = await buildRows(ref, r, profile, entries.length === 1 ? label || entries[0].file.replace(/\.html$/, "") : `${entries.length} new screens`, entries);
    return { rows, spent: r.spent };
  }
  return { start, startEmpty, build, openProject() { askProject(); dialog.showModal(); } };
}

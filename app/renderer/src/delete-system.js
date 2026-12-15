// Deleting a design system is asked for in one place, the same wherever it is started from. It says what follows before
// anything is done: which files are built with it and what becomes of them. One that files use needs its name typed.

/** Asks, and deletes on a yes. Resolves with { removed, keptAt } when it was deleted, or null when it was not.
 *  system: { id, name, usedBy, usedIn: [file names] }. */
export function askDeleteSystem({ h, post, refusal, system }) {
  return new Promise((resolve) => {
    const used = system.usedBy || 0, files = system.usedIn || [], shown = files.slice(0, 8);
    const error = h("p", { class: "error", role: "alert", hidden: true });
    const typed = h("input", { type: "text", id: "delete-system-name", autocomplete: "off", spellcheck: "false", "aria-label": "The design system's name", placeholder: system.name });
    const go = h("button", { type: "submit", class: "danger", id: "delete-system-confirm", disabled: used > 0 }, "Delete design system");
    const dialog = h("dialog", { id: "delete-system", "aria-label": `Delete ${system.name}` });
    let out = null, busy = false;
    typed.addEventListener("input", () => { go.disabled = typed.value.trim() !== system.name; });
    const form = h("form", { method: "dialog", onsubmit: async (e) => {
      e.preventDefault();
      if (busy || go.disabled) return;
      busy = true; go.disabled = true; error.hidden = true;
      let res = null;
      try { res = await post("/api/system/remove", used ? { id: system.id, confirm: typed.value.trim() } : { id: system.id }); } catch {}
      busy = false;
      if (!res || !res.ok) { error.textContent = `It could not be deleted: ${res ? await refusal(res) : "Claudesign did not answer. Check that it is still running."}`; error.hidden = false; go.disabled = used > 0 && typed.value.trim() !== system.name; return; }
      out = await res.json(); dialog.close();
    } },
      h("h2", {}, `Delete “${system.name}”?`),
      used > 0 && h("div", { class: "note warn", id: "delete-system-files" },
        h("p", {}, h("strong", {}, `${used} ${used === 1 ? "file is" : "files are"} built with it.`), ` ${used === 1 ? "It" : "They"} will break:`),
        h("ul", {},
          h("li", {}, "Its screens lose this design system’s styles and script: they show as bare, unstyled pages."),
          h("li", {}, "Its components are no longer recognised, so layers lose their names and the design system mark."),
          h("li", {}, "The model can no longer build or change those screens with this design system.")),
        shown.length > 0 && h("p", { class: "files" }, shown.join(" · ") + (files.length > shown.length || used > shown.length ? ` · and ${used - shown.length} more` : ""))),
      h("p", { class: "hint" }, used > 0 ? "Nothing in those files is deleted, and the design system’s own folder is kept, set aside under .removed in the design systems folder. Putting that folder back under its old name and reopening Claudesign brings the files back as they were."
        : "No file uses it. Its folder is kept, set aside under .removed in the design systems folder."),
      used > 0 && h("label", { class: "field" }, h("span", {}, "Type the design system’s name to delete it: ", h("strong", {}, system.name)), typed),
      error,
      h("div", { class: "buttons" }, h("button", { type: "button", id: "delete-system-cancel", onclick: () => dialog.close() }, "Cancel"), go));
    dialog.append(form);
    dialog.addEventListener("close", () => { dialog.remove(); resolve(out); });
    document.body.append(dialog);
    dialog.showModal();
    (used > 0 ? typed : dialog.querySelector("#delete-system-cancel")).focus();
  });
}

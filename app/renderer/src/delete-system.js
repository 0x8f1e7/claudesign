// Deleting a design system is asked for in one place, the same wherever it is started from. It says what follows before
// anything is done: which files are built with it and what becomes of them. One that files use needs its name typed.
// S4a (shell-s4a-spec.md §2.6): the typed field has no placeholder (the answer is not given), the files are listed with
// their place, the hint offers a zip in place of the folder kept aside, and a refusal is a lead and its reason. The confirm
// shows busy as every button does (busy.js, F5), and the dialog stays until the answer is in.

import { whileBusy } from "./busy.js";

/** The toast after a delete, one sentence for the dashboard and the system view (W3). files: how many files used it. */
export function deletedWords({ name, files }) {
  const n = Number(files) || 0;
  return `“${name}” was deleted.${n === 1 ? " 1 file that used it shows unstyled now." : n > 1 ? ` ${n} files that used it show unstyled now.` : ""}`;
}

/** The refusal reasons the server sends (§7), as they are shown after the lead; anything else is said by its status. */
const SAID = ["A file now uses it. Close this, then try again.", "It was moved or deleted outside Claudesign.", "It’s part of Claudesign.", "Claudesign can’t change files there. Allow it in Get Info."];
const BY_STATUS = { 409: SAID[0], 404: SAID[1], 403: SAID[2] };
const NO_ANSWER = "Claudesign isn’t answering. Wait a moment, then try again.", ELSE = "Something went wrong. Wait a moment, then try again.";
const LEAD = "It wasn’t deleted."; // a refusal's lead in the dialog; a toast says the name

/** Asks, and deletes on a yes. Resolves with the server's answer ({ removed, files }) when it was deleted, or null when it was not.
 *  system: { id, name, usedBy, usedIn, usedHidden? }. usedIn is read in both shapes: file names (strings), or { ref, title, place },
 *  the files the person may open (most recently edited first, with usedHidden, how many they can't), so a caller that still
 *  sends names needs no change. notify (optional): where a refusal is said if the dialog was closed while it was asked.
 *  withReason: app.js's join of a lead and its reason (shell-failure-sentences-location-spec.md §1.1). */
export function askDeleteSystem({ h, post, refusal, withReason, system, notify = null }) {
  return new Promise((resolve) => {
    const used = system.usedBy || 0, files = (system.usedIn || []).map((f) => (typeof f === "string" ? { title: f } : f)).filter((f) => f && f.title), shown = files.slice(0, 5);
    const named = (system.usedIn || []).some((f) => f && typeof f === "object"); // the new shape: files not listed are ones the person can't open
    // The new shape says how many the person can't open (usedHidden): its own line; the rest are past the five shown.
    const hidden = named ? Math.max(0, system.usedHidden || 0) : 0, more = Math.max(0, used - hidden - shown.length);
    // The foot's one slot (as the New dialog's): a refusal, two lines at most, the whole in its tooltip, beside Cancel and Delete,
    // which never move (L1).
    const error = h("p", { class: "error", role: "alert", id: "delete-system-error" });
    // The reason is read again from Delete (aria-describedby) while it shows; the reference goes when the slot is cleared.
    const say = (text) => { error.textContent = text; error.title = text; if (text) go.setAttribute("aria-describedby", error.id); else go.removeAttribute("aria-describedby"); };
    const typed = h("input", { type: "text", id: "delete-system-name", autocomplete: "off", spellcheck: "false", "aria-label": "The design system’s name" });
    const go = h("button", { type: "submit", class: "danger", id: "delete-system-confirm", disabled: used > 0 }, "Delete design system");
    const dialog = h("dialog", { id: "delete-system", "aria-labelledby": "delete-system-title" }); // its name is the heading, with the system's
    const cancel = h("button", { type: "button", id: "delete-system-cancel", onclick: () => { if (!busy()) dialog.close(); } }, "Cancel");
    let out = null, asking = false, closedWhileAsking = false;
    const busy = () => asking;
    const finish = () => { dialog.remove(); resolve(out); };
    typed.addEventListener("input", () => { if (!busy()) go.disabled = typed.value.trim() !== system.name; }); // busy holds it disabled
    const form = h("form", { method: "dialog", onsubmit: async (e) => {
      e.preventDefault();
      if (busy() || go.disabled) return;
      say(""); asking = true; document.addEventListener("keydown", holdEsc, true); // on the document: when Delete turns off, the focus leaves it
      // Held with Delete until the answer (ux, 2026-12-13): shown off, with the reason in its tooltip (F7).
      cancel.disabled = true; cancel.title = "Wait until Claudesign answers.";
      // F5: disabled at the press with its width held, the spinner after 180 ms, held at least 300 ms; then the result or the reason.
      // Whatever happens inside (a body that isn't JSON, a refusal that can't be read), it ends as a reason, and the way out is
      // given back in finally, so the dialog is never left without Cancel or Esc.
      let r;
      try {
        r = await whileBusy(go, async () => {
          try {
            let res = null;
            try { res = await post("/api/system/remove", used ? { id: system.id, confirm: typed.value.trim() } : { id: system.id }); } catch {}
            if (res?.ok) return { out: await res.json() };
            const said = res ? await refusal(res) : "";
            return { why: !res ? NO_ANSWER : SAID.includes(said) ? said : BY_STATUS[res.status] || ELSE };
          } catch { return { why: ELSE }; }
        });
      } catch { r = { why: ELSE }; }
      finally { asking = false; document.removeEventListener("keydown", holdEsc, true); cancel.disabled = false; cancel.removeAttribute("title"); }
      // Closed anyway while it was asked (Esc is held below; this is the guard): the answer still arrives. A delete resolves as
      // ever, so the caller reads its list again and says so; a refusal is said where the person is now, with the name.
      if (closedWhileAsking) { if (r?.out) out = r.out; else if (r?.why) notify?.(withReason(`“${system.name}” wasn’t deleted.`, r.why)); return finish(); }
      if (!r) return;
      if (r.out) { out = r.out; return dialog.close(); }
      say(withReason(LEAD, r.why)); // in the dialog, the heading names it (ux, 2026-12-13); app.js's join, so an empty reason leaves no trailing space
      go.disabled = used > 0 && typed.value.trim() !== system.name;
      // The focus stays on Delete, set here since WebKit on a Mac gives a pressed button none; it reads the reason again.
      go.focus();
    } },
      h("h2", { id: "delete-system-title" }, `Delete “${system.name}”?`),
      used > 0 && h("div", { class: "note warn", id: "delete-system-files" },
        h("p", {}, h("strong", {}, `${used} ${used === 1 ? "file is" : "files are"} built with it.`), ` ${used === 1 ? "It" : "They"} will break:`),
        h("ul", {},
          h("li", {}, "Its screens lose this design system’s styles and script: they show as bare, unstyled pages."),
          h("li", {}, "Its components are no longer recognised, so layers lose their names and the design system mark."),
          h("li", {}, "The model can no longer build or change those screens with this design system.")),
        // A confirmation, not a way to open them: plain rows, at most five, then how many more.
        shown.length > 0 && h("ul", { class: "files" }, ...shown.map((f) => h("li", {}, h("span", { class: "title" }, f.title), f.place && h("span", { class: "place" }, ` · ${f.place}`))),
          more > 0 && h("li", { class: "more" }, `and ${more} more`), hidden > 0 && h("li", { class: "more" }, `and ${hidden} more you can’t open`))),
      h("p", { class: "hint" }, used > 0 ? "Nothing in those files is deleted. Add the design system again, and they show as before. To keep a copy, download it as a zip first."
        : "No file uses it. To keep a copy, download it as a zip first."),
      used > 0 && h("label", { class: "field" }, h("span", {}, "Type the design system’s name to delete it: ", h("strong", {}, system.name)), typed),
      h("div", { class: "foot" }, error, h("div", { class: "buttons" }, cancel, go)));
    dialog.append(form);
    // Not while the delete is being asked: its answer is said here. The cancel event alone is not enough, since a browser stops
    // honouring its preventDefault on a repeated Esc; the key itself is held (holdEsc, on the document while it is asked).
    const holdEsc = (e) => { if (e.key === "Escape" && busy()) { e.preventDefault(); e.stopPropagation(); } };
    dialog.addEventListener("cancel", (e) => { if (busy()) e.preventDefault(); });
    dialog.addEventListener("close", () => { if (busy()) closedWhileAsking = true; else finish(); });
    document.body.append(dialog);
    dialog.showModal();
    (used > 0 ? typed : cancel).focus();
  });
}

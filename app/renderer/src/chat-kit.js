// What both chats draw the same way (owner, 2026-12-03: the file's chat and a design system's chat are one design): a
// request at work (what it is doing now and for how long, the steps of its plan as a checklist, what the model has read),
// what stays of that under the answer, and the quiet line under an answer (the model, time and cost; the rest on hover).
// The page passes its own h(); nothing here knows which chat it is in.

import { icon } from "./icons.js";

/** "12s", "1m 05s": how long a request has been running. */
export const elapsed = (since) => { const s = Math.max(0, Math.floor((Date.now() - since) / 1000)); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`; };
setInterval(() => { for (const el of document.querySelectorAll(".elapsed[data-since]")) el.textContent = elapsed(Number(el.dataset.since)); }, 1000);

/** A request's progress as the server reports it while the model works (dev-server.mjs keptOpen): what it read, and what
 *  it is doing ("Thinking", "Writing the answer"). Kept on the message: reads [{ tool, target }], phase. */
export function takeProgress(m, p) {
  if (!p || typeof p !== "object") return false;
  if (p.read && typeof p.read.target === "string") { (m.reads ||= []).push({ tool: String(p.read.tool || "Read"), target: p.read.target.slice(0, 200) }); if (m.reads.length > 200) m.reads.shift(); return true; }
  if (typeof p.phase === "string") { m.phase = p.phase.slice(0, 60); return true; }
  return false;
}

/** The model's usage under an answer, as one line of parts ("sonnet · 9.8s · $0.106 · 33k read (11k reused), 1.6k written · …"). */
export function usedBy(out) {
  const k = (n) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n)), t = out.tokens;
  return [out.model, out.ms != null && `${(out.ms / 1000).toFixed(1)}s`, out.costUsd != null && `$${out.costUsd.toFixed(3)}`,
    t && `${k(t.in + t.cached)} read${t.cached ? ` (${k(t.cached)} reused)` : ""}, ${k(t.out)} written`,
    out.turns > 1 && `read the design system (${out.turns - 1} ${out.turns === 2 ? "step" : "steps"})`].filter(Boolean).join(" · ");
}

/** shown: how a step's words are drawn (the file's chat puts screen names in for the file names kept: app.js shownText). */
export function chatKit(h, shown = (v) => v) {
  const PLACEHOLDER = /^(Thinking|Working)…$/;
  const VERB = { Read: "Read", Glob: "Listed", Grep: "Searched" };
  /** The steps of a request's plan: done, at work, waiting, or not done. */
  const steps = (list) => h("ol", { class: "run-steps" }, ...list.map((s) => h("li", { class: `step ${s.status}` },
    h("span", { class: "mark", "aria-hidden": "true" }, s.status === "done" ? icon("check", { size: 12 }) : s.status === "failed" ? icon("close", { size: 12 }) : null),
    h("span", { class: "label" }, shown(s.label)), h("span", { class: "sr" }, { done: " (done)", active: " (in progress)", failed: " (not done)", waiting: " (waiting)" }[s.status] || ""))));
  /** What the model read, folded: "Reading Button/README.md…" while it works, "Read 6 files" after. */
  const reads = (list, live) => {
    const last = list.at(-1), n = list.length;
    return h("details", { class: "run-reads" },
      h("summary", {}, icon(live ? "doc" : "search", { size: 14 }), h("span", { class: "what" }, live ? `${VERB[last.tool] || "Read"} ${last.target}` : `Read the design system: ${n} ${n === 1 ? "step" : "steps"}`), icon("chevron-right", { size: 12 })),
      h("ul", {}, ...list.map((r) => h("li", {}, h("span", { class: "verb" }, VERB[r.tool] || r.tool), h("span", { class: "target" }, r.target)))));
  };
  const doneOf = (list) => list.filter((s) => s.status === "done").length;
  return {
    /** A request at work: dots, what it is doing and for how long; under it, its plan and what it has read. */
    working(m, now) {
      const said = (m.phase && (!now || PLACEHOLDER.test(now)) ? `${m.phase}…` : now) || "Working…";
      return h("div", { class: "working-run" },
        h("div", { class: "working" }, h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), h("p", {}, said, m.since && h("span", { class: "elapsed", "data-since": String(m.since) }, elapsed(m.since)))),
        m.steps?.length > 0 && steps(m.steps), m.reads?.length > 0 && reads(m.reads, true));
    },
    /** What stays of the work under an answer: the plan and the reading, folded. */
    trail(m) {
      if (!m.steps?.length && !m.reads?.length) return null;
      return h("div", { class: "run-trail" },
        m.steps?.length > 0 && h("details", { class: "run-plan" }, h("summary", {}, icon("check", { size: 14 }), h("span", { class: "what" }, `${doneOf(m.steps)} of ${m.steps.length} ${m.steps.length === 1 ? "step" : "steps"} done`), icon("chevron-right", { size: 12 })), steps(m.steps)),
        m.reads?.length > 0 && reads(m.reads, false));
    },
    /** The note under an answer (owner, 2026-12-02: short, details on hover). Shown are Baker's word on the run, the model,
     *  the time and the price; the rest is a card that opens on hover or focus: the tokens as a bar, the reading, the components used. */
    runNote(meta) {
      const parts = String(meta).split(" · "), short = [], rows = [];
      const k = (v) => h("strong", {}, v);
      for (const p of parts) {
        let x;
        if (/^\d+(\.\d+)?s$/.test(p) || /^\$\d/.test(p)) short.push(p);
        else if ((x = p.match(/^(\S+) read(?: \((\S+) reused\))?, (\S+) written$/))) {
          const n = (v) => (v ? parseFloat(v) * (/k$/.test(v) ? 1000 : 1) : 0), read = n(x[1]), reused = n(x[2]), share = read ? Math.round((reused / read) * 100) : 0;
          rows.push(["Tokens", h("div", { class: "ntok" }, h("div", { class: "nbar", title: `${share}% of what was read was reused` }, h("i", { style: `width:${share}%` })),
            h("p", {}, k(x[1]), " read", ...(x[2] ? [" · ", k(x[2]), " reused"] : []), " · ", k(x[3]), " written"))]); // h() takes children one by one, not as a list
        } else if ((x = p.match(/^read the design system \((\d+) steps?\)$/))) rows.push(["Design system", h("p", {}, "read in ", k(x[1]), x[1] === "1" ? " step" : " steps")]);
        else if ((x = p.match(/^(used|read:) (.+)$/))) rows.push([x[1] === "used" ? "Components" : "Read", h("p", {}, x[2])]); // a list in words: there is no picture of a component to show; "read:" is how older answers said it
        else if (/^(Stopped|Done: |asks )/.test(p)) short.push(p); // Baker's word on the run comes first, as it was written
        else if (!rows.length && /^[A-Za-z][\w.+ -]{0,30}$/.test(p)) short.push(p); // the model
        else rows.push(["", h("p", {}, p)]);
      }
      if (!rows.length || (!short.length && rows.every(([label]) => !label))) return h("p", { class: "meta" }, meta); // nothing to fold away (a hint, a price)
      const card = h("div", { class: "note-card", role: "tooltip" }, ...rows.map(([label, body]) => (label ? h("div", { class: "nrow" }, h("span", { class: "nlabel" }, label), body) : h("div", { class: "nrow wide" }, body))));
      const place = () => { // above the line, unless the chat has no room there: then below
        const list = (wrap.closest(".chat-scroll") || document.body).getBoundingClientRect(), at = wrap.getBoundingClientRect();
        wrap.classList.toggle("below", at.top - list.top < card.offsetHeight + 12);
      };
      const wrap = h("span", { class: "meta note-sum", tabindex: "0", onmouseenter: place, onfocus: place }, short.join(" · ") || "Details", icon("chevron-down", { size: 12 }), card);
      return wrap;
    },
    /** Copy a message's text: right under the text it copies (owner, 2026-12-03: what is copied is next to its button), shown
     *  while the message is pointed at or has the focus. Under an answer from its start; under what you said from its end. */
    copyRow(text, notify, mine = false) {
      const what = mine ? "your message" : "this answer";
      return h("div", { class: mine ? "copy-row mine" : "copy-row" },
        h("button", { type: "button", class: "quiet act", title: `Copy ${what}`, "aria-label": `Copy ${what}`, onclick: async () => { try { await navigator.clipboard.writeText(text); notify("Copied."); } catch { notify("It could not be copied here: select the text and press ⌘C."); } } }, icon("copy")));
    },
  };
}

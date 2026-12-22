// How a design system's fetch from its Claude artifact ended, in words, for the Add-system dialog that waits on it (dashboard.js).
// The server's /api/system gives pull { state: "ended", why, said? }. Only what Baker recorded is said (F6's sub-line): "held"
// (a component's preview holds code, D11) never reads as Claude Code not finishing. `said` is the server's sentence, the
// component(s) named (heldComponentsSaid, from: "artifact"); a server without it gets the same words with no name.
// Pure, so a Node check reads it.

/** heldComponentsSaid([], { from: "artifact" }), app/system-held.mjs, as it words a held fetch with no name and no system. */
export const HELD_UNNAMED = "A component in this design system holds code that would run in a screen. Take the code out on the design system’s Claude artifact, then update again.";
export const DIDNT_FINISH = "Claude Code didn’t finish. Check Terminal, then try again.";

/** The sentence after the dialog's lead for a fetch that ended without its files in place: `taken` is the dialog's own words for
 *  a name another system has (B3). */
export function pullEndedWords(pull, taken) {
  const why = pull && typeof pull === "object" ? pull.why : null;
  if (why === "taken") return taken;
  if (why === "held") { const said = typeof pull.said === "string" ? pull.said.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim().slice(0, 600) : ""; return said || HELD_UNNAMED; }
  return DIDNT_FINISH;
}

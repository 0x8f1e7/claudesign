// Make an editable copy of a design system (Shell S4a, shell-s4a-spec.md §2.4): one function for every place that offers it,
// the dashboard's card menu now and, when Canvas takes it, the system view. It asks the server for a copy under the next free
// name, "{name} copy", "{name} copy 2" … "{name} copy 5" (a name that is taken answers 409, and the next is tried), and says
// what happened in the designer's words. It shows nothing itself: the caller shows busy, the toast, and opens the copy.

const TAILS = ["copy", "copy 2", "copy 3", "copy 4", "copy 5"];
/** The reasons the server sends (§7), as they are shown after the lead; anything else is said by its status. */
const SAID = ["It has no files to copy.", "Claudesign can’t change files there. Allow it in Get Info.",
  "Claudesign couldn’t copy its settings.", "Claudesign couldn’t copy its rules.", "Claudesign couldn’t copy its component properties."]; // the last three: a copy that failed part way
const BY_STATUS = { 404: SAID[0] };
const NO_ANSWER = "Claudesign isn’t answering. Wait a moment, then try again.", ELSE = "Something went wrong. Wait a moment, then try again.";

/** The toast once the copy is made. */
export const copiedWords = (copy) => `“${copy}” is a copy you can change.`;

/** Copy system ({ id, name }). Resolves with { created, name } (the copy's id and name), or { why }: the whole sentence to show,
 *  a lead naming the system and the reason. post and refusal are the page's own; withReason is app.js's join of the two. */
export async function copySystem({ post, refusal, withReason, system }) {
  const lead = `“${system.name}” wasn’t copied.`;
  for (const tail of TAILS) {
    let res;
    try { res = await post("/api/system/copy", { id: system.id, name: `${system.name} ${tail}`.slice(0, 60) }); }
    catch { return { why: withReason(lead, NO_ANSWER) }; }
    if (res.status === 409) continue; // the name is taken: the next
    if (!res.ok) { const held = ["held", "unread"].includes(res.headers?.get?.("x-baker-reason")), said = await refusal(res); return { why: withReason(lead, held || SAID.includes(said) ? said : BY_STATUS[res.status] || ELSE) }; } // held: the server's sentence names the file
    const out = await res.json().catch(() => null);
    if (!out?.created) return { why: withReason(lead, ELSE), unread: true }; // a 200 that can't be read: the caller reads its list again
    return { created: out.created, name: out.name || `${system.name} ${tail}` };
  }
  return { why: withReason(lead, "It has five copies already. Rename or delete one.") };
}

// How long a request can be, said where it is typed: the new-file page's box and a file's composer (owner, 2026-12-23,
// “Yes, send it whole”; ux, shell-train-words.md §3). A paste is kept whole (no maxlength); the count shows from 200 under
// the limit, in free space beside Send so nothing moves (L1); over it, Send and the starts are off with the reason, Enter
// sends nothing and says it once in the box's line, and a screen reader hears it once, when it crosses.
// REQUEST_MAX is the server's FILE_ASK.request, LIMITS.request and PROMPT_LIMITS.request (dev-server.mjs): Build it now, Plan
// first and a file's chat, to the whole file, a layer, a screen, a part or a group (owner, 2026-12-23, “you decide”; coordinator,
// yes to every group).
export const REQUEST_MAX = 4000;

const n = (x) => x.toLocaleString("en");
const chars = (x) => `${n(x)} ${x === 1 ? "character" : "characters"}`;
/** The reason over the limit: Send's and the starts' tooltip, and the line on Enter (ux, 2026-12-23). */
export const overWords = (over) => `Your request is ${chars(over)} over the ${n(REQUEST_MAX)} Claudesign can send. Shorten it to send.`;
/** A request with its questions and answers, within `max` characters: the rule the owner chose for the design system's chat
 *  (owner, 2026-12-17, "ok", M6), shared by it and a file's chat. The head (the original request) stays, the oldest turns go
 *  first, and the newest turn (the answer and the question it answers) stays whole. A head that leaves it no room keeps its
 *  start; a newest turn alone over `max` keeps its end, where the answer is. Within `max` the text is the parts joined, exactly.
 *  Answers the text, how many older turns were left out, and how many characters of the head's end. */
export function chainWithin(head, turns, newest, max) {
  const whole = head + turns.join("") + newest;
  if (whole.length <= max) return { text: whole, dropped: 0, headCut: 0 };
  if (newest.length >= max) return { text: newest.slice(-max), dropped: turns.length, headCut: head.length };
  const kept = [...turns];
  while (kept.length && head.length + kept.join("").length + newest.length > max) kept.shift();
  const room = max - newest.length - kept.join("").length;
  return { text: head.slice(0, room) + kept.join("") + newest, dropped: turns.length - kept.length, headCut: Math.max(0, head.length - room) };
}

/** What a screen reader hears, once, when the box crosses into over. */
export const overHeard = (over) => `${chars(over)} over the limit`;

/** The count's state for a request of `length` characters: shown from 200 under the limit; over, by how much. */
export const countOf = (length, max = REQUEST_MAX) => ({ shown: length >= max - 200, over: Math.max(0, length - max), text: `${n(length)} / ${n(max)}` });

/** Paints a box's count and tells `live` (a polite region) once when it crosses into over. Answers how far over it is (0: not). */
export function paintCount(count, live, length, max = REQUEST_MAX) {
  const c = countOf(length, max), was = count.dataset.over === "true";
  count.hidden = !c.shown;
  if (count.textContent !== (c.shown ? c.text : "")) count.textContent = c.shown ? c.text : "";
  count.classList.toggle("over", c.over > 0);
  count.dataset.over = String(c.over > 0);
  if (c.over > 0 && !was) live.textContent = overHeard(c.over);
  else if (!c.over && was) live.textContent = "";
  return c.over;
}

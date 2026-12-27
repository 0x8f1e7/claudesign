// The words for a new file's first request: the size it is designed at, and a plan to approve. They are ux's, kept here in
// one place so ux can change them. The server reads PLAN_SAID.designed from here too, so the page and the server say one thing.
// Plain like names.mjs: no DOM, no Node API, named exports only, importing nothing, so a Node check reads them as the page does.

/** After the size's name and pixels, how it was chosen: the request named it (or typed it), the nearest listed size to a size typed
 *  in pixels, or the system's first size (the request named none). */
const SIZE_FROM = { request: ", from your request", nearest: ", the nearest to your request", system: "" };
/** The size step, once, in the request's block: its row says only the size, “Size: iPhone · 390 × 844”, and its tooltip the whole
 *  sentence, “Size: iPhone · 390 × 844, from your request. Change it in the file.” (V2; spec §3). */
export const sizeSaid = (size) => {
  const label = `Size: ${size.name} · ${size.width} × ${size.height}`;
  return { label, tip: `${label}${SIZE_FROM[size.from] ?? ""}. Change it in the file.` };
};
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** The plan: its steps, its block's header, its card, and how a request ends when it isn't written (spec §3). With no Cancel in
 *  the block nothing ends a plan unapproved, so “The plan wasn’t approved, so nothing was built.” is retired on this way in. */
export const PLAN_SAID = {
  step: "Write a plan for you to approve", // its header while it is written: “Writing a plan for you to approve” (chat-kit.js ING)
  revise: "Revise the plan", // its header while it is revised: “Revising the plan”
  waiting: (steps) => `Waiting for your approval · ${count(steps, "step", "steps")}`,
  notUsed: "Plan not used",
  kicker: "Plan",
  count: (states, screens) => `${count(states, "state", "states")} on ${count(screens, "screen", "screens")}`,
  screens: "Screens",
  questions: "Open questions",
  answer: "Your answer",
  leftOpen: "Left open",
  hint: "Questions you leave open stay open: the model won’t make up their answers, so those parts may come back as placeholders.",
  brief: "Full brief",
  approve: "Approve and build",
  approveName: (states) => `Approve and build ${count(states, "state", "states")}`,
  reviseButton: "Revise",
  reviseName: "Revise the plan with your answers",
  reviseOff: "Answer a question to revise the plan.",
  beingRevised: "The plan is being revised.",
  approved: "Approved",
  /** A picture asked for with the plan, said on its card while the plan stands (ux, 2026-12-26). */
  pictureLater: "Claudesign offers the picture once the screens are built.",
  revisedBelow: "Revised below",
  notRevised: (why) => `The plan wasn’t revised: ${why}`,
  /** Approve refused any other way than designed (busy, the model off, no server, a server error): the plan waits as it was. */
  notBuilt: (why) => `The plan wasn’t built: ${why}`,
  /** Over the answers' one limit (the server's 4,000), as the composer's overWords says it: Revise's tooltip and, on a press or
   *  Enter, the card's line. */
  answersOver: (over) => `Your answers are ${over.toLocaleString("en")} ${over === 1 ? "character" : "characters"} over the 4,000 Claudesign can send. Shorten them to revise.`,
  /** A revision whose earlier answers, with this round's, were over 4,000: the oldest went first (a step, done). */
  // The model chosen at the press that made the plan is no longer one of Baker's models: its Revise and its build go with that model
  // only (as every call of a request does), so they say why rather than switch to another (F6), and the way out: a message is a new
  // press, with the model chosen now (the coordinator, 2026-12-26).
  modelGone: "The model this plan was made with isn’t in Claudesign’s models any more. Send a message to plan again with the model chosen now.",
  earlierCut: "Your earliest answers didn’t go with this revision: with the new ones they would have been over the 4,000 characters Claudesign can send.",
  /** What a request carried that didn't come back after a reload, said as a step where the plan is used: its files (kept beside the
   *  file unless that failed), its web pages (never kept, M4). doing: "build" or "revise". */
  filesLeft: (doing) => `The files attached to the request weren’t kept, so the plan is ${doing === "build" ? "built" : "revised"} without them.`,
  // The files are there and can’t be read now: the plan waits, used neither without them nor with them removed (ux, 2026-12-27). The
  // server's own sentence, by its cause, is shown; this one when nothing answered.
  filesShut: (doing) => `Claudesign couldn’t read the files kept with this plan just now, so the plan wasn’t ${doing === "build" ? "built" : "revised"}. Wait a moment, then try again. If this goes on, send your request again with its files.`,
  webLeft: (doing) => `The web pages added to the request aren’t kept after Claudesign is reloaded, so the plan is ${doing === "build" ? "built" : "revised"} without them.`,
  /** Approve or a revision refused because the file has screens now (the server's 409, x-baker-reason: designed). */
  designed: "Screens were added to this file after the plan was written, so it wasn’t used. Ask again to plan from the file as it is now.",
  failed: (why) => `The plan wasn’t written: ${why}`,
};

// The Claude canvas as one of Share's destinations. It wraps what Baker already does (dev-server.mjs: "A file as a Claude
// Design canvas", syncCanvas, artifact.json) and changes none of it: the same sync, record, pull, comments and words. What
// it adds is the job Share can follow (PRINCIPLES F5, F6): a sync done in a Terminal window is seen to end when Baker's
// own command records it, or to stop when the window's Claude Code is gone, or to run out of time, each said.

import { windowAlive } from "./index.mjs";
import { withLeftOut } from "../pictures-left-out.mjs";
import { withStylesLeftOut } from "../styles-left-out.mjs";

let canvas = null; // what dev-server.mjs hands over: status, twoWay, available, sync, asks, pending

export default {
  id: "claude-canvas",
  label: "Claude canvas",
  timeoutMs: 10 * 60 * 1000,
  timedOut: "No word from Claude after 10 minutes. If Terminal is still working, this updates when you open Share again; otherwise sync again.",
  init(ctx) { canvas = ctx.claudeCanvas; },
  async way(flow) { return (await canvas.twoWay(flow)) ? "two" : "one"; },
  async offers(flow) { const two = await canvas.twoWay(flow); return { sync: true, pull: two, comments: true, open: true, forget: true, label: true }; },
  // Share's words for it: the ones the Claude card had before it was a destination, unchanged.
  async words(flow) {
    const two = await canvas.twoWay(flow), file = await canvas.title(flow);
    return {
      key: "artifact", icon: "component",
      about: `A Claude Design canvas of the file, on your account and private until you share it; every sync is a new version of it. ${two ? "Its design system is a Claude design system artifact, so edits on the canvas can be pulled back." : "Its design system is not a Claude design system artifact, so the canvas goes one way: each sync overwrites what was edited on Claude."}`,
      way: two ? "Two ways: Claudesign and the canvas use the same Claude design system. Sync sends what changed in Claudesign, as a new version of the same canvas. Pull brings what was edited on the canvas back into Claudesign, for you to review first."
        : "One way: this file's design system is not a Claude design system artifact. Each sync replaces the canvas with the file as saved, as a new version: what was edited or added on Claude is overwritten (Claude's version history keeps it).",
      sync: "Sync to Claude", syncTitle: "Publishes the file as saved to its Claude Design canvas, through Claude Code on this computer",
      open: "Open the canvas", forget: "Forget this canvas", forgetTitle: "Claudesign forgets the canvas; the canvas itself stays on claude.ai",
      syncing: two ? "Publishing what changed to Claude…" : "Replacing the canvas with the file as saved…",
      first: "Making the file's Claude canvas… the first time every screen is sent, which can take a minute or two for a large file.",
      waitingFirst: "A Terminal window opened with Claude Code. This first time it asks whether to trust Claudesign's folder: say yes. It closes by itself when the sync is done.",
      waiting: "Syncing in the background… this dialog updates when it is done.",
      // Where Baker cannot sync it, the words Share had: what to ask Claude instead, with the file's name.
      unavailable: {
        shared: `A shared Claudesign cannot publish for you. In the Claude desktop app, ask Claude: “Sync ${file} to its artifact”.`,
        "not-mac": `On this computer Claudesign cannot open Claude Code by itself. Ask Claude: “Sync ${file} to its artifact”.`,
      },
    };
  },
  async available(who) {
    if (!who.local) return { ok: false, reason: "shared", message: "A shared Claudesign cannot publish for you: the canvas would be the server's, not yours. Ask Claude to sync this file instead." };
    if (!canvas.here()) return { ok: false, reason: "not-mac", message: "On this computer, ask Claude to sync this file: Claudesign can open Claude Code by itself only on a Mac." };
    return { ok: true };
  },
  async status(flow) {
    const a = await canvas.status(flow);
    // MS-2: otherAccount, last synced from another Claude account than the one signed in now (dev-server.mjs accountMismatch).
    return a ? { synced: true, url: a.url, syncedAt: a.syncedAt, label: a.label || "", version: a.version || "", otherAccount: a.otherAccount === true } : { synced: false };
  },
  /** Whether its sync would replace edits a pull left on the canvas: the question ({ reason, message, boards, … }), or null. */
  asks: (flow, replace) => canvas.asks(flow, replace),
  async sync(flow, { label, who, origin, job, replace }) {
    const done = await canvas.sync(flow, label, who, origin, replace);
    // A reason the model state words (MS-3: Claude Code's state, the network) is passed on as it is.
    if (done.code) throw Object.assign(new Error(done.text), { refusal: true, reason: done.reason || (done.code === 409 && /edited on Claude/.test(done.text) ? "changed" : done.code === 409 && /Another file/.test(done.text) ? "busy" : "failed") });
    // The file's own pictures the sync leaves out (pictures-left-out.mjs), counted at its start on the screens it sends; kept on the job,
    // so a sync finished in a Terminal window says them too. Said after the result's own sentence; a refusal says nothing of them.
    job.pictures = done.pictures || null;
    job.styles = done.styles || null; // the frames whose own styles it leaves out: said after the pictures
    if (done.data.started === "terminal") return { waiting: "terminal", firstTime: !!done.data.first };
    // The words Share said before it was a destination. Where a sentence between the lead and the pictures' joins this (Model's resultLine),
    // the pictures' is given 400 - stylesRoom(job.styles) characters, not 400, and withStylesLeftOut comes last: else its own is cut.
    const costUsd = done.data.costUsd, said = (message) => ({ message: withStylesLeftOut(withLeftOut(message, job.pictures), job.styles), costUsd });
    if (done.data.first) return said("Published. The canvas is private until you share it from its own page.");
    if (!(await canvas.twoWay(flow))) return said("Synced: the canvas has a new version, the file as saved.");
    const n = done.data.sent - 1;
    return said(`Synced: the canvas has a new version (${n ? n + (n === 1 ? " artboard or file" : " artboards and files") + " changed" : "only its layout was sent"}).`);
  },
  /** A sync in Terminal ends when Baker's command has recorded it (artifact.json is newer than the press), or when the window's Claude Code is gone. */
  async settled(flow, job) {
    const a = await canvas.status(flow);
    if (a && Date.parse(a.syncedAt) >= job.startedAt) return { message: withStylesLeftOut(withLeftOut(job.first ? "Published. The canvas is private until you share it from its own page." : "Synced: the canvas has a new version.", job.pictures), job.styles) };
    const dir = canvas.pending(flow);
    if (dir && (await windowAlive(dir)) === false) throw Object.assign(new Error("It was not published: Claude Code stopped before it finished. Nothing changed on the canvas."), { refusal: true, reason: "stopped" });
    return null;
  },
  async forget(flow) { await canvas.forget(flow); },
  /** MS-2: whether the canvas was last synced from another Claude account than the one signed in now (the record's fingerprint
   *  against Claude Code's last `auth status`; dev-server.mjs accountMismatch). Share's Sync asks it before the gate. */
  async otherAccount(flow) { return (await canvas.status(flow))?.otherAccount === true; },
};

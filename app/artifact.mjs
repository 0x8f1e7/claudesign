// Syncing a Baker file to its Claude Design canvas. Publishing is done by a Claude session (Baker cannot publish by
// itself); this is the part of the job that is Baker's, for that session to run against the Baker open on this computer.
//
//   node app/artifact.mjs list
//       every file, with its canvas if it has one
//   node app/artifact.mjs canvas <project/file>
//       writes the canvas's files that changed since the last sync to artifacts/<project>--<file>/project/, and
//       files.json (the Artifact tool's "files" for the publish: local paths, design-system files the server copies,
//       null for a file to remove); prints root, file_path, files, title, two_way, and either the file's canvas or the
//       type_url to make one from. Two ways (the design system is a Claude Design System artifact): the version Baker
//       last synced, so publish nothing if the canvas has another. One way: every file of Baker's is sent, and every
//       project/*.dc.html or project/assets/ file on the canvas that files.json does not name is removed (null)
//   node app/artifact.mjs record <project/file> <canvas address> <version or -> [label]
//       remembers the canvas after a sync, with what was sent, when and under what label
//   node app/artifact.mjs pulled <project/file> <folder> <version> [the paths the canvas's list gave…]
//       the canvas's files were read into <folder> (the one holding project/): Baker reads them and keeps what
//       would change, for the designer to apply in the Share dialog
//   node app/artifact.mjs comments <project/file>
//       the canvas's comment threads were written to comments.json in Baker's sync folder: Baker keeps them with the file
//   node app/artifact.mjs forget <project/file>
//   node app/artifact.mjs ds-assets <system>
//       while Claude fetches a design system: the ids of the pictures in its artifact's asset store Baker still needs
//   node app/artifact.mjs ds-pulled <system> <version> [folder]
//       the design system's files were fetched (its pictures, if any, into <folder>): Baker reads them
//   node app/artifact.mjs ds-part <system> <part> <version> [address]
//       a part of a large design system's publish, before the last, is on its artifact: Baker records it, closes this
//       window and opens the next part's
//   node app/artifact.mjs ds-show <system> <path> <piece>
//       one piece of a file the publish sends whose lines are too long for Claude Code's Read, exactly as it is in out/
//
// Env: BAKER_URL (default http://127.0.0.1:4180).

import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const base = (process.env.BAKER_URL || "http://127.0.0.1:4180").replace(/\/+$/, "");
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "artifacts");
const [command, flow, ...rest] = process.argv.slice(2);
const fail = (why) => { console.error(why); process.exit(1); };
const get = async (p) => { const r = await fetch(base + p).catch(() => fail(`Claudesign is not answering at ${base}. Start it with: node app/dev-server.mjs`)); return r; };
const post = async (p, body) => {
  const token = (await (await get("/api/session")).json()).token;
  return fetch(base + p, { method: "POST", headers: { "content-type": "application/json", origin: base, "x-baker-token": token }, body: JSON.stringify(body) });
};
const FLOW = /^[a-z0-9][a-z0-9-]{0,59}\/[a-z0-9][a-z0-9_-]{0,79}$/;

if (command === "list") {
  const { projects } = await (await get("/api/flows")).json();
  for (const p of projects) for (const c of p.cards) {
    const ref = `${p.id}/${c.name}`, share = await (await get(`/api/share?flow=${encodeURIComponent(ref)}`)).json().catch(() => ({}));
    console.log(`${ref}\t${c.title || c.name}\t${share.artifact ? `${share.artifact.url}\tsynced ${share.artifact.syncedAt}` : "no canvas yet"}`);
  }
} else if (command === "canvas" && FLOW.test(flow || "")) {
  const res = await get(`/api/export?flow=${encodeURIComponent(flow)}&for=canvas`);
  if (!res.ok) fail(`${flow}: ${await res.text()}`);
  const c = await res.json(), dir = path.join(out, flow.replace("/", "--"));
  await fs.rm(dir, { recursive: true, force: true });
  await fs.mkdir(dir, { recursive: true });
  for (const [rel, body] of Object.entries(c.files)) {
    if (!/^project\/[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(rel) || rel.includes("..")) continue; // a canvas path is a plain path under project/
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), typeof body === "string" ? body : Buffer.from(body.base64, "base64"));
  }
  for (const [rel, body] of Object.entries(c.ds || {})) { // Baker's copy of the design system, for an account that cannot open its artifact
    if (!/^project\/ds\/[a-z0-9][a-z0-9_-]{0,63}\/[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(rel) || rel.includes("..")) continue;
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), Buffer.from(body, "base64"));
  }
  await fs.writeFile(path.join(dir, "files.json"), JSON.stringify(c.publish, null, 1) + "\n", "utf8");
  if (c.local) await fs.writeFile(path.join(dir, "files-local.json"), JSON.stringify(c.local, null, 1) + "\n", "utf8");
  await fs.writeFile(path.join(dir, "sent.json"), JSON.stringify(c.record) + "\n", "utf8");
  console.log(JSON.stringify({ root: dir, file_path: path.join(dir, "project", "canvas.json"), files: path.join(dir, "files.json"), files_if_refused: c.local ? path.join(dir, "files-local.json") : null, title: c.title, two_way: c.twoWay, canvas: c.artifact ? c.artifact.url : null, version: c.artifact ? c.artifact.version : null, type_url: c.artifact ? null : c.type }, null, 2));
} else if (command === "record" && FLOW.test(flow || "") && rest[0]) {
  const res = await post("/api/artifact", { flow, url: rest[0], version: rest[1] && rest[1] !== "-" ? rest[1] : "", label: (rest[2] || "").slice(0, 60) });
  console.log(res.ok ? JSON.stringify((await res.json()).artifact, null, 2) : `Not recorded: ${await res.text()}`);
  if (!res.ok) process.exit(1);
} else if (command === "pulled" && FLOW.test(flow || "") && rest[0] && rest[1]) {
  // The canvas's files were read by Claude into a folder of its own: Baker reads them and says what would change.
  const res = await post("/api/artifact/pulled", { flow, dir: path.resolve(rest[0]), version: rest[1], ...(rest.length > 2 ? { listed: rest.slice(2) } : {}) });
  console.log(res.ok ? "Claudesign has read the canvas. Go back to Claudesign to see what would change." : `Claudesign could not read it: ${await res.text()}`);
  if (!res.ok) process.exit(1);
} else if (command === "comments" && FLOW.test(flow || "")) {
  // The canvas's comment threads, written by Claude to comments.json in the folder Baker asked from: Baker keeps them.
  const res = await post("/api/artifact/comments/got", { flow });
  const o = res.ok ? await res.json() : null;
  console.log(o ? `Claudesign has the canvas's comments: ${o.added} new, ${o.updated} changed, ${o.removed} gone.` : `Claudesign could not read them: ${await res.text()}`);
  if (!res.ok) process.exit(1);
} else if (command === "ds-pulled" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(flow || "") && rest[0]) {
  // A design system's files were fetched from its artifact: Baker reads them and says what would change.
  const res = await post("/api/system/pulled", { id: flow, version: rest[0], ...(rest[1] && rest[1] !== "FOLDER" ? { dir: path.resolve(rest[1]) } : {}) });
  console.log(res.ok ? "Claudesign has read the design system. Go back to Claudesign to see what changed." : `Claudesign could not read it: ${await res.text()}`);
  if (!res.ok) process.exit(1);
} else if (command === "ds-assets" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(flow || "")) {
  // The pictures the design system's artifact keeps in its asset store: their ids, one batch (a JSON array) per line.
  const res = await post("/api/system/assets", { id: flow });
  if (!res.ok) fail(`Claudesign could not list them: ${await res.text()}`);
  const { batches } = await res.json();
  console.log(batches.length ? batches.map((b) => JSON.stringify(b)).join("\n") : "none");
} else if (command === "ds-ready" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(flow || "") && rest[0]) {
  // Before a design system's changes are published: Baker checks the artifact is as it last read it, and prepares the index.
  const res = await post("/api/system/publish-ready", { id: flow, version: rest[0] });
  console.log(res.ok ? (await res.json().catch(() => ({}))).said || "publish: the index is ready in out/project/design-system.json" : `stop: ${await res.text()}`);
} else if (command === "ds-published" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(flow || "") && rest[0]) {
  // A design system was published to its artifact (or could not be: "refused"): Baker remembers the version, and the address of a new one.
  // "without-baker" at the end: the optional call (what Baker keeps beside the system, under project/baker/) was refused.
  const without = rest.at(-1) === "without-baker", args = without ? rest.slice(0, -1) : rest;
  const res = await post("/api/system/published", { id: flow, version: args[0] || "", url: args[1] || "", ...(without ? { without: "baker" } : {}) });
  // "refused" is answered with { recorded: false }: Baker has noted it, so the command ends without an error.
  const o = res.ok ? await res.json().catch(() => ({})) : null;
  console.log(o ? (o.recorded === false ? "Claudesign has noted that it was not published; nothing was recorded." : "Claudesign has recorded it.") : `Not recorded: ${await res.text()}`);
  if (!res.ok) process.exit(1);
} else if (command === "ds-part" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(flow || "") && rest[0] && rest[1]) {
  // A part of a large design system's publish is on its artifact: Baker records what reached it and opens the next part.
  const res = await post("/api/system/publish-part", { id: flow, part: rest[0], version: rest[1], url: rest[2] || "" });
  const o = res.ok ? await res.json().catch(() => null) : null;
  console.log(o ? `Claudesign has recorded part ${o.part} of ${o.of}. The next part opens in a new window; this one closes.` : `Not recorded: ${await res.text()}`);
  if (!res.ok) process.exit(1);
} else if (command === "ds-show" && /^[a-z0-9][a-z0-9-]{0,39}$/.test(flow || "") && rest[0] && rest[1]) {
  // One piece of a file whose lines are too long for Read, as Baker has it in out/: the bytes between the two rules, nothing added.
  const res = await post("/api/system/publish-piece", { id: flow, path: rest[0], piece: rest[1] });
  if (!res.ok) fail(`Claudesign could not show it: ${await res.text()}`);
  const o = await res.json();
  process.stdout.write(`${o.path}: piece ${o.piece} of ${o.of}, bytes ${o.from + 1} to ${o.to} of ${o.size}. The piece is exactly what is between the two marks.\n<<<<< piece ${o.piece} begins\n${o.text}\n>>>>> piece ${o.piece} ends\n`);
} else if (command === "forget" && FLOW.test(flow || "")) {
  const res = await post("/api/artifact", { flow, url: "", label: "" });
  console.log(res.ok ? "Forgotten." : `Not done: ${await res.text()}`);
} else fail("Usage: node app/artifact.mjs list | canvas <project/file> | record <project/file> <canvas address> <version or -> [label] | pulled <project/file> <folder> <version> [paths…] | forget <project/file>");

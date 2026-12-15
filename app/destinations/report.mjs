// Baker's own command, run by the program that published a file in a Terminal window once it has written its answer
// where Baker asked: Baker reads the answer, checks it and records the sync.
//
//   node app/destinations/report.mjs <destination> <project/file>
//
// Env: BAKER_URL (default http://127.0.0.1:4180).

const base = (process.env.BAKER_URL || "http://127.0.0.1:4180").replace(/\/+$/, "");
const [destination, flow] = process.argv.slice(2);
if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(destination || "") || !/^[a-z0-9][a-z0-9-]{0,59}\/[a-z0-9][a-z0-9_-]{0,79}$/i.test(flow || "")) {
  console.error("Usage: node app/destinations/report.mjs <destination> <project/file>");
  process.exit(1);
}
try {
  const { token } = await (await fetch(base + "/api/session")).json();
  const res = await fetch(base + "/api/destination/done", { method: "POST", headers: { "content-type": "application/json", origin: base, "x-baker-token": token }, body: JSON.stringify({ destination, flow }) });
  const out = await res.json().catch(() => null);
  if (!res.ok || !out) { console.error(`Claudesign did not record it (${res.status}).`); process.exit(1); }
  console.log(out.job?.state === "done" ? "Claudesign recorded it." : `Claudesign did not record it: ${out.job?.message || "it was refused"}`);
} catch {
  console.error(`Claudesign is not answering at ${base}.`);
  process.exit(1);
}

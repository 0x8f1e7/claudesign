// Zip files, read and written by hand (Node's own zlib does the compression; there is no package).
// Written: stored, not compressed, which every unzip tool reads. Read: stored or deflated entries.
// What is read is never trusted: sizes are bounded before anything is inflated, names are data.

import zlib from "node:zlib";

/** A zip holding the given files as they are. entries: [{ name, data: Buffer }]. */
export function zipStore(entries) {
  const parts = [], central = [];
  let at = 0;
  for (const { name, data } of entries) {
    const label = Buffer.from(name, "utf8"), sum = zlib.crc32(data);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); head.writeUInt16LE(0x0800, 2); // names are UTF-8
    head.writeUInt16LE(0, 4); head.writeUInt16LE(0, 6); head.writeUInt16LE(0x21, 8); // stored; a fixed date
    head.writeUInt32LE(sum, 10); head.writeUInt32LE(data.length, 14); head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(label.length, 22); head.writeUInt16LE(0, 24);
    const local = Buffer.alloc(4); local.writeUInt32LE(0x04034b50);
    parts.push(local, head, label, data);
    // The directory entry: the same header, then comment length, disk, attributes, and where the file starts.
    const sig = Buffer.alloc(6); sig.writeUInt32LE(0x02014b50); sig.writeUInt16LE(20, 4);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(at, 10);
    central.push(sig, head, tail, label);
    at += 30 + label.length + data.length;
  }
  const size = central.reduce((n, b) => n + b.length, 0), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(size, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, ...central, end]);
}

/** The files in a zip: [{ name, data }]. Folders are left out. Throws an Error whose message says, in plain words, why the zip
 *  can't be read. limits: { files, file, total } (how many, and how large one and all may be once unpacked), and what the
 *  zip should be, for the sentence when it is too large (default: a design system). The names of the files left out for
 *  being larger than limits.file are on the result, as tooLarge. */
export function unzip(buf, limits) {
  // e.code tells the two limits apart for a caller that says them: "too-many-files" (limits.files) or "too-large" (limits.total).
  const fail = (why, code) => { throw Object.assign(new Error(why), code ? { code } : {}); };
  // The directory at the end says what is inside; it is found from the back.
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) fail("it is not a zip file");
  const count = buf.readUInt16LE(end + 10), dirSize = buf.readUInt32LE(end + 12), dirAt = buf.readUInt32LE(end + 16);
  if (count === 0xffff || dirAt === 0xffffffff) fail("it is packed in a way Claudesign does not read");
  if (dirAt + dirSize > buf.length) fail("it holds too many files, or is damaged");
  if (count > limits.files * 2) fail("it holds too many files, or is damaged", "too-many-files"); // folders are entries too, so twice the files
  const out = [], tooLarge = [];
  let at = dirAt, total = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) fail("it is damaged");
    const flags = buf.readUInt16LE(at + 8), method = buf.readUInt16LE(at + 10), sum = buf.readUInt32LE(at + 16), packed = buf.readUInt32LE(at + 20), size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28), extraLen = buf.readUInt16LE(at + 30), commentLen = buf.readUInt16LE(at + 32), localAt = buf.readUInt32LE(at + 42);
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString("utf8").replace(/\\/g, "/");
    at += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue; // a folder
    if (flags & 1) fail("it is protected by a password");
    if (packed === 0xffffffff || size === 0xffffffff || localAt === 0xffffffff) fail("it is packed in a way Claudesign does not read");
    if (method !== 0 && method !== 8) fail("it is packed in a way Claudesign does not read");
    // The sizes the zip states are checked before anything is unpacked, and the unpacking is held to them.
    if (size > limits.file) { tooLarge.push(name); continue; } // one file too large: left out, like a large file in a folder
    total += size;
    if (out.length >= limits.files || total > limits.total) fail(`it is too large to be ${limits.what || "a design system"}`, out.length >= limits.files ? "too-many-files" : "too-large");
    if (localAt + 30 > buf.length || buf.readUInt32LE(localAt) !== 0x04034b50) fail("it is damaged");
    const start = localAt + 30 + buf.readUInt16LE(localAt + 26) + buf.readUInt16LE(localAt + 28);
    if (start + packed > buf.length) fail("it is damaged");
    const raw = buf.subarray(start, start + packed);
    let data;
    try { data = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, size) }); } catch { fail("it is damaged, or larger than it says"); }
    if (data.length !== size) fail("it is damaged");
    if (zlib.crc32(data) !== sum) fail("it is damaged"); // changed after it was made: its bytes no longer agree with the zip's own checksum
    out.push({ name, data });
  }
  return Object.assign(out, { tooLarge });
}

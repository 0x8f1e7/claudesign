// What went wrong in a model request's job (dev-server.mjs withModel), told apart before it is answered (found fault, 2026-12-23).
// Before this, everything thrown inside a job was answered “The model didn’t answer”, though the model was often never asked: a
// file whose page list can’t be used, a folder Baker can’t write, a refusal of Baker’s own. Only what the model's call itself
// gave (withModel marks it fromModel) is the model's; what Baker's own work threw keeps its own words.
//
// jobFailure(e, { answered }) → one of:
//   "model"   the model's call failed (no answer, a timeout, the program's error, a stop): withModel's model words, as before;
//   "pages"   a file's lists can't be used (e.pagesRefused, dev-server.mjs listsRefused): that refusal, its status and words;
//   "held"    a screen that holds code (e.held, heldError): the held refusal;
//   "refusal" a refusal of Baker's own (e.refusal, with its message, and its status in e.status or e.code when a number);
//   "disk"    the disk or the folder refused a read or a write (a system error code such as ENOSPC, EACCES): diskWhy's words;
//   "other"   anything else. After the model answered it is still "model" (Baker could not use what came back, as before);
//             before any answer it is Baker's own failure, never the model's.

const SYSTEM_CODE = /^E[A-Z0-9]{2,}$/; // Node's system errors: ENOSPC, EACCES, EPERM, EROFS, EIO, EMFILE, ENOENT…

export function jobFailure(e, { answered = false } = {}) {
  if (e && typeof e === "object" && e.fromModel) return "model";
  if (e?.pagesRefused) return "pages";
  if (Array.isArray(e?.held) && e.held.length) return "held";
  if (e?.refusal === true && typeof e.message === "string" && e.message) return "refusal";
  if (typeof e?.code === "string" && SYSTEM_CODE.test(e.code) && (e.syscall || e.errno !== undefined)) return "disk";
  return answered ? "model" : "other";
}

/** A refusal's status: its own when it is an HTTP status, else 409. */
export const refusalStatus = (e) => [e?.status, e?.code].find((n) => Number.isInteger(n) && n >= 400 && n < 600) ?? 409;

// What Baker serves goes out under one set of rules (Canvas, 2026-12-23). Pure: no I/O, nothing of dev-server's.
//
// It keeps what a design system or a file brings apart from the app: only the app's own pages (dev-server.mjs, sendPage and the page
// Share opens) are pages. Any other answer is something a page loads or a person downloads. What a screen draws is not touched.

const HOLDS = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; frame-ancestors 'none'";
/** The policy of everything that is not a page of Baker's own. */
export const SERVED_POLICY = `${HOLDS}; sandbox`;
/** A download's. */
export const DOWNLOAD_POLICY = HOLDS;

const PLAIN_DOWNLOAD = "application/octet-stream", table = (types) => new Map(types.map((t) => [t.split(";")[0], t]));
/** What a file of a system or of a design file may go out as, by its extension: never a page. */
const STORED = { ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".txt": "text/plain; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };
const STORED_KINDS = table(Object.values(STORED));
/** The kinds Baker answers with. One that is not here goes out as a plain download. */
const KINDS = table([...STORED_KINDS.values(), "text/html; charset=utf-8", "application/zip", "application/x-baker-wait"]);
const kindOf = (type) => String(type ?? "").split(";")[0].trim().toLowerCase();

/** The type a stored file goes out as: by its extension (".png"), or by the type its reader gave it, when a stored file may have
 *  it; else a plain download's. Always the table's own words, never the caller's. */
export const storedType = (it) => { const as = String(it).toLowerCase(); return Object.hasOwn(STORED, as) ? STORED[as] : STORED_KINDS.get(kindOf(it)) || PLAIN_DOWNLOAD; };

/** An answer's headers: its type, and the rules, which no caller's header changes. Not kept by the browser unless a caller says so.
 *  A download is one only by this server's own content-disposition: attachment, which a kind not known is given here. */
export function served(type, headers = {}) {
  const out = { "cache-control": "no-store" };
  for (const [k, v] of Object.entries(headers)) out[k.toLowerCase()] = v;
  const known = KINDS.get(kindOf(type)), attached = () => /^attachment(?:;|$)/.test(out["content-disposition"] || "");
  if (!known && !attached()) out["content-disposition"] = "attachment";
  return { ...out, "content-type": known || PLAIN_DOWNLOAD, "x-content-type-options": "nosniff", "content-security-policy": attached() ? DOWNLOAD_POLICY : SERVED_POLICY };
}

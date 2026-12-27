// A file's kept card picture, drawn in the page (shell-kept-picture-plan.md, way (a); item 16, the coordinator, 2026-12-26).
// After a write in this window that can change what a file's card shows (a save, a build, a change of page 1's first frame), at
// idle: the server's copy of that frame (GET /api/flow/card-source: one document, no script, everything in it as data) is drawn
// through an SVG <foreignObject> from a data: address, fitted whole and centred (C25) on 528 × 400, and posted back
// (POST /api/flow/card-picture). The folder cards show it (folder-card.js); nothing else does.
//
// Measured 2026-12-26 (app/measure-card-picture.mjs): from a data: address the canvas stays readable in Chrome and WebKit; from a
// blob: address it is tainted in both, so only data: is used. Chrome writes WebP; WebKit answers PNG when asked for WebP, so the
// type kept is the type of the blob that came back, never the one asked.
//
// It is decoration (F6): a canvas that can't be read (SecurityError), a blank draw, a decode error or a refused post keeps the
// picture as it was and says nothing on screen; the first failure of a file in a session goes to Baker's log. A copy with
// nothing to draw (none: empty, unreadable, held, large) clears the kept picture, and the card shows a plain sheet.
// Never on an open, never from the dashboard and never for a viewer (C8): only wrote() starts it, and app.js calls it only after
// one of CARD_WRITES answers in an editor's window.

import { PICTURE_W, PICTURE_H, fitIn } from "./folder-card.js";
export { fitIn }; // one fit, for the drawing and the sheets

/** The writes after which a file's card may show something else: a screen saved or built, a frame or page that can move or
 *  change page 1's first frame, the file's size, a put-back, the system parts a save takes (instances as now), a Claude canvas
 *  pull's ticked screens written (Apply), and a picture put back in assets/ (Undo of Remove, or the same picture added again)
 *  where a screen may already name it, since the copy carries each picture as data. Not the dashboard's moves, renames,
 *  deletes or imports, and nothing that only reads. */
export const CARD_WRITES = new Set(["/api/save", "/api/build", "/api/build/flow", "/api/flow/extend", "/api/frame/create", "/api/frame/update",
  "/api/frame/delete", "/api/frame/restore", "/api/page/update", "/api/page/restore", "/api/page/delete", "/api/section/create",
  "/api/section/delete", "/api/flow/device", "/api/screen/put-back", "/api/system-components/take", "/api/artifact/apply",
  "/api/picture/restore", "/api/file/asset"]);
/** The kept picture's limit at the server (setCardPicture: 64 KB): a larger one isn't sent. */
export const PICTURE_MAX = 64 * 1024;
/** How long after the last write a file waits before its picture is asked for (the plan: about 1.5 s, at idle). */
export const SETTLE_MS = 1500;

/** The copy, as XHTML, inside an SVG of the frame's own size. */
export const svgOf = (xhtml, w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${xhtml}</foreignObject></svg>`;
/** Its data: address (never blob:, which taints the canvas in Chrome and WebKit). */
export const dataAddress = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
/** What a blob is, by its own type: "webp", "png", or null (anything else is never sent). */
export const kindOf = (blob) => (blob?.type === "image/webp" ? "webp" : blob?.type === "image/png" ? "png" : null);
/** Whether pixels (RGBA) hold nothing drawn: every alpha 0. */
export function blank(data) {
  for (let i = 3; i < data.length; i += 4) if (data[i]) return false;
  return true;
}

/** deps: { log(kind, message), canEdit(flow) → boolean, post(url, body) → Response (app.js's, with the page's token) }. */
export function initCardPicture(deps) {
  const waiting = new Map(), told = new Set(); // a file → its timer; the files whose failure went to the log this session
  let line = Promise.resolve(); // one at a time, across files
  const idle = (fn) => (typeof requestIdleCallback === "function" ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 0)); // WebKit has none
  const fail = (flow, why) => { if (told.has(flow)) return; told.add(flow); deps.log("card picture", `${flow}: ${why}`); };

  /** A write that can change `flow`'s card answered in this window: its picture is asked for once the writes settle. */
  function wrote(flow) {
    if (typeof flow !== "string" || !flow.includes("/") || !deps.canEdit(flow)) return;
    clearTimeout(waiting.get(flow));
    waiting.set(flow, setTimeout(() => { waiting.delete(flow); idle(() => { line = line.then(() => draw(flow)).catch(() => {}); }); }, SETTLE_MS));
  }

  async function draw(flow) {
    const res = await fetch(`/api/flow/card-source?flow=${encodeURIComponent(flow)}`).catch(() => null);
    if (!res || res.status === 204) return; // the kept picture is of this copy, or there is none to keep
    if (!res.ok) return fail(flow, `the copy wasn’t given (${res.status})`);
    const copy = await res.json().catch(() => null);
    if (!copy || typeof copy.stamp !== "string") return fail(flow, "the copy wasn’t readable");
    if (copy.none) return send(flow, copy.stamp, null); // nothing to draw: the plain sheet
    let picture;
    try { picture = await paint(copy); } catch (e) { return fail(flow, e?.name === "SecurityError" ? "the canvas couldn’t be read" : String(e?.message || e)); }
    if (!picture) return fail(flow, "nothing was drawn");
    if (picture.size > PICTURE_MAX) return fail(flow, `the picture is over ${PICTURE_MAX / 1024} KB`);
    const bytes = new Uint8Array(await picture.arrayBuffer());
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return send(flow, copy.stamp, btoa(bin));
  }
  async function send(flow, stamp, picture) {
    const res = await deps.post("/api/flow/card-picture", { flow, stamp, picture }).catch(() => null);
    if (res && !res.ok && res.status !== 409) fail(flow, `the picture wasn’t kept (${res.status})`); // 409: the file changed meanwhile; its own write asks again
  }

  /** The copy drawn: a WebP or PNG blob of 528 × 400, or null when the draw is blank. Throws SecurityError when the canvas can't be read. */
  async function paint({ html, width, height }) {
    if (!(width > 0 && height > 0) || typeof html !== "string") throw new Error("the copy has no size");
    const doc = new DOMParser().parseFromString(html, "text/html"); // no script runs, and an SVG image runs none either
    const img = new Image();
    img.decoding = "sync";
    const loaded = new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error("the copy didn’t load as a picture")); });
    img.src = dataAddress(svgOf(new XMLSerializer().serializeToString(doc.documentElement), width, height));
    await loaded;
    await img.decode?.().catch(() => {});
    const canvas = document.createElement("canvas");
    canvas.width = PICTURE_W; canvas.height = PICTURE_H;
    const g = canvas.getContext("2d"), at = fitIn(width, height);
    const once = () => { g.clearRect(0, 0, PICTURE_W, PICTURE_H); g.drawImage(img, at.x, at.y, at.w, at.h); };
    // WebKit can draw an SVG picture before its fonts (as data) are ready: drawn once more after a frame, as html-to-image does.
    once(); await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30))); once();
    if (blank(g.getImageData(0, 0, PICTURE_W, PICTURE_H).data)) return null; // throws SecurityError on a tainted canvas
    // Behind what the screen draws, the white a browser shows behind a page (D2); outside the fitted box the picture stays clear, so
    // the folder card reads the screen's own shape from it.
    g.globalCompositeOperation = "destination-over"; g.fillStyle = "#ffffff"; g.fillRect(at.x, at.y, at.w, at.h);
    const blob = await new Promise((ok) => canvas.toBlob(ok, "image/webp", 0.82));
    if (kindOf(blob)) return blob; // the type that came back: WebP in Chrome, PNG in WebKit
    const png = await new Promise((ok) => canvas.toBlob(ok, "image/png"));
    return kindOf(png) ? png : null;
  }

  return { wrote };
}

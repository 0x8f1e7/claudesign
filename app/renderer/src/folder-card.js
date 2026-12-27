// What a folder's card shows in the dashboard's grid: the folder's back and pocket, and between them up to three sheets,
// the kept pictures of its latest files (shell-kept-picture-plan.md: kept as .card.<stamp>.<w>x<h>.<ext>, the first frame's own
// size in the name, or the first form .card.<stamp>.<ext> with none; drawn by card-picture.js after a write in an editor's window,
// never here). Plain shapes and small kept pictures only: no blur, no filter, no live frame (F8). The list
// view keeps its small icon. Data only, so check-folder-card-node.mjs reads it in Node; dashboard.js draws it.

/** A kept picture as the listing gives it (dev-server.mjs card(): `picture` is `<stamp>.<ext>` in either form of the kept name,
 *  and `pictureSize` is [w, h], the first frame's own size, left out for the first form). */
export const PICTURE = /^[a-f0-9]{16}\.(webp|png)$/;
/** A kept picture's size (the plan's 528 × 400, fitted whole and centred in it, C25). */
export const PICTURE_W = 528, PICTURE_H = 400;
/** The shape of a sheet with no picture, as ux's plain sheet (44 × 80). */
export const PLAIN_RATIO = 0.55;

/** A box of w × h fitted whole and centred in W × H (C25): { x, y, w, h }. card-picture.js draws with it; a sheet is cut by it. */
export function fitIn(w, h, W = PICTURE_W, H = PICTURE_H) {
  const k = Math.min(W / w, H / h), dw = w * k, dh = h * k;
  return { x: (W - dw) / 2, y: (H - dh) / 2, w: dw, h: dh };
}

/** What a folder holds and shows (ux, 2026-12-26): the files counted as the card counted them before, those in its subfolders
 *  included (all: dashboard.js's countIn), and how many of them can't be opened; its own subfolders, not deeper ones; the sheets,
 *  from its own files only (its latest three, the newest first; a file that can't be opened has a plain sheet with “!”, one with no
 *  kept picture a plain sheet; size: its pictureSize, or null); and, only when it has no files of its own, how many small folders
 *  to draw (2 at most). */
export function folderShows(files, subs, all = files) {
  const time = (f) => (typeof f.editedAt === "string" ? f.editedAt : "");
  const latest = [...files].sort((a, b) => time(b).localeCompare(time(a))).slice(0, 3);
  const sizeOf = (f) => (Array.isArray(f.pictureSize) && f.pictureSize.length === 2 && f.pictureSize.every((v) => Number.isFinite(v) && v > 0) ? [f.pictureSize[0], f.pictureSize[1]] : null);
  return {
    files: all.length, folders: subs.length, cant: all.filter((f) => f.state).length,
    sheets: latest.map((f) => { const picture = !f.state && typeof f.picture === "string" && PICTURE.test(f.picture) ? f.picture : null; return { name: f.name, cant: !!f.state, picture, size: picture ? sizeOf(f) : null }; }),
    minis: files.length ? 0 : Math.min(2, subs.length),
  };
}

/** The card's sub line, as parts: “{n} files · {m} folders”, each dropped at zero (W3), “Empty” when it holds neither; then “{k}
 *  can’t be opened” (warn: drawn in --proto) and “view only”. */
export function folderLine({ files, folders, cant }, readOnly = false) {
  const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;
  return [
    ...(files ? [{ text: n(files, "file", "files") }] : []),
    ...(folders ? [{ text: n(folders, "folder", "folders") }] : []),
    ...(!files && !folders ? [{ text: "Empty" }] : []),
    ...(cant ? [{ text: `${cant} can’t be opened`, warn: true }] : []),
    ...(readOnly ? [{ text: "view only" }] : []),
  ];
}

/** Where each sheet sits, in paint order (the latest last, so in front): side (its middle out from the box's, in 0.7 of its own
 *  width; − left), r (degrees), s (scale of its fitted size) and back (how much lower, in 12 px). As ux's approved drawing: one
 *  file upright in the middle; two files both turned, the one behind at −6° and the latest at +4° (40 and 44 px wide, their middles
 *  18 px left and 16 px right, the one behind 3 px lower: ux, 2026-12-26); three or more, the latest upright in the middle and the
 *  next two behind it at −8° and +8°, at 0.87 of its size and 0.7 of their width out (38 of 44 px, 27 px). */
export function sheetPlaces(n) {
  const front = { side: 0, r: 0, s: 1, back: 0 }, left = { side: -1, r: -8, s: 0.87, back: 1 }, right = { side: 1, r: 8, s: 0.87, back: 1 };
  if (n === 2) return [{ side: -0.64, r: -6, s: 0.91, back: 0.42 }, { side: 0.52, r: 4, s: 1, back: 0 }];
  return n >= 3 ? [left, right, front] : n === 1 ? [front] : [];
}

/** How wide a sheet may be, as a share of (40 % of the fold − 4 px), so that its turned box, corners included, stays inside the back
 *  (80 % of the fold, centred) with 4 px clear on each side (ux, 2026-12-26): its middle is 0.7 × |side| × w out and its turned half
 *  width is (w·cos r + (w ÷ a)·sin r) ÷ 2, so w ≤ (40 % − 4 px) ÷ (0.7·|side| + (cos r + sin r ÷ a) ÷ 2). styles.css takes it as --k;
 *  the sheet only shrinks, in its own shape (C25). */
export function sheetFit(place, a) {
  const t = (Math.abs(place.r) * Math.PI) / 180;
  return 1 / (0.7 * Math.abs(place.side) + (Math.cos(t) + Math.sin(t) / a) / 2);
}

/** The address of a file's kept picture: the listing's own name, cached for good by it (the plan, section 3). */
export const pictureAddress = (ref, picture) => `/api/flow/card-picture?flow=${encodeURIComponent(ref)}&v=${encodeURIComponent(picture)}`;

/** A sheet's shape and its picture's place in it. The kept picture is always 528 × 400 with the first frame fitted inside it, so
 *  its own size can't give the shape: the frame's size does (pictureSize, ux, 2026-12-26). With none (the first form of the kept
 *  name) the sheet is the picture's own 528 × 400, shown whole. → { a: width ÷ height, img: the image's box in the sheet, in % of
 *  the sheet, so the fitted frame fills it exactly }. Never a scan of the picture's pixels. */
export function sheetShape(size) {
  const pc = (v) => `${Math.round(v * 10000) / 100}%`, [w, h] = Array.isArray(size) ? size : [];
  if (!(w > 0 && h > 0)) return { a: PICTURE_W / PICTURE_H, img: { width: "100%", height: "100%", left: "0%", top: "0%" } };
  const at = fitIn(w, h);
  return { a: w / h, img: { width: pc(PICTURE_W / at.w), height: pc(PICTURE_H / at.h), left: pc(-at.x / at.w), top: pc(-at.y / at.h) } };
}

/** The observer that starts a folder's sheet pictures 200 px before they come into view. Its root is the dashboard's scrolling
 *  main, `main`: with the window as root, `.dash-main` clips a card below its fold before the margin is reached, so nothing
 *  loaded until the card was on screen (seen 2026-12-26, check-folder-cards L, both engines). `kept` is the observer made for the
 *  main shown before: kept while it is the same element, else let go (a view opened anew makes a new main). `make(options)`
 *  gives a new observer. */
export function nearIn(main, kept, make) {
  if (kept && kept.root === main) return kept;
  kept?.disconnect();
  return make({ root: main, rootMargin: "200px" });
}

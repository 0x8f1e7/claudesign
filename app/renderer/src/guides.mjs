// Guides and live numbers while an Absolute layer moves or is resized. Its edges and its middle snap to its parent's and to those of the layers beside it, each axis alone, and a red
// line shows only while two of them truly meet. Boxes in, numbers out, in the frame's px: no page here. app.js asks the frame (measure)
// and canvas.js draws (draw); app/check-guides-node.mjs runs it.
import { unionOf } from "./move.js";

const SNAP = 5; // px on the screen
const MANY = 100; // neighbours; past it only those in view count
const HOLDS = 0.05; // px: a browser measures in 1/64, and this can't be seen at any zoom
const EVEN = 1e-6; // two distances are the same
const AXIS = { x: ["x", "width", "y", "height"], y: ["y", "height", "x", "width"] };

const isBox = (b) => !!b && [b.x, b.y, b.width, b.height].every(Number.isFinite);
const two = (n) => Math.round(n * 100) / 100 || 0; // as the size tag's

/** Where a box's start, middle and end are along an axis; only: "start" or "end", the one edge that moves (a resize), null none. */
export function pointsOf(box, axis, only) {
  const [at, size] = AXIS[axis], start = box[at], end = start + box[size];
  return only === undefined ? [start, (start + end) / 2, end] : only === "start" ? [start] : only === "end" ? [end] : [];
}
/** What a layer is lined up to: { parent, beside }. parent: its box, null when it isn't known; beside: the layers beside it that have a
 *  box; past 100 only those that touch view, the part of the screen that is seen. */
export function aroundOf({ parent = null, beside = [], view = null } = {}) {
  const drawn = beside.filter((b) => isBox(b) && b.width > 0 && b.height > 0);
  const seen = (b) => b.x < view.x + view.width && b.x + b.width > view.x && b.y < view.y + view.height && b.y + b.height > view.y;
  return { parent: isBox(parent) ? parent : null, beside: drawn.length > MANY && isBox(view) ? drawn.filter(seen) : drawn };
}
const boxesOf = (around) => (around ? [...(around.parent ? [around.parent] : []), ...around.beside] : []);

/** The travel along one axis, snapped. points: where the layer's edges and middle are before it moves; d: the hand's travel; z: the zoom;
 *  within: the least and the most it may travel. The nearest within 5 px on the screen, the parent's where two are as near; whole px, a
 *  half to the one on the hand's side. Nothing near: d as it is. */
export function snapTravel(points, d, axis, around, z = 1, within = [-Infinity, Infinity]) {
  let best = null;
  for (const box of boxesOf(around)) for (const t of pointsOf(box, axis)) for (const p of points) { // the parent first: a neighbour must be nearer to win
    const to = t - p, far = Math.abs(to - d);
    if (far * z > SNAP + EVEN || (best && far >= best.far - EVEN)) continue;
    const low = Math.floor(to), whole = Math.abs(to - low - 0.5) < EVEN ? (to > d ? low : low + 1) : Math.round(to);
    if (whole >= within[0] && whole <= within[1]) best = { far, whole };
  }
  return best ? best.whole || 0 : d;
}
/** The lines that hold for a box where it is: [x1, y1, x2, y2], each over the box and every box it meets there, from the first to the last.
 *  axes: those looked at; edges: as pointsOf's only, for each axis. */
export function linesOf(box, around, { axes = ["x", "y"], edges = null } = {}) {
  return axes.flatMap((axis) => {
    const [, , at, size] = AXIS[axis];
    return pointsOf(box, axis, edges ? edges[axis] ?? null : undefined).flatMap((p) => {
      const met = boxesOf(around).filter((b) => pointsOf(b, axis).some((t) => Math.abs(t - p) <= HOLDS));
      if (!met.length) return [];
      const all = [box, ...met], from = Math.min(...all.map((b) => b[at])), to = Math.max(...all.map((b) => b[at] + b[size]));
      return [axis === "x" ? [p, from, p, to] : [from, p, to, p]];
    });
  }).filter((l, i, list) => list.findIndex((k) => k.every((n, j) => n === l[j])) === i); // a box with no width has its three on one place
}
export const placeWords = (x, y) => `X ${two(x)}, Y ${two(y)}`;
export const sizeWords = (box) => `${two(box.width)} × ${two(box.height)}`;

/** A layer's box before a move, put where whole px puts it: move.js writes the side that holds it in whole px, so one at 10.4 is written
 *  at 10 and more. plan: its freePlan; none, it is taken to be on whole px. */
export function landed(box, plan) {
  const off = (p) => {
    if (!p) return 0;
    const by = { start: Math.round(p.base.start) - p.base.start, end: p.base.end - Math.round(p.base.end), center: Math.round(p.base.center) - p.base.center };
    return by[p.how] ?? by.start; // held by both sides, the near one is whole and the far one goes with it: a move writes no size
  };
  return { ...box, x: box.x + off(plan?.h), y: box.y + off(plan?.v) };
}
/** A box whose edges moved by so much: every one of them (a move), or the one that edges names on each axis. */
function movedBox(box, x, y, edges) {
  if (!edges) return { ...box, x: box.x + x, y: box.y + y };
  const by = (at, size, d, edge) => (edge === "start" ? { [at]: box[at] + d, [size]: box[size] - d } : edge === "end" ? { [size]: box[size] + d } : {});
  return { ...box, ...by("x", "width", x, edges.x), ...by("y", "height", y, edges.y) };
}
/** A box to be resized, its size in whole px, the edge that stays where it is: a size is written whole. */
function wholeSize(box, edges) {
  const w = Math.round(box.width), h = Math.round(box.height);
  return { x: edges.x === "start" ? box.x + box.width - w : box.x, y: edges.y === "start" ? box.y + box.height - h : box.y, width: edges.x ? w : box.width, height: edges.y ? h : box.height };
}

/** guidesFor, for a page. host: measure({ item, els }) → { parent, beside, view } in the frame's px, or its promise, null when it can't say (a
 *  parent turned or scaled): asked once, at the start, never by at; draw({ item, lines, tag } or null) keeps what the canvas draws over
 *  the frame, told only when it changes.
 *
 *  guidesFor({ item, els, rects, plans, looks, edges }) answers at once. rects: the layers' boxes at the start; plans, looks: how each is placed
 *  (freePlan) and what its frame says of it (inspectOf), so the lines and the numbers are of what is written; edges: { x, y }, "start" or
 *  "end", the edge a resize moves on each axis, none for a move.
 *  at(x, y, { shift, free, out, z, within }) → [x, y], numbers only: nothing is written and no frame is asked. The same question as the
 *  last has the same answer, so what is written at the release is what was drawn, whatever was measured meanwhile.
 *  end(): the lines and the numbers go. */
export const guides = (host) => ({ item, els = [], rects = [], plans = null, looks = null, edges = null }) => {
  const first = rects.every(isBox) ? unionOf(rects) : null, known = !!first;
  const base = !known ? null : edges ? wholeSize(first, edges) : unionOf(rects.map((r, i) => landed(r, plans?.[i])));
  let around = null, last = null, shown = "null", over = false;
  // An answer that comes late is only kept: the next move sees it. None, or a frame that fails: no guides, and the drag goes on.
  if (known) new Promise((r) => r(host.measure({ item, els }))).then((got) => { if (got) around = aroundOf(got); }).catch(() => {});
  const tell = (now) => { const is = JSON.stringify(now && [now.lines, now.tag]); if (is !== shown) { shown = is; host.draw(now); } };
  /** X and Y as the panel has them, from the parent's inner edge; none for several layers, or while the parent isn't known. */
  const place = (box) => {
    if (rects.length > 1) return null;
    const from = looks?.[0] ? { x: first.x - looks[0].x, y: first.y - looks[0].y } : around?.parent;
    return from ? placeWords(box.x - from.x, box.y - from.y) : null;
  };
  return {
    at(x, y, { shift = false, free = false, out = false, z = 1, within = {} } = {}) {
      const asked = JSON.stringify([x, y, !!shift, !!free, !!out, z, within.x, within.y]);
      if (last?.asked === asked) return [...last.to];
      let to = [x, y];
      if (known && !over) {
        if (out) tell(null);
        else {
          // ⇧ keeps a move to one axis, the one with no travel; with neither begun there is none to snap. In a resize it ties both.
          const loose = free || (edges && shift) ? [] : shift ? (x ? ["x"] : y ? ["y"] : []) : ["x", "y"];
          const go = (axis, d) => (loose.includes(axis) ? snapTravel(pointsOf(base, axis, edges ? edges[axis] ?? null : undefined), d, axis, around, z, within[axis]) : d);
          to = [go("x", x), go("y", y)];
          const box = to[0] || to[1] ? movedBox(base, ...to, edges) : first; // back where it began, nothing is written
          tell({ item, lines: linesOf(box, around, { axes: loose, edges }), tag: edges ? sizeWords(box) : place(box) });
        }
      }
      last = { asked, to };
      return [...to];
    },
    end() { over = true; tell(null); },
  };
};

// Getting around the canvas: what is zoomed to, the lines from a
// layer to what holds it, the next screen, and a typed zoom. No page here: canvas.js draws and moves the view, app.js asks the frames;
// app/check-getting-around-node.mjs runs it. A box is { x, y, w, h } on the canvas.
import { typedNumber } from "./number-sum.mjs";

/** The box round them all; null for none. */
export function boxRound(boxes) {
  if (!boxes.length) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** From each edge of a layer to the same edge of what holds it, [x1, y1, x2, y2] through the layer's middle: left, right, top, bottom.
 *  A layer that sticks out of its holder has the line too, on the other side of that edge. */
export function edgeLines(A, P) {
  const cx = A.x + A.w / 2, cy = A.y + A.h / 2;
  return [[P.x, cy, A.x, cy], [A.x + A.w, cy, P.x + P.w, cy], [cx, P.y, cx, A.y], [cx, A.y + A.h, cx, P.y + P.h]];
}

/** The one after `at` in a list (dir 1) or before it (-1), round from the last to the first; with `at` not in it, the first or the last. */
export function nextOf(list, at, dir) {
  const i = list.indexOf(at);
  return i < 0 ? list.at(dir > 0 ? 0 : -1) : list[(i + dir + list.length) % list.length];
}

/** A zoom as typed over the level shown (“33%”): { z }, a factor, its limits the canvas's own; { same } when it is empty or the level
 *  itself, so a view at 33.4% stays as it is (V11); { why: "number" } when it is no number, or one with another unit. */
export function typedZoom(text, shown) {
  const t = String(text ?? "").trim(), n = typedNumber(t);
  if (!t) return { same: true };
  if (!n || !["", "%"].includes(n.unit)) return { why: "number" };
  return n.n === typedNumber(shown)?.n ? { same: true } : { z: n.n / 100 };
}

/** The selected layer's box and that of what holds it, for the canvas to draw: read from its frame when they are asked for, and again
 *  when the layer is measured again (a move, a drag). Until the new ones are in, the last ones of the same layer stand.
 *  host: now() the selection when its distances may be shown, else null; read(sel) → { item, el, box, holder } or null; draw(). */
export function aroundLayer(host) {
  let last = null, asked = null, n = 0, shown = 0; // n: the questions asked, in order; shown: the one last is from
  const got = (mine, boxes) => {
    if (asked?.sel.el !== mine.sel.el || asked.sel.item !== mine.sel.item) return; // another layer by now
    if (!boxes && asked !== mine) return; // a later one was asked: its answer counts
    if (!boxes) asked = null; // no answer: asked again at the next drawing
    if (!boxes && !last) return;
    if (mine.n < shown) return; // answered after a later one: where the layer was, not where it is
    shown = mine.n; last = boxes; host.draw();
  };
  return () => {
    const sel = host.now();
    if (!sel) return null;
    if (asked?.sel !== sel || asked.rect !== sel.rect) {
      const mine = (asked = { sel, rect: sel.rect, n: ++n });
      host.read(sel).then((boxes) => got(mine, boxes), () => got(mine, null));
    }
    return last?.el === sel.el && last.item === sel.item ? last : null;
  };
}

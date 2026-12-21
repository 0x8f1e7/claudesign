// Where a prototype arrow between two frames runs (canvas-arrow-end-and-instance-outline-ux.md §1; owner, 2026-12-21, “the
// prototype arrow should point to the center of the ending frame layer …”). Pure geometry, in the stage's pixels: canvas.js
// draws what it returns, and the relink drag line to a frame takes the same route. Boxes are { l, t, r, b }.

/** The diagonal (§1.1, owner question Q1, answer pending): a frame both below (or above) and right (or left) of the start
 *  frame ends on the axis with the larger gap; a tie goes vertical. true: the top or bottom edge. */
export const diagonalVertical = (S, T) => Math.max(T.t - S.b, S.t - T.b) >= Math.max(T.l - S.r, S.l - T.r);

/** The side of the end frame T an arrow from the start frame S ends on (§1.1): "top", "bottom", "left", "right", or "centre"
 *  when the two overlap on both axes. Decided frame to frame, whatever the hotspot. */
export function endSide(S, T) {
  const below = T.t >= S.b, above = T.b <= S.t, right = T.l >= S.r, left = T.r <= S.l;
  const vertical = below || above, across = right || left;
  if (vertical && across) return diagonalVertical(S, T) ? (below ? "top" : "bottom") : right ? "left" : "right";
  if (vertical) return below ? "top" : "bottom";
  if (across) return right ? "left" : "right";
  return "centre";
}

// Each side: its inward normal (into the frame), the point on it (its middle), and the start's side that faces it (§1.2).
const SIDES = {
  top: { n: [0, 1], at: (B) => [(B.l + B.r) / 2, B.t], from: "bottom" },
  bottom: { n: [0, -1], at: (B) => [(B.l + B.r) / 2, B.b], from: "top" },
  left: { n: [1, 0], at: (B) => [B.l, (B.t + B.b) / 2], from: "right" },
  right: { n: [-1, 0], at: (B) => [B.r, (B.t + B.b) / 2], from: "left" },
};
const OUT = { bottom: [0, 1], top: [0, -1], right: [1, 0], left: [-1, 0] };
const startAt = (H, side) => (side === "bottom" ? [(H.l + H.r) / 2, H.b] : side === "top" ? [(H.l + H.r) / 2, H.t] : side === "left" ? [H.l, (H.t + H.b) / 2] : [H.r, (H.t + H.b) / 2]);
const reach = (gap) => Math.max(12, Math.min(gap, 40), gap / 2); // today's k (§1.3, coordinator 2026-12-21): up to 40, then half the gap, so long arrows curve as before

/** One arrow from the start frame S (its hotspot H, or S itself before the frame is measured; tiny: H under 4 px a side, so it
 *  starts at its centre) to the end frame T. self: a link to its own frame. z: the zoom (the loop's reach).
 *  → { side, P: the cubic Bézier [start, c1, c2, the head's base], head: { x, y, ux, uy } (the tip and its direction) }. */
export function arrowRoute(S, T, H, { tiny = false, self = false, z = 1 } = {}) {
  const centre = [(H.l + H.r) / 2, (H.t + H.b) / 2];
  if (self) {
    // A link to its own frame keeps its loop (§1.4, a named departure): from the hotspot's right middle, back 24 px below on the
    // frame's right edge (above, near the bottom), the head pointing left.
    const sx = tiny ? centre[0] : H.r, sy = centre[1], ex = T.r, ey = sy + 24 > T.b - 12 ? sy - 24 : sy + 24, bx = ex + 8;
    const k = Math.max(24, Math.min(60, 120 * z)) + Math.max(0, sx - bx);
    return { side: "self", P: [[sx, sy], [sx + k, sy], [bx + k, ey], [bx, ey]], head: { x: ex, y: ey, ux: -1, uy: 0 } };
  }
  const side = endSide(S, T);
  if (side === "centre") {
    // Overlapping frames: from the hotspot's right middle to T's centre, the head along the curve's last tangent.
    const s = tiny ? centre : startAt(H, "right"), e = [(T.l + T.r) / 2, (T.t + T.b) / 2];
    const len = Math.hypot(e[0] - s[0], e[1] - s[1]) || 1, ux = (e[0] - s[0]) / len, uy = (e[1] - s[1]) / len, base = [e[0] - ux * 8, e[1] - uy * 8], k = reach(len);
    return { side, P: [s, [s[0] + k, s[1]], [base[0] - ux * k, base[1] - uy * k], base], head: { x: e[0], y: e[1], ux, uy } };
  }
  const { n, at, from } = SIDES[side], o = OUT[from], e = at(T), s = tiny ? centre : startAt(H, from), base = [e[0] - n[0] * 8, e[1] - n[1] * 8];
  const k = reach(Math.abs(n[0] ? base[0] - s[0] : base[1] - s[1])); // the gap on the normal's axis
  return { side, P: [s, [s[0] + o[0] * k, s[1] + o[1] * k], [base[0] - n[0] * k, base[1] - n[1] * k], base], head: { x: e[0], y: e[1], ux: n[0], uy: n[1] } };
}

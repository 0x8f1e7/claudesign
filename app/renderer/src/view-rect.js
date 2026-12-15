// Where a box of Baker's interface is, in the window's pixels.
//
// The interface is scaled with CSS zoom (styles.css, --ui). Engines disagree on what getBoundingClientRect says of a box
// inside a zoomed one: current ones give the window's pixels; older WebKit (Safari 17, the app on macOS 14) gives them
// divided by the zoom, so a menu placed from it lands short of its field, the more so the farther the field is from the
// window's corner (seen 2026-12-03 on a colleague's Mac). Which of the two this engine does is measured, not assumed: a
// box of 100px is put where the element is and its width read back. On an engine that already gives the window's
// pixels nothing changes.

/** The zoom an element is drawn at: its own and its ancestors', multiplied. */
export const zoomOf = (el) => { let z = 1; for (let e = el; e && e.nodeType === 1; e = e.parentElement) z *= parseFloat(getComputedStyle(e).zoom) || 1; return z; };
const measured = new Map(); // zoom → what to multiply this engine's rects by

function factor(el) {
  const z = zoomOf(el);
  if (Math.abs(z - 1) < 1e-3) return 1;
  const key = z.toFixed(4);
  if (measured.has(key)) return measured.get(key);
  let host = el; // a box that can hold the probe and has the element's zoom: the element, or the nearest that can
  while (host.parentElement && (/^(input|select|textarea|img|button|svg|canvas|iframe|video|br|hr)$/i.test(host.localName) || Math.abs(zoomOf(host) - z) > 1e-3)) host = host.parentElement;
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;left:0;top:0;width:100px;height:1px;visibility:hidden;pointer-events:none;zoom:1";
  host.append(probe);
  const reported = probe.getBoundingClientRect().width / 100;
  probe.remove();
  if (!(reported > 0)) return 1; // not laid out (hidden): nothing to learn now, and nothing kept, so the next measure is real
  const f = z / reported;
  measured.set(key, Math.abs(f - 1) < 0.02 ? 1 : f);
  return measured.get(key);
}

/** getBoundingClientRect, in the window's pixels whatever the engine. */
export function viewRect(el) {
  const r = el.getBoundingClientRect(), f = factor(el);
  if (f === 1) return r;
  return { left: r.left * f, top: r.top * f, right: r.right * f, bottom: r.bottom * f, width: r.width * f, height: r.height * f, x: r.x * f, y: r.y * f };
}

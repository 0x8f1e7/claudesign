// The app's page to the web. The page connects to its own address (dev-server.mjs), so where the browser needs it a press on a
// link to another site goes through /go, which goes on to the address. The link itself keeps its real address: what a person
// copies, drags or reads in the status bar is the site's.
import { isBaker } from "./own-address.mjs";

/** Whether this browser needs /go. */
export const heldToItself = (agent = navigator.userAgent) => +(/Chrom(?:e|ium)\/(\d+)/.exec(agent)?.[1] || 0) >= 152;

/** Where a press on an address goes: through /go for another site in such a browser, else where it says. */
export function wayOut(address, here = location, agent = navigator.userAgent) {
  return /^https?:/i.test(address) && heldToItself(agent) && !isBaker(address, here) ? `${here.origin}/go#${encodeURIComponent(address)}` : address;
}

/** Every link of the page, however it is pressed (a plain press, ⌘, ⇧, the middle button, Enter, or a script's click): its address
 *  is /go's while the browser follows it, and its own again right after. */
export function linksOut(root = window) {
  const press = (e) => {
    if (e.button === 2) return;
    const a = e.composedPath().find((n) => n.localName === "a" && n.hasAttribute("href"));
    const to = a && wayOut(a.href);
    if (!a || to === a.href) return;
    const own = a.getAttribute("href");
    a.setAttribute("href", to);
    setTimeout(() => { if (a.getAttribute("href") === to) a.setAttribute("href", own); }, 0);
  };
  for (const kind of ["click", "auxclick"]) root.addEventListener(kind, press, true);
}

// Whether a web address is the app's own: for a text's links (reading.js) and the way out to the web (/go, dev-server.mjs).

/** Whether a web address is the app's own. Whole in itself: /go writes this function into its page as it stands here. */
export function isBaker(address, here = location) {
  let to; try { to = new URL(address); } catch { return true; }
  const host = to.hostname.toLowerCase().replace(/\.$/, ""), port = (u) => u.port || (u.protocol === "https:" ? "443" : "80");
  if (port(to) !== port(here)) return host === here.hostname.toLowerCase() && !to.port && !here.port; // the shared address over http, sent on to https
  return host === here.hostname.toLowerCase() || /(?:^|\.)localhost$/.test(host) || /^(?:127(?:\.\d+){3}|0\.0\.0\.0)$/.test(host) || /^\[(?:::1?|::ffff:(?:7f[0-9a-f]{2}:[0-9a-f]{1,4}|0:0))\]$/.test(host);
}

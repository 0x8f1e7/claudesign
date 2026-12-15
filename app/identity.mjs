// Who is asking. Baker has no login page of its own: on a shared server it sits behind the
// company's access proxy, which signs people in and adds a signed statement of who they are to
// every request. Baker verifies that statement itself, on every request, because a request that
// reaches the server some other way would carry no such statement, or a forged one.
//
//   BAKER_AUTH=none         (default) one person on their own computer. The server then only
//                           listens on this machine; it refuses to start on any other address.
//   BAKER_AUTH=cloudflare   Cloudflare Access. BAKER_CF_TEAM=https://<team>.cloudflareaccess.com
//                           BAKER_CF_AUD=<the application's AUD tag>
//   BAKER_AUTH=iap          Google Identity-Aware Proxy. BAKER_IAP_AUD=/projects/<number>/…
//                           (the audience of the backend, as Google's signed-headers page gives it)
//   BAKER_ADMINS            emails, comma-separated: who may change design systems and models.
//   BAKER_EMAIL_DOMAINS     optional, comma-separated: only emails at these domains are let in.
//
// There is no other way in: no test user, no header that is trusted unsigned, no switch that
// turns the check off while the server listens beyond this machine.

import crypto from "node:crypto";

const SKEW = 30; // seconds a clock may be off by, as Google's page allows
const IAP_KEYS = "https://www.gstatic.com/iap/verify/public_key-jwk", IAP_ISSUER = "https://cloud.google.com/iap";
const isLoopback = (url) => ["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname);
const list = (v) => String(v || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

/** The settings, read once and checked: a server that is set up wrongly does not start. */
export function authConfig(env = process.env) {
  const mode = env.BAKER_AUTH || "none";
  const base = { mode, admins: new Set(list(env.BAKER_ADMINS)), domains: list(env.BAKER_EMAIL_DOMAINS) };
  if (mode === "none") return base;
  // A key address must be https; plain http only on this machine (where a check's stand-in answers).
  const address = (v, what) => { let u; try { u = new URL(v); } catch { throw new Error(`${what} is not an address`); } if (u.protocol !== "https:" && !(u.protocol === "http:" && isLoopback(v))) throw new Error(`${what} must be https`); return u.href.replace(/\/+$/, ""); };
  if (mode === "cloudflare") {
    const team = address(env.BAKER_CF_TEAM, "BAKER_CF_TEAM"), aud = env.BAKER_CF_AUD;
    if (!aud) throw new Error("BAKER_CF_AUD (the application's AUD tag) is not set");
    return { ...base, header: "cf-access-jwt-assertion", alg: "RS256", keys: `${team}/cdn-cgi/access/certs`, issuer: team, audience: aud };
  }
  if (mode === "iap") {
    const aud = env.BAKER_IAP_AUD;
    if (!aud || !aud.startsWith("/projects/")) throw new Error("BAKER_IAP_AUD (the backend's audience, /projects/…) is not set");
    const keys = env.BAKER_IAP_KEYS ? address(env.BAKER_IAP_KEYS, "BAKER_IAP_KEYS") : IAP_KEYS;
    if (keys !== IAP_KEYS && !isLoopback(keys)) throw new Error("BAKER_IAP_KEYS can only name Google's own key address");
    return { ...base, header: "x-goog-iap-jwt-assertion", alg: "ES256", keys, issuer: IAP_ISSUER, audience: aud };
  }
  throw new Error(`BAKER_AUTH is "${mode}": it can be none, cloudflare or iap`);
}

// The proxy's public keys, kept for a while. A key id that is not among them is looked for once
// more (keys rotate), but not on every request: a flood of forged tokens must not become a flood of fetches.
let cache = null; // { url, at, keys: Map(kid → KeyObject) }
async function keysOf(url, fresh) {
  if (cache && cache.url === url && !fresh && Date.now() - cache.at < 10 * 60 * 1000) return cache.keys;
  if (cache && cache.url === url && fresh && Date.now() - cache.at < 30 * 1000) return cache.keys;
  const res = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error("keys");
  const keys = new Map();
  for (const jwk of (await res.json()).keys || []) {
    try { if (typeof jwk.kid === "string") keys.set(jwk.kid, crypto.createPublicKey({ key: jwk, format: "jwk" })); } catch {}
  }
  cache = { url, at: Date.now(), keys };
  return keys;
}

/** The claims of a statement that holds: signed by one of the proxy's keys with the one algorithm expected, for this application, now. Null otherwise. */
async function verified(token, c) {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 3 || token.length > 8192) return null;
  let head, claims;
  try { head = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")); claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); } catch { return null; }
  if (!head || head.alg !== c.alg || typeof head.kid !== "string" || !claims || typeof claims !== "object") return null; // the algorithm is Baker's choice, never the token's
  let key;
  try { key = (await keysOf(c.keys, false)).get(head.kid) || (await keysOf(c.keys, true)).get(head.kid); } catch { return null; }
  if (!key) return null;
  const data = Buffer.from(`${parts[0]}.${parts[1]}`), sig = Buffer.from(parts[2], "base64url");
  let ok = false;
  try {
    ok = c.alg === "RS256" ? key.asymmetricKeyType === "rsa" && crypto.verify("sha256", data, key, sig)
      : key.asymmetricKeyType === "ec" && crypto.verify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, sig); // a JWT carries an ES256 signature as r and s, side by side
  } catch { return null; }
  const now = Date.now() / 1000, aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!ok || claims.iss !== c.issuer || !aud.includes(c.audience)) return null;
  if (typeof claims.exp !== "number" || claims.exp < now - SKEW) return null;
  if (typeof claims.nbf === "number" && claims.nbf > now + SKEW) return null;
  if (typeof claims.iat === "number" && claims.iat > now + SKEW) return null;
  return claims;
}

/** Who a request comes from: { email, name, admin, local }. Null when it cannot be told: the request is then refused.
 *  With BAKER_AUTH=none it is the one person at this machine, who may do everything. */
export async function identify(req, c) {
  if (c.mode === "none") return { email: "", name: "", admin: true, local: true };
  const claims = await verified(req.headers[c.header], c);
  const email = claims && typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  // A person has an email. A statement without one (a service's token) is not a person Baker can give a role to.
  if (!/^[^\s@<>"']{1,100}@[a-z0-9.-]{1,150}$/.test(email)) return null;
  if (c.domains.length && !c.domains.includes(email.split("@")[1])) return null;
  const name = typeof claims.name === "string" ? claims.name.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 80) : "";
  return { email, name, admin: c.admins.has(email), local: false };
}

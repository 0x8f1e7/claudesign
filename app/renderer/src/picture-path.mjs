// A file's own picture named relative, assets/<name> or ./assets/<name> (as a model or a paste may write it), is the picture the
// canvas draws at /_asset/<name> (Canvas, 2026-12-21, option (a); pictures.mjs reads it the same way for ⌘E and a save). One rule
// for the page and the server: pictures.mjs takes the name's form from here.
// In a frame a bare address resolves against Baker's <base> (the root), where /assets/ is no route, so it would draw nothing.
// - A model's answer is rewritten at entry (vet), so what is saved names /_asset/<name>.
// - A saved screen is never rewritten by opening it (C8): its frame's copy alone is (frameMarkup), so it draws and nothing is written.
// Only the whole address, with nothing of an address before it (../assets/, /assets/, a path or a host stays as written: it leaves
// the file's folder or names something else), and only a name of the store's form. Pure: no I/O.

/** A stored picture's name: <slug>-<16 hex>.<kind>, flat (pictures.mjs, PICTURE_NAME). */
export const PICTURE_NAME_SOURCE = String.raw`[a-z0-9]+(?:-[a-z0-9]+)*-[a-f0-9]{16}\.(?:png|jpg|gif|webp|svg)`;
const BARE = new RegExp(String.raw`(?<![\w.~:/%-])(?:\./)?assets/(${PICTURE_NAME_SOURCE})(?![a-z0-9.-])`, "g");

/** text with each bare assets/<name> and ./assets/<name> as /_asset/<name>; the same string when there is none. */
export const bareToAsset = (text) => { const s = String(text); return s.includes("assets/") ? s.replace(BARE, "/_asset/$1") : s; };

/** Each attribute value under root (an element, a fragment or a document; root itself too) and each <style>'s text, with its bare
 *  addresses as /_asset/<name>. Only what changes is set. → how many attributes and styles changed. */
export function assetPaths(root) {
  if (!root) return 0;
  let n = 0;
  const els = [...(root.nodeType === 1 ? [root] : []), ...root.querySelectorAll("*")];
  for (const el of els) {
    for (const { name, value } of [...el.attributes]) {
      if (!value.includes("assets/")) continue;
      const to = bareToAsset(value);
      if (to !== value) { el.setAttribute(name, to); n++; }
    }
    if (el.localName === "style" && el.textContent.includes("assets/")) {
      const to = bareToAsset(el.textContent);
      if (to !== el.textContent) { el.textContent = to; n++; }
    }
  }
  return n;
}

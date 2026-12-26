// The plain profile: no design system. Screens are ordinary HTML and CSS, every element is a
// layer, and nothing is assumed about class names, components, themes or language. It is the
// proof that Baker itself knows no design system: whatever works here works without one.
//
// A profile is an object with:
//   id, name
//   client      what the viewer needs, as plain data (devices, themes, layer rule, file shell, property schemas…)
//   resolve     (pathname) → a file path, { body, type }, or null: the URLs its screens load
//   info        () → { release, components: [{ name, rootClass, starter }], tokens }
//   assets      () → { icons, images, missing }
//   kit         () → { css, js, strip }: what an export inlines, and the tag it replaces
//   inlineAsset (url) → a data URI for an asset URL found in a screen, or null
//   assetUrl    a RegExp (global) matching asset URLs in markup
//   promptRules text added to Baker's neutral editing instructions
//   references  (html, instruction) → { text, components }: material for a prompt
//   critics     { name: (args) → { system, input } }, or {} for Baker's own reviewer (neutral.mjs)
//   brief, build   (args) → { system, input }, or null for Baker's own (neutral.mjs)
// Every design system is a folder (folder.mjs); this one is the only profile in code.

const SHELL = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title></title>
</head>
<body style="margin:0">
<main></main>
</body>
</html>`;

const PROMPT_RULES = `These screens are plain HTML with no design system behind them.
- Write clean, semantic HTML. The screen has no stylesheet of its own: put styles in a <style> element inside the screen's root element, or inline.
- Set the look yourself, from the request, any attachment and the screens and components already in the file, and keep it the same on every screen of the file.
- Draw icons as inline SVG; a photo or logo you were not given is a labelled placeholder box.
- Design for the screen size given in the request.
- Write copy in the language of the instruction.`;

export const plainProfile = {
  id: "plain",
  name: "Plain HTML (no design system)",
  client: {
    // The screen sizes a file in this profile can be designed for; the first is the default.
    devices: [
      { id: "phone", name: "Phone", width: 390, height: 844, rootStyle: {} },
      { id: "tablet", name: "Tablet", width: 768, height: 1024, rootStyle: {} },
      { id: "desktop", name: "Desktop", width: 1440, height: 900, rootStyle: {} },
    ],
    themes: null,
    layers: { all: true },
    standIn: null,
    shell: SHELL,
    rootSelector: null,
    dropLinks: [],
    fontCss: null,
    measure: null,
    schemas: [],
    critics: [],
    brief: false,
  },
  resolve: async () => null,
  info: async () => ({ release: null, components: [], tokens: [] }), // no design system, so no tokens
  assets: async () => ({ icons: [], images: [], missing: { icons: 0, images: 0 } }),
  assetUrl: null,
  inlineAsset: async () => null,
  kit: async () => ({ css: "", js: "", strip: null }),
  promptRules: PROMPT_RULES,
  references: async () => ({ text: "", components: [] }),
  critics: {},
  brief: null,
  build: null,
};

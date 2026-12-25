<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/brand/claudesign-lockup-dark.png"><img src="docs/brand/claudesign-lockup-light.png" width="200" height="48" alt="Claudesign"></picture></p>

Design screens as real HTML, from your design system’s own CSS and components, and keep them in step with Claude.

[![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](#licence)

[Install](#install) · [Features](#features) · [How it works with Claude](#how-it-works-with-claude) · [Build from source](#build-from-source)

<!-- demo video: pending -->

## Install

You need Node 22 or newer.

```sh
npm start
```

This starts Claudesign’s local server on your computer, with real models turned on. Open the address it prints. The first time, Claudesign walks you through connecting your own Claude.

Everything runs on your own computer. There is no hosted server.

## Features

- **Real HTML screens.** A screen is built from a design system’s own stylesheet and components and shown in every state, so what you see is what the system renders.
- **A canvas you edit by hand.** Select, edit and arrange layers directly, with no model needed.
- **Works offline.** Open, edit, save, preview and export files and design systems with no model and no network. Only what needs a model or the network is off, and each says why.
- **Build and review by prompt.** Ask for screens in a chat, review a screen, and fix what a review finds. It runs on your own Claude.
- **Design system sync with Claude.** Keep a design system in step with its Claude design system artifact, in both directions.
- **Publish a file to a Claude artifact.** Send a file to a Claude artifact and update it later.
- **Pull an artifact’s comments.** Bring the comments left on a published file back onto its screens.
- **Publish a file as a ChatGPT Site.** Send a file to a ChatGPT Site and update it later, one way.
- **Make a picture with ChatGPT.** Describe a picture in a file’s chat, with a reference if you like. Your own Codex makes it on your ChatGPT plan, and you put it on a screen by hand.
- **Other models.** Add ChatGPT or another model and pay with your own credits.

## How it works with Claude

Claudesign does not hold your Claude account. You connect your own Claude on your computer, and Claudesign asks it to build and review screens.

Syncing with a Claude artifact goes through Claude Code, which Claudesign opens for you in a Terminal window on a Mac. Claude Code reads or writes the artifact, then tells Claudesign what it did. Before anything changes in your file, you see what would change and choose whether to apply it.

Publishing to a ChatGPT Site goes one way, through your own Codex with OpenAI’s Sites plugin, on a Mac. Claudesign sends the file and keeps the Site’s address; nothing comes back from the Site.

Other models are optional. ChatGPT can be signed in, and other models are added with your own key.

## Build from source

```sh
git clone https://github.com/0x8f1e7/claudesign
cd claudesign
npm start
```

Open the address it prints. Node 22 or newer is needed.

## Licence

MIT. Third-party notices are in `THIRD_PARTY_NOTICES.md`.

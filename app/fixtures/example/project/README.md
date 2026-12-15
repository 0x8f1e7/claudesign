# Example design system

A small system that ships with Claudesign as a worked example: enough to see how a design system is laid out and how Claudesign uses it. It is in the layout of Claude's Design System artifact, so its files could be published as one, and a system made there can be dropped in beside it.

## What is in it

- **Tokens** (`tokens.json`): eight colours in a light and a dark theme, five spacing steps, two radii, three text styles. Claudesign compiles the stylesheet from this file.
- **Components** (`components/`): Button, Field and Card, each with guidelines and a live preview.
- **The stylesheet for the components** (`components/bundle.css`): class names start with `ex-`.

## Using it

- A screen's root is `<div class="ex-app">`.
- Colour, spacing and radius come from the tokens, never raw values.
- One primary Button per screen.

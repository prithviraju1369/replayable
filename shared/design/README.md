# Design tokens

Single source of truth for colour, type, spacing, radius, elevation, focus and z-index
across the dashboard, desktop app, agent console and Chrome extension. The written guide
is the "Replayable Design System" doc.

## Design language (v2, 2026-11-15)

One look across the dashboard, the desktop app (which shows the
dashboard) and the Chrome extension. Calm, precise, fast: a tool people trust with their
releases, in the manner of today's best developer tools.

- **Colour.** Neutrals are zinc (no blue cast). One brand colour, electric violet
  (`brand-600` #5b47f2), used for the primary action, the current place and focus, never as
  decoration on large areas. Status colours (emerald, amber, rose, sky) only mean status.
  Dark mode is a first-class theme: near-black canvas (#09090b), cards one step lighter,
  brand tints flip (`brandDark`) so `bg-brand-50 text-brand-700` reads in both themes. Solid
  brand hover is `--qa-accent-hover`; a soft brand glow is `--qa-accent-glow`.
- **Type.** Inter Variable (files in `fonts/`, self-hosted, no font request to a third party),
  features `cv11 ss01`. Headings tight (-0.02em), semibold, never all-caps except tiny
  eyebrow labels. Body 14px in apps, 16px on the site. Numbers in tables use tabular figures.
- **Shape.** Radius 6 (controls inside things), 8 (buttons, inputs), 12 (cards), 16 (large
  panels, dialogs). 1px hairline borders do the structure; shadows are soft, layered and
  only for things that float (menus, dialogs, the in-page toolbar) or the primary card.
- **Space.** 4px grid. Generous outer whitespace, dense inner rows (lists and tables are
  where people work).
- **Motion.** 120-200ms ease-out for hover/press/open; nothing moves without a reason;
  `prefers-reduced-motion` turns it off.
- **Voice.** Sentence case, short labels, verbs on buttons ("Run test", not "Submit").
- **Signature elements.** The check-mark brand tile; status shown as a coloured dot plus
  word; a keyboard-first command menu (⌘K) in the dashboard; a subtle violet glow behind
  hero product shots on the site.

## Workflow

1. Edit `tokens.json`.
2. `node shared/design/build.js` — regenerates `tokens.css` and `tokens.js` and copies them to:
   - `frontend/src/design/` (dashboard, imported by `index.css` and mapped into Tailwind)
   - `desktop/src/renderer/tokens.css`
   - `../browser-agent/browser-agent/ui/tokens.css`
   - `../replayable-recorder/src/design/` (overlay inline styles import `tokens.js`)
3. Commit the JSON and all generated copies together.

`scripts/check-design-tokens.sh` fails when UI source gains a raw colour literal outside
these files. Mark an unavoidable literal with a `qa-allow-literal` comment on the line.

## Naming

CSS custom properties are `--qa-<group>-<name>`: `--qa-brand-600`, `--qa-neutral-200`,
`--qa-success-fg`, `--qa-surface-card`, `--qa-text-base`, `--qa-radius-md`,
`--qa-shadow-md`, `--qa-focus-ring`, `--qa-z-panel`. Surface tokens switch to dark values
under `prefers-color-scheme: dark` unless `data-theme="light"` is set on `<html>`, or
always with `data-theme="dark"`.

## Changing the brand

Replace the `brand` scale in `tokens.json` (50 to 900, 600 is the primary), run the build,
rebuild the apps. No component code references the colour directly.

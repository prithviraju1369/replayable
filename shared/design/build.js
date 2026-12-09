#!/usr/bin/env node
// Generates tokens.css (CSS custom properties, light + dark) and tokens.js (ESM) from
// tokens.json, then copies both into every consuming app. Run after editing tokens.json:
//   node shared/design/build.js
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..');
const tokens = JSON.parse(fs.readFileSync(path.join(here, 'tokens.json'), 'utf8'));

const lines = [];
const v = (name, value) => lines.push(`  --qa-${name}: ${value};`);

lines.push('/* Generated from shared/design/tokens.json — do not edit by hand. */');
lines.push(':root {');
for (const [k, val] of Object.entries(tokens.brand)) v(`brand-${k}`, val);
for (const [k, val] of Object.entries(tokens.neutral)) v(`neutral-${k}`, val);
for (const [name, s] of Object.entries(tokens.status)) {
  if (typeof s === 'string') { v(`status-${name}`, s); continue; }
  for (const [part, val] of Object.entries(s)) if (part !== 'dark') v(`${name}-${part}`, val);
}
v('font-sans', tokens.font.sans); v('font-mono', tokens.font.mono);
for (const [k, val] of Object.entries(tokens.font.size)) v(`text-${k}`, val);
for (const [k, val] of Object.entries(tokens.font.weight)) v(`weight-${k}`, val);
for (const [k, val] of Object.entries(tokens.font.leading)) v(`leading-${k}`, val);
for (const [k, val] of Object.entries(tokens.space)) v(`space-${k}`, val);
for (const [k, val] of Object.entries(tokens.radius)) v(`radius-${k}`, val);
for (const [k, val] of Object.entries(tokens.shadow)) v(`shadow-${k}`, val);
v('focus-ring', tokens.focus.ring);
for (const [k, val] of Object.entries(tokens.zIndex)) v(`z-${k}`, val);
for (const [k, val] of Object.entries(tokens.surface.light)) v(`surface-${k}`, val);
for (const [k, val] of Object.entries(tokens.accent?.light || {})) v(`accent-${k}`, val);
lines.push('}');
lines.push('');
lines.push('@media (prefers-color-scheme: dark) {');
lines.push('  :root:not([data-theme="light"]) {');
// Status colours carry their own dark variants (bg/border/fg); `solid` is the same in both.
const darkLines = (indent) => {
  const out = [];
  for (const [k, val] of Object.entries(tokens.surface.dark)) out.push(`${indent}--qa-surface-${k}: ${val};`);
  // Brand tints flip in dark mode: a pale tint becomes a deep one and the text shades go light,
  // so `bg-brand-50 text-brand-700` reads in both themes.
  for (const [k, val] of Object.entries(tokens.brandDark || {})) out.push(`${indent}--qa-brand-${k}: ${val};`);
  for (const [k, val] of Object.entries(tokens.accent?.dark || {})) out.push(`${indent}--qa-accent-${k}: ${val};`);
  for (const [name, s] of Object.entries(tokens.status)) {
    if (typeof s !== 'object' || !s.dark) continue;
    for (const [part, val] of Object.entries(s.dark)) out.push(`${indent}--qa-${name}-${part}: ${val};`);
  }
  return out;
};
lines.push(...darkLines('    '));
lines.push('  }');
lines.push('}');
lines.push(':root[data-theme="dark"] {');
lines.push(...darkLines('  '));
lines.push('}');
lines.push('');
lines.push('/* Base element defaults every app opts into by importing this file */');
lines.push('.qa-root, .qa-root * { box-sizing: border-box; }');
lines.push('.qa-root { font-feature-settings: "cv11", "ss01"; }');
lines.push('.qa-root { font-family: var(--qa-font-sans); font-size: var(--qa-text-base); line-height: var(--qa-leading-normal); color: var(--qa-surface-text); background: var(--qa-surface-bg); -webkit-font-smoothing: antialiased; }');
lines.push('.qa-root :focus-visible { outline: none; box-shadow: var(--qa-focus-ring); }');
lines.push('@media (prefers-reduced-motion: reduce) { .qa-root * { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; } }');
const css = lines.join('\n') + '\n';

const js = `// Generated from shared/design/tokens.json — do not edit by hand.\nexport const tokens = ${JSON.stringify(tokens, null, 2)};\nexport const brand = tokens.brand;\nexport const neutral = tokens.neutral;\nexport const status = tokens.status;\nexport const surface = tokens.surface;\nexport const font = tokens.font;\nexport const radius = tokens.radius;\nexport const shadow = tokens.shadow;\nexport const space = tokens.space;\nexport const zIndex = tokens.zIndex;\nexport const focusRing = tokens.focus.ring;\nexport default tokens;\n`;

fs.writeFileSync(path.join(here, 'tokens.css'), css);
fs.writeFileSync(path.join(here, 'tokens.js'), js);
// TypeScript consumers get a typed module (as const) instead of the plain JS file.
const ts = js.replace('export const tokens = ', 'export const tokens = ').replace(/;\nexport const brand/, ' as const;\nexport const brand');
fs.writeFileSync(path.join(here, 'tokens.ts'), ts);

// Consumers (copied so each app builds standalone; the extension lives in a sibling repo)
const targets = [
  ['frontend/src/design', ['tokens.css', 'tokens.ts']],
  ['desktop/src/renderer', ['tokens.css']],
  ['../browser-agent/browser-agent/ui', ['tokens.css']],
  ['../replayable-recorder/src/design', ['tokens.css', 'tokens.js']],
];
for (const [dir, files] of targets) {
  const abs = path.resolve(root, dir);
  if (!fs.existsSync(path.dirname(abs))) { console.warn(`skip ${dir}: parent missing`); continue; }
  fs.mkdirSync(abs, { recursive: true });
  for (const f of files) fs.copyFileSync(path.join(here, f), path.join(abs, f));
  console.log(`tokens → ${dir}`);
}
console.log('tokens built');

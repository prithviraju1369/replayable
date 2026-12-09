#!/usr/bin/env node
// Copies runner/src/agent/rules.js (the original) to the packages that cannot import it.
//   node scripts/sync-agent-rules.mjs            write the copies
//   node scripts/sync-agent-rules.mjs --check    exit 1 when a copy differs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SOURCE = path.join(ROOT, 'runner/src/agent/rules.js');
export const COPIES = [path.join(ROOT, 'backend/src/lib/agentRules.js'), path.join(ROOT, 'frontend/src/lib/agentRules.js')];
const HEADER = '// COPY of runner/src/agent/rules.js. Do not edit: change the original and run\n// `node scripts/sync-agent-rules.mjs`.\n';
export const expected = () => HEADER + fs.readFileSync(SOURCE, 'utf8');
export const stale = () => COPIES.filter(f => !fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== expected());

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const bad = stale();
    if (bad.length) { console.error(`Out of date: ${bad.map(f => path.relative(ROOT, f)).join(', ')}. Run node scripts/sync-agent-rules.mjs`); process.exit(1); }
    console.log('agent rules copies are up to date');
  } else { for (const f of COPIES) fs.writeFileSync(f, expected()); console.log(`wrote ${COPIES.length} copies`); }
}

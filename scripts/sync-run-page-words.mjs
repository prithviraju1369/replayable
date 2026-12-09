#!/usr/bin/env node
// The run page's words (how a step reads, what it expected, what happened, the run's headline) are
// made in the dashboard: frontend/src/lib/*.js below. The server says the same sentences in a results
// file (JUnit), in lists of runs and in messages, so it holds whole-file copies of them (it cannot
// import the dashboard): backend/src/lib/runPage/.
//   node scripts/sync-run-page-words.mjs            write the copies
//   node scripts/sync-run-page-words.mjs --check    exit 1 when a copy differs
// Change a sentence in the frontend file (stepWords.js: in the recorder first, it mirrors the
// recorder's src/services/stepWords.js), then run this. backend/src/lib/runPageMirror.test.js fails
// while a copy is out of date.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const NAMES = ['stepWords', 'stepLabels', 'stepErrors', 'runTrace', 'failureNote', 'knownFault', 'pageAddress', 'startedBy', 'waitWords', 'runCounts'];
const source = (n) => path.join(ROOT, 'frontend/src/lib', `${n}.js`), copy = (n) => path.join(ROOT, 'backend/src/lib/runPage', `${n}.js`);
const header = (n) => `// COPY of frontend/src/lib/${n}.js. Do not edit: change the original and run\n// \`node scripts/sync-run-page-words.mjs\`.\n`;
export const expected = (n) => header(n) + fs.readFileSync(source(n), 'utf8');
export const stale = () => NAMES.filter(n => fs.existsSync(source(n))).filter(n => !fs.existsSync(copy(n)) || fs.readFileSync(copy(n), 'utf8') !== expected(n));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const bad = stale();
    if (bad.length) { console.error(`Out of date: ${bad.map(n => `backend/src/lib/runPage/${n}.js`).join(', ')}. Run node scripts/sync-run-page-words.mjs`); process.exit(1); }
    console.log('the run page words copies are up to date');
  } else {
    fs.mkdirSync(path.join(ROOT, 'backend/src/lib/runPage'), { recursive: true });
    const names = NAMES.filter(n => fs.existsSync(source(n)));
    for (const n of names) fs.writeFileSync(copy(n), expected(n));
    console.log(`wrote ${names.length} copies`);
  }
}

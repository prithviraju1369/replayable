// The dashboard's step clipboard (frontend/src/lib/stepClipboard.ts) is tested with the
// shared vector of the recorder. The frontend has no test runner of its own, so this suite
// runs that test file with Node's type stripping, and checks that the dashboard and the
// runner agree on which steps "Only if shown" applies to.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const path = (rel) => fileURLToPath(new URL(rel, import.meta.url));

test('the dashboard step clipboard passes its tests (shared vector included)', () => {
  // Without NODE_TEST_CONTEXT the child reports as a test run of its own (TAP on stdout).
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  const out = execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--test', '--test-reporter=tap', path('../../../frontend/src/lib/stepClipboard.test.ts')], { encoding: 'utf8', env: { ...env, NODE_OPTIONS: '' } });
  assert.match(out, /# fail 0/);
});

test('dashboard and runner agree on the step kinds "Only if shown" applies to', () => {
  const kinds = (text) => JSON.parse(text.match(/ELEMENT_(?:STEP_)?KINDS = new Set\((\[[^\]]+\])\)/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  const frontend = kinds(fs.readFileSync(path('../../../frontend/src/lib/stepClipboard.ts'), 'utf8'));
  const runner = kinds(fs.readFileSync(path('../../../runner/src/engine/onlyIfShown.js'), 'utf8'));
  assert.deepEqual(frontend, runner);
});

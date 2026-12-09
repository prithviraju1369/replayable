// The agent's in-page code is built from the Chrome extension's source. When that source
// changes, the committed bundle must be rebuilt (node scripts/build-agent-bundle.mjs).
// Skipped where the extension repository is not checked out next to this one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { available, isStale } from '../../../scripts/build-agent-bundle.mjs';

test('the bundle exists and exposes what the agent calls', () => {
  const js = fs.readFileSync(new URL('./vendor/extension_page.js', import.meta.url), 'utf8');
  for (const name of ['listElements', 'spacingCheck', 'visualCheck', 'namingSelectors', 'urlToPathPattern', 'placeholderFile']) assert.ok(js.includes(name), name);
  assert.match(js, /^\/\/ GENERATED/);
});

test('the bundle matches the extension source it was built from', { skip: !available() && 'extension repository not present' }, () => {
  assert.equal(isStale(), false, 'run: node scripts/build-agent-bundle.mjs');
});

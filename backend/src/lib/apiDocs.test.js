import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { render } from '../../../scripts/build-api-docs.mjs';

// site/docs.html is generated from lib/apiReference.js and committed (the page has no build
// step). A change to the reference without regenerating the page fails here.
test('the docs page matches the API reference (npm run docs:build)', () => {
  const page = fs.readFileSync(new URL('../../../site/docs.html', import.meta.url), 'utf8');
  assert.equal(page === render(), true, 'site/docs.html is out of date: run npm run docs:build');
});

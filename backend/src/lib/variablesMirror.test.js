// The dashboard cannot import the backend, so frontend/src/lib/envData.ts repeats the small
// rules of lib/variables.js (what a variable name is, the "Secret" default, which keys
// belong to an environment only). This fails when the two drift apart.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const backend = read('./variables.js');
const frontend = read('../../../frontend/src/lib/envData.ts');

const SHARED = [
  ['the variable name pattern', /VARIABLE_KEY = (\/.+?\/);/],
  ['the secret name segments', /SECRET_SEGMENT = (\/.+?\/);/],
  ['the endings that are never secret', /if \((\/_\(URL\|[^/]+\/)\.test\(k\)\) return false;/],
  ['the environment-only keys', /ENVIRONMENT_ONLY = new Set(?:<string>)?\((\[[^\]]+\])\)/],
  ['the name fix', /let k = String\(raw \?\? ''\)(\.trim\(\)\.toUpperCase\(\)\.replace\(.+?);/],
  ['the sentence for a website address that is not one', /WEB_ADDRESS_EXAMPLE = ('[^']+');/],
  ['what a website address is', /export function cleanWebAddress\(raw[^)]*\)[^{]*\{\n([\s\S]+?)\n\}/],
];

for (const [what, pattern] of SHARED) {
  test(`dashboard and backend agree on ${what}`, () => {
    const b = backend.match(pattern)?.[1];
    const f = frontend.match(pattern)?.[1];
    assert.ok(b, `not found in backend/src/lib/variables.js: ${pattern}`);
    assert.ok(f, `not found in frontend/src/lib/envData.ts: ${pattern}`);
    assert.equal(f, b);
  });
}

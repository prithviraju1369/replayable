import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pageAddress, knownParts, looksPrivate } from './pageAddress.js';
const acts = [{ action_type: 'navigate', url: 'https://shop.test/a/b/inventory.html?x=1' }, { action_type: 'wait-for-url', value: '/product_details/*' }, { action_type: 'navigate', url: 'https://shop.test/u/{{CODE}}/x' }];
const known = knownParts(acts);
const at = (url, values = [], hostValues) => pageAddress(url, { known, values, ...(hostValues ? { hostValues } : {}) });

test('what the test was recorded with, and common words, are shown; nothing else is', () => {
  assert.deepEqual([...known].sort(), ['a', 'b', 'inventory.html', 'product_details', 'u', 'x']);
  assert.equal(at('https://shop.test/a/inventory.html'), 'https://shop.test/a/inventory.html');
  assert.equal(at('https://shop.test/login'), 'https://shop.test/login');
  assert.equal(at('https://shop.test/product_details/7'), 'https://shop.test/product_details/•••');
  assert.equal(at('https://ann:pw@shop.test/reset?token=abc#x'), 'https://shop.test/reset…');
  for (const no of ['about:blank', 'data:text/html,hi', 'chrome-error://x/', '', null, undefined, 'x']) assert.equal(at(no), '');
});

test('a code is hidden however it looks and however it is written', () => {
  for (const c of ['kiwi', 'abc-def-ghi', 'Ab1-Cd2-Ef3', 'Zx9Kq2', '1234', 'a', 'eyJh.eyJz.abc', 'ann%40x.test', '%E0%A4%A', 'correct-horse-battery-staple', 'INVENTORY.html', '%6cogin2', 'a%2Fb', 'x%5Cy', '{{CODE}}', 'p;jsessionid=1'].filter(c => c !== 'a'))
    assert.equal(at(`https://shop.test/reset/${c}`), 'https://shop.test/reset/•••', c);
  const long = at(`https://shop.test/${'a/'.repeat(600)}secretcode`); assert.ok(!/secre/.test(long));
});

test('a value of the run is hidden even where its word is known, and after it was remembered anew', () => {
  assert.equal(at('https://shop.test/a/inventory.html', ['inventory']), 'https://shop.test/a/•••');
  assert.equal(at('https://shop.test/login', ['LOGIN']), 'https://shop.test/•••');
  assert.equal(at('https://tenantsecret.shop.test/a', ['tenantsecret']), '');
  assert.equal(at('https://shop.test/a', ['shop.test'], []), 'https://shop.test/a', 'an ordinary variable never hides the host');
});

test('a backslash, a name in a fragment, a link with a query: still only what is known', () => {
  for (const u of ['https://shop.test/a\\secret', 'https://shop.test/a/secret#t', 'https://shop.test/a/secret?b=inventory.html', 'https://shop.test/a//secret', 'https://shop.test/a/../secret']) assert.ok(!/secret/.test(at(u)), at(u));
});

test('where there is no test to ask, what looks like a key or a code is hidden', () => {
  for (const c of ['482913', 'a8f3c9d2e1b04756', 'Zx9Kq2Lm8Pw4', 'ann%40example.com']) assert.equal(pageAddress(`https://shop.test/reset/${c}`), 'https://shop.test/reset/•••', c);
  assert.equal(looksPrivate('inventory.html'), false);
});

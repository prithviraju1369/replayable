import test from 'node:test';
import assert from 'node:assert/strict';
import { wordsLocators, xpathLiteral } from './wordsLocators.ts';
import { targetName } from './stepWords.js';

test('a step added by hand finds its element by the words a person sees', () => {
  const click = wordsLocators('control', 'Add to cart');
  assert.equal(click.length, 2);
  assert.ok(click[0].includes("normalize-space(.)='Add to cart'") && click[0].includes('self::button'));
  // The step then reads by those words on the test's page.
  assert.equal(targetName(click), 'Add to cart');
  assert.equal(targetName(wordsLocators('field', 'Username')), 'Username');
  // A list with no label is found by the option to choose.
  assert.deepEqual(wordsLocators('list', '', 'Price (low to high)'), ["//select[option[normalize-space(.)='Price (low to high)']]"]);
  assert.equal(wordsLocators('list', 'Sort by').length, 3);
});

test('words with quotes are written as XPath allows', () => {
  assert.equal(xpathLiteral("Don't ask"), `"Don't ask"`);
  assert.equal(xpathLiteral('Say "hi"'), `'Say "hi"'`);
  assert.equal(xpathLiteral(`It's "new"`), `concat('It', "'", 's "new"')`);
});

// "Check something on the page" (review 2026-12-06, B1): the thing a check looks at, found by its words.
test('a thing to check is found by its exact words first, then by how its words begin, last by words it holds', () => {
  const found = wordsLocators('anything', ' Total ');
  assert.equal(found.length, 5);
  assert.equal(found[0], "//*[normalize-space(.)='Total' and not(.//*[normalize-space(.)='Total'])]");
  // "Total: $32.39" begins with the words; "Price Total" only holds them, so it is looked for last.
  assert.ok(found.findIndex(x => x.includes('starts-with(')) < found.findIndex(x => x.includes('contains(')));
  assert.match(found[1], /@placeholder='Total'/);
});

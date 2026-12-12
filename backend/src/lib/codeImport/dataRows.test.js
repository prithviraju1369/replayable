import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asDataTest, testsWithData } from './dataRows.js';
import { compileFile } from './compile.js';
import { testsOf } from './format.js';

const fileOf = (tests, settings = [{ name: 'BASE_URL', value: 'https://shop.test' }]) => ({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings, pieces: [], notConverted: [], tests });
const login = (rows, steps) => ({ id: 'login', title: 'Signs in as ${user}', from: [{ file: 'a.spec.ts', test: 'login' }], rows,
  steps: steps || [{ open: '{{BASE_URL}}/' }, { type: '${user}', into: { css: '#user-name' } }, { click: { text: '${item}' } }, { check: 'text', on: { css: '.title' }, is: '${item}' }] });
const ROWS = [{ id: 'std', user: 'standard_user', item: 'Backpack' }, { id: 'perf', user: 'performance_glitch_user', item: 'Bike Light' }];

test('a test run once per row becomes one test and its rows, where every row comes out the same', () => {
  const doc = fileOf([login(ROWS)]);
  const d = asDataTest(doc, doc.tests[0]);
  assert.equal(d.key, 'login');
  assert.equal(d.title, 'Signs in as <user>');
  assert.deepEqual(d.data.columns.map(c => c.name), ['USER', 'ITEM']);
  assert.deepEqual(d.data.rows.map(r => r.values), [{ USER: 'standard_user', ITEM: 'Backpack' }, { USER: 'performance_glitch_user', ITEM: 'Bike Light' }]);
  assert.deepEqual(d.data.rows.map(r => r.label), ['standard_user', 'performance_glitch_user'], 'no name: the first value a step uses');
  assert.match(JSON.stringify(d.steps), /\{\{USER\}\}/);
  const tests = testsWithData(doc);
  assert.equal(tests.length, 1);
  // The checker still counts one test per row: the file it was made for is the same file.
  assert.equal(testsOf(doc).length, 2);
});

test('a test stays one test per row where a row cannot be a value of the run', () => {
  const one = (rows, steps) => { const doc = fileOf([login(rows, steps)]); return asDataTest(doc, doc.tests[0]); };
  assert.equal(one([ROWS[0]]), null, 'one row');
  assert.equal(one([{ ...ROWS[0], item: '' }, ROWS[1]]), null, 'an empty value');
  assert.equal(one([{ ...ROWS[0], item: { a: 1 } }, ROWS[1]]), null, 'not a text');
  assert.equal(one([{ ...ROWS[0], wrongOnPurpose: true }, ROWS[1]]), null, 'wrong on purpose');
  assert.equal(one([{ id: 1, n: 2 }, { id: 2, n: 3 }], [{ open: '{{BASE_URL}}/' }, { repeat: '${n}', steps: [{ click: { css: '#a' } }] }]), null, 'a number the code needs as a number');
  assert.equal(one(ROWS, [{ open: '{{BASE_URL}}/' }, { click: { css: '#a' } }]), null, 'no value used in a step');
  // A column named like a setting or a value Replayable makes up is not a column.
  const doc = fileOf([login([{ base_url: 'a', user: 'x', item: 'y' }, { base_url: 'b', user: 'z', item: 'w' }])]);
  assert.equal(asDataTest(doc, doc.tests[0]), null);
  const named = fileOf([login(ROWS)], [{ name: 'BASE_URL', value: 'https://shop.test' }, { name: 'USER', value: 'u' }]);
  assert.equal(asDataTest(named, named.tests[0], new Set(['BASE_URL', 'USER'])), null);
});

test('compile leaves plain settings as names for the environment, and writes BASE_URL in', () => {
  const doc = fileOf([{ id: 'cart', title: 'Shows the cart', from: [{ file: 'a', test: 'b' }], steps: [{ open: '{{BASE_URL}}/cart' }, { type: '{{SHOP_USER}}', into: { css: '#u' } }, { check: 'shown', on: { css: '.cart' } }] }],
    [{ name: 'BASE_URL', value: 'https://shop.test' }, { name: 'SHOP_USER', value: 'standard_user' }]);
  const settings = { BASE_URL: 'https://shop.test', SHOP_USER: 'standard_user' };
  const asNames = compileFile(doc, { settings, asNames: new Set(['SHOP_USER']) }).tests[0].rows;
  assert.equal(asNames[0].url, 'https://shop.test/cart');
  assert.equal(asNames[1].value, '{{SHOP_USER}}');
  const before = compileFile(doc, { settings }).tests[0].rows;
  assert.equal(before[1].value, 'standard_user', 'without asNames, as before');
});

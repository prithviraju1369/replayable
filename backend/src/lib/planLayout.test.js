import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryLayout, originsOf, sameLayout } from './planLayout.js';

const row = (n) => ({ datasetId: 'd', rowId: n });
const data = (name) => [{ name, datasetId: 'd', rowIds: null }];
const from = { lines: [['a', 'b'], ['c', 'd', 'c'], ['e']], names: ['One', 'Two', ''], helpers: [{ h: 'once' }, { h: 'each' }, {}], copies: [data('One · users'), data('Mine'), []], rows: [[null, row(1)], [row(2), null, row(3)], [null]] };

test('groups that got tests, lost one, changed order and places keep what the tab set for them', () => {
  const out = carryLayout(from, { lines: [['e'], ['d', 'c', 'c', 'x'], ['b', 'a', 'y']], names: ['', 'Two', 'One'] });
  assert.deepEqual(out.helpers, [{}, { h: 'each' }, { h: 'once' }]);
  assert.deepEqual(out.copies.map(c => c.map(x => x.name)), [[], ['Mine'], ['One · users']]);
  assert.deepEqual(out.rows, [[null], [null, row(2), row(3), null], [row(1), null, null]]);
});
test('a renamed group is the same group, and its data is named after it; a new one has nothing', () => {
  const out = carryLayout(from, { lines: [['a', 'b'], ['c', 'd', 'c'], ['e', 'f']], names: ['First', 'Two', 'New'] });
  assert.deepEqual(out.copies.map(c => c.map(x => x.name)), [['First · users'], ['Mine'], []]);
  assert.deepEqual(out.helpers[2], {});
});
test('said by the page: "Repeat" in the middle keeps every row at its place, and a copied group takes the settings of each tab', () => {
  const to = { lines: [['a', 'b'], ['c', 'c', 'd', 'c'], ['c', 'd', 'c'], ['e']], names: ['One', 'Two', 'Two 2', ''] };
  const said = originsOf([[[0, 0], [0, 1]], [[1, 0], null, [1, 1], [1, 2]], [[1, 0], [1, 1], [1, 2]], [[2, 0]]], from.lines, to.lines);
  const out = carryLayout(from, to, said);
  assert.deepEqual(out.rows, [[null, row(1)], [row(2), null, null, row(3)], [row(2), null, row(3)], [null]]);
  assert.deepEqual(out.helpers.slice(1, 3), [{ h: 'each' }, { h: 'each' }]);
});
test('origins that do not fit the plan as it is now are not used', () => {
  assert.equal(originsOf([[[0, 1]]], [['a', 'b']], [['a']]), null);
  assert.equal(originsOf([[null], []], [['a']], [['a']]), null);
  assert.equal(originsOf(undefined, [['a']], [['a']]), null);
  assert.equal(sameLayout(from, { lines: from.lines, names: from.names }), true);
});

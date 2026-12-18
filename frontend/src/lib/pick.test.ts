import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matches, pickGroups, remember, RECENT, type PickItem } from './pick.ts';

const items: PickItem[] = [
  { value: '1', label: 'Sign in', group: 'Shop' }, { value: '2', label: 'Checkout', group: 'Shop' },
  { value: '3', label: 'Sign in', group: 'Admin' }, { value: '4', label: 'Reports', group: 'Admin', keywords: 'helper' },
];
test('every word typed, in any order and case, in the name, project or keywords', () => {
  assert.ok(matches(items[1], 'check SHO'));
  assert.ok(matches(items[3], 'helper'));
  assert.ok(!matches(items[0], 'sign admin'));
  assert.deepEqual(pickGroups(items, 'sign').shown.map(i => i.value), ['1', '3']);
  assert.deepEqual(pickGroups(items, '').groups.map(g => g.name), ['Shop', 'Admin'], 'grouped in the caller\'s order');
});
test('recent ones first only on a long list with nothing typed; a limit says how many more', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ value: String(i), label: `Test ${i}` }));
  const r = pickGroups(many, '', ['7', 'gone', '3'], 10);
  assert.equal(r.groups[0].name, RECENT); assert.deepEqual(r.groups[0].items.map(i => i.value), ['7', '3']);
  assert.equal(r.shown.length, 10); assert.equal(r.more, 10, 'the recent ones are not counted twice');
  assert.equal(r.shown.filter(i => i.value === '7').length, 1, 'listed once, under Recent');
  assert.equal(pickGroups(many, 'Test 1', ['1']).groups[0].name, '', 'no recent while typing');
  assert.equal(pickGroups(items, '', ['1']).groups[0].name, 'Shop', 'no recent on a short list');
  assert.deepEqual(remember(['a', 'b', 'c', 'd', 'e'], 'c'), ['c', 'a', 'b', 'd', 'e']);
  assert.deepEqual(remember(['a', 'b', 'c', 'd', 'e'], 'f'), ['f', 'a', 'b', 'c', 'd']);
});

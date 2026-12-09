import test from 'node:test';
import assert from 'node:assert/strict';
import { opensPage, storesValue, beforeFirstPage, movedSteps, earlyMarks } from './firstPage.js';
import { neededApp } from './stepVersions.js';

const browser = (id, spec) => ({ id, action_type: 'browser', value: JSON.stringify(spec) });
const open = (id) => ({ id, action_type: 'navigate', value: null });
const api = (id) => ({ id, action_type: 'api-call', value: '{"method":"POST","url":"/api/login"}' });
const store = (id, more = {}) => browser(id, { do: 'setStorage', key: 'jwtToken', value: '{{TOKEN}}', ...more });
const marked = (changes) => Object.fromEntries(changes.map(c => [c.id, JSON.parse(c.value).early === true]));

test('a page is opened by "Open a page" and by a new tab with an address, as the import counts them', () => {
  assert.equal(opensPage(open('a')), true);
  assert.equal(opensPage(browser('b', { do: 'newTab', url: '{{BASE_URL}}/orders' })), true);
  assert.equal(opensPage(browser('c', { do: 'newTab' })), false, 'a blank tab');
  assert.equal(opensPage(api('d')), false);
  assert.equal(opensPage({ id: 'e', action_type: 'run-test', value: '{}' }), false, 'what another test does is not looked into: with a page open, the mark changes nothing');
  assert.equal(opensPage({ id: 'f', action_type: 'browser', value: 'not json' }), false);
  assert.equal(storesValue(store('g')), true); assert.equal(storesValue(browser('h', { do: 'clearStorage' })), true);
  assert.equal(storesValue(browser('i', { do: 'setCookie', name: 'a' })), false);
  assert.deepEqual([...beforeFirstPage([store('1'), api('2'), open('3'), store('4')])], [['1', true], ['2', true], ['3', true], ['4', false]]);
});

test('a storage step added or saved before the first page is stored for that page; after one it is not', () => {
  const rows = [api('1'), store('2'), browser('3', { do: 'clearStorage', key: 'x', session: true }), open('4'), store('5', { early: true })];
  const out = earlyMarks(rows, ['2', '3', '5']);
  assert.deepEqual(marked(out), { 2: true, 3: true, 5: false });
  // Only the mark: everything else of the value as it was, in its order.
  assert.equal(out.find(c => c.id === '2').value, JSON.stringify({ do: 'setStorage', key: 'jwtToken', value: '{{TOKEN}}', early: true }));
  assert.equal(out.find(c => c.id === '5').value, JSON.stringify({ do: 'setStorage', key: 'jwtToken', value: '{{TOKEN}}' }));
  // Already as it should be: nothing to write.
  assert.deepEqual(earlyMarks([store('1', { early: true }), open('2'), store('3')], ['1', '3']), []);
  // Another kind of step chosen in the editor: the mark goes.
  assert.deepEqual(marked(earlyMarks([browser('1', { do: 'setCookie', name: 'a', value: 'b', early: true })], ['1'])), { 1: false });
  assert.deepEqual(earlyMarks([browser('1', { do: 'windowSize', width: 375, height: 667 }), open('2')], ['1']), []);
});

test('a step nobody touched keeps what it has, so a test of today runs as before', () => {
  // A storage step of today before any page goes on failing (its failure says what to do), until a person touches it.
  const today = [store('1'), open('2'), store('3')];
  assert.deepEqual(earlyMarks(today, []), []);
  assert.deepEqual(earlyMarks(today, ['2']), [], 'saving another step changes nothing');
  // A step from code keeps its mark when a person saves another step.
  assert.deepEqual(earlyMarks([store('1', { early: true }), open('2')], ['2']), []);
});

test('a page opened before a marked step takes its mark away; a step that a move puts before the first page is marked', () => {
  const before = [store('s', { early: true }), open('n')];
  // "Open a page" added at the beginning: the storage step now comes after a page.
  assert.deepEqual(marked(earlyMarks([open('new'), ...before], ['new'], { before })), { s: false });
  // "Open a page" moved below the storage step that was after it.
  const was = [open('n'), store('s'), api('a')];
  const now = [store('s'), api('a'), open('n')];
  assert.deepEqual(marked(earlyMarks(now, movedSteps(was.map(r => r.id), now.map(r => r.id)), { before: was })), { s: true });
  // A step that only makes room for another one, and stays before the first page, is not touched.
  const before2 = [store('s'), api('a'), open('n'), api('b')];
  const after2 = [api('b'), store('s'), api('a'), open('n')];
  assert.deepEqual(movedSteps(before2.map(r => r.id), after2.map(r => r.id)), ['b']);
  assert.deepEqual(earlyMarks(after2, ['b'], { before: before2 }), []);
});

test('what a person moved: the one step, not those that make room; two neighbours both; any other new order every step that changed place', () => {
  assert.deepEqual(movedSteps(['a', 'b', 'c', 'd', 'x'], ['x', 'a', 'b', 'c', 'd']), ['x']);
  assert.deepEqual(movedSteps(['x', 'a', 'b', 'c'], ['a', 'b', 'x', 'c']), ['x']);
  assert.deepEqual(movedSteps(['a', 'b'], ['b', 'a']), ['b', 'a']);
  assert.deepEqual(movedSteps(['a', 'b', 'c', 'd'], ['d', 'c', 'b', 'a']), ['d', 'c', 'b', 'a']);
  assert.deepEqual(movedSteps(['a', 'b'], ['a', 'b']), []);
});

test('the mark asks for the desktop app that knows it (1.1.38), as the import\'s does', () => {
  const [change] = earlyMarks([store('1'), open('2')], ['1']);
  assert.equal(neededApp([{ action_type: 'browser', value: change.value }, open('2')]), '1.1.38');
});

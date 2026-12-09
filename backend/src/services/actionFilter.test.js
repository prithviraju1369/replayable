import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterActions } from './actionFilter.js';

test('removes a click immediately followed by a fill on the same element', () => {
  const input = [
    { action_type: 'click', locator_value_1: '#email' },
    { action_type: 'fill', locator_value_1: '#email', value: 'a@b.com' },
  ];
  const out = filterActions(input);
  assert.equal(out.length, 1);
  assert.equal(out[0].action_type, 'fill');
});

test('drops consecutive duplicate clicks on the same element', () => {
  const input = [
    { action_type: 'click', locator_value_1: '#btn' },
    { action_type: 'click', locator_value_1: '#btn' },
  ];
  assert.equal(filterActions(input).length, 1);
});

test('keeps distinct actions and preserves order', () => {
  const input = [
    { action_type: 'navigate', url: 'http://x/' },
    { action_type: 'click', locator_value_1: '#a' },
    { action_type: 'click', locator_value_1: '#b' },
  ];
  assert.deepEqual(
    filterActions(input).map(a => a.action_type),
    ['navigate', 'click', 'click']
  );
});

test('does not merge click+fill on different elements', () => {
  const input = [
    { action_type: 'click', locator_value_1: '#a' },
    { action_type: 'fill', locator_value_1: '#b', value: 'x' },
  ];
  assert.equal(filterActions(input).length, 2);
});

test('repeated clicks on the same button are kept unless they are a re-dispatch within 300 ms', () => {
  const click = (t) => ({ action_type: 'click', locator_value_1: '#add', capturedAt: t });
  assert.equal(filterActions([click(1000), click(1100)]).length, 1, 're-dispatch collapsed');
  assert.equal(filterActions([click(1000), click(2000)]).length, 2, 'a deliberate second click stays');
  assert.equal(filterActions([click(1000), click(2000), click(2050)]).length, 2);
  assert.equal(filterActions([{ action_type: 'click', locator_value_1: '#add' }, { action_type: 'click', locator_value_1: '#add' }]).length, 1, 'legacy rows without times: old behaviour');
});

const types = (rows) => rows.map(r => r.action_type);

test('a double-click keeps only the dblclick: the 1–2 clicks on the same element within 700 ms before it are removed', () => {
  const out = filterActions([
    { action_type: 'click', locator_value_1: '#other', capturedAt: 500 },
    { action_type: 'click', locator_value_1: '#row', capturedAt: 1000 },
    { action_type: 'click', locator_value_1: '#row', capturedAt: 1400 },
    { action_type: 'dblclick', locator_value_1: '#row', capturedAt: 1410 },
  ]);
  assert.deepEqual(out.map(r => [r.action_type, r.locator_value_1]), [['click', '#other'], ['dblclick', '#row']]);
  const one = filterActions([
    { action_type: 'click', locator_value_1: '#row', captured_at: '1000' },
    { action_type: 'dblclick', locator_value_1: '#row', captured_at: '1200' },
  ]);
  assert.deepEqual(types(one), ['dblclick']);
});

test('clicks before a dblclick survive when they are a different element, too old, or more than two', () => {
  assert.deepEqual(types(filterActions([
    { action_type: 'click', locator_value_1: '#a', capturedAt: 1000 },
    { action_type: 'dblclick', locator_value_1: '#b', capturedAt: 1100 },
  ])), ['click', 'dblclick']);
  assert.deepEqual(types(filterActions([
    { action_type: 'click', locator_value_1: '#a', capturedAt: 1000 },
    { action_type: 'dblclick', locator_value_1: '#a', capturedAt: 1701 },
  ])), ['click', 'dblclick']);
  // A deliberate earlier click (1 s before), then a double-click: only its own two go.
  assert.deepEqual(types(filterActions([
    { action_type: 'click', locator_value_1: '#a', capturedAt: 0 },
    { action_type: 'click', locator_value_1: '#a', capturedAt: 1000 },
    { action_type: 'click', locator_value_1: '#a', capturedAt: 1350 },
    { action_type: 'dblclick', locator_value_1: '#a', capturedAt: 1360 },
  ])), ['click', 'dblclick']);
  // No capture times (legacy rows): nothing is assumed.
  assert.deepEqual(types(filterActions([
    { action_type: 'click', locator_value_1: '#a' },
    { action_type: 'dblclick', locator_value_1: '#a' },
  ])), ['click', 'dblclick']);
});

test('a click immediately before a check on the same element is removed (it would untick what check ticks)', () => {
  assert.deepEqual(types(filterActions([
    { action_type: 'click', locator_value_1: '#terms', capturedAt: 10 },
    { action_type: 'check', locator_value_1: '#terms', value: 'true', capturedAt: 11 },
  ])), ['check']);
  assert.deepEqual(types(filterActions([
    { action_type: 'click', locator_value_1: 'label[for=terms]', capturedAt: 10 },
    { action_type: 'check', locator_value_1: '#terms', value: 'true', capturedAt: 11 },
  ])), ['click', 'check']);
});

test('the new step types are never collapsed, however often they repeat', () => {
  const press = (t) => ({ action_type: 'press', locator_value_1: '#list', value: 'ArrowDown', capturedAt: t });
  assert.equal(filterActions([press(1), press(2), press(3)]).length, 3);
  for (const type of ['hover', 'dialog', 'wait-for-url', 'upload', 'rightclick', 'dblclick', 'check']) {
    const same = { action_type: type, locator_value_1: '#x', value: 'v', capturedAt: 5 };
    assert.equal(filterActions([{ ...same }, { ...same }]).length, 2, type);
  }
  // press on the page (no locator) and a click after a hover on the same element stay too.
  assert.equal(filterActions([{ action_type: 'press', value: 'Escape' }, { action_type: 'press', value: 'Escape' }]).length, 2);
  assert.deepEqual(types(filterActions([{ action_type: 'hover', locator_value_1: '#m', capturedAt: 1 }, { action_type: 'click', locator_value_1: '#m', capturedAt: 2 }])), ['hover', 'click']);
});

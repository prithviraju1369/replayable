import test from 'node:test';
import assert from 'node:assert/strict';
import { menuPlace } from './menuPlace.ts';

const view = { width: 1280, height: 800 };
const menu = { width: 208, height: 180 };

test('a menu opens under its button, lined up with the edge asked for', () => {
  const button = { top: 200, bottom: 228, left: 1100, right: 1128 };
  assert.deepEqual(menuPlace(button, menu, view, 'right'), { top: 232, left: 920, maxHeight: 560 });
  assert.deepEqual(menuPlace(button, menu, view, 'left'), { top: 232, left: 1064, maxHeight: 560 });
});

test('on the last rows of a list it opens upwards instead of running off the page', () => {
  const button = { top: 740, bottom: 768, left: 1100, right: 1128 };
  const p = menuPlace(button, menu, view);
  assert.equal(p.top, 740 - 4 - 180);
  assert.ok(p.top + menu.height <= button.top);
});

test('it never leaves the screen: kept inside both sides, and scrolls inside itself when it is taller than the room', () => {
  assert.equal(menuPlace({ top: 100, bottom: 128, left: 4, right: 32 }, menu, view, 'right').left, 8);
  assert.equal(menuPlace({ top: 100, bottom: 128, left: 1250, right: 1278 }, menu, view, 'left').left, 1280 - 208 - 8);
  const tall = menuPlace({ top: 300, bottom: 328, left: 600, right: 628 }, { width: 208, height: 900 }, view);
  assert.deepEqual([tall.top, tall.maxHeight], [332, 460], 'more room below: it stays below and gets a height to scroll in');
  const low = menuPlace({ top: 600, bottom: 628, left: 600, right: 628 }, { width: 208, height: 900 }, view);
  assert.deepEqual([low.top, low.maxHeight], [8, 588], 'more room above: it fills the room above');
});

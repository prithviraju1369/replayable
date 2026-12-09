import test from 'node:test';
import assert from 'node:assert/strict';
import { screenOf } from './runService.js';

// The run page's header says the size of the window for every run that knows it (usability review, 2026-12-07).
test('every run says the size of its window where it is known', () => {
  // At the size the test was recorded at.
  assert.deepEqual(screenOf({ device_profile: 'desktop', viewport: { width: 1280, height: 900 }, execution: 'hosted' }), { width: 1280, height: 900 });
  // A device was named (as "Run again" names it), or the test has no recorded size: the device's own window.
  assert.deepEqual(screenOf({ device_profile: 'desktop', viewport: null, execution: 'hosted' }), { width: 1920, height: 1080 });
  assert.deepEqual(screenOf({ device_profile: 'laptop', viewport: null, execution: 'local' }), { width: 1366, height: 768 });
  assert.deepEqual(screenOf({ device_profile: 'desktop', viewport: null, execution: null }), { width: 1920, height: 1080 }, 'also a run that has not started or failed before it did');
  // In the person's own browser: the window their recorder reported, and nothing made up before it did.
  assert.deepEqual(screenOf({ device_profile: 'desktop', viewport: { width: 1280, height: 813 }, execution: 'browser' }), { width: 1280, height: 813 });
  assert.equal(screenOf({ device_profile: 'desktop', viewport: null, execution: 'browser' }), null);
  // A phone names its device; no window size beside it.
  assert.equal(screenOf({ device_profile: 'iphone-15', viewport: null, execution: 'hosted' }), null);
  assert.equal(screenOf(null), null);
  assert.equal(screenOf({ device_profile: 'desktop', viewport: { width: 5, height: 5 } , execution: 'browser' }), null, 'a size that cannot be is not said');
});

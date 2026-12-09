import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sizeWords, deviceChoice, recordedChoice, runScreen, ranAsRecorded, batchScreen, deviceName, EACH_AS_RECORDED } from './screenWords.ts';

const devices = [{ id: 'desktop', label: 'Desktop', viewport: { width: 1920, height: 1080 } }, { id: 'laptop', label: 'Laptop', viewport: { width: 1366, height: 768 } }, { id: 'iphone-15', label: 'iPhone 15', viewport: { width: 393, height: 659 } }];

test('a size is its numbers', () => {
  assert.equal(sizeWords({ width: 1280, height: 900 }), '1280 × 900');
  assert.equal(sizeWords(null), null);
  assert.equal(sizeWords({ width: 0, height: 900 }), null);
});

test('a choice in a list names the size by its numbers: the device in front, or "as recorded" behind', () => {
  assert.equal(deviceChoice(devices[0]), 'Desktop (1920 × 1080)');
  assert.equal(deviceChoice(devices[2]), 'iPhone 15 (393 × 659)');
  assert.equal(deviceChoice({ label: 'Desktop' }), 'Desktop');
  assert.equal(recordedChoice({ width: 1280, height: 900 }), '1280 × 900 (as recorded)');
});

test('a run says its screen the same way on every page', () => {
  // At the size the test was recorded at (no device was named).
  assert.equal(runScreen({ device_profile: 'desktop', viewport: { width: 1280, height: 900 }, screen: { width: 1280, height: 900 }, execution: 'hosted' }), '1280 × 900 (as recorded)');
  // A device was named, or the test has no recorded size: "Desktop" with its numbers, never alone.
  assert.equal(runScreen({ device_profile: 'desktop', viewport: null, screen: { width: 1920, height: 1080 }, execution: 'hosted' }), 'Desktop (1920 × 1080)');
  assert.equal(runScreen({ device_profile: 'desktop', viewport: null }), 'Desktop (1920 × 1080)', 'a list row without `screen`');
  assert.equal(runScreen({ device_profile: 'laptop' }), 'Laptop (1366 × 768)');
  // A phone: its numbers when the list of devices is known, its name alone otherwise.
  assert.equal(runScreen({ device_profile: 'iphone-15' }, devices), 'iPhone 15 (393 × 659)');
  assert.equal(runScreen({ device_profile: 'iphone-15' }), 'iPhone 15');
  // In the person's own browser: the window, and nothing made up before it is known.
  assert.equal(runScreen({ device_profile: 'desktop', viewport: { width: 1440, height: 813 }, execution: 'browser' }), '1440 × 813 (your browser’s window)');
  assert.equal(runScreen({ device_profile: 'desktop', viewport: null, execution: 'browser' }), null);
  assert.equal(runScreen(null), null);
});

test('"as recorded" is a run that kept the recorded size, not one in the person\'s own browser', () => {
  assert.equal(ranAsRecorded({ device_profile: 'desktop', viewport: { width: 1280, height: 900 }, execution: 'local' }), true);
  assert.equal(ranAsRecorded({ device_profile: 'desktop', viewport: { width: 1280, height: 900 }, execution: 'browser' }), false);
  assert.equal(ranAsRecorded({ device_profile: 'desktop', viewport: null }), false);
});

test('a batch names one screen when its runs agree, and says "as recorded" when each test had its own', () => {
  const a = { device_profile: 'desktop', viewport: { width: 1280, height: 900 }, execution: 'hosted' }, b = { device_profile: 'desktop', viewport: { width: 1440, height: 900 }, execution: 'hosted' }, plain = { device_profile: 'desktop', viewport: null, execution: 'hosted' };
  assert.equal(batchScreen([a, a]), '1280 × 900 (as recorded)');
  assert.equal(batchScreen([a, b]), EACH_AS_RECORDED);
  assert.equal(batchScreen([a, plain]), EACH_AS_RECORDED);
  assert.equal(batchScreen([plain, plain]), 'Desktop (1920 × 1080)');
  assert.equal(batchScreen([], 'laptop'), 'Laptop (1366 × 768)');
});

test('a device id reads as a name when the list is not loaded', () => {
  assert.equal(deviceName('iphone-15'), 'iPhone 15');
  assert.equal(deviceName(null), 'Desktop');
  assert.equal(deviceName('ipad-pro-11', [{ id: 'ipad-pro-11', label: 'iPad Pro 11' }]), 'iPad Pro 11');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contextOptionsForDevice, mobileEmulationError } from './devices.js';

test('no profile keeps the historical desktop context', () => {
  const o = contextOptionsForDevice(null, { defaultUserAgent: 'UA' });
  assert.deepEqual(o.viewport, { width: 1920, height: 1080 });
  assert.equal(o.userAgent, 'UA');
});

test('a Playwright-backed profile emulates the device (touch, mobile, scale, user agent)', () => {
  const o = contextOptionsForDevice({ id: 'pixel-7', playwright: 'Pixel 7', viewport: { width: 1, height: 1 } });
  assert.equal(o.isMobile, true);
  assert.equal(o.hasTouch, true);
  assert.equal(o.deviceScaleFactor, 2.625);
  assert.deepEqual(o.viewport, { width: 412, height: 839 });
  assert.match(o.userAgent, /Android/);
  assert.equal('defaultBrowserType' in o, false);
});

test('a profile without a Playwright name, or with an unknown one, falls back to its viewport', () => {
  assert.deepEqual(contextOptionsForDevice({ id: 'laptop', playwright: null, viewport: { width: 1366, height: 768 } }, { defaultUserAgent: 'UA' }), { viewport: { width: 1366, height: 768 }, userAgent: 'UA' });
  assert.deepEqual(contextOptionsForDevice({ id: 'x', playwright: 'Not A Device', viewport: { width: 10, height: 20 } }).viewport, { width: 10, height: 20 });
});

test('phone and tablet emulation is Chromium only: any other engine is refused with the reason', () => {
  const phone = { id: 'iphone-15', label: 'iPhone 15', playwright: 'iPhone 15' };
  assert.equal(mobileEmulationError(phone, 'chromium'), null);
  assert.equal(mobileEmulationError(phone, undefined), null);
  assert.match(mobileEmulationError(phone, 'firefox'), /iPhone 15 cannot be emulated in Firefox/);
  assert.match(mobileEmulationError(phone, 'webkit'), /WebKit/);
  assert.equal(mobileEmulationError({ id: 'laptop', label: 'Laptop', viewport: { width: 1366, height: 768 }, playwright: null }, 'firefox'), null);
  assert.throws(() => contextOptionsForDevice(phone, { engine: 'firefox' }), err => err.code === 'DEVICE_ENGINE');
  assert.deepEqual(contextOptionsForDevice({ id: 'laptop', viewport: { width: 1366, height: 768 }, playwright: null }, { engine: 'firefox' }), { viewport: { width: 1366, height: 768 } });
  assert.equal(contextOptionsForDevice(null, { engine: 'webkit' }).userAgent, undefined, "the engine's own user agent is kept");
});

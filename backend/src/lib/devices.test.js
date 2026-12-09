import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_PROFILES, getDeviceProfile, requireDeviceProfile, DEFAULT_DEVICE, deviceEngineRefusal, requireDeviceForEngines } from './devices.js';

test('ids are unique, every profile has a viewport and a kind', () => {
  const ids = DEVICE_PROFILES.map(d => d.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const d of DEVICE_PROFILES) {
    assert.ok(d.viewport.width > 0 && d.viewport.height > 0, d.id);
    assert.ok(['desktop', 'phone', 'tablet'].includes(d.kind), d.id);
  }
});

test('the default is the historical desktop viewport', () => {
  assert.equal(getDeviceProfile(undefined).id, DEFAULT_DEVICE);
  assert.deepEqual(getDeviceProfile(null).viewport, { width: 1920, height: 1080 });
});

test('unknown ids are rejected with a 400', () => {
  assert.equal(requireDeviceProfile('pixel-7').playwright, 'Pixel 7');
  assert.throws(() => requireDeviceProfile('nokia-3310'), (e) => e.status === 400 && /Unknown device/.test(e.message));
});

test('phone and tablet profiles are refused on any engine but Chromium, desktop sizes never', () => {
  const phone = getDeviceProfile('iphone-15'); const tablet = getDeviceProfile('ipad'); const laptop = getDeviceProfile('laptop');
  assert.equal(deviceEngineRefusal(phone, 'chromium'), null);
  assert.equal(deviceEngineRefusal(phone, null), null);
  assert.match(deviceEngineRefusal(phone, 'firefox', 'Firefox'), /^iPhone 15 cannot be emulated in Firefox: phone and tablet emulation needs Chromium/);
  assert.match(deviceEngineRefusal(tablet, 'webkit', "WebKit (Safari's engine)"), /iPad cannot be emulated in WebKit/);
  assert.equal(deviceEngineRefusal(laptop, 'firefox'), null);
  assert.equal(deviceEngineRefusal(getDeviceProfile('desktop'), 'webkit'), null);
  // Built-in engines ({ id }) and BrowserStack targets ({ engine }) alike.
  assert.doesNotThrow(() => requireDeviceForEngines(phone, [{ id: 'chromium', label: 'Chromium' }, { id: 'edge-win11', engine: 'chromium', label: 'Edge' }]));
  assert.throws(() => requireDeviceForEngines(phone, [{ id: 'chromium', label: 'Chromium' }, { id: 'firefox', label: 'Firefox' }]), err => err.status === 400 && err.code === 'DEVICE_ENGINE');
  assert.throws(() => requireDeviceForEngines(phone, [{ id: 'firefox-win11', engine: 'firefox', label: 'Firefox' }]), err => err.status === 400);
  assert.doesNotThrow(() => requireDeviceForEngines(laptop, [{ id: 'firefox', label: 'Firefox' }, { id: 'webkit-mac', engine: 'webkit', label: 'WebKit' }]));
  for (const d of DEVICE_PROFILES) assert.equal(!!d.playwright, d.kind !== 'desktop', `${d.id}: every phone/tablet profile is a mobile descriptor`);
});

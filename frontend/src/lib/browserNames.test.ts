import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GRID_BROWSERS } from '../../../backend/src/lib/browserstack.js';
import { GRID_NAMES, BROWSER_NAMES, ENGINE_SMALL_PRINT, DEFAULT_BROWSER, DEVICE_LABEL, engineName, engineNames, browserWords, gridLabel, browserOfRun } from './browserNames.ts';

// The QA-terms review of 2026-12-07 (N11): the batch form, the run dialog and the run page each had
// their own names for the three built-in browsers.
test('one list of browser names: the name people know; the engine only in the small print', () => {
  assert.deepEqual(BROWSER_NAMES, { chromium: 'Chrome', firefox: 'Firefox', webkit: 'Safari' });
  assert.equal(DEFAULT_BROWSER, 'Chrome');
  assert.deepEqual(['chromium', 'firefox', 'webkit', 'WEBKIT', 'edge', '', null].map(engineName), ['Chrome', 'Firefox', 'Safari', 'Safari', 'edge', '', '']);
  assert.equal(engineNames(['firefox']), 'Firefox');
  assert.equal(engineNames(['firefox', 'webkit']), 'Firefox and Safari');
  assert.equal(engineNames(['chromium', 'firefox', 'webkit'], 'or'), 'Chrome, Firefox or Safari');
  // no engine name in a browser's name (the third look of 2026-12-07); what really runs is said once, small
  for (const name of Object.values(BROWSER_NAMES)) assert.doesNotMatch(name, /Chromium|WebKit|\(/);
  assert.match(ENGINE_SMALL_PRINT, /Chromium/); assert.match(ENGINE_SMALL_PRINT, /WebKit/); assert.match(ENGINE_SMALL_PRINT, /not Apple’s own app/);
});

test('every BrowserStack browser a batch plan may name has a name, the one its runs show', () => {
  assert.deepEqual(Object.keys(GRID_NAMES).sort(), GRID_BROWSERS.map((b: any) => b.id).sort());
  for (const b of GRID_BROWSERS as any[]) assert.equal(engineName(b.id), gridLabel({ provider: 'browserstack', ...b }).replace(' · ', ' on '));
  assert.equal(engineNames(['chromium', 'edge-win11']), 'Chrome and Edge on Windows 11');
});

test('a run names its browser from the same list, whatever was stored with it', () => {
  // no browser asked for: the usual one
  assert.equal(gridLabel(null), ''); assert.equal(browserOfRun(null), 'Chrome'); assert.equal(browserOfRun(undefined), 'Chrome');
  // the built-in engines, as the server stores them (backend lib/browserstack.js engineRunColumn)
  assert.equal(browserOfRun({ provider: 'local', id: 'chromium', engine: 'chromium', label: 'Chromium' }), 'Chrome');
  assert.equal(browserOfRun({ provider: 'local', id: 'firefox', engine: 'firefox', label: 'Firefox' }), 'Firefox');
  assert.equal(browserOfRun({ provider: 'local', id: 'webkit', engine: 'webkit', label: "WebKit (Safari's engine)" }), 'Safari');
  // a run stored before a relabel: the engine decides
  assert.equal(gridLabel({ provider: 'local', engine: 'webkit', label: 'Safari (WebKit)' }), 'Safari');
  assert.equal(gridLabel({ provider: 'local', engine: 'webkit', label: 'WebKit' }), 'Safari');
  // BrowserStack: the browser's own name and the system; its WebKit is named as the built-in one
  assert.equal(gridLabel({ provider: 'browserstack', id: 'edge-win11', label: 'Edge', browser: 'edge', browserVersion: 'latest', os: 'Windows', osVersion: '11', engine: 'chromium' }), 'Edge · Windows 11');
  assert.equal(gridLabel({ provider: 'browserstack', id: 'chrome-mac', label: 'Chrome', browser: 'chrome', browserVersion: '131', os: 'OS X', osVersion: 'Sonoma', engine: 'chromium' }), 'Chrome 131 · OS X Sonoma');
  assert.equal(gridLabel({ provider: 'browserstack', id: 'webkit-mac', label: "WebKit (Safari's engine)", browser: 'playwright-webkit', browserVersion: 'latest', os: 'OS X', osVersion: 'Sonoma', engine: 'webkit' }), 'Safari · OS X Sonoma');
  assert.equal(gridLabel({ provider: 'browserstack', id: 'firefox-win11', label: 'Firefox', browser: 'playwright-firefox', browserVersion: 'latest', os: 'Windows', osVersion: '11', engine: 'firefox' }), 'Firefox · Windows 11');
});

test('a name the server says is shown in the words of the list', () => {
  assert.equal(browserWords('Chromium'), 'Chrome');
  assert.equal(browserWords("WebKit (Safari's engine)"), 'Safari');
  assert.equal(browserWords("WebKit (Safari's engine) · OS X Sonoma"), 'Safari · OS X Sonoma');
  assert.equal(browserWords('Safari (WebKit)'), 'Safari');
  assert.equal(browserWords('Firefox 131 · Windows 11'), 'Firefox 131 · Windows 11');
  assert.equal(browserWords('Edge'), 'Edge'); assert.equal(browserWords('Chrome'), 'Chrome');
  assert.equal(browserWords(''), ''); assert.equal(browserWords(null), '');
});

test('the list that holds phones and window sizes is "Device or screen size"', () => {
  assert.equal(DEVICE_LABEL, 'Device or screen size');
});

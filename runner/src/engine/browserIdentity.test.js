import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserChannel, localeOptions, isValidLocale, isValidTimezone } from './browserIdentity.js';

test('browserChannel accepts installed-browser channels only', () => {
  assert.equal(browserChannel({ RUNNER_BROWSER_CHANNEL: 'chrome' }), 'chrome');
  assert.equal(browserChannel({ RUNNER_BROWSER_CHANNEL: ' MSEdge ' }), 'msedge');
  assert.equal(browserChannel({ RUNNER_BROWSER_CHANNEL: 'firefox' }), null);
  assert.equal(browserChannel({}), null);
});

test('localeOptions takes valid settings and falls back on anything else', () => {
  assert.deepEqual(localeOptions(null), { locale: 'en-US', timezoneId: 'America/New_York' });
  assert.deepEqual(localeOptions({ locale: 'en-GB', timezoneId: 'Europe/London' }), { locale: 'en-GB', timezoneId: 'Europe/London' });
  assert.deepEqual(localeOptions({ locale: 'not a locale', timezoneId: 'Mars/Olympus' }), { locale: 'en-US', timezoneId: 'America/New_York' });
  assert.deepEqual(localeOptions({ locale: 'de-DE' }), { locale: 'de-DE', timezoneId: 'America/New_York' });
  assert.equal(isValidLocale('zh-Hant-TW'), true);
  assert.equal(isValidLocale('en_US'), false);
  assert.equal(isValidTimezone('Asia/Kolkata'), true);
  assert.equal(isValidTimezone(''), false);
});

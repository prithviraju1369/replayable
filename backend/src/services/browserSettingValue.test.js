import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserSettingValue } from './environmentService.js';

test('a language or timezone a run would not know is refused, not saved', () => {
  assert.equal(browserSettingValue('BROWSER_TIMEZONE', ' Europe/Berlin '), 'Europe/Berlin');
  assert.equal(browserSettingValue('BROWSER_LOCALE', 'en-IN'), 'en-IN');
  assert.equal(browserSettingValue('BROWSER_TIMEZONE', ''), '');
  assert.equal(browserSettingValue('SHOP_NAME', 'german please'), 'german please');
  for (const [key, value] of [['BROWSER_TIMEZONE', 'Not/AZone'], ['BROWSER_LOCALE', 'german please'], ['BROWSER_TIMEZONE', '{{ZONE}}']]) {
    assert.throws(() => browserSettingValue(key, value), e => e.status === 400 && e.code === 'INVALID_BROWSER_SETTING');
  }
});

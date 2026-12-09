import { test } from 'node:test';
import assert from 'node:assert/strict';
import { headersFromVariables, sanitizeHeaders, proxyFromVariables, browserSettingsFromVariables, capturedHeadersForSession } from './requestHeaders.js';

test('HEADER_ variables become request headers, others are ignored', () => {
  assert.deepEqual(headersFromVariables({ HEADER_X_QA_BYPASS: 'abc', HEADER_Authorization: 'Bearer t', BASE_URL: 'https://x', HEADER_: 'nope', HEADER_EMPTY: '' }),
    { 'X-QA-BYPASS': 'abc', Authorization: 'Bearer t' });
  assert.deepEqual(headersFromVariables(), {});
});

test('sanitizeHeaders keeps well-formed custom headers and drops credentials, hop-by-hop and junk', () => {
  assert.deepEqual(sanitizeHeaders({ 'X-QA-Bypass': 'abc', Cookie: 'a=b', Authorization: 'x', Host: 'h', 'Bad Name': 'v', 'X-Multi': 'a\r\nb', 'X-Empty': '', 'X-Num': 5 }), { 'X-QA-Bypass': 'abc' });
  assert.deepEqual(sanitizeHeaders(null), {});
  assert.deepEqual(sanitizeHeaders(['x']), {});
});

test('proxyFromVariables parses PROXY_URL with optional credentials and rejects junk', () => {
  assert.deepEqual(proxyFromVariables({ PROXY_URL: 'http://us.proxy.example:8080' }), { server: 'http://us.proxy.example:8080' });
  assert.deepEqual(proxyFromVariables({ PROXY_URL: 'http://me%40co:p%40ss@10.0.0.5:3128' }), { server: 'http://10.0.0.5:3128', username: 'me@co', password: 'p@ss' });
  assert.deepEqual(proxyFromVariables({ PROXY_URL: 'socks5://127.0.0.1:1080' }), { server: 'socks5://127.0.0.1:1080' });
  assert.equal(proxyFromVariables({ PROXY_URL: 'ftp://x' }), null);
  assert.equal(proxyFromVariables({ PROXY_URL: 'not a url' }), null);
  assert.equal(proxyFromVariables({}), null);
});

test('capturedHeadersForSession keeps only headers seen on the sites the session recorded on', () => {
  const actions = [{ url: 'https://www.site.test/login' }, { url: 'https://www.site.test/home' }];
  const body = { requestHeadersByHost: { 'www.google.com': { 'X-Thing': 'g' }, 'www.site.test': { 'X-QA-Bypass': 's', Cookie: 'no' } } };
  assert.deepEqual(capturedHeadersForSession(body, actions), { 'X-QA-Bypass': 's' });
  assert.deepEqual(capturedHeadersForSession({ requestHeadersByHost: { 'other.test': { 'X-A': '1' } } }, actions), {}, 'other sites ignored');
  assert.deepEqual(capturedHeadersForSession({ requestHeaders: { 'X-Old': 'v' } }, actions), { 'X-Old': 'v' }, 'flat map from older extensions still accepted');
  assert.deepEqual(capturedHeadersForSession(null, actions), {});
});

test('browserSettingsFromVariables takes a valid locale and timezone and drops junk', () => {
  assert.deepEqual(browserSettingsFromVariables({ BROWSER_LOCALE: 'en-gb', BROWSER_TIMEZONE: 'Europe/London' }), { locale: 'en-GB', timezoneId: 'Europe/London' });
  assert.deepEqual(browserSettingsFromVariables({ BROWSER_LOCALE: ' de-DE ' }), { locale: 'de-DE' });
  assert.deepEqual(browserSettingsFromVariables({ BROWSER_LOCALE: 'en_US', BROWSER_TIMEZONE: 'Asia/Kolkata' }), { timezoneId: 'Asia/Kolkata' });
  assert.equal(browserSettingsFromVariables({ BROWSER_LOCALE: 'not a locale', BROWSER_TIMEZONE: 'Mars/Olympus' }), null);
  assert.equal(browserSettingsFromVariables({}), null);
});

test('a location and what the site may do without asking', async () => {
  const { locationOf, allowOf } = await import('./requestHeaders.js');
  assert.deepEqual(browserSettingsFromVariables({ BROWSER_LOCATION: '12.9716, 77.5946' }), { geolocation: { latitude: 12.9716, longitude: 77.5946 }, allow: ['location'] }, 'a location is of no use to a site that may not read it');
  assert.deepEqual(browserSettingsFromVariables({ BROWSER_LOCATION: '-33.8688 151.2093', BROWSER_ALLOW: 'Notifications, clipboard' }), { geolocation: { latitude: -33.8688, longitude: 151.2093 }, allow: ['location', 'notifications', 'clipboard'] });
  assert.deepEqual(browserSettingsFromVariables({ BROWSER_ALLOW: 'camera; mic, geolocation, fly' }), { allow: ['location', 'camera', 'microphone'] });
  assert.equal(browserSettingsFromVariables({ BROWSER_LOCATION: 'Bengaluru', BROWSER_ALLOW: 'everything' }), null);
  for (const bad of ['91, 10', '10, 181', '12.9716', 'a, b', '', null, 12]) assert.equal(locationOf(bad), null, String(bad));
  assert.deepEqual(locationOf('0, 0'), { latitude: 0, longitude: 0 });
  assert.deepEqual(allowOf(undefined), []);
});

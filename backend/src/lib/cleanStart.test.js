import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanStart, siteOf } from './cleanStart.js';

test('the site a host belongs to', () => {
  const want = { 'shop.acme.com': 'acme.com', 'acme.com': 'acme.com', 'www.acme.co.uk': 'acme.co.uk', 'acme.in': 'acme.in', 'a.acme.co.in': 'acme.co.in', localhost: 'localhost', '10.0.0.4': '10.0.0.4', 'mine.vercel.app': 'mine.vercel.app', 'x.y.vercel.app': 'x.y.vercel.app' };
  for (const [host, site] of Object.entries(want)) assert.equal(siteOf(host), site, host);
});
const nav = (url) => ({ action_type: 'navigate', url }), pwd = (url) => ({ action_type: 'fill', input_type: 'password', url });

test('a test that signs in needs a clean start; one that only shops is offered it', () => {
  const signsIn = cleanStart([nav('https://www.shop.com/'), pwd('https://account.shop.com/in')], ['https://account.shop.com', 'https://pay.example', 'https://www.shop.com']);
  assert.deepEqual(signsIn, { host: 'shop.com', site: 'shop.com', origins: ['https://account.shop.com', 'https://www.shop.com'], advised: true }, 'the payment site is left alone');
  assert.equal(cleanStart([nav('https://shop.com/')], ['https://shop.com']).advised, false);
});
test('a sign-in at another company, or at a site used for everything, is never suggested', () => {
  assert.equal(cleanStart([nav('https://shop.com/'), pwd('https://accounts.google.com/x')], []).advised, false);
  assert.equal(cleanStart([nav('https://mail.google.com/'), pwd('https://accounts.google.com/x')], []).advised, false);
});
test('the dashboard itself is never offered; another site on the same computer is', () => {
  assert.equal(cleanStart([nav('https://localhost:3000/x')], [], 'https://localhost:3000'), null);
  assert.equal(cleanStart([nav('http://localhost:4500/')], [], 'http://localhost:3331').host, 'localhost');
});
test('no web page, nothing to forget', () => {
  assert.equal(cleanStart([], []), null);
  assert.equal(cleanStart([{ url: 'about:blank' }], []), null);
});

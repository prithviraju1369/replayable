import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stateForSites, valuesToHand, takeHandover, startFrom } from './handover.js';

const state = {
  cookies: [
    { name: 'session', value: 's1', domain: '.saucedemo.com', path: '/' },
    { name: 'sid', value: 's2', domain: 'www.saucedemo.com', path: '/' },
    { name: 'track', value: 'x', domain: '.ads.example.net', path: '/' },
  ],
  origins: [
    { origin: 'https://www.saucedemo.com', localStorage: [{ name: 'cart', value: '[4]' }] },
    { origin: 'https://ads.example.net', localStorage: [{ name: 'id', value: '9' }] },
  ],
};

test('only the tested site\'s cookies and stored values are taken', () => {
  const kept = stateForSites(state, new Set(['saucedemo.com']));
  assert.deepEqual(kept.cookies.map(c => c.name), ['session', 'sid']);
  assert.deepEqual(kept.origins.map(o => o.origin), ['https://www.saucedemo.com']);
});

test('remembered values: names and text only', () => {
  assert.deepEqual(valuesToHand({ ORDER_ID: 12, 'bad name': 'x', OBJ: { a: 1 }, NOTE: 'ok' }), { ORDER_ID: '12', NOTE: 'ok' });
});

test('a run starts with what was handed on, for its own sites only', () => {
  const h = takeHandover({ state, remembered: { ORDER_ID: 'A-1' }, sites: new Set(['saucedemo.com', 'example.net']) });
  assert.equal(h.cookies.length, 3);
  const start = startFrom(h, new Set(['saucedemo.com']));
  assert.deepEqual(start.storageState.cookies.map(c => c.name), ['session', 'sid']);
  assert.deepEqual(start.values, { ORDER_ID: 'A-1' });
  assert.equal(startFrom(h, new Set(['other.org'])).storageState, null, 'another site gets no cookie');
  assert.deepEqual(startFrom(null, new Set()), { storageState: null, values: {}, url: null });
});

test('the page a run ended on is handed on, for the tested sites only (a test recorded after a helper starts there)', () => {
  const sites = new Set(['example.com']);
  const h = takeHandover({ state: {}, remembered: {}, sites, url: 'https://shop.example.com/inventory.html?x=1' });
  assert.equal(h.url, 'https://shop.example.com/inventory.html?x=1');
  assert.equal(takeHandover({ state: {}, remembered: {}, sites, url: 'https://other.example.org/' }).url, undefined);
  assert.equal(takeHandover({ state: {}, remembered: {}, sites, url: 'file:///etc/passwd' }).url, undefined);
  assert.equal(takeHandover({ state: {}, remembered: {}, sites, url: 'about:blank' }).url, undefined);
  assert.equal(startFrom(h, sites).url, 'https://shop.example.com/inventory.html?x=1');
  assert.equal(startFrom(h, new Set(['example.org'])).url, null, 'never another site\'s page');
  assert.equal(startFrom({ url: 'javascript:alert(1)' }, sites).url, null);
});

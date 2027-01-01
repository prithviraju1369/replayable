import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shopAddress, shopOrigin } from './practiceShop.js';

test('the practice shop is on its own address, never on the dashboard’s', () => {
  assert.equal(shopOrigin({}), 'http://localhost:4400');
  assert.equal(shopOrigin({ DASHBOARD_URL: 'http://127.0.0.1:3000' }), 'http://localhost:4400');
  assert.equal(shopAddress('/demo', {}), 'http://localhost:4400/demo');
  assert.equal(shopAddress('/demo/product?id=2', {}), 'http://localhost:4400/demo/product?id=2');
});

test('on a server with another address: where PRACTICE_SHOP_URL says, or shown by the server itself', () => {
  const server = { DASHBOARD_URL: 'https://qa.example.com' };
  assert.equal(shopAddress('/demo', server), null);
  assert.equal(shopAddress('/demo/login', { ...server, PRACTICE_SHOP_URL: 'https://shop.example.com/demo/' }), 'https://shop.example.com/demo/login');
  assert.equal(shopAddress('/demo', { ...server, PRACTICE_SHOP_URL: 'javascript:alert(1)' }), null);
});

test('only the shop’s own paths are sent on, and never to another host', () => {
  for (const url of ['/demos', '/api/demo', '//evil.example/demo', '/', '']) assert.equal(shopAddress(url, {}), null, url);
  assert.equal(new URL(shopAddress('/demo/..//evil.example', {})).host, 'localhost:4400');
});

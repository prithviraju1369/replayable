import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathMatchesPattern, urlPatternOf, waitForUrlMessage } from './urlPattern.js';

test('pathMatchesPattern: pathname only, * is exactly one segment, trailing slash ignored', () => {
  assert.equal(pathMatchesPattern('/orders/*', 'https://shop.test/orders/123?tab=1#top'), true);
  assert.equal(pathMatchesPattern('/orders/*', 'https://shop.test/orders/123/'), true);
  assert.equal(pathMatchesPattern('/orders/*/', 'https://other.test/orders/abc'), true);
  assert.equal(pathMatchesPattern('/orders/*', 'https://shop.test/orders'), false);
  assert.equal(pathMatchesPattern('/orders/*', 'https://shop.test/orders/1/items'), false);
  assert.equal(pathMatchesPattern('/orders/*', 'https://shop.test/Orders/1'), false);
  assert.equal(pathMatchesPattern('/', 'https://shop.test'), true);
  assert.equal(pathMatchesPattern('/', 'https://shop.test/cart'), false);
  assert.equal(pathMatchesPattern('/a%20b', 'https://shop.test/a b'), true);
  assert.equal(pathMatchesPattern('https://rec.test/orders/*', 'https://replay.test/orders/9'), true);
  assert.equal(pathMatchesPattern('/x', 'about:blank'), false);
});

test('urlPatternOf falls back to the recorded url; the failure message is the contract one', () => {
  assert.equal(urlPatternOf({ value: '/orders/*', url: 'https://a/orders/1' }), '/orders/*');
  assert.equal(urlPatternOf({ value: null, url: 'https://a/orders/1?x=1' }), '/orders/1');
  assert.equal(urlPatternOf({ value: null, url: null }), null);
  assert.equal(waitForUrlMessage('/orders/*', 'https://a/login'), 'Expected the previous step to lead to /orders/*, but the page is on https://a/login');
});

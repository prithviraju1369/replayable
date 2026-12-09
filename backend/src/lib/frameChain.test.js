import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeFrameChain, sanitizeViewport } from './frameChain.js';

test('a frame chain keeps declared fields only', () => {
  const chain = sanitizeFrameChain([{ selectors: ['#pay', '', 7, '//iframe[1]'], url: 'https://pay.example/form', name: 'pay', extra: 'x' }]);
  assert.deepEqual(chain, [{ selectors: ['#pay', '//iframe[1]'], url: 'https://pay.example/form', name: 'pay' }]);
});

test('a frame chain arrives as JSON text too', () => {
  assert.deepEqual(sanitizeFrameChain('[{"selectors":["#a"]}]'), [{ selectors: ['#a'], url: null, name: null }]);
});

test('nothing, an empty list, a hop nothing can find and too many hops are no chain', () => {
  assert.equal(sanitizeFrameChain(null), null);
  assert.equal(sanitizeFrameChain([]), null);
  assert.equal(sanitizeFrameChain('not json'), null);
  assert.equal(sanitizeFrameChain([{ selectors: [], url: '' }]), null);
  assert.equal(sanitizeFrameChain(Array.from({ length: 7 }, () => ({ selectors: ['#a'] }))), null);
});

test('a hop with only an address is kept', () => {
  assert.deepEqual(sanitizeFrameChain([{ url: 'http://localhost:8941/frame' }]), [{ selectors: [], url: 'http://localhost:8941/frame', name: null }]);
});

test('viewport: whole pixels within a window, else not known', () => {
  assert.deepEqual(sanitizeViewport({ width: 1440.4, height: '900' }), { width: 1440, height: 900 });
  assert.equal(sanitizeViewport({ width: 10, height: 900 }), null);
  assert.equal(sanitizeViewport({ width: 'x', height: 900 }), null);
  assert.equal(sanitizeViewport(null), null);
});

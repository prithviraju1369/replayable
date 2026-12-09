import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onAnotherPage, pictureBoxFor } from './pageAddress.js';
const at = (url: string, page_url: string, more = {}) => onAnotherPage({ status: 'failed', action_type: 'click', url, page_url, ...more });
test('a failed step on another page is told; ids, hosts and what follows ? are not', () => {
  assert.equal(at('https://a.test/inventory.html', 'https://a.test/'), true);
  assert.equal(at('https://a.test/orders/1041', 'https://staging.test/orders/7?…'.replace('?…', '…')), false);
  assert.equal(at('https://a.test/cart?x=1', 'https://a.test/cart…'), false);
  assert.equal(at('https://a.test/reset/KiwiLemon/x', 'https://a.test/reset/•••/x'), false);
  assert.equal(at('https://a.test/x', 'https://a.test/y', { status: 'passed' }), false);
  assert.equal(at('https://a.test/x', 'https://a.test/y', { action_type: 'wait-for-url' }), false);
  assert.equal(onAnotherPage({ status: 'failed', url: 'https://a.test/x', page_url: null }), false);
});

test('a step that compared a remembered value and took no picture has no picture box; any other step keeps it', () => {
  assert.equal(pictureBoxFor({ visual_comparison: { kind: 'condition', when: 'value' } }, false), false);
  assert.equal(pictureBoxFor({ visual_comparison: { kind: 'condition', when: 'value' } }, true), true);
  assert.equal(pictureBoxFor({ visual_comparison: { kind: 'condition', when: 'shown' } }, false), true);
  assert.equal(pictureBoxFor({ visual_comparison: null }, false), true, 'No screenshot for this step: said, as before');
});

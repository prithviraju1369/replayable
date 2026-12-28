import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSaid, elementRuleWords, savedValueWords } from './stepWords.js';
import { plainStep } from './stepLabels.js';
import { ruleWords } from '../../../runner/src/engine/elementFacts.js';

test('a check of how many times something is sent says the number', () => {
  const said = (expectedCalls: unknown, checks: unknown[] = []) => checkSaid({ action_type: 'assert-network-request', url: 'https://shop.example/', value: JSON.stringify({ urlPattern: '/api/orders', method: 'POST', expectedCalls, checks }) });
  assert.equal(said({ op: 'equals', value: 1 }), 'the page sends “orders” to the server exactly 1 time');
  assert.equal(said({ op: 'gte', value: 2 }), 'the page sends “orders” to the server at least 2 times');
  assert.equal(said({ op: 'lte', value: 0 }), 'the page sends “orders” to the server at most 0 times');
  // The test's page writes the same.
  assert.match(String(plainStep({ action_type: 'assert-network-request', url: 'https://shop.example/', value: JSON.stringify({ urlPattern: '/api/orders', method: 'POST', expectedCalls: { op: 'equals', value: 1 }, checks: [] }) })), /to the server exactly 1 time/);
  for (const none of [undefined, {}, { op: 'equals', value: '' }]) assert.equal(said(none), 'the page sends “orders” to the server');
});

test('aria-current reads as a person says it, the same here and in the engine', () => {
  for (const [op, value, words] of [['equals', 'page', 'is marked as the current page'], ['notEquals', 'step', 'is not marked as the current step'], ['equals', 'true', 'is marked as the current one'], ['equals', 'other', 'Current is “other”']]) {
    const rule = { kind: 'attribute', name: 'aria-current', op, value };
    assert.equal(elementRuleWords(rule), words);
    assert.equal(ruleWords(rule), words);
  }
});

test('a saved security code is not called a card number', () => {
  assert.equal(savedValueWords('{{CARD_SECURITY_CODE}}'), 'the saved security code');
  assert.equal(savedValueWords('{{CARD_NUMBER}}'), 'the saved card number');
  const typed = (value: string) => String(plainStep({ action_type: 'fill', input_type: 'password', value, locator_value_1: '#cvc' }));
  assert.match(typed('{{CARD_SECURITY_CODE}}'), /the saved security code/);
  assert.match(typed('{{PASSWORD}}'), /the saved password/);
  assert.match(typed('{{ADMIN}}'), /the saved password/);
});

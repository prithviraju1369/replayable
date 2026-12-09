import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bugTextOf, causeOf } from './bugWords.js';

const r = (sequence, status, action_type, extra = {}) => ({ sequence, status, action_type, ...extra });
test('a bug made by itself says what each step does and why it failed, never what was typed or what the site answered', () => {
  const b = bugTextOf({
    test: 'Sign in', testCase: 'TT-T2', stories: ['TT-2'], environment: 'Staging', browser: 'Firefox', withRow: true, runUrl: 'https://app.example/runs/1/results',
    results: [r(1, 'passed', 'navigate', { url: 'https://shop.example.com/login?token=SECRET123' }), r(2, 'passed', 'fill', { value: 'hunter2-password', locator_value_1: '#password' }),
      r(3, 'failed', 'assert-text-visible', { value: 'Welcome', error_message: 'Text "Welcome back, Jane Doe jane@example.com" was not visible', page_url: 'https://shop.example.com/account?session=abc' }), r(4, 'skipped', 'click')],
  });
  assert.match(b.title, /^Sign in: /);
  for (const secret of ['hunter2', 'SECRET123', 'Jane Doe', 'jane@example.com', 'session=abc']) assert.ok(!`${b.title}\n${b.text}`.includes(secret), secret);
  assert.match(b.text, /^Made by Replayable from a failed run\./); assert.match(b.text, /Test: Sign in \(TT-T2\)/); assert.match(b.text, /Story: TT-2/);
  assert.match(b.text, /What happened\nIt was not shown/); assert.match(b.text, /Environment: Staging\nBrowser: Firefox/); assert.match(b.text, /Run: https:\/\/app\.example\/runs\/1\/results$/);
  assert.ok(!b.text.includes('4.'), 'not the steps after the one that failed');
  assert.equal(bugTextOf({ test: 'x', results: [r(1, 'passed', 'click')], runUrl: 'u' }), null);
  // Only keys of Jira's own form from what the team typed beside the test.
  const k = bugTextOf({ test: 't', testCase: 'not a key [link](https://evil.example)', stories: ['TT-1', 'Checkout https://evil.example/?token=1', 'tt-2'], environment: 'https://user:pass@staging.example.com', results: [r(1, 'failed', 'click', { error_message: 'x' })], runUrl: 'u' });
  assert.match(k.text, /Test: t\n/); assert.match(k.text, /Story: TT-1, TT-2\n/); assert.ok(!k.text.includes('evil.example') && !k.text.includes('pass@'));
});

test('two failures are alike only by a step that names something, the same reason and the same page', () => {
  const f = (type, extra = {}) => [r(1, 'passed', 'navigate'), r(2, 'failed', type, { error_message: 'Element not found', page_url: 'https://shop.example.com/pay?x=1', ...extra })];
  const pay = causeOf(f('click', { locator_value_1: 'Pay' }));
  assert.ok(pay); assert.equal(causeOf(f('click', { locator_value_1: 'Pay', page_url: 'https://shop.example.com/pay?y=2' })), pay, 'the query is not the page');
  assert.notEqual(causeOf(f('click', { locator_value_1: 'Pay', page_url: 'https://shop.example.com/cart' })), pay, 'another page');
  assert.notEqual(causeOf(f('click', { locator_value_1: 'Buy' })), pay, 'another element');
  assert.notEqual(causeOf(f('click', { locator_value_1: 'Pay', error_message: 'Timeout 15000ms exceeded' })), pay, 'another reason');
  for (const type of ['assert-page', 'assert-url-contains', 'assert-accessible', 'visual-check', 'spacing-check', 'download']) assert.equal(causeOf(f(type)), null, type);
  assert.equal(causeOf(f('click', { locator_value_1: 'Pay', page_url: null })), null, 'no page known');
  assert.equal(causeOf([r(1, 'passed', 'click')]), null);
});

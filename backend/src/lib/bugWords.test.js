import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bugStep, bugTextOf, causeOf } from './bugWords.js';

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

test('a bug names an element by its words and says in the title what went wrong; what is known about bugs already made stays', () => {
  const steps = (last) => [r(1, 'passed', 'click', { locator_value_1: '#add', locators: ['#add', "//button[normalize-space(.)='Add to basket']"], visual_check_data: { label: 'Add to basket' } }),
    r(2, 'passed', 'fill', { value: 'hunter2-password', locator_value_1: '#mail', locators: ['#mail', "//input[@placeholder='Your email']"] }), r(3, 'passed', 'click', { locator_value_1: '#x', locators: ['#x'] }), last];
  const db = bugTextOf({ test: 'Buy', results: steps(r(4, 'failed', 'db-query', { value: 'SELECT secret_column', error_message: 'no rows for jane@example.com' })), runUrl: 'u' });
  assert.equal(db.title, 'Buy: step 4 failed, what the database holds is not what the test expects');
  assert.ok(db.text.includes('1. Click “Add to basket”\n2. Type into “Your email”\n3. Click #x\n4. Look something up in the database'), db.text);
  assert.ok(db.text.includes('What happened\nWhat the database holds is not what the test expects. The run says what there was.'), db.text);
  assert.equal(bugStep(r(1, 'passed', 'assert-element-has', { value: '{"target":"“✓”","rules":[]}' })), 'Check a text on the page');
  for (const secret of ['hunter2', 'secret_column', 'jane@']) assert.ok(!`${db.title}${db.text}`.includes(secret), secret);
  assert.equal(bugTextOf({ test: 'Buy', results: steps(r(4, 'failed', 'click', { locator_value_1: '#pay', visual_check_data: '{"label":"Pay now"}', error_message: 'Not found on the page after 10 s' })), runUrl: 'u' }).title, 'Buy: step 4 failed, Click “Pay now” (it was not on the page)');
  // Words that may open a door are cut, a value the run fills in is not said.
  assert.ok(!bugStep(r(1, 'failed', 'click', { visual_check_data: { label: 'Hi jane@example.com' } })).includes('jane@')); assert.equal(bugStep(r(1, 'failed', 'click', { locator_value_1: '#a', visual_check_data: { label: '{{NAME}}' } })), 'Click #a');
  // Two failures are still told alike by the selector, as for the bugs made before.
  const f = (extra) => causeOf([r(1, 'failed', 'click', { locator_value_1: '#pay', error_message: 'Element not found', page_url: 'https://shop.example.com/pay', ...extra })]);
  assert.equal(f({}), f({ visual_check_data: { label: 'Pay now' } }));
});

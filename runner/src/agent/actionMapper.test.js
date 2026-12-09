import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapAction, detectLocatorType, secretPlaceholder, secretValueFor, isSecretStep, inferInputType } from './actionMapper.js';
import * as net from './networkLog.js';

const at = { sequence: 3, url: 'https://x.example/login', capturedAt: 1000 };

test('locator type follows the first selector, as the extension decides it', () => {
  assert.equal(detectLocatorType("//div[@id='a']"), 'xpath'); assert.equal(detectLocatorType('(//a)[2]'), 'xpath'); assert.equal(detectLocatorType('/html/body'), 'xpath');
  assert.equal(detectLocatorType('#go'), 'id'); assert.equal(detectLocatorType('.btn'), 'class'); assert.equal(detectLocatorType('button[name=x]'), 'css');
  assert.equal(detectLocatorType('my-app >> #go'), 'css'); assert.equal(detectLocatorType('text="Save"'), 'css'); assert.equal(detectLocatorType(null), null);
});

test('an element step carries at most seven distinct locators and the page it happened on', () => {
  const a = mapAction({ type: 'click' }, { ...at, selectors: ['#a', '#a', ...Array.from({ length: 9 }, (_, i) => `.c${i}`)], element: { tag: 'button', input_type: 'button' } });
  assert.equal(a.locatorValues.length, 7); assert.equal(a.locatorValues[0], '#a'); assert.equal(a.locatorType, 'id');
  assert.equal(a.inputType, 'button'); assert.equal(a.value, null); assert.equal(a.url, at.url);
  assert.equal(a.sequence, 3); assert.equal(a.arrivalIndex, 3); assert.equal(a.capturedAt, 1000); assert.match(a.clientId, /^[0-9a-f]{32}$/); assert.equal(a.source, 'agent');
});

test('steps that are not on an element carry no locators; spec steps carry JSON', () => {
  const nav = mapAction({ type: 'navigate', value: 'https://x.example' }, { ...at, selectors: ['#ignored'] });
  assert.deepEqual([nav.locatorValues, nav.locatorType, nav.value, nav.inputType], [[], null, null, null]);
  const tab = mapAction({ type: 'switch-tab', tab_index: 1, _payload: { from_tab_index: 0 } }, at);
  assert.deepEqual(JSON.parse(tab.value), { from_tab_index: 0, tab_index: 1 });
  assert.equal(mapAction({ type: 'assert-text-visible', value: `  a\n  b ${'x'.repeat(300)}` }, at).value.length, 200);
  assert.equal(mapAction({ type: 'check', value: 'FALSE' }, { ...at, selectors: ['#c'], element: { tag: 'input', type: 'checkbox' } }).value, 'false');
  assert.equal(mapAction({ type: 'hover' }, { ...at, selectors: ['#c'], element: { tag: 'a' } }).inputType, null);
});

test('a secret is never a value: field name, planner mark and operator variable all become placeholders', () => {
  const field = { tag: 'input', type: 'password', secret_name: 'CARD_NUMBER', input_type: 'password' };
  assert.equal(mapAction({ type: 'fill', value: '4111' }, { ...at, selectors: ['#n'], element: field }).value, '{{CARD_NUMBER}}');
  assert.equal(mapAction({ type: 'click', value: '4111' }, { ...at, selectors: ['#n'], element: field }).value, null, 'a click on a filled secret box records nothing');
  assert.equal(mapAction({ type: 'press', value: 'Enter' }, { ...at, selectors: ['#n'], element: field }).value, 'Enter', 'a key is not content');
  assert.equal(mapAction({ type: 'fill', value: 'x', masked: true }, { ...at, selectors: ['#n'], element: { tag: 'input', name: 'api-token' } }).value, '{{API_TOKEN}}');
  assert.equal(mapAction({ type: 'fill', value: '{{LOGIN_EMAIL}}', variable: 'LOGIN_EMAIL' }, { ...at, selectors: ['#e'], element: { tag: 'input', type: 'email' } }).value, '{{LOGIN_EMAIL}}');
  assert.equal(secretPlaceholder('123'), '{{PASSWORD}}'); assert.equal(secretPlaceholder('  Card number! '), '{{CARD_NUMBER}}');
  assert.equal(secretValueFor({ type: 'fill', value: 'hunter2', masked: true }, null), 'hunter2');
  assert.equal(secretValueFor({ type: 'fill', value: '{{A}}', variable: 'A' }, null, 'real'), 'real');
  assert.equal(secretValueFor({ type: 'click', value: 'x', masked: true }, null), null);
  assert.equal(secretValueFor({ type: 'fill', value: 'plain' }, { tag: 'input' }), null);
  assert.equal(isSecretStep({}, { secret_name: 'X' }), true); assert.equal(isSecretStep({}, {}), false);
  assert.equal(inferInputType('fill', { tag: 'input', type: 'email' }, false), 'email'); assert.equal(inferInputType('click', { tag: 'div', role: 'button' }, false), 'button');
});

// The page's own answer (the recorder's detectInputType, in the bundle) comes first; this is what is
// kept when the page gave none. A time, date and time, month or week field was kept as "text"
// (review 2026-12-06, F5), so the test page offered a step into one a day it cannot take.
test('a date or time field is kept as the kind of field it is, also when the page did not say', () => {
  for (const type of ['date', 'time', 'datetime-local', 'month', 'week']) {
    assert.equal(inferInputType('fill', { tag: 'input', type }, false), type, type);
    assert.equal(mapAction({ type: 'fill', value: 'x' }, { selectors: ['#f'], element: { tag: 'input', type } }).inputType, type, type);
  }
  for (const type of ['text', 'search', 'color', 'range', '']) assert.equal(inferInputType('fill', { tag: 'input', type }, false), 'text', type);
  assert.equal(inferInputType('fill', { tag: 'input', type: 'time', input_type: 'text' }, false), 'text', 'the page’s own answer still comes first');
});

test('design checks keep everything in visualCheckData', () => {
  const a = mapAction({ type: 'spacing-check' }, { ...at, visualCheckData: { gap: 12 } });
  assert.deepEqual([a.inputType, a.value, a.visualCheckData], ['spacing-comparison', null, { gap: 12 }]);
  assert.equal(mapAction({ type: 'visual-check' }, { ...at, visualCheckData: {} }).inputType, 'figma-comparison');
});

test('network: patterns hide ids and queries; a call belongs to the last step that could have caused it', () => {
  assert.equal(net.urlPattern('https://api.x.com/v1/users/42/orders/0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10?token=abc'), '*/v1/users/*/orders/**');
  assert.equal(net.urlPattern('not a url'), 'not a url');
  assert.ok(net.globToRegex('*/api/orders*').test('https://x/api/orders/1')); assert.ok(!net.globToRegex('https://x/api').test('https://x/api/orders'));
  assert.equal(net.graphqlOperation('https://x/graphql', '{"operationName":"GetCart","query":"query GetCart { cart }"}'), 'GetCart');
  assert.equal(net.graphqlOperation('https://x/graphql', '{"query":"mutation AddItem($id: ID!) { add }"}'), 'AddItem');
  assert.equal(net.graphqlOperation('https://x/api', '{"operationName":"X"}'), null);
  const actions = [{ sequence: 1, actionType: 'navigate', capturedAt: 100 }, { sequence: 2, actionType: 'click', capturedAt: 200 }, { sequence: 3, actionType: 'dialog', capturedAt: 210 }, { sequence: 4, actionType: 'wait', capturedAt: 300 }, { sequence: 5, actionType: 'assert-text-visible', capturedAt: 400 }];
  assert.equal(net.anchorFor(250, actions).sequence, 2); assert.equal(net.anchorFor(999, actions).sequence, 2, 'waits, dialogs and checks trigger nothing');
  assert.equal(net.anchorFor(50, actions), null); assert.equal(net.latestTrigger(actions).sequence, 2);
  assert.equal(net.checkCapturedAt(actions[1], actions), 211, 'after the trigger and the dialog that answers it');
  assert.equal(net.checkCapturedAt(actions[0], actions), 101);
});

test('network log: noise dropped, identical calls of a step shown once with a count, never a query string', () => {
  const log = new net.NetworkLog();
  assert.equal(log.add('https://www.google-analytics.com/collect', 'POST'), null); assert.equal(log.add('data:text/plain,x', 'GET'), null);
  const actions = [{ sequence: 1, actionType: 'click', capturedAt: 100 }];
  log.add('https://x/api/items?secret=1', 'get', { status: 200, startedAt: 150 }); log.add('https://x/api/items?secret=2', 'GET', { status: 200, startedAt: 160 });
  const failed = log.add('https://x/api/pay', 'POST', { status: 0, startedAt: 170 });
  const shown = log.recent(actions);
  assert.deepEqual(shown.map(c => [c.index, c.method, c.url_pattern, c.status, c.count, c.anchor_sequence]), [[0, 'GET', '*/api/items*', 200, 2, 1], [1, 'POST', '*/api/pay*', 0, 1, 1]]);
  assert.ok(!JSON.stringify(shown).includes('secret'));
  assert.equal(log.event(failed.id).url, 'https://x/api/pay');
  assert.equal(log.calledSince('*/api/items*', 'get', 155).length, 1); assert.equal(log.calledSince('*/api/items*', 'POST', 0).length, 0);
  assert.deepEqual(net.requestSpec(shown[0], { method: 'GET', status: 200, operation: 'Q' }, actions[0]), { urlPattern: '*/api/items*', method: 'GET', anchorStep: 1, checks: [{ field: 'requestBody', op: 'equals', value: 'Q', path: '$.operationName' }, { field: 'status', op: 'equals', value: '200' }] });
  assert.deepEqual(net.notCalledSpec('*/x*', 'post', null), { urlPattern: '*/x*', method: 'POST', anchorStep: null });
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { opensPage, beforeFirstPage, storeHint } from './firstPage.ts';

const browser = (spec: object, sequence: number) => ({ sequence, action_type: 'browser', value: JSON.stringify(spec) });

test('a page is opened by "Open a page" and by a new tab with an address, as the server counts them', () => {
  assert.equal(opensPage({ action_type: 'navigate' }), true);
  assert.equal(opensPage(browser({ do: 'newTab', url: 'https://shop.test/' }, 1)), true);
  assert.equal(opensPage(browser({ do: 'newTab' }, 1)), false, 'a blank tab opens no page');
  assert.equal(opensPage(browser({ do: 'newTab', url: '  ' }, 1)), false);
  assert.equal(opensPage(browser({ do: 'setStorage', key: 'k' }, 1)), false);
  assert.equal(opensPage({ action_type: 'run-test', value: '{"sessionId":"x"}' }), false, 'what another test does is not looked into');
  assert.equal(opensPage({ action_type: 'browser', value: 'oops' }), false);
});

test('a step comes before the first page when no step numbered below it opens one', () => {
  const steps = [browser({ do: 'setStorage', key: 'k' }, 1), { sequence: 2, action_type: 'api-call', value: '{}' }, { sequence: 3, action_type: 'navigate' }, browser({ do: 'setStorage', key: 'j' }, 4)];
  assert.equal(beforeFirstPage(steps, 1), true);
  assert.equal(beforeFirstPage(steps, 3), true, 'a step put where step 3 is now comes before the page');
  assert.equal(beforeFirstPage(steps, 4), false);
  assert.equal(beforeFirstPage([], 1), true);
});

test('a value stored before the first page says it is for that page, and where a sign-in comes from', () => {
  assert.equal(storeHint('setStorage', true), 'For the site of the first page the test opens, before that page loads. A sign-in goes into a secret of the environment, or a value remembered from an API step: write {{NAME}} here.');
  assert.equal(storeHint('setStorage', false), 'For the site that is open. A sign-in goes into a secret of the environment: write {{NAME}} here.');
  // A cookie before the first page is not stored for it (not built): the line of today.
  assert.equal(storeHint('setCookie', true), storeHint('setStorage', false));
  assert.equal(storeHint('clearStorage', true), null);
  assert.equal(storeHint('windowSize', true), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stepExpectation, stepOutcome } from './runTrace.js';

test('the browser closed and opened again: the run says what went and what stayed', () => {
  const r = (v: any): any => ({ sequence: 1, action_type: 'browser', status: 'passed', value: '{"do":"reopen"}', visual_comparison: v && { kind: 'browser', do: 'reopen', ...v } });
  assert.equal(stepExpectation(r(null)), 'The browser closes and opens again');
  assert.equal(stepOutcome(r({ gone: 1, stayed: 2 })).summary, 'Closed and opened again. 1 cookie meant to last only until then is gone, 2 cookies with an end date stayed.');
  assert.equal(stepOutcome(r({ gone: 0, stayed: 1 })).summary, 'Closed and opened again. No cookie was lost, 1 cookie with an end date stayed.');
  assert.equal(stepOutcome(r({ gone: 2, stayed: 0 })).summary, 'Closed and opened again. 2 cookies meant to last only until then are gone, and none stayed.');
  assert.match(stepOutcome(r({ gone: 0, stayed: 0 })).summary, /no cookies/);
  assert.equal(stepOutcome(r(null)).summary, 'As expected');
});

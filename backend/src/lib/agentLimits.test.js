import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentLimit } from './agentLimits.js';

test('empty is no limit, and 0 stays 0 for the monthly limits (none allowed)', () => {
  for (const name of ['stepCap', 'monthlyRunCap', 'monthlyTokenCap']) for (const empty of [null, '']) assert.deepEqual(agentLimit(name, empty), { value: null });
  assert.deepEqual(agentLimit('monthlyRunCap', 0), { value: 0 });
  assert.deepEqual(agentLimit('monthlyTokenCap', '0'), { value: 0 });
  assert.deepEqual(agentLimit('monthlyRunCap', '25'), { value: 25 });
});

test('negative, not a number and too large are refused', () => {
  for (const name of ['monthlyRunCap', 'monthlyTokenCap']) for (const bad of [-1, -0.5, 'ten', '  ', NaN, Infinity, true, [], {}, 1e13]) assert.ok(agentLimit(name, bad).error, `${name} ${String(bad)}`);
});

test('the step limit is between 1 and 100', () => {
  assert.deepEqual(agentLimit('stepCap', 1), { value: 1 });
  assert.deepEqual(agentLimit('stepCap', 100), { value: 100 });
  for (const bad of [0, 101, -3, 'x']) assert.match(agentLimit('stepCap', bad).error, /between 1 and 100/);
});

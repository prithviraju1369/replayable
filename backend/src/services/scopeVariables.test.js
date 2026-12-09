import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scopeVariables } from './runService.js';

test('scopeVariables: only referenced keys are forwarded; unknown refs are ignored', () => {
  const actions = [
    { value: '{{PASSWORD}}', url: '{{ BASE_URL }}/login' },
    { locator_value_1: '#x', value: 'plain' },
    { value: '{{MISSING}}' },
  ];
  const out = scopeVariables(actions, { PASSWORD: 'p', BASE_URL: 'https://s', API_TOKEN: 'secret', OTHER: 'x' });
  assert.deepEqual(out, { PASSWORD: 'p', BASE_URL: 'https://s' });
  assert.deepEqual(scopeVariables([], { A: 1 }), {});
  assert.deepEqual(scopeVariables(null, { A: 1 }), {});
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineSteps, withExpanded } from './replay.js';

const step = (clientId, actionType, extra = {}) => ({ clientId, actionType, capturedAt: extra.at ?? 0, arrivalIndex: extra.at ?? 0, value: extra.value ?? null, locatorValues: [] });

test('a run without "start after a test" is replayed as it always was', () => {
  const base = engineSteps([step('a', 'navigate', { at: 1 }), step('b', 'click', { at: 2 })]);
  const out = withExpanded(base, null);
  assert.equal(out.steps, base);
  assert.equal(out.partOf.size, 0);
});

test('the step that names the test a run starts after is replayed as that test\'s steps, in its place', () => {
  const pre = [
    { id: 'x1', sequence: 1, action_type: 'navigate', url: 'https://shop.example/' },
    { id: 'x2', sequence: 2, action_type: 'fill', value: '{{LOGIN_PASSWORD}}' },
    { id: 'x3', sequence: 3, action_type: 'assert-text-visible', value: 'Signed in' },
    { id: 'x4', sequence: 4, action_type: 'visual-check' },
  ];
  const base = engineSteps([
    step('pre', 'run-test', { at: 1, value: JSON.stringify({ sessionId: 's', title: 'Sign in' }) }),
    step('own', 'click', { at: 2 }),
    step('net', 'assert-network-request', { at: 3, value: JSON.stringify({ anchorStep: 2, url: '/api/cart' }) }),
  ]);
  const { steps, partOf } = withExpanded(base, { pre: { title: 'Sign in', steps: pre } });
  // The design check needs a real run; the others stand where the one step stood, numbered again.
  assert.deepEqual(steps.map(s => [s.id, s.sequence, s.action_type]), [['pre#1', 1, 'navigate'], ['pre#2', 2, 'fill'], ['pre#3', 3, 'assert-text-visible'], ['own', 4, 'click'], ['net', 5, 'assert-network-request']]);
  assert.equal(steps[1].value, '{{LOGIN_PASSWORD}}', 'without its values a private value stays a name');
  // With that test's values, they are filled into ITS steps only: the run's own step keeps the name.
  const base2 = engineSteps([step('pre', 'run-test', { at: 1 }), step('own', 'fill', { at: 2, value: '{{LOGIN_PASSWORD}}' })]);
  const filled = withExpanded(base2, { pre: { title: 'Sign in', steps: pre, variables: { LOGIN_PASSWORD: 'hunter2' } } });
  assert.equal(filled.steps[1].value, 'hunter2');
  assert.equal(filled.steps.find(s => s.id === 'own').value, '{{LOGIN_PASSWORD}}');
  assert.deepEqual(partOf.get('pre#3'), { clientId: 'pre', k: 3, of: 3, check: true, title: 'Sign in' });
  assert.equal(partOf.get('pre#1').check, false);
  // The network check named the run's own step 2: that step is the fourth now.
  assert.equal(JSON.parse(steps[4].value).anchorStep, 4);
  // A context that is kept has no network recording: the test's own network checks are left out there too.
  const kept = withExpanded(engineSteps([step('pre', 'run-test', { at: 1 })]), { pre: { title: 'Sign in', steps: [...pre, { id: 'x5', action_type: 'assert-network-request', value: '{}' }] } }, true);
  assert.deepEqual(kept.steps.map(s => s.action_type), ['navigate', 'fill', 'assert-text-visible']);
});

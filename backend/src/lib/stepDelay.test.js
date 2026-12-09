import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requireStepDelay, requireStepDelayTarget, jobStepDelay, MAX_STEP_DELAY_MS } from './stepDelay.js';

test('requireStepDelay: absent is normal speed; a whole number 0..5000 is taken; anything else is a 400', () => {
  for (const none of [undefined, null, '', 0, '0']) assert.equal(requireStepDelay(none), 0);
  assert.equal(requireStepDelay(1000), 1000); assert.equal(requireStepDelay('1000'), 1000); assert.equal(requireStepDelay(MAX_STEP_DELAY_MS), 5000);
  for (const bad of [-1, 5001, 60000, 1.5, '1.5', 'slow', true, {}, [], NaN, Infinity, '1e3', ' ']) {
    assert.throws(() => requireStepDelay(bad), (err) => err.status === 400 && err.code === 'STEP_DELAY_INVALID', String(bad));
  }
});

test('requireStepDelayTarget: only an explicit run on the person\'s own computer or browser may be slowed', () => {
  const refused = (opts) => assert.throws(() => requireStepDelayTarget(1000, opts), (err) => err.status === 400 && err.code === 'STEP_DELAY_LOCAL_ONLY', JSON.stringify(opts));
  requireStepDelayTarget(1000, { execution: 'local' });
  requireStepDelayTarget(1000, { execution: 'browser' });
  refused({ execution: 'hosted' });
  refused({ execution: 'auto' });   // may resolve to the cloud
  refused({ execution: undefined });
  refused({ execution: 'local', grid: true });
  refused({ execution: 'local', engines: true });
  // normal speed is never refused, wherever it runs
  for (const execution of ['hosted', 'auto', 'local', 'browser']) requireStepDelayTarget(0, { execution, grid: true, engines: true });
});

test('jobStepDelay: in the job only for a local-only job without a BrowserStack session', () => {
  assert.equal(jobStepDelay(1000, { kindRequired: 'local' }), 1000);
  assert.equal(jobStepDelay(1000, { kindRequired: 'hosted' }), 0);
  assert.equal(jobStepDelay(1000, { kindRequired: 'any' }), 0);
  assert.equal(jobStepDelay(1000, { kindRequired: 'local', grid: { provider: 'browserstack' } }), 0);
  assert.equal(jobStepDelay(0, { kindRequired: 'local' }), 0);
  assert.equal(jobStepDelay(undefined, { kindRequired: 'local' }), 0);
  assert.equal(jobStepDelay(99999, { kindRequired: 'local' }), 5000);
});

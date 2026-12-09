import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidenceForJob } from './worker.js';

test('where a job\'s screenshots go: the platform\'s word for the job, else what the worker was started with', () => {
  // Online by default on a plan that keeps screenshots online, and for a run whose asker is elsewhere.
  assert.equal(evidenceForJob({ evidence: 'cloud' }, 'device'), 'cloud');
  // The computer is set, on the platform, to keep its screenshots to itself.
  assert.equal(evidenceForJob({ evidence: 'device' }, 'cloud'), 'device');
  // No word (a plan without online screenshots, storage used up, an older platform).
  assert.equal(evidenceForJob({}, 'device'), 'device');
  assert.equal(evidenceForJob({}, 'cloud'), 'cloud');
  assert.equal(evidenceForJob(null, 'device'), 'device');
  assert.equal(evidenceForJob({ evidence: 'somewhere' }, 'device'), 'device');
});

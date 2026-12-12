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

test('every reporter hands on what the next run starts from (helpers and batch order, part 3)', async () => {
  const { makeReporter } = await import('./worker.js');
  const { makeUploadReporter } = await import('@replayable/runner/src/evidence.js');
  const sent = [];
  const api = { handover: async (runId, h) => { sent.push([runId, h]); }, stepResult: async () => {}, runStatus: async () => {}, networkLog: async () => {} };
  for (const r of [makeReporter({ api, jobId: 'j', evidence: 'device', servePort: 1, dir: '/tmp' }), makeUploadReporter({ api, jobId: 'j', dir: '/tmp', storage: 'cloud' })]) {
    assert.equal(typeof r.handover, 'function');
    await r.handover('run-1', { values: { A: '1' } });
  }
  assert.equal(sent.length, 2);
  // The cloud runner's own reporter (runner/src/index.js) and the one-run command (cli/src/index.js) pass it on too.
  const fs = await import('node:fs');
  assert.match(fs.readFileSync(new URL('../../runner/src/index.js', import.meta.url), 'utf8'), /handover: api\.handover/);
  assert.match(fs.readFileSync(new URL('./index.js', import.meta.url), 'utf8'), /handover: reporter\.handover/);
});

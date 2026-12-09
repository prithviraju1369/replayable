import { test } from 'node:test';
import assert from 'node:assert/strict';
import { toPrometheus } from './metrics.js';

test('toPrometheus renders gauges with labels', () => {
  const text = toPrometheus({ jobs: { queued: 2, leased: 0, running: 1, failed7d: 3, completed7d: 40, oldestQueuedSeconds: 12 }, workers: { local: { total: 2, online: 1 } }, runs24h: { completed: 5 } });
  assert.match(text, /^qa_jobs_queued 2$/m);
  assert.match(text, /^qa_workers_online\{kind="local"\} 1$/m);
  assert.match(text, /^qa_runs_24h\{status="completed"\} 5$/m);
  assert.ok(text.endsWith('\n'));
});

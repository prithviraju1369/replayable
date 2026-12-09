import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportRunStatus, reportStepResult, retryOptions } from './resultReporter.js';

// `responses` are served in order (the last one repeats); an Error entry is a network failure.
function withBackend(responses, fn) {
  return async () => {
    const original = { ...retryOptions };
    const originalError = console.error;
    const errorCalls = [];
    const sleeps = [];
    let calls = 0;
    retryOptions.fetchImpl = async () => {
      const r = responses[Math.min(calls++, responses.length - 1)];
      if (r instanceof Error) throw r;
      return { ok: r.status < 400, status: r.status, json: async () => r.body || {} };
    };
    retryOptions.sleep = async (ms) => { sleeps.push(ms); };
    console.error = (...args) => errorCalls.push(args.join(' '));
    try {
      await fn({ errorCalls, sleeps, calls: () => calls });
    } finally {
      Object.assign(retryOptions, original);
      console.error = originalError;
    }
  };
}

test(
  'reportRunStatus: a rejected callback (e.g. wrong RUNNER_KEY) is logged and thrown, not retried',
  withBackend([{ status: 401 }], async ({ errorCalls, calls }) => {
    await assert.rejects(reportRunStatus('http://fake', 'run-1', 'completed'), /401/);
    assert.equal(calls(), 1);
    assert.ok(errorCalls.some(msg => msg.includes('401')), `expected a logged error mentioning 401, got: ${JSON.stringify(errorCalls)}`);
  })
);

test(
  'reportStepResult: a result the backend keeps refusing is retried with backoff, then thrown so the run cannot complete with the step missing',
  withBackend([{ status: 503 }], async ({ sleeps, calls }) => {
    await assert.rejects(reportStepResult('http://fake', 'run-1', { sequence: 3 }), /result for step 3: 503/);
    assert.equal(calls(), 4);
    assert.deepEqual(sleeps, [500, 1000, 2000]);
  })
);

test(
  'reportStepResult: a rate limit or a dropped connection is retried until the result is accepted',
  withBackend([{ status: 429 }, new TypeError('fetch failed'), { status: 200 }], async ({ calls, sleeps }) => {
    await reportStepResult('http://fake', 'run-1', { sequence: 1 });
    assert.equal(calls(), 3);
    assert.equal(sleeps.length, 2);
  })
);

test(
  'a stale attempt answer carries its code to the engine and is not retried',
  withBackend([{ status: 409, body: { ok: false, code: 'STALE_ATTEMPT', error: 'This job attempt is no longer current' } }], async ({ calls }) => {
    await assert.rejects(reportStepResult('http://fake', 'run-1', { sequence: 1 }), (err) => err.code === 'STALE_ATTEMPT' && err.status === 409);
    assert.equal(calls(), 1);
  })
);

test(
  'reportRunStatus: does not log an error on a successful callback',
  withBackend([{ status: 200 }], async ({ errorCalls }) => {
    await reportRunStatus('http://fake', 'run-1', 'completed');
    assert.equal(errorCalls.length, 0);
  })
);

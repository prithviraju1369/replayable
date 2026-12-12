import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runBatch } from './runBatch.js';

function mockFetchSequence(responses) {
  let call = 0;
  return async (url, opts) => {
    const r = responses[Math.min(call, responses.length - 1)];
    call++;
    return { ok: true, json: async () => r };
  };
}

test('runBatch: exits 0 when the polled batch reaches completed', async () => {
  const fetchImpl = mockFetchSequence([
    { ok: true, batchId: 'b1', queued: ['s1'], skipped: [] },
    { ok: true, batch: { id: 'b1', status: 'running' }, runs: [], skipped: [] },
    { ok: true, batch: { id: 'b1', status: 'completed' }, runs: [{ id: 'r1', session_title: 'X', project_name: 'P', status: 'completed' }], skipped: [] },
  ]);
  const code = await runBatch({ apiUrl: 'http://fake', tag: 'smoke', environmentName: 'staging', pollIntervalMs: 1, fetchImpl });
  assert.equal(code, 0);
});

test('runBatch: exits 1 when the polled batch reaches failed', async () => {
  const fetchImpl = mockFetchSequence([
    { ok: true, batchId: 'b2', queued: ['s1'], skipped: [] },
    { ok: true, batch: { id: 'b2', status: 'failed' }, runs: [{ id: 'r1', session_title: 'X', project_name: 'P', status: 'failed' }], skipped: [] },
  ]);
  const code = await runBatch({ apiUrl: 'http://fake', tag: 'smoke', environmentName: 'staging', pollIntervalMs: 1, fetchImpl });
  assert.equal(code, 1);
});

function captureErrors(fn) {
  return async () => {
    const original = console.error; const errors = [];
    console.error = (...a) => errors.push(a.join(' '));
    try { await fn(errors); } finally { console.error = original; }
  };
}

test('runBatch: exits 1 with a clear message when every matched session was skipped (nothing ran)', captureErrors(async (errors) => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return { ok: true, json: async () => ({ ok: true, batchId: 'b3', queued: [], skipped: [{ sessionId: 's1', reason: "no 'staging' environment" }] }) }; };
  const code = await runBatch({ apiUrl: 'http://fake', tag: 'smoke', environmentName: 'staging', pollIntervalMs: 1, fetchImpl });
  assert.equal(code, 1);
  assert.equal(calls, 1, 'no polling for a batch that queued nothing');
  assert.ok(errors.some(e => /every session matching tag "smoke" was skipped/.test(e)), JSON.stringify(errors));
}));

test('runBatch: exits 1 with a clear message when no session matched', captureErrors(async (errors) => {
  const fetchImpl = mockFetchSequence([{ ok: true, batchId: 'b4', queued: [], skipped: [] }]);
  const code = await runBatch({ apiUrl: 'http://fake', story: 'QA-12', environmentName: 'staging', pollIntervalMs: 1, fetchImpl });
  assert.equal(code, 1);
  assert.ok(errors.some(e => /no completed session matches story "QA-12"/.test(e)), JSON.stringify(errors));
}));

test('runBatch: a batch that never finishes exits 1 at the timeout instead of polling for ever', captureErrors(async (errors) => {
  const fetchImpl = mockFetchSequence([
    { ok: true, batchId: 'b5', queued: ['s1'], skipped: [] },
    { ok: true, batch: { id: 'b5', status: 'running' }, runs: [{ id: 'r1', session_title: 'Stuck', project_name: 'P', status: 'running' }], skipped: [] },
  ]);
  let t = 0;
  const code = await runBatch({ apiUrl: 'http://fake', tag: 'smoke', environmentName: 'staging', pollIntervalMs: 1, timeoutMs: 120_000, now: () => (t += 50_000), fetchImpl });
  assert.equal(code, 1);
  assert.ok(errors.some(e => /did not finish within 2 minutes/.test(e)), JSON.stringify(errors));
  assert.ok(errors.some(e => /Stuck \(P\): running/.test(e)));
}));

test('runBatch: a poll that fails (backend restarting) is retried, and the final status still decides', async () => {
  let call = 0;
  const fetchImpl = async () => {
    call++;
    if (call === 1) return { ok: true, json: async () => ({ ok: true, batchId: 'b6', queued: ['s1'], skipped: [] }) };
    if (call === 2) throw new Error('ECONNREFUSED');
    if (call === 3) return { ok: false, status: 502, json: async () => ({ ok: false, error: 'bad gateway' }) };
    return { ok: true, json: async () => ({ ok: true, batch: { id: 'b6', status: 'failed' }, runs: [{ id: 'r1', session_title: 'X', project_name: 'P', status: 'failed', failure_reason: 'Only 1 of 2 steps reported a result' }], skipped: [] }) };
  };
  const code = await runBatch({ apiUrl: 'http://fake', tag: 'smoke', environmentName: 'staging', pollIntervalMs: 1, fetchImpl });
  assert.equal(code, 1);
  assert.equal(call, 4);
});

test('runBatch: exits 1 with a clear error when the initial POST fails', async () => {
  const fetchImpl = async () => { throw new Error('ECONNREFUSED'); };
  const code = await runBatch({ apiUrl: 'http://fake', tag: 'smoke', environmentName: 'staging', pollIntervalMs: 1, fetchImpl });
  assert.equal(code, 1);
});

test('runBatch: sends projectIds in the POST body when provided', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: opts?.body ? JSON.parse(opts.body) : null });
    const responses = [
      { ok: true, batchId: 'bp1', queued: ['s1'], skipped: [] },
      { ok: true, batch: { id: 'bp1', status: 'completed' }, runs: [], skipped: [] },
    ];
    return { ok: true, json: async () => responses[Math.min(calls.length - 1, responses.length - 1)] };
  };
  await runBatch({ apiUrl: 'http://fake', tag: 't', environmentName: 'e', pollIntervalMs: 1, projectIds: ['p1', 'p2'], fetchImpl });
  assert.deepEqual(calls[0].body.projectIds, ['p1', 'p2']);
});

test('runBatch: omits projectIds from the POST body when not provided', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: opts?.body ? JSON.parse(opts.body) : null });
    const responses = [
      { ok: true, batchId: 'bp2', queued: [], skipped: [] },
      { ok: true, batch: { id: 'bp2', status: 'completed' }, runs: [], skipped: [] },
    ];
    return { ok: true, json: async () => responses[Math.min(calls.length - 1, responses.length - 1)] };
  };
  await runBatch({ apiUrl: 'http://fake', tag: 't', environmentName: 'e', pollIntervalMs: 1, fetchImpl });
  assert.equal(calls[0].body.projectIds, undefined);
});

test('runBatch: sends story (not tag) in the POST body when story is provided', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: opts?.body ? JSON.parse(opts.body) : null });
    const responses = [
      { ok: true, batchId: 'bp3', queued: [], skipped: [] },
      { ok: true, batch: { id: 'bp3', status: 'completed' }, runs: [], skipped: [] },
    ];
    return { ok: true, json: async () => responses[Math.min(calls.length - 1, responses.length - 1)] };
  };
  await runBatch({ apiUrl: 'http://fake', story: 'JIRA-1', environmentName: 'e', pollIntervalMs: 1, fetchImpl });
  assert.equal(calls[0].body.story, 'JIRA-1');
  assert.equal(calls[0].body.tag, undefined);
});

test('runBatch: attaches an Authorization header when apiKey is provided', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, headers: opts?.headers });
    const responses = [
      { ok: true, batchId: 'bk1', queued: ['s1'], skipped: [] },
      { ok: true, batch: { id: 'bk1', status: 'completed' }, runs: [], skipped: [] },
    ];
    return { ok: true, json: async () => responses[Math.min(calls.length - 1, responses.length - 1)] };
  };
  await runBatch({ apiUrl: 'http://fake', tag: 't', environmentName: 'e', pollIntervalMs: 1, apiKey: 'my-ci-key', fetchImpl });
  assert.equal(calls[0].headers.Authorization, 'Bearer my-ci-key');
  assert.equal(calls[1].headers.Authorization, 'Bearer my-ci-key');
});

test('runBatch: --junit writes the results, and a build without them is not green', async () => {
  const answers = (junit, status = 'completed') => mockFetchSequence([{ ok: true, batchId: 'b1', queued: ['s1'], skipped: [] }, { ok: true, batch: { id: 'b1', status }, runs: [], skipped: [] }, junit]);
  const wrote = []; const run = (a, writeFile = (f, t) => wrote.push([f, t])) => runBatch({ apiUrl: 'http://fake', tag: 'smoke', environmentName: 'staging', pollIntervalMs: 1, junit: 'out.xml', writeFile, fetchImpl: a });
  assert.equal(await run(answers({ ok: true, junit: '<testsuites/>' })), 0); assert.deepEqual(wrote, [['out.xml', '<testsuites/>']]);
  assert.equal(await run(answers({ ok: true, junit: '<testsuites/>' }, 'failed')), 1, 'written for a failed batch too, which stays failed'); assert.equal(wrote.length, 2);
  assert.equal(await run(answers({ ok: false, error: 'Batch not found' })), 1); assert.equal(wrote.length, 2);
  assert.equal(await run(answers({ ok: true, junit: 'x' }), () => { throw new Error('EACCES'); }), 1);
});

test('a saved batch by name: only its name is sent', async () => {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url, body: init?.body ? JSON.parse(init.body) : null });
    if (init?.method === 'POST') return new Response(JSON.stringify({ ok: true, batchId: 'b1', queued: ['t1'], skipped: [] }), { status: 201 });
    return new Response(JSON.stringify({ ok: true, batch: { id: 'b1', status: 'completed', passed: 1, failed: 0, total: 1 }, runs: [{ status: 'completed' }], skipped: [] }), { status: 200 });
  };
  await runBatch({ apiUrl: 'http://x', apiKey: 'k', savedBatch: 'Checkout flow', pollIntervalMs: 1, fetchImpl });
  assert.deepEqual(sent[0].body, { savedBatch: 'Checkout flow' });
});

// A hosted runner that is being stopped while it does AI agent runs (cloud.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCloudRun, startCloudAgentLoop, RUNNER_STOPPING } from './cloud.js';

const quiet = { log() {}, error() {} };
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));

test('a run on a runner that is going away is told why, then ends keeping nothing', async () => {
  const sent = [];
  const fetchFn = async (url, init) => { sent.push(...(JSON.parse(init.body).events || [])); return { ok: true, json: async () => ({ ok: true, commands: [] }) }; };
  const stopNow = new AbortController();
  const order = [];
  const session = async (o) => {
    await o.emit('RUN_STARTED', {});
    setTimeout(() => stopNow.abort(), 10);
    // What the real session does on stop + reject: discards and says so.
    await Promise.all([o.controls.stop.wait(), o.controls.reject.wait()]);
    order.push(sent.some(e => e.type === 'NOTICE') ? 'reason-sent-first' : 'reason-missing');
    await o.emit('DISCARDED', {});
    return { status: 'discarded' };
  };
  const result = await runCloudRun({ id: 'r1', token: 't' }, { backendUrl: 'https://x', runnerKey: 'k', fetchFn, session, syncMs: 5, guard: false, log: quiet, stopSignal: stopNow.signal });
  assert.equal(result.status, 'discarded');
  assert.deepEqual(order, ['reason-sent-first']);
  const notice = sent.find(e => e.type === 'NOTICE');
  assert.equal(notice.payload.text, RUNNER_STOPPING);
  assert.ok(sent.findIndex(e => e.type === 'NOTICE') < sent.findIndex(e => e.type === 'DISCARDED'));
  assert.ok(!sent.some(e => e.type === 'ERROR'), 'the run is not ended before the session has cleaned up');
});

test('the loop takes no new run after the stop signal, waits for the ones going, and passes the hand-back signal to them', async () => {
  const stop = new AbortController(), handBack = new AbortController();
  let claims = 0, ended = 0; const got = [];
  const fetchFn = async () => { claims += 1; return { ok: true, json: async () => ({ ok: true, run: claims === 1 ? { id: 'a1' } : null }) }; };
  const runOne = async (run, o) => { got.push(o.stopSignal); stop.abort(); await new Promise(r => o.stopSignal.addEventListener('abort', r)); await tick(10); ended += 1; return { status: 'discarded' }; };
  const busy = [];
  const loop = startCloudAgentLoop({ backendUrl: 'https://x', runnerKey: 'k', slots: 2, pollMs: 5, fetchFn, runOne, log: quiet, stopSignal: stop.signal, handBackSignal: handBack.signal, onBusy: (n) => busy.push(n) });
  await tick(40);
  assert.equal(ended, 0, 'the run is left going while the runner drains');
  const claimsAtStop = claims;
  await tick(30);
  assert.equal(claims, claimsAtStop, 'nothing more is asked for');
  handBack.abort();
  await loop;
  assert.equal(ended, 1); assert.equal(got[0], handBack.signal); assert.deepEqual(busy, [1, 0]);
});

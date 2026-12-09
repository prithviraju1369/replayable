import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runCloudRun, startCloudAgentLoop, PAUSE_PATIENCE_MS, REVIEW_PATIENCE_MS } from './cloud.js';

// A platform stand-in: records what the runner sends, hands down queued commands.
function backend() {
  const sent = [], calls = [], down = [];
  const fetchFn = async (url, init) => {
    const body = JSON.parse(init.body); calls.push({ url, auth: init.headers.Authorization, body });
    if (url.endsWith('/sync')) { sent.push(...body.events); return { ok: true, json: async () => ({ ok: true, commands: down.splice(0) }) }; }
    return { ok: true, json: async () => ({ ok: true, run: null }) };
  };
  return { sent, calls, down, fetchFn };
}
const run = { id: '0b0f6a52-1c1c-4b1a-9d51-3a1f4e7b9c10', token: 'person-token', instruction: 'Buy a hat', targetUrl: 'https://shop.example/', projectId: 'p', variables: { LOGIN_PASSWORD: 'hunter2' } };
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));
const quiet = { log() {}, error() {} };

test('events go up in order, commands come down, and the run is headless behind the guard', async () => {
  const b = backend(); let seen;
  const session = async (o) => {
    seen = o;
    await o.emit('RUN_STARTED', { step_limit: 25 }); await o.emit('SCREENSHOT', { data_url: 'data:image/jpeg;base64,AAAA', step: 1 });
    b.down.push({ cmd: 'note', text: 'use the blue one' }, { cmd: 'confirm', exclude: ['a'.repeat(32)] });
    await o.controls.confirm.wait();
    await o.emit('COMMITTED', { session_id: 's1' });
    return { status: 'committed' };
  };
  const r = await runCloudRun(run, { backendUrl: 'https://app.example', runnerKey: 'RUNNER', fetchFn: b.fetchFn, session, platform: {}, syncMs: 5, guard: true, log: quiet });
  assert.equal(r.status, 'committed');
  assert.deepEqual(b.sent.map(e => e.type), ['RUN_STARTED', 'SCREENSHOT', 'OPERATOR_NOTE', 'COMMITTED']);
  assert.ok(b.calls.every(c => c.auth === 'Bearer RUNNER' && c.url === `https://app.example/api/agent/cloud/${run.id}/sync`));
  assert.equal(seen.browserOptions.headless, true); assert.equal(typeof seen.browserOptions.onContext, 'function');
  assert.deepEqual(seen.notes, ['use the blue one']); assert.deepEqual(seen.excluded(), ['a'.repeat(32)]);
  assert.deepEqual(seen.variables, { LOGIN_PASSWORD: 'hunter2' });
  assert.ok(!JSON.stringify(b.calls).includes('hunter2'), 'the values never go back up');
});

test('the cloud run asks the shared code for the patience of an unwatched browser', async () => {
  const b = backend(); let seen;
  await runCloudRun(run, { backendUrl: 'https://x', runnerKey: 'k', fetchFn: b.fetchFn, session: async (o) => { seen = o; return { status: 'rejected' }; }, platform: {}, syncMs: 5, guard: true, log: quiet });
  assert.equal(seen.pausePatienceMs, PAUSE_PATIENCE_MS); assert.equal(seen.reviewPatienceMs, REVIEW_PATIENCE_MS); assert.equal(seen.guarded, true);
});

test('a failed exchange loses nothing, and a run that breaks still reports its ending', async () => {
  const b = backend(); let n = 0;
  const flaky = async (url, init) => { n += 1; if (n === 2) throw new Error('socket hang up'); return b.fetchFn(url, init); };
  const session = async (o) => { await o.emit('RUN_STARTED', {}); await tick(30); await o.emit('THINKING', { step: 1 }); await tick(30); throw new Error('browser crashed'); };
  const r = await runCloudRun(run, { backendUrl: 'https://x', runnerKey: 'k', fetchFn: flaky, session, platform: {}, syncMs: 5, guard: false, log: quiet });
  assert.equal(r.status, 'error');
  assert.deepEqual(b.sent.map(e => e.type), ['RUN_STARTED', 'THINKING', 'ERROR']);
  assert.equal(b.sent.at(-1).payload.message, 'browser crashed');
});

test('the loop takes at most its number of runs at a time and survives a failed claim', async () => {
  let claims = 0, running = 0, peak = 0, rounds = 0; const taken = [];
  const fetchFn = async () => { claims += 1; if (claims === 1) throw new Error('down'); return { ok: true, json: async () => ({ ok: true, run: claims <= 4 ? { id: `r${claims}` } : null }) }; };
  const runOne = async (r) => { taken.push(r.id); running += 1; peak = Math.max(peak, running); await tick(40); running -= 1; return { status: 'committed' }; };
  await startCloudAgentLoop({ backendUrl: 'https://x', runnerKey: 'k', slots: 1, pollMs: 10, fetchFn, runOne, log: quiet, keepGoing: () => (rounds += 1) < 40 });
  await tick(60);
  assert.equal(peak, 1); assert.deepEqual(taken, ['r2', 'r3', 'r4']);
});

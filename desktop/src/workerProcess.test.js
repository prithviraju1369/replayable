import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { WorkerProcess, STABLE_UPTIME_MS, jobFromLog } from './workerProcess.js';

// A spawn stand-in and hand-driven timers: no process is started, no real time passes.
function harness() {
  const children = [];
  const timers = [];
  const spawnFn = (execPath, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.kill = () => { queueMicrotask(() => child.emit('exit', 0)); };
    child.options = options; child.args = args;
    children.push(child);
    return child;
  };
  const setTimer = (fn, ms) => { const t = { fn, ms, cleared: false }; timers.push(t); return t; };
  const clearTimer = (t) => { t.cleared = true; };
  const worker = new WorkerProcess({ spawnFn, setTimer, clearTimer });
  const pending = (ms) => timers.filter(t => !t.cleared && !t.done && (ms === undefined || t.ms === ms));
  const run = (t) => { t.done = true; t.fn(); };
  const start = (extra = {}) => worker.start({ apiUrl: 'http://localhost:5001', workerKey: 'qa_worker_x', name: 'test', env: {}, ...extra });
  return { worker, children, timers, pending, run, start };
}

test('the worker gets the app browsers directory, ahead of anything in the environment', async () => {
  const h = harness();
  await h.start({ browsersPath: '/data/browsers', env: { PLAYWRIGHT_BROWSERS_PATH: '/elsewhere' } });
  assert.equal(h.children[0].options.env.PLAYWRIGHT_BROWSERS_PATH, '/data/browsers');
  assert.equal(h.children[0].options.env.ELECTRON_RUN_AS_NODE, '1');
});

test('a crash restarts the worker with a growing delay, at most five times in a row', async () => {
  const h = harness();
  await h.start();
  for (let i = 1; i <= 5; i++) {
    h.children.at(-1).emit('spawn');
    h.children.at(-1).emit('exit', 1);
    assert.equal(h.worker.state, 'crashed');
    const [restart] = h.pending(5000 * i);
    assert.ok(restart, `restart ${i} scheduled`);
    h.run(restart);
  }
  h.children.at(-1).emit('spawn');
  h.children.at(-1).emit('exit', 1);
  assert.equal(h.children.length, 6);
  assert.deepEqual(h.pending(), [], 'no sixth restart');
  assert.equal(h.worker.state, 'crashed');
});

test('staying up for the stable period gives later crashes a fresh allowance', async () => {
  const h = harness();
  await h.start();
  for (let i = 1; i <= 5; i++) {
    h.children.at(-1).emit('spawn');
    h.children.at(-1).emit('exit', 1);
    h.run(h.pending(5000 * i)[0]);
  }
  assert.equal(h.worker.restarts, 5);
  h.children.at(-1).emit('spawn');
  const [stable] = h.pending(STABLE_UPTIME_MS);
  assert.ok(stable, 'stable-uptime timer armed on spawn');
  h.run(stable);
  assert.equal(h.worker.restarts, 0);
  h.children.at(-1).emit('exit', 1);
  assert.equal(h.pending(5000).length, 1, 'restarts again, from the shortest delay');
});

test('a crash before the stable period keeps the count', async () => {
  const h = harness();
  await h.start();
  h.children[0].emit('spawn');
  const [stable] = h.pending(STABLE_UPTIME_MS);
  h.children[0].emit('exit', 1);
  assert.equal(stable.cleared, true);
  assert.equal(h.worker.restarts, 1);
});

test('stopping cancels a pending restart', async () => {
  const h = harness();
  await h.start();
  h.children[0].emit('spawn');
  h.children[0].emit('exit', 1);
  const [restart] = h.pending(5000);
  await h.worker.stop();
  assert.equal(restart.cleared, true);
  assert.equal(h.worker.state, 'stopped');
  assert.equal(h.worker.restarts, 0);
});

test('the browser is shown only when asked: --headed is passed on, and kept across a restart', async () => {
  const h = harness();
  await h.start();
  assert.equal(h.children[0].args.includes('--headed'), false);
  await h.worker.stop();
  await h.start({ headed: true });
  assert.equal(h.children[1].args.includes('--headed'), true);
  h.children[1].emit('spawn');
  h.children[1].emit('exit', 1);
  h.run(h.pending(5000)[0]);
  assert.equal(h.children[2].args.includes('--headed'), true);
});

test('the worker log says when a test is running', async () => {
  let job = jobFromLog('[worker] registered as desktop "mac" (w1)');
  assert.equal(job, null);
  job = jobFromLog('[worker] leased job j1 (run r-42, attempt 1)', job);
  assert.deepEqual(job, { jobId: 'j1', runId: 'r-42' });
  assert.deepEqual(jobFromLog('[worker] heartbeat failed: offline', job), job);
  assert.deepEqual(jobFromLog('[worker] job other completed', job), job, "another job's line changes nothing");
  assert.equal(jobFromLog('[worker] job j1 completed (run had failing steps)', job), null);
  assert.equal(jobFromLog('[worker] job j1 failed: boom', { jobId: 'j1', runId: 'r' }), null);
  assert.equal(jobFromLog('[worker] job j1 abandoned: its lease expired', { jobId: 'j1', runId: 'r' }), null);

  const h = harness();
  await h.start();
  h.children[0].emit('spawn');
  h.children[0].stdout.emit('data', '[worker] leased job j9 (run r9, attempt 1)\n');
  assert.deepEqual(h.worker.job, { jobId: 'j9', runId: 'r9' });
  h.children[0].emit('exit', 1);
  assert.equal(h.worker.job, null, 'a worker that went away is not running anything');
});

test('a restart after a crash keeps the app version the platform is told', async () => {
  const h = harness();
  await h.start({ appVersion: '1.1.61' });
  h.children[0].emit('spawn'); h.children[0].emit('exit', 1);
  h.run(h.pending(5000)[0]);
  assert.deepEqual(h.children.map(c => c.options?.env?.QA_APP_VERSION ?? c.env?.QA_APP_VERSION), ['1.1.61', '1.1.61']);
});

// The desktop app's worker may download Firefox or WebKit when a run needs one, and the
// app shows that download while it happens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { WorkerProcess } from './workerProcess.js';

function harness() {
  const children = [];
  const ended = [];
  const spawnFn = (execPath, args, options) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.kill = () => { queueMicrotask(() => child.emit('exit', 0)); };
    child.options = options; child.args = args;
    children.push(child);
    return child;
  };
  const worker = new WorkerProcess({ spawnFn, setTimer: () => ({}), clearTimer: () => {}, onDownloadEnd: () => ended.push(true) });
  const start = (extra = {}) => worker.start({ apiUrl: 'http://localhost:5001', workerKey: 'qa_worker_x', name: 'test', env: {}, ...extra });
  return { worker, children, ended, start };
}

test('the worker is told it may download browsers only when the app says so', async () => {
  const a = harness();
  await a.start({ installBrowsers: true });
  assert.ok(a.children[0].args.includes('--install-browsers'));
  const b = harness();
  await b.start();
  assert.equal(b.children[0].args.includes('--install-browsers'), false);
});

test('a download the worker makes for a run is followed from its log, and its end is announced once', async () => {
  const h = harness();
  await h.start({ installBrowsers: true });
  const say = (line) => h.children[0].stdout.emit('data', `${line}\n`);
  say('[worker] leased job j1 (run r1, attempt 1)');
  assert.equal(h.worker.download, null);
  say('[worker] downloading webkit: this run needs WebKit, which is not on this computer yet');
  assert.deepEqual(h.worker.download, { engine: 'webkit', percent: null, total: null });
  say('[worker] downloading webkit: 30% of 70.1 MiB');
  assert.deepEqual(h.worker.download, { engine: 'webkit', percent: 30, total: '70.1 MiB' });
  assert.deepEqual(h.ended, []);
  say('[worker] downloaded webkit: WebKit is installed on this computer');
  assert.equal(h.worker.download, null);
  assert.deepEqual(h.ended, [true]);
});

test('a worker that stops while downloading no longer shows a download', async () => {
  const h = harness();
  await h.start({ installBrowsers: true });
  h.children[0].stdout.emit('data', '[worker] downloading firefox: 10% of 95 MiB\n');
  assert.equal(h.worker.download.engine, 'firefox');
  h.children[0].emit('exit', 1);
  assert.equal(h.worker.download, null);
  assert.deepEqual(h.ended, [true]);
});

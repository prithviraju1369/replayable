// What a worker tells the platform it can run (capabilities.engines), and telling it again
// when that changes while the worker is up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startWorkerLoop } from './worker.js';

function fakeBackend() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ method: init.method, path, body: init.body });
    const json = (status, body) => ({ status, ok: status < 400, json: async () => body });
    if (path.endsWith('/workers/register')) return json(201, { ok: true, worker: { id: 'w1', kind: 'local', name: 'n', org_id: 'o1' } });
    if (path.endsWith('/lease')) return { status: 204, ok: true, json: async () => null };
    return json(200, { ok: true });
  };
  const registrations = () => calls.filter(c => c.path.endsWith('/workers/register')).map(c => JSON.parse(c.body));
  return { fetchImpl, registrations };
}
const quiet = { log() {}, error() {} };
const wait = (ms) => new Promise(r => setTimeout(r, ms));

test('capabilities given as a function are sent at registration and again when they change', async () => {
  const { fetchImpl, registrations } = fakeBackend();
  const controller = new AbortController();
  let engines = ['chromium'];
  const loop = startWorkerLoop({
    apiUrl: 'http://x', token: 'tok', kind: 'local', name: 'test', capabilities: () => ({ evidence: 'device', engines }),
    fetchImpl, pollMs: 5, signal: controller.signal, log: quiet, execute: async () => ({}),
  });
  await wait(40);
  assert.equal(registrations().length, 1, 'nothing changed, nothing sent again');
  assert.deepEqual(registrations()[0].capabilities.engines, ['chromium']);
  engines = ['chromium', 'firefox'];           // Firefox was installed while the worker ran
  await wait(40);
  controller.abort();
  await loop;
  const all = registrations();
  assert.equal(all.length, 2);
  assert.deepEqual(all[1].capabilities.engines, ['chromium', 'firefox']);
  assert.equal(all[1].workerId, 'w1', 'the same worker row is updated');
});

test('a plain capabilities object is registered once, as before', async () => {
  const { fetchImpl, registrations } = fakeBackend();
  const controller = new AbortController();
  const loop = startWorkerLoop({ apiUrl: 'http://x', token: 'tok', capabilities: { evidence: 'cloud' }, fetchImpl, pollMs: 5, signal: controller.signal, log: quiet, execute: async () => ({}) });
  await wait(30);
  controller.abort(); await loop;
  assert.equal(registrations().length, 1);
  assert.deepEqual(registrations()[0].capabilities, { evidence: 'cloud' });
});

test('a capabilities function that throws registers an empty set instead of stopping the worker', async () => {
  const { fetchImpl, registrations } = fakeBackend();
  const controller = new AbortController();
  const loop = startWorkerLoop({ apiUrl: 'http://x', token: 'tok', capabilities: () => { throw new Error('disk gone'); }, fetchImpl, pollMs: 5, signal: controller.signal, log: quiet, execute: async () => ({}) });
  await wait(30);
  controller.abort(); await loop;
  assert.deepEqual(registrations()[0].capabilities, {});
});

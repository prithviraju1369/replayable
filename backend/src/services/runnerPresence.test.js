import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canBeTaken, serverRunnerOnline, deps } from './runnerPresence.js';
import { withoutServerRunner } from '../lib/runRoute.js';

let runner = false, computers = [];
deps.query = async () => ({ rows: [{ online: runner }] });
deps.listComputers = async () => computers;
const ask = (o = {}, env = {}) => canBeTaken({ orgId: 'o', ...o }, env);
const mac = { online: true }, closed = { online: false };

test('the runner is there: every run it may take is accepted', async () => {
  runner = true; computers = [];
  assert.deepEqual(await ask(), { refusal: null, waitsForComputer: false });
  assert.equal((await ask({ execution: 'hosted' })).refusal, null);
});

test('no runner and no computer online: refused with the reason and how to start the runner', async () => {
  runner = false;
  for (const c of [[], [closed]]) {
    computers = c;
    const { refusal } = await ask();
    assert.equal(refusal.code, 'NO_WORKER'); assert.match(refusal.error, /runner is not running/); assert.match(refusal.error, /docker compose up -d runner/);
  }
  computers = [mac];
  assert.equal((await ask()).refusal, null, 'a computer online takes it');
  assert.equal((await ask({ execution: 'hosted' })).refusal.code, 'NO_WORKER', 'asked for the server only');
});

test('a run only a computer may take: refused when none was ever connected, waits for one that is closed', async () => {
  runner = true; computers = [];
  assert.match((await ask({ scope: 'loopback' })).refusal.error, /localhost/);
  assert.match((await ask({ scope: 'private' })).refusal.error, /your own network/);
  assert.equal((await ask({ execution: 'local' })).refusal.code, 'NO_WORKER');
  computers = [closed];
  assert.deepEqual(await ask({ scope: 'loopback' }), { refusal: null, waitsForComputer: true });
});

test('runners started on demand, runs pushed to a runner, and the system itself are never refused', async () => {
  runner = false; computers = [];
  assert.equal(await serverRunnerOnline({ RUNNERS_ON_DEMAND: 'true' }), true);
  assert.equal(await serverRunnerOnline({ EXECUTION_MODE: 'push' }), true);
  assert.equal(await serverRunnerOnline({}), false);
  assert.equal((await ask({ auth: { type: 'system' } })).refusal, null);
});

test('where a run would go, without the runner: a busy computer next, else nowhere and why', () => {
  assert.deepEqual(withoutServerRunner({ place: 'cloud', reason: 'computers-busy', computer: { id: 1 }, waiting: false }), { place: 'computer', reason: 'busy', computer: { id: 1 }, waiting: true });
  assert.equal(withoutServerRunner({ place: 'cloud', reason: 'no-computer' }).reason, 'runner-off');
  assert.equal(withoutServerRunner({ place: 'cloud', reason: 'engine-missing' }).reason, 'engine-missing');
  const own = { place: 'computer', reason: 'own' };
  assert.equal(withoutServerRunner(own), own);
});

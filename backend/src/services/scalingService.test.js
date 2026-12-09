import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSignal, scalingPrometheusLines, slotsPerRunnerSetting } from './scalingService.js';

const cap = 2; // CLOUD_RUNS_AT_ONCE
const slot = (runner, extra = {}, active = 0) => ({ name: `${runner}-x`, hostname: runner, active_jobs: active, capabilities: { runner, slots: 2, evidence: 'upload', agentSlots: 1, ...extra } });

test('nothing waiting, nobody there: zero demand, zero runners wanted', () => {
  const s = computeSignal({ cap });
  assert.equal(s.demandSlots, 0); assert.equal(s.desiredRunners, 0); assert.equal(s.backlogPerRunner, 0);
  assert.deepEqual(s.jobs, { queued: 0, runnable: 0, running: 0, oldestWaitSeconds: 0 });
  assert.equal(s.runners.live, 0); assert.equal(s.slotsPerRunner, 2);
});

test('work an organization may not start yet is not demand: 100 queued runs of a team allowed 2 need 2 slots', () => {
  const s = computeSignal({ cap, orgs: [{ queued: 100, running: 0 }], oldestJobWaitSeconds: 40 });
  assert.equal(s.jobs.queued, 100); assert.equal(s.jobs.runnable, 2); assert.equal(s.demandSlots, 2);
  assert.equal(s.desiredRunners, 1); assert.equal(s.jobs.oldestWaitSeconds, 40);
  // Already at its limit: the rest of its queue asks for nothing more.
  const full = computeSignal({ cap, orgs: [{ queued: 98, running: 2 }] });
  assert.equal(full.jobs.runnable, 0); assert.equal(full.demandSlots, 2);
  // Without CLOUD_RUNS_AT_ONCE nothing holds a team back.
  assert.equal(computeSignal({ cap: null, orgs: [{ queued: 5, running: 0 }] }).demandSlots, 5);
});

test('demand across organizations against the runners that are live; a draining runner is not capacity', () => {
  const orgs = [{ queued: 5, running: 2 }, { queued: 3, running: 1 }, { queued: 1, running: 0 }];
  const workers = [slot('r1', {}, 1), slot('r1', {}, 1), slot('r2', {}, 1), slot('r2', {}, 0), slot('r3', { draining: true }, 1), slot('r3', { draining: true }, 0)];
  const s = computeSignal({ cap: 4, orgs, workers });
  assert.equal(s.demandSlots, 4 + 4 + 1);
  assert.equal(s.runners.live, 2); assert.equal(s.runners.draining, 1); assert.equal(s.runners.slots, 4); assert.equal(s.runners.busySlots, 3);
  assert.equal(s.desiredRunners, 5);                       // 9 slots of work, 2 per runner
  assert.equal(s.backlogPerRunner, 4.5);                   // above the target of 2 → the group grows
  assert.deepEqual(s.runners.list.map(r => [r.name, r.slots, r.busy, r.draining]), [['r1', 2, 2, false], ['r2', 2, 1, false], ['r3', 2, 1, true]]);
  // Exactly full: the followed number equals the target.
  const even = computeSignal({ cap: null, orgs: [{ queued: 0, running: 4 }], workers: workers.slice(0, 4) });
  assert.equal(even.backlogPerRunner, even.slotsPerRunner);
});

test('AI agent runs share an organization\'s limit with its tests and need runners of their own kind of slot', () => {
  // One slot of two taken by an agent run: one test may run beside it.
  const shared = computeSignal({ cap, orgs: [{ queued: 4, running: 0, agentQueued: 0, agentRunning: 1 }] });
  assert.equal(shared.jobs.runnable, 1); assert.equal(shared.agent.running, 1);
  // Three organizations waiting for an agent, one agent slot a runner: three runners.
  const agents = computeSignal({ cap, orgs: [1, 2, 3].map(() => ({ queued: 0, running: 0, agentQueued: 1, agentRunning: 0 })), oldestAgentWaitSeconds: 12 });
  assert.equal(agents.agent.queued, 3); assert.equal(agents.desiredRunners, 3); assert.equal(agents.agent.oldestWaitSeconds, 12);
});

test('runners of the single-server deployment (no capabilities) are grouped by host name', () => {
  const s = computeSignal({ cap, workers: [{ name: 'abc-1', hostname: 'abc', active_jobs: 0, capabilities: {} }, { name: 'abc-2', hostname: 'abc', active_jobs: 1, capabilities: {} }] });
  assert.deepEqual(s.runners.list, [{ name: 'abc', slots: 2, busy: 1, draining: false, evidence: 'shared', agentSlots: 0 }]);
});

test('Prometheus lines carry the totals', () => {
  const s = computeSignal({ cap: null, orgs: [{ queued: 3, running: 1 }], workers: [slot('r1', {}, 1), slot('r1')], oldestJobWaitSeconds: 9, now: new Date('2026-11-14T10:00:00Z') });
  const lines = scalingPrometheusLines(s);
  assert.ok(lines.includes('qa_hosted_jobs_queued 3')); assert.ok(lines.includes('qa_hosted_runners_live 1'));
  assert.ok(lines.includes('qa_hosted_backlog_per_runner 4')); assert.ok(lines.includes('qa_hosted_desired_runners 2'));
  assert.ok(lines.includes('qa_hosted_jobs_oldest_wait_seconds 9')); assert.ok(lines.includes('qa_agent_cloud_runs_queued 0'));
});
test('slots per runner: SCALING_SLOTS_PER_RUNNER, 2 by default', () => {
  assert.equal(slotsPerRunnerSetting({ SCALING_SLOTS_PER_RUNNER: '3' }), 3); assert.equal(slotsPerRunnerSetting({}), 2);
});

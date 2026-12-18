import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rerouteBlocked, blockOf } from './blockedReroute.js';

const job = { kind_required: 'any', payload: {} };
const pc = { org_id: 'o1', kind: 'desktop', name: 'CPC-PC' };
const blocked = { vendor: 'Akamai Bot Manager', reference: '18.c7', url: 'https://shop.example/', atStep: 1 };
const ok = { job, worker: pc, blocked, cloudAllowed: true };

test('blocked on a computer, the cloud may take it and minutes are left: it goes to the cloud, and the run remembers why', () => {
  const r = rerouteBlocked({ ...ok, now: new Date('2026-11-24T10:00:00Z') });
  assert.deepEqual(r, { go: true, note: { from: 'CPC-PC', reason: 'bot-protection', vendor: 'Akamai Bot Manager', at: '2026-11-24T10:00:00.000Z' } });
  for (const kind of ['local', 'ci']) assert.equal(rerouteBlocked({ ...ok, worker: { ...pc, kind } }).go, true, kind);
});

test('once only: a site that refuses the cloud too ends the run', () => {
  assert.deepEqual(rerouteBlocked({ ...ok, already: true }), { go: false, why: 'once' });
});

test('never for an ordinary failure, or for the steps that were only skipped after the block', () => {
  assert.equal(rerouteBlocked({ ...ok, blocked: null }).why, 'not-blocked');
  assert.equal(rerouteBlocked({ ...ok, blocked: { ...blocked, skipped: true } }).why, 'not-blocked');
});

test('a run that may not go to the cloud stays where it is', () => {
  assert.equal(rerouteBlocked({ ...ok, job: { ...job, kind_required: 'local' } }).why, 'not-for-the-cloud', 'asked to stay on a computer, a site on the own machine, a plan without the cloud');
  assert.equal(rerouteBlocked({ ...ok, job: { ...job, kind_required: 'hosted' } }).why, 'not-for-the-cloud');
  assert.equal(rerouteBlocked({ ...ok, cloudAllowed: false }).why, 'no-minutes');
  assert.equal(rerouteBlocked({ ...ok, job: { ...job, payload: { grid: { provider: 'browserstack' } } } }).why, 'browserstack');
});

test('only from a computer of the organization: a run the cloud was refused is not sent anywhere', () => {
  assert.equal(rerouteBlocked({ ...ok, worker: { org_id: null, kind: 'hosted', name: 'pool-1' } }).why, 'not-a-computer');
  assert.equal(rerouteBlocked({ ...ok, worker: null }).why, 'no-job');
});

test('what "blocked" is read from: the step the engine marked, not the ones skipped after it', () => {
  assert.equal(blockOf([{ visual_comparison: null }, { visual_comparison: { blocked } }, { visual_comparison: { blocked: { ...blocked, skipped: true } } }]).vendor, 'Akamai Bot Manager');
  assert.equal(blockOf([{ visual_comparison: { blocked: { ...blocked, skipped: true } } }]), null);
  assert.equal(blockOf([]), null); assert.equal(blockOf(null), null);
});

test('a test of a batch plan\'s group stays on the group\'s computer: its browser and the rest of the group are there', () => {
  assert.deepEqual(rerouteBlocked({ ...ok, job: { ...job, payload: { keep: { key: 'b:0', pos: 1, last: false } } } }), { go: false, why: 'group' });
});

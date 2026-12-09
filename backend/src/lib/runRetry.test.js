import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retriesOf, retryDecision, earlierCloudMinutes, triesSummary } from './runRetry.js';

const pc = { kind: 'desktop', name: 'Ana’s Mac', org_id: 'o1', capabilities: {} };
const cloud = { kind: 'hosted', name: 'pool-1', org_id: null, capabilities: {} };
const first = { sequence: 4, actionType: 'click', error: 'Element not found\n  at line 2' };
const now = new Date('2026-11-28T10:00:30Z');

test('the number a test may ask for', () => {
  assert.deepEqual([retriesOf(null), retriesOf(undefined), retriesOf(0), retriesOf('2'), retriesOf(3)], [0, 0, 0, 2, 3]);
  assert.deepEqual([retriesOf(4), retriesOf(-1), retriesOf(1.5), retriesOf('many')], [null, null, null, null]);
});

test('a failed run is tried again while the test still has tries, and the note says what the try failed on', () => {
  const d = retryDecision({ job: { retries: 2 }, worker: pc, retried: [], failure: { first, failed: 1, startedAt: '2026-11-28T10:00:00Z' }, now });
  assert.equal(d.go, true);
  assert.deepEqual(d.note, { try: 1, of: 3, sequence: 4, actionType: 'click', error: 'Element not found', failed: 1, on: 'Ana’s Mac', at: '2026-11-28T10:00:30.000Z' });
  const second = retryDecision({ job: { retries: 2 }, worker: cloud, retried: [d.note], failure: { first, failed: 2, startedAt: '2026-11-28T09:59:00Z' }, now });
  assert.deepEqual([second.go, second.note.try, second.note.on, second.note.cloudMinutes], [true, 2, 'cloud', 1.5], 'a try in the cloud keeps its minutes; a cloud runner has no name to give');
  assert.deepEqual(retryDecision({ job: { retries: 2 }, worker: pc, retried: [d.note, second.note], failure: { first } }), { go: false, why: 'used-up' });
});

test('not tried again: nothing asked, refused by bot protection, a command line that leaves after one job', () => {
  assert.equal(retryDecision({ job: { retries: 0 }, worker: pc, failure: { first } }).why, 'not-asked');
  assert.equal(retryDecision({ job: {}, worker: pc, failure: { first } }).why, 'not-asked');
  assert.equal(retryDecision({ job: { retries: 3 }, worker: pc, failure: { first, blocked: true } }).why, 'bot-protection');
  const oneShot = { kind: 'ci', name: 'cli-ci', org_id: 'o1', capabilities: { oneShot: true } };
  assert.equal(retryDecision({ job: { retries: 3 }, worker: oneShot, failure: { first } }).why, 'one-shot');
  assert.equal(retryDecision({ job: { retries: 3 }, worker: { ...oneShot, capabilities: { oneShot: true, retries: true } }, failure: { first } }).go, true, 'a command line that takes the next try itself');
});

test('a known fault is not tried again: the judge made it amber, as expected; a real failure beside it is', () => {
  assert.deepEqual(retryDecision({ job: { retries: 2 }, worker: pc, failure: { first, failed: 1, knownFault: true }, now }), { go: false, why: 'known-fault' });
  assert.equal(retryDecision({ job: { retries: 2 }, worker: pc, failure: { first, failed: 2, knownFault: false }, now }).go, true);
});

test('a run that failed before any step did still gets a note', () => {
  const d = retryDecision({ job: { retries: 1 }, worker: pc, failure: { first: null, failed: 0, reason: 'The browser could not be started' }, now });
  assert.deepEqual([d.go, d.note.sequence, d.note.error], [true, null, 'The browser could not be started']);
});

test('the minutes of earlier cloud tries, and how the tries read', () => {
  assert.equal(earlierCloudMinutes([{ cloudMinutes: 0.4 }, { on: 'PC' }, { cloudMinutes: 1.25 }]), 1.65);
  assert.equal(earlierCloudMinutes(null), 0);
  assert.equal(triesSummary([], 'completed'), null);
  assert.equal(triesSummary([{}], 'completed'), 'passed on the 2nd try');
  assert.equal(triesSummary([{}, {}], 'completed'), 'passed on the 3rd try');
  assert.equal(triesSummary([{}, {}], 'failed'), 'failed 3 times');
  assert.equal(triesSummary([{}], 'running'), 'on its 2nd try');
});

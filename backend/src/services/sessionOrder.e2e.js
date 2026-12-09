/**
 * Task 6 — Integration verification for ordered capture & replay.
 *
 * Simulates interleaved capture (click → visual-check → fill → spacing-check
 * → click → assert-network-request) spanning two out-of-order batches.
 * Asserts that after session complete the persisted sequence matches
 * capturedAt order, and that click-before-type filtering ran server-side.
 *
 * Requires the backend to be running on http://localhost:5000.
 */

import { test, after } from 'node:test';
import assert from 'node:assert/strict';

const BASE = `http://localhost:${process.env.BACKEND_PORT || 5000}/api`;

async function api(method, path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.QA_CI_KEY}` },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  }
  return res.json();
}

// Its own project: the suites run in parallel and another one may delete "any" project
// between the listing and the session being created (seen as a 404 on POST /sessions).
let ownProject = null;
async function resolveProjectId() {
  if (!ownProject) ownProject = api('POST', '/projects', { name: `session order e2e ${Date.now()}` }).then(m => (m.project || m).id);
  return ownProject;
}
after(async () => { if (ownProject) await api('DELETE', `/projects/${await ownProject}`).catch(() => {}); });

test('E2E: shuffled-arrival batches produce capturedAt-ordered sequence after complete', async () => {
  const projectId = await resolveProjectId();

  // Create session
  const { session } = await api('POST', '/sessions', {
    projectId,
    title: `e2e-order-verify-${Date.now()}`,
  });
  const sid = session.id;

  /**
   * True capture timeline (user interactions in order):
   *   t=100  navigate
   *   t=200  click #email           ← will be removed (click-before-type)
   *   t=300  fill #email            ← survives
   *   t=400  visual-check (figma)   ← captured at creation, synced later
   *   t=500  spacing-check          ← captured at creation, synced later
   *   t=600  assert-network-request ← anchored to request fire-time
   *
   * We send two batches with intentionally wrong arrival order to prove
   * the server corrects the sequence via capturedAt.
   */

  // Batch 1 — arrives first, contains t=600 t=400 t=100 (out of order)
  const batch1 = [
    { actionType: 'assert-network-request', url: 'http://x/', capturedAt: 600, arrivalIndex: 0, value: '/api/login' },
    { actionType: 'visual-check',           url: 'http://x/', capturedAt: 400, arrivalIndex: 1 },
    { actionType: 'navigate',               url: 'http://x/', capturedAt: 100, arrivalIndex: 2 },
  ];
  await api('PUT', `/sessions/${sid}/actions`, { actions: batch1 });

  // Batch 2 — arrives second, contains t=200 t=300 t=500 (spanning batch boundary)
  const batch2 = [
    { actionType: 'click', url: 'http://x/', capturedAt: 200, arrivalIndex: 0, locatorValues: ['#email'] },
    { actionType: 'fill',  url: 'http://x/', capturedAt: 300, arrivalIndex: 1, locatorValues: ['#email'], value: 'user@test.com' },
    { actionType: 'spacing-check',           url: 'http://x/', capturedAt: 500, arrivalIndex: 2 },
  ];
  await api('PUT', `/sessions/${sid}/actions`, { actions: batch2 });

  // Complete — triggers finalizeSessionOrder
  await api('PUT', `/sessions/${sid}/complete`, {});

  // Fetch the finalised session
  const { actions } = await api('GET', `/sessions/${sid}`);

  // 1. click-before-type: click@200 precedes fill@200→300 on same locator → removed
  const types = actions.map(a => a.action_type);
  assert.ok(!types.includes('click'), `click-before-type not removed; got: ${types.join(', ')}`);

  // 2. Sequence must be contiguous 1..N
  const seqs = actions.map(a => a.sequence);
  const expected = Array.from({ length: actions.length }, (_, i) => i + 1);
  assert.deepEqual(seqs, expected, `sequence not contiguous: ${seqs.join(', ')}`);

  // 3. Action types must appear in capturedAt order (filtered list)
  // After removing the click, surviving capturedAt order: 100,300,400,500,600
  const expectedTypes = ['navigate', 'fill', 'visual-check', 'spacing-check', 'assert-network-request'];
  assert.deepEqual(types, expectedTypes,
    `Wrong order or types: expected ${expectedTypes.join(',')} got ${types.join(',')}`);
});

test('E2E: consecutive-duplicate actions are removed server-side', async () => {
  const projectId = await resolveProjectId();

  const { session } = await api('POST', '/sessions', {
    projectId,
    title: `e2e-dedup-verify-${Date.now()}`,
  });
  const sid = session.id;

  // Two identical clicks in a row — second should be deduped at finalize
  const actions = [
    { actionType: 'navigate', url: 'http://x/', capturedAt: 10, arrivalIndex: 0 },
    { actionType: 'click', url: 'http://x/', capturedAt: 20, arrivalIndex: 1, locatorValues: ['#btn'] },
    { actionType: 'click', url: 'http://x/', capturedAt: 30, arrivalIndex: 2, locatorValues: ['#btn'] },
  ];
  await api('PUT', `/sessions/${sid}/actions`, { actions });
  await api('PUT', `/sessions/${sid}/complete`, {});

  const { actions: finalActions } = await api('GET', `/sessions/${sid}`);
  const types = finalActions.map(a => a.action_type);

  // Duplicate click removed → [navigate, click]
  assert.deepEqual(types, ['navigate', 'click'],
    `Dedup failed; got: ${types.join(', ')}`);
  assert.deepEqual(finalActions.map(a => a.sequence), [1, 2]);
});

// insert-many / insert against the real database: order, renumbering, the flag, secrets,
// re-sent recorder steps.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { insertActions, insertAction, getActionsBySession, updateAction, addActions } from './sessionService.js';
import { snapshotFromAction, SNAPSHOT_FIELDS } from './runService.js';
import { ACTION_STEP_COLUMNS } from './actionColumns.js';
import { secretNames } from './sessionSecrets.js';

const projects = [];
after(async () => { if (projects.length) await query('DELETE FROM projects WHERE id = ANY($1)', [projects]); });

async function session(n = 3) {
  const { rows: [p] } = await query(`INSERT INTO projects (name) VALUES ('Insert steps e2e') RETURNING id`);
  projects.push(p.id);
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 'T', 'completed') RETURNING id`, [p.id]);
  for (let i = 1; i <= n; i++) await query(`INSERT INTO actions (session_id, sequence, action_type, locator_value_1) VALUES ($1, $2, 'click', $3)`, [s.id, i, `#s${i}`]);
  return s.id;
}

test('insert-many puts the steps in order after the position and renumbers the rest', async () => {
  const id = await session(3);
  const rows = await insertActions(id, 1, [
    { actionType: 'click', locatorValues: ['#accept'], inLayer: true, clickPoint: { x: 0.5, y: 0.5 } },
    { actionType: 'fill', locatorValues: ['#email'], value: 'a@b.c' },
  ], { onlyIfShown: [true, false] });
  assert.deepEqual(rows.map(r => [r.sequence, r.locator_value_1, r.only_if_shown]), [[2, '#accept', true], [3, '#email', false]]);
  assert.deepEqual(rows[0].click_point, { x: 0.5, y: 0.5 });
  const all = await getActionsBySession(id);
  assert.deepEqual(all.map(a => a.locator_value_1), ['#s1', '#accept', '#email', '#s2', '#s3']);
  assert.deepEqual(all.map(a => a.sequence), [1, 2, 3, 4, 5]);
  const toggled = await updateAction(rows[1].id, { onlyIfShown: true });
  assert.equal(toggled.only_if_shown, true);
});

test('a bad step writes nothing', async () => {
  const id = await session(2);
  await assert.rejects(insertActions(id, 0, [{ actionType: 'click' }, { nope: 1 }]), (e) => e.code === 'BAD_INPUT');
  assert.equal((await getActionsBySession(id)).length, 2);
});

test('record-into: a secret becomes the session secret, a re-sent step is not inserted twice', async () => {
  const id = await session(2);
  const first = await insertAction(id, 1, { actionType: 'fill', locatorValues: ['#pw'], inputType: 'password', value: '{{PASSWORD}}', secretValue: 'hunter2', clientId: 'rec-1', capturedAt: Date.now(), frameChain: [{ selectors: ['iframe#login'], url: 'https://x.test/f', name: '' }] });
  assert.equal(first.sequence, 2);
  assert.equal(first.value, '{{PASSWORD}}');
  assert.ok(Array.isArray(first.frame_chain) && first.frame_chain.length === 1);
  assert.deepEqual(await secretNames(id), ['PASSWORD']);
  const { rows } = await query('SELECT count(*)::int AS n FROM actions WHERE session_id = $1 AND value LIKE $2', [id, '%hunter2%']);
  assert.equal(rows[0].n, 0);
  const again = await insertAction(id, 2, { actionType: 'fill', locatorValues: ['#pw'], clientId: 'rec-1' });
  assert.equal(again.id, first.id);
  assert.equal((await getActionsBySession(id)).length, 3);
  const second = await insertAction(id, 2, { actionType: 'click', locatorValues: ['#go'], clientId: 'rec-2' });
  assert.equal(second.sequence, 3);
});

// A fill the recorder saw typed is replayed key by key (migration 102). The flag has to
// arrive at the engine from every way a step gets into a test, and belong to fills only.
test('a typed fill keeps its flag from the recorder to the engine; nothing else is ever typed', async () => {
  const id = await session(1);
  const at = Date.now();
  // As the recorder sends them (PUT /sessions/:id/actions).
  await addActions(id, [
    { actionType: 'fill', locatorValues: ['#email'], inputType: 'email', value: 'a@b.co', typed: true, clientId: 'typed-1', capturedAt: at + 1, arrivalIndex: 1 },
    { actionType: 'fill', locatorValues: ['#coupon'], inputType: 'text', value: 'SAVE20', clientId: 'typed-2', capturedAt: at + 2, arrivalIndex: 2 },
    { actionType: 'click', locatorValues: ['#go'], typed: true, clientId: 'typed-3', capturedAt: at + 3, arrivalIndex: 3 },
    { actionType: 'fill', locatorValues: ['#name'], inputType: 'text', value: 'Jo', typed: 'yes', clientId: 'typed-4', capturedAt: at + 4, arrivalIndex: 4 },
  ]);
  // What a job, the test page and "run in this browser" read.
  const byTarget = async () => Object.fromEntries((await getActionsBySession(id)).map(a => [a.locator_value_1, a.typed]));
  assert.deepEqual(await byTarget(), { '#s1': false, '#email': true, '#coupon': false, '#go': false, '#name': false }, 'only a fill, and only `true`');
  // Pasted, picked from another recording, recorded into a test: the same flag, in both spellings of a step.
  const inserted = await insertActions(id, 5, [
    { actionType: 'fill', locatorValues: ['#pasted'], value: 'x', typed: true },
    { actionType: 'press', locatorValues: ['#pasted'], value: 'Enter', typed: true },
  ]);
  assert.deepEqual(inserted.map(r => [r.locator_value_1, r.action_type, r.typed]), [['#pasted', 'fill', true], ['#pasted', 'press', false]]);
  // The switch on the test page, for a step recorded before the recorder noted typing.
  const all = await getActionsBySession(id);
  const coupon = all.find(a => a.locator_value_1 === '#coupon'), go = all.find(a => a.locator_value_1 === '#go');
  assert.equal((await updateAction(coupon.id, { typed: true })).typed, true);
  assert.equal((await updateAction(coupon.id, { typed: false })).typed, false);
  assert.equal((await updateAction(go.id, { typed: true })).typed, false, 'a click cannot be made "typed"');
  // Copies of a step (copy, split, merge, datasets, export) and the step as a run saw it carry it.
  assert.ok(ACTION_STEP_COLUMNS.includes('typed')); assert.ok(SNAPSHOT_FIELDS.includes('typed'));
  const email = (await getActionsBySession(id)).find(a => a.locator_value_1 === '#email');
  assert.equal(snapshotFromAction(email).typed, true);
  assert.equal(snapshotFromAction({ action_type: 'fill' }).typed, false);
});

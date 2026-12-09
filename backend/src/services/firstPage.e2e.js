// A value stored before the test's first page (lib/firstPage.js), against the real database: the
// routes that create, change and reorder steps write the mark; a step nobody touched keeps its own.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { insertActions, insertAction, getActionsBySession, updateAction } from './sessionService.js';
import { reorderSessionActions } from './reorderService.js';
import { copySteps } from './copyStepsService.js';

const projects = [];
after(async () => { if (projects.length) await query('DELETE FROM projects WHERE id = ANY($1)', [projects]); });

const STORE = { do: 'setStorage', key: 'jwtToken', value: '{{TOKEN}}' };
// Steps as stored: [type, value] pairs in order.
async function session(steps) {
  const { rows: [p] } = await query(`INSERT INTO projects (name) VALUES ('First page e2e') RETURNING id`);
  projects.push(p.id);
  const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status, completed_at) VALUES ($1, 'T', 'completed', NOW()) RETURNING id`, [p.id]);
  let i = 0;
  for (const [type, value] of steps) await query('INSERT INTO actions (session_id, sequence, action_type, url, value) VALUES ($1, $2, $3, $4, $5)', [s.id, ++i, type, type === 'navigate' ? 'https://shop.test/' : null, value == null ? null : JSON.stringify(value)]);
  return s.id;
}
const early = (a) => (a.action_type === 'browser' ? JSON.parse(a.value).early === true : null);

test('a storage step added before the first page is marked; added after it, it is not; a stored one nobody touched keeps what it has', async () => {
  const id = await session([['browser', STORE], ['navigate', null]]);
  const [first] = await insertActions(id, null, [{ actionType: 'browser', value: { do: 'setStorage', key: 'a', value: '1' } }]);
  assert.equal(JSON.parse(first.value).early, true, 'the answer carries the mark');
  const late = await insertAction(id, 3, { actionType: 'browser', value: JSON.stringify({ do: 'setStorage', key: 'b', value: '2', early: true }) });
  assert.equal(JSON.parse(late.value).early, undefined, 'after the page: no mark, whatever was sent');
  const all = await getActionsBySession(id);
  assert.deepEqual(all.map(early), [true, false, null, false], 'the stored step of today (now step 2) is left as it was');
});

test('saving a storage step before the first page marks it, and the answer says so; a step of another kind loses the mark', async () => {
  const id = await session([['browser', STORE], ['navigate', null], ['browser', { ...STORE, early: true }]]);
  const [today, , after] = await getActionsBySession(id);
  const saved = await updateAction(today.id, { value: JSON.stringify({ ...STORE, value: '{{API_TOKEN}}' }) });
  assert.deepEqual(JSON.parse(saved.value), { ...STORE, value: '{{API_TOKEN}}', early: true });
  assert.equal(JSON.parse((await updateAction(after.id, { value: JSON.stringify({ ...STORE, early: true }) })).value).early, undefined);
  const cookie = await updateAction(today.id, { value: JSON.stringify({ do: 'setCookie', name: 'a', value: 'b', early: true }) });
  assert.equal(JSON.parse(cookie.value).early, undefined);
  // Another field of the step (warn only): not a save of what it does, nothing written.
  const other = await session([['browser', STORE], ['navigate', null]]);
  const [s] = await getActionsBySession(other);
  await updateAction(s.id, { warn_only: true });
  assert.equal(early((await getActionsBySession(other))[0]), false);
});

test('a move: the storage step moved before the first page is marked, moved after it is not; a page added before a marked step takes the mark away', async () => {
  const id = await session([['navigate', null], ['browser', STORE], ['click', null]]);
  const [open, store, click] = await getActionsBySession(id);
  const moved = await reorderSessionActions(id, [store.id, open.id, click.id]);
  assert.deepEqual(moved.steps.map(s => [s.id, JSON.parse(s.value).early]), [[store.id, true]]);
  assert.deepEqual((await getActionsBySession(id)).map(early), [true, null, null]);
  await reorderSessionActions(id, [open.id, click.id, store.id]);
  assert.deepEqual((await getActionsBySession(id)).map(early), [null, null, false]);
  // Back before the page, then a page added at the beginning.
  await reorderSessionActions(id, [store.id, open.id, click.id]);
  await insertAction(id, null, { actionType: 'navigate', url: 'https://shop.test/start' });
  assert.deepEqual((await getActionsBySession(id)).map(early), [null, false, null, null]);
});

test('steps copied into a test are added steps', async () => {
  const from = await session([['browser', STORE], ['click', null]]);
  const to = await session([['navigate', null], ['click', null]]);
  const ids = (await getActionsBySession(from)).map(a => a.id);
  await copySteps(from, ids, { mode: 'existing', sessionId: to, insertAfterSequence: null });
  assert.deepEqual((await getActionsBySession(to)).map(early), [true, null, null, null]);
  // The source is left as it was.
  assert.deepEqual((await getActionsBySession(from)).map(early), [false, null]);
});

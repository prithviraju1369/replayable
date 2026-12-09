// These tests describe legacy push-to-runner semantics (immediate failure when the
// runner is unreachable). The default queue mode would leave batches running until a
// worker leases them, so pin push mode for this file.
process.env.EXECUTION_MODE = 'push';
process.env.RUNNER_URL = 'http://127.0.0.1:1'; // nothing listens here: pushes fail immediately, as the tests expect
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { createEnvironment } from './environmentService.js';
import { createRunBatch, maybeCompleteBatch, getRunBatch, listRunBatches, previewRunBatch, AS_RECORDED } from './runBatchService.js';

let projA, projB;

async function seedCompletedSession(projectId, title, tags) {
  const { rows: [session] } = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at, tags)
     VALUES ($1, $2, 'completed', NOW(), $3) RETURNING id`,
    [projectId, title, tags]
  );
  await query(
    `INSERT INTO actions (session_id, sequence, action_type, locator_value_1)
     VALUES ($1, 1, 'click', '#go')`,
    [session.id]
  );
  return session.id;
}

async function seedCompletedSessionWithStory(projectId, title, story) {
  const { rows: [session] } = await query(
    `INSERT INTO sessions (project_id, title, status, completed_at, meta)
     VALUES ($1, $2, 'completed', NOW(), $3) RETURNING id`,
    [projectId, title, JSON.stringify({ stories: [story] })]
  );
  await query(
    `INSERT INTO actions (session_id, sequence, action_type, locator_value_1)
     VALUES ($1, 1, 'click', '#go')`,
    [session.id]
  );
  return session.id;
}

async function waitForBatchTerminal(batchId, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { rows: [b] } = await query('SELECT status FROM run_batches WHERE id = $1', [batchId]);
    if (b.status !== 'running') return b.status;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error('Batch did not reach a terminal state in time');
}

before(async () => {
  const a = await query(`INSERT INTO projects (name) VALUES ('Batch Test Project A') RETURNING id`);
  const b = await query(`INSERT INTO projects (name) VALUES ('Batch Test Project B') RETURNING id`);
  projA = a.rows[0].id;
  projB = b.rows[0].id;
});

// Environments are account-wide now — they no longer cascade-delete with the
// projects above, so this file must clean up every named environment it
// creates itself, or a re-run collides on the global UNIQUE(name) constraint.
const ENV_NAMES_USED = [
  'staging', 'unreachable-env', 'shape-env', 'shape-env-that-does-not-exist',
  'scope-env', 'scope-default-env', 'sync-insert-env', 'story-env',
];

// Organizations of their own, for what must not cross from one to another.
const ownOrgs = [];
async function seedOrg(name) {
  const { rows: [o] } = await query(`INSERT INTO organizations (name, slug) VALUES ($1, $2) RETURNING id`, [name, `batch-${name}-${Date.now().toString(36)}-${ownOrgs.length}`]);
  ownOrgs.push(o.id);
  const { rows: [p] } = await query(`INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id`, [`${name} project`, o.id]);
  return { orgId: o.id, projectId: p.id };
}

after(async () => {
  await query('DELETE FROM organizations WHERE id = ANY($1)', [ownOrgs]);
  await query('DELETE FROM projects WHERE id = ANY($1)', [[projA, projB]]);
  await query('DELETE FROM environments WHERE name = ANY($1)', [ENV_NAMES_USED]);
});

test('createRunBatch: rejects a missing tag', async () => {
  await assert.rejects(createRunBatch(null, 'staging'), (err) => err.code === 'TAG_REQUIRED');
});

test('createRunBatch: rejects a missing environmentName', async () => {
  await assert.rejects(createRunBatch('smoke', null), (err) => err.code === 'ENVIRONMENT_NAME_REQUIRED');
});

test('createRunBatch: zero matching sessions ends failed with the reason (a batch that ran nothing did not pass)', async () => {
  const result = await createRunBatch('tag-that-matches-nothing', 'staging');
  assert.deepEqual(result.queued, []);
  assert.deepEqual(result.skipped, []);
  assert.equal(result.status, 'failed');
  assert.match(result.failureReason, /tag-that-matches-nothing/);
  const status = await waitForBatchTerminal(result.batchId);
  assert.equal(status, 'failed');
});

test('createRunBatch: the environment name is matched without regard to case, and environmentId is accepted instead', async () => {
  const env = await createEnvironment('Case-Env').catch(async () => (await query(`SELECT id, name FROM environments WHERE name = 'Case-Env' AND org_id = default_org_id()`)).rows[0]);
  const s = await seedCompletedSession(projA, 'Case Session', ['case-tag']);
  const byName = await createRunBatch('case-tag', 'case-ENV');
  assert.ok(byName.queued.includes(s));
  assert.equal(byName.environmentName, 'Case-Env');
  await waitForBatchTerminal(byName.batchId);
  const byId = await createRunBatch('case-tag', null, 'cli', null, null, null, { environmentId: env.id });
  assert.ok(byId.queued.includes(s));
  await waitForBatchTerminal(byId.batchId);
  await assert.rejects(createEnvironment('CASE-env'), (err) => err.code === 'ENVIRONMENT_EXISTS' && err.status === 409);
});

test('createRunBatch: the same environment, created once, is used identically by sessions in different projects (account-wide environments)', async () => {
  await createEnvironment('staging');
  const s1 = await seedCompletedSession(projA, 'Cross-Project A', ['smoke']);
  const s2 = await seedCompletedSession(projB, 'Cross-Project B', ['smoke']);

  const result = await createRunBatch('smoke', 'staging');
  assert.ok(result.queued.includes(s1));
  assert.ok(result.queued.includes(s2));
  await waitForBatchTerminal(result.batchId);

  const { rows } = await query('SELECT DISTINCT environment_id FROM runs WHERE session_id = ANY($1)', [[s1, s2]]);
  assert.equal(rows.length, 1, 'both sessions must resolve to the exact same environment row');
});

test('createRunBatch: all sessions skipped for a missing environment ends failed, naming the environment', async () => {
  const sNoEnv = await seedCompletedSession(projB, 'No Env Session', ['no-env-tag']);
  const result = await createRunBatch('no-env-tag', 'totally-missing-env');
  assert.deepEqual(result.queued, []);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].sessionId, sNoEnv);
  assert.match(result.skipped[0].reason, /totally-missing-env/);
  assert.match(result.failureReason, /no environment named "totally-missing-env"/);
  const status = await waitForBatchTerminal(result.batchId);
  assert.equal(status, 'failed');
});

test('createRunBatch: a session not in completed status is never considered (not queued, not skipped)', async () => {
  const { rows: [notDone] } = await query(
    `INSERT INTO sessions (project_id, title, status, tags) VALUES ($1, 'Not Done', 'in_progress', $2) RETURNING id`,
    [projA, ['in-progress-tag']]
  );
  const result = await createRunBatch('in-progress-tag', 'staging');
  assert.deepEqual(result.queued, []);
  assert.deepEqual(result.skipped, []);
  await query('DELETE FROM sessions WHERE id = $1', [notDone.id]);
});

test('createRunBatch: when the runner is unreachable, queued sessions still resolve the batch to failed', async () => {
  // No live runner on this test port — queueRunToRunner will throw, exercised via the real config.runnerUrl
  // (this backend test environment does not start a runner process).
  await createEnvironment('unreachable-env');
  const s = await seedCompletedSession(projA, 'Unreachable Runner Session', ['unreachable-tag']);
  const result = await createRunBatch('unreachable-tag', 'unreachable-env');
  assert.ok(result.queued.includes(s));
  const status = await waitForBatchTerminal(result.batchId, 8000);
  assert.equal(status, 'failed');
});

test('getRunBatch: returns batch and runs in the documented shape when every matched session is queued', async () => {
  await createEnvironment('shape-env');
  const s1 = await seedCompletedSession(projA, 'Shape Test Queued', ['shape-tag']);
  const result = await createRunBatch('shape-tag', 'shape-env');
  await waitForBatchTerminal(result.batchId, 8000);

  const full = await getRunBatch(result.batchId);
  assert.equal(full.batch.id, result.batchId);
  assert.equal(full.batch.tag, 'shape-tag');
  assert.equal(full.batch.environment_name, 'shape-env');
  assert.equal(full.runs.length, 1);
  assert.equal(full.runs[0].session_id, s1);
  assert.deepEqual(full.skipped, []);
});

test('getRunBatch: returns the skipped shape when the environment does not exist', async () => {
  const s2 = await seedCompletedSession(projB, 'Shape Test Skipped', ['shape-skip-tag']);
  const result = await createRunBatch('shape-skip-tag', 'shape-env-that-does-not-exist');
  await waitForBatchTerminal(result.batchId, 8000);

  const full = await getRunBatch(result.batchId);
  assert.equal(full.runs.length, 0);
  assert.equal(full.skipped.length, 1);
  assert.equal(full.skipped[0].session_id, s2);
});

test('getRunBatch: returns null for a nonexistent batch id', async () => {
  const result = await getRunBatch('00000000-0000-0000-0000-000000000000');
  assert.equal(result, null);
});

test('createRunBatch: with projectIds, only matches sessions in those projects', async () => {
  await createEnvironment('scope-env');
  const sA = await seedCompletedSession(projA, 'Scope A', ['scope-tag']);
  const sB = await seedCompletedSession(projB, 'Scope B', ['scope-tag']);

  const result = await createRunBatch('scope-tag', 'scope-env', 'cli', [projA]);
  assert.ok(result.queued.includes(sA));
  assert.ok(!result.queued.includes(sB));
  await waitForBatchTerminal(result.batchId, 8000);
});

test('createRunBatch: omitting projectIds matches every project (unchanged default behavior)', async () => {
  await createEnvironment('scope-default-env');
  const sA = await seedCompletedSession(projA, 'Scope Default A', ['scope-default-tag']);
  const sB = await seedCompletedSession(projB, 'Scope Default B', ['scope-default-tag']);

  const result = await createRunBatch('scope-default-tag', 'scope-default-env');
  assert.ok(result.queued.includes(sA));
  assert.ok(result.queued.includes(sB));
  await waitForBatchTerminal(result.batchId, 8000);
});

test('createRunBatch: persists the requested projectIds on the batch row for display, and null when omitted', async () => {
  const resultScoped = await createRunBatch('persist-tag-1', 'staging', 'cli', [projA, projB]);
  const { rows: [scopedRow] } = await query('SELECT project_ids FROM run_batches WHERE id = $1', [resultScoped.batchId]);
  assert.deepEqual([...scopedRow.project_ids].sort(), [projA, projB].sort());

  const resultAll = await createRunBatch('persist-tag-2', 'staging');
  const { rows: [allRow] } = await query('SELECT project_ids FROM run_batches WHERE id = $1', [resultAll.batchId]);
  assert.equal(allRow.project_ids, null);
});

test('listRunBatches: newest first, includes resolved project_names for a scoped batch and null for an all-projects batch', async () => {
  const resultScoped = await createRunBatch('list-tag-scoped', 'staging', 'cli', [projA]);
  const resultAll = await createRunBatch('list-tag-all', 'staging');

  const batches = await listRunBatches();
  const scopedEntry = batches.find(b => b.id === resultScoped.batchId);
  const allEntry = batches.find(b => b.id === resultAll.batchId);

  assert.ok(scopedEntry, 'scoped batch should appear in the list');
  assert.deepEqual(scopedEntry.project_ids, [projA]);
  assert.deepEqual(scopedEntry.project_names, ['Batch Test Project A']);

  assert.ok(allEntry, 'all-projects batch should appear in the list');
  assert.equal(allEntry.project_ids, null);
  assert.equal(allEntry.project_names, null);

  const scopedIdx = batches.findIndex(b => b.id === resultScoped.batchId);
  const allIdx = batches.findIndex(b => b.id === resultAll.batchId);
  assert.ok(allIdx < scopedIdx, 'more recently created batch should sort first');
});

test('createRunBatch: rejects when neither tag nor story is provided', async () => {
  await assert.rejects(createRunBatch(null, 'staging', 'cli', null, null), (err) => err.code === 'TAG_REQUIRED');
});

test('createRunBatch: rejects when both tag and story are provided (ambiguous)', async () => {
  await assert.rejects(createRunBatch('smoke', 'staging', 'cli', null, 'JIRA-1'), (err) => err.code === 'MATCH_AMBIGUOUS');
});

test('createRunBatch: matches by story when story is provided instead of tag', async () => {
  await createEnvironment('story-env');
  const sWithStory = await seedCompletedSessionWithStory(projA, 'Story Match', 'JIRA-100');
  const sWithoutStory = await seedCompletedSession(projA, 'No Story', ['some-other-tag']);

  const result = await createRunBatch(null, 'story-env', 'cli', null, 'JIRA-100');
  assert.ok(result.queued.includes(sWithStory));
  assert.ok(!result.queued.includes(sWithoutStory));
  await waitForBatchTerminal(result.batchId, 8000);
});

test('createRunBatch: persists the story used on the batch row, and tag/story are mutually exclusive in storage', async () => {
  // 'story-env' was already created by the previous test — environments are account-wide and unique by name.
  await seedCompletedSessionWithStory(projA, 'Story Persist', 'JIRA-200');

  const result = await createRunBatch(null, 'story-env', 'cli', null, 'JIRA-200');
  const { rows: [row] } = await query('SELECT tag, story FROM run_batches WHERE id = $1', [result.batchId]);
  assert.equal(row.tag, null);
  assert.equal(row.story, 'JIRA-200');
  await waitForBatchTerminal(result.batchId, 8000);
});

test('createRunBatch: every queued session has its run row inserted before createRunBatch returns (closes the premature-rollup race window)', async () => {
  await createEnvironment('sync-insert-env');
  const s1 = await seedCompletedSession(projA, 'Sync Insert 1', ['sync-insert-tag']);
  const s2 = await seedCompletedSession(projA, 'Sync Insert 2', ['sync-insert-tag']);

  const result = await createRunBatch('sync-insert-tag', 'sync-insert-env');
  assert.equal(result.queued.length, 2);

  const { rows } = await query('SELECT id FROM runs WHERE batch_id = $1', [result.batchId]);
  assert.equal(rows.length, 2);

  await waitForBatchTerminal(result.batchId, 8000);
});

// ── All tests of a project, as recorded, and what a batch would do before it starts ──

test('createRunBatch all: every recorded test of the projects given, only of this organization; shared steps and unfinished tests are left out', async () => {
  const mine = await seedOrg('all-mine'), theirs = await seedOrg('all-theirs');
  const { rows: [second] } = await query(`INSERT INTO projects (name, org_id) VALUES ('second', $1) RETURNING id`, [mine.orgId]);
  const a = await seedCompletedSession(mine.projectId, 'All A', []);
  const b = await seedCompletedSession(mine.projectId, 'All B', ['smoke']);
  const elsewhere = await seedCompletedSession(second.id, 'In the second project', []);
  const foreign = await seedCompletedSession(theirs.projectId, 'Theirs', []);
  const shared = await seedCompletedSession(mine.projectId, 'Shared steps', []);
  await query(`UPDATE sessions SET code = '{"shared": true}'::jsonb WHERE id = $1`, [shared]);
  const { rows: [live] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, 'Still recording', 'recording') RETURNING id`, [mine.projectId]);
  await query(`INSERT INTO actions (session_id, sequence, action_type, locator_value_1) VALUES ($1, 1, 'click', '#go')`, [live.id]);

  // One project of mine: its two tests, nothing of the second project, of the other organization, shared or unfinished.
  const one = await createRunBatch(null, null, 'dashboard', [mine.projectId], null, mine.orgId, { all: true, asRecorded: true });
  assert.deepEqual([...one.queued].sort(), [a, b].sort());
  assert.deepEqual(one.skipped, []);
  assert.equal(one.environmentName, AS_RECORDED);
  await waitForBatchTerminal(one.batchId);
  const { rows: runs } = await query('SELECT session_id, environment_id FROM runs WHERE batch_id = $1', [one.batchId]);
  assert.deepEqual(runs.map(r => r.session_id).sort(), [a, b].sort());
  assert.ok(runs.every(r => r.environment_id === null), 'as recorded: a run has no environment unless its test has one');
  const read = await getRunBatch(one.batchId);
  assert.equal(read.batch.all_tests, true);
  assert.equal(read.batch.tag, null);
  assert.equal(read.batch.environment_name, AS_RECORDED);

  // No project named: every project of this organization, and still nothing of the other one.
  const every = await createRunBatch(null, null, 'dashboard', null, null, mine.orgId, { all: true, asRecorded: true });
  assert.deepEqual([...every.queued].sort(), [a, b, elsewhere].sort());
  assert.ok(!every.queued.includes(foreign));
  await waitForBatchTerminal(every.batchId);

  // Another organization's project id names none of my tests: nothing runs, and the batch says so.
  const crossed = await createRunBatch(null, null, 'dashboard', [theirs.projectId], null, mine.orgId, { all: true, asRecorded: true });
  assert.deepEqual(crossed.queued, []);
  assert.equal(crossed.status, 'failed');
  assert.equal(crossed.failureReason, 'Nothing ran: there are no tests in the chosen projects yet.');
  assert.equal((await query('SELECT COUNT(*)::int AS n FROM runs WHERE session_id = $1', [foreign])).rows[0].n, 0, 'the other organization\'s test was never run');

  // The list marks an all-tests batch; a tag batch is not one.
  const tagged = await createRunBatch('smoke', null, 'dashboard', null, null, mine.orgId, { asRecorded: true });
  assert.deepEqual(tagged.queued, [b]);
  await waitForBatchTerminal(tagged.batchId);
  const list = await listRunBatches(mine.orgId);
  assert.equal(list.find(x => x.id === one.batchId).all_tests, true);
  assert.equal(list.find(x => x.id === tagged.batchId).all_tests, false);
  assert.equal(list.find(x => x.id === crossed.batchId).failure_reason, crossed.failureReason);
});

test('createRunBatch: a selection is exactly one of tag, story and all; an environment left out by mistake is still refused', async () => {
  await assert.rejects(createRunBatch('smoke', 'staging', 'cli', null, null, null, { all: true }), (err) => err.code === 'MATCH_AMBIGUOUS');
  await assert.rejects(createRunBatch(null, null, 'cli', null, null, null, { all: true }), (err) => err.code === 'ENVIRONMENT_NAME_REQUIRED');
  await assert.rejects(createRunBatch('smoke', null, 'cli', null, null, null, { asRecorded: 'yes' }), (err) => err.code === 'ENVIRONMENT_NAME_REQUIRED');
});

test('createRunBatch as recorded: a test with a default environment of its own runs on it, the others on none', async () => {
  const o = await seedOrg('as-recorded');
  const { rows: [env] } = await query(`INSERT INTO environments (name, org_id) VALUES ('Own env', $1) RETURNING id`, [o.orgId]);
  const plain = await seedCompletedSession(o.projectId, 'Plain', ['t']);
  const withEnv = await seedCompletedSession(o.projectId, 'With its own environment', ['t']);
  await query('UPDATE sessions SET default_environment_id = $2 WHERE id = $1', [withEnv, env.id]);
  const r = await createRunBatch('t', null, 'dashboard', null, null, o.orgId, { asRecorded: true });
  assert.equal(r.queued.length, 2);
  await waitForBatchTerminal(r.batchId);
  const { rows } = await query('SELECT session_id, environment_id FROM runs WHERE batch_id = $1', [r.batchId]);
  assert.equal(rows.find(x => x.session_id === plain).environment_id, null);
  assert.equal(rows.find(x => x.session_id === withEnv).environment_id, env.id);
});

test('previewRunBatch: counts the tests of a selection and says why none can run; a batch started anyway stores the same reason', async () => {
  const o = await seedOrg('preview'), other = await seedOrg('preview-other');
  // Four tests with the tag and no step (two of them not finished): the reviewer's workspace.
  for (const [title, status] of [['E1', 'completed'], ['E2', 'completed'], ['E3', 'recording'], ['E4', 'recording']]) {
    await query(`INSERT INTO sessions (project_id, title, status, tags) VALUES ($1, $2, $3, '{smoke}')`, [o.projectId, title, status]);
  }
  await seedCompletedSession(other.projectId, 'Not mine', ['smoke']);
  const none = await previewRunBatch({ tag: 'smoke' }, o.orgId);
  assert.deepEqual({ matched: none.matched, canRun: none.canRun, noSteps: none.noSteps, recording: none.recording, canStart: none.canStart }, { matched: 4, canRun: 0, noSteps: 4, recording: 0, canStart: false });
  assert.equal(none.reason, 'None of the 4 tests can run yet: they have no steps.');
  // Started anyway (the API, the command line): it ends as a batch that did not run, with the reason.
  const started = await createRunBatch('smoke', null, 'cli', null, null, o.orgId, { asRecorded: true });
  assert.equal(started.status, 'failed');
  assert.equal(started.failureReason, 'None of the 4 tests could run: they have no steps.');
  assert.equal((await getRunBatch(started.batchId)).batch.failure_reason, started.failureReason);
  assert.equal((await getRunBatch(started.batchId)).runs.length, 0);

  // One that can run, one still being recorded with steps, and no test for another tag.
  const ok = await seedCompletedSession(o.projectId, 'Runs', ['mixed']);
  const { rows: [live] } = await query(`INSERT INTO sessions (project_id, title, status, tags) VALUES ($1, 'Live', 'recording', '{mixed}') RETURNING id`, [o.projectId]);
  await query(`INSERT INTO actions (session_id, sequence, action_type, locator_value_1) VALUES ($1, 1, 'click', '#go')`, [live.id]);
  const mixed = await previewRunBatch({ tag: 'mixed' }, o.orgId);
  assert.deepEqual({ matched: mixed.matched, canRun: mixed.canRun, noSteps: mixed.noSteps, recording: mixed.recording, canStart: mixed.canStart, reason: mixed.reason }, { matched: 2, canRun: 1, noSteps: 0, recording: 1, canStart: true, reason: null });
  assert.equal((await previewRunBatch({ tag: 'nobody-has-this' }, o.orgId)).reason, 'No test has the tag "nobody-has-this".');
  // All tests: the five of this organization (the four empty ones, the two others), never the other organization's.
  const all = await previewRunBatch({ all: true }, o.orgId);
  assert.deepEqual([all.matched, all.canRun, all.noSteps, all.recording], [6, 1, 4, 1]);
  assert.equal((await previewRunBatch({ all: true, projectIds: [other.projectId] }, o.orgId)).matched, 0, 'another organization\'s project names none of my tests');
  // An environment that is gone is said before anything starts.
  const gone = await previewRunBatch({ tag: 'mixed', environmentId: '00000000-0000-4000-8000-000000000000' }, o.orgId);
  assert.equal(gone.canStart, false); assert.equal(gone.environmentMissing, true);
  await assert.rejects(previewRunBatch({}, o.orgId), (err) => err.code === 'TAG_REQUIRED');
  await assert.rejects(previewRunBatch({ tag: 'a', all: true }, o.orgId), (err) => err.code === 'MATCH_AMBIGUOUS');
  assert.ok(ok);
});

// ── The screen size of a batch (the third look of 2026-12-07, N5) ──
test('a batch that names no device runs each test at its own recorded size; a named device wins; each run says its screen', async () => {
  const o = await seedOrg('screen');
  const small = await seedCompletedSession(o.projectId, 'Recorded small', []);
  const wide = await seedCompletedSession(o.projectId, 'Recorded wide', []);
  const none = await seedCompletedSession(o.projectId, 'No recorded size', []);
  await query(`UPDATE sessions SET viewport = '{"width":1280,"height":900}'::jsonb WHERE id = $1`, [small]);
  await query(`UPDATE sessions SET viewport = '{"width":1440,"height":800}'::jsonb WHERE id = $1`, [wide]);

  // "As recorded" (what the batch form sends by default, and an API call without `device`).
  const asRecorded = await createRunBatch(null, null, 'dashboard', [o.projectId], null, o.orgId, { all: true, asRecorded: true, recordedSize: true });
  await waitForBatchTerminal(asRecorded.batchId);
  const read = await getRunBatch(asRecorded.batchId);
  const screenOfTest = (b, id) => b.runs.find(r => r.session_id === id).screen;
  assert.deepEqual(screenOfTest(read, small), { width: 1280, height: 900 });
  assert.deepEqual(screenOfTest(read, wide), { width: 1440, height: 800 });
  assert.deepEqual(screenOfTest(read, none), { width: 1920, height: 1080 }, 'a test with no recorded size runs as before');
  assert.deepEqual(read.runs.find(r => r.session_id === small).viewport, { width: 1280, height: 900 });
  assert.equal(read.runs.find(r => r.session_id === none).viewport, null);

  // A device named for the batch: every test runs as it, whatever it was recorded at.
  const laptop = await createRunBatch(null, null, 'dashboard', [o.projectId], null, o.orgId, { all: true, asRecorded: true, device: 'laptop', recordedSize: false });
  await waitForBatchTerminal(laptop.batchId);
  const named = await getRunBatch(laptop.batchId);
  for (const r of named.runs) { assert.equal(r.viewport, null); assert.deepEqual(r.screen, { width: 1366, height: 768 }); }
});

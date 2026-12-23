// The steps a run of a test is made of: its own, with the steps of the tests it uses in
// their places (lib/includedTests.js has the rules). Every way of starting a run reads its
// steps here, so a test that uses another runs the same from the dashboard, a batch, a
// dataset, the command line, a schedule and the browser.
import { query } from '../db/connection.js';
import { stepHashes } from '../lib/stepHash.js';
import * as sessionService from './sessionService.js';
import { expandIncludedTests, usesOtherTests } from '../lib/includedTests.js';
import { unrollBlocks } from '../lib/stepBlocks.js';
import { useRecordedWaits } from '../lib/recordedWait.js';
import { onlyFirstSelectors } from '../lib/firstSelectorOnly.js';

// → { actions, includedSessionIds }. Refuses (422, `code`) in words when a step names a
// test that cannot be run in its place.
// Then the test's blocks are unrolled (lib/stepBlocks.js: repeats, "only if", "repeat
// while"), so what a run is made of is always one flat list.
// `withoutStep`: the id of the test's first step when that step's helper runs as a run of its own
// before this one (services/runOrderService.js): left out here.
// `leaveOut`: ids of the test's own steps a batch plan leaves out (services/savedBatchService.js).
export async function actionsForRun(sessionId, { withoutStep = null, leaveOut = null } = {}) {
  // Before the steps are read: a change in between makes a result that does not count, never
  // one that counts for steps it did not do.
  const { rows: [of] } = await query('SELECT p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1', [sessionId]);
  const stepsHash = of ? (await stepHashes(query, of.org_id, [sessionId])).get(sessionId) : null;
  const withOthers = await withUsedTests(sessionId, withoutStep, leaveOut);
  return { actions: onlyFirstSelectors(unrollBlocks(useRecordedWaits(withOthers.actions)).actions), includedSessionIds: withOthers.includedSessionIds, stepsHash, leftOut: withOthers.leftOut };
}
async function withUsedTests(sessionId, withoutStep = null, leaveOut = null) {
  const out = new Set(Array.isArray(leaveOut) ? leaveOut.map(String) : []);
  const all = (await sessionService.getActionsBySession(sessionId)).filter(a => !withoutStep || a.id !== withoutStep);
  // A step the plan leaves out is run as a step turned off (runner engine/turnedOff.js): reported
  // skipped and counted apart on the run's page, never done. Blocks are never left out.
  const isBlock = (a) => ['block-start', 'block-end', 'condition'].includes(a.action_type ?? a.actionType);
  const leftOut = all.filter(a => out.has(String(a.id)) && !isBlock(a)).map(a => ({ id: a.id, sequence: a.sequence, type: a.action_type ?? a.actionType ?? null }));
  const gone = new Set(leftOut.map(a => String(a.id)));
  const actions = all.map(a => (gone.has(String(a.id)) ? { ...a, turned_off: true } : a));
  if (!usesOtherTests(actions)) return { actions, includedSessionIds: [], leftOut };
  // Only a test of the same organization: another organization's is one that does not exist.
  const { rows } = await query('SELECT p.org_id FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1', [sessionId]);
  const orgId = rows[0]?.org_id ?? null;
  const loadTest = async (id) => {
    const found = await query(
      'SELECT s.id, s.title FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1 AND p.org_id IS NOT DISTINCT FROM $2', [id, orgId]);
    if (!found.rows[0]) return null;
    return { id: found.rows[0].id, title: found.rows[0].title || '', actions: await sessionService.getActionsBySession(id) };
  };
  const expanded = await expandIncludedTests(sessionId, actions, loadTest);
  return { actions: expanded.actions, includedSessionIds: expanded.includedSessionIds, leftOut };
}

// The tests that use this one (a step of theirs runs its steps), for the test's own page
// and before it is removed: [{ id, title, steps }].
export async function testsUsing(sessionId) {
  const { rows } = await query(
    `SELECT s.id, s.title, COUNT(*)::int AS steps
       FROM actions a JOIN sessions s ON s.id = a.session_id
       JOIN projects p ON p.id = s.project_id
      WHERE a.action_type = 'run-test' AND a.value LIKE '%' || $1 || '%'
        AND p.org_id IS NOT DISTINCT FROM (SELECT p2.org_id FROM sessions s2 JOIN projects p2 ON p2.id = s2.project_id WHERE s2.id = $1::uuid)
      GROUP BY s.id, s.title ORDER BY s.title`, [String(sessionId)]);
  return rows;
}

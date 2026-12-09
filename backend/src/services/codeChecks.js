// A test that came from code and has no check left is never shown as passed: it did what it
// does, and nothing was verified. (A recorded test without checks is its recorder's own
// choice and stays as it is.) Which TESTS those are is read from their steps as they are
// now, the steps of the shared tests they run among them. Which RUNS is read from what each
// run did itself: a test that is changed later does not rewrite the runs it had.
import { query } from '../db/connection.js';
import { checksIn } from '../lib/codeImport/compile.js';
import { faultNote } from '../lib/expectedFailure.js';

const CHECK_LIKE = `(action_type LIKE 'assert-%' OR action_type IN ('visual-check', 'spacing-check', 'download', 'wait-for-url', 'api-call', 'db-query', 'dialog', 'run-test'))`;
async function checkRows(ids) {
  const byTest = new Map();
  if (!ids.length) return byTest;
  const { rows } = await query(`SELECT session_id, action_type, value FROM actions WHERE session_id = ANY($1::uuid[]) AND ${CHECK_LIKE}`, [ids]);
  for (const r of rows) { if (!byTest.has(r.session_id)) byTest.set(r.session_id, []); byTest.get(r.session_id).push(r); }
  return byTest;
}
const named = (rows) => (rows || []).filter(r => r.action_type === 'run-test').map(r => { try { return String(JSON.parse(r.value).sessionId).toLowerCase(); } catch { return null; } }).filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id || ''));
// A step names the test whose steps it runs by id: only those of the organization the
// asked tests belong to are looked at, as when a run is made (lib/includedTests.js).
async function sameOrganization(ids, askedIds) {
  if (!ids.length) return [];
  const { rows } = await query(
    `SELECT s.id FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE s.id = ANY($1::uuid[]) AND p.org_id IN (SELECT p2.org_id FROM sessions s2 JOIN projects p2 ON p2.id = s2.project_id WHERE s2.id = ANY($2::uuid[]))`, [ids, askedIds]);
  return rows.map(r => r.id);
}
const count = (rows) => checksIn((rows || []).filter(r => r.action_type !== 'run-test'));

/** How many checks each of these tests has now. */
export async function checkCounts(sessionIds) {
  const out = new Map();
  if (!sessionIds.length) return out;
  const first = await checkRows(sessionIds);
  const second = await checkRows(await sameOrganization([...new Set([...first.values()].flatMap(named))].filter(id => !first.has(id)), sessionIds));
  for (const id of sessionIds) out.set(id, count(first.get(id)) + named(first.get(id)).reduce((n, o) => n + count(first.get(o) || second.get(o)), 0));
  return out;
}

/** Those of these tests that came from code and check nothing (shared steps are not tests of their own). */
export async function withoutChecks(sessionIds) {
  const ids = [...new Set(sessionIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const { rows } = await query(`SELECT id FROM sessions WHERE id = ANY($1::uuid[]) AND code_import_id IS NOT NULL AND COALESCE(code->>'shared', '') <> 'true'`, [ids]);
  const counts = await checkCounts(rows.map(r => r.id));
  return new Set(rows.map(r => r.id).filter(id => !counts.get(id)));
}

const DID = `COALESCE(rr.action_snapshot->>'action_type', a.action_type)`;
/** Those of these finished runs, of tests that came from code, that made no check at all. */
export async function runsWithoutChecks(runIds) {
  const ids = [...new Set(runIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const { rows } = await query(
    `SELECT rr.run_id, COUNT(*) FILTER (WHERE rr.status <> 'skipped' AND (${DID} LIKE 'assert-%' OR ${DID} IN ('visual-check', 'spacing-check', 'download', 'wait-for-url')))::int AS sure,
            json_agg(json_build_object('action_type', ${DID}, 'value', COALESCE(rr.action_snapshot->>'value', a.value))) FILTER (WHERE rr.status <> 'skipped' AND ${DID} IN ('api-call', 'db-query', 'dialog')) AS maybe
       FROM run_results rr
       JOIN runs r ON r.id = rr.run_id AND r.status = 'completed'
       JOIN sessions s ON s.id = r.session_id AND s.code_import_id IS NOT NULL AND COALESCE(s.code->>'shared', '') <> 'true'
       LEFT JOIN actions a ON a.id = rr.action_id
      WHERE rr.run_id = ANY($1::uuid[])
      GROUP BY rr.run_id`, [ids]);
  return new Set(rows.filter(r => !r.sure && !checksIn(r.maybe || [])).map(r => r.run_id));
}

// When a run was asked for: its steps are the ones the test had then.
const ASKED = `COALESCE((SELECT MIN(j.created_at) FROM jobs j WHERE j.run_id = r.id), r.started_at, r.completed_at)`;
/** Those of these runs that are of steps an upload has changed since. */
export async function runsBeforeChange(runIds) {
  const ids = [...new Set(runIds.filter(Boolean))];
  if (!ids.length) return new Set();
  const { rows } = await query(
    `SELECT r.id FROM runs r JOIN sessions s ON s.id = r.session_id
      WHERE r.id = ANY($1::uuid[]) AND s.code ? 'changedAt' AND ${ASKED} < (s.code->>'changedAt')::timestamptz`, [ids]);
  return new Set(rows.map(r => r.id));
}

/**
 * Those of these runs that passed because the only steps that failed carry a known fault
 * (lib/expectedFailure.js; amber, "Known fault"): run id → { at: [the failed step numbers], why, mayPass? }.
 * A run that kept no mark is never one: it costs nothing but this one look.
 */
export async function runsWithKnownFault(runIds) {
  const ids = [...new Set(runIds.filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const { rows } = await query(
    `SELECT r.id, r.expected_failure AS copy, array_agg(rr.sequence ORDER BY rr.sequence) AS failed
       FROM runs r JOIN run_results rr ON rr.run_id = r.id AND rr.status = 'failed'
      WHERE r.id = ANY($1::uuid[]) AND r.status = 'completed' AND r.expected_failure IS NOT NULL
      GROUP BY r.id`, [ids]);
  for (const r of rows) {
    const note = faultNote(r.copy, r.failed);
    if (note) out.set(r.id, note);
  }
  return out;
}

/** Those of these runs that passed while a step that only warns did not: run id → how many such steps ("Passed with warnings"). */
export async function runsWithWarnings(runIds) {
  const ids = [...new Set(runIds.filter(Boolean))];
  const out = new Map();
  if (!ids.length) return out;
  const { rows } = await query(
    `SELECT rr.run_id, COUNT(*)::int AS n FROM run_results rr JOIN runs r ON r.id = rr.run_id
      WHERE rr.run_id = ANY($1::uuid[]) AND r.status = 'completed' AND rr.status = 'warned' GROUP BY rr.run_id`, [ids]);
  for (const r of rows) out.set(r.run_id, r.n);
  return out;
}

/**
 * Tests: `no_checks` on the ones that check nothing now; on the last run of the list,
 * `no_checks` when it checked nothing, `outdated` when the test was changed by an upload
 * since, `known_fault` when it passed on a known fault, and `warned_count` when it passed with
 * warnings. Never fails a page.
 */
export async function markTests(tests) {
  try {
    const lasts = tests.map(t => t.last_run?.id);
    const [none, empty, old, fault, warned] = await Promise.all([withoutChecks(tests.map(t => t.id)), runsWithoutChecks(lasts), runsBeforeChange(lasts), runsWithKnownFault(lasts), runsWithWarnings(lasts)]);
    for (const t of tests) {
      if (t.last_run && warned.has(t.last_run.id)) t.last_run.warned_count = warned.get(t.last_run.id);
      if (none.has(t.id)) t.no_checks = true;
      if (t.last_run && empty.has(t.last_run.id)) t.last_run.no_checks = true;
      if (t.last_run && old.has(t.last_run.id)) t.last_run.outdated = true;
      if (t.last_run && fault.has(t.last_run.id)) t.last_run.known_fault = fault.get(t.last_run.id);
    }
  } catch (err) { console.error('checks of tests from code:', err.message); }
  return tests;
}
/**
 * Runs: `no_checks` on the ones that checked nothing, `outdated` on those of steps an upload has
 * changed since, `known_fault` { at, why } on those that passed on a known fault.
 */
export async function markRuns(runs) {
  try {
    const done = runs.filter(r => r.status === 'completed' || r.status === 'failed').map(r => r.id);
    const [none, old, fault] = await Promise.all([runsWithoutChecks(done), runsBeforeChange(done), runsWithKnownFault(done)]);
    for (const r of runs) { if (none.has(r.id)) r.no_checks = true; if (old.has(r.id)) r.outdated = true; if (fault.has(r.id)) r.known_fault = fault.get(r.id); }
  } catch (err) { console.error('checks of tests from code:', err.message); }
  return runs;
}

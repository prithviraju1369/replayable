// The links of a test (its stories, its test case, the bugs found with it), the traceability
// page and the JUnit file of a run or a batch. The rules are in lib/traceability.js.
import { query, withTransaction } from '../db/connection.js';
import { buildTraceability, cleanKey, failureKey, keysInTitle, knownFaultNote, knownFaultReason, outcomeOf, storyKey, testOutcome, MAX_BUGS, MAX_STORIES, RESULT_DAYS } from '../lib/traceability.js';
import { gridLabel } from '../lib/browserstack.js';
import { checksIn } from '../lib/codeImport/compile.js';
import { runsWithKnownFault } from './codeChecks.js';
import { shareableReason } from '../lib/shareable.js';
import { junitProblem, junitCause } from '../lib/junitWords.js';
import { resultsOfRuns } from './runWordsService.js';
import { keptMarks } from '../lib/expectedFailure.js';
import { DEFAULT_DEVICE, getDeviceProfile } from '../lib/devices.js';
import { stepHashes } from '../lib/stepHash.js';
import { junitXml } from '../lib/junitXml.js';
import { batchName } from '../lib/batchName.js';
import { checkStepSql } from '../lib/runCounts.js';

export const MAX_TESTS = 5000, MAX_RESULTS = 5000;
/** The most tests one page looks at; a test may lower it. */
export const LIMITS = { tests: MAX_TESTS };
const bad = (message) => Object.assign(new Error(message), { code: 'BAD_INPUT', status: 400 });
const keyOr = (raw, what) => { const k = cleanKey(raw); if (!k) throw bad(`${what} is a key of one line, such as WEB-123, at most 60 characters`); return k; };
const storiesOf = (meta) => (Array.isArray(meta?.stories) ? meta.stories.filter(s => typeof s === 'string' && s.trim()) : []);
const bugOf = (b) => ({ key: b.bug_key, status: b.status, runId: b.run_id, foundAt: b.created_at, closedAt: b.closed_at, ...(b.closed_by_jira ? { closedInJira: true } : {}), ...(b.rerun_run_id ? { ranAgain: b.rerun_run_id } : {}) });

/** What a test is linked to, and what its title suggests that it is not linked to yet. */
export async function getLinks(sessionId) {
  const { rows: [s] } = await query('SELECT id, title, test_case_key, meta FROM sessions WHERE id = $1', [sessionId]);
  if (!s) return null;
  const { rows: bugs } = await query('SELECT bug_key, status, run_id, created_at, closed_at, closed_by_jira, rerun_run_id FROM test_bugs WHERE session_id = $1 ORDER BY (status = \'open\') DESC, created_at DESC', [sessionId]);
  const stories = storiesOf(s.meta), said = keysInTitle(s.title), known = new Set([...stories, s.test_case_key, ...bugs.map(b => b.bug_key)].filter(Boolean).map(k => k.toUpperCase()));
  return {
    testCase: s.test_case_key, stories, bugs: bugs.map(bugOf),
    suggested: { testCase: s.test_case_key || !said.testCase || known.has(said.testCase) ? null : said.testCase, stories: said.stories.filter(k => !known.has(k)) },
  };
}

const keysOf = (list, what) => { if (!Array.isArray(list) || list.length > MAX_STORIES) throw bad(`${what} are a list of at most ${MAX_STORIES} keys`); return [...new Set(list.map(k => keyOr(k, 'A story')))]; };
/**
 * testCase: a key, or null for none. stories: the whole list; addStories / removeStories: only
 * those, so that two people who each add one both keep theirs. What is left out stays.
 */
export async function setLinks(sessionId, { testCase, stories, addStories, removeStories } = {}) {
  if ([testCase, stories, addStories, removeStories].every(x => x === undefined)) throw bad('Say the test case, the stories, or both');
  if (stories !== undefined && (addStories !== undefined || removeStories !== undefined)) throw bad('Give the whole list of stories, or what to add and remove, not both');
  const caseKey = testCase === undefined ? undefined : testCase === null || testCase === '' ? null : keyOr(testCase, 'The test case');
  const whole = stories === undefined ? null : keysOf(stories, 'The stories'), add = keysOf(addStories ?? [], 'The stories to add');
  // One that is removed is named as it stands there, also when it is no key we would take today.
  const drop = new Set((Array.isArray(removeStories) ? removeStories : removeStories === undefined ? [] : [null]).map(k => { if (typeof k !== 'string') throw bad('The stories to remove are a list of keys'); return storyKey(k); }));
  const found = await withTransaction(async (client) => {
    const { rows: [s] } = await client.query('SELECT meta, test_case_key FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
    if (!s) return false;
    const changing = !!(whole || add.length || drop.size);
    const stay = storiesOf(s.meta).filter(k => !drop.has(storyKey(k))), had = new Set(stay.map(storyKey));
    const now = changing ? whole || [...stay, ...add.filter(k => !had.has(storyKey(k)))] : storiesOf(s.meta);
    if (now.length > MAX_STORIES) throw bad(`A test belongs to at most ${MAX_STORIES} stories`);
    // One key is a story or the test case of a test, never both: each gets a line of its own in Jira.
    const theCase = caseKey !== undefined ? caseKey : s.test_case_key;
    if (theCase && now.some(k => storyKey(k) === storyKey(theCase))) {
      const k = storyKey(theCase);
      throw bad(caseKey !== undefined && caseKey !== null
        ? `${k} is a story of this test, so it cannot be its test case too. A test case is another key (in Zephyr, such as ${k.replace(/-(\d+)$/, '-T$1')})`
        : `${k} is the test case of this test, so it cannot be one of its stories too`);
    }
    if (caseKey !== undefined) await client.query('UPDATE sessions SET test_case_key = $2 WHERE id = $1', [sessionId, caseKey]);
    if (changing) {
      await client.query(`UPDATE sessions SET meta = jsonb_set(CASE WHEN jsonb_typeof(meta) = 'object' THEN meta ELSE '{}'::jsonb END, '{stories}', $2::jsonb) WHERE id = $1`, [sessionId, JSON.stringify(now)]);
    }
    return true;
  });
  return found ? getLinks(sessionId) : null;
}

/** The failure of a run as lib/traceability.js failureKey tells failures apart, or null when no step failed. */
export async function failureOf(runId) {
  const { rows } = await query('SELECT sequence, status, action_snapshot AS step FROM run_results WHERE run_id = $1 ORDER BY sequence', [runId]);
  const failed = rows.find(x => x.status === 'failed');
  return failed ? failureKey(rows, { ...failed.step, sequence: failed.sequence }) : null;
}

// Where a run found something, kept with the bug: the run itself is deleted after a while.
async function foundIn(runId, sessionId) {
  const { rows: [r] } = await query(
    `SELECT r.id, r.session_id, r.environment_id, e.name AS environment, r.grid, r.device_profile, r.dataset_row_id, r.label FROM runs r LEFT JOIN environments e ON e.id = r.environment_id WHERE r.id = $1`, [runId]);
  if (!r || r.session_id !== sessionId) throw bad('The run is not one of this test');
  const { rows } = await query('SELECT sequence, status, action_snapshot AS step FROM run_results WHERE run_id = $1 ORDER BY sequence', [runId]);
  const failed = rows.find(x => x.status === 'failed');
  return { environmentId: r.environment_id, environment: r.environment, grid: r.grid, device: r.device_profile, rowId: r.dataset_row_id, row: r.label,
    ...(failed ? { step: failed.sequence, failure: failureKey(rows, { ...failed.step, sequence: failed.sequence }) } : {}) };
}

/** A bug found with this test; the same key again opens it again. */
export async function addBug(sessionId, { key, runId = null, userId = null } = {}) {
  const k = keyOr(key, 'A bug');
  const found = runId != null ? await foundIn(runId, sessionId) : null;
  const there = await withTransaction(async (client) => {
    const { rows } = await client.query('SELECT 1 FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
    if (!rows.length) return false;
    const { rows: [{ n }] } = await client.query('SELECT COUNT(*)::int AS n FROM test_bugs WHERE session_id = $1 AND bug_key <> $2', [sessionId, k]);
    if (n >= MAX_BUGS) throw bad(`A test names at most ${MAX_BUGS} bugs: remove one that is closed`);
    await client.query(
      `INSERT INTO test_bugs (session_id, run_id, bug_key, created_by, found) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (session_id, bug_key) DO UPDATE SET status = 'open', closed_at = NULL, closed_by_jira = false, run_id = COALESCE(EXCLUDED.run_id, test_bugs.run_id), found = COALESCE(EXCLUDED.found, test_bugs.found)`, [sessionId, runId, k, userId, found ? JSON.stringify(found) : null]);
    return true;
  });
  if (!there) return null;
  return getLinks(sessionId);
}
export async function setBugStatus(sessionId, key, status) {
  if (!['open', 'closed'].includes(status)) throw bad('A bug is open or closed');
  // A person decides: Jira does not open again what they closed.
  const { rowCount } = await query(`UPDATE test_bugs SET status = $3::varchar, closed_by_jira = false, closed_at = CASE WHEN $3::varchar = 'closed' THEN COALESCE(closed_at, NOW()) END WHERE session_id = $1 AND bug_key = $2`, [sessionId, cleanKey(key), status]);
  return rowCount ? getLinks(sessionId) : null;
}
export async function removeBug(sessionId, key) {
  const { rowCount } = await query('DELETE FROM test_bugs WHERE session_id = $1 AND bug_key = $2', [sessionId, cleanKey(key)]);
  return rowCount ? getLinks(sessionId) : null;
}

/** Adds `test_case_key`, `stories` and `open_bugs` to the rows of a tests list. */
export async function markLinks(tests) {
  const ids = tests.map(t => t.id);
  if (!ids.length) return tests;
  const { rows } = await query(
    `SELECT s.id, s.test_case_key, s.meta->'stories' AS stories, ARRAY(SELECT b.bug_key FROM test_bugs b WHERE b.session_id = s.id AND b.status = 'open' ORDER BY b.created_at) AS open_bugs
       FROM sessions s WHERE s.id = ANY($1::uuid[])`, [ids]);
  const by = new Map(rows.map(r => [r.id, r]));
  for (const t of tests) { const r = by.get(t.id); t.test_case_key = r?.test_case_key ?? null; t.stories = storiesOf({ stories: r?.stories }); t.open_bugs = r?.open_bugs ?? []; }
  return tests;
}

// What a run's results say, for its outcome: how many steps failed, what the first of them
// said, whether the site refused the visit (at any step, also one that only warns), and
// whether anything was verified: a check that was made, not one that was left out, only
// warned or only read. Throws when it cannot be read: nothing is called good by default.
const DID = `COALESCE(rr.action_snapshot->>'action_type', a.action_type)`;
// A step that only warns cannot fail: it verifies nothing. (A step with a known fault is not softened: it
// fails as any step, lib/expectedFailure.js.)
const WARNS = `COALESCE((rr.action_snapshot->>'warn_only')::boolean, a.warn_only, false)`;
const MADE = `(rr.status IN ('passed', 'failed') AND NOT ${WARNS})`;
async function withResults(runs) {
  const ids = runs.map(r => r.id);
  if (!ids.length) return runs;
  const { rows } = await query(
    `SELECT rr.run_id, COUNT(*) FILTER (WHERE rr.status = 'failed')::int AS failed_count, (array_agg(rr.error_message ORDER BY rr.sequence) FILTER (WHERE rr.status = 'failed'))[1] AS first_error,
            BOOL_OR(rr.visual_comparison ? 'blocked' AND COALESCE(rr.visual_comparison->'blocked'->>'skipped', '') <> 'true') AS blocked,
            BOOL_OR(${MADE} AND ((${DID} LIKE 'assert-%' AND ${DID} NOT IN ('assert-list', 'assert-looks-same', 'assert-page-health')) OR ${DID} IN ('visual-check', 'spacing-check', 'download', 'wait-for-url', 'email')
              OR (${DID} = 'assert-looks-same' AND COALESCE(rr.visual_comparison->>'first', '') <> 'true'))) AS sure,
            json_agg(json_build_object('action_type', ${DID}, 'value', COALESCE(rr.action_snapshot->>'value', a.value))) FILTER (WHERE ${MADE} AND ${DID} IN ('api-call', 'db-query', 'dialog', 'assert-list', 'assert-page-health')) AS maybe,
            COUNT(*) FILTER (WHERE rr.status = 'skipped' AND ${DID} LIKE 'assert-%' AND COALESCE(rr.visual_comparison->>'notShown', '') <> 'true' AND NOT COALESCE((rr.action_snapshot->>'only_if_shown')::boolean, false) AND NOT (rr.action_snapshot ? 'in_block'))::int AS not_made
       FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id WHERE rr.run_id = ANY($1::uuid[]) GROUP BY rr.run_id`, [ids]);
  const by = new Map(rows.map(r => [r.run_id, r]));
  // What can be false: a list that was only read, or a page whose loading time only warns, is no check.
  const rules = (m) => {
    if (m.action_type !== 'assert-list' && m.action_type !== 'assert-page-health') return checksIn([m]) > 0;
    let list; try { list = JSON.parse(m.value)?.rules; } catch { list = null; }
    return Array.isArray(list) && list.some(x => x && typeof x === 'object' && !x.warnOnly && (m.action_type === 'assert-list' || ['errors', 'images', 'links'].includes(x.kind)));
  };
  // Passed with only steps that have a known fault failing (lib/expectedFailure.js): { at, why }.
  const faults = await runsWithKnownFault(runs.filter(r => r.status === 'completed').map(r => r.id));
  for (const r of runs) { if (faults.has(r.id)) r.known_fault = faults.get(r.id); }
  for (const r of runs) { const x = by.get(r.id); r.failed_count = x?.failed_count ?? 0; r.first_error = x?.first_error ?? null; r.blocked = x?.blocked === true; r.verified = x?.sure === true || (x?.maybe || []).some(rules); r.not_made = x?.not_made ?? 0; }
  return runs;
}

/** What one run came to (lib/traceability.js outcomeOf), as the traceability page judges it; null when there is no such run. */
export async function runOutcome(runId) {
  const { rows } = await query('SELECT id, status, failure_reason FROM runs WHERE id = $1', [runId]);
  if (!rows.length) return null;
  await withResults(rows);
  return outcomeOf({ ...rows[0], outdated: false });
}

/** The ids of the tests that belong to a story, in whatever spelling they were linked to it. */
export async function testsOfStory(orgId, story) {
  const key = storyKey(story);
  const { rows } = await query(`SELECT s.id, s.meta->'stories' AS stories FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = COALESCE($1, default_org_id()) AND jsonb_typeof(s.meta->'stories') = 'array' AND s.meta->'stories' <> '[]'::jsonb`, [orgId ?? null]);
  return rows.filter(r => storiesOf({ stories: r.stories }).some(k => k === story || storyKey(k) === key)).map(r => r.id);
}

// ── The page ─────────────────────────────────────────────────────────────────
// What tells the results of one test apart: where it ran, in which browser, on which device,
// with which row of data (the row itself: two datasets may have rows of one name, and one
// that is renamed stays the same). A browser chosen by name is the same as the one a run has
// anyway, and its version is none of it: the next run has another.
const COMBINATION = `r.environment_id, r.device_profile, r.dataset_row_id,
  CASE WHEN r.grid IS NULL OR (r.grid->>'provider' = 'local' AND r.grid->>'engine' = 'chromium') THEN '' ELSE concat_ws('|', COALESCE(r.grid->>'provider', ''), COALESCE(r.grid->>'id', r.grid->>'engine', r.grid->>'browser', '')) END`;
const AT = 'COALESCE(r.completed_at, r.started_at, NOW())';

/**
 * Every test of the organization (or of one project), with the newest result of each
 * environment, browser, device and data row of the last RESULT_DAYS days.
 */
export async function getTraceability(orgId, { projectId = null, environmentId = null, story = null } = {}) {
  // Which tests it is about, by the little that says so: those of the story or of the project,
  // and every other test of the same stories, in whatever project. A story is ready with ALL
  // its tests; one that is still being recorded is one that has not run.
  const { rows: all } = await query(
    `SELECT s.id, p.id AS project_id, p.org_id, s.meta->'stories' AS stories FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = COALESCE($1, default_org_id())
        -- A test made to be used by others counts by itself only once somebody linked it to a story or a test case.
        AND (COALESCE(s.code->>'shared', '') <> 'true' OR s.test_case_key IS NOT NULL OR (jsonb_typeof(s.meta->'stories') = 'array' AND s.meta->'stories' <> '[]'::jsonb))
      ORDER BY p.name, s.title, s.id`, [orgId ?? null]);
  const wanted = story ? storyKey(story) : null, keys = new Map(all.map(r => [r.id, storiesOf({ stories: r.stories }).map(storyKey)]));
  const here = all.filter(r => (!wanted || keys.get(r.id).includes(wanted)) && (!projectId || r.project_id === projectId)), theirs = new Set(here.flatMap(r => keys.get(r.id))), inHere = new Set(here.map(r => r.id));
  const about = wanted || projectId ? all.filter(r => inHere.has(r.id) || keys.get(r.id).some(k => theirs.has(k) && (!wanted || k === wanted))) : all;
  const more = about.length > LIMITS.tests, ids = about.slice(0, LIMITS.tests).map(r => r.id), org = all[0]?.org_id ?? orgId ?? null;
  const { rows } = ids.length ? await query(
    `SELECT s.id, s.title, s.status, s.test_case_key, s.meta->'stories' AS stories, p.id AS project_id, p.name AS project,
            COALESCE((SELECT json_agg(json_build_object('key', b.bug_key, 'status', b.status, 'runId', b.run_id) ORDER BY b.created_at) FROM test_bugs b WHERE b.session_id = s.id), '[]'::json) AS bugs
       FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = ANY($1::uuid[]) ORDER BY p.name, s.title, s.id`, [ids]) : { rows: [] };
  const list = rows;
  const { rows: runs } = ids.length ? await query(
    `SELECT DISTINCT ON (r.session_id, ${COMBINATION}) r.id, r.session_id, r.status, r.failure_reason, ${AT} AS at, r.grid, r.device_profile, r.steps_hash, e.name AS environment, d.identifier AS row
       FROM runs r LEFT JOIN environments e ON e.id = r.environment_id LEFT JOIN dataset_rows d ON d.id = r.dataset_row_id
      WHERE r.session_id = ANY($1::uuid[]) AND r.status IN ('completed', 'failed') AND ${AT} > NOW() - ($2 || ' days')::interval AND ($3::uuid IS NULL OR r.environment_id = $3)
        -- What was taken away is not asked of the test any more: an environment, a row of data.
        AND NOT (r.environment_id IS NULL AND r.environment_name IS NOT NULL) AND NOT (r.dataset_row_id IS NULL AND r.label IS NOT NULL)
      ORDER BY r.session_id, ${COMBINATION}, ${AT} DESC, r.id`, [ids, String(RESULT_DAYS), environmentId]) : { rows: [] };
  await withResults(runs);
  const hashes = ids.length ? await stepHashes(query, org, ids) : new Map();
  const byTest = new Map();
  for (const r of runs) {
    // Of other steps than the test has now (or from before that was kept): it proves nothing.
    if (!r.steps_hash || r.steps_hash !== hashes.get(r.session_id)) r.outdated = true;
    if (!byTest.has(r.session_id)) byTest.set(r.session_id, []);
    byTest.get(r.session_id).push({ outcome: outcomeOf(r), runId: r.id, at: r.at, environment: r.environment, browser: gridLabel(r.grid) || 'Chromium', device: r.device_profile === 'desktop' ? null : r.device_profile, row: r.row, ...(r.not_made ? { notMade: r.not_made } : {}), ...(r.outdated ? { outdated: true, ...(r.steps_hash ? {} : { before: true }) } : {}) });
  }
  // The last one there ever was, for a test without a result that counts: to say when that was.
  const none = ids.filter(id => !byTest.has(id));
  const { rows: old } = none.length ? await query(
    `SELECT DISTINCT ON (r.session_id) r.session_id, r.id, ${AT} AS at FROM runs r WHERE r.session_id = ANY($1::uuid[]) AND r.status IN ('completed', 'failed') AND ($2::uuid IS NULL OR r.environment_id = $2) ORDER BY r.session_id, ${AT} DESC`, [none, environmentId]) : { rows: [] };
  const lastOf = new Map(old.map(o => [o.session_id, { id: o.id, at: o.at }]));
  const tests = list.map(r => {
    const results = (byTest.get(r.id) || []).sort((a, b) => (a.outcome === 'passed') - (b.outcome === 'passed') || new Date(b.at) - new Date(a.at)), newest = results.reduce((m, x) => (!m || new Date(x.at) > new Date(m.at) ? x : m), null);
    return {
      id: r.id, title: r.title, projectId: r.project_id, project: r.project, testCase: r.test_case_key, stories: storiesOf({ stories: r.stories }), bugs: r.bugs,
      outcome: r.status === 'completed' ? testOutcome(results) : 'notRun', ...(r.status === 'completed' ? {} : { recording: true }), run: newest ? { id: newest.runId, at: newest.at } : lastOf.get(r.id) || null,
      results: results.slice(0, 12), moreResults: Math.max(0, results.length - 12),
    };
  });
  const page = buildTraceability(tests);
  // Not every test was looked at: nothing can be called ready.
  if (more) { for (const s of page.stories) s.ready = false; page.summary.ready = 0; }
  if (wanted || projectId) {
    const at = new Map(tests.map(t => [t.id, t]));
    page.stories = page.stories.filter(s => (!wanted || s.key === wanted) && (!projectId || s.testCases.some(c => c.testIds.some(id => at.get(id).projectId === projectId))));
    page.noStory = wanted ? [] : page.noStory.filter(id => at.get(id).projectId === projectId);
    const shown = new Set([...page.stories.flatMap(s => s.testCases.flatMap(c => c.testIds)), ...page.noStory]);
    page.tests = tests.filter(t => shown.has(t.id));
    page.summary = { ...buildTraceability(page.tests).summary, stories: page.stories.length, ready: page.stories.filter(s => s.ready).length };
  }
  return { ...page, days: RESULT_DAYS, ...(more ? { truncated: LIMITS.tests } : {}) };
}

// ── JUnit ────────────────────────────────────────────────────────────────────
const RUN_COLS = `r.id, r.session_id, r.status, r.started_at, r.completed_at, r.failure_reason, r.expected_steps, r.grid, r.device_profile, r.viewport, r.expected_failure, r.label, s.title, s.test_case_key, s.meta->'stories' AS stories, p.name AS project, COALESCE(e.name, r.environment_name) AS environment,
  r.triggered_by, COALESCE((SELECT NULLIF(u.name, '') FROM jobs j JOIN users u ON u.id = j.requested_by WHERE j.run_id = r.id ORDER BY j.created_at LIMIT 1), (SELECT NULLIF(u.name, '') FROM users u WHERE u.id = r.started_by)) AS started_by_name`;
// Who or what started a run, for a results file: the person's name when a person asked for it, else the kind.
const STARTED = { schedule: 'Schedule', ci: 'CI', batch: 'Batch', api: 'API', cli: 'Command line', mcp: 'AI assistant', agent: 'Ask Replayable', dashboard: 'Dashboard', extension: 'Recorder', desktop: 'Desktop app', dataset: 'Data rows' };
const startedBy = (r) => (['schedule', 'ci', 'api'].includes(r.triggered_by) ? STARTED[r.triggered_by] : r.started_by_name || STARTED[r.triggered_by] || null);
// What the run page says of a run without an environment, and the browser of a run that asked for none
// (the dashboard's one list of browser names, frontend lib/browserNames.ts).
const NO_ENVIRONMENT = 'None (the addresses as recorded)', USUAL_BROWSER = 'Chrome (Chromium)';
// The size of the browser's window, "1280×900": the size the test was recorded at when the run kept it, else the device's.
function screenSize(r) {
  const profile = getDeviceProfile(r.device_profile || DEFAULT_DEVICE), kept = r.viewport && typeof r.viewport === 'object' && Number(r.viewport.width) > 0 && Number(r.viewport.height) > 0 ? r.viewport : null;
  // As the run was sent out (runService jobDevice): the recorded size counts for the usual desktop only.
  const v = kept && (!profile || (!profile.playwright && profile.id === DEFAULT_DEVICE)) ? kept : profile?.viewport;
  return v ? `${Math.round(Number(v.width))}×${Math.round(Number(v.height))}` : null;
}
const FROM = 'FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id LEFT JOIN environments e ON e.id = r.environment_id';
async function casesOf(runs, dashboardUrl) {
  // Of what the run was then: a test that was changed afterwards does not rewrite its file.
  await withResults(runs);
  const ids = runs.map(r => r.id);
  // Of each run in which a step failed: every step as the run page reads it (lib/junitWords.js says the failed ones
  // in the run page's sentences, and the run's first cause needs the steps before them).
  const { rows: withFailure } = ids.length ? await query(`SELECT DISTINCT run_id FROM run_results WHERE run_id = ANY($1::uuid[]) AND status = 'failed'`, [ids]) : { rows: [] };
  const stepsOf = await resultsOfRuns(withFailure.map(x => x.run_id));
  const byRun = new Map(); for (const [id, steps] of stepsOf) byRun.set(id, steps.filter(x => x.status === 'failed'));
  // Steps and checks, counted apart (lib/runCounts.js), of what each run did.
  const check = checkStepSql(DID, `COALESCE(rr.action_snapshot->>'value', a.value, '')`);
  const { rows: counted } = ids.length ? await query(
    `SELECT rr.run_id, COUNT(*)::int AS steps, COUNT(*) FILTER (WHERE ${check})::int AS checks, COUNT(*) FILTER (WHERE ${check} AND rr.status = 'passed')::int AS passed, COUNT(*) FILTER (WHERE ${check} AND rr.status = 'failed')::int AS failed,
            COUNT(*) FILTER (WHERE rr.status = 'skipped' AND jsonb_typeof(rr.visual_comparison) = 'object' AND rr.visual_comparison->>'kind' = 'off')::int AS off
       FROM run_results rr LEFT JOIN actions a ON a.id = rr.action_id WHERE rr.run_id = ANY($1::uuid[]) GROUP BY rr.run_id`, [ids]) : { rows: [] };
  const countsOf = new Map(counted.map(c => [c.run_id, { steps: c.steps, actions: c.steps - c.checks, checks: c.checks, checksPassed: c.passed, checksFailed: c.failed, turnedOff: c.off }]));
  // The steps of a run that failed as their known issue says (the run's own copy of the marks, lib/expectedFailure.js).
  const knownAt = (r) => new Set(keptMarks(r.expected_failure).flatMap(m => m.at));
  const one = (r, outcome = outcomeOf({ ...r, outdated: false }), known = knownAt(r)) => ({
    counts: countsOf.get(r.id) || null, startedBy: startedBy(r),
    title: r.title, project: r.project, outcome, testCase: r.test_case_key, stories: storiesOf({ stories: r.stories }), started_at: r.started_at, completed_at: r.completed_at,
    environment: r.environment || NO_ENVIRONMENT, browser: gridLabel(r.grid) || null, browserName: USUAL_BROWSER, device: r.device_profile && r.device_profile !== 'desktop' ? r.device_profile : null, screenSize: screenSize(r), row: r.label, url: dashboardUrl ? `${dashboardUrl}/runs/${r.id}/results` : null,
    knownIssue: outcome === 'knownFault' ? knownFaultNote(r.known_fault) : null,
    reason: outcome === 'knownFault' ? knownFaultReason(r.known_fault) : shareableReason(r.failure_reason) || null,
    // The failed steps in the order of the run; `known`: it failed as its known issue says, so the run is not said to have failed at it.
    problems: (byRun.get(r.id) || []).map(x => ({ ...junitProblem(x), ...(known.has(x.sequence) ? { known: true } : {}) })).sort((p, q) => !!p.known - !!q.known || p.step - q.step).slice(0, 5).sort((p, q) => p.step - q.step),
    moreProblems: Math.max(0, (byRun.get(r.id) || []).length - 5),
    // The run's first cause as its page's headline says it, and the line under it (lib/junitWords.js junitCause).
    ...(outcome === 'failed' && stepsOf.has(r.id) ? junitCause(r, stepsOf.get(r.id)) : {}),
  });
  const out = [];
  // A little at a time: nobody else waits for a large file.
  for (let i = 0; i < runs.length; i++) { out.push(one(runs[i])); if (i % 50 === 49) await new Promise(setImmediate); }
  return out;
}
/** → { name, xml } or null */
export async function runJunit(runId, { dashboardUrl = null, strict = false } = {}) {
  const { rows } = await query(`SELECT ${RUN_COLS} ${FROM} WHERE r.id = $1`, [runId]);
  if (!rows.length) return null;
  return { name: `replayable-run-${runId}.xml`, xml: junitXml({ name: rows[0].title, cases: await casesOf(rows, dashboardUrl), timestamp: rows[0].started_at || new Date(), strict }) };
}
export async function batchJunit(batchId, { dashboardUrl = null, strict = false } = {}) {
  const { rows: [batch] } = await query('SELECT id, tag, story, jira_scope, saved_batch_name, environment_name, created_at FROM run_batches WHERE id = $1', [batchId]);
  if (!batch) return null;
  const { rows } = await query(`SELECT ${RUN_COLS} ${FROM} WHERE r.batch_id = $1 ORDER BY s.title, r.id LIMIT $2`, [batchId, MAX_RESULTS + 1]);
  if (rows.length > MAX_RESULTS) throw bad(`A file holds at most ${MAX_RESULTS} results`);
  const { rows: skipped } = await query('SELECT k.session_title AS title, k.project_name AS project, k.reason, s.test_case_key, s.meta->\'stories\' AS stories FROM run_batch_skips k LEFT JOIN sessions s ON s.id = k.session_id WHERE k.batch_id = $1 ORDER BY k.session_title', [batchId]);
  const cases = [...await casesOf(rows, dashboardUrl), ...skipped.map(k => ({ title: k.title || 'Test', project: k.project, outcome: 'notRun', reason: shareableReason(k.reason, 'It was left out of the batch. The batch says why.') || null, testCase: k.test_case_key, stories: storiesOf({ stories: k.stories }), environment: batch.environment_name }))];
  return { name: `replayable-batch-${batchId}.xml`, xml: junitXml({ name: batchName(batch), cases, timestamp: batch.created_at, strict }) };
}

// "Start after a test" for Ask Replayable (owner 2026-12-14). A ticket such as "test the checkout
// page" does not say how to get there. So before the assistant starts, a test the project already has
// (sign in, add to cart …) is run in the assistant's own browser, and the assistant goes on from the
// page it ends on. The new test keeps that as ONE step, "Run the steps of <that test>" (a `run-test`
// step, lib/includedTests.js), followed only by the steps of its own use case.
//
//   options()   the tests a run may start after: the chosen project's first, then those of the
//               workspace's other projects (owner 2026-12-18); the person chooses one, or an address.
//   forRun()    that test's steps and values as a run of it gets them, for the assistant's browser.
import { query } from '../db/connection.js';
import { actionsForRun } from './includedTestsService.js';
import { prepareRun, isPrivateSource } from './runVariables.js';
import { scopeVariables } from './runService.js';
import { namesCarried, refusalReason } from '../lib/browserRunSecrets.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad = (status, code, message) => Object.assign(new Error(message), { status, code });

export const MAX_CANDIDATES = 2000;   // every test of a large workspace (review 2026-12-18: 200 hid most of 640)
const short = (t, n) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
// An address without what is private or noise in it: the page, not the query.
const pageOf = (url) => { try { const u = new URL(String(url)); return `${u.origin}${u.pathname}`; } catch { return null; } };

/** The tests a run may start after, from every project of the workspace: the chosen project's first,
 * then the others by name; in each, helpers first, then the newest. Finished recordings with steps. Each says how many steps it has and the page it ends on (its last passing run's last
 * page, else where its last step was recorded). */
export async function candidates(orgId, projectId) {
  if (!UUID.test(String(projectId || ''))) return [];
  const { rows } = await query(
    `SELECT s.id, s.title, s.is_helper, s.project_id, p.name AS project_name,
            (SELECT COUNT(*)::int FROM actions a WHERE a.session_id = s.id) AS steps,
            COALESCE(
              (SELECT rr.page_url FROM runs r JOIN run_results rr ON rr.run_id = r.id
                WHERE r.session_id = s.id AND r.status = 'completed' AND rr.page_url IS NOT NULL
                ORDER BY r.started_at DESC NULLS LAST, rr.sequence DESC LIMIT 1),
              (SELECT a.url FROM actions a WHERE a.session_id = s.id AND a.url IS NOT NULL ORDER BY a.sequence DESC LIMIT 1)) AS ends_at
       FROM sessions s JOIN projects p ON p.id = s.project_id
      WHERE p.org_id = $2 AND s.status <> 'recording' AND (s.code->>'shared' = 'true') IS NOT TRUE
        AND EXISTS (SELECT 1 FROM actions a WHERE a.session_id = s.id)
      ORDER BY (s.project_id = $1) DESC, lower(p.name), p.id, s.is_helper DESC, s.created_at DESC LIMIT $3`, [projectId, orgId, MAX_CANDIDATES]);
  return rows.map(r => ({ id: r.id, title: r.title || 'Untitled test', helper: r.is_helper === true, steps: r.steps, endsAt: pageOf(r.ends_at),
    projectId: r.project_id, projectName: r.project_name || 'Untitled project' }));
}

/** The tests a run may start after: the person chooses one, or starts at an address. (A first version
 * also asked the AI to recommend one; the owner did not like it and it was removed 2026-12-14.) → { tests } */
export async function options({ orgId, projectId }) {
  const { rows: project } = await query('SELECT 1 FROM projects WHERE id = $1 AND org_id = $2', [String(projectId || ''), orgId]).catch(() => ({ rows: [] }));
  if (!project.length) throw bad(404, 'NOT_FOUND', 'That project is not in this workspace');
  return { tests: await candidates(orgId, projectId) };
}

/** The test a run starts after, as a run of it gets it: its steps (with the steps of the tests it uses
 * in their places), the values those steps need, and which of them are private (never shown to the
 * model or the person). A test of any project of the workspace may be chosen (owner 2026-12-18); one of
 * another workspace is one that does not exist. `projectId` (where the new test is saved) is not a limit. */
export async function forRun(orgId, sessionId, projectId = null, auth = null) {
  if (!UUID.test(String(sessionId || ''))) throw bad(422, 'START_AFTER_INVALID', 'The test to start after is not a test');
  const { rows: [s] } = await query(
    `SELECT s.id, s.title, s.project_id, s.status, s.created_by,
            (SELECT e.id FROM environments e WHERE e.id = s.default_environment_id AND e.org_id = p.org_id) AS environment_id
       FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1 AND p.org_id = $2`, [sessionId, orgId]);
  if (!s) throw bad(404, 'START_AFTER_NOT_FOUND', 'The test to start after is not in this workspace');
  const title = s.title || 'Untitled test';
  if (s.status === 'recording') throw bad(422, 'START_AFTER_RECORDING', `“${title}” is still being recorded, so a run cannot start after it yet`);
  let prepared, includedSessionIds, asked;
  try {
    const run = await actionsForRun(s.id);
    if (!run.actions.length) throw bad(422, 'START_AFTER_EMPTY', `“${title}” has no steps, so a run cannot start after it`);
    includedSessionIds = run.includedSessionIds;
    // A counter's number is taken when nothing refuses the start any more (below).
    asked = { environmentId: s.environment_id || null, sessionId: s.id, actions: run.actions, includedSessionIds };
    prepared = await prepareRun({ ...asked, checkOnly: true });
  } catch (err) {
    if (String(err.code || '').startsWith('START_AFTER_')) throw err;
    throw bad(422, 'START_AFTER_CANNOT_RUN', `“${title}” cannot run first: ${String(err.message || err).split('\n')[0]}`);
  }
  const looked = async () => {
    const variables = scopeVariables(prepared.actions, prepared.stepVariables);
    const privateNames = Object.keys(variables).filter(n => isPrivateSource(prepared.sources?.[n]));
    // The values go to whoever asks. On a person's own computer (the desktop app runs the assistant with
    // the person's sign-in) that is the rule of a run in their own browser (lib/browserRunSecrets.js): an
    // environment's or dataset's secret only for an owner or admin, a recorded one also for the person who
    // recorded it. The cloud's run (its own narrow credential, held by our runner) is a worker: not affected.
    if (auth?.scope !== 'agent-run') {
      const recordedBy = {};
      const otherIds = [...new Set(Object.values(prepared.recordedIn || {}))].filter(Boolean);
      if (otherIds.length) {
        const { rows } = await query('SELECT id, created_by FROM sessions WHERE id = ANY($1)', [otherIds]);
        const creatorOf = new Map(rows.map(c => [c.id, c.created_by]));
        for (const [name, id] of Object.entries(prepared.recordedIn)) recordedBy[name] = creatorOf.get(id) ?? null;
      }
      const reason = refusalReason({ sources: prepared.sources, names: namesCarried(Object.keys(variables), prepared.baseUrl), auth, createdBy: s.created_by, recordedBy });
      if (reason) throw bad(403, 'START_AFTER_PRIVATE', reason === 'recorded'
        ? `“${title}” uses private values typed while it was recorded, so on your own computer a run can start after it only for the person who recorded it, owners and admins. Ask one of them, or choose another start.`
        : `“${title}” uses private values of an environment or dataset, so on your own computer a run can start after it only for owners and admins. Ask one of them, or choose another start.`);
    }
    return { variables, privateNames };
  };
  let found = await looked();
  // Prepared again to take the numbers, and asked again: the environment may have changed since.
  if (prepared.counters) { prepared = await prepareRun(asked); found = await looked(); }
  return { sessionId: s.id, title, steps: prepared.actions, ...found };
}

// A run-only session (scope 'agent-run', handed to the cloud agent's runner for one person)
// is held not just to the KIND of thing an agent run does (middleware/keyScope.js) but to
// ITS OWN things: the one metered run it starts, the one test it creates, that test's
// steps, and the project the run was asked for. Anything else of that organization,
// another test included, is refused. Mounted right after keyScope.
import { query } from '../db/connection.js';

export const deps = { query: (...a) => query(...a) };
const refuse = (res, why) => res.status(403).json({ ok: false, code: 'KEY_SCOPE', error: `This session can only be used for the agent run it was issued for (${why}).` });

// Pure: given the cloud run's row, may this request go ahead? → null (yes), or why not.
// `actionSession` is the test the action in the path belongs to (looked up by the caller).
export function judge(run, method, path, { actionSession = null } = {}) {
  if (!run) return 'no such run';
  const seg = path.replace(/\/+$/, '').split('/');      // '', 'sessions', ':id', …
  // Once the run is over only its closing reports are still taken (how many turns it used,
  // how it ended): they can arrive just after the ending itself.
  if (run.status !== 'running') return seg[1] === 'agent' && seg[2] === 'runs' && seg[3] === run.agent_run_id && ['steps', 'finish'].includes(seg[4]) ? null : 'the run is over';
  if (method === 'POST' && path === '/agent/runs/start') return run.agent_run_id ? 'it has already started' : null;
  if (seg[1] === 'agent' && seg[2] === 'runs') return seg[3] && seg[3] === run.agent_run_id ? null : 'another agent run';
  if (method === 'POST' && path === '/sessions') return run.session_id ? 'it already has its test' : null;
  if (seg[1] === 'sessions' && seg[2] === 'actions') return actionSession && actionSession === run.session_id ? null : "another test's step";
  if (seg[1] === 'sessions') return seg[2] && seg[2] === run.session_id ? null : 'another test';
  if (seg[1] === 'projects') return seg[2] && seg[2] === run.project_id ? null : 'another project';
  return 'not part of an agent run';
}

export async function agentRunScope(req, res, next) {
  const auth = req.auth;
  if (auth?.type !== 'user' || auth.scope !== 'agent-run') return next();
  try {
    if (!auth.scopeRun || !/^[0-9a-f-]{36}$/.test(String(auth.scopeRun))) return refuse(res, 'it names no run');
    const { rows: [run] } = await deps.query('SELECT id, status, session_id, agent_run_id, project_id FROM agent_cloud_runs WHERE id = $1 AND org_id = $2 AND user_id = $3', [auth.scopeRun, auth.orgId, auth.userId]);
    const path = String(req.path || '').toLowerCase();
    let actionSession = null;
    const action = /^\/sessions\/actions\/([0-9a-f-]{36})$/.exec(path);
    if (action) { const { rows } = await deps.query('SELECT session_id FROM actions WHERE id = $1', [action[1]]); actionSession = rows[0]?.session_id || null; }
    // A new test may only be created in the project the run was asked for.
    if (run && req.method === 'POST' && path === '/sessions' && req.body?.projectId !== run.project_id) return refuse(res, 'another project');
    const why = judge(run, req.method, path, { actionSession });
    if (why) return refuse(res, why);
    // What this request creates becomes "its own": remembered when the answer goes out.
    const creates = req.method === 'POST' && (path === '/agent/runs/start' ? 'agent_run_id' : path === '/sessions' ? 'session_id' : null);
    if (creates) {
      const json = res.json.bind(res);
      res.json = (body) => {
        const id = creates === 'agent_run_id' ? body?.agentRunId : body?.session?.id;
        if (res.statusCode < 300 && typeof id === 'string') deps.query(`UPDATE agent_cloud_runs SET ${creates} = $2 WHERE id = $1 AND ${creates} IS NULL`, [run.id, id]).catch(err => console.error('agent run scope: could not record', creates, err.message)).finally(() => json(body));
        else json(body);
        return res;
      };
    }
    return next();
  } catch (err) {
    console.error('agent run scope failed:', err.message);
    return res.status(500).json({ ok: false, error: 'Could not check this session' });
  }
}

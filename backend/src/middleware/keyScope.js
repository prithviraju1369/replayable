// Least privilege for machine keys. A worker key sits on laptops and CI machines and a CI
// key in pipeline settings; neither should be able to do more than its job if it leaks:
//   worker — register, lease and report (the /workers routes, run results and status),
//            start a run of a session (`replayable-runner run`), read environments and its runs;
//   ci     — everything a worker key may do, start batches, and read the product's data
//            (projects, sessions, runs, reports). Never organization management or billing,
//            and never a change to projects, sessions or steps.
// `org` keys (the extension and the agent record with them), signed-in users, the system
// key and the legacy keys are not limited here; their routes carry their own guards.
import { canonicalPath } from './scope.js';

const ID = '[^/]+';
const WORKER_ALLOWED = [
  ['*', new RegExp('^/workers(/|$)')],
  // A worker sends a run's network log, and what the next run starts from, and never reads either back.
  ['PUT', new RegExp(`^/runs/${ID}/(results|status|network-log|handover)$`)],
  // The accepted look of a step of the run it is doing, and the picture it took
  // (services/lookService.js; the route fences both by the job's attempt).
  ['GET', new RegExp(`^/runs/${ID}/looks/${ID}$`)],
  ['PUT', new RegExp(`^/runs/${ID}/looks/${ID}$`)],
  // A run by id. Not the collection routes that share the prefix (the list of batches).
  ['GET', new RegExp(`^/runs/(?!batch$|matrix$)${ID}(/results)?$`)],
  ['POST', new RegExp(`^/sessions/${ID}/run$`)],
  ['GET', new RegExp('^/environments$')],
  ['GET', new RegExp('^/devices$')],
  ['GET', new RegExp('^/auth/me$')],
];
const CI_EXTRA = [
  ['POST', new RegExp('^/runs/batch$')],
  // The MCP endpoint only relays calls that are then judged here one by one (routes/mcp.js).
  ['POST', new RegExp('^/mcp$')],
];
// What a CI key may never read: who is in the organization, its keys, its billing. And nothing
// of Figma: those routes read whatever file is named with the project's token, which is for
// the people who record and for a run's own engine, not for a key in a pipeline's settings.
const CI_DENIED_READS = [new RegExp('^/orgs/current/(members|invitations|api-keys|settings|audit-log)(/|$)'), new RegExp('^/billing(/|$)'), new RegExp('^/support(/|$)'), new RegExp('^/agent(/|$)'), new RegExp(`^/projects/${ID}/figma(/|$)`)];

const MCP_ALLOWED = [
  ['POST', new RegExp('^/mcp$')],
  ['POST', new RegExp(`^/sessions/${ID}/run$`)],
  ['POST', new RegExp('^/runs/batch$')],
];

const matches = (list, method, path) => list.some(([m, re]) => (m === '*' || m === method) && re.test(path));

// Pure: may a key of this kind make this request? `path` is relative to /api.
export function keyMayCall(kind, method, path) {
  // Judged on the path the router will match (decoded, lower-cased); a path that is not
  // canonical is refused for these keys.
  const canonical = canonicalPath(path);
  if (canonical == null) return kind !== 'worker' && kind !== 'ci' && kind !== 'mcp';
  const p = canonical.replace(/\/+$/, '') || '/';
  const m = String(method || 'GET').toUpperCase();
  if (kind === 'worker') return matches(WORKER_ALLOWED, m, p);
  if (kind === 'ci') {
    if (matches(WORKER_ALLOWED, m, p) || matches(CI_EXTRA, m, p)) return true;
    return (m === 'GET' || m === 'HEAD') && !CI_DENIED_READS.some(re => re.test(p));
  }
  // An assistant app connected by a person (the standard sign-in, services/oauthService.js):
  // what the MCP tools do and no more. It reads what a CI key reads and starts runs and
  // batches; it is not a runner, so none of the worker routes.
  if (kind === 'mcp') {
    if (matches(MCP_ALLOWED, m, p)) return true;
    return (m === 'GET' || m === 'HEAD') && !p.startsWith('/workers') && !CI_DENIED_READS.some(re => re.test(p));
  }
  return true;
}

// What the cloud agent's runner may do with the run-only session it is handed for a
// person (scope 'agent-run', services/agentCloudService.js claim): start and report the
// agent run, ask for plans, and create, fill, close or delete its test. Nothing else of
// that person's: no reading projects or tests, no members, keys, billing, settings.
const AGENT_RUN_ALLOWED = [
  ['POST', new RegExp('^/agent/runs/start$')],
  ['POST', new RegExp(`^/agent/runs/${ID}/(plan|validate|steps|finish)$`)],
  ['POST', new RegExp('^/sessions$')],
  ['PATCH', new RegExp(`^/sessions/${ID}$`)],
  ['PUT', new RegExp(`^/sessions/${ID}/(actions|complete)$`)],
  ['DELETE', new RegExp(`^/sessions/${ID}$`)],
  ['DELETE', new RegExp(`^/sessions/actions/${ID}$`)],
  ['GET', new RegExp(`^/projects/${ID}/figma/nodes/${ID}$`)],
];
export function scopedSessionMayCall(scope, method, path, scopeRun = null) {
  const canonical = canonicalPath(path);
  if (canonical == null) return false;
  const p = canonical.replace(/\/+$/, '') || '/', m = String(method || 'GET').toUpperCase();
  return scope === 'agent-run' && matches(AGENT_RUN_ALLOWED, m, p);      // an unknown scope may do nothing
}

export function keyScope(req, res, next) {
  const auth = req.auth;
  if (auth?.type === 'user' && auth.scope) {
    if (scopedSessionMayCall(auth.scope, req.method, req.path, auth.scopeRun)) return next();
    return res.status(403).json({ ok: false, code: 'KEY_SCOPE', error: 'This session can only be used for what it was issued for.' });
  }
  if (auth?.type !== 'apikey' || keyMayCall(auth.kind, req.method, req.path)) return next();
  if (auth.kind === 'mcp') return res.status(403).json({ ok: false, code: 'KEY_SCOPE', error: 'A connected app can read tests and results and start runs, nothing else. Do this in the dashboard.' });
  return res.status(403).json({ ok: false, code: 'KEY_SCOPE', error: `A ${auth.kind} key cannot do this. Use a workspace key or sign in.` });
}

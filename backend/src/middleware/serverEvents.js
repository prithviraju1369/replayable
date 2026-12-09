// Journey steps the server sees for itself: a successful request to one of the routes below
// becomes one analytics event (services/analyticsService.js). Recording them here, not in
// the browser, means the recorder, the desktop app, the CLI and the API are all covered
// without shipping anything to them, and an ad blocker cannot hide a sign-up.
// Nothing from a request body is stored except the few short facts named in `props`.
import { query } from '../db/connection.js';
import { track } from '../services/analyticsService.js';

export const deps = { query: (...a) => query(...a), track: (...a) => track(...a) };

const ID = '[0-9a-f-]{36}';
const isCheck = (a) => typeof a?.actionType === 'string' ? a.actionType.startsWith('assert-') : typeof a?.action_type === 'string' && a.action_type.startsWith('assert-');
const fromSession = (body) => ({ userId: body?.user?.id || null, orgId: body?.org?.id || null });

// { m: method, re: path under /api, name | events(req, body) → [{ name, props?, userId?, orgId? }] }
export const RULES = [
  { m: 'POST', re: /^\/auth\/register$/, events: (req, b) => [{ name: 'signed_up', props: { method: 'password' }, ...fromSession(b) }] },
  { m: 'POST', re: /^\/auth\/login$/, events: (req, b) => [{ name: 'signed_in', props: { method: 'password' }, ...fromSession(b) }] },
  { m: 'POST', re: /^\/auth\/sso\/exchange$/, events: (req, b) => [{ name: 'signed_in', props: { method: 'sso' }, ...fromSession(b) }] },
  { m: 'POST', re: /^\/auth\/verify-email$/, events: async (req, b) => {
    if (!b?.email) return [];
    const { rows } = await deps.query(`SELECT u.id, (SELECT m.org_id FROM memberships m WHERE m.user_id = u.id ORDER BY m.created_at LIMIT 1) AS org_id FROM users u WHERE u.email = $1`, [String(b.email).toLowerCase()]);
    return rows[0] ? [{ name: 'email_confirmed', props: { method: 'link' }, userId: rows[0].id, orgId: rows[0].org_id }] : [];
  } },
  { m: 'POST', re: /^\/auth\/handoff\/[^/]+\/claim$/, events: (req, b) => (b?.status === 'approved' ? [{ name: 'app_connected', ...fromSession(b) }] : []) },
  { m: 'POST', re: /^\/auth\/invitations\/[^/]+\/accept$/, events: (req, b) => [{ name: 'signed_up', props: { method: 'invitation' }, ...fromSession(b) }, { name: 'invitation_accepted', ...fromSession(b) }] },
  { m: 'POST', re: /^\/auth\/invitations\/[^/]+\/join$/, name: 'invitation_accepted' },
  { m: 'POST', re: /^\/orgs$/, name: 'org_created' },
  { m: 'POST', re: /^\/orgs\/current\/invitations$/, name: 'teammate_invited' },
  { m: 'POST', re: /^\/orgs\/current\/api-keys$/, events: (req) => [{ name: 'api_key_created', props: { kind: String(req.body?.kind || 'org') } }] },
  { m: 'POST', re: /^\/projects$/, name: 'project_created' },
  { m: 'POST', re: /^\/sessions$/, name: 'recording_started' },
  { m: 'PUT', re: new RegExp(`^/sessions/${ID}/complete$`), name: 'recording_finished' },
  { m: 'PUT', re: new RegExp(`^/sessions/${ID}/actions$`), events: (req) => {
    const n = (Array.isArray(req.body?.actions) ? req.body.actions : []).filter(isCheck).length;
    return n ? [{ name: 'check_added', props: { count: n } }] : [];
  } },
  { m: 'POST', re: new RegExp(`^/sessions/${ID}/actions/insert$`), events: (req) => (isCheck(req.body?.action) ? [{ name: 'check_added', props: { count: 1 } }] : []) },
  { m: 'POST', re: new RegExp(`^/sessions/${ID}/actions/insert-many$`), events: (req) => {
    const n = (Array.isArray(req.body?.actions) ? req.body.actions : []).filter(isCheck).length;
    return n ? [{ name: 'check_added', props: { count: n } }] : [];
  } },
  { m: 'POST', re: new RegExp(`^/sessions/${ID}/run$`), events: (req) => [{ name: 'run_started', props: { execution: String(req.body?.execution || 'auto'), grid: !!req.body?.grid } }] },
  { m: 'POST', re: /^\/runs\/batch$/, name: 'batch_started' },
  { m: 'PUT', re: new RegExp(`^/runs/${ID}/status$`), events: async (req) => {
    if (!['completed', 'failed'].includes(req.body?.status)) return [];
    const id = (req.analyticsPath || req.path).split('/')[2];
    const { rows } = await deps.query(`SELECT r.status, r.execution, p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1`, [id]);
    if (!rows[0] || !['completed', 'failed'].includes(rows[0].status)) return [];
    return [{ name: rows[0].status === 'completed' ? 'run_passed' : 'run_failed', props: { execution: rows[0].execution || 'unknown' }, orgId: rows[0].org_id, userId: req.auth?.type === 'user' ? req.auth.userId : null }];
  } },
  { m: 'POST', re: /^\/workers\/register$/, events: (req, b) => (req.auth?.type === 'system' ? [] : [{ name: 'worker_started', props: { kind: String(b?.worker?.kind || req.body?.kind || 'local'), version: String(req.body?.version || '') } }]) },
  { m: 'POST', re: /^\/support$/, name: 'support_requested' },
  { m: 'POST', re: /^\/agent\/runs\/start$/, name: 'agent_run_started' },
  { m: 'POST', re: /^\/mcp$/, events: (req) => (req.body?.method === 'tools/call' ? [{ name: 'mcp_called', props: { tool: String(req.body?.params?.name || '') } }] : []) },
];

// Which product surface made the request.
export function surfaceOf(req) {
  const origin = String(req.headers?.origin || ''), ua = String(req.headers?.['user-agent'] || '');
  if (origin.startsWith('chrome-extension://')) return 'extension';
  if (/Electron\//.test(ua)) return 'desktop';
  if (req.auth?.type === 'apikey' || req.auth?.type === 'system' || req.auth?.type === 'legacy') return 'api';
  return origin ? 'app' : 'api';
}

export function serverEvents(req, res, next) {
  const rule = RULES.find(r => r.m === req.method && r.re.test(req.path));
  if (!rule) return next();
  req.analyticsPath = req.path;     // nested routers rewrite req.path; keep the one judged here
  let body = null;
  const json = res.json.bind(res);
  res.json = (b) => { body = b; return json(b); };
  res.on('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;
    Promise.resolve()
      .then(() => (rule.events ? rule.events(req, body) : [{ name: rule.name }]))
      .then(list => Promise.all((list || []).map(e => deps.track({
        name: e.name, source: surfaceOf(req), props: e.props || {}, req,
        userId: e.userId !== undefined ? e.userId : (req.auth?.type === 'user' ? req.auth.userId : null),
        orgId: e.orgId !== undefined ? e.orgId : (req.orgId || null),
      }))))
      .catch(err => console.error('[analytics] server event failed:', err.message));
  });
  next();
}

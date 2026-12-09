// A viewer (membership role `viewer`) reads everything and changes nothing. Mounted after
// requireAuth: any request of a signed-in viewer that is not a read is refused, apart from
// what a person needs for their own account and for asking for help.
//
// Viewers are free on plans with the `viewers` feature (lib/plans.js); this is what makes
// that safe: the role cannot start a run, edit a test, change settings or spend anything.
import { canonicalPath } from './scope.js';

// Paths relative to /api.
// Their own Jira connection: what they read with it is theirs alone.
const OWN_ACCOUNT = [/^\/jira\/(start|finish|choose|connection|search)$/, /^\/auth(\/|$)/, /^\/support$/, /^\/orgs\/current\/onboarding$/];

// Pure: may a viewer make this request?
export function viewerMayCall(method, path) {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return true;
  const p = canonicalPath(path);
  if (p == null) return false;
  return OWN_ACCOUNT.some(re => re.test(p.replace(/\/+$/, '') || '/'));
}

// A viewer signed in, or an app (MCP) connected by a person who is a viewer now: the app
// acts for that person and may do no more. The MCP endpoint itself only relays calls,
// each judged again as its own request, so it stays open.
export function isViewer(auth) {
  if (auth?.type === 'user') return auth.role === 'viewer';
  return auth?.kind === 'mcp' && auth.personRole === 'viewer';
}

export function viewOnly(req, res, next) {
  if (!isViewer(req.auth)) return next();
  if (viewerMayCall(req.method, req.path)) return next();
  if (req.auth.kind === 'mcp' && String(req.method).toUpperCase() === 'POST' && /^\/mcp\/?$/.test(req.path || '')) return next();
  return res.status(403).json({ ok: false, code: 'VIEW_ONLY', error: 'You have view-only access to this workspace. Ask an owner or admin to make you an editor.' });
}

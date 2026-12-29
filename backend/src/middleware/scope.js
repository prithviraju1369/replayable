// Ownership guard: every id a request names (in the path, query or body) must belong
// to the caller's organization, otherwise the request is answered 404 so existence is
// not leaked. Mounted once on /api after requireAuth; services stay unaware of tenancy
// for reads by id, while list and create paths take org_id explicitly.
import { query } from '../db/connection.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Postgres reads a uuid written in other ways too: in braces, without its hyphens, with
// hyphens elsewhere. Such a text was not an id to this guard (nothing was asked about it)
// and was one to the query behind it: an id of another organization, written that way, was
// read and changed (found 2026-11-30). No client of ours writes one, so a path or an id
// field that holds one is refused.
export function isUuidInAnotherForm(value) {
  return typeof value === 'string' && value.length <= 64 && !UUID.test(value) && /^[0-9a-f]{32}$/i.test(value.replace(/[{}-]/g, ''));
}

export const OWNERSHIP_SQL = {
  project: 'SELECT 1 FROM projects WHERE id = $1 AND org_id = $2',
  session: 'SELECT 1 FROM sessions s JOIN projects p ON p.id = s.project_id WHERE s.id = $1 AND p.org_id = $2',
  action: 'SELECT 1 FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id WHERE a.id = $1 AND p.org_id = $2',
  run: 'SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1 AND p.org_id = $2',
  batch: 'SELECT 1 FROM run_batches WHERE id = $1 AND org_id = $2',
  matrix: 'SELECT 1 FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.matrix_id = $1 AND p.org_id = $2 LIMIT 1',
  environment: 'SELECT 1 FROM environments WHERE id = $1 AND org_id = $2',
  dataset: 'SELECT 1 FROM datasets WHERE id = $1 AND org_id = $2',
  placeholder: 'SELECT 1 FROM dynamic_placeholders WHERE id = $1 AND org_id = $2',
  pageElement: 'SELECT 1 FROM page_elements WHERE id = $1 AND org_id = $2',
};

const BODY_FIELDS = {
  projectId: 'project', targetProjectId: 'project', projectIds: 'project', targetProjectIds: 'project',
  sessionId: 'session', sessionIds: 'session', templateSessionId: 'session', sourceSessionId: 'session', targetSessionId: 'session',
  environmentId: 'environment', default_environment_id: 'environment', defaultEnvironmentId: 'environment',
  datasetId: 'dataset', datasetIds: 'dataset', datasetRowId: null,
  actionId: 'action', actionIds: 'action', afterActionId: 'action',
  runId: 'run', batchId: 'batch', pageElementId: 'pageElement',
};
// Ids the routes check by themselves (a row within its dataset, an action within a test's
// copies): nothing is asked about them here, but they are written in one form all the same.
const OTHER_ID_FIELDS = new Set(['datasetRowId', 'rowIds', 'targetActionIds', 'matrixId', 'workerId', 'earlierId']);
// Objects that carry ids of their own (copy-steps sends { target: { projectId, sessionId } }).
const MAX_DEPTH = 4;

// The path as the router will see it: decoded and lower-cased. Express matches routes
// case-insensitively and decodes parameters, so a guard reading the raw path could be
// walked around with /api/Projects/<id> or /api/projects/%61… while the handler still ran.
export function canonicalPath(pathname) {
  const raw = String(pathname || '').split('?')[0];
  let decoded;
  try { decoded = decodeURIComponent(raw); } catch { return null; }
  if (/[%\\\u0000-\u001f]/.test(decoded) || /\/\.{1,2}(\/|$)/.test(decoded) || /\/\//.test(decoded)) return null;
  return decoded.toLowerCase();
}

// Resources named by the path. Returns [{type, id}].
export function resourcesInPath(pathname) {
  const canonical = canonicalPath(pathname);
  if (canonical == null) return null; // not a path we can reason about: the caller refuses it
  const seg = canonical.split('/').filter(Boolean);
  if (seg.some(isUuidInAnotherForm)) return null;
  const out = [];
  const push = (type, id) => { if (id && UUID.test(id)) out.push({ type, id }); };
  const [head, a, b] = seg;
  switch (head) {
    case 'projects': push('project', a); break;
    case 'sessions':
      if (a === 'actions') push('action', b);
      else push('session', a);
      break;
    case 'runs':
      if (a === 'batch') push('batch', b);
      else if (a === 'matrix') push('matrix', b);
      else push('run', a);
      break;
    case 'screenshots': push('run', a); break;
    case 'environments': push('environment', a); break;
    case 'datasets': push('dataset', a); break;
    case 'dynamic-placeholders': push('placeholder', a); break;
    case 'page-elements':
      if (a === 'of-test') push('session', b);
      else push('pageElement', a);
      break;
    default: break;
  }
  return out;
}

export function resourcesInParams(source, depth = 0) {
  const out = [];
  if (!source || typeof source !== 'object' || depth > MAX_DEPTH) return out;
  if (Array.isArray(source)) { for (const item of source.slice(0, 200)) out.push(...resourcesInParams(item, depth + 1)); return out; }
  for (const [field, value] of Object.entries(source)) {
    const type = BODY_FIELDS[field];
    if (type || OTHER_ID_FIELDS.has(field)) {
      // An id field holds one id or a flat list of them. Anything else in it (a list in a
      // list, an object, a number) is not asked about and may still be read as an id further
      // on (String([["…"]]) is the id itself; Postgres reads nested lists): refused.
      const ids = Array.isArray(value) ? value : [value];
      for (const id of ids) {
        if (id === null || id === undefined) continue;
        if (typeof id !== 'string' || isUuidInAnotherForm(id)) out.push({ type: 'malformed', id });
        else if (type && UUID.test(id)) out.push({ type, id });
      }
    } else if (value && typeof value === 'object' && !(field in BODY_FIELDS)) {
      out.push(...resourcesInParams(value, depth + 1));
    }
  }
  return out;
}

export async function ownsAll(orgId, resources, { queryImpl = query } = {}) {
  for (const { type, id } of resources) {
    if (type === 'malformed') return false;
    const sql = OWNERSHIP_SQL[type];
    if (!sql) continue;
    const { rows } = await queryImpl(sql, [id, orgId]);
    if (rows.length === 0) return false;
  }
  return true;
}

export async function orgScope(req, res, next) {
  try {
    if (req.auth?.type === 'system') return next();           // trusted infrastructure
    if (!req.orgId) return res.status(403).json({ ok: false, error: 'No workspace in scope' });
    const inPath = resourcesInPath(req.path);
    // A path that is not in canonical form (encoded characters, doubled slashes, dot
    // segments) is refused outright rather than guessed at.
    if (inPath == null) return res.status(400).json({ ok: false, error: 'Malformed request path' });
    const resources = [
      ...inPath,
      ...resourcesInParams(req.query),
      ...resourcesInParams(req.body),
    ];
    if (resources.length === 0) return next();
    const ok = await ownsAll(req.orgId, resources);
    if (!ok) return res.status(404).json({ ok: false, error: 'Not found' });
    return next();
  } catch (err) {
    console.error('scope error:', err.message);
    return res.status(500).json({ ok: false, error: 'Authorization failed' });
  }
}

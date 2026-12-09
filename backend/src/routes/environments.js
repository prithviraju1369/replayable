import { Router } from 'express';
import * as svc from '../services/environmentService.js';
import * as audit from '../services/auditService.js';

// For the audit log: the environment a change was made on. Variable NAMES only, ever.
const envTarget = async (id, name) => ({ type: 'environment', id, name: name ?? await audit.nameOf('environment', id) });

const router = Router();

// Environments hold the organization's secrets and decide where every run goes, so only
// an owner or admin may create, change or delete them and their variables. Members (and
// keys) read the names and the values that are not secret. The system key and the legacy
// dashboard key (the Default organization's owner) keep full access.
export function mayManageEnvironments(auth) {
  if (!auth) return false;
  if (auth.type === 'system' || auth.type === 'legacy') return true;
  return auth.type === 'user' && (auth.role === 'owner' || auth.role === 'admin');
}
export function requireEnvironmentManager(req, res, next) {
  if (mayManageEnvironments(req.auth)) return next();
  return res.status(403).json({ ok: false, code: 'ROLE_REQUIRED', error: 'Only an owner or admin of the workspace can change environments and their values. Ask one of them, or to be made an admin.' });
}

const userIdOf = (req) => (req.auth?.type === 'user' ? req.auth.userId : null);
function send(res, err) {
  const status = err.status || 500;
  res.status(status).json({ ok: false, ...(err.code && status !== 500 ? { code: err.code } : {}), ...(err.suggestion ? { suggestion: err.suggestion } : {}), error: err.message });
}

router.get('/', async (req, res) => {
  try {
    const environments = await svc.getEnvironments(req.orgId);
    res.json({ ok: true, environments, canManage: mayManageEnvironments(req.auth) });
  } catch (err) { send(res, err); }
});

router.post('/', requireEnvironmentManager, async (req, res) => {
  try {
    const environment = await svc.createEnvironment(req.body?.name, req.orgId);
    await audit.record(req, { action: 'environment.created', target: await envTarget(environment.id, environment.name) });
    res.status(201).json({ ok: true, environment });
  } catch (err) { send(res, err); }
});

// Rename.
router.patch('/:id', requireEnvironmentManager, async (req, res) => {
  try {
    const from = await audit.nameOf('environment', req.params.id);
    const environment = await svc.renameEnvironment(req.params.id, req.body?.name);
    if (environment && environment.name !== from) await audit.record(req, { action: 'environment.renamed', target: await envTarget(environment.id, environment.name), details: { from, to: environment.name } });
    res.json({ ok: true, environment });
  } catch (err) { send(res, err); }
});

// A copy under a new name, with every variable (secrets copied as stored, never read back).
router.post('/:id/duplicate', requireEnvironmentManager, async (req, res) => {
  try {
    const environment = await svc.duplicateEnvironment(req.params.id, req.body?.name, userIdOf(req));
    await audit.record(req, { action: 'environment.created', target: await envTarget(environment.id, environment.name), details: { copiedFrom: await audit.nameOf('environment', req.params.id) } });
    res.status(201).json({ ok: true, environment });
  } catch (err) { send(res, err); }
});

// What uses this environment, for the delete confirmation.
router.get('/:id/usage', async (req, res) => {
  try { res.json({ ok: true, usage: await svc.environmentUsage(req.params.id) }); }
  catch (err) { send(res, err); }
});

router.delete('/:id', requireEnvironmentManager, async (req, res) => {
  try {
    const name = await audit.nameOf('environment', req.params.id);
    const variables = name == null ? [] : (await svc.getVariables(req.params.id).catch(() => [])).map(v => v.key);
    await svc.deleteEnvironment(req.params.id);
    if (name != null) await audit.record(req, { action: 'environment.deleted', target: await envTarget(req.params.id, name), details: { variables } });
    res.json({ ok: true });
  } catch (err) { send(res, err); }
});

router.get('/:id/variables', async (req, res) => {
  try {
    const variables = await svc.getVariables(req.params.id);
    res.json({ ok: true, variables, canManage: mayManageEnvironments(req.auth) });
  } catch (err) { send(res, err); }
});

// Create the variable or replace its value. `isSecret` omitted: a new variable follows the
// guess from its name, an existing one keeps what it is. `isSecret: false` on a secret is
// refused (400 SECRET_IS_PERMANENT).
router.put('/:id/variables/:key', requireEnvironmentManager, async (req, res) => {
  const { value } = req.body || {};
  if (value === undefined || value === null) {
    return res.status(400).json({ ok: false, error: 'value is required' });
  }
  try {
    const secret = typeof req.body.isSecret === 'boolean' ? req.body.isSecret : undefined;
    const existed = (await svc.getVariables(req.params.id).catch(() => [])).some(v => v.key === req.params.key);
    const variable = await svc.upsertVariable(req.params.id, req.params.key, String(value), { secret, userId: userIdOf(req) });
    await audit.record(req, { action: 'environment.variable_set', target: await envTarget(req.params.id), details: { variable: variable?.key || req.params.key, isSecret: !!variable?.is_secret, isNew: !existed } });
    // `existed`: the name was already there and its value was replaced (the page says "changed", not "added").
    res.json({ ok: true, variable, existed });
  } catch (err) { send(res, err); }
});

// Rename the variable ({ key }) and/or make it secret ({ isSecret: true }); the value stays.
router.patch('/:id/variables/:key', requireEnvironmentManager, async (req, res) => {
  try {
    const body = req.body || {};
    const variable = await svc.patchVariable(req.params.id, req.params.key, {
      newKey: typeof body.key === 'string' ? body.key.trim() : undefined,
      secret: typeof body.isSecret === 'boolean' ? body.isSecret : undefined,
      userId: userIdOf(req),
    });
    const renamedTo = variable?.key && variable.key !== req.params.key ? variable.key : undefined;
    if (renamedTo || body.isSecret === true) await audit.record(req, { action: 'environment.variable_changed', target: await envTarget(req.params.id), details: { variable: req.params.key, renamedTo, madeSecret: body.isSecret === true ? true : undefined } });
    res.json({ ok: true, variable });
  } catch (err) { send(res, err); }
});

router.delete('/:id/variables/:key', requireEnvironmentManager, async (req, res) => {
  try {
    await svc.deleteVariable(req.params.id, req.params.key);
    await audit.record(req, { action: 'environment.variable_deleted', target: await envTarget(req.params.id), details: { variable: req.params.key } });
    res.json({ ok: true });
  } catch (err) { send(res, err); }
});

export default router;

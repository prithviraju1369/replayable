// Saved batches (services/savedBatchService.js, helpers and batch order part 4): a name, an
// environment, and tests in lines that run in order. Started here, or by name with
// POST /runs/batch { savedBatch } (CI, the command line, the desktop app's schedules).
import { Router } from 'express';
import { query } from '../db/connection.js';
import * as svc from '../services/savedBatchService.js';
import * as audit from '../services/auditService.js';
import { scopeOf as jiraScopeOf, plans as jiraPlans } from '../services/jiraPlanService.js';

const router = Router();
const orgOf = async (req) => req.orgId ?? (await query('SELECT default_org_id() AS id')).rows[0].id;
const userOf = (req) => (req.auth?.type === 'user' ? req.auth.userId : null);
function send(res, err) {
  if (err.refusal) return res.status(403).json(err.refusal);
  const status = err.status || 500;
  res.status(status).json({ ok: false, ...(err.code && status !== 500 ? { code: err.code } : {}), error: err.message });
}

// A plan for a Jira sprint or version (`jira: { sprint | version: id }`): its stories are read as the
// person who makes it (their own Jira connection), and kept with the plan.
async function jiraScope(req, jira) {
  if (req.auth?.type !== 'user' || req.auth.scope) throw Object.assign(new Error('Sign in to the dashboard to make a plan for a Jira sprint or version: Jira is read as you.'), { status: 403, code: 'PERSON_ONLY' });
  const of = jira.sprint != null ? 'sprint' : 'version', id = String(jira.sprint ?? jira.version);
  const read = await jiraScopeOf(req.orgId, req.auth.userId, { sprint: jira.sprint ?? null, version: jira.version ?? null });
  const listed = await jiraPlans(req.orgId, req.auth.userId).catch(() => null);
  const name = ((of === 'sprint' ? listed?.sprints : listed?.versions) || []).find(x => String(x.id) === id)?.name || `Jira ${of} ${id}`;
  return { kind: 'jira', of, id, name, stories: read.stories };
}

router.get('/', async (req, res) => {
  try { res.json({ ok: true, savedBatches: await svc.list(await orgOf(req)) }); } catch (err) { send(res, err); }
});
router.get('/:id', async (req, res) => {
  try {
    const b = await svc.get(await orgOf(req), req.params.id);
    if (!b) return res.status(404).json({ ok: false, error: 'Saved batch not found' });
    res.json({ ok: true, savedBatch: b });
  } catch (err) { send(res, err); }
});
router.post('/', async (req, res) => {
  try {
    const body = { ...(req.body || {}) };
    if (body.jira && typeof body.jira === 'object') body.scope = await jiraScope(req, body.jira);
    else if (body.scope?.kind === 'jira') delete body.scope;
    const b = await svc.create(await orgOf(req), body, userOf(req));
    await audit.record(req, { action: 'saved_batch.created', target: { type: 'saved_batch', id: b.id, name: b.name } }).catch(() => {});
    res.status(201).json({ ok: true, savedBatch: b });
  } catch (err) { send(res, err); }
});
router.put('/:id', async (req, res) => {
  try {
    const { jiraStories: _never, ...body } = req.body || {};
    const b = await svc.update(await orgOf(req), req.params.id, body);
    if (!b) return res.status(404).json({ ok: false, error: 'Saved batch not found' });
    await audit.record(req, { action: 'saved_batch.changed', target: { type: 'saved_batch', id: b.id, name: b.name } }).catch(() => {});
    res.json({ ok: true, savedBatch: b });
  } catch (err) { send(res, err); }
});
// A tab for another environment: a copy of the plan (or tab) `:id` as it is now, changed on its own.
router.post('/:id/environments', async (req, res) => {
  try {
    const b = await svc.addEnvironment(await orgOf(req), req.params.id, req.body?.environmentId, userOf(req));
    if (!b) return res.status(404).json({ ok: false, error: 'Saved batch not found' });
    await audit.record(req, { action: 'saved_batch.changed', target: { type: 'saved_batch', id: b.parent_id, name: b.name } }).catch(() => {});
    res.status(201).json({ ok: true, savedBatch: b });
  } catch (err) { send(res, err); }
});
// A plan for a Jira sprint or version follows it when a person reads it again (as them).
router.post('/:id/read-jira', async (req, res) => {
  try {
    const orgId = await orgOf(req);
    const b = await svc.get(orgId, req.params.id);
    if (!b || b.selection.kind !== 'jira') return res.status(404).json({ ok: false, error: 'There is no batch plan for a Jira sprint or version with that id' });
    const scope = await jiraScope(req, { [b.selection.of]: b.selection.id });
    res.json({ ok: true, savedBatch: await svc.update(orgId, b.id, { jiraStories: scope.stories }) });
  } catch (err) { send(res, err); }
});
router.delete('/:id', async (req, res) => {
  try {
    const orgId = await orgOf(req);
    const b = await svc.get(orgId, req.params.id);
    if (!b || !(await svc.remove(orgId, req.params.id))) return res.status(404).json({ ok: false, error: 'Saved batch not found' });
    await audit.record(req, { action: b.parent_id ? 'saved_batch.changed' : 'saved_batch.deleted', target: { type: 'saved_batch', id: b.id, name: b.name } }).catch(() => {});
    res.json({ ok: true });
  } catch (err) { send(res, err); }
});

export default router;

// Saved batches (services/savedBatchService.js, helpers and batch order part 4): a name, an
// environment, and tests in lines that run in order. Started here, or by name with
// POST /runs/batch { savedBatch } (CI, the command line, the desktop app's schedules).
import { Router } from 'express';
import { query } from '../db/connection.js';
import * as svc from '../services/savedBatchService.js';
import * as audit from '../services/auditService.js';

const router = Router();
const orgOf = async (req) => req.orgId ?? (await query('SELECT default_org_id() AS id')).rows[0].id;
const userOf = (req) => (req.auth?.type === 'user' ? req.auth.userId : null);
function send(res, err) {
  const status = err.status || 500;
  res.status(status).json({ ok: false, ...(err.code && status !== 500 ? { code: err.code } : {}), error: err.message });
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
    const b = await svc.create(await orgOf(req), req.body || {}, userOf(req));
    await audit.record(req, { action: 'saved_batch.created', target: { type: 'saved_batch', id: b.id, name: b.name } }).catch(() => {});
    res.status(201).json({ ok: true, savedBatch: b });
  } catch (err) { send(res, err); }
});
router.put('/:id', async (req, res) => {
  try {
    const b = await svc.update(await orgOf(req), req.params.id, req.body || {});
    if (!b) return res.status(404).json({ ok: false, error: 'Saved batch not found' });
    await audit.record(req, { action: 'saved_batch.changed', target: { type: 'saved_batch', id: b.id, name: b.name } }).catch(() => {});
    res.json({ ok: true, savedBatch: b });
  } catch (err) { send(res, err); }
});
router.delete('/:id', async (req, res) => {
  try {
    const orgId = await orgOf(req);
    const b = await svc.get(orgId, req.params.id);
    if (!b || !(await svc.remove(orgId, req.params.id))) return res.status(404).json({ ok: false, error: 'Saved batch not found' });
    await audit.record(req, { action: 'saved_batch.deleted', target: { type: 'saved_batch', id: b.id, name: b.name } }).catch(() => {});
    res.json({ ok: true });
  } catch (err) { send(res, err); }
});

export default router;

// The workspace's dynamic placeholders (services/dynamicPlaceholderService.js). Mounted on
// /api/dynamic-placeholders after keyScope, viewOnly and orgScope:
//   reads   every member and viewer, an org key and a ci key (keyScope lets a ci key read);
//           a worker key none (it is not in a worker key's list)
//   writes  a person who is no viewer (viewOnly refuses a viewer), an org key, the system and the
//           legacy keys. A placeholder holds no secret, so unlike an environment a member may
//           change one, as a member may change a dataset. Every other key is refused here too.
import { Router } from 'express';
import * as svc from '../services/dynamicPlaceholderService.js';
import * as audit from '../services/auditService.js';

const router = Router();

export function mayChangePlaceholders(auth) {
  if (!auth) return false;
  if (auth.type === 'system' || auth.type === 'legacy') return true;
  if (auth.type === 'user') return !auth.scope && auth.role !== 'viewer';
  return auth.type === 'apikey' && auth.kind === 'org';
}
function requireWriter(req, res, next) {
  if (mayChangePlaceholders(req.auth)) return next();
  return res.status(403).json({ ok: false, code: 'KEY_SCOPE', error: 'Placeholders are changed by a person of the workspace or with a workspace key.' });
}

const userIdOf = (req) => (req.auth?.type === 'user' ? req.auth.userId : null);
const target = (p) => ({ type: 'placeholder', id: p.id, name: p.name });
function send(res, err) {
  const status = err.status || 500;
  res.status(status).json({ ok: false, ...(err.code && status !== 500 ? { code: err.code } : {}), error: status === 500 ? 'Something went wrong' : err.message });
}

router.get('/', async (req, res) => {
  try {
    const now = new Date();
    res.json({ ok: true, placeholders: await svc.list(req.orgId, { now }), builtIn: svc.builtInCatalog({ now }), datePresets: svc.datePresets({ now }), ...svc.choices() });
  } catch (err) { send(res, err); }
});

// The example of settings not stored: the form's live preview.
// A counter shows its start (nothing is taken); a template is filled with the examples of the
// workspace's other placeholders and the built-in values.
router.post('/preview', requireWriter, async (req, res) => {
  try {
    const { kind, config } = req.body || {};
    res.json({ ok: true, example: await svc.preview(req.orgId, kind, config) });
  } catch (err) { send(res, err); }
});

router.post('/', requireWriter, async (req, res) => {
  try {
    const placeholder = await svc.create(req.orgId, req.body || {}, { userId: userIdOf(req) });
    await audit.record(req, { action: 'placeholder.created', target: target(placeholder), details: { kind: placeholder.kind } });
    res.status(201).json({ ok: true, placeholder });
  } catch (err) { send(res, err); }
});

router.put('/:id', requireWriter, async (req, res) => {
  try {
    const { placeholder, before } = await svc.update(req.orgId, req.params.id, req.body || {});
    await audit.record(req, { action: 'placeholder.changed', target: target(placeholder), details: { renamedFrom: before.name !== placeholder.name ? before.name : undefined, kind: placeholder.kind } });
    res.json({ ok: true, placeholder });
  } catch (err) { send(res, err); }
});

router.delete('/:id', requireWriter, async (req, res) => {
  try {
    const gone = await svc.remove(req.orgId, req.params.id);
    if (!gone) return res.status(404).json({ ok: false, error: 'Not found' });
    await audit.record(req, { action: 'placeholder.deleted', target: { type: 'placeholder', id: req.params.id, name: gone.name }, details: { usedBy: gone.usedBy } });
    res.json({ ok: true, usedBy: gone.usedBy });
  } catch (err) { send(res, err); }
});

export default router;

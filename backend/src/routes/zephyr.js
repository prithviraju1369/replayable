// Results to Zephyr (services/zephyrService.js). Mounted at /api/zephyr.
//   GET    /   whether results go to Zephyr, where (any credential that reads; never the key)
//   PUT    /   { region, token }: the workspace's key, checked with Zephyr first      owner, admin
//   DELETE /   no more results to Zephyr                                                owner, admin
//   GET    /projects  the Zephyr projects the key reaches, and which are chosen              owner, admin
//   PUT    /projects  { projects }: the projects results go to (the whole list)              owner, admin
//   GET    /to-record the chosen projects' test cases no test has yet (any credential that reads)
import { Router } from 'express';
import { requireOrg, requireRole } from '../middleware/auth.js';
import * as zephyr from '../services/zephyrService.js';
import * as audit from '../services/auditService.js';

const router = Router();
function person(req, res, next) {
  if (req.auth?.type === 'user' && req.auth.userId && !req.auth.scope) return next();
  return res.status(403).json({ ok: false, code: 'PERSON_ONLY', error: 'Sign in to the dashboard to do this.' });
}
// Only what we say ourselves, never what the database or Zephyr said.
const answer = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try { res.json({ ok: true, ...(await fn(req)) }); }
  catch (err) {
    const ours = Number.isInteger(err?.status) && /^ZEPHYR_[A-Z_]+$/.test(err?.code || '');
    if (!ours) console.error('zephyr:', err?.name);
    res.status(ours ? err.status : 500).json({ ok: false, code: ours ? err.code : 'ZEPHYR_FAILED', error: ours ? String(err.message) : 'Something went wrong. Try again.' });
  }
};
const role = (req) => (req.auth?.type === 'user' && !req.auth.scope ? req.auth.role : null);

router.get('/', requireOrg, answer(async (req) => ({ zephyr: await zephyr.state(req.orgId, { role: role(req) }) })));
router.put('/', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => {
  const r = await zephyr.save(req.orgId, req.auth.userId, req.auth.role, { region: req.body?.region, token: req.body?.token });
  await audit.record(req, { action: 'zephyr.connected', target: { type: 'settings', name: 'Zephyr' }, details: { region: r.region } });
  return { zephyr: r };
}));
router.get('/to-record', requireOrg, answer(async (req) => ({ toRecord: await zephyr.toRecord(req.orgId) })));
router.get('/projects', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => ({ projects: await zephyr.projectsToChoose(req.orgId, req.auth.role) })));
router.put('/projects', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => {
  const r = await zephyr.chooseProjects(req.orgId, req.auth.role, req.body?.projects);
  await audit.record(req, { action: 'zephyr.projects', target: { type: 'settings', name: 'Zephyr' }, details: { projects: r.projects } });
  return { zephyr: r };
}));
router.delete('/', requireOrg, person, requireRole('owner', 'admin'), answer(async (req) => {
  const r = await zephyr.remove(req.orgId, req.auth.role);
  if (r.removed) await audit.record(req, { action: 'zephyr.disconnected', target: { type: 'settings', name: 'Zephyr' } });
  return r;
}));

export default router;

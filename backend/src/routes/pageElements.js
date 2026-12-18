// Page elements (services/pageElementService.js): the selectors of a workspace in one place. Mounted on
// /api/page-elements after keyScope, viewOnly and orgScope: every id named here is of the workspace.
//   reads   every member and viewer, an org key and a ci key
//   writes  whoever may change a test: a person who is no viewer, an org key, the system and legacy keys
import { Router } from 'express';
import * as svc from '../services/pageElementService.js';
import * as audit from '../services/auditService.js';
import { mayChangePlaceholders as mayChange } from './dynamicPlaceholders.js';

const router = Router();
const requireWriter = (req, res, next) => (mayChange(req.auth) ? next() : res.status(403).json({ ok: false, code: 'KEY_SCOPE', error: 'Page elements are changed by a person of the workspace or with a workspace key.' }));
const by = (req) => ({ userId: req.auth?.type === 'user' ? req.auth.userId : null });
const target = (e) => ({ type: 'page_element', id: e.id, name: e.name });
const run = (fn) => async (req, res) => {
  try { res.json({ ok: true, ...(await fn(req)) }); } catch (err) {
    const status = err.status || 500;
    if (status === 500) console.error('page elements:', err.message);
    res.status(status).json({ ok: false, ...(err.code && status !== 500 ? { code: err.code } : {}), error: status === 500 ? 'Something went wrong' : err.message });
  }
};

// A word that is no id is "not found", not an error of the database.
const IS_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const isId = (req, res, next, value) => (IS_ID.test(value) ? next() : res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Not found' }));
router.param('id', isId);
router.param('sessionId', isId);

router.get('/', run(async (req) => ({ elements: await svc.list(req.orgId) })));
router.get('/of-test/:sessionId', run(async (req) => ({ elements: await svc.ofTest(req.orgId, req.params.sessionId) })));
router.get('/:id', run(async (req) => ({ element: await svc.get(req.orgId, req.params.id) })));
router.post('/preview', run((req) => svc.preview(req.orgId, req.body || {})));
router.patch('/:id', requireWriter, run(async (req) => {
  const element = await svc.rename(req.orgId, req.params.id, req.body?.name);
  return { element };
}));
router.put('/:id/locators', requireWriter, run(async (req) => {
  const out = await svc.change(req.orgId, req.params.id, req.body || {}, by(req));
  if (out.changedSteps) await audit.record(req, { action: 'element.changed', target: target(out.element), details: { tests: out.changedTests, separate: out.separate } });
  return out;
}));
router.post('/:id/restore', requireWriter, run(async (req) => {
  const out = await svc.restore(req.orgId, req.params.id, req.body?.earlierId, { ...by(req), version: req.body?.version ?? null });
  if (out.changedSteps) await audit.record(req, { action: 'element.changed', target: target(out.element), details: { tests: out.changedTests } });
  return out;
}));
router.post('/:id/join', requireWriter, run(async (req) => {
  const out = await svc.join(req.orgId, req.params.id, req.body?.pageElementId, { ...by(req), version: req.body?.version ?? null, otherVersion: req.body?.otherVersion ?? null });
  await audit.record(req, { action: 'element.joined', target: target(out.element), details: { tests: out.changedTests, joined: out.joined } });
  return out;
}));
router.post('/:id/not-the-same', requireWriter, run(async (req) => { await svc.keepApart(req.orgId, req.params.id, req.body?.pageElementId); return {}; }));
router.delete('/:id', requireWriter, run(async (req) => {
  const gone = await svc.remove(req.orgId, req.params.id);
  await audit.record(req, { action: 'element.deleted', target: target(gone), details: {} });
  return {};
}));

export default router;

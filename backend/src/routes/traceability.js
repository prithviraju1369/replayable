// Story ↔ test case ↔ test ↔ run ↔ bug (services/traceabilityService.js), mounted on /api
// after orgScope: every id below has been checked to be the caller's organization's.
import { Router } from 'express';
import * as trace from '../services/traceabilityService.js';
import * as audit from '../services/auditService.js';
import { nudge } from '../services/jiraLinesService.js';
import { dashboardUrl } from '../services/notificationService.js';

const router = Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail = (res, err) => res.status(err.code === 'BAD_INPUT' ? 400 : 500).json({ ok: false, error: err.message });
const gone = (res, what) => res.status(404).json({ ok: false, error: `${what} not found` });
const idOrNull = (v) => { if (v === undefined || v === '') return null; if (typeof v !== 'string' || !UUID.test(v)) throw Object.assign(new Error('Not an id'), { code: 'BAD_INPUT' }); return v; };
const storyOf = (v) => { if (v === undefined || v === '') return null; if (typeof v !== 'string' || v.length > 200 || /[\u0000-\u001f\u007f]/.test(v)) throw Object.assign(new Error('Not the key of a story'), { code: 'BAD_INPUT' }); return v; };
// An id of a path: one that is none names nothing.
for (const p of ['id']) router.param(p, (req, res, next, v) => (UUID.test(v) ? next() : res.status(404).json({ ok: false, error: 'Not found' })));
const person = (req) => (req.auth?.type === 'user' ? req.auth.userId : null);

router.get('/traceability', async (req, res) => {
  try { res.json({ ok: true, ...(await trace.getTraceability(req.orgId, { projectId: idOrNull(req.query.projectId), environmentId: idOrNull(req.query.environmentId), story: storyOf(req.query.story) })) }); } catch (err) { fail(res, err); }
});

router.get('/sessions/:id/links', async (req, res) => {
  try { const links = await trace.getLinks(req.params.id); return links ? res.json({ ok: true, links }) : gone(res, 'Test'); } catch (err) { fail(res, err); }
});
async function changed(req, res, links, what = 'Test') {
  if (!links) return gone(res, what);
  // The line on its stories in Jira, when there is one, is looked at again soon.
  await nudge(req.orgId);
  await audit.record(req, { action: 'test.links_changed', target: { type: 'test', id: req.params.id, name: await audit.nameOf('test', req.params.id) }, details: { testCase: links.testCase || undefined, stories: links.stories.length, bugs: links.bugs.filter(b => b.status === 'open').length } });
  return res.json({ ok: true, links });
}
router.put('/sessions/:id/links', async (req, res) => {
  try { await changed(req, res, await trace.setLinks(req.params.id, { testCase: req.body?.testCase, stories: req.body?.stories, addStories: req.body?.addStories, removeStories: req.body?.removeStories })); } catch (err) { fail(res, err); }
});
router.post('/sessions/:id/bugs', async (req, res) => {
  try { await changed(req, res, await trace.addBug(req.params.id, { key: req.body?.key, runId: idOrNull(req.body?.runId ?? ''), userId: person(req) })); } catch (err) { fail(res, err); }
});
// The key is in the body, not the path: one may hold a space or a slash.
router.patch('/sessions/:id/bugs', async (req, res) => {
  try { await changed(req, res, await trace.setBugStatus(req.params.id, req.body?.key, req.body?.status), 'Bug'); } catch (err) { fail(res, err); }
});
router.delete('/sessions/:id/bugs', async (req, res) => {
  try { await changed(req, res, await trace.removeBug(req.params.id, req.body?.key), 'Bug'); } catch (err) { fail(res, err); }
});

// JSON like every answer of the API; the file itself for whoever asks for XML.
function junit(res, req, out, what) {
  if (!out) return gone(res, what);
  res.set('X-Content-Type-Options', 'nosniff');
  if (req.query.format === 'xml') return res.type('application/xml').set('Content-Disposition', `attachment; filename="${out.name}"`).send(out.xml);
  return res.json({ ok: true, name: out.name, junit: out.xml });
}
router.get('/runs/:id/junit', async (req, res) => { try { junit(res, req, await trace.runJunit(req.params.id, { dashboardUrl: dashboardUrl(), strict: req.query.strict === 'true' }), 'Run'); } catch (err) { fail(res, err); } });
router.get('/runs/batch/:id/junit', async (req, res) => { try { junit(res, req, await trace.batchJunit(req.params.id, { dashboardUrl: dashboardUrl(), strict: req.query.strict === 'true' }), 'Batch'); } catch (err) { fail(res, err); } });

export default router;

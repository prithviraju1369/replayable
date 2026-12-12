// Tests brought over from code (services/codeImportService.js). The file travels as TEXT
// (`file`), so that nothing in it is taken for a field of the request.
//   POST /code-import/preview   { file, projectId?, values?, share? }  → what would happen, or what is wrong with the file
//   POST /code-import           { file, projectId? | projectName, values?, share?, replace? }
//   GET  /projects/:projectId/code-import            what came over, what did not, how the runs went
//   PUT  /projects/:projectId/code-import/values     { values: { NAME: value } }
//   GET  /projects/:projectId/code-import/for-agent  what happened, to give back to the agent
import express from 'express';
import * as codeImport from '../services/codeImportService.js';
import * as audit from '../services/auditService.js';

const router = express.Router();
const refuse = (res, err) => {
  const status = err.status || 500;
  if (status === 500) console.error('code import:', err.message);
  res.status(status).json({ ok: false, ...(err.code ? { code: err.code } : {}), ...(err.problems ? { problems: err.problems, total: err.total, forAgent: codeImport.problemsForAgent(err.problems, err.total) } : {}), ...(err.code === 'CAP_REACHED' ? { cap: err.cap, limit: err.limit, used: err.used } : {}), error: status === 500 ? 'The file could not be brought over. Try again, and write to support if it happens again.' : err.message });
};
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cleanValues = (v) => Object.fromEntries(Object.entries(isObject(v) ? v : {}).filter(([k, x]) => /^[A-Z][A-Z0-9_]{0,63}$/.test(k) && (typeof x === 'string' || typeof x === 'number') && String(x).length <= 4000).map(([k, x]) => [k, String(x)]));
const personOf = (req) => (req.auth?.type === 'user' ? req.auth.userId || null : null);
// Who may change environments: an owner or admin (routes/environments.js), and the platform itself.
const managesEnvironments = (req) => req.auth?.type === 'system' || (req.auth?.type === 'user' && ['owner', 'admin'].includes(req.auth.role));

router.post('/code-import/preview', async (req, res) => {
  try {
    const { file, projectId = null, values, share, same } = req.body || {};
    const out = await codeImport.preview({ file, orgId: req.orgId, projectId, values: cleanValues(values), share: share !== false, same: same === true });
    if (!out.ok) return res.json({ ok: true, readable: false, problems: out.problems, total: out.total, forAgent: codeImport.problemsForAgent(out.problems, out.total) });
    const { ok, ...preview } = out;
    res.json({ ok: true, readable: true, preview });
  } catch (err) { refuse(res, err); }
});

router.post('/code-import', async (req, res) => {
  try {
    const { file, projectId = null, projectName, values, share, replace, same } = req.body || {};
    const result = await codeImport.bringOver({ file, orgId: req.orgId, userId: personOf(req), projectId, projectName, values: cleanValues(values), share: share !== false, replace, same: same === true, enforceLimits: req.auth?.type !== 'system', mayManageEnvironments: managesEnvironments(req) });
    await audit.record(req, { action: 'code.imported', target: { type: 'project', id: result.project.id, name: result.project.name }, details: { added: result.added.length, updated: result.updated.length, kept: result.kept.length, ...(result.environment ? { environment: { id: result.environment.id, name: result.environment.name, added: result.environment.added, changed: result.environment.changed } } : {}) } });
    res.status(201).json({ ok: true, result });
  } catch (err) { refuse(res, err); }
});

router.get('/projects/:projectId/code-import', async (req, res) => {
  try { res.json({ ok: true, codeImport: await codeImport.status({ orgId: req.orgId, projectId: req.params.projectId }) }); }
  catch (err) { refuse(res, err); }
});

router.put('/projects/:projectId/code-import/values', async (req, res) => {
  try {
    const out = await codeImport.setValues({ orgId: req.orgId, projectId: req.params.projectId, userId: personOf(req), values: cleanValues(req.body?.values), mayManageEnvironments: managesEnvironments(req) });
    await audit.record(req, { action: 'code.values_entered', target: { type: 'project', id: out.project.id, name: out.project.name }, details: { names: out.names } });
    res.json({ ok: true, tests: out.tests, missing: out.missing });
  } catch (err) { refuse(res, err); }
});

router.get('/projects/:projectId/code-import/for-agent', async (req, res) => {
  try { res.json({ ok: true, text: await codeImport.forAgent({ orgId: req.orgId, projectId: req.params.projectId }) }); }
  catch (err) { refuse(res, err); }
});

export default router;

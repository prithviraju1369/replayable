import express from 'express';
import { buildExportBundle, previewImport, executeImportBundle } from '../services/exportImportService.js';
import { mayManageEnvironments } from './environments.js';

import * as audit from '../services/auditService.js';

const router = express.Router();

router.post('/export', async (req, res) => {
  try {
    const bundle = await buildExportBundle(req.body || {}, req.orgId);
    const projects = bundle.projects || [];
    await audit.record(req, { action: 'data.exported', target: { type: 'export' }, details: {
      projects: projects.length, tests: projects.reduce((n, p) => n + (p.sessions?.length || 0), 0) + (bundle.standaloneSessions?.length || 0),
      environments: bundle.environments?.length || 0, datasets: bundle.datasets?.length || 0, format: 'bundle' } });
    // `added`: tests that came along because a chosen test runs their steps.
    res.json({ ok: true, bundle, ...(bundle.added?.length ? { added: bundle.added } : {}) });
  } catch (err) {
    const status = err.code === 'EMPTY_SELECTION' ? 400 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

const CLIENT_ERROR_CODES = new Set(['UNSUPPORTED_FORMAT_VERSION', 'INVALID_BUNDLE_SHAPE']);
// A file that is not one of ours, or that does not fit, is the caller's to read about.
function refuse(res, err) {
  const status = CLIENT_ERROR_CODES.has(err.code) ? 400 : err.status || 500;
  const extra = err.code === 'CAP_REACHED' ? { cap: err.cap, limit: err.limit, used: err.used, needed: err.needed, currentPlan: err.currentPlan, summary: err.summary }
    : err.code === 'IMPORT_HAS_PROBLEMS' ? { problems: err.problems } : {};
  res.status(status).json({ ok: false, ...(err.code && status !== 500 ? { code: err.code } : {}), ...extra, error: err.message });
}

router.post('/import/preview', async (req, res) => {
  try {
    const summary = await previewImport(req.body, req.orgId, { mayManageEnvironments: mayManageEnvironments(req.auth) });
    res.json({ ok: true, summary });
  } catch (err) { refuse(res, err); }
});

// `?acceptProblems=1`: the person was shown the steps that cannot run and takes the file as it is.
router.post('/import', async (req, res) => {
  try {
    const result = await executeImportBundle(req.body, req.orgId, {
      mayManageEnvironments: mayManageEnvironments(req.auth),
      acceptProblems: req.query.acceptProblems === '1',
      enforceLimits: req.auth?.type !== 'system',
    });
    await audit.record(req, { action: 'data.imported', target: { type: 'import', name: result.createdProjects.map(p => p.name).join(', ').slice(0, 200) }, details: {
      projects: result.createdProjects.length, tests: result.tests, environments: result.environments.length, datasets: result.datasets.length } });
    res.json({ ok: true, result });
  } catch (err) { refuse(res, err); }
});

export default router;

// replayable/backend/src/routes/copySteps.js
import { Router } from 'express';
import { copySteps, extractSharedSteps } from '../services/copyStepsService.js';
import { insertAction, deleteAction } from '../services/sessionService.js';

const router = Router();

router.post('/:id/copy-steps', async (req, res) => {
  try {
    const { actionIds, target } = req.body || {};
    if (!target || typeof target !== 'object') return res.status(400).json({ ok: false, code: 'NO_TARGET', error: 'Say where the steps go (`target`).' });
    const result = await copySteps(req.params.id, actionIds, target);
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    const NOT_FOUND_CODES = ['SOURCE_NOT_FOUND', 'TARGET_NOT_FOUND', 'TARGET_PROJECT_NOT_FOUND'];
    const BAD_REQUEST_CODES = ['SOURCE_NOT_COMPLETED', 'TARGET_NOT_COMPLETED', 'INVALID_ACTION_IDS', 'UNKNOWN_ACTION_ID', 'INVALID_INSERT_POSITION'];
    const status = NOT_FOUND_CODES.includes(err.code) ? 404
                 : BAD_REQUEST_CODES.includes(err.code) ? 400
                 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

// Steps of this test become a shared test, and this test runs them from it (copyStepsService.js).
router.post('/:id/extract-shared', async (req, res) => {
  try {
    const { actionIds, title } = req.body || {};
    const result = await extractSharedSteps(req.params.id, actionIds, title, { insert: (sessionId, after, action) => insertAction(sessionId, after, action, { actorUserId: req.auth?.userId || null }), remove: deleteAction });
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    const status = ['SOURCE_NOT_FOUND', 'TARGET_PROJECT_NOT_FOUND'].includes(err.code) ? 404 : ['SOURCE_NOT_COMPLETED', 'INVALID_ACTION_IDS', 'UNKNOWN_ACTION_ID'].includes(err.code) ? 400 : 500;
    res.status(status).json({ ok: false, ...(err.code ? { code: err.code } : {}), error: err.message });
  }
});

export default router;

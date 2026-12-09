// replayable/backend/src/routes/splitMerge.js
import { Router } from 'express';
import { splitSession, mergeSessions, getSessionLineage } from '../services/splitMergeService.js';
import { validateMerge } from '../services/mergeValidator.js';

const router = Router();

// POST /api/sessions/:id/split
router.post('/:id/split', async (req, res) => {
  try {
    const { cutPoints, childTitles, targetProjectIds } = req.body;
    if (!Array.isArray(cutPoints) || cutPoints.length === 0) {
      return res.status(400).json({ ok: false, error: 'cutPoints must be a non-empty array of integers' });
    }
    const result = await splitSession(req.params.id, cutPoints, childTitles ?? [], targetProjectIds ?? []);
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    const status = /not found/i.test(err.message) ? 404
                 : /not completed|invalid cut point/i.test(err.message) ? 400
                 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

// POST /api/sessions/merge/validate
router.post('/merge/validate', async (req, res) => {
  try {
    const { sessionIds, targetProjectId } = req.body;
    if (!Array.isArray(sessionIds) || sessionIds.length < 2) {
      return res.status(400).json({ ok: false, error: 'sessionIds must be an array of at least 2 UUIDs' });
    }
    if (!targetProjectId) {
      return res.status(400).json({ ok: false, error: 'targetProjectId is required' });
    }
    const result = await validateMerge(sessionIds, targetProjectId);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// POST /api/sessions/merge
router.post('/merge', async (req, res) => {
  try {
    const { sessionIds, targetProjectId, title } = req.body;
    if (!Array.isArray(sessionIds) || sessionIds.length < 2) {
      return res.status(400).json({ ok: false, error: 'sessionIds must be an array of at least 2 UUIDs' });
    }
    if (!targetProjectId || !title) {
      return res.status(400).json({ ok: false, error: 'targetProjectId and title are required' });
    }
    const result = await mergeSessions(sessionIds, targetProjectId, title);
    res.status(201).json({ ok: true, ...result });
  } catch (err) {
    const status = /blocked/i.test(err.message) ? 422 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

// GET /api/sessions/:id/lineage
router.get('/:id/lineage', async (req, res) => {
  try {
    const result = await getSessionLineage(req.params.id);
    res.json({ ok: true, ...result });
  } catch (err) {
    const status = /not found/i.test(err.message) ? 404 : 500;
    res.status(status).json({ ok: false, error: err.message });
  }
});

export default router;

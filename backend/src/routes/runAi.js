// AI analysis of a run (services/runAiService.js): the summary and the chat, for the run
// page. Mounted under /api after orgScope, so the run in the path already belongs to the
// caller's organization. Reading is open to whoever may read the run; asking the model to
// work (summarize, chat) needs a signed-in person, since it spends the workspace's tokens.
import { Router } from 'express';
import { requireOrg } from '../middleware/auth.js';
import * as runAi from '../services/runAiService.js';

const router = Router();
const person = (req, res, next) => (req.auth?.type === 'user' ? next() : res.status(403).json({ ok: false, code: 'PERSON_REQUIRED', error: 'Sign in to the dashboard to do this.' }));
const fail = (res, err) => res.status(err.status || (String(err.code || '').startsWith('LLM_') ? 502 : 500)).json({ ok: false, code: err.code, error: err.message });

router.get('/runs/:id/ai', requireOrg, async (req, res) => {
  try { res.json({ ok: true, ...(await runAi.overview(req.params.id, req.orgId)) }); } catch (err) { fail(res, err); }
});

// On every plan. `{ fresh: true }` ("Write a new analysis") has a summary that is already
// there written again by the model: nothing reused, the old one replaced.
router.post('/runs/:id/ai/summary', requireOrg, person, async (req, res) => {
  try { res.status(202).json({ ok: true, summary: await runAi.requestSummary(req.params.id, req.auth.userId, { fresh: req.body?.fresh === true }) }); } catch (err) { fail(res, err); }
});

router.post('/runs/:id/ai/chat', requireOrg, person, async (req, res) => {
  try { res.json({ ok: true, messages: await runAi.ask(req.params.id, req.auth.userId, req.body?.message) }); } catch (err) { fail(res, err); }
});

router.post('/runs/:id/ai/feedback', requireOrg, person, async (req, res) => {
  try { res.json({ ok: true, summary: await runAi.setFeedback(req.params.id, Number(req.body?.value)) }); } catch (err) { fail(res, err); }
});

export default router;

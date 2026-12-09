// Help & support: a message from the dashboard lands in support_requests and is emailed to
// the team (services/supportService.js). Owners/admins can list their organization's requests.
//   POST /support            { subject, message, pageUrl? } → { id }
//   GET  /support            → the org's requests (owner/admin)
//   GET  /orgs/current/onboarding → counts the first-run guide ticks off
import { Router } from 'express';
import { query } from '../db/connection.js';
import { requireOrg, requireRole } from '../middleware/auth.js';
import { createSupportRequest } from '../services/supportService.js';

const router = Router();

router.post('/', async (req, res) => {
  try {
    let subject = String(req.body?.subject || '').trim().slice(0, 200);
    // The subjects of an account-deletion request and its withdrawal belong to the own-account routes
    // (routes/auth.js), which find a person's open request by email and subject. A message typed into
    // this form, where the email can be stated freely by a key, must never look like one of them.
    if (/^account deletion request( withdrawn)?$/i.test(subject)) subject = `From the support form: ${subject}`.slice(0, 200);
    const message = String(req.body?.message || '').trim().slice(0, 5000);
    if (!subject || !message) return res.status(400).json({ ok: false, error: 'subject and message are required' });
    const stated = String(req.body?.email || '').trim().slice(0, 254) || null;
    const row = await createSupportRequest({ orgId: req.orgId, accountEmail: req.auth?.type === 'user' ? req.auth.email : null, statedEmail: stated, subject, message, pageUrl: String(req.body?.pageUrl || '').slice(0, 500) || null });
    res.status(201).json({ ok: true, id: row.id, createdAt: row.createdAt });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.get('/', requireOrg, requireRole('owner', 'admin'), async (req, res) => {
  try {
    const { rows } = await query('SELECT id, user_email, subject, status, created_at FROM support_requests WHERE org_id = $1 ORDER BY created_at DESC LIMIT 100', [req.orgId]);
    res.json({ ok: true, requests: rows });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

export default router;

export const onboardingRouter = Router();
onboardingRouter.get('/', requireOrg, async (req, res) => {
  try {
    const { rows: [c] } = await query(`
      SELECT (SELECT COUNT(*) FROM projects WHERE org_id = $1)::int AS projects,
             -- a test counts once something was done in it after its page was opened: an empty one, or one
             -- that holds only its opening "Go to", is not "recorded" yet (review round three, D11)
             (SELECT COUNT(*) FROM sessions s JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND EXISTS (
                SELECT 1 FROM actions a WHERE a.session_id = s.id AND a.action_type <> 'navigate'))::int AS sessions,
             (SELECT COUNT(*) FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1)::int AS runs,
             (SELECT COUNT(*) FROM actions a JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id WHERE p.org_id = $1 AND a.action_type LIKE 'assert-%')::int AS checks,
             (SELECT COUNT(*) FROM workers WHERE org_id = $1)::int AS workers`, [req.orgId]);
    res.json({ ok: true, onboarding: { hasProject: c.projects > 0, hasSession: c.sessions > 0, hasCheck: c.checks > 0, hasRun: c.runs > 0, hasWorker: c.workers > 0 } });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

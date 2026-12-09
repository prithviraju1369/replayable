// Organization integrations (mounted at /orgs/current/settings/integrations).
//   GET  /            → { slack: { configured, webhookHint, notify }, github: { workflowHint } }
//   PATCH /           { slackWebhookUrl?: string|null, slackNotify?: 'failures'|'all' }  (owner/admin)
//   POST /slack/test  → posts a hello message with the stored webhook                  (owner/admin)
// GitHub needs nothing stored here: the CLI posts commit statuses with the Actions token.
import { Router } from 'express';
import { requireOrg, requireRole } from '../middleware/auth.js';
import * as notifications from '../services/notificationService.js';
import * as audit from '../services/auditService.js';

const router = Router();

async function view(orgId) {
  const slack = await notifications.getSlackSettings(orgId);
  return { slack: { configured: !!slack.webhook, webhookHint: notifications.maskWebhook(slack.webhook), notify: slack.notify } };
}

router.get('/', requireOrg, async (req, res) => {
  try { res.json({ ok: true, ...(await view(req.orgId)) }); }
  catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

router.patch('/', requireOrg, requireRole('owner', 'admin'), async (req, res) => {
  try {
    const { slackWebhookUrl, slackNotify } = req.body || {};
    const before = await notifications.getSlackSettings(req.orgId);
    const after = await notifications.saveSlackSettings(req.orgId, { webhookUrl: slackWebhookUrl, notify: slackNotify });
    // That it changed, never the address itself.
    const webhook = slackWebhookUrl === undefined ? undefined : after.webhook ? (after.webhook !== before.webhook ? 'saved' : undefined) : (before.webhook ? 'removed' : undefined);
    const notify = slackNotify !== undefined && after.notify !== before.notify ? after.notify : undefined;
    if (webhook || notify) await audit.record(req, { action: 'settings.slack_changed', target: { type: 'settings', name: 'Slack' }, details: { webhook, notify } });
    res.json({ ok: true, ...(await view(req.orgId)) });
  } catch (err) { res.status(err.status || 500).json({ ok: false, error: err.message }); }
});

router.post('/slack/test', requireOrg, requireRole('owner', 'admin'), async (req, res) => {
  try { await notifications.sendSlackTest(req.orgId); res.json({ ok: true }); }
  catch (err) { res.status(err.status || 502).json({ ok: false, error: err.message }); }
});

export default router;

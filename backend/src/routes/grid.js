// Bring-your-own BrowserStack: the organization's credentials (owner/admin, stored encrypted
// in organizations.settings next to the agent's OpenAI key) and the browser catalogue the
// run dialog offers. Every workspace may use it (`crossBrowser`).
//
//   GET    /orgs/current/settings/browserstack → { configured, username, keyLast4, plan?, refusedAt }
//   PATCH  /orgs/current/settings/browserstack { username, accessKey } (verified against BrowserStack first)
//   DELETE /orgs/current/settings/browserstack
//   GET    /grid/browsers                        → { browsers, default, configured, feature,
//                                                    engines, defaultEngine, hostedOrchestration, parallels }
import { Router } from 'express';
import { query } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { requireOrg, requireRole } from '../middleware/auth.js';
import * as audit from '../services/auditService.js';
import { GRID_BROWSERS, DEFAULT_GRID_BROWSERS, fetchPlan, LOCAL_ENGINES, DEFAULT_ENGINE, gridParallels } from '../lib/browserstack.js';

// The decrypted credentials, or null when none are stored. Used by the run route to build
// the job payload; never returned to a client.
export async function gridCredentials(orgId) {
  const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const s = rows[0]?.settings || {};
  if (!s.browserstack_username || !s.browserstack_access_key_enc) return null;
  try { return { username: s.browserstack_username, accessKey: decrypt(s.browserstack_access_key_enc) }; }
  catch { return null; }
}

async function summary(orgId) {
  const { rows } = await query('SELECT settings FROM organizations WHERE id = $1', [orgId]);
  const s = rows[0]?.settings || {};
  const configured = !!(s.browserstack_username && s.browserstack_access_key_enc);
  // `refusedAt`: when a run last failed because BrowserStack refused these credentials
  // (runService.noteGridCredentials); null once they are saved again or a session opens.
  return { configured, username: configured ? s.browserstack_username : null, keyLast4: configured ? s.browserstack_key_last4 || null : null, plan: configured ? s.browserstack_plan || null : null, refusedAt: configured ? s.browserstack_refused_at || null : null };
}

export const gridSettingsRouter = Router();

gridSettingsRouter.get('/', requireOrg, async (req, res) => {
  try { res.json({ ok: true, ...(await summary(req.orgId)), feature: true }); }
  catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

gridSettingsRouter.patch('/', requireOrg, requireRole('owner', 'admin'), async (req, res) => {
  try {
    const username = String(req.body?.username || '').trim();
    const accessKey = String(req.body?.accessKey || '').trim();
    if (!username || !accessKey) return res.status(400).json({ ok: false, error: 'username and accessKey are required' });
    // Verify before storing: a typo should fail here, not on the first run.
    const plan = await fetchPlan(username, accessKey);
    const patch = { browserstack_username: username, browserstack_access_key_enc: encrypt(accessKey), browserstack_key_last4: accessKey.slice(-4), browserstack_plan: plan };
    // Credentials BrowserStack just accepted: an earlier refusal no longer applies.
    await query(`UPDATE organizations SET settings = (settings || $2::jsonb) - 'browserstack_refused_at', updated_at = NOW() WHERE id = $1`, [req.orgId, JSON.stringify(patch)]);
    await audit.record(req, { action: 'settings.browserstack_saved', target: { type: 'settings', name: 'BrowserStack' } });
    res.json({ ok: true, ...(await summary(req.orgId)), feature: true });
  } catch (err) { res.status(err.status || 500).json({ ok: false, code: err.code, error: err.message }); }
});

gridSettingsRouter.delete('/', requireOrg, requireRole('owner', 'admin'), async (req, res) => {
  try {
    const had = (await summary(req.orgId)).configured;
    await query(`UPDATE organizations SET settings = settings - 'browserstack_username' - 'browserstack_access_key_enc' - 'browserstack_key_last4' - 'browserstack_plan' - 'browserstack_refused_at', updated_at = NOW() WHERE id = $1`, [req.orgId]);
    if (had) await audit.record(req, { action: 'settings.browserstack_removed', target: { type: 'settings', name: 'BrowserStack' } });
    res.json({ ok: true, ...(await summary(req.orgId)), feature: true });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

export const gridRouter = Router();

gridRouter.get('/browsers', requireOrg, async (req, res) => {
  try {
    const { configured, plan } = await summary(req.orgId);
    res.json({
      ok: true, browsers: GRID_BROWSERS, default: DEFAULT_GRID_BROWSERS, configured, feature: true,
      // The built-in engines (Playwright's own, no BrowserStack), under the same feature.
      engines: LOCAL_ENGINES, defaultEngine: DEFAULT_ENGINE,
      // true: BrowserStack runs are driven by our hosted runners and the key stays on our
      // servers; false: the server has none, so the key travels to the organization's own worker.
      hostedOrchestration: true,
      // How many BrowserStack sessions run at once for this organization (the rest wait).
      parallels: configured ? gridParallels({ browserstack_plan: plan }) : null,
    });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

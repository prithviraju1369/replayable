// A support request from the dashboard: stored, then emailed to the team (SUPPORT_EMAIL)
// with the customer's address as the reply address, so answering the email answers the
// customer. The customer gets a short note that the message arrived.
//
// Mail is best effort: the request is stored first and is never lost when mail fails;
// `notified_at` stays NULL then, which is how unannounced requests are found.
import { query } from '../db/connection.js';
import { emailConfig, sendEmail, isEmailAddress } from './emailService.js';

export const deps = { query: (...a) => query(...a), sendEmail: (...a) => sendEmail(...a) };

// `accountEmail` is the signed-in person's own address (from the session). An address typed
// into the form by a caller without one (an API key) is stored for the team to read but
// never written to: nobody may make this server send mail to an address of their choosing.
export async function createSupportRequest({ orgId, accountEmail, statedEmail, subject, message, pageUrl }, { cfg = emailConfig() } = {}) {
  const email = accountEmail || statedEmail || null;
  const { rows: [row] } = await deps.query(
    `INSERT INTO support_requests (org_id, user_email, subject, message, page_url) VALUES ($1, $2, $3, $4, $5) RETURNING id, created_at`,
    [orgId || null, email, subject, message, pageUrl || null]);
  console.log(JSON.stringify({ level: 'info', msg: 'support request', id: row.id, org: orgId, email, subject }));

  let notified = false; let acknowledged = false;
  try {
    const replyTo = isEmailAddress(accountEmail) ? accountEmail : null;
    if (cfg.supportEmail) {
      const { rows: [org] } = orgId ? await deps.query('SELECT name FROM organizations WHERE id = $1', [orgId]) : { rows: [] };
      const sent = await deps.sendEmail('support-new', cfg.supportEmail, { id: row.id, fromEmail: email, orgName: org?.name, subject, message, pageUrl }, { cfg, replyTo });
      // "logged" (no provider) is not a notification: nobody received anything.
      notified = sent.ok && sent.status === 'sent';
      if (notified) await deps.query('UPDATE support_requests SET notified_at = NOW() WHERE id = $1', [row.id]);
    }
    // The note to the customer only when the team was really told, so it promises nothing false.
    if (notified && replyTo) acknowledged = (await deps.sendEmail('support-received', replyTo, { id: row.id, subject, message }, { cfg })).ok;
  } catch (err) { console.error('[support] notification failed:', err.message); }
  return { id: row.id, createdAt: row.created_at, notified, acknowledged };
}

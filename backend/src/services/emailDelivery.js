// What became of the messages the app sent. The provider answers "taken" at once and learns
// later that a mailbox does not exist, so a row of email_outbox said "sent" for a message
// that bounced (support@ and one sign-up, found by hand on 2026-11-29). The provider is
// asked from here every few minutes, with the key that sends: no webhook, no public address.
// Resend only; with any other provider nothing is asked.
import { query as dbQuery } from '../db/connection.js';
import { emailConfig } from './emailService.js';

export const EVENTS = new Set(['delivered', 'bounced', 'complained', 'suppressed', 'failed', 'delivery_delayed', 'sent', 'queued', 'opened', 'clicked', 'canceled', 'scheduled']);
// An opened or clicked message arrived.
export const deliveryOf = (event) => (['opened', 'clicked'].includes(event) ? 'delivered' : EVENTS.has(event) ? event : null);
export const UNDELIVERED = ['bounced', 'suppressed', 'failed', 'complained', 'canceled'];
export const KEEP_ASKING_DAYS = 7;
const PAGES = 10;   // of 100: a bound on one round, never on what is kept

export const deps = { fetch: (...a) => fetch(...a), query: (...a) => dbQuery(...a), pause: (ms) => new Promise(r => setTimeout(r, ms)) };

// One round. → how many rows changed. Never throws.
export async function refreshDeliveries({ cfg = emailConfig(), now = Date.now() } = {}) {
  if (cfg.provider !== 'resend' || !cfg.resendKey) return 0;
  const oldest = now - KEEP_ASKING_DAYS * 86_400_000;
  let after = null, changed = 0;
  try {
    const { rows } = await deps.query(`SELECT 1 FROM email_outbox WHERE provider = 'resend' AND status = 'sent' AND created_at > NOW() - make_interval(days => $1) LIMIT 1`, [KEEP_ASKING_DAYS]);
    if (!rows.length) return 0;
    for (let page = 0; page < PAGES; page++) {
      if (page) await deps.pause(600);
      const res = await deps.fetch(`https://api.resend.com/emails?limit=100${after ? `&after=${encodeURIComponent(after)}` : ''}`, { headers: { Authorization: `Bearer ${cfg.resendKey}` }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) { console.error(`[email] the provider answered ${res.status} when asked about deliveries`); return changed; }
      const body = await res.json();
      const list = Array.isArray(body?.data) ? body.data : [];
      for (const m of list) changed += await note(m);
      const last = list[list.length - 1];
      if (!body?.has_more || !last || new Date(last.created_at).getTime() < oldest) break;
      after = last.id;
    }
  } catch (err) { console.error('[email] deliveries could not be read:', err.message); }
  return changed;
}

async function note(m) {
  const id = typeof m?.id === 'string' && m.id.length <= 80 ? m.id : null;
  const delivery = deliveryOf(m?.last_event);
  const to = Array.isArray(m?.to) ? m.to[0] : null;
  const at = new Date(m?.created_at);
  if (!id || !delivery || typeof to !== 'string' || Number.isNaN(at.getTime())) return 0;
  // By the provider's own id; a row from before ids were kept by who, what and when (the
  // nearest one within a minute, once).
  const { rowCount } = await deps.query(
    `UPDATE email_outbox SET delivery = $2, delivery_seen_at = NOW(), provider_id = $1
      WHERE id = COALESCE((SELECT id FROM email_outbox WHERE provider_id = $1),
              (SELECT id FROM email_outbox WHERE provider = 'resend' AND provider_id IS NULL AND lower(to_email) = lower($3) AND subject = $4
                  AND created_at BETWEEN $5::timestamptz - interval '1 minute' AND $5::timestamptz + interval '1 minute'
                ORDER BY abs(extract(epoch FROM created_at - $5::timestamptz)) LIMIT 1))
        AND (delivery IS DISTINCT FROM $2 OR provider_id IS NULL)`,
    [id, delivery, to, String(m.subject || ''), at.toISOString()]);
  return rowCount || 0;
}

export function startEmailDelivery({ everyMs = 5 * 60_000, firstMs = 20_000 } = {}) {
  let busy = false;
  const round = async () => { if (busy) return; busy = true; try { await refreshDeliveries(); } finally { busy = false; } };
  setTimeout(round, firstMs).unref();
  setInterval(round, everyMs).unref();
}

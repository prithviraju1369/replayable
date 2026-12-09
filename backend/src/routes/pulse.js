// Where the browser reports what people do: POST /api/pulse { events: [...] } from the
// practice shop and the dashboard (also inside the desktop app). Public and
// deliberately forgiving: it always answers 204, stores only what lib/analytics.js lets
// through, and takes the person from the session token when one is sent (never from the body).
// Sent as text/plain so a page on another origin needs no preflight; no cookie is set or read.
import { Router } from 'express';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { resolveAuth } from '../middleware/auth.js';
import { sanitizeEvent } from '../lib/analytics.js';
import { record, requestContext } from '../services/analyticsService.js';

export const deps = { record: (...a) => record(...a), resolveAuth: (...a) => resolveAuth(...a) };
export const MAX_EVENTS = 25;

export function createPulseRouter({ limit = Number(process.env.PULSE_RATE_LIMIT || 240) } = {}) {
  const router = Router();
  router.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization'); res.setHeader('Access-Control-Allow-Methods', 'POST'); res.setHeader('Access-Control-Max-Age', '86400'); return res.status(204).end(); }
    next();
  });
  router.use(rateLimit({ windowMs: 5 * 60 * 1000, limit, standardHeaders: false, legacyHeaders: false, handler: (req, res) => res.status(204).end() }));
  router.post('/', express.text({ type: () => true, limit: '32kb' }), async (req, res) => {
    res.status(204).end();
    try {
      const ctx = requestContext(req);
      if (ctx.bot) return;
      let payload; try { payload = JSON.parse(typeof req.body === 'string' ? req.body : ''); } catch { return; }
      const list = (Array.isArray(payload?.events) ? payload.events : []).slice(0, MAX_EVENTS).map(e => sanitizeEvent(e)).filter(Boolean);
      if (!list.length) return;
      // The token rides in the body: sendBeacon cannot set a header.
      const token = typeof payload.token === 'string' ? payload.token : null;
      const auth = token ? await deps.resolveAuth(token).catch(() => null) : null;
      const who = auth?.type === 'user' ? { user_id: auth.userId, org_id: auth.orgId } : { user_id: null, org_id: null };
      // A signed-out page may not claim to be the dashboard of a signed-in person, and the
      // product site never carries a person.
      await deps.record(list.map(e => ({ ...e, ...(e.source === 'site' ? { user_id: null, org_id: null } : who), visitor_id: ctx.visitor_id, browser: ctx.browser, os: ctx.os })));
    } catch (err) { console.error('[analytics] pulse failed:', err.message); }
  });
  return router;
}

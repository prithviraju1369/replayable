// GET /api/status: what the public status page (site/status.html) asks. Public, so it says
// only three words and a time: whether this process answers, whether the database answers,
// and whether a cloud runner has checked in lately. No counts, no versions, no names, no
// organization's data, and the same answer for every caller.
// Cheap on purpose: one small query at most every CACHE_MS however many people ask, its
// own request limit, and an answer that browsers and proxies may keep for a few seconds.
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { query } from '../db/connection.js';

export const deps = { query: (...a) => query(...a), now: () => Date.now() };
export const CACHE_MS = 15000;
// A cloud runner asks for work every couple of seconds and reports every 30 s while it
// runs a test (jobService.touchWorker), so 90 s of silence means none is there.
export const RUNNER_SILENCE_SECONDS = 90;
const DB_TIMEOUT_MS = 3000;

let cached = null;
export function resetStatusCache() { cached = null; }

async function read() {
  const checkedAt = new Date(deps.now()).toISOString();
  try {
    const { rows } = await Promise.race([
      deps.query(`SELECT EXISTS (SELECT 1 FROM workers WHERE kind = 'hosted' AND last_seen_at > NOW() - ($1 || ' seconds')::interval) AS runner`, [String(RUNNER_SILENCE_SECONDS)]),
      new Promise((_, reject) => setTimeout(() => reject(new Error('database timeout')), DB_TIMEOUT_MS).unref()),
    ]);
    // No runner: cloud runs are accepted and wait in the queue, which is "degraded", not "down".
    return { api: 'ok', database: 'ok', cloudRuns: rows[0]?.runner ? 'ok' : 'degraded', checkedAt };
  } catch {
    // Nothing of the error leaves this process. Without the database no run can be queued.
    return { api: 'ok', database: 'down', cloudRuns: 'down', checkedAt };
  }
}

export async function currentStatus() {
  if (cached && deps.now() - cached.at < CACHE_MS) return cached.value;
  const value = await read();
  cached = { at: deps.now(), value };
  return value;
}

export function createStatusRouter({ limit = Number(process.env.STATUS_RATE_LIMIT || 120) } = {}) {
  const router = Router();
  router.use(rateLimit({ windowMs: 60 * 1000, limit, standardHeaders: false, legacyHeaders: false, handler: (req, res) => res.status(429).json({ ok: false, error: 'Too many requests' }) }));
  router.get('/', async (req, res) => {
    const s = await currentStatus();
    res.setHeader('Access-Control-Allow-Origin', '*');   // nothing here depends on who asks
    res.setHeader('Cache-Control', `public, max-age=${CACHE_MS / 1000}`);
    // 200 even when a part is down: the page shows the parts; a monitor reads the body.
    res.json(s);
  });
  router.all('/', (req, res) => res.status(405).set('Allow', 'GET').json({ ok: false, error: 'Method not allowed' }));
  return router;
}

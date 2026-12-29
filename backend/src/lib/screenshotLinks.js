// Links to a run's pictures that stop working after a while. An <img> sends no sign-in, so the
// address itself has to say that whoever holds it was given it: the server signs the address when
// it hands out a run's results (to someone who may read that run), with the time it ends. The bare
// address (`/api/screenshots/<run>/<file>`) opens nothing by itself any more: it needs a sign-in or
// a key of the workspace the run belongs to. Before 2026-12-30 a run's id was enough, for good, and
// run ids stand in links and in conversations with assistants.
import crypto from 'crypto';
import { jwtSecret } from './tokens.js';

const KEY = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([A-Za-z0-9_-][A-Za-z0-9._-]{0,115}\.(?:png|jpe?g))$/i;
// For the dashboard: a working day, so that a page left open still shows its pictures.
export const DASHBOARD_TTL = 12 * 3600;
// For an assistant's card: long enough to look at, short enough not to matter in an old conversation.
export const CARD_TTL = 3600;
// The end is rounded up, so that a page asking every two seconds is given the same address each
// time (the browser then loads the picture once).
const ROUND = 3600;

const signature = (key, until, secret) => crypto.createHmac('sha256', secret).update(`screenshot:${key.toLowerCase()}:${until}`).digest('base64url');

export function signedScreenshot(key, { ttl = DASHBOARD_TTL, now = Date.now(), secret = jwtSecret() } = {}) {
  if (!KEY.test(String(key)) || String(key).includes('..')) return null;
  const until = Math.ceil((now / 1000 + ttl) / ROUND) * ROUND;
  return `/api/screenshots/${key}?until=${until}&sig=${signature(key, until, secret)}`;
}

export function screenshotLinkOpens(runId, filename, { until, sig } = {}, { now = Date.now(), secret = jwtSecret() } = {}) {
  const key = `${runId}/${filename}`;
  if (!KEY.test(key) || typeof until !== 'string' || typeof sig !== 'string' || !/^\d{10}$/.test(until)) return false;
  if (Number(until) * 1000 <= now) return false;
  const a = Buffer.from(signature(key, until, secret)), b = Buffer.from(sig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// The key of the picture we keep for a step result, or null: kept elsewhere (a computer), not kept, or
// named under another run. The path is reported by whoever ran the test, so a link is only ever made
// for a picture of the run the result belongs to.
export function ownPictureKey(row) {
  if (!row || ['device', 'expired', 'full'].includes(row.screenshot_storage)) return null;
  for (const where of [row.screenshot_url, row.screenshot_path]) {
    const m = /(?:^|\/)([0-9a-f-]{36}\/[A-Za-z0-9._-]{1,120})$/i.exec(String(where || ''));
    if (m && !/^[a-z]+:/i.test(String(where)) && KEY.test(m[1]) && m[1].slice(0, 36).toLowerCase() === String(row.run_id).toLowerCase()) return m[1];
  }
  return null;
}

// A step result as it is answered: `screenshot_link` opens its picture for a while, and an address of
// ours in `screenshot_url` is that link too, so that a program reading it still gets the picture.
export function withScreenshotLink(row, options) {
  const key = ownPictureKey(row);
  const link = key ? signedScreenshot(key, options) : null;
  if (!link) return row;
  return { ...row, screenshot_link: link, ...(String(row.screenshot_url || '').startsWith('/api/screenshots/') ? { screenshot_url: link } : {}) };
}

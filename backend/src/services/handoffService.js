// Sign-in hand-off for native clients (desktop app, Chrome extension). One sign-in
// surface — the dashboard's /connect page — hands a session to the client:
//   start(client)            → { code, secret, expiresAt }      (client keeps the secret)
//   approve(code, user, org) → stores a user token for the code  (dashboard, signed in)
//   claim(code, secret)      → the session, once                 (client polls)
// Codes expire after 10 minutes and are single use.
import crypto from 'crypto';
import { query } from '../db/connection.js';
import { hashToken, verifyJwt } from '../lib/tokens.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { issueUserToken } from './identityService.js';

export const HANDOFF_TTL_SECONDS = 10 * 60;
export const CLIENTS = ['desktop', 'extension'];
// No 0/O/1/I so the code can be read aloud or compared at a glance.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateCode(random = crypto.randomBytes) {
  const bytes = random(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

// Accepts "k7pq3m2x", "K7PQ-3M2X", " k7pq 3m2x " → "K7PQ-3M2X"; null when malformed.
export function normalizeCode(input) {
  const s = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (s.length !== 8 || [...s].some(c => !ALPHABET.includes(c))) return null;
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

export async function start(client, { label = null } = {}) {
  if (!CLIENTS.includes(client)) throw Object.assign(new Error('client must be desktop or extension'), { code: 'BAD_INPUT' });
  const secret = crypto.randomBytes(32).toString('base64url');
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateCode();
    const { rows } = await query(
      `INSERT INTO auth_handoffs (code, secret_hash, client, label, expires_at) VALUES ($1, $2, $3, $4, NOW() + ($5 || ' seconds')::interval)
       ON CONFLICT (code) DO NOTHING RETURNING code, expires_at`,
      [code, hashToken(secret), client, label ? String(label).slice(0, 120) : null, String(HANDOFF_TTL_SECONDS)]
    );
    if (rows[0]) return { code: rows[0].code, secret, expiresAt: rows[0].expires_at };
  }
  throw new Error('Could not allocate a sign-in code');
}

export async function get(codeInput) {
  const code = normalizeCode(codeInput);
  if (!code) return null;
  const { rows } = await query('SELECT code, client, label, status, expires_at, org_id FROM auth_handoffs WHERE code = $1', [code]);
  const h = rows[0];
  if (!h) return null;
  const expired = new Date(h.expires_at) < new Date();
  return { code: h.code, client: h.client, label: h.label, status: expired && h.status !== 'claimed' ? 'expired' : h.status, expiresAt: h.expires_at };
}

// The signed-in user approves the code for one of their organizations. The token issued
// here is a normal user session, the same the dashboard itself uses.
export async function approve(codeInput, userId, requestedOrgId = null, { ssoOrgId = null } = {}) {
  const h = await get(codeInput);
  if (!h) throw Object.assign(new Error('Unknown sign-in code'), { code: 'HANDOFF_INVALID' });
  if (h.status !== 'pending') throw Object.assign(new Error(h.status === 'expired' ? 'This sign-in code has expired. Start again from the app.' : 'This sign-in code was already used.'), { code: 'HANDOFF_INVALID' });
  // A single sign-on session hands on a single sign-on session: the app is held to the same one organization.
  const session = await issueUserToken(userId, requestedOrgId, { ssoOrgId });
  const { rowCount } = await query(
    `UPDATE auth_handoffs SET status = 'approved', token_enc = $2, user_id = $3, org_id = $4 WHERE code = $1 AND status = 'pending' AND expires_at > NOW()`,
    [h.code, encrypt(session.token), userId, session.org.id]
  );
  if (!rowCount) throw Object.assign(new Error('This sign-in code has expired. Start again from the app.'), { code: 'HANDOFF_INVALID' });
  return { code: h.code, client: h.client, org: session.org };
}

// The client claims the session with its secret. Pending → { status: 'pending' }; approved →
// the session (then the row is marked claimed and the token wiped); anything else → error.
export async function claim(codeInput, secret) {
  const code = normalizeCode(codeInput);
  if (!code || !secret) throw Object.assign(new Error('code and secret are required'), { code: 'BAD_INPUT' });
  const { rows } = await query('SELECT code, secret_hash, status, token_enc, user_id, org_id, expires_at, client FROM auth_handoffs WHERE code = $1', [code]);
  const h = rows[0];
  if (!h) throw Object.assign(new Error('Unknown sign-in code'), { code: 'HANDOFF_INVALID' });
  const a = Buffer.from(h.secret_hash), b = Buffer.from(hashToken(secret));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw Object.assign(new Error('Wrong secret for this code'), { code: 'FORBIDDEN' });
  if (h.status === 'claimed') throw Object.assign(new Error('This sign-in was already completed'), { code: 'HANDOFF_GONE' });
  if (new Date(h.expires_at) < new Date()) throw Object.assign(new Error('This sign-in code has expired'), { code: 'HANDOFF_GONE' });
  if (h.status === 'pending') return { status: 'pending' };
  const { rowCount } = await query(`UPDATE auth_handoffs SET status = 'claimed', claimed_at = NOW(), token_enc = NULL WHERE code = $1 AND status = 'approved'`, [code]);
  if (!rowCount) throw Object.assign(new Error('This sign-in was already completed'), { code: 'HANDOFF_GONE' });
  const token = decrypt(h.token_enc);
  // Re-issue the session body (user, org, orgs) for the same token's user and org.
  const session = await issueUserToken(h.user_id, h.org_id, { ssoOrgId: verifyJwt(token)?.sso || null });
  return { status: 'approved', session: { ...session, token }, client: h.client };
}

// Housekeeping: drop expired and claimed rows older than a day.
export async function sweep() {
  const { rowCount } = await query(`DELETE FROM auth_handoffs WHERE expires_at < NOW() - interval '1 day'`);
  return rowCount;
}

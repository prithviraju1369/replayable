// Email verification and password reset: single-use, hashed, expiring tokens delivered by
// emailService. The raw token only ever exists in the message.
import crypto from 'crypto';
import { query, withTransaction } from '../db/connection.js';
import { hashToken, hashPassword } from '../lib/tokens.js';
import { emailConfig, sendEmail } from './emailService.js';

const TTL = { verify: 24 * 3600, reset: 3600 };
const RESEND_AFTER_SECONDS = 60;
const fail = (message, code) => Object.assign(new Error(message), { code });

// A new token for the user, unless one was issued a moment ago (someone hammering
// "send again" or the forgot-password form must not produce a mail per click).
export async function issueToken(userId, kind) {
  const { rows: recent } = await query(`SELECT 1 FROM email_tokens WHERE user_id = $1 AND kind = $2 AND used_at IS NULL AND created_at > NOW() - ($3 || ' seconds')::interval LIMIT 1`, [userId, kind, String(RESEND_AFTER_SECONDS)]);
  if (recent.length) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  await query(`UPDATE email_tokens SET used_at = NOW() WHERE user_id = $1 AND kind = $2 AND used_at IS NULL`, [userId, kind]); // only the newest link works
  await query(`INSERT INTO email_tokens (user_id, kind, token_hash, expires_at) VALUES ($1, $2, $3, NOW() + ($4 || ' seconds')::interval)`, [userId, kind, hashToken(token), String(TTL[kind])]);
  return token;
}

async function consume(client, token, kind) {
  const { rows } = await client.query(`UPDATE email_tokens SET used_at = NOW() WHERE token_hash = $1 AND kind = $2 AND used_at IS NULL AND expires_at > NOW() RETURNING user_id`, [hashToken(String(token || '')), kind]);
  if (!rows[0]) throw fail(kind === 'verify' ? 'This confirmation link is no longer valid. Ask for a new one.' : 'This reset link is no longer valid. Ask for a new one.', 'TOKEN_INVALID');
  return rows[0].user_id;
}

export async function sendVerification(user, { cfg = emailConfig() } = {}) {
  if (cfg.verification === 'off' || !user || user.email_verified) return { sent: false };
  const token = await issueToken(user.id, 'verify');
  if (!token) return { sent: false, throttled: true };
  const r = await sendEmail('verify', user.email, { url: `${cfg.dashboardUrl}/verify-email?token=${token}` }, { cfg });
  return { sent: r.ok };
}

export async function verifyEmail(token) {
  // The same link pressed again: whoever holds it has seen the mailbox, so it may be told
  // that the address is confirmed. A link that was never confirmed with learns nothing.
  const { rows: [done] } = await query(
    `SELECT u.id, u.email FROM email_tokens t JOIN users u ON u.id = t.user_id
      WHERE t.token_hash = $1 AND t.kind = 'verify' AND t.used_at IS NOT NULL AND u.email_verified_at IS NOT NULL`, [hashToken(String(token || ''))]);
  if (done) return { ...done, already: true };
  return withTransaction(async (client) => {
    const userId = await consume(client, token, 'verify');
    const { rows: [u] } = await client.query(`UPDATE users SET email_verified_at = COALESCE(email_verified_at, NOW()) WHERE id = $1 RETURNING id, email`, [userId]);
    return u;
  });
}

// Always answers the same way to the caller; only an existing address gets a message.
export async function requestPasswordReset(email, { cfg = emailConfig() } = {}) {
  const { rows } = await query(`SELECT id, email FROM users WHERE email = $1`, [String(email || '').trim().toLowerCase()]);
  if (!rows[0]) return { sent: false };
  const token = await issueToken(rows[0].id, 'reset');
  if (!token) return { sent: false, throttled: true };
  const r = await sendEmail('reset', rows[0].email, { url: `${cfg.dashboardUrl}/reset-password?token=${token}` }, { cfg });
  return { sent: r.ok };
}

// A new password through the mailed link. Proves the inbox, so the address counts as
// verified; every session issued before now stops working.
export async function resetPassword(token, password) {
  if (!password || String(password).length < 8) throw fail('Password must be at least 8 characters', 'BAD_INPUT');
  const hash = await hashPassword(password);
  return withTransaction(async (client) => {
    const userId = await consume(client, token, 'reset');
    const { rows: [u] } = await client.query(
      `UPDATE users SET password_hash = $2, email_verified_at = COALESCE(email_verified_at, NOW()), sessions_valid_after = NOW() WHERE id = $1 RETURNING id, email`, [userId, hash]);
    await client.query(`UPDATE email_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL`, [userId]);
    return u;
  });
}

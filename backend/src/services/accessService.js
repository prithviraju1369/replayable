// Who may use the service while it is invite only (lib/access.js). Every account, however it
// came to be (password, single sign-on, a teammate's invitation), starts as "pending"
// and can do nothing until an administrator of the service lets it in. middleware/access.js
// holds every credential to this; the admin page decides.
//   pending   → waits; the administrators are told once
//   approved  → in
//   declined  → refused, or access was taken away again
// An address an administrator invited is let in by itself once its owner has confirmed it.
import { query, withTransaction } from '../db/connection.js';
import { staffEmails } from '../lib/staff.js';
import { emailConfig, isEmailAddress, sendEmail } from './emailService.js';
import { cleanSource, cameFromText, heardText, HEARD } from '../lib/signupSource.js';

export const deps = { sendEmail: (...a) => sendEmail(...a) };
const MAILS_AN_HOUR = 20;       // to the administrators: a flood of sign-ups is one page, not a flood of mail
const NOTE_MAX = 500;
const fail = (message, code) => Object.assign(new Error(message), { code });
const clean = (email) => String(email || '').trim().toLowerCase();

const STAFF = `(LOWER(u.email) = ANY($2) OR EXISTS (SELECT 1 FROM staff_members s WHERE s.email = LOWER(u.email)))`;

/**
 * Where a person who is not approved stands now. Lets in who needs no decision (an invited
 * address, the people who run the service: both only when the address is confirmed) and tells
 * the administrators about a new person, once.
 */
export async function settle(userId, env = process.env) {
  // The person's row, and what speaks for them, are held while this is decided: a decision an
  // administrator takes in the same moment comes before or after it, never in between.
  const u = await withTransaction(async (client) => {
    const { rows: [p] } = await client.query(
      `SELECT u.id, u.email, u.name, u.access_status, u.access_asked_at, u.email_verified_at IS NOT NULL AS verified FROM users u WHERE u.id = $1 FOR UPDATE`, [userId]);
    if (!p || p.access_status === 'approved' || !p.verified) return p;
    const email = clean(p.email);
    const staff = staffEmails(env).includes(email) || (await client.query('SELECT 1 FROM staff_members WHERE email = $1 FOR SHARE', [email])).rowCount > 0;
    const invited = !staff && p.access_status === 'pending' && (await client.query('SELECT 1 FROM access_invites WHERE email = $1 FOR SHARE', [email])).rowCount > 0;
    if (!staff && !invited) return p;
    await client.query(`UPDATE users SET access_status = 'approved', access_decided_at = NOW() WHERE id = $1`, [p.id]);
    return { ...p, access_status: 'approved' };
  });
  if (!u) return 'declined';
  if (u.access_status === 'approved') return 'approved';
  if (u.access_status === 'pending' && !u.access_asked_at) {
    const { rowCount } = await query(`UPDATE users SET access_asked_at = NOW() WHERE id = $1 AND access_asked_at IS NULL`, [u.id]);
    if (rowCount) await tellAdministrators(u, env).catch(err => console.error('[access] the administrators could not be told:', err.message));
  }
  return u.access_status;
}

async function tellAdministrators(user, env) {
  const { rows: [{ n }] } = await query(`SELECT COUNT(*)::int AS n FROM users WHERE access_asked_at > NOW() - interval '1 hour'`);
  if (n > MAILS_AN_HOUR) return;
  const url = `${emailConfig(env).dashboardUrl}/admin`;
  for (const to of staffEmails(env)) await deps.sendEmail('access-request', to, { email: user.email, name: user.name, url });
}

export async function setNote(userId, text) {
  await query(`UPDATE users SET access_note = $2 WHERE id = $1 AND access_status = 'pending'`, [userId, String(text || '').trim().slice(0, NOTE_MAX) || null]);
}

// How the person found Replayable. The source is kept once, only on an account made in the
// last ten minutes (a Google sign-in of an old account carries one too and is passed by).
export async function recordSource(userId, raw) {
  const src = cleanSource(raw);
  if (!src || !userId) return;
  try { await query(`UPDATE users SET signup_source = $2 WHERE id = $1 AND signup_source IS NULL AND created_at > NOW() - interval '10 minutes'`, [userId, JSON.stringify(src)]); }
  catch { /* never in the way of signing up */ }
}
export async function setHeard(userId, from, detail) {
  const f = Object.hasOwn(HEARD, from) ? from : null;
  const d = f ? String(detail || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 120) || null : null;
  await query(`UPDATE users SET heard_from = $2, heard_detail = $3 WHERE id = $1 AND access_status = 'pending'`, [userId, f, d]);
}
export async function heardOf(userId) { const { rows } = await query('SELECT heard_from, heard_detail FROM users WHERE id = $1', [userId]); return rows[0]?.heard_from ? { from: rows[0].heard_from, detail: rows[0].heard_detail } : null; }

export async function noteOf(userId) { const { rows } = await query('SELECT access_note FROM users WHERE id = $1', [userId]); return rows[0]?.access_note || null; }

// ── The administrators' side ─────────────────────────────────────────────────

const PERSON = `u.id, u.email, u.name, u.created_at, u.last_login_at, u.access_note AS note, u.signup_source, u.heard_from, u.heard_detail, u.access_decided_at AS decided_at, d.email AS decided_by,
  CASE WHEN u.password_hash IS NOT NULL THEN 'Password' ELSE 'Single sign-on' END AS method`;
const FROM = `FROM users u LEFT JOIN users d ON d.id = u.access_decided_by`;

export async function overview({ q = '' } = {}, env = process.env) {
  // Where confirmation is required, somebody who has not confirmed the address cannot ask yet.
  const confirmed = emailConfig(env).verification === 'required' ? 'AND u.email_verified_at IS NOT NULL' : '';
  const like = `%${clean(q).replace(/[\\%_]/g, '\\$&').slice(0, 254)}%`;
  const [waiting, declined, people, total, invites] = await Promise.all([
    // `teams`: workspaces of others they were invited to.
    query(`SELECT ${PERSON}, (SELECT array_agg(o.name ORDER BY o.name) FROM memberships m JOIN organizations o ON o.id = m.org_id WHERE m.user_id = u.id AND EXISTS (SELECT 1 FROM memberships t WHERE t.org_id = o.id AND t.user_id <> u.id)) AS teams
           ${FROM} WHERE u.access_status = 'pending' ${confirmed} ORDER BY u.created_at DESC LIMIT 200`),
    query(`SELECT ${PERSON} ${FROM} WHERE u.access_status = 'declined' ORDER BY u.access_decided_at DESC NULLS LAST LIMIT 100`),
    query(`SELECT ${PERSON}, ${STAFF} AS staff ${FROM} WHERE u.access_status = 'approved' AND (LOWER(u.email) LIKE $1 OR LOWER(COALESCE(u.name, '')) LIKE $1) ORDER BY u.created_at DESC LIMIT 50`, [like, staffEmails(env)]),
    query(`SELECT COUNT(*)::int AS n FROM users WHERE access_status = 'approved'`),
    query(`SELECT i.email, i.created_at, b.email AS invited_by FROM access_invites i LEFT JOIN users b ON b.id = i.invited_by
           WHERE NOT EXISTS (SELECT 1 FROM users u WHERE LOWER(u.email) = i.email AND u.access_status = 'approved') ORDER BY i.created_at DESC LIMIT 500`),
  ]);
  // `cameFrom` and `heard`: how the person found Replayable, in words (lib/signupSource.js).
  const found = ({ signup_source, heard_from, heard_detail, ...p }) => ({ ...p, cameFrom: cameFromText(signup_source), heard: heardText(heard_from, heard_detail) });
  return { waiting: waiting.rows.map(found), declined: declined.rows.map(found), people: people.rows.map(found), approved: total.rows[0].n, invites: invites.rows };
}

export async function waitingCount(env = process.env) {
  const { rows: [r] } = await query(`SELECT COUNT(*)::int AS n FROM users WHERE access_status = 'pending' ${emailConfig(env).verification === 'required' ? 'AND email_verified_at IS NOT NULL' : ''}`);
  return r.n;
}

/** Lets a person in. Told by email, once. */
export async function approve(userId, by, env = process.env) {
  const { rows: [u] } = await query(
    `UPDATE users SET access_status = 'approved', access_decided_at = NOW(), access_decided_by = $2
     WHERE id = $1 AND access_status <> 'approved' AND ($3 OR email_verified_at IS NOT NULL) RETURNING id, email`, [userId, by, emailConfig(env).verification !== 'required']);
  if (!u) throw fail('This person is not waiting any more', 'NOT_WAITING');
  const mail = await deps.sendEmail('access-granted', u.email, { url: emailConfig(env).dashboardUrl });
  return { email: u.email, emailed: mail.ok };
}

/** Refuses a request, or takes access away. At once: every session, key and connected app of theirs is refused from here on. */
export async function decline(userId, by, env = process.env) {
  return withTransaction(async (client) => {
    const { rows: [u] } = await client.query(`SELECT u.id, u.email, u.access_status, ${STAFF} AS staff FROM users u WHERE u.id = $1 FOR UPDATE OF u`, [userId, staffEmails(env)]);
    if (!u) throw fail('There is no such person', 'NOT_FOUND');
    if (u.staff || u.id === by) throw fail('Somebody who can open the admin page always has access. Remove them there first.', 'STAFF');
    await client.query(`UPDATE users SET access_status = 'declined', access_decided_at = NOW(), access_decided_by = $2 WHERE id = $1`, [u.id, by]);
    await client.query('DELETE FROM access_invites WHERE email = $1', [clean(u.email)]);
    return { email: u.email, was: u.access_status };
  });
}

/** Invites an address: it is let in as soon as its owner has an account and has confirmed it. */
export async function invite(email, by, env = process.env) {
  const to = clean(email);
  if (!isEmailAddress(to)) throw fail('Enter a full email address', 'BAD_INPUT');
  const { rows: [u] } = await query('SELECT id, access_status, email_verified_at IS NOT NULL AS verified FROM users WHERE LOWER(email) = $1', [to]);
  if (u?.access_status === 'approved') throw fail('That person already has access', 'ALREADY');
  if (u?.verified) return { email: to, approved: true, ...(await approve(u.id, by, env)) };
  if (u) await query(`UPDATE users SET access_status = 'pending' WHERE id = $1 AND access_status = 'declined'`, [u.id]);
  await query('INSERT INTO access_invites (email, invited_by) VALUES ($1, $2) ON CONFLICT (email) DO UPDATE SET invited_by = $2, created_at = NOW()', [to, by]);
  const mail = await deps.sendEmail('access-invite', to, { url: `${emailConfig(env).dashboardUrl}/signup?email=${encodeURIComponent(to)}` });
  return { email: to, approved: false, emailed: mail.ok };
}

export async function withdrawInvite(email) {
  const { rowCount } = await query('DELETE FROM access_invites WHERE email = $1', [clean(email)]);
  if (!rowCount) throw fail('That address is not on the list', 'NOT_FOUND');
}

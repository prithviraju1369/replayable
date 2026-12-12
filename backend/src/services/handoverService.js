// What one run hands to the next (helpers and batch order, part 2, owner 2026-12-12): the
// values it remembered and the tested site's cookies and stored values (runner
// engine/handover.js takes them, for the tested sites only). It is a sign-in, so:
//   - kept encrypted (lib/crypto.js), never shown on a page or returned by the API;
//   - written only by the worker doing the run (fenced, routes/runs.js), and only for a run
//     that was asked to hand on (`runs.hand_on`);
//   - given only to a run of the same organization that names it (`runs.handover_from`),
//     inside the job the worker leases, never stored in the job;
//   - removed after a day at most (sweep), sooner when its batch ends (part 3).
import { query } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';

export const HANDOVER_MAX_BYTES = 1_000_000;
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const str = (v, n) => typeof v === 'string' && v.length <= n;

/** The handover as the runner sent it, checked and cut to its known shape; null when it is not one. */
export function cleanHandover(h) {
  if (!h || typeof h !== 'object' || Array.isArray(h)) return null;
  const values = {};
  for (const [k, v] of Object.entries(h.values && typeof h.values === 'object' ? h.values : {})) if (NAME.test(k) && str(v, 10_000)) values[k] = v;
  if (Object.keys(values).length > 100) return null;
  const cookies = (Array.isArray(h.cookies) ? h.cookies : []).filter(c => c && str(c.name, 4096) && str(c.value, 8192) && str(c.domain, 255) && str(c.path ?? '/', 1024)).slice(0, 300)
    .map(c => ({ name: c.name, value: c.value, domain: c.domain, path: c.path ?? '/', expires: typeof c.expires === 'number' ? c.expires : -1, httpOnly: c.httpOnly === true, secure: c.secure === true, sameSite: ['Strict', 'Lax', 'None'].includes(c.sameSite) ? c.sameSite : 'Lax' }));
  const origins = (Array.isArray(h.origins) ? h.origins : []).filter(o => o && str(o.origin, 2048) && /^https?:\/\//.test(o.origin)).slice(0, 20)
    .map(o => ({ origin: o.origin, localStorage: (Array.isArray(o.localStorage) ? o.localStorage : []).filter(i => i && str(i.name, 1024) && str(i.value, 100_000)).slice(0, 300).map(i => ({ name: i.name, value: i.value })) }));
  // The page the run ended on: the next test opens it first when it does not start with "Go to".
  const url = str(h.url, 2048) && /^https?:\/\//.test(h.url) ? h.url : null;
  return { values, cookies, origins, ...(url ? { url } : {}) };
}

/** Kept for run `runId` (sent by its worker). Refused when the run was not asked to hand on. */
export async function saveHandover(runId, raw) {
  const { rows: [run] } = await query('SELECT r.hand_on, p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1', [runId]);
  if (!run) throw Object.assign(new Error('Run not found'), { status: 404 });
  if (!run.hand_on) throw Object.assign(new Error('This run was not asked to hand anything on'), { status: 409, code: 'NOT_HANDING_ON' });
  const clean = cleanHandover(raw);
  if (!clean) throw Object.assign(new Error('handover is not one'), { status: 400 });
  const text = JSON.stringify(clean);
  if (Buffer.byteLength(text) > HANDOVER_MAX_BYTES) throw Object.assign(new Error('What the run hands on is larger than 1 MB'), { status: 413 });
  await query(`INSERT INTO run_handovers (run_id, org_id, data_encrypted) VALUES ($1, $2, $3)
               ON CONFLICT (run_id) DO UPDATE SET data_encrypted = EXCLUDED.data_encrypted, created_at = NOW(), expires_at = NOW() + INTERVAL '1 day'`, [runId, run.org_id, encrypt(text)]);
  return { values: Object.keys(clean.values).length, cookies: clean.cookies.length, origins: clean.origins.length };
}

/** What run `runId` starts from: the handover of the run it names, of the same organization,
 * that passed and has not expired. null when there is none. */
export async function handoverFor(runId) {
  const { rows: [h] } = await query(
    `SELECT h.data_encrypted FROM runs r
       JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id
       JOIN runs src ON src.id = r.handover_from AND src.status = 'completed'
       JOIN run_handovers h ON h.run_id = src.id AND h.org_id = p.org_id AND h.expires_at > NOW()
      WHERE r.id = $1`, [runId]);
  if (!h) return null;
  try { return JSON.parse(decrypt(h.data_encrypted)); } catch { return null; }
}

/** Does run `runId` have a handover kept (without reading it)? */
export async function hasHandover(runId) {
  const { rows } = await query('SELECT 1 FROM run_handovers WHERE run_id = $1 AND expires_at > NOW()', [runId]);
  return rows.length > 0;
}

export async function removeHandovers(runIds) {
  if (!runIds?.length) return 0;
  const { rowCount } = await query('DELETE FROM run_handovers WHERE run_id = ANY($1::uuid[])', [runIds]);
  return rowCount;
}

export async function removeExpiredHandovers() {
  const { rowCount } = await query('DELETE FROM run_handovers WHERE expires_at <= NOW()');
  return rowCount;
}

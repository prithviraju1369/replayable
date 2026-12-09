// Secrets a recording typed (passwords, card numbers, one-time codes). The step stores a
// {{NAME}} placeholder; the value is kept encrypted on the session and only ever leaves
// the backend inside a run's variables. See migration 037.
import { query } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';

const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
export const PLACEHOLDER = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/;

export function cleanName(name, fallback = 'PASSWORD') {
  const n = String(name || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'S_$1').slice(0, 48);
  return NAME.test(n) ? n : fallback;
}

// Pure. Which name a newly recorded secret gets, given what the session already holds
// (`existing`: name → plaintext). The same value keeps its name (typing the same password
// on two pages is one secret); a different value under a taken name gets NAME_2, NAME_3…
export function assignName(wanted, value, existing) {
  for (const [name, v] of Object.entries(existing)) if (v === value) return name;
  const base = cleanName(wanted);
  if (!(base in existing)) return base;
  for (let i = 2; i < 100; i++) if (!(`${base}_${i}` in existing)) return `${base}_${i}`;
  return `${base}_${Date.now()}`;
}

function decryptMap(stored, { strict = false } = {}) {
  const out = {}, failed = [];
  for (const [name, cipher] of Object.entries(stored || {})) {
    try { out[name] = decrypt(cipher); } catch (err) { failed.push(name); if (strict) throw err; }
  }
  return { values: out, failed };
}

const run = (client) => (client ? client.query.bind(client) : query);

export async function secretNames(sessionId, client = null) {
  const { rows } = await run(client)('SELECT secrets_encrypted FROM sessions WHERE id = $1', [sessionId]);
  return Object.keys(rows[0]?.secrets_encrypted || {}).sort();
}

// name → plaintext, for a run. `failed` lists names that could not be decrypted.
export async function resolveSecrets(sessionId, client = null) {
  const { rows } = await run(client)('SELECT secrets_encrypted FROM sessions WHERE id = $1', [sessionId]);
  return decryptMap(rows[0]?.secrets_encrypted);
}

export async function setSecret(sessionId, name, value, client = null) {
  const n = cleanName(name, null);
  if (!n) throw Object.assign(new Error('Secret names are letters, digits and underscores'), { code: 'BAD_INPUT' });
  if (value == null || String(value) === '') throw Object.assign(new Error('A secret needs a value'), { code: 'BAD_INPUT' });
  await run(client)(`UPDATE sessions SET secrets_encrypted = secrets_encrypted || jsonb_build_object($2::text, $3::text) WHERE id = $1`, [sessionId, n, encrypt(String(value))]);
  return n;
}

export async function removeSecret(sessionId, name, client = null) {
  await run(client)('UPDATE sessions SET secrets_encrypted = secrets_encrypted - $2::text WHERE id = $1', [sessionId, name]);
}

// A test's recorded secrets may be replayed in the browser of the person who recorded it
// (sessions.created_by, lib/browserRunSecrets.js). That holds only while every secret on
// the test was typed by that person: when somebody else (or a key) adds or replaces one,
// the test stops having a recorder and its secrets are for owners and admins only.
export async function keepRecorder(sessionId, actorUserId, client = null) {
  await run(client)('UPDATE sessions SET created_by = NULL WHERE id = $1 AND created_by IS NOT NULL AND created_by::text IS DISTINCT FROM $2', [sessionId, actorUserId ? String(actorUserId) : null]);
}

// Called while steps are stored: every action that carries `secretValue` has its value
// replaced by a placeholder and the secret put on the session. Mutates the actions (the
// plaintext never reaches the insert) and returns how many secrets were taken.
export async function takeSecretsFromActions(sessionId, actions, client) {
  const carrying = actions.filter(a => a && a.secretValue != null && String(a.secretValue) !== '');
  for (const a of actions) if (a && 'secretValue' in a && !carrying.includes(a)) delete a.secretValue;
  if (carrying.length === 0) return 0;
  const { rows } = await client.query('SELECT secrets_encrypted FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
  const { values: existing } = decryptMap(rows[0]?.secrets_encrypted);
  const add = {};
  for (const a of carrying) {
    const wanted = (String(a.value || '').match(PLACEHOLDER) || [])[1] || a.secretName || 'PASSWORD';
    const value = String(a.secretValue);
    const name = assignName(wanted, value, { ...existing, ...add });
    if (!(name in existing)) add[name] = value;
    a.value = `{{${name}}}`;
    delete a.secretValue; delete a.secretName;
  }
  const enc = Object.fromEntries(Object.entries(add).map(([k, v]) => [k, encrypt(v)]));
  if (Object.keys(enc).length) await client.query('UPDATE sessions SET secrets_encrypted = secrets_encrypted || $2::jsonb WHERE id = $1', [sessionId, JSON.stringify(enc)]);
  return carrying.length;
}

// One recorded value of another test, put on this one as it is stored (never read here).
// Whose value it is comes with it: the person who typed it there may still replay this test
// in their own browser, nobody else may because of it. The one who asked for the copy has
// not typed it, so a test of theirs that holds somebody else's value has no recorder.
export async function copySecret(fromSessionId, toSessionId, name, client = null) {
  const { rowCount } = await run(client)(
    `UPDATE sessions t SET secrets_encrypted = t.secrets_encrypted || jsonb_build_object($3::text, s.secrets_encrypted->$3::text),
            created_by = CASE WHEN s.created_by IS NOT NULL AND s.created_by IS NOT DISTINCT FROM t.created_by THEN t.created_by ELSE NULL END
       FROM sessions s WHERE s.id = $1 AND t.id = $2 AND s.secrets_encrypted ? $3::text`, [fromSessionId, toSessionId, name]);
  return rowCount > 0;
}

// A session made from others (copy, split, merge, dataset generation) keeps the secrets
// its steps refer to. What the target already has is not overwritten.
export async function copySecrets(fromSessionIds, toSessionId, client = null) {
  const ids = [].concat(fromSessionIds).filter(Boolean);
  if (ids.length === 0) return;
  // Whose secrets the new test holds (decided before they are copied, so "the target had
  // its own" is still readable): the recorder of the sources when every source that has
  // secrets was recorded by the same known person and the target holds nothing from
  // anybody else; otherwise nobody (owners and admins only). Never the person who made the
  // copy: copying a colleague's test must not make its password readable.
  await run(client)(
    `UPDATE sessions t SET created_by = CASE
        WHEN src.n = 0 THEN t.created_by
        WHEN src.unknown = 0 AND src.people = 1
             AND (t.created_by::text = src.person OR (t.created_by IS NULL AND t.secrets_encrypted = '{}'::jsonb))
          THEN src.person::uuid
        ELSE NULL END
     FROM (SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE s.created_by IS NULL) AS unknown,
                  COUNT(DISTINCT s.created_by) AS people, MIN(s.created_by::text) AS person
             FROM sessions s WHERE s.id = ANY($1::uuid[]) AND s.secrets_encrypted <> '{}'::jsonb) src
     WHERE t.id = $2`, [ids, toSessionId]);
  await run(client)(
    `UPDATE sessions t SET secrets_encrypted = COALESCE((
        SELECT jsonb_object_agg(e.key, e.value) FROM sessions s, jsonb_each(s.secrets_encrypted) e WHERE s.id = ANY($1::uuid[])
      ), '{}'::jsonb) || t.secrets_encrypted
     WHERE t.id = $2`, [ids, toSessionId]);
}

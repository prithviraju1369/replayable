// One-off: recordings made before recorded secrets existed keep passwords as the plain
// value of their steps. This moves each one onto its session (encrypted) and leaves a
// {{NAME}} placeholder in the step, in the copies kept with past run results, and removes
// the secrets finished jobs still carry. Safe to run again. --dry-run only counts.
//   npm run redact:secrets -w @replayable/backend -- --dry-run
import { query, withTransaction, closePool } from '../db/connection.js';
import { encrypt, decrypt } from '../lib/crypto.js';
import { assignName } from '../services/sessionSecrets.js';

const dryRun = process.argv.includes('--dry-run');
const PLACEHOLDER = /\{\{\s*[A-Za-z_][A-Za-z0-9_]*\s*\}\}/;

const { rows: candidates } = await query(
  `SELECT a.id, a.session_id, a.action_type, a.value FROM actions a
   WHERE a.input_type = 'password' AND a.action_type IN ('fill', 'click') AND a.value IS NOT NULL AND a.value <> ''
   ORDER BY a.session_id, a.sequence`);
const todo = candidates.filter(a => !PLACEHOLDER.test(a.value));
const bySession = new Map();
for (const a of todo) { if (!bySession.has(a.session_id)) bySession.set(a.session_id, []); bySession.get(a.session_id).push(a); }

let steps = 0, secrets = 0, snapshots = 0;
for (const [sessionId, actions] of bySession) {
  await withTransaction(async (client) => {
    const { rows: [s] } = await client.query('SELECT secrets_encrypted FROM sessions WHERE id = $1 FOR UPDATE', [sessionId]);
    const existing = {};
    for (const [k, v] of Object.entries(s?.secrets_encrypted || {})) { try { existing[k] = decrypt(v); } catch { /* unreadable: keep the name taken */ existing[k] = Symbol('unreadable'); } }
    const add = {};
    for (const a of actions) {
      const name = assignName('PASSWORD', a.value, { ...existing, ...add });
      if (!(name in existing) && !(name in add)) { add[name] = a.value; secrets++; }
      steps++;
      if (dryRun) continue;
      await client.query('UPDATE actions SET value = $2 WHERE id = $1', [a.id, `{{${name}}}`]);
      const r = await client.query(`UPDATE run_results SET action_snapshot = jsonb_set(action_snapshot, '{value}', to_jsonb($2::text)) WHERE action_id = $1 AND action_snapshot ? 'value'`, [a.id, `{{${name}}}`]);
      snapshots += r.rowCount;
    }
    if (!dryRun && Object.keys(add).length) {
      const enc = Object.fromEntries(Object.entries(add).map(([k, v]) => [k, encrypt(v)]));
      await client.query('UPDATE sessions SET secrets_encrypted = secrets_encrypted || $2::jsonb WHERE id = $1', [sessionId, JSON.stringify(enc)]);
    }
  });
}

// Results whose step was deleted since: the snapshot is all that is left of it.
const orphanSql = `FROM run_results WHERE action_id IS NULL AND action_snapshot->>'input_type' = 'password' AND COALESCE(action_snapshot->>'value', '') <> '' AND action_snapshot->>'value' !~ '\\{\\{'`;
const { rows: [{ n: orphans }] } = await query(`SELECT COUNT(*)::int AS n ${orphanSql}`);
if (!dryRun && orphans) await query(`UPDATE run_results SET action_snapshot = jsonb_set(action_snapshot, '{value}', '"{{PASSWORD}}"') WHERE id IN (SELECT id ${orphanSql})`);

// Finished jobs: the queue row kept decrypted variables, basic-auth, headers and the steps.
const jobSql = `FROM jobs WHERE status IN ('completed', 'failed') AND (payload ?| ARRAY['variables','basicAuth','requestHeaders','figmaConfig','proxy','actions'])`;
const { rows: [{ n: jobs }] } = await query(`SELECT COUNT(*)::int AS n ${jobSql}`);
if (!dryRun && jobs) await query(`UPDATE jobs SET payload = payload - ARRAY['variables','basicAuth','requestHeaders','figmaConfig','proxy','actions'] WHERE id IN (SELECT id ${jobSql})`);

console.log(JSON.stringify({ dryRun, sessions: bySession.size, steps, secretsStored: secrets, pastResultCopies: dryRun ? '(not counted in a dry run)' : snapshots, resultsOfDeletedSteps: orphans, finishedJobsScrubbed: jobs }, null, 2));
await closePool?.();

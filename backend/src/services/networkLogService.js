// The network log of a run (migration 050). The runner builds and scrubs it
// (runner/src/engine/networkInspector.js); what arrives here is still checked field by
// field and bounded, since any worker key of the organization can call the route.
import zlib from 'node:zlib';
import { query } from '../db/connection.js';
import { isS3Configured, putObject, getObject } from './storageService.js';

export const deps = {
  isS3Configured: () => isS3Configured(), putObject: (...a) => putObject(...a), getObject: (...a) => getObject(...a),
  // Counted as storage the organization keeps (usageService.keepForRun, migration 084).
  keepForRun: (...a) => import('./usageService.js').then(m => m.keepForRun(...a)),
};
export const storageKeyFor = (runId) => `network-logs/${runId}.json.gz`;

export const MAX_ENTRIES = 2500;
const MAX_BODY = 32 * 1024;
const MAX_URL = 4200;
const MAX_HEADERS = 80;
const MAX_TOTAL_BYTES = 8 * 1024 * 1024;

// Postgres cannot store two things a response body may hold: the NUL character and half
// of a surrogate pair (jsonb answers "unsupported Unicode escape sequence" and the whole
// log is lost, as it was for the first runs on production). Both are removed or replaced.
export function storable(s) {
  const whole = typeof s.toWellFormed === 'function' ? s.toWellFormed() : s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  return whole.replace(/\u0000/g, '');
}
const str = (v, max) => (typeof v === 'string' ? storable(v.slice(0, max)) : null);
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function headers(input) {
  const out = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [name, value] of Object.entries(input).slice(0, MAX_HEADERS)) {
    if (typeof name !== 'string' || name.length > 200) continue;
    out[storable(name)] = storable(String(value ?? '').slice(0, 2100));
  }
  return out;
}

function entry(e) {
  if (!e || typeof e !== 'object' || typeof e.url !== 'string') return null;
  const out = {
    ts: num(e.ts), step: Number.isInteger(e.step) ? e.step : null,
    method: str(e.method, 16) || 'GET', url: str(e.url, MAX_URL), type: str(e.type, 24) || 'other',
    status: Number.isInteger(e.status) ? e.status : null, duration: num(e.duration),
    requestHeaders: headers(e.requestHeaders), responseHeaders: headers(e.responseHeaders),
  };
  for (const k of ['finalUrl', 'redirectedFrom']) if (typeof e[k] === 'string') out[k] = str(e[k], MAX_URL);
  if (typeof e.error === 'string') out.error = str(e.error, 300);
  if (e.direction === 'sent' || e.direction === 'received') out.direction = e.direction;
  for (const k of ['requestBody', 'responseBody']) if (typeof e[k] === 'string') out[k] = str(e[k], MAX_BODY);
  for (const k of ['requestBodyTruncated', 'responseBodyTruncated', 'bodyOmitted']) if (e[k] === true) out[k] = true;
  return out;
}

// Pure. Null when there is nothing usable.
export function sanitizeNetworkLog(input) {
  if (!input || typeof input !== 'object' || !Array.isArray(input.entries)) return null;
  const entries = input.entries.slice(0, MAX_ENTRIES).map(entry).filter(Boolean);
  if (!entries.length) return null;
  const cut = Math.max(0, input.entries.length - MAX_ENTRIES);
  return {
    version: 1,
    startedAt: num(input.startedAt),
    entries,
    dropped: (Number.isInteger(input.dropped) && input.dropped > 0 ? input.dropped : 0) + cut,
    bodiesOmitted: Number.isInteger(input.bodiesOmitted) && input.bodiesOmitted > 0 ? input.bodiesOmitted : 0,
  };
}

export async function saveNetworkLog(runId, input) {
  const log = sanitizeNetworkLog(input);
  if (!log) throw Object.assign(new Error('The network log has no entries'), { status: 400 });
  const json = JSON.stringify(log);
  if (Buffer.byteLength(json) > MAX_TOTAL_BYTES) throw Object.assign(new Error('The network log is too large'), { status: 413 });
  // Where object storage is configured the log lives there, compressed (about a third of
  // its size), and the row only points at it; otherwise it stays in the database.
  let stored = json, key = null;
  // What the log occupies where it is kept: the compressed object, or the text in the database.
  let storedBytes = Buffer.byteLength(json);
  if (deps.isS3Configured()) {
    const exists = await query('SELECT 1 FROM runs WHERE id = $1', [runId]);
    if (!exists.rowCount) throw Object.assign(new Error('Run not found'), { status: 404 });
    // If object storage refuses (a permission, an outage), the log is kept in the database
    // as before: evidence is never lost over where it is stored.
    try {
      const packed = zlib.gzipSync(Buffer.from(json));
      await deps.putObject(storageKeyFor(runId), packed, 'application/gzip');
      key = storageKeyFor(runId); stored = null; storedBytes = packed.length;
    } catch (err) {
      console.error(`network log of run ${runId} kept in the database, object storage refused it: ${err.message}`);
    }
  }
  const { rowCount } = await query(
    `INSERT INTO run_network_logs (run_id, log, entry_count, storage_key, bytes, stored_bytes)
     SELECT r.id, $2::jsonb, $3, $4, $5, $6 FROM runs r WHERE r.id = $1
     ON CONFLICT (run_id) DO UPDATE SET log = EXCLUDED.log, entry_count = EXCLUDED.entry_count, storage_key = EXCLUDED.storage_key, bytes = EXCLUDED.bytes, stored_bytes = EXCLUDED.stored_bytes, created_at = NOW()`,
    [runId, stored, log.entries.length, key, Buffer.byteLength(json), storedBytes]
  );
  if (!rowCount) throw Object.assign(new Error('Run not found'), { status: 404 });
  // The log counts toward the organization's storage like its pictures do. A later
  // attempt's log replaces the earlier one's size. Never a reason to lose the log.
  await deps.keepForRun(runId, { networkLogBytes: storedBytes }).catch(err => console.error(`storage of the network log of run ${runId} not recorded: ${err.message}`));
  return { entries: log.entries.length };
}

export async function getNetworkLog(runId) {
  const { rows } = await query('SELECT log, storage_key, created_at FROM run_network_logs WHERE run_id = $1', [runId]);
  if (!rows[0]) return null;
  let log = rows[0].log;
  if (!log && rows[0].storage_key) {
    // Never a key from anywhere but our own naming, whatever the row says.
    if (rows[0].storage_key !== storageKeyFor(runId)) return null;
    try { log = JSON.parse(zlib.gunzipSync(await deps.getObject(rows[0].storage_key)).toString('utf8')); }
    catch { return null; }   // the object is gone (expired, removed): the run simply has no log
  }
  return log ? { ...log, savedAt: rows[0].created_at } : null;
}

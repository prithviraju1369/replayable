// The accepted look of a "Looks the same as last time" step, and the pictures runs offer
// (migration 105 has the two tables in words). A picture is a PNG; its size is read from
// its own header here, never taken on a caller's word.
import { query } from '../db/connection.js';
import * as usageService from './usageService.js';

export const LOOK_MAX_BYTES = 2 * 1024 * 1024;
// A picture's size in pixels is bounded as well as its size in bytes: a small file can
// claim (and inflate to) an enormous picture, and the next run's worker has to decode the
// accepted one to compare with it. On the shared cloud runner that would be every
// customer's problem. 10 million pixels is above a whole 4K window.
export const LOOK_MAX_PIXELS = 10_000_000;
// What keeps the store from growing without end at a worker's word: a step has accepted
// pictures for at most this many places, and an organization keeps at most this much of
// them in all. (Device profiles × engines × kinds of computer × window or not: a wide
// matrix on the cloud and two kinds of computer stays well under 40.)
export const LOOK_MAX_PLACES = 40;
export const LOOK_ORG_MAX_BYTES = 300 * 1024 * 1024;
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// The places a worker can name (runner looksSame.js `lookPlace`): never a free word.
const ENGINES = new Set(['chromium', 'firefox', 'webkit', 'chrome', 'edge', 'safari', 'opera', 'samsung', 'android', 'ios']);
const PLATFORMS = new Set(['linux', 'darwin', 'win32']);
const GRID_PLATFORM = /^browserstack(-[a-z0-9.]{1,12}){0,4}$/;

const refuse = (status, code, message) => Object.assign(new Error(message), { status, code });

// A PNG's own word on its size, or the refusal: not a PNG, too large, no size.
export function readPng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24 || !buffer.subarray(0, 8).equals(PNG) || buffer.toString('latin1', 12, 16) !== 'IHDR') throw refuse(400, 'NOT_A_PICTURE', 'The picture is not a PNG');
  if (buffer.length > LOOK_MAX_BYTES) throw refuse(413, 'PICTURE_TOO_LARGE', 'The picture is larger than 2 MB: compare a part of the page instead of all of it');
  const width = buffer.readUInt32BE(16), height = buffer.readUInt32BE(20);
  if (!(width > 0 && height > 0)) throw refuse(400, 'NOT_A_PICTURE', 'The picture has no size');
  if (width * height > LOOK_MAX_PIXELS) throw refuse(413, 'PICTURE_TOO_LARGE', 'The picture has more than 10 million pixels: compare a part of the page instead of all of it');
  // Interlaced pictures are refused: no browser's screenshot is one, and the library that
  // decodes them does not bound what an interlaced file inflates to. So are more than 8
  // bits a channel: twice the memory to decode, and no browser's screenshot either.
  if (buffer[28] !== 0) throw refuse(400, 'NOT_A_PICTURE', 'The picture is an interlaced PNG, which is not accepted');
  if (buffer[24] > 8) throw refuse(400, 'NOT_A_PICTURE', 'The picture has more than 8 bits a channel, which is not accepted');
  return { width, height };
}
// Where a picture was taken: the run's device (the platform's own word, from the run), and
// what the worker names: the engine, the kind of computer, and whether the browser had a
// window. Each from a fixed list (they are part of a key, and every new combination is a
// new accepted picture); anything else counts as the plain default.
export function whereOf({ device, engine, platform, headed } = {}) {
  const lower = (v) => (typeof v === 'string' ? v.toLowerCase() : '');
  return {
    device: /^[a-z0-9][a-z0-9_.-]{0,39}$/.test(lower(device)) ? lower(device) : 'desktop',
    engine: ENGINES.has(lower(engine)) ? lower(engine) : 'chromium',
    platform: PLATFORMS.has(lower(platform)) || GRID_PLATFORM.test(lower(platform)) ? lower(platform) : 'linux',
    headed: headed === true || headed === 'true' || headed === '1',
  };
}

// Is this step one that THIS job of the run holds, and (when a number is given) at that
// number? A worker reads and hands in pictures only for those: so a run has at most one
// picture per "Looks the same" step it really has, and never one for another test's step.
export async function stepOfJob(runId, jobId, actionId, sequence = null) {
  const { rows } = await query(
    `SELECT EXISTS (
       SELECT 1 FROM jobs j CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j.payload->'actions') = 'array' THEN j.payload->'actions' ELSE '[]'::jsonb END) e
        WHERE j.id::text = $2 AND j.run_id = $1 AND e->>'id' = $3 AND e->>'action_type' = 'assert-looks-same'
          AND ($4::int IS NULL OR e->>'sequence' = $4::int::text)
     ) AS mine`, [runId, String(jobId), String(actionId), sequence == null ? null : Number(sequence)]);
  return rows[0]?.mine === true;
}
// The step as THIS job holds it at that number (what the run pictured), or null.
async function stepOfJobAt(runId, jobId, actionId, sequence) {
  const { rows } = await query(
    `SELECT e->>'value' AS value, e->>'locator_value_1' AS locator_value_1, e->'code' AS code
       FROM jobs j CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(j.payload->'actions') = 'array' THEN j.payload->'actions' ELSE '[]'::jsonb END) e
      WHERE j.id::text = $2 AND j.run_id = $1 AND e->>'id' = $3 AND e->>'action_type' = 'assert-looks-same' AND e->>'sequence' = $4::int::text
      LIMIT 1`, [runId, String(jobId), String(actionId), Number(sequence)]);
  return rows[0] || null;
}
// Is the picture of this step the whole page, top to bottom (runner looksSame.js takeLook: `whole`
// on a step that names no element)? Such a picture counts toward what the
// workspace keeps (usageService.storedBytes).
export function wholePicture(step) {
  if (!step || step.locator_value_1 || (step.code && typeof step.code === 'object' && step.code.locator)) return false;
  let spec = {};
  try { spec = JSON.parse(step.value || '{}') || {}; } catch { return false; }
  return !!spec && spec.whole === true;
}
async function orgOfRun(runId) {
  const { rows } = await query('SELECT p.org_id FROM runs r JOIN sessions s ON s.id = r.session_id JOIN projects p ON p.id = s.project_id WHERE r.id = $1', [runId]);
  return rows[0]?.org_id || null;
}
export const WHOLE_NOT_KEPT = "This server is not keeping new pictures of the whole page right now, so this one is not kept";
async function deviceOfRun(runId) {
  const { rows } = await query('SELECT device_profile FROM runs WHERE id = $1', [runId]);
  return rows[0]?.device_profile || 'desktop';
}
// How much the step's organization keeps in accepted pictures, and for how many places
// this step has one.
async function keptFor(actionId) {
  const { rows } = await query(
    `SELECT (SELECT COUNT(*)::int FROM step_looks WHERE action_id = $1) AS places,
            (SELECT COALESCE(SUM(l.bytes), 0)::bigint FROM step_looks l JOIN actions a ON a.id = l.action_id JOIN sessions s ON s.id = a.session_id JOIN projects p ON p.id = s.project_id
              WHERE p.org_id = (SELECT p2.org_id FROM actions a2 JOIN sessions s2 ON s2.id = a2.session_id JOIN projects p2 ON p2.id = s2.project_id WHERE a2.id = $1)) AS org_bytes`, [actionId]);
  return { places: rows[0]?.places || 0, orgBytes: Number(rows[0]?.org_bytes || 0) };
}

// The accepted look for a step where this run takes its pictures, or null.
export async function acceptedLook(runId, jobId, actionId, { engine, platform, headed } = {}) {
  if (!(await stepOfJob(runId, jobId, actionId))) throw refuse(404, 'NOT_THIS_RUNS_STEP', 'That step is not one of this run');
  const where = whereOf({ device: await deviceOfRun(runId), engine, platform, headed });
  const { rows } = await query(
    'SELECT width, height, image FROM step_looks WHERE action_id = $1 AND device = $2 AND engine = $3 AND platform = $4 AND headed = $5',
    [actionId, where.device, where.engine, where.platform, where.headed]);
  return rows[0] ? { width: rows[0].width, height: rows[0].height, image: rows[0].image } : null;
}

// A run hands in the picture it took. With no accepted look yet it becomes the accepted
// one (`first: true`); otherwise it is kept as this run's offer, for the run's page and
// for a person to accept.
export async function offerLook(runId, jobId, actionId, sequence, image, { engine, platform, headed } = {}) {
  if (!validSequence(sequence)) throw refuse(400, 'BAD_INPUT', 'sequence is required');
  const step = await stepOfJobAt(runId, jobId, actionId, sequence);
  if (!step) throw refuse(404, 'NOT_THIS_RUNS_STEP', 'That step is not one of this run');
  const { width, height } = readPng(image);
  // A picture of the whole page counts toward the plan's storage: none is kept while it is full
  // (the engine then says the step was not compared, and never fails it for that).
  const whole = wholePicture(step);
  const orgId = whole ? await orgOfRun(runId) : null;
  if (whole && await usageService.storageFull(orgId)) throw refuse(402, usageService.STORAGE_FULL, WHOLE_NOT_KEPT);
  const where = whereOf({ device: await deviceOfRun(runId), engine, platform, headed });
  const has = await query('SELECT 1 FROM step_looks WHERE action_id = $1 AND device = $2 AND engine = $3 AND platform = $4 AND headed = $5', [actionId, where.device, where.engine, where.platform, where.headed]);
  let first = false;
  if (!has.rows[0]) {
    // A first picture for this place: only while the step and the organization have room.
    const kept = await keptFor(actionId);
    if (kept.places >= LOOK_MAX_PLACES) throw refuse(409, 'TOO_MANY_PLACES', `This step already has accepted pictures for ${LOOK_MAX_PLACES} places (devices, browsers, kinds of computer), which is the most a step keeps`);
    if (kept.orgBytes + image.length > LOOK_ORG_MAX_BYTES) throw refuse(409, 'LOOKS_FULL', 'This workspace already keeps 300 MB of accepted pictures, which is the most it can: compare parts of pages instead of whole pages, or remove steps that are no longer needed');
    const made = await query(
      `INSERT INTO step_looks (action_id, device, engine, platform, headed, width, height, bytes, image, from_run_id, whole)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) ON CONFLICT (action_id, device, engine, platform, headed) DO NOTHING RETURNING id`,
      [actionId, where.device, where.engine, where.platform, where.headed, width, height, image.length, image, runId, whole]);
    first = made.rows.length === 1;
  }
  await query(
    `INSERT INTO run_look_offers (run_id, sequence, action_id, device, engine, platform, headed, width, height, bytes, image, whole)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     ON CONFLICT (run_id, sequence) DO UPDATE SET action_id = EXCLUDED.action_id, device = EXCLUDED.device, engine = EXCLUDED.engine, platform = EXCLUDED.platform,
       headed = EXCLUDED.headed, width = EXCLUDED.width, height = EXCLUDED.height, bytes = EXCLUDED.bytes, image = EXCLUDED.image, whole = EXCLUDED.whole, created_at = NOW()`,
    [runId, Number(sequence), actionId, where.device, where.engine, where.platform, where.headed, width, height, image.length, image, whole]);
  // The first picture of a place is kept twice (accepted, and this run's) and counted once.
  if (whole) await usageService.keptWholePage(orgId, image.length);
  return { first, width, height };
}
// A step's number in a run: a whole number from 1, as far as a run can be long.
export const validSequence = (n) => /^[0-9]{1,6}$/.test(String(n)) && Number(n) >= 1;

// For the run's page: the accepted look and what this run took, for one step of the run.
export async function looksOfStep(runId, sequence) {
  if (!validSequence(sequence)) throw refuse(400, 'BAD_INPUT', 'That is not a step number');
  const { rows } = await query(
    `SELECT o.action_id, o.device, o.engine, o.platform, o.headed, o.width, o.height, o.image, o.created_at,
            l.width AS a_width, l.height AS a_height, l.image AS a_image, l.created_at AS a_at, l.from_run_id
       FROM run_look_offers o
       LEFT JOIN step_looks l ON l.action_id = o.action_id AND l.device = o.device AND l.engine = o.engine AND l.platform = o.platform AND l.headed = o.headed
      WHERE o.run_id = $1 AND o.sequence = $2`, [runId, Number(sequence)]);
  const r = rows[0];
  if (!r) return null;
  const url = (image) => `data:image/png;base64,${image.toString('base64')}`;
  return {
    where: { device: r.device, engine: r.engine, platform: r.platform, headed: r.headed },
    taken: { width: r.width, height: r.height, at: r.created_at, dataUrl: url(r.image) },
    accepted: r.a_image ? { width: r.a_width, height: r.a_height, at: r.a_at, dataUrl: url(r.a_image), fromThisRun: r.from_run_id === runId } : null,
    // Nothing to accept when what this run took IS the accepted look already.
    same: !!r.a_image && Buffer.compare(r.a_image, r.image) === 0,
  };
}

// What a "Looks the same" step's picture is OF: its element and the parts left out of it.
// null for any other step. When this changes (the step is edited on the test page), the
// accepted pictures no longer show the same thing, so they are forgotten and the next run
// takes a first picture again; how strict the comparison is does not change the picture.
export function subjectOf(action) {
  if (!action || action.action_type !== 'assert-looks-same') return null;
  let spec = {};
  try { spec = JSON.parse(action.value || '{}') || {}; } catch { spec = {}; }
  const ignore = Array.isArray(spec.ignore) ? spec.ignore.filter(s => typeof s === 'string').map(s => s.trim()).filter(Boolean).sort() : [];
  // The page from top to bottom is another picture than the window's (a step from code, runner
  // looksSame.js `whole`); said only when it is, so the subject of every other step stays as it was.
  return JSON.stringify([action.locator_value_1 || '', ignore, ...(spec.whole === true ? ['whole'] : [])]);
}
export async function subjectOfStep(actionId) {
  const { rows } = await query('SELECT action_type, value, locator_value_1 FROM actions WHERE id::text = $1', [String(actionId)]);
  return rows[0] ? subjectOf(rows[0]) : null;
}
// After a step was edited: forgets its accepted pictures when its subject is no longer
// `before`. Returns whether any were forgotten.
export async function forgetWhenSubjectChanged(actionId, before) {
  if (before == null) return false;
  const after = await subjectOfStep(actionId);
  if (after === before) return false;
  const { rowCount } = await query('DELETE FROM step_looks WHERE action_id::text = $1', [String(actionId)]);
  return rowCount > 0;
}

// A person accepts what this run took as the step's look from now on.
export async function acceptLook(runId, sequence, userId = null) {
  if (!validSequence(sequence)) throw refuse(400, 'BAD_INPUT', 'That is not a step number');
  const { rows } = await query(
    `INSERT INTO step_looks (action_id, device, engine, platform, headed, width, height, bytes, image, from_run_id, accepted_by, whole)
     SELECT o.action_id, o.device, o.engine, o.platform, o.headed, o.width, o.height, o.bytes, o.image, o.run_id, $3, o.whole
       FROM run_look_offers o WHERE o.run_id = $1 AND o.sequence = $2 AND o.action_id IS NOT NULL
     ON CONFLICT (action_id, device, engine, platform, headed) DO UPDATE SET width = EXCLUDED.width, height = EXCLUDED.height, bytes = EXCLUDED.bytes, image = EXCLUDED.image,
       from_run_id = EXCLUDED.from_run_id, accepted_by = EXCLUDED.accepted_by, whole = EXCLUDED.whole, created_at = NOW()
     RETURNING action_id, device, engine, platform, headed`, [runId, Number(sequence), userId]);
  if (!rows[0]) throw refuse(404, 'NO_PICTURE', 'This run took no picture for that step');
  return rows[0];
}

// Job queue for run execution. Workers lease the oldest eligible job with
// FOR UPDATE SKIP LOCKED, heartbeat while running, and complete or fail it.
// Leases that expire (worker died) are requeued until max_attempts, then failed.
import { query, withTransaction } from '../db/connection.js';
import { hostedCapParams, hostedCapSql } from '../lib/capabilities.js';
import { OWN_COMPUTER_GRACE_SECONDS, CLOUD_GRACE_SECONDS, FROM_COMPUTER_GRACE_SECONDS, fromComputerOf, fromHoldSeconds, mayTake, testScope } from '../lib/runRoute.js';
import { hashToken, looksLikeApiKey } from '../lib/tokens.js';
import { uploadsScreenshots } from '../lib/evidence.js';
import * as runBatchService from './runBatchService.js';
import * as notificationService from './notificationService.js';

export const LEASE_SECONDS = 120;
export const WORKER_ONLINE_SECONDS = 60;

const JOB_COLS = 'id, org_id, run_id, kind_required, status, payload, worker_id, attempts, max_attempts, leased_at, lease_expires_at, started_at, completed_at, error, created_at, requested_by, own_only, from_worker_id, from_computer, from_hold_until, retries';
const WORKER_COLS = 'id, org_id, kind, name, hostname, version, capabilities, last_seen_at, created_at, user_id, shared, keep_screenshots_local';

export async function registerWorker({ orgId = null, apiKeyId = null, kind, name, hostname = null, version = null, capabilities = {}, workerId = null }) {
  if (!['local', 'desktop', 'ci', 'hosted'].includes(kind)) throw Object.assign(new Error('kind must be local, desktop, ci or hosted'), { code: 'BAD_INPUT' });
  if (!name) throw Object.assign(new Error('name is required'), { code: 'BAD_INPUT' });
  if (workerId) {
    const { rows } = await query(
      `UPDATE workers SET name = $2, hostname = $3, version = $4, capabilities = $5, last_seen_at = NOW(), kind = $6
       WHERE id = $1 AND (org_id IS NOT DISTINCT FROM $7)
       RETURNING ${WORKER_COLS}`,
      [workerId, name, hostname, version, JSON.stringify(capabilities), kind, orgId]
    );
    if (rows[0]) return rows[0];
  }
  // Same org (or hosted pool) + same name = the same machine coming back; reuse its row
  // so restarts do not pile up duplicate workers.
  const { rows: existing } = await query(
    `UPDATE workers SET hostname = $3, version = $4, capabilities = $5, last_seen_at = NOW(), kind = $6, api_key_id = COALESCE($7, api_key_id)
     WHERE org_id IS NOT DISTINCT FROM $1 AND name = $2
     RETURNING ${WORKER_COLS}`,
    [orgId, name, hostname, version, JSON.stringify(capabilities), kind, apiKeyId]
  );
  if (existing[0]) return existing[0];
  const { rows } = await query(
    `INSERT INTO workers (org_id, api_key_id, kind, name, hostname, version, capabilities)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING ${WORKER_COLS}`,
    [orgId, apiKeyId, kind, name, hostname, version, JSON.stringify(capabilities)]
  );
  return rows[0];
}

export async function touchWorker(workerId, publicAddress = null) {
  await query('UPDATE workers SET last_seen_at = NOW(), public_address = COALESCE($2, public_address) WHERE id = $1', [workerId, publicAddress]);
}

// A request's address, kept only when it is a public one (a private or local address says
// nothing a website's security team could allow).
export function publicAddressOf(ip) {
  const a = String(ip || '').replace(/^::ffff:/, '').trim();
  if (!a || a.length > 64) return null;
  if (/^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(a)) return null;
  if (/^(::1$|fe80:|fc|fd)/i.test(a)) return null;
  if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(a) && !/^[0-9a-f:]+$/i.test(a)) return null;
  return a;
}

// A worker that is being stopped says so: it leases nothing more, and the scaling signal
// (services/scalingService.js) stops counting it as capacity while it finishes its jobs.
export async function markWorkerDraining(workerId) {
  await query(`UPDATE workers SET last_seen_at = NOW(), capabilities = capabilities || '{"draining": true}'::jsonb WHERE id = $1`, [workerId]);
}

// A worker that stops for good removes its row, so runners that come and go (auto-scaling)
// do not pile up as "offline" workers. Refused while it still holds a job: deleting the row
// would clear jobs.worker_id and the job could no longer be completed or handed back.
// What was held for this computer alone (a group begun on it, a pipeline's own batch) is skipped with
// the reason: without it the test would be anybody's, and run somewhere its site may not be.
export async function deregisterWorker(workerId) {
  const { rows: held } = await query(`SELECT j.run_id, r.group_key FROM jobs j JOIN runs r ON r.id = j.run_id WHERE j.pinned_worker_id = $1 AND j.status IN ('queued','waiting')`, [workerId]);
  const { rows } = await query(
    `DELETE FROM workers w WHERE w.id = $1
       AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.worker_id = w.id AND j.status IN ('leased','running'))
     RETURNING id`, [workerId]);
  if (rows.length && held.length) {
    const order = await import('./runOrderService.js');
    for (const h of held) await order.skipRun(h.run_id, h.group_key ? order.COMPUTER_GONE : order.PIPELINE_GONE).catch(err => console.error('[jobs] held run:', err.message));
  }
  return rows.length > 0;
}

// Hosted runners that vanished without saying goodbye (killed, a spot instance reclaimed,
// a container replaced under a new name) leave rows nobody will use again.
export const HOSTED_WORKER_KEEP_HOURS = 24;
export async function pruneHostedWorkers({ hours = HOSTED_WORKER_KEEP_HOURS } = {}) {
  const { rowCount } = await query(
    `DELETE FROM workers w WHERE w.org_id IS NULL AND w.kind = 'hosted' AND w.last_seen_at < NOW() - make_interval(hours => $1)
       AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.worker_id = w.id AND j.status IN ('leased','running'))`, [hours]);
  return rowCount;
}

export async function getWorker(workerId) {
  const { rows } = await query(`SELECT ${WORKER_COLS} FROM workers WHERE id = $1`, [workerId]);
  return rows[0] || null;
}

export async function listWorkers(orgId) {
  const { rows } = await query(
    `SELECT id, kind, name, hostname, version, capabilities, last_seen_at, created_at, user_id, shared, keep_screenshots_local,
            (SELECT COALESCE(NULLIF(u.name, ''), u.email) FROM users u WHERE u.id = workers.user_id) AS owner_name,
            (last_seen_at > NOW() - ($2 || ' seconds')::interval) AS online,
            (SELECT COUNT(*)::int FROM jobs j WHERE j.worker_id = workers.id AND j.status IN ('leased','running')) AS active_jobs
     FROM workers WHERE org_id = $1 ORDER BY last_seen_at DESC`,
    [orgId, String(WORKER_ONLINE_SECONDS)]
  );
  return rows;
}

export async function hasOnlineLocalWorker(orgId) {
  const { rows } = await query(
    `SELECT 1 FROM workers WHERE org_id = $1 AND kind IN ('local','desktop','ci') AND last_seen_at > NOW() - ($2 || ' seconds')::interval LIMIT 1`,
    [orgId, String(WORKER_ONLINE_SECONDS)]
  );
  return rows.length > 0;
}

// ---- Whose computer a worker is, and whether it takes teammates' runs ----
// The desktop app says who is signed in on its computer (POST /workers/claim) with the two
// things only that app holds together: the person's own sign-in (who) and the worker key
// that computer registered with (which computer). A name is no proof, a teammate can read
// it in the list of computers, so nothing is matched by name alone: the row must be the
// one registered with that very key. `hostname` only narrows it, where one key was put on
// several computers. Apps before 1.1.21 cannot say it, and their computers stay nobody's
// in particular, which is how every computer was before.
export async function claimWorker({ orgId, userId, workerKey, hostname = null }) {
  const host = String(hostname || '').trim().slice(0, 255) || null;
  if (!orgId || !userId || !looksLikeApiKey(workerKey)) return [];
  const { rows } = await query(
    `UPDATE workers w SET user_id = $2
      WHERE w.org_id = $1 AND w.kind = 'desktop' AND w.user_id IS DISTINCT FROM $2
        AND w.api_key_id = (SELECT k.id FROM api_keys k WHERE k.token_hash = $3 AND k.org_id = $1 AND k.kind = 'worker' AND k.revoked_at IS NULL)
        AND ($4::text IS NULL OR lower(w.hostname) = lower($4))
     RETURNING w.id`, [orgId, userId, hashToken(workerKey), host]);
  return rows.map(r => r.id);
}

export async function setWorkerShared(orgId, workerId, shared) {
  return setWorkerSettings(orgId, workerId, { shared });
}
// What a person may change about a computer: `shared` (it also takes teammates' runs) and
// `keepScreenshotsLocal` (its screenshots never leave it, lib/evidence.js). A value that
// is not true or false is left as it is.
export async function setWorkerSettings(orgId, workerId, { shared = null, keepScreenshotsLocal = null } = {}) {
  const { rows } = await query(
    `UPDATE workers SET shared = COALESCE($3::boolean, shared), keep_screenshots_local = COALESCE($4::boolean, keep_screenshots_local)
     WHERE id = $2 AND org_id = $1 RETURNING ${WORKER_COLS}`,
    [orgId, workerId, typeof shared === 'boolean' ? shared : null, typeof keepScreenshotsLocal === 'boolean' ? keepScreenshotsLocal : null]);
  return rows[0] || null;
}

// The organization's own computers as lib/runRoute.js reads them.
export async function listComputers(orgId) {
  return (await listWorkers(orgId)).filter(w => ['local', 'desktop', 'ci'].includes(w.kind)).map(w => ({
    id: w.id, name: w.name, kind: w.kind, userId: w.user_id || null, ownerName: w.owner_name || null, shared: w.shared !== false,
    uploadsPictures: uploadsScreenshots({ capabilities: w.capabilities, keepLocal: w.keep_screenshots_local === true }),
    keepsScreenshots: w.keep_screenshots_local === true,
    online: w.online === true, busy: w.active_jobs > 0, version: w.version || null,
    engines: Array.isArray(w.capabilities?.engines) ? w.capabilities.engines : ['chromium'],
    installsEngines: w.capabilities?.installsEngines === true,
  }));
}

// Of these runs: what one of them waits for when nothing can take it until somebody opens the app on a
// computer (the run is only a computer's and none that may take it is online). null = nothing of the kind:
// a computer or the cloud takes them, or they are not waiting. → null | 'localhost' | 'private-address' | 'computer'
export async function waitingForComputer(orgId, runIds) {
  if (!orgId || !runIds.length) return null;
  const { rows: jobs } = await query(
    `SELECT requested_by, own_only, payload->'actions' AS actions FROM jobs
      WHERE org_id = $1 AND run_id = ANY($2::uuid[]) AND status = 'queued' AND kind_required = 'local' AND pinned_worker_id IS NULL
        AND (from_hold_until IS NULL OR from_hold_until <= NOW())`, [orgId, runIds]);
  if (!jobs.length) return null;
  const computers = await listComputers(orgId);
  const scopes = jobs.filter(j => !computers.some(c => c.online && mayTake(c, { requestedBy: j.requested_by, ownOnly: j.own_only })))
    .map(j => testScope(Array.isArray(j.actions) ? j.actions : []));
  if (!scopes.length) return null;
  return scopes.includes('loopback') ? 'localhost' : scopes.includes('private') ? 'private-address' : 'computer';
}

// Built-in engines beyond Chromium on the organization's own computers. A worker reports
// `capabilities.engines` (what it can launch now) and `capabilities.installsEngines` (it
// downloads a missing one when a run needs it). A worker from before that (desktop app up
// to 1.1.6, an older command-line runner) reports neither: it has Chromium only.
const EXTRA_ENGINES = ['firefox', 'webkit'];
export function isExtraEngine(engine) {
  return EXTRA_ENGINES.includes(engine);
}

// true when a computer of the organization that is online has this engine installed now.
export async function hasOnlineWorkerWithEngine(orgId, engine) {
  if (!isExtraEngine(engine)) return hasOnlineLocalWorker(orgId);
  const { rows } = await query(
    `SELECT 1 FROM workers WHERE org_id = $1 AND kind IN ('local','desktop','ci') AND last_seen_at > NOW() - ($2 || ' seconds')::interval
       AND capabilities->'engines' ? $3 LIMIT 1`,
    [orgId, String(WORKER_ONLINE_SECONDS), engine]
  );
  return rows.length > 0;
}

// ---- Which computers may take a job at all (shared by every rule below) ----
const ONLINE = (w) => `${w}.kind IN ('local','desktop','ci') AND ${w}.last_seen_at > NOW() - interval '${WORKER_ONLINE_SECONDS} seconds'`;
// "Only the asker's own computer" means something only while the job has an asker: when
// that person's account is gone (requested_by is then NULL) the job is anybody's again,
// instead of waiting for a computer that can no longer exist.
const ownOnly = (j) => `(${j}.own_only AND ${j}.requested_by IS NOT NULL)`;
// A person's run on a TEAMMATE's computer is of use only when its pictures reach that
// person: the computer keeps its pictures online, or uploads them for a job that says so
// (`capabilities.jobEvidence`, the desktop app from 1.1.21 and the runner of that time).
// An older app keeps them on its own disk, out of the asker's reach, so it is not a place
// for a teammate's run. A run nobody in particular asked for is not held to this.
// The same rule as lib/evidence.js uploadsScreenshots: change both.
const uploadsPictures = (w) => `(NOT ${w}.keep_screenshots_local AND (COALESCE(${w}.capabilities->>'evidence', '') = 'cloud' OR COALESCE(${w}.capabilities->>'jobEvidence', '') = 'true'))`;
// Is the app on computer `w` new enough for job `j` (payload.minApp, lib/stepVersions.js,
// whose tooOldFor says the same)? Only the desktop app is held to it.
const newEnough = (w, j) => `(
  ${w}.kind <> 'desktop' OR COALESCE(${j}.payload->>'minApp', '') !~ '^[0-9]{1,4}[.][0-9]{1,4}[.][0-9]{1,4}$'
  OR (CASE WHEN ${w}.version ~ '^[0-9]{1,4}[.][0-9]{1,4}[.][0-9]{1,4}$' THEN string_to_array(${w}.version, '.')::int[] ELSE ARRAY[0,0,0] END)
     >= (CASE WHEN ${j}.payload->>'minApp' ~ '^[0-9]{1,4}[.][0-9]{1,4}[.][0-9]{1,4}$' THEN string_to_array(${j}.payload->>'minApp', '.')::int[] ELSE ARRAY[0,0,0] END)
)`;
// May computer `w` take job `j` at all (the grace aside)? Nobody's computer in particular,
// the asker's own, or a teammate's that takes shared runs. The same rule as `mayTake` in
// lib/runRoute.js, which the dashboard's answer is made with.
const mayTakeSql = (w, j) => `(
  ${w}.user_id IS NULL
  OR (${j}.requested_by IS NOT NULL AND ${w}.user_id = ${j}.requested_by)
  OR (${w}.shared AND NOT ${ownOnly(j)} AND (${j}.requested_by IS NULL OR ${uploadsPictures(w)}))
)`;

// Which worker takes a Firefox or WebKit job when the organization has several computers:
// one that has the engine or fetches it. A worker that can do neither (an older app
// included) leaves the job to such a computer while one is online, and takes it only when
// there is none, so that the run ends with "Firefox is not installed on this computer"
// instead of waiting for ever. Chromium jobs, BrowserStack jobs and a lease for one named
// run (`replayable-runner run`, $5) are not affected; `w.id = $1` is the leasing worker.
// A computer whose app is too old leaves the job alone. When only computers may take it and
// none that is new enough is online, it does take it, so that the run ends with "update the
// app there" instead of waiting for ever.
export const NEW_ENOUGH_SQL = `(
  $5::uuid IS NOT NULL
  OR EXISTS (SELECT 1 FROM workers me WHERE me.id = $1 AND ${newEnough('me', 'jobs')})
  OR (jobs.kind_required = 'local' AND NOT EXISTS (SELECT 1 FROM workers other WHERE other.org_id = jobs.org_id AND ${ONLINE('other')}
        AND ${mayTakeSql('other', 'jobs')} AND ${newEnough('other', 'jobs')}))
)`;
const CAN_RUN_ENGINE = (w) => `(${w}.capabilities->'engines' ? (jobs.payload->>'engine') OR ${w}.capabilities->>'installsEngines' = 'true')`;
export const ENGINE_CAPABLE_SQL = `(
  $5::uuid IS NOT NULL
  OR jobs.payload->>'engine' IS NULL
  OR jobs.payload->>'engine' NOT IN ('firefox','webkit')
  OR jobs.payload ? 'grid'
  OR EXISTS (SELECT 1 FROM workers me WHERE me.id = $1 AND ${CAN_RUN_ENGINE('me')})
  OR NOT EXISTS (SELECT 1 FROM workers other
                 WHERE other.org_id = jobs.org_id AND other.id <> $1 AND other.kind IN ('local','desktop','ci')
                   AND other.last_seen_at > NOW() - interval '${WORKER_ONLINE_SECONDS} seconds'
                   AND ${CAN_RUN_ENGINE('other')}
                   -- one that may take this job: a computer that has the engine but may not
                   -- take the run (a teammate's, for an own-only run) is nobody to wait for
                   AND ${mayTakeSql('other', 'jobs')} AND ${newEnough('other', 'jobs')})
)`;

// ---- Who takes a job (lib/runRoute.js has the rules in words) ----
// The asker's own computer takes their job at once. Any other computer that may take it
// does so when the asker has no computer online, or once the asker's computer has had
// its chance. A lease for one named run (`replayable-runner run`, $5) is not affected; `me` = $1.
// Among the asker's own computers, the one the run was started from goes first: the others
// take it when that one is not online, or has had its chance (it is busy with another test).
const fromComputerTurn = `(
  jobs.from_worker_id IS NULL OR jobs.from_worker_id = me.id
  OR jobs.created_at < NOW() - interval '${FROM_COMPUTER_GRACE_SECONDS} seconds'
  OR NOT EXISTS (SELECT 1 FROM workers fw WHERE fw.id = jobs.from_worker_id AND ${ONLINE('fw')} AND ${newEnough('fw', 'jobs')})
)`;
// A run held for the computer it was started on (that computer is getting ready, see
// enqueue): until the hold is over nothing else takes it, neither another computer nor
// the cloud. `j` is the jobs table as the statement names it.
const fromHoldOver = (j) => `(${j}.from_hold_until IS NULL OR ${j}.from_hold_until <= NOW())`;
// The computer it is held for is the one that carries the name: the asker's own, or
// nobody's in particular yet (a computer's first registration comes a few seconds before
// the app claims it for its person; an app before 1.1.21 never claims). The name opens
// nothing by itself: OWN_COMPUTER_SQL still decides whether that computer may take the run.
export const FROM_HOLD_SQL = `(
  $5::uuid IS NOT NULL
  OR ${fromHoldOver('jobs')}
  OR EXISTS (SELECT 1 FROM workers me WHERE me.id = $1 AND (me.user_id IS NULL OR me.user_id = jobs.requested_by)
               AND lower(me.name) = lower(jobs.from_computer))
)`;
export const OWN_COMPUTER_SQL = `(
  $5::uuid IS NOT NULL
  OR EXISTS (SELECT 1 FROM workers me WHERE me.id = $1 AND (
       (jobs.requested_by IS NOT NULL AND me.user_id = jobs.requested_by AND ${fromComputerTurn})
       OR (${mayTakeSql('me', 'jobs')}
           AND (jobs.requested_by IS NULL
                OR jobs.created_at < NOW() - interval '${OWN_COMPUTER_GRACE_SECONDS} seconds'
                OR NOT EXISTS (SELECT 1 FROM workers own WHERE own.org_id = jobs.org_id AND own.user_id = jobs.requested_by AND ${ONLINE('own')} AND ${newEnough('own', 'jobs')})))))
)`;
// A job that either side may take ('any') goes to a computer only when the browser it
// needs is installed there: an automatic choice never starts a download of a few hundred
// MB that nobody asked for (the cloud has every engine).
// COALESCE: a job without an engine must answer false here, not "unknown" (which would
// make every condition built on it unknown too, and the job untakeable).
const extraEngineJob = (j) => `(COALESCE(${j}.payload->>'engine', '') IN ('firefox','webkit') AND NOT ${j}.payload ? 'grid')`;
export const ANY_ENGINE_HERE_SQL = `(
  $5::uuid IS NOT NULL OR jobs.kind_required <> 'any' OR NOT ${extraEngineJob('jobs')}
  OR EXISTS (SELECT 1 FROM workers me WHERE me.id = $1 AND me.capabilities->'engines' ? (jobs.payload->>'engine'))
)`;
// The cloud's turn for a job either side may take: at once when no computer that may take
// it is online, otherwise after its grace (an idle computer has taken it by then, so what
// is left means they are busy, or gone). `j` is the jobs table as the statement names it.
// Never while the run is held for the computer it was started on (fromHoldOver).
const cloudTurn = (j) => `(${fromHoldOver(j)} AND (
  ${j}.kind_required = 'hosted'
  OR ${j}.created_at < NOW() - interval '${CLOUD_GRACE_SECONDS} seconds'
  OR NOT EXISTS (SELECT 1 FROM workers pc WHERE pc.org_id = ${j}.org_id AND ${ONLINE('pc')}
                   AND ${mayTakeSql('pc', j)} AND ${newEnough('pc', j)}
                   AND (NOT ${extraEngineJob(j)} OR pc.capabilities->'engines' ? (${j}.payload->>'engine')))
))`;
export const CLOUD_TURN_SQL = cloudTurn('jobs');
// A queued job that is waiting for OUR runners now: one only the cloud may take, or one
// either side may take whose turn for the cloud has come. For what counts cloud demand
// (the scaling signal, the staff page), which used to read `kind_required = 'hosted'`.
export const waitsForCloudSql = (j = 'jobs') => `(${j}.kind_required IN ('any','hosted') AND ${cloudTurn(j)})`;

// true when a computer that may take such a job is online now (the same rule as
// CLOUD_TURN_SQL). Used where a run is placed once: on the one-time free cloud minutes.
export async function hasComputerOnlineFor(orgId, { requestedBy = null, ownOnly = false, engine = null, minApp = null } = {}) {
  const extra = isExtraEngine(engine) ? engine : null;
  const { rows } = await query(
    `SELECT 1 FROM workers w, (SELECT $5::jsonb AS payload) j WHERE w.org_id = $1 AND ${ONLINE('w')}
       AND (w.user_id IS NULL OR w.user_id = $2::uuid OR (w.shared AND NOT ($3::boolean AND $2::uuid IS NOT NULL) AND ($2::uuid IS NULL OR ${uploadsPictures('w')})))
       AND ($4::text IS NULL OR w.capabilities->'engines' ? $4)
       AND ${newEnough('w', 'j')} LIMIT 1`,
    [orgId, requestedBy, ownOnly === true, extra, JSON.stringify({ minApp })]);
  return rows.length > 0;
}

// `fromComputer`: the name of the computer the person started the run on (the desktop app
// their dashboard runs in). A name is no proof of anything, and it is given none of the
// weight of one. It does two things, both for the asker's own run only:
//   `from_worker_id`  first pick among the person's OWN computers, when the name is one of them;
//   `from_computer`   the name as given, also when the platform has never seen that
//                     computer (its test engine could not start): a computer of another
//                     name that takes the run uploads its pictures, so that the person sees
//                     them where they are (routes/workers.js lease).
//   `from_hold_until` when the app says that computer is still getting ready (its first
//                     start downloads the test browser) and the platform does not see it
//                     online: until then only that computer takes the run (FROM_HOLD_SQL),
//                     so a run started at a computer runs there, not on another computer
//                     or in the cloud a second later. `fromComputer` is then
//                     { name, state: 'starting' } (lib/runRoute.js startedOn).
// `waiting`: the run waits for another (services/runOrderService.js): nothing takes the job until it is queued.
// `pinnedWorkerId`: only that computer may take the job (a pipeline's machine running its own batch:
// `replayable-runner run-batch --here`, routes/runs.js `onWorker`).
export async function enqueue({ orgId, runId, payload, kindRequired = 'any', requestedBy = null, ownOnly = false, fromComputer = null, waiting = false, pinnedWorkerId = null }) {
  if (!['any', 'local', 'hosted'].includes(kindRequired)) throw new Error('kindRequired must be any, local or hosted');
  const started = fromComputerOf(fromComputer);
  const from = started?.name || '';
  // A BrowserStack run needs no browser of the computer's own: only a built-in engine counts.
  const hold = fromHoldSeconds({ from: started, requestedBy, kindRequired, engines: payload?.engine && !payload?.grid ? [payload.engine] : [] });
  const { rows } = await query(
    `INSERT INTO jobs (org_id, run_id, kind_required, payload, requested_by, own_only, retries, from_worker_id, from_computer, from_hold_until, status, pinned_worker_id)
     SELECT $1, $2, $3, $4, (SELECT id FROM users WHERE id = $5), $6,
             -- how many more times the TEST asks a failed run to be tried (lib/runRetry.js)
             COALESCE((SELECT s.retries FROM runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = $2), 0),
             (SELECT w.id FROM workers w WHERE $7 <> '' AND w.org_id = $1 AND w.kind = 'desktop' AND w.user_id = $5 AND lower(w.name) = lower($7) ORDER BY w.last_seen_at DESC LIMIT 1),
             CASE WHEN $7 <> '' AND $5::uuid IS NOT NULL THEN $7 END,
             CASE WHEN $8::int > 0 AND $7 <> '' AND EXISTS (SELECT 1 FROM users WHERE id = $5)
                       AND NOT EXISTS (SELECT 1 FROM workers w WHERE w.org_id = $1 AND lower(w.name) = lower($7)
                                         AND (w.user_id IS NULL OR w.user_id = $5) AND ${ONLINE('w')})
                  THEN NOW() + make_interval(secs => $8::int) END,
             $9, $10::uuid
     -- A run stopped before it was sent out (services/stopService.js) gets no job. The row is held, so
     -- a Stop in this moment comes after the job and ends it too.
     FROM (SELECT 1 FROM runs WHERE id = $2 AND stopped_at IS NULL FOR SHARE) still_wanted
     RETURNING ${JOB_COLS}`,
    [orgId, runId, kindRequired, JSON.stringify(payload), requestedBy, ownOnly === true && !!requestedBy, from, hold, waiting ? 'waiting' : 'queued', pinnedWorkerId]
  );
  if (!rows[0]) throw Object.assign(new Error('This run was stopped'), { code: 'RUN_STOPPED', status: 409 });
  return rows[0];
}

// An org-bound worker takes its org's jobs marked any/local; the hosted pool
// (worker.org_id NULL) takes any org's jobs marked any/hosted, skipping an org that
// already has as many hosted jobs in flight as its plan allows (caps.concurrentHostedRuns).
// `runId` narrows the lease to one run's job: the one-shot CLI (`replayable-runner run <session>`)
// must only ever take the job it queued, never another run waiting for a local worker.
const HOSTED_LEASE_LOCK = 471100021; // arbitrary constant naming the hosted-lease critical section

// A BrowserStack job is held back while the organization already has as many BrowserStack
// jobs in flight as its BrowserStack plan has parallel sessions (read when the key was
// saved: organizations.settings.browserstack_plan.parallelsMax; 1 when unknown). Without
// this a comparison across four browsers on a one-parallel plan started four sessions at
// once, three were queued by BrowserStack and timed out. Applies to every kind of worker.
// A finished job's scrubbed payload keeps `grid.provider`, but only leased/running count, and a batch
// plan's group that has begun: its session stays open between its tests (one session a group). A
// group never waits for its own session.
export const GRID_PARALLEL_SQL = `(
  COALESCE(jobs.payload->'grid'->>'provider', '') <> 'browserstack'
  OR (SELECT COUNT(DISTINCT COALESCE(g.payload->'keep'->>'key', g.id::text)) FROM jobs g WHERE g.org_id = jobs.org_id AND g.payload->'grid'->>'provider' = 'browserstack'
        AND (NOT jobs.payload ? 'keep' OR g.payload->'keep'->>'key' IS DISTINCT FROM jobs.payload->'keep'->>'key')
        AND (g.status IN ('leased','running') OR (g.status IN ('queued','waiting') AND g.pinned_worker_id IS NOT NULL AND g.payload ? 'keep')))
     < (SELECT CASE WHEN (o.settings->'browserstack_plan'->>'parallelsMax') ~ '^[0-9]{1,6}$'
                    THEN GREATEST((o.settings->'browserstack_plan'->>'parallelsMax')::int, 1) ELSE 1 END
        FROM organizations o WHERE o.id = jobs.org_id)
)`;

// `pinnedOnly`: only a job held for this worker (`replayable-runner run-batch --here` takes its own batch's
// runs and nothing else of the organization's).
export async function leaseNext(worker, { runId = null, pinnedOnly = false } = {}) {
  // The hosted pool checks each organization's concurrency cap inside this statement. Two
  // workers leasing at the same instant would both see "one slot left" and both take a
  // job (a Pro organization ran 4 at once under load, cap 3), so hosted leases are taken
  // one at a time: a transaction-scoped advisory lock, held for a few milliseconds.
  const hosted = !worker.org_id;
  const run = hosted
    ? (sql, params) => withTransaction(async (client) => { await client.query('SELECT pg_advisory_xact_lock($1)', [HOSTED_LEASE_LOCK]); return client.query(sql, params); })
    : query;
  const { rows } = await run(
    `UPDATE jobs SET status = 'leased', worker_id = $1, leased_at = NOW(),
                     lease_expires_at = NOW() + ($3 || ' seconds')::interval, attempts = attempts + 1
     WHERE id = (
       SELECT id FROM jobs
       WHERE status = 'queued'
         AND ($5::uuid IS NULL OR run_id = $5)
         -- A test of a batch plan's group goes only to the computer running the group (runOrderService).
         AND (jobs.pinned_worker_id IS NULL OR jobs.pinned_worker_id = $1)
         AND (NOT $6::boolean OR jobs.pinned_worker_id = $1)
         AND ${GRID_PARALLEL_SQL}
         AND (
           ($2::uuid IS NOT NULL AND org_id = $2 AND kind_required IN ('any','local') AND ${NEW_ENOUGH_SQL} AND ${ENGINE_CAPABLE_SQL} AND ${ANY_ENGINE_HERE_SQL} AND ${OWN_COMPUTER_SQL} AND ${FROM_HOLD_SQL})
           OR ($2::uuid IS NULL AND kind_required IN ('any','hosted') AND ${CLOUD_TURN_SQL}
               AND (SELECT COUNT(*) FROM jobs j2 JOIN workers w ON w.id = j2.worker_id
                    WHERE j2.org_id = jobs.org_id AND j2.status IN ('leased','running') AND w.org_id IS NULL)
                   + (SELECT COUNT(*) FROM agent_cloud_runs a WHERE a.org_id = jobs.org_id AND a.status = 'running')   -- a cloud agent run holds a slot too
                   < ${hostedCapSql('jobs.org_id', '$4')})   -- CLOUD_RUNS_AT_ONCE (lib/capabilities.js)
         )
       -- A computer runs its own person's runs before a teammate's that waited longer.
       -- A group's next test first: its browser is waiting for it. Among runs all held for one
       -- computer (a pipeline's \`run-batch --here\`), the one that goes on from another first, so a
       -- group is finished before a new one opens yet another browser.
       ORDER BY (jobs.pinned_worker_id IS NOT NULL) DESC,
                COALESCE((SELECT r.handover_from IS NOT NULL OR r.group_pos > 0 FROM runs r WHERE r.id = jobs.run_id), false) DESC,
                (requested_by IS NOT NULL AND requested_by = (SELECT user_id FROM workers WHERE id = $1)) DESC, created_at
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING ${JOB_COLS}`,
    [worker.id, worker.org_id, String(LEASE_SECONDS), JSON.stringify(hostedCapParams()), runId, pinnedOnly === true]
  );
  const job = rows[0] || null;
  if (job) {
    await query(`UPDATE runs SET worker_id = $2, execution = $3 WHERE id = $1`, [job.run_id, worker.id, worker.kind]);
    // The first test of a group taken: the rest of the group is this computer's (runner groupSession.js).
    if (job.payload?.keep?.key) {
      await query(`UPDATE jobs SET pinned_worker_id = $2 WHERE pinned_worker_id IS NULL AND status IN ('waiting','queued')
                    AND run_id IN (SELECT id FROM runs WHERE group_key = $1)`, [job.payload.keep.key, worker.id]);
    }
    // A retry replays every step from the start; results the lost attempt already
    // reported would otherwise show up twice in the run.
    if (job.attempts > 1) await query('DELETE FROM run_results WHERE run_id = $1', [job.run_id]);
  }
  return job;
}

// Attempt fencing. Every lease increments `attempts`; a worker echoes the attempt it was
// given (X-Job-Id / X-Job-Attempt). Once the lease expired and the job was requeued or
// leased again, the old holder's attempt no longer matches and everything it sends is
// refused, so a laptop that slept through its lease cannot write into the new attempt.
export const STALE_ATTEMPT = 'STALE_ATTEMPT';

export function isCurrentAttempt(job, { attempt = null, runId = null } = {}) {
  if (!job) return false;
  if (!['leased', 'running'].includes(job.status)) return false;
  if (runId != null && job.run_id !== runId) return false;
  if (attempt != null && Number(job.attempts) !== Number(attempt)) return false;
  return true;
}

// Reads the fence a worker sent. null = no fence (extension browser runs, legacy push,
// workers from before the protocol had one): the caller behaves as it always did.
// A present but unusable fence is reported as { invalid: true } and must be refused.
export function fenceFromHeaders(headers = {}) {
  const jobId = headers['x-job-id'];
  const rawAttempt = headers['x-job-attempt'];
  if (jobId == null && rawAttempt == null) return null;
  const attempt = Number(rawAttempt);
  if (!jobId || !/^[0-9a-f-]{36}$/i.test(String(jobId)) || !Number.isInteger(attempt) || attempt < 1) return { invalid: true };
  return { jobId: String(jobId), attempt };
}

// `attempt` (when the worker sent one) is checked in the same statement as the update, so
// a lease that changes hands between the check and the write still loses.
export async function markRunning(jobId, workerId, attempt = null) {
  const { rows } = await query(
    `UPDATE jobs SET status = 'running', started_at = COALESCE(started_at, NOW()), lease_expires_at = NOW() + ($3 || ' seconds')::interval
     WHERE id = $1 AND worker_id = $2 AND status IN ('leased','running') AND ($4::int IS NULL OR attempts = $4) RETURNING ${JOB_COLS}`,
    [jobId, workerId, String(LEASE_SECONDS), attempt]
  );
  return rows[0] || null;
}

export async function heartbeat(jobId, workerId, attempt = null) {
  const { rows } = await query(
    `UPDATE jobs SET lease_expires_at = NOW() + ($3 || ' seconds')::interval
     WHERE id = $1 AND worker_id = $2 AND status IN ('leased','running') AND ($4::int IS NULL OR attempts = $4) RETURNING id, status`,
    [jobId, workerId, String(LEASE_SECONDS), attempt]
  );
  if (workerId) await touchWorker(workerId);
  return rows[0] || null;
}

// What a payload carries in the clear for the worker and must not outlive the job:
// decrypted variables, basic-auth, request headers, the Figma token, the proxy and the
// organization's BrowserStack username and access key. Removed in EVERY way a job ends:
// completed or failed by its worker (complete), failed by the reaper, never taken by any
// worker (expireStaleQueuedJobs), or left behind by a run that was failed some other way
// (failRunIfUnfinished: could not be queued, cancelled). It was done once
// for the jobs that had already ended.
export const PAYLOAD_SECRETS = ['variables', 'basicAuth', 'requestHeaders', 'figmaConfig', 'proxy'];
export const SCRUBBED_SQL = (names) => `(payload - ${names}::text[]) || CASE WHEN payload ? 'grid' THEN jsonb_build_object('grid', (payload->'grid') - 'accessKey' - 'username') ELSE '{}'::jsonb END`;
const SCRUBBED = SCRUBBED_SQL('$2');
export async function scrubPayload(jobId) {
  await query(`UPDATE jobs SET payload = ${SCRUBBED} WHERE id = $1`, [jobId, PAYLOAD_SECRETS]);
}

// Every job of a run that is over (never one a worker may still take or is running).
export async function scrubFinishedJobsOfRun(runId) {
  await query(`UPDATE jobs SET payload = ${SCRUBBED} WHERE run_id = $1 AND status IN ('completed','failed')`, [runId, PAYLOAD_SECRETS]);
}
const scrubSafely = (p) => p.catch(err => console.error('payload scrub failed:', err.message));

export async function complete(jobId, workerId, { status, error = null, attempt = null }) {
  if (!['completed', 'failed'].includes(status)) throw new Error('status must be completed or failed');
  const { rows } = await query(
    `UPDATE jobs SET status = $3, error = $4, completed_at = NOW()
     WHERE id = $1 AND worker_id = $2 AND status IN ('leased','running') AND ($5::int IS NULL OR attempts = $5) RETURNING ${JOB_COLS}`,
    [jobId, workerId, status, error, attempt]
  );
  const job = rows[0] || null;
  // The payload carried decrypted variables, basic-auth, request headers, the Figma token
  // and grid credentials to the worker. Once the job is over they have no business staying
  // in the table in the clear.
  if (job) await scrubPayload(job.id).catch(err => console.error('payload scrub failed:', err.message));
  // The engine reports the run's final status before the worker completes the job. A job
  // that ends while its run is still queued/running (the engine crashed before it could
  // report, or never started) would leave that run open for ever.
  if (job) {
    await failRunIfUnfinished(job.run_id, status === 'failed'
      ? `The worker could not run this: ${String(error || 'unknown error').split('\n')[0].slice(0, 500)}`
      : 'The worker finished without reporting a final status');
  }
  return job;
}

// Fails a run that never reached a final status, records why, and rolls its batch up
// (or announces the run) exactly like a status reported by the engine would.
export async function failRunIfUnfinished(runId, reason) {
  const { rows } = await query(
    `UPDATE runs SET status = 'failed', completed_at = NOW(), failure_reason = COALESCE(failure_reason, $2)
     WHERE id = $1 AND status IN ('queued','running') RETURNING id, batch_id`,
    [runId, reason]
  );
  const run = rows[0] || null;
  // A job still waiting for a worker has no run to execute any more (the run was failed
  // here: it could not be queued properly, or was given up on): it ends with it, so no
  // worker picks up a dead run and its payload is not left in the queue.
  if (run) await query(`UPDATE jobs SET status = 'failed', error = COALESCE(error, 'The run was ended before a worker took it'), completed_at = NOW() WHERE run_id = $1 AND status IN ('queued','waiting')`, [runId]);
  // What waited for this run is skipped (services/runOrderService.js), before its batch is rolled up.
  if (run) { const order = await import('./runOrderService.js'); await order.settleAfter(runId).catch(err => console.error('[order] settle failed:', err.message)); await order.afterDependentEnded(runId).catch(() => {}); }
  await scrubSafely(scrubFinishedJobsOfRun(runId));
  if (!run) return null;
  // The cloud's time is counted however the run ends: a run given up on here (a lost
  // worker, a stop, the queue's time limit) may have tries that failed in the cloud
  // before it (lib/runRetry.js). Counted once per run; a run with none counts nothing.
  await import('./usageService.js').then(m => m.recordHostedRunMinutes(run.id)).catch(err => console.error('usage record failed:', err.message));
  if (run.batch_id) await runBatchService.maybeCompleteBatch(run.batch_id);
  else notificationService.notifyRunFinished(run.id).catch(err => console.error('Slack notification failed:', err.message));
  return run;
}

// A worker gives a job in flight back to the queue because the worker itself is being
// stopped (scale-in, a release): nothing is wrong with the job. It is queued again at once
// instead of waiting for its lease to expire, and the try it used is given back
// (max_attempts + 1, at most HAND_BACK_ATTEMPT_LIMIT in all, so a job cannot go round for
// ever). `attempts` itself is never lowered: it is the fence, and the next lease must get a
// number this worker never held. The next attempt starts from step 1 (leaseNext clears the
// results). A job with no try left is failed with its run, like an expired lease.
export const HAND_BACK_ATTEMPT_LIMIT = 6;
export async function release(jobId, workerId, attempt = null) {
  const { rows } = await query(
    `UPDATE jobs SET status = 'queued', worker_id = NULL, leased_at = NULL, lease_expires_at = NULL, started_at = NULL,
            max_attempts = LEAST(GREATEST(max_attempts, attempts) + 1, GREATEST($4::int, max_attempts))
     WHERE id = $1 AND worker_id = $2 AND status IN ('leased','running') AND ($3::int IS NULL OR attempts = $3) RETURNING ${JOB_COLS}`,
    [jobId, workerId, attempt, HAND_BACK_ATTEMPT_LIMIT]
  );
  const job = rows[0] || null;
  if (!job) return null;
  if (job.attempts >= job.max_attempts) {
    const { rowCount } = await query(`UPDATE jobs SET status = 'failed', error = 'Handed back by stopping runners too many times', completed_at = NOW() WHERE id = $1 AND status = 'queued'`, [job.id]);
    if (rowCount) {
      await scrubSafely(scrubPayload(job.id));
      await failRunIfUnfinished(job.run_id, 'The cloud runners doing this run were stopped several times in a row, so it was ended. Please run it again.');
      return { ...job, status: 'failed' };
    }
  }
  return job;
}

// A run its site refused on a computer is handed to the cloud (lib/blockedReroute.js): the
// job goes back to the queue for our runners only, keeps its tries (the next lease is a new
// attempt, which fences the computer out and clears the refused attempt's results), and
// the run is open again with what happened written on it. One statement each, in one
// transaction, and only while the job is still that computer's own attempt.
export async function handToCloud(jobId, workerId, attempt, note) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE jobs SET status = 'queued', kind_required = 'hosted', worker_id = NULL, leased_at = NULL, lease_expires_at = NULL, started_at = NULL,
              from_hold_until = NULL, max_attempts = GREATEST(max_attempts, attempts + 1)
       WHERE id = $1 AND worker_id = $2 AND status IN ('leased','running') AND attempts = $3 AND kind_required = 'any' RETURNING ${JOB_COLS}`,
      [jobId, workerId, attempt]);
    const job = rows[0] || null;
    if (!job) return null;
    const run = await client.query(
      `UPDATE runs SET status = 'queued', started_at = NULL, completed_at = NULL, rerouted = $2::jsonb
       WHERE id = $1 AND rerouted IS NULL AND status IN ('queued','running')
       RETURNING id, session_id, status, triggered_by, batch_id, started_at, completed_at, grid, matrix_id, expected_steps, failure_reason, rerouted`,
      [job.run_id, JSON.stringify(note)]);
    // The run had ended, or was handed over already: nothing moves.
    if (!run.rows[0]) throw Object.assign(new Error('the run is not open'), { code: 'NOT_OPEN' });
    return { job, run: run.rows[0] };
  }).catch((err) => { if (err.code === 'NOT_OPEN') return null; throw err; });
}

// A failed run is tried again (lib/runRetry.js): the job goes back to the queue as it was
// (the same rules of where it may run), the next lease is a new attempt (which fences this
// one out and clears its results), and the run is open again with the failed try noted.
// Only while the job is still this worker's own attempt, and only while the run has fewer
// notes than the job allows tries: two reports of the same failure add one try, not two.
// `computersOnly`: the next try may not go to the cloud (no minutes or credits are left
// for it): the job is narrowed to the organization's own computers.
export async function retryRun(jobId, workerId, attempt, note, { computersOnly = false } = {}) {
  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE jobs SET status = 'queued', worker_id = NULL, leased_at = NULL, lease_expires_at = NULL, started_at = NULL,
              from_hold_until = NULL, max_attempts = GREATEST(max_attempts, attempts + 1),
              kind_required = CASE WHEN $4::boolean AND kind_required = 'any' THEN 'local' ELSE kind_required END
       WHERE id = $1 AND worker_id = $2 AND status IN ('leased','running') AND attempts = $3 AND retries > 0
         -- a test of a batch plan's group is not tried again: the group's browser has gone on from it
         AND NOT (COALESCE(payload, '{}'::jsonb) ? 'keep') RETURNING ${JOB_COLS}`,
      [jobId, workerId, attempt, computersOnly === true]);
    const job = rows[0] || null;
    if (!job) return null;
    const run = await client.query(
      `UPDATE runs SET status = 'queued', started_at = NULL, completed_at = NULL, retried = COALESCE(retried, '[]'::jsonb) || $2::jsonb
       WHERE id = $1 AND status IN ('queued','running') AND jsonb_array_length(COALESCE(retried, '[]'::jsonb)) < $3
       RETURNING id, session_id, status, triggered_by, batch_id, started_at, completed_at, grid, matrix_id, expected_steps, failure_reason, rerouted, retried`,
      [job.run_id, JSON.stringify([note]), job.retries]);
    // The run had ended, or has had its tries: nothing moves.
    if (!run.rows[0]) throw Object.assign(new Error('the run is not open'), { code: 'NOT_OPEN' });
    return { job, run: run.rows[0] };
  }).catch((err) => { if (err.code === 'NOT_OPEN') return null; throw err; });
}

export async function getJob(jobId) {
  const { rows } = await query(`SELECT ${JOB_COLS} FROM jobs WHERE id = $1`, [jobId]);
  return rows[0] || null;
}

export async function getJobForRun(runId) {
  const { rows } = await query(`SELECT ${JOB_COLS} FROM jobs WHERE run_id = $1 ORDER BY created_at DESC LIMIT 1`, [runId]);
  return rows[0] || null;
}

// Requeue expired leases; fail jobs (and their runs) that exhausted attempts.
export async function reapExpiredLeases() {
  const { rows: expired } = await query(
    `SELECT id, run_id, attempts, max_attempts FROM jobs WHERE status IN ('leased','running') AND lease_expires_at < NOW()`
  );
  let requeued = 0, failed = 0;
  for (const j of expired) {
    // A test of a batch plan's group whose computer stopped answering: its browser, and what the group
    // built up in it, are gone. It is not tried again; it and the rest of its group are skipped.
    const { rows: [grp] } = await query('SELECT group_key FROM runs WHERE id = $1', [j.run_id]);
    if (grp?.group_key) {
      const { rowCount } = await query(`UPDATE jobs SET status = 'failed', error = $2, completed_at = NOW() WHERE id = $1 AND status IN ('leased','running')`, [j.id, 'The computer stopped responding']);
      if (rowCount) { await scrubSafely(scrubPayload(j.id)); await (await import('./runOrderService.js')).skipRun(j.run_id, (await import('./runOrderService.js')).COMPUTER_GONE).catch(() => {}); failed++; }
      continue;
    }
    if (j.attempts < j.max_attempts) {
      await query(`UPDATE jobs SET status = 'queued', worker_id = NULL, leased_at = NULL, lease_expires_at = NULL WHERE id = $1 AND status IN ('leased','running') AND lease_expires_at < NOW()`, [j.id]);
      requeued++;
    } else {
      const { rowCount } = await query(`UPDATE jobs SET status = 'failed', error = 'Worker lease expired after max attempts', completed_at = NOW() WHERE id = $1 AND status IN ('leased','running')`, [j.id]);
      if (rowCount) await scrubSafely(scrubPayload(j.id));
      // Also rolls the batch up: a batch whose last run died here used to stay "running"
      // for ever (and the CLI polling it never returned).
      await failRunIfUnfinished(j.run_id, 'The worker stopped responding and the run was not finished after the allowed attempts');
      failed++;
    }
  }
  await import('./runOrderService.js').then(m => m.settleWaiting()).catch(err => console.error('[jobs] waiting runs:', err.message));
  await skipGroupsOfGoneComputers().catch(err => console.error('[jobs] groups of gone computers:', err.message));
  const expired2 = await expireStaleQueuedJobs().catch(err => { console.error('[jobs] queued-job expiry failed:', err.message); return 0; });
  await pruneHostedWorkers().catch(err => console.error('[jobs] hosted worker pruning failed:', err.message));
  await endRunsNeverSentOut().catch(err => console.error('[jobs] runs never sent out:', err.message));
  await import('./stopService.js').then(m => m.endSilentBrowserRuns()).catch(err => console.error('[jobs] runs of closed browsers:', err.message));
  await import('./removedRunsService.js').then(m => m.cleanRemovedRuns()).catch(err => console.error('[jobs] files of removed runs:', err.message));
  return { requeued, failed, expired: expired2 };
}

// The runs of a batch are made first and sent out a few at a time (runBatchService.js). When the server is
// restarted in between, the rest has no job and would stay "queued", and its batch "running", for ever.
export const NEVER_SENT_OUT_MINUTES = 30;
export async function endRunsNeverSentOut({ minutes = NEVER_SENT_OUT_MINUTES } = {}) {
  const { rows } = await query(
    `SELECT r.id FROM runs r JOIN run_batches b ON b.id = r.batch_id
      WHERE r.status = 'queued' AND COALESCE(r.execution, '') <> 'browser' AND b.created_at < NOW() - make_interval(mins => $1::int)
        AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.run_id = r.id)
        -- nothing of the batch was sent out lately either: a long batch still being sent out is left alone
        AND NOT EXISTS (SELECT 1 FROM jobs j JOIN runs o ON o.id = j.run_id WHERE o.batch_id = b.id AND j.created_at > NOW() - make_interval(mins => $1::int))
      ORDER BY r.group_key, r.group_pos LIMIT 500`, [minutes]);
  for (const r of rows) await failRunIfUnfinished(r.id, 'Replayable was restarted while this batch was being started, so this test was never sent out. Run it again.');
  return rows.length;
}

// A group's next test waits for the computer that ran the group so far. When that computer has not been
// heard from for GROUP_GONE_SECONDS, it is skipped (and so the rest of its group), with the reason.
export const GROUP_GONE_SECONDS = 180;
export async function skipGroupsOfGoneComputers() {
  const { rows } = await query(
    `SELECT j.run_id, r.group_key FROM jobs j JOIN workers w ON w.id = j.pinned_worker_id JOIN runs r ON r.id = j.run_id
      WHERE j.status = 'queued' AND w.last_seen_at < NOW() - make_interval(secs => $1::int)`, [GROUP_GONE_SECONDS]);
  const order = await import('./runOrderService.js');
  // A run of a group, or of a batch held for a pipeline's machine (`replayable-runner run-batch --here`).
  for (const r of rows) await order.skipRun(r.run_id, r.group_key ? order.COMPUTER_GONE : order.PIPELINE_GONE).catch(() => {});
  // A group's next test its computer may never take (a newer app, a browser it lacks, an address
  // only another computer reaches, a cloud runner and a test only computers may run): skipped,
  // said, so the group goes on instead of waiting a day. The same rules leaseNext asks.
  const { rows: pinned } = await query(
    `SELECT j.id, j.run_id, w.id AS worker_id, w.org_id FROM jobs j JOIN workers w ON w.id = j.pinned_worker_id WHERE j.status = 'queued'`);
  let cannot = 0;
  for (const p of pinned) {
    const { rows: ok } = await query(
      `SELECT 1 FROM jobs WHERE id = $6 AND $3::text IS NULL AND $4::text IS NULL AND (
         ($2::uuid IS NOT NULL AND org_id = $2 AND kind_required IN ('any','local') AND ${NEW_ENOUGH_SQL} AND ${ENGINE_CAPABLE_SQL} AND ${ANY_ENGINE_HERE_SQL} AND ${OWN_COMPUTER_SQL})
         OR ($2::uuid IS NULL AND kind_required IN ('any','hosted')))`,
      [p.worker_id, p.org_id, null, null, null, p.id]);
    if (!ok.length) { cannot++; await order.skipRun(p.run_id, order.CANNOT_RUN_HERE).catch(() => {}); }
  }
  return rows.length + cannot;
}

// A job no worker ever took (the organization's computer never came back online) used to
// sit in the queue for ever with its secrets. After QUEUED_JOB_MAX_AGE_HOURS (default 24,
// 0 = never) it is failed with its run, the reason is said on the run, and the payload is
// scrubbed.
export function queuedJobMaxAgeHours(env = process.env) {
  const raw = env.QUEUED_JOB_MAX_AGE_HOURS;
  if (raw === undefined || raw === '') return 24;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 24;
}

export async function expireStaleQueuedJobs({ hours = queuedJobMaxAgeHours() } = {}) {
  if (!hours) return 0;
  const { rows } = await query(
    `UPDATE jobs SET status = 'failed', error = 'No worker took the job in time', completed_at = NOW()
     WHERE status = 'queued' AND created_at < NOW() - ($1 || ' minutes')::interval RETURNING id, run_id`,
    [String(Math.round(hours * 60))]
  );
  for (const j of rows) {
    await scrubSafely(scrubPayload(j.id));
    const h = Math.round(hours * 10) / 10;
    await failRunIfUnfinished(j.run_id, `No worker picked this run up within ${h} ${h === 1 ? 'hour' : 'hours'}, so it was ended. Open the desktop app (or start your worker) and run it again.`);
  }
  return rows.length;
}

let reaperTimer = null;
export function startLeaseReaper(intervalMs = 30_000) {
  if (reaperTimer) return reaperTimer;
  reaperTimer = setInterval(() => {
    reapExpiredLeases().then(({ requeued, failed, expired }) => {
      if (requeued || failed || expired) console.log(`[jobs] reaped leases: requeued=${requeued} failed=${failed} never-taken=${expired}`);
    }).catch(err => console.error('[jobs] reaper error:', err.message));
  }, intervalMs);
  reaperTimer.unref?.();
  return reaperTimer;
}

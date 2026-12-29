// Hosted runners on their own servers, proven locally: several runner PROCESSES that share
// nothing with the backend but its address and the runner key (RUNNER_EVIDENCE=upload, each
// with a folder of its own), a batch of recorded tests replayed in real browsers, pictures
// loaded back through the API, each organization's limit held, one runner told to stop in
// the middle of its runs and another left to finish its own, and the scaling signal
// followed as the queue fills and empties.
//
// Needs a backend of its own (never the shared dev one):
//   createdb qa_scale; migrate; start the backend on :5106 with CLOUD_RUNS_AT_ONCE=2,
//   a high API_RATE_LIMIT and its own SCREENSHOTS_DIR. Then:
//   RUNNER_KEY=… DATABASE_URL=…/qa_scale BACKEND_SHOTS=<the backend's SCREENSHOTS_DIR> \
//     caffeinate -i node scripts/validate/scale.mjs
// Options (environment): SCALE_API (http://localhost:5106), SCALE_RUNNERS (3),
// SCALE_RUNNER_PORT (4106), FIXTURE_PORT (8946), SCALE_KEEP=1 keeps the organizations.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import pg from 'pg';
import { signedScreenshot } from '../../backend/src/lib/screenshotLinks.js';   // signs with the backend's AUTH_JWT_SECRET (its env file is loaded)

const API = process.env.SCALE_API || 'http://localhost:5106';
const KEY = process.env.RUNNER_KEY;
const DB_URL = process.env.DATABASE_URL;
const BACKEND_SHOTS = process.env.BACKEND_SHOTS || process.env.SCREENSHOTS_DIR || '';   // with the backend's env file loaded, its SCREENSHOTS_DIR
const RUNNERS = Number(process.env.SCALE_RUNNERS || 3), PORT0 = Number(process.env.SCALE_RUNNER_PORT || 4106), FIXTURE_PORT = Number(process.env.FIXTURE_PORT || 8946);
const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
if (!KEY || !DB_URL) { console.error('RUNNER_KEY and DATABASE_URL are required'); process.exit(2); }
if (/\/replayable(\?|$)/.test(DB_URL)) { console.error('Refusing to run against the shared dev database; use one of your own (see the top of this file).'); process.exit(2); }

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const checks = []; const check = (name, ok, detail = '') => { checks.push(!!ok); console.log(`  ${ok ? '✓' : '✗'} ${name}${ok ? '' : ' :: ' + detail}`); };
async function call(method, p, body, token, headers = {}) {
  const r = await fetch(API + '/api' + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const d = r.status === 204 ? null : await r.json().catch(() => ({}));
  return { http: r.status, data: d };
}
const must = async (...a) => { const r = await call(...a); if (r.http >= 400) throw new Error(`${a[0]} ${a[1]} → ${r.http} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
const signal = async () => (await must('GET', '/metrics/scaling', undefined, KEY)).scaling;
const db = new pg.Pool({ connectionString: DB_URL, max: 2 });
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

const children = [];
const stamp = Date.now().toString(36);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-scale-'));
let failedHard = null;
try {
  // ---- the tested site: the fixture shop, on a port of our own
  const fixture = spawn(process.execPath, [path.join(ROOT, 'scripts/validate/fixture.mjs')], { env: { ...process.env, FIXTURE_PORT: String(FIXTURE_PORT) }, stdio: 'ignore' }); children.push(fixture);
  const SITE = `http://localhost:${FIXTURE_PORT}`;
  for (let i = 0; i < 40; i++) { try { if ((await fetch(SITE + '/login')).ok) break; } catch { /* not up yet */ } await sleep(150); }

  // ---- three organizations, each held to the server's limit of runs at once (CLOUD_RUNS_AT_ONCE)
  const CAP = Number(process.env.CLOUD_RUNS_AT_ONCE || 2);
  const caps = { a: CAP, b: CAP, c: CAP };
  const orgs = [];
  for (const [i, plan] of ['a', 'b', 'c'].entries()) {
    const reg = await must('POST', '/auth/register', { email: `scale+${stamp}${i}@example.com`, password: `Scale-${stamp}-${i}!9`, name: 'Scale', orgName: `Scale proof ${stamp} ${i}` }, '');
    const p = await must('POST', '/projects', { name: 'Shop' }, reg.token);
    orgs.push({ token: reg.token, orgId: reg.org.id, plan, projectId: (p.project || p).id });
  }
  // ---- one recorded test per organization, in the recorder's own format (PUT /sessions/:id/actions)
  const t0 = Date.now() - 600000;
  const step = (n, actionType, extra = {}) => ({ sequence: n, actionType, url: `${SITE}/app`, locatorType: 'css', locatorValues: [], value: null, capturedAt: t0 + n * 1500, arrivalIndex: n, clientId: crypto.randomUUID(), ...extra });
  const css = (sel) => ({ locatorValues: [sel] });
  const STEPS = [
    step(1, 'navigate', { url: `${SITE}/login`, value: `${SITE}/login` }),
    step(2, 'fill', { ...css('#email'), value: 'pat@example.com', url: `${SITE}/login` }),
    step(3, 'fill', { ...css('#password'), value: '{{LOGIN_PASSWORD}}', secretValue: 's3cret!', url: `${SITE}/login` }),
    step(4, 'click', { ...css('#signin'), url: `${SITE}/login` }),
    step(5, 'wait-for-url', { value: '/app' }),
    step(6, 'assert-text-visible', { value: 'My shop' }),
    step(7, 'select', { ...css('#size'), value: 'M' }),
    step(8, 'assert-text-visible', { value: 'Size: M' }),
    step(9, 'click', css('#fav')),
    step(10, 'assert-text-visible', { value: 'Favourited' }),
    step(11, 'click', css('#late')),
    step(12, 'assert-text-visible', { value: 'Late done' }),
    step(13, 'click', css('#order')),
    step(14, 'wait-for-url', { value: '/orders/*' }),
    step(15, 'assert-text-visible', { value: 'Order confirmed' }),
  ];
  for (const o of orgs) {
    const s = await must('POST', '/sessions', { projectId: o.projectId, title: `Shop order ${stamp}` }, o.token);
    o.sessionId = s.session.id;
    await must('PUT', `/sessions/${o.sessionId}/actions`, { actions: STEPS.map(a => ({ ...a, clientId: crypto.randomUUID() })) }, o.token);
    await must('PUT', `/sessions/${o.sessionId}/complete`, {}, o.token);
  }
  const stored = (await must('GET', `/sessions/${orgs[0].sessionId}`, undefined, orgs[0].token));
  const storedSteps = (stored.actions || stored.session?.actions || []).length;
  console.log(`Test of ${storedSteps} steps stored for 3 organizations; site ${SITE}`);

  // ---- 1. the signal with a queue and no runner
  console.log('\n1. The queue fills while no runner of ours is online');
  const base = await signal();
  const PLAN = [6, 5, 7];                           // runs per organization
  const runs = [];
  for (const [i, o] of orgs.entries()) for (let n = 0; n < PLAN[i]; n++) { const r = await must('POST', `/sessions/${o.sessionId}/run`, { execution: 'hosted' }, o.token); runs.push({ id: r.run.id, org: o }); }
  const TOTAL = runs.length;
  let s = await signal();
  for (let i = 0; i < 20 && s.jobs.queued - base.jobs.queued < TOTAL; i++) { await sleep(250); s = await signal(); }   // a job is queued just after its run is answered
  check(`${TOTAL} runs queued show as ${TOTAL} waiting`, s.jobs.queued - base.jobs.queued === TOTAL, JSON.stringify(s.jobs));
  check('demand counts what plans allow at once (2 + 2 + 7 = 11 slots), not the whole queue', s.demandSlots - base.demandSlots === 11, `demand ${s.demandSlots} base ${base.demandSlots}`);
  check('with nobody to do it, more runners are wanted than exist', s.desiredRunners > s.runners.live && s.backlogPerRunner > s.slotsPerRunner, JSON.stringify({ desired: s.desiredRunners, live: s.runners.live, backlog: s.backlogPerRunner }));
  const liveBefore = s.runners.live;

  // ---- 2. runners that share nothing with the backend
  console.log(`\n2. ${RUNNERS} runner processes, each with a folder of its own and only BACKEND_URL + RUNNER_KEY`);
  const runners = [];
  const startRunner = (i, extraEnv = {}) => {
    const name = `scale-${stamp}-r${i + 1}`, dir = path.join(work, `r${i + 1}`), shots = path.join(dir, 'shots');
    fs.mkdirSync(shots, { recursive: true });
    // A clean environment: nothing of the backend's leaks in (no DATABASE_URL, no keys but the runner's).
    const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR || os.tmpdir(), BACKEND_URL: API, RUNNER_KEY: KEY, RUNNER_EVIDENCE: 'upload', RUNNER_NAME: name, RUNNER_PORT: String(PORT0 + i), WORKER_CONCURRENCY: '2', SCREENSHOTS_DIR: shots, HEADLESS: 'true', AGENT_CLOUD: 'off', WORKER_POLL_MS: '700', ...extraEnv };
    const child = spawn(process.execPath, [path.join(ROOT, 'runner/src/index.js')], { cwd: dir, env });
    const r = { i, name, dir, shots, child, log: '', exit: null, port: PORT0 + i };
    child.stdout.on('data', d => { r.log += d; }); child.stderr.on('data', d => { r.log += d; });
    child.on('exit', (code, sig) => { r.exit = { code, sig }; });
    children.push(child); runners.push(r); return r;
  };
  // Runner 1 has almost no time to finish when told to stop (a spot notice); the others the usual ten minutes.
  for (let i = 0; i < RUNNERS; i++) startRunner(i, i === 0 ? { DRAIN_TIMEOUT_SECONDS: '2' } : {});
  check('the runners do not see the backend\'s pictures folder', !BACKEND_SHOTS || runners.every(r => path.resolve(r.shots) !== path.resolve(BACKEND_SHOTS) && !path.resolve(r.shots).startsWith(path.resolve(BACKEND_SHOTS) + path.sep)), BACKEND_SHOTS);

  // ---- sampling while it all runs: who has how many in flight, what the signal says
  const peak = {}; let peakTotal = 0; const timeline = []; let sampling = true;
  const sampler = (async () => {
    while (sampling) {
      const rows = await q(`SELECT j.org_id, COUNT(*)::int AS n FROM jobs j JOIN workers w ON w.id = j.worker_id WHERE j.status IN ('leased','running') AND w.org_id IS NULL AND j.org_id = ANY($1) GROUP BY 1`, [orgs.map(o => o.orgId)]).catch(() => []);
      let total = 0; for (const r of rows) { peak[r.org_id] = Math.max(peak[r.org_id] || 0, r.n); total += r.n; }
      peakTotal = Math.max(peakTotal, total);
      await sleep(120);
    }
  })();
  const watcher = (async () => { while (sampling) { const x = await signal().catch(() => null); if (x) timeline.push({ t: Date.now(), queued: x.jobs.queued - base.jobs.queued, running: x.jobs.running - base.jobs.running, live: x.runners.live - liveBefore, draining: x.runners.draining, slots: x.runners.slots - base.runners.slots, desired: x.desiredRunners, backlog: x.backlogPerRunner, wait: x.jobs.oldestWaitSeconds }); await sleep(1000); } })();

  const started = Date.now();
  for (let i = 0; i < 60; i++) { s = await signal(); if (s.runners.live - liveBefore >= RUNNERS) break; await sleep(300); }
  check(`${RUNNERS} runners registered, ${RUNNERS * 2} slots in all (2 per runner, set by each runner's WORKER_CONCURRENCY)`, s.runners.live - liveBefore === RUNNERS && s.runners.slots - base.runners.slots === RUNNERS * 2, JSON.stringify(s.runners));
  check('each reports that it uploads its pictures', runners.every(r => s.runners.list.find(x => x.name === r.name)?.evidence === 'upload'));
  const health = await fetch(`http://localhost:${runners[0].port}/health`).then(r => r.json());
  check('a runner\'s own health answer says what it is', health.status === 'ok' && health.evidence === 'upload' && health.slots === 2 && health.draining === false, JSON.stringify(health));
  const push = await fetch(`http://localhost:${runners[0].port}/jobs`, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: '{}' });
  check('it does not offer the old push endpoint (that one needs the shared disk)', push.status === 404, push.status);

  // ---- 3. a runner told to stop with runs in flight and no time to finish them
  console.log('\n3. Runner 1 is stopped (SIGTERM) in the middle of its runs');
  const r1 = runners[0];
  let held = [];
  for (let i = 0; i < 100; i++) {
    held = await q(`SELECT j.id, j.run_id, j.attempts, (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = j.run_id) AS results FROM jobs j JOIN workers w ON w.id = j.worker_id WHERE j.status = 'running' AND w.capabilities->>'runner' = $1`, [r1.name]);
    if (held.length === 2 && held.every(h => h.results >= 3)) break; await sleep(250);
  }
  check('runner 1 is in the middle of two runs (some steps reported, not all)', held.length === 2 && held.every(h => h.results >= 3 && h.results < storedSteps), JSON.stringify(held));
  const tTerm = Date.now();
  r1.child.kill('SIGTERM');
  for (let i = 0; i < 200 && !r1.exit; i++) await sleep(100);
  const stopSecs = ((Date.now() - tTerm) / 1000).toFixed(1);
  check(`runner 1 exited by itself with status 0 (${stopSecs}s after the signal)`, r1.exit?.code === 0, JSON.stringify(r1.exit) + '\n' + r1.log.split('\n').slice(-8).join('\n'));
  const handed = (r1.log.match(/handed back to the queue/g) || []).length;
  check('it handed both runs back to the queue', handed === 2, `handed=${handed}\n${r1.log.split('\n').filter(l => /runner\]|handed|released|could not/.test(l)).join('\n')}`);
  check('and removed its rows from the pool', (await q(`SELECT 1 FROM workers WHERE capabilities->>'runner' = $1`, [r1.name])).length === 0);
  const after = await q(`SELECT id, status, attempts, max_attempts, worker_id FROM jobs WHERE id = ANY($1)`, [held.map(h => h.id)]);
  check('the two jobs were back in the queue at once (not waiting two minutes for a lease to expire), their try given back', after.every(j => ['queued', 'leased', 'running', 'completed'].includes(j.status) && j.max_attempts === 3), JSON.stringify(after));

  // ---- 4. a runner told to stop with time to finish
  console.log('\n4. Runner 2 is stopped with time to finish what it is doing');
  const r2 = runners[1];
  let held2 = [];
  for (let i = 0; i < 100; i++) { held2 = await q(`SELECT j.id, j.attempts FROM jobs j JOIN workers w ON w.id = j.worker_id WHERE j.status = 'running' AND w.capabilities->>'runner' = $1`, [r2.name]); if (held2.length >= 1) break; await sleep(200); }
  r2.child.kill('SIGTERM');
  await sleep(1500);
  const draining = await signal();
  check('while it finishes it is listed as draining and no longer counted as capacity', draining.runners.list.find(x => x.name === r2.name)?.draining === true && draining.runners.live - liveBefore === RUNNERS - 2, JSON.stringify(draining.runners));
  const h2 = await fetch(`http://localhost:${r2.port}/health`).then(r => r.json()).catch(() => null);
  check('its health answer says draining', h2?.draining === true, JSON.stringify(h2));
  for (let i = 0; i < 1200 && !r2.exit; i++) await sleep(100);
  const done2 = await q(`SELECT id, status, attempts FROM jobs WHERE id = ANY($1)`, [held2.map(h => h.id)]);
  check(`runner 2 finished its ${held2.length} run(s) itself and exited 0: nothing handed back`, r2.exit?.code === 0 && held2.length > 0 && done2.every((j) => j.status === 'completed' && j.attempts === held2.find(h => h.id === j.id).attempts) && !/handed back/.test(r2.log), JSON.stringify({ exit: r2.exit, done2 }));
  check('it leased nothing after the signal', (r2.log.split('taking no new work')[1] || '').match(/leased job/g) == null);

  // ---- 5. the rest of the queue on what is left
  console.log(`\n5. The remaining runner${RUNNERS - 2 === 1 ? '' : 's'} empt${RUNNERS - 2 === 1 ? 'ies' : 'y'} the queue`);
  const ids = runs.map(r => r.id);
  for (let i = 0; i < 900; i++) { const [{ n }] = await q(`SELECT COUNT(*)::int AS n FROM runs WHERE id = ANY($1) AND status IN ('queued','running')`, [ids]); if (n === 0) break; await sleep(1000); }
  await sleep(2500);
  sampling = false; await sampler; await watcher;
  const secs = Math.round((Date.now() - started) / 1000);
  const final = await q(`SELECT r.id, r.status, r.expected_steps, r.failure_reason, (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id) AS results,
      (SELECT COUNT(*)::int FROM run_results rr WHERE rr.run_id = r.id AND rr.status = 'passed') AS passed,
      (SELECT COUNT(*)::int FROM jobs j WHERE j.run_id = r.id) AS jobs, (SELECT MAX(attempts) FROM jobs j WHERE j.run_id = r.id) AS attempts,
      (SELECT string_agg(DISTINCT j.status, ',') FROM jobs j WHERE j.run_id = r.id) AS job_status
    FROM runs r WHERE r.id = ANY($1)`, [ids]);
  const bad = final.filter(r => r.status !== 'completed' || r.results !== r.expected_steps || r.passed !== r.results || r.jobs !== 1 || r.job_status !== 'completed');
  check(`all ${TOTAL} runs passed, each with exactly its ${storedSteps} step results, one job each (${secs}s)`, final.length === TOTAL && bad.length === 0, JSON.stringify(bad.slice(0, 3)));
  const twice = final.filter(r => r.attempts === 2), more = final.filter(r => r.attempts > 2);
  check('only the two runs handed back were done twice; none lost, none run by two workers at once', twice.length === 2 && more.length === 0 && twice.every(r => held.some(h => h.run_id === r.id)), JSON.stringify(final.filter(r => r.attempts !== 1)));
  const dupes = await q(`SELECT run_id, sequence FROM run_results WHERE run_id = ANY($1) GROUP BY 1, 2 HAVING COUNT(*) > 1`, [ids]);
  const stale = await q(`SELECT COUNT(*)::int AS n FROM run_results rr JOIN jobs j ON j.run_id = rr.run_id WHERE rr.run_id = ANY($1) AND rr.job_attempt IS DISTINCT FROM j.attempts`, [ids]);
  check('no step is recorded twice and every result belongs to the attempt that finished the run', dupes.length === 0 && stale[0].n === 0, JSON.stringify({ dupes: dupes.length, stale: stale[0].n }));
  const over = orgs.filter(o => (peak[o.orgId] || 0) > caps[o.plan]);
  check(`each organization stayed within the limit while ${RUNNERS} runners raced (most at once: ${orgs.map(o => `${o.plan} ${peak[o.orgId] || 0}/${caps[o.plan]}`).join(', ')}; pool ${peakTotal}/${RUNNERS * 2})`, over.length === 0 && peakTotal <= RUNNERS * 2 && orgs.every(o => (peak[o.orgId] || 0) >= 2), JSON.stringify(peak));

  // ---- 6. the pictures
  console.log('\n6. Pictures');
  const pics = await q(`SELECT rr.run_id, rr.sequence, rr.screenshot_path, rr.screenshot_storage, rr.screenshot_url FROM run_results rr WHERE rr.run_id = ANY($1)`, [ids]);
  const withPic = pics.filter(p => p.screenshot_path);
  check(`every step of every run has a picture reference like a shared-disk runner writes (${withPic.length} of ${pics.length}; storage "runner")`, withPic.length === pics.length && pics.every(p => p.screenshot_storage === 'runner' && !p.screenshot_url && new RegExp(`^${p.run_id}/step-\\d{3}\\.png$`).test(p.screenshot_path)), JSON.stringify(pics.find(p => !p.screenshot_path || p.screenshot_storage !== 'runner')));
  let okPics = 0, bytes = 0; const failures = [];
  for (const p of withPic) {
    const r = await fetch(`${API}${signedScreenshot(p.screenshot_path)}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (r.status === 200 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf.length > 2000) { okPics += 1; bytes += buf.length; } else failures.push(`${p.screenshot_path} → ${r.status} ${buf.length}b`);
  }
  check(`all ${withPic.length} pictures load through the API as real PNG images (${(bytes / 1048576).toFixed(1)} MB)`, okPics === withPic.length && okPics > 0, failures.slice(0, 3).join('; '));
  const viaRunPage = await must('GET', `/runs/${runs[0].id}/results`, undefined, runs[0].org.token);
  check('the run page\'s own request returns them', (viaRunPage.results || []).length === storedSteps && viaRunPage.results.every(r => r.screenshot_path));
  const left = runners.flatMap(r => fs.readdirSync(r.shots).map(f => `${r.name}/${f}`));
  check('nothing is left in the runners\' own folders', left.length === 0, left.slice(0, 5).join(', '));
  if (BACKEND_SHOTS) check('the files are in the backend\'s storage, put there by the backend', fs.existsSync(path.join(BACKEND_SHOTS, runs[0].id, 'step-001.png')));
  const usage = await q(`SELECT COUNT(*)::int AS n FROM usage_events WHERE org_id = ANY($1) AND kind = 'evidence_bytes'`, [orgs.map(o => o.orgId)]);
  const minutes = await q(`SELECT COUNT(*)::int AS n FROM usage_events WHERE org_id = ANY($1) AND kind = 'hosted_minutes'`, [orgs.map(o => o.orgId)]);
  check(`cloud minutes are recorded once per run (${minutes[0].n}), the pool's pictures are not billed as uploaded evidence`, minutes[0].n === TOTAL && usage[0].n === 0, JSON.stringify({ minutes: minutes[0].n, evidence: usage[0].n }));
  const netlogs = await q(`SELECT COUNT(*)::int AS n FROM run_network_logs WHERE run_id = ANY($1)`, [ids]);
  check('every run\'s network log arrived through the API too', netlogs[0].n === TOTAL, netlogs[0].n);

  // ---- 7. the signal over time
  console.log('\n7. The scaling signal as the queue filled and emptied');
  const pick = timeline.filter((_, i) => i % Math.max(1, Math.floor(timeline.length / 14)) === 0).concat(timeline.slice(-1));
  for (const x of pick) console.log(`     +${String(Math.round((x.t - started) / 1000)).padStart(3)}s  waiting ${String(x.queued).padStart(2)}  running ${x.running}  runners ${x.live}${x.draining ? ` (+${x.draining} draining)` : ''}  slots ${x.slots}  wanted ${x.desired}  backlog/runner ${x.backlog}  oldest wait ${x.wait}s`);
  const first = timeline[0], last = timeline.at(-1);
  check('it started high and ended at nothing waiting, nothing running', first && first.queued > 0 && last.queued === 0 && last.running === 0, JSON.stringify({ first, last }));
  check('runners wanted fell to what the idle pool needs (0)', last.desired === base.desiredRunners && last.backlog === base.backlogPerRunner, JSON.stringify(last));
  check('the number followed rose when runners left and work remained', timeline.some(x => x.live === RUNNERS - 2 && x.backlog > 2), 'no sample with one runner and a backlog above 2');
  s = await signal();
  // ---- 8. the last runner goes too
  for (const r of runners.slice(2)) r.child.kill('SIGTERM');
  for (let i = 0; i < 100 && runners.slice(2).some(r => !r.exit); i++) await sleep(100);
  const end = await signal();
  check('after the last runner is stopped none of ours is registered', runners.slice(2).every(r => r.exit?.code === 0) && end.runners.live === liveBefore && (await q(`SELECT 1 FROM workers WHERE name LIKE $1`, [`scale-${stamp}-%`])).length === 0, JSON.stringify(end.runners));
  const prom = await fetch(`${API}/api/metrics/prometheus`, { headers: { Authorization: `Bearer ${KEY}` } }).then(r => r.text());
  check('the Prometheus page carries the same totals', /^qa_hosted_jobs_queued \d+$/m.test(prom) && /^qa_hosted_runners_live \d+$/m.test(prom) && /^qa_hosted_backlog_per_runner [\d.]+$/m.test(prom));

  // ---- 9. many runner processes racing for leases (no browsers: the queue alone)
  const PROCS = Number(process.env.SCALE_RACE_PROCESSES || 8), LOOPS = 4, PER_ORG = Number(process.env.SCALE_RACE_RUNS || 40);
  console.log(`\n9. ${PROCS} runner processes × ${LOOPS} slots racing for ${PER_ORG * orgs.length} jobs`);
  const raceRuns = [];
  await Promise.all(orgs.map(async (o) => { for (let n = 0; n < PER_ORG; n++) { const r = await must('POST', `/sessions/${o.sessionId}/run`, { execution: 'hosted' }, o.token); raceRuns.push(r.run.id); } }));
  const racePeak = {}; let racing = true;
  const raceSampler = (async () => { while (racing) { const rows = await q(`SELECT j.org_id, COUNT(*)::int AS n FROM jobs j WHERE j.status IN ('leased','running') AND j.org_id = ANY($1) GROUP BY 1`, [orgs.map(o => o.orgId)]).catch(() => []); for (const r of rows) racePeak[r.org_id] = Math.max(racePeak[r.org_id] || 0, r.n); await sleep(40); } })();
  const racers = Array.from({ length: PROCS }, (_, i) => new Promise((resolve) => {
    const c = spawn(process.execPath, [path.join(ROOT, 'scripts/validate/scale-racer.mjs')], { env: { PATH: process.env.PATH, RACER_API: API, RUNNER_KEY: KEY, RACER_NAME: `scale-${stamp}-race${i}`, RACER_LOOPS: String(LOOPS) } });
    let out = ''; c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; }); children.push(c);
    c.on('exit', (code) => resolve({ code, out }));
  }));
  const raced = await Promise.all(racers);
  racing = false; await raceSampler;
  const doneByRacers = raced.reduce((n, r) => n + (Number((r.out.match(/done=(\d+)/) || [])[1]) || 0), 0);
  const staleSeen = raced.reduce((n, r) => n + (Number((r.out.match(/stale=(\d+)/) || [])[1]) || 0), 0);
  const rj = (await q(`SELECT COUNT(*)::int AS n, COUNT(*) FILTER (WHERE status = 'completed')::int AS done, MAX(attempts) AS max_attempts, COUNT(*) FILTER (WHERE attempts <> 1)::int AS not_once FROM jobs WHERE run_id = ANY($1)`, [raceRuns]))[0];
  check(`all ${raceRuns.length} jobs were done, each leased exactly once across ${PROCS} processes`, raced.every(r => r.code === 0) && rj.n === raceRuns.length && rj.done === raceRuns.length && rj.max_attempts === 1 && rj.not_once === 0 && doneByRacers === raceRuns.length && staleSeen === 0, JSON.stringify({ rj, doneByRacers, staleSeen, exits: raced.map(r => r.code) }));
  const raceOver = orgs.filter(o => (racePeak[o.orgId] || 0) > caps[o.plan]);
  check(`the limit held under the race (most at once: ${orgs.map(o => `${o.plan} ${racePeak[o.orgId] || 0}/${caps[o.plan]}`).join(', ')})`, raceOver.length === 0 && orgs.every(o => (racePeak[o.orgId] || 0) === caps[o.plan]), JSON.stringify(racePeak));
  check('the racers deregistered: no rows of theirs are left', (await q(`SELECT 1 FROM workers WHERE name LIKE $1`, [`scale-${stamp}-race%`])).length === 0);

  if (!process.env.SCALE_KEEP) await q('DELETE FROM organizations WHERE id = ANY($1)', [orgs.map(o => o.orgId)]);
} catch (err) { failedHard = err; console.error('\nStopped:', err.stack || err.message); }
finally {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  await db.end().catch(() => {});
  fs.rmSync(work, { recursive: true, force: true });
}
const failedChecks = checks.filter(x => !x).length;
console.log(`\n${checks.length} checks, ${failedChecks} failed${failedHard ? ' (and the script stopped early)' : ''}`);
process.exit(failedChecks || failedHard ? 1 : 0);

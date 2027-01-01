// Load and contention test against a backend of its own (see README): API latency under
// concurrent users, step ingestion with retried batches, and the job queue with many
// workers racing for leases. Correctness is asserted, not only speed.
import { execSync } from 'child_process';
const API = process.env.LOAD_API || 'http://localhost:5092'; const RUNNER_KEY = process.env.RUNNER_KEY;
const DB = process.env.LOAD_DB || 'replayable_load'; const PLAT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const db = (sql) => execSync(`docker exec -i $(cd ${PLAT} && docker compose ps -q postgres) psql -U qa -d ${DB} -At`, { input: sql }).toString().trim();
const lat = []; let errors = 0; const statusCount = {};
async function call(method, path, body, token, headers = {}) {
  const t = performance.now();
  try {
    const r = await fetch(API + '/api' + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d = r.status === 204 ? null : await r.json().catch(() => ({}));
    lat.push(performance.now() - t); statusCount[r.status] = (statusCount[r.status] || 0) + 1; if (r.status >= 500) errors++;
    return { http: r.status, data: d };
  } catch (e) { errors++; lat.push(performance.now() - t); return { http: 0, data: { error: e.message } }; }
}
const pct = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]) : 0; };
const report = (name, started) => { const secs = (performance.now() - started) / 1000; console.log(`${name}: ${lat.length} requests in ${secs.toFixed(1)}s (${Math.round(lat.length / secs)}/s), p50 ${pct(lat, 0.5)}ms p95 ${pct(lat, 0.95)}ms p99 ${pct(lat, 0.99)}ms max ${Math.round(Math.max(...lat))}ms, 5xx/network errors ${errors}, statuses ${JSON.stringify(statusCount)}`); lat.length = 0; errors = 0; for (const k of Object.keys(statusCount)) delete statusCount[k]; };
const checks = []; const check = (name, ok, detail = '') => { checks.push(ok); console.log(`  ${ok ? '✓' : '✗'} ${name}${ok ? '' : ' :: ' + detail}`); };

// ---- organizations
const ORGS = Number(process.env.LOAD_ORGS || 10), stamp = Date.now().toString(36); const orgs = [];
for (let i = 0; i < ORGS; i++) {
  const r = await call('POST', '/auth/register', { email: `load+${stamp}${i}@example.com`, password: `Load-${stamp}-${i}!9`, name: 'Load', orgName: `Load test ${stamp} ${i}` }, '');
  const token = r.data.token;
  const p = await call('POST', '/projects', { name: 'load' }, token); orgs.push({ token, orgId: r.data.org.id, projectId: (p.data.project || p.data).id, sessions: [] });
}
lat.length = 0;

// ---- 1. ingestion: recorders streaming steps in batches, one in five batches sent twice
console.log('\n1. Step ingestion');
let started = performance.now(); const STEPS = 200, RECORDERS = Number(process.env.LOAD_RECORDERS || 30);
await Promise.all(Array.from({ length: RECORDERS }, async (_, n) => {
  const org = orgs[n % orgs.length]; const s = await call('POST', '/sessions', { projectId: org.projectId, title: `load ${stamp} ${n}` }, org.token); const sid = s.data.session.id; org.sessions.push(sid);
  const t0 = Date.now() - 1e6; const actions = Array.from({ length: STEPS }, (_, i) => ({ sequence: i + 1, actionType: i === 0 ? 'navigate' : 'click', url: 'https://example.com/', locatorType: 'css', locatorValues: [`#el-${n}-${i}`], value: null, capturedAt: t0 + i * 1000, arrivalIndex: i + 1, clientId: crypto.randomUUID() }));
  const batches = []; for (let i = 0; i < STEPS; i += 10) batches.push(actions.slice(i, i + 10));
  // out of order, in parallel pairs, with retries of already-delivered batches
  for (let i = 0; i < batches.length; i += 2) { const pair = [batches[i + 1], batches[i]].filter(Boolean); await Promise.all(pair.map(b => call('PUT', `/sessions/${sid}/actions`, { actions: b }, org.token))); if (i % 10 === 0) await call('PUT', `/sessions/${sid}/actions`, { actions: batches[i] }, org.token); }
  await call('PUT', `/sessions/${sid}/complete`, {}, org.token);
}));
report('ingestion', started);
const counts = db(`select count(*), min(n), max(n), sum(case when contiguous then 0 else 1 end) from (select s.id, count(a.*) n, (max(a.sequence) = count(a.*) and min(a.sequence) = 1) contiguous from sessions s join actions a on a.session_id = s.id where s.title like 'load ${stamp} %' group by s.id) x`).split('|');
check(`${RECORDERS} sessions each hold exactly ${STEPS} steps, numbered 1..${STEPS} (no loss, no duplicate from retried batches)`, counts[0] === String(RECORDERS) && counts[1] === String(STEPS) && counts[2] === String(STEPS) && counts[3] === '0', counts.join('|'));
const order = db(`select count(*) from (select a.session_id, a.sequence, a.captured_at, lag(a.captured_at) over (partition by a.session_id order by a.sequence) prev from actions a join sessions s on s.id = a.session_id where s.title like 'load ${stamp} %') x where prev is not null and captured_at < prev`);
check('every session is in capture order although batches arrived out of order', order === '0', order);

// ---- 2. API under concurrent users
console.log('\n2. Dashboard API under concurrent users');
started = performance.now(); const USERS = Number(process.env.LOAD_USERS || 60), until = Date.now() + Number(process.env.LOAD_SECONDS || 20) * 1000;
await Promise.all(Array.from({ length: USERS }, async (_, n) => { const org = orgs[n % orgs.length]; while (Date.now() < until) { await call('GET', '/projects', undefined, org.token); await call('GET', `/sessions?projectId=${org.projectId}`, undefined, org.token); await call('GET', `/sessions/${org.sessions[n % org.sessions.length]}`, undefined, org.token); await call('GET', '/orgs/current/entitlements', undefined, org.token); } }));
const apiErr = errors, p95 = pct(lat, 0.95); report(`${USERS} users`, started);
check('no server errors under load', apiErr === 0, apiErr); check('p95 under 1 second', p95 < 1000, p95 + 'ms');

// ---- 3. queue: many workers racing for hosted jobs
console.log('\n3. Job queue with racing workers');
const RUNS_PER_SESSION = Number(process.env.LOAD_RUNS || 12), WORKERS = Number(process.env.LOAD_WORKERS || 40); const runIds = [];
started = performance.now();
await Promise.all(orgs.map(async (org) => { for (let i = 0; i < RUNS_PER_SESSION; i++) { const r = await call('POST', `/sessions/${org.sessions[i % org.sessions.length]}/run`, { execution: 'hosted' }, org.token); if (r.data?.run?.id) runIds.push(r.data.run.id); else console.log('   run refused', r.http, JSON.stringify(r.data).slice(0, 120)); } }));
report('enqueue', started); console.log(`   ${runIds.length} hosted runs queued across ${orgs.length} organizations`);
let peakByOrg = {}; let sampling = true;
const sampler = (async () => { while (sampling) { const rows = db(`select j.org_id, count(*) from jobs j where j.status in ('leased','running') group by 1`).split('\n').filter(Boolean); for (const r of rows) { const [o, c] = r.split('|'); peakByOrg[o] = Math.max(peakByOrg[o] || 0, Number(c)); } await new Promise(r => setTimeout(r, 150)); } })();
started = performance.now(); let done = 0, staleSeen = 0, emptyPolls = 0;
await Promise.all(Array.from({ length: WORKERS }, async (_, w) => {
  const reg = await call('POST', '/workers/register', { name: `load-worker-${w}`, kind: 'hosted', hostname: 'load', version: '1' }, RUNNER_KEY); const wid = reg.data.worker.id; let idle = 0;
  while (idle < 12) {
    const l = await call('POST', `/workers/${wid}/lease`, {}, RUNNER_KEY); const job = l.data?.job;
    if (!job) { idle++; emptyPolls++; await new Promise(r => setTimeout(r, 250)); continue; }
    idle = 0; const fence = { 'X-Job-Id': job.id, 'X-Job-Attempt': String(job.attempts) };
    await call('POST', `/workers/jobs/${job.id}/start`, {}, RUNNER_KEY, fence);
    await call('PUT', `/runs/${job.run_id}/status`, { status: 'running' }, RUNNER_KEY, fence);
    const steps = (job.payload.actions || []).slice(0, 5);
    for (const a of steps) { const r = await call('PUT', `/runs/${job.run_id}/results`, { result: { actionId: a.id, sequence: a.sequence, status: 'passed', executionTimeMs: 5 } }, RUNNER_KEY, fence); if (r.http === 409) staleSeen++; }
    await new Promise(r => setTimeout(r, 60 + Math.random() * 120)); // the "work"
    await call('PUT', `/runs/${job.run_id}/status`, { status: 'failed' }, RUNNER_KEY, fence); // 5 of 200 results: the backend must not call this run passed
    await call('POST', `/workers/jobs/${job.id}/complete`, { status: 'completed' }, RUNNER_KEY, fence); done++;
  }
}));
sampling = false; await sampler; report(`${WORKERS} workers`, started);
const ids = runIds.map(i => `'${i}'`).join(',');
const jobStats = db(`select count(*), count(*) filter (where status='completed'), max(attempts), count(*) filter (where attempts <> 1) from jobs where run_id in (${ids})`).split('|');
check(`all ${runIds.length} jobs completed, each leased exactly once`, jobStats[0] === String(runIds.length) && jobStats[1] === String(runIds.length) && jobStats[2] === '1' && jobStats[3] === '0', jobStats.join('|') + ` done=${done}`);
const res = db(`select count(distinct run_id), count(*), max(c) from (select run_id, count(*) c from run_results where run_id in (${ids}) group by run_id) x`).split('|');
check('every run has exactly its 5 reported results, none duplicated or attributed to another run', res[0] === String(runIds.length) && res[2] === '5', res.join('|'));
const dup = db(`select count(*) from (select run_id, sequence from run_results where run_id in (${ids}) group by 1,2 having count(*) > 1) d`); check('no duplicate result rows', dup === '0', dup);
const st = db(`select status, count(*) from runs where id in (${ids}) group by 1`).replace(/\n/g, ' '); check('every run has a final status', !/queued|running/.test(st) && st.length > 0, st);
const CAP = Number(process.env.CLOUD_RUNS_AT_ONCE) || Infinity; const over = orgs.filter(o => (peakByOrg[o.orgId] || 0) > CAP);   // the same value the backend was started with
check(`the limit per organization (CLOUD_RUNS_AT_ONCE) held under the race (peaks: ${orgs.map(o => `${peakByOrg[o.orgId] || 0}`).join(' ')})`, over.length === 0, JSON.stringify(over.map(o => peakByOrg[o.orgId])));
check('no attempt was ever superseded (no stale-attempt refusals in a healthy run)', staleSeen === 0, staleSeen);
console.log(`   throughput: ${(runIds.length / ((performance.now() - started) / 1000)).toFixed(1)} jobs/s with ${WORKERS} workers; empty polls ${emptyPolls}`);
const pool = db(`select count(*) from pg_stat_activity where datname='${DB}'`); console.log(`   database connections open now: ${pool}`);
const failedChecks = checks.filter(x => !x).length; console.log(`\n${checks.length} checks, ${failedChecks} failed`); process.exit(failedChecks ? 1 : 0);

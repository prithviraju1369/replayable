// The AI agent in the cloud on a runner that shares nothing with the backend: one run taken,
// done and saved over the API alone, and one run cut short because its runner is stopped.
// The model is a SCRIPTED STAND-IN served by this file (two "wait" turns, then done): this
// proves the transport and the stop behaviour, not the quality of a real model's plans.
//
// The backend (own database, see scale.mjs) must be started with
//   AGENT_OPENAI_BASE_URL=http://localhost:8947/v1  OPENAI_API_KEY=stand-in
// Then: RUNNER_KEY=… DATABASE_URL=… caffeinate -i node scripts/validate/scale-agent.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import pg from 'pg';

const API = process.env.SCALE_API || 'http://localhost:5106', KEY = process.env.RUNNER_KEY, DB_URL = process.env.DATABASE_URL;
const MODEL_PORT = Number(process.env.SCALE_MODEL_PORT || 8947), FIXTURE_PORT = Number(process.env.FIXTURE_PORT || 8946), RUNNER_PORT = Number(process.env.SCALE_RUNNER_PORT || 4106) + 9;
const ROOT = new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
if (!KEY || !DB_URL) { console.error('RUNNER_KEY and DATABASE_URL are required'); process.exit(2); }
if (/\/replayable(\?|$)/.test(DB_URL)) { console.error('Refusing to run against the shared dev database.'); process.exit(2); }
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const checks = []; const check = (name, ok, detail = '') => { checks.push(!!ok); console.log(`  ${ok ? '✓' : '✗'} ${name}${ok ? '' : ' :: ' + detail}`); };
async function call(method, p, body, token) {
  const r = await fetch(API + '/api' + p, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { http: r.status, data: await r.json().catch(() => ({})) };
}
const must = async (...a) => { const r = await call(...a); if (r.http >= 400) throw new Error(`${a[0]} ${a[1]} → ${r.http} ${JSON.stringify(r.data).slice(0, 300)}`); return r.data; };
const db = new pg.Pool({ connectionString: DB_URL, max: 2 });
const q = async (sql, params = []) => (await db.query(sql, params)).rows;

// ---- the stand-in model: an OpenAI-compatible /chat/completions
let plans = 0, validations = 0, slow = false;
const model = http.createServer((req, res) => {
  let body = ''; req.on('data', d => { body += d; });
  req.on('end', async () => {
    let system = ''; try { system = String(JSON.parse(body).messages?.[0]?.content || ''); } catch { /* not JSON */ }
    let answer;
    if (/You validate whether/.test(system)) { validations += 1; answer = { success: true, observation: 'The page is as expected.' }; }
    else { plans += 1; if (slow) await sleep(1500); answer = { reasoning: 'Scripted stand-in.', plan: 'Wait, then finish.', action: { type: 'wait', value: '300' }, done: !slow && plans >= 2, hitl_required: false, hitl_reason: null }; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }], usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 } }));
  });
}).listen(MODEL_PORT);

const children = []; const stamp = Date.now().toString(36);
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'qa-scale-agent-'));
let failedHard = null;
try {
  const fixture = spawn(process.execPath, [path.join(ROOT, 'scripts/validate/fixture.mjs')], { env: { ...process.env, FIXTURE_PORT: String(FIXTURE_PORT) }, stdio: 'ignore' }); children.push(fixture);
  const SITE = `http://localhost:${FIXTURE_PORT}`;
  for (let i = 0; i < 40; i++) { try { if ((await fetch(SITE + '/login')).ok) break; } catch { /* not up */ } await sleep(150); }

  const reg = await must('POST', '/auth/register', { email: `scale-agent+${stamp}@example.com`, password: `Scale-${stamp}!9`, name: 'Scale', orgName: `Scale agent ${stamp}` }, '');
  const token = reg.token;
  const project = await must('POST', '/projects', { name: 'Agent' }, token); const projectId = (project.project || project).id;

  const name = `scale-${stamp}-agent`;
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR || os.tmpdir(), BACKEND_URL: API, RUNNER_KEY: KEY, RUNNER_EVIDENCE: 'upload', RUNNER_NAME: name, RUNNER_PORT: String(RUNNER_PORT), WORKER_CONCURRENCY: '1', AGENT_CLOUD_SLOTS: '1', DRAIN_TIMEOUT_SECONDS: '2', HEADLESS: 'true' };
  const runner = { log: '', exit: null };
  runner.child = spawn(process.execPath, [path.join(ROOT, 'runner/src/index.js')], { cwd: work, env }); children.push(runner.child);
  runner.child.stdout.on('data', d => { runner.log += d; }); runner.child.stderr.on('data', d => { runner.log += d; });
  runner.child.on('exit', (code) => { runner.exit = { code }; });

  const eventsOf = async (id) => { const all = []; let after = 0; for (;;) { const r = await must('GET', `/agent/cloud/${id}/events?after=${after}`, undefined, token); all.push(...r.events); if (r.events.length < 500) return { events: all, active: r.active, shot: r.shot }; after = r.events.at(-1).seq; } };
  const waitFor = async (id, pred, secs = 90) => { for (let i = 0; i < secs * 2; i++) { const r = await eventsOf(id); if (pred(r)) return r; await sleep(500); } return eventsOf(id); };

  console.log('1. A run asked for from a browser tab is taken by the remote runner and saved');
  const first = (await must('POST', '/agent/cloud', { instruction: 'Open the sign-in page and wait.', targetUrl: `${SITE}/login`, projectId }, token)).run;
  let r = await waitFor(first.id, x => x.events.some(e => e.type === 'HITL_REVIEW') || !x.active);
  const types = r.events.map(e => e.type);
  check('the runner took it and the person sees the run going (events over the API)', types.includes('RUN_STARTED') && types.includes('HITL_REVIEW'), types.join(','));
  check('pictures of the browser arrive without a shared disk', !!r.shot && /^data:image\/jpeg;base64,/.test(r.shot.data_url || r.shot.dataUrl || JSON.stringify(r.shot).match(/data:image\/jpeg;base64,[A-Za-z0-9+/]{20}/)?.[0] || ''), JSON.stringify(r.shot || null).slice(0, 120));
  check('the model was asked through the backend (stand-in: plans and checks counted)', plans >= 2 && validations >= 1, JSON.stringify({ plans, validations }));
  const sig = (await must('GET', '/metrics/scaling', undefined, KEY)).scaling;
  check('the scaling signal shows the agent run and the runner\'s agent slot', sig.agent.running >= 1 && sig.runners.list.find(x => x.name === name)?.agentSlots === 1, JSON.stringify({ agent: sig.agent, runner: sig.runners.list.find(x => x.name === name) }));
  await must('POST', `/agent/cloud/${first.id}/command`, { cmd: 'confirm', exclude: [] }, token);
  r = await waitFor(first.id, x => !x.active);
  check('Save ends it as saved', r.events.at(-1)?.type === 'COMMITTED', r.events.slice(-3).map(e => `${e.type} ${JSON.stringify(e.payload).slice(0, 160)}`).join(' | '));
  const [saved] = await q(`SELECT s.id, s.status, (SELECT COUNT(*)::int FROM actions a WHERE a.session_id = s.id) AS steps FROM agent_cloud_runs r JOIN sessions s ON s.id = r.session_id WHERE r.id = $1`, [first.id]);
  check('the test it recorded is in the project, finished, with its steps', saved && saved.status === 'completed' && saved.steps >= 2, JSON.stringify(saved || null));

  console.log('2. The runner is stopped while a second run is going');
  slow = true; plans = 0;
  const second = (await must('POST', '/agent/cloud', { instruction: 'Keep waiting on the sign-in page.', targetUrl: `${SITE}/login`, projectId }, token)).run;
  await waitFor(second.id, x => x.events.some(e => e.type === 'RUN_STARTED') && plans >= 2, 60);
  const t = Date.now();
  runner.child.kill('SIGTERM');
  for (let i = 0; i < 300 && !runner.exit; i++) await sleep(100);
  check(`the runner exited by itself with status 0 (${((Date.now() - t) / 1000).toFixed(1)}s after the signal)`, runner.exit?.code === 0, JSON.stringify(runner.exit) + '\n' + runner.log.split('\n').slice(-10).join('\n'));
  r = await eventsOf(second.id);
  const why = r.events.find(e => e.type === 'NOTICE' && /taken out of service/.test(e.payload?.text || ''));
  check('the person is told why their run ended, at once (not after two minutes of silence), and it ends as discarded', !r.active && !!why && r.events.at(-1)?.type === 'DISCARDED', r.events.slice(-3).map(e => `${e.type} ${JSON.stringify(e.payload).slice(0, 120)}`).join(' | '));
  const [left] = await q(`SELECT r.status, r.session_id, (SELECT status FROM sessions s WHERE s.id = r.session_id) AS session_status FROM agent_cloud_runs r WHERE r.id = $1`, [second.id]);
  check('the half-made test was removed', left.status === 'ended' && left.session_status == null, JSON.stringify(left));
  check('the runner\'s rows are gone from the pool', (await q(`SELECT 1 FROM workers WHERE capabilities->>'runner' = $1`, [name])).length === 0);
  if (!process.env.SCALE_KEEP) await q('DELETE FROM organizations WHERE id = $1', [reg.org.id]);
} catch (err) { failedHard = err; console.error('\nStopped:', err.stack || err.message); }
finally {
  for (const c of children) { try { c.kill('SIGKILL'); } catch { /* gone */ } }
  model.close(); await db.end().catch(() => {}); fs.rmSync(work, { recursive: true, force: true });
}
const failedChecks = checks.filter(x => !x).length;
console.log(`\n${checks.length} checks, ${failedChecks} failed${failedHard ? ' (and the script stopped early)' : ''}`);
process.exit(failedChecks || failedHard ? 1 : 0);

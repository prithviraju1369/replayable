// Screenshot the live UIs for a design review.
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const out = process.argv[2];
const token = fs.readFileSync('/tmp/qa-live-token', 'utf8').trim();
const liveProject = fs.readFileSync('/tmp/qa-live-project', 'utf8').trim();
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 860 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();

async function shot(name, url, { before } = {}) {
  await page.goto(url, { waitUntil: 'networkidle' }).catch(() => {});
  if (before) await before();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
  console.log('shot', name);
}

// Dashboard: signed out, then signed in
await shot('dash-login', 'http://localhost:3000/');
await page.evaluate((t) => localStorage.setItem('qa_auth_token', t), token);
await shot('dash-projects', 'http://localhost:3000/');
await shot('dash-sessions', `http://localhost:3000/projects/${liveProject}/sessions`);
await shot('dash-runs', `http://localhost:3000/projects/${liveProject}/runs`);
await shot('dash-settings', 'http://localhost:3000/settings');
await shot('dash-plan', 'http://localhost:3000/plan');
await shot('dash-workers', 'http://localhost:3000/workers');
await shot('dash-environments', 'http://localhost:3000/environments');
// first session + its latest run
const sessions = await page.evaluate(async (pid) => {
  const r = await fetch(`http://localhost:5001/api/sessions?projectId=${pid}`, { headers: { Authorization: 'Bearer ' + localStorage.getItem('qa_auth_token') } });
  return (await r.json()).sessions;
}, liveProject);
if (sessions?.[0]) {
  await shot('dash-session-detail', `http://localhost:3000/sessions/${sessions[0].id}`);
  const runs = await page.evaluate(async (sid) => {
    const r = await fetch(`http://localhost:5001/api/runs?sessionId=${sid}`, { headers: { Authorization: 'Bearer ' + localStorage.getItem('qa_auth_token') } });
    return (await r.json()).runs;
  }, sessions[0].id);
  if (runs?.[0]) await shot('dash-run-results', `http://localhost:3000/runs/${runs[0].id}/results`);
}

// Agent UI: signed out and signed in
await shot('agent-signed-out', 'http://localhost:8765/');
await page.evaluate((t) => localStorage.setItem('qa_agent_platform_token', t), token);
await shot('agent-signed-in', 'http://localhost:8765/');

// Desktop renderer with a stubbed bridge
const renderer = new URL('../../desktop/src/renderer/index.html', import.meta.url).href;
await page.addInitScript(() => {
  const status = { version: '1.0.0', signedIn: true, userLabel: 'pritu-live@example.test', orgName: 'Live Org', apiUrl: 'http://localhost:5001', workerKeyPresent: true, workerState: 'running', evidence: 'device', workerLog: ['17:30:01 [worker] registered as desktop "pritu-laptop"', '17:30:12 [worker] leased job 146af708 (run 146af708)', '17:30:19 [worker] job completed'], schedules: [{ id: '1', sessionId: 's', title: 'Live Org / Queue smoke', everyMinutes: 60, enabled: true, lastRunAt: new Date().toISOString() }] };
  window.qa = { status: async () => status, onStatus: () => {}, getSettings: async () => ({ apiUrl: 'http://localhost:5001', autoStartWorker: true }), listSessions: async () => ({ ok: true, sessions: [{ id: 's', title: 'Queue smoke', project: 'Live Org', status: 'completed' }] }), updateSettings: async () => ({ ok: true }), setSchedules: async () => ({ ok: true }), triggerRun: async () => ({ ok: true }), login: async () => ({ ok: true }), logout: async () => ({ ok: true }), createWorkerKey: async () => ({ ok: true }), startWorker: async () => ({ ok: true }), stopWorker: async () => ({ ok: true }), openExternal: async () => {} };
});
const dpage = await ctx.newPage(); await dpage.setViewportSize({ width: 520, height: 640 });
await dpage.goto(renderer); await dpage.waitForTimeout(600);
await dpage.screenshot({ path: path.join(out, 'desktop-signed-in.png') }); console.log('shot desktop-signed-in');

// Extension popup: render popup.html with chrome stubs
const ext = new URL('../../../replayable-recorder/dist/popup.html', import.meta.url).href;
const epage = await ctx.newPage(); await epage.setViewportSize({ width: 360, height: 480 });
await epage.addInitScript(() => {
  const store = { backendUrl: 'http://localhost:5001' };
  window.chrome = { storage: { local: { get: (k, cb) => cb(Array.isArray(k) ? Object.fromEntries(k.map(x => [x, store[x]])) : { [k]: store[k] }), set: (o, cb) => { Object.assign(store, o); cb && cb(); }, remove: (k, cb) => { delete store[k]; cb && cb(); } } }, runtime: { sendMessage: async () => ({ isRecording: false }) }, tabs: { query: async () => [{ id: 1 }], create: () => {} }, action: {} };
});
await epage.goto(ext); await epage.waitForTimeout(800);
await epage.screenshot({ path: path.join(out, 'extension-popup.png') }); console.log('shot extension-popup');

await browser.close();

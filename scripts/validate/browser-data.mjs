// The run window and the data of a test, for a run in this browser: a test whose
// "sign in" step is turned off and that has one row of data was refused with "runs once for each row".
// The extension is stood in for (it only passes the test and the environment on, as the real one does);
// the server's answer is the real one.
//   node browser-data.mjs       needs the dev stack (README.md)
import { chromium } from 'playwright';
import { state, must, sleep } from './lib.mjs';

const SHOTS = process.env.QA_SHOTS || '';
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 500)}`}`); if (!ok) failed++; };
const s = state(), stamp = Date.now().toString(36), T = s.token, url = 'https://shop.example.com/';
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now() + sequence, ...extra });
const test = async (title, actions) => {
  const { session } = await must('POST', '/sessions', { projectId: s.projectId, title: `${title} ${stamp}`, metadata: { url } }, T);
  await must('PUT', `/sessions/${session.id}/actions`, { actions }, T); await must('PUT', `/sessions/${session.id}/complete`, {}, T);
  return session.id;
};
const fill = (n, sel, value) => step(n, 'fill', { locatorType: 'css', locatorValues: [sel], inputType: 'text', value });
const signIn = await test('sign in', [step(1, 'navigate'), fill(2, '#u', '{{LOGIN_Q}}')]);
const id = await test('settings menu', [step(1, 'navigate'), step(2, 'run-test', { url: null, value: JSON.stringify({ sessionId: signIn, title: 'sign in' }) }), step(3, 'click', { locatorType: 'css', locatorValues: ['#open'] })]);
const { dataset } = await must('POST', '/datasets', { name: `prod users ${stamp}`, columns: [{ name: 'LOGIN_Q' }] }, T);
const rows = [];
for (const n of ['ann', 'bob']) rows.push((await must('POST', `/datasets/${dataset.id}/rows`, { identifier: n, values: { LOGIN_Q: `${n}@example.com` } }, T)).row.id);
const data = (rowIds) => must('PUT', `/sessions/${id}/data`, { entries: [{ datasetId: dataset.id, rowIds, environmentIds: null }] }, T);
const helper = (await must('GET', `/sessions/${id}`, undefined, T)).actions[1].id;
const off = (turned_off) => must('PUT', `/sessions/actions/${helper}`, { turned_off }, T);

const b = await chromium.launch();
try {
  const p = await (await b.newContext({ viewport: { width: 1100, height: 900 } })).newPage(); p.setDefaultTimeout(8000);
  await p.addInitScript((token) => addEventListener('message', async (ev) => {
    if (ev.data?.type === 'QA_EXTENSION_PING') postMessage({ type: 'QA_EXTENSION_PONG', version: '1.0.44', signedIn: true, features: [] }, '*');
    if (ev.data?.type !== 'QA_RUN_IN_BROWSER') return;
    const { requestId, sessionId, environmentId } = ev.data;
    const r = await fetch(`/api/sessions/${sessionId}/run`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ execution: 'browser', environmentId: environmentId || undefined, recorder: '1.0.44' }) });
    const d = await r.json(); window.__answer = d;
    postMessage({ type: 'QA_RUN_IN_BROWSER_RESULT', requestId, ...(d.job ? { runId: d.run.id, total: d.job.actions.length } : { error: d.error }) }, '*');
  }), T);
  await p.goto('http://localhost:3000/'); await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]');
  await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  const dialog = p.getByRole('dialog', { name: 'Run test' });
  const open = async () => { await p.goto(`http://localhost:3000/sessions/${id}`); await p.getByRole('button', { name: /^Run( test)?$/ }).first().click(); await dialog.waitFor(); await sleep(1500); };
  const choose = async () => { const other = dialog.getByRole('button', { name: /this browser/i }).first(); if (await other.count()) await other.click(); await sleep(300); };
  const start = async () => { await dialog.locator('button[type=submit]').click(); await p.waitForURL(/\/runs\//); return p.evaluate(() => window.__answer); };
  const said = () => dialog.innerText();
  const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };

  await off(true); await data([rows[0]]); await open(); await choose(); await shot('1-off');
  check(/No step that is turned on uses this test’s data, so it runs once/.test(await said()), 'sign-in off: the data is not asked for', await said());
  let a = await start(); check(a.job?.actions?.length === 4, 'and the run starts in this browser', JSON.stringify(a));

  await off(false); await open(); await choose(); await shot('2-one-row');
  check(/Runs with the row “ann” of prod users/.test(await said()), 'sign-in on, one row: the window names the row', await said());
  a = await start(); check(a.job?.actions?.some(x => x.value === 'ann@example.com'), 'and the run types that row’s value', JSON.stringify(a));

  await data(null); await open(); await shot('3-two-rows');
  check(/This browser is not offered: this test runs once for each of its 2 rows of data/.test(await said()), 'two rows: said before the start, with what to do', await said());
  await p.setViewportSize({ width: 390, height: 800 }); await sleep(300); await shot('4-phone');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits on a phone');
} finally { await b.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);

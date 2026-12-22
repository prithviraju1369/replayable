// A run in this browser with the environment and the row of data chosen, as a run in the cloud has them
// The real extension, the dashboard's run window, the recorder's popup, and a page
// that is "prod" on one port and "staging" on another. First: a step turned off asks for no data.
//   node browser-data.mjs       needs the dev stack and a build of the extension for it (README.md)
import http from 'node:http';
import { state, must, sleep, launchExt, waitRun } from './lib.mjs';

const SHOTS = process.env.QA_SHOTS || '';
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 600)}`}`); if (!ok) failed++; };
const seen = [];     // what each site was told: [port, name typed]
const site = (port) => http.createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); if (u.pathname === '/typed') { seen.push([port, u.searchParams.get('v')]); r.end('ok'); return; }
  r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<!doctype html><title>Shop</title><label>User <input id="u"></label><button id="open" onclick="fetch('/typed?v='+encodeURIComponent(document.querySelector('#u').value))">Open</button>`);
}).listen(port);
const [PROD, STAGING] = [8994, 8995], servers = [site(PROD), site(STAGING)];
const s = state(), stamp = Date.now().toString(36), T = s.token, url = `http://localhost:${PROD}/`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now() + sequence, ...extra });
const project = (await must('POST', '/projects', { name: `Browser data ${stamp}` }, T)).project;
const test = async (title, actions) => {
  const { session } = await must('POST', '/sessions', { projectId: project.id, title: `${title} ${stamp}`, metadata: { url } }, T);
  await must('PUT', `/sessions/${session.id}/actions`, { actions }, T); await must('PUT', `/sessions/${session.id}/complete`, {}, T);
  return session.id;
};
const NAME = `LOGIN_${stamp.toUpperCase()}`;
const signIn = await test('sign in', [step(1, 'navigate'), step(2, 'fill', { locatorType: 'css', locatorValues: ['#u'], inputType: 'text', value: `{{${NAME}}}` })]);
const id = await test('settings menu', [step(1, 'navigate'), step(2, 'run-test', { url: null, value: JSON.stringify({ sessionId: signIn, title: 'sign in' }) }), step(3, 'click', { locatorType: 'css', locatorValues: ['#open'] })]);
const env = async (name, base) => { const e = (await must('POST', '/environments', { name: `${name} ${stamp}` }, T)).environment; if (base) await must('PUT', `/environments/${e.id}/variables/BASE_URL`, { value: base }, T); return e.id; };
const prod = await env('prod'), staging = await env('staging', `http://localhost:${STAGING}`);
const { dataset } = await must('POST', '/datasets', { name: `users ${stamp}`, columns: [{ name: NAME }] }, T);
for (const n of ['ann', 'bob']) await must('POST', `/datasets/${dataset.id}/rows`, { identifier: n, values: { [NAME]: `${n}@example.com` } }, T);
await must('PUT', `/sessions/${id}/data`, { entries: [{ datasetId: dataset.id, rowIds: null, environmentIds: null }] }, T);
const helper = (await must('GET', `/sessions/${id}`, undefined, T)).actions[1].id;
const off = (turned_off) => must('PUT', `/sessions/actions/${helper}`, { turned_off }, T);

const x = await launchExt();
try {
  const asked = []; x.ctx.on('page', pg => pg.on('dialog', d => { asked.push(d.message()); d.accept(); }));
  const p = await x.ctx.newPage(); p.setDefaultTimeout(10000);
  await p.goto('http://localhost:3000/'); await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]');
  await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  const shot = async (pg, n) => { if (SHOTS) await pg.screenshot({ path: `${SHOTS}/${n}.png` }); };
  const dialog = p.getByRole('dialog', { name: 'Run test' });
  const open = async () => {
    await p.bringToFront(); await p.goto(`http://localhost:3000/sessions/${id}`); await p.getByRole('button', { name: /^Run test$/ }).first().click(); await dialog.waitFor(); await sleep(1200);
    const other = dialog.getByRole('button', { name: /this browser instead/i }); if (await other.count()) { await other.click(); await sleep(600); }
  };
  const start = async () => { await dialog.getByRole('button', { name: /Start run/ }).click(); await p.waitForURL(/\/runs\/[0-9a-f-]{36}/, { timeout: 20000 }); const out = await waitRun(p.url().match(/runs\/([0-9a-f-]{36})/)[1], T, 40000); await sleep(400); return out; };
  const environment = dialog.getByLabel('Environment', { exact: true }), row = dialog.getByLabel('Data', { exact: true });

  // 1. the run window
  await open(); await environment.selectOption(prod); await sleep(700); await shot(p, '1-window');
  check((await row.locator('option').allInnerTexts()).join('|') === 'ann|bob|No data: runs as recorded' && /^ann/.test(await row.locator('option:checked').innerText()), 'the run window offers the rows, the first one chosen', (await row.locator('option').allInnerTexts()).join('|'));
  await row.selectOption({ label: 'bob' });
  let out = await start();
  check(out.run.status === 'completed' && String(seen.at(-1)) === `${PROD},bob@example.com`, 'prod and bob: the run passes and types bob', JSON.stringify([out.run.status, seen.at(-1), out.results.map(r => r.error_message)]));
  await p.getByTestId('run-data-row').waitFor(); check(/Data: bob/.test(await p.getByTestId('run-facts').innerText()), 'the run\'s page names the row', await p.getByTestId('run-facts').innerText());
  await open(); await environment.selectOption(staging); await sleep(700); out = await start();
  check(out.run.status === 'completed' && String(seen.at(-1)) === `${STAGING},ann@example.com`, 'staging: the run goes to the other address, with ann', JSON.stringify([out.run.status, seen.at(-1), out.results.map(r => r.error_message)]));
  check(asked.some(m => m.includes(`localhost:${STAGING}`)), 'and the question before it named that address', asked.join('\n'));
  await p.getByRole('button', { name: /Run again/ }).first().click(); await p.waitForURL(u => !String(u).includes(out.run.id), { timeout: 20000 });
  const again = await waitRun(p.url().match(/runs\/([0-9a-f-]{36})/)[1], T, 40000);
  check(again.run.dataset_row_id === out.run.dataset_row_id && again.run.environment_id === staging, 'Run again keeps the environment and the row', JSON.stringify([again.run.dataset_row_id, again.run.environment_id]));

  // 2. the sign-in step turned off: no data is asked for
  await off(true); await open(); await environment.selectOption(prod); await sleep(700);
  check(/^No data/.test(await row.locator('option:checked').innerText()), 'sign-in turned off: no data is suggested', await dialog.innerText());
  check(/No step that is turned on uses this test’s data/.test(await dialog.innerText()), 'and the window says why', await dialog.innerText());
  out = await start(); check(out.run.status === 'completed' && String(seen.at(-1)) === `${PROD},`, 'and the run passes without it', JSON.stringify([out.run.status, seen.at(-1)]));
  await p.setViewportSize({ width: 390, height: 800 }); await open(); await shot(p, '2-phone');
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the window fits on a phone'); await p.setViewportSize({ width: 1280, height: 900 });
  await off(false);

  // 3. the recorder's popup: a listed test, when only this browser can take it
  await x.sw.evaluate((pid) => chrome.storage.local.set({ popupProjectId: pid }), project.id);
  const pop = await x.ctx.newPage(); await pop.setViewportSize({ width: 360, height: 640 }); pop.setDefaultTimeout(10000);
  await pop.route('**/api/run-route**', r => r.fulfill({ json: { ok: true, route: { place: 'none', reason: 'offline', computers: 1 } } }));
  await pop.goto(`chrome-extension://${x.extId}/popup.html`);
  await pop.getByRole('button', { name: `Run “settings menu ${stamp}”` }).click();
  const ask = pop.locator('[data-qa-run-ask]'); await ask.waitFor(); await sleep(300); await shot(pop, '3-popup');
  await ask.getByLabel('Environment').selectOption(staging); await sleep(900);
  await ask.getByLabel('Data').selectOption({ label: 'bob' }); await shot(pop, '4-popup-chosen');
  const before = seen.length; await ask.getByRole('button', { name: 'Run test' }).click();
  for (let i = 0; i < 60 && seen.length === before; i++) await sleep(300);
  check(String(seen.at(-1)) === `${STAGING},bob@example.com` && seen.length > before, 'the popup: staging and bob are what the run uses', JSON.stringify([seen.at(-1), await pop.locator('body').innerText()]));
  check(await pop.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'the popup keeps its width');
} catch (err) { check(false, 'the walk went through', err.stack); } finally { await x.ctx.close(); servers.forEach(v => v.close()); }
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);

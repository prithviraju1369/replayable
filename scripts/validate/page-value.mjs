// "Check analytics data (dataLayer) or another JavaScript value", added on the test's page: what digitalData holds, and
// an entry that comes into dataLayer after a click; a wrong name and a wrong value say what the page had
// (own page on :8986).
//   node page-value.mjs     needs the dev stack (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { state, must, getSession, runHosted } from './lib.mjs';

const PORT = Number(process.env.QA_PAGE_VALUE_PORT || 8986), SHOTS = process.env.QA_SHOTS || '';
const server = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); r.end('<!doctype html><title>Shop</title><h1>Shop</h1><button id="buy" onclick="setTimeout(()=>dataLayer.push({event:\'purchase\',value:49.9}),400)">Buy</button><script>window.digitalData={page:{name:"home"}};window.dataLayer=[{event:"page_view"}]</script>'); }).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 400)}`}`); if (!ok) failed++; };
const s = state(), base = `http://localhost:${PORT}`, LABEL = 'Check analytics data (dataLayer) or another JavaScript value';
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now() + sequence, arrivalIndex: sequence, clientId: crypto.randomUUID(), ...extra });
const b = await chromium.launch();
try {
  const id = (await must('POST', '/sessions', { projectId: s.projectId, title: `page value ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  await must('PUT', `/sessions/${id}/actions`, { actions: [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#buy'] })] }, s.token);
  await must('PUT', `/sessions/${id}/complete`, {}, s.token);
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(8000);
  await p.goto('http://localhost:3000/'); await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]');
  await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  await p.goto(`http://localhost:3000/sessions/${id}`); await p.getByTestId('step-sentence').first().waitFor();
  const dialog = p.getByRole('dialog'), name = dialog.getByLabel(/^Its name/), add = () => dialog.getByRole('button', { name: /^Add/ }).last().click();
  const open = async () => { await p.getByRole('button', { name: 'Add step', exact: true }).click(); await p.getByTestId('step-kind').selectOption({ label: LABEL }); };
  const put = async (n, op, value) => { await name.fill(n); await dialog.getByLabel('How it should compare').selectOption({ label: op }); if (value != null) await dialog.getByLabel('What you expect').fill(value); };
  await open();
  check(await p.getByTestId('page-value-hint').isVisible(), 'it says how to write a list');
  await put('track()', 'is there'); await add();
  check(await dialog.getByText('Write only the name of the value').first().isVisible().catch(() => false), 'code is refused in words, before it is saved');
  await put('digitalData.page.name', 'is exactly', 'home');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/pv-1.png` });
  await add(); await dialog.waitFor({ state: 'detached' });
  for (const [n, value] of [['dataLayer[*].event', 'purchase'], ['digitalData.page.name', 'cart'], ['digitalData.page.nme', 'home']]) { await open(); await put(n, 'is exactly', value); await add(); await dialog.waitFor({ state: 'detached' }); }
  const steps = await getSession(id);
  check(steps.length === 6 && steps[2].value === JSON.stringify({ what: 'js', op: 'equals', name: 'digitalData.page.name', value: 'home' }), 'the four steps are at the end of the test', JSON.stringify(steps.slice(2)));
  await p.reload(); await p.getByText('one of “dataLayer[*].event” in the page’s JavaScript is “purchase”').first().waitFor();
  check(true, 'the step reads as a sentence');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/pv-2.png`, fullPage: true });
  const run = await runHosted(id), said = run.results.map(r => [r.status, r.error_message]);
  check(said.slice(0, 4).every(([st]) => st === 'passed'), 'what digitalData holds, and the entry that came after the click', JSON.stringify(said));
  check(said[4][0] === 'failed' && /the page has “home”/.test(said[4][1]), 'a wrong value says what the page had', JSON.stringify(said[4]));
  check(said[5][0] === 'failed' && /“digitalData\.page” is there, it has no “nme”/.test(said[5][1]), 'a wrong name says where it ends', JSON.stringify(said[5]));
  await p.goto(`http://localhost:3000/runs/${run.run.id}/results`);
  await p.getByText('JavaScript is “cart”').first().click();
  check(await p.getByText('the page has “home”').first().waitFor().then(() => true, () => false), 'the run page shows it', (await p.innerText('main').catch(() => '')).slice(0, 600));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/pv-3.png` });
} catch (e) { check(false, 'the script ran to its end', e.stack); } finally { await b.close(); server.close(); }
process.exit(failed ? 1 : 0);

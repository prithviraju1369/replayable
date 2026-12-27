// The screens of Stop and of a plan's shared groups, clicked through like a person does.
//   node stop-screens.mjs [folder for pictures]    needs the dev stack (README.md), dashboard on :3000; under a minute
import { chromium } from 'playwright';
import http from 'node:http';
import { state, must, sleep } from './lib.mjs';

const out = process.argv[2] || null, PORT = 8987, APP = process.env.QA_APP_URL || 'http://localhost:3000';
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end('<!doctype html><title>Slow shop</title><h1>Slow shop</h1>'); }).listen(PORT);
let failed = 0; const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state(), stamp = Date.now().toString(36), url = `http://localhost:${PORT}/`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
async function make(title, steps, more) {
  const { session } = await must('POST', '/sessions', { projectId: s.projectId, title, metadata: { url } }, s.token);
  await must('PUT', `/sessions/${session.id}/actions`, { actions: steps }, s.token); await must('PUT', `/sessions/${session.id}/complete`, {}, s.token);
  if (more) await must('PATCH', `/sessions/${session.id}`, more, s.token);
  return session.id;
}
const slow = (title, more) => make(title, [step(1, 'navigate'), step(2, 'assert-text-visible', { value: 'Slow shop' }), step(3, 'wait', { value: '40000' })], more);
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${name}.png`, fullPage: false }); };
const open = async (p) => { await page.goto(APP + p); await page.waitForLoadState('networkidle').catch(() => {}); };
try {
  await page.addInitScript(t => localStorage.setItem('qa_auth_token', t), s.token);
  // One run.
  const one = await slow(`Slow checkout ${stamp}`), run = (await must('POST', `/sessions/${one}/run`, { execution: 'hosted' }, s.token)).run.id;
  await open(`/runs/${run}/results`);
  await page.getByText(/Running step 3/).waitFor({ timeout: 30000 }); await shot('run-going');
  await page.getByTestId('stop-run').click();
  await page.getByRole('heading', { name: 'Stopped' }).waitFor({ timeout: 5000 }); await sleep(500); await shot('run-stopped');
  check(await page.getByText(/stopped it after step 2 of 3/).isVisible(), 'the run page says who stopped it and after which step');
  check(await page.getByRole('button', { name: 'Run again' }).isVisible() && await page.getByTestId('delete-run').isVisible() && !(await page.getByTestId('stop-run').count()), 'then: run again or delete, no Stop');
  // A batch.
  const tag = `stopui${stamp}`; await Promise.all(['Cart', 'Search', 'Pay'].map(n => slow(`${n} ${stamp}`, { tags: [tag] })));
  const batch = (await must('POST', '/runs/batch', { tag, asRecorded: true }, s.token)).batchId;
  await open('/batches'); await page.getByTestId('stop-batch-row').first().waitFor({ timeout: 8000 }); await shot('batches-going');
  await open(`/batches/${batch}`); await page.getByTestId('stop-batch').click(); await sleep(300); await shot('batch-confirm');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Stop batch' }).click();
  await page.getByText(/^Stopped by /).waitFor({ timeout: 5000 }); await sleep(500); await shot('batch-stopped');
  check(!(await page.getByText('Every test passed').count()) && !(await page.getByTestId('stop-batch').count()), 'the batch page says it was stopped, and nothing else');
  check(await page.getByTestId('batch-run-stopped-after').first().isVisible(), 'each stopped test says how far it got');
  await page.getByTestId('batch-run-again').click(); await page.waitForURL(u => u.pathname.startsWith('/batches/') && !u.pathname.endsWith(batch), { timeout: 8000 });
  const next = page.url().split('/').pop(), nextRuns = (await must('GET', `/runs/batch/${next}`, undefined, s.token)).runs;
  check(nextRuns.length === 3, `“Run the stopped ones again” starts them as a new batch (${nextRuns.length} of 3)`);
  await must('POST', `/runs/batch/${next}/stop`, {}, s.token);
  await open(`/runs/${nextRuns[0].id}/report`); await page.getByTestId('report-verdict').waitFor({ timeout: 5000 }); await shot('report-stopped');
  check(await page.getByTestId('report-verdict').getByText('Stopped', { exact: true }).isVisible() && !(await page.getByText('no checks').count()), 'the report of a run that never began says Stopped, not “no checks”');
  await open('/'); await sleep(700); await shot('home'); check(!(await page.getByText('All clear').count()) && !(await page.getByText('Every test that ran').count()), 'Home does not say all is well');
  await open(`/projects/${s.projectId}/tests`); await sleep(500); await shot('tests-list'); check(await page.getByText(/^Stopped, no result/).isVisible(), 'the tests list has them apart from “Not run yet”');
  await open('/batches'); check(await page.getByTestId('batch-row-verdict').filter({ hasText: '3 stopped' }).first().isVisible(), 'the list says Stopped'); await shot('batches-stopped');
  await open(`/projects/${s.projectId}/runs`); await shot('runs'); check(!(await page.getByText('Not started yet').count()), 'no stopped run is listed as still to start'); check(await page.getByTestId('run-row-verdict').filter({ hasText: 'Stopped' }).count() > 0, 'the project’s runs say Stopped');
  // The groups of a plan in two tabs.
  const helper = await make(`Sign in ${stamp}`, [step(1, 'navigate')], { helper: true });
  const uses = (t) => make(`${t} ${stamp}`, [step(1, 'run-test', { url: null, value: JSON.stringify({ sessionId: helper, title: 'Sign in' }) }), step(2, 'navigate')]);
  const [a, b, c] = [await uses('Books a room'), await uses('Changes a booking'), await uses('Cancels a booking')];
  const env = (await must('POST', '/environments', { name: `prod ${stamp}` }, s.token)).environment.id;
  const set = (await must('POST', '/datasets', { name: `Guests ${stamp}`, columns: [{ name: 'USER' }] }, s.token)).dataset.id;
  for (const r of ['ann', 'ben']) await must('POST', `/datasets/${set}/rows`, { identifier: r, values: { USER: r } }, s.token);
  const plan = (await must('POST', '/saved-batches', { name: `Bookings ${stamp}`, lines: [[a, b], [c]], groupNames: ['Bookings', ''] }, s.token)).savedBatch;
  const tab = (await must('POST', `/saved-batches/${plan.id}/environments`, { environmentId: env }, s.token)).savedBatch;
  await must('PUT', `/saved-batches/${tab.id}`, { groupHelpers: [{ [helper]: 'once' }, {}], groupCopies: [[{ name: 'Bookings · Guests', datasetId: set, rowIds: null, environmentIds: null }], []] }, s.token);
  await open(`/batches/plans/${plan.id}`);
  await page.getByLabel(`Move Cancels a booking ${stamp} to a group`).selectOption({ label: 'Bookings' }); await page.getByText('3 tests, in this order').waitFor({ timeout: 5000 }); await shot('plan-main');
  await page.getByRole('navigation', { name: 'Environments' }).getByRole('link', { name: `prod ${stamp}` }).click();
  await page.getByText('3 tests, in this order').waitFor({ timeout: 5000 }); await sleep(400); await shot('plan-prod');
  check(true, 'a test moved into a group as recorded stands in it in the prod tab');
  const now = (await must('GET', `/saved-batches/${tab.id}`, undefined, s.token)).savedBatch, first = (await must('GET', `/saved-batches/${plan.id}`, undefined, s.token)).savedBatch;
  check(now.group_helpers[0][helper] === 'once' && now.group_copies[0].length === 1 && !first.group_copies[0].length, 'prod kept its data and helper choice; as recorded has none of it');
  await page.getByTestId('run-plan-helper').getByRole('radio').last().click(); await sleep(900);
  const after = (await must('GET', `/saved-batches/${plan.id}`, undefined, s.token)).savedBatch, prod = (await must('GET', `/saved-batches/${tab.id}`, undefined, s.token)).savedBatch;
  check(prod.group_helpers[0][helper] === 'each' && !after.group_helpers[0][helper], 'a helper choice in prod stays in prod');
  // Another page of the same plan is open while the groups change: its next choice is refused, not put on a wrong group.
  const old = await browser.newPage({ viewport: { width: 1280, height: 900 } }); await old.addInitScript(t => localStorage.setItem('qa_auth_token', t), s.token);
  await old.goto(`${APP}/batches/plans/${tab.id}`); await old.getByText('3 tests, in this order').waitFor({ timeout: 8000 });
  await page.getByLabel('Name of group 1').fill('Stays'); await page.getByLabel('Name of group 1').press('Enter'); await sleep(900);
  check((await must('GET', `/saved-batches/${plan.id}`, undefined, s.token)).savedBatch.group_names[0] === 'Stays', 'Enter saves the name of a group, for every tab');
  await old.getByTestId('run-plan-helper').getByRole('radio').first().click(); await old.getByText(/groups of this plan were changed/).waitFor({ timeout: 5000 });
  check(await old.getByLabel('Name of group 1').inputValue() === 'Stays', 'the page that was open shows the groups as they are now');
  await old.getByTestId('run-plan-helper').getByRole('radio').first().click(); await sleep(900);
  check((await must('GET', `/saved-batches/${tab.id}`, undefined, s.token)).savedBatch.group_helpers[0][helper] !== prod.group_helpers[0][helper], 'and then takes the choice');
  // Two quick changes, and a test with a row of its own in the other tab.
  const rowId = (await must('GET', `/datasets/${set}/rows`, undefined, s.token)).rows[0].id;
  await must('PUT', `/saved-batches/${tab.id}`, { groupRows: [[{ datasetId: set, rowId }, null, null]] }, s.token);
  await open(`/batches/plans/${plan.id}`);
  await page.getByLabel(`Move Cancels a booking ${stamp} up`).click(); await page.getByLabel(`Run Changes a booking ${stamp} once more after this`).click(); await sleep(1200);
  check(!(await page.getByText(/groups of this plan were changed/).count()), 'two quick changes are not taken for somebody else’s');
  await page.getByLabel(`Take Books a room ${stamp} out of the group`).click(); await page.getByRole('alertdialog').waitFor({ timeout: 3000 }); await sleep(300); await shot('plan-take-out');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  check((await must('GET', `/saved-batches/${tab.id}`, undefined, s.token)).savedBatch.group_rows[0][0]?.rowId === rowId, 'a test whose row in prod would go is not taken out without asking');
  await open(`/batches/plans/${tab.id}`); await page.getByTestId('run-plan-helpers').scrollIntoViewIfNeeded(); await shot('plan-prod-group');
  check(!errors.length, `no script error on any page ${errors.slice(0, 2).join(' | ')}`);
} catch (err) { check(false, err.message.split('\n')[0]); await shot('failed'); }
finally { await browser.close(); server.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);

// A step pointed at another thing on the page: the dialog asks where to change it (nothing is chosen for
// the person) and for the thing's name, the changed step says the new name, the click that used the same
// element is left alone, and Undo brings the old name back.
//   node element-name.mjs       needs the dev stack (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { state, must, getSession, runHosted, sleep } from './lib.mjs';

// The list of elements is shared by all tests: ids of this run only, or an earlier run's would be found.
const U = Date.now().toString(36), ADD = `add-${U}`, REMOVE = `remove-${U}`;
const PORT = Number(process.env.QA_NAME_PORT || 8984), SHOTS = process.env.QA_SHOTS || '';
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(`<!doctype html><title>Shop</title><div id="b"><button id="${ADD}" class="btn btn_primary">Add to cart</button></div><script>document.getElementById('${ADD}').onclick=()=>{b.innerHTML='<button id="${REMOVE}" class="btn btn_secondary">Remove</button>'}</script>`); }).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 400)}`}`); if (!ok) failed++; };
const s = state(), base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now() + sequence, arrivalIndex: sequence, clientId: crypto.randomUUID(), ...extra });
const add = { locatorType: 'css', locatorValues: [`#${ADD}`] };
const b = await chromium.launch();
try {
  const id = (await must('POST', '/sessions', { projectId: s.projectId, title: `element name ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  await must('PUT', `/sessions/${id}/actions`, { actions: [step(1, 'navigate'), step(2, 'click', { ...add, visualCheckData: { label: 'Add to cart' } }), step(3, 'assert-element-has', { ...add, value: JSON.stringify({ target: '“Add to cart”', rules: [{ kind: 'class', name: 'btn_secondary', present: true }] }) })] }, s.token);
  await must('PUT', `/sessions/${id}/complete`, {}, s.token);
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(8000);
  await p.goto('http://localhost:3000/'); await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]');
  await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  await p.goto(`http://localhost:3000/sessions/${id}`);
  const said = async () => (await p.getByTestId('step-sentence').allInnerTexts());
  await p.locator('button[aria-expanded]', { has: p.getByTestId('step-sentence') }).nth(2).click();
  await p.getByTestId('step-element').getByRole('button', { name: 'Change', exact: true }).click();
  const d = p.getByTestId('element-dialog');
  await d.getByLabel('Selector 1', { exact: true }).fill(`#${REMOVE}`);
  await d.getByTestId('element-where').waitFor();
  check(await d.locator('input[name=element-where]:checked').count() === 0, 'nothing is chosen for the person');
  check(await d.getByRole('button', { name: 'Choose where to change it' }).isDisabled(), 'it cannot be saved before they choose');
  await d.getByLabel('Only in this step').check();
  await sleep(700);
  check(await d.getByRole('button', { name: 'Change this step' }).isDisabled(), 'whether it is still the same thing is asked too');
  await d.getByLabel('Something else').check();
  await d.getByLabel('Its name').fill('Remove');
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/name-1.png` });
  await d.getByRole('button', { name: 'Change this step' }).click(); await d.waitFor({ state: 'hidden' });
  await p.getByText('Check that “Remove” has class').first().waitFor().catch(() => {});
  let now = await said();
  check(/“Add to cart”/.test(now[1]) && /“Remove” has class/.test(now[2]), 'the check says “Remove”, the click still “Add to cart”', now.join(' | '));
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/name-2.png` });
  const run = await runHosted(id);
  check(run.run.status === 'completed' && run.results.every(r => r.status === 'passed'), 'the test passes', JSON.stringify(run.results.map(r => [r.status, r.error_message])));
  await p.reload(); await p.getByTestId('step-sentence').nth(2).waitFor();
  // One user of the element now, but the step keeps a name of its own: a selector edited in place asks too.
  await p.locator('button[aria-expanded]', { has: p.getByTestId('step-sentence') }).nth(2).click();
  await p.getByTestId('step-element').getByRole('button', { name: 'Change', exact: true }).click();
  await d.getByLabel('Selector 1', { exact: true }).fill(`#${ADD}-2`);
  await d.getByLabel('Something else').check();
  await d.getByLabel('Its name').fill('Buy');
  check(await d.getByTestId('element-where').count() === 0, 'used in one step only: it does not ask where');
  await sleep(700); await d.getByRole('button', { name: 'Save', exact: true }).click(); await d.waitFor({ state: 'hidden' });
  await p.getByText('Check that “Buy” has class').first().waitFor();
  await p.getByRole('button', { name: 'Undo' }).click(); await p.getByText('Changed back').waitFor(); await sleep(500);
  now = await said(); const a = (await getSession(id))[2];
  check(/“Remove” has class/.test(now[2]) && a.locator_value_1 === `#${REMOVE}`, 'Undo brings back the selector and the name', `${now.join(' | ')} ${a.locator_value_1}`);
  // The click is changed into the thing the check already uses: said beforehand, and Undo takes only it back.
  await sleep(500); await p.reload(); await p.getByTestId('step-sentence').nth(2).waitFor();
  const click = p.locator('button[aria-expanded]', { has: p.getByTestId('step-sentence') }).nth(1);
  await must('POST', `/sessions/${id}/actions/insert`, { afterSequence: 3, action: step(4, 'hover', add) }, s.token);
  await p.reload(); await p.getByTestId('step-sentence').nth(2).waitFor(); await click.click();
  await p.getByTestId('step-element').getByRole('button', { name: 'Change', exact: true }).click();
  await d.getByLabel('Selector 1', { exact: true }).fill(`#${REMOVE}`); await sleep(900);
  await d.getByLabel('Only in this step').check();
  check(await d.getByText('already belong to “Remove”').count() === 1, 'it says the selectors belong to an element already', await d.innerText());
  if (SHOTS) await p.screenshot({ path: `${SHOTS}/name-3.png` });
  await d.getByRole('button', { name: 'Change this step' }).click(); await d.waitFor({ state: 'hidden' });
  await p.getByText('Click “Remove”').first().waitFor();
  await p.getByRole('button', { name: 'Undo' }).click(); await p.getByText('Changed back').waitFor(); await sleep(500);
  now = await said();
  check(/“Add to cart”/.test(now[1]) && /“Remove” has class/.test(now[2]), 'Undo takes back that step only', now.join(' | '));
} catch (e) { check(false, 'the script ran to its end', e.stack); } finally { await b.close(); server.close(); }
process.exit(failed ? 1 : 0);

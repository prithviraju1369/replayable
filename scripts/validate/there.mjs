// Is a text or an element on the page at all, shown or hidden, or not: a menu whose words the page does not have until it opens. Clicked through in the dashboard: a
// check "is hidden" changed on the test's page, and four checks from Add step. Run on a page where all of
// it holds, then on one that keeps the menu hidden, where "not at all" must fail and "not shown" pass.
//   node there.mjs       needs the dev stack (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { state, must, getSession, runHosted, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_THERE_PORT || 8992);
const SHOTS = process.env.QA_SHOTS || '';
let kept = false;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  const menu = (style) => `<div id="menu" ${style}><div class="t-subtitle-m">Preferences</div><span class="tip" hidden>Closes by itself</span></div>`;
  res.end(`<!doctype html><title>Preferences</title><script type="application/json">{"title":"Preferences"}</script><button id="open" aria-label="Settings">*</button>${kept ? menu('style="display:none"') : ''}<script>const h=${JSON.stringify(menu(''))};document.getElementById("open").onclick=()=>{document.getElementById("menu")?.remove();document.body.insertAdjacentHTML("beforeend",h)}</script>`);
}).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 500)}`}`); if (!ok) failed++; };
const s = state(), base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now() + sequence, arrivalIndex: sequence, clientId: crypto.randomUUID(), ...extra });
const b = await chromium.launch();
try {
  const sessionId = (await must('POST', '/sessions', { projectId: s.projectId, title: `on the page at all ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  await must('PUT', `/sessions/${sessionId}/actions`, { actions: [step(1, 'navigate'), step(2, 'hover', { locatorType: 'css', locatorValues: ['#open'] }),
    step(3, 'assert-element-has', { locatorType: 'css', locatorValues: ['div.t-subtitle-m'], value: JSON.stringify({ target: 'the text “Preferences”', rules: [{ kind: 'state', name: 'visible' }] }) }),
    step(4, 'click', { locatorType: 'css', locatorValues: ['#open'] })] }, s.token);
  await must('PUT', `/sessions/${sessionId}/complete`, {}, s.token);
  const p = await (await b.newContext({ viewport: { width: 1280, height: 950 } })).newPage(); p.setDefaultTimeout(8000);
  await p.goto('http://localhost:3000/'); await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]');
  await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await p.goto(`http://localhost:3000/sessions/${sessionId}`);
  const dialog = p.getByRole('dialog', { name: 'Add step' }), add = dialog.getByRole('button', { name: 'Add step', exact: true });
  // (the page's own list too: the next step is added by its number)
  const stepsNow = async n => { await p.waitForFunction(k => document.querySelectorAll('[data-testid="step-sentence"]').length === k, n).catch(() => {}); for (let i = 0; i < 40; i++) { const a = await getSession(sessionId); if (a.length === n) return a; await sleep(150); } return getSession(sessionId); };

  // 1. the check that is there: "is hidden" says what it needs, "is not on the page at all" is saved
  await p.locator('button[aria-expanded]', { has: p.getByTestId('step-sentence') }).nth(2).click();
  await p.getByLabel('State').selectOption('hidden');
  check(await p.getByTestId('hidden-note').count() === 1, '“is on the page but not shown” says that it must be on the page'); await shot('1-hidden');
  await p.getByLabel('State').selectOption('absent');
  await p.getByLabel('Add a rule').selectOption('text');
  check(await p.getByTestId('gone-with-more').count() === 1 && await p.getByRole('button', { name: /^Save/ }).first().isDisabled(), 'nothing else can be checked of what is not there'); await shot('2-with-more');
  await p.getByRole('button', { name: /^Remove: / }).last().click();
  await p.getByRole('button', { name: /^Save/ }).first().click(); await sleep(900);
  let acts = await getSession(sessionId);
  check(JSON.stringify(JSON.parse(acts[2].value).rules) === '[{"kind":"state","name":"absent"}]', 'the check is saved', acts[2].value);
  const heads = async () => (await p.getByTestId('step-sentence').allInnerTexts()).join('\n');
  check(/the text “Preferences” is not on the page at all/.test(await heads()), 'the step reads so', await heads());

  // 2. Add step: a text and a thing, both ways
  const addAfter = async (n, fill, shotName) => {
    await p.getByRole('button', { name: `Actions for step ${n}` }).click();
    await p.getByRole('menuitem', { name: 'Add a step after this' }).click();
    await fill(); if (shotName) await shot(shotName);
    const reads = await dialog.getByTestId('check-reads').innerText();
    await add.click(); await dialog.waitFor({ state: 'hidden' });
    return reads;
  };
  const kind = dialog.getByLabel('What should be true', { exact: true });
  let reads = await addAfter(3, async () => { await kind.selectOption('notSays'); await shot('3-not-says'); await kind.selectOption('textGone'); await dialog.getByLabel('The words the page should not have').fill('Preferences'); }, '4-text-gone');
  check(/“Preferences” is not on the page at all/.test(reads), 'Add step says how a text reads', reads); await stepsNow(5);
  reads = await addAfter(4, async () => { await kind.selectOption('thing'); await dialog.getByLabel('The words on it').fill('Preferences'); await dialog.getByLabel('What should be true of it').selectOption('notShown'); });
  check(/“Preferences” is not shown/.test(reads), 'and a thing that is not shown', reads); await stepsNow(6);
  reads = await addAfter(5, async () => { await kind.selectOption('thing'); await dialog.getByLabel('The words on it').fill('Preferences'); await dialog.getByLabel('What should be true of it').selectOption('absent'); }, '5-thing-gone');
  check(/“Preferences” is not on the page at all/.test(reads), 'and a thing that is not there', reads); await stepsNow(7);
  await addAfter(7, async () => { await kind.selectOption('textThere'); await dialog.getByLabel('The words the page should have').fill('Closes by itself'); }); await stepsNow(8);
  await addAfter(8, async () => { await kind.selectOption('thing'); await dialog.getByLabel('Find it by').selectOption('css'); await dialog.getByLabel('Locator').fill('.tip'); await dialog.getByLabel('What should be true of it').selectOption('present'); });
  await stepsNow(9);
  reads = await addAfter(9, async () => { await kind.selectOption('thing'); await dialog.getByLabel('The words on it').fill('Closes by itself'); await dialog.getByLabel('What should be true of it').selectOption('hidden'); }, '6-thing-hidden');
  check(/“Closes by itself” is on the page but not shown/.test(reads), 'and a thing that is there but not shown', reads);
  acts = await stepsNow(10); await sleep(400); await shot('6-steps');
  check(acts.length === 10, 'ten steps', acts.length);

  // 3. the engine: all of it holds; then the menu is in the page, hidden
  const line = r => JSON.stringify(r.results.map(x => [x.status, x.error_message]));
  const good = await runHosted(sessionId);
  check(good.run.status === 'completed' && good.results.length === 10 && good.results.every(r => r.status === 'passed'), 'all pass where the page does not have it', line(good));
  kept = true;
  const bad = await runHosted(sessionId);
  check(bad.results.map(r => r.status).join() === 'passed,passed,failed,failed,passed,failed,passed,passed,passed,passed', 'hidden: “not at all” fails, “not shown” passes', line(bad));
  check(bad.results.filter(r => r.status === 'failed').every(r => /should not be on the page at all \(it is there, but hidden\)/.test(r.error_message)), 'the failures say that it is there, but hidden', line(bad));
  await p.goto(`http://localhost:3000/runs/${bad.run.id}/results`); await sleep(2500); await shot('7-run');
  await p.setViewportSize({ width: 390, height: 844 }); await p.goto(`http://localhost:3000/sessions/${sessionId}`); await p.getByRole('button', { name: 'Add step', exact: true }).first().click(); await kind.selectOption('textGone'); await sleep(400); await shot('8-phone');
  check(await kind.evaluate(el => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(el).font; return c.measureText(el.selectedOptions[0].text).width < el.clientWidth - 40; }), 'the choice fits on a phone');
} catch (e) { check(false, 'the script ran to its end', e.stack); } finally { await b.close(); server.close(); }
process.exit(failed ? 1 : 0);

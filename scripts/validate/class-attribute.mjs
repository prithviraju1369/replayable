// A class name or an attribute checked on a test's step, clicked through in the
// dashboard: from a step's own menu, in Add step with a locator, and in "Also check" of a check that
// is there; names that could never be found are refused. Then the same test is run twice: on a page
// where everything holds, and on one where nothing does, where each check must fail and say why.
//   node class-attribute.mjs       needs the dev stack (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { state, must, getSession, runHosted, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_CLASS_PORT || 8983);
const SHOTS = process.env.QA_SHOTS || '';
let broken = false;
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(broken
    ? '<!doctype html><title>Shop</title><button id="menu" class="btn is-loading" data-state="closed" disabled-reason="x">Menu</button><div class="panel" data-state="closed" hidden-by="me">Offers</div><script>menu.onclick=()=>{}</script>'
    : '<!doctype html><title>Shop</title><button id="menu" class="btn" data-state="closed">Menu</button><div class="panel" data-state="closed">Offers</div><script>menu.onclick=()=>{menu.classList.add("is-active");menu.dataset.state="open";document.querySelector(".panel").dataset.state="open"}</script>');
}).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 400)}`}`); if (!ok) failed++; };
const s = state(), base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now() + sequence, arrivalIndex: sequence, clientId: crypto.randomUUID(), ...extra });
const b = await chromium.launch();
try {
  const sessionId = (await must('POST', '/sessions', { projectId: s.projectId, title: `class and attribute ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  await must('PUT', `/sessions/${sessionId}/actions`, { actions: [step(1, 'navigate'), step(2, 'click', { locatorType: 'css', locatorValues: ['#menu'], visualCheckData: { label: 'Menu' } })] }, s.token);
  await must('PUT', `/sessions/${sessionId}/complete`, {}, s.token);
  const ctx = await b.newContext({ viewport: { width: 1280, height: 950 } });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  await p.goto('http://localhost:3000/'); await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]');
  await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  const shot = async n => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${n}.png` }); };
  await p.goto(`http://localhost:3000/sessions/${sessionId}`);
  const dialog = p.getByRole('dialog', { name: /^Add (?:step|a check of this element)$/ }), add = dialog.getByRole('button', { name: 'Add step', exact: true });
  const stepsNow = async n => { for (let i = 0; i < 40; i++) { const a = await getSession(sessionId); if (a.length === n) return a; await sleep(150); } return getSession(sessionId); };

  // 1. from the click's own menu: it has the class
  await p.getByRole('button', { name: 'Actions for step 2' }).click();
  await sleep(350); await shot('1-menu');
  await p.getByRole('menuitem', { name: 'Add a check of this element' }).click();
  await dialog.getByLabel('What should be true of it').selectOption('class');
  await add.click();
  check(await dialog.getByText('Write the class name, such as is-active').count() === 1, 'an empty class name is refused in words');
  await dialog.getByLabel('Class name').fill('btn primary');
  await add.click();
  check(await dialog.getByText(/One class name at a time/).count() === 1, 'two class names in one are refused');
  await dialog.getByLabel('Class name').fill('class="is-active"');
  await add.click();
  check(await dialog.getByText(/Write only the class name/).count() === 1, 'the page\'s code instead of the name is refused');
  await dialog.getByLabel('Class name').fill('.is-active');
  await shot('2-class');
  check(/Menu.*has class “is-active”/.test(await dialog.getByTestId('check-reads').innerText()), 'the dialog says how the step reads', await dialog.getByTestId('check-reads').innerText());
  await add.click(); await dialog.waitFor({ state: 'hidden' });
  let acts = await stepsNow(3);
  check(acts[2]?.action_type === 'assert-element-has' && acts[2].locator_value_1 === '#menu' && JSON.parse(acts[2].value).rules[0].name === 'is-active', 'the check looks at the element the click uses, the dot taken off', JSON.stringify(acts[2]));

  // 2. Add step, by a CSS locator: an attribute and its value
  await p.getByRole('button', { name: 'Actions for step 3' }).click();
  await p.getByRole('menuitem', { name: 'Add a step after this' }).click();
  await dialog.getByLabel('What to check', { exact: true }).selectOption('thing');
  await dialog.getByLabel('Find it by').selectOption('css');
  await dialog.getByLabel('Locator').fill('.panel');
  await dialog.getByLabel('What should be true of it').selectOption('attribute');
  await dialog.getByLabel('Attribute name').fill('data-state="open"');
  await add.click();
  check(await dialog.getByText(/Write only the attribute’s name/).count() === 1, 'a name written with its value is refused in words');
  await dialog.getByLabel('Attribute name').fill('data-state');
  await dialog.getByLabel('Its value').fill('"open"');
  await add.click();
  check(await dialog.getByText('Write the value without quotes around it').count() === 1, 'a value with its quotes is refused');
  await dialog.getByLabel('Its value').fill('open');
  await shot('3-attribute');
  await add.click(); await dialog.waitFor({ state: 'hidden' });
  acts = await stepsNow(4);

  // 3. "Also check" of the first check: not a class, no attribute
  const open = async n => { const el = p.getByLabel('Add a rule'); if (!(await el.count())) await p.locator('button[aria-expanded]', { has: p.getByTestId('step-sentence') }).nth(n - 1).click(); await el.first().waitFor(); };
  await open(3);
  await p.getByLabel('Add a rule').first().selectOption('class');
  check(await p.getByTestId('rule-problem').count() === 1, 'a rule still without a name says so');
  await p.getByLabel('Class name').last().fill('is-loading');
  await p.getByLabel('Has or does not have this class').last().selectOption('absent');
  await p.getByLabel('Add a rule').first().selectOption('attribute');
  await p.getByLabel('Attribute name').last().fill('Disabled-Reason');
  await p.getByLabel('How it should match').last().selectOption('notExists');
  await shot('4-also-check');
  await p.getByRole('button', { name: /^Save/ }).first().click(); await sleep(900);
  await shot('5-saved');
  acts = await getSession(sessionId);
  check(JSON.stringify(JSON.parse(acts[2].value).rules.slice(1)) === JSON.stringify([{ kind: 'class', name: 'is-loading', present: false }, { kind: 'attribute', name: 'disabled-reason', op: 'notExists' }]), 'both rules are saved as the engine reads them', acts[2].value);

  // 4. the engine: everything holds, then nothing does
  const good = await runHosted(sessionId);
  check(good.run.status === 'completed' && good.results.length === 4 && good.results.every(r => r.status === 'passed'), 'all checks pass where they hold', JSON.stringify(good.results.map(r => [r.status, r.error_message])));
  broken = true;
  const bad = await runHosted(sessionId);
  const said = bad.results.filter(r => r.status === 'failed').map(r => r.error_message || r.error || '');
  check(said.length === 2, 'both checks fail where nothing holds', JSON.stringify(bad.results.map(r => [r.status, r.error_message])));
  for (const part of ['class “is-active” is missing', 'class “is-loading” should not be there', 'should not have the attribute “disabled-reason”', 'data-state should be “open” (it is “closed”)']) check(said.join('\n').includes(part), `the failure says: ${part}`, said.join(' | '));
} catch (e) { check(false, 'the script ran to its end', e.stack); } finally { await b.close(); server.close(); }
process.exit(failed ? 1 : 0);

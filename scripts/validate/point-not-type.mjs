// The "point instead of type" pieces of the dashboard, clicked through in the dashboard
// itself: an environment's location from a list, what the site may use as tick boxes, the
// mailbox form; a block's condition chosen from the test's own elements; a forced answer
// picked from the requests of the last run; the email step's code shown by example.
//   node point-not-type.mjs       needs the dev stack (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { state, must, call, runHosted, summary, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_POINT_PORT || 8975);
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/api/orders/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"id":1041,"status":"paid"}'); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><title>Shop</title><div id="banner">We use cookies <button id="accept" aria-label="Accept cookies">Accept</button></div><button id="load">Load my order</button><p id="out"></p><script>document.getElementById("load").addEventListener("click", async () => { const r = await fetch("/api/orders/1041?expand=1"); document.getElementById("out").textContent = "Order " + (await r.json()).status; });</script>');
}).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const on = (sel) => ({ locatorType: 'css', locatorValues: [sel] });
const b = await chromium.launch();
try {
  const name = `Point ${Date.now().toString(36)}`;
  const env = (await must('POST', '/environments', { name }, s.token)).environment;
  // A mailbox nothing listens at, so the run can start; the form below then replaces it.
  await must('PUT', `/environments/${env.id}/variables/MAILBOX`, { value: 'imap://nobody:nothing@127.0.0.1:1?tls=off', isSecret: true }, s.token);
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: 'point not type ' + Date.now(), metadata: { url: `${base}/` } }, s.token);
  const sessionId = made.session.id;
  await must('PUT', `/sessions/${sessionId}/actions`, { actions: [
    step(1, 'navigate'),
    step(2, 'block-start', { url: null, ...on('#banner'), value: JSON.stringify({ kind: 'if', when: 'shown' }) }),
    step(3, 'click', on('#accept')),
    step(4, 'block-end', { url: null }),
    step(5, 'click', on('#load')),
    step(6, 'assert-text-visible', { value: 'Order paid' }),
    step(7, 'api-call', { url: null, value: JSON.stringify({ method: 'GET', url: `${base}/api/orders/1041`, as: 'plain', headers: {}, body: null, checks: [], remember: [] }) }),
    step(8, 'force-response', { url: null, value: JSON.stringify({ urlPattern: '/nothing-yet', method: '', answer: 'respond', status: 500, body: '', headers: {} }) }),
    step(9, 'email', { url: null, value: JSON.stringify({ mailbox: '{{MAILBOX}}', to: '{{UNIQUE_EMAIL}}', subject: '', withinSeconds: 60, checks: [], remember: [] }) }),
  ] }, s.token);
  await must('PUT', `/sessions/${sessionId}/complete`, {}, s.token);
  // One run, so that the test has requests to pick from (its last step waits for an email and fails: fine).
  const out = await runHosted(sessionId, { environmentId: env.id }).catch(e => ({ error: e.message }));
  console.log(`the run that gives the test its requests: ${out.error || summary(out)}`);

  const d = await (await b.newContext({ viewport: { width: 1360, height: 1100 } })).newPage();
  const problems = [];
  d.on('pageerror', e => problems.push(`pageerror: ${e.message.slice(0, 160)}`));
  await d.goto('http://localhost:3000/'); await d.fill('input[type=email]', s.email); await d.fill('input[type=password]', s.password); await d.click('button[type=submit]');
  await d.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });

  // ── An environment: a place from a list, tick boxes, the mailbox form ──
  await d.goto('http://localhost:3000/environments'); await d.waitForLoadState('networkidle').catch(() => {}); await sleep(800);
  await d.getByRole('button', { name, exact: true }).click(); await sleep(1200);
  const advanced = d.locator('button[aria-expanded]').filter({ hasText: 'Advanced' }).first();
  if (await advanced.getAttribute('aria-expanded') === 'false') { await advanced.click(); await sleep(600); }
  if (process.env.QA_POINT_SHOT) await d.screenshot({ path: process.env.QA_POINT_SHOT, fullPage: true });
  await d.locator('select[aria-label="Where the run\'s browser says it is"]').selectOption({ label: 'Bengaluru' }); await sleep(900);
  await d.getByRole('group', { name: 'What the site may use' }).getByLabel('Notifications').check(); await sleep(900);
  await d.getByRole('group', { name: 'What the site may use' }).getByLabel('Clipboard').check(); await sleep(900);
  const box = d.locator('[data-testid=mailbox-field]');
  await box.locator('input[aria-label="The mailbox\'s address"]').fill('qa@shop.test');
  await box.locator('input[aria-label="The mailbox\'s password"]').fill('app pass?word%1');
  await box.getByRole('button', { name: 'Save' }).click(); await sleep(1200);
  const vars = (await must('GET', `/environments/${env.id}/variables`, undefined, s.token)).variables;
  const v = (k) => vars.find(x => x.key === k);
  check(v('BROWSER_LOCATION')?.value === '12.9716, 77.5946', `choosing Bengaluru saves its place (${v('BROWSER_LOCATION')?.value})`);
  check(v('BROWSER_ALLOW')?.value === 'notifications, clipboard', `the ticked boxes are saved as the words a run reads (${v('BROWSER_ALLOW')?.value})`);
  check(!!v('MAILBOX') && v('MAILBOX').is_secret === true && v('UNIQUE_EMAIL_BASE')?.value === 'qa@shop.test' && /Set/.test(await box.innerText()), `the mailbox form saves a secret and the address runs build their own from (${v('UNIQUE_EMAIL_BASE')?.value}; shown as ${(await box.innerText()).includes('Set') ? 'Set' : 'not set'})`);
  check(!JSON.stringify(vars).includes('app pass'), 'the mailbox\'s password is not given back to the page');

  // ── The test's page ──
  await d.goto(`http://localhost:3000/sessions/${sessionId}`); await d.waitForLoadState('networkidle').catch(() => {}); await sleep(900);
  // A block's condition: an element of this test, not a typed selector.
  await d.getByText(/Only if/).first().click(); await sleep(700);
  const block = d.locator('[data-testid=block-editor]').first();
  const elements = await block.locator('select[aria-label="Which element"] option').allInnerTexts();
  check(elements.some(t => /accept \(step 3\)/i.test(t)) && elements.some(t => /Something else/.test(t)), `the condition offers the test's own elements by name (${elements.slice(1).join(' | ')})`);
  await block.locator('select[aria-label="Which element"]').selectOption({ index: elements.findIndex(t => /\(step 3\)/.test(t)) }); await sleep(300);
  await block.getByRole('button', { name: 'Save' }).click(); await sleep(1000);
  const acts = async () => (await must('GET', `/sessions/${sessionId}`, undefined, s.token)).actions;
  check((await acts()).find(a => a.sequence === 2)?.locator_value_1 === '#accept', 'choosing it puts that element on the condition, with nothing typed');
  // A forced answer: picked from what the page asked for in the last run.
  await d.getByText(/answer requests to \/nothing-yet/).first().click(); await sleep(700);
  const forced = d.locator('[data-testid=force-response-editor]').first();
  const requests = await forced.locator('[data-testid=request-picker] option').allInnerTexts();
  check(requests.some(t => /^GET \/api\/orders\/\* \(answered 200\)$/.test(t.trim())), `the forced answer offers the requests of the last run, ids left open (${requests.slice(1).join(' | ') || 'none'})`);
  if (requests.length > 1) { await forced.locator('[data-testid=request-picker]').selectOption({ index: 1 }); await sleep(300); await forced.getByRole('button', { name: 'Save' }).click(); await sleep(1000); }
  const spec8 = JSON.parse((await acts()).find(a => a.action_type === 'force-response')?.value || '{}');
  check(spec8.urlPattern === '/api/orders/*' && spec8.method === 'GET', `picking one fills the method and the address (${spec8.method} ${spec8.urlPattern})`);
  // An API step: a field of its last answer is chosen, not written as a path.
  await d.getByText(/Call GET .*\/api\/orders\/1041/).first().click(); await sleep(700);
  const apiEd = d.locator('[data-testid=api-call-editor]').first();
  await apiEd.getByRole('button', { name: 'Choose from the answer of the last run' }).click(); await sleep(400);
  const fields = await apiEd.locator('[data-testid=answer-field]').allInnerTexts();
  check(fields.length === 2 && /^id/.test(fields[0]) && /status/.test(fields[1]) && /“paid”/.test(fields[1]), `the answer of the last run is laid out field by field (${fields.map(f => f.replace(/\s+/g, ' ').slice(0, 30)).join(' | ')})`);
  await apiEd.locator('[data-testid=answer-field]').nth(1).getByRole('button', { name: 'Check it' }).click(); await sleep(200);
  await apiEd.locator('[data-testid=answer-field]').nth(0).getByRole('button', { name: 'Remember it' }).click(); await sleep(200);
  await apiEd.getByRole('button', { name: 'Save' }).click(); await sleep(1000);
  const api = JSON.parse((await acts()).find(a => a.action_type === 'api-call')?.value || '{}');
  check(JSON.stringify(api.checks) === JSON.stringify([{ field: 'responseBody', path: '$.status', op: 'equals', value: 'paid' }]) && JSON.stringify(api.remember) === JSON.stringify([{ name: 'ID', field: 'responseBody', path: '$.id' }]), `choosing fields makes the rule and the remembered value, with their paths (${JSON.stringify(api.checks)} ${JSON.stringify(api.remember)})`);
  // The email step: the code shown by example, the link by its words.
  await d.getByText(/Wait for an email/).first().click(); await sleep(700);
  const mail = d.locator('[data-testid=email-editor]').first();
  await mail.getByRole('button', { name: /Show it by example/ }).click(); await sleep(300);
  const sample = 'Hello Ana,\n\nYour code is 482913. It lasts ten minutes.\n\nConfirm your address\n\nLinen Shop';
  const area = mail.locator('[data-testid=email-example] textarea');
  await area.fill(sample);
  const pick = async (text) => area.evaluate((el, t) => { const at = el.value.indexOf(t); el.focus(); el.setSelectionRange(at, at + t.length); }, text);
  await pick('482913'); await mail.getByRole('button', { name: 'This is the code' }).click(); await sleep(300);
  const note = await mail.locator('[data-testid=email-example-note]').innerText();
  check(/would keep “482913”/.test(note), `selecting the code in a pasted email makes the rule and says what it would keep (${note.slice(0, 80)})`);
  await pick('Confirm your address'); await mail.getByRole('button', { name: "These are the link's words" }).click(); await sleep(300);
  await mail.getByRole('button', { name: 'Save' }).click(); await sleep(1000);
  const spec9 = JSON.parse((await acts()).find(a => a.action_type === 'email')?.value || '{}');
  check(JSON.stringify(spec9.remember) === JSON.stringify([{ name: 'CODE', from: 'body', pattern: 'Your\\s+code\\s+is\\s*(\\d{6})' }, { name: 'LINK', from: 'link', says: 'Confirm your address' }]), `saved: the code by the words before it, the link by what it says (${JSON.stringify(spec9.remember)})`);
  check(!JSON.stringify(spec9).includes('Hello Ana'), 'the pasted email itself is not saved');
  // Steps that are next to each other become a shared test, from the Copy steps drawer.
  await d.getByRole('button', { name: /More/ }).first().click(); await sleep(300);
  await d.getByText('Copy steps', { exact: true }).click(); await sleep(500);
  await d.getByRole('button', { name: 'A shared test' }).click(); await sleep(200);
  for (const n of [5, 6]) { await d.locator('label').filter({ has: d.locator('span', { hasText: new RegExp(`^${n}$`) }) }).first().locator('input[type=checkbox]').check(); }
  await d.locator('[data-testid=shared-target] input').fill('Load my order');
  await d.getByRole('button', { name: /Make a shared test of 2 steps/ }).click(); await sleep(1800);
  const now = await acts();
  const runTest = now.find(a => a.action_type === 'run-test');
  check(!!runTest && JSON.parse(runTest.value).title === 'Load my order' && !now.some(a => a.locator_value_1 === '#load') && /Run the steps of “Load my order”/.test(await d.locator('body').innerText()), `two steps moved into the shared test "Load my order", and this test runs them from it (${now.map(a => a.action_type).join(', ')})`);
  const sharedSteps = (await must('GET', `/sessions/${JSON.parse(runTest?.value || '{}').sessionId}`, undefined, s.token)).actions;
  check(sharedSteps.length === 2 && sharedSteps[0].locator_value_1 === '#load', 'the shared test holds the two steps');
  check(problems.length === 0, `no script error on the pages (${problems.join('; ') || 'none'})`);
} finally { await b.close(); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

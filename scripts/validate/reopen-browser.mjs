// "Close the browser and open it again", added on the test's page: a site with a real "Remember me" is
// still signed in afterwards when it was ticked, and signed out when it was not (own page on :8985).
//   node reopen-browser.mjs     needs the dev stack (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { state, must, getSession, runHosted } from './lib.mjs';

const PORT = Number(process.env.QA_REOPEN_PORT || 8985), SHOTS = process.env.QA_SHOTS || '';
const page = (inside) => `<!doctype html><title>Account</title>${inside ? '<h1>Welcome back</h1><button>Sign out</button>' : '<h1>Please sign in</h1><label><input type="checkbox" id="remember"> Remember me</label><button id="in" onclick="location.href=\'/in\'+(remember.checked?\'?remember\':\'\')">Sign in</button>'}`;
const server = http.createServer((q, r) => {
  if (q.url.startsWith('/in')) { r.writeHead(302, { Location: '/', 'Set-Cookie': `sid=1; HttpOnly; Path=/${q.url.includes('remember') ? '; Max-Age=2592000' : ''}` }); r.end(); return; }
  r.setHeader('Content-Type', 'text/html'); r.end(page(/sid=1/.test(q.headers.cookie || '')));
}).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 400)}`}`); if (!ok) failed++; };
const s = state(), base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, capturedAt: Date.now() + sequence, arrivalIndex: sequence, clientId: crypto.randomUUID(), ...extra });
async function testOf(title, remember) {
  const id = (await must('POST', '/sessions', { projectId: s.projectId, title: `${title} ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  const steps = [['navigate'], ...(remember ? [['check', { locatorType: 'css', locatorValues: ['#remember'], value: 'true', inputType: 'checkbox' }]] : []), ['click', { locatorType: 'css', locatorValues: ['#in'] }], ['assert-text-visible', { value: 'Welcome back' }]];
  await must('PUT', `/sessions/${id}/actions`, { actions: steps.map(([t, e], i) => step(i + 1, t, e)) }, s.token);
  await must('PUT', `/sessions/${id}/complete`, {}, s.token);
  return id;
}
const b = await chromium.launch();
try {
  const [yes, no] = await Promise.all([testOf('remember me', true), testOf('not remembered', false)]);
  const p = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); p.setDefaultTimeout(8000);
  await p.goto('http://localhost:3000/'); await p.fill('input[type=email]', s.email); await p.fill('input[type=password]', s.password); await p.click('button[type=submit]');
  await p.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  for (const [id, words] of [[yes, 'Sign out'], [no, 'Please sign in']]) {
    await p.goto(`http://localhost:3000/sessions/${id}`); await p.getByTestId('step-sentence').first().waitFor();
    const before = await p.getByTestId('step-sentence').count();
    await p.getByRole('button', { name: 'Add step', exact: true }).click();
    await p.getByTestId('step-kind').selectOption({ label: 'Close the browser and open it again' });
    if (id === yes) {
      check(await p.getByTestId('reopen-hint').isVisible(), 'it says what goes and what stays');
      check(await p.getByLabel('What to do', { exact: true }).count() === 0, 'no second list of what to do');
      if (SHOTS) await p.screenshot({ path: `${SHOTS}/reopen-1.png` });
    }
    await p.getByRole('dialog').getByRole('button', { name: /^Add/ }).last().click();
    await p.getByText('Close the browser and open it again').first().waitFor();
    await p.getByRole('dialog').waitFor({ state: 'detached' });
    const steps = await getSession(id);
    check(steps.length === before + 1 && steps.at(-1).value === '{"do":"reopen"}', 'the step is at the end of the test', JSON.stringify(steps.at(-1)));
    await must('POST', `/sessions/${id}/actions/insert`, { afterSequence: steps.length, action: step(steps.length + 1, 'assert-text-visible', { value: words }) }, s.token);
  }
  if (SHOTS) { await p.reload(); await p.getByTestId('step-sentence').first().waitFor(); await p.screenshot({ path: `${SHOTS}/reopen-2.png`, fullPage: true }); }
  for (const [id, what] of [[yes, 'with “Remember me” the person is still signed in'], [no, 'without it they have to sign in again']]) {
    const run = await runHosted(id);
    check(run.run.status === 'completed' && run.results.every(r => r.status === 'passed'), what, JSON.stringify(run.results.map(r => [r.status, r.error_message])));
    await p.goto(`http://localhost:3000/runs/${run.run.id}/results`);
    await p.getByText('Close the browser and open it again').first().click();
    const said = p.getByText(id === yes ? '1 cookie with an end date stayed' : '1 cookie meant to last only until then is gone').first();
    check(await said.waitFor().then(() => true, () => false), 'the run says what went and what stayed', (await p.innerText('main').catch(() => '')).slice(0, 300));
    if (SHOTS && id === no) await p.screenshot({ path: `${SHOTS}/reopen-3.png` });
  }
} catch (e) { check(false, 'the script ran to its end', e.stack); } finally { await b.close(); server.close(); }
process.exit(failed ? 1 : 0);

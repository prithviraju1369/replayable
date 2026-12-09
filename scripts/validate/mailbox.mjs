// "Wait for an email" with the real engines and a real mail server. A sign-up page sends a
// code and a link by email (SMTP) to the address it was given; the test gives it the
// address the run made up ({{UNIQUE_EMAIL}} on the environment's UNIQUE_EMAIL_BASE), reads
// the email from the mailbox (the environment's secret MAILBOX, over IMAP), types the code
// it remembered into the page, and goes to the link it remembered. A last step waits for
// an email that never comes. The test is made through the API; the dashboard is looked at
// for the step's editor and for what the run's page shows.
//   node mailbox.mjs [hosted,cli,browser,page]
// Needs the dev stack (README.md) and the throwaway mail server:
//   docker run -d --name qa-validate-greenmail -p 127.0.0.1:3025:3025 -p 127.0.0.1:3143:3143 -p 127.0.0.1:3993:3993 \
//     -e GREENMAIL_OPTS='-Dgreenmail.setup.test.all -Dgreenmail.hostname=0.0.0.0 -Dgreenmail.users=qa:validate-only@shop.test -Dgreenmail.users.login=email' greenmail/standalone:2.1.3
import http from 'node:http';
import net from 'node:net';
import { chromium } from 'playwright';
import { state, must, runHosted, runCli, runBrowser, launchExt, summary, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_MAIL_PAGE_PORT || 8971);
const MAIL_USER = 'qa@shop.test', MAIL_PASSWORD = 'validate-only';
const MAILBOX = `imap://${MAIL_USER}:${MAIL_PASSWORD}@127.0.0.1:3143?tls=off`;

// The application's own mail: handed to the mail server for the mailbox, its To line the
// address the form was given (what a mail server leaves when it delivers you+anything@ to you@).
function sendMail({ to, subject, html }) {
  return new Promise((resolve, reject) => {
    const s = net.connect(3025, '127.0.0.1');
    const data = [`From: Linen Shop <no-reply@shop.test>`, `To: ${to}`, `Subject: ${subject}`, 'MIME-Version: 1.0', 'Content-Type: text/html; charset=utf-8', '', html].join('\r\n');
    const lines = ['HELO shop.test', 'MAIL FROM:<no-reply@shop.test>', `RCPT TO:<${MAIL_USER}>`, 'DATA', `${data}\r\n.`, 'QUIT'];
    let i = 0, buf = '';
    s.on('data', (d) => { buf += d; if (!/\r\n$/.test(buf)) return; const code = Number(buf.slice(0, 3)); buf = ''; if (code >= 400) { s.destroy(); reject(new Error(`SMTP ${code}`)); return; } if (i < lines.length) s.write(`${lines[i++]}\r\n`); else { s.end(); resolve(); } });
    s.on('error', reject);
  });
}
const signups = new Map();   // address → { code, token }
const tokens = new Set();
const body = (req) => new Promise(r => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => { try { r(JSON.parse(b || '{}')); } catch { r({}); } }); });
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (o, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/api/signup' && req.method === 'POST') {
    const { email } = await body(req);
    const code = String(100000 + Math.floor(Math.random() * 900000)), token = Math.random().toString(36).slice(2);
    signups.set(email, { code, token }); tokens.add(token);
    // A moment later, as a real application's mail is.
    setTimeout(() => sendMail({ to: email, subject: 'Your code for Linen Shop', html: `<p>Hello,</p><p>Your code is <b>${code}</b>. It lasts ten minutes.</p><p>Or <a href="http://localhost:${PORT}/confirm?token=${token}&amp;from=email">confirm your address</a>. <a href="http://localhost:${PORT}/help">Help</a></p>` }).catch(e => console.log('the page could not send its email:', e.message)), 1200);
    return json({ ok: true });
  }
  if (u.pathname === '/api/verify' && req.method === 'POST') { const { email, code } = await body(req); return json({ ok: signups.get(email)?.code === String(code) }); }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  if (u.pathname === '/confirm') return res.end(`<!doctype html><title>Confirm</title><p>${tokens.has(u.searchParams.get('token')) ? 'Address confirmed by link' : 'This link is not valid'}</p>`);
  res.end(`<!doctype html><title>Sign up</title><style>body{font:15px system-ui;padding:32px}</style><h1>Sign up</h1>
<p><input id="email" placeholder="Email"> <button id="send">Send me a code</button></p><p id="sent"></p>
<p id="step2" hidden><input id="code" placeholder="Code"> <button id="verify">Verify</button></p><p id="out"></p>
<script>
const $ = (id) => document.getElementById(id);
$('send').addEventListener('click', async () => { await fetch('/api/signup', { method: 'POST', body: JSON.stringify({ email: $('email').value }) }); $('sent').textContent = 'We sent you a code'; $('step2').hidden = false; });
$('verify').addEventListener('click', async () => { const r = await (await fetch('/api/verify', { method: 'POST', body: JSON.stringify({ email: $('email').value, code: $('code').value }) })).json(); $('out').textContent = r.ok ? 'Welcome, your address is confirmed' : 'That code is not right'; });
</script>`);
}).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const on = (sel) => ({ locatorType: 'css', locatorValues: [sel] });
const email = (n, spec) => step(n, 'email', { url: null, value: JSON.stringify({ mailbox: '{{MAILBOX}}', to: '{{UNIQUE_EMAIL}}', ...spec }) });
const which = (process.argv[2] || 'hosted,cli,browser,page').split(',');
let x = null;
try {
  const name = `Shop mailbox ${Date.now().toString(36)}`;
  const env = (await must('POST', '/environments', { name }, s.token)).environment;
  await must('PUT', `/environments/${env.id}/variables/MAILBOX`, { value: MAILBOX, isSecret: true }, s.token);
  await must('PUT', `/environments/${env.id}/variables/UNIQUE_EMAIL_BASE`, { value: MAIL_USER, isSecret: false }, s.token);
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: 'mailbox ' + Date.now(), metadata: { url: `${base}/` } }, s.token);
  const sessionId = made.session.id;
  await must('PUT', `/sessions/${sessionId}/actions`, { actions: [
    step(1, 'navigate'),
    step(2, 'fill', { ...on('#email'), value: '{{UNIQUE_EMAIL}}' }),
    step(3, 'click', on('#send')),
    step(4, 'assert-text-visible', { value: 'We sent you a code' }),
    email(5, { subject: 'Your code', withinSeconds: 30, checks: [{ kind: 'from', op: 'contains', value: 'no-reply@shop.test' }, { kind: 'body', op: 'contains', value: 'Your code is' }], remember: [{ name: 'CODE', from: 'body', pattern: '\\b\\d{6}\\b' }, { name: 'LINK', from: 'link', says: 'confirm your address' }] }),
    step(6, 'fill', { ...on('#code'), value: '{{CODE}}' }),
    step(7, 'click', on('#verify')),
    step(8, 'assert-text-visible', { value: 'Welcome, your address is confirmed' }),
    step(9, 'navigate', { url: '{{LINK}}' }),
    step(10, 'assert-text-visible', { value: 'Address confirmed by link' }),
    email(11, { subject: 'Receipt', withinSeconds: 4 }),
  ] }, s.token);
  await must('PUT', `/sessions/${sessionId}/complete`, {}, s.token);

  const run = { hosted: () => runHosted(sessionId, { environmentId: env.id }), cli: () => runCli(sessionId, ['--env', name]) };
  let lastRun = null;
  for (const w of which.filter(n => run[n])) {
    const before = new Set(signups.keys());
    const out = await run[w]();
    lastRun = out;
    console.log(`${w}: ${summary(out)}`);
    const bad = out.results.filter(r => r.status === 'failed');
    check(out.results.length === 11 && bad.length === 1 && bad[0].sequence === 11, `${w}: the page sends a code, the test reads it from the mailbox, types it, and goes to the link from the same email; only the last step fails (${bad.map(r => r.sequence).join(',') || 'none'})`);
    const address = [...signups.keys()].find(a => !before.has(a)) || '';
    check(/^qa\+[a-z0-9]+@shop\.test$/.test(address), `${w}: the run signed up with an address of its own on the mailbox's (${address})`);
    const five = out.results.find(r => r.sequence === 5)?.visual_comparison;
    check(five?.kind === 'email' && five.arrived === true && five.subject === 'Your code for Linen Shop' && /no-reply@shop\.test/.test(five.from) && five.mailbox === `${MAIL_USER} at 127.0.0.1:3143` && (five.rememberedNames || []).join() === 'CODE,LINK' && five.results.every(r => r.passed), `${w}: the run shows which email arrived, from whom, and what was remembered by name (${five?.subject}, waited ${five?.waitedMs} ms)`);
    const code = signups.get(address)?.code || 'no-code';
    check(!JSON.stringify(five).includes(code), `${w}: the code is not in what the email step reports`);
    check(!JSON.stringify(out.results).includes(MAIL_PASSWORD) && !JSON.stringify(out.results).includes(MAILBOX), `${w}: the mailbox's address and password are in nothing the run reports`);
    check(new RegExp(`^No email arrived within 4 seconds: the step waited for an email to ${address.replace(/[+.]/g, '\\$&')} with “Receipt” in its subject\\. 1 other email arrived since the run started: “Your code for Linen Shop” to ${address.replace(/[+.]/g, '\\$&')}\\.$`).test(bad[0]?.error_message || ''), `${w}: an email that never comes fails in words (${bad[0]?.error_message})`);
  }

  if (which.includes('browser')) {
    x = await launchExt();
    let said = '';
    try { const out = await runBrowser(x, sessionId); said = `${out.run.status}: ${out.results.map(r => `${r.sequence}:${r.status}`).join(' ')} | ${out.results.find(r => r.sequence === 5)?.error_message || ''}`; check(out.results.find(r => r.sequence === 5)?.status === 'skipped' && /a browser cannot read a mailbox/.test(out.results.find(r => r.sequence === 5)?.error_message || ''), `browser: the email step says it was not done (${said.slice(0, 200)})`); }
    catch (err) { check(/secret|variable|environment|MAILBOX|UNIQUE_EMAIL/i.test(String(err.message)), `browser: a run in the browser is not started with this test, in words (${String(err.message).slice(0, 200)})`); }
  }

  if (which.includes('page') && lastRun) {
    const b = await chromium.launch();
    const d = await (await b.newContext({ viewport: { width: 1360, height: 1000 } })).newPage();
    const problems = [];
    d.on('pageerror', e => problems.push(`pageerror: ${e.message.slice(0, 160)}`));
    await d.goto('http://localhost:3000/'); await d.fill('input[type=email]', s.email); await d.fill('input[type=password]', s.password); await d.click('button[type=submit]');
    await d.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
    await d.goto(`http://localhost:3000/runs/${lastRun.run.id}/results?step=5`); await d.waitForLoadState('networkidle').catch(() => {}); await sleep(1200);
    // The page opens on the step that failed; the email that DID arrive is step 5.
    await d.getByText(/Wait for an email to \S+ with “Your code”/).first().click().catch(() => {}); await sleep(900);
    const facts = await d.locator('[data-testid=email-facts]').innerText().catch(() => '');
    check(/“Your code for Linen Shop” from .*no-reply@shop\.test/.test(facts) && /The email's text is not kept with the run; remembered from it: CODE, LINK/.test(facts), `the run's page says which email arrived and what was remembered (${facts.replace(/\s+/g, ' ').slice(0, 150)})`);
    if (process.env.QA_MAIL_SHOT) await d.screenshot({ path: process.env.QA_MAIL_SHOT, fullPage: true });
    await d.goto(`http://localhost:3000/sessions/${sessionId}`); await d.waitForLoadState('networkidle').catch(() => {}); await sleep(900);
    const page = await d.locator('body').innerText();
    check(/Wait for an email to \{\{UNIQUE_EMAIL\}\} with “Your code” in its subject/.test(page), 'the test page reads the step in words');
    // The step's editor opens with the step.
    await d.getByText(/Wait for an email to \{\{UNIQUE_EMAIL\}\} with “Your code”/).first().click().catch(() => {}); await sleep(700);
    const editor = d.locator('[data-testid=email-editor]').first();
    check(await editor.count() === 1 && /The mailbox/.test(await editor.innerText()) && await editor.locator('[data-testid=email-remember]').count() === 2 && await editor.locator('[data-testid=email-rule]').count() === 2, 'the step\'s editor shows the mailbox, the two rules and the two remembered values');
    if (process.env.QA_MAIL_SHOT) await d.screenshot({ path: process.env.QA_MAIL_SHOT.replace(/\.png$/, '-editor.png'), fullPage: true });
    check(problems.length === 0, `no script error on the pages (${problems.join('; ') || 'none'})`);
    await b.close();
  }
} finally { await x?.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

// A fill the person typed is replayed key by key; one that arrived without a key is set in
// one go. Records with the built extension on a sign-in form whose script turns its button
// on at "keyup" (what a real shop did on 2026-11-24, when replayed fills pressed no key and
// the click on the still-disabled button failed), then replays on the hosted runner, the
// CLI worker and in the browser.
//   node typed-fill.mjs          needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, getSession, fmt, runHosted, runCli, runBrowser, summary, must, state, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_TYPED_PORT || 8946);
const PAGE = `<!doctype html><html><head><title>Typed fill fixture</title></head><body style="font:16px system-ui;padding:40px">
<h1>Sign in</h1>
<form id="login_form" onsubmit="return false">
  <p><label for="login_email">Email</label><br><input id="login_email" type="email" data-testid="input-modal-email" autocomplete="off"></p>
  <p><label for="login_pass">Password</label><br><input id="login_pass" type="password" data-testid="input-modal-pass" autocomplete="off"></p>
  <p><label for="coupon">Coupon</label><br><input id="coupon" type="text" data-testid="coupon"> <button type="button" id="paste-coupon" data-testid="paste-coupon">Use my coupon</button></p>
  <p><button type="button" id="btn-primary" data-testid="modal-signin-btn" disabled>Sign In</button></p>
</form>
<p id="result" data-testid="result"></p>
<script>(() => {
  const email = document.getElementById('login_email'), pass = document.getElementById('login_pass'), btn = document.getElementById('btn-primary');
  // The shop's rule, as its own script has it: looked at only when a key is released.
  const check = () => { btn.disabled = !(/^\\S+@\\S+\\.\\S+$/.test(email.value) && pass.value !== ''); };
  email.addEventListener('keyup', check); pass.addEventListener('keyup', check);
  btn.addEventListener('click', () => { document.getElementById('result').textContent = 'Signed in as ' + email.value; });
  // Text that arrives with no key at all: the page puts it there.
  document.getElementById('paste-coupon').addEventListener('click', () => { const c = document.getElementById('coupon'); c.value = 'SAVE20'; c.dispatchEvent(new Event('input', { bubbles: true })); c.dispatchEvent(new Event('change', { bubbles: true })); });
})();</script></body></html>`;
// /plain: the same form with a "Code" field in place of the password. A test with a
// recorded secret runs in a browser only for the person who recorded it (and the recorder
// takes any field named like a password for one), while this script signs the extension in
// with a key: the run in this browser is checked on that page.
const PLAIN = PAGE.replaceAll('login_pass', 'login_code').replace('type="password"', 'type="text"').replace('input-modal-pass', 'input-code').replace('>Password<', '>Code<');
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(req.url.startsWith('/plain') ? PLAIN : PAGE); }).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };

const x = await launchExt();
try {
  const page = await x.ctx.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await startRecording(x, page, 'typed fill');
  // A person: click the field, type on the keyboard.
  await page.click('#login_email'); await page.keyboard.type('someone@example.com', { delay: 25 });
  await page.click('#login_pass'); await page.keyboard.type('Abcdef12!', { delay: 25 });
  await page.click('#paste-coupon');
  await sleep(300);
  check(await page.evaluate(() => !document.getElementById('btn-primary').disabled), 'while recording, typing turned the button on');
  await page.click('#btn-primary');
  await sleep(500);
  const { sessionId } = await stopRecording(x, page);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  const fills = acts.filter(a => a.action_type === 'fill');
  const of = (needle) => fills.find(a => (a.locator_value_1 || '').includes(needle) || [2, 3, 4, 5, 6, 7].some(i => (a[`locator_value_${i}`] || '').includes(needle)));
  const emailFill = of('email'), passFill = of('pass'), couponFill = of('coupon');
  check(!!emailFill && emailFill.typed === true && emailFill.value === 'someone@example.com', `recorded: the email is a typed fill (${JSON.stringify(emailFill && { typed: emailFill.typed, value: emailFill.value })})`);
  check(!!passFill && passFill.typed === true && /^\{\{\w+\}\}$/.test(passFill.value || ''), `recorded: the password is a typed fill and still only a placeholder (${JSON.stringify(passFill && { typed: passFill.typed, value: passFill.value })})`);
  check(!couponFill || couponFill.typed === false, `recorded: text the page put in a field without a key is not typed (${JSON.stringify(couponFill ? { typed: couponFill.typed, value: couponFill.value } : 'no fill step')})`);
  check(acts.filter(a => a.action_type !== 'fill').every(a => a.typed === false), 'recorded: no other step is typed');

  const all = (process.argv[2] || 'hosted,cli,browser').split(',');
  const where = all.filter(w => w !== 'browser');
  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId) };
  for (const w of where) {
    const out = await run[w]();
    console.log(`${w}: ${summary(out)}`);
    check(out.run.status === 'completed', `replayed on ${w}: every step passed, the click on Sign In included`);
  }
  // The same test as it would have been recorded before: the fills not typed.
  for (const f of [emailFill, passFill]) await must('PUT', `/sessions/actions/${f.id}`, { typed: false }, state().token);
  const before = await run[where[0]]();
  console.log(`${where[0]}, fills set in one go: ${summary(before)}`);
  const bad = before.results.find(r => r.status === 'failed');
  check(before.run.status === 'failed' && /not enabled|it is disabled/.test(bad?.error_message || ''), 'with the fills set in one go the button stays disabled and the click fails, as in the real run');
  // The switch on the test page puts it right without recording again.
  for (const f of [emailFill, passFill]) await must('PUT', `/sessions/actions/${f.id}`, { typed: true }, state().token);
  const again = await run[where[0]]();
  check(again.run.status === 'completed', `switched back to "Type it key by key": passes again on ${where[0]}`);

  if (all.includes('browser')) {
    await page.close(); // startRecording takes the first tab of the site
    const plain = await x.ctx.newPage();
    await plain.goto(`http://localhost:${PORT}/plain`);
    await startRecording(x, plain, 'typed fill, in this browser');
    await plain.click('#login_email'); await plain.keyboard.type('someone@example.com', { delay: 25 });
    await plain.click('#login_code'); await plain.keyboard.type('a-code-1', { delay: 25 });
    await plain.click('#btn-primary');
    await sleep(500);
    const rec = await stopRecording(x, plain);
    const steps = await getSession(rec.sessionId);
    const typed = steps.filter(a => a.action_type === 'fill');
    check(typed.length === 2 && typed.every(a => a.typed === true), `recorded for the browser run: two typed fills (${typed.map(a => `${a.value}:${a.typed}`).join(', ')})`);
    const inBrowser = await runBrowser(x, rec.sessionId);
    console.log(`browser: ${summary(inBrowser)}`);
    check(inBrowser.run.status === 'completed', 'replayed in this browser: every step passed, the click on Sign In included');
    for (const f of typed) await must('PUT', `/sessions/actions/${f.id}`, { typed: false }, state().token);
    const oneGo = await runBrowser(x, rec.sessionId);
    console.log(`browser, fills set in one go: ${summary(oneGo)}`);
    check(oneGo.run.status === 'failed' && /it is disabled|not enabled/.test(oneGo.results.find(r => r.status === 'failed')?.error_message || ''), 'in this browser too, fills set in one go leave the button disabled');
  }
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

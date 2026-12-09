// "Looks the same as last time", from the recorder to every replay and to the run's page.
// Records with the built extension through the toolbar's menu: one check on a part of the
// page with its clock left out (a click on the part, then a click on what to leave out),
// one on the whole page. Then:
//   - the first run on the hosted runner keeps the pictures and warns once; the next passes
//     although the clock shows another time;
//   - the page changes (a badge goes missing): the run fails on exactly that, in words, and
//     stays failed until a PERSON accepts the new picture on the run's page (done here in
//     the dashboard itself, with the button), after which runs pass;
//   - the CLI worker on this computer compares with the same accepted pictures;
//   - a run in the person's own browser says it was not compared (never pass, never fail).
//   node looks.mjs [hosted,cli,browser,page]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { launchExt, startRecording, stopRecording, addCheck, getSession, fmt, runHosted, runCli, runBrowser, summary, sleep, state, call } from './lib.mjs';

const PORT = Number(process.env.QA_LOOKS_PORT || 8953);
// What the shop looks like, switched between runs: GET /__look?badge=off
let look = {};
let served = 0;
const shop = () => `<!doctype html><html lang="en-US"><head><title>Linen Shop</title><style>
  body { margin: 32px; font: 16px Arial, sans-serif; background: #fff; color: #111 }
  #card { width: 280px; padding: 16px; border: 2px solid #222; background: #f4f1ea }
  #card h2 { margin: 0 0 8px } #clock { color: #666 }
  #badge { display: ${look.badge === 'off' ? 'none' : 'inline-block'}; background: #1b7f3b; color: #fff; padding: 2px 8px }
</style></head><body>
<h1>Linen Shop</h1>
<div id="card" class="product-card"><h2>Linen shirt</h2><p>$40.00 <span id="badge">In stock</span></p><p id="clock">Seen at 10:${String(served++ % 60).padStart(2, '0')}:07</p></div>
<p>Free delivery over $50</p>
</body></html>`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__look') { look = Object.fromEntries(u.searchParams); res.end('ok'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(shop());
}).listen(PORT);
const setLook = (q = '') => fetch(`http://localhost:${PORT}/__look?${q}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const panel = (p) => p.locator(`${O} [role=dialog]`);
const spec = (a) => { try { return JSON.parse(a.value); } catch { return null; } };
const stepsOf = (out) => out.results.filter(r => r.action_type === 'assert-looks-same').sort((a, b) => a.sequence - b.sequence);
const all = (process.argv[2] || 'hosted,cli,browser,page').split(',');

const x = await launchExt();
try {
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/`);
  await startRecording(x, p, 'looks the same ' + Date.now());

  // ── A part of the page, with its clock left out ──
  await addCheck(p, 'Looks the same as last time');
  check(/Keep a screenshot of the whole page, or click the part/.test(await p.locator(O).innerText()), 'the menu entry asks for the whole page or a click on a part');
  await p.locator('#card h2').click(); await sleep(700);
  check(await panel(p).count() === 1 && /What should keep its look\?/.test(await panel(p).innerText()), 'a click on the page opens the panel (the click is not a step)');
  const options = await p.locator(`${O} [role=option]`).allInnerTexts();
  const cardAt = options.findIndex(t => /^\s*(The )?card /i.test(t));
  check(cardAt >= 0 && options.some(t => /heading “Linen shirt”/i.test(t) && /you clicked here/.test(t)), `the panel offers the clicked heading and the card it sits in (${options.map(t => t.trim().replace(/\s+/g, ' ')).join(' | ')})`);
  await p.locator(`${O} [role=option]`).nth(Math.max(0, cardAt)).click(); await sleep(300);
  await p.locator(`${O} button`).filter({ hasText: 'Leave a part out' }).click(); await sleep(200);
  check(/Now click that part on the page/.test(await panel(p).innerText()), 'the panel waits for a click on the part to leave out');
  await p.locator('#clock').click(); await sleep(500);
  check(/Keep it in/.test(await panel(p).innerText()) && /1 left out/.test(await panel(p).innerText()), `the clicked clock is listed as left out (${(await panel(p).innerText()).match(/One part[^\n]*/)?.[0] || ''})`);
  check(await p.locator('.qa-looks-outline').count() >= 2, 'the chosen part is outlined and the part left out is painted over on the page');
  await p.locator(`${O} button`).filter({ hasText: /^Add check$/ }).last().click(); await sleep(700);

  // ── The whole page ──
  await addCheck(p, 'Looks the same as last time');
  await p.locator(`${O} button`).filter({ hasText: /^The whole page$/ }).click(); await sleep(500);
  check(/The page, as the window shows it/.test(await panel(p).innerText()), 'the bar\'s "The whole page" opens the panel with no click on the page');
  await p.locator(`${O} button`).filter({ hasText: 'Leave a part out' }).click(); await sleep(200);
  await p.locator('#clock').click(); await sleep(500);
  await p.locator(`${O} button`).filter({ hasText: /^Add check$/ }).last().click(); await sleep(700);

  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  const looks = acts.filter(a => a.action_type === 'assert-looks-same');
  check(acts.filter(a => a.action_type === 'click').length === 0, 'none of the clicks made while choosing became a step');
  check(looks.length === 2 && !!looks[0].locator_value_1 && !looks[1].locator_value_1, 'recorded: one step on a part (with its locator), one on the page (without)');
  const leftOut = spec(looks[0])?.ignore || [];
  check(leftOut.length === 1 && /clock/.test(leftOut[0]) && spec(looks[0])?.strictness === 'normal' && /^card “Linen shirt/.test(spec(looks[0])?.target || ''), `the part's step names its part and the one part left out (${looks[0]?.value})`);
  check(JSON.stringify(spec(looks[1])) === JSON.stringify({ ignore: leftOut, strictness: 'normal' }), `the page's step leaves the same part out and names no part (${looks[1]?.value})`);
  await p.close();

  const s = state();
  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId), browser: () => runBrowser(x, sessionId) };
  const words = (out) => stepsOf(out).map(r => `${r.status}${r.error_message ? `: ${r.error_message}` : ''}`);
  let failedRun = null;

  if (all.includes('hosted')) {
    await setLook();
    const first = await run.hosted();
    console.log(`hosted, the first run: ${summary(first)}`);
    check(first.run.status === 'completed' && stepsOf(first).every(r => r.status === 'warned' && /^This is the first screenshot of this step here/.test(r.error_message || '')), `hosted: the first run keeps both pictures and warns once (${words(first)[0]?.slice(0, 70)})`);
    const again = await run.hosted();
    console.log(`hosted, the same page a minute later: ${summary(again)}`);
    check(again.run.status === 'completed' && stepsOf(again).every(r => r.status === 'passed'), `hosted: the same page passes although its clock shows another time (${words(again).join(' | ')})`);

    await setLook('badge=off');
    failedRun = await run.hosted();
    console.log(`hosted, the badge is gone: ${summary(failedRun)}`);
    const bad = stepsOf(failedRun)[0];
    check(failedRun.run.status === 'failed' && /^Card “Linen shirt[^”]*” does not look the same as the accepted screenshot: (\d+(\.\d+)?% of it changed|its size changed from \d+×\d+ to \d+×\d+)$/.test(bad?.error_message || ''), `hosted: fails on the part that changed, in words (${bad?.error_message})`);
    const pictures = await call('GET', `/runs/${failedRun.run.id}/looks-of/${bad.sequence}`, undefined, s.token);
    check(pictures.ok && pictures.looks && pictures.looks.same === false && pictures.looks.accepted && pictures.looks.taken.dataUrl.startsWith('data:image/png;base64,'), `the run's page has both pictures for that step (${pictures.looks?.taken?.width}×${pictures.looks?.taken?.height}, ${pictures.looks?.where?.engine} on ${pictures.looks?.where?.platform}${pictures.looks?.where?.headed ? ', window shown' : ', no window'})`);
    const stillBad = await run.hosted();
    check(stillBad.run.status === 'failed', 'hosted: a run cannot change the accepted picture by itself; it fails again');
    failedRun = stillBad;
  }

  // ── A person accepts the new picture, on the run's page in the dashboard ──
  if (all.includes('page') && failedRun) {
    const b = await chromium.launch();
    const d = await (await b.newContext({ viewport: { width: 1360, height: 950 } })).newPage();
    const problems = [];
    d.on('pageerror', e => problems.push(`pageerror: ${e.message.slice(0, 160)}`));
    await d.goto('http://localhost:3000/'); await d.fill('input[type=email]', s.email); await d.fill('input[type=password]', s.password); await d.click('button[type=submit]');
    await d.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
    const seq = stepsOf(failedRun)[0].sequence;
    await d.goto(`http://localhost:3000/runs/${failedRun.run.id}/results?step=${seq}`); await d.waitForLoadState('networkidle').catch(() => {}); await sleep(1200);
    // The failed step is the one the page opens on; if not, choose it in the list.
    if (!(await d.locator('[data-testid=looks-pictures]').count())) { await d.getByText(/looks the same as last time/i).first().click().catch(() => {}); await sleep(900); }
    const box = d.locator('[data-testid=looks-pictures]');
    check(await box.count() === 1 && await box.locator('img').count() === 2 && /Accepted/.test(await box.innerText()) && /This run/.test(await box.innerText()), `the run's page shows the accepted picture beside this run's (${(await box.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120)})`);
    if (process.env.QA_LOOKS_SHOT) await d.screenshot({ path: process.env.QA_LOOKS_SHOT, fullPage: true });
    await box.getByRole('button', { name: 'Accept this as the new look' }).click(); await sleep(300);
    check(/Accept this as the new look\?/.test(await d.locator('[role=alertdialog]').innerText()), 'accepting asks once, in the dashboard\'s own dialog');
    await d.locator('[role=alertdialog]').getByRole('button', { name: 'Accept the new look' }).click(); await sleep(1500);
    check(/is the accepted screenshot now/.test(await box.innerText()) && await box.getByRole('button', { name: 'Accept this as the new look' }).count() === 0, 'accepted: the page says so and offers nothing more to accept');
    check(problems.length === 0, `no script error on the run's page (${problems.join('; ') || 'none'})`);
    // The step's own settings on the test page.
    await d.goto(`http://localhost:3000/sessions/${sessionId}`); await d.waitForLoadState('networkidle').catch(() => {}); await sleep(900);
    const body = await d.locator('body').innerText();
    check(/looks the same as last time, 1 part left out/i.test(body), 'the test page reads the step in words');
    await b.close();
    const after = await run.hosted();
    console.log(`hosted, after a person accepted the new look: ${summary(after)}`);
    // The page's own picture was not accepted (only the part's was): it still differs.
    check(stepsOf(after)[0]?.status === 'passed', `hosted: the accepted part passes now (${words(after)[0]})`);
    check(stepsOf(after)[1]?.status === 'failed', `hosted: the page's own picture was not accepted, so that step still fails (${words(after)[1]?.slice(0, 90)})`);
    const accepted = await call('POST', `/runs/${after.run.id}/looks-of/${stepsOf(after)[1].sequence}/accept`, {}, s.token);
    check(accepted.ok, 'the page\'s picture accepted too (by the signed-in person, through the API the button uses)');
  }

  if (all.includes('cli')) {
    const out = await run.cli();
    console.log(`cli, the page as accepted: ${summary(out)}`);
    check(stepsOf(out).length === 2 && stepsOf(out).every(r => r.status === 'passed' || r.status === 'warned'), `cli: this computer compares with the same accepted pictures (${words(out).map(w => w.slice(0, 60)).join(' | ')})`);
    await setLook(all.includes('page') && failedRun ? '' : 'badge=off');
    const changed = await run.cli();
    console.log(`cli, the page changed again: ${summary(changed)}`);
    check(changed.run.status === 'failed' && /does not look the same as the accepted screenshot/.test(stepsOf(changed)[0]?.error_message || ''), `cli: a change fails there too (${stepsOf(changed)[0]?.error_message})`);
    await setLook(all.includes('page') && failedRun ? 'badge=off' : '');
  }

  if (all.includes('browser')) {
    const out = await run.browser();
    console.log(`browser: ${summary(out)}`);
    check(out.run.status === 'completed' && stepsOf(out).length === 2 && stepsOf(out).every(r => r.status === 'skipped' && /^Not compared in this run: a run in your own browser takes no screenshot to compare/.test(r.error_message || '')), `browser: both steps say they were not compared, and the run goes on (${words(out)[0]?.slice(0, 90)})`);
  }
  await setLook();
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

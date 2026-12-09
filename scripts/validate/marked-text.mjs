// "Text is on the page" → "a text, part of it changes": the person types the text as it
// reads now, marks the part that changes, and the check is saved without a pattern to
// write. Recorded with the built extension, replayed on the hosted runner, the CLI worker
// and in the browser against another order number (passes) and a page without the text
// (fails, in words that show no pattern).
//   node marked-text.mjs [hosted,cli,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, addCheck, getSession, fmt, runHosted, runCli, runBrowser, summary, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_MARKED_PORT || 8976);
let order = '12345';
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__order') { order = u.searchParams.get('n') ?? ''; res.end('ok'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><title>Thanks</title><h1>Thank you</h1><p id="line">${order ? `Order #${order} placed` : 'Your basket is empty'}</p>`);
}).listen(PORT);
const setOrder = (n) => fetch(`http://localhost:${PORT}/__order?n=${n}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const x = await launchExt();
try {
  await setOrder('12345');
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/`);
  await startRecording(x, p, 'marked text ' + Date.now());
  await addCheck(p, 'Text is on the page');
  await p.locator(`${O} select[aria-label^="The text itself"]`).selectOption('changing'); await sleep(300);
  const field = p.locator(`${O} input`).last();
  await field.fill('Order #12345 placed'); await sleep(300);
  check(/Now select the part of it that changes/.test(await p.locator(O).innerText()), 'the bar asks for the changing part to be selected');
  await field.evaluate(el => { el.focus(); el.setSelectionRange(7, 12); });
  await p.locator(`${O} button`).filter({ hasText: /^a number$/ }).click(); await sleep(400);
  const said = await p.locator(O).innerText();
  check(/Reads like “Order #… placed”\. On the page now: “Order #12345 placed”/.test(said), `marking 12345 as a number: how it reads, and what on the page fits now (${(said.match(/Reads like[^\n]*/) || [''])[0]})`);
  await p.locator(`${O} button`).filter({ hasText: /^Add check$/ }).last().click(); await sleep(700);
  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  const step = acts.find(a => a.action_type === 'assert-page');
  check(!!step && step.value === JSON.stringify({ what: 'text', op: 'matches', value: 'Order\\s+#\\d+\\s+placed', like: 'Order #… placed' }), `recorded: the pattern made from the marks, with how it reads (${step?.value})`);
  await p.close();

  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId), browser: () => runBrowser(x, sessionId) };
  for (const w of (process.argv[2] || 'hosted,cli,browser').split(',')) {
    await setOrder('98701');
    const good = await run[w]();
    console.log(`${w}, another order number: ${summary(good)}`);
    check(good.run.status === 'completed', `${w}: another order number still passes`);
    await setOrder('');
    const bad = await run[w]();
    const why = bad.results.find(r => r.status === 'failed')?.error_message || '';
    check(bad.run.status === 'failed' && why === 'A text on the page should read like “Order #… placed” (nothing the page shows does)', `${w}: without the text it fails in words, no pattern shown (${why})`);
  }
  await setOrder('12345');
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

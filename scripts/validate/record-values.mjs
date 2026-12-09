// Value checks, from the recorder to every replay: what an element shows and holds, the
// page's address and title, and a value remembered in one step and used in the ones after.
// Records with the built extension through the toolbar's menu on its own page (an order
// confirmation with an order number, a subtotal, tax and total, and a search field), then
// replays on the hosted runner, the CLI worker and in the browser. Then the page changes
// (another order number and other amounts): the same test must still pass, because it
// remembers the values instead of holding them; and with a wrong total it must fail.
//   node record-values.mjs [hosted,cli,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, addCheck, finishCheck, getSession, fmt, runHosted, runCli, runBrowser, summary, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_VALUES_PORT || 8948);
// What the shop shows, switched between runs: GET /__order?set=second | wrongtotal | first.
const ORDERS = {
  first: { number: 'A-1023', subtotal: '$1,200.00', tax: '$96.36', total: '$1,296.36', arrives: '30 Nov 2026' },
  second: { number: 'B-77', subtotal: '$40.00', tax: '$3.25', total: '$43.25', arrives: '2 Dec 2026' },
  wrongtotal: { number: 'C-5', subtotal: '$40.00', tax: '$3.25', total: '$44.00', arrives: '2 Dec 2026' },
};
let order = ORDERS.first;
const page = (o) => `<!doctype html><html lang="en-US"><head><title>Order confirmed · Linen Shop</title>
<style>body{font:16px system-ui;padding:40px} .ok{color:#1b7f3b;font-weight:700} td{padding:4px 16px 4px 0} #results{margin-top:12px}</style></head><body>
<h1 id="order" data-testid="order-heading">Order #${o.number} confirmed</h1>
<p class="ok" id="status" data-testid="order-status">Paid</p>
<p id="when" data-testid="arrives">Arrives ${o.arrives}</p>
<table>
  <tr><td>Subtotal</td><td id="subtotal" data-testid="subtotal">${o.subtotal}</td></tr>
  <tr><td>Tax</td><td id="tax" data-testid="tax">${o.tax}</td></tr>
  <tr><td>Total</td><td id="total" data-testid="total">${o.total}</td></tr>
</table>
<p><label for="search">Find an order</label><br><input id="search" data-testid="order-search" autocomplete="off"> <button type="button" id="find" data-testid="find-order">Find</button></p>
<p id="results" data-testid="search-result"></p>
<script>document.getElementById('find').addEventListener('click', () => {
  const q = document.getElementById('search').value.trim();
  document.getElementById('results').textContent = q === ${JSON.stringify(o.number)} ? 'Found order ' + q : 'No order ' + q;
  history.replaceState(null, '', '/orders?find=' + encodeURIComponent(q));
});</script></body></html>`;
const server = http.createServer((req, res) => {
  const set = new URL(req.url, 'http://x').searchParams.get('set');
  if (req.url.startsWith('/__order')) { order = ORDERS[set] || ORDERS.first; res.end('ok'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(page(order));
}).listen(PORT);
const show = (name) => fetch(`http://localhost:${PORT}/__order?set=${name}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const panelButton = (p, label) => p.locator(`${O} button`).filter({ hasText: label }).last();
// A check that is not among the suggestions (how it looks, names from the page's code) sits under "More checks".
const tick = async (p, text) => {
  const label = p.locator(`${O} label`).filter({ hasText: text }).first();
  if (!(await label.count())) { const more = p.locator(`${O} button`, { hasText: /^More checks/ }); if (await more.count()) { await more.first().click(); await sleep(250); } }
  await label.locator('input[type=checkbox]').check(); await sleep(150);
};

const x = await launchExt();
try {
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/orders`);
  await startRecording(x, p, 'value checks ' + Date.now());

  // 1. Remember the order number: only the part after "#".
  await addCheck(p, 'Remember a value');
  await p.click('#order'); await sleep(600);
  check(await p.locator(`${O} [role=dialog]`, { hasText: 'Remember a value' }).count() === 1, 'a click opens the "Remember a value…" panel');
  await p.locator(`${O} select[aria-label="How much of the text to keep"]`).selectOption({ label: 'Only “A-1023”' }); await sleep(300);
  const nameInput = p.locator(`${O} input[aria-label="Name of the remembered value"]`);
  check((await nameInput.inputValue()) === 'ORDER', `the name is suggested from the words before the part (${await nameInput.inputValue()})`);
  await nameInput.fill('ORDER_NUMBER'); await sleep(200);
  check(/“A-1023”/.test(await p.locator(`${O} [role=dialog]`).innerText()), 'the panel shows the value it would keep now');
  await panelButton(p, /^Remember$/).click(); await sleep(500);

  // 2. and 3. The subtotal and the tax, whole.
  for (const [sel, name] of [['#subtotal', 'SUBTOTAL'], ['#tax', 'TAX']]) {
    await addCheck(p, 'Remember a value');   // after one is kept the recorder is recording again: each is opened from the menu
    await p.click(sel); await sleep(600);
    const suggested = await p.locator(`${O} input[aria-label="Name of the remembered value"]`).inputValue();
    check(suggested === name, `the name of ${sel} is suggested from the cell before it (${suggested})`);
    await panelButton(p, /^Remember$/).click(); await sleep(500);
  }
  await finishCheck(p);

  // 4. The total is the sum of the two remembered amounts.
  await addCheck(p, 'Element has');
  await p.click('#total'); await sleep(600);
  await tick(p, 'It says');
  await p.locator(`${O} select[aria-label="How it should compare"]`).first().selectOption('numEquals');
  await p.locator(`${O} input[aria-label="What you expect"]`).first().fill('{{SUBTOTAL}} + {{TAX}}'); await sleep(400);
  check(/✓ true now/.test(await p.locator(`${O} [role=dialog]`).innerText()), 'the sum of the remembered amounts shows as true on the page now');
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);

  // 5. The status: its text, and its colour.
  await addCheck(p, 'Element has');
  await p.click('#status'); await sleep(600);
  await tick(p, 'It says “Paid”');
  await tick(p, 'Text colour is #1b7f3b');
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);

  // 6. The arrival date is after a fixed day.
  await addCheck(p, 'Element has');
  await p.click('#when'); await sleep(600);
  await tick(p, 'It says');
  await p.locator(`${O} select[aria-label="How it should compare"]`).first().selectOption('dateAfter');
  await p.locator(`${O} input[aria-label="What you expect"]`).first().fill('2026-11-27'); await sleep(300);
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);
  await finishCheck(p);

  // 7. Typing the remembered number is recorded as its name.
  await p.click('#search'); await p.keyboard.type('A-1023', { delay: 30 });
  await p.click('#find'); await sleep(500);

  // 8. What the field holds: offered as the remembered value.
  await addCheck(p, 'Element has');
  await p.click('#search'); await sleep(600);
  await tick(p, 'It holds the remembered ORDER_NUMBER');
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);
  // 9. The result names the order.
  await addCheck(p, 'Element has');
  await p.click('#results'); await sleep(600);
  await tick(p, 'It contains the remembered ORDER_NUMBER');
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);
  await finishCheck(p);

  // 10. and 11. The page: its title, and its address by a pattern.
  await addCheck(p, 'Page address or title');
  await p.locator(`${O} select[aria-label="The address or the title of the page"]`).selectOption('title'); await sleep(200);
  check((await p.locator(`${O} input`).last().inputValue()) === 'Order confirmed · Linen Shop', 'choosing "Title" fills in the title the page has now');
  await p.locator(`${O} select[aria-label="How it should compare"]`).selectOption('equals');
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);
  // The bar stays open after a check and keeps the last choice: back to the address.
  await p.locator(`${O} select[aria-label="The address or the title of the page"]`).selectOption('address');
  await p.locator(`${O} select[aria-label="How it should compare"]`).selectOption('matches');
  await p.locator(`${O} input`).last().fill('/orders\\?find=[A-Z]-\\d+$');
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);
  await finishCheck(p);

  // 12. A text on the page by a pattern: typed in the "Text is on the page" bar.
  await addCheck(p, 'Text is on the page');
  await p.locator(`${O} select[aria-label^="The text itself"]`).selectOption('pattern'); await sleep(200);
  await p.locator(`${O} input`).last().fill('Order #[A-Z]-\\d+ confirmed'); await sleep(400);
  check(/✓ On the page now: “Order #A-1023 confirmed”/.test(await p.locator(`${O} [role=status]`).last().innerText()), `the bar shows what the pattern finds on the page now (${(await p.locator(`${O} [role=status]`).last().innerText()).split('\n').pop()})`);
  await panelButton(p, /^Add (check|anyway)$/).click(); await sleep(500);
  await finishCheck(p);

  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  const spec = (a) => { try { return JSON.parse(a.value); } catch { return null; } };
  const remembers = acts.filter(a => a.action_type === 'remember').map(spec);
  check(remembers.length === 3 && remembers.map(r => r.name).join() === 'ORDER_NUMBER,SUBTOTAL,TAX', `recorded: three remember steps (${remembers.map(r => r?.name).join(', ')})`);
  check(remembers[0]?.pattern === 'Order #(\\S+)' && remembers[0]?.from === 'text', `recorded: the order number keeps only the part after "#" (${remembers[0]?.pattern})`);
  const fill = acts.find(a => a.action_type === 'fill');
  check(fill?.value === '{{ORDER_NUMBER}}', `recorded: typing the remembered number is saved as its name (${fill?.value})`);
  const has = acts.filter(a => a.action_type === 'assert-element-has').map(spec);
  check(has.some(h => h.rules.some(r => r.kind === 'text' && r.op === 'numEquals' && r.value === '{{SUBTOTAL}} + {{TAX}}')), 'recorded: the total is checked as the sum of the remembered amounts');
  check(has.some(h => h.rules.some(r => r.kind === 'style' && r.name === 'color' && r.value === '#1b7f3b')), 'recorded: the colour of the status');
  check(has.some(h => h.rules.some(r => r.kind === 'text' && r.op === 'dateAfter' && r.dateOrder === 'mdy')), 'recorded: the date rule carries how this page writes dates');
  check(has.some(h => h.rules.some(r => r.kind === 'value' && r.value === '{{ORDER_NUMBER}}')), 'recorded: the field is checked against the remembered number');
  const pages = acts.filter(a => a.action_type === 'assert-page').map(spec);
  check(pages.length === 3 && pages[0].what === 'title' && pages[0].op === 'equals' && pages[1].what === 'address' && pages[1].op === 'matches' && pages[2].what === 'text' && pages[2].op === 'matches', `recorded: a title check, an address pattern and a pattern for a text on the page (${JSON.stringify(pages)})`);
  const order = acts.map(a => a.action_type);
  check(order.indexOf('remember') < order.indexOf('fill') && order.indexOf('fill') < order.lastIndexOf('assert-element-has'), 'recorded: the steps are in the order they were made');

  const all = (process.argv[2] || 'hosted,cli,browser').split(',');
  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId), browser: () => runBrowser(x, sessionId) };
  await p.close();
  for (const w of all) {
    await show('first');
    const same = await run[w]();
    console.log(`${w}, the order as recorded: ${summary(same)}`);
    check(same.run.status === 'completed', `${w}: passes on the page as it was recorded`);
    const kept = same.results.find(r => r.visual_comparison?.kind === 'remember');
    check(kept?.visual_comparison?.value === 'A-1023', `${w}: the run page is told what was remembered (${kept?.visual_comparison?.name} = ${kept?.visual_comparison?.value})`);

    await show('second');
    const other = await run[w]();
    console.log(`${w}, another order and other amounts: ${summary(other)}`);
    check(other.run.status === 'completed', `${w}: passes on another order, because the values are remembered, not held`);
    check(other.results.find(r => r.visual_comparison?.kind === 'remember')?.visual_comparison?.value === 'B-77', `${w}: this run remembered its own order number`);

    await show('wrongtotal');
    const wrong = await run[w]();
    console.log(`${w}, a total that does not add up: ${summary(wrong)}`);
    const bad = wrong.results.filter(r => r.status === 'failed');
    check(wrong.run.status === 'failed' && bad.length === 1 && /^“Total”: text should be the number \$40\.00 \+ \$3\.25 \(it reads “\$44\.00”\)$/.test(bad[0].error_message || ''), `${w}: fails on exactly the total, in words (${(bad[0]?.error_message || '').slice(0, 140)})`);
  }
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

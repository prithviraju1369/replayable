// "Values…": select in the recorder, validate on the platform, run everywhere.
//   1. In the recorder (the built extension, through the toolbar's menu):
//      - two clicks on prices in two different rows of a grid → "All 4 like the 2 you
//        clicked", saved as a SELECTION with nothing ticked;
//      - three clicks on Subtotal, Tax and Total → "Only the 3 you clicked", with "one is
//        the sum of the others";
//      - the cards against the "4 results" line → "Compare with another value".
//   2. On the platform (the dashboard itself): on the saved selection, "Add a rule":
//      a pattern made by MARKING the changing part of a recorded value, and a sum. Each
//      says whether it holds for the values as they were recorded.
//   3. Runs on the hosted runner, the CLI worker and in the browser pass; then the page is
//      changed three ways and each run fails on exactly that, in words.
//   node values.mjs [hosted,cli,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { launchExt, startRecording, stopRecording, addCheck, getSession, fmt, runHosted, runCli, runBrowser, summary, sleep, state } from './lib.mjs';

const PORT = Number(process.env.QA_VALUES_PORT || 8974);
let page = {};
const shop = () => {
  const prices = (page.prices || '40.00,8.00,15.00,22.00').split(',');
  const names = ['Linen shirt', 'Mug', 'Apron', 'Scarf'];
  const card = (i) => `<div class="card"><span class="name">${names[i]}</span><span class="price">${/^[\d.]+$/.test(prices[i]) ? `$${prices[i]}` : prices[i]}</span></div>`;
  return `<!doctype html><html lang="en-US"><head><title>Linen Shop</title><style>body{font:15px Arial;padding:28px} .shelf{display:flex;gap:12px;margin:8px 0} .card{border:1px solid #999;padding:10px;width:150px} .card span{display:block} td{padding:2px 14px 2px 0}</style></head><body>
<h1>Shirts</h1><p id="found">${page.found || 4} results</p>
<div class="grid" aria-label="Shirts"><div class="shelf">${card(0)}${card(1)}</div><div class="shelf">${card(2)}${card(3)}</div></div>
<table id="sums"><tr><td>Subtotal</td><td id="subtotal">$85.00</td></tr><tr><td>Tax</td><td id="tax">$6.80</td></tr><tr><td>Total</td><td id="total">${page.total || '$91.80'}</td></tr></table>
</body></html>`;
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__set') { page = Object.fromEntries(u.searchParams); res.end('ok'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(shop());
}).listen(PORT);
const set = (q = '') => fetch(`http://localhost:${PORT}/__set?${q}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const panel = (p) => p.locator(`${O} [role=dialog]`);
const options = (p) => p.locator(`${O} [role=option]`);
// An option reads as its title; the values it would take are a second line under it.
const titles = async (p) => (await options(p).allInnerTexts()).map(t => t.trim().split('\n')[0].trim());
const tick = async (p, text) => {
  const label = p.locator(`${O} label`).filter({ hasText: text }).first();
  if (!(await label.count())) { const more = p.locator(`${O} button`, { hasText: /^More checks/ }); if (await more.count()) { await more.first().click(); await sleep(250); } }
  await label.locator('input[type=checkbox]').check(); await sleep(250);
};
const press = async (p, name) => { await p.locator(`${O} button`).filter({ hasText: name }).last().click(); await sleep(700); };
const spec = (a) => { try { return JSON.parse(a.value); } catch { return null; } };
const all = (process.argv[2] || 'hosted,cli,browser').split(',');

const x = await launchExt();
try {
  await set();
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/`);
  await startRecording(x, p, 'values ' + Date.now());

  // ── 1a. Two clicks in two rows of the grid: all four prices, saved as a selection ──
  await addCheck(p, 'Values…');
  await p.locator('.shelf:nth-child(1) .card:nth-child(1) .price').click(); await sleep(700);
  const one = await titles(p);
  check(await panel(p).count() === 1 && /Which ones should the check look at\?/.test(await panel(p).innerText()) && one[0] === 'All 2 like it' && one.includes('Only this one value'), `one click offers what that value stands for; only its own row of cards is seen (${one.join(' | ')})`);
  await p.locator('.shelf:nth-child(2) .card:nth-child(2) .price').click(); await sleep(700);
  const two = await titles(p);
  check(two[0] === 'All 4 like the 2 you clicked' && two[1] === 'Only the 2 you clicked' && await options(p).first().getAttribute('aria-selected') === 'true', `a second click in another row: "all like them" takes in every price (${two.join(' | ')})`);
  check(/“\$40\.00”, “\$8\.00”, “\$15\.00”, “\$22\.00”/.test(await panel(p).innerText()), 'the panel shows the four values it took, in their order');
  check(await p.locator('#qa-list-outline > div').count() >= 6, 'on the page every value taken is outlined and the two clicked ones are marked');
  check(/Nothing ticked: only the selection/.test(await panel(p).innerText()), 'with nothing ticked the panel says only the selection is saved');
  await press(p, /^Save selection$/);

  // ── 1b. Three values in different places: only these, one is the sum of the others ──
  await addCheck(p, 'Values…');
  for (const id of ['#subtotal', '#tax', '#total']) { await p.locator(id).click(); await sleep(500); }
  const three = await titles(p);
  // The line that was on after the second click stays on at the third (it used to flip to "only these" once every value alike had been clicked: usability review, 2026-12-06); "Only the 3 you clicked" is offered beside it and names each value from the page.
  await p.locator(`${O} [role=option]`).filter({ hasText: 'Only the 3 you clicked' }).click(); await sleep(400);
  const names = await p.locator(`${O} input[aria-label^="What the"]`).evaluateAll(els => els.map(e => e.value));
  check(three.includes('Only the 3 you clicked') && names.join() === 'Subtotal,Tax,Total', `three clicks in different places can be the selection itself, each named from the page (${three.join(' | ')}; ${names.join(', ')})`);
  await p.locator(`${O} [role=option]`).filter({ hasText: 'Only the 3 you clicked' }).click(); await sleep(400);
  // The panel has seen which one is the sum of the others and offers it by name, true now.
  check(/Total is the sum of the others\s*true now/.test(await panel(p).innerText()), 'three values where one is the sum of the others: that is what the panel offers, by name');
  await tick(p, 'Total is the sum of the others');
  check(/Total is the sum of the others/.test(await panel(p).innerText()) && /✓ true now/.test(await panel(p).innerText()), 'the rule reads by the values\' names and is true on the page now');
  await press(p, /^Add check$/);

  // ── 1c. The cards against the line that says how many there are ──
  await addCheck(p, 'Values…');
  await p.locator('.shelf:nth-child(1) .card:nth-child(1)').click({ position: { x: 3, y: 3 } }); await sleep(600);
  await p.locator('.shelf:nth-child(2) .card:nth-child(1)').click({ position: { x: 3, y: 3 } }); await sleep(600);
  check((await titles(p))[0] === 'All 4 like the 2 you clicked', `two cards in two rows: all four cards (${(await options(p).allInnerTexts()).map(t => t.trim()).join(' | ')})`);
  await tick(p, 'A value outside the selection');
  await press(p, /^Choose it$/);
  check(/Now click that value on the page/.test(await panel(p).innerText()), 'the panel waits for a click on the other value');
  await p.locator('#found').click(); await sleep(600);
  const said = (await panel(p).innerText());
  check(/is how many there are \(4\)/i.test(said) && /✓ true now/.test(said), `the comparison reads in words and is true now (${(said.match(/[^\n]*is how many[^\n]*/i) || [''])[0].trim()})`);
  await press(p, /^Add check$/);

  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  check(acts.filter(a => a.action_type === 'click').length === 0, 'none of the clicks made while selecting became a step');
  const [sel, sums, cmp] = [acts.find(a => a.action_type === 'assert-list' && !spec(a).each), acts.find(a => a.action_type === 'assert-list' && spec(a).each), acts.find(a => a.action_type === 'assert-compare')];
  check(!!sel && spec(sel).rules.length === 0 && spec(sel).target === 'all prices in “Shirts”' && spec(sel).items.selector === ':scope > div.shelf > div.card > span.price' && spec(sel).sample.join() === '$40.00,$8.00,$15.00,$22.00', `recorded: the selection of all prices, with what they read and nothing to check yet (${sel?.value.slice(0, 140)})`);
  check(!!sums && spec(sums).each.map(v => v.label).join() === 'Subtotal,Tax,Total' && JSON.stringify(spec(sums).rules) === JSON.stringify([{ kind: 'total', which: 3 }]) && spec(sums).each.every(v => v.locators.length > 0), `recorded: three values each with its own selectors, and the rule (${JSON.stringify(spec(sums)?.rules)})`);
  check(!!cmp && spec(cmp).left.kind === 'element' && spec(cmp).right[0].kind === 'list' && spec(cmp).right[0].agg === 'count' && spec(cmp).op === 'equals', `recorded: the "results" line against how many cards there are (${cmp?.value.slice(0, 160)})`);
  await p.close();

  // ── 2. On the platform: validations added on the saved selection ──
  const s = state();
  const b = await chromium.launch();
  const d = await (await b.newContext({ viewport: { width: 1360, height: 1000 } })).newPage();
  const problems = [];
  d.on('pageerror', e => problems.push(`pageerror: ${e.message.slice(0, 160)}`));
  await d.goto('http://localhost:3000/'); await d.fill('input[type=email]', s.email); await d.fill('input[type=password]', s.password); await d.click('button[type=submit]');
  await d.waitForSelector('input[type=password]', { state: 'detached', timeout: 15000 });
  await d.goto(`http://localhost:3000/sessions/${sessionId}`); await d.waitForLoadState('networkidle').catch(() => {}); await sleep(900);
  const body = await d.locator('body').innerText();
  check(/selected, nothing to check yet/.test(body) && /Total is the sum of the others/.test(body) && /is how many .* there are/.test(body), 'the test page reads the three steps in words');
  await d.getByText(/selected, nothing to check yet/).first().click(); await sleep(700);
  const ed = d.locator('[data-testid=list-check-editor]').first();
  check(/As recorded \(4\): “\$40\.00”, “\$8\.00”, “\$15\.00”, “\$22\.00”/.test(await ed.locator('[data-testid=recorded-values]').innerText()), 'the selection\'s editor shows the values as they were recorded');
  const addValidation = async (label) => { await ed.locator('select[aria-label="Add a rule"]').selectOption({ label }); await sleep(400); };
  // A pattern, made by marking the part of a recorded value that changes.
  await addValidation('Every one fits a pattern…');
  const mark = ed.locator('[data-testid=mark-pattern]');
  check(await mark.count() === 1, 'a pattern is offered from a recorded value, not as something to type');
  await mark.locator('input').evaluate(el => { el.focus(); el.setSelectionRange(1, el.value.length); });
  await mark.getByRole('button', { name: 'A number' }).click(); await sleep(400);
  const patternNow = await ed.locator('input[aria-label="What you expect"]').first().inputValue();
  check(patternNow === '^\\$[\\d,]+\\.\\d{2}$' && /Every value should read like \$…/.test(await mark.innerText()), `marking “40.00” in “$40.00” as a number makes the pattern (${patternNow})`);
  await addValidation('They add up to…');
  await addValidation('In sequence (1, 2, 3…)');
  const lives = await ed.locator('[data-testid=rule-live]').allInnerTexts();
  check(lives.join(' | ') === '✓ holds as recorded | ✓ holds as recorded | ✗ not as recorded', `each validation says whether it holds for the recorded values (${lives.join(' | ')})`);
  check(/As recorded: after “\$40\.00” \(1st\) comes “\$8\.00”, not/.test(await ed.innerText()), 'and why not, in the engine\'s own words');
  await ed.locator('[data-testid=list-rule]').nth(2).getByRole('button', { name: /^Remove/ }).click(); await sleep(300);
  await ed.getByRole('button', { name: 'Save' }).click(); await sleep(1200);
  if (process.env.QA_VALUES_SHOT) await d.screenshot({ path: process.env.QA_VALUES_SHOT, fullPage: true });
  const saved = spec((await getSession(sessionId)).find(a => a.id === sel.id));
  check(JSON.stringify(saved.rules) === JSON.stringify([{ kind: 'every', op: 'matches', value: '^\\$[\\d,]+\\.\\d{2}$', like: '$…' }, { kind: 'sum', op: 'equals', value: '85' }]) && saved.sample.length === 4, `saved on the platform: the two validations on the recorded selection (${JSON.stringify(saved.rules)})`);
  check(problems.length === 0, `no script error on the test page (${problems.join('; ') || 'none'})`);
  await b.close();

  // ── 3. Runs ──
  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId), browser: () => runBrowser(x, sessionId) };
  const failures = (out) => out.results.filter(r => r.status === 'failed').map(r => r.error_message || '');
  for (const w of all) {
    await set();
    const good = await run[w]();
    console.log(`${w}, the page as recorded: ${summary(good)}`);
    check(good.run.status === 'completed' && good.results.length === 4, `${w}: the selection with its platform validations, the sum and the comparison all pass`);
    await set('prices=40.00,8.00,Sold+out,22.00');
    const sold = await run[w]();
    check(sold.run.status === 'failed' && /every item should read like “\$…”, but the 3rd is “Sold out”/.test(failures(sold)[0] || ''), `${w}: a value that no longer reads like the others fails by its place and what it reads, without showing a pattern (${(failures(sold)[0] || '').slice(0, 150)})`);
    await set('total=%2495.00');
    const off = await run[w]();
    check(off.run.status === 'failed' && failures(off).length === 1 && /Total should be the sum of the others, but it is 95 and the others add up to 91\.8$/.test(failures(off)[0]), `${w}: a total that is not the sum fails in words (${failures(off)[0]})`);
    await set('found=5');
    const count = await run[w]();
    check(count.run.status === 'failed' && failures(count).length === 1 && /should be how many .* there are, but it is 5 and how many .* there are is 4$/.test(failures(count)[0]), `${w}: "5 results" over four cards fails in words (${failures(count)[0]})`);
  }
  await set();
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

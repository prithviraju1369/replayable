// "Values…" checks (the entry was "List or table…"), from the recorder to every replay: a column sorted by a click,
// one row found by another column, no duplicates, every row of a filtered table, and a
// list that goes on over several pages (drawn again in place, and loaded as new pages).
// Records with the built extension through the toolbar's menu on its own page, replays on
// the hosted runner, the CLI worker and in the browser, then breaks the page three ways
// (the header no longer sorts, a product repeats on a later page, a status is wrong) and
// expects each replay to fail on exactly that check, in words.
//   node record-lists.mjs [hosted,cli,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, addCheck, finishCheck, getSession, fmt, runHosted, runCli, runBrowser, summary, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_LISTS_PORT || 8950);
const ORDERS = [
  ['A-1021', 'Paid', '$12.00'], ['A-1022', 'Pending', '$9.50'], ['A-1023', 'Paid', '$1,200.00'], ['A-1024', 'Paid', '$40.00'], ['A-1025', 'Refunded', '$40.50'],
];
const PRODUCTS = [['Apron', 15], ['Blanket', 60], ['Cushion', 22], ['Duvet', 140], ['Eiderdown', 310], ['Flannel', 6], ['Gown', 85]];
// What is wrong with the shop, switched between runs: GET /__bug?set=unsorted | repeat | status | (nothing).
let bug = '';
const shop = () => `<!doctype html><html lang="en-US"><head><title>Orders · Linen Shop</title>
<style>body{font:15px system-ui;padding:32px;max-width:760px} td,th{padding:4px 18px 4px 0;text-align:left} th{cursor:pointer} .card{display:inline-block;border:1px solid #ccc;border-radius:8px;padding:10px 14px;margin:0 8px 8px 0;min-width:120px} .price{font-weight:700} button,input{font:inherit}</style></head><body>
<h2>Orders</h2>
<p><input id="filter" data-testid="status-filter" placeholder="Filter by status" autocomplete="off"></p>
<table id="orders" data-testid="orders"><thead><tr><th>Order</th><th>Status</th><th id="byTotal" data-testid="sort-total">Total</th></tr></thead><tbody></tbody></table>
<h2>Products</h2>
<section aria-label="Products"><div id="grid" data-testid="product-grid"></div><p><button id="next" data-testid="next-products">Next</button></p></section>
<script>
  const BUG = ${JSON.stringify(bug)};
  const rows = ${JSON.stringify(ORDERS)}.map(r => (BUG === 'status' && r[0] === 'A-1024' ? [r[0], 'Pending', r[2]] : r));
  const products = ${JSON.stringify(PRODUCTS)}.map((p, i) => (BUG === 'repeat' && i === 6 ? ['Apron', 15] : p));
  let dir = 0, filter = '', page = 0;
  const money = (s) => Number(s.replace(/[$,]/g, ''));
  function drawOrders() {
    let list = rows.filter(r => !filter || r[1].toLowerCase().includes(filter));
    if (dir && BUG !== 'unsorted') list = [...list].sort((a, b) => dir * (money(a[2]) - money(b[2])));
    document.querySelector('#orders tbody').innerHTML = list.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('');
  }
  function drawProducts() {
    document.getElementById('grid').innerHTML = products.slice(page * 3, page * 3 + 3).map(p => '<article class="card"><h3>' + p[0] + '</h3><span class="price">$' + p[1] + '.00</span></article>').join('');
    document.getElementById('next').disabled = (page + 1) * 3 >= products.length;
  }
  document.getElementById('byTotal').addEventListener('click', () => { dir = dir === 1 ? -1 : 1; setTimeout(drawOrders, 250); });
  document.getElementById('filter').addEventListener('input', (e) => { filter = e.target.value.toLowerCase(); drawOrders(); });
  document.getElementById('next').addEventListener('click', () => { page++; setTimeout(drawProducts, 200); });
  drawOrders(); drawProducts();
</script></body></html>`;
// The same products, three to a page, each page a page of its own: "Next" is a link.
const pager = (n) => {
  const list = PRODUCTS.map((p, i) => (bug === 'repeat' && i === 6 ? ['Apron', 15] : p));
  return `<!doctype html><html lang="en-US"><head><title>Catalog page ${n}</title><style>body{font:15px system-ui;padding:32px}</style></head><body>
<h2>Catalog</h2><ul id="catalog" data-testid="catalog">${list.slice((n - 1) * 3, n * 3).map(p => `<li class="product">${p[0]}</li>`).join('')}</ul>
<p>${n * 3 < list.length ? `<a id="more" data-testid="more-products" href="/catalog?page=${n + 1}">More products</a>` : '<span id="more" data-testid="more-products" class="disabled" aria-disabled="true">More products</span>'}</p></body></html>`;
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__bug') { bug = u.searchParams.get('set') || ''; res.end('ok'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(u.pathname === '/catalog' ? pager(Number(u.searchParams.get('page') || 1)) : shop());
}).listen(PORT);
const setBug = (name) => fetch(`http://localhost:${PORT}/__bug?set=${name}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const panel = (p) => p.locator(`${O} [role=dialog]`);
const tick = async (p, text) => {
  const label = p.locator(`${O} label`).filter({ hasText: text }).first();
  if (!(await label.count())) { const more = p.locator(`${O} button`, { hasText: /^More checks/ }); if (await more.count()) { await more.first().click(); await sleep(250); } }
  await label.locator('input[type=checkbox]').check(); await sleep(250);
};
const addIt = async (p) => { await p.locator(`${O} button`).filter({ hasText: /^Add (check|anyway)$/ }).last().click(); await sleep(500); };
const spec = (a) => { try { return JSON.parse(a.value); } catch { return null; } };

const x = await launchExt();
try {
  // ── The shop: a table and a grid drawn in place ──
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/shop`);
  await startRecording(x, p, 'list checks ' + Date.now());

  await p.click('#byTotal'); await sleep(700);                       // the page sorts its table low to high
  await addCheck(p, 'Values…');
  await p.click('#orders tbody tr:nth-child(2) td:nth-child(3)'); await sleep(700);
  check(await panel(p).count() === 1 && /All 5 in the column “Total”/.test(await panel(p).innerText()), 'a click on a cell offers its column over the table\'s rows');
  check(/sorted low to high/.test(await panel(p).innerText()), 'the panel reads the column as numbers and sees how it is ordered now');
  await tick(p, 'sorted low to high');
  check(/✓ true now/.test(await panel(p).innerText()), 'the rule shows as true on the page now');
  await addIt(p);

  // One row, found by its order number. (Each check is opened from the menu: after one is added the recorder is recording again.)
  await addCheck(p, 'Values…');
  await p.click('#orders tbody tr:nth-child(3) td:nth-child(2)'); await sleep(700);
  { const more = p.locator(`${O} button`, { hasText: /^More checks/ }); if (await more.count()) { await more.first().click(); await sleep(250); } }   // one row of a table is among the further checks
  const rowLabel = await p.locator(`${O} label`).filter({ hasText: 'The row where' }).first().innerText();
  check(/The row where Order is “A-1024”/.test(rowLabel), `a row is offered by the column that tells rows apart (${rowLabel.trim()})`);
  await tick(p, 'The row where');
  await addIt(p);

  // The order numbers: none twice, five of them.
  await addCheck(p, 'Values…');
  await p.click('#orders tbody tr:nth-child(1) td:nth-child(1)'); await sleep(700);
  await tick(p, 'No two are the same');
  await tick(p, 'There are 5 of them');
  await addIt(p);
  await finishCheck(p);

  // A filter, then every row that is left.
  await p.click('#filter'); await p.keyboard.type('paid', { delay: 30 }); await sleep(500);
  await addCheck(p, 'Values…');
  await p.click('#orders tbody tr:nth-child(1) td:nth-child(2)'); await sleep(700);
  await tick(p, 'Every one…');
  await p.locator(`${O} select[aria-label="How it should compare"]`).first().selectOption('equals');
  await p.locator(`${O} input[aria-label="What you expect"]`).first().fill('Paid'); await sleep(300);
  check(/✓ true now/.test(await panel(p).innerText()), '"every item is Paid" is true of the filtered table now');
  await addIt(p);

  // The products: a part of each card, on every page.
  await addCheck(p, 'Values…');
  await p.click('#grid article:nth-child(2) h3'); await sleep(700);
  check(/All 3 like it/.test(await panel(p).innerText()), `a click on a card's name offers that part of every card (${(await p.locator(`${O} [role=option]`).first().innerText()).trim()})`);
  await tick(p, 'sorted A to Z');
  await tick(p, 'No two are the same');
  await tick(p, 'There are 3 of them');
  await p.locator(`${O} input[aria-label="Number"]`).fill('7');
  await tick(p, 'Also the next pages of this list');
  await p.locator(`${O} button`).filter({ hasText: /^Choose it$/ }).click(); await sleep(300);
  await p.click('#next'); await sleep(500);
  check(/Pressing “Next” for more/.test(await panel(p).innerText()), 'the next click on the page chooses the button for the next page');
  check((await p.locator('#grid article').first().innerText()).includes('Apron'), 'choosing the button did not press it: the page still shows its first products');
  await addIt(p);
  await finishCheck(p);
  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  const lists = acts.filter(a => a.action_type === 'assert-list').map(spec);
  check(lists.length === 5, `recorded: five list checks (${lists.length})`);
  check(lists[0]?.target === 'column “Total” of table “Orders”' && lists[0].items.selector === ':scope > tbody > tr' && lists[0].part.selector === ':scope > td:nth-child(3)', `recorded: the column by its header and the table by its heading (${lists[0]?.target})`);
  check(JSON.stringify(lists[0]?.rules) === JSON.stringify([{ kind: 'sorted', by: 'number', direction: 'asc' }]), `recorded: sorted low to high, as numbers (${JSON.stringify(lists[0]?.rules)})`);
  const row = lists[1]?.rules?.[0];
  check(row?.kind === 'row' && row.where.label === 'Order' && row.where.value === 'A-1024' && row.where.selector === ':scope > td:nth-child(1)' && row.op === 'equals' && row.value === 'Paid', `recorded: the row where Order is A-1024 has Status Paid (${JSON.stringify(row)})`);
  check(JSON.stringify(lists[2]?.rules) === JSON.stringify([{ kind: 'unique' }, { kind: 'count', op: 'equals', value: 5 }]), 'recorded: no two order numbers the same, five of them');
  check(JSON.stringify(lists[3]?.rules) === JSON.stringify([{ kind: 'every', op: 'equals', value: 'Paid' }]), 'recorded: every status is Paid');
  check(lists[4]?.items.selector === ':scope > article.card' && lists[4].part.selector === 'h3' && lists[4].pages?.next?.length > 0 && lists[4].pages.max === 10, `recorded: the name of each card, with the button for more (${JSON.stringify(lists[4]?.pages?.next?.slice(0, 1))})`);
  check(acts.every(a => a.action_type !== 'click' || !(a.locator_value_1 || '').includes('next-products')), 'recorded: choosing the button for more is not a click step');

  // ── The catalog: each page a page load ──
  await p.close();
  const c = await x.ctx.newPage();
  await c.goto(`http://localhost:${PORT}/catalog`);
  await startRecording(x, c, 'list over loaded pages ' + Date.now());
  await addCheck(c, 'Values…');
  await c.click('#catalog li:nth-child(1)'); await sleep(700);
  await tick(c, 'sorted A to Z');
  await tick(c, 'No two are the same');
  await tick(c, 'There are 3 of them');
  await c.locator(`${O} input[aria-label="Number"]`).fill('7');
  await tick(c, 'Also the next pages of this list');
  await c.locator(`${O} button`).filter({ hasText: /^Choose it$/ }).click(); await sleep(300);
  await c.click('#more'); await sleep(500);
  check(new URL(c.url()).searchParams.get('page') == null, 'choosing a link for more does not follow it');
  await addIt(c);
  await finishCheck(c);
  const catalog = await stopRecording(x, c);
  console.log(fmt(await getSession(catalog.sessionId)));
  await c.close();

  const all = (process.argv[2] || 'hosted,cli,browser').split(',');
  const run = (sid) => ({ hosted: () => runHosted(sid), cli: () => runCli(sid), browser: () => runBrowser(x, sid) });
  const failures = (out) => out.results.filter(r => r.status === 'failed').map(r => r.error_message || '');
  for (const w of all) {
    await setBug('');
    const good = await run(sessionId)[w]();
    console.log(`${w}, the shop as recorded: ${summary(good)}`);
    check(good.run.status === 'completed', `${w}: every list check passes on the shop as it was recorded`);
    const paged = good.results.find(r => r.visual_comparison?.kind === 'list' && r.visual_comparison.pages > 1);
    check(paged?.visual_comparison?.count === 7 && paged.visual_comparison.pages === 3, `${w}: the products were read on three pages, seven in all (${paged?.visual_comparison?.count} on ${paged?.visual_comparison?.pages})`);
    const loaded = await run(catalog.sessionId)[w]();
    console.log(`${w}, the catalog whose pages load: ${summary(loaded)}`);
    const read = loaded.results.find(r => r.visual_comparison?.kind === 'list');
    check(loaded.run.status === 'completed' && read?.visual_comparison?.count === 7 && read.visual_comparison.pages === 3, `${w}: a list whose next page LOADS is read on all three pages (${read?.visual_comparison?.count} on ${read?.visual_comparison?.pages})`);

    await setBug('unsorted');
    const unsorted = await run(sessionId)[w]();
    console.log(`${w}, a header that no longer sorts: ${summary(unsorted)}`);
    check(unsorted.run.status === 'failed' && failures(unsorted).length === 1 && failures(unsorted)[0] === 'Column “Total” of table “Orders”: should be sorted low to high, but “$12.00” (1st) comes before “$9.50” (2nd)', `${w}: fails on the order of the column, in words (${failures(unsorted)[0]})`);

    await setBug('status');
    const status = await run(sessionId)[w]();
    console.log(`${w}, an order with the wrong status: ${summary(status)}`);
    check(status.run.status === 'failed' && failures(status).length === 1 && failures(status)[0] === 'Column “Status” of table “Orders”: in the row where Order is “A-1024”, Status should be “Paid” (it reads “Pending”)', `${w}: fails on exactly that row, in words (${failures(status).join(' | ').slice(0, 200)})`);

    await setBug('repeat');
    const repeat = await run(sessionId)[w]();
    console.log(`${w}, a product that repeats on the last page: ${summary(repeat)}`);
    check(repeat.run.status === 'failed' && failures(repeat).length === 1 && /should be sorted A to Z, but “Flannel” \(6th\) comes before “Apron” \(7th\); no two should be the same, but “Apron” is there twice \(1st and 7th\)/.test(failures(repeat)[0]), `${w}: a repeat on a LATER page is found (${failures(repeat)[0]})`);
    const repeatLoaded = await run(catalog.sessionId)[w]();
    check(repeatLoaded.run.status === 'failed' && /“Apron” is there twice \(1st and 7th\)/.test(failures(repeatLoaded)[0] || ''), `${w}: and in the catalog whose pages load (${(failures(repeatLoaded)[0] || '').slice(0, 160)})`);
  }
  await setBug('');
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

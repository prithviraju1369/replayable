#!/usr/bin/env node
// The recorder's ONE way to check, with the real extension, recorded and replayed:
//   - "+ Add check" has two ways for people ("Something on the page", "The whole page")
//     and three tools; the twelve entries are gone;
//   - a click opens a small card beside it: at most four lines that fit what was clicked,
//     none about how it looks or what the page's code calls it;
//   - a second value turns the card into "several values"; three totals stay three;
//   - Alt+click opens the card without the menu, and is not the page's click;
//   - "Remember it for later" on the card, then "1 more than it was";
//   - "The whole page": its address, a text it does not say, no errors;
//   - after each check the recorder is recording again.
//   node check-card.mjs [hosted,browser]      (own page on :8979)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, addCheck, getSession, fmt, runHosted, runBrowser, summary, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_CARD_PORT || 8979);
let cart = 0, sorted = false;
const shop = () => {
  const items = [['Linen shirt', 40], ['Mug', 8], ['Apron', 15]];
  if (sorted) items.sort((a, b) => a[1] - b[1]);
  const card = ([name, price]) => `<div class="card"><div class="name">${name}</div><div class="price">$${price.toFixed(2)}</div><button class="btn btn-primary add" onclick="fetch('/__add').then(()=>{const b=document.getElementById('badge');b.textContent=Number(b.textContent)+1})">Add to cart</button></div>`;
  return `<!doctype html><html lang="en-US"><head><title>Card Shop</title><style>body{font:15px Arial;padding:70px 28px 28px} .grid{display:flex;gap:14px} .card{border:1px solid #999;padding:12px;width:170px} .price{font-weight:bold;color:#1b7f3b;margin:6px 0} #summary div{padding:2px 0}</style></head><body>
<h1>Products</h1>
<p><select id="sort" aria-label="Sort products" onchange="location='/?sorted='+(this.value==='lohi'?1:0)"><option value="az"${sorted ? '' : ' selected'}>Name (A to Z)</option><option value="lohi"${sorted ? ' selected' : ''}>Price (low to high)</option></select>
 <a id="cart" aria-label="Cart">Basket <span id="badge" data-test="cart-badge">${cart}</span></a></p>
<div class="grid">${items.map(card).join('')}</div>
<h2>Summary</h2>
<div id="summary"><div class="label">Payment: card ending 4242</div><div class="label">Delivery: by post</div><div class="sub">Item total: $63.00</div><div class="tax">Tax: $5.04</div><div class="total">Total: $68.04</div></div>
<p><label for="note">Note</label> <input id="note" placeholder="A note for us"></p>
</body></html>`;
};
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__add') { cart++; res.end('ok'); return; }
  if (u.pathname === '/__reset') { cart = 0; sorted = false; res.end('ok'); return; }
  if (u.searchParams.has('sorted')) sorted = u.searchParams.get('sorted') === '1';
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(shop());
}).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const card = (p) => p.locator(`${O} [role=dialog]`);
const lines = async (p) => (await card(p).locator('label').allInnerTexts()).map(t => t.split('\n')[0].trim());
const tick = async (p, text) => { await card(p).locator('label').filter({ hasText: text }).first().locator('input[type=checkbox]').check(); await sleep(250); };
const press = async (p, name) => { await card(p).locator('button').filter({ hasText: name }).last().click(); await sleep(800); };
const recording = async (p) => /Recording \d+ steps? \+ Add check/.test((await p.locator(O).innerText()).replace(/\s+/g, ' ')) && await card(p).count() === 0;
const spec = (a) => { try { return JSON.parse(a.value); } catch { return {}; } };
const want = (process.argv[2] || 'hosted').split(',');

try {
  const x = await launchExt();
  const p = await x.ctx.newPage();
  await fetch(`http://localhost:${PORT}/__reset`);
  await p.goto(`http://localhost:${PORT}/`);
  await startRecording(x, p, 'the one way to check ' + Date.now());

  // ── The menu ──
  await p.locator(`${O} button`, { hasText: '+ Add check' }).click(); await sleep(300);
  const menu = (await p.locator(`${O} [role=menuitem]`).allInnerTexts()).map(t => t.split('\n').find(l => l.trim().length > 2).trim());
  // This project has no Figma file: its entry is the last one, greyed (third review round, 2026-12-07).
  check(JSON.stringify(menu) === JSON.stringify(['Something on the page', 'The whole page', 'What the page sent or received', 'Spacing or padding', 'Matches the Figma design']), `the menu: two ways to check and three tools (${menu.join(' | ')})`);
  check(/What can I check\?/.test(await p.locator(`${O} [role=menu]`).innerText()), 'the menu says where to read what can be checked');
  await p.locator(`${O} [role=menuitem]`, { hasText: 'Something on the page' }).click(); await sleep(400);

  // ── One thing: a price ──
  await p.locator('.card:nth-child(1) .price').click(); await sleep(700);
  const price = await lines(p);
  check((await card(p).locator('[data-testid=clicked-subject]').innerText()) === '“$40.00”', 'the card names what was clicked in the page\'s own words');
  check(price.length <= 4 && price[0] === 'It says “$40.00”' && price.some(l => /^It is more than 0/.test(l)) && price.some(l => /^It is shown on the page/.test(l)), `at most four lines that fit a price (${price.join(' | ')})`);
  check(!/colour|style|#[0-9a-f]{6}|px|price"|data-|keyboard/i.test((await card(p).innerText()).replace(/HTML element: .*/, '')), 'nothing about how it looks or what the page\'s code calls it, apart from the one line that names the HTML element');
  const box = await card(p).boundingBox(), at = await p.locator('.card:nth-child(1) .price').boundingBox();
  check(!!box && !!at && (box.x >= at.x + at.width || box.x + box.width <= at.x || box.y >= at.y + at.height || box.y + box.height <= at.y), 'the card sits beside what was clicked, not on it');
  await tick(p, 'It is more than 0'); await press(p, /^Add check$/);
  check(await recording(p), 'after the check the recorder is recording again');

  // ── The shortcut ──
  await p.locator('.card:nth-child(1) .add').click({ modifiers: ['Alt'] }); await sleep(700);
  const button = await lines(p);
  check(button[0] === 'It can be clicked' && button.length <= 4 && !/Remember it for later/.test(await card(p).innerText()), `Alt+click opens the card for a button (${button.join(' | ')})`);
  check((await p.locator('#badge').innerText()) === '0', 'that click was not the page\'s: nothing was added to the basket');
  await tick(p, 'It can be clicked'); await press(p, /^Add check$/);

  // ── Several values ──
  await p.selectOption('#sort', 'lohi'); await p.waitForLoadState('load'); await sleep(1600);
  await p.locator(`${O} button`, { hasText: '+ Add check' }).waitFor({ state: 'visible', timeout: 20000 }); await sleep(600);
  await addCheck(p, 'Something on the page');
  await p.locator('.card:nth-child(1) .price').click(); await sleep(600);
  await p.locator('.card:nth-child(2) .price').click(); await sleep(700);
  const several = await lines(p);
  const subjectSaid = (await card(p).locator('[data-testid=values-subject]').innerText()).replace(/\s+/g, ' ');
  check(/^You clicked 2 prices\. There are 3 like them on (the|this) page\./.test(subjectSaid) && /All 3 like the 2 you clicked/.test(await card(p).innerText()) && /You clicked a second value: now checking 2 values together/.test(await card(p).innerText()), `a second value turns the card into several values, and the card says so: all three prices (${subjectSaid})`);
  check(several.length <= 4 && several.includes('They are sorted low to high') && several.includes('There are 3 of them') && several.some(l => /^They add up to 63/.test(l)), `at most four lines that could be true of them (${several.join(' | ')})`);
  check(!/More checks|In sequence|Exactly these|Leave one out|next pages/i.test(await card(p).innerText().then(t => t.replace(/Other rules \(.*?\)/, ''))), 'no further lists of rules in the recorder');
  await tick(p, 'They are sorted low to high'); await press(p, /^Add check$/);

  // ── Three totals stay three; one is the sum of the others ──
  await addCheck(p, 'Something on the page');
  // Clicked on their words, as a person does (the lines are as wide as the page; the card sits beside the words).
  for (const c of ['#summary .sub', '#summary .tax', '#summary .total']) { await p.locator(c).click({ position: { x: 24, y: 8 } }); await sleep(500); if (process.env.QA_SHOT && c.endsWith('.tax')) await p.screenshot({ path: process.env.QA_SHOT }); }
  const selectedLine = await card(p).locator('[role=option][aria-selected=true]').innerText();
  check(/^Only the 3 you clicked/.test(selectedLine.trim()) && /Not all alike/.test(await card(p).innerText()), 'three totals among other lines: what was clicked is the selection, and the other line says why');
  check((await lines(p)).includes('Total is the sum of the others'), 'offered by name: Total is the sum of the others');
  await tick(p, 'Total is the sum of the others'); await press(p, /^Add check$/);

  // ── The prices against the item total ──
  await addCheck(p, 'Something on the page');
  await p.locator('.card:nth-child(1) .price').click(); await sleep(500); await p.locator('.card:nth-child(2) .price').click(); await sleep(600);
  await card(p).locator('button', { hasText: 'Compare with another value' }).click(); await sleep(300);
  await p.locator('#summary .sub').click({ position: { x: 24, y: 8 } }); await sleep(700);
  check(/Item total is their sum \(63\)\s*✓ true now/.test(await card(p).innerText()), 'compared with a value elsewhere: "Item total is their sum", true now');
  await press(p, /^Add check$/);

  // ── Remember from the card, then "1 more than it was" ──
  await addCheck(p, 'Something on the page');
  await p.locator('#badge').click(); await sleep(600);
  await card(p).locator('button', { hasText: 'Remember it for later' }).click(); await sleep(250);
  const name = await card(p).locator('input[aria-label="Name of the remembered value"]').inputValue();
  await press(p, /^Remember$/);
  await p.locator('.card:nth-child(2) .add').click(); await sleep(700);
  await p.locator('#badge').click({ modifiers: ['Alt'] }); await sleep(700);
  const again = await lines(p);
  // The name is offered in plain words ("cart count"); the step keeps the form the engines need (CART_COUNT) beside it.
  check(/^[a-z][a-z0-9 ]*$/.test(name) && /^It is 1 more than .+ was/.test(again[0] || ''), `a remembered count is named in plain words and offers "1 more than it was" first (${name}: ${again[0]})`);
  await tick(p, 'more than'); await press(p, /^Add check$/);

  // ── The whole page ──
  await addCheck(p, 'The whole page'); await sleep(900);
  const pageCard = await card(p).innerText();
  check(/this page/.test(pageCard) && /address contains/.test(pageCard) && /does not say/.test(pageCard) && /no errors and no broken images/.test(pageCard) && /looks the same as last time/.test(pageCard) && /accessibility/.test(pageCard), 'the whole page: five lines');
  await card(p).locator('input[type=checkbox]').nth(0).check();
  await card(p).locator('select[aria-label="Says it, or does not say it"]').selectOption('not');
  await card(p).locator('input[aria-label="The text"]').fill('Something went wrong');
  await card(p).locator('input[type=checkbox]').nth(2).check(); await sleep(300);
  await press(p, /^Add check$/);
  check(await recording(p), 'after the page\'s checks the recorder is recording again');

  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  console.log(fmt(acts));
  const kinds = acts.map(a => a.action_type);
  const count = (k) => kinds.filter(x => x === k).length;
  check(count('assert-element-has') === 3 && count('assert-list') === 2 && count('assert-compare') === 1 && count('remember') === 1 && count('select') === 1 && count('click') === 1 && count('assert-url-contains') === 1 && count('assert-text-not-visible') === 1 && count('assert-page-health') === 1, `recorded: three single checks, two selections, a comparison, a remembered value and the page's three checks; the one click is the product put in the basket, the Alt+clicks are not steps (${kinds.join(', ')})`);
  const has = acts.filter(a => a.action_type === 'assert-element-has').map(spec);
  check(has[0]?.target === 'the price of “Linen shirt”' && JSON.stringify(has[0].rules) === JSON.stringify([{ kind: 'text', op: 'gt', value: '0' }]) && has[1]?.target === 'button “Add to cart” in “Linen shirt”', `recorded: named by what a person sees (${has.map(h => h.target).join(' | ')})`);
  check(!JSON.stringify(acts.map(spec).filter(Boolean)).match(/"kind":"(class|style|attribute)"/), 'recorded: no rule about a style name, a colour or a hidden label');
  const each = acts.map(spec).find(s => s && Array.isArray(s.each));
  check(!!each && each.each.map(v => v.label).join() === 'Item total,Tax,Total' && JSON.stringify(each.rules) === JSON.stringify([{ kind: 'total', which: 3 }]), 'recorded: the three totals by their own names, and the rule');
  await p.close();

  for (const where of want) {
    await fetch(`http://localhost:${PORT}/__reset`);
    const out = where === 'browser' ? await runBrowser(x, sessionId) : await runHosted(sessionId);
    const bad = (out.results || []).filter(r => r.status === 'failed');
    check((out.run?.status || out.status) === 'completed' && bad.length === 0, `${where}: the recorded test passes (${JSON.stringify(summary(out))}${bad.length ? ` ${bad.map(b => `${b.sequence}: ${b.error_message}`).join('; ').slice(0, 200)}` : ''})`);
  }
  await x.ctx.close();
} catch (e) { console.error(e); failed++; }
server.close();
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);

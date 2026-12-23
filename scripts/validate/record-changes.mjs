// Recorded by a person's clicks, then run on the page as it was, and on the page after its next release
// (made-up names anew, a box more around everything, the cards in another order, a notice on top, other
// prices). The clicks must land on the same card and the same row each time: the page says which was
// pressed. Also a chat that keeps a second send button out of sight and presses it itself at Enter.
//   node record-changes.mjs [hosted,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, getSession, runHosted, runBrowser, sleep } from './lib.mjs';

const PORT = Number(process.env.QA_CHANGES_PORT || 8985), base = `http://localhost:${PORT}`, WAYS = (process.argv[2] || 'hosted,browser').split(',');
let next = false, pressed = [];
const card = (n, price) => { const c = next ? 'nWx' : 'kQz'; const inner = `<div class="${c}Ab"><a href="/p/${n.toLowerCase().replace(' ', '-')}" onclick="return false"><img alt="${n} in a room" width="60" height="40"></a><p class="${c}Qr">${n}</p><p class="${c}Pr">$${price}</p><div><button class="${c}Zk" type="button" onclick="say('add ${n}')"><span>Add to cart</span></button></div></div>`; return `<div class="${c}Cell">${next ? `<div class="${c}New">${inner}</div>` : inner}</div>`; };
const html = () => { const cards = [card('Oak desk', next ? 129 : 119), card('Pine desk', next ? 89 : 79), card('Steel desk', 99)], rows = [['Smith', 5], ['Doe', 7], ['Bach', 9]].map(([n, d]) => `<tr><td>${n}</td><td>$${next ? d + 2 : d}</td><td><a href="#" onclick="say('edit ${n}');return false">edit</a> <a href="#" onclick="say('delete ${n}');return false">delete</a></td></tr>`); if (next) { cards.reverse(); rows.push(rows.shift()); }
  return `<!doctype html><title>Desks</title><script>const say = (w) => { fetch('/pressed?w=' + encodeURIComponent(w)); document.getElementById('log').textContent += w + '; '; };</script>
${next ? '<div class="notice"><p>Winter sale</p><button type="button">Close</button></div>' : ''}<main><h1>Desks</h1><div class="grid">${cards.join('')}</div><table><thead><tr><th>Name</th><th>Due</th><th>What</th></tr></thead><tbody>${rows.join('')}</tbody></table>
<section><div id="start"><label for="q">Ask a question</label><textarea id="q"></textarea><button aria-label="Send message" type="button" onclick="say('sent ' + q.value)">&gt;</button></div>
<div id="later" style="display:none"><textarea></textarea><button aria-label="Send message" type="button">&gt;</button></div></section><p id="log"></p></main>
<script>const q = document.getElementById('q'), low = document.querySelector('#later button'); low.onclick = () => { say('sent ' + q.value); document.getElementById('start').style.display = 'none'; document.getElementById('later').style.display = 'block'; }; q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); low.click(); } };</script>`; };
const server = http.createServer((q, r) => { const u = new URL(q.url, base); if (u.pathname === '/pressed') { pressed.push(u.searchParams.get('w')); r.end(); return; } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(html()); }).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 900)}`}`); if (!ok) failed++; };
const WANT = ['add Pine desk', 'delete Doe', 'sent family hotels'];
const ext = await launchExt();
try {
  const page = await ext.ctx.newPage(); page.setDefaultTimeout(8000); await page.goto(base);
  const { sessionId } = await startRecording(ext, page, `changes ${Date.now()}`).then(r => ({ sessionId: r.sessionId || r.session?.id }));
  await page.locator('button', { hasText: 'Add to cart' }).nth(1).click(); await sleep(400);
  await page.locator('a', { hasText: 'delete' }).nth(1).click(); await sleep(400);
  await page.locator('#q').click(); await page.keyboard.type('family hotels'); await sleep(300); await page.keyboard.press('Enter'); await sleep(500);
  const stop = await stopRecording(ext, page); const id = sessionId || stop?.sessionId || stop?.id || (typeof stop === 'string' ? stop : null);
  check(pressed.join('|') === WANT.join('|'), 'recorded: the page heard what was done', pressed.join('|'));
  const steps = await getSession(id), acts = steps.filter(a => a.action_type !== 'navigate');
  const last = acts.at(-1);
  check(last.action_type === 'press' && last.value === 'Enter', 'the Enter is the step, not the hidden button the page pressed', `${last.action_type} ${last.locator_value_1}`);
  check(!acts.some(a => /kQz/.test(JSON.stringify(a))), 'no made-up name in any selector', JSON.stringify(acts.map(a => a.locator_value_1)));
  if (process.env.SHOW) for (const a of acts) console.log(a.action_type, [1, 2, 3, 4, 5, 6, 7].map(i => a[`locator_value_${i}`]).filter(Boolean).map(l => `\n     ${l}`).join(''));
  const ways = { hosted: () => runHosted(id), browser: () => runBrowser(ext, id) };
  for (const w of WAYS) for (const after of [false, true]) {
    next = after; pressed = [];
    const out = await ways[w]();
    check(out.run.status === 'completed' && pressed.join('|') === WANT.join('|'), `${w}: ${after ? 'after the next release of the page' : 'the page as recorded'}: the same card, the same row, the message sent`, JSON.stringify([out.run.status, pressed, (out.results || []).filter(r => r.status === 'failed').map(r => r.error_message)]));
  }
} finally { await ext.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `${failed} failed` : 'all checks passed'); process.exit(failed ? 1 : 0);

// What is open on the page stays open until the check on it is added, for eight ways a page
// closes things: opened, checked from the toolbar or with Alt+click (`both`), or with the keys
// (`key`), then the recorded test is run.
//   node keep-open.mjs both|key      (own page on :8991, PORT to change it: the two can run together)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, getSession, fmt, runHosted, summary, sleep } from './lib.mjs';
const PORT = Number(process.env.PORT || 8991);
export const PAGE = `<!doctype html><title>Openers</title><style>body{font:15px Arial;padding:40px}.row{margin:0 0 14px;height:26px;position:relative;width:420px}.pop{position:absolute;left:170px;top:0;background:#eef;border:1px solid #99c;padding:3px 8px;white-space:nowrap}#e .pop{display:none}#e:hover .pop{display:block}</style>
<h1>Openers</h1>${['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map(k => `<div class="row" id="${k}"><button id="${k}b">Open ${k}</button>${k === 'e' ? '<span class="pop" id="ep">Inside e</span>' : ''}</div>`).join('')}
<script>
const open=(k)=>{if(document.getElementById(k+'p'))return;const s=document.createElement('span');s.className='pop';s.id=k+'p';s.textContent='Inside '+k;if(k==='c'){s.tabIndex=-1}document.getElementById(k).append(s);if(k==='c')s.focus()};
const shut=(k)=>document.getElementById(k+'p')?.remove(), inside=(k,e)=>document.getElementById(k).contains(e.target);
for(const k of 'abcfg')document.getElementById(k+'b').addEventListener('click',()=>open(k));
document.addEventListener('mousedown',e=>{if(!inside('a',e))shut('a')});
document.addEventListener('click',e=>{if(!inside('b',e))shut('b')});
document.getElementById('c').addEventListener('focusout',e=>{if(!document.getElementById('c').contains(e.relatedTarget))shut('c')});
document.getElementById('d').addEventListener('mouseenter',()=>open('d'));document.getElementById('d').addEventListener('mouseleave',()=>shut('d'));
document.addEventListener('pointerdown',e=>{if(!inside('f',e))shut('f')},true);
let ht;const hb=document.getElementById('hb');hb.addEventListener('pointerenter',()=>{ht=setTimeout(()=>{const s=document.createElement('div');s.id='hp';s.role='tooltip';s.textContent='Inside h';s.style.cssText='position:fixed;left:210px;top:'+hb.getBoundingClientRect().top+'px;background:#ffe';document.body.append(s)},400)});hb.addEventListener('pointerleave',()=>{clearTimeout(ht);document.getElementById('hp')?.remove()});
window.addEventListener('blur',()=>shut('g'));document.addEventListener('mouseover',e=>{if(e.target.closest&&!inside('g',e)&&document.getElementById('gp'))shut('g')});
</script>`;
const srv = http.createServer((q, r) => { r.setHeader('Content-Type', 'text/html'); r.end(PAGE); }); await new Promise(r => srv.listen(PORT, r));
const O = '#qa-capture-overlay', WHAT = { a: 'mousedown outside', b: 'click outside', c: 'focus leaves', d: 'mouse leaves (script)', e: 'mouse leaves (CSS only)', f: 'pointerdown, early', g: 'mouse over something else', h: 'tooltip, own place, 400 ms' };
const x = await launchExt();
const p = await x.ctx.newPage(); await p.goto(`http://localhost:${PORT}/`); await startRecording(x, p, 'keep open ' + Date.now());
const there = (k) => p.locator(`#${k}p`).isVisible();
const opened = async (k) => { await p.mouse.move(900, 500); await sleep(150); await ('deh'.includes(k) ? p.locator(`#${k}b`).hover() : p.locator(`#${k}b`).click()); await sleep(700); if (!(await there(k))) throw new Error('not open ' + k); };
const card = p.locator(`${O} [role=dialog]`), esc = async () => { for (let i = 0; i < 2; i++) { await p.keyboard.press('Escape'); await sleep(150); } await sleep(1600); };
let failed = 0;
const mode = process.argv[2] || 'both';
for (const k of 'abcdefgh') {
  const out = [];
  if (mode !== 'key' && !'deh'.includes(k)) {
    await opened(k); await p.locator(`${O} button`, { hasText: '+ Add check' }).click(); await sleep(250); out.push('toolbar click: ' + (await there(k) ? 'open' : 'CLOSED')); await esc();
  }
  await opened(k);
  if (mode === 'key') { if (k !== 'h') await p.locator(`#${k}p`).hover(); await p.keyboard.press(process.env.KEY || 'Alt+Shift+KeyS'); await sleep(500); await p.locator(`#${k}p`).click({ timeout: 2500 }).catch(() => out.push('could not click it')); }
  else { if (k === 'h') continue; await p.locator(`#${k}p`).click({ modifiers: ['Alt'] }); }
  await sleep(700); out.push('card: ' + (await card.count() ? 'yes' : 'NO') + ', content ' + (await there(k) ? 'open' : 'CLOSED'));
  if (await card.count()) {
    const b = card.locator('button').filter({ hasText: /^Add check/ }).last(); const box = await b.boundingBox();
    await p.mouse.move(box.x + 20, box.y + 8, { steps: 12 }); await sleep(900); out.push('mouse on the card: content ' + (await there(k) ? 'open' : 'CLOSED') + ', card ' + (await card.count() ? 'stays' : 'GONE'));
    if (await card.count()) { if (await b.isDisabled()) await card.locator('label input[type=checkbox]').first().check(); await b.click().catch(e => out.push('add failed')); await sleep(600); }
  }
  await sleep(900); out.push('after: ' + (await there(k) ? 'open' : 'closed')); await p.mouse.move(900, 520); await sleep(200); const bad = /CLOSED|GONE|NO\b|could not|failed/.test(out.join(' ')); if (bad) failed++; console.log(bad ? 'FAIL ' : 'PASS ', k, WHAT[k].padEnd(26), out.join(' | '));
}
const sid = (await stopRecording(x, p)); const id = sid?.sessionId || sid?.id || sid; console.log(typeof id === 'string' ? fmt(await getSession(id)) : JSON.stringify(sid).slice(0, 300));
const real = id?.sessionId || id; const run = await runHosted(real); const said = summary(run); console.log(said); if (/failed/.test(said)) failed++; await x.ctx.close(); srv.close(); process.exit(failed ? 1 : 0);

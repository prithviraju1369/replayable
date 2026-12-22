// "Something on the page" says which HTML element is meant: a note beside the pointer, a line on
// the card, and the tag of each part it sits in. The note names what a click then takes.
//   node html-note.mjs      (own page on :8977; QA_EXTENSION_DIST, QA_SHOTS)
import http from 'http';
import { launchExt, startRecording, stopRecording, sleep, getSession } from './lib.mjs';
const HTML = `<!doctype html><title>Shop</title><style>body{font:16px sans-serif;margin:120px 60px}.card{border:1px solid #ccc;padding:20px;width:300px;margin:10px 0}</style>
<h1 class="title">Shop</h1><div class="card"><b class="name">Red lamp</b> <span class="price">$12.00</span> <button id="add"><i>Add to cart</i></button> <button aria-label="Like" data-testid="like"><svg width="24" height="24"><path d="M2 2h20v20H2z"/></svg></button></div>
<div class="card"><b class="name">Blue lamp</b> <span class="price">$15.00</span></div><input id="mail" value="me@secret.example">`;
const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(HTML); }).listen(8977);
const x = await launchExt(), page = await x.ctx.newPage(); let bad = 0;
const say = (ok, what, more = '') => { if (!ok) bad++; console.log(ok ? 'PASS ' : 'FAIL ', what, ok ? '' : more); };
const note = () => page.evaluate(() => { const n = document.getElementById('qa-html-note'); return n && n.style.display !== 'none' ? n.textContent : null; });
const line = () => page.locator('#qa-capture-overlay [data-testid=html-element]').innerText();
const shot = (name) => process.env.QA_SHOTS && page.screenshot({ path: `${process.env.QA_SHOTS}/html-note-${name}.png` });
try {
  page.setDefaultTimeout(6000); await page.goto('http://localhost:8977/'); await startRecording(x, page, 'HTML note');
  await page.hover('#add'); await sleep(200); say(await note() === null, 'no note while recording', await note());
  await x.send({ type: 'START_CHECK', kind: 'thing' }); await sleep(500);
  for (const [at, want] of [['h1', '<h1 class="title">'], ['#add i', '<i>'], ['path', '<svg>'], ['#mail', '<input id="mail">'], ['.price >> nth=0', '<span class="price">']]) { await page.hover(at); await sleep(150); const n = await note(); say(n === want, `the note on ${at} says ${want}`, n); }
  await shot('pointer');
  await page.locator('.price').nth(0).click(); await sleep(500);
  say(await line() === 'HTML element: <span class="price">', 'the card says it', await line());
  say(await note() === null, 'chosen: the note is gone, the card says it', await note());
  await page.locator('#qa-capture-overlay button', { hasText: 'Not this part?' }).click(); await sleep(200);
  say(/<div>/.test(await page.locator('#qa-capture-overlay [role=listbox]').innerText()), 'the parts say theirs'); say(await note() === null, 'no note over the card', await note()); await shot('card');
  await page.locator('.price').nth(1).click(); await sleep(500); say(await line() === 'HTML element: <span class="price">', 'two values alike: said once', await line());
  await page.locator('.name').nth(0).click(); await sleep(500); say(/^HTML elements: <span>, <b>$/.test(await line()), 'different ones: their tags', await line()); await shot('values');
  await page.keyboard.press('Escape'); await sleep(300); await page.hover('h1'); await sleep(200);
  say(await page.locator('#qa-html-note').count() === 0, 'gone when the check is closed');
  const { sessionId } = await stopRecording(x, page); say(!(await getSession(sessionId)).some(a => JSON.stringify(a).includes('qa-html-note')), 'the note is in no step');
} catch (e) { bad++; console.log('FAIL ', String(e.message).slice(0, 600)); await shot('error'); }
await x.ctx.close(); srv.close(); console.log(bad ? `${bad} problem(s)` : 'all passed'); process.exit(bad ? 1 : 0);

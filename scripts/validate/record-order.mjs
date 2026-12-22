// A check of a request stands after the step that made the page send it, also when the page is
// quicker than the recorder: it reports the click from a listener of its own that runs first, or
// acts on the press of the button or the key and not on the click.
//   node record-order.mjs      (own page on :8974)
import http from 'http';
import { launchExt, startRecording, stopRecording, sleep, getSession, fmt } from './lib.mjs';
const HTML = `<!doctype html><title>Order</title><script>
  const send = (n) => { fetch('/t/' + n, { method: 'POST', body: n }); const until = performance.now() + 6; while (performance.now() < until); };
  document.addEventListener('click', (e) => { if (e.target.id === 'capture') send('capture'); }, true);
  document.addEventListener('pointerdown', (e) => { if (e.target.id === 'press') send('press'); }, true);
  document.addEventListener('mouseup', (e) => { if (e.target.id === 'release') send('release'); }, true);
  window.addEventListener('keydown', (e) => { if (e.target.id === 'q' && e.key === 'Enter') send('enter'); if (e.target.id === 'typed' && e.key === 'a') send('typed'); }, true);
  addEventListener('DOMContentLoaded', () => { document.getElementById('plain').onclick = () => send('plain'); document.getElementById('twice').ondblclick = () => send('twice'); for (const b of document.querySelectorAll('button')) b.addEventListener('click', () => { out.textContent += b.id + ' '; }); });
</script><h1>Order</h1><button id="capture">Capture</button> <button id="press">Press</button> <button id="release">Release</button> <button id="plain">Plain</button> <button id="twice">Twice</button>
<p><input id="q" aria-label="Search"> <input id="typed" aria-label="Name"> <select id="size" aria-label="Size"><option>S<option>M</select> <label><input type="checkbox" id="ok"> OK</label></p><p id="out"></p>`;
const srv = http.createServer((req, res) => { res.setHeader('content-type', req.url.startsWith('/t/') ? 'application/json' : 'text/html'); res.end(req.url.startsWith('/t/') ? '{"ok":true}' : HTML); }).listen(8974);
const x = await launchExt(), page = await x.ctx.newPage(); let bad = 0;
const say = (ok, what, more = '') => { if (!ok) bad++; console.log(ok ? 'PASS ' : 'FAIL ', what, ok ? '' : more); };
try {
  await page.goto('http://localhost:8974/'); page.setDefaultTimeout(6000); await startRecording(x, page, 'Order of network checks');
  const click = async (id, options = {}) => { await page.click('#' + id, { delay: 80, ...options }); await sleep(900); };
  for (const id of ['capture', 'press', 'release', 'plain']) await click(id);
  await page.dblclick('#twice', { delay: 60 }); await sleep(900);
  await page.click('#q', { delay: 50 }); await page.keyboard.type('hotel', { delay: 40 }); await page.keyboard.press('Enter', { delay: 60 }); await sleep(900);
  await page.click('#typed', { delay: 50 }); await page.keyboard.type('anna', { delay: 60 }); await sleep(300);
  await page.selectOption('#size', 'M'); await sleep(400); await click('ok'); await click('plain');
  const r = await x.send({ type: 'START_CHECK', kind: 'network' }); if (!r?.ok) throw new Error('the list did not open: ' + JSON.stringify(r)); await sleep(700);
  const heads = await page.locator('#qa-capture-overlay [role=heading][aria-level="3"]').allInnerTexts(); console.log('groups:', heads.map(h => h.split('\n')[0]).join(' | '));
  for (const n of ['capture', 'press', 'release', 'enter', 'twice', 'typed']) {
    if (!await page.locator('#qa-capture-overlay [role=heading][aria-level="3"]').count()) { await x.send({ type: 'START_CHECK', kind: 'network' }); await sleep(500); }
    const row = page.locator('#qa-capture-overlay div').filter({ has: page.locator(':scope > [role=checkbox]') }).filter({ has: page.locator(`[title$="/t/${n}"]`) }).last();
    await row.locator('[role=checkbox]').click(); await page.locator('#qa-capture-overlay button', { hasText: /^Check this/ }).click(); await sleep(250);
    await page.locator('#qa-capture-overlay button', { hasText: /^Add check$/ }).last().click(); await sleep(350);
  }
  const { sessionId } = await stopRecording(x, page), acts = await getSession(sessionId); console.log(fmt(acts));
  const after = { capture: ['click', 'capture'], press: ['click', 'press'], release: ['click', 'release'], enter: ['press', 'q'], twice: ['dblclick', 'twice'], typed: ['fill', 'typed'] };
  for (const [n, [type, id]] of Object.entries(after)) {
    const at = acts.findIndex(a => /network/.test(a.action_type) && a.value.includes('/t/' + n)), step = acts[at - 1];
    say(at > 0 && step.action_type === type && JSON.stringify(step).includes(id) && JSON.parse(acts[at].value).anchorStep === step.sequence, `the check of "${n}" stands right after its ${type}`, `it stands after ${step?.action_type} ${step?.locator_value_1}`);
  }
  const order = acts.filter(a => !/network|navigate/.test(a.action_type)).map(a => a.action_type).join(' ');
  say(order === 'click click click click dblclick fill press fill select check click', 'the steps keep their order, each once', order);
} catch (e) { bad++; console.log('FAIL ', e.message.slice(0, 900)); await page.screenshot({ path: `${process.env.QA_SHOTS || '/tmp'}/order.png` }).catch(() => {}); }
await x.ctx.close(); srv.close(); console.log(bad ? `${bad} problem(s)` : 'all passed'); process.exit(bad ? 1 : 0);

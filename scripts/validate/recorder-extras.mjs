// Two things the recorder shows while a check is added, looked at in the real extension:
//   - "Looks the same as last time": the panel shows the picture that will be compared;
//   - "Values…": one of the values taken can be left out ("Leave one out…"), by what
//     tells it apart; the saved selection then leaves it out in every run.
//   node recorder-extras.mjs [hosted]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { createRequire } from 'node:module';
import { launchExt, startRecording, stopRecording, addCheck, getSession, runHosted, summary, sleep, PLAT } from './lib.mjs';
const { PNG } = createRequire(PLAT + '/runner/')('pngjs');

const PORT = Number(process.env.QA_EXTRAS_PORT || 8977);
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><title>Shop</title><style>body{font:15px Arial;padding:28px} #card{width:260px;padding:14px;border:2px solid #222;background:#f4f1ea} li{padding:3px 0}</style>
<div id="card"><h2>Linen shirt</h2><p>$40.00 <b id="badge" style="background:#1b7f3b;color:#fff;padding:2px 6px">In stock</b></p><p id="clock">10:00:07</p></div>
<ul id="rows" aria-label="Orders"><li>Order</li><li>A-101</li><li>A-102</li><li>A-103</li></ul>`);
}).listen(PORT);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const O = '#qa-capture-overlay';
const panel = (p) => p.locator(`${O} [role=dialog]`);
const x = await launchExt();
try {
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/`);
  await startRecording(x, p, 'recorder extras ' + Date.now());

  // ── The picture, seen when the check is added ──
  await addCheck(p, 'Looks the same as last time');
  await p.locator('#card h2').click(); await sleep(600);
  // The part around the heading (the card): the line just above the clicked one, whatever it is called.
  { const parts = p.locator(`${O} [role=option]`); const n = await parts.count(); if (n > 1) await parts.nth(n - 2).click().catch(() => {}); }
  await sleep(2200);
  // The picture is inside a closed shadow root: the page's script (and this script) cannot
  // read it; what the person SEES is checked with a picture of that part of the screen.
  const host = p.locator('#qa-looks-preview');
  const boxOf = await host.boundingBox();
  check(await host.count() === 1 && !!boxOf && boxOf.width > 100 && boxOf.height > 40, `the panel shows the picture that will be compared (${boxOf ? `${Math.round(boxOf.width)}×${Math.round(boxOf.height)}` : 'not shown'})`);
  const fromPage = await p.evaluate(() => { const h = document.getElementById('qa-looks-preview'); return { root: h.shadowRoot === null, children: h.children.length, html: h.innerHTML.length, images: document.querySelectorAll('#qa-capture-overlay img[src^="data:"], #qa-capture-overlay canvas').length }; });
  check(fromPage.root && fromPage.children === 0 && fromPage.html === 0 && fromPage.images === 0, `the page's own script cannot reach that picture (${JSON.stringify(fromPage)})`);
  await p.locator(`${O} button`).filter({ hasText: 'Leave a part out' }).click(); await sleep(200);
  await p.locator('#clock').click(); await sleep(2200);
  // The part left out is painted over in the preview: somewhere in it there is the paint's colour.
  const seen = PNG.sync.read(await host.screenshot());
  let painted = false;
  for (let i = 0; i < seen.data.length; i += 4) if (seen.data[i] === 255 && seen.data[i + 1] === 0 && seen.data[i + 2] === 255) { painted = true; break; }
  check(painted, 'a part left out is painted over in that picture, as a run paints it');
  check(await p.locator(O).evaluate(el => getComputedStyle(el).visibility !== 'hidden'), 'the recorder\'s own panel is back after the picture was taken');
  await p.locator(`${O} button`).filter({ hasText: /^Add check$/ }).last().click(); await sleep(700);

  // ── One value left out of a list ──
  await addCheck(p, 'Values…');
  await p.locator('#rows li').nth(1).click(); await sleep(700);
  const firstLine = async () => (await p.locator(`${O} [role=option]`).first().innerText()).trim().split('\n')[0].trim();   // the title; the values are a line under it
  const before = await firstLine();
  await p.locator(`${O} button`).filter({ hasText: 'Leave one out' }).click(); await sleep(200);
  check(/Now click the one to leave out/.test(await panel(p).innerText()), 'the panel waits for a click on the value to leave out');
  await p.locator('#rows li').first().click(); await sleep(700);
  const after = await firstLine();
  check(/\(1 left out\)$/.test(after) && /“A-101”, “A-102”, “A-103”/.test(await panel(p).innerText()) && !/“Order”/.test(await panel(p).innerText()), `the heading row is left out, and the panel says so (${before} → ${after})`);
  // One that nothing tells apart cannot be left out: said, not guessed.
  await p.locator(`${O} button`).filter({ hasText: 'Leave one out' }).click(); await sleep(200);
  await p.locator('#rows li').nth(2).click(); await sleep(700);
  check(/\(1 left out\)$/.test(await firstLine()), 'a middle row that nothing tells apart stays in');
  await p.locator(`${O} label`).filter({ hasText: 'In sequence' }).first().locator('input[type=checkbox]').check().catch(() => {}); await sleep(250);
  await p.locator(`${O} button`).filter({ hasText: /^(Add check|Save selection)$/ }).last().click(); await sleep(700);
  const { sessionId } = await stopRecording(x, p);
  const acts = await getSession(sessionId);
  const list = acts.find(a => a.action_type === 'assert-list');
  const spec = list ? JSON.parse(list.value) : {};
  check(spec.items?.selector === ':scope > li:not(:first-child)' && (spec.sample || []).join() === 'A-101,A-102,A-103', `recorded: the list without its heading row (${spec.items?.selector}; ${JSON.stringify(spec.rules)})`);
  await p.close();
  if ((process.argv[2] || 'hosted').includes('hosted')) {
    const out = await runHosted(sessionId);
    console.log(`hosted: ${summary(out)}`);
    // The first run of a picture check warns; nothing fails.
    check(out.run.status === 'completed' && out.results.find(r => r.action_type === 'assert-list')?.status === 'passed', 'hosted: the list without its heading is in sequence, and the run passes');
  }
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

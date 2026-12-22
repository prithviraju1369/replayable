// A page whose chat frame logs an error for every message it hears in its window, as the chat on a real
// help site does: while recording, the recorder's own reports were such messages, and the two answered each
// other until the whole browser stood still (2026-12-22). Links to it open in new tabs, the person goes
// back and forth, and what the page did (a request, a dialog, an error in the frame) is still recorded.
//   QA_EXTENSION_DIST=<build for the local server> node record-echo.mjs      (own pages on :8971)
import http from 'node:http';
import { state, sleep, launchExt, startRecording, stopRecording, getSession, runBrowser, addCheck } from './lib.mjs';
const P = 8971, s = state(); let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 500)}`}`); if (!ok) failed++; };
const ECHO = `let heard=0;addEventListener('message',e=>{heard++;document.title=heard;console.error('Unexpected message source: '+location.origin)});setTimeout(()=>console.error('chat could not start'),1500)`;
const srv = http.createServer((q, r) => {
  const path = new URL(q.url, 'http://x').pathname; r.writeHead(200, { 'content-type': path === '/api' ? 'application/json' : 'text/html' });
  if (path === '/api') return r.end('{"ok":true}');
  if (path === '/chat') return r.end(`<!doctype html><p>Chat</p><script>${ECHO}</script>`);
  if (path === '/help') return r.end(`<!doctype html><title>Help</title><h1>Help</h1><button id="ask" onclick="fetch('/api?from=help');confirm('Start a chat?')">Ask</button><iframe src="http://127.0.0.1:${P}/chat"></iframe><script>${ECHO.replace('chat could not start', 'help page error')}</script>`);
  r.end(`<!doctype html><title>Start</title><h1>Start</h1><a href="/help" target="_blank">Help</a>`);
}).listen(P);
const x = await launchExt();
const quick = async (pg, what) => { const t = Date.now(); const r = await Promise.race([pg.evaluate(() => 1), sleep(3000)]); check(r === 1 && Date.now() - t < 1000, what, `${Date.now() - t} ms`); };
try {
  x.ctx.on('page', p => p.on('dialog', d => d.accept()));
  const page = await x.ctx.newPage(); await page.goto(`http://localhost:${P}/`); await startRecording(x, page, `echo ${Date.now()}`);
  const front = (path) => x.pop.evaluate(async (u) => { const t = (await chrome.tabs.query({})).find(t => t.url.endsWith(u)); await chrome.tabs.update(t.id, { active: true }); }, path);
  const [help] = await Promise.all([x.ctx.waitForEvent('page'), page.click('text=Help')]); await sleep(3000);
  await quick(help, 'the tab with the chat answers while it is recorded');
  await help.click('#ask'); await sleep(1500);
  for (let i = 0; i < 3; i++) { await front(`:${P}/`); await sleep(700); await front('/help'); await sleep(700); }
  await quick(help, 'and after going back and forth'); await quick(page, 'so does the first tab');
  const frame = help.frames().find(f => f.url().includes('/chat'));
  check(await help.title() === 'Help' , 'the page hears no message of ours', await help.title()); check(await frame.title() === '' || Number(await frame.title()) <= 2, 'nor does the chat, apart from finding the frame', await frame.title());
  const buffer = (await x.sw.evaluate(() => chrome.storage.local.get('swNetworkBuffer'))).swNetworkBuffer || [];
  check(buffer.some(e => /from=help/.test(e.url) && e.responseBody === '{"ok":true}'), 'the request is recorded with its answer', JSON.stringify(buffer.map(e => e.url)));
  await addCheck(help, 'The whole page'); await sleep(800);
  await help.locator('#qa-capture-overlay').getByRole('button', { name: /options/i }).first().click(); await sleep(1000);
  const shown = await help.locator('#qa-capture-overlay').innerText();
  check(/help page error/.test(shown) && /chat could not start/.test(shown), 'the errors of the page and of the chat are both listed', shown);
  const sid = (await x.sw.evaluate(() => chrome.storage.local.get('sessionState'))).sessionState.sessionId; await help.keyboard.press('Escape'); await stopRecording(x, help);
  const steps = await getSession(sid); const kinds = steps.map(a => a.action_type);
  check(kinds.includes('dialog') && kinds.filter(k => k === 'switch-tab').length >= 6, 'the dialog and each switch are steps', kinds.join());
  const t0 = Date.now(); const out = await runBrowser(x, sid);
  check(out.run.status === 'completed', `a run in this browser goes through it (${Math.round((Date.now() - t0) / 1000)} s)`, JSON.stringify(out.results.filter(r => r.status !== 'passed').map(r => [r.sequence, r.error_message])));
} catch (err) { check(false, 'the walk went through', err.stack); } finally { await x.ctx.close(); srv.close(); }
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exit(failed ? 1 : 0);

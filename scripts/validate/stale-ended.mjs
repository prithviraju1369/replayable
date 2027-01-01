// A recording stopped while its page was still loading, then a new recording started at
// once in the same tab: the new recording must not be greeted by "Saved …" of the old one.
//   node stale-ended.mjs      (own page on :8981)
import http from 'http';
import { launchExt, sleep, state, getSession, fmt } from './lib.mjs';
const srv = http.createServer((req, res) => {
  if (req.url.startsWith('/hang.js')) { setTimeout(() => { res.setHeader('content-type', 'text/javascript'); res.end('window.late=1'); }, 7000); return; }
  res.setHeader('content-type', 'text/html');
  if (req.url.startsWith('/slow')) return res.end('<!doctype html><title>Slow</title><h1>Slow page</h1><a id="next" href="/third">Third</a><script src="/hang.js"></script>');
  if (req.url.startsWith('/third')) return res.end('<!doctype html><title>Third</title><h1>Third page</h1>');
  res.end('<!doctype html><title>First</title><h1>First page</h1><a id="go" href="/slow">Go to the slow page</a>');
}).listen(8981);
const x = await launchExt(); const page = await x.ctx.newPage();
await page.goto('http://localhost:8981/');
const start = (title) => x.pop.evaluate(async ({ projectId, title }) => { const [tab] = await chrome.tabs.query({ url: 'http://localhost:8981/*' }); return chrome.runtime.sendMessage({ type: 'START_RECORDING', projectId, title, tabId: tab.id }); }, { projectId: state().projectId, title });
const look = async () => { const rec = await x.sw.evaluate(async () => !!(await chrome.storage.local.get('swRecordingState')).swRecordingState?.isRecording).catch(() => '?');
  const dom = await page.evaluate(() => { const ext = [...document.querySelectorAll('[data-qa-extension], [id^=qa-capture]')].filter(e => !e.parentElement?.closest('[data-qa-extension], [id^=qa-capture]')); return `${document.title} | ${document.querySelector('#qa-capture-overlay') ? 'toolbar' : 'no toolbar'} | ` + ext.map(e => (e.id || e.tagName) + (e.id === 'qa-capture-overlay' ? '' : ` "${(e.textContent || '').trim().slice(0, 90)}"`)).join(' ; '); }).catch(() => 'page busy');
  return `recording=${rec} | ${dom}`; };
console.log('start 1:', JSON.stringify(await start('First recording')));
await page.bringToFront(); await page.waitForSelector('#qa-capture-overlay', { state: 'attached' }); await sleep(1500);
await page.click('#go', { noWaitAfter: true }); await sleep(1200);            // the slow page is loading
console.log('stop while loading:', JSON.stringify(await x.send({ type: 'STOP_RECORDING' })));
console.log('note kept:', JSON.stringify(await x.sw.evaluate(() => chrome.storage.local.get('recordingEnded'))).slice(0, 160));
await x.sw.evaluate(() => { self.__log = []; chrome.storage.onChanged.addListener((ch) => { for (const k of ['swRecordingState', 'recordingEnded', 'recordingNotice', 'sessionState']) if (ch[k]) self.__log.push(`${Date.now() % 100000} ${k} -> ${JSON.stringify(ch[k].newValue === undefined ? 'removed' : k === 'swRecordingState' ? { rec: ch[k].newValue.isRecording, tab: ch[k].newValue.tabId } : k === 'sessionState' ? { status: ch[k].newValue.status, title: ch[k].newValue.title } : ch[k].newValue).slice(0, 150)}`); }); });
console.log('start 2:', JSON.stringify(await start('Second recording')), Date.now() % 100000);
const t0 = Date.now(); const seen = []; let last = null;
while (Date.now() - t0 < 12000) { const s = await look(); if (s !== last) { seen.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`); last = s; } await sleep(150); }
console.log(seen.join('\n'));
console.log('toolbars on the page:', await page.evaluate(() => document.querySelectorAll('#qa-capture-overlay').length));
await page.evaluate(() => { const b = document.createElement('button'); b.id = 'press'; b.textContent = 'Press me'; document.body.appendChild(b); });
await page.click('#press'); await sleep(2500);
const st = await x.sw.evaluate(() => chrome.storage.local.get(['swRecordingState', 'recordingEnded', 'sessionState']));

console.log((await x.sw.evaluate(() => self.__log)).join('\n'));
console.log('still recording:', !!st.swRecordingState?.isRecording, '| note left:', !!st.recordingEnded);
const bad = seen.some(s => /Saved|ended|stopped/i.test(s)) || !st.swRecordingState?.isRecording;
console.log(bad ? 'PROBLEM: the new recording shows the old recording\'s message' : 'OK: no message of the old recording during the new one');
await x.send({ type: 'STOP_RECORDING' }).catch(() => {}); await sleep(1500);
const acts = await getSession(st.sessionState.sessionId); console.log(fmt(acts));
const twice = acts.filter(a => a.action_type === 'click').length !== 1; if (twice) console.log('PROBLEM: one click was recorded', acts.filter(a => a.action_type === 'click').length, 'times');
await x.ctx.close(); srv.close(); process.exit(bad || twice ? 1 : 0);

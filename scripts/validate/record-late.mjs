// Two messages to one address: one at the click, the one that is checked 17 s later (a chat's answer,
// reported to the same analytics address). The check waits as long as it took, and the run passes.
//   node record-late.mjs      (own page on :8975, PORT to change it)
import http from 'http';
import { launchExt, startRecording, stopRecording, sleep, getSession, runBrowser, must, state, waitRun, summary } from './lib.mjs';
const PORT = Number(process.env.PORT || 8975);
const HTML = `<!doctype html><title>Late</title><h1>Late</h1><button id="ask">Ask</button><p id="out"></p><script>
  const send = (name) => fetch('/v1/interact', { method: 'POST', body: JSON.stringify({ name }) });
  ask.onclick = () => { send('Welcome'); setTimeout(() => { send('Results'); out.textContent = 'Here you are'; }, 17000); };
</script>`;
const srv = http.createServer((req, res) => { const api = req.url.startsWith('/v1/'); res.setHeader('content-type', api ? 'application/json' : 'text/html'); res.end(api ? '{"ok":true}' : HTML); }).listen(PORT);
const x = await launchExt(), page = await x.ctx.newPage(); let bad = 0;
const say = (ok, what, more = '') => { if (!ok) bad++; console.log(ok ? 'PASS ' : 'FAIL ', what, ok ? '' : more); };
try {
  page.setDefaultTimeout(6000); await page.goto('http://localhost:' + PORT + '/'); await startRecording(x, page, 'A late message');
  await page.click('#ask', { delay: 60 }); await page.getByText('Here you are').waitFor({ timeout: 25000 }); await sleep(600);
  await x.send({ type: 'START_CHECK', kind: 'network' }); await sleep(600);
  await page.locator('#qa-capture-overlay [role=checkbox]').last().click(); await page.locator('#qa-capture-overlay button', { hasText: /^Check this/ }).click(); await sleep(300);
  await page.locator('#qa-capture-overlay button', { hasText: /^Add check$/ }).last().click(); await sleep(300);
  const { sessionId } = await stopRecording(x, page), step = (await getSession(sessionId)).find(a => /network/.test(a.action_type)), spec = JSON.parse(step.value);
  console.log('waits', spec.timeoutMs ?? 'the usual time');
  // The rule that tells the two messages apart, as the person writes it.
  await must('PUT', `/sessions/actions/${step.id}`, { value: JSON.stringify({ ...spec, checks: [{ field: 'requestBody', op: 'equals', path: '$.name', value: 'Results' }, { field: 'status', op: 'equals', value: '200' }] }) }, state().token);
  const out = await runBrowser(x, sessionId); console.log(summary(out));
  // A recorder before 1.0.48 writes no time: the backend reads it from the recording (lib/recordedWait.js).
  if (process.env.OLD_RECORDER) say(spec.timeoutMs == null && (await getSession(sessionId)).find(a => a.id === step.id).recorded_wait_ms >= 35000, 'the old check is given the longer wait');
  else say(spec.timeoutMs === 35000 || spec.timeoutMs === 40000, 'the check waits longer than usual', spec.timeoutMs);
  say(out.results.every(r => r.status === 'passed' || (process.env.OLD_RECORDER && r.status === 'warned')), 'the run finds the late message', out.results.map(r => r.error_message).filter(Boolean).join(' '));
} catch (e) { bad++; console.log('FAIL ', String(e.message).slice(0, 700)); }
await x.ctx.close(); srv.close(); console.log(bad ? `${bad} problem(s)` : 'all passed'); process.exit(bad ? 1 : 0);

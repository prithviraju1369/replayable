// A file a click makes the browser download, from the recorder to every replay: the server
// answers with a file, the page builds one itself, and a link with `download`. The step
// is recorded by itself; its rules are then changed the way the test page does it; each
// replay judges the file (a run in the browser says what it could not check).
//   node record-downloads.mjs [hosted,cli,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { launchExt, startRecording, stopRecording, getSession, fmt, runHosted, runCli, runBrowser, summary, sleep, must, state } from './lib.mjs';

const PORT = Number(process.env.QA_DOWNLOADS_PORT || 8958);
const CSV = 'Order,Total\n1023,40.00\n1024,12.50\n';
// What is wrong with the export, switched between runs: GET /__bug?set=empty | (nothing).
let bug = '';
const PAGE = `<!doctype html><html lang="en-US"><head><title>Orders</title><style>body{font:15px system-ui;padding:32px} a,button{display:inline-block;margin:8px 12px 8px 0;font:inherit}</style></head><body>
<h1>Orders</h1>
<a id="export" href="/export.csv">Export orders</a>
<button id="built">Build a file</button>
<a id="list" href="/files/list" download="price-list.txt">Price list</a>
<script>
  document.getElementById('built').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['id;name\\n7;Linen shirt\\n'], { type: 'text/csv' }));
    a.download = 'made-in-the-page.csv';
    a.click();
  });
</script></body></html>`;
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/__bug') { bug = u.searchParams.get('set') || ''; res.end('ok'); return; }
  if (u.pathname === '/export.csv') { res.writeHead(200, { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="orders-2026-11.csv"', 'cache-control': 'no-store' }); res.end(bug === 'empty' ? '' : CSV); return; }
  if (u.pathname === '/files/list') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); res.end('Linen shirt 40.00\nWool scarf 12.50\n'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE);
}).listen(PORT);
const setBug = (name) => fetch(`http://localhost:${PORT}/__bug?set=${name}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const spec = (a) => { try { return JSON.parse(a.value); } catch { return null; } };

const x = await launchExt();
try {
  const p = await x.ctx.newPage();
  await p.goto(`http://localhost:${PORT}/`);
  await startRecording(x, p, 'downloads ' + Date.now());
  await p.click('#export'); await sleep(2200);
  await p.click('#built'); await sleep(2200);
  await p.click('#list'); await sleep(2200);
  const { sessionId } = await stopRecording(x, p);
  let acts = await getSession(sessionId);
  console.log(fmt(acts));
  const kinds = acts.filter(a => a.action_type === 'click' || a.action_type === 'download').map(a => a.action_type).join(',');
  check(kinds === 'click,download,click,download,click,download', `recorded: each click is followed by its download step (${kinds})`);
  const downloads = acts.filter(a => a.action_type === 'download');
  const specs = downloads.map(spec);
  check(specs[0]?.fileName === 'orders-2026-11.csv' && JSON.stringify(specs[0].rules) === JSON.stringify([{ kind: 'size', op: 'notEmpty' }]), `recorded: the server's file by the name the server gives; a name with numbers is not held as a rule (${JSON.stringify(specs[0])})`);
  check(specs[1]?.fileName === 'made-in-the-page.csv' && specs[1].rules.some(r => r.kind === 'name' && r.op === 'equals' && r.value === 'made-in-the-page.csv'), `recorded: a file the page built itself, with its name (${JSON.stringify(specs[1])})`);
  check(specs[2]?.fileName === 'price-list.txt' && specs[2].rules.length === 2, `recorded: a link with a download name (${JSON.stringify(specs[2])})`);
  check(downloads.length === 3, `recorded: one step per file, although one download can be noticed twice (${downloads.length})`);

  // What the test page's editor saves: a pattern for the name with numbers, and what the file holds.
  const s = state();
  const first = { ...specs[0], rules: [{ kind: 'name', op: 'matches', value: '^orders-\\d+-\\d+\\.csv$' }, { kind: 'size', op: 'notEmpty' }, { kind: 'text', op: 'contains', value: 'Order,Total' }, { kind: 'text', op: 'matches', value: '/^1024,12\\.50$/m' }] };
  await must('PUT', `/sessions/actions/${downloads[0].id}`, { value: JSON.stringify(first) }, s.token);
  acts = await getSession(sessionId);
  check(spec(acts.find(a => a.id === downloads[0].id))?.rules?.length === 4, 'the rules can be changed on the test page');
  await p.close();

  const run = { hosted: () => runHosted(sessionId), cli: () => runCli(sessionId), browser: () => runBrowser(x, sessionId) };
  const failures = (out) => out.results.filter(r => r.status === 'failed').map(r => r.error_message || '');
  for (const w of (process.argv[2] || 'hosted,cli,browser').split(',')) {
    await setBug('');
    const good = await run[w]();
    console.log(`${w}, the files as recorded: ${summary(good)}`);
    const dl = good.results.filter(r => r.visual_comparison?.kind === 'download');
    check(good.run.status === 'completed' && dl.length === 3 && dl.map(r => r.visual_comparison.fileName).join() === 'orders-2026-11.csv,made-in-the-page.csv,price-list.txt', `${w}: passes, and each step names its file (${dl.map(r => r.visual_comparison?.fileName).join(', ')})`);
    if (w === 'browser') {
      check(dl.every(r => r.status === 'warned') && /could not be checked in a run in your own browser/.test(dl[0].error_message || ''), `browser: the size and content it cannot read are said to be not checked (${dl.map(r => r.status).join(', ')})`);
    } else {
      check(dl.every(r => r.status === 'passed') && dl[0].visual_comparison.size === CSV.length, `${w}: the file was read: ${dl[0].visual_comparison.size} bytes`);
      await setBug('empty');
      const empty = await run[w]();
      console.log(`${w}, an export that comes empty: ${summary(empty)}`);
      check(empty.run.status === 'failed' && failures(empty).length === 1 && failures(empty)[0].startsWith('The downloaded file “orders-2026-11.csv”: it should not be empty (it is empty)'), `${w}: fails on the empty file, in words (${failures(empty)[0]})`);
    }
  }
  await setBug('');
} finally { await x.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

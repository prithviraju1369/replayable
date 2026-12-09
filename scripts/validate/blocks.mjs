// Loops and conditions with the real engines: a cookie banner that is there on one run
// and not on the next ("only if shown"), a "Load more" pressed until it is gone ("repeat
// while"), and three rows typed with their number ("repeat"). The test is made through
// the API, with the block steps as the test page saves them.
//   node blocks.mjs [hosted,cli,browser]     needs the dev stack; `browser` also the extension built for it (README.md)
import http from 'node:http';
import { state, must, runHosted, runCli, runBrowser, launchExt, summary } from './lib.mjs';

const PORT = Number(process.env.QA_BLOCKS_PORT || 8968);
let banner = true;
const PAGE = () => `<!doctype html><title>Shop</title>
${banner ? '<div id="banner">We use cookies <button id="accept">Accept</button></div>' : ''}
<h1>Shop</h1><ul id="list"><li>Item 1</li><li>Item 2</li></ul>
<button id="more">Load more</button><p id="count">2 items</p><input id="qty" value=""><button id="add">Add</button><p id="log"></p>
<script>
  const list = document.getElementById('list');
  document.getElementById('more').addEventListener('click', () => {
    for (let i = 0; i < 2 && list.children.length < 6; i++) { const li = document.createElement('li'); li.textContent = 'Item ' + (list.children.length + 1); list.appendChild(li); }
    document.getElementById('count').textContent = list.children.length + ' items';
    if (list.children.length >= 6) document.getElementById('more').remove();
  });
  const accept = document.getElementById('accept'); if (accept) accept.addEventListener('click', () => document.getElementById('banner').remove());
  document.getElementById('add').addEventListener('click', () => { document.getElementById('log').textContent += '[' + document.getElementById('qty').value + ']'; });
</script>`;
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/__banner')) { banner = req.url.endsWith('on'); res.end('ok'); return; }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(PAGE());
}).listen(PORT);
const setBanner = (on) => fetch(`http://localhost:${PORT}/__banner=${on ? 'on' : 'off'}`);

let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) failed++; };
const s = state();
const base = `http://localhost:${PORT}`;
const step = (sequence, actionType, extra = {}) => ({ sequence, actionType, url: `${base}/`, locatorType: null, locatorValues: [], inputType: null, value: null, visualCheckData: null, capturedAt: Date.now() + sequence, ...extra });
const css = (sel) => ({ locatorType: 'css', locatorValues: [sel] });
const start = (n, spec, extra = {}) => step(n, 'block-start', { url: null, value: JSON.stringify(spec), ...extra });
const end = (n) => step(n, 'block-end', { url: null });
let x = null;
try {
  const made = await must('POST', '/sessions', { projectId: s.projectId, title: 'blocks ' + Date.now(), metadata: { url: `${base}/` } }, s.token);
  await must('PUT', `/sessions/${made.session.id}/actions`, { actions: [
    step(1, 'navigate'),
    start(2, { kind: 'if', when: 'shown' }, css('#banner')), step(3, 'click', css('#accept')), end(4),
    start(5, { kind: 'while', when: 'shown', max: 5 }, css('#more')), step(6, 'click', css('#more')), end(7),
    step(8, 'assert-text-visible', { value: '6 items' }),
    start(9, { kind: 'repeat', times: 3 }), step(10, 'fill', { ...css('#qty'), value: '{{REPEAT_NUMBER}}' }), step(11, 'click', css('#add')), end(12),
    step(13, 'assert-text-visible', { value: '[1][2][3]' }),
  ] }, s.token);
  await must('PUT', `/sessions/${made.session.id}/complete`, {}, s.token);
  const kinds = (process.argv[2] || 'hosted,cli,browser').split(',');
  if (kinds.includes('browser')) x = await launchExt();
  const run = { hosted: () => runHosted(made.session.id), cli: () => runCli(made.session.id), browser: () => runBrowser(x, made.session.id) };
  for (const w of kinds) {
    await setBanner(true);
    const there = await run[w]();
    console.log(`${w}, with the banner: ${summary(there)}`);
    const by = (out) => out.results.map(r => `${r.sequence}:${r.status}`).join(' ');
    // 1 navigate, 2 condition, 3 click accept, 4-13 while×5 (cond+click), 14 text, 15-20 repeat×3 (fill+click), 21 text
    check(there.run.status === 'completed' && there.results.length === 21, `${w}: the run is one flat list of 21 steps (${there.results.length})`);
    check(by(there).startsWith('1:passed 2:passed 3:passed 4:passed 5:passed 6:passed 7:passed 8:passed 9:skipped 10:skipped 11:skipped 12:skipped 13:skipped 14:passed'), `${w}: the banner is accepted; "Load more" is pressed twice, then the repeating ends and the later rounds are not run`);
    check(there.results.filter(r => r.sequence >= 15).every(r => r.status === 'passed'), `${w}: three rounds type 1, 2, 3 and the page shows [1][2][3]`);
    const cond = there.results.find(r => r.sequence === 8);
    check(cond?.action_type === 'condition' && /is not shown, so the repeating ends here/.test(cond?.visual_comparison?.words || ''), `${w}: the round that ends the loop says why (${cond?.visual_comparison?.words})`);
    const round = there.results.find(r => r.sequence === 17)?.in_block;
    check(round?.kind === 'repeat' && round.n === 2 && round.of === 3 && round.at === 9, `${w}: a step says which round of which block it is (${JSON.stringify(round)})`);
    await setBanner(false);
    const gone = await run[w]();
    console.log(`${w}, without the banner: ${summary(gone)}`);
    check(gone.run.status === 'completed' && gone.results.find(r => r.sequence === 3)?.status === 'skipped', `${w}: without the banner the click on it is skipped, and the test still passes`);
  }
} finally { await x?.ctx.close().catch(() => {}); server.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);

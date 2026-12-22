// The same test when the page's class names were made anew by the site's next build and other data is
// shown (it must pass), and when the page answers with another layout (each check must fail as "not on the
// page", and never take the look-alike button for its own). The selectors are the ones the recorder makes.
//   node other-layout.mjs [hosted,browser]     needs the dev stack and the extension built for it (README.md)
import http from 'node:http';
import { chromium } from 'playwright';
import { state, must, launchExt, runHosted, runBrowser } from './lib.mjs';
import { selectorsOf } from '../../runner/src/agent/vendor/selectors_page.js';

const PORT = Number(process.env.QA_LAYOUT_PORT || 8984), base = `http://localhost:${PORT}`, WAYS = (process.argv[2] || 'hosted,browser').split(',');
const card = (s, h, n) => `<section class="sc-${s}1c-0 ${s}Ab"><p class="${s}Qr t-title">${h}</p><button class="${s}Zk btn"><span class="btn-label">View All ${n} Rooms</span></button></section>`;
const PAGES = {
  recorded: card('kQz', 'Florida Sun', 40) + card('kQz', 'Hawaii', 7),
  rebuilt: card('Wbn', 'Alps', 12) + card('Wbn', 'Goa', 3) + card('Wbn', 'Lakes', 9),
  other: ['Lytle Park', 'River Centre', 'Mill'].map(h => `<section class="sc-Wbn1c-0 WbnAb"><p>${h}</p><button class="WbnZk btn"><span class="btn-label">View Details</span></button></section>`).join(''),
};
let now = 'recorded';
const html = () => `<!doctype html><title>Trips</title><main><h1>Plan your trip</h1>${PAGES[now]}</main>`;
const server = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(html()); }).listen(PORT);
let failed = 0;
const check = (ok, what, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : ` :: ${String(info).slice(0, 500)}`}`); if (!ok) failed++; };
const s = state(), b = await chromium.launch();
let ext;
try {
  const p = await b.newPage(); await p.goto(base);
  const of = async (sel) => (await p.locator(sel).first().evaluate(selectorsOf, {})).selectors;
  const label = await of('.btn-label'), button = await of('button');
  const shown = { kind: 'state', name: 'visible' };
  const step = (sequence, actionType, locatorValues = [], value = null) => ({ sequence, actionType, url: `${base}/`, locatorType: locatorValues.length ? 'xpath' : null, locatorValues, inputType: null, value, capturedAt: Date.now() + sequence });
  const id = (await must('POST', '/sessions', { projectId: s.projectId, title: `other layout ${Date.now()}`, metadata: { url: `${base}/` } }, s.token)).session.id;
  await must('PUT', `/sessions/${id}/actions`, { actions: [step(1, 'navigate'),
    step(2, 'assert-element-has', label, JSON.stringify({ target: 'the text “View All 40 Rooms”', rules: [shown, { kind: 'text', op: 'matches', value: '^View\\s+All\\s+\\d+\\s+Rooms$', like: 'View All … Rooms' }] })),
    step(3, 'assert-element-visible', button)] }, s.token);
  await must('PUT', `/sessions/${id}/complete`, {}, s.token);
  if (WAYS.includes('browser')) ext = await launchExt();
  const ways = { hosted: () => runHosted(id), browser: () => runBrowser(ext, id) };
  for (const w of WAYS) for (const page of ['recorded', 'rebuilt', 'other']) {
    now = page;
    const out = await ways[w](), results = out.results || out.run?.results || [];
    const said = results.filter(r => r.status === 'failed').map(r => r.error_message || r.errorMessage);
    if (page === 'other') check(out.run.status === 'failed' && said.length === 2 && /reads “View All … Rooms”/.test(said[0]) && said.every(t => /^Not found on the page/.test(t) && !/looked at/.test(t)), `${w}: another layout: both checks say it is not there`, JSON.stringify([out.run.status, said]));
    else check(out.run.status === 'completed' && !said.length, `${w}: ${page === 'rebuilt' ? 'names made anew and other data' : 'the page as recorded'}: passes`, JSON.stringify([out.run.status, said]));
  }
} finally { await ext?.ctx?.close?.().catch(() => {}); await b.close(); server.close(); }
console.log(failed ? `${failed} failed` : 'all checks passed'); process.exit(failed ? 1 : 0);

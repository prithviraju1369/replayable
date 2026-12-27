// "Also the next pages" when the next page does not come: a server error fails the check, a slow
// page is waited for, and what stays unclear is said instead of passed in silence (review of
// 2026-12-28, E6). And a dialog's answer that was remembered during the run (E11).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-list-pages-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');

const ITEMS = { 1: ['10', '20'], 2: ['30', '40'], 3: ['50'] };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const html = (n, next) => `<!doctype html><title>Page ${n}</title><ul id="l">${ITEMS[n].map(i => `<li>${i}</li>`).join('')}</ul>${next}`;
// Pages that load anew: /loads?p=1 … `bad` answers 500 on page 2, `slow` takes 6.5 s.
const loads = (kind, n) => html(n, n < 3 ? `<a id="next" href="/${kind}?p=${n + 1}">Next</a>` : '');
// Drawn in place, asked of /items (`?fail=500|404|slow`); on the last page Next stays as it is.
const inPlace = (fail) => html(1, `<button id="next">Next</button><script>
  let p = 1; document.getElementById('next').onclick = async () => {
    const r = await fetch('/items?p=' + (p + 1) + '&fail=${fail}'); if (!r.ok) return;
    const list = await r.json(); if (!list.length) return;
    p++; document.getElementById('l').innerHTML = list.map(i => '<li>' + i + '</li>').join(''); };
</script>`);
let server, base;
before(async () => {
  server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), p = Number(u.searchParams.get('p') || 1), fail = u.searchParams.get('fail');
    const send = (status, body, type = 'text/html; charset=utf-8') => { res.writeHead(status, { 'content-type': type }); res.end(body); };
    if (u.pathname === '/items') {
      if (fail === 'slow') await wait(6500);
      if (/^\d+$/.test(fail)) return send(Number(fail), '{}', 'application/json');
      return send(200, JSON.stringify(ITEMS[p] || []), 'application/json');
    }
    if (u.pathname === '/draws') return send(200, inPlace(fail || ''));
    if (u.pathname === '/ask') return send(200, '<!doctype html><title>Ask</title><h1 id="h">Home</h1><button id="b" onclick="document.getElementById(\'o\').textContent=\'name \'+prompt(\'Your name?\')">Ask</button><p id="o"></p>');
    if (u.pathname === '/bad' && p === 2) return send(500, '<h1>Internal Server Error</h1>');
    if (u.pathname === '/slow' && p === 2) await wait(6500);
    return send(200, loads(u.pathname.slice(1), p));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.closeAllConnections?.(); server.close(); });

async function run(address, steps) {
  const results = [];
  const reporter = { runStatus: async () => {}, stepResult: async (_id, r) => { results.push(r); }, live: async () => {}, uploadScreenshot: async () => null };
  const actions = [{ action_type: 'navigate', url: `${base}${address}` }, ...steps].map((a, i) => ({ id: `a${i + 1}`, sequence: i + 1, ...a, ...(a.value && typeof a.value === 'object' ? { value: JSON.stringify(a.value) } : {}) }));
  await executeJob({ runId: `run-${Math.random()}`, sessionId: 's', projectId: 'p', actions, variables: {} }, { reporter });
  return results;
}
const list = (rule) => ({ action_type: 'assert-list', locator_value_1: '#l', value: { target: 'the prices', items: { selector: ':scope > li' }, rules: [rule], pages: { next: ['#next'], max: 10 }, timeoutMs: 1000 } });
const judged = async (address, rule) => { const r = (await run(address, [list(rule)]))[1]; return { status: r.status, says: r.errorMessage || '', pages: r.visualComparison?.pages }; };
const under25 = { kind: 'every', op: 'lt', value: '25' }, count5 = { kind: 'count', op: 'equals', value: 5 };

test('a next page that answers 500 fails the check, loaded anew or drawn in place', { timeout: 120000 }, async () => {
  for (const address of ['/bad', '/draws?fail=500']) {
    const r = await judged(address, under25);
    assert.equal(r.status, 'failed', address);
    assert.match(r.says, /The prices: page 2 did not load \(the site answered 500\), so the list could not be checked to its end\. Run the test again/, address);
  }
});
test('a next page that takes 6.5 s is waited for', { timeout: 120000 }, async () => {
  for (const address of ['/slow', '/draws?fail=slow']) {
    const wrong = await judged(address, under25);
    assert.equal(wrong.status, 'failed', address);
    assert.match(wrong.says, /every item should be less than 25/, address);
  }
  assert.deepEqual(await judged('/slow', count5), { status: 'passed', says: '', pages: 3 });
});
test('a 404 for the page after the last is told, not failed; a Next that leads nowhere is the end', { timeout: 120000 }, async () => {
  const told = await judged('/draws?fail=404', under25);
  assert.equal(told.status, 'warned');
  assert.match(told.says, /Only the first page was checked\. Page 2: a request of the page was answered 404/);
  assert.deepEqual(await judged('/draws', count5), { status: 'passed', says: '', pages: 3 });
  assert.deepEqual(await judged('/loads', count5), { status: 'passed', says: '', pages: 3 });
});
test('a dialog is answered with what the run remembered', { timeout: 60000 }, async () => {
  const results = await run('/ask', [
    { action_type: 'remember', locator_value_1: '#h', value: { name: 'WHO', from: 'text' } },
    { action_type: 'click', locator_value_1: '#b' },
    { action_type: 'dialog', value: { type: 'prompt', accepted: true, promptText: '{{WHO}}' } },
    { action_type: 'assert-element-has', locator_value_1: '#o', value: { rules: [{ kind: 'text', op: 'equals', value: 'name Home' }], timeoutMs: 1000 } },
  ]);
  assert.deepEqual(results.map(r => r.status), ['passed', 'passed', 'passed', 'passed', 'passed'], JSON.stringify(results.map(r => r.errorMessage)));
});

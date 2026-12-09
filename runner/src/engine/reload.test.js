// A page loaded again, and the browser's own history, in a real Chromium through executeJob.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { executeJob } from './testExecutor.js';

let server, base, hits = [];
before(async () => {
  server = http.createServer((req, res) => {
    hits.push(req.url);
    res.setHeader('Content-Type', 'text/html');
    // What a reload takes away: a menu opened by a click, a text typed.
    res.end(`<!doctype html><title>${req.url}</title><h1>${req.url}</h1><button id="open" onclick="document.getElementById('menu').hidden=false">Open</button><div id="menu" hidden>Menu</div><a id="next" href="/two">Next</a><p id="hash"></p><script>const s=()=>{document.getElementById('hash').textContent='at '+location.hash};addEventListener('hashchange',s);s();</script>`);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));

async function run(steps) {
  hits = [];
  const results = [];
  const actions = steps.map((s, i) => ({ id: `a${i}`, sequence: i + 1, url: null, value: null, ...s }));
  await executeJob({ runId: 'reload-test', actions, variables: {} }, { reporter: { stepResult: async (_r, x) => results.push(x), runStatus: async () => {} } });
  return { results, pages: hits.filter(u => !/favicon/.test(u)) };
}
const go = (path, value = null) => ({ action_type: 'navigate', url: base + path, value });
const click = (sel) => ({ action_type: 'click', locator_value_1: sel });
const shown = (sel) => ({ action_type: 'assert-element-visible', locator_value_1: sel });
const hidden = (sel) => ({ action_type: 'assert-element-not-visible', locator_value_1: sel });
const says = (text) => ({ action_type: 'assert-text-visible', value: text });
const passed = (r) => assert.deepEqual(r.results.map(x => [x.status, x.errorMessage || '']), r.results.map(() => ['passed', '']));

test('an ordinary navigate to the page that is open still does nothing', async () => {
  const r = await run([go('/one'), click('#open'), go('/one'), shown('#menu')]);
  passed(r);
  assert.equal(r.results[2].noop, true);
  assert.deepEqual(r.pages, ['/one']);
});

test('a recorded reload loads the page again, and so does an address opened afresh', async () => {
  for (const value of ['reload', 'fresh']) {
    const r = await run([go('/one'), click('#open'), shown('#menu'), go('/one', value), hidden('#menu')]);
    passed(r);
    assert.deepEqual(r.pages, ['/one', '/one'], value);
    assert.notEqual(r.results[3].noop, true);
  }
});

test('opened afresh as the first step, or on another address, it is an ordinary load', async () => {
  const r = await run([go('/one', 'fresh'), go('/two', 'fresh'), says('/two')]);
  passed(r);
  assert.deepEqual(r.pages, ['/one', '/two']);
});

test('an address that differs only after the # is the page\'s own move', async () => {
  const r = await run([go('/one#a', 'fresh'), says('at #a'), go('/one#b', 'fresh'), says('at #b')]);
  passed(r);
  assert.deepEqual(r.pages, ['/one']);
});

test('back and forward in the history; nothing to go to fails the step', async () => {
  const r = await run([go('/one'), click('#next'), says('/two'), { action_type: 'history', value: 'back' }, says('/one'), { action_type: 'history', value: 'forward' }, says('/two')]);
  passed(r);
  const none = await run([go('/one'), { action_type: 'history', value: 'forward' }]);
  assert.equal(none.results[1].status, 'failed');
  assert.match(none.results[1].errorMessage, /no page to go forward to/);
});

test('the page that is open is loaded again without naming its address', async () => {
  const r = await run([go('/one'), click('#open'), shown('#menu'), { action_type: 'history', value: 'reload' }, hidden('#menu')]);
  passed(r);
  assert.deepEqual(r.pages, ['/one', '/one']);
});

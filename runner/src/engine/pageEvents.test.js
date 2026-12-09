// "Fail a step when the page…" (the test page's More settings; APP-SIDE.md feature 9; pageWentWrong.js):
// an error page, an error the page's scripts throw that nothing catches, a question no step answers.
// The TEST's setting, handed in with the job (`job.failWhen`): it counts for every step of the run, the
// steps another test brought into it too, and a test with nothing ticked runs exactly as before.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-page-events-test-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { createDialogManager } = await import('./dialogs.js');
const { createPageErrorLog } = await import('./pageErrors.js');
const { failWhenOf, createPageLoads, createWatch, errorPageMessage, scriptErrorMessage, questionMessage, mayBeErrorPage, MAY_BE_ERROR_PAGE } = await import('./pageWentWrong.js');

// ── The pieces, alone ────────────────────────────────────────────────────────
function fakePage() {
  const page = new EventEmitter();
  page.open = async (type, message = '') => {
    const d = { type: () => type, message: () => message, answer: null, accept: async () => { d.answer = 'accept'; }, dismiss: async () => { d.answer = 'dismiss'; } };
    for (const fn of page.listeners('dialog')) await fn(d);
    return d.answer;
  };
  page.mainFrame = () => page;
  return page;
}

test('the setting a job carries: only its ticked boxes, and nothing at all when none is', () => {
  assert.deepEqual(failWhenOf({ failWhen: { errorPage: true, scriptError: false, question: true, other: true } }), { errorPage: true, question: true });
  for (const failWhen of [undefined, null, {}, { errorPage: false }, { errorPage: 'true' }, [true], 'errorPage']) assert.equal(failWhenOf({ failWhen }), null, JSON.stringify(failWhen));
  assert.equal(failWhenOf(null), null);
});

test('the three sentences: what the page said is cut to 200 characters, and the error itself is on a line of its own', () => {
  assert.equal(errorPageMessage(404), 'The site showed an error page here (it answered 404).');
  assert.equal(scriptErrorMessage(['TypeError: x is not a function']), 'The page\'s scripts had an error that nothing caught.\nThe error: “TypeError: x is not a function”');
  assert.equal(scriptErrorMessage(['a', 'b', 'c']), 'The page\'s scripts had 3 errors that nothing caught.\nThe first of them: “a”');
  assert.equal(scriptErrorMessage(['x'.repeat(500)]).split('\n')[1].length, 'The error: “”'.length + 200);
  assert.equal(questionMessage({ type: 'confirm', message: ' Are you\nsure? ', accepted: false }), 'The page asked “Are you sure?” and no step answers it. It was answered Cancel.');
  assert.equal(questionMessage({ type: 'alert', message: 'Saved', accepted: true }), 'The page asked “Saved” and no step answers it. It was answered OK.');
  assert.equal(questionMessage({ type: 'prompt', message: '', accepted: false }), 'The page asked a question and no step answers it. It was answered Cancel.');
});

test('a dialog no step answers is kept only while the test asks for it, gets today\'s answer, and is handed out once', async () => {
  const m = createDialogManager({ accept: true }); const page = fakePage(); m.attach(page);
  m.arm([], { fail: true });
  // Today's answers (a run with a Cypress test's yes accepts a confirm), whatever the setting.
  assert.deepEqual([await page.open('confirm', 'Sure?'), await page.open('alert', 'Broken!'), await page.open('beforeunload')], ['accept', 'accept', 'accept']);
  assert.deepEqual(m.takeStray(), { type: 'confirm', message: 'Sure?', accepted: true });
  assert.equal(m.takeStray(), null, 'once: the same dialog fails no later step');
  // An armed answer is a step's own: nothing kept. A second dialog is.
  m.arm([{ type: 'confirm', accepted: false }], { fail: true });
  assert.equal(await page.open('confirm'), 'dismiss'); assert.equal(m.takeStray(), null);
  await page.open('alert', 'second'); assert.deepEqual(m.takeStray(), { type: 'alert', message: 'second', accepted: true });
  // Not asked for: never kept.
  m.arm([]);
  assert.deepEqual([await page.open('confirm'), await page.open('alert')], ['accept', 'accept']);
  assert.equal(m.takeStray(), null);
  // One that came after a step had looked is the next step's.
  m.arm([], { fail: true }); await page.open('alert', 'late');
  m.arm([], { fail: true }); assert.equal(m.takeStray()?.message, 'late');
  // Without a run's yes a confirm is dismissed, as today.
  const plain = createDialogManager(); const p2 = fakePage(); plain.attach(p2);
  plain.arm([], { fail: true }); assert.equal(await p2.open('confirm', 'Delete?'), 'dismiss');
  assert.deepEqual(plain.takeStray(), { type: 'confirm', message: 'Delete?', accepted: false });
});

test('the errors nothing caught after a mark: an exception and an unhandled rejection, not a console.error, also from the page before', async () => {
  const log = createPageErrorLog(); const page = fakePage(); log.attach(page);
  page.emit('pageerror', new Error('before'));
  const from = log.mark();
  page.emit('pageerror', Object.assign(new TypeError('x is not a function'), { name: 'TypeError' }));
  page.emit('console', { type: () => 'error', args: () => [1], text: () => 'only a log' });
  const tick = () => new Promise(r => setTimeout(r, 5));
  await tick(); page.emit('request', { isNavigationRequest: () => true, frame: () => page }); await tick();
  page.emit('pageerror', new Error('nobody handles this'));
  assert.deepEqual(log.uncaughtAfter(from), ['TypeError: x is not a function', 'Error: nobody handles this']);
  assert.deepEqual(log.uncaughtAfter(log.mark()), []);
  assert.deepEqual(log.errorsFor(page), [{ kind: 'exception', text: 'Error: nobody handles this' }], '"Page is healthy" reads as before');
});

// A response of a fake context: a load of a window, a frame inside a page, a request of a script.
const P1 = { name: 'p1' }, P2 = { name: 'p2' }, P3 = { name: 'p3' };
const responseOf = (status, { page = P1, frame = 'main', nav = true } = {}) => ({
  status: () => status,
  request: () => ({
    isNavigationRequest: () => nav,
    frame: () => { if (frame === 'worker') throw new Error('Service Worker requests do not have an associated frame'); return { parentFrame: () => (frame === 'main' ? null : {}), page: () => page }; },
  }),
});

test('a load ends on its last answer: 302 then 500 is an error page; 200, 304, a redirect to a page that loads, a frame and a script are not', () => {
  const loads = createPageLoads();
  const ctx = new EventEmitter(); loads.attachContext(ctx); loads.attachContext(ctx);
  assert.equal(ctx.listenerCount('response'), 1, 'heard once');
  let m = loads.mark();
  for (const r of [responseOf(200), responseOf(304), responseOf(302), responseOf(200), responseOf(500, { frame: 'child' }), responseOf(404, { nav: false }), responseOf(503, { frame: 'worker' })]) ctx.emit('response', r);
  assert.equal(loads.errorAfter(m), null);
  assert.equal(loads.lastFor(P1), 200);
  m = loads.mark();
  ctx.emit('response', responseOf(302)); ctx.emit('response', responseOf(500));
  assert.equal(loads.errorAfter(m), 500);
  assert.equal(loads.errorAfter(loads.mark()), null, 'looked at once');
  // Another tab's load is a window too; each tab keeps its own last answer.
  m = loads.mark(); ctx.emit('response', responseOf(404, { page: P2 }));
  assert.deepEqual([loads.errorAfter(m), loads.lastFor(P1), loads.lastFor(P2), loads.lastFor(P3)], [404, 500, 404, null]);
  // The first error page of a step counts, also when the page went on to one that loads.
  m = loads.mark(); ctx.emit('response', responseOf(410)); ctx.emit('response', responseOf(200));
  assert.equal(loads.errorAfter(m), 410);
  // A redirect with no answer after it (it led to a download): the page still shows what it showed.
  ctx.emit('response', responseOf(404, { page: P3 })); ctx.emit('response', responseOf(302, { page: P3 }));
  assert.equal(loads.lastFor(P3), 404);
});

test('the look after a step: one thing at most, an error page first, then a script error, then a question; all of it taken; nothing looked at when nothing is ticked', async () => {
  const make = (failWhen) => {
    const loads = createPageLoads(); const ctx = new EventEmitter(); loads.attachContext(ctx);
    const pageErrors = createPageErrorLog(); const page = fakePage(); pageErrors.attach(page);
    const dialogs = createDialogManager(); dialogs.attach(page);
    const watch = createWatch({ failWhen, loads, pageErrors, dialogs });
    dialogs.arm([], { fail: watch.questions });
    const all = async () => { ctx.emit('response', responseOf(404)); page.emit('pageerror', new Error('boom')); await page.open('confirm', 'Sure?'); };
    return { watch, all, dialogs };
  };
  const step = { action_type: 'click' };
  let w = make({ errorPage: true, scriptError: true, question: true });
  await w.all();
  assert.equal(w.watch.look(step), 'The site showed an error page here (it answered 404).');
  assert.equal(w.watch.look(step), null, 'what else came during that step is let go');
  w = make({ scriptError: true, question: true }); await w.all();
  assert.equal(w.watch.look(step), 'The page\'s scripts had an error that nothing caught.\nThe error: “Error: boom”');
  w = make({ question: true }); await w.all();
  assert.equal(w.watch.look(step), 'The page asked “Sure?” and no step answers it. It was answered Cancel.');
  // A dialog step is not asked: what came is the next step's.
  w = make({ question: true }); await w.all();
  assert.equal(w.watch.look({ action_type: 'dialog' }), null);
  assert.match(w.watch.look(step), /^The page asked “Sure\?”/);
  // Nothing ticked: nothing looked at, nothing kept.
  w = make(null); await w.all();
  assert.equal(w.watch.questions, false);
  assert.equal(w.watch.look(step), null); assert.equal(w.dialogs.takeStray(), null);
});

// "This page may be an error page" on a "Go to" step (the step's details; the import of a visit the code
// allows any answer for): the loads of that step are meant.
test('a "Go to" that says its page may be an error page: only that kind of step, by that word', () => {
  assert.equal(MAY_BE_ERROR_PAGE, 'may-be-error-page');
  assert.equal(mayBeErrorPage({ action_type: 'navigate', input_type: 'may-be-error-page' }), true);
  assert.equal(mayBeErrorPage({ actionType: 'navigate', inputType: 'may-be-error-page' }), true);
  for (const step of [null, {}, { action_type: 'navigate' }, { action_type: 'navigate', input_type: null }, { action_type: 'navigate', input_type: 'text' }, { action_type: 'click', input_type: 'may-be-error-page' }, { action_type: 'history', input_type: 'may-be-error-page' }]) assert.equal(mayBeErrorPage(step), false, JSON.stringify(step));
});

test('the loads of a step whose error page is meant fail nothing and are not pointed at; the loads before and after it are as ever', async () => {
  const loads = createPageLoads(); const ctx = new EventEmitter(); loads.attachContext(ctx);
  ctx.emit('response', responseOf(500, { page: P2 }));
  const from = loads.mark();
  ctx.emit('response', responseOf(404)); ctx.emit('response', responseOf(200, { page: P3 }));
  loads.meant(from);
  assert.deepEqual([loads.errorAfter(from), loads.lastFor(P1), loads.lastFor(P3)], [null, null, null]);
  assert.deepEqual([loads.errorAfter(0), loads.lastFor(P2)], [500, 500], 'a load before the step is not meant');
  ctx.emit('response', responseOf(404));
  assert.deepEqual([loads.errorAfter(from), loads.lastFor(P1)], [404, 404], 'nor is one after it, on the same page');

  // The look after such a step: no error page; what else the page did by itself still fails it.
  const make = (failWhen) => {
    const l = createPageLoads(); const c = new EventEmitter(); l.attachContext(c);
    const pageErrors = createPageErrorLog(); const page = fakePage(); pageErrors.attach(page);
    const dialogs = createDialogManager(); dialogs.attach(page);
    const watch = createWatch({ failWhen, loads: l, pageErrors, dialogs });
    dialogs.arm([], { fail: watch.questions });
    return { watch, loads: l, missing: () => c.emit('response', responseOf(404)), throws: () => page.emit('pageerror', new Error('boom')) };
  };
  const meant = { action_type: 'navigate', input_type: MAY_BE_ERROR_PAGE }, plain = { action_type: 'navigate' }, click = { action_type: 'click' };
  let w = make({ errorPage: true, scriptError: true });
  w.missing();
  assert.equal(w.watch.look(meant), null);
  assert.equal(w.watch.look(click), null, 'and the step after it is not blamed for that page');
  w.missing();
  assert.equal(w.watch.look(click), 'The site showed an error page here (it answered 404).', 'a later step that lands on an error page fails as ever');
  w.missing(); w.throws();
  assert.equal(w.watch.look(meant), 'The page\'s scripts had an error that nothing caught.\nThe error: “Error: boom”');
  w = make({ errorPage: true }); w.missing();
  assert.equal(w.watch.look(plain), 'The site showed an error page here (it answered 404).', 'a "Go to" that does not say so fails as ever');
  // A load during a dialog step is the next step's: meant when that step says so.
  w = make({ errorPage: true }); w.missing();
  assert.equal(w.watch.look({ action_type: 'dialog' }), null);
  assert.equal(w.watch.look(meant), null);
  // Nothing ticked: the page is still known as one that was meant, so no later step is pointed at the box.
  w = make(null); w.missing();
  assert.equal(w.loads.lastFor(P1), 404);
  assert.equal(w.watch.look(meant), null);
  assert.equal(w.loads.lastFor(P1), null);
  w = make(null); w.missing(); w.watch.look(plain);
  assert.equal(w.loads.lastFor(P1), 404);
});

// ── In a run, on a fake page ─────────────────────────────────────────────────
function fakeBrowser(fill) {
  const page = Object.assign(fakePage(), {
    url: () => 'about:blank', isClosed: () => false,
    waitForTimeout: (ms) => new Promise(r => setTimeout(r, Math.min(ms, 5))),
    waitForLoadState: async () => {}, waitForNavigation: async () => null,
    screenshot: async () => {}, title: async () => '', evaluate: async () => { throw new Error('the fake page cannot evaluate'); }, content: async () => '',
    addInitScript: async () => {}, exposeFunction: async () => {}, route: async () => {},
    locator: () => { const l = { first: () => l, count: async () => 1, isVisible: async () => true, fill: () => fill(page), innerText: async () => '' }; return l; },
  });
  const context = { newPage: async () => page, pages: () => [page], on() {}, newCDPSession: async () => { throw new Error('no CDP in the fake'); } };
  const browser = { newContext: async () => context, on() {}, close: async () => {} };
  return { launchBrowser: async () => browser };
}
const fakeRun = async (fill, failWhen) => {
  const results = [];
  const actions = [{ action_type: 'fill', locator_value_1: '#a', value: 'x' }, { action_type: 'wait', value: '1' }].map((a, i) => ({ id: `s${i + 1}`, sequence: i + 1, ...a }));
  await executeJob({ runId: `fake-${Math.random().toString(36).slice(2)}`, actions, ...(failWhen !== undefined ? { failWhen } : {}) }, { reporter: { stepResult: async (_r, x) => { results.push(x); }, runStatus: async () => {} }, launchBrowser: fakeBrowser(fill).launchBrowser, networkCapture: false, slot: false });
  return results.map(r => [r.status, r.errorMessage ?? null]);
};

test('an alert during a step that fails anyway: one failure with both sentences, and the next step is not blamed', async () => {
  const both = async (page) => { await page.open('alert', 'Saved?'); page.emit('pageerror', new Error('broken')); throw new Error('The field is gone'); };
  assert.deepEqual(await fakeRun(both, { question: true }), [
    ['failed', 'The field is gone\nThe page asked “Saved?” and no step answers it. It was answered OK.'],
    ['passed', null]]);
  // An error page or script error first, then a question: one of them.
  assert.deepEqual(await fakeRun(both, { question: true, scriptError: true }), [
    ['failed', 'The field is gone\nThe page\'s scripts had an error that nothing caught.\nThe error: “Error: broken”'],
    ['passed', null]]);
  // Nothing ticked: what it says today.
  for (const failWhen of [undefined, null, {}, { question: false, scriptError: false, errorPage: false }]) assert.deepEqual(await fakeRun(both, failWhen), [['failed', 'The field is gone'], ['passed', null]], JSON.stringify(failWhen));
  // A step that worked fails for it alone.
  const quiet = async (page) => { await page.open('alert', 'Saved?'); };
  assert.deepEqual(await fakeRun(quiet, { question: true }), [['failed', 'The page asked “Saved?” and no step answers it. It was answered OK.'], ['passed', null]]);
  assert.deepEqual(await fakeRun(quiet, { scriptError: true, errorPage: true }), [['passed', null], ['passed', null]]);
  assert.deepEqual(await fakeRun(quiet, undefined), [['passed', null], ['passed', null]]);
});

// ── In a run, in a real browser (a page served here, never a site of the internet) ─────
let server, base;
const PAGE = `<h1 id="h">Shop</h1>
<button id="alert" onclick="alert('Sorting is broken! This error has been reported.')">alert</button>
<button id="confirm" onclick="document.getElementById('said').textContent = confirm('Sure?') ? 'yes' : 'no'">confirm</button><p id="said"></p>
<button id="throw" onclick="throw new TypeError('x is not a function')">throw</button>
<button id="reject" onclick="Promise.reject(new Error('nobody handles this'))">reject</button>
<button id="log" onclick="console.error('only a log')">log</button>
<button id="move" onclick="history.pushState({}, '', '/moved-here'); document.getElementById('h').textContent = 'Moved'">move</button>
<a id="missing" href="/missing">missing</a>
<button id="ok" onclick="document.getElementById('h').textContent = 'Clicked'">ok</button>`;
before(async () => {
  server = http.createServer((q, r) => {
    const html = (status, body) => { r.writeHead(status, { 'Content-Type': 'text/html' }); r.end(body); };
    if (q.url === '/missing') return html(404, '<h1>Not found</h1>');
    if (q.url === '/broken') return html(500, '<h1>Server error</h1>');
    if (q.url === '/to-broken') { r.writeHead(302, { Location: '/broken' }); return r.end(); }
    if (q.url === '/to-home') { r.writeHead(302, { Location: '/' }); return r.end(); }
    return html(200, PAGE);
  });
  await new Promise(r => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
});
after(() => server?.close());

const click = (css) => ({ action_type: 'click', locator_type: 'css', locator_value_1: css });
const go = (p) => ({ action_type: 'navigate', url: `${base}${p}` });
const said = (text) => ({ action_type: 'assert-text-visible', value: text });
async function run(steps, failWhen) {
  const results = [];
  await executeJob({ runId: `page-events-${Math.random().toString(36).slice(2)}`, actions: [go('/'), ...steps].map((s, i) => ({ id: String(i + 1), sequence: i + 1, ...s })), variables: {}, ...(failWhen !== undefined ? { failWhen } : {}) },
    { reporter: { stepResult: async (_r, x) => { results.push(x); }, runStatus: async () => {} }, slot: false });
  return results;
}
const shape = (results) => results.map(r => `${r.sequence}:${r.status}`);
const plainOf = (results) => results.map(({ status, errorMessage, selectorUsed, visualComparison }) => ({ status, errorMessage, selectorUsed, visualComparison }));

// A run meeting all three: an alert, a confirm, an error nothing caught, a rejection, a log, a 404, a
// 302 to a 500, a 302 to a page that loads, and a move inside the page.
const ALL = () => [click('#alert'), click('#confirm'), said('no'), click('#throw'), click('#ok'), click('#reject'), click('#log'), go('/missing'), go('/'), go('/to-broken'), go('/to-home'), click('#move'), said('Moved'), click('#ok'), said('Clicked')];

test('nothing ticked: a run that meets an alert, an error nothing caught and a 404 passes as today, field for field', async () => {
  const today = await run(ALL());
  assert.equal(today.length, ALL().length + 1);
  assert.deepEqual(today.filter(r => r.status !== 'passed').map(r => r.sequence), []);
  // (null and {} read the same as a job without the key: failWhenOf, above.)
  assert.deepEqual(plainOf(await run(ALL(), { errorPage: false, scriptError: false, question: false })), plainOf(today));
});

test('each box fails only the step in which its thing happened, and the run goes on', async () => {
  // An error page: the 404, and the 302 that ends on a 500; not the 200, the redirect to a page that loads, the move inside the page.
  const pages = await run(ALL(), { errorPage: true });
  assert.deepEqual(shape(pages).filter(s => s.endsWith('failed')), ['9:failed', '11:failed']);
  assert.equal(pages[8].errorMessage, 'The site showed an error page here (it answered 404).');
  assert.equal(pages[10].errorMessage, 'The site showed an error page here (it answered 500).');
  assert.ok(pages[8].screenshotPath, 'the failed step keeps its picture');
  // An error nothing caught: the throw and the rejection; not the console.error.
  const scripts = await run(ALL(), { scriptError: true });
  assert.deepEqual(shape(scripts).filter(s => s.endsWith('failed')), ['5:failed', '7:failed']);
  assert.equal(scripts[4].errorMessage, 'The page\'s scripts had an error that nothing caught.\nThe error: “TypeError: x is not a function”');
  assert.match(scripts[6].errorMessage, /^The page's scripts had an error that nothing caught\.\nThe error: “Error: nobody handles this”$/);
  // A question no step answers: the alert and the confirm, which still get today's answers (so "no" is said).
  const questions = await run(ALL(), { question: true });
  assert.deepEqual(shape(questions).filter(s => s.endsWith('failed')), ['2:failed', '3:failed']);
  assert.equal(questions[1].errorMessage, 'The page asked “Sorting is broken! This error has been reported.” and no step answers it. It was answered OK.');
  assert.equal(questions[2].errorMessage, 'The page asked “Sure?” and no step answers it. It was answered Cancel.');
  assert.equal(questions[3].status, 'passed', 'the page got today\'s answer');
  // A question a step answers is no stray.
  const answered = await run([click('#confirm'), { action_type: 'dialog', value: JSON.stringify({ type: 'confirm', accepted: true }) }, said('yes')], { question: true });
  assert.deepEqual(shape(answered), ['1:passed', '2:passed', '3:passed', '4:passed']);
});

test('the steps another test brought into the run are watched by the setting of the test being run', async () => {
  // ("Run another test's steps" makes one flat list on the server: these steps carry `from_test`.)
  const inner = { id: '00000000-0000-4000-8000-000000000001', title: 'Sign in', at: 2 };
  const brought = [{ ...click('#throw'), from_test: inner }, { ...click('#ok'), from_test: inner }];
  assert.deepEqual(shape(await run(brought, { scriptError: true })), ['1:passed', '2:failed', '3:passed']);
  assert.deepEqual(shape(await run(brought)), ['1:passed', '2:passed', '3:passed']);
});

test('a "Go to" that says its page may be an error page is not failed for it, by the test\'s box or by the visit\'s own rule; every other step is', async () => {
  const meant = (p) => ({ ...go(p), input_type: MAY_BE_ERROR_PAGE });
  // The test fails a step when the page shows an error page: the visit that is meant passes, the page is
  // there to be checked, and a step that lands on an error page afterwards fails as ever.
  const on = await run([meant('/missing'), said('Not found'), go('/'), click('#missing'), meant('/to-broken'), go('/missing')], { errorPage: true });
  assert.deepEqual(shape(on), ['1:passed', '2:passed', '3:passed', '4:passed', '5:failed', '6:passed', '7:failed']);
  assert.equal(on[4].errorMessage, 'The site showed an error page here (it answered 404).');
  assert.equal(on[6].errorMessage, 'The site showed an error page here (it answered 404).');
  // The same steps without the words: the visits fail.
  assert.deepEqual(shape(await run([go('/missing'), said('Not found')], { errorPage: true })), ['1:passed', '2:failed', '3:passed']);
  // A visit of a test from Cypress fails on an error page by its own rule (`code.status`), whatever the test's box says.
  const cypress = (p, more = {}) => ({ ...go(p), code: { dialogs: 'accept', status: 'ok' }, ...more });
  const own = await run([cypress('/missing'), cypress('/missing', { input_type: MAY_BE_ERROR_PAGE }), said('Not found')]);
  assert.deepEqual(shape(own), ['1:passed', '2:failed', '3:passed', '4:passed']);
  assert.equal(own[1].errorMessage, 'The page answered 404. In the code this fails the test.');
  // A page that loads is opened the same with or without the words.
  assert.deepEqual(shape(await run([meant('/'), click('#ok'), said('Clicked')], { errorPage: true })), ['1:passed', '2:passed', '3:passed', '4:passed']);
  // Nothing ticked: a step that fails on the page that was meant is not told to tick the box; on any other error page it is.
  const off = await run([meant('/missing'), click('#nothing-here'), go('/broken'), click('#nothing-here')]);
  assert.deepEqual(shape(off), ['1:passed', '2:passed', '3:failed', '4:passed', '5:failed']);
  assert.equal(off[2].visualComparison?.errorPageBefore, undefined);
  assert.deepEqual(off[4].visualComparison?.errorPageBefore, { status: 500 });
});

test('a failed step on a page that came as an error page says so, while that box is not ticked; the verdict is the same', async () => {
  // A failure on a page that loaded says nothing of it; one on the 404 page does.
  const off = await run([click('#nothing-here'), click('#missing'), click('#ok')]);
  assert.deepEqual(shape(off), ['1:passed', '2:failed', '3:passed', '4:failed']);
  assert.equal(off[1].visualComparison?.errorPageBefore, undefined);
  assert.deepEqual(off[3].visualComparison?.errorPageBefore, { status: 404 });
  // Ticked: the step that opened it fails for it, and the next one is not pointed at the setting.
  const steps = [click('#missing'), click('#ok')];
  const on = await run(steps, { errorPage: true });
  assert.deepEqual(shape(on), ['1:passed', '2:failed', '3:failed']);
  assert.equal(on[1].errorMessage, 'The site showed an error page here (it answered 404).');
  assert.equal(on[2].visualComparison?.errorPageBefore, undefined);
});

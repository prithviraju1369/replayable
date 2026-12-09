// "Page is accessible" inside the frames of a page (`frames: true`, the review of 2026-12-06): a chat
// window or a payment form in an iframe is scanned where the step says so, also when it comes from
// another site; a step without the word scans the top page as it always did, and says how many
// frames it passed by.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright';
import { assertAccessible } from './assertHandlers.js';
import { parseA11ySpec, axeOptions, judgeA11y, framesWords } from './a11yCheck.js';

const INNER = '<!doctype html><html lang="en"><head><title>Chat</title></head><body><main><h1>Chat</h1><button id="send"></button><img id="face" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></main></body></html>';
const DEEP = (other) => `<!doctype html><html lang="en"><head><title>Pay</title></head><body><main><h1>Pay</h1><iframe id="card" title="Card" src="${other}/inner" width="200" height="80"></iframe></main></body></html>`;
const OUTER = (other, more = '') => `<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1>
<div id="help"><iframe id="chat" title="Chat" src="/inner" width="300" height="120"></iframe></div>
<iframe id="away" title="From another site" src="${other}/inner" width="300" height="120"></iframe>
<iframe id="unseen" title="Not shown" src="/inner" style="display:none"></iframe>
${more}</main></body></html>`;

let server, browser, here, other;
before(async () => {
  server = http.createServer((req, res) => {
    const away = `http://localhost:${server.address().port}`;
    res.setHeader('content-type', 'text/html');
    if (req.url === '/inner') return res.end(INNER);
    if (req.url === '/deep') return res.end(DEEP(away));
    if (req.url === '/clean') return res.end('<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1><p>Nothing in a frame.</p></main></body></html>');
    if (req.url === '/nested') return res.end(OUTER(away, '<iframe id="pay" title="Pay" src="/deep" width="300" height="140"></iframe>'));
    res.end(OUTER(away));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  here = `http://127.0.0.1:${server.address().port}`; other = `http://localhost:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser?.close(); await new Promise(r => server.close(r)); });

const scan = async (path, value, more = {}) => {
  const page = await browser.newPage();
  try {
    await page.goto(`${here}${path}`, { waitUntil: 'load' });
    const step = { action_type: 'assert-accessible', value: JSON.stringify({ failOn: 'all', ...value }), ...more };
    return await assertAccessible(page, step).then(r => ({ passed: true, details: r.visualComparison }), e => ({ passed: false, message: e.message, details: e.details }));
  } finally { await page.close(); }
};
const places = (r) => (r.details?.failing || []).flatMap(p => p.nodes.map(n => `${p.rule} ${n.where}`)).sort();

test('the words of the step: only a step that says it looks inside frames', () => {
  assert.deepEqual(parseA11ySpec({}), { standard: 'wcag21aa', failOn: 'serious', target: null, known: [] }, 'a step as recorded reads as it always did');
  assert.equal(parseA11ySpec({ frames: true }).frames, true);
  for (const v of [{ frames: 'true' }, { frames: 1 }, { frames: false }]) assert.equal('frames' in parseA11ySpec(v), false, JSON.stringify(v));
  assert.equal(axeOptions(parseA11ySpec({})).iframes, false);
  assert.equal(axeOptions(parseA11ySpec({ frames: true })).iframes, true);
  assert.equal(judgeA11y({ problems: [], review: [] }, { frames: true }).frames, true);
  assert.equal('frames' in judgeA11y({ problems: [], review: [] }, {}), false);
  assert.equal(framesWords({}), null);
  assert.equal(framesWords({ framesNotScanned: 0 }), null);
  assert.equal(framesWords({ framesNotScanned: 1 }), 'This scan did not look inside 1 frame of the page. To scan it too, tick “Also inside frames” on the step.');
  assert.equal(framesWords({ framesNotScanned: 3 }), 'This scan did not look inside 3 frames of the page. To scan them too, tick “Also inside frames” on the step.');
  assert.equal(framesWords({ frames: true, framesNotScanned: 2 }), 'This scan could not look inside 2 frames of the page.');
});

test('a step without the word scans the top page as before, and says how many frames it passed by', async () => {
  const r = await scan('/', {});
  assert.equal(r.passed, true, r.message);
  assert.equal(r.details.framesNotScanned, 2, 'the two that are shown; the one that is not shown is none');
  assert.equal('frames' in r.details, false);
  const clean = await scan('/clean', {});
  assert.equal(clean.passed, true);
  assert.equal('framesNotScanned' in clean.details, false, 'a page without frames says nothing of them');
  // A frame inside a part left out is not one it passed by; nor is one outside the part it scans.
  assert.equal((await scan('/', { ignore: ['#help'] })).details.framesNotScanned, 1);
  assert.equal((await scan('/', { target: 'the help box' }, { locator_type_1: 'css', locator_value_1: '#help' })).details.framesNotScanned, 1);
});

test('a step that says so finds what is wrong inside a frame, of the same site and of another', async () => {
  const r = await scan('/', { frames: true });
  assert.equal(r.passed, false);
  assert.deepEqual(places(r), ['button-name #away >> #send', 'button-name #chat >> #send', 'image-alt #away >> #face', 'image-alt #chat >> #face']);
  assert.match(r.message, /^The page: /);
  assert.equal(r.details.frames, true);
  assert.equal('framesNotScanned' in r.details, false, 'it got into every frame');
  // A frame inside a frame, of another site.
  const nested = await scan('/nested', { frames: true });
  assert.ok(places(nested).includes('button-name #pay >> #card >> #send'), places(nested).join(' | '));
});

test('with frames: the parts left out, a part of the page, and what is accepted as known', async () => {
  assert.deepEqual(places(await scan('/', { frames: true, ignore: ['#help'] })), ['button-name #away >> #send', 'image-alt #away >> #face'], 'a frame in a part left out is not scanned');
  assert.deepEqual(places(await scan('/', { frames: true, target: 'the help box' }, { locator_type_1: 'css', locator_value_1: '#help' })), ['button-name #chat >> #send', 'image-alt #chat >> #face'], 'only the frames of the part');
  const known = ['button-name #away >> #send', 'button-name #chat >> #send', 'image-alt #away >> #face', 'image-alt #chat >> #face'];
  const accepted = await scan('/', { frames: true, known });
  assert.equal(accepted.passed, true, accepted.message);
  assert.equal(accepted.details.knownCount, 4);
  assert.equal((await scan('/', { frames: true, known: known.slice(1) })).passed, false, 'one that is not accepted still fails');
  assert.equal((await scan('/clean', { frames: true })).passed, true, 'a page without frames is scanned as ever');
});

test('a scan of the top page stays one after a step before it has looked inside the frames', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(`${here}/`, { waitUntil: 'load' });
    const step = (value) => ({ action_type: 'assert-accessible', value: JSON.stringify({ failOn: 'all', ...value }) });
    await assert.rejects(assertAccessible(page, step({ frames: true })), /button has no name|buttons have no name/);
    const top = await assertAccessible(page, step({}));
    assert.equal(top.visualComparison.framesNotScanned, 2);
    assert.deepEqual(top.visualComparison.failing, []);
  } finally { await page.close(); }
});

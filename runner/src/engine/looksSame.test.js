// "Looks the same as last time" in a real browser, through the whole run loop, with a
// store of accepted pictures that stands in for the platform's (same answers, in memory).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PNG } from 'pngjs';
process.env.SCREENSHOTS_DIR = path.join(os.tmpdir(), `qa-looks-${process.pid}`);
const { executeJob } = await import('./testExecutor.js');
const { parseLooksSpec, takeLook, comparePictures, percentWords, looksFailureMessage, lookPlace, pictureFacts, LOOK_TOLERANCE, FIRST_PICTURE, NOT_COMPARED_LOCAL, NOT_COMPARED_HERE, NOT_KEPT_FULL } = await import('./looksSame.js');
const { looksFor } = await import('../worker.js');

// What the card looks like, switched between runs with /__look?… (colour, width, the clock).
let look = {};
const PAGE = () => `<!doctype html><title>Shop</title><style>
  body { margin: 24px; font: 16px Arial, sans-serif; background: #fff }
  #card { width: ${look.width || 240}px; padding: 16px; border: 2px solid #222; background: ${look.colour || '#f4f1ea'} }
  #card h2 { margin: 0 0 8px } #clock { color: #666 } #badge { display: ${look.badge === 'off' ? 'none' : 'inline-block'}; background: #1b7f3b; color: #fff; padding: 2px 8px }
</style><div id="card"><h2>Linen shirt</h2><p>$40.00 <span id="badge">In stock</span></p><p id="clock">${look.clock || '10:00:00'}</p></div><p>Free delivery over $50</p>${look.then ? `<script>setTimeout(() => { document.getElementById('card').style.background = '${look.then}'; }, 5000)</script>` : ''}${
  // A box of 100 × 100 with a red spot of 10 × spot (spot=10 is 1% of it); a page taller than the window, with a part below it.
  look.spot ? `<div id="box" style="position:relative;width:100px;height:100px;background:#eee"><div style="position:absolute;left:0;top:0;width:10px;height:${Number(look.spot)}px;background:#c00"></div></div>` : ''}${
  look.tall ? `<div style="height:${Number(look.tall)}px"></div><p id="below" style="background:${look.below || '#fff'}">Below the window</p>` : ''}`;
let server, base;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/__look') { look = Object.fromEntries(u.searchParams); res.end('ok'); return; }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(PAGE());
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise(r => server.close(r)));
const setLook = (q = '') => fetch(`${base}/__look?${q}`);

// The platform's store, in memory: one accepted picture per step and place, and what runs offered.
function store() {
  const accepted = new Map(), offers = [];
  const key = (actionId, where) => `${actionId}|${where.engine}|${where.platform}|${where.headed}`;
  return {
    accepted, offers,
    looks: {
      get: async (_runId, actionId, where) => accepted.get(key(actionId, where)) || null,
      offer: async (runId, actionId, sequence, png, where) => { offers.push({ runId, actionId, sequence, png, where }); if (!accepted.has(key(actionId, where))) accepted.set(key(actionId, where), png); },
    },
    accept: (offer) => accepted.set(key(offer.actionId, offer.where), offer.png),
  };
}
const looksSame = (id, extra = {}, spec = {}) => ({ id, action_type: 'assert-looks-same', value: JSON.stringify({ target: 'the card', ...spec }), ...extra });
async function run(steps, looks) {
  const actions = [{ id: 'nav', action_type: 'navigate', url: `${base}/` }, ...steps].map((a, i) => ({ sequence: i + 1, ...a }));
  const results = [];
  const out = await executeJob({ runId: `looks-${Math.random().toString(36).slice(2)}`, actions, variables: {} }, {
    looks, reporter: { stepResult: async (_r, res) => { results.push(res); }, runStatus: async () => {}, networkLog: async () => {} },
  });
  return { out, results, byStep: (n) => results.find(r => r.sequence === n) };
}
const solid = (w, h, [r, g, b]) => { const p = new PNG({ width: w, height: h }); for (let i = 0; i < w * h; i++) { p.data[i * 4] = r; p.data[i * 4 + 1] = g; p.data[i * 4 + 2] = b; p.data[i * 4 + 3] = 255; } return PNG.sync.write(p); };

test('the rules by themselves', () => {
  assert.deepEqual(parseLooksSpec(''), { target: '', ignore: [], strictness: 'normal' });
  assert.deepEqual(parseLooksSpec({ target: 'the card', ignore: [' #clock ', '', 7], strictness: 'pixel-perfect' }), { target: 'the card', ignore: ['#clock'], strictness: 'normal' });
  assert.throws(() => parseLooksSpec('{'), /its value is not valid JSON/);
  const grey = solid(20, 10, [200, 200, 200]);
  assert.deepEqual(comparePictures(grey, solid(20, 10, [200, 200, 200])), { same: true, changed: 0, pixels: 0 });
  const red = comparePictures(grey, solid(20, 10, [220, 30, 30]));
  assert.deepEqual([red.same, red.changed], [false, 1]);
  assert.deepEqual(comparePictures(grey, solid(20, 12, [200, 200, 200])).sizeChanged, { from: '20×10', to: '20×12' });
  // One pixel of 200: within "normal" (a thousandth)? No: 0.5%. Within "loose" (a hundredth): yes.
  const one = PNG.sync.read(grey); one.data[0] = 0; one.data[1] = 0; one.data[2] = 0;
  const dot = PNG.sync.write(one);
  assert.deepEqual([comparePictures(grey, dot, { tolerance: LOOK_TOLERANCE.exact }).same, comparePictures(grey, dot, { tolerance: LOOK_TOLERANCE.normal }).same, comparePictures(grey, dot, { tolerance: LOOK_TOLERANCE.loose }).same], [false, false, true]);
  // A soft change of colour over the whole picture (cream to pale pink): seen at "normal", not at the library's own default.
  const cream = solid(20, 10, [244, 241, 234]), pink = solid(20, 10, [255, 217, 217]);
  assert.equal(comparePictures(cream, pink).same, false);
  assert.equal(comparePictures(cream, pink, { pixel: 0.1 }).same, true, 'which is why "normal" is more sensitive than that');
  assert.equal(comparePictures(cream, solid(20, 10, [244, 241, 235])).same, true, 'one shade in one channel is not a change');
  assert.deepEqual([percentWords(0.34), percentWords(0.024), percentWords(0.0005), percentWords(0.00001)], ['34%', '2.4%', '0.05%', 'less than 0.01%']);
  assert.equal(looksFailureMessage({ target: 'card “Linen shirt”' }, { changed: 0.024 }), 'Card “Linen shirt” does not look the same as the accepted screenshot: 2.4% of it changed');
  assert.equal(looksFailureMessage({ target: '' }, { changed: 0.5 }, { part: true }), 'This part does not look the same as the accepted screenshot: 50% of it changed');
  assert.equal(looksFailureMessage({ target: '' }, { changed: 1, sizeChanged: { from: '240×100', to: '300×100' } }), 'The page does not look the same as the accepted screenshot: its size changed from 240×100 to 300×100');
  // A picture is judged by its own header before anything decodes it: a small file that
  // claims an enormous picture, or an interlaced one (decoded without a bound), is refused.
  assert.deepEqual(pictureFacts(grey), { width: 20, height: 10 });
  const huge = Buffer.from(grey); huge.writeUInt32BE(20000, 16); huge.writeUInt32BE(20000, 20);
  assert.throws(() => comparePictures(huge, grey), /more than 10 million pixels/);
  const interlaced = Buffer.from(grey); interlaced[28] = 1;
  assert.throws(() => comparePictures(grey, interlaced), /interlaced/);
  assert.throws(() => comparePictures(Buffer.from('<html>'), grey), /not a PNG/);
  // Where a picture belongs: the engine, the kind of computer, and whether the browser had a window.
  assert.deepEqual(lookPlace({ engine: 'chromium', headless: true, platform: 'darwin' }), { engine: 'chromium', platform: 'darwin', headed: false });
  assert.deepEqual(lookPlace({ engine: 'webkit', headless: false, platform: 'win32' }), { engine: 'webkit', platform: 'win32', headed: true });
  assert.deepEqual(lookPlace({ engine: 'chromium', grid: { browser: 'Edge', os: 'Windows', osVersion: '11' } }), { engine: 'edge', platform: 'browserstack-windows-11', headed: true });
  assert.deepEqual(looksFor({}, { evidence: 'device' }), { unavailable: 'local' });
  assert.equal(typeof looksFor({ lookFor: () => {}, offerLook: () => {} }, { evidence: 'cloud' }).get, 'function');
});

test('the first picture is kept and the step warns once; the same page then passes; a change fails and is offered, and stays failed until a person accepts it', async () => {
  await setLook();
  const s = store();
  const first = await run([looksSame('card', { locator_value_1: '#card' })], s.looks);
  assert.deepEqual([first.byStep(2).status, first.byStep(2).errorMessage, first.out.failed], ['warned', FIRST_PICTURE, false]);
  assert.equal(s.offers.length, 1);
  assert.deepEqual([first.byStep(2).visualComparison.first, first.byStep(2).visualComparison.where], [true, { engine: 'chromium', platform: process.platform, headed: process.env.HEADLESS === 'false' }]);

  const again = await run([looksSame('card', { locator_value_1: '#card' })], s.looks);
  assert.deepEqual([again.byStep(2).status, again.byStep(2).visualComparison.changed], ['passed', 0]);
  assert.equal(s.offers.length, 1, 'a picture that is the same is not handed in again');

  await setLook('colour=%23ffd9d9');
  const changed = await run([looksSame('card', { locator_value_1: '#card' })], s.looks);
  assert.equal(changed.byStep(2).status, 'failed');
  assert.match(changed.byStep(2).errorMessage, /^The card does not look the same as the accepted screenshot: \d+(\.\d+)?% of it changed$/);
  assert.equal(s.offers.length, 2, 'what it looks like now is handed to the platform, for the run\'s page');
  const stillFails = await run([looksSame('card', { locator_value_1: '#card' })], s.looks);
  assert.equal(stillFails.byStep(2).status, 'failed', 'a run cannot change the accepted screenshot by itself');
  s.accept(s.offers[s.offers.length - 1]);
  assert.equal((await run([looksSame('card', { locator_value_1: '#card' })], s.looks)).byStep(2).status, 'passed', 'accepted by a person: this is how it looks now');

  await setLook('colour=%23ffd9d9&width=300');
  const wider = await run([looksSame('card', { locator_value_1: '#card' })], s.looks);
  assert.match(wider.byStep(2).errorMessage, /its size changed from \d+×\d+ to \d+×\d+$/);
});

test('a part that changes every time can be left out; the whole page is compared when no part is named', async () => {
  await setLook('clock=10:00:00');
  const s = store();
  const steps = () => [looksSame('card', { locator_value_1: '#card' }, { ignore: ['#clock'] }), looksSame('card-all', { locator_value_1: '#card' }), looksSame('page', {}, { target: '', ignore: ['#clock'] })];
  await run(steps(), s.looks);
  await setLook('clock=23:59:59');
  const later = await run(steps(), s.looks);
  assert.deepEqual([later.byStep(2).status, later.byStep(3).status, later.byStep(4).status], ['passed', 'failed', 'passed'], 'the clock is painted over where the step says so');
  await setLook('clock=10:00:00&badge=off');
  const gone = await run(steps(), s.looks);
  assert.equal(gone.byStep(2).status, 'failed', 'a badge that went missing is seen, clock or not');
  assert.match(gone.byStep(4).errorMessage, /^The page does not look the same as the accepted screenshot/);
});

test('a check that came from code looks until it is the same, or its ten seconds are over; a recorded one looks once', async () => {
  await setLook();
  const s = store();
  const steps = (code) => [looksSame('card', { locator_value_1: '#card', ...(code ? { code: { src: ['home.spec.ts:8'] } } : {}) })];
  await run(steps(true), s.looks);
  // The page turns into what is expected a while after it has loaded.
  await setLook('colour=%23ffd9d9&then=%23f4f1ea');
  assert.equal((await run(steps(false), s.looks)).byStep(2).status, 'failed');
  const late = await run(steps(true), s.looks);
  assert.deepEqual([late.byStep(2).status, late.byStep(2).errorMessage, late.byStep(2).visualComparison.changed], ['passed', undefined, 0]);
  await setLook('colour=%23ffd9d9');
  const other = await run(steps(true), s.looks);
  assert.match(other.byStep(2).errorMessage, /^The card does not look the same as the accepted screenshot/);
  assert.ok(other.byStep(2).executionTimeMs >= 10000, `${other.byStep(2).executionTimeMs} ms`);
  // A picture the browser does not answer for, as the page is replaced under it, is taken once more.
  const gone = (action) => { let n = 0; return takeLook({ evaluate: async () => true, screenshot: async () => { if (n++ === 0) throw new Error('page.screenshot: Timeout exceeded'); return Buffer.from('picture'); } }, action, parseLooksSpec('')); };
  assert.equal(String((await gone({ code: { src: ['home.spec.ts:8'] } })).png), 'picture');
  await assert.rejects(gone({}), /Timeout exceeded/);
});

test('where nothing is kept to compare with, the step says it was not compared: never passed, never failed', async () => {
  await setLook();
  const none = await run([looksSame('card', { locator_value_1: '#card' })], null);
  assert.deepEqual([none.byStep(2).status, none.byStep(2).errorMessage, none.out.failed], ['skipped', NOT_COMPARED_HERE, false]);
  const local = await run([looksSame('card', { locator_value_1: '#card' })], { unavailable: 'local' });
  assert.deepEqual([local.byStep(2).status, local.byStep(2).errorMessage], ['skipped', NOT_COMPARED_LOCAL]);
  // An element that is not there is a failure of its own, as for any step.
  const missing = await run([looksSame('nope', { locator_value_1: '#no-such-part' })], store().looks);
  assert.equal(missing.byStep(2).status, 'failed');
});

test('a step from code: the page from top to bottom, and the share of the picture the code lets differ, by themselves', () => {
  assert.deepEqual(parseLooksSpec({ whole: true, mayDiffer: { share: 0.02 } }), { target: '', ignore: [], strictness: 'normal', whole: true, mayDiffer: { share: 0.02 } });
  assert.deepEqual(parseLooksSpec({ mayDiffer: { share: 0 } }).mayDiffer, { share: 0 });
  // What is not a share is no share, and nothing else changes: the level decides, as for a step as recorded.
  for (const m of [{ share: '0.02' }, { share: -1 }, { share: 0.5 }, { share: Infinity }, { share: NaN }, {}, 0.02, null]) assert.deepEqual(parseLooksSpec({ mayDiffer: m }), parseLooksSpec(''), String(JSON.stringify(m)));
  assert.deepEqual(parseLooksSpec({ whole: 'yes' }), parseLooksSpec(''));
  assert.equal(looksFailureMessage({ target: '', whole: true, mayDiffer: { share: 0.02 } }, { changed: 0.031 }), 'The page from top to bottom does not look the same as the accepted screenshot: 3.1% of it changed (up to 2% may differ)');
  assert.equal(looksFailureMessage({ target: '', mayDiffer: { share: 0 } }, { changed: 0.0005 }), 'The page does not look the same as the accepted screenshot: 0.05% of it changed (nothing may differ)');
  assert.equal(looksFailureMessage({ target: '', whole: true }, { changed: 0.5 }, { part: true }), 'This part does not look the same as the accepted screenshot: 50% of it changed');
});

test('the page from top to bottom sees a change below the window, which the picture of the window does not; a part left out is painted over there too; an endless page is refused before it is drawn', async () => {
  await setLook('tall=2000');
  const s = store();
  const steps = () => [looksSame('window', {}, { target: '' }), looksSame('whole', {}, { target: '', whole: true }), looksSame('whole-left', {}, { target: '', whole: true, ignore: ['#below'] })];
  const first = await run(steps(), s.looks);
  const [win, whole] = [first.byStep(2).visualComparison, first.byStep(3).visualComparison];
  assert.ok(whole.height > 2000 && whole.height > win.height, `${whole.height} from top to bottom, ${win.height} the window`);
  assert.equal(whole.width, win.width);
  await setLook('tall=2000&below=%23ffd9d9');
  const later = await run(steps(), s.looks);
  assert.deepEqual([later.byStep(2).status, later.byStep(3).status, later.byStep(4).status], ['passed', 'failed', 'passed']);
  assert.match(later.byStep(3).errorMessage, /^The page from top to bottom does not look the same as the accepted screenshot: \d+(\.\d+)?% of it changed$/);
  await setLook('tall=30000');
  const endless = await run([looksSame('whole', {}, { target: '', whole: true }), looksSame('window', {}, { target: '' })], s.looks);
  assert.equal(endless.byStep(2).errorMessage, 'The page from top to bottom is too large for a screenshot (more than 10 million pixels): compare a part of it instead');
  assert.equal(endless.byStep(3).status, 'passed', 'the window\'s picture of the same page is as before');
});

test('the share the code lets differ is the code\'s: a 1% change passes at 2%, a 3% change fails with both numbers; a step as recorded fails the 1% change as before', async () => {
  await setLook('spot=1');
  const s = store();
  const steps = () => [looksSame('box-code', { locator_value_1: '#box' }, { target: 'the box', mayDiffer: { share: 0.02 } }), looksSame('box', { locator_value_1: '#box' }, { target: 'the box' })];
  await run(steps(), s.looks);
  await setLook('spot=11');
  const one = await run(steps(), s.looks);
  assert.deepEqual([one.byStep(2).status, one.byStep(3).status], ['passed', 'failed']);
  assert.equal(one.byStep(3).errorMessage, 'The box does not look the same as the accepted screenshot: 1% of it changed');
  await setLook('spot=31');
  const three = await run(steps(), s.looks);
  assert.equal(three.byStep(2).status, 'failed');
  assert.equal(three.byStep(2).errorMessage, 'The box does not look the same as the accepted screenshot: 3% of it changed (up to 2% may differ)');
});

// If the server refuses to keep a picture of the whole page (backend lookService.offerLook answers
// 402 STORAGE_FULL), the step is not compared.
test('storage refused: a first picture of the whole page is not compared and never fails the run; a changed one fails as it should and says its picture is not kept', async () => {
  await setLook('tall=1500');
  const full = Object.assign(new Error('This picture of the whole page is not kept'), { status: 402, code: 'STORAGE_FULL' });
  const s = store();
  const refusing = { get: s.looks.get, offer: async () => { throw full; } };
  const first = await run([looksSame('whole', {}, { target: '', whole: true })], refusing);
  assert.deepEqual([first.byStep(2).status, first.byStep(2).errorMessage, first.out.failed], ['skipped', NOT_KEPT_FULL, false]);
  assert.equal(first.byStep(2).visualComparison?.notKept, 'full');
  // Any other refusal is still the step's failure, as before.
  const other = await run([looksSame('whole', {}, { target: '', whole: true })], { get: s.looks.get, offer: async () => { throw Object.assign(new Error('That step is not one of this run'), { status: 404, code: 'NOT_THIS_RUNS_STEP' }); } });
  assert.equal(other.byStep(2).status, 'failed');
  // With an accepted picture kept before, a change still fails; its new picture is said not kept.
  await run([looksSame('whole', {}, { target: '', whole: true })], s.looks);
  await setLook('tall=1500&below=%23ffd9d9');
  const changed = await run([looksSame('whole', {}, { target: '', whole: true })], refusing);
  assert.equal(changed.byStep(2).status, 'failed');
  assert.deepEqual([changed.byStep(2).visualComparison?.offered, changed.byStep(2).visualComparison?.notKept], [false, 'full']);
  const kept = await run([looksSame('whole', {}, { target: '', whole: true })], s.looks);
  assert.deepEqual([kept.byStep(2).visualComparison?.offered, kept.byStep(2).visualComparison?.notKept], [true, undefined]);
});

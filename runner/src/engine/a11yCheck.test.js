import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { parseA11ySpec, axeOptions, summarizeAxe, judgeA11y, a11yFailureMessage, a11yWarningMessage, problemWords, knownKey } from './a11yCheck.js';
import { assertAccessible } from './assertHandlers.js';

const raw = {
  violations: [
    { id: 'image-alt', impact: 'critical', help: 'Images must have alternative text', helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt', tags: ['wcag2a', 'wcag111'], nodes: [{ target: ['#logo'], html: '<img id="logo" src="a.png">' }, { target: ['.hero > img'], html: '<img>' }] },
    { id: 'color-contrast', impact: 'serious', help: 'Elements must meet minimum color contrast ratio thresholds', tags: ['wcag2aa', 'wcag143'], nodes: [{ target: ['.price'], html: '<span class="price">$9</span>', any: [{ data: { contrastRatio: 2.94, expectedContrastRatio: '4.5:1' } }] }] },
    { id: 'region', impact: 'moderate', help: 'All page content should be contained by landmarks.', tags: ['best-practice'], nodes: [{ target: ['p'], html: '<p>x</p>' }] },
  ],
  incomplete: [{ id: 'color-contrast', impact: 'serious', help: 'Elements must meet minimum color contrast ratio thresholds', tags: ['wcag2aa'], nodes: [{ target: ['.banner h2'], html: '<h2>Sale</h2>' }] }],
};

test('spec defaults: WCAG 2.1 AA, fail on critical and serious', () => {
  assert.deepEqual(parseA11ySpec(''), { standard: 'wcag21aa', failOn: 'serious', target: null, known: [] });
  assert.deepEqual(axeOptions({ standard: 'wcag22aa' }).runOnly.values, ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']);
  assert.throws(() => parseA11ySpec('{oops'), /cannot be read \(its value is not valid JSON\)/);
});

test('problems in plain words, worst first, with contrast detail and WCAG criteria', () => {
  const s = summarizeAxe(raw);
  assert.deepEqual(s.problems.map(p => p.rule), ['image-alt', 'color-contrast', 'region']);
  assert.deepEqual(s.problems[0].criteria, ['1.1.1']);
  assert.equal(s.problems[1].nodes[0].detail, 'contrast 2.9:1, needs 4.5:1');
  assert.equal(problemWords('image-alt', 2), '2 images have no description');
  assert.equal(problemWords('button-name', 1), '1 button has no name a screen reader can read');
  assert.equal(problemWords('region', 3, 'All page content should be contained by landmarks.'), 'All page content should be contained by landmarks (3 places)');
});

test('only axe help pages survive as links; a planted javascript: URL is dropped', () => {
  const s = summarizeAxe({ violations: [{ id: 'image-alt', impact: 'critical', help: 'x', helpUrl: 'javascript:alert(document.cookie)', tags: [], nodes: [] }, { id: 'label', impact: 'bogus', help: 'y', helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/label', tags: [], nodes: [] }] });
  assert.equal(s.problems.find(p => p.rule === 'image-alt').helpUrl, null);
  assert.equal(s.problems.find(p => p.rule === 'label').helpUrl, 'https://dequeuniversity.com/rules/axe/4.14/label');
  assert.equal(s.problems.find(p => p.rule === 'label').impact, 'minor', 'an unknown impact is not passed through');
});

test('critical and serious fail; moderate warns; needs-review is listed apart', () => {
  const j = judgeA11y(summarizeAxe(raw), {});
  assert.equal(j.passed, false);
  assert.deepEqual(j.failing.map(p => p.words), ['2 images have no description', '1 text is too faint against its background']);
  assert.deepEqual(j.warnings.map(p => p.rule), ['region']);
  assert.equal(j.review.length, 1);
  assert.equal(a11yFailureMessage(j), 'The page: 2 images have no description; 1 text is too faint against its background (WCAG 2.1 AA)');
  assert.match(a11yWarningMessage(j), /^Less serious accessibility problems: All page content/);
  const onlyCritical = judgeA11y(summarizeAxe(raw), { failOn: 'critical' });
  assert.deepEqual(onlyCritical.failing.map(p => p.rule), ['image-alt']);
  assert.deepEqual(onlyCritical.warnings.map(p => p.rule), ['color-contrast', 'region']);
});

test('known problems neither fail nor warn; a new place of the same rule still fails', () => {
  const known = [knownKey('image-alt', '#logo'), knownKey('color-contrast', '.price'), knownKey('region', 'p')];
  const j = judgeA11y(summarizeAxe(raw), { known, target: 'dialog “Checkout”' });
  assert.equal(j.knownCount, 3);
  assert.deepEqual(j.failing.map(p => p.words), ['1 image has no description']);
  assert.equal(j.failing[0].nodes[0].where, '.hero > img');
  assert.equal(j.warnings.length, 0);
  assert.equal(a11yFailureMessage(j), 'Dialog “Checkout”: 1 image has no description (WCAG 2.1 AA)');
  const all = judgeA11y(summarizeAxe(raw), { known: [...known, knownKey('image-alt', '.hero > img')] });
  assert.equal(all.passed, true);
});

// The real thing: axe-core in Chromium on a page with known problems.
const PAGE = `<!doctype html><html lang="en"><head><title>Shop</title><meta http-equiv="Content-Security-Policy" content="script-src 'none'"></head><body><main>
  <h1>Shop</h1>
  <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" id="logo">
  <section id="ok"><h2>Fine part</h2><p style="color:#111;background:#fff">Readable text</p><button>Buy</button></section>
  <button id="icon"><svg width="10" height="10"></svg></button>
  <p style="color:#bbb;background:#fff" class="faint">Faint text</p>
</main></body></html>`;

test('runner: scans the page in a real browser (CSP does not stop it) and fails with plain words', async (t) => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (err) { t.skip(`no browser: ${err.message}`); return; }
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const action = { action_type: 'assert-accessible', value: JSON.stringify({}) };
    await assert.rejects(assertAccessible(page, action), (err) => {
      assert.match(err.message, /^The page: .*\(WCAG 2\.1 AA\)$/);
      for (const words of ['1 image has no description', '1 button has no name a screen reader can read', '1 text is too faint against its background']) assert.ok(err.message.includes(words), words);
      assert.equal(err.details.kind, 'accessibility');
      assert.ok(err.details.failing.some(p => p.rule === 'color-contrast'));
      return true;
    });
    // Only the fine part: passes.
    const part = await assertAccessible(page, { action_type: 'assert-accessible', locator_value_1: '#ok', value: JSON.stringify({ target: 'section “Fine part”' }) });
    assert.equal(part.visualComparison.passed, true);
    assert.equal(part.selectorUsed, '#ok');
    // Accept today's problems: the whole page passes.
    const first = await assertAccessible(page, { action_type: 'assert-accessible', value: JSON.stringify({ failOn: 'all', known: [] }) }).catch(e => e.details);
    const known = [...first.failing, ...first.warnings].flatMap(p => p.nodes.map(n => knownKey(p.rule, n.where)));
    const ok = await assertAccessible(page, { action_type: 'assert-accessible', value: JSON.stringify({ failOn: 'all', known }) });
    assert.equal(ok.visualComparison.passed, true);
    assert.ok(ok.visualComparison.knownCount >= 3);
  } finally { await browser.close(); }
});

test('parts left out of a scan: kept only when there are some, so a step as recorded reads as it always did', () => {
  assert.deepEqual(parseA11ySpec(JSON.stringify({ standard: 'wcag2aa', failOn: 'all', known: ['a b'] })), { standard: 'wcag2aa', failOn: 'all', target: null, known: ['a b'] });
  assert.deepEqual(parseA11ySpec({ ignore: [] }), { standard: 'wcag21aa', failOn: 'serious', target: null, known: [] });
  assert.deepEqual(parseA11ySpec({ ignore: [' iframe ', '', 7, '.ad'] }).ignore, ['iframe', '.ad']);
  assert.deepEqual(axeOptions(parseA11ySpec({ ignore: ['iframe'] })), axeOptions(parseA11ySpec({})), 'the rules are the same; only the parts differ');
});

test('best practices: only when asked, added to the standard\'s rules; the page of a run says it and how many parts were left out', () => {
  assert.deepEqual(axeOptions(parseA11ySpec({ standard: 'wcag21aa', bestPractice: true })).runOnly.values, ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice']);
  for (const v of [{}, { bestPractice: false }, { bestPractice: 'true' }]) {
    assert.equal('bestPractice' in parseA11ySpec(v), false, JSON.stringify(v));
    assert.deepEqual(axeOptions(parseA11ySpec(v)).runOnly.values, ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], JSON.stringify(v));
  }
  const both = judgeA11y(summarizeAxe(raw), { bestPractice: true, ignore: ['#chat', '.toast'], partNames: { '#chat': 'the chat window' } });
  assert.deepEqual([both.leftOut, both.bestPractice], [2, true]);
  assert.match(a11yFailureMessage(both), /\(WCAG 2\.1 AA and best practices\)$/);
  // A scan of today reads as it did: no new keys in what the run page gets, the same message.
  const today = judgeA11y(summarizeAxe(raw), {});
  assert.equal('leftOut' in today || 'bestPractice' in today, false);
  assert.match(a11yFailureMessage(today), /\(WCAG 2\.1 AA\)$/);
  assert.equal(problemWords('page-has-heading-one', 1, 'Page should contain a level-one heading'), '1 page has no main heading');
});

test('runner: best practices find a page without a main heading, which the standard alone does not', async (t) => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (err) { t.skip(`no browser: ${err.message}`); return; }
  try {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h2>Cart</h2><p>Two items</p></main></body></html>');
    const scan = (v) => assertAccessible(page, { action_type: 'assert-accessible', value: JSON.stringify(v) }).then(r => r.visualComparison, e => e.details);
    const standard = await scan({ failOn: 'all' });
    assert.equal(standard.passed, true, 'the standard has no rule about it');
    const more = await scan({ failOn: 'all', bestPractice: true });
    assert.equal(more.passed, false);
    assert.ok(more.failing.some(p => p.rule === 'page-has-heading-one'), JSON.stringify(more.failing.map(p => p.rule)));
    assert.equal(more.bestPractice, true);
  } finally { await browser.close(); }
});

// What the code leaves out (axe's exclude), in a real browser: a page with two nameless buttons,
// one of them in a part the code leaves out, and no title.
const LEFT = `<!doctype html><html lang="en"><head></head><body><main>
  <h1>Shop</h1>
  <section id="filters"><button id="sort"><svg width="10" height="10"></svg></button></section>
  <section id="cart"><h2>Cart</h2><button id="pay"><svg width="10" height="10"></svg></button></section>
</main></body></html>`;
test('runner: a part the code leaves out is not scanned, the rest still is, and a scan with nothing left in it says so', async (t) => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (err) { t.skip(`no browser: ${err.message}`); return; }
  const scan = (page, v, extra = {}) => assertAccessible(page, { action_type: 'assert-accessible', value: JSON.stringify(v), ...extra }).then(r => r.visualComparison, e => e);
  try {
    const page = await browser.newPage();
    await page.setContent(LEFT.replace('<head></head>', '<head><title>Shop</title></head>'));
    // Both buttons fail without; with the filters left out, only the one in the cart is found.
    const all = await scan(page, {});
    assert.deepEqual(all.details.failing.find(p => p.rule === 'button-name').nodes.map(n => n.where).sort(), ['#pay', '#sort']);
    const left = await scan(page, { ignore: ['#filters'] });
    assert.match(left.message, /^The page: 1 button has no name a screen reader can read \(WCAG 2\.1 AA\)$/);
    assert.deepEqual(left.details.failing.find(p => p.rule === 'button-name').nodes.map(n => n.where), ['#pay'], 'the rule is not switched off everywhere');
    assert.equal((await scan(page, { ignore: ['#filters', '#cart'] })).passed, true);
    // In a part too: the cart scanned, a part of it left out.
    assert.equal((await scan(page, { ignore: ['#pay'], target: 'cart' }, { locator_value_1: '#cart' })).passed, true);
    // A selector that finds nothing does no harm; one the browser cannot read is named, not thrown by axe.
    assert.deepEqual((await scan(page, { ignore: ['.nothing-here'] })).details.failing.find(p => p.rule === 'button-name').nodes.length, 2);
    assert.equal((await scan(page, { ignore: ['##x'] })).message, '“##x” in the parts left out of the scan cannot be read by the browser (it has to be a CSS selector)');
    // Nothing left: the whole page, or the part that is scanned, lies in what is left out.
    assert.equal((await scan(page, { ignore: ['body'] })).message, 'Nothing is left to scan: “body” leaves out the whole page');
    assert.equal((await scan(page, { ignore: ['main'], target: 'cart' }, { locator_value_1: '#cart' })).message, 'Nothing is left to scan: “main” leaves out the part it scans');
    // Still a scan of the document, not of its body: a page without a title is found with parts left out.
    await page.setContent(LEFT);
    const untitled = await scan(page, { ignore: ['#filters', '#cart'] });
    assert.deepEqual(untitled.details.failing.map(p => p.rule), ['document-title'], 'what stands in <head> is scanned too');
  } finally { await browser.close(); }
});

// "body *" and "body > *" once passed: they are not the body, so the scan ran, with nothing of the
// page in it, on a page where the plain scan finds a picture without words and a field without a name.
const FULL = `<!doctype html><html lang="en"><head><title>Shop</title><style>h1 { margin: 0 }</style></head><body>
  <!-- a page with two problems -->
  <main><h1>Shop</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><input type="text"></main>
  <footer id="foot"><button id="top"><svg width="10" height="10"></svg></button></footer>
  <script>window.loaded = true;</script>
</body></html>`;
test('runner: parts that take everything in the page from the inside leave nothing to scan, and that is said instead of passed', async (t) => {
  let browser;
  try { browser = await chromium.launch({ headless: true }); } catch (err) { t.skip(`no browser: ${err.message}`); return; }
  const scan = (page, v, extra = {}) => assertAccessible(page, { action_type: 'assert-accessible', value: JSON.stringify(v), ...extra }).then(r => r.visualComparison, e => e);
  try {
    const page = await browser.newPage();
    await page.setContent(FULL);
    assert.deepEqual((await scan(page, {})).details.failing.map(p => p.rule).sort(), ['button-name', 'image-alt', 'label']);
    // One part that takes all of it: named.
    assert.equal((await scan(page, { ignore: ['body *'] })).message, 'Nothing is left to scan: “body *” leaves out the whole page');
    assert.equal((await scan(page, { ignore: ['#nothing', 'body > *'] })).message, 'Nothing is left to scan: “body > *” leaves out the whole page');
    assert.equal((await scan(page, { ignore: ['main, footer'] })).message, 'Nothing is left to scan: “main, footer” leaves out the whole page');
    // Several that take it between them: said so.
    assert.equal((await scan(page, { ignore: ['main', '#foot'] })).message, 'Nothing is left to scan: between them, the parts left out take all of the page');
    assert.equal((await scan(page, { ignore: ['h1', 'img', 'input', 'footer'] })).message, 'Nothing is left to scan: between them, the parts left out take all of the page');
    // In a part too: everything in the part that is scanned.
    assert.equal((await scan(page, { ignore: ['main *'], target: 'the shop' }, { locator_value_1: 'main' })).message, 'Nothing is left to scan: “main *” leaves out the part it scans');
    assert.equal((await scan(page, { ignore: ['h1', 'img', 'input'], target: 'the shop' }, { locator_value_1: 'main' })).message, 'Nothing is left to scan: between them, the parts left out take all of the part it scans');
    // Something left, however little: the scan runs and judges what is left, as before.
    assert.deepEqual((await scan(page, { ignore: ['main'] })).details.failing.map(p => p.rule), ['button-name']);
    assert.deepEqual((await scan(page, { ignore: ['img', 'input', 'footer'] })).passed, true, 'the heading is left');
    assert.deepEqual((await scan(page, { ignore: ['h1', 'img', '#top'] })).details.failing.map(p => p.rule), ['label'], 'the field is left');
    assert.deepEqual((await scan(page, { ignore: ['img'], target: 'the shop' }, { locator_value_1: 'main' })).details.failing.map(p => p.rule), ['label']);
    // Text that stands in the page itself is something left; so is a thing with nothing in it; so is a shadow tree.
    await page.setContent('<!doctype html><html lang="en"><head><title>Shop</title></head><body>Welcome <main><h1>Shop</h1></main></body></html>');
    assert.equal((await scan(page, { ignore: ['body > *'] })).passed, true);
    await page.setContent('<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1></main><div id="app"></div></body></html>');
    assert.equal((await scan(page, { ignore: ['main'] })).passed, true);
    await page.setContent('<!doctype html><html lang="en"><head><title>Shop</title></head><body><main><h1>Shop</h1></main><div id="host"></div><script>document.getElementById("host").attachShadow({ mode: "open" }).innerHTML = "<img src=\\"x.png\\">";</script></body></html>');
    assert.deepEqual((await scan(page, { ignore: ['main'] })).details.failing.map(p => p.rule), ['image-alt'], 'what a shadow tree holds is still scanned');
    // A page with nothing in it at all is scanned as before (nothing was left out of it).
    await page.setContent('<!doctype html><html lang="en"><head><title>Shop</title></head><body></body></html>');
    assert.equal((await scan(page, { ignore: ['#chat'] })).passed, true);
  } finally { await browser.close(); }
});

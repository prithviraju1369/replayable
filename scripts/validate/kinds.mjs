// Data or template: a step recorded on one answer, run on others. The recorder's own code says of
// what kind a thing is (selectors/sameKind.js), the desktop engine finds it (engine/kindUse.js).
// Half of these must FAIL: what is not there, reads otherwise or was tied to one thing is not
// replaced by something else.
//   node scripts/validate/kinds.mjs            needs nothing running; about half a minute
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { findElement } from '../../runner/src/engine/selfHealingLocator.js';
import { assertElementVisible, assertElementHas } from '../../runner/src/engine/assertHandlers.js';

const here = path.dirname(new URL(import.meta.url).pathname), root = path.resolve(here, '../..'), ext = path.resolve(root, '../replayable-recorder');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kinds-')), entry = path.join(dir, 'e.js'), out = path.join(dir, 'b.js');
fs.writeFileSync(entry, `import { buildAction, buildAssertionAction, buildElementHasAction } from '${ext}/src/recorder/ActionBuilder.js'; import { findElement as find, locatorsOf } from '${ext}/src/replay/stepExecutor.js'; import { wordsOf } from '${ext}/src/replay/wordsFit.js'; const findElement = (s, ms) => find(s, ms, /^assert/.test(s.action_type) ? { words: wordsOf(s, locatorsOf(s)), ...(s.action_type === 'assert-element-has' ? { state: 'attached' } : {}) } : {}); window.R = { buildAction, buildAssertionAction, buildElementHasAction, findElement };`);
execFileSync(path.join(root, 'node_modules/.bin/esbuild'), [entry, '--bundle', '--format=iife', `--outfile=${out}`, '--log-level=error', '--define:process.env.NODE_ENV="production"'], { env: { ...process.env, NODE_PATH: path.join(ext, 'node_modules') } });
const lib = fs.readFileSync(out, 'utf8');

const NY = ['The Lindenhof Hotel Times Square', 'Nova NYC Chelsea', 'New York Harborview Marquis'], MIAMI = ['Grand Harborview Miami', 'Nova Miami Wynwood', 'South Beach Inn'];
const code = (n) => n.toLowerCase().replace(/[^a-z]+/g, '-');
const card = (n, i, o = {}) => `<div class="cell"><div data-testid="card" class="card"><button aria-label="${o.label || 'Open details for'} ${n}" onclick="document.getElementById('panel').innerHTML='<div class=&quot;hotel-name&quot;><a href=&quot;#x&quot;><div>${n}</div></a></div>'"${o.off ? ' disabled' : ''}><p>${n}</p></button><button aria-label="Favorite">♡</button><span class="rating">${(4.1 + i / 10).toFixed(1)} (${i * 310 + 212} reviews)</span><a href="/hotels/${code(n)}/rates">View rates</a><button class="del">Remove ${n}</button></div></div>`;
const answer = (names, o) => `<div class="answer"><p>Here is what I found</p><div class="cards">${names.map((n, i) => card(n, i, o)).join('')}</div></div>`;
const cart = (items) => `<table id="cart"><tbody><tr><th>Item</th><th>Price</th><th></th></tr>${items.map(([n, p]) => `<tr><td>${n}</td><td>${p}</td><td><button>Delete</button></td></tr>`).join('')}</tbody></table>`;
const shell = (inner, { menu = ['Home', 'Deals', 'Trips', 'Settings'], pages = ['Go to first page', 'Go to previous page', 'Go to next page', 'Go to last page'], top = '' } = {}) => `<nav><ul>${menu.map(m => `<li><a href="#${code(m)}">${m}</a></li>`).join('')}</ul></nav>${top}<main><div id="chat" data-testid="chat">${inner}</div><div class="paging">${pages.map(p => `<button>${p}</button>`).join('')}</div>${cart([['Oak desk', '$120'], ['Pine chair', '$45'], ['Lamp', '$19']])}<button data-testid="send">Send message</button></main><aside id="panel"></aside>`;
const browser = await chromium.launch(), results = [];

// Records on one page and hands the steps to as many others as asked, each in a tab of its own.
async function record(html, act) {
  const page = await browser.newPage(); await page.setContent(html); await page.addScriptTag({ content: lib });
  const steps = await page.evaluate(act); await page.close();
  return Object.fromEntries(Object.entries(steps).map(([k, a]) => [k, { action_type: a.actionType, value: a.value, input_type: a.inputType === 'validate' ? 'validate' : null, by_kind: a.byKind ? JSON.stringify(a.byKind) : null, ...Object.fromEntries(a.locatorValues.map((l, i) => [`locator_value_${i + 1}`, l])) }]));
}
const act = () => {
  const q = (s) => document.querySelector(s), xp = (s) => document.evaluate(s, document, null, 9, null).singleNodeValue;
  const click = (el, type = 'click') => window.R.buildAction({ target: el, type, timeStamp: 0 }, { actionType: type }), has = (el, rules) => window.R.buildElementHasAction(el, { target: 'it', rules });
  const s = {}, open = q('[aria-label^="Open details"]'), third = document.querySelectorAll('[aria-label^="Open details"]')[2];
  s.open = click(open); s.third = third ? click(third) : click(open);
  s.starts = has(open, [{ kind: 'attribute', name: 'aria-label', op: 'matches', value: '^Open details for' }]);
  s.contains = has(open, [{ kind: 'attribute', name: 'aria-label', op: 'contains', value: 'Open details for' }]);
  s.exactly = has(open, [{ kind: 'attribute', name: 'aria-label', op: 'equals', value: open.getAttribute('aria-label') }]);
  s.enabled = has(open, [{ kind: 'state', name: 'enabled' }]);
  s.shown = window.R.buildAssertionAction({ target: open, type: 'click' }, 'assert-element-visible');
  s.favorite = window.R.buildAssertionAction({ target: q('[aria-label="Favorite"]'), type: 'click' }, 'assert-element-visible');
  const words = open.querySelector('p'); s.words = click(words); s.wordsShown = window.R.buildAssertionAction({ target: words, type: 'click' }, 'assert-element-visible');
  s.rates = click(xp("//a[.='View rates']"));
  s.remove = click(q('.del')); s.gone = window.R.buildAssertionAction({ target: open, type: 'click' }, 'assert-element-not-visible');
  s.hidden = has(open, [{ kind: 'state', name: 'hidden' }]);
  open.click(); const title = q('.hotel-name a div');
  s.title = window.R.buildAssertionAction({ target: title, type: 'click' }, 'assert-element-visible');
  s.titleReads = has(title, [{ kind: 'text', op: 'equals', value: title.textContent }]); s.titleSays = has(title, [{ kind: 'text', op: 'notEmpty' }]);
  s.menu = click(xp("//a[.='Settings']")); s.next = click(xp("//button[.='Go to next page']")); s.send = click(q('[data-testid=send]'));
  const answers = document.querySelectorAll('.answer'); s.newest = click(answers[answers.length - 1].querySelectorAll('[aria-label^="Open details"]')[1]);
  s.deskPrice = window.R.buildElementHasAction(xp("//tr[td='Oak desk']/td[2]"), { target: 'it', rules: [{ kind: 'text', op: 'contains', value: '$' }] }); s.pointPrice = window.R.buildAction({ target: xp("//tr[td='Oak desk']/td[2]"), type: 'mouseover', timeStamp: 0 }, { actionType: 'hover' });
  s.deleteDesk = click(xp("//tr[td='Oak desk']//button")); s.price = window.R.buildAssertionAction({ target: xp("//tr[td='Oak desk']/td[2]"), type: 'click' }, 'assert-element-visible');
  return s;
};
const ny = await record(shell(answer(NY)), act);
const two = await record(shell(answer(MIAMI) + answer(NY)), act);
// Buttons that take something away and do not say so in words, in rows of files.
const icon = '<svg width="16" height="16"><path d="M0 0L16 0L16 16z"/></svg>';
const files = (names, act) => `<main><div id="files">${names.map((n, i) => `<div class="file"><h3>${n}</h3><span>${i + 3} pages</span><img alt="" width="20" height="20">${act(n)}</div>`).join('')}</div></main>`;
const FILES = ['Lease contract', 'Travel receipts', 'Birth certificate'], OTHERS = ['Tax return', 'Meeting notes', 'Holiday photos'];
const ICONS = { bare: () => `<button>${icon}</button>`, coded: () => `<button class="btn-trash">${icon}</button>`, inside: () => '<button aria-label="More"><i class="icon-delete"></i></button>', box: () => `<div class="removeItem"><div onclick="1">${icon}</div></div>`, plain: () => '<button class="see">Open file</button>', link: () => `<a href="/files/view">${icon}</a>` };
const pressIcon = async (k) => (await record(files(FILES, ICONS[k]), () => { const b = document.querySelectorAll('.file')[1].querySelector('svg, i, button, a'); return { s: window.R.buildAction({ target: b, type: 'click', timeStamp: 0 }, { actionType: 'click' }) }; })).s;
const icons = Object.fromEntries(await Promise.all(Object.keys(ICONS).map(async (k) => [k, await pressIcon(k)])));
const changed = (s, f) => ({ ...s, by_kind: JSON.stringify(f(JSON.parse(s.by_kind))) });
const only = (s) => ({ ...s, by_kind: JSON.stringify({ ...JSON.parse(s.by_kind), only: true }) });

// want: a text the found thing must hold, 'pass', or /what the failure says/.
const cases = [];
const it = (name, html, step, want, more = {}) => cases.push({ name, html, step, want, ...more });
const miami = shell(answer(MIAMI)), here1 = shell(answer(NY));
it('same data: the first card itself', here1, ny.open, NY[0]);
it('same hotels, other order: the one that was named, not the first', shell(answer([NY[2], NY[1], NY[0]])), ny.open, NY[0]);
it('other hotels: the first one', miami, ny.open, MIAMI[0]);
it('other hotels: the third one for a step on the third', miami, ny.third, MIAMI[2]);
it('one hotel only, step on the third: that one', shell(answer([MIAMI[0]])), ny.third, MIAMI[0]);
it('other hotels under a new banner and two boxes more', shell(`<div><section>${answer(MIAMI)}</section></div>`, { top: '<div><button>Accept</button><p>News</p></div>' }), ny.open, MIAMI[0]);
it('starts with "Open details for": holds for any hotel', miami, ny.starts, 'pass');
it('contains "Open details for": holds for any hotel', miami, ny.contains, 'pass');
it('is enabled: holds for any hotel', miami, ny.enabled, 'pass');
it('is shown: holds for any hotel', miami, ny.shown, 'pass');
it('a press on the words in the button, other hotels: the words in the first button', miami, ny.words, MIAMI[0]);
it('a press on the words in the button, same hotels in another order: the named one', shell(answer([NY[2], NY[1], NY[0]])), ny.words, NY[0]);
it('the words in the button are shown, other hotel', miami, ny.wordsShown, 'pass');
it('MUST FAIL: the words in the button are shown, no hotels at all', shell('<div class="answer"><p>Sorry, nothing found</p></div>'), ny.wordsShown, /nor anything else of its kind/);
it('Favorite is shown: holds on another card', miami, ny.favorite, 'pass');
it('View rates of another hotel', miami, ny.rates, 'View rates');
it('the title of the panel, other hotel', miami, ny.title, 'pass', { open: true });
it('the title says something, other hotel', miami, ny.titleSays, 'pass', { open: true });
const PARIS = ['Paris Harborview Opera', 'Nova Paris Bastille'], ROME = ['Rome Harborview Grand Hotel', 'Nova Rome'];
it('two answers on the page, recorded on the newest: the newest', shell(answer(PARIS) + answer(ROME)), two.newest, ROME[1]);
it('one answer when recorded, two now: the newest', shell(answer(PARIS) + answer(ROME)), ny.newest, ROME[1]);
it('the first of two answers while the second is being written: waits for the second', shell(answer(PARIS)), two.newest, ROME[1], { later: [[7000, answer(PARIS) + answer(ROME)]] });
it('same desk, other price, other row: the desk', here1.replace('<tr><td>Oak desk</td><td>$120</td><td><button>Delete</button></td></tr>', '').replace('</tbody>', '<tr><td>Oak desk</td><td>$133</td><td><button>Delete</button></td></tr></tbody>'), ny.pointPrice, '$133');
it('an answer that takes 7 seconds, other hotels', shell('<p class="wait">Thinking</p>'), ny.open, MIAMI[0], { later: [[7000, answer(MIAMI)]] });
it('the old list stays 3 seconds, then the named one comes', shell(answer(MIAMI)), ny.open, NY[0], { later: [[3000, answer(NY)]] });
it('the answer is written card by card, the named one last', shell(answer([])), ny.open, NY[0], { later: [[800, answer([NY[1]])], [2800, answer([NY[1], NY[2]])], [5000, answer([NY[1], NY[2], NY[0]])]] });
it('MUST FAIL: no hotels at all', shell('<div class="answer"><p>Sorry, nothing found</p></div>'), ny.open, /neither .The Lindenhof.* nor anything else of its kind/);
it('MUST FAIL: labels that no longer start with it', shell(answer(MIAMI, { label: 'See' })), ny.starts, /it is .See Grand Harborview Miami/);
it('MUST FAIL: is shown, when no card has such a button', shell(answer(MIAMI, { label: 'See' })), ny.shown, /nor anything else of its kind/);
it('MUST FAIL: the button is disabled', shell(answer(MIAMI, { off: true })), ny.enabled, /cannot be clicked/);
it('MUST FAIL: reads "The Lindenhof" on another hotel', miami, ny.titleReads, /Grand Harborview Miami/, { open: true });
it('MUST FAIL: label equals the Lindenhof\'s on another hotel', miami, ny.exactly, /Grand Harborview Miami/);
it('MUST FAIL: tied to this one', miami, only(ny.shown), /Not found.*only about that one/);
it('MUST FAIL: a click tied to this one', miami, only(ny.open), /Not found.*only about that one/);
it('Remove, and the hotel is third now: that one', shell(answer([NY[1], NY[2], NY[0]])), ny.remove, 'Remove ' + NY[0]);
it('MUST FAIL: Remove, and the hotel is not there', miami, ny.remove, /Not found.*only about that one/);
it('MUST FAIL: Delete in the row of a desk that is gone, and another one costs the same', shell(answer(NY)).replace('<td>Oak desk</td>', '<td>Pine desk</td>'), ny.deleteDesk, /Not found.*Oak desk.*only about that one/);
it('MUST FAIL: Delete in the row of a desk that is gone', shell(answer(NY)).replace(/<tr><td>Oak desk.*?<\/tr>/, ''), ny.deleteDesk, /Not found.*Oak desk.*only about that one/);
it('no kind for a menu entry', here1, ny.menu, 'no kind'); it('no kind for "next page"', here1, ny.next, 'no kind'); it('no kind for Send message', here1, ny.send, 'no kind');
it('no kind for "is not shown"', here1, ny.gone, 'no kind'); it('"is hidden" is about that one', miami, ny.hidden, /Not found/);

for (const [k, what] of [['bare', 'a bare icon'], ['coded', 'an icon only the code calls trash'], ['inside', 'an icon in a button that says "More"'], ['box', 'an icon in a box called removeItem']]) {
  it(`MUST FAIL: ${what}, other files: no other one is taken`, files(OTHERS, ICONS[k]), icons[k], /Not found/);
  it(`${what}, same files in another order: its own`, files([FILES[1], FILES[2], FILES[0]], (n) => ICONS[k](n).replace(/<(button|div)/, `<$1 aria-label="${n === FILES[1] ? 'THIS' : 'another'}"`)), icons[k], k === 'inside' || k === 'bare' || k === 'coded' ? 'THIS' : 'pass');
}
it('Open file, other files: the second one', files(OTHERS, ICONS.plain), icons.plain, 'Open file');
it('an icon that is a link to a page, other files', files(OTHERS, ICONS.link), icons.link, 'pass');
it('MUST FAIL: Open file, and "Remove" stands in its place now', files(OTHERS, () => '<button class="see">Remove</button>'), icons.plain, /nor anything else of its kind|Not found/);
it('MUST FAIL: Remove, done only if shown, and another hotel is there', miami, { ...ny.remove, only_if_shown: true }, /Not found.*only about that one/);
it('MUST FAIL: tied, and no selector says to which: another file', files(OTHERS, ICONS.bare), changed(icons.bare, k => ({ ...k, names: [] })), /Not found.*only about that one/);
it('tied, and no selector says to which: found by the name of its item', files([FILES[2], FILES[1]], ICONS.bare), changed(icons.bare, k => ({ ...k, names: [] })), 'pass');
it('MUST FAIL: tied, and nothing says to which', files(FILES, ICONS.bare), changed(icons.bare, k => ({ ...k, names: [], item: null, name: null })), /Not found.*nothing in it says which/);
it('MUST FAIL: tied, then pointed at something that is not there', files(FILES, ICONS.bare), { ...icons.bare, locator_value_1: '#not-there' }, /Not found/);

const engine = { 'assert-element-visible': assertElementVisible, 'assert-element-has': assertElementHas };
async function desktop(page, step) {
  if (engine[step.action_type]) { const r = await engine[step.action_type](page, step); return r.locatorLog?.byKind?.found || 'pass'; }
  const f = await findElement(page, step, { timeoutMs: 10000 });
  return f.handle.evaluate(e => `${e.getAttribute('aria-label') || ''} ${e.textContent}`);
}
async function run(c) {
  if (c.want === 'no kind') return c.step.by_kind ? `has a kind: ${c.step.by_kind.slice(0, 160)}` : null;
  const page = await (await browser.newContext()).newPage(), t0 = Date.now();
  try {
    await page.setContent(c.html);
    if (c.open) await page.locator('[aria-label^="Open details"]').first().click();
    if (c.later) await page.evaluate((l) => l.forEach(([ms, html]) => setTimeout(() => { document.getElementById('chat').innerHTML = html; }, ms)), c.later);
    const got = await desktop(page, c.step).then(v => ({ v }), e => ({ e: e.message }));
    c.ms = Date.now() - t0;
    if (c.want instanceof RegExp) return got.e == null ? `passed (${got.v})` : c.want.test(got.e) ? null : `failed, but said: ${got.e}`;
    if (got.e != null) return `failed: ${got.e}`;
    return c.want === 'pass' || got.v.includes(c.want) ? null : `took: ${got.v}`;
  } finally { await page.context().close(); }
}
// The same in Chrome's own engine: what it finds, or that it finds nothing.
async function chrome(c) {
  if (typeof c.want === 'string' && /^no/.test(c.want)) return null;
  const page = await (await browser.newContext()).newPage();
  try {
    await page.setContent(c.html); await page.addScriptTag({ content: lib });
    if (c.open) await page.locator('[aria-label^="Open details"]').first().click();
    if (c.later) await page.evaluate((l) => l.forEach(([ms, html]) => setTimeout(() => { document.getElementById('chat').innerHTML = html; }, ms)), c.later);
    const got = await page.evaluate((s) => window.R.findElement(s, 10000).then(r => ({ v: `${r.el.getAttribute('aria-label') || ''} ${r.el.textContent}`, k: r.locatorLog.byKind?.found }), e => ({ e: e.message })), c.step);
    if (c.want instanceof RegExp) return /kind|Not found/.test(String(c.want)) ? (got.e ? null : `Chrome found: ${got.v}`) : got.e ? `Chrome found nothing: ${got.e}` : null;
    if (got.e) return `Chrome: ${got.e}`;
    return c.want === 'pass' || got.v.includes(c.want) ? null : `Chrome took: ${got.v}`;
  } finally { await page.context().close(); }
}
const queue = [...cases];
await Promise.all(Array.from({ length: 9 }, async () => { for (let c; (c = queue.shift());) { const [a, b] = await Promise.all([run(c), chrome(c)].map(p => p.catch(e => `broke: ${e.message}`))); c.bad = [a, b].filter(Boolean).join(' / ') || null; results.push(c); } }));
await browser.close();
let failed = 0;
for (const c of cases) { if (c.bad) failed++; console.log(`${c.bad ? 'FAIL' : 'PASS'}  ${c.name}${c.ms ? ` (${(c.ms / 1000).toFixed(1)} s)` : ''}${c.bad ? ` :: ${c.bad.slice(0, 400)}` : ''}`); }
console.log(`${cases.length - failed} of ${cases.length}`);
if (process.env.SHOW) for (const k of process.env.SHOW.split(',')) console.log(k, JSON.stringify(JSON.parse(ny[k]?.by_kind || 'null'), null, 1), Object.entries(ny[k] || {}).filter(([x]) => /^loc/.test(x)).map(x => x[1]));
process.exit(failed ? 1 : 0);

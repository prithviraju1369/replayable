import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problemOfStep, problemsOfSteps, problemOfBlocks, renumbered } from './stepShape.js';
import { unrollBlocks } from './stepBlocks.js';
import { KNOWN } from './stepVersions.js';

const step = (action_type, extra = {}) => ({ action_type, ...extra });
const el = { locator_value_1: '#a' };

test('a step the recorder or the test page makes has nothing to say about it', () => {
  const good = [
    step('navigate', { url: 'https://shop.example.com/' }), step('click', el), step('fill', { ...el, value: '' }), step('select', { ...el, value: 'x' }), step('check', { ...el, value: 'true' }),
    step('press', { value: 'Enter' }), step('wait', { value: '2000' }), step('wait', {}), step('scroll', { value: '{"x":0,"y":10}' }), step('wait-for-url', { value: '/orders/*' }), step('storage-snapshot', {}),
    step('assert-element-visible', el), step('assert-element-not-visible', el), step('assert-text-visible', { value: 'Hi' }), step('assert-url-contains', { value: '/x' }),
    step('assert-element-has', { ...el, value: JSON.stringify({ target: 'x', rules: [{ kind: 'text', op: 'equals', value: 'a' }] }) }),
    step('assert-list', { ...el, value: JSON.stringify({ items: { selector: ':scope > li' }, rules: [{ kind: 'sorted', by: 'text', direction: 'asc' }] }) }),
    step('assert-list', { value: JSON.stringify({ each: [{ label: 'a', locators: ['#a'] }], rules: [] }) }),
    step('assert-page', { value: JSON.stringify({ what: 'title', op: 'equals', value: 'Shop' }) }), step('assert-accessible', {}), step('assert-looks-same', { value: '{}' }), step('download', {}),
    step('assert-network-request', { value: JSON.stringify({ urlPattern: '/api/*' }) }), step('remember', { ...el, value: JSON.stringify({ name: 'TOTAL', from: 'text' }) }),
    step('dialog', { value: JSON.stringify({ type: 'confirm', accepted: true }) }), step('upload', { ...el, value: JSON.stringify({ files: [{ name: 'a.pdf' }] }) }), step('switch-tab', { value: JSON.stringify({ to_tab_index: 1, tab_ordinal: 1 }) }),
    step('api-call', { value: JSON.stringify({ url: '/api/x' }) }), step('run-test', { value: JSON.stringify({ sessionId: '3f1c2a9e-0000-4000-8000-000000000001', title: 'Sign in' }) }), step('visual-check', {}), step('spacing-check', {}),
    { actionType: 'click', locatorValue1: '#camel' },
  ];
  for (const s of good) assert.equal(problemOfStep(s), null, JSON.stringify(s));
});

test('what cannot run is said in words', () => {
  const bad = [
    [step('make-coffee'), /do not exist/], [{}, /does not say what to do/], ['x', /not a step/], [step('click'), /which element/], [step('navigate', {}), /which address/],
    [step('assert-element-has', { ...el, value: 'not json' }), /cannot be read/], [step('assert-element-has', { ...el, value: '[]' }), /cannot be read/], [step('assert-element-has', { ...el, value: '{"rules":[]}' }), /no rules/],
    [step('assert-element-has', { ...el, value: '{"rules":[{"kind":"smell"}]}' }), /does not know/], [step('assert-list', { ...el, value: '{"items":{},"rules":[]}' }), /which items/], [step('assert-list', { value: '{"items":{"selector":"li"},"rules":[]}' }), /which element/],
    [step('assert-page', { value: '{"what":"colour"}' }), /address or title/], [step('assert-network-request', { value: '/api/login' }), /cannot be read/], [step('press', {}), /which key/], [step('wait', { value: 'soon' }), /how long/],
    [step('remember', { ...el, value: '{"name":"lower"}' }), /name/], [step('dialog', { value: '{}' }), /dialog/], [step('upload', { ...el, value: '{"files":[]}' }), /no file/], [step('run-test', { value: '{"sessionId":"1"}' }), /which test/], [step('condition', { value: '{}' }), /only in a run/],
  ];
  for (const [s, re] of bad) assert.match(String(problemOfStep(s)), re, JSON.stringify(s));
});

test('no kind an engine runs is refused for its kind', () => {
  for (const kind of KNOWN) if (kind !== 'condition') assert.doesNotMatch(String(problemOfStep(step(kind, { ...el, url: 'https://x.test/', value: 'x' }))), /do not exist/, kind);
});

test('a step found by the code\'s own locator names its element', () => {
  assert.equal(problemOfStep(step('click', { code: { locator: { role: 'button', name: 'Save' } } })), null);
});

test('a list says which step, and a block that does not close', () => {
  const p = problemsOfSteps([step('click', el), step('click'), step('block-start', { value: '{"kind":"repeat","times":2}' }), step('click', el)]);
  assert.deepEqual(p.map(x => x.step), [2, null]);
  assert.match(p[1].problem, /never ends/);
  assert.equal(problemsOfSteps(Array.from({ length: 3001 }, () => step('click', el))).at(-1).step, null);
  assert.deepEqual(problemsOfSteps([step('block-start', { value: '{"kind":"repeat","times":2}' }), step('click', el), step('block-end')]), []);
});

test('steps are numbered 1..N in the file\'s order, and a network check follows its step', () => {
  const check = { action_type: 'assert-network-request', sequence: 9, value: JSON.stringify({ urlPattern: '/a', anchorStep: 7 }) };
  const out = renumbered([check, { ...step('click', el), sequence: 7 }, { ...step('navigate', { url: 'x' }), sequence: 2 }]);
  assert.deepEqual(out.map(a => [a.sequence, a.action_type]), [[1, 'navigate'], [2, 'click'], [3, 'assert-network-request']]);
  assert.equal(JSON.parse(out[2].value).anchorStep, 2);
  // Two of the same number keep their order; a step without one puts the list in its own order.
  assert.deepEqual(renumbered([{ ...step('click', el), sequence: 1, n: 'a' }, { ...step('click', el), sequence: 1, n: 'b' }, { ...step('click', el), sequence: 7, n: 'c' }]).map(a => [a.sequence, a.n]), [[1, 'a'], [2, 'b'], [3, 'c']]);
  assert.deepEqual(renumbered([{ ...step('click', el), sequence: 5, n: 'a' }, { ...step('click', el), n: 'b' }]).map(a => [a.sequence, a.n]), [[1, 'a'], [2, 'b']]);
  assert.deepEqual(renumbered(null), []);
});

test('blocks are judged by counting, and say what a run would refuse with', () => {
  const start = (spec, extra = {}) => step('block-start', { value: JSON.stringify(spec), ...extra });
  const rep = (times) => start({ kind: 'repeat', times }), end = step('block-end'), c = step('click', el);
  const lists = [
    [rep(2), c, end], [rep(2), rep(3), c, end, c, end], [rep(2), c], [c, end], [rep(2), end], [rep(0), c, end], [rep(51), c, end], [start({ kind: 'if', when: 'shown' }, el), c, end], [start({ kind: 'if', when: 'shown' }), c, end],
    [start({ kind: 'while', when: 'text', text: 'More', max: 5 }), c, end], [start({ kind: 'if', when: 'text' }), c, end], [rep(1), rep(1), rep(1), rep(1), c, end, end, end, end], [rep(50), rep(50), rep(50), c, end, end, end], [rep(50), ...Array(60).fill(c), end], [rep(50), ...Array(61).fill(c), end], [start({ kind: 'nope' }), c, end], [step('block-start', { value: 'x' }), c, end],
  ];
  for (const list of lists) {
    const numbered = list.map((a, i) => ({ ...a, sequence: i + 1 }));
    let said = null;
    try { unrollBlocks(numbered); } catch (err) { said = err.message; }
    const here = problemOfBlocks(numbered);
    assert.equal(here === null, said === null, `${JSON.stringify(list.map(a => a.value || a.action_type)).slice(0, 120)}: ${here} / ${said}`);
    if (said) assert.equal(here.toLowerCase(), said.toLowerCase());
  }
  // A file's worth of the worst case is judged at once.
  const worst = [rep(50), rep(50), rep(50), ...Array(2900).fill(c), end, end, end];
  const t = Date.now(); for (let i = 0; i < 200; i++) problemOfBlocks(worst); assert.ok(Date.now() - t < 2000);
});

test('a check of a tag in the page\'s code: what it must say', () => {
  const of = (s) => problemOfStep({ action_type: 'assert-page', value: JSON.stringify({ what: 'tag', ...s }) });
  for (const good of [{ tag: 'script', read: 'src', op: 'notContains', value: 'gtm.js' }, { tag: 'meta', which: 'robots', op: 'absent' }, { tag: 'script', read: ':text', op: 'contains', value: 'Hotel' }, { tag: 'script', read: 'async', op: 'exists' }]) assert.equal(of(good), null, JSON.stringify(good));
  assert.match(of({ op: 'present' }), /which tag/); assert.match(of({ tag: 'script', op: 'contains', value: 'x' }), /what of the tag/);
  assert.match(of({ tag: 'script', read: 'src', op: 'contains' }), /what the tag should have/); assert.match(of({ tag: 'script', which: 'x', op: 'present' }), /only a meta or a link/);
});

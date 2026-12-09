import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileSteps, compileFile, habitsOf, targetWords, namesOf, checksIn, stepsFingerprint, fingerprint } from './compile.js';
import { problemsOf, stable } from './format.js';
import { problemsOfSteps } from '../stepShape.js';
import { written, toCss, toXPath, cssToXPath } from './written.js';

const L = { css: '#a' };
const play = habitsOf('playwright'), sel = habitsOf('selenium');
const rows = (steps, opt = {}) => compileSteps([].concat(steps), { habits: play, ...opt });
const one = (step, opt) => { const r = rows(step, opt); assert.deepEqual(r.lost, []); return r.rows[0]; };
const v = (step, opt) => JSON.parse(one(step, opt).value);
const rule = (step, opt) => v(step, opt).rules[0];

test('every step becomes the one that does the same', () => {
  const t = (step) => { const r = one(step); return [r.action_type, r.url ?? r.value]; };
  assert.deepEqual(t({ open: 'https://x.test/a' }), ['navigate', 'https://x.test/a']);
  assert.equal(one({ open: 'https://x.test/a' }).value, 'fresh', 'the code\'s goto loads the page even when it is open');
  for (const k of ['reload', 'back', 'forward']) assert.deepEqual(t({ [k]: true }), ['history', k]);
  for (const [k, a] of [['click', 'click'], ['doubleClick', 'dblclick'], ['rightClick', 'rightclick'], ['hover', 'hover']]) assert.deepEqual(t({ [k]: L }), [a, null]);
  assert.deepEqual(t({ type: 'a', into: L }), ['fill', 'a']); assert.deepEqual(t({ choose: 'Blue', from: L }), ['select', 'Blue']);
  assert.deepEqual(t({ tick: L }), ['check', 'true']); assert.deepEqual(t({ untick: L }), ['check', 'false']);
  assert.deepEqual(t({ press: 'Enter' }), ['press', 'Enter']); assert.equal(one({ press: 'Enter' }).code, null); assert.ok(one({ press: 'Enter', on: L }).code.locator);
  assert.deepEqual(v({ upload: ['fixtures/a b.pdf'], into: L }), { files: [{ name: 'a b.pdf', type: '', size: null }] });
  assert.deepEqual(one({ drag: L, to: { css: '#b' } }).code.to, { css: '#b' });
  assert.deepEqual(v({ scroll: 'bottom' }), { x: 0, y: 10000000 }); assert.deepEqual(v({ scroll: { y: 40 }, in: L }), { left: 0, top: 40 });
  assert.deepEqual(t({ waitForAddress: '/orders/*' }), ['wait-for-url', '/orders/*']);
  assert.deepEqual(v({ dialog: 'accept', kind: 'prompt', enter: 'Maya' }), { type: 'prompt', accepted: true, promptText: 'Maya' }); assert.deepEqual(v({ dialog: 'dismiss', says: 'Sure?' }), { type: 'any', accepted: false, says: 'Sure?' });
  assert.deepEqual(v({ switchTab: 1 }), { tab_ordinal: 1 }); assert.deepEqual(v({ closeTab: 1 }), { tab_ordinal: 1, if_open: true });
  assert.deepEqual(t({ pause: 500, note: 'x' }), ['wait', '500']); assert.deepEqual(t({ goOffline: true }), ['set-offline', 'on']); assert.deepEqual(t({ goOnline: true }), ['set-offline', 'off']);
  assert.deepEqual(v({ answer: { address: '**/api/x', method: 'get', status: 500, body: { a: 1 }, times: 1, delayMs: 10 } }), { urlPattern: '**/api/x', glob: 'code', method: 'GET', answer: 'respond', status: 500, body: '{"a":1}', delayMs: 10, times: 1 });
  assert.equal(v({ failRequests: { address: '/x' } }).answer, 'fail'); assert.equal(v({ stopAnswering: { address: '/x' } }).answer, 'off');
  assert.deepEqual(v({ call: { method: 'post', url: 'https://x.test/o', body: { a: 1 }, headers: { n: 1 }, signedIn: true }, status: 201, answer: [{ at: '$.id', present: true }, { header: 'x', is: 1 }], remember: [{ name: 'ID', at: '$.id' }, { name: 'H', header: 'x' }] }),
    { method: 'POST', url: 'https://x.test/o', headers: { n: '1' }, body: '{"a":1}', as: 'browser', checks: [{ field: 'status', op: 'equals', value: '201' }, { field: 'responseBody', path: '$.id', op: 'exists' }, { field: 'responseHeader', name: 'x', op: 'equals', value: '1' }], remember: [{ name: 'ID', field: 'responseBody', path: '$.id' }, { name: 'H', field: 'responseHeader', headerName: 'x' }] });
  assert.deepEqual(v({ call: { url: '/x' } }).checks, [{ field: 'status', op: 'lt', value: '400', warnOnly: true }], 'the code looks at nothing: a wrong answer is said and fails nothing');
  assert.deepEqual(v({ database: { connection: '{{DB}}', query: 'q' }, rows: { is: 1 }, cells: [{ column: 'a', contains: 'b' }], remember: [{ name: 'A', column: 'a' }] }), { connection: '{{DB}}', query: 'q', write: false, checks: [{ kind: 'rows', op: 'equals', value: 1 }, { kind: 'cell', column: 'a', row: 1, op: 'contains', value: 'b', matchCase: true }], remember: [{ name: 'A', column: 'a', row: 1 }] });
  assert.equal(one({ click: L, optional: true }).only_if_shown, true);
});

test('every check becomes one that is as strict', () => {
  assert.equal(one({ check: 'shown', on: L }).action_type, 'assert-element-visible');
  for (const [c, name] of [['enabled', 'enabled'], ['disabled', 'disabled'], ['ticked', 'checked'], ['notTicked', 'unchecked'], ['focused', 'focused'], ['notFocused', 'notFocused']]) assert.deepEqual(rule({ check: c, on: L }), { kind: 'state', name });
  assert.deepEqual(rule({ check: 'text', on: L, is: 'a' }), { kind: 'text', op: 'equals', value: 'a', of: 'content' });
  assert.deepEqual(rule({ check: 'text', on: L, is: 'a', read: 'shown' }), { kind: 'text', op: 'equals', value: 'a' });
  assert.deepEqual(rule({ check: 'text', on: L, is: 'a' }, { habits: sel }), { kind: 'text', op: 'equals', value: 'a' });
  assert.deepEqual(rule({ check: 'text', on: L, is: 'a', read: 'held' }, { habits: sel }), { kind: 'text', op: 'equals', value: 'a', of: 'content' });
  assert.deepEqual(rule({ check: 'text', on: L, contains: 'a', read: 'shown' }), { kind: 'text', op: 'contains', value: 'a', matchCase: true });
  for (const [k, op] of [['isNot', 'notEquals'], ['notContains', 'notContains'], ['matches', 'matches'], ['equalsNumber', 'numEquals'], ['moreThan', 'gt'], ['atLeast', 'gte'], ['lessThan', 'lt'], ['atMost', 'lte']]) assert.equal(rule({ check: 'text', on: L, [k]: '5' }).op, op, k);
  assert.equal(rule({ check: 'text', on: L, empty: true }).op, 'empty'); assert.equal(rule({ check: 'text', on: L, empty: false }).op, 'notEmpty'); assert.equal(rule({ check: 'text', on: L, is: '' }).op, 'empty'); assert.equal(rule({ check: 'text', on: L, isNot: '' }).op, 'notEmpty');
  assert.deepEqual(rule({ check: 'value', on: L, is: 'a' }), { kind: 'value', op: 'equals', value: 'a', of: 'raw' });
  assert.deepEqual(rule({ check: 'attribute', on: L, name: 'href', is: '/a' }), { kind: 'attribute', name: 'href', op: 'equals', value: '/a' });
  assert.deepEqual(rule({ check: 'attribute', on: L, name: 'href', contains: '/a' }, { habits: sel }), { kind: 'attribute', name: 'href', op: 'contains', value: '/a', of: 'resolved' });
  assert.deepEqual(rule({ check: 'attribute', on: L, name: 'disabled', is: 'true' }, { habits: sel }), { kind: 'attribute', name: 'disabled', op: 'exists' });
  assert.deepEqual(rule({ check: 'attribute', on: L, name: 'disabled', is: 'true' }), { kind: 'attribute', name: 'disabled', op: 'equals', value: 'true' });
  assert.deepEqual(rule({ check: 'attribute', on: L, name: 'value', is: 'x' }, { habits: sel }), { kind: 'value', op: 'equals', value: 'x', of: 'raw' });
  assert.deepEqual(rule({ check: 'attribute', on: L, name: 'textContent', contains: 'x' }), { kind: 'text', op: 'contains', value: 'x', matchCase: true, of: 'content' });
  assert.deepEqual(rule({ check: 'attribute', on: L, name: 'hidden', present: false }), { kind: 'attribute', name: 'hidden', op: 'notExists' });
  assert.deepEqual(rule({ check: 'class', on: L, name: ' open ', present: false }), { kind: 'class', name: 'open', present: false }); assert.deepEqual(rule({ check: 'style', on: L, name: 'color', is: 'red' }), { kind: 'style', name: 'color', value: 'red' });
  assert.deepEqual(rule({ check: 'count', on: { css: '.card' }, is: 3 }), { kind: 'count', selector: '.card', code: { css: '.card' }, op: 'equals', value: 3 });
  assert.deepEqual(rule({ check: 'count', on: { role: 'row' }, atLeast: '3' }), { kind: 'count', code: { role: 'row' }, op: 'gte', value: 3 });
  assert.equal(one({ check: 'count', on: { role: 'row' }, is: 0 }).locator_value_1, 'body');
  assert.deepEqual(v({ check: 'address', is: 'https://x.test/' }), { what: 'address', op: 'equals', value: 'https://x.test/' }); assert.deepEqual(v({ check: 'title', contains: 'x' }), { what: 'title', op: 'contains', value: 'x', matchCase: true }); assert.deepEqual(v({ check: 'title', is: '' }), { what: 'title', op: 'matches', value: '^$' });
  assert.deepEqual([one({ check: 'notShown', on: L }).code.within, one({ check: 'textNotOnPage', text: 'a' }).code.within, one({ check: 'textNotOnPage', text: 'a', within: 30000 }).code.within], [10000, 10000, 30000]);
  assert.deepEqual([one({ check: 'textOnPage', text: 'a' }).action_type, one({ check: 'textNotOnPage', text: 'a' }).action_type], ['assert-text-visible', 'assert-text-not-visible']);
  assert.deepEqual(v({ check: 'list', items: { css: 'li' }, of: '.n', sorted: 'descending', by: 'number', count: { is: 2 }, every: { contains: 'x' } }), { target: '“li”'.replace('“li”', 'li'), items: { selector: 'li', code: { css: 'li' } }, part: { selector: '.n' }, read: { content: true }, rules: [{ kind: 'sorted', by: 'number', direction: 'desc' }, { kind: 'every', op: 'contains', value: 'x', matchCase: true }, { kind: 'count', op: 'equals', value: 2 }] });
  assert.deepEqual(v({ check: 'list', items: { css: 'img' }, read: 'attribute:src', same: true }, { habits: sel }).read, { attribute: 'src', resolved: true });
  assert.deepEqual(v({ check: 'list', items: { css: 'li' }, read: 'shown', unique: true, exactly: [1, 'b'] }).rules, [{ kind: 'unique' }, { kind: 'exact', values: ['1', 'b'] }]);
  assert.deepEqual(v({ check: 'request', method: 'post', address: '/api/o', status: 201, answer: [{ at: '$.t', is: 42 }, { at: '$.l', count: 2 }, { at: '$.m', matches: '^a' }], sent: [{ at: '$.q', isNot: null }], times: 1, remember: [{ name: 'R', at: '$.id' }] }),
    { urlPattern: '/api/o', glob: 'code', answered: true, method: 'POST', checks: [{ field: 'status', op: 'equals', value: '201' }, { field: 'responseBody', path: '$.t', op: 'equals', value: '42' }, { field: 'responseBody', path: '$.l', op: 'lengthEquals', value: '2' }, { field: 'responseBody', path: '$.m', op: 'regex', value: '^a' }, { field: 'requestBody', path: '$.q', op: 'notEquals', value: 'null' }], expectedCalls: { op: 'equals', value: 1 }, remember: [{ name: 'R', field: 'responseBody', path: '$.id' }] });
  assert.deepEqual(v({ check: 'download', name: { matches: '\\.csv$' }, notEmpty: true, contains: 'Total' }).rules, [{ kind: 'name', op: 'matches', value: '\\.csv$', matchCase: true }, { kind: 'size', op: 'notEmpty' }, { kind: 'text', op: 'contains', value: 'Total', matchCase: true }]);
  assert.deepEqual(v({ check: 'accessible' }), { standard: 'wcag21aa', failOn: 'serious' }); assert.equal(v({ check: 'looksSame', on: { role: 'dialog', name: 'Pay' } }).target, 'dialog “Pay”');
  // All of them are steps the platform takes.
  const all = [{ check: 'shown', on: L }, { check: 'notShown', on: L }, { check: 'count', on: { role: 'row' }, is: 1 }, { check: 'list', items: { role: 'row' }, unique: true }, { click: L }, { remember: 'A', on: L }, { dialog: 'accept' }, { ifShown: L, steps: [{ click: L }] }, { check: 'request', address: '/x' }, { drag: L, to: L }, { scroll: 'top' }, { call: { url: '/x' } }, { upload: ['a'], into: L }, { check: 'looksSame' }, { check: 'accessible' }, { check: 'download' }];
  assert.deepEqual(problemsOfSteps(rows(all).rows), []);
});

test('a scan that leaves parts out, a picture of the whole page or with a share that may differ: in the value only when the file says it', () => {
  // As every file brought over until now compiled them: the same text, so no test is "changed".
  assert.equal(one({ check: 'looksSame' }).value, '{"target":"","ignore":[],"strictness":"normal"}');
  assert.equal(one({ check: 'looksSame', on: L, ignore: ['.clock'] }).value, '{"target":"“a”","ignore":[".clock"],"strictness":"normal"}');
  assert.equal(one({ check: 'accessible', failOn: 'critical' }).value, '{"standard":"wcag21aa","failOn":"critical"}');
  assert.deepEqual(v({ check: 'looksSame', whole: true, ignore: ['.clock'], mayDiffer: { share: 0.02 } }), { target: '', ignore: ['.clock'], strictness: 'normal', whole: true, mayDiffer: { share: 0.02 } });
  assert.deepEqual(v({ check: 'looksSame', on: L, mayDiffer: { share: 0 } }).mayDiffer, { share: 0 });
  assert.deepEqual(v({ check: 'accessible', on: { css: 'body' }, ignore: [' iframe ', '[data-testid="sort-filter"]'], failOn: 'critical' }), { standard: 'wcag21aa', failOn: 'critical', target: 'body', ignore: ['iframe', '[data-testid="sort-filter"]'] });
  // Nobody's habit: a Selenium file and a Playwright file say the same.
  assert.equal(one({ check: 'looksSame', mayDiffer: { share: 0.02 } }, { habits: sel }).value, one({ check: 'looksSame', mayDiffer: { share: 0.02 } }).value);
  assert.deepEqual(problemsOfSteps(rows([{ check: 'looksSame', whole: true, mayDiffer: { share: 0.02 } }, { check: 'accessible', ignore: ['iframe'] }]).rows), []);
});

test('typing presses keys where the framework does, and as the code says', () => {
  for (const [f, typed] of [['playwright', false], ['selenium', true], ['cypress', true], ['webdriverio', true], ['', true]]) assert.equal(one({ type: 'a', into: L }, { habits: habitsOf(f) }).typed, typed, f);
  assert.equal(one({ type: 'a', into: L, keys: true }).typed, true); assert.equal(one({ type: 'a', into: L, keys: false }, { habits: sel }).typed, false);
});

test('what is remembered is read as the framework reads it', () => {
  const r = (o, h = play) => { const { name, target, ...x } = v({ remember: 'A', on: L, ...o }, { habits: h }); return x; };
  assert.deepEqual(r({}), { from: 'content' }); assert.deepEqual(r({ read: 'shown' }), { from: 'text' }); assert.deepEqual(r({}, sel), { from: 'text' }); assert.deepEqual(r({ read: 'held' }, sel), { from: 'content' }); assert.deepEqual(r({ read: 'value' }), { from: 'raw' });
  assert.deepEqual(r({ read: 'attribute:data-id', part: '\\d+' }), { from: 'attribute', attribute: 'data-id', pattern: '\\d+' }); assert.deepEqual(r({ read: 'attribute:href' }, sel), { from: 'attribute', attribute: 'href', of: 'resolved' }); assert.deepEqual(r({ read: 'attribute:value' }, sel), { from: 'raw' });
});

test('a step keeps where it came from and how the code finds its element', () => {
  const c = one({ click: { role: 'button', name: 'Save' }, src: 'a.ts:1', note: 'why', within: 30000 }).code;
  assert.deepEqual({ ...c, key: null }, { locator: { role: 'button', name: 'Save' }, key: null, shown: 'button "Save"', words: 'Save', strict: true, src: ['a.ts:1'], note: 'why', within: 30000 });
  assert.equal(one({ click: { css: '#a' } }).code.own, '#a'); assert.equal(one({ click: { css: '#a' } }).locator_value_1, null, 'no selector before a run has seen the page');
  assert.equal(one({ click: { role: 'button' } }).code.own, undefined);
  const gone = one({ check: 'notShown', on: { css: '.error' } });
  assert.deepEqual([gone.code.always, gone.locator_value_1, gone.locator_type, gone.code.own], [true, '.error', 'css', undefined]);
  assert.equal(one({ check: 'notShown', on: { css: '.card', hasText: 'Mug' } }).locator_type, 'xpath'); assert.equal(one({ check: 'notShown', on: { text: 'Mug' } }).locator_value_1, null);
  assert.equal(one({ click: { text: '{{ORDER}}' } }).code.always, true); assert.equal(one({ drag: L, to: { text: '{{ORDER}}' } }).code.always, true); assert.equal(one({ check: 'notShown', on: { css: '#{{ORDER}}' } }).locator_value_1, null);
  assert.notEqual(one({ click: L }).code.key, one({ click: { css: '#b' } }).code.key); assert.equal(one({ click: L }).code.key, one({ hover: L }).code.key); assert.notEqual(one({ drag: L, to: L }).code.key, one({ click: L }).code.key);
  assert.equal(fingerprint({ a: 1, b: [2] }), fingerprint({ b: [2], a: 1 })); assert.equal(stable({ b: undefined, a: null }), '{"a":null}');
});

test('settings with a value are written in; secrets and unknown ones stay names', () => {
  const s = { BASE_URL: 'https://x.test/', USER: 'maya', N: 3 };
  assert.equal(one({ open: '{{BASE_URL}}/cart' }, { settings: s }).url, 'https://x.test/cart'); assert.equal(one({ open: '{{BASE_URL}}cart' }, { settings: s }).url, 'https://x.test/cart'); assert.equal(one({ open: '{{BASE_URL}}' }, { settings: s }).url, 'https://x.test/');
  assert.equal(one({ open: '{{BASE_URL}}/cart' }, { settings: { BASE_URL: 'https://x.test' } }).url, 'https://x.test/cart'); assert.equal(one({ open: '{{BASE_URL}}/cart' }).url, '{{BASE_URL}}/cart');
  assert.equal(one({ type: '{{ USER }} {{PASSWORD}} {{N}}', into: L }, { settings: s }).value, 'maya {{PASSWORD}} 3'); assert.deepEqual(one({ click: { text: '{{USER}}' } }, { settings: s }).code.locator, { text: 'maya' });
  assert.equal(one({ type: '{{constructor}}', into: L }, { settings: s }).value, '{{constructor}}');
});

test('conditions are blocks; a network check is about the step that caused it', () => {
  const r = rows([{ open: 'https://x.test/' }, { ifShown: L, steps: [{ click: L }, { check: 'request', address: '/a' }] }, { whileShown: L, max: 3, steps: [{ press: 'PageDown' }] }, { ifText: 'Cookies', steps: [{ ifNotShown: L, steps: [{ click: L }] }] }, { check: 'shown', on: L }, { check: 'noRequest', address: '/b' }]).rows;
  assert.deepEqual(r.map(x => x.action_type), ['navigate', 'block-start', 'click', 'assert-network-request', 'block-end', 'block-start', 'press', 'block-end', 'block-start', 'block-start', 'click', 'block-end', 'block-end', 'assert-element-visible', 'assert-network-not-called']);
  assert.deepEqual(r.filter(x => x.action_type === 'block-start').map(x => JSON.parse(x.value)), [{ kind: 'if', when: 'shown' }, { kind: 'while', when: 'shown', max: 3 }, { kind: 'if', when: 'text', text: 'Cookies' }, { kind: 'if', when: 'notShown' }]);
  assert.deepEqual([JSON.parse(r[3].value).anchorStep, JSON.parse(r[14].value).anchorStep], [3, 11]);
  const deep = rows({ ifShown: L, steps: [{ ifShown: L, steps: [{ ifShown: L, steps: [{ ifShown: L, steps: [{ check: 'shown', on: L, src: 'a:1' }] }] }] }] });
  assert.deepEqual(deep.rows, [], 'a block with nothing left in it is not there either'); assert.deepEqual(deep.lost, [{ what: 'check shown #a', src: ['a:1'], why: 'it is inside more than three conditions', check: true }]);
  assert.deepEqual(rows({ call: { method: 'OPTIONS', url: '/x' }, status: 200, src: 'a:2' }).lost, [{ what: 'call', src: ['a:2'], why: 'an API step cannot send OPTIONS', check: true }]);
});

test('the names a test needs before it starts', () => {
  const r = rows([{ type: '{{PASSWORD}}', into: L }, { remember: 'ORDER', on: { text: '{{WHO}}' } }, { click: { text: '{{ORDER}}' } }, { type: '{{UNIQUE_EMAIL}} {{TODAY_DMY}}', into: L }, { check: 'request', address: '/x', remember: [{ name: 'ID', at: '$.id' }] }, { open: 'https://x.test/{{ID}}' }, { drag: L, to: { css: '#{{SLOT}}' } }]).rows;
  assert.deepEqual(namesOf(r), { needs: ['PASSWORD', 'SLOT', 'WHO'], keeps: ['ID', 'ORDER'] });
});

test('a value a run makes up is not asked for; a setting of that name is', () => {
  const r = rows([{ choose: '{{RANDOM_NUMBER_1_TO_28}}', from: L }, { type: '{{RANDOM_LETTERS_3}} {{TODAY_MINUS_18_YEARS_AND_1_DAY_DMY}} {{UNIQUE_TEXT}}', into: L }]).rows;
  assert.deepEqual(namesOf(r).needs, []);
  assert.deepEqual(namesOf(r, { settings: ['RANDOM_NUMBER_1_TO_28', 'UNIQUE_TEXT'] }).needs, ['RANDOM_NUMBER_1_TO_28'], 'the file\'s own setting; an older name is never one');
  // Through the whole file: one without a value, or a secret, is the person's to give; one with a value is written in.
  const doc = (setting) => ({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [setting], notConverted: [], pieces: [],
    tests: [{ id: 'a', title: 'A', from: [{ file: 'a.ts', test: 'a' }], steps: [{ open: 'https://x.test/' }, { choose: '{{RANDOM_NUMBER_1_TO_28}}', from: L }, { type: '{{RANDOM_LETTERS_3}}', into: L }] }] });
  for (const s of [{ name: 'RANDOM_NUMBER_1_TO_28' }, { name: 'RANDOM_NUMBER_1_TO_28', secret: true }]) {
    assert.deepEqual(problemsOf(doc(s)), []);
    const out = compileFile(doc(s));
    assert.deepEqual([out.needs, out.tests[0].needs], [['RANDOM_NUMBER_1_TO_28'], ['RANDOM_NUMBER_1_TO_28']], JSON.stringify(s));
  }
  const given = compileFile(doc({ name: 'RANDOM_NUMBER_1_TO_28', value: '17' }), { settings: { RANDOM_NUMBER_1_TO_28: '17' } });
  assert.deepEqual([given.needs, given.tests[0].rows[1].value], [[], '17']);
});

const file = (over) => ({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [{ name: 'PASSWORD', secret: true }], notConverted: [], pieces: [
  { id: 'signIn', defaults: { user: 'maya' }, steps: [{ open: 'https://x.test/login' }, { type: '${user}', into: L }, { type: '{{PASSWORD}}', into: L }, { click: L }] }, { id: 'toCart', title: 'Put a shirt into the cart', steps: [{ use: 'signIn' }, { click: { css: '#shirt' } }] }, { id: 'small', steps: [{ open: 'https://x.test/' }, { click: L }] }, { id: 'middle', steps: [{ click: L }, { click: L }, { click: L }] },
], tests: [], ...over });
const t = (id, steps, over = {}) => ({ id, title: `Test ${id}`, from: [{ file: 'a.ts', test: id }], steps, ...over });

test('steps that several tests start with are in one place; what could not stand alone is not', () => {
  const doc = file({ tests: [t('a', [{ use: 'signIn' }, { check: 'shown', on: L }], { tags: ['@smoke'] }), t('b', [{ use: 'toCart' }, { check: 'count', on: L, is: 1 }]), t('c', [{ use: 'toCart' }, { use: 'middle' }, { check: 'notShown', on: L }]), t('d', [{ use: 'signIn', with: { user: 'ravi' } }, { use: 'middle' }]), t('e', [{ use: 'small' }, { check: 'shown', on: L }]), t('f', [{ use: 'small' }, { ifShown: L, steps: [{ use: 'signIn' }] }])] });
  assert.deepEqual(problemsOf(doc), []);
  const out = compileFile(doc);
  assert.deepEqual(out.shared.map(s => [s.title, s.rows.length, s.usedBy, s.needs, s.checks]), [['Sign in', 4, ['a', 'b', 'c'], ['PASSWORD'], 0]]);
  const of = (k) => out.tests.find(x => x.key === k);
  assert.deepEqual(of('a').rows.map(r => r.action_type), ['run-test', 'assert-element-visible']); assert.deepEqual(of('b').rows.map(r => r.action_type), ['run-test', 'click', 'assert-element-has']); assert.deepEqual(of('d').rows.map(r => r.action_type), ['navigate', 'fill', 'fill', 'click', 'click', 'click', 'click']);
  assert.deepEqual(of('a').rows.map(r => r.sequence), [1, 2]); assert.equal(of('a').rows[0].shared, out.shared[0].key); assert.deepEqual([of('a').needs, of('a').allNeeds, of('d').needs], [[], ['PASSWORD'], ['PASSWORD']]);
  assert.deepEqual(of('a').tags, ['smoke']); assert.deepEqual(out.needs, ['PASSWORD']); assert.deepEqual([of('a').checks, of('d').checks], [1, 0]);
  const apart = compileFile(doc, { share: false });
  assert.deepEqual([apart.shared.length, apart.tests[0].rows.length], [0, 5]);
  assert.deepEqual(apart.tests.map(x => x.rows.some(r => 'pieces' in r)), apart.tests.map(() => false));
  // The same piece given different things, each by two tests: two, told apart by what they are given.
  const two = compileFile(file({ tests: ['maya', 'maya', 'ravi', 'ravi'].map((user, i) => t(`t${i}`, [{ use: 'signIn', with: { user } }, { check: 'shown', on: L }])) }));
  assert.deepEqual(two.shared.map(s => s.title), ['Sign in (maya)', 'Sign in (ravi)']);
  // A value kept by a step before it: the piece cannot stand alone.
  const kept = compileFile(file({ pieces: [{ id: 'order', steps: [{ open: 'https://x.test/{{ID}}' }, { click: L }, { click: L }] }], tests: ['a', 'b'].map(k => t(k, [{ remember: 'ID', on: L }, { use: 'order' }])) }));
  assert.deepEqual(kept.shared, []);
  // The address opened just before, by the test or by a piece that does nothing else.
  for (const first of [{ open: 'https://x.test/' }, { use: 'open' }]) {
    const doc2 = file({ pieces: [{ id: 'open', steps: [{ open: 'https://x.test/' }] }, { id: 'middle', title: 'Sign in', steps: [{ click: L }, { click: L }] }], tests: ['a', 'b'].map(k => t(k, [first, { use: 'middle' }, { check: 'shown', on: L }])) });
    assert.deepEqual(compileFile(doc2).shared.map(s => [s.title, s.rows.length]), [['Sign in', 3]]);
  }
});

test('how often a failed run is tried again is the test\'s, not its steps\'', () => {
  const doc = file({ source: { framework: 'playwright', retries: 2 }, tests: [t('a', [{ use: 'signIn' }, { check: 'shown', on: L }], { retries: 0 }), t('b', [{ use: 'signIn' }, { check: 'shown', on: L }])] });
  const out = compileFile(doc);
  assert.deepEqual(out.tests.map(x => [x.key, x.retries]), [['a', 0], ['b', 2]]);
  assert.equal(out.shared.length, 1); assert.equal('retries' in out.shared[0], false, 'steps several tests share are tried again with the test that runs them');
  // Another number makes no other steps: an earlier run is not "Changed, not run yet" for it.
  const other = compileFile({ ...doc, source: { framework: 'playwright', retries: 3 } });
  assert.deepEqual(other.tests.map(x => stepsFingerprint(x.rows)), out.tests.map(x => stepsFingerprint(x.rows)));
  assert.deepEqual(compileFile(file({ tests: [t('a', [{ check: 'shown', on: L }])] })).tests.map(x => x.retries), [null]);
});

test('a test the code expects to fail: every step of it carries the known fault and still fails as any step, a guard stays one, and no other test changes', () => {
  // A piece that only a and b use; b is the one the code expects to fail.
  const tests = [t('a', [{ use: 'signIn' }, { check: 'shown', on: L }]), t('b', [{ use: 'signIn' }, { check: 'text', on: L, is: 'Z to A', src: 'a.ts:9' }, { check: 'title', is: 'Shop', guard: true }, { click: L }]), t('c', [{ use: 'small' }, { check: 'shown', on: L }])];
  const plain = compileFile(file({ tests }));
  const why = 'problem_user: the sort list does nothing';
  const doc = file({ tests: tests.map(x => (x.id === 'b' ? { ...x, expectedToFail: why } : x)) });
  assert.deepEqual(problemsOf(doc), []);
  const out = compileFile(doc);
  const of = (o, k) => o.tests.find(x => x.key === k);
  // The other tests, and the steps they share, are what they were: byte for byte.
  assert.equal(stable(of(out, 'a')), stable(of(plain, 'a'))); assert.equal(stable(of(out, 'c')), stable(of(plain, 'c')));
  assert.equal(stable(out.shared.map(({ usedBy, ...s }) => s)), stable(plain.shared.map(({ usedBy, ...s }) => s)));
  assert.deepEqual([plain.shared[0].usedBy, out.shared[0].usedBy], [['a', 'b'], ['a']], 'the marked test runs none of the shared steps');
  // The marked test has the shared steps written out, each with the known fault, and says why.
  const b = of(out, 'b');
  assert.deepEqual(b.rows.map(r => r.action_type), ['navigate', 'fill', 'fill', 'click', 'assert-element-has', 'assert-page', 'click']);
  assert.deepEqual([b.uses, b.rows.filter(r => r.shared).length], [[], 0]);
  // Not softened (no warn_only): a step that fails reports failed, and the run is judged by which ones did.
  assert.deepEqual(b.rows.map(r => r.warn_only), b.rows.map(() => false));
  assert.deepEqual(b.rows.map(r => r.known_fault ?? null), b.rows.map(r => (r.code?.guard ? null : { why, fromCode: true })), 'a guard still stops the run ("is this the staging site?"), and is no fault');
  assert.deepEqual(b.rows.map(r => 'expectedToFail' in (r.code || {})), b.rows.map(() => false), 'the code says nothing of it: the column does');
  assert.deepEqual(b.rows[4].code.src, ['a.ts:9'], 'what the step says of the code stays');
  assert.deepEqual(b.expectedToFail, { why });
  // With "mayPass", and on every row of a test with rows.
  const rowsDoc = file({ tests: [t('r', [{ open: 'https://x.test/${n}' }, { check: 'shown', on: L }], { title: 'Row ${n}', rows: [{ n: 1 }, { n: 2 }], expectedToFail: why, mayPass: true })] });
  assert.deepEqual(compileFile(rowsDoc).tests.map(x => x.rows.map(r => [r.warn_only, r.known_fault])), [1, 2].map(() => [[false, { why, mayPass: true, fromCode: true }], [false, { why, mayPass: true, fromCode: true }]]));
  // The mark is part of what the test is: a test that loses it (a person took it off), or whose reason changes, is changed.
  assert.notEqual(stepsFingerprint(b.rows), stepsFingerprint(b.rows.map(r => ({ ...r, known_fault: null }))));
  assert.notEqual(stepsFingerprint(b.rows), stepsFingerprint(b.rows.map(r => (r.known_fault ? { ...r, known_fault: { ...r.known_fault, why: 'another fault, said otherwise' } } : r))));
  // A step without one hashes as it always did (no hash stored before moves).
  assert.equal(stepsFingerprint(of(plain, 'a').rows), stepsFingerprint(of(plain, 'a').rows.map(r => ({ ...r, known_fault: null }))));
  assert.notEqual(stepsFingerprint(b.rows), stepsFingerprint(compileFile(file({ tests: tests.map(x => (x.id === 'b' ? { ...x, expectedToFail: why, mayPass: true } : x)) })).tests[1].rows));
  // Only marked tests use a piece: it is shared by nobody, and is no test of its own.
  assert.deepEqual(compileFile(file({ tests: tests.slice(0, 2).map(x => ({ ...x, expectedToFail: why })) })).shared, []);
});

test('what an imported test is does not change with what a run learns, and does with an edit', () => {
  const { rows: r } = rows([{ open: 'https://x.test/' }, { click: L }, { drag: L, to: { css: '#b' } }, { check: 'notShown', on: L }]);
  const before = stepsFingerprint(r);
  const taught = r.map((x, i) => (i === 1 || i === 2 ? { ...x, locator_value_1: '#a', locator_value_2: '//a', value: i === 2 ? '#b' : x.value, code: { ...x.code, learned: ['#a', '//a'] }, frame_chain: [{}], input_type: 'x' } : x));
  assert.equal(stepsFingerprint(taught), before);
  assert.notEqual(stepsFingerprint(taught.map((x, i) => (i === 1 ? { ...x, locator_value_1: '#mine' } : x))), before);
  assert.notEqual(stepsFingerprint(r.map((x, i) => (i === 0 ? { ...x, url: 'https://y.test/' } : x))), before); assert.notEqual(stepsFingerprint(r.slice(1)), before); assert.notEqual(stepsFingerprint(r.map((x, i) => (i === 1 ? { ...x, warn_only: true } : x))), before);
});

test('what can be false is counted', () => {
  const r = rows([{ click: L }, { check: 'shown', on: L }, { waitForAddress: '/x' }, { call: { url: '/x' } }, { call: { url: '/x' }, status: 200 }, { database: { connection: '{{D}}', query: 'q' } }, { database: { connection: '{{D}}', query: 'q' }, rows: { is: 1 } }, { dialog: 'accept' }, { dialog: 'accept', says: 'x' }, { check: 'download' }, { ifShown: L, steps: [{ check: 'textOnPage', text: 'a' }] }]).rows;
  assert.equal(checksIn(r), 7);
});

test('how an element is called', () => {
  for (const [l, w] of [[{ role: 'button', name: 'Save' }, 'button “Save”'], [{ role: 'img', name: 'Hat' }, 'picture “Hat”'], [{ label: 'Email' }, 'field “Email”'], [{ css: '.x > li' }, '.x > li'], [{ css: '.shopping_cart_badge' }, '“shopping cart badge”'], [{ css: '.col-md-6' }, '.col-md-6'], [{ role: 'row' }, 'row'], [{ testId: 'add-to-cart' }, '“add to cart”'], [{ text: 'Paid' }, '“Paid”'], [null, 'the element']]) assert.equal(targetWords(l), w);
});

test('a translation is exact, or there is none', () => {
  assert.equal(toCss({ css: '.a', in: { css: '.b' } }), '.b .a'); assert.equal(toCss({ css: '> .a', in: { css: '.b' } }), '.b > .a'); assert.equal(toCss({ css: '> .a' }), null); assert.equal(toCss({ css: '.a, .c', in: { css: '.b' } }), null); assert.equal(toCss({ css: ':is(.a, .c)', in: { css: '.b' } }), '.b :is(.a, .c)'); assert.equal(toCss({ testId: 'a"b' }), '[data-testid="a\\"b"]');
  assert.equal(toXPath({ css: '.card', hasText: "It's" }), `//*[contains(concat(' ',normalize-space(@class),' '),' card ')][contains(translate(normalize-space(.),'ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz'),"it's")]`);
  assert.equal(toXPath({ css: 'li', nth: -1, in: { css: '#l' } }), "(//*[@id='l']//li)[last()]"); assert.equal(toXPath({ css: 'b', in: { css: 'li', nth: 1 } }), '(//li)[2]//b'); assert.equal(toXPath({ xpath: '//a | //b', nth: 1 }), null); assert.equal(toXPath({ xpath: '//a | //b' }), '//a | //b'); assert.equal(toXPath({ xpath: '/html/body/p' }), '/html/body/p'); assert.equal(toXPath({ xpath: '/html/body/p', in: { css: 'a' } }), null);
  for (const [c, x] of [['a', '//a'], ['ul > li', '//ul/li'], ['#a .b', "//*[@id='a']//*[contains(concat(' ',normalize-space(@class),' '),' b ')]"], ['[x="1"][y]', "//*[@x='1'][@y]"], ['a[href^="/c"]', "//a[starts-with(@href,'/c')]"]]) assert.equal(cssToXPath(c), x);
  for (const c of ['a:hover', 'a + b', 'a ~ b', 'a, b', 'li:nth-child(2)', '*', '', '[a="b\\"c"]', '[a$="x"]']) assert.equal(cssToXPath(c), null, c);
  assert.equal(toXPath({ css: '> li' }), null); assert.equal(toXPath({ css: '> li', nth: 0, in: { css: 'ul' } }), '(//ul/li)[1]');
  assert.deepEqual(written({ css: '.a', hasText: 'x'.repeat(3000) }), []);
});

// ── What differs between frameworks ──────────────────────────────────────────
const inFramework = (framework, ...steps) => compileSteps(steps, { habits: habitsOf(framework) }).rows;
test('a locator that finds several is refused where the framework refuses it', () => {
  const strict = (f, step) => inFramework(f, step)[0].code?.strict === true;
  assert.deepEqual([{ click: L }, { check: 'shown', on: L }, { check: 'text', on: L, is: 'x' }, { check: 'notShown', on: L }, { remember: 'A', on: L }].map(s => strict('playwright', s)), [true, true, true, false, true]);
  assert.deepEqual([{ click: L }, { type: 'x', into: L }, { check: 'shown', on: L }, { remember: 'A', on: L }].map(s => strict('cypress', s)), [true, true, false, false]);
  assert.deepEqual([{ click: L }, { check: 'shown', on: L }].map(s => strict('selenium', s)), [false, false]);
});

test('capitals count in texts and locators where the framework counts them', () => {
  const at = (f, l) => inFramework(f, { click: l })[0].code;
  assert.deepEqual(at('playwright', { text: 'Deleted' }).locator, { text: 'Deleted' });
  assert.deepEqual(at('cypress', { css: 'li', hasText: 'Deleted (2)' }).locator, { css: 'li', hasText: { pattern: 'Deleted\\s{1,20}\\(2\\)', plain: 'Deleted (2)' } });
  assert.deepEqual([at('cypress', { css: 'li', hasText: 'Deleted' }).shown, at('cypress', { text: 'Deleted' }).words], ['li with the text "Deleted"', 'Deleted'], 'it reads as it was written');
  assert.deepEqual(at('selenium', { role: 'link', name: 'Cart', exact: true }).locator, { role: 'link', name: 'Cart', exact: true }); assert.deepEqual(at('cypress', { css: 'a', in: { css: 'li', hasText: 'A' } }).locator.in.hasText, { pattern: 'A', plain: 'A' });
  assert.equal(at('cypress', { text: '{{ORDER}}' }).locator.text, '{{ORDER}}', 'a value of the run is looked for as it is');
  // Where a browser of ours reads only CSS and XPath, its capitals count as well.
  assert.equal(inFramework('cypress', { check: 'notShown', on: { css: '.card', hasText: 'Mug' } })[0].locator_value_1, "//*[contains(concat(' ',normalize-space(@class),' '),' card ')][contains(normalize-space(.),'Mug')]");
  const page = (f, step) => inFramework(f, step)[0].code?.matchCase === true;
  assert.deepEqual([page('selenium', { check: 'textOnPage', text: 'Saved' }), page('cypress', { check: 'textNotOnPage', text: 'Saved' }), page('playwright', { check: 'textOnPage', text: 'Saved' })], [true, true, false]);
  // Written twice, it is the same step: nothing of it depends on when.
  assert.equal(fingerprint(inFramework('cypress', { click: { text: 'A' } })), fingerprint(inFramework('cypress', { click: { text: 'A' } })));
});

test('an API step as the public suites of 2026-12-04 needed it', () => {
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const post = (c, more = {}) => v({ call: { method: 'POST', url: 'https://x.test/api/verifyLogin', ...c }, ...more });
  // Form fields stay an object and say that they go out as a form; any spelling of the header counts.
  assert.deepEqual(post({ headers: FORM, body: { email: '{{UNIQUE_EMAIL}}', password: '{{PASSWORD}}' } }), { method: 'POST', url: 'https://x.test/api/verifyLogin', headers: FORM, body: { email: '{{UNIQUE_EMAIL}}', password: '{{PASSWORD}}' }, bodyAs: 'form', as: 'plain', checks: [{ field: 'status', op: 'lt', value: '400', warnOnly: true }] });
  assert.deepEqual([post({ headers: { 'content-type': 'Application/x-www-form-urlencoded; charset=utf-8' }, body: { qty: 2 } }).bodyAs, post({ headers: FORM, body: { qty: 2 } }).body], ['form', { qty: 2 }]);
  // A text is sent as it is written; JSON without a value of the run is the text it always was (the step does not change).
  assert.deepEqual([post({ headers: FORM, body: 'a=1&b=2' }).body, post({ headers: FORM, body: 'a=1&b=2' }).bodyAs], ['a=1&b=2', undefined]);
  assert.deepEqual([post({ body: { a: 1, b: ['x'] } }).body, post({ body: { a: 1 } }).bodyAs], ['{"a":1,"b":["x"]}', undefined]);
  // JSON that holds a value of the run stays an object, filled in field by field; not when a name holds one (names are never filled in).
  assert.deepEqual(post({ body: { title: '{{NAME}}', n: [1, { b: '{{B}}' }] } }).body, { title: '{{NAME}}', n: [1, { b: '{{B}}' }] });
  assert.equal(post({ body: { '{{K}}': '{{V}}' } }).body, '{"{{K}}":"{{V}}"}'); assert.equal(post({ body: { a: { '{{K}}': 1 }, b: '{{V}}' } }).body, '{"a":{"{{K}}":1},"b":"{{V}}"}');
  // Such a step is hashed as the text it was before: a test uploaded before keeps its hash, so the same code
  // brought again is "the same" (codeImportService planOf), not "changed" by a change of ours.
  const kept = compileSteps([{ call: { method: 'POST', url: 'https://x.test/api/notes', body: { title: 'Note {{UNIQUE_TEXT}}', n: 1.5 } } }], { habits: habitsOf('playwright') }).rows;
  const asBefore = kept.map(r => { const x = JSON.parse(r.value); return { ...r, value: JSON.stringify({ ...x, body: JSON.stringify(x.body) }) }; });
  assert.notEqual(kept[0].value, asBefore[0].value, 'the step holds an object now');
  assert.equal(stepsFingerprint(kept), stepsFingerprint(asBefore));
  assert.notEqual(stepsFingerprint(kept), stepsFingerprint(kept.map(r => ({ ...r, value: r.value.replace('Note', 'Mine') }))), 'a body somebody changed still moves it');
  const form = compileSteps([{ call: { method: 'POST', url: 'https://x.test/a', headers: FORM, body: { a: '{{UNIQUE_TEXT}}' } } }], { habits: habitsOf('playwright') }).rows;
  assert.notEqual(stepsFingerprint(form), stepsFingerprint(form.map(r => { const x = JSON.parse(r.value); delete x.bodyAs; return { ...r, value: JSON.stringify(x) }; })), 'form fields are another step');
  // The new rule words.
  assert.deepEqual(post({}, { answer: [{ at: '$.profile', has: 'bio' }, { has: 'a.b' }, { at: '$.items[0]', has: "it's" }, { at: '$.x', has: 'back\\slash' }, { notContains: 'name="quantity[92]"' }, { at: '$.meta.total', atLeast: 1 }, { at: '$.n', atMost: '{{MAX}}' }] }).checks, [
    { field: 'responseBody', path: '$.profile.bio', op: 'isThere' }, { field: 'responseBody', path: "$['a.b']", op: 'isThere' }, { field: 'responseBody', path: "$.items[0]['it\\'s']", op: 'isThere' }, { field: 'responseBody', path: "$.x['back\\\\slash']", op: 'isThere' },
    { field: 'responseBody', op: 'notContains', value: 'name="quantity[92]"' }, { field: 'responseBody', path: '$.meta.total', op: 'gte', value: '1' }, { field: 'responseBody', path: '$.n', op: 'lte', value: '{{MAX}}' },
  ]);
  assert.deepEqual(v({ check: 'request', address: '/a', sent: [{ at: '$.user', has: 'bio' }] }).checks, [{ field: 'requestBody', path: '$.user.bio', op: 'isThere' }]);
});

test('a check of remembered values is a "Compare values" of them, each value it adds one of its own', () => {
  const compare = (c) => one({ check: 'remembered', ...c });
  const r = compare({ value: '{{TOTAL_AFTER}}', equalsNumber: '{{TOTAL_BEFORE}} - 1', src: 'tests/api/test_delete.py:31' });
  assert.equal(r.action_type, 'assert-compare');
  assert.deepEqual(JSON.parse(r.value), { left: { kind: 'value', label: 'total after', value: '{{TOTAL_AFTER}}' }, op: 'equals', right: [{ kind: 'value', label: 'total before', value: '{{TOTAL_BEFORE}}', sign: '+' }, { kind: 'value', label: '', value: '1', sign: '-' }], as: 'number', timeoutMs: 0 });
  assert.deepEqual(JSON.parse(compare({ value: '{{A}}', atLeast: '{{A2}} - 1 + {{B}}' }).value).right.map(t => `${t.sign}${t.value}`), ['+{{A2}}', '-1', '+{{B}}'], 'a sum is never one value: the engine reads one number of each');
  assert.deepEqual(['equalsNumber', 'moreThan', 'atLeast', 'lessThan', 'atMost'].map(k => JSON.parse(compare({ value: '{{A}}', [k]: -2 }).value)).map(s => [s.op, s.right[0].sign, s.right[0].value]), [['equals', '-', '2'], ['gt', '-', '2'], ['gte', '-', '2'], ['lt', '-', '2'], ['lte', '-', '2']]);
  assert.equal(checksIn([r]), 1, 'it is a check');
  // A setting written in that is no number: said to be lost, never a broken step.
  assert.deepEqual(rows({ check: 'remembered', value: '{{A}}', equalsNumber: '{{LIMIT}}', src: 'a:1' }, { settings: { LIMIT: 'many' } }).lost.map(x => x.why), ['what it compares with is not a number once its settings are written in']);
  assert.deepEqual(JSON.parse(one({ check: 'remembered', value: '{{A}}', equalsNumber: '{{LIMIT}} + 1' }, { settings: { LIMIT: '4' } }).value).right.map(t => t.value), ['4', '1']);
});

test('what Cypress does by itself: an error answer fails, a dialog is accepted, a wait takes the next request since the start', () => {
  const call = (f, more = {}) => JSON.parse(inFramework(f, { call: { method: 'POST', url: 'https://x.test/seed' }, ...more })[0].value).checks;
  assert.deepEqual([call('cypress'), call('playwright')], [[{ field: 'status', op: 'lt', value: '400', asRun: true }], [{ field: 'status', op: 'lt', value: '400', warnOnly: true }]]); assert.deepEqual(call('cypress', { status: 201 }), [{ field: 'status', op: 'equals', value: '201' }]);
  assert.equal(checksIn(inFramework('cypress', { call: { url: 'https://x.test/seed' } })), 0, 'a reset is no check'); assert.equal(checksIn(inFramework('cypress', { call: { url: 'https://x.test/a' }, status: 200 })), 1);
  assert.deepEqual(['cypress', 'playwright', 'selenium'].map(f => inFramework(f, { open: 'https://x.test/' })[0].code?.dialogs ?? null), ['accept', null, null]);
  const asked = (f) => inFramework(f, { open: 'https://x.test/' }, { check: 'request', address: '/a' }, { check: 'request', address: '/b' }, { click: L }, { check: 'request', address: '/a' }, { check: 'request', address: '/a', times: 2 }).filter(r => r.action_type === 'assert-network-request').map(r => { const v = JSON.parse(r.value); return [v.since ?? null, v.expectedCalls ?? null]; });
  assert.deepEqual(asked('cypress'), [['start', { op: 'gte', value: 1 }], ['start', { op: 'gte', value: 1 }], ['start', { op: 'gte', value: 2 }], [null, { op: 'equals', value: 2 }]]);
  assert.deepEqual(asked('playwright').map(x => x[0]), [null, null, null, null]);
});

test('each of them is shown: looked for the code\'s way every time, and never one of several', () => {
  const [r] = inFramework('cypress', { check: 'shown', on: L, each: true });
  assert.deepEqual([r.action_type, r.code.each, r.code.always, r.code.strict], ['assert-element-visible', true, true, undefined]); assert.equal(inFramework('playwright', { check: 'shown', on: L, each: true })[0].code.strict, undefined);
});

test('a guard is kept on the step, and is part of what a test is', () => {
  const [g] = inFramework('playwright', { check: 'text', on: L, is: 'staging', guard: true });
  assert.equal(g.code.guard, true); assert.notEqual(stepsFingerprint([g]), stepsFingerprint(inFramework('playwright', { check: 'text', on: L, is: 'staging' })));
  assert.equal(inFramework('playwright', { check: 'address', contains: '/staging', guard: true })[0].code.guard, true, 'also where no element is looked for');
  const [t] = compileFile({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [], pieces: [], notConverted: [], tests: [{ id: 'a', title: 'A', from: [], steps: [{ ifShown: L, steps: [{ check: 'title', is: 'x' }] }, { check: 'title', is: 'y' }] }] }).tests;
  assert.deepEqual([t.checks, t.conditional], [2, 1]);
});

test('the path of the address alone', () => {
  const [is] = inFramework('cypress', { check: 'address', part: 'path', is: '/cart' }); assert.deepEqual([is.action_type, is.value, is.code.exactPath], ['wait-for-url', '/cart', true]);
  const [has] = inFramework('cypress', { check: 'address', part: 'path', contains: '/cart.(a+)+' }); const spec = JSON.parse(has.value), re = new RegExp(spec.value);
  assert.deepEqual([spec.what, spec.op], ['address', 'matches']); assert.ok(re.test('https://x.test/a/cart.(a+)+/b')); for (const no of ['https://x.test/a?next=/cart.(a+)+', 'https://x.test/a#/cart.(a+)+', 'https://x.test/cartX(a+)+']) assert.equal(re.test(no), false, no);
  assert.doesNotMatch(JSON.parse(inFramework('cypress', { check: 'address', part: 'path', contains: '{{(a+)+$}}' })[0].value).value, /\{\{\(a/, 'only a name is a name');
});

test('a check from code without a line or an element is given code\'s time all the same', () => {
  const [count] = inFramework('cypress', { check: 'count', on: { css: '.a' }, is: 2 }); assert.deepEqual(count.code, { within: 10000 });
  const [title] = inFramework('playwright', { check: 'title', is: 'x' }); assert.deepEqual(title.code, { within: 10000 }); assert.equal(inFramework('playwright', { press: 'Enter' })[0].code, null);
});

test('a check whose element is named by a text or a place is looked for that way on every run', () => {
  const always = (s, f = 'playwright') => inFramework(f, s)[0].code?.always === true;
  for (const on of [{ text: 'Saved' }, { role: 'button', name: 'Save' }, { css: '.card', hasText: 'Shirt' }, { css: 'li', nth: 2 }, { css: 'b', in: { css: 'li', nth: 0 } }, { label: 'Email' }]) assert.equal(always({ check: 'shown', on }), true, JSON.stringify(on));
  for (const s of [{ check: 'shown', on: { css: '#a' } }, { check: 'shown', on: { testId: 'a' } }, { check: 'enabled', on: { role: 'button', name: 'Save' } }, { click: { text: 'Save' } }]) assert.equal(always(s), false, JSON.stringify(s));
  // One of several, also to be clicked, typed into, chosen from or dragged to.
  for (const s of [{ click: { css: 'li', nth: 0 } }, { click: { text: 'Delete', in: { css: 'tr', hasText: 'Maya' } } }, { type: 'x', into: { css: 'input', nth: -1 } }, { choose: 'x', from: { css: 'select', has: { css: 'b' } } }, { drag: { css: '#a' }, to: { css: 'li', nth: 2 } }, { remember: 'X', on: { css: 'li', nth: 1 } }, { ifShown: { css: 'li', nth: 1 }, steps: [{ reload: true }] }]) assert.equal(always(s), true, JSON.stringify(s));
  for (const s of [{ click: { css: '#a' } }, { click: { role: 'button', name: 'Save', in: { css: 'form' } } }, { type: 'x', into: { label: 'Email' } }, { drag: { css: '#a' }, to: { css: '#b' } }]) assert.equal(always(s), false, JSON.stringify(s));
  assert.equal(always({ check: 'text', on: { css: 'li', nth: 1 }, is: 'x' }), true); assert.equal(always({ check: 'text', on: { css: '#a' }, is: 'x' }), false);
  // Its own CSS or XPath, where that says the same, for a run in the person's own browser.
  assert.ok(inFramework('playwright', { check: 'shown', on: { css: '.card', hasText: 'Shirt' } })[0].locator_value_1);
});

test('a wait for a request is over when it is answered, in the frameworks that wait for that', () => {
  const spec = (f) => JSON.parse(inFramework(f, { check: 'request', address: '/api/x' })[0].value);
  assert.deepEqual([spec('cypress').answered, spec('playwright').answered, spec('selenium').answered], [true, true, undefined]);
});

test('what differs between frameworks: disabled, typing, a path, the order of letters', () => {
  const one = (f, s) => inFramework(f, s)[0], rules = (f, s) => JSON.parse(one(f, s).value).rules;
  const off = { check: 'disabled', on: { css: '#a' } };
  assert.deepEqual([rules('cypress', off)[0].native, rules('selenium', off)[0].native, rules('playwright', off)[0].native], [true, true, undefined]);
  const type = { type: 'x', into: { css: '#a' } };
  assert.deepEqual([one('cypress', type).code.uncovered, one('playwright', type).code.uncovered, one('selenium', type).code.uncovered], [true, undefined, undefined]);
  assert.equal(one('cypress', { check: 'address', part: 'path', is: '/cart' }).code.exactPath, true); assert.equal(one('cypress', { waitForAddress: '/cart' }).code?.exactPath, undefined);
  const sorted = (by) => rules('cypress', { check: 'list', items: { css: '.a' }, sorted: 'ascending', ...(by ? { by } : {}) })[0].by;
  assert.deepEqual([sorted(), sorted('text'), sorted('characters'), sorted('number')], ['text', 'text', 'code', 'number']);
});

test('the newer steps and checks become what the engine does', () => {
  const one = (s, f = 'playwright') => inFramework(f, s)[0], v = (s, f) => JSON.parse(one(s, f).value), A = { css: '#a' };
  assert.deepEqual(one({ click: A, force: true, at: { x: 1, y: 2 }, holding: ['Shift'] }).code.how, { force: true, at: { x: 1, y: 2 }, keys: ['Shift'] });
  assert.equal(one({ click: A }).code.how, undefined); assert.deepEqual([one({ click: A, all: true }).code.how, one({ click: A, all: true }).code.strict], [{ all: true }, undefined]);
  assert.deepEqual(one({ tick: A }, 'cypress').code.how, { all: true }, 'Cypress ticks every box it finds'); assert.equal(one({ tick: { css: 'a', nth: 0 } }, 'cypress').code.how, undefined); assert.equal(one({ tick: A }).code.how, undefined);
  assert.deepEqual(one({ choose: ['a', 'b'], from: A }).code.how, { options: ['a', 'b'] }); assert.deepEqual([one({ drag: A, by: { x: 3, y: 4 } }).action_type, v({ drag: A, by: { x: 3, y: 4 } })], ['drag-offset', { deltaX: 3, deltaY: 4 }]);
  for (const k of ['focus', 'blur', 'submit', 'scrollTo']) assert.deepEqual([one({ [k]: A }).action_type, v({ [k]: A })], ['element', { do: k }]);
  assert.deepEqual(v({ setCookie: { name: 'a', value: 1, path: '/x' } }), { do: 'setCookie', name: 'a', value: '1', path: '/x' }); assert.deepEqual(JSON.parse(inFramework('playwright', { open: 'https://x.test/' }, { clearStorage: 'k', session: true })[1].value), { do: 'clearStorage', key: 'k', session: true }); assert.deepEqual(v({ clock: true }), { do: 'clock' });
  assert.deepEqual(v({ check: 'cookie', name: 'a', is: 'X' }), { what: 'cookie', name: 'a', op: 'equals', value: 'X', matchCase: true }); assert.deepEqual(v({ check: 'storage', name: 'k', present: false, session: true }), { what: 'sessionStorage', name: 'k', op: 'notExists' }); assert.deepEqual(v({ check: 'tabs', is: 2 }), { what: 'tabs', op: 'numEquals', value: '2' });
  assert.deepEqual(v({ check: 'address', part: 'hash', is: '#a' }), { what: 'address', part: 'hash', op: 'equals', value: '#a' }); assert.deepEqual(v({ check: 'address', part: 'search', empty: true }), { what: 'address', part: 'search', op: 'empty' }); assert.deepEqual(v({ check: 'title', notMatches: 'x' }), { what: 'title', op: 'notMatches', value: 'x' });
  assert.deepEqual(v({ check: 'count', on: A, moreThan: '{{N}}' }).rules[0].value, '{{N}}'); assert.deepEqual(v({ check: 'request', address: '/a', status: [200, 304], tookLessThan: 9 }).checks, [{ field: 'status', op: 'oneOf', value: '200, 304' }, { field: 'duration', op: 'lt', value: '9' }]);
  const any = v({ check: 'anyOf', checks: [{ check: 'shown', on: A }, { check: 'address', contains: '/x' }] }).checks;
  assert.deepEqual(any.map(c => c.action_type), ['assert-element-visible', 'assert-page']); assert.equal(any[0].code.always, true);
  // Two checks of one answer wait for one request; two waits for two.
  const calls = (same) => inFramework('cypress', { check: 'request', address: '/a' }, { check: 'request', address: '/a', ...(same ? { same } : {}) }).map(r => JSON.parse(r.value).expectedCalls.value);
  assert.deepEqual([calls(true), calls(false)], [[1, 1], [1, 2]]);
  assert.equal(one({ click: { text: 'Save' } }, 'cypress').code.locator.prefer, true); assert.equal(one({ click: { text: 'Save' } }).code.locator.prefer, undefined);
});

test('a storage step before the first page waits for it, where the framework stores before its first page', () => {
  const store = (v) => ({ setStorage: { key: 'jwtToken', value: v } });
  const marks = (f, ...steps) => inFramework(f, ...steps).map(r => (r.action_type === 'browser' ? JSON.parse(r.value).early === true : null));
  for (const f of ['cypress', 'playwright']) {
    assert.deepEqual(marks(f, store('{{TOKEN}}'), { clearStorage: 'old', session: true }, { open: 'https://x.test/editor' }, store('b'), { clearStorage: true }), [true, true, null, false, false], f);
    // A new tab that opens an address is the first page too; one without an address is not.
    assert.deepEqual(marks(f, { newTab: true }, store('a'), { newTab: 'https://x.test/' }, store('b')), [false, true, false, false], f);
    assert.deepEqual(marks(f, { setCookie: { name: 'a', value: '1' } }, store('a')), [false, true], 'only storage steps');
  }
  assert.deepEqual(JSON.parse(inFramework('cypress', store('{{TOKEN}}'))[0].value), { do: 'setStorage', key: 'jwtToken', value: '{{TOKEN}}', early: true });
  // Where the browser starts on a blank page the code fails there too: the row it always was.
  for (const f of ['selenium', 'webdriverio', 'robot framework', 'testcafe', '']) assert.deepEqual(JSON.parse(inFramework(f, store('a'), { open: 'https://x.test/' })[0].value), { do: 'setStorage', key: 'jwtToken', value: 'a' }, f);
  // Through a piece that signs in by API, as cy-ts-conduit does; the same rows as before for a file whose storage steps follow its open.
  const doc = file({ source: { framework: 'cypress' }, pieces: [{ id: 'loginViaApi', steps: [{ call: { method: 'POST', url: 'https://api.x.test/login', body: { password: '{{PASSWORD}}' } }, remember: [{ name: 'TOKEN', at: '$.token' }] }, store('{{TOKEN}}')] }],
    tests: [t('a', [{ use: 'loginViaApi' }, { open: 'https://x.test/editor' }, { check: 'shown', on: L }]), t('b', [{ use: 'loginViaApi' }]), t('c', [{ open: 'https://x.test/' }, { setStorage: { key: 'theme', value: 'dark' } }, { check: 'shown', on: L }])] });
  assert.deepEqual(problemsOf(doc), []);
  const out = compileFile(doc), of = (k) => out.tests.find(x => x.key === k).rows;
  assert.deepEqual([of('a')[1].value, of('b')[1].value], [JSON.stringify({ do: 'setStorage', key: 'jwtToken', value: '{{TOKEN}}', early: true }), JSON.stringify({ do: 'setStorage', key: 'jwtToken', value: '{{TOKEN}}', early: true })]);
  assert.equal(of('c')[1].value, JSON.stringify({ do: 'setStorage', key: 'theme', value: 'dark' }));
});

test('"nth": "next" reads the request cy.wait takes: the one its count of waits names', () => {
  const req = (more = {}) => ({ check: 'request', method: 'GET', address: '/notifications*', ...more });
  const specs = (...steps) => inFramework('cypress', ...steps).filter(r => r.action_type === 'assert-network-request').map(r => JSON.parse(r.value));
  const which = (...steps) => specs(...steps).map(v => [v.expectedCalls.value, v.occurrence ?? null]);
  // Each wait the next one; a second check of one answer stays on it; another request counts apart.
  assert.deepEqual(which(req({ nth: 'next' }), req({ nth: 'next' }), req({ same: true }), req({ address: '/users', nth: 'next' }), req({ nth: 'next' })), [[1, 1], [2, 2], [2, 2], [1, 1], [3, 3]]);
  // A check without the word reads as it always did, and so does a second check of its answer.
  assert.deepEqual(which(req(), req(), req({ same: true }), req({ nth: 'next' })), [[1, null], [2, null], [2, null], [3, 3]]);
  // The JSON of a file without "nth" is exactly that of before: no "occurrence" in it.
  assert.deepEqual(specs(req({ remember: [{ name: 'N', at: '$.results.length' }] }), req())[1], { urlPattern: '/notifications*', glob: 'code', answered: true, method: 'GET', checks: [], since: 'start', expectedCalls: { op: 'gte', value: 2 } });
  assert.deepEqual(specs(req(), req({ nth: 'next', remember: [{ name: 'N', at: '$.results.length' }] }))[1], { urlPattern: '/notifications*', glob: 'code', answered: true, method: 'GET', checks: [], since: 'start', expectedCalls: { op: 'gte', value: 2 }, occurrence: 2, remember: [{ name: 'N', field: 'responseBody', path: '$.results.length' }] });
  // A piece used twice in one test counts on: 1, then 2; another test counts from 1.
  const doc = file({ source: { framework: 'cypress' }, pieces: [{ id: 'bell', steps: [{ click: L }, req({ nth: 'next', remember: [{ name: 'N', at: '$.results.length' }] })] }],
    tests: [t('a', [{ open: 'https://x.test/' }, { use: 'bell' }, { use: 'bell' }]), t('b', [{ open: 'https://x.test/' }, { use: 'bell' }])] });
  assert.deepEqual(problemsOf(doc), []);
  const out = compileFile(doc, { share: false }), got = (k) => out.tests.find(x => x.key === k).rows.filter(r => r.action_type === 'assert-network-request').map(r => JSON.parse(r.value).occurrence);
  assert.deepEqual([got('a'), got('b')], [[1, 2], [1]]);
});

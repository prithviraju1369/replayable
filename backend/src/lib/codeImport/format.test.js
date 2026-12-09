import { test } from 'node:test';
import assert from 'node:assert/strict';
import { problemsOf, locatorProblems, patternProblem, expand, testsOf, fillIn, locatorWords, locatorCode, countSteps, countChecks, isCheck, LIMITS, VERBS, CHECKS, countConditional, typedOnPurpose, MOST_RETRIES } from './format.js';
import { MAX_RETRIES } from '../runRetry.js';

const doc = (over = {}) => ({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [{ name: 'BASE_URL', value: 'https://shop.example.com' }, { name: 'PASSWORD', secret: true }], pieces: [], notConverted: [],
  tests: [{ id: 't1', title: 'A test', from: [{ file: 'a.spec.ts', test: 'a' }], steps: [{ open: '{{BASE_URL}}/' }, { check: 'shown', on: { css: '#a' } }] }], ...over });
const withSteps = (...steps) => doc({ tests: [{ id: 't1', title: 'A test', from: [{ file: 'a.spec.ts', test: 'a' }], steps }] });
const said = (d) => problemsOf(d).map(p => `${p.where}: ${p.what}`).join('\n');
const L = { css: '#a' };

test('a file as the instructions show it has nothing to say about it', () => {
  assert.equal(said(doc()), '');
  const good = [
    { open: 'https://x.test/' }, { reload: true }, { back: true }, { forward: true }, { click: L, optional: true }, { doubleClick: L }, { rightClick: L }, { hover: L }, { type: '', into: L }, { type: '{{PASSWORD}}', into: { label: 'Password' }, keys: true },
    { type: 'wrong', into: { css: '#password' }, wrongOnPurpose: true }, { choose: 'Blue', from: L }, { tick: L }, { untick: L }, { press: 'Enter' }, { press: 'Control+a', on: L }, { press: 'a' }, { upload: ['a.pdf'], into: L }, { drag: L, to: { css: '#b' } },
    { scroll: 'bottom' }, { scroll: { y: 400 }, in: L }, { waitForAddress: '/orders/*' }, { dialog: 'accept', kind: 'prompt', says: 'Name?', enter: 'Maya' }, { switchTab: 1 }, { closeTab: 1 }, { pause: 500, note: 'the site debounces its search' }, { goOffline: true }, { goOnline: true },
    { remember: 'ORDER', on: L, read: 'attribute:data-id', part: '(\\d+)' }, { type: '{{ORDER}}', into: L }, { type: '{{UNIQUE_EMAIL}} {{TODAY_DMY}}', into: L },
    { call: { method: 'POST', url: '{{BASE_URL}}/api', headers: { Authorization: 'Bearer {{PASSWORD}}' }, body: { a: 1 }, signedIn: true }, status: 201, answer: [{ at: '$.id', present: true }, { header: 'x', is: 'y' }], remember: [{ name: 'ID', at: '$.id' }] },
    { answer: { address: '**/api/x', method: 'GET', status: 500, body: '{}', times: 1, delayMs: 10 } }, { failRequests: { address: '/x' } }, { stopAnswering: { address: '/x' } },
    { database: { connection: '{{PASSWORD}}', query: 'select 1' }, rows: { is: 1 }, cells: [{ column: 'a', is: 'b' }], remember: [{ name: 'A', column: 'a' }] },
    { check: 'shown', on: L, src: 'a.ts:1' }, { check: 'notShown', on: L, src: ['a.ts:1', 'b.ts:2'] }, { check: 'enabled', on: L }, { check: 'focused', on: L }, { check: 'text', on: L, is: 'x', within: 30000 }, { check: 'text', on: L, isNot: 'x', read: 'shown' }, { check: 'text', on: L, moreThan: 3 }, { check: 'value', on: L, empty: true },
    { check: 'attribute', on: L, name: 'href', matches: '^/a' }, { check: 'attribute', on: L, name: 'hidden', present: false }, { check: 'class', on: L, name: 'open' }, { check: 'style', on: L, name: 'color', is: 'red' }, { check: 'count', on: L, is: 0 },
    { check: 'address', is: 'https://x.test/' }, { check: 'title', contains: 'x' }, { check: 'textOnPage', text: 'x' }, { check: 'list', items: { css: 'li' }, sorted: 'ascending', by: 'number' }, { check: 'list', items: { css: 'li' }, read: 'attribute:src', same: true }, { check: 'list', items: { css: 'li' }, of: '.name', every: { contains: 'x' }, count: { atLeast: 1 } },
    { check: 'accessible', failOn: 'all' }, { check: 'looksSame', on: L, ignore: ['.date'] }, { check: 'request', method: 'POST', address: '/api/orders', status: 201, answer: [{ at: '$.total', is: 42 }], sent: [{ at: '$.qty', count: 2 }], times: 1, remember: [{ name: 'R', at: '$.id' }] }, { check: 'noRequest', address: '/x' }, { check: 'download', name: { matches: '\\.csv$' }, notEmpty: true, contains: 'Total' },
    { focus: L }, { blur: L }, { submit: L }, { scrollTo: L }, { setValue: '25', on: L }, { setCookie: { name: 'theme', value: 'dark', sameSite: 'Lax' } }, { deleteCookies: true }, { deleteCookies: 'theme' }, { setStorage: { key: 'k', value: 'v' } }, { clearStorage: true, session: true }, { windowSize: { width: 375, height: 667 } },
    { clock: '2026-12-24T18:00:00Z' }, { clock: true }, { clockForward: 5000 }, { location: { latitude: 48.8, longitude: 2.3 } }, { newTab: '{{BASE_URL}}/x' }, { newTab: true }, { click: L, force: true, at: 'topLeft', holding: ['Control'], all: true }, { click: L, at: { x: 80, y: 75 } }, { type: 'x', into: L, force: true }, { tick: L, all: true }, { choose: ['a', 'b'], from: L }, { choose: [], from: L }, { drag: L, by: { x: 30, y: 0 } }, { upload: [{ name: 'a.csv', text: 'id' }], into: L },
    { dialog: 'accept', saysExactly: 'Hi' }, { remember: 'N', count: L }, { remember: 'C', on: L, read: 'style:color' }, { remember: 'W', on: L, read: 'property:naturalWidth' }, { check: 'property', on: L, name: 'dataset.id', is: '7' }, { check: 'size', on: L, name: 'width', moreThan: 10 }, { check: 'inView', on: L }, { check: 'notInView', on: L }, { check: 'cookie', name: 'theme', is: 'dark' }, { check: 'cookie', name: 'x', present: false }, { check: 'storage', name: 'k', contains: 'v', session: true }, { check: 'tabs', is: 2 }, { check: 'noErrors' }, { pageErrors: 'ignore', src: 'a.cy.js:3' },
    { check: 'anyOf', checks: [{ check: 'shown', on: L }, { check: 'address', contains: '/results' }] }, { check: 'attribute', on: L, name: 'a', isNot: 'x' }, { check: 'style', on: L, name: 'margin-top', isNot: '4px' }, { check: 'count', on: L, moreThan: '{{N}}' }, { check: 'address', isNot: 'https://x.test/' }, { check: 'address', part: 'host', is: 'x.test' }, { check: 'title', notMatches: '^x' }, { check: 'request', address: '/a', status: [200, 304], tookLessThan: 900, same: true },
    { click: { role: 'tab', name: 'A', selected: true, hasNotText: 'x', hasNot: { css: 'b' }, or: { css: '#z' } } }, { check: 'shown', on: { role: 'heading', level: 2 } },
    { ifShown: L, steps: [{ click: L }] }, { ifText: 'Cookies', steps: [{ click: L }] }, { whileShown: L, max: 3, steps: [{ click: L }] }, { repeat: 2, steps: [{ click: L }] }, { forEach: ['a', 'b'], as: 'x', steps: [{ type: '${x}', into: { css: '#${x}' } }] },
    // The words of 2026-12-06 (importWords.test.js has their rules).
    { click: L, script: true }, { click: L, script: true, all: true }, { upload: ['a.png'], into: L, dropped: true }, { scroll: { by: 400 } }, { scroll: { by: -120.5 } }, { check: 'accessible', bestPractice: true },
    { call: { method: 'POST', url: '{{BASE_URL}}/api/users' }, status: 'any', remember: [{ name: 'MADE_STATUS', status: true }] }, { ifValue: '{{MADE_STATUS}}', is: 201, steps: [{ click: L }] }, { ifValue: '{{N}}', moreThan: '{{MADE_STATUS}} + 1', steps: [{ click: L }] },
  ];
  assert.equal(said(withSteps(...good)), '');
  const used = new Set(good.flatMap(s => Object.keys(s)));
  assert.deepEqual(VERBS.filter(v => !used.has(v)), ['use', 'ifNotShown'], 'every verb is tried here');
  assert.ok(CHECKS.length > 20);
});

test('what is wrong is said where it is', () => {
  const bad = [
    [{}, /"format" must be/], [doc({ format: 'x' }), /"format" must be/], [{ ...doc(), formatVersion: 1, format: undefined }, /Replayable export file/], [doc({ tests: 'x' }), /"tests" must be a list/], [doc({ extra: 1 }), /"extra" is not part of the file/],
    [doc({ settings: [{ name: 'lower' }] }), /CAPITALS/], [doc({ settings: [{ name: 'PASSWORD', secret: true, value: 'x' }] }), /a secret has no value/], [doc({ settings: [{ name: 'API_TOKEN', value: 'abc' }, { name: 'BASE_URL', value: 'x' }, { name: 'PASSWORD', secret: true }] }), /looks like a secret/], [doc({ settings: [{ name: 'A' }, { name: 'A' }] }), /there twice/],
    [doc({ tests: [{ ...doc().tests[0], id: '' }] }), /id of its own/], [doc({ tests: [doc().tests[0], doc().tests[0]] }), /another test has the same id/], [doc({ tests: [{ ...doc().tests[0], from: [] }] }), /"from" lists the tests/], [doc({ tests: [{ ...doc().tests[0], title: '' }] }), /"title"/], [doc({ tests: [] }), /holds no test/],
    [doc({ pieces: [{ id: 'a', steps: [] }] }), /has no steps/], [doc({ pieces: [{ id: 'a b', steps: [{ reload: true }] }] }), /id of its own/], [doc({ notConverted: [{ file: 'a' }] }), /what was not converted and why/],
    [withSteps(), /has no steps/], [withSteps('x'), /a step is an object/], [withSteps({}), /nothing to do/], [withSteps({ click: L, hover: L }), /more than one thing/], [withSteps({ click: L, into: L }), /"into" does not go with "click"/], [withSteps({ check: 'smell' }), /not a check/],
    [withSteps({ click: '#a' }), /a locator is an object/], [withSteps({ click: {} }), /exactly one of/], [withSteps({ click: { css: 'a', text: 'b' } }), /exactly one of/], [withSteps({ click: { css: 'li:has-text("x")' } }), /use "hasText"/], [withSteps({ click: { css: 'a >> b' } }), /use "in"/], [withSteps({ click: { css: 'text=Save' } }), /selector engine/], [withSteps({ click: { css: 'li:first' } }), /use "nth"/], [withSteps({ click: { css: 'button:visible' } }), /"visible"/],
    [withSteps({ click: { role: 'Button!' } }), /ARIA role/], [withSteps({ click: { css: '#a', name: 'x' } }), /goes with "role"/], [withSteps({ click: { css: '#a', nth: 1.5 } }), /whole number/], [withSteps({ click: { text: { pattern: '(a+)+$' } } }), /repeats a group/], [withSteps({ click: { css: '#a', in: { css: 'x >> y' } } }), /in "in"/], [withSteps({ click: { css: '#a', foo: 1 } }), /not part of a locator/],
    [withSteps({ open: '/cart' }), /whole address/], [withSteps({ open: 'javascript:alert(1)' }), /whole address/], [withSteps({ type: 'hunter2', into: { label: 'Password' } }), /a password is written into the file/], [withSteps({ press: 'Enter key' }), /one key/], [withSteps({ reload: false }), /write \{ "reload": true \}/], [withSteps({ pause: 500 }), /say why/], [withSteps({ pause: 900000, note: 'x' }), /at most 60000/],
    [withSteps({ check: 'text', on: L }), /needs one of/], [withSteps({ check: 'text', on: L, is: 'a', contains: 'b' }), /more than one way/], [withSteps({ check: 'text', is: 'a' }), /a locator is an object/], [withSteps({ check: 'count', on: L, is: 'two' }), /whole number/], [withSteps({ check: 'list', items: L }), /needs one of sorted/],
    [withSteps({ call: { url: 'x' } }), /whole address/], [withSteps({ call: { url: '/x', headers: { Authorization: 'Bearer abc' } } }), /make its value a secret/], [withSteps({ database: { connection: 'postgres://u:p@h/d', query: 'select 1' } }), /names a secret setting/], [withSteps({ remember: 'order', on: L }), /CAPITALS/], [withSteps({ remember: 'ORDER', on: L, read: 'html' }), /"read" is/],
    [withSteps({ use: 'nope' }), /no piece “nope”/], [withSteps({ forEach: [], as: 'x', steps: [{ reload: true }] }), /list of values/], [withSteps({ repeat: 51, steps: [{ reload: true }] }), /from 1 to 50/], [withSteps({ type: '{{NOBODY}}', into: L }), /\{\{NOBODY\}\} is not in "settings"/], [withSteps({ type: '{{LATER}}', into: L }, { remember: 'LATER', on: L }), /\{\{LATER\}\}/], [withSteps({ type: '${who}', into: L }), /\$\{who\} was never given/],
    [withSteps({ click: L, src: 'a.ts' }), /"file:line"/],
    [withSteps({ click: L, within: 10 }), /from 1000 to 120000/], [withSteps({ waitForAddress: '/a/**' }), /not \*\*/], [withSteps({ check: 'text', on: L, is: 'a', read: 'inner' }), /"read" is "shown"/], [doc({ settings: [{ name: 'HEADER_X', value: 'a' }, { name: 'BASE_URL', value: 'x' }, { name: 'PASSWORD', secret: true }] }), /uses this name itself/], [doc({ settings: [{ name: 'PASSWORD' }] }), /looks like a secret/], [doc({ settings: [{ name: 'PASSWORD', secret: true }, { name: 'BASE_URL', value: 'x'.repeat(4001) }] }), /longer than 4000/], [doc({ settings: [{ name: 'BASE_URL', secret: true }, { name: 'PASSWORD', secret: true }] }), /an address is not a secret/],
  ];
  for (const [d, re] of bad) assert.match(said(d), re, JSON.stringify(d).slice(0, 200));
  assert.match(said(withSteps({ reload: true }, { click: {} })), /test “A test”, step 2 \(click\)/);
  assert.equal(problemsOf(null)[0].where, 'file');
});

test('what is wrong with the newer steps is said', () => {
  const ok = { check: 'shown', on: L };
  for (const [step, re] of [
    [{ click: L, force: false }, /"force" is true/], [{ click: L, at: 'middle' }, /"at" is one of/], [{ click: L, at: { x: -1, y: 0 } }, /"at"/], [{ click: L, holding: ['Enter'] }, /"holding"/], [{ click: L, holding: [] }, /"holding"/], [{ drag: L }, /"to".*"by"/], [{ drag: L, to: L, by: { x: 1, y: 1 } }, /"to".*"by"/], [{ drag: L, by: { x: 1 } }, /in pixels/], [{ focus: 'x' }, /locator/], [{ setValue: {}, on: L }, /"setValue"/], [{ setValue: 'hunter2', on: { label: 'Password' } }, /a password is written/],
    [{ setCookie: { value: 'x' } }, /"setCookie"/], [{ setCookie: { name: 'a', evil: 1 } }, /not part of/], [{ setCookie: { name: 'session_token', value: 'abc123' } }, /looks like a sign-in|secret setting/], [{ setStorage: { key: 'authToken', value: 'abc123' } }, /looks like a sign-in|secret setting/], [{ deleteCookies: 3 }, /"deleteCookies"/], [{ windowSize: { width: 5, height: 5 } }, /"windowSize"/], [{ clock: 'soon' }, /"clock"/], [{ clockForward: -1 }, /"clockForward"/], [{ location: { latitude: 100, longitude: 0 } }, /"location"/], [{ newTab: 'javascript:alert(1)' }, /whole address/], [{ newTab: 'file:///etc/hosts' }, /whole address/],
    [{ upload: [{ name: 'a' }], into: L }, /"upload"/], [{ upload: [{ name: 'a', text: 'x', path: '/etc' }], into: L }, /"upload"/], [{ upload: [{ name: 'a', base64: '???' }], into: L }, /"upload"/], [{ choose: [{}], from: L }, /"choose"/], [{ dialog: 'accept', says: 'a', saysExactly: 'b' }, /not both/], [{ remember: 'N', count: L, read: 'held' }, /"count" alone/], [{ remember: 'N' }, /locator/], [{ remember: 'N', on: L, read: 'property:a.b.c' }, /"read"/], [{ remember: 'N', on: L, read: 'style:a b' }, /"read"/],
    [{ check: 'property', on: L, name: 'constructor.constructor', is: 'x' }, /"name" is a property/], [{ check: 'property', on: L, name: 'a' }, /needs one of/], [{ check: 'size', on: L, name: 'depth', is: 1 }, /width, height/], [{ check: 'style', on: L, name: 'COLOR', is: 'x' }, /"name" is a style/], [{ check: 'cookie', is: 'x' }, /"name"/], [{ check: 'storage', name: 'a', session: 'yes', is: 'x' }, /"session"/], [{ check: 'address', part: 'user', is: 'x' }, /"part"/],
    [{ check: 'anyOf', checks: [ok] }, /2 to 8/], [{ check: 'anyOf', checks: [ok, { click: L }] }, /check 2 of "anyOf": it is a check/], [{ check: 'anyOf', checks: [ok, { check: 'anyOf', checks: [ok, ok] }] }, /one of shown/], [{ check: 'anyOf', checks: [ok, { check: 'count', on: L, atLeast: 0 }] }, /cannot fail/], [{ check: 'anyOf', checks: [ok, { check: 'text', on: L }] }, /needs one of/], [{ check: 'anyOf', checks: [ok, { ...ok, src: 'a:1' }] }, /does not go/], [{ check: 'request', address: '/a', status: [1] }, /"status"/], [{ check: 'request', address: '/a', same: false }, /"same"/],
    [{ click: { css: 'a', checked: true } }, /goes with "role"/], [{ click: { role: 'heading', level: 'x' } }, /"level"/], [{ click: { css: 'a', or: { css: 'x >> y' } } }, /in "or"/], [{ click: { css: 'a', hasNotText: { pattern: '(a+)+$' } } }, /repeats a group/], [{ click: { css: 'a', prefer: true } }, /not part of a locator/], [{ click: { text: { pattern: 'a', plain: 'a' } } }, /not part of a pattern/],
  ]) assert.match(said(withSteps(step)), re, JSON.stringify(step));
});

test('pieces, forEach and rows are written out; a step knows which call it came from', () => {
  const d = doc({
    pieces: [{ id: 'signIn', title: 'Sign in', defaults: { user: 'maya' }, steps: [{ type: '${user}', into: { label: 'User' } }, { use: 'go' }] }, { id: 'go', steps: [{ click: { role: 'button', name: 'Go' } }] }],
    tests: [{ id: 't', title: 'Buys ${n}', from: [{ file: 'a', test: 'b' }], rows: [{ n: 'Shirt', tags: ['a', 'b'] }, { n: 'Hat', tags: ['c'] }], steps: [{ use: 'signIn' }, { use: 'signIn', with: { user: '${n}' } }, { forEach: '${tags}', as: 't', steps: [{ click: { text: '${t} ${number}/${index}' } }] }, { repeat: 2, steps: [{ press: 'Tab' }] }, { ifShown: L, steps: [{ use: 'go' }] }] }],
  });
  assert.equal(said(d), '');
  const [a, b] = testsOf(d);
  assert.deepEqual([a.key, a.title, b.key, b.title], ['t#1', 'Buys Shirt', 't#2', 'Buys Hat']);
  assert.deepEqual(a.steps.map(s => s.type ?? s.click?.text ?? s.click?.name ?? s.press ?? 'if'), ['maya', 'Go', 'Shirt', 'Go', 'a 1/0', 'b 2/1', 'Tab', 'Tab', 'if']);
  assert.deepEqual(a.steps.slice(0, 4).map(s => [s.pieces.map(p => p.id).join(' > '), s.pieces[0].call, s.pieces[0].with.user]), [['signIn', 1, 'maya'], ['signIn > go', 1, 'maya'], ['signIn', 3, 'Shirt'], ['signIn > go', 3, 'Shirt']]);
  assert.equal(a.steps.at(-1).steps[0].pieces[0].id, 'go');
  assert.equal(countSteps(a.steps), 11);
  assert.deepEqual(testsOf(doc({ tests: [{ ...doc().tests[0], title: 'Same', rows: [{ name: 'x' }, {}] }] })).map(t => t.title), ['Same (x)', 'Same (row 2)']);
  assert.throws(() => expand([{ use: 'loop' }], { pieces: [{ id: 'loop', steps: [{ use: 'loop' }] }] }), /too deep/);
  assert.match(said(doc({ pieces: [{ id: 'loop', steps: [{ use: 'loop' }] }], tests: [{ ...doc().tests[0], steps: [{ use: 'loop' }] }] })), /too deep/);
});

test('a file cannot be made to grow without end', () => {
  const quick = (d, re) => { const t = Date.now(); assert.match(said(d), re); assert.ok(Date.now() - t < 4000, `${Date.now() - t} ms`); };
  const many = (n) => Array.from({ length: n }, (_, i) => i);
  quick(withSteps({ forEach: many(200), as: 'y', steps: [{ forEach: many(200), as: 'z', steps: [{ forEach: many(200), as: 'x', steps: [{ press: 'Tab' }] }] }] }), /more than 3000 steps/);
  quick(doc({ tests: many(60).map(i => ({ ...doc().tests[0], id: `t${i}`, rows: many(200).map(() => ({})) })) }), new RegExp(`more than ${LIMITS.tests} tests`));
  quick(withSteps({ repeat: 50, steps: [{ repeat: 50, steps: [{ repeat: 2, steps: [{ press: 'Tab' }] }] }] }), /more than 3000 steps/);
  // Many tests that are each too long: the whole file stops at the total.
  quick(doc({ tests: many(1500).map(i => ({ ...doc().tests[0], id: `t${i}`, steps: [{ repeat: 50, steps: [{ repeat: 50, steps: [{ repeat: 50, steps: [{ press: 'Tab' }] }] }] }] })) }), /too large/);
  // Pieces that hold nothing but pieces.
  const doubling = many(11).map(i => ({ id: `p${i}`, steps: i === 10 ? [{ press: 'Tab' }] : many(8).map(() => ({ use: `p${i + 1}` })) }));
  quick(doc({ pieces: doubling, tests: [{ ...doc().tests[0], steps: [{ use: 'p0' }] }] }), /more than 3000 steps|too large/);
  // Texts that double with every piece they pass through.
  const growing = many(10).map(i => ({ id: `g${i}`, steps: i === 9 ? [{ type: '${a}', into: L }] : [{ use: `g${i + 1}`, with: { a: '${a}${a}${a}${a}' } }] }));
  quick(doc({ pieces: growing, tests: [{ ...doc().tests[0], steps: [{ use: 'g0', with: { a: 'x'.repeat(2000) } }] }] }), /longer than 20000 characters once its parameters/);
  quick(doc({ pieces: [{ id: 'p', steps: [{ type: '${a}', into: L }] }], tests: [{ ...doc().tests[0], rows: many(200).map(() => ({ a: 'x'.repeat(19000) })), steps: many(20).map(() => ({ use: 'p', with: { a: '${a}' } })) }] }), /too large/);
});

test('what a parameter puts into a step is judged as if it had been written there', () => {
  const given = (steps, over = {}) => said(doc({ pieces: [{ id: 'go', steps: [{ open: '${url}' }] }, { id: 'press', steps: [{ press: '${key}' }] }, { id: 'find', steps: [{ click: { css: '${css}' } }] }, { id: 'role', steps: [{ click: { role: '${r}' } }] }, { id: 'say', steps: [{ check: 'text', on: L, matches: '${p}' }] }, { id: 'in', steps: [{ ifShown: { css: '${css}' }, steps: [{ click: L }] }] }, { id: 'pw', steps: [{ type: '${p}', into: { label: 'Password' } }] }, { id: 'find2', steps: [{ click: { text: '${t}' } }] }], tests: [{ ...doc().tests[0], steps }], ...over }));
  assert.equal(given([{ use: 'go', with: { url: 'https://x.test/' } }, { use: 'press', with: { key: 'Enter' } }, { use: 'find', with: { css: '#a' } }, { use: 'role', with: { r: 'button' } }, { use: 'say', with: { p: '^a' } }, { use: 'pw', with: { p: '{{PASSWORD}}' } }, { use: 'find2', with: { t: { pattern: '^a' } } }]), '');
  for (const [steps, re] of [[[{ use: 'go', with: { url: 'javascript:alert(1)' } }], /in the piece “go”.*whole address/], [[{ use: 'go', with: { url: 'file:///etc/passwd' } }], /whole address/], [[{ use: 'press', with: { key: 'Enter key' } }], /one key/], [[{ use: 'find', with: { css: 'li:has-text("x")' } }], /hasText/], [[{ use: 'role', with: { r: 'Button!' } }], /ARIA role/], [[{ use: 'say', with: { p: '(a+)+' } }], /cannot be used/], [[{ use: 'in', with: { css: 'a >> b' } }], /use "in"/], [[{ use: 'pw', with: { p: 'hunter2' } }], /a password is written into the file/], [[{ use: 'find2', with: { t: { pattern: '(a|a)*' } } }], /cannot be used/], [[{ use: 'find2', with: { t: 7 } }], /"text" is a text/]]) assert.match(given(steps), re, JSON.stringify(steps));
  assert.equal(given([{ use: 'pw', with: { password: 'not the password', wrongOnPurpose: true } }], { pieces: [{ id: 'pw', steps: [{ type: '${password}', into: { label: 'Password' } }] }] }), '');
  // A note that is about something else explains nothing: one on the step around it, or one beside another value.
  const around = { pieces: [{ id: 'pw', steps: [{ type: '${p}', into: { label: 'Password' } }] }, { id: 'outer', steps: [{ use: 'pw', with: { p: 'hunter2' } }] }] };
  assert.match(given([{ use: 'outer', note: 'signs in' }], around), /a password is written into the file/); assert.match(given([{ use: 'outer', with: { x: 'other' }, note: 'signs in' }], around), /a password is written into the file/);
  assert.match(given([{ use: 'go', with: { url: '${u}' } }], { tests: [{ ...doc().tests[0], rows: [{ u: 'https://x.test/' }, { u: 'data:text/html,x' }], steps: [{ use: 'go', with: { url: '${u}' } }] }] }), /row 2, in the piece “go”/);
});

test('parameters fill texts, whole values and lists, and nothing of the language behind them', () => {
  const scope = { a: 'x', n: 5, list: [1, 2], o: { b: 'y' } };
  assert.deepEqual(fillIn({ t: '${a}-${o.b}', n: '${n}', l: '${list}', deep: ['${a}'], miss: '${nope}' }, scope), { t: 'x-y', n: 5, l: [1, 2], deep: ['x'], miss: '${nope}' });
  for (const path of ['constructor', '__proto__', 'constructor.constructor', 'a.length', 'toString']) assert.equal(fillIn(`\${${path}}`, scope), `\${${path}}`, path);
  const odd = JSON.parse('{"__proto__":{"polluted":1},"a":"${a}"}');
  fillIn(odd, scope);
  assert.equal({}.polluted, undefined);
});

test('patterns that could be made to run for ever are refused', () => {
  for (const p of ['', '(', '(a+)+', '(a*)*b', '([a-z]+)*$', '(\\d+)\\1', '(?<n>a)\\k<n>', 'x'.repeat(301), '((a+))+', '(?:(a)|b)+', '(a|a)*', '(a?)+', '(a{1,3})*', '(?:a+b){2,}', '((a|b)c)+', '/(a+)+/i', '.*a.*b.*c.*d.*e.*f.*g.*h.*i', 'a{5000}', '(a+){2}', '[]|(a+)+$', '[^](a+)+$[x]', '[^]]*(a+)+', '[]a]+(b+)+']) assert.ok(patternProblem(p), p);
  for (const p of ['^Order #\\d+$', '(Save|Add)', 'a{2,3}', '[a-z]+', '\\$\\d+\\.\\d{2}', '/save/i', '.*inventory.*', '(your )?cart', '(ab)+', '(?:\\d{3})+', '^(?=.*a)b', '[(+*]+', '\\(a+\\)', 'a|b+', '(?:a|b)?', '\\d+ items?', '[\\]+]+x', '[^]a', '[]|a']) assert.equal(patternProblem(p), null, p);
});

test('locators read as words and as code', () => {
  const cases = [
    [{ role: 'button', name: 'Save' }, 'Save', 'button "Save"'], [{ label: 'Email address' }, 'Email address', 'label "Email address"'], [{ testId: 'add-to-cart', attr: 'data-test' }, 'add to cart', 'data-test="add-to-cart"'],
    [{ css: '#first-name' }, 'first name', '#first-name'], [{ css: ".card [data-test='price']" }, 'price', ".card [data-test='price']"], [{ css: '.x > li' }, '', '.x > li'], [{ xpath: '//a' }, '', '//a'],
    [{ text: 'Remove', in: { css: '.card', hasText: 'Shirt' } }, 'Remove', 'text "Remove" in .card with the text "Shirt"'], [{ css: 'li', nth: 0 }, '', 'li (number 1)'], [{ css: 'li', nth: -1 }, '', 'li (the last)'], [{ role: 'link', name: { pattern: '^Buy' } }, '', 'link "/^Buy/"'],
  ];
  for (const [l, words, code] of cases) { assert.deepEqual([locatorWords(l), locatorCode(l)], [words, code]); assert.deepEqual(locatorProblems(l), [], JSON.stringify(l)); }
});

test('a check is what can be false', () => {
  for (const s of [{ check: 'shown', on: L }, { waitForAddress: '/x' }, { call: { url: '/x' }, status: 200 }, { database: {}, rows: { is: 1 } }, { dialog: 'accept', says: 'x' }]) assert.equal(isCheck(s), true, JSON.stringify(s));
  for (const s of [{ click: L }, { call: { url: '/x' } }, { dialog: 'accept' }, { remember: 'A', on: L }]) assert.equal(isCheck(s), false, JSON.stringify(s));
  assert.equal(countChecks([{ check: 'shown' }, { ifShown: L, steps: [{ check: 'shown' }, { click: L }] }]), 2);
});

const FULL = (over = {}) => ({ format: 'replayable-migration/1', source: { framework: 'playwright' }, settings: [], pieces: [], notConverted: [], tests: [{ id: 'a', title: 'A test', from: [{ file: 'a.ts', test: 'a' }], steps: [{ reload: true }] }], ...over });
const wrongIn = (over) => problemsOf(FULL(over)).map(p => p.what).join(' | ');
const withStep = (...steps) => wrongIn({ tests: [{ ...FULL().tests[0], steps }] });

test('a secret is refused wherever it stands, and what is wrong on purpose says so', () => {
  for (const s of [
    { type: 'hunter2', into: { css: '#pw' } }, { type: 'hunter2', into: { label: 'Passcode' } }, { type: 'hunter2', into: { testId: 'userPass' } }, { type: 'hunter2', into: { css: '#password' }, note: 'it is fine, really' },
    { call: { method: 'POST', url: 'https://x.test/login', body: { user: 'maya', password: 'hunter2' } }, status: 200 }, { call: { method: 'POST', url: 'https://x.test/login', body: '{"user":"maya","password":"hunter2"}' }, status: 200 },
    { call: { method: 'POST', url: 'https://x.test/login', body: 'user=maya&password=hunter2' }, status: 200 }, { call: { method: 'GET', url: 'https://x.test/a?api_key=abc123' }, status: 200 }, { call: { method: 'GET', url: 'https://x.test/a', headers: { 'X-Auth-Token': 'abc' } }, status: 200 },
    { open: 'https://maya:hunter2@x.test/' }, { open: 'https://x.test/?token=abc' }, { check: 'text', on: { css: '#a' }, is: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.x' }, { click: { css: '#a' }, note: 'use ghp_abcdefghijklmnopqrstuvwx0123' },
    { use: 'p', with: { password: 'hunter2' } }, { click: { css: '#a' }, note: 'jwt_eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0' }, { type: 'x.eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0.sig', into: { css: '#a' } },
  ]) assert.match(wrongIn({ pieces: [{ id: 'p', steps: [{ type: '${password}', into: { css: '#x' } }], defaults: { password: '{{PASSWORD}}' } }], settings: [{ name: 'PASSWORD', secret: true }], tests: [{ ...FULL().tests[0], steps: [s] }] }), /secret setting/, JSON.stringify(s));
  assert.match(wrongIn({ tests: [{ ...FULL().tests[0], rows: [{ user: 'a', password: 'x1' }], steps: [{ reload: true }] }] }), /secret setting/);
  assert.match(wrongIn({ settings: [{ name: 'LOGIN_CREDENTIAL', value: 'x' }] }), /looks like a secret/);
  // Said to be wrong on purpose: on the step, on what is handed over, on the row.
  assert.equal(withStep({ type: 'wrong', into: { css: '#password' }, wrongOnPurpose: true }), '');
  assert.equal(wrongIn({ pieces: [{ id: 'p', steps: [{ type: '${password}', into: { css: '#password' } }] }], tests: [{ ...FULL().tests[0], steps: [{ use: 'p', with: { password: 'wrong', wrongOnPurpose: true } }] }] }), '');
  assert.equal(wrongIn({ tests: [{ ...FULL().tests[0], rows: [{ password: 'wrong', wrongOnPurpose: true }], steps: [{ type: '${password}', into: { css: '#password' } }] }] }), '');
  // What is let through is what is shown, also when it only comes together when it is written out.
  const let1 = (doc) => typedOnPurpose(FULL(doc)).map(x => x.text);
  assert.deepEqual(let1({ pieces: [{ id: 'p', steps: [{ type: '${p}', into: { css: '#password' }, wrongOnPurpose: true }] }], tests: [{ ...FULL().tests[0], steps: [{ use: 'p', with: { p: 'letmein' } }] }] }), ['letmein']);
  assert.deepEqual(let1({ tests: [{ ...FULL().tests[0], rows: [{ password: 'a1', wrongOnPurpose: true }, { password: '{{PASSWORD}}' }], steps: [{ ifShown: { css: '#x' }, steps: [{ type: '${password}', into: { css: '#password' } }] }] }] }), ['a1']);
  // It exempts the password beside it and nothing else: no key by its shape, no address, nothing sent, nothing further down.
  for (const s of [{ type: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0', into: { css: '#password' }, wrongOnPurpose: true }, { use: 'p', with: { wrongOnPurpose: true, url: 'https://maya:hunter2@x.test/' } }, { use: 'p', with: { wrongOnPurpose: true, more: { password: 'real' } } },
    { call: { method: 'POST', url: 'https://x.test/a', body: { password: 'real', wrongOnPurpose: true } }, status: 200 }, { call: { method: 'POST', url: 'https://x.test/a', body: { a: { pin: 1234, wrongOnPurpose: true } } }, status: 200 }, { use: 'p', with: { pin: 1234 } }]) assert.notEqual(wrongIn({ pieces: [{ id: 'p', steps: [{ reload: true }] }], tests: [{ ...FULL().tests[0], steps: [s] }] }), '', JSON.stringify(s));
  assert.match(wrongIn({ tests: [{ ...FULL().tests[0], rows: [{ second: 'x1', wrongOnPurpose: true }], steps: [{ type: '${second}', into: { css: '#password' } }] }] }), /a password is written/, 'only what is named like one');
  // Names that only look like one.
  for (const s of [{ type: 'Ada', into: { label: 'Passenger name' } }, { type: '7', into: { css: '#compass' } }, { open: 'https://x.test/?pinned=1&tokenless=yes'.replace('tokenless', 'sorted') }, { call: { method: 'POST', url: 'https://x.test/a', body: { password: '{{PASSWORD}}', note: 'x' } }, status: 200 }]) assert.equal(wrongIn({ settings: [{ name: 'PASSWORD', secret: true }], tests: [{ ...FULL().tests[0], steps: [s] }] }), '', JSON.stringify(s));
});

test('a password an API call sends that is wrong on purpose is said beside the call: its body\'s own passwords, nothing else', () => {
  // pw-ts-expandtesting users_api.spec.ts:287: newPassword: '123', expecting 400.
  const call = (body, more = {}, inCall = {}) => ({ call: { method: 'POST', url: '{{BASE_URL}}/api/users/change-password', headers: { 'X-Auth-Token': '{{TOKEN}}' }, body, ...inCall }, status: 400, ...more });
  const settings = [{ name: 'BASE_URL', value: 'https://x.test' }, { name: 'TOKEN', secret: true }, { name: 'PASSWORD', secret: true }];
  const steps = (...s) => wrongIn({ settings, tests: [{ ...FULL().tests[0], steps: s }] });
  const short = { currentPassword: '{{PASSWORD}}', newPassword: '123' };
  assert.equal(steps(call(short, { wrongOnPurpose: true })), '');
  assert.match(steps(call(short)), /“newPassword” has a value there: make it a secret setting and write \{\{NAME\}\}\. One that is wrong on purpose has "wrongOnPurpose": true beside "call"/);
  assert.match(steps(call(short, {}, { wrongOnPurpose: true })), /"wrongOnPurpose" stands beside "call", not in it/);
  assert.match(steps(call({ ...short, wrongOnPurpose: true })), /not on what is sent/);
  assert.match(steps(call(short, { wrongOnPurpose: false })), /"wrongOnPurpose" is true, or left out/);
  // Not a header, not the address, nothing further down in the body, no body written as a text, no key by its shape;
  // and only a step: a "with" that holds a call is no call.
  for (const s of [call({ ...short }, { wrongOnPurpose: true }, { headers: { 'X-Password': 'abc1' } }), call(short, { wrongOnPurpose: true }, { url: 'https://maya:hunter2@x.test/a' }), call(short, { wrongOnPurpose: true }, { url: '{{BASE_URL}}/a?token=abc1' }),
    call({ user: { password: 'x1' } }, { wrongOnPurpose: true }), call('newPassword=123', { wrongOnPurpose: true }), call('{"newPassword":"123"}', { wrongOnPurpose: true }), call({ newPassword: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0In0' }, { wrongOnPurpose: true }),
    { use: 'p', with: { wrongOnPurpose: true, call: { body: { password: 'real' } } } }]) assert.notEqual(wrongIn({ settings, pieces: [{ id: 'p', steps: [{ reload: true }] }], tests: [{ ...FULL().tests[0], steps: [s] }] }), '', JSON.stringify(s));
  // Inside a body, a row or a "with" that says so gives it.
  assert.match(steps(call({ user: { password: 'x1' } })), /given by a row or a "with" that says so, and written \$\{name\} here/);
  // What is let through is shown: as written, and as it comes out of a piece; never a setting a run fills in.
  const let1 = (d) => typedOnPurpose(FULL({ settings, ...d })).map(x => x.text);
  assert.deepEqual(let1({ tests: [{ ...FULL().tests[0], steps: [call(short, { wrongOnPurpose: true })] }] }), ['123']);
  assert.deepEqual(let1({ pieces: [{ id: 'p', steps: [call({ newPassword: '${p}' }, { wrongOnPurpose: true })] }], tests: [{ ...FULL().tests[0], steps: [{ use: 'p', with: { p: 'abc' } }] }] }), ['abc']);
  assert.deepEqual(let1({ tests: [{ ...FULL().tests[0], steps: [call(short)] }] }), []);
});

test('a long text and a pattern that never ends cost nothing', () => {
  const t = Date.now();
  for (const s of [{ type: 'eyJ'.repeat(6600), into: { css: '#a' } }, { type: 'eyJ'.repeat(400000), into: { css: '#a' } }, { open: `https://x.test/?${'a='.repeat(9000)}` }, { call: { method: 'POST', url: 'https://x.test/a', body: 'a'.repeat(19000) }, status: 200 }, { call: { method: 'POST', url: 'https://x.test/a', body: '"a":'.repeat(4800) }, status: 200 }, { click: { css: '#a' }, note: 'Bearer '.repeat(2800) }, { click: { css: '#a' }, note: '://a:'.repeat(3900) },
    { check: 'title', matches: '^(([a-z ])+)+$' }, { check: 'address', matches: '^(([a-z:/.])+)+!$' }, { check: 'list', items: { css: 'li' }, every: { matches: '(x+x+)+y' } },
    { check: 'title', matches: `${'.?'.repeat(140)}!` }, { check: 'title', matches: `${'.{0,900}'.repeat(30)}!` }, { check: 'address', matches: `^${'.?'.repeat(20)}${'.*'.repeat(8)}!$` }, { check: 'address', matches: `${'(a|b)?'.repeat(20)}!` }]) withStep(s);
  assert.match(withStep({ check: 'title', matches: '.?'.repeat(40) }), /may be there or not/); assert.match(withStep({ check: 'title', matches: '(.|x)'.repeat(40) }), /alternatives/); assert.match(withStep({ check: 'title', matches: '.{0,900}'.repeat(9) }), /open-ended|may be there or not/); assert.equal(withStep({ check: 'title', matches: '^Order #\\d{1,3}(-\\d{4})? of .+$' }), '');
  assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
});

test('a pattern that everything matches is found without running it, and every entry costs something', () => {
  const says = (matches) => wrongIn({ tests: [{ ...FULL().tests[0], steps: [{ check: 'text', on: { css: '#a' }, matches }] }] });
  for (const p of ['.*.*.*.*.*', 'a?b?c?d?e?f?', '(?:|x)(?:|y)(?:|z)(?:|w)(?:|v)', '^.*.*.*.*.*', '[a-z]*\\d*\\s*x?y?', '(a|b*)?c{0,3}d?e?f?', '^.*.*.*.*.*$', '^a$|.*.*.*.*.*', '^(?:a?|.*)b?c?d?e?$', '^[\\s\\S]*a?b?c?d?$', '(?:^a?b?c?$)?d?e?f?']) assert.match(String(says(p)), /cannot fail/, p);
  for (const p of ['^a?b?c?d?e?f?$', '.*.*.*.*.*x', '\\d+.*.*.*.*', '(?=x)a?b?c?d?e?', '\\ba?b?c?d?e?f?', '(?:^a?b?c?d?$)|^e?f?g?$', '^(?:a?b?)c?d?e?$', '^.?a?b?c?d?$', '^[a-z]*\\d*x?y?z?$']) assert.doesNotMatch(String(says(p) || ''), /cannot fail/, p);
  // Run, it would take for ever; read, it takes nothing.
  const many = Array.from({ length: 400 }, () => ({ check: 'text', on: { css: '#a' }, matches: '(?:|z)'.repeat(20) })), t = Date.now();
  wrongIn({ tests: [{ ...FULL().tests[0], steps: many }] }); assert.ok(Date.now() - t < 3000, `${Date.now() - t} ms`);
  const empty = Array.from({ length: 400 }, (_, i) => ({ ...FULL().tests[0], id: `t${i}`, steps: Array.from({ length: 20 }, () => ({ use: 'p' })) }));
  assert.match(String(wrongIn({ pieces: [{ id: 'p', steps: [{ call: { method: 'POST', url: '{{BASE_URL}}/x', body: Array(20000).fill('') } }] }], tests: empty })), /too large/);
});

test('what is let through is found quickly, however much is handed over', () => {
  const many = Object.fromEntries(Array.from({ length: 99 }, (_, i) => [`password${i}`, `x${i}`]));
  const d = FULL({ pieces: [{ id: 'p', steps: Array.from({ length: 200 }, () => ({ type: '${password1}', into: { css: '#a' } })) }], tests: Array.from({ length: 20 }, (_, i) => ({ ...FULL().tests[0], id: `t${i}`, rows: Array.from({ length: 10 }, () => ({ ...many, wrongOnPurpose: true })), steps: [{ use: 'p', with: { ...many, wrongOnPurpose: true } }] })) });
  const t = Date.now(); assert.deepEqual(typedOnPurpose(d).map(x => x.text), ['x1']); assert.ok(Date.now() - t < 4000, `${Date.now() - t} ms`);
  const big = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`k${i}`, 'x']));
  assert.match(wrongIn({ tests: [{ ...FULL().tests[0], rows: [big] }] }), /at most 100 values/); assert.match(wrongIn({ pieces: [{ id: 'p', steps: [{ reload: true }] }], tests: [{ ...FULL().tests[0], steps: [{ use: 'p', with: big }] }] }), /more than 100 values/);
  assert.match(wrongIn({ pieces: [{ id: 'p', defaults: big, steps: [{ reload: true }] }] }), /more than 100 values/); assert.match(wrongIn({ pieces: [{ id: 'p', defaults: { a: { b: big } }, steps: [{ reload: true }] }] }), /more than 100 values/);
  assert.match(wrongIn({ tests: [{ ...FULL().tests[0], steps: [{ use: 'p', with: { ['k'.repeat(101)]: 1 } }] }], pieces: [{ id: 'p', steps: [{ reload: true }] }] }), /longer than 100/);
  // Names count towards what may be written out, like everything else.
  const t2 = Date.now(), heavy = Object.fromEntries(Array.from({ length: 90 }, (_, i) => [`${'password'.repeat(10)}${i}`, 1]));
  assert.match(wrongIn({ pieces: [{ id: 'p', steps: Array.from({ length: 100 }, () => ({ use: 'q', with: heavy })) }, { id: 'q', steps: [{ reload: true }] }], tests: Array.from({ length: 400 }, (_, i) => ({ ...FULL().tests[0], id: `t${i}`, steps: Array.from({ length: 5 }, () => ({ use: 'p' })) })) }), /secret setting|too large/); assert.ok(Date.now() - t2 < 15000, `${Date.now() - t2} ms`);
});

test('a wrong text is written as it is, the path alone has its own words, a range of lines is left out', () => {
  const step = (x) => wrongIn({ settings: [{ name: 'BASE_URL', value: 'https://x.test' }, { name: 'PASSWORD', secret: true }], tests: [{ ...FULL().tests[0], steps: [x] }] });
  assert.match(step({ type: '{{PASSWORD}}', into: { css: '#password' }, wrongOnPurpose: true }), /written as the code has it/); assert.equal(step({ type: 'nope', into: { css: '#password' }, wrongOnPurpose: true }), '');
  for (const ok of [{ check: 'address', part: 'path', is: '/cart' }, { check: 'address', part: 'path', contains: '/cart' }]) assert.equal(step(ok), '', JSON.stringify(ok));
  for (const no of [{ check: 'address', part: 'path', is: 'cart' }, { check: 'address', part: 'path', contains: '{{BASE_URL}}' }, { check: 'address', part: 'user', is: '/x' }]) assert.match(step(no), /"part"/, JSON.stringify(no));
  const left = (n) => wrongIn({ notConverted: [{ file: 'a.ts', what: 'the last part of it', why: 'that branch never runs', ...n }] });
  assert.equal(left({ line: 4, to: 9 }), ''); for (const n of [{ to: 9 }, { line: 4, to: 3 }, { line: 4, to: 999 }]) assert.match(left(n), /"to" is the last line/);
  assert.match(left({ all: 'settings', line: 4 }), /leave "line" and "test" out/);
});

test('an option is chosen, not clicked', () => {
  const step = (x) => wrongIn({ tests: [{ ...FULL().tests[0], steps: [x] }] });
  for (const l of [{ css: 'option' }, { css: '#sort option[value="lohi"]' }, { css: 'select > option.x:checked' }, { xpath: "//option[text() = 'Price (low to high)']" }, { xpath: '//select/option[2]' }, { xpath: "//select[@id='a']/option" }, { xpath: "//option[text()='a/b']" }, { xpath: '(//select/option)[2]' }, { xpath: '//select[1]/descendant::option[../@id][1]' }, { css: "option[value='a b']" }]) assert.match(step({ click: l }), /chosen, not clicked/, JSON.stringify(l));
  // However long it is.
  const t0 = Date.now(); for (const x of ['//option' + '[]'.repeat(400), '//option' + '[x]'.repeat(300) + '!', '('.repeat(900), `${'['.repeat(400)}option${']'.repeat(400)}`]) { step({ click: { xpath: x } }); step({ click: { css: x } }); } assert.ok(Date.now() - t0 < 1500, `${Date.now() - t0} ms`);
  for (const l of [{ role: 'option', name: 'A' }, { css: '.option' }, { css: '[role=option]' }, { css: '#option' }, { css: 'option-list button' }, { xpath: "//li[@role='option']" }, { xpath: '//option/../button' }]) assert.equal(step({ click: l }), '', JSON.stringify(l));
});

test('an id that Replayable makes itself is refused, and so is a part that is no folder', () => {
  const id = (x) => wrongIn({ tests: [{ ...FULL().tests[0], id: x }] });
  for (const x of ['shared:signIn:44136fa3', 'Shared:x', 'e2e::one', 'one#2', 'a@@b']) assert.match(id(x), /id/, x);
  for (const x of ['one', 'cart-adds', 'a.b/c_d:e']) assert.equal(id(x), '', x);
  assert.match(wrongIn({ tests: [{ ...FULL().tests[0], rows: [{ id: 'a::b' }] }] }), /"id" of a row/);
  // A row without an id is known by its number: no other row may be called that.
  assert.match(wrongIn({ tests: [{ ...FULL().tests[0], rows: [{ id: '2' }, { name: 'b' }] }] }), /"id" of a row/); assert.match(wrongIn({ tests: [{ ...FULL().tests[0], rows: [{ name: 'a' }, { id: 1 }] }] }), /"id" of a row/);
  for (const x of ['x::one', 'shared:x']) assert.match(wrongIn({ pieces: [{ id: x, steps: [{ reload: true }] }] }), /a piece has an id/, x);
  for (const part of ['shared:x', ' Shared:x', 'e2e::shared:x', 'a@@b', 7, 'a\nb']) assert.match(wrongIn({ source: { framework: 'playwright', part } }), /"source\.part"/, String(part));
});

test('a check that cannot fail is refused; one that only says little is not', () => {
  for (const s of [{ check: 'shown', on: { css: 'body' } }, { check: 'shown', on: { css: 'html > body' } }, { check: 'shown', on: { xpath: '//body' } }, { check: 'enabled', on: { css: '*' } }, { check: 'count', on: { css: '.a' }, atLeast: 0 }, { check: 'title', matches: '.*' }, { check: 'text', on: { css: '#a' }, matches: '^.*$' },
    { check: 'address', matches: '^https?://' }, { check: 'address', contains: 'http' }, { check: 'list', items: { css: 'li' }, every: { matches: '.*' } }]) assert.match(withStep(s), /cannot fail/, JSON.stringify(s));
  for (const s of [{ check: 'shown', on: { css: 'body', hasText: 'Saved' } }, { check: 'shown', on: { css: 'body.dark' } }, { check: 'title', matches: '.+' }, { check: 'count', on: { css: '.a' }, atLeast: 1 }, { check: 'address', contains: '/cart' }, { check: 'text', on: { css: 'body' }, contains: 'Saved' }, { check: 'list', items: { css: 'li' }, every: { matches: '.*' }, count: { is: 3 } }]) assert.equal(withStep(s), '', JSON.stringify(s));
});

test('a scan leaves out what the code leaves out, a picture is of the whole page or lets a share differ: as words of their own, never one that cannot fail', () => {
  const step = (s) => said(withSteps({ open: 'https://x.test/' }, s));
  for (const s of [{ check: 'accessible', ignore: ['iframe', '[data-testid="sort-filter"]'], failOn: 'critical' }, { check: 'accessible', on: { css: 'body' }, ignore: ['main .ad'] }, { check: 'looksSame', whole: true }, { check: 'looksSame', whole: true, ignore: ['.clock'], mayDiffer: { share: 0.02 } },
    { check: 'looksSame', on: L, mayDiffer: { share: 0 } }, { check: 'accessible', on: { css: 'main' }, ignore: ['mainly'] },
    // axe's best-practice rules, where the code runs them (the suite of the review of 2026-12-06: a scan with the tag best-practice).
    { check: 'accessible', standard: 'wcag21aa', failOn: 'critical', bestPractice: true }]) assert.equal(step(s), '', JSON.stringify(s));
  for (const [s, what] of [
    // A typing mistake that would scan everything, or leave a check at its usual level unnoticed.
    [{ check: 'accessible', ignore: [] }, /"ignore" is a list of 1 to 20 CSS selectors/], [{ check: 'accessible', ignore: 'iframe' }, /"ignore" is a list/], [{ check: 'accessible', ignore: [7] }, /"ignore" is a list/], [{ check: 'accessible', ignore: ['{{PART}}'] }, /without \{\{NAME\}\}/],
    [{ check: 'accessible', ignore: Array.from({ length: 21 }, (_, i) => `#a${i}`) }, /1 to 20/], [{ check: 'accessible', bestPractice: 'yes' }, /"bestPractice" is true/], [{ check: 'accessible', bestPractice: false }, /"bestPractice" is true/], [{ check: 'looksSame', bestPractice: true }, /"bestPractice" does not go with "check looksSame"/],
    [{ check: 'looksSame', whole: false }, /"whole" is true/], [{ check: 'looksSame', whole: 'yes' }, /"whole" is true/], [{ check: 'looksSame', on: L, whole: true }, /"whole" goes without "on"/],
    [{ check: 'looksSame', mayDiffer: {} }, /"mayDiffer" is \{ "share": 0\.02 \}/], [{ check: 'looksSame', mayDiffer: 0.02 }, /"mayDiffer" is/], [{ check: 'looksSame', mayDiffer: { share: '2%' } }, /"share" is a number from 0 to under 1/], [{ check: 'looksSame', mayDiffer: { share: 1 } }, /"share" is a number/], [{ check: 'looksSame', mayDiffer: { share: -0.1 } }, /"share" is a number/],
    [{ check: 'looksSame', mayDiffer: { share: 0.02, points: 100 } }, /"points" is not part of "mayDiffer"/], [{ check: 'looksSame', mayDiffer: { share: 0.02, perPoint: 0.2 } }, /"perPoint" is not part of "mayDiffer"/], [{ check: 'accessible', whole: true }, /"whole" does not go with "check accessible"/], [{ check: 'shown', on: L, mayDiffer: { share: 0.1 } }, /"mayDiffer" does not go with "check shown"/],
    // Checks that cannot fail: a scan with nothing left in it, a picture half of which may change.
    [{ check: 'accessible', ignore: ['body'] }, /cannot fail \(it leaves the whole page out\)/], [{ check: 'accessible', ignore: ['.ad', ' * '] }, /cannot fail \(it leaves the whole page out\)/], [{ check: 'accessible', ignore: [':root'] }, /cannot fail/],
    [{ check: 'accessible', on: { css: 'main form' }, ignore: ['main'] }, /cannot fail \(it leaves out the part it scans\)/], [{ check: 'accessible', on: { css: '#checkout' }, ignore: ['#checkout'] }, /it leaves out the part it scans/],
    [{ check: 'looksSame', mayDiffer: { share: 0.5 } }, /cannot fail \(half the picture may change\)/], [{ check: 'looksSame', whole: true, mayDiffer: { share: 0.95 } }, /half the picture may change/],
  ]) assert.match(step(s), what, JSON.stringify(s));
});

test('what drives the browser is named; a guard is a check\'s; a reason is a sentence; a row has an id of its own', () => {
  assert.match(wrongIn({ source: {} }), /"framework" names what drives the browser/); assert.match(wrongIn({ source: { framework: 'pytest' } }), /which runs the tests\. Name what drives the browser/);
  for (const f of ['playwright', 'selenium', 'Robot Framework', 'cypress', 'webdriverio']) assert.equal(wrongIn({ source: { framework: f } }), '', f);
  assert.equal(withStep({ check: 'text', on: { css: '#env' }, is: 'staging', guard: true }), ''); assert.match(withStep({ click: { css: '#a' }, guard: true }), /"guard" does not go with "click"/);
  assert.match(wrongIn({ notConverted: [{ file: 'a', what: 'x', why: 'y' }] }), /a person reads it/); assert.match(wrongIn({ notConverted: [{ file: 'a', what: 'the whole file', why: 'unsupported' }] }), /a person reads it/);
  const rows = (...r) => wrongIn({ tests: [{ ...FULL().tests[0], rows: r }] });
  assert.equal(rows({ id: 'locked', n: 1 }, { id: 'unknown', n: 2 }, { n: 3 }), ''); assert.match(rows({ id: 'a' }, { id: 'a' }), /its own in the test/); assert.match(rows({ id: 'a b' }), /its own in the test/);
  assert.deepEqual(testsOf(FULL({ tests: [{ ...FULL().tests[0], rows: [{ id: 'locked' }, { n: 2 }] }] })).map(t => t.key), ['a#locked', 'a#2']);
});

test('checks inside a condition are counted apart', () => {
  const steps = testsOf(FULL({ tests: [{ ...FULL().tests[0], steps: [{ check: 'title', is: 'A' }, { ifShown: { css: '#a' }, steps: [{ check: 'title', is: 'B' }, { repeat: 2, steps: [{ check: 'title', is: 'C' }] }] }] }] }))[0].steps;
  assert.equal(countConditional(steps), 3);
});

test('an API step of the public suites of 2026-12-04: form fields, a field there whatever it holds, more rule words', () => {
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const call = (c, more = {}) => withStep({ call: { method: 'POST', url: 'https://x.test/api', ...c }, ...more });
  // Form fields: an object of texts and numbers; a form with a file is listed.
  assert.equal(call({ headers: FORM, body: { email: '{{UNIQUE_EMAIL}}', qty: 2, ok: true } }), '');
  assert.equal(call({ headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: 'a=1&b=2' }), '', 'a text is sent as it is written');
  assert.match(call({ headers: FORM, body: { items: ['a', 'b'] } }), /a form's fields are texts and numbers: “items” is a list/);
  assert.match(call({ headers: { 'CONTENT-TYPE': 'application/x-www-form-urlencoded' }, body: { a: { b: 1 } } }), /“a” is an object/);
  assert.match(call({ headers: FORM, body: { a: null } }), /“a” is null/);
  assert.match(call({ headers: FORM, body: ['a'] }), /form fields are an object/);
  assert.match(call({ headers: { 'Content-Type': 'multipart/form-data; boundary=x' }, body: { a: 'b' } }), /a form with a file cannot be sent/);
  assert.match(call({ headers: { 'Content-Type': 'multipart/form-data' } }), /a form with a file cannot be sent/, 'whatever the body');
  assert.match(wrongIn({ settings: [{ name: 'PASSWORD', secret: true }], tests: [{ ...FULL().tests[0], steps: [{ call: { method: 'POST', url: 'https://x.test/a', headers: FORM, body: { email: 'a@x.test', password: 'hunter2' } } }] }] }), /“password” has a value there: make it a secret setting/, 'a password written into a field, as before');
  assert.equal(call({ headers: { 'Content-Type': 'application/json' }, body: { items: ['a'] } }), '', 'JSON takes any value');
  // "has": a field of one object, named by names and places.
  const rule = (r) => call({}, { answer: [r] });
  for (const r of [{ at: '$.profile', has: 'bio' }, { has: 'bio' }, { at: '$.items[0]', has: 'a.b' }, { at: "$['a b'].c", has: "it's" }]) assert.equal(rule(r), '', JSON.stringify(r));
  assert.match(rule({ header: 'x', has: 'bio' }), /not a header/);
  for (const at of ['$.items[*]', '$..profile', '$.items[?(@.a)]', '$.items[-1]', '$.a,b', '$.items[0:2]']) assert.match(rule({ at, has: 'bio' }), /names one object by names and places/, at);
  assert.match(rule({ at: '$.profile', has: 3 }), /"has" is the name of a field/); assert.match(rule({ has: ' ' }), /"has" is the name of a field/);
  assert.match(rule({ at: '$.profile', has: 'bio', present: true }), /exactly one of/);
  assert.equal(withStep({ check: 'request', address: '/a', sent: [{ at: '$.user', has: 'bio' }] }), '');
  // "Does not contain": the whole answer as text only. At least and at most: a field.
  assert.equal(rule({ notContains: 'name="quantity[92]"' }), ''); assert.equal(rule({ notContains: 7 }), '');
  assert.match(rule({ at: '$.items', notContains: 'x' }), /"notContains" reads the whole answer as text/);
  assert.match(rule({ header: 'x-a', notContains: 'x' }), /"notContains" reads the whole answer as text/);
  assert.match(rule({ notContains: ' ' }), /"notContains" needs a text/);
  for (const r of [{ at: '$.meta.total', atLeast: 1 }, { at: '$.n', atMost: 5 }, { at: '$.n', atMost: '2.5' }, { at: '$.n', atLeast: '{{N}}' }, { at: '$.n', atMost: 0 }]) assert.equal(withStep({ remember: 'N', count: L }, { call: { url: 'https://x.test/a' }, answer: [r] }), '', JSON.stringify(r));
  assert.match(rule({ atLeast: 1 }), /"atLeast" is about a field of the body: it goes with "at"/); assert.match(rule({ header: 'x', atMost: 1 }), /"atMost" is about a field/);
  assert.match(rule({ at: '$.n', atLeast: 'many' }), /"atLeast" is a number/);
  for (const n of [0, -1, '0']) assert.match(rule({ at: '$.n', atLeast: n }), /holds also for a field that holds nothing/, String(n));
  // "Does not contain" passes where nothing was read: only the answer of a call, which is always read.
  assert.match(withStep({ check: 'request', address: '**/cart/remove', answer: [{ notContains: 'name="quantity[92]"' }] }), /"notContains" goes in the "answer" of a "call": in "answer" of a request check/);
  assert.match(withStep({ check: 'request', address: '/a', sent: [{ notContains: 'x' }] }), /"notContains" goes in the "answer" of a "call": in "sent"/);
  // A form field's name is never filled in by a run.
  assert.match(call({ headers: FORM, body: { '{{CSRF_NAME}}': '{{CSRF_VALUE}}', qty: '2' } }, {}), /a form field's name is written out, a run fills in only values: “\{\{CSRF_NAME\}\}”/);
  assert.equal(call({ headers: FORM, body: { csrf: '{{UNIQUE_TEXT}}', qty: '2' } }), '', 'a value is filled in');
});

test('a rule on a path of several values says only what it can: one of them, how many, none', () => {
  const rule = (r) => withStep({ call: { method: 'GET', url: 'https://x.test/api/items' }, answer: [r] });
  for (const r of [{ at: '$.items[*].status', contains: 'active' }, { at: '$.items[*].id', count: 2 }, { at: '$.items[*].id', present: false }, { at: '$..id', present: false }, { at: '$.items[0].status', isNot: 'deleted' }, { at: '$.id', present: true }, { at: "$['a:b']", isNot: 'x' }, { at: "$['a,b'].c", present: true }]) assert.equal(rule(r), '', JSON.stringify(r));
  for (const at of ['$.items[*].status', '$..status', '$.items[?(@.a)].status', '$.items[0:2].status', '$.a,b']) {
    assert.match(rule({ at, isNot: 'deleted' }), /this check cannot fail as the code's \("isNot" on a path of several values compares their list, which is never one value\)/, at);
    assert.match(rule({ at, present: true }), /"present": true on a path of several values holds when one of them has it\): on .* say "contains" \(one of them is\), "count" \(how many have it\) or "present": false/, at);
  }
  assert.match(withStep({ check: 'request', address: '/a', sent: [{ at: '$.items[*].id', present: true }] }), /holds when one of them has it/, 'in a request check too');
});

test('a check of remembered values compares numbers, never a secret, and can fail', () => {
  const KEPT = { call: { method: 'GET', url: 'https://x.test/cart' }, remember: [{ name: 'TOTAL', at: '$.total' }, { name: 'PRICE', at: '$.price' }, { name: 'BEFORE', at: '$.count' }, { name: 'ITEMS', at: '$.items.length' }] };
  const check = (c, ...before) => withStep(...(before.length ? before : [KEPT]), { check: 'remembered', ...c });
  for (const c of [{ value: '{{TOTAL}}', equalsNumber: '{{PRICE}} + {{PRICE}}' }, { value: '{{BEFORE}}', equalsNumber: '{{TOTAL}} - 1' }, { value: '{{TOTAL}}', equalsNumber: 0 }, { value: '{{TOTAL}}', atLeast: '{{PRICE}}' }, { value: '{{ITEMS}}', moreThan: 0 },
    { value: ' {{TOTAL}} ', lessThan: '-1 + {{PRICE}}' }, { value: '{{TOTAL}}', atMost: '2.5' }, { value: '{{ITEMS}}', atLeast: 1 }]) assert.equal(check(c), '', JSON.stringify(c));
  assert.match(check({ value: '{{TOTAL}}', equalsNumber: '{{PRICE}} * 2' }), /adds and takes away, nothing else: twice a price is "\{\{PRICE\}\} \+ \{\{PRICE\}\}"/);
  for (const v of ['{{PRICE}} / 2', '({{PRICE}} + 1)', '{{PRICE}}+[1]']) assert.match(check({ value: '{{TOTAL}}', equalsNumber: v }), /nothing else/, v);
  for (const v of ['many', '{{PRICE}} 1', '1,000', '', '{{price}}']) assert.match(check({ value: '{{TOTAL}}', equalsNumber: v }), /is a number, a "\{\{NAME\}\}", or several/, v);
  assert.match(check({ value: '{{TOTAL}}', equalsNumber: Array(12).fill('1').join(' + ') }), /adds at most 11 values/);
  assert.match(check({ value: '{{TOTAL}} {{PRICE}}', equalsNumber: 1 }), /"value" is one remembered value/); assert.match(check({ value: 57, equalsNumber: 1 }), /"value" is one remembered value/);
  assert.match(check({ value: '{{TOTAL}}' }), /it needs one of equalsNumber/); assert.match(check({ value: '{{TOTAL}}', atLeast: 1, atMost: 2 }), /more than one way/);
  assert.match(check({ value: '{{TOTAL}}', equalsNumber: 1, is: 1 }), /"is" does not go with "check remembered"/);
  assert.match(check({ value: '{{NOPE}}', equalsNumber: 1 }), /\{\{NOPE\}\} is not in "settings", and no step before it remembers it/);
  // What cannot fail.
  assert.match(check({ value: '{{TOTAL}}', equalsNumber: '{{TOTAL}}' }), /cannot fail \(it compares the value with itself\)/); assert.match(check({ value: '{{TOTAL}}', atLeast: '{{TOTAL}} - 1' }), /cannot fail/);
  for (const c of [{ value: '{{ITEMS}}', atLeast: 0 }, { value: '{{ITEMS}}', atLeast: '-2' }, { value: '{{ITEMS}}', moreThan: -1 }]) assert.match(check(c), /cannot fail \(a length is never less than 0\)/, JSON.stringify(c));
  // What it reads is shown when it is no number: never a secret, a cookie or a sign-in.
  assert.match(check({ value: '{{TOTAL}}', equalsNumber: '{{API_TOKEN}}' }, { call: { url: 'https://x.test/a' }, remember: [{ name: 'TOTAL', at: '$.t' }, { name: 'API_TOKEN', at: '$.n' }] }), /\{\{API_TOKEN\}\} reads like a secret/);
  assert.match(wrongIn({ settings: [{ name: 'LIMIT', secret: true }], tests: [{ ...FULL().tests[0], steps: [KEPT, { check: 'remembered', value: '{{TOTAL}}', atMost: '{{LIMIT}}' }] }] }), /\{\{LIMIT\}\} is a secret setting/);
  for (const kept of [{ name: 'SID', header: 'set-cookie' }, { name: 'SID', header: 'Authorization' }, { name: 'SID', header: 'x-csrf-token' }, { name: 'SID', at: '$.data.apiKey' }, { name: 'SID', at: '$.user.password' }]) assert.match(check({ value: '{{SID}}', equalsNumber: 1 }, { call: { url: 'https://x.test/a' }, remember: [kept] }), /\{\{SID\}\} is kept from what may be a sign-in/, JSON.stringify(kept));
  assert.match(wrongIn({ settings: [{ name: 'DB', secret: true }], tests: [{ ...FULL().tests[0], steps: [{ database: { connection: '{{DB}}', query: 'q' }, remember: [{ name: 'SID', column: 'password_hash' }] }, { check: 'remembered', value: '{{SID}}', equalsNumber: 1 }] }] }), /\{\{SID\}\} is kept from what may be a sign-in/);
  assert.match(check({ value: '{{SID}}', equalsNumber: 1 }, { check: 'request', address: '/a', remember: [{ name: 'SID', header: 'Cookie' }] }), /is kept from what may be a sign-in/);
  assert.equal(check({ value: '{{N}}', equalsNumber: 1 }, { remember: 'N', on: { css: '#count' } }), '', 'what an element shows');
  // Inside a group too: a value kept from a cookie, compared within an "ifShown".
  assert.match(withStep({ call: { url: 'https://x.test/a' }, remember: [{ name: 'SID', header: 'set-cookie' }] }, { ifShown: L, steps: [{ check: 'remembered', value: '{{SID}}', equalsNumber: 1 }] }), /\{\{SID\}\} is kept from what may be a sign-in/);
  // A setting (or a value the run makes up) as the "value" is written in: "Check 5 is 5" cannot fail.
  assert.match(wrongIn({ settings: [{ name: 'ITEMS', value: '5' }], tests: [{ ...FULL().tests[0], steps: [{ check: 'remembered', value: '{{ITEMS}}', equalsNumber: 5 }] }] }), /this check cannot fail \(\{\{ITEMS\}\} is no value a step before it remembers/);
  assert.match(check({ value: '{{RANDOM_NUMBER}}', moreThan: 0 }), /\{\{RANDOM_NUMBER\}\} is no value a step before it remembers/);
  assert.equal(wrongIn({ settings: [{ name: 'ITEMS', value: '5' }], tests: [{ ...FULL().tests[0], steps: [KEPT, { check: 'remembered', value: '{{TOTAL}}', equalsNumber: '{{ITEMS}}' }] }] }), '', 'a setting on the other side is fine');
  assert.match(check({ value: '{{N}}', equalsNumber: 1 }, { remember: 'N', on: { css: '#password' }, read: 'value' }), /is kept from what may be a sign-in/, 'what a password field holds');
});

test('how many more times a failed run is tried: a whole number up to what Replayable does, on the file or on a test', () => {
  assert.equal(MOST_RETRIES, MAX_RETRIES, 'the most the file may say is the most a test may ask for (sessions.retries)');
  const of = (source, own) => doc({ source: { framework: 'playwright', ...(source === undefined ? {} : { retries: source }) }, tests: [{ id: 't1', title: 'A test', from: [{ file: 'a.spec.ts', test: 'a' }], ...(own === undefined ? {} : { retries: own }), steps: [{ open: '{{BASE_URL}}/' }] }] });
  for (const n of [0, 1, 3, null]) { assert.equal(said(of(n)), '', String(n)); assert.equal(said(of(undefined, n)), '', String(n)); }
  for (const bad of [4, -1, '2', 1.5, true, { runMode: 2 }]) {
    assert.match(said(of(bad)), /^file: "source\.retries" is a whole number from 0 to 3: .*where it says more than 3, write 3/, JSON.stringify(bad));
    assert.match(said(of(undefined, bad)), /^test “A test”: "retries" is a whole number from 0 to 3/, JSON.stringify(bad));
  }
  // A test's own number wins over the file's, for every row; nothing said is nothing.
  const rows = (source, own) => testsOf({ ...of(source, own), tests: [{ ...of(source, own).tests[0], title: 'Row ${n}', rows: [{ n: 1 }, { n: 2 }] }] }).map(t => t.retries);
  assert.deepEqual([rows(2, 0), rows(2), rows(undefined, 1), rows()], [[0, 0], [2, 2], [1, 1], [null, null]]);
});

test('values a run makes up with their limits in the name are read; one that does not fit says how it is written', () => {
  const L2 = { css: '#days' };
  assert.equal(said(withSteps({ open: '{{BASE_URL}}/' }, { choose: '{{RANDOM_NUMBER_1_TO_28}}', from: L2 }, { check: 'value', on: L2, is: '{{RANDOM_NUMBER_1_TO_28}}' }, { type: 'Yanis{{RANDOM_LETTERS_5}}', into: L }, { type: '{{TODAY_MINUS_18_YEARS_AND_1_DAY_DMY}}', into: L }, { open: '{{BASE_URL}}/day/{{TODAY_PLUS_3_MONTHS}}' })), '');
  for (const name of ['RANDOM_NUMBER_28_TO_1', 'RANDOM_LETTERS_65', 'TODAY_MINUS_1_DAY_AND_1_YEAR', 'TODAY_PLUS_0_DAYS']) assert.match(said(withSteps({ type: `{{${name}}}`, into: L })), new RegExp(`\\{\\{${name}\\}\\} is no value a run makes up: RANDOM_NUMBER_<from>_TO_<to>`), name);
  assert.match(said(withSteps({ type: '{{RANDOM_THING}}', into: L })), /\{\{RANDOM_THING\}\} is not in "settings"/);
  // A setting of such a name is the file's own, as it was before; one of the older names is still refused.
  assert.equal(said(doc({ settings: [...doc().settings, { name: 'RANDOM_NUMBER_1_TO_28', value: '17' }] })), '');
  assert.match(said(doc({ settings: [...doc().settings, { name: 'RANDOM_NUMBER', value: '17' }] })), /Replayable uses this name itself/);
});

test('a test the code expects to fail: the code\'s reason in words, and "mayPass" only beside it', () => {
  const of = (over) => doc({ tests: [{ id: 't1', title: 'A test', from: [{ file: 'a.spec.ts', test: 'a' }], ...over, steps: [{ open: '{{BASE_URL}}/' }] }] });
  for (const ok of [{ expectedToFail: 'problem_user: sort dropdown is a no-op' }, { expectedToFail: 'a known fault', mayPass: true }]) assert.equal(said(of(ok)), '', JSON.stringify(ok));
  // "true" is no reason a person can read; nor are three letters, or a reason over several lines.
  for (const bad of [true, 'abc', '', 'x'.repeat(201), 'two\nlines of it', { why: 'a known fault' }]) assert.match(said(of({ expectedToFail: bad })), /^test “A test”: "expectedToFail" is the reason the code gives for expecting this test to fail, in 8 to 200 characters on one line$/, JSON.stringify(bad));
  for (const bad of [{ mayPass: true }, { expectedToFail: 'a known fault', mayPass: false }, { expectedToFail: 'a known fault', mayPass: 'yes' }]) assert.match(said(of(bad)), /"mayPass": true stands beside "expectedToFail"/, JSON.stringify(bad));
  // Every row of it; a test without it has none.
  const rows = testsOf({ ...of({ expectedToFail: '  a   known fault ', mayPass: true }), tests: [{ ...of({}).tests[0], expectedToFail: '  a   known fault ', mayPass: true, title: 'Row ${n}', rows: [{ n: 1 }, { n: 2 }] }] });
  assert.deepEqual(rows.map(t => t.expectedToFail), [{ why: 'a known fault', mayPass: true }, { why: 'a known fault', mayPass: true }]);
  assert.deepEqual(testsOf(of({})).map(t => t.expectedToFail), [null]);
  // The reason is searched like any text of the file: no token in it.
  assert.match(said(of({ expectedToFail: 'fails with ghp_abcdefghijklmnopqrstuvwxyz0123456789' })), /looks like a key or a token/);
});

test('which request a check of Cypress means: "next" alone, where the waits before it can be counted', () => {
  const cy = (...steps) => said(doc({ source: { framework: 'cypress' }, tests: [{ id: 't1', title: 'A test', from: [{ file: 'a.cy.js', test: 'a' }], steps: [{ open: '{{BASE_URL}}/' }, ...steps] }] }));
  const req = (more = {}) => ({ check: 'request', method: 'GET', address: '/notifications*', ...more });
  assert.equal(cy(req({ nth: 'next' }), { click: L }, req({ nth: 'next', remember: [{ name: 'N', at: '$.results.length' }] }), req({ same: true, answer: [{ at: '$.results', count: 3 }] })), '');
  // Only the word: a number, the last, or something mistyped is never read as "any".
  for (const nth of [0, 3, -1, 1.5, 'last', 'Next', true]) assert.match(cy(req({ nth })), /"nth" is "next"/, JSON.stringify(nth));
  assert.match(cy({ check: 'noRequest', address: '/a', nth: 'next' }), /"nth" does not go with "check noRequest"/);
  assert.match(cy(req({ nth: 'next', times: 2 })), /not with "times" or "same"/); assert.match(cy(req({ nth: 'next', same: true })), /not with "times" or "same"/);
  // How cy.wait counts, and no other framework's way.
  assert.match(said(withSteps(req({ nth: 'next' }))), /"nth": "next" is how cy.wait counts, and "source.framework" is not Cypress/);
  // A wait that may not run, or may run several times, cannot be counted: in a group, or one before it in a group.
  assert.match(cy({ ifShown: L, steps: [req({ nth: 'next' })] }), /a wait for that request stands in ifShown, ifNotShown, ifText or whileShown/);
  assert.match(cy({ whileShown: L, steps: [{ click: L }, req({ nth: 'next' })] }), /stands in ifShown/);
  assert.match(cy({ ifText: 'Cookies', steps: [req()] }, req({ nth: 'next' })), /stands in ifShown/);
  assert.equal(cy({ ifText: 'Cookies', steps: [req({ address: '/other' })] }, req({ nth: 'next' })), '', 'a wait for another request in a group counts nothing');
  assert.equal(cy({ ifText: 'Cookies', steps: [req({ times: 1 })] }, req({ nth: 'next' })), '', 'nor does a count of what the step before asked');
  // Also when the group or the wait comes from a piece.
  const piece = (steps) => said(doc({ source: { framework: 'cypress' }, pieces: [{ id: 'bell', steps: [req({ nth: 'next' })] }], tests: [{ id: 't1', title: 'A test', from: [{ file: 'a.cy.js', test: 'a' }], steps }] }));
  assert.equal(piece([{ open: '{{BASE_URL}}/' }, { use: 'bell' }, { use: 'bell' }]), '');
  assert.match(piece([{ open: '{{BASE_URL}}/' }, { ifShown: L, steps: [{ use: 'bell' }] }]), /stands in ifShown/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCode, codeForReader, usesCode, browserNeeds, browserRefusal, recorderNeeds, recorderOf, RECORDER_5, RECORDER_8, RECORDER_9, RECORDER_10, cleanLearned, kindOfSelector, withWhich } from './stepCode.js';
import { compileSteps, habitsOf } from './compile.js';
import { sanitizeFrameChain } from '../frameChain.js';
import { neededApp } from '../stepVersions.js';
import { substituteVariables, unresolvedVariables, referencedNames } from '../variables.js';
import { scopeVariables, snapshotFromAction, withSnapshot } from '../../services/runService.js';

const rows = (steps, f = 'playwright') => compileSteps([].concat(steps), { habits: habitsOf(f) }).rows;
const L = { css: '#a' };

test('what comes from outside is rebuilt from what is known of it', () => {
  const [r] = rows({ click: { role: 'button', name: 'Save' }, src: 'a.ts:1', note: 'why', within: 30000 });
  assert.deepEqual(sanitizeCode(r.code), r.code); assert.deepEqual(sanitizeCode(JSON.stringify(r.code)), r.code);
  assert.equal(sanitizeCode({ ...r.code, key: 'made-up', shown: '<b>', words: 'x', evil: 1 }).key, r.code.key);
  assert.equal(sanitizeCode({ ...r.code, shown: '<b>' }).shown, 'button "Save"');
  assert.deepEqual(sanitizeCode({ ...r.code, learned: ['#a', 7, '', 'x'.repeat(5000)] }).learned, ['#a']);
  const bad = sanitizeCode({ locator: { css: 'li:has-text("x")' }, src: ['a:1', 2], within: 5, note: '' }); assert.deepEqual(bad, { src: ['a:1'] });
  assert.equal(sanitizeCode({ locator: { text: { pattern: '(a+)+' } } }), null); assert.equal(sanitizeCode({ locator: { css: 'x'.repeat(9000) } }), null);
  for (const v of [null, undefined, '', 'nope', [], 7, {}, { evil: 1 }]) assert.equal(sanitizeCode(v), null);
  const dyn = sanitizeCode({ locator: { text: '{{ORDER}}' }, learned: ['#a'] }); assert.deepEqual([dyn.always, dyn.learned, dyn.own], [true, undefined, undefined]);
  assert.deepEqual(sanitizeCode({ locator: L, to: { css: '#b' } }).to, { css: '#b' }); assert.equal(sanitizeCode({ locator: L, to: { css: '' } }).to, undefined); assert.equal(sanitizeCode({ locator: L }).own, '#a');
});

test('a reader of a run is told how the code names the element, and where it was', () => {
  const [r] = rows({ check: 'notShown', on: { css: '#error' }, src: ['a.ts:1', 'b.ts:2'], note: 'n' });
  assert.deepEqual(codeForReader(r.code), { shown: '#error', words: 'error', note: 'n', src: ['a.ts:1', 'b.ts:2'], always: true });
  assert.equal(codeForReader(null), null); assert.equal(codeForReader({ locator: L }), null);
  const snap = snapshotFromAction({ id: 'x', sequence: 1, ...r }); assert.equal(snap.code.locator, undefined); assert.equal(snap.code.shown, '#error');
  assert.equal(withSnapshot({ action_snapshot: snap, action_id: 'x' }).code.shown, '#error'); assert.equal('code' in snapshotFromAction({ action_type: 'click' }), false);
});

test('where a step can run: the person\'s own browser needs selectors', () => {
  const need = (s) => browserNeeds({ ...rows(s)[0] });
  assert.equal(need({ click: L }), 'first'); assert.equal(need({ click: { text: '{{ORDER}}' } }), 'never'); assert.equal(need({ check: 'notShown', on: L }), null); assert.equal(need({ check: 'notShown', on: { text: 'x' } }), 'never'); assert.equal(need({ open: 'https://x.test/' }), null); assert.equal(need({ check: 'title', is: 'x' }), null);
  assert.equal(need({ check: 'count', on: L, is: 1 }), null); assert.equal(need({ check: 'count', on: { role: 'row' }, is: 1 }), 'never'); assert.equal(need({ check: 'list', items: L, unique: true }), null); assert.equal(need({ check: 'list', items: { role: 'row' }, unique: true }), 'never');
  // Done differently there, or not at all.
  assert.deepEqual([{ check: 'title', is: 'x', guard: true }, { check: 'request', address: '/a' }, { check: 'noRequest', address: '/a' }, { answer: { address: '/a' } }, { check: 'download', contains: 'x' }].map(need), ['never', 'never', 'never', 'never', 'never']); assert.equal(need({ check: 'download', notEmpty: true }), null); assert.equal(browserNeeds(rows({ check: 'textOnPage', text: 'a' }, 'selenium')[0]), 'never');
  const [r] = rows({ click: L }); const taught = { ...r, locator_value_1: '#a', code: { ...r.code, learned: ['#a'] } };
  assert.equal(usesCode(r), true); assert.equal(usesCode(taught), false); assert.equal(browserNeeds(taught), null); assert.equal(usesCode({ ...taught, locator_value_1: null }), true); assert.equal(usesCode({ locator_value_1: '#a' }), false);
  assert.equal(browserRefusal([{ action_type: 'click', locator_value_1: '#a' }]), null);
  const first = browserRefusal([{ sequence: 1, action_type: 'navigate' }, { ...r, sequence: 2 }]); assert.equal(first.code, 'CODE_FIRST_RUN'); assert.match(first.message, /Run it once on a computer/);
  const never = browserRefusal([{ ...r, sequence: 1 }, { ...rows({ check: 'count', on: { role: 'row' }, is: 1 })[0], sequence: 2 }]); assert.deepEqual([never.code, never.steps], ['CODE_STEPS', [2]]); assert.match(never.message, /^Step 2 of this test is done the way your code does it/);
});

// APP-SIDE.md S2: "Run in this browser" refuses by one mechanism, in one family of sentences.
test('the own browser refuses in one family of sentences: a step it can never do, the test\'s setting, a newer recorder, a first run', () => {
  const at = (n, o) => ({ sequence: n, locator_value_1: '#a', ...o });
  const OUT = ', which a run in your own browser cannot do. Run it on a computer with the desktop app, or in the cloud.';
  const one = (a) => browserRefusal([at(1, { action_type: 'click' }), at(4, a)]);
  // What the step does, named; never "done the way your code does it" of a step a person made.
  for (const [a, says] of [
    [{ action_type: 'browser', value: '{"do":"setStorage","key":"k","value":"1"}' }, 'sets something in the browser'],
    [{ action_type: 'assert-browser', value: '{"what":"cookie","name":"sid"}' }, 'checks a cookie, a stored value or the tabs'],
    [{ action_type: 'assert-browser', value: '{"what":"js","name":"dataLayer[*].event"}' }, 'checks a JavaScript value of the page'],
    [{ action_type: 'assert-any', value: '{"checks":[]}' }, 'is a check where this one or the one before is enough'],
    [{ action_type: 'hover', input_type: 'style-only' }, 'points at something that only the page’s style shows'],
    [{ action_type: 'assert-page', value: '{"what":"address","part":"path","op":"equals","value":"/a"}' }, 'checks one part of the page’s address'],
    [{ action_type: 'assert-page', value: '{"what":"title","op":"notEquals","value":"x"}' }, 'checks that the page’s title is not a given one'],
    [{ action_type: 'assert-page', value: '{"what":"address","op":"empty"}' }, 'checks that the page’s address is empty'],
    [{ action_type: 'api-call', value: '{"url":"https://x.test/a","checks":[{"field":"responseBody","path":"$.a","op":"isThere"}]}' }, 'checks that something in an answer is there, also when it holds nothing'],
  ]) {
    const r = one(a);
    assert.deepEqual([r.code, r.steps, r.message], ['CODE_STEPS', [4], `Step 4 of this test ${says}${OUT}`], JSON.stringify(a));
  }
  // A step from code says so; the first such step is named, every one is listed.
  const coded = { ...rows({ check: 'count', on: { role: 'row' }, is: 1 })[0] };
  const r = browserRefusal([at(1, { action_type: 'click' }), { ...coded, sequence: 2 }, at(3, { action_type: 'browser', value: '{}' })]);
  assert.deepEqual([r.steps, r.message], [[2, 3], `Step 2 of this test is done the way your code does it${OUT}`]);
  assert.equal(browserRefusal([at(3, { action_type: 'browser', value: '{}', code: { src: ['a.cy.js:3'] } })]).message, `Step 3 of this test sets something in the browser${OUT}`);
  // A hover the recorder wrote as any other is not refused.
  assert.equal(browserRefusal([at(1, { action_type: 'hover' })]), null);
});

test('the test\'s own "Fail a step when the page…" is refused there; a key saved as false is nothing', () => {
  const steps = [{ sequence: 1, action_type: 'click', locator_value_1: '#a' }];
  const SETTING = 'This test fails a step when the page goes wrong by itself (More settings), which a run in your own browser cannot watch for yet. Run it on a computer with the desktop app, or in the cloud.';
  for (const failWhen of [{ errorPage: true }, { scriptError: false, question: true }]) assert.deepEqual(browserRefusal(steps, { failWhen }), { code: 'FAIL_WHEN', steps: [], message: SETTING }, JSON.stringify(failWhen));
  for (const failWhen of [null, {}, { errorPage: false }, { errorPage: 'yes' }, [true]]) assert.equal(browserRefusal(steps, { failWhen }), null, JSON.stringify(failWhen));
  // A step that can never run there is said first: a newer recorder would not help either.
  assert.equal(browserRefusal([...steps, { sequence: 2, action_type: 'browser', value: '{}' }], { failWhen: { errorPage: true } }).code, 'CODE_STEPS');
});

test('a step only a newer recorder does: the recorder says its version, and one that says none counts as 1.0.29', () => {
  assert.equal(RECORDER_5, '1.0.30');
  const form = { sequence: 4, action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: 'https://x.test/a', bodyAs: 'form', body: { a: '1' } }) };
  const scan = { sequence: 6, action_type: 'assert-accessible', value: JSON.stringify({ standard: 'wcag21aa', ignore: ['#chat'] }) };
  const steps = [{ sequence: 1, action_type: 'navigate', url: 'https://x.test/' }, form, scan];
  const TAIL = '. Run the test on a computer with the desktop app, or in the cloud. Once the newer recorder is out, Chrome updates it by itself.';
  assert.deepEqual(browserRefusal(steps, { recorder: '1.0.29' }), { code: 'RECORDER_TOO_OLD', steps: [4, 6], needs: '1.0.30', message: `Step 4 of this test needs a newer Replayable Recorder (1.0.30 or newer) than the one in this Chrome (1.0.29)${TAIL}` });
  // Said nothing, or something that is no version: its version is left out of the sentence.
  for (const recorder of [undefined, null, '', 'latest', '1.0', '1.0.30; drop', 1030]) assert.equal(browserRefusal(steps, { recorder }).message, `Step 4 of this test needs a newer Replayable Recorder (1.0.30 or newer) than the one in this Chrome${TAIL}`, String(recorder));
  for (const recorder of ['1.0.30', '1.0.31', '1.1.0', '2.0.0']) assert.equal(browserRefusal(steps, { recorder }), null, recorder);
  assert.deepEqual([recorderOf('1.0.30'), recorderOf(' 1.0.30'), recorderOf({}), recorderOf('1.0.30.1')], ['1.0.30', null, null, null]);
  // The test's setting is said before it (no recorder watches for it yet), a first run of a test from code after it.
  assert.equal(browserRefusal(steps, { recorder: '1.0.29', failWhen: { question: true } }).code, 'FAIL_WHEN');
  const [first] = rows({ click: L });
  assert.equal(browserRefusal([...steps, { ...first, sequence: 7 }], { recorder: '1.0.29' }).code, 'RECORDER_TOO_OLD');
  assert.equal(browserRefusal([...steps, { ...first, sequence: 7 }], { recorder: '1.0.30' }).code, 'CODE_FIRST_RUN');
});

test('steps only when a remembered value is so, and a status kept for it, need recorder 1.0.30 in this Chrome; blocks of the page do not', () => {
  const TAIL = '. Run the test on a computer with the desktop app, or in the cloud. Once the newer recorder is out, Chrome updates it by itself.';
  const status = { sequence: 2, action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: 'https://x.test/cart', remember: [{ name: 'STATUS', field: 'status' }] }) };
  const ifValue = { sequence: 3, action_type: 'condition', value: JSON.stringify({ key: 'c1', when: 'value', left: '{{STATUS}}', op: 'equals', value: '201', name: 'STATUS', kind: 'if' }) };
  const block = { sequence: 3, action_type: 'block-start', value: JSON.stringify({ kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: '201' }) };
  assert.deepEqual([recorderNeeds(status), recorderNeeds(ifValue), recorderNeeds(block)], [RECORDER_5, RECORDER_5, RECORDER_5]);
  assert.deepEqual(browserRefusal([{ sequence: 1, action_type: 'navigate', url: 'https://x.test/' }, status, ifValue], { recorder: '1.0.29' }),
    { code: 'RECORDER_TOO_OLD', steps: [2, 3], needs: '1.0.30', message: `Step 2 of this test needs a newer Replayable Recorder (1.0.30 or newer) than the one in this Chrome (1.0.29)${TAIL}` });
  assert.equal(browserRefusal([ifValue], {}).message, `Step 3 of this test needs a newer Replayable Recorder (1.0.30 or newer) than the one in this Chrome${TAIL}`);
  assert.equal(browserRefusal([status, ifValue], { recorder: '1.0.30' }), null);
  for (const a of [{ action_type: 'condition', value: JSON.stringify({ key: 'c1', when: 'text', text: 'value', kind: 'if' }) }, { action_type: 'api-call', value: JSON.stringify({ url: 'https://x.test/', remember: [{ name: 'ID', path: '$.status' }] }) }]) assert.equal(recorderNeeds(a), null, a.value);
});

test('what a run took is kept only as selectors, with a way to its frame, and nothing hidden in it', () => {
  const ok = { key: 'k', selectors: ['#a', '//b'] };
  assert.deepEqual(cleanLearned(ok, sanitizeFrameChain), { key: 'k', selectors: ['#a', '//b'], frameChain: null, to: null });
  assert.deepEqual(cleanLearned({ ...ok, selectors: ['#a', 'text="«redacted»"', 5, ''] }, sanitizeFrameChain).selectors, ['#a']);
  assert.equal(cleanLearned({ ...ok, selectors: ['«redacted»'] }, sanitizeFrameChain), null); assert.equal(cleanLearned({ selectors: ['#a'] }, sanitizeFrameChain), null); assert.equal(cleanLearned(null, sanitizeFrameChain), null);
  assert.deepEqual(cleanLearned({ ...ok, frameChain: [{ selectors: ['iframe'], url: 'https://x.test/f', name: 'f', evil: 1 }], to: '#drop' }, sanitizeFrameChain), { key: 'k', selectors: ['#a', '//b'], frameChain: [{ selectors: ['iframe'], url: 'https://x.test/f', name: 'f' }], to: '#drop' });
  assert.equal(cleanLearned({ ...ok, frameChain: [{ selectors: [] }] }, sanitizeFrameChain), null, 'a frame nothing can find again'); assert.equal(cleanLearned({ ...ok, frameChain: [{ selectors: ['«redacted»'], url: null }] }, sanitizeFrameChain), null);
  for (const [s, k] of [['#a', 'id'], ['.a', 'class'], ['//a', 'xpath'], ['(//a)[1]', 'xpath'], ['/html/body', 'xpath'], ['text="a"', 'css'], ['a >> b', 'css'], ['[x]', 'css']]) assert.equal(kindOfSelector(s), k);
});

test('a step from code, or a check as strict as code, needs the app that has them', () => {
  const need = (s, f) => neededApp(rows(s, f));
  for (const s of [{ click: L }, { check: 'shown', on: L }, { check: 'notShown', on: L }, { check: 'text', on: L, is: 'a' }, { check: 'title', contains: 'a' }, { check: 'textNotOnPage', text: 'a' }, { dialog: 'accept' }, { dialog: 'accept', kind: 'alert', says: 'a' }, { open: 'https://x.test/' }, { reload: true }, { remember: 'A', on: L }, { check: 'count', on: { role: 'row' }, is: 1 }, { check: 'list', items: L, unique: true }, { database: { connection: '{{D}}', query: 'q' }, cells: [{ column: 'a', contains: 'b' }] }]) assert.equal(need(s), s.open || s.reload ? '1.1.34' : '1.1.35', JSON.stringify(s));
  for (const s of [{ check: 'title', is: 'a' }, { check: 'textOnPage', text: 'a' }, { dialog: 'accept', kind: 'alert' }, { press: 'Enter' }, { pause: 1, note: 'x' }, { waitForAddress: '/a' }, { call: { url: 'https://x.test' }, status: 200 }]) assert.equal(need(s), null, JSON.stringify(s));
  const taught = (s, f) => rows(s, f).map(r => ({ ...r, code: { ...r.code, learned: ['#a'] }, locator_value_1: '#a' }));
  assert.equal(neededApp(taught({ click: L })), null, 'once its selectors are taken it is a step like any other'); assert.equal(neededApp(taught({ check: 'text', on: L, is: 'a' })), '1.1.35'); assert.equal(neededApp(taught({ check: 'text', on: L, is: 'a' }, 'selenium')), null);
  // What an older engine would not do, also when the element has been learned.
  for (const [st, f] of [[{ check: 'title', is: 'a', guard: true }], [{ check: 'textOnPage', text: 'a' }, 'selenium'], [{ open: 'https://x.test/' }, 'cypress'], [{ check: 'request', address: '/a' }], [{ check: 'noRequest', address: '/a' }], [{ answer: { address: '/a' } }], [{ check: 'download', contains: 'x' }]]) assert.equal(need(st, f), '1.1.35', JSON.stringify(st));
  // An address the run only learns on the way.
  const nav = (url) => [{ action_type: 'navigate', url }];
  assert.equal(neededApp(nav('{{LINK}}'), undefined, { filled: true }), '1.1.34'); assert.equal(neededApp(nav('{{BASE_URL}}/cart')), null); assert.equal(neededApp(nav('https://x.test/{{ID}}'), undefined, { filled: true }), null);
});

test('only what the newer engine learned needs the newer app', () => {
  const need = (st, f) => neededApp(rows(st, f));
  for (const [st, f] of [[{ type: 'x', into: L }, 'cypress'], [{ check: 'address', part: 'path', is: '/a' }, 'playwright'], [{ check: 'list', items: L, sorted: 'ascending', by: 'characters' }, 'playwright']]) assert.equal(need(st, f), '1.1.36', JSON.stringify(st));
  for (const st of [{ type: 'x', into: L }, { click: { css: 'li', nth: 1 } }, { check: 'list', items: L, sorted: 'ascending', by: 'text' }, { check: 'shown', on: L }]) assert.equal(need(st, 'playwright'), '1.1.35', JSON.stringify(st));
  assert.equal(neededApp([{ action_type: 'fill', value: '{"by":"code"', code: {} }]), null);
});

test('form fields and a field there whatever it holds need app 1.1.38; in the own browser form fields need recorder 1.0.30 and the other is never done; nothing else of an API step does', () => {
  const FORM = { 'Content-Type': 'application/x-www-form-urlencoded' };
  const form = { call: { method: 'POST', url: 'https://x.test/a', headers: FORM, body: { a: '1' } } }, has = { call: { url: 'https://x.test/a' }, answer: [{ at: '$.profile', has: 'bio' }] };
  for (const s of [form, has, { check: 'request', address: '/a', answer: [{ has: 'id' }] }]) assert.equal(neededApp(rows(s)), '1.1.38', JSON.stringify(s));
  assert.deepEqual([browserNeeds(rows(form)[0]), recorderNeeds(rows(form)[0])], [null, '1.0.30']);
  for (const s of [has, { check: 'request', address: '/a', answer: [{ has: 'id' }] }]) assert.deepEqual([browserNeeds(rows(s)[0]), recorderNeeds(rows(s)[0])], ['never', null], JSON.stringify(s));
  // What every app and the recorder already do: a JSON body kept as an object, a text form, the other new words, a check of remembered values.
  const KEPT = { call: { url: 'https://x.test/a' }, remember: [{ name: 'A', at: '$.a' }] };
  for (const s of [{ call: { method: 'POST', url: 'https://x.test/a', body: { a: '{{A}}' } } }, { call: { method: 'POST', url: 'https://x.test/a', headers: FORM, body: 'a=1' } }, { call: { url: 'https://x.test/a' }, answer: [{ notContains: 'x' }, { at: '$.n', atLeast: 1 }, { at: '$.n', atMost: 2 }] }, KEPT, { check: 'remembered', value: '{{A}}', equalsNumber: '{{A2}} - 1' }]) {
    assert.equal(neededApp(rows(s)), null, JSON.stringify(s)); assert.equal(browserNeeds(rows(s)[0]), null, JSON.stringify(s)); assert.equal(recorderNeeds(rows(s)[0]), null, JSON.stringify(s));
  }
  // A hand-made step that only names the word in a text is not held.
  const named = [{ action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: '/a', body: '{"note":"bodyAs isThere"}' }) }];
  assert.deepEqual([neededApp(named), recorderNeeds(named[0])], [null, null]);
});

test('a scan that leaves parts out needs app 1.1.39 and a run on a computer; a picture of the whole page or with a share needs the app, and a browser run does not compare it anyway', () => {
  const left = { check: 'accessible', ignore: ['iframe'], failOn: 'critical' };
  assert.deepEqual([neededApp(rows(left)), browserNeeds(rows(left)[0]), recorderNeeds(rows(left)[0])], ['1.1.39', null, '1.0.30']);
  for (const s of [{ check: 'looksSame', whole: true }, { check: 'looksSame', mayDiffer: { share: 0.02 } }]) assert.deepEqual([neededApp(rows(s)), browserNeeds(rows(s)[0])], ['1.1.39', null], JSON.stringify(s));
  // As today: a scan of all of it, a picture as the window shows it, and what the recorder writes.
  for (const s of [{ check: 'accessible', failOn: 'all' }, { check: 'looksSame', ignore: ['.clock'] }]) assert.deepEqual([neededApp(rows(s)), browserNeeds(rows(s)[0])], [null, null], JSON.stringify(s));
  assert.equal(browserNeeds({ action_type: 'assert-accessible', value: JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', known: ['image-alt #logo'] }) }), null);
  assert.equal(browserNeeds({ action_type: 'assert-accessible', value: JSON.stringify({ target: 'the "ignore" box', ignore: [] }) }), null);
  for (const v of [{ target: 'the "ignore" box', ignore: [] }, { ignore: ['  '] }, { standard: 'wcag21aa' }]) assert.equal(recorderNeeds({ action_type: 'assert-accessible', value: JSON.stringify(v) }), null, JSON.stringify(v));
});

test('best practices: an older recorder would scan without them and pass, so it is told it needs 1.0.30; never refused for ever', () => {
  const bp = { sequence: 3, action_type: 'assert-accessible', value: JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', bestPractice: true }) };
  assert.deepEqual([browserNeeds(bp), recorderNeeds(bp)], [null, '1.0.30']);
  assert.match(browserRefusal([{ sequence: 1, action_type: 'navigate', url: 'https://x.test/' }, bp], { recorder: '1.0.29' }).message, /^Step 3 of this test needs a newer Replayable Recorder \(1\.0\.30 or newer\) than the one in this Chrome \(1\.0\.29\)\./);
  assert.equal(browserRefusal([bp], { recorder: '1.0.30' }), null);
  for (const v of [{ bestPractice: false }, { bestPractice: 'yes' }, { target: 'the "bestPractice" box' }]) assert.equal(recorderNeeds({ action_type: 'assert-accessible', value: JSON.stringify(v) }), null, JSON.stringify(v));
});

test('a person chooses which one of several', () => {
  const [r] = rows({ click: { testId: 'drawer', in: { testId: 'nav' } } }, 'playwright');
  const taught = { ...r.code, learned: ['#a'] };
  for (const n of [0, 1, 7, 99, -1]) { const now = withWhich(taught, n); assert.deepEqual([now.code.locator.nth, now.code.always, now.code.learned, now.code.strict], [n, true, undefined, true]); assert.notEqual(now.code.key, r.code.key); assert.deepEqual(now.code.locator.in, { testId: 'nav' }); }
  const first = withWhich(taught, 0); assert.match(first.code.shown, /number 1/);
  const back = withWhich(first.code, null); assert.equal(back.code.locator.nth, undefined); assert.equal(back.code.key, r.code.key); assert.deepEqual(back.code.src, r.code.src);
  assert.equal(withWhich(JSON.stringify(taught), 2).code.locator.nth, 2);
  for (const bad of [1.5, '1', 100, -2, NaN, undefined, {}, [], true, Infinity]) assert.equal(withWhich(taught, bad), null, String(bad));
  for (const none of [null, {}, { src: ['a:1'] }, { ...taught, each: true }, 'x']) assert.equal(withWhich(none, 0), null);
});

test('a value of the run in a locator is a value the step uses', () => {
  const [r, d] = rows([{ click: { css: '.card', hasText: '{{ORDER}}' } }, { drag: L, to: { text: '{{SLOT}}' } }]);
  assert.deepEqual(referencedNames([r, d]).sort(), ['ORDER', 'SLOT']); assert.deepEqual(unresolvedVariables([{ ...r, sequence: 1 }]).map(x => x.name), ['ORDER']);
  assert.deepEqual(scopeVariables([r, d], { ORDER: 1, SLOT: 2, PASSWORD: 3 }), { ORDER: 1, SLOT: 2 });
  const [x] = substituteVariables([r], { ORDER: 'A-1' }); assert.equal(x.code.locator.hasText, 'A-1'); assert.equal(r.code.locator.hasText, '{{ORDER}}'); assert.equal(x.code.key, r.code.key);
});

test('a known fault is the step\'s own column, not its code: the code carries no mark, the run\'s snapshot keeps the column', () => {
  const [r] = rows({ check: 'text', on: L, is: 'Z to A', src: 'a.py:9' });
  const mark = { why: 'problem_user: sort dropdown is a no-op', fromCode: true };
  const marked = { ...r, known_fault: { ...mark, mayPass: false, extra: '<script>' } };
  // Not softened: a step with a known fault fails as any step (the run is judged by which failed).
  assert.equal(marked.warn_only, false);
  // The code says nothing of it (a mark there from an older file is dropped), the snapshot of a run keeps it.
  assert.equal('expectedToFail' in (sanitizeCode({ ...r.code, expectedToFail: mark }) || {}), false);
  assert.equal('expectedToFail' in (codeForReader({ ...r.code, expectedToFail: mark }) || {}), false);
  assert.deepEqual(snapshotFromAction(marked).known_fault, mark);
  assert.equal('known_fault' in snapshotFromAction(r), false, 'a step without one: its snapshot as before');
  // It asks no newer app: the engine does nothing new with it.
  assert.equal(neededApp([marked]), neededApp([r]));
});

test('a run in the person\'s own browser: the window size is done from recorder 1.0.40, a design check with parts too', () => {
  const size = { action_type: 'browser', value: '{"do":"windowSize","width":390,"height":844}', sequence: 2 };
  const design = { action_type: 'visual-check', sequence: 3, visual_check_data: { figmaFileKey: 'F', figmaNodeId: '1:2', parts: [{ key: 'p1', elementSelector: 'h1' }] } };
  const before = { action_type: 'visual-check', sequence: 3, visual_check_data: { figmaNodeId: '1:2', elementSelector: 'h1' } };
  assert.equal(browserNeeds(size), null);
  assert.equal(recorderNeeds(size), RECORDER_8);
  assert.equal(recorderNeeds(design), RECORDER_8);
  assert.equal(recorderNeeds(before), null);
  assert.equal(browserRefusal([size, design], { recorder: '1.0.40' }), null);
  const refused = browserRefusal([size, design], { recorder: '1.0.39' });
  assert.deepEqual([refused.code, refused.steps, refused.needs], ['RECORDER_TOO_OLD', [2, 3], '1.0.40']);
  // Everything else of the browser stays what a run there cannot do.
  for (const value of ['{"do":"setStorage","key":"k","value":"1"}', '{"do":"clock","at":"2026-01-01"}', '{}', 'windowSize', '{"note":"windowSize"}'])
    assert.equal(browserRefusal([{ action_type: 'browser', value, sequence: 1 }], { recorder: '1.0.40' })?.code, 'CODE_STEPS', value);
});


test('a run in the person\'s own browser: "is it on the page at all" from recorder 1.0.44', () => {
  const gone = { action_type: 'assert-element-has', locator_value_1: '#a', value: JSON.stringify({ rules: [{ kind: 'state', name: 'absent' }] }) };
  assert.equal(recorderNeeds(gone), RECORDER_9);
  assert.equal(browserRefusal([gone], { recorder: '1.0.44' }), null);
  assert.ok(browserRefusal([gone], { recorder: '1.0.43' }));
});

test('a run in the person\'s own browser: a tag in the page\'s code from recorder 1.0.47, whatever the match', () => {
  for (const op of ['contains', 'notEquals', 'notMatches', 'absent']) {
    const tag = { action_type: 'assert-page', value: JSON.stringify({ what: 'tag', tag: 'script', read: 'src', op, value: 'a.js' }) };
    assert.equal(browserNeeds(tag), null, op);
    assert.equal(recorderNeeds(tag), RECORDER_10);
    assert.equal(browserRefusal([tag], { recorder: '1.0.47' }), null);
    assert.equal(browserRefusal([tag], { recorder: '1.0.46' })?.needs, '1.0.47');
  }
});

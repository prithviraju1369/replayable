import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { KNOWN, KNOWN_LIST_RULES, NEEDS, FIRST_REPORTED, CODE_APP, neededApp, neededAppFor, failsWhen, olderThan, tooOldFor, CODE_APP_4, CODE_APP_5 } from './stepVersions.js';

test('every kind of step and rule the engine does is known here, or says which app it needs', () => {
  const src = fs.readFileSync(new URL('../../../runner/src/engine/testExecutor.js', import.meta.url), 'utf8');
  const from = src.indexOf("  navigate: ") >= 0 ? src.indexOf("  navigate: ") : 0;
  const body = src.slice(from, src.indexOf('\n};', from));
  const kinds = [...body.matchAll(/^\s{2}'?([a-z][a-z-]*)'?:\s*(?:handle|assert|async|\()/gm)].map(m => m[1]);
  assert.ok(kinds.length >= 40, `read ${kinds.length} kinds`);
  assert.deepEqual(kinds.filter(k => !KNOWN.has(k) && !NEEDS[k]), []);
  const list = fs.readFileSync(new URL('../../../runner/src/engine/listCheck.js', import.meta.url), 'utf8').match(/LIST_RULE_KINDS = \[([^\]]+)\]/)[1].match(/[a-z]+/g);
  assert.deepEqual(list.filter(k => !KNOWN_LIST_RULES.has(k) && !NEEDS[`assert-list:${k}`]), []);
  for (const v of Object.values(NEEDS)) assert.ok(!olderThan(v, FIRST_REPORTED), `${v}: an app before ${FIRST_REPORTED} does not say its version`);
});

test('versions compare by number; the newest need of a test counts', () => {
  assert.equal(olderThan('1.1.9', '1.1.32'), true);
  assert.equal(olderThan('1.1.32', '1.1.32'), false);
  assert.equal(olderThan('2.0.0', '1.9.9'), false);
  assert.equal(olderThan(null, '1.1.32'), true);
  const needs = { tap: '1.1.40', swipe: '1.2.0', 'assert-list:median': '1.3.0' };
  assert.equal(neededApp([{ action_type: 'click' }], needs), null);
  assert.equal(neededApp([{ action_type: 'swipe' }, { action_type: 'tap' }], needs), '1.2.0');
  assert.equal(neededApp([{ action_type: 'assert-list', value: JSON.stringify({ rules: [{ kind: 'median' }] }) }], needs), '1.3.0');
});

test('only a desktop app can be too old; one that never said its version is', () => {
  assert.equal(tooOldFor({ kind: 'desktop', version: '1.0.0' }, '1.1.40'), true);
  assert.equal(tooOldFor({ kind: 'desktop', version: '1.1.40' }, '1.1.40'), false);
  assert.equal(tooOldFor({ kind: 'local', version: '1.0.0' }, '1.1.40'), false);
  assert.equal(tooOldFor({ kind: 'desktop', version: '1.0.0' }, null), false);
});

test('a page loaded again needs an app that does it; an ordinary address does not', () => {
  assert.equal(neededApp([{ action_type: 'navigate', url: 'https://x.test/', value: null }]), null);
  assert.equal(neededApp([{ action_type: 'navigate', url: 'https://x.test/', value: 'reload' }]), '1.1.34');
  assert.equal(neededApp([{ action_type: 'navigate', url: 'https://x.test/', value: 'fresh' }]), '1.1.34');
  assert.equal(neededApp([{ action_type: 'history', value: 'back' }]), '1.1.34');
});

test('form fields and a field there whatever it holds need app 1.1.38; an ordinary API step needs nothing', () => {
  const call = (s) => neededApp([{ action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: 'https://x.test/a', ...s }) }]);
  assert.equal(call({ body: { a: '1' }, bodyAs: 'form' }), CODE_APP_4);
  assert.equal(call({ checks: [{ field: 'responseBody', path: '$.a', op: 'isThere' }] }), CODE_APP_4);
  assert.equal(neededApp([{ action_type: 'assert-network-request', value: JSON.stringify({ urlPattern: '/a', checks: [{ field: 'responseBody', path: '$.a', op: 'isThere' }] }) }]), CODE_APP_4);
  assert.equal(CODE_APP_4, '1.1.38');
  for (const s of [{ body: '{"a":1}' }, { body: { a: '{{A}}' } }, { body: 'bodyAs=form', checks: [{ field: 'responseBody', op: 'contains', value: 'isThere' }] }, { checks: [{ field: 'responseBody', path: '$.a', op: 'exists' }] }]) assert.equal(call(s), null, JSON.stringify(s));
  assert.equal(neededApp([{ action_type: 'api-call', value: '{"bodyAs":"form"' }]), null, 'what does not read is not held');
});

test('a value stored before the first page needs the app that keeps it; the same step without the mark, or the mark on another step, does not', () => {
  const browser = (v) => ({ action_type: 'browser', value: JSON.stringify(v) });
  assert.equal(neededApp([browser({ do: 'setStorage', key: 'k', value: 'v', early: true })]), '1.1.38');
  assert.equal(neededApp([browser({ do: 'clearStorage', early: true }), { action_type: 'navigate', url: 'https://x.test/' }]), '1.1.38');
  assert.equal(neededApp([browser({ do: 'setStorage', key: 'k', value: 'v' })]), '1.1.37');
  assert.equal(neededApp([browser({ do: 'setCookie', name: 'a', value: '1', early: true })]), '1.1.37', 'the kind changed in the dialog keeps the mark, which means nothing there');
  assert.equal(neededApp([browser({ do: 'setStorage', key: 'early', value: 'v' })]), '1.1.37', 'a key called early is no mark');
  assert.equal(CODE_APP, '1.1.35', 'never raised');
});

test('a picture from top to bottom, a share of it that may differ and parts left out of a scan need app 1.1.39; the steps as recorded need nothing', () => {
  const looks = (v) => neededApp([{ action_type: 'assert-looks-same', value: JSON.stringify({ target: '', ignore: ['#clock'], strictness: 'normal', ...v }) }]);
  const scan = (v) => neededApp([{ action_type: 'assert-accessible', value: JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', ...v }) }]);
  assert.equal(CODE_APP_5, '1.1.39');
  assert.equal(looks({ whole: true }), CODE_APP_5);
  assert.equal(looks({ mayDiffer: { share: 0.02 } }), CODE_APP_5);
  assert.equal(looks({ mayDiffer: { share: 0 } }), CODE_APP_5);
  assert.equal(scan({ ignore: ['iframe'] }), CODE_APP_5);
  // As the recorder writes them, and what an engine drops anyway (it compares at its level then).
  for (const v of [{}, { whole: false }, { mayDiffer: { share: 0.7 } }, { mayDiffer: { share: '0.02' } }, { mayDiffer: {} }]) assert.equal(looks(v), null, JSON.stringify(v));
  for (const v of [{}, { known: ['image-alt #logo'] }, { ignore: [] }, { ignore: [''] }, { target: 'the "ignore" part' }]) assert.equal(scan(v), null, JSON.stringify(v));
  assert.equal(neededApp([{ action_type: 'assert-element-has', value: JSON.stringify({ target: 'x', rules: [{ kind: 'text', op: 'equals', value: 'whole' }], whole: true }) }]), null, 'only the two kinds');
  assert.equal(CODE_APP_4, '1.1.38', 'never raised');
});

test('steps only when a remembered value is so, and a status kept for it, need app 1.1.39; blocks of the page and other remembered values need nothing new', () => {
  const block = (spec) => ({ action_type: 'block-start', value: JSON.stringify(spec) });
  const condition = (spec) => ({ action_type: 'condition', value: JSON.stringify({ key: 'c1', kind: 'if', ...spec }) });
  const api = (remember) => ({ action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: 'https://x.test/a', remember }) });
  const byValue = { kind: 'if', when: 'value', left: '{{STATUS}}', op: 'equals', value: '201' };
  // The block as the test holds it, and the condition a run has in its place (the run route reads both).
  assert.equal(neededApp([block(byValue)]), CODE_APP_5);
  assert.equal(neededApp([condition({ when: 'value', left: '{{STATUS}}', op: 'equals', value: '201', name: 'STATUS' })]), CODE_APP_5);
  assert.equal(neededApp([api([{ name: 'STATUS', field: 'status' }])]), CODE_APP_5);
  assert.equal(neededAppFor([api([{ name: 'ID', path: '$.id' }, { name: 'STATUS', field: 'status' }])], { filled: true }), CODE_APP_5);
  // Steps as they were.
  for (const a of [block({ kind: 'if', when: 'text', text: 'value' }), block({ kind: 'if', when: 'shown', value: 'x' }), condition({ when: 'notText', text: '"value"' }), block({ kind: 'repeat', times: 2 }),
    api([{ name: 'ID', path: '$.id' }]), api([{ name: 'LOCATION', field: 'responseHeader', headerName: 'status' }]), { action_type: 'api-call', value: JSON.stringify({ url: 'https://x.test/', checks: [{ field: 'status', op: 'equals', value: '201' }] }) },
    { action_type: 'condition', value: '{"when":"value"' }, { action_type: 'remember', value: JSON.stringify({ name: 'STATUS', when: 'value' }) }]) assert.equal(neededApp([a]), null, a.value);
  assert.equal(CODE_APP_4, '1.1.38', 'never raised');
});

test('best practices, and what a person sets on the test page, need app 1.1.39; a scan or picture of today needs nothing new', () => {
  const scan = (v) => neededApp([{ action_type: 'assert-accessible', value: JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', ...v }) }]);
  const looks = (v) => neededApp([{ action_type: 'assert-looks-same', value: JSON.stringify({ target: '', ignore: [], strictness: 'normal', ...v }) }]);
  assert.equal(scan({ bestPractice: true }), CODE_APP_5);
  // Left out from a run's finding: with its words, which no engine reads.
  assert.equal(scan({ ignore: ['#chat'], partNames: { '#chat': 'the chat window' } }), CODE_APP_5);
  // "Up to a percentage I choose" (normal's sensitivity, the share chosen), "The whole page".
  assert.equal(looks({ mayDiffer: { share: 0.02 } }), CODE_APP_5);
  assert.equal(looks({ whole: true, partNames: { '#clock': 'the clock' } }), CODE_APP_5);
  for (const v of [{ bestPractice: false }, { bestPractice: 'true' }, { partNames: { '#chat': 'the chat window' } }, { target: 'the "bestPractice" box' }]) assert.equal(scan(v), null, JSON.stringify(v));
  assert.equal(neededAppFor([{ action_type: 'assert-accessible', value: JSON.stringify({ bestPractice: true }) }]), CODE_APP_5, 'the test page and sending a run out say the same');
});

// APP-SIDE.md S1: one version for the whole build, and the test's own settings counted in both
// places that pick a computer.
test('"Fail a step when the page…" needs app 1.1.39 when any of it is ticked; a key saved as false holds nothing', () => {
  const plain = [{ action_type: 'click', locator_value_1: '#a' }];
  for (const failWhen of [{ errorPage: true }, { errorPage: false, question: true }, { scriptError: true }]) assert.equal(neededAppFor(plain, { failWhen }), CODE_APP_5, JSON.stringify(failWhen));
  for (const failWhen of [undefined, null, {}, { errorPage: false }, { errorPage: 'true' }, { errorPage: 1 }, [true], 'errorPage']) {
    assert.equal(neededAppFor(plain, { failWhen }), null, JSON.stringify(failWhen)); assert.equal(failsWhen(failWhen), false, JSON.stringify(failWhen));
  }
  // What the steps need counts as before; the setting only ever raises it.
  const older = [{ action_type: 'history', value: 'back' }];
  assert.deepEqual([neededAppFor(older), neededAppFor(older, { failWhen: { errorPage: true } })], ['1.1.34', CODE_APP_5]);
  const nav = [{ action_type: 'navigate', url: '{{LINK}}' }];
  assert.deepEqual([neededAppFor(nav), neededAppFor(nav, { filled: true })], [null, '1.1.34'], 'filled is passed on');
  const newer = [{ action_type: 'browser', value: JSON.stringify({ do: 'clock', only: 'date' }) }];
  assert.deepEqual([neededAppFor(newer), neededAppFor(newer, { failWhen: { errorPage: true } })], [CODE_APP_5, CODE_APP_5]);
});

test('both places that pick a computer ask the same: the steps and the test\'s own setting', () => {
  const src = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
  const route = src('../routes/runs.js'), dispatch = src('../services/runService.js');
  // GET /run-route (what the test page says) and dispatchRun (where the run goes).
  assert.match(route, /minApp = neededAppFor\(filled, \{ filled: true, failWhen: session\.fail_when, written: runActions \}\)/);
  assert.match(dispatch, /const minApp = neededAppFor\(substituteVariables\(actions, variables\), \{ filled: true, failWhen, written: actions \}\)/);
  assert.match(dispatch, /SELECT s\.fail_when, s\.design_compare FROM runs r JOIN sessions s ON s\.id = r\.session_id WHERE r\.id = \$1/);
  // The same setting goes to the engine with the job (feature 9), only when a box is ticked: the job of
  // a test of today is what it was. The run's own test: for "Run another test's steps", the outer one.
  assert.match(dispatch, /const failWhen = keptFailWhen\(own\?\.fail_when\);/);
  assert.match(dispatch, /\.\.\.\(failWhen \? \{ failWhen \} : \{\}\),\n\s+\/\/ Replay speed/);
  // (and to a runner that is sent its jobs directly)
  assert.match(dispatch, /queueRunToRunner\(run, [^)]*, failWhen\)/);
  assert.match(dispatch, /\.\.\.\(failWhen \? \{ failWhen \} : \{\}\),\n\s+callbackUrl:/);
  for (const text of [route, dispatch]) assert.doesNotMatch(text, /minApp = neededApp\(/);
  // The one constant of the build, defined once.
  const versions = src('./stepVersions.js');
  assert.equal(versions.match(/export const CODE_APP_5 = /g).length, 1); assert.equal(versions.match(/function needsNewer5\(/g).length, 1);
  assert.match(src('../services/sessionService.js'), /s\.retries, s\.fail_when,/, 'the test as the run route reads it carries its setting');
});

test('a step that is turned off needs the app that leaves it out; switched on, any app does it', async () => {
  const { TURNED_OFF_APP, turnedOff } = await import('./stepVersions.js');
  assert.equal(TURNED_OFF_APP, '1.1.41');
  assert.equal(neededApp([{ action_type: 'click' }, { action_type: 'assert-text-visible', value: 'Total', turned_off: true }]), TURNED_OFF_APP);
  assert.equal(neededApp([{ actionType: 'click', turnedOff: true }]), TURNED_OFF_APP);
  assert.equal(neededApp([{ action_type: 'click', turned_off: false }]), null);
  assert.equal(turnedOff({ action_type: 'condition', turned_off: true }), false, 'the engine never leaves a block\'s condition out');
  assert.equal(tooOldFor({ kind: 'desktop', version: '1.1.40' }, TURNED_OFF_APP), true);
  assert.equal(tooOldFor({ kind: 'desktop', version: '1.1.41' }, TURNED_OFF_APP), false);
  assert.equal(tooOldFor({ kind: 'hosted', version: '1.0.0' }, TURNED_OFF_APP), false);
});

test('a design check with its own file and parts needs the app that reads them (1.1.48)', async () => {
  const { DESIGN_PARTS_APP, designWithParts } = await import('./stepVersions.js');
  const check = { action_type: 'visual-check', visual_check_data: { figmaFileKey: 'F', figmaNodeId: '1:2', parts: [{ key: 'p1', elementSelector: 'h1' }] } };
  const old = { action_type: 'visual-check', visual_check_data: { figmaNodeId: '1:2', elementSelector: 'h1' } };
  assert.equal(designWithParts(check), true);
  assert.equal(designWithParts(old), false);
  assert.equal(neededApp([{ action_type: 'click' }, check]), DESIGN_PARTS_APP);
  assert.equal(neededApp([old]), null);
  // Turned off: the step is left out, and 1.1.41 knows that.
  assert.equal(neededApp([{ ...check, turned_off: true }]), '1.1.41');
  // The window size step the recorder now writes is one every app in people's hands does.
  assert.equal(neededApp([{ action_type: 'browser', value: '{"do":"windowSize","width":390,"height":844}' }]), neededApp([{ action_type: 'browser', value: '{"do":"setStorage","key":"k","value":"1"}' }]));
});

test('closing the browser and opening it again needs the app that can (1.1.49), and its address counts as one the test visits', async () => {
  const { REOPEN_APP } = await import('./stepVersions.js');
  const { openedAddress } = await import('./openedAddress.js');
  const { problemOfStep } = await import('./stepShape.js');
  const reopen = (v = {}) => ({ action_type: 'browser', value: JSON.stringify({ do: 'reopen', ...v }) });
  assert.equal(neededApp([{ action_type: 'click' }, reopen()]), REOPEN_APP);
  assert.equal(neededApp([{ ...reopen(), turned_off: true }]), '1.1.41');
  assert.equal(openedAddress(reopen({ url: 'http://localhost:3000/x' })), 'http://localhost:3000/x');
  assert.equal(openedAddress(reopen()), null);
  assert.equal(problemOfStep(reopen()), null);
  assert.match(problemOfStep(reopen({ url: ['x'] })) || '', /address it opens/);
});

test('a JavaScript value of the page needs the app that can look at it (1.1.50), also inside "either … or …"', async () => {
  const { PAGE_VALUE_APP } = await import('./stepVersions.js');
  const { problemOfStep } = await import('./stepShape.js');
  const look = (v) => ({ action_type: 'assert-browser', value: JSON.stringify({ op: 'exists', ...v }) }), js = look({ what: 'js', name: 'digitalData.page.name' });
  assert.equal(neededApp([js]), PAGE_VALUE_APP);
  assert.equal(neededApp([look({ what: 'cookie', name: 'js' })]), '1.1.37');
  assert.equal(neededApp([{ ...js, turned_off: true }]), '1.1.41');
  for (const value of [js.value, JSON.parse(js.value)]) assert.equal(neededApp([{ action_type: 'assert-any', value: JSON.stringify({ checks: [look({ what: 'tabs' }), { ...js, value }] }) }]), PAGE_VALUE_APP);
  assert.equal(problemOfStep(js), null);
  assert.match(problemOfStep(look({ what: 'js', name: '' })) || '', /what of the browser/);
});

test('is it on the page at all, shown or hidden, or not: only the desktop app 1.1.51 knows the words', async () => {
  const { THERE_APP } = await import('./stepVersions.js');
  const { problemOfStep } = await import('./stepShape.js');
  const thing = (name) => ({ action_type: 'assert-element-has', locator_value_1: '#a', value: JSON.stringify({ rules: [{ kind: 'state', name }] }) });
  const text = (op) => ({ action_type: 'assert-page', value: JSON.stringify({ what: 'text', op, value: 'Settings' }) });
  for (const a of [thing('absent'), thing('present'), text('absent'), text('present')]) {
    assert.equal(neededApp([a]), THERE_APP);
    assert.equal(neededApp([{ action_type: 'assert-any', value: JSON.stringify({ checks: [a] }) }]), THERE_APP);
    assert.equal(neededApp([{ ...a, turned_off: true }]), '1.1.41');
    assert.equal(problemOfStep(a), null);
  }
  assert.equal(neededApp([thing('hidden')]), null);
  assert.ok(problemOfStep({ action_type: 'assert-page', value: JSON.stringify({ what: 'title', op: 'absent', value: 'x' }) }));
  assert.match(problemOfStep({ ...thing('absent'), value: JSON.stringify({ rules: [{ kind: 'state', name: 'absent' }, { kind: 'text', op: 'equals', value: 'x' }] }) }), /cannot check anything else/);
});

test('a tag in the page’s code: only the desktop app 1.1.53 knows it', async () => {
  const { neededApp, TAG_APP, checksTag } = await import('./stepVersions.js');
  const tag = (s) => ({ action_type: 'assert-page', value: JSON.stringify({ what: 'tag', tag: 'script', read: 'src', op: 'contains', value: 'a.js', ...s }) });
  assert.equal(TAG_APP, '1.1.53');
  assert.equal(neededApp([tag()]), '1.1.53'); assert.equal(neededApp([tag({ op: 'notEquals' })]), '1.1.53');
  assert.equal(neededApp([{ ...tag(), turned_off: true }]), '1.1.41');
  assert.equal(neededApp([{ action_type: 'assert-any', value: JSON.stringify({ checks: [tag(), { action_type: 'assert-text-visible', value: 'x' }] }) }]), '1.1.53');
  assert.equal(checksTag({ action_type: 'assert-page', value: '{"what":"title","op":"equals","value":"tag"}' }), false);
});

test('a size against the window, "fits wholly inside the window" and the new ways to remember need 1.1.57', async () => {
  const { WINDOW_APP } = await import('./stepVersions.js');
  const { problemOfStep } = await import('./stepShape.js');
  const { browserNeeds, recorderNeeds, RECORDER_11 } = await import('./codeImport/stepCode.js');
  const has = (rule) => ({ action_type: 'assert-element-has', locator_value_1: '#a', value: JSON.stringify({ rules: [rule] }) });
  const keep = (spec, more = {}) => ({ action_type: 'remember', ...more, value: JSON.stringify({ name: 'H', ...spec }) });
  const size = keep({ from: 'size', size: 'height' }, { locator_value_1: '#a' }), js = keep({ from: 'js', js: 'window.innerHeight' });
  const inWindow = has({ kind: 'size', name: 'height', op: 'lt', against: 'window' });
  for (const a of [inWindow, has({ kind: 'state', name: 'wholeInView' }), size, js, { action_type: 'assert-any', value: JSON.stringify({ checks: [inWindow, inWindow] }) }]) assert.equal(neededApp([a]), WINDOW_APP, a.value);
  assert.notEqual(neededApp([has({ kind: 'size', name: 'height', op: 'lt', value: '600' })]), WINDOW_APP);
  assert.equal(neededApp([keep({ from: 'text' }, { locator_value_1: '#a' })]), null);
  assert.equal(neededApp([{ ...js, turned_off: true }]) === WINDOW_APP, false);
  assert.deepEqual([js, size].map(problemOfStep), [null, null]);
  for (const bad of ['alert(1)', 'dataLayer[*].event', '', undefined]) assert.match(problemOfStep(keep({ from: 'js', js: bad })), /which JavaScript value/);
  assert.match(problemOfStep(keep({ from: 'size', size: 'depth' }, { locator_value_1: '#a' })), /which size/);
  assert.match(problemOfStep(keep({ from: 'text' })), /which element/);
  assert.equal(browserNeeds(js), 'never');
  assert.equal(browserNeeds(size), null);
  assert.equal(recorderNeeds(size), RECORDER_11);
});

test('a value of several, yes or no, a gap, a time and a rule set against another element need 1.1.58', async () => {
  const { VALUES_APP } = await import('./stepVersions.js');
  const { problemOfStep } = await import('./stepShape.js');
  const { browserNeeds, browserRefusal } = await import('./codeImport/stepCode.js');
  const at = { locator_value_1: '#a' }, other = { target: 'b', locatorType: 'css', locatorValues: ['#b'] };
  const has = (rule) => ({ action_type: 'assert-element-has', ...at, value: JSON.stringify({ rules: [rule] }) });
  const keep = (spec) => ({ action_type: 'remember', ...at, value: JSON.stringify({ name: 'V', ...spec }) });
  const good = [has({ kind: 'size', name: 'height', op: 'lt', against: 'element', other }), has({ kind: 'text', op: 'equals', against: 'element', other }), keep({ from: 'state', state: 'shown' }), keep({ from: 'like', of: 'lowest' }), keep({ from: 'gap', other }), keep({ from: 'time' })];
  for (const a of good) {
    assert.equal(neededApp([a]), VALUES_APP, a.value);
    assert.equal(problemOfStep(a), null, a.value);
    assert.equal(browserNeeds(a), 'never', a.value);
    assert.match(browserRefusal([a]).message, /compares one element|saves a kind of value/);
  }
  assert.equal(neededApp([{ action_type: 'assert-any', value: JSON.stringify({ checks: [good[0], good[1]] }) }]), VALUES_APP);
  assert.equal(browserNeeds(keep({ from: 'style', style: 'color' })), 'never');
  assert.equal(neededApp([{ ...good[0], turned_off: true }]) === VALUES_APP, false);
  for (const bad of [has({ kind: 'size', name: 'height', op: 'lt', against: 'element' }), has({ kind: 'class', name: 'x', against: 'element', other }), keep({ from: 'gap' }), keep({ from: 'gap', other: { locatorValues: [] } })]) assert.match(problemOfStep(bad), /which other element/);
  for (const bad of [keep({ from: 'like' }), keep({ from: 'state', state: 'big' })]) assert.match(problemOfStep(bad), /what of the element/);
});

test('"scrolls up and down" needs 1.1.59, and recorder 1.0.53 in this browser', async () => {
  const { SCROLLS_APP } = await import('./stepVersions.js');
  const { problemOfStep } = await import('./stepShape.js');
  const { recorderNeeds, RECORDER_12 } = await import('./codeImport/stepCode.js');
  for (const name of ['scrolls', 'notScrolls']) {
    const a = { action_type: 'assert-element-has', locator_value_1: '#a', value: JSON.stringify({ rules: [{ kind: 'state', name }] }) };
    assert.equal(neededApp([a]), SCROLLS_APP); assert.equal(problemOfStep(a), null); assert.equal(recorderNeeds(a), RECORDER_12);
    assert.equal(neededApp([{ action_type: 'assert-any', value: JSON.stringify({ checks: [a, a] }) }]), SCROLLS_APP);
    assert.notEqual(neededApp([{ ...a, turned_off: true }]), SCROLLS_APP);
  }
});

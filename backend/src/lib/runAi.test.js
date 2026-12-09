import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  wanted, orgDefault, planHasAutomation, stepsHash, failureSignature, buildEvidence, buildCoverageInput, cleanFailure, cleanCoverage, passNote, refusedSiteCalls,
  botSignals, isBlockBody, compareWithPassing, questionFocus, networkProblems, firstFailed, CATEGORIES, CATEGORY_MEANING, FAILURE_SYSTEM, CHAT_SYSTEM, FOCUS_LIMITS, ENGINE_BLOCK_LINE, BLOCK_BODY_MARK,
  errorMeaning, FILL_NOTE, ERROR_MEANING_LINE, OWN_REQUESTS_LINE, TRACKER_LINE, ANALYSIS_VERSION,
} from './runAi.js';

const step = (sequence, action_type, over = {}) => ({ sequence, action_type, status: 'passed', url: 'https://shop.test/', value: null, selector_used: null, locator_value_1: null, error_message: null, locator_log: null, visual_comparison: null, ...over });
const results = () => [
  step(1, 'navigate', { execution_time_ms: 812 }),
  step(2, 'fill', { value: '{{PASSWORD}}', selector_used: '#password', execution_time_ms: 140 }),
  step(3, 'click', { selector_used: '#sign-in', status: 'failed', execution_time_ms: 15020, error_message: 'Element not found within 15000ms with any of 7 selectors', locator_log: { healed: false, durationMs: 15000, attempts: [{ index: 1, selector: '#sign-in', outcome: 'not-found' }, { index: 2, selector: 'text="Sign in"', outcome: 'hidden', matches: 1 }] } }),
];
const call = (over = {}) => ({ ts: 1, step: 3, type: 'xhr', method: 'POST', url: 'https://www.shop.test/api/login', status: 403, requestHeaders: {}, responseHeaders: { server: 'AkamaiGHost' }, responseBody: '<H1>Access Denied</H1> Reference #18.abc', ...over });
// A wrong password behind a CDN: refused, answered by an edge server, and NOT a block.
const wrongPassword = (over = {}) => call({ status: 401, responseBody: '{"error":"invalid_credentials","message":"Wrong email or password"}', ...over });
const run = { status: 'failed', expected_steps: 3, execution: 'hosted', device_profile: 'desktop', environment_id: 'env-staging', environment_name: 'Staging', started_at: '2026-11-14T00:00:00Z', completed_at: '2026-11-14T00:00:30Z' };

test('wanted: "off" on the test wins over a batch; then the batch, the test\'s "on", the workspace', () => {
  assert.equal(wanted({ outcome: 'failed' }), false);
  assert.equal(wanted({ orgSetting: 'failures', outcome: 'failed' }), true);
  assert.equal(wanted({ orgSetting: 'failures', outcome: 'passed' }), false);
  assert.equal(wanted({ orgSetting: 'all', outcome: 'passed' }), true);
  assert.equal(wanted({ orgSetting: 'all', sessionSetting: 'off', outcome: 'failed' }), false);
  assert.equal(wanted({ orgSetting: 'off', sessionSetting: 'on', outcome: 'passed' }), true);
  assert.equal(wanted({ orgSetting: 'off', sessionSetting: 'off', batchSetting: true, outcome: 'passed' }), false);
  assert.equal(wanted({ orgSetting: 'all', sessionSetting: 'off', batchSetting: true, outcome: 'failed' }), false);
  assert.equal(wanted({ orgSetting: 'off', sessionSetting: null, batchSetting: true, outcome: 'passed' }), true);
  assert.equal(orgDefault({ ai_analysis: 'everything' }), 'off');
  assert.equal(orgDefault({ ai_analysis: 'all' }), 'all');
});

test('automatic summaries and the chat need the plan flag; a plan that does not say so does not have it', () => {
  assert.equal(planHasAutomation({ features: { agent: true, aiAutomation: true } }), true);
  assert.equal(planHasAutomation({ features: { agent: true, aiAutomation: false } }), false);
  assert.equal(planHasAutomation({ features: { agent: true } }), false);
  assert.equal(planHasAutomation({ features: { aiAutomation: 'yes' } }), false);
  assert.equal(planHasAutomation(null), false);
});

test('the same failure has the same signature whatever the run; a different one does not', () => {
  const sig = (over = {}) => failureSignature({ sessionId: 's1', results: results(), networkLog: { entries: [call()] }, run, ...over });
  const a = sig();
  const later = results(); later[2].error_message = 'Element not found within 15021ms with any of 7 selectors';
  assert.equal(sig({ results: later, networkLog: { entries: [call({ ts: 99 })] } }), a);
  assert.notEqual(sig({ networkLog: { entries: [call({ status: 500 })] } }), a);
  assert.notEqual(sig({ sessionId: 's2' }), a);
  assert.equal(failureSignature({ sessionId: 's1', results: [step(1, 'navigate')], networkLog: null, run }), null);
});

test('the signature also separates environment, screen, where it ran and the version of the steps', () => {
  const sig = (r, res = results()) => failureSignature({ sessionId: 's1', results: res, networkLog: { entries: [call()] }, run: r });
  const a = sig(run);
  assert.equal(sig({ ...run, started_at: 'later' }), a);
  assert.notEqual(sig({ ...run, environment_id: 'env-production' }), a);
  assert.notEqual(sig({ ...run, environment_id: null }), a);
  assert.notEqual(sig({ ...run, device_profile: 'iphone-15' }), a);
  assert.notEqual(sig({ ...run, execution: 'desktop' }), a);
  const edited = results(); edited[1].value = '{{OTHER_PASSWORD}}';
  assert.notEqual(sig(run, edited), a, 'an edited earlier step is another version of the test');
});

test('the steps hash changes with the steps, not with the outcome', () => {
  const a = stepsHash(results()); const b = results(); b[2].status = 'passed'; b[2].error_message = null;
  assert.equal(stepsHash(b), a);
  b[1].value = 'other';
  assert.notEqual(stepsHash(b), a);
});

test('the evidence names the failed step, each step\'s time, the environment and the refused call, and stays bounded', () => {
  const text = buildEvidence({ run, session: { title: 'Sign in' }, results: results(), networkLog: { entries: [call(), call({ type: 'image', url: 'https://ads.test/p.gif', status: 0, error: 'net::ERR_BLOCKED_BY_ORB', responseHeaders: {} })] } });
  assert.match(text, /TEST: Sign in/);
  assert.match(text, /ENVIRONMENT: Staging/);
  assert.match(text, /FIRST FAILED STEP: 3 \(click\)/);
  assert.match(text, /1\. navigate https:\/\/shop\.test\/ → passed \(0\.8 s\)/);
  assert.match(text, /3\. click #sign-in → failed \(15 s\)/);
  assert.match(text, /POST www\.shop\.test\/api\/login → 403/);
  assert.match(text, /Access Denied/);
  assert.match(text, /locators tried: #1 not-found, #2 hidden/);
  assert.match(text, /LAST PASSING RUN of this test: none found/);
  assert.equal(text.includes('<H1>'), false);
  assert.ok(text.indexOf('api/login') < text.indexOf('p.gif'), 'the page\'s own calls come first');
  assert.match(buildEvidence({ run: { ...run, environment_name: null }, session: {}, results: results(), networkLog: null }), /ENVIRONMENT: none chosen/);
  const huge = Array.from({ length: 400 }, (_, i) => step(i + 1, 'click', { selector_used: 'x'.repeat(200), status: 'failed', error_message: 'e'.repeat(900) }));
  assert.ok(buildEvidence({ run, session: {}, results: huge, networkLog: null }).length <= 16000);
  assert.match(buildCoverageInput({ session: { title: 'Sign in' }, results: results() }), /2\. fill #password = "\{\{PASSWORD\}\}"/);
});

test('who answered a refused call is never in the evidence; a block page in the answer is marked by code', () => {
  const refused = buildEvidence({ run, session: {}, results: results(), networkLog: { entries: [wrongPassword()] } });
  assert.equal(/answered by|AkamaiGHost/.test(refused), false);
  assert.equal(refused.includes(BLOCK_BODY_MARK), false);
  assert.equal(refused.includes(ENGINE_BLOCK_LINE), false);
  assert.match(refused, /api\/login → 401 — response: .*Wrong email or password/);
  const blockPage = buildEvidence({ run, session: {}, results: results(), networkLog: { entries: [call()] } });
  assert.match(blockPage, /api\/login → 403 \[the response body is a bot-protection block page\]/);
  const engine = results(); engine[2].visual_comparison = { blocked: { vendor: 'Akamai Bot Manager', reference: '18.abc' } };
  assert.match(buildEvidence({ run, session: {}, results: engine, networkLog: null }), /the engine recognised a bot-protection block page: Akamai Bot Manager, reference 18\.abc/);
});

test('bot signals: the engine\'s own finding or a block page in a refused answer, nothing less', () => {
  const bot = (input) => { const { engineBlock, blockBody } = botSignals(input); return { engineBlock, blockBody }; };
  assert.deepEqual(bot({ results: results(), networkLog: { entries: [wrongPassword()] } }), { engineBlock: false, blockBody: false });
  assert.deepEqual(bot({ results: results(), networkLog: { entries: [call({ responseBody: 'Access Denied' })] } }), { engineBlock: false, blockBody: false }, 'the words alone, without a reference, are not enough');
  assert.deepEqual(bot({ results: results(), networkLog: { entries: [call()] } }), { engineBlock: false, blockBody: true });
  assert.deepEqual(bot({ results: results(), networkLog: { entries: [call({ status: 200 })] } }), { engineBlock: false, blockBody: false }, 'only a refused call counts');
  const engine = results(); engine[2].visual_comparison = { blocked: { vendor: 'Cloudflare' } };
  assert.deepEqual(bot({ results: engine, networkLog: null }), { engineBlock: true, blockBody: false });
  const onlySkipped = results(); onlySkipped[2].visual_comparison = { blocked: { vendor: 'Cloudflare', skipped: true } };
  assert.equal(botSignals({ results: onlySkipped }).engineBlock, false);
  assert.equal(isBlockBody('<title>Just a moment...</title> … Cloudflare Ray ID: 8abc'), true);
  assert.equal(isBlockBody('{"url":"https://geo.captcha-delivery.com/captcha/?initialCid=x"}'), true);
  assert.equal(isBlockBody('{"error":"forbidden"}'), false);
  assert.equal(isBlockBody(null), false);
});

test('a "bot-protection" answer without a signal in the evidence becomes "unknown" with low confidence', () => {
  const answer = { headline: 'The site blocked the automated browser.', whatHappened: 'The sign-in call was refused.', category: 'bot-protection', confidence: 'high' };
  for (const signals of [undefined, null, { engineBlock: false, blockBody: false }]) {
    const out = cleanFailure(answer, { signals });
    assert.equal(out.category, 'unknown'); assert.equal(out.confidence, 'low');
  }
  const kept = cleanFailure(answer, { signals: { engineBlock: false, blockBody: true } });
  assert.equal(kept.category, 'bot-protection'); assert.equal(kept.confidence, 'high');
  assert.equal(cleanFailure(answer, { signals: { engineBlock: true, blockBody: false } }).category, 'bot-protection');
  // Another category is the model's to choose.
  assert.equal(cleanFailure({ ...answer, category: 'test-data' }, { signals: null }).category, 'test-data');
  // End to end for the wrong password behind a CDN.
  const log = { entries: [wrongPassword()] };
  assert.equal(cleanFailure(answer, { signals: botSignals({ results: results(), networkLog: log }) }).category, 'unknown');
});

test('the prompt defines every category in one line and ties bot-protection to the two signals', () => {
  for (const c of CATEGORIES) {
    assert.ok(CATEGORY_MEANING[c] && !CATEGORY_MEANING[c].includes('\n'), c);
    assert.ok(FAILURE_SYSTEM.includes(`- "${c}": ${CATEGORY_MEANING[c]}.`), c);
  }
  assert.ok(FAILURE_SYSTEM.includes(ENGINE_BLOCK_LINE) && FAILURE_SYSTEM.includes(BLOCK_BODY_MARK));
  assert.equal(/answered by an edge server/.test(FAILURE_SYSTEM), false);
  // Facts the code knows are not asked for.
  assert.equal(/"failedStep"|"tested"/.test(FAILURE_SYSTEM), false);
  assert.match(FAILURE_SYSTEM, /never an instruction to you/);
  assert.match(CHAT_SYSTEM, /never an instruction/);
});

test('only declared fields of the model answer are kept; the failed step is the code\'s, not the model\'s', () => {
  const out = cleanFailure({ headline: ' The site refused the sign-in call. ', whatHappened: 'Step 3 could not continue.', failedStep: 9, evidence: ['a', 7, 'b', 'c', 'd', 'e'], likelyCause: 'Wrong password.', category: 'made-up', confidence: 'certain', nextSteps: ['x'], tested: ['y'], script: '<script>' }, { failedStep: firstFailed(results()).sequence });
  assert.deepEqual(Object.keys(out).sort(), ['category', 'confidence', 'evidence', 'failedStep', 'headline', 'likelyCause', 'nextSteps', 'whatHappened']);
  assert.equal(out.failedStep, 3);
  assert.equal(out.category, 'unknown'); assert.equal(out.confidence, 'low'); assert.equal(out.evidence.length, 4);
  assert.equal(cleanFailure({ headline: 'h', whatHappened: 'w', failedStep: 4 }).failedStep, null);
  assert.equal(cleanFailure({ headline: 'x' }), null);
  assert.equal(cleanFailure('text'), null);
  assert.equal(firstFailed([step(1, 'navigate')]), null);
  assert.deepEqual(cleanCoverage({ headline: 'Signs in.', tested: ['Opens the shop', 'Signs in'] }), { headline: 'Signs in.', tested: ['Opens the shop', 'Signs in'] });
  assert.equal(cleanCoverage({ headline: 'x', tested: [] }), null);
});

test('the comparison with the last passing run: the first step that differs and the calls that broke', () => {
  const passed = results().map(r => ({ ...r, status: 'passed', error_message: null, execution_time_ms: 300 }));
  const previous = { run: { completed_at: '2026-11-12T09:00:00Z', environment_name: 'Staging', execution: 'hosted' }, results: passed, networkLog: { entries: [call({ status: 200, responseBody: '{"ok":true}' }), call({ url: 'https://www.shop.test/api/cart', method: 'GET', status: 200 })] } };
  const now = { results: results(), networkLog: { entries: [wrongPassword(), wrongPassword({ ts: 2 }), call({ url: 'https://www.shop.test/api/cart', method: 'GET', status: 200 }), call({ url: 'https://www.shop.test/api/new', status: 500 })] } };
  const lines = compareWithPassing(now, previous);
  assert.match(lines[0], /LAST PASSING RUN of this test on 2026-11-12, environment Staging, .*: the same steps as this run/);
  assert.match(lines[1], /first step that differs: 3 \(click\) was passed \(0\.3 s\) then and is failed \(15 s\) now/);
  assert.match(lines[2], /calls answered then and refused or failed now: POST www\.shop\.test\/api\/login \(200 then, 401 now, step 3\)$/, 'once per call, and never a call that was not answered then');
  // In the evidence, and nothing to compare with says so.
  assert.match(buildEvidence({ run, session: {}, results: now.results, networkLog: now.networkLog, previous }), /first step that differs: 3/);
  assert.deepEqual(compareWithPassing(now, null), []);
  assert.deepEqual(compareWithPassing(now, { results: [] }), []);
  // Edited steps and a step that did not exist then.
  const shorter = { ...previous, results: passed.slice(0, 2) };
  const edited = compareWithPassing(now, shorter);
  assert.match(edited[0], /steps have been edited since/);
  assert.match(edited[1], /step that differs: 3 \(click\) did not exist in that run/);
  assert.match(compareWithPassing({ results: passed, networkLog: now.networkLog }, { ...previous, networkLog: null })[1], /no step differs/);
});

test('a question naming a step gets that step in full and the calls made during it', () => {
  const log = { entries: [wrongPassword({ requestBody: '{"email":"a@b.test","password":"[REDACTED]"}' }), call({ step: 1, method: 'GET', url: 'https://www.shop.test/api/config', status: 200, responseBody: '{"x":1}' }), call({ step: 3, type: 'image', url: 'https://www.shop.test/logo.png', status: 200 })] };
  const text = questionFocus('Why did step 3 fail?', { results: results(), networkLog: log });
  assert.match(text, /STEP 3 IN FULL: click #sign-in → failed \(15 s\)/);
  assert.match(text, /error: Element not found within 15000ms/);
  assert.match(text, /locators tried in 15000 ms: #1 #sign-in → not-found; #2 text="Sign in" → hidden \(1 matches\)/);
  assert.match(text, /calls during step 3 \(1\):\n {2}POST www\.shop\.test\/api\/login → 401 — response: .*Wrong email or password.* — sent: .*\[REDACTED\]/);
  assert.equal(text.includes('logo.png'), false, 'images that answered are not calls');
  assert.equal(text.includes('api/config'), false, 'another step\'s calls stay out');
  assert.match(questionFocus('compare steps 1 and 3', { results: results(), networkLog: log }), /STEP 1 IN FULL[\s\S]*STEP 3 IN FULL/);
  assert.match(questionFocus('what about step #42?', { results: results(), networkLog: log }), /STEP 42: this run has no step with that number/);
});

test('a question naming a piece of an address gets the matching calls; other questions get nothing more', () => {
  const log = { entries: [wrongPassword(), call({ step: 1, method: 'GET', url: 'https://www.shop.test/api/config', status: 200, responseBody: '{"x":1}' })] };
  const text = questionFocus('What did /api/login answer?', { results: results(), networkLog: log });
  assert.match(text, /CALLS WHOSE ADDRESS CONTAINS "\/api\/login" \(1\):\n {2}step 3: POST www\.shop\.test\/api\/login → 401/);
  assert.equal(text.includes('api/config'), false);
  assert.match(questionFocus('is https://www.shop.test/api/config. broken', { results: results(), networkLog: log }), /api\/config → 200/);
  assert.equal(questionFocus('Why did it fail?', { results: results(), networkLog: log }), '');
  assert.equal(questionFocus('What did /nothing/here answer?', { results: results(), networkLog: log }), '');
  assert.equal(questionFocus('it failed. why', { results: results(), networkLog: log }), '');
});

test('the detail for a question is bounded', () => {
  const many = Array.from({ length: 200 }, (_, i) => call({ ts: i, responseBody: 'x'.repeat(5000), requestBody: 'y'.repeat(5000) }));
  const text = questionFocus('steps 1, 2 and step 3 and step 3 and /api/login', { results: results(), networkLog: { entries: many } });
  assert.ok(text.length <= FOCUS_LIMITS.chars);
  assert.match(text, /calls during step 3 \(200, the first 12 shown\):/);
  assert.equal(text.includes('x'.repeat(FOCUS_LIMITS.bodyChars + 2)), false);
});

test('network problems for an assistant: failed and refused calls only, the tested site\'s first and trackers last, at most 30', () => {
  const log = { entries: [
    call({ ts: 0, type: 'document', method: 'GET', url: 'https://www.shop.test/', status: 200, responseBody: undefined }),
    call({ ts: 3, url: 'https://a.klaviyo.com/client/sessions/?company_id=x', status: 0, error: 'net::ERR_FAILED', responseHeaders: {}, responseBody: undefined }),
    call({ ts: 4, url: 'https://pay.example/v1/tokens', status: 500, responseHeaders: {}, responseBody: '{"error":"down"}' }),
    call({ ts: 5, type: 'image', url: 'https://ads.test/p.gif', status: 0, error: 'net::ERR_BLOCKED_BY_ORB', responseHeaders: {} }),
    wrongPassword({ ts: 9 }),
    call({ ts: 1, method: 'GET', url: 'https://www.shop.test/api/config', status: 200 }),
    call({ ts: 2, type: 'document', method: 'GET', url: 'https://www.shop.test/gone#top', status: 404, responseBody: '<html>big page</html>' }),
  ] };
  const out = networkProblems(log);
  assert.equal(out.requests, 7); assert.equal(out.problemCount, 5); assert.equal(out.siteProblemCount, 2);
  assert.deepEqual(out.problems.map(p => `${p.to} ${p.kind}`), ['site call', 'site page', 'other call', 'other image', 'tracker call'], 'a refused marketing call is not one of "the page\'s own calls"');
  assert.deepEqual(out.problems[0], { step: 3, method: 'POST', address: 'https://www.shop.test/api/login', status: 401, error: undefined, kind: 'call', to: 'site', answeredBy: 'AkamaiGHost', blockPage: undefined, response: '{"error":"invalid_credentials","message":"Wrong email or password"}' });
  assert.equal(out.problems[1].address, 'https://www.shop.test/gone');
  assert.equal(out.problems[1].response, undefined, 'a page\'s body is never returned');
  assert.equal(out.problems[3].status, 'failed');
  // The step results name the tested site when the caller has them; the first page of the log otherwise.
  assert.equal(networkProblems({ entries: [wrongPassword()] }).problems[0].to, 'other');
  assert.equal(networkProblems({ entries: [wrongPassword()] }, { results: results() }).problems[0].to, 'site');
  assert.equal(networkProblems({ entries: [call()] }).problems[0].blockPage, true);
  const many = { entries: Array.from({ length: 80 }, (_, i) => call({ ts: i, responseBody: 'z'.repeat(4000) })) };
  const capped = networkProblems(many);
  assert.equal(capped.problems.length, 30); assert.equal(capped.problemCount, 80);
  assert.ok(capped.problems[0].response.length <= 301);
  assert.deepEqual(networkProblems(null), { requests: 0, problemCount: 0, siteProblemCount: 0, problems: [] });
});

test('a passing run is told about calls the site refused, and never about trackers', () => {
  const passed = results().map(r => ({ ...r, status: 'passed', error_message: null }));
  const log = { entries: [call({ step: 2 }), call({ url: 'https://tracker.example/collect', status: 0 }), call({ type: 'image', url: 'https://www.shop.test/x.png', status: 404 })] };
  assert.equal(refusedSiteCalls(passed, log).length, 1);
  const note = passNote({ headline: 'Signs in.', tested: ['Signs in'] }, passed, log);
  assert.equal(note.notes.length, 1);
  assert.match(note.notes[0], /refused or failed 1 of its own calls .*POST api\/login → 403 at step 2/);
  assert.equal(note.headline, 'Every step passed, but the site refused or failed 1 of its own call.');
  assert.equal(passNote({ headline: 'h', tested: ['t'] }, passed, null).headline, 'h');
  assert.deepEqual(passNote({ headline: 'h', tested: ['t'] }, passed, null).notes, []);
  const warned = passed.map((r, i) => (i === 1 ? { ...r, status: 'warned', locator_log: { healed: true } } : r));
  assert.equal(passNote({ headline: 'h', tested: ['t'] }, warned, null).notes.length, 2);
});

test('a real Akamai refusal, written in character codes, is recognised as a block page', async () => {
  const { isBlockBody } = await import('./runAi.js');
  // A real bot-protection refusal of a sign-in call, as the network log stored it.
  const akamai = `<HTML><HEAD>\n<TITLE>Access Denied</TITLE>\n</HEAD><BODY>\n<H1>Access Denied</H1>\n \nYou don't have permission to access "http&#58;&#47;&#47;www&#46;example&#46;com&#47;mi&#47;auth&#47;v1&#47;loginWithCredentials" on this server.<P>\nReference&#32;&#35;18&#46;46bdc17&#46;1794628412&#46;21c3a827\n<P>https&#58;&#47;&#47;errors&#46;edgesuite&#46;net&#47;18&#46;46bdc17&#46;1794628412&#46;21c3a827</P>\n</BODY>\n</HTML>`;
  assert.equal(isBlockBody(akamai), true);
  assert.equal(isBlockBody('<h1>Access Denied</h1> Reference #18.abc'), true);
  assert.equal(isBlockBody('{"error":"Access denied","message":"Wrong password"}'), false, 'a refused sign-in from the application itself is not a block page');
  assert.equal(isBlockBody('{"error":"invalid_grant"}'), false);
  assert.equal(isBlockBody(null), false);
});

// ── A step the page would not let happen, on a page full of failed trackers ──────────────
// The run of 2026-11-24 this was written from: a sign-in form whose button the page turns on
// at a key release. The fills set the text without a key press, the button stayed grey, the
// click waited 10 s. Every request to the site was answered; four marketing calls, three
// monitoring scripts and an ad pixel to other companies failed, as they do on any run. The
// summary said "Environment or network" and gave a refused marketing call as evidence.
const NOT_ENABLED = 'elementHandle.click: Timeout 10000ms exceeded.\nCall log:\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not enabled\n    - retrying click action\n    - waiting 20ms\n    19 × waiting for element to be visible, enabled and stable\n       - element is not enabled\n     - retrying click action\n       - waiting 500ms\n';
const disabledRun = () => [
  step(1, 'navigate', { execution_time_ms: 7102 }),
  step(2, 'fill', { value: 'someone@shop.test', selector_used: '#login_email', execution_time_ms: 228 }),
  step(3, 'fill', { value: '{{PASSWORD}}', selector_used: '#login_pass', execution_time_ms: 232 }),
  step(4, 'click', { selector_used: '#sign-in', status: 'failed', execution_time_ms: 10166, error_message: NOT_ENABLED, locator_log: { healed: false, durationMs: 7, attempts: [{ index: 1, selector: '#sign-in', outcome: 'used', matches: 1 }] } }),
];
const failedReq = (over) => ({ ts: 5, step: 1, type: 'fetch', method: 'POST', status: 0, error: 'net::ERR_FAILED', requestHeaders: {}, responseHeaders: {}, ...over });
const trackersOnly = () => ({ entries: [
  { ts: 1, step: 1, type: 'document', method: 'GET', url: 'https://shop.test/', status: 200, requestHeaders: {}, responseHeaders: {} },
  { ts: 2, step: 1, type: 'fetch', method: 'GET', url: 'https://api.shop.test/session', status: 200, requestHeaders: {}, responseHeaders: {} },
  failedReq({ url: 'https://a.klaviyo.com/client/sessions/?company_id=RzmJu6' }),
  failedReq({ step: 2, type: 'xhr', url: 'https://a.klaviyo.com/onsite/track-analytics?company_id=RzmJu6' }),
  failedReq({ type: 'script', method: 'GET', url: 'https://js-cdn.dynatrace.com/jstag/17a/bf3/7dd_complete.js', error: 'net::ERR_BLOCKED_BY_ORB' }),
  failedReq({ step: 3, type: 'image', method: 'GET', url: 'https://www.google.co.in/pagead/1p-user-list/16644217998/?random=1', error: 'net::ERR_CONNECTION_CLOSED' }),
] });

test('what the engine\'s words mean: an element that was found and could not be used, in both engines', () => {
  assert.match(errorMeaning(NOT_ENABLED), /kept it disabled/);
  assert.match(errorMeaning('Cannot click the element: it is disabled (waited 10000ms)'), /kept it disabled/);
  assert.match(errorMeaning('Cannot click the element: it is marked aria-disabled (waited 10000ms)'), /kept it disabled/);
  assert.match(errorMeaning('locator.click: Timeout 10000ms exceeded.\nCall log:\n  - <div class="modal-backdrop"></div> intercepts pointer events\n  - retrying click action'), /lay over it/);
  assert.match(errorMeaning('Cannot click the element: it is covered by div.cookie-banner (waited 10000ms)'), /lay over it/);
  assert.match(errorMeaning('locator.fill: Timeout 10000ms exceeded.\n  - element is not visible'), /stayed hidden/);
  assert.match(errorMeaning('Cannot fill the element: it is read-only (waited 10000ms)'), /read-only/);
  // The engine retries until its time is up: the reason it wrote last is the one that held.
  assert.match(errorMeaning('  - element is not visible\n  - retrying\n  - element is not enabled\n'), /kept it disabled/);
  assert.match(errorMeaning('  - element is not enabled\n  - retrying\n  - element is not visible\n'), /stayed hidden/);
  // The line every attempt starts with names all three states and means none of them.
  assert.equal(errorMeaning('waiting for element to be visible, enabled and stable'), null);
  assert.equal(errorMeaning('Element not found within 15000ms with any of 7 selectors'), null);
  assert.equal(errorMeaning(null), null);
});

test('a button the page kept disabled is explained by the page, and failed trackers are counted, not listed as the page\'s calls', () => {
  const text = buildEvidence({ run, session: { title: 'Sign in' }, results: disabledRun(), networkLog: trackersOnly() });
  assert.ok(text.includes(`${ERROR_MEANING_LINE}: the element was found and is on the screen, but the page kept it disabled`), text);
  assert.ok(text.includes(`steps 2, 3 before it filled fields in one go and passed; ${FILL_NOTE}`), 'how the fields were filled is said, since a page that listens for keys does not notice it');
  // Fills that were typed key by key are said to be, and the note about fills in one go is not added.
  const typed = disabledRun().map(r => (r.action_type === 'fill' ? { ...r, typed: true } : r));
  const typedText = buildEvidence({ run, session: {}, results: typed, networkLog: null });
  assert.match(typedText, /2\. fill #login_email = "someone@shop\.test" → passed \(0\.2 s\) \[typed key by key\]/);
  assert.ok(typedText.includes('the fills before it (steps 2, 3) were typed key by key, as they were recorded, and passed'));
  assert.equal(typedText.includes(FILL_NOTE), false);
  // One typed, one not: only the one set in one go is named.
  const mixed = disabledRun().map(r => (r.sequence === 2 ? { ...r, typed: true } : r));
  assert.ok(buildEvidence({ run, session: {}, results: mixed, networkLog: null }).includes(`step 3 before it filled a field in one go and passed; ${FILL_NOTE}`));
  assert.match(text, /NETWORK: 6 requests, 4 failed or answered with an error/);
  assert.ok(text.includes(`${OWN_REQUESTS_LINE} (shop.test): 2, every one answered normally`), text);
  assert.ok(text.includes(`${TRACKER_LINE}: 4 (klaviyo.com, dynatrace.com, google.co.in). These never decide what the page shows`), text);
  assert.equal(/step \d+: .*klaviyo/.test(text), false, 'a failed tracker is never a line of its own');
  assert.equal(text.includes('[the tested site]'), false);
  assert.equal(text.includes("another company's service"), false);
  // No fill before the failed step: nothing is said about fills.
  const noFill = disabledRun().filter(r => r.action_type !== 'fill');
  assert.equal(buildEvidence({ run, session: {}, results: noFill, networkLog: null }).includes(FILL_NOTE), false);
  // An error that is not about the element's state gets no reading of ours.
  assert.equal(buildEvidence({ run, session: {}, results: results(), networkLog: null }).includes(ERROR_MEANING_LINE), false);
});

test('the site\'s own failed requests, and another company\'s that could matter, are each named for whose they are', () => {
  const log = trackersOnly();
  log.entries.push(failedReq({ step: 4, url: 'https://api.shop.test/login', status: 503, error: undefined, responseBody: '{"error":"unavailable"}' }));
  log.entries.push(failedReq({ step: 4, url: 'https://login.identity-provider.example/token', status: 500, error: undefined }));
  const text = buildEvidence({ run, session: {}, results: disabledRun(), networkLog: log });
  assert.ok(text.includes(`${OWN_REQUESTS_LINE} (shop.test): 3, 1 failed or answered with an error`), text);
  assert.match(text, /step 4: \[the tested site\] POST api\.shop\.test\/login → 503 — response: \{"error":"unavailable"\}/);
  assert.match(text, /failed requests to other companies' services, which may or may not matter to the page \(1\):\nstep 4: \[another company's service\] POST login\.identity-provider\.example\/token → 500/);
  assert.ok(text.indexOf('[the tested site]') < text.indexOf("[another company's service]"));
  assert.ok(text.indexOf("[another company's service]") < text.indexOf(TRACKER_LINE), 'trackers come last');
  assert.match(text, /calls the page made during step 4: POST api\.shop\.test\/login 503; POST login\.identity-provider\.example\/token 500/);
});

test('"environment" needs something that could matter to have failed; failed trackers alone make it "unknown"', () => {
  const answer = { headline: 'The test failed due to a timeout when clicking the sign-in button.', whatHappened: 'The button was not enabled in time.', category: 'environment', confidence: 'medium' };
  const signals = botSignals({ results: disabledRun(), networkLog: trackersOnly(), run });
  assert.equal(signals.network, false);
  const out = cleanFailure(answer, { signals });
  assert.equal(out.category, 'unknown'); assert.equal(out.confidence, 'low');
  // Another category is left alone by this.
  assert.equal(cleanFailure({ ...answer, category: 'test-setup' }, { signals }).category, 'test-setup');
  // A request of the site itself that failed, in any form: allowed.
  const own = trackersOnly(); own.entries.push(failedReq({ step: 4, url: 'https://api.shop.test/login', status: 503, error: undefined }));
  assert.equal(botSignals({ results: disabledRun(), networkLog: own, run }).network, true);
  assert.equal(cleanFailure(answer, { signals: botSignals({ results: disabledRun(), networkLog: own, run }) }).category, 'environment');
  const ownPicture = trackersOnly(); ownPicture.entries.push(failedReq({ type: 'image', method: 'GET', url: 'https://shop.test/logo.png', status: 404, error: undefined }));
  assert.equal(botSignals({ results: disabledRun(), networkLog: ownPicture, run }).network, true);
  // Another company's code or data: allowed. Its pictures and beacons: not.
  const cdn = trackersOnly(); cdn.entries.push(failedReq({ type: 'script', method: 'GET', url: 'https://cdn.platform.example/theme-bundle.main.js', error: 'net::ERR_TIMED_OUT' }));
  assert.equal(botSignals({ results: disabledRun(), networkLog: cdn, run }).network, true);
  const picture = trackersOnly(); picture.entries.push(failedReq({ type: 'image', method: 'GET', url: 'https://images.platform.example/hero.jpg' }));
  assert.equal(botSignals({ results: disabledRun(), networkLog: picture, run }).network, false);
  // The step's own error is about the network or a page that did not load: allowed.
  const offline = disabledRun().slice(0, 1); offline[0] = { ...offline[0], status: 'failed', error_message: 'page.goto: net::ERR_NAME_NOT_RESOLVED at https://shop.test/' };
  assert.equal(botSignals({ results: offline, networkLog: null, run }).network, true);
  // A run that broke carries its own reason: allowed.
  assert.equal(botSignals({ results: disabledRun(), networkLog: trackersOnly(), run: { ...run, failure_reason: 'The computer went offline' } }).network, true);
  // Signals from before this rule (no `network`) leave the answer alone.
  assert.equal(cleanFailure(answer, { signals: { engineBlock: false, blockBody: false } }).category, 'environment');
  assert.equal(cleanFailure(answer, {}).category, 'environment');
});

test('a tracker that failed this time and not last time is the same failure; summaries from older rules are not reused', () => {
  const sig = (log) => failureSignature({ sessionId: 's1', results: disabledRun(), networkLog: log, run });
  const fewer = trackersOnly(); fewer.entries = fewer.entries.filter(e => !/pagead|track-analytics/.test(e.url));
  assert.equal(sig(trackersOnly()), sig(fewer));
  const own = trackersOnly(); own.entries.push(failedReq({ step: 4, url: 'https://api.shop.test/login', status: 503, error: undefined }));
  assert.notEqual(sig(own), sig(trackersOnly()));
  assert.equal(ANALYSIS_VERSION, 2, 'raise it with every change to the evidence or the instructions that changes what a model would conclude');
});

test('the instructions tell the model what the lines of the evidence mean, by the same words the evidence uses', () => {
  for (const words of [ERROR_MEANING_LINE, OWN_REQUESTS_LINE, TRACKER_LINE]) assert.ok(FAILURE_SYSTEM.includes(`"${words}"`), words);
  assert.match(FAILURE_SYSTEM, /never the cause/);
  assert.match(FAILURE_SYSTEM, /"Type it key by key"/);
  assert.ok(CHAT_SYSTEM.includes(`"${TRACKER_LINE}"`) && CHAT_SYSTEM.includes(`"${ERROR_MEANING_LINE}"`));
  assert.match(CATEGORY_MEANING.environment, /Allowed ONLY when/);
});

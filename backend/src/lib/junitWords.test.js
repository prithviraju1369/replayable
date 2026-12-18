import { test } from 'node:test';
import assert from 'node:assert/strict';
import { junitStepName, junitExpected, junitHappened, junitProblem, junitCause } from './junitWords.js';
import { junitXml } from './junitXml.js';

// The QA-terms review of 2026-12-07 (N7): the file said "Check that this is shown: Sauce Labs Rucksack /
// Expected: The check holds / What happened: It was not shown" for a step the run page reads as below.
test('a failed check of a text reads in the file as on the run page', () => {
  const step = { sequence: 11, action_type: 'assert-text-visible', value: 'Sauce Labs Rucksack', error_message: 'Text "Sauce Labs Rucksack" was not visible within 10000ms' };
  assert.deepEqual(junitProblem(step), { step: 11, text: 'Check that the page says “Sauce Labs Rucksack”', expected: '“Sauce Labs Rucksack” is shown on the page', error: 'The text “Sauce Labs Rucksack” was not on the page (waited 10 s)' });
  assert.equal(junitHappened({ ...step, error_message: 'Text "Sauce Labs Rucksack" was not found on the page' }), '"Sauce Labs Rucksack" is not on the page');
  const not = { action_type: 'assert-text-not-visible', value: 'Epic sadface', error_message: 'Text "Epic sadface" is present but assertion expected it to be absent' };
  assert.deepEqual([junitStepName(not), junitExpected(not), junitHappened(not)], ['Check that the page does not say “Epic sadface”', '“Epic sadface” is not on the page', '"Epic sadface" is still on the page']);
  const out = junitXml({ name: 'x', cases: [{ title: 'Buy', outcome: 'failed', problems: [junitProblem(step)] }] });
  // Written once (the third review of 2026-12-07, B2): the headline is the message, the text holds what it does not say.
  assert.match(out, /<failure message="Step 11, Check that the page says “Sauce Labs Rucksack”: The text “Sauce Labs Rucksack” was not on the page \(waited 10 s\)">Expected: “Sauce Labs Rucksack” is shown on the page<\/failure>/);
  assert.equal(out.split('was not on the page').length - 1, 1, 'what happened is in the file once');
  assert.ok(!/The check holds|It was not shown/.test(out));
});

test('the page address, a page to open, a wait: named as the run page names them', () => {
  const url = { action_type: 'assert-url-contains', value: '/cart.html', error_message: 'URL "https://www.saucedemo.com/?token=LEAK" does not contain "/cart.html"' };
  assert.deepEqual([junitStepName(url), junitExpected(url), junitHappened(url)], ['Check that the address contains /cart.html', 'The page address contains "/cart.html"', 'The page address does not contain "/cart.html"']);
  assert.equal(junitStepName({ action_type: 'navigate', url: 'https://www.saucedemo.com/' }), 'Go to www.saucedemo.com');
  assert.equal(junitStepName({ action_type: 'navigate', url: 'https://shop.example.com/orders/2024?t=LEAK' }), 'Go to shop.example.com/orders/2024 …');
  // An action expects what its name says: nothing is written twice, and never "The step can be done".
  assert.equal(junitExpected({ action_type: 'navigate', url: 'https://www.saucedemo.com/inventory.html' }), '');
  assert.equal(junitHappened({ action_type: 'navigate', url: 'https://x.example/', error_message: 'page.goto: net::ERR_NAME_NOT_RESOLVED at https://x.example/?t=LEAK' }), 'The page could not be opened (ERR_NAME_NOT_RESOLVED)');
  assert.deepEqual([junitStepName({ action_type: 'wait', value: '2000' }), junitStepName({ action_type: 'wait', value: '1000' }), junitStepName({ action_type: 'wait', value: '250' })], ['Wait 2 seconds', 'Wait 1 second', 'Wait 0.3 seconds']);
});

test('a check of something on the page: the engine\'s own sentence, with what was expected taken from it', () => {
  const badge = { sequence: 12, action_type: 'assert-element-has', value: JSON.stringify({ target: 'badge “2”', rules: [{ kind: 'text', op: 'equals', value: '3' }] }), error_message: 'badge “2”: text should be “3” (it reads “2”)' };
  // The run page's sentences: the Expected box, and one sentence for what happened (B10).
  assert.deepEqual(junitProblem(badge), { step: 12, text: 'Check that badge “2” says “3”', expected: 'Badge “2” says “3”', error: 'It should say “3”. It says “2”.' });
  const cart = { ...badge, value: JSON.stringify({ target: 'the badge of “Cart”', rules: [{ kind: 'text', op: 'equals', value: '3' }] }) };
  assert.deepEqual([junitStepName(cart), junitExpected(cart)], ['Check that the badge of “Cart” says “3”', 'The badge of “Cart” says “3”']);
  // Not on the page: the thing is named the way the step names it.
  assert.equal(junitHappened({ ...badge, error_message: 'Element not found within 10000ms with any of 7 selectors' }), 'The badge “2” was not on the page (waited 10 s)');
  assert.equal(junitExpected({ ...badge, error_message: 'Element not found within 10000ms with any of 7 selectors' }), 'Badge “2” says “3”');
  const list = { action_type: 'assert-list', value: JSON.stringify({ target: 'all prices', rules: [{ kind: 'sorted' }] }), error_message: 'all prices: should be sorted low to high, but “$29.99” (1st) comes before “$9.99” (2nd)' };
  assert.equal(junitHappened(list), 'All prices: should be sorted low to high, but “$29.99” (1st) comes before “$9.99” (2nd)');
  assert.equal(junitHappened({ action_type: 'assert-page', value: '{"what":"title","value":"Shop"}', error_message: 'The page title should be “Shop” (it is “Other”)' }), 'The page title should be “Shop” (it is “Other”)');
  // An action that found nothing is named as the run page names it, never by a line of code (B2: "Step 14, Click //*[self::button or …").
  const pay = { sequence: 14, action_type: 'click', locator_value_1: "//*[self::button or self::a or @role='button'][normalize-space()='Proceed to payment']", error_message: 'Element not found within 15000ms with any of 7 selectors' };
  assert.deepEqual(junitProblem(pay), { step: 14, text: 'Click “Proceed to payment”', expected: '', error: 'The button or link “Proceed to payment” was not on the page (waited 15 s)' });
  const sort = { sequence: 5, action_type: 'select', value: 'Price (low to high)', locator_value_1: "//select[@aria-label='Sort products']", error_message: 'Not found on the page after 15 s' };
  assert.deepEqual(junitProblem(sort), { step: 5, text: 'Choose “…” in “Sort products”', expected: '', error: 'The list “Sort products” was not on the page (waited 15 s)' });
  assert.ok(!/\/\/|self::|The step can be done/.test(JSON.stringify([junitProblem(pay), junitProblem(sort)])));
  assert.equal(junitStepName({ action_type: 'fill', value: 'Ada', locator_value_1: '#first-name' }), 'Type “…” into “first-name”');
  assert.equal(junitStepName({ action_type: 'fill', value: '{{PASSWORD}}', input_type: 'password', locator_value_1: '#password' }), 'Type the saved password into “password”');
  assert.equal(junitStepName({ action_type: 'press', value: 'Enter', locator_value_1: '#q' }), 'Press Enter');
});

test('a spacing or design check that failed says what it measured, and is named as the dashboard names it', () => {
  const gap = { sequence: 17, action_type: 'spacing-check', error_message: null, visual_check_data: { label: 'the button “Add to cart” → the button “Add to cart”', element1Text: 'Add to cart', element2Text: 'Add to cart', expectedH: 395 },
    visual_comparison: { details: [{ direction: 'horizontal', passed: false, actual: 380, expected: 395, tolerance: 4 }, { direction: 'vertical', passed: true, actual: 0, expected: 0, tolerance: 4 }] } };
  assert.deepEqual(junitProblem(gap), { step: 17, text: 'Check the space between “Add to cart” and “Add to cart”', expected: 'The space between “Add to cart” and “Add to cart” is as it was when the check was made', error: 'The space across is 380 px, expected 395 px (4 px either way is allowed)' });
  const pad = { action_type: 'spacing-check', visual_check_data: { mode: 'padding', element1Text: 'Thank you for your order!', element2Label: 'the main part “Thank you for your order!”', element2Text: '' }, visual_comparison: { details: [{ direction: 'top', passed: false, actual: 109.9, expected: 182, tolerance: 4 }] } };
  assert.equal(junitStepName(pad), 'Check the space around “Thank you for your order!” inside the main part “Thank you for your order!”');
  assert.equal(junitHappened(pad), 'The space above it is 109.9 px, expected 182 px (4 px either way is allowed)');
  assert.equal(junitExpected(pad), 'The space around “Thank you for your order!” inside the main part “Thank you for your order!” is as it was when the check was made');
  assert.equal(junitStepName({ action_type: 'spacing-check' }), 'Check the space between two parts of the page');
  const design = { action_type: 'visual-check', visual_check_data: { label: 'Buy button' }, visual_comparison: { mismatches: [{ property: 'fontSize' }, { property: 'color', ignored: true }] } };
  assert.deepEqual([junitStepName(design), junitExpected(design), junitHappened(design)], ['Check that “Buy button” matches its Figma design', 'It looks like its Figma design', '1 property differs from the design: font size']);
});

test('nothing private reaches the file: what was typed, kept, filled in by the run, or answered to an action', () => {
  for (const action_type of ['assert-cookie', 'assert-storage', 'assert-browser', 'api-call', 'db-query', 'email', 'dialog', 'force-response', 'assert-network-request', 'browser', 'remember', 'assert-compare', 'assert-any', 'assert-page-health', 'fill', 'select', 'press', 'element', 'click', 'navigate', 'upload']) {
    const r = { sequence: 1, action_type, value: JSON.stringify({ name: 'LEAK', url: 'LEAK', query: 'LEAK', value: 'LEAK' }), selector_used: '#LEAK', url: 'https://u:LEAK@x.example/?t=LEAK', error_message: 'Cookie "session" has value "LEAK", expected x <input value="LEAK">' };
    assert.ok(!/LEAK/.test(JSON.stringify(junitProblem(r))), `${action_type}: ${JSON.stringify(junitProblem(r))}`);
  }
  // A text the run filled in is not the test's own words; a check of what a field holds says nothing of what it found.
  const filled = { action_type: 'assert-text-visible', value: 'Hello {{USER_NAME}}', error_message: 'Text "Hello LEAK" was not visible within 10000ms' };
  assert.ok(!/LEAK|USER_NAME/.test(JSON.stringify(junitProblem(filled))));
  assert.equal(junitHappened(filled), 'It was not shown');
  assert.equal(junitExpected(filled), 'What this step checks is true');
  const field = { action_type: 'assert-element-has', value: JSON.stringify({ target: 'field “Card”', rules: [{ kind: 'value', value: 'x' }] }), error_message: 'field “Card”: current value should be “x” (it holds “LEAK”)' };
  assert.ok(!/LEAK/.test(JSON.stringify(junitProblem(field))));
  // A text that looks like a secret is not said even though the test says it; a raw engine error is never passed on.
  assert.ok(!/Tr0ub4dor/.test(JSON.stringify(junitProblem({ action_type: 'assert-text-visible', value: 'Tr0ub4dor&3xY9', error_message: 'Text "Tr0ub4dor&3xY9" was not visible within 15000ms' }))));
  assert.equal(junitHappened({ action_type: 'assert-element-has', value: '{"target":"badge","rules":[{"kind":"text"}]}', error_message: 'locator.textContent: Timeout 10000ms exceeded.\nCall log: - LEAK' }), 'It took too long');
  // The page's own doing is said in our words, whatever the step.
  assert.equal(junitHappened({ action_type: 'assert-element-has', value: '{"target":"badge","rules":[{"kind":"text"}]}', error_message: 'The page asked “Request blocked: LEAK” and no step answers it. It was answered Cancel.' }), 'The page asked a question that no step answers');
});

test('the file: the first failed step without a known issue is the one it failed at; a known issue is a property', () => {
  const at11 = { step: 11, text: 'Check that “Sauce Labs Rucksack” is shown', expected: '“Sauce Labs Rucksack” is shown on the page', error: 'The text “Sauce Labs Rucksack” was not on the page (waited 10 s)' };
  const at19 = { step: 19, text: 'Check the space around “Thank you for your order!” inside the main part “Thank you for your order!”', expected: 'The space around “Thank you for your order!” inside the main part “Thank you for your order!” is as it was when the check was made', error: 'The space above it is 109.9 px, expected 182 px (4 px either way is allowed)' };
  // Both failed and neither is a known issue: step 11 comes first, also though the other is a spacing check.
  assert.match(junitXml({ name: 'x', cases: [{ title: 'Buy', outcome: 'failed', problems: [at11, at19] }] }), /<failure message="Step 11, /);
  // Step 11 failed as its known issue says: the run failed at step 19, and the file tells the two apart.
  const out = junitXml({ name: 'x', cases: [{ title: 'Buy', outcome: 'failed', problems: [{ ...at11, known: true }, at19] }] });
  assert.match(out, /<failure message="Step 19, Check the space around/);
  assert.match(out, /Step 11 \(failed as its known issue says; not counted\), Check that “Sauce Labs Rucksack” is shown: The text /);
  assert.equal(out.split('Step 19').length - 1, 1, 'the step it failed at is written once, in the message');
  assert.match(out, /">Expected: The space around “Thank you for your order!” inside the main part “Thank you for your order!” is as it was when the check was made\n\nStep 11 /);
  // Passed with a known issue: skipped as before (pytest writes its expected failure the same way), and the note is a property.
  const amber = junitXml({ name: 'x', cases: [{ title: 'Buy', outcome: 'knownFault', reason: 'Known issue: “BUG-77 Rucksack is not sold yet”', knownIssue: 'BUG-77 Rucksack is not sold yet', environment: 'None (the addresses as recorded)', browserName: 'Chrome (Chromium)', screenSize: '1280×900', problems: [{ ...at11, known: true }] }] });
  assert.match(amber, /failures="0" errors="0" time="0\.000" skipped="1"/);
  assert.match(amber, /<skipped message="Known issue: “BUG-77 Rucksack is not sold yet”"\/>/);
  for (const [k, v] of [['known_issue', 'BUG-77 Rucksack is not sold yet'], ['environment', 'None (the addresses as recorded)'], ['browser', 'Chrome (Chromium)'], ['screen_size', '1280×900']]) assert.ok(amber.includes(`<property name="${k}" value="${v}"/>`), `${k}: ${amber}`);
  // The test's name is as before: the usual browser is not in it; another one is, and is the property's value too.
  assert.match(amber, /<testcase name="Buy" /);
  const firefox = junitXml({ name: 'x', cases: [{ title: 'Buy', outcome: 'passed', browser: 'Firefox', browserName: 'Chrome (Chromium)' }] });
  assert.match(firefox, /<testcase name="Buy \(Firefox\)" /); assert.ok(firefox.includes('<property name="browser" value="Firefox"/>')); assert.ok(!firefox.includes('known_issue'));
  assert.ok(!junitXml({ name: 'x', strict: true, cases: [{ title: 'Buy', outcome: 'knownFault', knownIssue: 'x', screenSize: '1×1' }] }).includes('<propert'));
});

test('a check of something on the page and a click are named as the run page names them, where the step kept the words', () => {
  const has = (target, rules) => junitStepName({ action_type: 'assert-element-has', value: JSON.stringify({ target, rules }), locator_value_1: '//div[3]' });
  assert.equal(has('the price of “Sauce Labs Backpack”', [{ kind: 'text', op: 'equals', value: '$9.99' }]), 'Check that the price of “Sauce Labs Backpack” says “$9.99”');
  assert.equal(has('button “Remove” in “Sauce Labs Backpack”', [{ kind: 'text', op: 'equals', value: 'Remove' }]), 'Check that the button in “Sauce Labs Backpack” says “Remove”');
  assert.equal(has('heading “Thank you for your order!”', [{ kind: 'text', op: 'equals', value: 'Thank you for your order!' }]), 'Check that the page shows the heading “Thank you for your order!”');
  assert.equal(has('button “Checkout”', [{ kind: 'state', name: 'enabled' }, { kind: 'text', op: 'contains', value: 'Check' }]), 'Check that button “Checkout” can be clicked and contains “Check”');
  assert.equal(has('product cards', [{ kind: 'count', op: 'equals', value: 6 }]), 'Check that product cards: 6 like this on the page');
  const stars = { kind: 'attribute', name: 'class', op: 'contains', value: 'star-rating Three' };
  assert.equal(has('rating of “A Light in the Attic”', [{ ...stars, says: 'shows 3 of 5 stars', saysFor: 'attribute|class|contains|star-rating Three|' }]), 'Check that rating of “A Light in the Attic” shows 3 of 5 stars');
  // Where the server cannot know the words, or must not say them: as before.
  assert.equal(has('rating', [stars]), 'Check rating');
  assert.equal(has('field “Card”', [{ kind: 'value', op: 'equals', value: '4111' }]), 'Check field “Card”');
  assert.equal(has('the price', [{ kind: 'text', op: 'equals', value: '{{PRICE}}' }]), 'Check the price');
  assert.equal(junitStepName({ action_type: 'click', locator_value_1: '#add-to-cart-sauce-labs-backpack', visual_check_data: { label: 'Add to cart', within: 'Sauce Labs Backpack' } }), 'Click “Add to cart” in “Sauce Labs Backpack”');
  assert.equal(junitStepName({ action_type: 'click', locator_value_1: '#add' }), 'Click “add”');
});

// The third review of 2026-12-07, B1: a wrong saved password. One first cause in the file, as on the run's page.
test('a run whose page did not move on after sign-in: the file names that as the first cause, and each failed step once', () => {
  const S = (sequence, status, o) => ({ sequence, status, url: 'https://www.saucedemo.com/inventory.html', page_url: 'https://www.saucedemo.com/', ...o });
  const results = [
    S(1, 'passed', { action_type: 'navigate', value: 'https://www.saucedemo.com/', url: 'https://www.saucedemo.com/' }),
    S(2, 'passed', { action_type: 'fill', value: 'standard_user', locator_value_1: '#user-name', url: 'https://www.saucedemo.com/' }),
    S(3, 'passed', { action_type: 'fill', value: '{{PASSWORD}}', input_type: 'password', locator_value_1: '#password', url: 'https://www.saucedemo.com/' }),
    S(4, 'passed', { action_type: 'click', locator_value_1: '#login-button', visual_check_data: { label: 'Login' }, url: 'https://www.saucedemo.com/' }),
    S(5, 'failed', { action_type: 'click', locator_value_1: '#add', visual_check_data: { label: 'Add to cart', within: 'Sauce Labs Onesie' }, error_message: 'Element not found within 15000ms with any of 7 selectors' }),
    S(6, 'failed', { action_type: 'assert-element-has', value: JSON.stringify({ target: 'the badge of “Cart”', rules: [{ kind: 'text', op: 'equals', value: '2' }] }), error_message: 'Element not found within 10000ms with any of 7 selectors' }),
  ];
  const cause = junitCause({ status: 'failed', expected_steps: 6, failure_reason: null }, results);
  assert.deepEqual(cause, { headline: 'Sign-in did not work: the page did not move on after step 4 (Click “Login”). Check the saved password under “Recorded secrets”.', headlineStep: 4, note: '2 of 6 steps failed after it: they ran on the wrong page.' });
  const out = junitXml({ name: 'x', cases: [{ title: 'Buy', outcome: 'failed', ...cause, problems: results.filter(r => r.status === 'failed').map(junitProblem) }] });
  assert.match(out, /<failure message="Sign-in did not work: the page did not move on after step 4 \(Click “Login”\)\. Check the saved password under “Recorded secrets”\.">2 of 6 steps failed after it: they ran on the wrong page\.\n\nStep 5, Click “Add to cart” in “Sauce Labs Onesie”: The button or link “Add to cart” in “Sauce Labs Onesie” was not on the page \(waited 15 s\)\n\nStep 6, Check that the badge of “Cart” says “2”: The badge of “Cart” was not on the page \(waited 10 s\)\nExpected: The badge of “Cart” says “2”<\/failure>/);
  assert.ok(!/Failed at step|Start with step|The step can be done|standard_user/.test(out), out);
  // A failure on its own page has no such cause: the file names the step itself, and the line under the run page's headline.
  const own = [S(1, 'passed', { action_type: 'navigate', value: 'https://www.saucedemo.com/', url: 'https://www.saucedemo.com/' }), { ...results[4], sequence: 2, page_url: 'https://www.saucedemo.com/inventory.html' }];
  assert.deepEqual(junitCause({ status: 'failed', expected_steps: 2, failure_reason: null }, own), { headline: null, note: '1 of 2 steps failed. It was the last step.' });
  assert.deepEqual(junitCause({ status: 'completed' }, own.slice(0, 1)), { headline: null, note: null });
});

// By design: a test that ran and passed without a check is a PASSED test in the file,
// with `checks="0"` and a line of output; a known issue stays `skipped` with its property.
test('a test that ran and checks nothing is a passed test with checks="0", never skipped', () => {
  const out = junitXml({ name: 'x', cases: [{ title: 'No checks', outcome: 'notChecked', counts: { steps: 5, actions: 5, checks: 0, checksPassed: 0, checksFailed: 0 } }, { title: 'Known', outcome: 'knownFault', knownIssue: 'BUG-77', reason: 'Known issue: “BUG-77”' }] });
  assert.match(out, /tests="2" failures="0" errors="0" time="0\.000" skipped="1"/);
  assert.match(out, /<testcase name="No checks"[^>]*>\n      <properties>[\s\S]*?<property name="checks" value="0"\/>[\s\S]*?<\/properties>\n      <system-out>The test ran and passed, but it has no check: it passes whenever its steps can be done\.<\/system-out>\n    <\/testcase>/);
  assert.equal(out.split('<skipped').length - 1, 1); assert.match(out, /<skipped message="Known issue: “BUG-77”"\/>/); assert.ok(out.includes('<property name="known_issue" value="BUG-77"/>'));
  assert.ok(junitXml({ name: 'x', cases: [{ title: 'n', outcome: 'notChecked' }] }).includes('<property name="checks" value="0"/>'));
});

// Harness and other CI servers show this text and no pictures (owner 2026-12-17): each failed step links to its screenshot.
test('a failed step in the file links to the run page opened at that step, where its screenshot is', () => {
  const url = 'http://localhost:3000/runs/r1/results';
  const problems = [{ step: 9, text: 'Click “New York”', error: 'Covered' }, { step: 11, text: 'Click “Done”', error: 'Not found' }];
  const out = junitXml({ name: 'x', cases: [{ title: 'Search', outcome: 'failed', url, problems, moreProblems: 3 }] });
  assert.match(out, /Screenshot: http:\/\/localhost:3000\/runs\/r1\/results#step-9/);
  assert.match(out, /Step 11, Click “Done”: Not found\nScreenshot: http:\/\/localhost:3000\/runs\/r1\/results#step-11/);
  assert.match(out, /3 more failed steps are in the run: http:\/\/localhost:3000\/runs\/r1\/results/);
  // The first cause's own step when the page did not move on after an earlier step.
  const caused = junitXml({ name: 'x', cases: [{ title: 'Search', outcome: 'failed', url, headline: 'Sign-in did not work', headlineStep: 4, problems }] });
  assert.match(caused, /<failure message="Sign-in did not work">Screenshot: http:\/\/localhost:3000\/runs\/r1\/results#step-4/);
  // Without the dashboard's address there is no link, and the text is as before.
  assert.doesNotMatch(junitXml({ name: 'x', cases: [{ title: 'Search', outcome: 'failed', problems }] }), /Screenshot:/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rememberedByStep, rememberedBefore, rememberedInTest } from './remembered.ts';
import { GENERATED, DATE_FORMATS, isGeneratedName } from './generatedValues.ts';
import { COMPARE_CHOICES, PAGE_CHOICES, STYLE_CHOICES, OPS_WITHOUT_EXPECTED, DATE_OPS, NUMBER_OPS } from './compareChoices.ts';
import { describeStep, plainStep, stepLabel } from './stepLabels.js';
import { humanizeStepError } from './stepErrors.js';
import { elementRuleWords, pageSentence, rememberSentence, listRuleWords, listSentence, healthRuleWords, healthSentence, downloadRuleWords, downloadSentence, apiSentence } from './stepWords.js';

const remember = (sequence: number, name: string) => ({ sequence, action_type: 'remember', value: JSON.stringify({ name, from: 'text', target: 'heading “Order”' }) });
const steps = [
  { sequence: 1, action_type: 'navigate', value: null },
  remember(2, 'ORDER_NUMBER'),
  { sequence: 3, action_type: 'assert-network-request', value: JSON.stringify({ urlPattern: '/api/cart', remember: [{ name: 'CART_ID', field: 'responseBody', path: '$.id' }, { name: 'not a name' }] }) },
  { sequence: 4, action_type: 'fill', value: '{{ORDER_NUMBER}}' },
  remember(5, 'TOTAL'),
  { sequence: 6, action_type: 'remember', value: '{broken' },
];

test('the names a step remembers: a remember step, and a network check\'s list', () => {
  assert.deepEqual(rememberedByStep(steps[1]), ['ORDER_NUMBER']);
  assert.deepEqual(rememberedByStep(steps[2]), ['CART_ID']);
  assert.deepEqual(rememberedByStep(steps[3]), []);
  assert.deepEqual(rememberedByStep(steps[5]), []);
  assert.deepEqual(rememberedByStep({ action_type: 'remember', value: JSON.stringify({ name: 'lower' }) }), []);
});

test('a step may use only what the steps before it remember', () => {
  assert.deepEqual(rememberedBefore(steps, 1), []);
  assert.deepEqual(rememberedBefore(steps, 2), [], 'not in the very step that remembers it');
  assert.deepEqual(rememberedBefore(steps, 4), ['ORDER_NUMBER', 'CART_ID']);
  assert.deepEqual(rememberedBefore([...steps].reverse(), 6), ['ORDER_NUMBER', 'CART_ID', 'TOTAL'], 'by step number, whatever the order of the list');
  assert.deepEqual(rememberedInTest(steps), [{ name: 'ORDER_NUMBER', sequence: 2 }, { name: 'CART_ID', sequence: 3 }, { name: 'TOTAL', sequence: 5 }]);
});

test('every generated value offered is one the run fills in, in each way a date is written', () => {
  for (const g of GENERATED) {
    assert.ok(isGeneratedName(g.name), g.name);
    if (g.date) for (const f of DATE_FORMATS) assert.ok(isGeneratedName(g.name + f.suffix), g.name + f.suffix);
  }
  assert.ok(!isGeneratedName('ORDER_NUMBER'));
  assert.ok(!isGeneratedName('TODAY_XYZ'));
});

// The engines' own lists (the runner is in this repository): a choice the dashboard offers
// that no engine evaluates would save a check that can only fail.
test('the comparisons, page checks and styles offered are the ones the engines evaluate', async () => {
  const engine = await import('../../../runner/src/engine/valueCompare.js');
  const facts = await import('../../../runner/src/engine/elementFacts.js');
  assert.deepEqual(COMPARE_CHOICES.map(c => c.op).sort(), [...engine.VALUE_OPS].sort());
  assert.deepEqual([...OPS_WITHOUT_EXPECTED].sort(), [...engine.OPS_WITHOUT_EXPECTED].sort());
  assert.deepEqual([...DATE_OPS].sort(), [...engine.DATE_OPS].sort());
  assert.deepEqual([...NUMBER_OPS].sort(), [...engine.NUMBER_OPS].sort());
  assert.deepEqual(PAGE_CHOICES.map(c => c.op).sort(), [...engine.PAGE_OPS].sort());
  assert.deepEqual(STYLE_CHOICES.map(c => c.name).sort(), [...facts.STYLE_NAMES].sort());
  for (const c of STYLE_CHOICES) assert.equal(c.label.toLowerCase(), facts.styleLabel(c.name));
  // The words the dashboard writes for a rule are the engine's.
  for (const c of COMPARE_CHOICES) {
    for (const kind of ['text', 'value'] as const) {
      const rule = { kind, op: c.op, ...(engine.OPS_WITHOUT_EXPECTED.includes(c.op) ? {} : { value: '5' }) };
      assert.equal(elementRuleWords(rule), facts.ruleWords(rule), `${kind} ${c.op}`);
    }
  }
  for (const c of PAGE_CHOICES) for (const what of ['address', 'title'] as const) assert.equal(pageSentence({ what, op: c.op, value: '/x' }), engine.pageWords({ what, op: c.op, value: '/x' }));
});

test('the new steps read as sentences on the test page', () => {
  const page = { action_type: 'assert-page', value: JSON.stringify({ what: 'title', op: 'equals', value: 'Order confirmed' }) };
  assert.equal(stepLabel('assert-page'), 'Page check');
  assert.equal(describeStep(page), 'Page title is “Order confirmed”');
  assert.equal(plainStep(page), 'Check that the page title is “Order confirmed”');
  const rem = { action_type: 'remember', value: JSON.stringify({ name: 'ORDER_NUMBER', from: 'text', target: 'heading “Order #A-1023 confirmed”' }) };
  assert.equal(stepLabel('remember'), 'Remember');
  assert.equal(plainStep(rem), 'Remember ORDER_NUMBER from the text of heading “Order #A-1023 confirmed”');
  assert.equal(rememberSentence({ name: 'LINK', from: 'attribute', attribute: 'href', target: 'link “Order”' }), 'LINK from the href of link “Order”');
  assert.equal(plainStep({ action_type: 'assert-element-has', value: JSON.stringify({ target: 'cell “Total”', rules: [{ kind: 'text', op: 'numEquals', value: '{{SUBTOTAL}} + {{TAX}}' }] }) }), 'Check that cell “Total” is the number {{SUBTOTAL}} + {{TAX}}');
});

test('a list check reads as a sentence, in the engine\'s words', async () => {
  const engine = await import('../../../runner/src/engine/listCheck.js');
  const spec = { target: 'column “Total” of table “Orders”', items: { selector: ':scope > tbody > tr' }, part: { selector: ':scope > td:nth-child(3)', label: 'Total' }, rules: [{ kind: 'sorted' as const, by: 'number' as const, direction: 'asc' as const }, { kind: 'unique' as const }] };
  const step = { action_type: 'assert-list', value: JSON.stringify(spec) };
  assert.equal(stepLabel('assert-list'), 'Values');
  assert.equal(plainStep(step), 'Check column “Total” of table “Orders”: sorted low to high and no two are the same');
  assert.equal(listSentence(spec, { all: true }), 'column “Total” of table “Orders”: sorted low to high and no two are the same');
  assert.equal(listSentence({ ...spec, pages: { next: ['#next'], max: 5 } }), 'column “Total” of table “Orders”: sorted low to high and no two are the same, on every page');
  // A selection saved with nothing said about it yet, and the validations added on the platform.
  assert.equal(listSentence({ ...spec, rules: [] }), 'column “Total” of table “Orders”: selected, nothing to check yet');
  const each = { target: '3 values: Subtotal, Tax, Total', each: [{ label: 'Subtotal' }, { label: 'Tax' }, { label: '' }], rules: [{ kind: 'total' as const, which: 3 }, { kind: 'pair' as const, a: 3, op: 'gt', b: 1 }, { kind: 'sequence' as const, step: 1 }, { kind: 'exact' as const, values: ['a', 'b'] }, { kind: 'same' as const }, { kind: 'sum' as const, op: 'gte', value: '40' }] };
  assert.equal(listSentence(each, { all: true }), '3 values: Subtotal, Tax, Total: the 3rd is the sum of the others, the 3rd is more than Subtotal, in sequence, each 1 more than the one before, exactly “a”, “b”, in this order, all the same, and adding up to at least 40');
  for (const rule of [
    { kind: 'sorted', by: 'number', direction: 'desc' }, { kind: 'sorted', by: 'text', direction: 'asc' }, { kind: 'sorted', by: 'date', direction: 'desc' },
    { kind: 'every', op: 'contains', value: 'shirt' }, { kind: 'none', op: 'gt', value: '100' }, { kind: 'some', op: 'equals', value: 'Mug' }, { kind: 'unique' },
    { kind: 'count', op: 'equals', value: 1 }, { kind: 'count', op: 'lte', value: 9 },
    { kind: 'row', where: { selector: 'td', label: 'Order', op: 'equals', value: '{{ORDER_NUMBER}}' }, op: 'equals', value: 'Paid' },
  ] as const) assert.equal(listRuleWords(rule as any, 'Total'), engine.listRuleWords(rule, { part: { label: 'Total' } }), JSON.stringify(rule));
  // The kinds added for selections: the same words as the engine, with and without names for the values.
  const named = [{ label: 'Subtotal', locators: ['#s'] }, { label: '', locators: ['#t'] }, { label: 'Total', locators: ['#x'] }];
  for (const rule of [
    { kind: 'sequence', step: 1 }, { kind: 'sequence', step: -0.5 }, { kind: 'exact', values: ['Home', 'Shop', 'Shirts'] }, { kind: 'exact', values: ['1', '2', '3', '4', '5', '6', '7'] },
    { kind: 'same' }, { kind: 'sum', op: 'equals', value: '45' }, { kind: 'sum', op: 'lte', value: '{{BUDGET}}' },
    { kind: 'total', which: 'last' }, { kind: 'total', which: 'first' }, { kind: 'total', which: 2 },
    { kind: 'pair', a: 3, op: 'gt', b: 1 }, { kind: 'pair', a: 2, op: 'contains', b: 3 },
  ] as const) {
    assert.equal(listRuleWords(rule as any, null), engine.listRuleWords(rule, {}), `a list: ${JSON.stringify(rule)}`);
    assert.equal(listRuleWords(rule as any, null, named), engine.listRuleWords(rule, { each: named }), `values clicked one by one: ${JSON.stringify(rule)}`);
  }
  assert.deepEqual([...engine.LIST_RULE_KINDS].sort(), ['count', 'every', 'exact', 'none', 'pair', 'row', 'same', 'sequence', 'some', 'sorted', 'sum', 'total', 'unique']);
  // And "Compare values…" reads as the engine says it.
  const compare = await import('../../../runner/src/engine/compareCheck.js');
  const { compareSentence } = await import('./stepWords.js');
  for (const c of [
    { left: { kind: 'element', label: 'Total', locators: ['#t'] }, op: 'equals', as: 'number', right: [{ kind: 'element', label: 'Subtotal', locators: ['#s'] }, { kind: 'element', label: 'Discount', locators: ['#d'], sign: '-' }, { kind: 'value', label: '', value: '1' }] },
    { left: { kind: 'element', label: 'Results', locators: ['#r'] }, op: 'gte', right: [{ kind: 'list', agg: 'count', label: 'cards', locators: ['#c'], items: { selector: 'li' } }] },
    { left: { kind: 'list', agg: 'sum', label: 'prices', locators: ['#c'], items: { selector: 'li' } }, op: 'lt', right: [{ kind: 'value', label: 'what budget was', value: '{{BUDGET}}' }] },
    { left: { kind: 'element', label: 'Arrival', locators: ['#a'] }, op: 'after', as: 'date', right: [{ kind: 'element', label: 'Order date', locators: ['#o'] }] },
    { left: { kind: 'element', label: 'Name', locators: ['#n'] }, op: 'contains', as: 'text', right: [{ kind: 'element', label: 'First name', locators: ['#f'], from: 'value' }] },
  ]) assert.equal(compareSentence(c), compare.compareWords(compare.parseCompareSpec(c)), JSON.stringify(c));
});

test('a page health check reads as a sentence, in the engine\'s words, and its failure is shown as it is', async () => {
  const engine = await import('../../../runner/src/engine/pageHealth.js');
  const spec = { rules: [{ kind: 'errors' as const, known: ['Widget failed'] }, { kind: 'images' as const }, { kind: 'loadTime' as const, maxMs: 3000 }] };
  const step = { action_type: 'assert-page-health', value: JSON.stringify(spec) };
  assert.equal(stepLabel('assert-page-health'), 'Page health');
  assert.equal(plainStep(step), 'Check that the page is healthy: no errors on the page (1 known one set aside), every image loaded, and loaded within 3 s');
  assert.equal(healthSentence(spec, { all: true }), 'the page is healthy: no errors on the page (1 known one set aside), every image loaded, and loaded within 3 s');
  for (const rule of [{ kind: 'errors' }, { kind: 'errors', known: ['a', 'b'] }, { kind: 'images' }, { kind: 'links' }, { kind: 'loadTime', maxMs: 2500 }, { kind: 'shownTime', maxMs: 1200 }] as const) {
    assert.equal(healthRuleWords(rule as any), engine.healthRuleWords(rule), JSON.stringify(rule));
  }
  assert.deepEqual([...engine.HEALTH_RULE_KINDS].sort(), ['errors', 'images', 'links', 'loadTime', 'shownTime']);
  // A page whose own text says "blocked" is not a bot block.
  const failure = 'The page: 1 error was logged: “Request blocked by the widget: access denied”';
  assert.equal(humanizeStepError(failure)?.summary, failure);
});

test('a pattern for a text on the page reads as one', () => {
  const step = { action_type: 'assert-page', value: JSON.stringify({ what: 'text', op: 'matches', value: 'Order #[A-Z]-\\d{4}' }) };
  assert.equal(plainStep(step), 'Check that a text on the page matches the pattern Order #[A-Z]-\\d{4}');
  assert.equal(describeStep(step), 'A text on the page matches the pattern Order #[A-Z]-\\d{4}');
});

test('the offline step reads as what it does', () => {
  assert.equal(plainStep({ action_type: 'set-offline', value: 'on' }), 'Go offline');
  assert.equal(plainStep({ action_type: 'set-offline', value: 'off' }), 'Go back online');
  assert.equal(describeStep({ action_type: 'set-offline', value: 'off' }) ?? stepLabel('set-offline'), 'Offline or online');
});

test('a download step reads as a sentence, in the engine\'s words, and its failure is shown as it is', async () => {
  const engine = await import('../../../runner/src/engine/downloadCheck.js');
  const { namePatternFor } = await import('../components/downloadName.ts');
  const spec = { fileName: 'orders-2026-11.csv', rules: [{ kind: 'name' as const, op: 'matches', value: '^orders-\\d+-\\d+\\.csv$' }, { kind: 'size' as const, op: 'notEmpty' }, { kind: 'text' as const, op: 'contains', value: 'Order,Total' }] };
  const step = { action_type: 'download', value: JSON.stringify(spec) };
  assert.equal(stepLabel('download'), 'Download');
  assert.equal(plainStep(step), 'Check that a file is downloaded: its name matches the pattern ^orders-\\d+-\\d+\\.csv$ and 2 more');
  assert.equal(plainStep({ action_type: 'download', value: '{"rules":[]}' }), 'Check that a file is downloaded');
  assert.equal(downloadSentence(spec, { all: true }), engine.downloadWords(spec, { all: true }));
  for (const rule of [...spec.rules, { kind: 'size', op: 'atLeast', bytes: 2048 }, { kind: 'name', op: 'equals', value: 'a.csv' }, { kind: 'text', op: 'notContains', value: 'error' }]) {
    assert.equal(downloadRuleWords(rule as any), engine.downloadRuleWords(rule), JSON.stringify(rule));
  }
  // The pattern offered for a name with numbers finds that name again, and the next month's.
  const pattern = namePatternFor('orders-2026-11.csv');
  assert.equal(pattern, '^orders-\\d+-\\d+\\.csv$');
  assert.equal(new RegExp(pattern).test('orders-2026-12.csv'), true);
  assert.equal(new RegExp(pattern).test('orders-2026-12.csv.exe'), false);
  const failure = 'The downloaded file “orders.csv”: it should not be empty (it is empty)';
  assert.equal(humanizeStepError(failure)?.summary, failure);
});

test('an API step reads as what it calls, in the engine\'s words; what it remembers is a name later steps may use', async () => {
  const engine = await import('../../../runner/src/engine/apiCallSpec.js');
  const spec = { method: 'post', url: 'https://api.shop.test/v1/orders?x=1', checks: [{ field: 'status', op: 'equals', value: '201' }], remember: [{ name: 'ORDER_ID', path: '$.id' }] };
  const step = { action_type: 'api-call', value: JSON.stringify(spec) };
  assert.equal(stepLabel('api-call'), 'API call');
  assert.equal(apiSentence(spec), 'POST api.shop.test/v1/orders');
  assert.equal(apiSentence(spec), engine.apiWords(spec));
  assert.equal(apiSentence({ method: 'GET', url: '/api/orders' }), engine.apiWords({ method: 'GET', url: '/api/orders' }));
  assert.equal(plainStep(step), 'Call POST api.shop.test/v1/orders and check 1 thing about the answer, remembering ORDER_ID');
  assert.equal(plainStep({ action_type: 'api-call', value: JSON.stringify({ method: 'DELETE', url: '/api/orders/{{ORDER_ID}}' }) }), 'Call DELETE /api/orders/{{ORDER_ID}}');
  const failure = 'The call GET /api/boom answered 500: its status should be less than 400 (it is 500)';
  assert.equal(humanizeStepError(failure)?.summary, failure);
});

test('a step that runs another test\'s steps reads as that, and a refusal about it is shown as it is', () => {
  const step = { action_type: 'run-test', value: JSON.stringify({ sessionId: '22222222-2222-4222-8222-222222222222', title: 'Sign in' }) };
  assert.equal(stepLabel('run-test'), 'Other test');
  assert.equal(plainStep(step), 'Run the steps of “Sign in”');
  assert.equal(plainStep({ action_type: 'run-test', value: '{}' }), 'Run the steps of another test');
  const refusal = 'Step 2 runs the steps of “Short lived”, which no longer exists in this workspace. Choose another test on the step, or remove the step.';
  assert.equal(humanizeStepError(refusal)?.summary, refusal);
});

test('a forced answer reads as what it does to the page\'s requests, in the engine\'s words', async () => {
  const engine = await import('../../../runner/src/engine/forcedResponses.js');
  const step = (spec: object) => ({ action_type: 'force-response', value: JSON.stringify(spec) });
  assert.equal(stepLabel('force-response'), 'Forced answer');
  assert.equal(plainStep(step({ urlPattern: '/api/orders*', method: 'GET', status: 503 })), 'From here on, answer requests to GET /api/orders* with 503');
  assert.equal(plainStep(step({ urlPattern: '/api/pay', answer: 'fail', times: 1 })), 'From here on, make requests to /api/pay fail (the first 1)');
  assert.equal(plainStep(step({ urlPattern: '/api/pay', answer: 'off' })), 'Let requests to /api/pay reach the server again');
  // The engine says the same thing in its own result line.
  assert.equal(engine.forcedWords(engine.parseForcedSpec({ urlPattern: '/api/orders*', method: 'GET', status: 503 })), 'requests to GET /api/orders* are answered with 503');
  const refusal = 'The status of a forced answer is a number from 200 to 599';
  assert.equal(humanizeStepError(refusal)?.summary, refusal);
});

test('a database step reads as its question; one that changes data says so; what it remembers is a name later steps may use', () => {
  const ask = { action_type: 'db-query', sequence: 2, value: JSON.stringify({ connection: '{{DATABASE_URL}}', query: 'select status\n  from orders where number = {{ORDER_NUMBER}}', checks: [{ kind: 'rows', op: 'equals', value: 1 }], remember: [{ name: 'ORDER_ID', column: 'id', row: 1 }] }) };
  assert.equal(stepLabel('db-query'), 'Database');
  assert.equal(plainStep(ask), 'Ask the database: select status from orders where number = {{ORDER_NUMBER}} (and check 1 thing about the answer), remembering ORDER_ID');
  assert.equal(plainStep({ action_type: 'db-query', value: JSON.stringify({ query: "delete from carts where owner = 'test'", write: true }) }), "Change the database: delete from carts where owner = 'test'");
  assert.deepEqual(rememberedBefore([ask, { action_type: 'fill', sequence: 3, value: '{{ORDER_ID}}' }], 3), ['ORDER_ID']);
  const failure = 'The database\'s answer: it should give exactly 1 row (it gives no rows)';
  assert.equal(humanizeStepError(failure)?.summary, failure);
});

test('a block reads as what it does, and the condition a run has in its place as a question', () => {
  assert.equal(plainStep({ action_type: 'block-start', value: JSON.stringify({ kind: 'repeat', times: 3 }) }), 'Repeat 3 times');
  assert.equal(plainStep({ action_type: 'block-start', value: JSON.stringify({ kind: 'if', when: 'shown' }), locator_value_1: '#cookie-banner' }), 'Only if #cookie-banner is shown');
  assert.equal(plainStep({ action_type: 'block-start', value: JSON.stringify({ kind: 'while', when: 'text', text: 'Load more', max: 5 }) }), 'Repeat while the page says “Load more”, at most 5 times');
  assert.equal(plainStep({ action_type: 'block-end', value: null }), 'End of block');
  assert.equal(plainStep({ action_type: 'condition', value: JSON.stringify({ key: 'c1', when: 'notText', text: 'Sold out', kind: 'if' }) }), 'Look whether the page does not say “Sold out”');
  assert.equal(stepLabel('block-start'), 'Block');
  const refusal = 'Step 4 starts a block that never ends. Add an "End of block" step after the last step it should hold.';
  assert.equal(humanizeStepError(refusal)?.summary, refusal);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { readElementFacts, parseElementSpec, countSelectorsOf, evaluateElementRules, elementFailureMessage, ruleWords, attributeLabel, starFailure } from './elementFacts.js';
import { assertElementHas } from './assertHandlers.js';

const dom = () => new JSDOM(`<!doctype html><body>
  <ul><li class="cart-item">A</li><li class="cart-item">B</li><li class="cart-item">C</li></ul>
  <button id="add" class="btn btn-primary is-active" data-state="open" aria-expanded="true">Add to cart</button>
  <button id="off" disabled>Off</button>
  <input id="news" type="checkbox" checked>
</body>`).window.document;

test('facts: classes, attributes, state and counts', () => {
  const doc = dom();
  const f = readElementFacts(doc.getElementById('add'), { countSelectors: ['li.cart-item', 'p'] });
  assert.deepEqual(f.classes, ['btn', 'btn-primary', 'is-active']);
  assert.equal(f.attributes['data-state'], 'open');
  assert.equal(f.enabled, true);
  assert.equal(f.checked, null);
  assert.deepEqual(f.counts, { 'li.cart-item': 3, p: 0 });
  assert.equal(readElementFacts(doc.getElementById('off')).enabled, false);
  assert.equal(readElementFacts(doc.getElementById('news')).checked, true);
});

test('rules pass and fail with what was there instead', () => {
  const facts = readElementFacts(dom().getElementById('add'), { countSelectors: ['li.cart-item'] });
  const rules = [
    { kind: 'class', name: 'is-active', present: true },
    { kind: 'class', name: 'is-loading', present: false },
    { kind: 'attribute', name: 'data-state', op: 'equals', value: 'open' },
    { kind: 'attribute', name: 'aria-expanded', op: 'contains', value: 'tru' },
    { kind: 'attribute', name: 'href', op: 'notExists' },
    { kind: 'state', name: 'enabled' },
    { kind: 'count', selector: 'li.cart-item', op: 'equals', value: 3 },
  ];
  assert.ok(evaluateElementRules(rules, facts).every(r => r.passed));
  const bad = evaluateElementRules([
    { kind: 'class', name: 'is-selected', present: true },
    { kind: 'attribute', name: 'data-state', op: 'equals', value: 'closed' },
    { kind: 'state', name: 'disabled' },
    { kind: 'count', selector: 'li.cart-item', op: 'gte', value: 5 },
  ], facts);
  assert.deepEqual(bad.map(r => r.passed), [false, false, false, false]);
  assert.equal(bad[0].actual, 'it has “btn btn-primary is-active”');
  assert.equal(bad[1].actual, 'it is “open”');
  assert.equal(bad[2].actual, 'it can be clicked');
  assert.equal(bad[3].actual, 'there are 3');
  assert.equal(elementFailureMessage('x', bad.slice(2)), 'X: it should not be clickable (it can be clicked); expected at least 5 like this on the page, but there are 3');
  assert.equal(elementFailureMessage('button “Add to cart”', bad.slice(0, 1)), 'Button “Add to cart”: class “is-selected” is missing (it has “btn btn-primary is-active”)');
});

test('words for each kind of rule', () => {
  assert.equal(ruleWords({ kind: 'class', name: 'is-active' }), 'has class “is-active”');
  assert.equal(ruleWords({ kind: 'attribute', name: 'aria-expanded', op: 'equals', value: 'true' }), 'Expanded is “yes”');
  assert.equal(ruleWords({ kind: 'attribute', name: 'data-state', op: 'exists' }), 'has the attribute “data-state”');
  assert.equal(ruleWords({ kind: 'state', name: 'unchecked' }), 'is not ticked');
  assert.equal(ruleWords({ kind: 'count', op: 'lte', value: 2 }), 'at most 2 like this on the page');
  assert.equal(attributeLabel('href'), 'Link');
  assert.equal(attributeLabel('data-test-id'), 'data-test-id');
});

test('the spec must hold rules', () => {
  assert.throws(() => parseElementSpec('{bad'), /its value is not valid JSON/);
  assert.throws(() => parseElementSpec(JSON.stringify({ rules: [] })), /no rules/);
  assert.deepEqual(countSelectorsOf([{ kind: 'count', selector: 'li' }, { kind: 'count', selector: 'li' }, { kind: 'class', name: 'x' }]), ['li']);
});

// The handler with a page double: the element is found, its facts are read until the
// rules hold, and a miss reports each rule.
function fakePage(factsSeq) {
  let i = 0;
  const locator = { evaluate: async () => factsSeq[Math.min(i++, factsSeq.length - 1)] };
  return {
    locator: () => ({ first: () => locator, nth: () => locator, count: async () => 1, isVisible: async () => true }),
    waitForTimeout: async () => {},
  };
}
const action = (rules, extra = {}) => ({ action_type: 'assert-element-has', locator_value_1: '#add', value: JSON.stringify({ target: 'button “Add to cart”', rules, timeoutMs: 50, ...extra }) });

test('the handler passes once a class arrives a moment later', async () => {
  const before = { classes: ['btn'], attributes: {}, enabled: true, checked: null, visible: true, counts: {} };
  const after = { ...before, classes: ['btn', 'is-active'] };
  const out = await assertElementHas(fakePage([before, after]), action([{ kind: 'class', name: 'is-active', present: true }], { timeoutMs: 5000 }));
  assert.equal(out.visualComparison.kind, 'element');
  assert.equal(out.visualComparison.results[0].passed, true);
});

test('the handler fails with every missed rule named', async () => {
  const facts = { classes: ['btn'], attributes: { 'data-state': 'closed' }, enabled: true, checked: null, visible: true, counts: {} };
  await assert.rejects(
    assertElementHas(fakePage([facts]), action([{ kind: 'class', name: 'is-active', present: true }, { kind: 'attribute', name: 'data-state', op: 'equals', value: 'open' }])),
    (err) => {
      assert.match(err.message, /^Button “Add to cart”: class “is-active” is missing \(it has “btn”\); data-state should be “open” \(it is “closed”\)$/);
      assert.equal(err.details.kind, 'element');
      return true;
    },
  );
});

// A password field's content never leaves the page, whichever way a step asks for it.
test('a password field: not what it holds, and not the value written into its markup', async () => {
  const { rememberFrom } = await import('./elementFacts.js');
  const doc = new JSDOM('<!doctype html><body><input id="pass" type="password" value="hunter2" data-testid="pw"><input id="mail" value="a@b.co"></body>').window.document;
  const pass = readElementFacts(doc.getElementById('pass'));
  assert.equal(pass.valueKind, 'secret');
  assert.equal(pass.value, null);
  assert.equal('value' in pass.attributes, false, 'the markup\'s value is left out of the facts');
  assert.equal(pass.attributes['data-testid'], 'pw');
  assert.equal(JSON.stringify(pass).includes('hunter2'), false);
  for (const spec of [{ name: 'X', from: 'value' }, { name: 'X', from: 'attribute', attribute: 'value' }, { name: 'X', from: 'attribute', attribute: 'data-testid' }, { name: 'X', from: 'text' }]) {
    assert.deepEqual(rememberFrom(spec, pass), { ok: false, reason: 'a password field is never read' }, JSON.stringify(spec));
  }
  assert.equal(evaluateElementRules([{ kind: 'attribute', name: 'value', op: 'equals', value: 'hunter2' }], pass)[0].passed, false);
  // An ordinary field is read as before.
  const mail = readElementFacts(doc.getElementById('mail'));
  assert.equal(mail.attributes.value, 'a@b.co');
  assert.deepEqual(rememberFrom({ name: 'X', from: 'value' }, mail), { ok: true, value: 'a@b.co' });
});

test('rules as strict as code: exact case, is not, the text it holds, the value its script sees, an address in full, patterns', async () => {
  const { evaluateElementRule: rule, rememberFrom, codeCountKey, ruleWords, ruleFailure } = await import('./elementFacts.js');
  const f = { text: 'PAID IN FULL', content: 'Paid in full', value: 'Medium', raw: 'm', valueKind: 'option', attributes: { href: '/cart', 'data-id': 'A-17' }, resolved: { href: 'https://x.test/cart' }, counts: {} };
  const ok = (r) => rule(r, f).passed;
  assert.deepEqual([ok({ kind: 'text', op: 'equals', value: 'PAID IN FULL' }), ok({ kind: 'text', op: 'equals', value: 'Paid in full' }), ok({ kind: 'text', op: 'equals', value: 'Paid in full', of: 'content' })], [true, false, true]);
  assert.deepEqual([ok({ kind: 'text', op: 'contains', value: 'paid' }), ok({ kind: 'text', op: 'contains', value: 'paid', matchCase: true }), ok({ kind: 'text', op: 'contains', value: 'PAID', matchCase: true }), ok({ kind: 'text', op: 'notContains', value: 'paid', matchCase: true })], [true, false, true, true]);
  assert.deepEqual([ok({ kind: 'text', op: 'notEquals', value: 'x' }), ok({ kind: 'text', op: 'notEquals', value: 'PAID  IN FULL' })], [true, false]);
  assert.deepEqual([ok({ kind: 'value', op: 'equals', value: 'm', of: 'raw' }), ok({ kind: 'value', op: 'equals', value: 'm' }), rule({ kind: 'value', op: 'equals', value: 'x', of: 'raw' }, { valueKind: 'secret', raw: null }).actual], [true, false, 'a password field is never read']);
  const secret = (op, filled) => { const r = rule({ kind: 'value', op, value: 'x' }, { valueKind: 'secret', filled }); return [r.passed, r.actual]; };
  assert.deepEqual([secret('empty', false), secret('empty', true), secret('notEmpty', true), secret('notEmpty', false), secret('contains', true), secret('empty', null)], [[true, 'it is empty'], [false, 'it is filled in'], [true, 'it is filled in'], [false, 'it is empty'], [false, 'a password field is never read'], [false, 'a password field is never read']]);
  assert.deepEqual([ok({ kind: 'attribute', name: 'href', op: 'equals', value: 'https://x.test/cart' }), ok({ kind: 'attribute', name: 'href', op: 'equals', value: 'https://x.test/cart', of: 'resolved' }), ok({ kind: 'attribute', name: 'href', op: 'equals', value: '/cart', of: 'resolved' })], [false, true, true]);
  assert.deepEqual([ok({ kind: 'attribute', name: 'data-id', op: 'matches', value: '^A-\\d+$' }), ok({ kind: 'attribute', name: 'data-id', op: 'matches', value: '^B' }), ok({ kind: 'attribute', name: 'nope', op: 'matches', value: '.' })], [true, false, false]);
  const count = { kind: 'count', code: { role: 'row' }, op: 'equals', value: 2 };
  assert.deepEqual([rule(count, { counts: { [codeCountKey(count)]: 2 } }).passed, rule(count, { counts: {} }).actual, rule({ ...count, selector: 'tr' }, { counts: { tr: 2 } }).passed], [true, 'they could not be counted', true]);
  assert.deepEqual([rememberFrom({ from: 'content' }, f).value, rememberFrom({ from: 'raw' }, f).value, rememberFrom({ from: 'attribute', attribute: 'href', of: 'resolved' }, f).value, rememberFrom({ from: 'raw' }, { valueKind: 'secret', raw: 'x' }).ok], ['Paid in full', 'm', 'https://x.test/cart', false]);
  assert.deepEqual([ruleWords({ kind: 'attribute', name: 'href', op: 'matches', value: '^/a' }), ruleFailure({ kind: 'attribute', name: 'href', op: 'matches', value: '^/a' }, 'it is “/b”'), ruleWords({ kind: 'text', op: 'notEquals', value: 'x' })], ['Link matches the pattern ^/a', 'Link should match ^/a (it is “/b”)', 'is not “x”']);
});

test('disabled as HTML has it, for a check that came from code: aria alone is not it', () => {
  const d = new JSDOM('<button id="a" aria-disabled="true">A</button><button id="b" disabled>B</button><fieldset disabled><input id="c"></fieldset><button id="e">E</button>').window.document;
  const judge = (id, name, native) => evaluateElementRules([{ kind: 'state', name, ...(native ? { native: true } : {}) }], readElementFacts(d.getElementById(id), {}))[0].passed;
  assert.deepEqual(['a', 'b', 'e'].map(id => judge(id, 'disabled', false)), [true, true, false], 'as ever');
  assert.deepEqual(['a', 'b', 'c', 'e'].map(id => judge(id, 'disabled', true)), [false, true, true, false]);
  assert.deepEqual(['a', 'b', 'c', 'e'].map(id => judge(id, 'enabled', true)), [true, false, false, true]);
});

test('"shown" as a person sees it is read only when a rule asks for it: every other reading is as it was', () => {
  const el = dom().getElementById('add');
  assert.equal('seen' in readElementFacts(el, { countSelectors: [] }), false);
  assert.equal('seen' in readElementFacts(el), false);
  // Asked for: a boolean (here not on the screen at all, as jsdom lays nothing out).
  assert.equal(readElementFacts(el, { seen: true }).seen, false);
});

// A rating made of stars keeps its number in a style name or a spoken label; the recorder writes the rule's own
// words beside it (`says`, `saysFor`). A failure speaks in those words and never names the page's style.
test('a failed star rating says how many stars it should show and how many it shows', () => {
  const sig = (r) => [r.kind, r.name, r.op, r.value, r.present].map(v => (v == null ? '' : String(v))).join('|');
  const said = (rule, says) => ({ ...rule, says, saysFor: sig(rule) });
  const three = said({ kind: 'class', name: 'Three', present: true }, 'shows 3 of 5 stars');
  const fail = (rule, facts, target = 'rating of “A Light in the Attic”') => elementFailureMessage(target, evaluateElementRules([rule], facts));
  assert.equal(fail(three, { classes: ['star-rating', 'One'] }), 'Rating of “A Light in the Attic”: it should show 3 of 5 stars (it shows 1 of 5 stars)');
  // The count cannot be read: no number word among the style names.
  assert.equal(fail(three, { classes: ['star-rating'] }), 'Rating of “A Light in the Attic”: it should show 3 of 5 stars (it does not)');
  assert.equal(fail(three, { classes: [] }), 'Rating of “A Light in the Attic”: it should show 3 of 5 stars (it does not)');
  // A spoken label ("Rated 4.5 out of 5").
  const spoken = said({ kind: 'attribute', name: 'aria-label', op: 'equals', value: 'Rated 3 out of 5' }, 'shows 3 of 5 stars');
  assert.equal(fail(spoken, { attributes: { 'aria-label': 'Rated 4.5 out of 5' } }, ''), 'This part of the page: it should show 3 of 5 stars (it shows 4.5 of 5 stars)');
  assert.equal(fail(spoken, { attributes: {} }, 'rating'), 'Rating: it should show 3 of 5 stars (it does not)');
  // Without the words, or with words written for another rule, the sentence of today.
  assert.equal(fail({ kind: 'class', name: 'Three', present: true }, { classes: ['One'] }, 'rating'), 'Rating: class “Three” is missing (it has “One”)');
  assert.equal(fail({ ...three, name: 'Four' }, { classes: ['One'] }, 'rating'), 'Rating: class “Four” is missing (it has “One”)');
  assert.equal(starFailure(said({ kind: 'attribute', name: 'alt', op: 'equals', value: 'Logo' }, 'its description says “Logo”'), 'it is “x”'), null, 'other worded rules are not about stars');
  // It holds: nothing to say.
  assert.equal(evaluateElementRules([three], { classes: ['star-rating', 'Three'] })[0].passed, true);
});

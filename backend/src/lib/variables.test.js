import { test } from 'node:test';
import assert from 'node:assert/strict';
import { substituteVariables, substituteString, substituteSpecValue, rewriteBaseUrl, stepVariables, unresolvedVariables, isValidKey, normalizeKey, guessSecret, rememberedByStep, referencedNames } from './variables.js';

test('resolves {{VAR}} in value and url, leaves unknown placeholders for a visible failure', () => {
  const out = substituteVariables([
    { action_type: 'navigate', url: '{{BASE_URL}}/login', value: null },
    { action_type: 'fill', url: 'x', value: '{{ USER }}' },
    { action_type: 'fill', url: 'x', value: '{{NOPE}}' },
  ], { BASE_URL: 'https://staging.shop.test', USER: 'ann@shop.test' });
  assert.equal(out[0].url, 'https://staging.shop.test/login');
  assert.equal(out[1].value, 'ann@shop.test');
  assert.equal(out[2].value, '{{NOPE}}');
  assert.equal(substituteString(null, { A: 1 }), null);
});

test('no variables means the same action objects come back', () => {
  const actions = [{ value: '{{A}}' }];
  assert.equal(substituteVariables(actions, {}), actions);
});

test('network check specs are substituted per JSON field, like the runner does, so a quote in a variable cannot break the spec', () => {
  const spec = JSON.stringify({ urlPattern: '{{BASE_URL}}/api/orders', checks: [{ field: 'requestBody', path: '$.note', op: 'equals', value: '{{NOTE}}' }], anchorStep: 2 });
  const [out] = substituteVariables([{ action_type: 'assert-network-request', value: spec, url: '{{BASE_URL}}/cart' }], { BASE_URL: 'https://s', NOTE: 'say "hi" \\ bye' });
  const parsed = JSON.parse(out.value);
  assert.equal(parsed.urlPattern, 'https://s/api/orders');
  assert.equal(parsed.checks[0].value, 'say "hi" \\ bye');
  assert.equal(parsed.anchorStep, 2);
  assert.equal(out.url, 'https://s/cart');
  // camelCase action objects (as sent to the extension) are recognised too; unknown placeholders stay.
  const [camel] = substituteVariables([{ actionType: 'assert-network-not-called', value: '{"urlPattern":"{{MISSING}}/x"}' }], { A: '1' });
  assert.equal(JSON.parse(camel.value).urlPattern, '{{MISSING}}/x');
  assert.equal(substituteSpecValue('not json {{A}}', { A: 'x' }), 'not json x');
});

test('rewriteBaseUrl: addresses on the first navigate step\'s origin move to BASE_URL\'s origin; path, query and hash are kept', () => {
  const actions = [
    { sequence: 1, action_type: 'navigate', url: 'https://www.shop.test/login?next=%2Fcart#top', value: null },
    { sequence: 2, action_type: 'click', url: 'https://www.shop.test/login', value: null },
    { sequence: 3, action_type: 'click', url: 'https://pay.provider.test/checkout', value: null },
    { sequence: 4, action_type: 'wait-for-url', url: 'https://www.shop.test/cart', value: '/orders/*' },
    { sequence: 5, action_type: 'assert-url-contains', url: 'https://www.shop.test/cart', value: 'https://www.shop.test/orders/1' },
    { sequence: 6, action_type: 'fill', url: 'https://www.shop.test/cart', value: 'https://www.shop.test/typed' },
    { sequence: 7, action_type: 'navigate', url: '{{BASE_URL}}/x', value: null },
  ];
  const r = rewriteBaseUrl(actions, 'https://staging.shop.test:8443/ignored/path');
  assert.equal(r.from, 'https://www.shop.test');
  assert.equal(r.to, 'https://staging.shop.test:8443');
  assert.equal(r.actions[0].url, 'https://staging.shop.test:8443/login?next=%2Fcart#top');
  assert.equal(r.actions[1].url, 'https://staging.shop.test:8443/login');
  assert.equal(r.actions[2].url, 'https://pay.provider.test/checkout', 'another origin is left alone');
  assert.equal(r.actions[3].value, '/orders/*', 'a path pattern is not an address');
  assert.equal(r.actions[4].value, 'https://staging.shop.test:8443/orders/1');
  assert.equal(r.actions[5].value, 'https://www.shop.test/typed', 'typed text is never rewritten');
  assert.equal(r.actions[5].url, 'https://staging.shop.test:8443/cart');
  assert.equal(r.actions[6].url, '{{BASE_URL}}/x');
  assert.equal(r.rewritten, 5);
  assert.equal(actions[0].url, 'https://www.shop.test/login?next=%2Fcart#top', 'the input is not changed');
});

test('rewriteBaseUrl: no BASE_URL, the same origin or no navigate step changes nothing; an invalid BASE_URL is an error', () => {
  const actions = [{ sequence: 1, action_type: 'navigate', url: 'https://a.test/' }];
  assert.equal(rewriteBaseUrl(actions, undefined).actions, actions);
  assert.equal(rewriteBaseUrl(actions, '').actions, actions);
  assert.equal(rewriteBaseUrl(actions, 'https://A.test').actions, actions);
  const noNav = [{ sequence: 1, action_type: 'click', url: 'https://a.test/' }];
  assert.equal(rewriteBaseUrl(noNav, 'https://b.test').actions, noNav);
  assert.throws(() => rewriteBaseUrl(actions, 'staging.shop.test'), (e) => e.code === 'BASE_URL_INVALID');
  // http → https and an empty path
  assert.equal(rewriteBaseUrl([{ sequence: 1, action_type: 'navigate', url: 'http://a.test' }], 'https://b.test/').actions[0].url, 'https://b.test');
  // The first navigate is found by sequence, not by position.
  const unordered = [{ sequence: 2, action_type: 'navigate', url: 'https://other.test/' }, { sequence: 1, action_type: 'navigate', url: 'https://a.test/' }];
  assert.equal(rewriteBaseUrl(unordered, 'https://b.test').from, 'https://a.test');
});

test('stepVariables: request headers and the proxy never reach a step', () => {
  assert.deepEqual(stepVariables({ HEADER_X_BYPASS: 's', PROXY_URL: 'http://u:p@h:1', BASE_URL: 'https://s', BROWSER_LOCALE: 'de-DE' }), { BASE_URL: 'https://s', BROWSER_LOCALE: 'de-DE' });
  const [step] = substituteVariables([{ action_type: 'fill', value: '{{HEADER_X_BYPASS}} {{PROXY_URL}} {{BASE_URL}}' }], stepVariables({ HEADER_X_BYPASS: 's3cret', PROXY_URL: 'http://u:p@h:1', BASE_URL: 'https://s' }));
  assert.equal(step.value, '{{HEADER_X_BYPASS}} {{PROXY_URL}} https://s');
});

test('unresolvedVariables: names every placeholder no layer defines, with its steps, reading steps as the replay engines do', () => {
  const actions = [
    { sequence: 1, action_type: 'navigate', url: '{{BASE_URL}}/login' },
    { sequence: 2, action_type: 'fill', value: '{{USERNAME}}' },
    { sequence: 3, action_type: 'fill', value: '{{PASSWORD}}' },
    { sequence: 4, action_type: 'fill', value: '{{ PASSWORD }}' },
    { sequence: 5, action_type: 'dialog', value: '{"message":"{{NOT_A_VARIABLE}}"}' },
    { sequence: 6, action_type: 'assert-network-request', value: '{"urlPattern":"{{API}}/x","checks":[{"a":{"b":1}}]}' },
    { sequence: 7, action_type: 'fill', value: '{"a":{"b":1}} {{user.name}}' },
  ];
  assert.deepEqual(unresolvedVariables(actions, { USERNAME: 'u' }), [
    { name: 'BASE_URL', steps: [1] }, { name: 'PASSWORD', steps: [3, 4] }, { name: 'API', steps: [6] },
  ]);
  assert.deepEqual(unresolvedVariables(actions, { USERNAME: 'u', BASE_URL: '', PASSWORD: 'p', API: 'a' }), []);
});

test('variable names: validated, a fix is offered, and the secret default is guessed from the name', () => {
  for (const k of ['A', 'BASE_URL', 'CARD_2']) assert.ok(isValidKey(k), k);
  for (const k of ['', 'my-key', 'lower', '2FA', '_X', 'A B']) assert.ok(!isValidKey(k), k);
  assert.equal(normalizeKey('my-key'), 'MY_KEY');
  assert.equal(normalizeKey('  card number '), 'CARD_NUMBER');
  assert.equal(normalizeKey('2fa code'), 'VAR_2FA_CODE');
  for (const k of ['LOGIN_PASS', 'DB_PASSWORD', 'ADMIN_PWD', 'OTP', 'LOGIN_OTP', 'PIN', 'CARD_NUMBER', 'CARD', 'CVV', 'SSN', 'API_KEY', 'APIKEY', 'SIGNING_KEY', 'STRIPE_SECRET', 'API_TOKEN', 'HEADER_X_QA', 'PROXY_URL']) assert.ok(guessSecret(k), k);
  for (const k of ['BASE_URL', 'USERNAME', 'TOKEN_URL', 'SHIPPING', 'MONKEY', 'PASSENGER', 'CARDINAL', 'KEY_NAME', 'HEADERS_DOC']) assert.ok(!guessSecret(k), k);
});

// ── Values a run picks up on the way ("Remember a value", a network check's `remember`) ──
const rememberStep = (n, name, extra = {}) => ({ sequence: n, action_type: 'remember', locator_value_1: '#x', value: JSON.stringify({ name, from: 'text', ...extra }) });

test('an email step: its remembered names are known, and its values are put into its JSON safely', () => {
  const step = { action_type: 'email', value: JSON.stringify({ mailbox: '{{MAILBOX}}', to: '{{UNIQUE_EMAIL}}', subject: 'Code for {{SHOP}}', remember: [{ name: 'CODE', from: 'body', pattern: '\\d{6}' }, { name: 'LINK', from: 'link' }, { name: 'bad name', from: 'body' }] }) };
  assert.deepEqual(rememberedByStep(step), ['CODE', 'LINK']);
  const [out] = substituteVariables([step], { MAILBOX: 'imaps://qa@shop.com:p"ss\\word@imap.shop.com', UNIQUE_EMAIL: 'qa+k3@shop.com', SHOP: 'Linen "Shop"' });
  const spec = JSON.parse(out.value);
  assert.deepEqual([spec.mailbox, spec.to, spec.subject], ['imaps://qa@shop.com:p"ss\\word@imap.shop.com', 'qa+k3@shop.com', 'Code for Linen "Shop"'], 'a quote or a backslash in a value stays a value');
});

test('rememberedByStep: the names a step gives a value to during the run', () => {
  assert.deepEqual(rememberedByStep(rememberStep(1, 'ORDER_NUMBER')), ['ORDER_NUMBER']);
  assert.deepEqual(rememberedByStep({ action_type: 'assert-network-request', value: JSON.stringify({ urlPattern: '/api/*', remember: [{ name: 'TOKEN', field: 'responseBody', path: '$.token' }, { name: 'bad name' }] }) }), ['TOKEN']);
  assert.deepEqual(rememberedByStep({ action_type: 'remember', value: '{bad' }), []);
  assert.deepEqual(rememberedByStep({ action_type: 'remember', value: JSON.stringify({ name: 'lower' }) }), []);
  assert.deepEqual(rememberedByStep({ action_type: 'fill', value: JSON.stringify({ name: 'X' }) }), []);
});

test('unresolvedVariables: a name an earlier step remembers is defined for the steps after it, not before it', () => {
  const actions = [
    { sequence: 1, action_type: 'fill', value: '{{ORDER_NUMBER}}' },               // before it is remembered
    rememberStep(2, 'ORDER_NUMBER', { pattern: '#(\\w+)' }),
    { sequence: 3, action_type: 'fill', value: '{{ORDER_NUMBER}} {{USER}}' },
    { sequence: 4, action_type: 'assert-element-has', value: JSON.stringify({ rules: [{ kind: 'text', op: 'numEquals', value: '{{SUBTOTAL}} + {{TAX}}' }] }) },
    { sequence: 5, action_type: 'assert-page', value: JSON.stringify({ what: 'address', op: 'contains', value: '/orders/{{ORDER_NUMBER}}' }) },
  ];
  assert.deepEqual(unresolvedVariables(actions, { USER: 'ada' }), [{ name: 'ORDER_NUMBER', steps: [1] }, { name: 'SUBTOTAL', steps: [4] }, { name: 'TAX', steps: [4] }]);
  // The order of the list does not matter: steps are read by their numbers.
  assert.deepEqual(unresolvedVariables([...actions].reverse(), { USER: 'ada', SUBTOTAL: '1', TAX: '2' }), [{ name: 'ORDER_NUMBER', steps: [1] }]);
  assert.deepEqual(referencedNames(actions).sort(), ['ORDER_NUMBER', 'SUBTOTAL', 'TAX', 'USER']);
});

test('a remembered name is left in the steps for the replay engine; the step that remembers it is never rewritten', () => {
  const remember = rememberStep(1, 'ORDER_NUMBER', { pattern: 'Order {{USER}}' });
  const out = substituteVariables([remember, { sequence: 2, action_type: 'fill', value: '{{USER}}: {{ORDER_NUMBER}}' },
    { sequence: 3, action_type: 'assert-element-has', value: JSON.stringify({ target: 'x', rules: [{ kind: 'text', op: 'equals', value: '{{USER}} said "{{ORDER_NUMBER}}"' }] }) }], { USER: 'a"da' });
  assert.equal(out[0].value, remember.value);
  assert.equal(out[1].value, 'a"da: {{ORDER_NUMBER}}');
  assert.equal(JSON.parse(out[2].value).rules[0].value, 'a"da said "{{ORDER_NUMBER}}"', 'a quote in a variable does not break the spec');
});

test('rewriteBaseUrl: the address of a "page address" check moves with the test, its title check does not', () => {
  const actions = [
    { sequence: 1, action_type: 'navigate', url: 'https://shop.example.com/' },
    { sequence: 2, action_type: 'assert-page', url: 'https://shop.example.com/cart', value: JSON.stringify({ what: 'address', op: 'equals', value: 'https://shop.example.com/cart?x=1' }) },
    { sequence: 3, action_type: 'assert-page', url: 'https://shop.example.com/cart', value: JSON.stringify({ what: 'address', op: 'contains', value: '/cart' }) },
    { sequence: 4, action_type: 'assert-page', url: 'https://shop.example.com/cart', value: JSON.stringify({ what: 'title', op: 'equals', value: 'https://shop.example.com/cart' }) },
  ];
  const out = rewriteBaseUrl(actions, 'https://staging.example.com').actions;
  assert.equal(JSON.parse(out[1].value).value, 'https://staging.example.com/cart?x=1');
  assert.equal(JSON.parse(out[2].value).value, '/cart');
  assert.equal(JSON.parse(out[3].value).value, 'https://shop.example.com/cart');
});

test('an API step: variables go into its spec field by field, and what it remembers is defined for the steps after it', async () => {
  const { substituteVariables, unresolvedVariables, rememberedByStep } = await import('./variables.js');
  const call = { sequence: 2, action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: '{{BASE_URL}}/api/orders', headers: { Authorization: 'Bearer {{API_TOKEN}}' }, body: '{"note":"{{NOTE}}"}', remember: [{ name: 'ORDER_ID', path: '$.id' }] }) };
  const out = JSON.parse(substituteVariables([call], { BASE_URL: 'https://shop.test', API_TOKEN: 'a"b', NOTE: 'x' })[0].value);
  assert.deepEqual([out.url, out.headers.Authorization, out.body], ['https://shop.test/api/orders', 'Bearer a"b', '{"note":"x"}'], 'a value with a quote does not break the spec');
  assert.deepEqual(rememberedByStep(call), ['ORDER_ID']);
  const steps = [{ sequence: 1, action_type: 'navigate', url: 'https://shop.test/' }, call, { sequence: 3, action_type: 'navigate', url: 'https://shop.test/orders/{{ORDER_ID}}' }, { sequence: 4, action_type: 'fill', value: '{{NEVER_SET}}' }];
  const missing = unresolvedVariables(steps, { BASE_URL: 'https://shop.test', API_TOKEN: 't', NOTE: 'n' });
  assert.deepEqual(missing.map(m => m.name), ['NEVER_SET'], 'ORDER_ID is given a value by step 2, before step 3 uses it');
});

test('the steps of 2026-12-01: a quote in a value breaks no spec, also inside "either … or"', () => {
  const V = { THEME: 'a "b" \\ c', HOST: 'https://x.test' };
  const any = { action_type: 'assert-any', value: JSON.stringify({ checks: [{ action_type: 'assert-page', value: JSON.stringify({ what: 'title', op: 'equals', value: '{{THEME}}' }) }, { action_type: 'assert-text-visible', value: '{{MISSING}}' }] }) };
  const [a, b, c] = substituteVariables([any, { action_type: 'browser', value: JSON.stringify({ do: 'setCookie', name: 'n', value: '{{THEME}}' }) }, { action_type: 'select', value: JSON.stringify(['{{THEME}}', 'x']) }], V);
  assert.equal(JSON.parse(JSON.parse(a.value).checks[0].value).value, V.THEME);
  assert.equal(JSON.parse(b.value).value, V.THEME);
  assert.deepEqual(JSON.parse(c.value), [V.THEME, 'x']);
  assert.deepEqual([...referencedNames([any])].sort(), ['MISSING', 'THEME']);
});
test('BASE_URL replaces the site of a new tab and of the checks of an "either … or" too', () => {
  const r = rewriteBaseUrl([{ action_type: 'navigate', url: 'https://old.test/a', sequence: 1 },
    { action_type: 'browser', value: JSON.stringify({ do: 'newTab', url: 'https://old.test/b' }), sequence: 2 },
    { action_type: 'assert-any', value: JSON.stringify({ checks: [{ action_type: 'assert-page', value: JSON.stringify({ what: 'address', op: 'equals', value: 'https://old.test/c' }) }] }), sequence: 3 }], 'https://new.test');
  assert.equal(r.rewritten, 3);
  assert.equal(JSON.parse(r.actions[1].value).url, 'https://new.test/b');
  assert.equal(JSON.parse(JSON.parse(r.actions[2].value).checks[0].value).value, 'https://new.test/c');
});

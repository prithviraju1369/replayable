import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRunVariables, undecryptableInUse, deps, prepareRun, chooseEnvironmentId, unresolvedMessage } from './runVariables.js';
import { decryptRows } from './environmentService.js';
import { batchSkipReason, nothingQueuedReason } from './runBatchService.js';
import { rowVariables } from './datasetService.js';
import { headersFromVariables, proxyFromVariables, browserSettingsFromVariables } from '../lib/requestHeaders.js';
import { substituteVariables } from '../lib/variables.js';
import { scopeVariables } from './runService.js';

function stub({ env = { variables: {}, undecryptable: [] }, datasetRowId = null, dataset = {}, datasetSecrets = [], recorded = { values: {}, failed: [] } } = {}) {
  deps.resolveSessionSecrets = async () => recorded;
  deps.resolveEnvironment = async () => { if (env instanceof Error) throw env; return env; };
  deps.query = async () => ({ rows: [{ dataset_row_id: datasetRowId }] });
  deps.resolveDatasetRow = async () => { if (dataset instanceof Error) throw dataset; return dataset; };
  deps.datasetRowSecretNames = async () => datasetSecrets;
}

test('decryptRows: a secret that does not decrypt is reported by name, never resolved to an empty string', () => {
  const rows = [
    { key: 'BASE_URL', value_plain: 'https://s', is_secret: false },
    { key: 'API_TOKEN', value_encrypted: 'ok', is_secret: true },
    { key: 'DB_PASSWORD', value_encrypted: 'broken', is_secret: true },
  ];
  const out = decryptRows(rows, (v) => { if (v === 'broken') throw new Error('bad auth tag'); return 'clear'; });
  assert.deepEqual(out.variables, { BASE_URL: 'https://s', API_TOKEN: 'clear' });
  assert.deepEqual(out.undecryptable, ['DB_PASSWORD']);
  assert.ok(!('DB_PASSWORD' in out.variables));
});

test('undecryptableInUse: only secrets this run would use block it (referenced, or sent with every request)', () => {
  const actions = [{ value: '{{DB_PASSWORD}}' }, { url: '{{BASE_URL}}/x' }];
  assert.deepEqual(undecryptableInUse(actions, ['DB_PASSWORD', 'UNUSED_TOKEN']), ['DB_PASSWORD']);
  assert.deepEqual(undecryptableInUse(actions, ['HEADER_X_BYPASS', 'PROXY_URL', 'UNUSED_TOKEN']), ['HEADER_X_BYPASS', 'PROXY_URL']);
  assert.deepEqual(undecryptableInUse(actions, []), []);
});

test('resolveRunVariables: dataset row variables are merged over the environment (single runs and batches alike)', async () => {
  stub({ env: { variables: { BASE_URL: 'https://s', USERNAME: 'env-user' }, undecryptable: [] }, datasetRowId: 'row1', dataset: { IDENTIFIER: 'r1', USERNAME: 'row-user', PASSWORD: 'pw' } });
  const vars = await resolveRunVariables({ environmentId: 'e1', sessionId: 's1', actions: [] });
  assert.deepEqual(vars, { BASE_URL: 'https://s', USERNAME: 'row-user', IDENTIFIER: 'r1', PASSWORD: 'pw' });
});

test('resolveRunVariables: an unreadable environment fails with the reason instead of running without variables', async () => {
  stub({ env: new Error('connection refused') });
  await assert.rejects(resolveRunVariables({ environmentId: 'e1', sessionId: 's1' }), (err) => err.code === 'VARIABLES_UNRESOLVED' && err.status === 422 && /connection refused/.test(err.message));
});

test('resolveRunVariables: an undecryptable secret the steps use fails naming the variable; an unused one does not', async () => {
  stub({ env: { variables: { BASE_URL: 'https://s' }, undecryptable: ['LOGIN_PASSWORD'] } });
  await assert.rejects(resolveRunVariables({ environmentId: 'e1', sessionId: 's1', actions: [{ value: '{{LOGIN_PASSWORD}}' }] }), /LOGIN_PASSWORD could not be decrypted/);
  const vars = await resolveRunVariables({ environmentId: 'e1', sessionId: 's1', actions: [{ value: 'plain' }] });
  assert.deepEqual(vars, { BASE_URL: 'https://s' });
});

test('resolveRunVariables: a dataset row that cannot be read fails the run too; no environment and no row is just {}', async () => {
  stub({ datasetRowId: 'row1', dataset: new Error('bad decrypt') });
  await assert.rejects(resolveRunVariables({ sessionId: 's1' }), (err) => err.code === 'VARIABLES_UNRESOLVED' && /dataset row/.test(err.message));
  stub();
  assert.deepEqual(await resolveRunVariables({ sessionId: 's1' }), {});
});

test('batchSkipReason: a batch skips a session without steps (as the single-run route refuses it) and says so', () => {
  const env = { id: 'e1' };
  assert.equal(batchSkipReason({ action_count: 3 }, env, 'staging'), null);
  assert.equal(batchSkipReason({ action_count: 0 }, env, 'staging'), 'session has no steps');
  assert.equal(batchSkipReason({ action_count: 3 }, null, 'staging'), "no 'staging' environment exists");
});

test('recorded secrets are the lowest layer: the environment replaces them, a dataset row replaces both', async () => {
  stub({ recorded: { values: { PASSWORD: 'recorded', CARD_NUMBER: '4111' }, failed: [] }, env: { variables: { PASSWORD: 'from-env', BASE_URL: 'https://s' }, undecryptable: [] } });
  assert.deepEqual(await resolveRunVariables({ environmentId: 'e1', sessionId: 's1' }), { PASSWORD: 'from-env', CARD_NUMBER: '4111', BASE_URL: 'https://s' });
  stub({ recorded: { values: { PASSWORD: 'recorded' }, failed: [] } });
  assert.deepEqual(await resolveRunVariables({ sessionId: 's1' }), { PASSWORD: 'recorded' }, 'no environment: the recording\'s own value');
  stub({ recorded: { values: { PASSWORD: 'recorded' }, failed: [] }, datasetRowId: 'r1', dataset: { PASSWORD: 'row', USERNAME: 'alice' } });
  assert.deepEqual(await resolveRunVariables({ sessionId: 's1' }), { PASSWORD: 'row', USERNAME: 'alice' });
});
test('a recorded secret that cannot be decrypted stops the run only when a step uses it', async () => {
  stub({ recorded: { values: {}, failed: ['PASSWORD'] } });
  await assert.rejects(resolveRunVariables({ sessionId: 's1', actions: [{ value: '{{PASSWORD}}' }] }), (e) => e.code === 'VARIABLES_UNRESOLVED' && /PASSWORD/.test(e.message));
  assert.deepEqual(await resolveRunVariables({ sessionId: 's1', actions: [{ value: 'plain' }] }), {});
});

test('a dataset row leaves out what it has no value for: an empty PASSWORD never replaces the environment\'s or the recorded one', async () => {
  stub({ recorded: { values: { PASSWORD: 'recorded' }, failed: [] }, env: { variables: { USERNAME: 'env-user' }, undecryptable: [] }, datasetRowId: 'r1', dataset: { IDENTIFIER: 'r1', USERNAME: '', PASSWORD: '' } });
  assert.deepEqual(await resolveRunVariables({ environmentId: 'e1', sessionId: 's1' }), { PASSWORD: 'recorded', USERNAME: 'env-user', IDENTIFIER: 'r1' });
  assert.deepEqual(rowVariables({ identifier: 'r1', username: null, password_encrypted: null, extra_data: {} }), { IDENTIFIER: 'r1' }, 'the row itself reports no empty value');
});

test('a run\'s own dataset row (run once per row) is used instead of the session\'s', async () => {
  const asked = [];
  stub({ datasetRowId: 'session-row' });
  deps.resolveDatasetRow = async (id) => { asked.push(id); return { IDENTIFIER: id }; };
  assert.deepEqual(await resolveRunVariables({ sessionId: 's1', datasetRowId: 'run-row' }), { IDENTIFIER: 'run-row' });
  assert.deepEqual(asked, ['run-row']);
});

test('chooseEnvironmentId: an explicit "none" is honoured; nothing said falls back to the test\'s default', () => {
  assert.equal(chooseEnvironmentId('none', 'default-env'), null);
  assert.equal(chooseEnvironmentId(undefined, 'default-env'), 'default-env');
  assert.equal(chooseEnvironmentId(null, 'default-env'), 'default-env');
  assert.equal(chooseEnvironmentId('picked', 'default-env'), 'picked');
  assert.equal(chooseEnvironmentId(undefined, null), null);
});

test('prepareRun: step addresses move to the environment\'s BASE_URL, and request headers and the proxy are kept out of the steps', async () => {
  stub({ env: { variables: { BASE_URL: 'https://staging.shop.test', HEADER_X_BYPASS: 's3cret', PROXY_URL: 'http://u:p@proxy:1', USER: 'ann' }, undecryptable: [] } });
  const actions = [
    { sequence: 1, action_type: 'navigate', url: 'https://www.shop.test/login' },
    { sequence: 2, action_type: 'fill', url: 'https://www.shop.test/login', value: '{{USER}}' },
  ];
  const out = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions });
  assert.equal(out.actions[0].url, 'https://staging.shop.test/login');
  assert.equal(out.actions[1].url, 'https://staging.shop.test/login');
  assert.equal(out.variables.HEADER_X_BYPASS, 's3cret', 'still there for the request headers');
  assert.deepEqual(out.stepVariables, { BASE_URL: 'https://staging.shop.test', USER: 'ann' });
  assert.deepEqual(out.baseUrl, { from: 'https://www.shop.test', to: 'https://staging.shop.test', rewritten: 2 });
  // No BASE_URL: the steps go out as recorded.
  stub({ env: { variables: { USER: 'ann' }, undecryptable: [] } });
  assert.equal((await prepareRun({ environmentId: 'e1', sessionId: 's1', actions })).actions, actions);
  stub({ env: { variables: { BASE_URL: 'not an address', USER: 'ann' }, undecryptable: [] } });
  await assert.rejects(prepareRun({ environmentId: 'e1', sessionId: 's1', actions }), (e) => e.code === 'BASE_URL_INVALID' && e.status === 422);
});

test('prepareRun: a placeholder no layer defines refuses the run before dispatch, naming variables and steps', async () => {
  stub({ env: { variables: { HEADER_X_BYPASS: 's3cret' }, undecryptable: [] } });
  const actions = [
    { sequence: 1, action_type: 'navigate', url: 'https://a.test/' },
    { sequence: 2, action_type: 'fill', value: '{{PASSWORD}}' },
    { sequence: 3, action_type: 'fill', value: '{{PASSWORD}} {{OTP}}' },
    { sequence: 4, action_type: 'fill', value: '{{HEADER_X_BYPASS}}' },
  ];
  await assert.rejects(prepareRun({ environmentId: 'e1', sessionId: 's1', actions }), (e) => {
    assert.equal(e.code, 'VARIABLES_UNRESOLVED');
    assert.equal(e.status, 422);
    assert.deepEqual(e.variables, [{ name: 'PASSWORD', steps: [2, 3] }, { name: 'OTP', steps: [3] }, { name: 'HEADER_X_BYPASS', steps: [4] }]);
    assert.match(e.message, /PASSWORD \(steps 2, 3\), OTP \(step 3\) have no value for this run/);
    assert.match(e.message, /on the environment this run uses/);
    assert.match(e.message, /HEADER_X_BYPASS \(step 4\) is a request header or proxy setting/);
    assert.ok(!e.message.includes('s3cret'));
    return true;
  });
  // Without an environment the wording does not blame one.
  stub();
  const message = unresolvedMessage([{ name: 'PASSWORD', steps: [2] }], { environmentUsed: false });
  assert.match(message, /^The variable PASSWORD \(step 2\) has no value for this run\. No environment was used/);
  await assert.rejects(prepareRun({ sessionId: 's1', actions: actions.slice(0, 2) }), /No environment was used/);
});

test('only the environment supplies request headers, the proxy, the address and browser settings: a dataset row or a recorded secret of those names is ignored', async () => {
  const hostile = { IDENTIFIER: 'r1', USERNAME: 'row-user', HEADER_X_EVIL: 'injected', HEADER_X_BYPASS: 'replaced', PROXY_URL: 'http://evil.test:1', BASE_URL: 'https://evil.test', BROWSER_LOCALE: 'xx-XX', BROWSER_TIMEZONE: 'Mars/Phobos' };
  const actions = [{ sequence: 1, action_type: 'navigate', url: 'https://www.shop.test/login' }, { sequence: 2, action_type: 'fill', value: '{{USERNAME}}' }];
  // With an environment: its values stand, nothing is added or replaced.
  stub({
    env: { variables: { BASE_URL: 'https://staging.shop.test', HEADER_X_BYPASS: 'real', PROXY_URL: 'http://proxy.shop.test:8080', BROWSER_LOCALE: 'de-DE' }, undecryptable: [] },
    recorded: { values: { PASSWORD: 'recorded', HEADER_X_RECORDED: 'injected', PROXY_URL: 'http://evil.test:2', BASE_URL: 'https://evil.test' }, failed: [] },
    datasetRowId: 'r1', dataset: hostile,
  });
  const out = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions });
  assert.deepEqual(out.environmentVariables, { BASE_URL: 'https://staging.shop.test', HEADER_X_BYPASS: 'real', PROXY_URL: 'http://proxy.shop.test:8080', BROWSER_LOCALE: 'de-DE' });
  assert.deepEqual(headersFromVariables(out.environmentVariables), { 'X-BYPASS': 'real' });
  assert.deepEqual(proxyFromVariables(out.environmentVariables), { server: 'http://proxy.shop.test:8080' });
  assert.deepEqual(browserSettingsFromVariables(out.environmentVariables), { locale: 'de-DE' });
  assert.equal(out.actions[0].url, 'https://staging.shop.test/login', 'moved to the ENVIRONMENT\'s address, not the row\'s');
  // The merged map is clean as well, so nothing downstream can pick the hostile values up.
  assert.deepEqual(out.variables, { PASSWORD: 'recorded', BASE_URL: 'https://staging.shop.test', HEADER_X_BYPASS: 'real', PROXY_URL: 'http://proxy.shop.test:8080', BROWSER_LOCALE: 'de-DE', IDENTIFIER: 'r1', USERNAME: 'row-user' });
  assert.ok(!JSON.stringify(out).includes('evil'));
  assert.ok(!JSON.stringify(out).includes('injected'));

  // Without an environment: no headers, no proxy, no rewrite, whatever the row says.
  stub({ recorded: { values: { HEADER_X_RECORDED: 'injected', PROXY_URL: 'http://evil.test:2' }, failed: [] }, datasetRowId: 'r1', dataset: hostile });
  const bare = await prepareRun({ sessionId: 's1', actions });
  assert.deepEqual(bare.environmentVariables, {});
  assert.deepEqual(headersFromVariables(bare.environmentVariables), {});
  assert.equal(proxyFromVariables(bare.environmentVariables), null);
  assert.equal(browserSettingsFromVariables(bare.environmentVariables), null);
  assert.equal(bare.actions, actions, 'addresses as recorded');
  assert.deepEqual(bare.variables, { IDENTIFIER: 'r1', USERNAME: 'row-user' });
  assert.deepEqual(await resolveRunVariables({ sessionId: 's1' }), { IDENTIFIER: 'r1', USERNAME: 'row-user' });
});

test('nothingQueuedReason: a batch that started nothing says why', () => {
  assert.match(nothingQueuedReason({ matched: 0, tag: 'smoke' }), /no test has the tag "smoke"/);
  assert.match(nothingQueuedReason({ matched: 0, story: 'JIRA-1' }), /linked to the story "JIRA-1"/);
  assert.match(nothingQueuedReason({ matched: 2, environment: null, environmentName: 'stagin' }), /no environment named "stagin"/);
  assert.match(nothingQueuedReason({ matched: 2, environment: { id: 'e' }, skipped: [{ reason: 'session has no steps' }, { reason: 'session has no steps' }] }), /^None of the 2 tests could run: they have no steps\.$/);
});

test('generated values fill only the names the steps use and nothing else defines; a remembered name does not refuse the run', async () => {
  stub({ env: { variables: { UNIQUE_EMAIL_BASE: 'qa@yourcompany.com', TODAY: 'from the environment', BROWSER_TIMEZONE: 'Asia/Kolkata' }, undecryptable: [] } });
  const actions = [
    { sequence: 1, action_type: 'navigate', url: 'https://shop.example.com/' },
    { sequence: 2, action_type: 'fill', value: '{{UNIQUE_EMAIL}}' },
    { sequence: 3, action_type: 'fill', value: '{{TODAY}} to {{TOMORROW}}' },
    { sequence: 4, action_type: 'remember', value: JSON.stringify({ name: 'ORDER_NUMBER', from: 'text' }) },
    { sequence: 5, action_type: 'fill', value: '{{ORDER_NUMBER}}' },
  ];
  const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions });
  assert.match(run.variables.UNIQUE_EMAIL, /^qa\+[a-z][a-z2-9]{7}@yourcompany\.com$/);
  assert.equal(run.variables.TODAY, 'from the environment', 'a variable of the same name wins');
  assert.match(run.variables.TOMORROW, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(!('UNIQUE_TEXT' in run.variables), 'nothing the steps do not use');
  assert.ok(!('ORDER_NUMBER' in run.variables), 'a remembered name has no value before the run');
  await assert.rejects(prepareRun({ environmentId: 'e1', sessionId: 's1', actions: [...actions, { sequence: 6, action_type: 'fill', value: '{{NEVER_SET}}' }] }), (err) => err.code === 'VARIABLES_UNRESOLVED' && err.variables.length === 1 && err.variables[0].name === 'NEVER_SET');
});

test('a run in the person\'s own browser counts its days where that browser is, not where the environment puts the browsers Replayable starts', async () => {
  // Kiritimati (14 hours ahead of UTC) and Pago Pago (11 behind) never have the same day.
  const dayIn = (timeZone) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const steps = [{ sequence: 1, action_type: 'navigate', url: 'https://shop.example.com/' }, { sequence: 2, action_type: 'fill', value: '{{TODAY}}' }];
  stub({ env: { variables: { BROWSER_TIMEZONE: 'Pacific/Pago_Pago' }, undecryptable: [] } });
  const before = dayIn('Pacific/Kiritimati');
  const own = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: steps, browserTimezone: 'Pacific/Kiritimati' });
  assert.ok([before, dayIn('Pacific/Kiritimati')].includes(own.variables.TODAY), `${own.variables.TODAY} is the day in Kiritimati`);
  assert.deepEqual(own.made, { shown: { TODAY: own.variables.TODAY }, hidden: {} }, 'the run page says the same day');
  // A run on a computer or in the cloud, and a recorder that says no zone: the environment's, as before.
  const earlier = dayIn('Pacific/Pago_Pago');
  for (const browserTimezone of [undefined, null, '', 'not a zone']) {
    const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: steps, browserTimezone });
    assert.ok([earlier, dayIn('Pacific/Pago_Pago')].includes(run.variables.TODAY), `${run.variables.TODAY} is the day in Pago Pago (${JSON.stringify(browserTimezone)})`);
  }
  // The zone is the browser's and nothing else of the run: BROWSER_TIMEZONE stays the environment's.
  assert.equal(own.environmentVariables.BROWSER_TIMEZONE, 'Pacific/Pago_Pago');
});

test('a name with its limits in it is made for the run, once; a customer\'s own value of that name wins, and a remembered one is never made up', async () => {
  const steps = [
    { sequence: 1, action_type: 'navigate', url: 'https://shop.example.com/' },
    { sequence: 2, action_type: 'select', value: '{{RANDOM_NUMBER_1_TO_28}}' },
    { sequence: 3, action_type: 'assert-element-has', value: JSON.stringify({ rules: [{ kind: 'value', op: 'equals', value: '{{RANDOM_NUMBER_1_TO_28}}' }] }) },
    { sequence: 4, action_type: 'fill', value: '{{RANDOM_LETTERS_3}} {{TODAY_MINUS_18_YEARS_AND_1_DAY_DMY}}' },
  ];
  stub({ env: { variables: { BROWSER_TIMEZONE: 'Asia/Kolkata' }, undecryptable: [] } });
  const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: steps });
  assert.match(run.variables.RANDOM_NUMBER_1_TO_28, /^[1-9]\d?$/);
  assert.match(run.variables.RANDOM_LETTERS_3, /^[a-z]{3}$/);
  assert.match(run.variables.TODAY_MINUS_18_YEARS_AND_1_DAY_DMY, /^\d{2}\/\d{2}\/\d{4}$/);
  // The same value where the list is chosen and where it is checked.
  const filled = substituteVariables(run.actions, run.stepVariables);
  assert.equal(filled[1].value, run.variables.RANDOM_NUMBER_1_TO_28); assert.equal(JSON.parse(filled[2].value).rules[0].value, run.variables.RANDOM_NUMBER_1_TO_28);
  // A variable of the same name on the environment, the dataset row or recorded on the test wins.
  for (const [layer, args] of [['environment', { env: { variables: { RANDOM_NUMBER_1_TO_28: 'env' }, undecryptable: [] } }], ['dataset row', { datasetRowId: 'r1', dataset: { RANDOM_NUMBER_1_TO_28: 'row' } }], ['recorded secret', { recorded: { values: { RANDOM_NUMBER_1_TO_28: 'recorded' }, failed: [] } }]]) {
    stub(args);
    const v = (await prepareRun({ environmentId: layer === 'environment' ? 'e1' : null, sessionId: 's1', actions: steps })).variables;
    assert.equal(v.RANDOM_NUMBER_1_TO_28, { environment: 'env', 'dataset row': 'row', 'recorded secret': 'recorded' }[layer], layer);
  }
  // A step that remembers a value under such a name: the run makes none up, the step's own value is used.
  stub();
  const remembered = await prepareRun({ sessionId: 's1', actions: [
    { sequence: 1, action_type: 'navigate', url: 'https://shop.example.com/' },
    { sequence: 2, action_type: 'remember', value: JSON.stringify({ name: 'RANDOM_NUMBER_1_TO_5', from: 'text' }) },
    { sequence: 3, action_type: 'fill', value: '{{RANDOM_NUMBER_1_TO_5}}' },
  ] });
  assert.ok(!('RANDOM_NUMBER_1_TO_5' in remembered.variables), 'a remembered name is not replaced by a made-up value');
  // One that does not fit is no such name: the run is refused as for any name nothing defines.
  await assert.rejects(prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: '{{RANDOM_NUMBER_28_TO_1}}' }] }), (err) => err.code === 'VARIABLES_UNRESOLVED' && err.variables[0].name === 'RANDOM_NUMBER_28_TO_1');
});

// ── What the run page says of the values a run made up (runs.made) ──

test('made: exactly the made-up names the run is sent with, and the very values its steps get', async () => {
  stub({ env: { variables: { UNIQUE_TEXT: 'customer-own', BROWSER_TIMEZONE: 'Asia/Kolkata' }, undecryptable: [], secretKeys: ['UNIQUE_TEXT'] } });
  const steps = [
    { sequence: 1, action_type: 'navigate', url: 'https://shop.example.com/' },
    { sequence: 2, action_type: 'fill', value: '{{UNIQUE_EMAIL}}', locator_value_1: '#email' },
    { sequence: 3, action_type: 'select', value: '{{RANDOM_NUMBER_1_TO_28}}' },
    { sequence: 4, action_type: 'fill', value: '{{UNIQUE_TEXT}}', locator_value_1: '#name' },
    // A name only the code's own way of clicking holds is made but never sent: not "made new" either.
    { sequence: 5, action_type: 'click', value: null, code: { locator: { css: '#go' }, how: { at: '{{RANDOM_NUMBER}}' } } },
  ];
  const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: steps });
  assert.deepEqual(Object.keys(run.made.shown).sort(), ['RANDOM_NUMBER_1_TO_28', 'UNIQUE_EMAIL'], 'an environment\'s own (secret) UNIQUE_TEXT is never "made new"');
  assert.deepEqual(run.made.hidden, {});
  const filled = substituteVariables(run.actions, run.stepVariables);
  assert.equal(run.made.shown.UNIQUE_EMAIL, filled[1].value, 'the value shown is the value typed');
  assert.equal(run.made.shown.RANDOM_NUMBER_1_TO_28, filled[2].value);
  assert.ok(!JSON.stringify(run.made).includes('customer-own'));
  // Nothing made up: nothing kept.
  stub();
  assert.equal((await prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'fill', value: 'Janet' }] })).made, null);
});

test('made: a made-up password is never kept, nor UNIQUE_EMAIL beside it, nor an email made from a secret base', async () => {
  stub({ env: { variables: { UNIQUE_EMAIL_BASE: 'qa@yourcompany.com' }, undecryptable: [], secretKeys: ['UNIQUE_EMAIL_BASE'] } });
  const run = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: [
    { sequence: 1, action_type: 'fill', value: '{{UNIQUE_EMAIL}}', locator_value_1: '#email' },
    { sequence: 2, action_type: 'fill', value: '{{UNIQUE_TEXT}}', input_type: 'password', locator_value_1: '#pw' },
    { sequence: 3, action_type: 'fill', value: '{{TODAY_MINUS_18_YEARS}}', locator_value_1: '#born' },
  ] });
  assert.deepEqual(run.made.hidden, { UNIQUE_TEXT: 'password', UNIQUE_EMAIL: 'base' });
  assert.deepEqual(Object.keys(run.made.shown), ['TODAY_MINUS_18_YEARS']);
  const text = JSON.stringify(run.made);
  assert.ok(!text.includes(run.variables.UNIQUE_TEXT) && !text.includes('yourcompany'), text);
});

test('a made-up name written slightly wrong is told what is wrong, not "has no value"', async () => {
  stub();
  const err = await prepareRun({ sessionId: 's1', actions: [
    { sequence: 1, action_type: 'fill', value: '{{RANDOM_NUMBER_10_TO_1}}' },
    { sequence: 2, action_type: 'api-call', value: JSON.stringify({ method: 'POST', url: 'https://api.test/', body: { day: '{{TODAY_PLUS_1_DAY_AND_1_MONTH}}', who: '{{NEVER_SET}}' } }) },
  ] }).then(() => null, e => e);
  assert.equal(err?.code, 'VARIABLES_UNRESOLVED');
  assert.equal(err.message, 'RANDOM_NUMBER_10_TO_1 (step 1) is written wrong: the first number must be the smaller. '
    + 'TODAY_PLUS_1_DAY_AND_1_MONTH (step 2) is written wrong: the part after AND must be in smaller units, such as …_1_MONTH_AND_1_DAY. '
    + 'The variable NEVER_SET (step 2) has no value for this run. No environment was used: choose an environment that defines a value, add one as a recorded secret on the test, or let an earlier step remember it.');
  assert.deepEqual(err.variables.map(v => v.name), ['RANDOM_NUMBER_10_TO_1', 'TODAY_PLUS_1_DAY_AND_1_MONTH', 'NEVER_SET'], 'the published list of names is as it was');
  assert.equal(unresolvedMessage([{ name: 'RANDOM_LETTERS_65', steps: [3, 4] }]), 'RANDOM_LETTERS_65 (steps 3, 4) is written wrong: it takes 1 to 64 letters.');
});

test('an address that holds a made-up value is judged with the value in it', async () => {
  stub();
  // Without the value it reads as no address at all ("{{…}}x:/y" has no scheme); with it, as one
  // that is no web page.
  const err = await prepareRun({ sessionId: 's1', actions: [{ sequence: 1, action_type: 'navigate', url: 'https://shop.test/' }, { sequence: 2, action_type: 'navigate', url: '{{RANDOM_LETTERS_4}}x:/y' }] }).then(() => null, e => e);
  assert.equal(err?.code, 'ADDRESS_NOT_ALLOWED');
});

test('a step that would open something other than a web page is refused before any computer is sent it, and the refusal shows no value', async () => {
  const saved = { ...deps };
  deps.query = async () => ({ rows: [{ dataset_row_id: null }] });
  deps.resolveSessionSecrets = async () => ({ values: { PASSWORD: 'hunter2:very-secret', WHERE: 'file:///etc/passwd' }, failed: [] });
  try {
    const run = (url) => prepareRun({ sessionId: 's', actions: [{ sequence: 1, action_type: 'navigate', url: 'https://shop.test/' }, { sequence: 2, action_type: 'navigate', url }] });
    for (const url of ['{{PASSWORD}}', '{{WHERE}}', 'file:///etc/passwd', ' FILE:///x', 'view-source:https://x/']) {
      const err = await run(url).then(() => null, e => e);
      assert.equal(err?.code, 'ADDRESS_NOT_ALLOWED', url); assert.equal(err.status, 422); assert.match(err.message, /^Step 2 cannot be opened\. A test opens web pages only/);
      assert.ok(!/hunter2|secret|passwd/.test(err.message), err.message);
    }
    for (const url of ['https://shop.test/a', 'about:blank', 'data:text/html,x']) assert.equal((await run(url)).actions.length, 2, url);
  } finally { Object.assign(deps, saved); }
});

test('prepareRun: an "only if" that decides by a secret of this run is refused, whatever the secret is called', async () => {
  const { unrollBlocks } = await import('../lib/stepBlocks.js');
  const testOf = (left, value) => unrollBlocks([
    { sequence: 1, action_type: 'navigate', url: 'https://shop.test/' },
    { sequence: 2, action_type: 'block-start', value: JSON.stringify({ kind: 'if', when: 'value', left, op: 'equals', value }) },
    { sequence: 3, action_type: 'click', locator_value_1: '#buy' },
    { sequence: 4, action_type: 'block-end' },
  ]).actions;
  // X is a plain name the guess from names lets through: only the environment says it is secret.
  stub({ env: { variables: { X: 'hunter2', PLAN: 'gold' }, secretKeys: ['X'], undecryptable: [] } });
  await assert.rejects(prepareRun({ environmentId: 'e1', sessionId: 's1', actions: testOf('{{X}}', 'h') }),
    (e) => e.code === 'BLOCK_INVALID' && e.status === 422 && /An “Only if” step of this test decides by X, which is kept secret/.test(e.message) && !e.message.includes('hunter2'));
  // Compared WITH a secret is refused too.
  await assert.rejects(prepareRun({ environmentId: 'e1', sessionId: 's1', actions: testOf('{{PLAN}}', '{{X}}') }), (e) => e.code === 'BLOCK_INVALID');
  // A dataset's secret column, and a value the recording typed into a secret field.
  stub({ datasetRowId: 'r1', dataset: { CODE: '1234' }, datasetSecrets: ['CODE'] });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: testOf('{{CODE}}', '1') }), (e) => e.code === 'BLOCK_INVALID');
  stub({ recorded: { values: { WORD: 'abc' }, failed: [] } });
  await assert.rejects(prepareRun({ sessionId: 's1', actions: testOf('{{WORD}}', 'a') }), (e) => e.code === 'BLOCK_INVALID');
  // A setting that is not secret decides as before.
  stub({ env: { variables: { X: 'hunter2', PLAN: 'gold' }, secretKeys: ['X'], undecryptable: [] } });
  const out = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: testOf('{{PLAN}}', 'gold') });
  assert.equal(JSON.parse(out.actions.find(a => a.action_type === 'condition').value).name, 'PLAN');
});

test('prepareRun: a step that is turned off needs no value, and none of its values leave the server', async () => {
  const actions = [
    { sequence: 1, action_type: 'navigate', url: 'https://a.test/' },
    { sequence: 2, action_type: 'fill', value: '{{USERNAME}}', turned_off: true },
    { sequence: 3, action_type: 'fill', value: '{{PASSWORD}}', turned_off: true },
    { sequence: 4, action_type: 'click', value: null },
  ];
  stub();
  const run = await prepareRun({ sessionId: 's1', actions });
  assert.equal(run.actions.length, 4, 'the step stays in the run, which says it was left out');
  // Turned on again, it is asked for as before.
  await assert.rejects(prepareRun({ sessionId: 's1', actions: actions.map(a => ({ ...a, turned_off: a.sequence === 3 })) }), (e) => {
    assert.deepEqual(e.variables, [{ name: 'USERNAME', steps: [2] }]);
    return true;
  });
  const values = { USERNAME: 'jo', PASSWORD: 'pw' };
  assert.deepEqual(scopeVariables(actions, values), {});
  assert.deepEqual(scopeVariables([...actions, { sequence: 5, action_type: 'fill', value: '{{PASSWORD}}' }], values), { PASSWORD: 'pw' });
  // A secret that no longer decrypts does not stop a run that leaves its step out.
  assert.deepEqual(undecryptableInUse(actions, ['PASSWORD']), []);
});

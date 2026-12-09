import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSecretKey, nextSecrecy, refuseInvalidKey, cleanEnvironmentName, webAddressValue } from './environmentService.js';
import { cleanWebAddress } from '../lib/variables.js';
import { mayManageEnvironments, requireEnvironmentManager } from '../routes/environments.js';

test('header and credential variables are secret by default', () => {
  for (const k of ['HEADER_X_QA_BYPASS', 'API_TOKEN', 'DB_PASSWORD', 'STRIPE_SECRET', 'OPENAI_API_KEY', 'APIKEY', 'LOGIN_PWD', 'OTP', 'CARD_NUMBER', 'CVV', 'SSN', 'PIN']) assert.ok(isSecretKey(k), k);
  for (const k of ['BASE_URL', 'USERNAME', 'TOKEN_URL', 'HEADERS_DOC', 'SHIPPING']) assert.ok(!isSecretKey(k), k);
});

test('nextSecrecy: a new variable follows the checkbox, else the guess; a secret never becomes readable again', () => {
  assert.equal(nextSecrecy({ key: 'NOTE', asked: true }), true, 'the checkbox wins over the name');
  assert.equal(nextSecrecy({ key: 'DB_PASSWORD', asked: false }), false, 'unticked on purpose');
  assert.equal(nextSecrecy({ key: 'DB_PASSWORD' }), true, 'not said: guessed from the name');
  assert.equal(nextSecrecy({ key: 'NOTE' }), false);
  // Existing variables keep what they are when nothing is said.
  assert.equal(nextSecrecy({ key: 'NOTE', existing: { is_secret: true } }), true);
  assert.equal(nextSecrecy({ key: 'DB_PASSWORD', existing: { is_secret: false } }), false, 'a later value change does not flip it by the name');
  assert.equal(nextSecrecy({ key: 'NOTE', existing: { is_secret: false }, asked: true }), true, 'made secret later');
  assert.throws(() => nextSecrecy({ key: 'NOTE', existing: { is_secret: true }, asked: false }), (e) => e.code === 'SECRET_IS_PERMANENT' && e.status === 400);
  // Request headers and the proxy are stored encrypted whatever is asked.
  assert.equal(nextSecrecy({ key: 'HEADER_X_QA', asked: false }), true);
  assert.equal(nextSecrecy({ key: 'PROXY_URL', asked: false }), true);
});

test('a new variable name must be valid, and the refusal offers the fix', () => {
  refuseInvalidKey('BASE_URL');
  assert.throws(() => refuseInvalidKey('my-key'), (e) => e.code === 'INVALID_KEY' && e.status === 400 && e.suggestion === 'MY_KEY' && /MY_KEY/.test(e.message));
  assert.throws(() => refuseInvalidKey('---'), (e) => e.code === 'INVALID_KEY' && e.suggestion === null);
  assert.equal(cleanEnvironmentName('  Staging '), 'Staging');
  assert.throws(() => cleanEnvironmentName('   '), (e) => e.code === 'NAME_REQUIRED');
});

test('only an owner or admin (or the system and legacy keys) may change environments; members and keys get 403 with a reason', () => {
  assert.ok(mayManageEnvironments({ type: 'user', role: 'owner' }));
  assert.ok(mayManageEnvironments({ type: 'user', role: 'admin' }));
  assert.ok(mayManageEnvironments({ type: 'legacy', role: 'owner' }));
  assert.ok(mayManageEnvironments({ type: 'system' }));
  assert.ok(!mayManageEnvironments({ type: 'user', role: 'member' }));
  assert.ok(!mayManageEnvironments({ type: 'apikey', kind: 'org', role: 'member' }));
  assert.ok(!mayManageEnvironments({ type: 'apikey', kind: 'ci', role: 'member' }));
  assert.ok(!mayManageEnvironments(undefined));
  let status = 0, body = null, passed = false;
  const res = { status(s) { status = s; return this; }, json(b) { body = b; } };
  requireEnvironmentManager({ auth: { type: 'user', role: 'member' } }, res, () => { passed = true; });
  assert.equal(passed, false);
  assert.equal(status, 403);
  assert.equal(body.code, 'ROLE_REQUIRED');
  assert.match(body.error, /owner or admin/);
  requireEnvironmentManager({ auth: { type: 'user', role: 'admin' } }, res, () => { passed = true; });
  assert.equal(passed, true);
});

test('a website address (BASE_URL) must look like one; one without https:// is completed', () => {
  for (const [typed, stored] of [['https://staging.example.com', 'https://staging.example.com'], [' http://shop.test:8080/base ', 'http://shop.test:8080/base'], ['staging.example.com', 'https://staging.example.com'], ['shop.example.com/eu', 'https://shop.example.com/eu'],
    ['localhost:3000', 'http://localhost:3000'], ['127.0.0.1:8080', 'http://127.0.0.1:8080'], ['https://intranet', 'https://intranet'], ['10.0.0.5:8443', 'https://10.0.0.5:8443']]) assert.equal(cleanWebAddress(typed), stored, typed);
  for (const typed of ['my shop', 'myshop', '', '   ', 'ftp://files.example.com', 'mailto:a@example.com', 'https://', 'https://my shop.com', 'file:///etc/passwd', 'javascript:alert(1)', '{{HOST}}']) assert.equal(cleanWebAddress(typed), null, typed);
  assert.equal(webAddressValue('BASE_URL', 'staging.example.com'), 'https://staging.example.com');
  assert.throws(() => webAddressValue('BASE_URL', 'my shop'), (e) => e.status === 400 && e.code === 'INVALID_WEB_ADDRESS' && e.message === 'Enter a web address, like https://staging.example.com.');
  assert.equal(webAddressValue('BASE_URL', ''), '', 'an empty value means no address');
  assert.equal(webAddressValue('SHOP_NAME', 'my shop'), 'my shop', 'only the website address is checked');
});
test('a name that cannot be used says what is allowed, with an example', () => {
  assert.throws(() => refuseInvalidKey('base url'), (e) => /Use capital letters, digits and _ only, starting with a letter \(for example BASE_URL\)\./.test(e.message));
  assert.throws(() => refuseInvalidKey('---'), (e) => /for example LOGIN_EMAIL\./.test(e.message));
});

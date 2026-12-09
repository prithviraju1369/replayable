import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productionCheck } from './productionCheck.js';

const good = { DATABASE_URL: 'postgresql://app:Z9x-long-password@db.internal:5432/qa', SECRET_ENCRYPTION_KEY: 'a'.repeat(64), AUTH_JWT_SECRET: 'b'.repeat(64), RUNNER_KEY: 'c'.repeat(64),
  DASHBOARD_URL: 'https://app.example.com', ALLOWED_ORIGINS: 'https://app.example.com', TRUST_PROXY: '1', S3_BUCKET: 'evidence', SENTRY_DSN: 'x', RESEND_API_KEY: 're_x', EMAIL_FROM: 'Replayable <no-reply@example.com>', SUPPORT_EMAIL: 'support@qa.example', STAFF_EMAILS: 'owner@qa.example' };

test('a complete production configuration passes with nothing to say', () => {
  const r = productionCheck(good); assert.deepEqual(r.errors, []); assert.deepEqual(r.warnings, []); assert.equal(r.ok, true);
});
test('the local development file is refused, with every reason listed', () => {
  const r = productionCheck({ DATABASE_URL: 'postgresql://qa:qa@localhost:5433/replayable', SECRET_ENCRYPTION_KEY: 'a'.repeat(64), RUNNER_KEY: 'short', DASHBOARD_URL: 'http://localhost:3000', ALLOWED_ORIGINS: 'http://localhost:3000' });
  assert.equal(r.ok, false);
  for (const needle of ['development password', 'AUTH_JWT_SECRET', 'RUNNER_KEY', 'DASHBOARD_URL']) assert.ok(r.errors.some(e => e.includes(needle)), needle);
  for (const needle of ['TRUST_PROXY', 'S3_BUCKET']) assert.ok(r.warnings.some(w => w.includes(needle)), needle);
});
test('invite only needs somebody who can let people in; open is said', () => {
  const { STAFF_EMAILS, ...nobody } = good;
  assert.ok(productionCheck(nobody).errors.some(e => /STAFF_EMAILS/.test(e))); assert.ok(productionCheck({ ...good, ACCESS_MODE: 'opne' }).ok);
  const open = productionCheck({ ...nobody, ACCESS_MODE: 'open' }); assert.ok(open.ok && open.warnings.some(w => /ACCESS_MODE=open/.test(w)));
});
test('shared secrets and a plain-http dashboard are errors', () => {
  assert.ok(productionCheck({ ...good, AUTH_JWT_SECRET: good.SECRET_ENCRYPTION_KEY }).errors.some(e => /differ/.test(e)));
  assert.ok(productionCheck({ ...good, DASHBOARD_URL: 'http://app.example.com' }).errors.some(e => /https/.test(e)));
});

test('mail: required for production unless a closed beta opts out', () => {
  const { RESEND_API_KEY, EMAIL_FROM, ...noMail } = good;
  assert.ok(productionCheck(noMail).errors.some(e => /No mail provider/.test(e)));
  const beta = productionCheck({ ...noMail, EMAIL_VERIFICATION: 'off' });
  assert.equal(beta.ok, true); assert.ok(beta.warnings.some(w => /closed beta/.test(w)));
  assert.ok(productionCheck({ ...good, EMAIL_FROM: 'QA <no-reply@localhost>' }).errors.some(e => /EMAIL_FROM/.test(e)));
  const { SUPPORT_EMAIL, ...noSupport } = good;
  assert.ok(productionCheck(noSupport).warnings.some(w => /SUPPORT_EMAIL/.test(w)));
  assert.ok(productionCheck({ ...noMail, POSTMARK_SERVER_TOKEN: 't', EMAIL_FROM: 'QA <a@b.co>' }).ok);
});

test('one Jira value without the other is a warning, never a reason to stay down', async () => {
  const base = Object.fromEntries(Object.entries(process.env));
  for (const extra of [{ JIRA_CLIENT_ID: 'x' }, { JIRA_CLIENT_SECRET: 'y' }, { JIRA_TEST_SERVER: 'http://127.0.0.1:1' }]) {
    const r = productionCheck({ ...base, NODE_ENV: 'production', ...extra });
    assert.ok(!r.errors.some(e => /JIRA/.test(e)), JSON.stringify(r.errors)); assert.ok(r.warnings.some(w => /JIRA/.test(w)));
  }
});

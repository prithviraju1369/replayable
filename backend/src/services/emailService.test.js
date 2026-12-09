import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailConfig, renderEmail, providerRequest, sendEmail, deps } from './emailService.js';

test('provider and verification mode follow the configuration', () => {
  assert.deepEqual([emailConfig({}).provider, emailConfig({}).verification], ['log', 'optional']);
  assert.deepEqual([emailConfig({ RESEND_API_KEY: 're_x' }).provider, emailConfig({ RESEND_API_KEY: 're_x' }).verification], ['resend', 'required']);
  assert.equal(emailConfig({ POSTMARK_SERVER_TOKEN: 't' }).provider, 'postmark');
  assert.equal(emailConfig({ EMAIL_PROVIDER: 'log', RESEND_API_KEY: 're_x' }).provider, 'log');
  assert.equal(emailConfig({ EMAIL_VERIFICATION: 'required' }).verification, 'required');
  assert.equal(emailConfig({ RESEND_API_KEY: 're_x', EMAIL_VERIFICATION: 'off' }).verification, 'off');
});
test('messages carry the link in text and html, and escape what users typed', () => {
  const cfg = emailConfig({});
  const v = renderEmail('verify', { url: 'https://app.example.com/verify-email?token=abc' }, cfg);
  assert.match(v.subject, /Confirm your email/); assert.ok(v.text.includes('token=abc') && v.html.includes('token=abc'));
  assert.match(v.text, /created a Replayable account/, 'the article follows the product name');
  assert.match(renderEmail('verify', { url: 'https://x/v' }, { ...cfg, productName: 'Acme' }).text, /created an Acme account/);
  const i = renderEmail('invite', { url: 'https://x/invite/t', orgName: '<script>alert(1)</script> Ltd', inviterName: 'Ada & Co', role: 'admin' }, cfg);
  assert.ok(!i.html.includes('<script>alert(1)</script>') && i.html.includes('&lt;script&gt;') && i.html.includes('Ada &amp; Co'));
  assert.match(i.text, /as an admin/);
  assert.match(renderEmail('reset', { url: 'https://x/r' }, cfg).text, /1 hour/);
});
test('provider requests', () => {
  const m = { to: 'a@b.c', subject: 's', text: 't', html: '<p>h</p>' };
  const r = providerRequest(emailConfig({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'QA <no-reply@qa.example>' }), m);
  assert.equal(r.url, 'https://api.resend.com/emails'); assert.equal(r.headers.Authorization, 'Bearer re_x'); assert.deepEqual(r.body.to, ['a@b.c']); assert.equal(r.body.from, 'QA <no-reply@qa.example>');
  const p = providerRequest(emailConfig({ POSTMARK_SERVER_TOKEN: 'tok' }), m);
  assert.equal(p.headers['X-Postmark-Server-Token'], 'tok'); assert.equal(p.body.To, 'a@b.c'); assert.equal(p.body.HtmlBody, '<p>h</p>');
  assert.equal(providerRequest(emailConfig({}), m), null);
});
test('sending never throws; the outbox records the outcome and keeps the body only for the log transport', async () => {
  const rows = []; deps.query = async (_sql, params) => { rows.push(params); return { rows: [] }; };
  deps.fetch = async () => ({ ok: false, status: 422, text: async () => 'domain not verified' });
  const failed = await sendEmail('verify', 'a@b.c', { url: 'https://x/v?token=secret' }, { cfg: emailConfig({ RESEND_API_KEY: 're_x' }) });
  assert.equal(failed.ok, false); assert.match(failed.error, /422.*domain not verified/);
  assert.equal(rows[0][5], 'failed'); assert.equal(rows[0][3], null, 'a real provider: the link is not kept');
  deps.fetch = async () => { throw new Error('network down'); };
  assert.equal((await sendEmail('reset', 'a@b.c', { url: 'u' }, { cfg: emailConfig({ POSTMARK_SERVER_TOKEN: 't' }) })).ok, false);
  deps.fetch = async () => { throw new Error('must not be called'); };
  const logged = await sendEmail('verify', 'a@b.c', { url: 'https://x/v?token=dev' }, { cfg: emailConfig({ NODE_ENV: 'test' }) });
  assert.equal(logged.status, 'logged'); assert.ok(rows.at(-1)[3].includes('token=dev'));
});

test('in production the log transport keeps no link: not in the outbox, not in the log', async () => {
  const prev = process.env.NODE_ENV; const rows = []; const lines = []; const log = console.log; console.log = (l) => lines.push(String(l));
  deps.query = async (_sql, params) => { rows.push(params); return { rows: [] }; };
  try {
    process.env.NODE_ENV = 'production';
    await sendEmail('reset', 'a@example.com', { url: 'https://app.example/reset-password?token=SECRET' }, { cfg: emailConfig({}) });
  } finally { process.env.NODE_ENV = prev; console.log = log; }
  assert.equal(rows.length, 1); assert.equal(rows[0][3], null);
  assert.ok(lines.length === 1 && !lines[0].includes('SECRET'), lines.join('|'));
});

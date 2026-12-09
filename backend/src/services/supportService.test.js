import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createSupportRequest, deps } from './supportService.js';
import { emailConfig, renderEmail, providerRequest, isEmailAddress } from './emailService.js';

let queries; let mails; let outcome;
beforeEach(() => {
  queries = []; mails = []; outcome = { ok: true, status: 'sent' };
  deps.query = async (sql, params) => { queries.push({ sql, params }); if (/INSERT INTO support_requests/.test(sql)) return { rows: [{ id: '11111111-2222-3333-4444-555555555555', created_at: 'now' }] }; if (/FROM organizations/.test(sql)) return { rows: [{ name: 'Northwind', plan: 'pro' }] }; return { rows: [] }; };
  deps.sendEmail = async (kind, to, data, opts) => { mails.push({ kind, to, data, replyTo: opts?.replyTo ?? null }); return outcome; };
});
const real = emailConfig({ RESEND_API_KEY: 're_x', EMAIL_FROM: 'Replayable <no-reply@replayable.example>', SUPPORT_EMAIL: 'team@example.com' });
const input = { orgId: 'o1', accountEmail: 'ada@customer.example', subject: 'Run fails on step 4', message: 'It worked yesterday.', pageUrl: 'https://app/x' };

test('the team is emailed with the customer as the reply address, then the customer gets a note', async () => {
  const r = await createSupportRequest(input, { cfg: real });
  assert.deepEqual([r.notified, r.acknowledged], [true, true]);
  assert.deepEqual(mails.map((m) => [m.kind, m.to, m.replyTo]), [['support-new', 'team@example.com', 'ada@customer.example'], ['support-received', 'ada@customer.example', null]]);
  assert.equal(mails[0].data.orgName, 'Northwind');
  assert.ok(queries.some((q) => /SET notified_at/.test(q.sql)));
});

test('the request is stored and answered even when mail fails; nothing is promised to the customer', async () => {
  outcome = { ok: false, status: 'failed', error: 'resend answered 500' };
  const r = await createSupportRequest(input, { cfg: real });
  assert.ok(r.id); assert.deepEqual([r.notified, r.acknowledged], [false, false]);
  assert.equal(mails.length, 1);
  assert.equal(queries.some((q) => /SET notified_at/.test(q.sql)), false);
  deps.sendEmail = async () => { throw new Error('boom'); };
  assert.ok((await createSupportRequest(input, { cfg: real })).id);
});

test('without a support address or a mail provider nobody is written to', async () => {
  await createSupportRequest(input, { cfg: emailConfig({ RESEND_API_KEY: 're_x' }) });
  assert.equal(mails.length, 0);
  outcome = { ok: true, status: 'logged' };
  const r = await createSupportRequest(input, { cfg: emailConfig({ SUPPORT_EMAIL: 'team@example.com' }) });
  assert.equal(r.notified, false);
  assert.deepEqual(mails.map((m) => m.kind), ['support-new']);
});

test('an address typed by a caller without an account is shown to the team and never written to', async () => {
  const r = await createSupportRequest({ ...input, accountEmail: null, statedEmail: 'victim@elsewhere.example' }, { cfg: real });
  assert.equal(r.acknowledged, false);
  assert.deepEqual(mails.map((m) => [m.kind, m.to, m.replyTo]), [['support-new', 'team@example.com', null]]);
  assert.equal(mails[0].data.fromEmail, 'victim@elsewhere.example');
});

test('the messages: one-line subject, escaped content, reply address passed to the provider', () => {
  const m = renderEmail('support-new', { id: 'abc', fromEmail: 'a@b.co', orgName: 'N <b>', orgPlan: 'free', subject: 'Hello\r\nBcc: x@y.z', message: '<script>1</script>\nline two', pageUrl: 'https://app/p' }, real);
  assert.equal(m.subject, '[Replayable support] Hello Bcc: x@y.z');
  assert.ok(!m.html.includes('<script>') && m.html.includes('&lt;script&gt;') && m.text.includes('line two'));
  assert.match(m.text, /Reply to this email/);
  assert.match(renderEmail('support-received', { id: 'abcdef123456', subject: 's', message: 'm' }, real).text, /Reference abcdef12/);
  const mail = { to: 't@e.co', subject: 's', text: 't', html: 'h' };
  assert.equal(providerRequest(real, { ...mail, replyTo: 'ada@customer.example' }).body.reply_to, 'ada@customer.example');
  assert.equal('reply_to' in providerRequest(real, { ...mail, replyTo: 'x@y.z\r\nBcc: e@v.il' }).body, false);
  assert.equal(providerRequest(emailConfig({ POSTMARK_SERVER_TOKEN: 't' }), { ...mail, replyTo: 'ada@customer.example' }).body.ReplyTo, 'ada@customer.example');
  assert.equal(isEmailAddress('Name <a@b.co>'), false);
  assert.equal(emailConfig({ SUPPORT_EMAIL: 'not an address' }).supportEmail, null);
});

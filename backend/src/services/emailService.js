// Outgoing mail: verification, password reset, invitations. One small transport layer
// with no dependencies: Resend or Postmark over their HTTP APIs, or "log", which sends
// nothing and keeps the message in email_outbox (development, tests, a closed beta
// without a provider). Every attempt is recorded in email_outbox with its outcome.
import { query } from '../db/connection.js';

// One plain address, no display name, nothing that could start a second header.
export const isEmailAddress = (v) => typeof v === 'string' && /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/.test(v.trim()) && v.trim().length <= 254;
// A subject is one line.
const oneLine = (v, max = 160) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

export function emailConfig(env = process.env) {
  const named = String(env.EMAIL_PROVIDER || '').toLowerCase();
  const provider = ['resend', 'postmark', 'log'].includes(named) ? named : (env.RESEND_API_KEY ? 'resend' : env.POSTMARK_SERVER_TOKEN ? 'postmark' : 'log');
  const from = env.EMAIL_FROM || 'Replayable <no-reply@localhost>';
  const dashboardUrl = (env.DASHBOARD_URL || 'http://localhost:3000').replace(/\/$/, '');
  const real = provider !== 'log';
  // Verification is REQUIRED once mail can really be delivered; with the log transport
  // nobody could ever click the link, so it is optional. EMAIL_VERIFICATION=required|off overrides.
  const setting = String(env.EMAIL_VERIFICATION || '').toLowerCase();
  const verification = setting === 'required' ? 'required' : setting === 'off' ? 'off' : (real ? 'required' : 'optional');
  // Where support requests are emailed (services/supportService.js). Any mailbox that exists.
  const supportEmail = isEmailAddress(env.SUPPORT_EMAIL) ? String(env.SUPPORT_EMAIL).trim() : null;
  return { provider, real, from, dashboardUrl, verification, supportEmail, resendKey: env.RESEND_API_KEY || null, postmarkToken: env.POSTMARK_SERVER_TOKEN || null, productName: env.PRODUCT_NAME || 'Replayable' };
}

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Pure: { subject, text, html } for each kind of message.
export function renderEmail(kind, data, cfg = emailConfig()) {
  const p = cfg.productName;
  // "an Replayable account", not "a Replayable account": the first mail every new person gets.
  const aP = `${/^[aeiou]/i.test(p) ? 'an' : 'a'} ${p}`;
  const layout = (heading, lines, button, url, footer) => ({
    text: [heading, '', ...lines, '', `${button}: ${url}`, '', footer].join('\n'),
    html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1f2933;max-width:520px">
<h2 style="font-size:18px;margin:0 0 12px">${esc(heading)}</h2>${lines.map(l => `<p style="margin:0 0 10px">${esc(l)}</p>`).join('')}
<p style="margin:18px 0"><a href="${esc(url)}" style="background:#5b47f2;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:6px;display:inline-block">${esc(button)}</a></p>
<p style="margin:0 0 10px;font-size:13px;color:#52606d">Or open this link: <br><a href="${esc(url)}">${esc(url)}</a></p>
<p style="margin:18px 0 0;font-size:12px;color:#7b8794">${esc(footer)}</p></div>`,
  });
  if (kind === 'verify') return { subject: `Confirm your email for ${p}`, ...layout(`Confirm your email address`, [`Someone, hopefully you, created ${aP} account with this address.`, 'Confirm it to finish setting up your account. The link works for 24 hours.'], 'Confirm email', data.url, `If you did not create an account, ignore this message: nothing happens without the confirmation.`) };
  if (kind === 'reset') return { subject: `Reset your ${p} password`, ...layout('Reset your password', [`We received a request to reset the password of your ${p} account.`, 'The link works for 1 hour and can be used once. Setting a new password signs you out everywhere else.'], 'Choose a new password', data.url, 'If you did not ask for this, ignore this message: your password stays as it is.') };
  if (kind === 'invite') return { subject: `${data.inviterName || 'A colleague'} invited you to ${data.orgName} on ${p}`, ...layout(`Join ${data.orgName} on ${p}`, [`${data.inviterName || 'A colleague'}${data.inviterEmail ? ` (${data.inviterEmail})` : ''} invited you to join the workspace "${data.orgName}" as ${data.role === 'admin' ? 'an admin' : data.role === 'viewer' ? 'a viewer (read-only)' : 'a member'}.`, `The invitation works for ${data.days || 7} days.`], 'Accept invitation', data.url, 'If you were not expecting this, you can ignore the message.') };
  if (kind === 'access-request') return { subject: `${oneLine(data.email, 120)} asks for access to ${p}`, ...layout('Somebody asks for access', [`${oneLine(data.name ? `${data.name} (${data.email})` : data.email, 300)} created an account and waits for your approval.`, 'Until you approve it, the account can do nothing.'], 'Open the admin page', data.url, `You get this because you are an administrator of ${p}.`) };
  if (kind === 'access-granted') return { subject: `Your ${p} account is approved`, ...layout('You are in', [`Your ${p} account was approved. Sign in to record and run your first test.`], `Open ${p}`, data.url, `You get this because you asked for access to ${p}.`) };
  if (kind === 'access-invite') return { subject: `You are invited to ${p}`, ...layout(`You are invited to ${p}`, [`Create your account with this email address and you can start at once: no approval is needed.`], 'Create your account', data.url, `You get this because somebody at ${p} invited this address. If that says nothing to you, ignore it.`) };
  // Messages without a link: what a customer wrote to support, and the note that it arrived.
  const plain = (heading, blocks, footer) => ({
    text: [heading, '', ...blocks.map(([label, value]) => (label ? `${label}:\n${value}` : value)).flatMap((b) => [b, '']), footer].join('\n'),
    html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1f2933;max-width:560px">
<h2 style="font-size:18px;margin:0 0 12px">${esc(heading)}</h2>${blocks.map(([label, value]) => `${label ? `<p style="margin:14px 0 4px;font-size:12px;color:#7b8794;text-transform:uppercase;letter-spacing:.04em">${esc(label)}</p>` : ''}<p style="margin:0 0 10px;white-space:pre-wrap">${esc(value)}</p>`).join('')}
<p style="margin:18px 0 0;font-size:12px;color:#7b8794">${esc(footer)}</p></div>`,
  });
  if (kind === 'support-new') {
    const blocks = [['From', data.fromEmail || 'not known (sent with an API key)'], ['Organization', `${data.orgName || 'unknown'}`], ['Subject', oneLine(data.subject)], ['Message', String(data.message || '')]];
    if (data.pageUrl) blocks.push(['Page', oneLine(data.pageUrl, 500)]);
    return { subject: `[${p} support] ${oneLine(data.subject)}`, ...plain('New support request', blocks, `Request ${data.id}. ${data.fromEmail ? 'Reply to this email to answer the customer directly.' : 'There is no address to reply to.'}`) };
  }
  if (kind === 'support-received') {
    return { subject: `We got your message: ${oneLine(data.subject, 120)}`, ...plain('We got your message', [['', `Thank you for writing to ${p} support. A person will read your message and reply to this email address.`], ['Your message', String(data.message || '')]], `Reference ${String(data.id || '').slice(0, 8)}. You do not need to reply to this email.`) };
  }
  throw new Error(`unknown email kind ${kind}`);
}

// Pure: the HTTP request for a provider. null for the log transport.
// `replyTo`: where an answer goes when it should not go to the sender (a support request is
// answered to the customer who wrote it).
export function providerRequest(cfg, { to, subject, text, html, replyTo = null }) {
  const reply = isEmailAddress(replyTo) ? replyTo.trim() : null;
  if (cfg.provider === 'resend') return { url: 'https://api.resend.com/emails', headers: { Authorization: `Bearer ${cfg.resendKey}`, 'Content-Type': 'application/json' }, body: { from: cfg.from, to: [to], subject, text, html, ...(reply ? { reply_to: reply } : {}) } };
  if (cfg.provider === 'postmark') return { url: 'https://api.postmarkapp.com/email', headers: { 'X-Postmark-Server-Token': cfg.postmarkToken, 'Content-Type': 'application/json', Accept: 'application/json' }, body: { From: cfg.from, To: to, Subject: subject, ...(reply ? { ReplyTo: reply } : {}), TextBody: text, HtmlBody: html, MessageStream: 'outbound' } };
  return null;
}

export const deps = { fetch: (...a) => fetch(...a), query: (...a) => query(...a) };

// Sends one message. Never throws: a provider outage must not break sign-up or an
// invitation (the outbox row says what happened, and the user can ask for it again).
export async function sendEmail(kind, to, data, { cfg = emailConfig(), replyTo = null } = {}) {
  const msg = renderEmail(kind, data, cfg);
  const keepBody = !cfg.real && process.env.NODE_ENV !== 'production';
  let status = cfg.real ? 'sent' : 'logged', error = null, providerId = null;
  const req = providerRequest(cfg, { to, ...msg, replyTo });
  if (req) {
    try {
      const res = await deps.fetch(req.url, { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) });
      if (!res.ok) { status = 'failed'; error = `${cfg.provider} answered ${res.status}: ${(await res.text().catch(() => '')).slice(0, 300)}`; }
      // Its own id for the message: what became of it is asked by that (emailDelivery.js).
      else if (cfg.provider === 'resend') { const j = await Promise.resolve(res.json?.()).catch(() => null); if (typeof j?.id === 'string' && j.id.length <= 80) providerId = j.id; }
    } catch (err) { status = 'failed'; error = String(err.message || err).slice(0, 300); }
  } else if (process.env.NODE_ENV !== 'test') {
    // The link is a credential: it is shown only on a developer's machine.
    console.log(`[email:log] to ${to} — ${msg.subject}${keepBody ? ` — ${data.url || ''}` : ' (not delivered: no mail provider configured)'}`);
  }
  if (error) console.error(`[email] ${kind} to ${to} failed: ${error}`);
  // The link in a message is a credential: only the log transport outside production keeps the body.
  await deps.query(`INSERT INTO email_outbox (to_email, kind, subject, body_text, provider, status, error, provider_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [to, kind, msg.subject, keepBody ? msg.text : null, cfg.provider, status, error, providerId]).catch(err => console.error('[email] outbox write failed:', err.message));
  return { ok: status !== 'failed', status, error };
}

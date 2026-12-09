// Email confirmation, password reset and invitation mail against the live backend with the
// "log" transport (messages are read back from email_outbox), plus the same account
// against a second backend that REQUIRES confirmation (QA_REQUIRED_API, default :5093).
import { api, db, dbRow, testCase, finish, sleep, API } from './suite.mjs';
const REQUIRED = process.env.QA_REQUIRED_API || 'http://localhost:5093';
const stamp = Date.now().toString(36); let n = 0; const addr = (who) => `mail+${who}${stamp}${n++}@example.com`;
const reg = (email, password, extra = {}) => api('POST', '/auth/register', { email, password, name: 'Mail Test', orgName: `Mail test ${stamp} ${n}`, ...extra });
const login = (email, password) => api('POST', '/auth/login', { email, password });
const lastMail = (to, kind) => { const r = dbRow(`select subject, coalesce(body_text,''), status, provider from email_outbox where to_email='${to}' and kind='${kind}' order by created_at desc limit 1`); return r ? { subject: r[0], body: db(`select coalesce(body_text,'') from email_outbox where to_email='${to}' and kind='${kind}' order by created_at desc limit 1`), status: r[2], provider: r[3] } : null; };
const linkIn = (mail) => (mail?.body.match(/https?:\/\/\S+/) || [])[0] || null;
const tokenOf = (mail) => { const l = linkIn(mail); return l ? new URL(l).searchParams.get('token') : null; };
const countMail = (to, kind) => Number(db(`select count(*) from email_outbox where to_email='${to}' and kind='${kind}'`));
const onRequired = (method, path, body, token) => fetch(REQUIRED + '/api' + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async r => ({ http: r.status, data: await r.json().catch(() => ({})) }));

await testCase('E1', 'A new account gets a confirmation link; the link confirms it once', async (t) => {
  const email = addr('new'); const r = await reg(email, 'First-password-1');
  t.check('registered; the response says a confirmation was sent', r.http === 201 && r.data.verificationSent === true && r.data.user.email_verified === false, JSON.stringify(r.data).slice(0, 200));
  const mail = lastMail(email, 'verify'); const link = linkIn(mail);
  t.check('a confirmation message for that address is in the outbox with a /verify-email link', !!mail && /Confirm your email/.test(mail.subject) && /\/verify-email\?token=/.test(link || ''), JSON.stringify(mail).slice(0, 200));
  t.check('the stored token is a hash, not the token in the link', dbRow(`select count(*) from email_tokens where token_hash='${tokenOf(mail)}'`)[0] === '0');
  const bad = await api('POST', '/auth/verify-email', { token: 'not-a-token' }); t.check('a made-up token is refused (410)', bad.http === 410);
  const v = await api('POST', '/auth/verify-email', { token: tokenOf(mail) }); t.check('the link confirms the address', v.http === 200 && v.data.email === email, JSON.stringify(v.data));
  const me = await api('GET', '/auth/me', undefined, r.data.token); t.check('the account now shows as confirmed', me.data.user.email_verified === true);
  const again = await api('POST', '/auth/verify-email', { token: tokenOf(mail) }); t.check('the same link cannot be used twice (410)', again.http === 410);
  const resend = await api('POST', '/auth/verify-email/resend', {}, r.data.token); t.check('asking again when already confirmed sends nothing', resend.data.alreadyVerified === true && countMail(email, 'verify') === 1);
});

await testCase('E2', 'Forgot password: one answer for everyone, a link that works once, old sessions ended', async (t) => {
  const email = addr('reset'); const r = await reg(email, 'Old-password-1'); const oldToken = r.data.token;
  const unknown = await api('POST', '/auth/password/forgot', { email: addr('nobody') }), known = await api('POST', '/auth/password/forgot', { email });
  t.check('the answer does not reveal whether the address has an account', unknown.http === 200 && known.http === 200 && unknown.data.message === known.data.message, JSON.stringify([unknown.data, known.data]));
  t.check('only the real account got a message', countMail(email, 'reset') === 1 && Number(db(`select count(*) from email_outbox where kind='reset' and to_email like 'mail+nobody${stamp}%'`)) === 0);
  const second = await api('POST', '/auth/password/forgot', { email }); t.check('asking again within a minute does not send another', second.http === 200 && countMail(email, 'reset') === 1);
  const token = tokenOf(lastMail(email, 'reset'));
  const short = await api('POST', '/auth/password/reset', { token, password: 'short' }); t.check('a password under 8 characters is refused and does not use up the link', short.http === 400);
  const done = await api('POST', '/auth/password/reset', { token, password: 'New-password-2' }); t.check('the link sets the new password', done.http === 200 && done.data.email === email, JSON.stringify(done.data));
  t.check('the old password no longer signs in', (await login(email, 'Old-password-1')).http === 401);
  await sleep(1100); const fresh = await login(email, 'New-password-2'); t.check('the new one does', fresh.http === 200 && !!fresh.data.token);
  t.check('the session from before the reset is refused', (await api('GET', '/auth/me', undefined, oldToken)).http === 401);
  t.check('the new session works', (await api('GET', '/auth/me', undefined, fresh.data.token)).http === 200);
  t.check('the link cannot be used again (410)', (await api('POST', '/auth/password/reset', { token, password: 'Third-password-3' })).http === 410);
  t.check('using the reset link also confirms the address', (await api('GET', '/auth/me', undefined, fresh.data.token)).data.user.email_verified === true);
});

await testCase('E3', 'Someone registers your address first: you can still take the account, and they lose it', async (t) => {
  const regR = (email, password) => onRequired('POST', '/auth/register', { email, password, name: 'Mail Test', orgName: `Mail test ${stamp} ${n}` });
  const email = addr('victim'); const squat = await regR(email, 'Squatter-password-1'); const squatToken = squat.data.token;
  t.check('the squatter is signed in on the unconfirmed account', (await onRequired('GET', '/auth/me', null, squatToken)).http === 200);
  await sleep(1100);
  const owner = await regR(email, 'Owner-password-1');
  t.check('the real owner can register the same address while it is unconfirmed', owner.http === 201 && owner.data.user.email_verified === false, `${owner.http} ${JSON.stringify(owner.data).slice(0, 160)}`);
  t.check('the squatter\'s session is over', (await onRequired('GET', '/auth/me', null, squatToken)).http === 401);
  t.check('the squatter\'s password no longer signs in', (await onRequired('POST', '/auth/login', { email, password: 'Squatter-password-1' })).http === 401);
  const mails = db(`select body_text from email_outbox where to_email='${email}' and kind='verify' order by created_at`).split('\n').join(' '); const tokens = [...mails.matchAll(/token=([\w-]+)/g)].map(m => m[1]);
  t.check('the squatter\'s confirmation link is dead; the owner\'s works', tokens.length === 2 && (await api('POST', '/auth/verify-email', { token: tokens[0] })).http === 410 && (await api('POST', '/auth/verify-email', { token: tokens[1] })).http === 200, `links=${tokens.length}`);
  const third = await regR(email, 'Third-party-password-1'); t.check('once confirmed, the address cannot be registered again (409)', third.http === 409);
  t.check('and the owner still signs in', (await login(email, 'Owner-password-1')).http === 200);
});

await testCase('E3b', 'An unconfirmed account that is in use can never be taken by registering over it', async (t) => {
  // Confirmation optional (this backend): unconfirmed accounts are real, working accounts.
  const email = addr('inuse'); const first = await reg(email, 'First-owner-password-1');
  const again = await reg(email, 'Attacker-password-1'); t.check('where confirmation is optional, the address is simply taken (409)', again.http === 409, again.http);
  t.check('the first owner\'s session and password still work', (await api('GET', '/auth/me', undefined, first.data.token)).http === 200 && (await login(email, 'First-owner-password-1')).http === 200);
  // The same account, now holding a project, seen by a backend that requires confirmation
  // (as after switching confirmation on for an existing installation).
  const proj = await api('POST', '/projects', { name: 'Kept project' }, first.data.token); t.check('the account has a project', proj.http === 201 || proj.http === 200, proj.http);
  const grab = await onRequired('POST', '/auth/register', { email, password: 'Attacker-password-1', name: 'x' });
  t.check('registering over it is refused there too, because it holds data (409)', grab.http === 409, `${grab.http} ${JSON.stringify(grab.data).slice(0, 100)}`);
  t.check('the attacker\'s password does not sign in; the owner\'s does', (await login(email, 'Attacker-password-1')).http === 401 && (await login(email, 'First-owner-password-1')).http === 200);
});

await testCase('E4', 'Invitations are mailed to the invited person', async (t) => {
  const owner = await reg(addr('inviter'), 'Inviter-password-1');
  const invitee = addr('invitee'); const inv = await api('POST', '/orgs/current/invitations', { email: invitee, role: 'admin' }, owner.data.token);
  const mail = lastMail(invitee, 'invite');
  t.check('an invitation message is in the outbox for the invited address', inv.http === 201 && !!mail && /invited you to/.test(mail.subject), JSON.stringify(mail).slice(0, 160));
  t.check('it names the workspace and the role and carries the accept link', /as an admin/.test(mail.body) && linkIn(mail) === inv.data.acceptUrl, `${linkIn(mail)} vs ${inv.data.acceptUrl}`);
  t.check('with the log transport the response says it was not really emailed', inv.data.emailed === false);
  // The inviter saw this link, so accepting it proves nothing about the mailbox.
  const viaShown = await api('POST', `/auth/invitations/${inv.data.token}/accept`, { password: 'Invitee-password-1', name: 'Invitee' });
  t.check('an account created from a link the inviter saw is NOT confirmed', viaShown.http === 200 && viaShown.data.user.email_verified === false, `${viaShown.http} ${viaShown.data.user?.email_verified}`);
  // Same flow when the link went to the mailbox only (what a real provider's "sent" records).
  const second = addr('invitee'); const inv2 = await api('POST', '/orgs/current/invitations', { email: second, role: 'member' }, owner.data.token);
  db(`update invitations set mailed_only_at = now() where id = '${inv2.data.invitation.id}'`);
  const viaMail = await api('POST', `/auth/invitations/${inv2.data.token}/accept`, { password: 'Invitee-password-2', name: 'Invitee 2' });
  t.check('one whose link only the mailbox received IS confirmed', viaMail.http === 200 && viaMail.data.user.email_verified === true, `${viaMail.http} ${viaMail.data.user?.email_verified}`);
});

await testCase('E5', 'Where confirmation is required, an unconfirmed account can do nothing else', async (t) => {
  const up = await fetch(REQUIRED + '/api/auth/config').then(r => r.json()).catch(() => null);
  if (!t.check('a backend with EMAIL_VERIFICATION=required is running for this check', up?.emailVerification === 'required', JSON.stringify(up))) return;
  const email = addr('gate'); const r = await onRequired('POST', '/auth/register', { email, password: 'Gate-password-1', name: 'Gate' }); const token = r.data.token;
  t.check('registered and signed in', r.http === 201 && !!token);
  t.check('can see who it is', (await onRequired('GET', '/auth/me', null, token)).http === 200);
  for (const [m, p, b] of [['GET', '/projects'], ['POST', '/projects', { name: 'x' }], ['POST', '/orgs/current/api-keys', { name: 'k', kind: 'org' }], ['POST', '/orgs/current/invitations', { email: 'a@b.co', role: 'member' }], ['POST', '/auth/switch-org', {}]]) {
    const x = await onRequired(m, p, b, token); t.check(`${m} ${p} refused with EMAIL_UNVERIFIED`, x.http === 403 && x.data.code === 'EMAIL_UNVERIFIED', `${x.http} ${JSON.stringify(x.data).slice(0, 80)}`);
  }
  const h = await onRequired('POST', '/auth/handoff/start', { client: 'extension' }); const ap = await onRequired('POST', `/auth/handoff/${h.data.code}/approve`, {}, token);
  t.check('cannot connect the extension or desktop app either', ap.http === 403 && ap.data.code === 'EMAIL_UNVERIFIED', `${ap.http} ${JSON.stringify(ap.data).slice(0, 80)}`);
  await sleep(61000 - 60000); // the registration mail was just sent: a resend this soon is throttled
  const rs = await onRequired('POST', '/auth/verify-email/resend', {}, token); t.check('can ask for the link again (throttled inside a minute)', rs.http === 200 && (rs.data.sent || rs.data.throttled), JSON.stringify(rs.data));
  const v = await onRequired('POST', '/auth/verify-email', { token: tokenOf(lastMail(email, 'verify')) }); t.check('confirms through the link', v.http === 200);
  const ok = await onRequired('GET', '/projects', null, token); t.check('and then everything works with the same session', ok.http === 200, ok.http);
});

const failed = finish(); db(`delete from organizations where name like 'Mail test %' or id in (select m.org_id from memberships m join users u on u.id = m.user_id where u.email like 'mail+%@example.com'); delete from users where email like 'mail+%@example.com'; delete from email_outbox where to_email like 'mail+%@example.com'`); process.exit(failed ? 1 : 0);

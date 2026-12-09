// "Wait for an email": the rules by themselves, the step against a mailbox that stands in
// for a real one, and (when a test mail server is named) against a real IMAP server:
//   QA_TEST_MAIL=127.0.0.1 QA_TEST_MAIL_USER=qa@shop.test QA_TEST_MAIL_PASSWORD=… node --test src/engine/emailCheck.test.js
//   (ports: SMTP 3025, IMAP 3143, IMAP over TLS 3993: the greenmail/standalone image's own)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import {
  parseEmailSpec, readMailbox, mailAddressToConnect, textOfHtml, linksOf, readMessage, isWanted, emailWaitWords,
  evaluateEmailRule, emailFailureMessage, rememberFromEmail, mailboxErrorMessage, handleEmail, addressesOfHeaders, linkWordsOf, EMAIL_CLOCK_SLACK_MS,
  EMAIL_SCAN_MAX, RUN_REFUSALS_MAX, RUN_MAILBOXES_MAX,
} from './emailCheck.js';

test('the step as it is written: defaults, limits, and what is refused', () => {
  const spec = parseEmailSpec(JSON.stringify({ mailbox: ' {{MAILBOX}} ', to: ' qa+1@shop.test ', withinSeconds: 9999, remember: [{ name: 'CODE', from: 'body', pattern: '\\d{6}' }, { name: '1BAD', from: 'body' }, { name: 'X', from: 'attachment' }] }));
  assert.deepEqual(spec, { mailbox: '{{MAILBOX}}', to: 'qa+1@shop.test', from: '', subject: '', checks: [], withinSeconds: 300, remember: [{ name: 'CODE', from: 'body', pattern: '\\d{6}', contains: '', says: '' }] });
  assert.equal(parseEmailSpec({ mailbox: 'x' }).withinSeconds, 60);
  assert.throws(() => parseEmailSpec('{'), /its value is not valid JSON/);
  assert.throws(() => parseEmailSpec({}), /has no mailbox: name the variable/);
  assert.throws(() => parseEmailSpec({ mailbox: 'x', checks: [{ kind: 'attachment', op: 'contains', value: 'a' }] }), /a rule this version cannot check/);
  assert.throws(() => parseEmailSpec({ mailbox: 'x', checks: [{ kind: 'body', op: 'soundsLike', value: 'a' }] }), /a rule this version cannot check/);
});

test('a mailbox\'s address: the user is usually an email address, and the last @ ends it', () => {
  assert.deepEqual(readMailbox('imaps://qa@shop.com:app pass word@imap.gmail.com'), { host: 'imap.gmail.com', port: 993, user: 'qa@shop.com', password: 'app pass word', rawPassword: 'app pass word', folder: 'INBOX', tls: 'on', verify: true, shown: 'qa@shop.com at imap.gmail.com' });
  assert.deepEqual(readMailbox('imap://qa%40shop.com:p%40ss%3Aword@mail.shop.com:1143/Tests?tls=noverify'), { host: 'mail.shop.com', port: 1143, user: 'qa@shop.com', password: 'p@ss:word', rawPassword: 'p%40ss%3Aword', folder: 'Tests', tls: 'starttls', verify: false, shown: 'qa@shop.com at mail.shop.com:1143, folder Tests' });
  const plain = readMailbox('imap://qa:pw@127.0.0.1:3143?tls=off');
  assert.deepEqual([plain.tls, plain.verify, plain.port, plain.host], ['off', false, 3143, '127.0.0.1']);
  assert.equal(readMailbox('imaps://u:p@[2001:db8::1]:993').host, '2001:db8::1');
  // A password with an @ and a colon in it, written as it is.
  assert.deepEqual([readMailbox('imaps://qa@shop.com:a:b@c@imap.shop.com').user, readMailbox('imaps://qa@shop.com:a:b@c@imap.shop.com').password], ['qa@shop.com', 'a:b@c']);
  assert.throws(() => readMailbox('qa@shop.com'), /is not one: it looks like imaps:\/\/user:password@imap\.example\.com/);
  assert.throws(() => readMailbox('pop3://qa:pw@mail.shop.com'), /of the kind “pop3” cannot be read/);
  assert.throws(() => readMailbox('imaps://imap.shop.com'), /names no user/);
  assert.throws(() => readMailbox('imaps://qa:pw@'), /names no mail server/);
  // What is shown never holds the password.
  assert.equal(JSON.stringify(readMailbox('imaps://qa@shop.com:hunter22@imap.shop.com').shown).includes('hunter22'), false);
});

test('from the cloud: a password, a mail port, encryption, and a public address that is the one connected to', async () => {
  const guard = { guard: true, lookup: async () => [{ address: '93.184.216.34' }] };
  const ok = readMailbox('imaps://qa@shop.com:pw@imap.shop.com');
  assert.equal(await mailAddressToConnect(ok, guard), '93.184.216.34');
  assert.equal(await mailAddressToConnect(readMailbox('imap://qa:pw@127.0.0.1:3143?tls=off'), { guard: false }), '127.0.0.1', 'a computer reads what it reaches');
  await assert.rejects(mailAddressToConnect(readMailbox('imaps://qa@imap.shop.com'), guard), /has no password\. A run in the cloud only reads a mailbox that has one/);
  await assert.rejects(mailAddressToConnect(readMailbox('imap://qa:pw@imap.shop.com?tls=off'), guard), /only reads a mailbox over an encrypted connection/);
  await assert.rejects(mailAddressToConnect(readMailbox('imaps://qa:pw@imap.shop.com:6379'), guard), /Port 6379 is not a mail port/);
  for (const host of ['127.0.0.1', '10.0.0.8', '169.254.169.254', '[::1]', '[::ffff:127.0.0.1]', 'localhost', 'mail.internal', '0x7f.1', '2130706433']) {
    await assert.rejects(mailAddressToConnect(readMailbox(`imaps://qa:pw@${host}`), guard), /private or local address|is a local name|is not a host name/, host);
  }
  await assert.rejects(mailAddressToConnect(ok, { guard: true, lookup: async () => [{ address: '93.184.216.34' }, { address: '10.0.0.5' }] }), /resolves to 10\.0\.0\.5, a private or local address/);
  await assert.rejects(mailAddressToConnect(ok, { guard: true, lookup: async () => { throw new Error('ENOTFOUND'); } }), /^Error: The mail server imap\.shop\.com could not be found$/);
});

test('a message, read: its text when it has only HTML, and its links in a reader\'s order', async () => {
  assert.equal(textOfHtml('<head><style>p{color:red}</style></head><p>Hello&nbsp;Ana,</p><div>your code is <b>482913</b> &amp; it lasts 10&#39;</div><script>x()</script>'), 'Hello Ana, your code is 482913 & it lasts 10\'');
  assert.deepEqual(linksOf({ html: '<a class="b" href="https://shop.test/verify?t=1&amp;u=2">Confirm</a> <a href=\'http://shop.test/help\'>Help</a> <a href="mailto:a@b.c">Mail</a> <a href="javascript:alert(1)">x</a>', text: 'Or open https://shop.test/verify?t=1&u=2. See also (https://shop.test/terms).' }),
    ['https://shop.test/verify?t=1&u=2', 'http://shop.test/help', 'https://shop.test/terms']);
  const both = await readMessage(Buffer.from(['From: Linen Shop <no-reply@shop.test>', 'To: qa+1@shop.test', 'Subject: =?UTF-8?B?WW91ciBjb2RlIOKckw==?=', 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="b1"', '', '--b1', 'Content-Type: text/plain; charset=utf-8', '', 'Your code is 482913', '--b1', 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: quoted-printable', '', '<p>Your code is <b>482913</b>. <a href=3D"https://shop.test/v?t=3Dabc">Confirm</a></p>', '--b1--', ''].join('\r\n')));
  assert.deepEqual([both.subject, both.from, both.text.trim(), both.links], ['Your code ✓', 'Linen Shop no-reply@shop.test', 'Your code is 482913', ['https://shop.test/v?t=abc']]);
  const htmlOnly = await readMessage(Buffer.from(['From: a@shop.test', 'Subject: Reset', 'Content-Type: text/html; charset=utf-8', '', '<p>Reset your password: <a href="https://shop.test/reset/9f">here</a></p>'].join('\r\n')));
  assert.match(htmlOnly.text, /Reset your password/);
  assert.deepEqual(htmlOnly.links, ['https://shop.test/reset/9f']);
});

const listed = (over = {}) => ({ uid: 1, subject: 'Your code for Linen Shop', from: 'Linen Shop no-reply@shop.test', fromAddress: 'no-reply@shop.test', to: ['qa+k3@shop.test'], receivedAt: 1000, ...over });
const message = { subject: 'Your code for Linen Shop', from: 'Linen Shop no-reply@shop.test', text: 'Hello Ana,\nyour code is 482913.\nIt lasts ten minutes.', html: '', links: ['https://shop.test/help', 'https://shop.test/verify?t=abc'] };

test('which email is the one, what is judged, and what is remembered', () => {
  const spec = parseEmailSpec({ mailbox: 'x', to: 'QA+K3@shop.test', from: 'no-reply@', subject: 'your code' });
  assert.equal(isWanted(spec, listed()), true);
  assert.equal(isWanted(spec, listed({ to: ['qa+zz@shop.test'] })), false, 'another run\'s address');
  assert.equal(isWanted(spec, listed({ subject: 'Welcome' })), false);
  assert.equal(isWanted(spec, listed({ from: 'Billing', fromAddress: 'billing@shop.test' })), false);
  assert.equal(isWanted(parseEmailSpec({ mailbox: 'x' }), listed({ to: [] })), true, 'no filter: any email since the run started');
  assert.equal(emailWaitWords(spec), 'an email to QA+K3@shop.test from no-reply@ with “your code” in its subject');
  assert.equal(emailWaitWords(parseEmailSpec({ mailbox: 'x' })), 'an email');

  const held = evaluateEmailRule({ kind: 'body', op: 'contains', value: 'your code is 482913. It lasts' }, message);
  assert.deepEqual([held.passed, held.words], [true, 'its text contains “your code is 482913. It lasts”'], 'a line break in the email is a space to a rule');
  const wrong = [evaluateEmailRule({ kind: 'body', op: 'contains', value: 'Welcome' }, message), evaluateEmailRule({ kind: 'subject', op: 'equals', value: 'Welcome' }, message)];
  assert.equal(emailFailureMessage(wrong), 'The email: its text should contain “Welcome” (its text is not shown here); its subject should be “Welcome” (it is “Your code for Linen Shop”)');
  assert.equal(JSON.stringify(wrong).includes('482913'), false, 'the text of an email, with its code, is never repeated in a result');

  const keep = (remember) => rememberFromEmail(parseEmailSpec({ mailbox: 'x', remember }), message);
  assert.deepEqual(keep([{ name: 'CODE', from: 'body', pattern: '\\b\\d{6}\\b' }, { name: 'WHO', from: 'body', pattern: 'Hello (\\w+)' }, { name: 'LINK', from: 'link', contains: '/VERIFY' }, { name: 'FIRST', from: 'link' }, { name: 'SHOP', from: 'subject', pattern: 'for (.+)$' }]),
    { CODE: '482913', WHO: 'Ana', LINK: 'https://shop.test/verify?t=abc', FIRST: 'https://shop.test/help', SHOP: 'Linen Shop' });
  assert.throws(() => keep([{ name: 'CODE', from: 'body', pattern: '\\b\\d{9}\\b' }]), /^Error: Nothing to remember as CODE: nothing in the email's text fits the pattern \\b\\d\{9\}\\b$/);
  assert.throws(() => keep([{ name: 'LINK', from: 'link', contains: '/reset' }]), /Nothing to remember as LINK: the email has no link with “\/reset” in its address \(it has 2\)/);
  assert.throws(() => keep([{ name: 'X', from: 'body', pattern: '(' }]), /Nothing to remember as X: the pattern is not valid/);
});

test('a link is chosen by the words a person reads and clicks, not by knowing its address', () => {
  const html = '<p>Hello,</p><a href="https://shop.test/help">Help</a> <a class="btn" href="https://shop.test/c/9f3a?u=1&amp;t=x"><span>Confirm <b>your address</b></span></a> <a href="https://shop.test/unsubscribe">Stop these emails</a> <a href="mailto:a@b.c">Write to us</a>';
  assert.deepEqual(linkWordsOf(html), [{ url: 'https://shop.test/help', says: 'Help' }, { url: 'https://shop.test/c/9f3a?u=1&t=x', says: 'Confirm your address' }, { url: 'https://shop.test/unsubscribe', says: 'Stop these emails' }]);
  const mail = { subject: 's', from: 'f', text: 't', html, links: ['https://shop.test/help', 'https://shop.test/c/9f3a?u=1&t=x', 'https://shop.test/unsubscribe'], linkWords: linkWordsOf(html) };
  const keep = (remember) => rememberFromEmail(parseEmailSpec({ mailbox: 'x', remember }), mail);
  assert.deepEqual(keep([{ name: 'LINK', from: 'link', says: 'confirm your' }]), { LINK: 'https://shop.test/c/9f3a?u=1&t=x' });
  assert.deepEqual(keep([{ name: 'LINK', from: 'link', says: 'e', contains: 'unsubscribe' }]), { LINK: 'https://shop.test/unsubscribe' }, 'words of the address narrow it further');
  assert.throws(() => keep([{ name: 'LINK', from: 'link', says: 'Reset your password' }]), /^Error: Nothing to remember as LINK: the email has no link that says “Reset your password” \(its links say “Help”, “Confirm your address”, “Stop these emails”\)$/);
  // A link whose tag never closes, or thousands of them: read in one pass and bounded.
  assert.equal(linkWordsOf('<a href="https://a.test/x">Open'.repeat(3)).length, 3);
  const t = Date.now();
  linkWordsOf('<a href="https://a.test/x">'.repeat(20000));
  assert.equal(Date.now() - t < 1500, true);
});

test('what went wrong with the mailbox is said in words, and never with the password', () => {
  const conn = readMailbox('imaps://qa@shop.com:hunter22@imap.shop.com');
  assert.match(mailboxErrorMessage({ authenticationFailed: true, responseText: 'Invalid credentials' }, conn), /refused the user name or password\. Many providers want an app password here/);
  assert.equal(mailboxErrorMessage({ code: 'ECONNREFUSED' }, conn), 'The mail server (qa@shop.com at imap.shop.com) refused the connection');
  assert.match(mailboxErrorMessage(new Error('self-signed certificate'), conn), /certificate \(qa@shop\.com at imap\.shop\.com\) could not be checked.*Add \?tls=noverify/);
  assert.match(mailboxErrorMessage(Object.assign(new Error('no folder “Tests”'), { noFolder: true }), conn), /^The mailbox \(qa@shop\.com at imap\.shop\.com\) has no folder “Tests”$/);
});

// A mailbox that stands in for a real one: `arrivals` are messages with the time they arrive.
function fakeBox(arrivals, clock) {
  const calls = { recent: 0, read: [], closed: 0 };
  return { calls, opener: async () => ({
    async recent(since) { calls.recent++; return arrivals.filter(m => m.receivedAt <= clock.now && m.receivedAt >= since).sort((a, b) => b.receivedAt - a.receivedAt); },
    async read(uid) { calls.read.push(uid); return arrivals.find(m => m.uid === uid).source; },
    async close() { calls.closed++; },
  }) };
}
const source = (subject, body, to = 'qa+k3@shop.test') => Buffer.from([`From: Linen Shop <no-reply@shop.test>`, `To: ${to}`, `Subject: ${subject}`, 'Content-Type: text/plain; charset=utf-8', '', body].join('\r\n'));
const stepOf = (over = {}) => ({ value: JSON.stringify({ mailbox: 'imap://qa@shop.test:hunter22@127.0.0.1:3143?tls=off', to: 'qa+k3@shop.test', subject: 'Your code', withinSeconds: 10, remember: [{ name: 'CODE', from: 'body', pattern: '\\b\\d{6}\\b' }], ...over }) });

test('the step waits for its own email: one from before the run, and one to another run\'s address, are never the answer', async () => {
  const clock = { now: 100000 };
  const box = fakeBox([
    { ...listed({ uid: 1, receivedAt: 100000 - EMAIL_CLOCK_SLACK_MS - 1 }), source: source('Your code', 'An old code: 111111') },
    { ...listed({ uid: 2, to: ['qa+zz@shop.test'], receivedAt: 100500 }), source: source('Your code', 'Another run: 222222', 'qa+zz@shop.test') },
    { ...listed({ uid: 3, receivedAt: 103000 }), source: source('Your code', 'This run: 482913') },
  ], clock);
  // Time passes only while the step waits between two looks.
  const out = await handleEmail(null, stepOf(), { runStartedAt: 100000, mailOptions: { guard: false }, mailOpener: box.opener, now: () => { clock.now += 700; return clock.now; }, pollMs: 1 });
  assert.deepEqual(out.remembered, { CODE: '482913' });
  assert.deepEqual(box.calls.read, [3], 'only the one email is read');
  assert.equal(box.calls.closed, 1);
  assert.deepEqual([out.visualComparison.arrived, out.visualComparison.subject, out.visualComparison.rememberedNames, out.visualComparison.mailbox], [true, 'Your code for Linen Shop', ['CODE'], 'qa@shop.test at 127.0.0.1:3143']);
  assert.equal(JSON.stringify(out.visualComparison).includes('482913'), false, 'the result holds the name of what was remembered, not the code');
});

test('nothing arrives: the step says what it waited for and what did arrive; a rule that does not hold and a mailbox that refuses fail in words', async () => {
  const clock = { now: 100000 };
  const tick = () => { clock.now += 2000; return clock.now; };
  const other = fakeBox([{ ...listed({ uid: 2, subject: 'Welcome to Linen Shop', receivedAt: 100500 }), source: source('Welcome', 'hi') }], clock);
  await assert.rejects(handleEmail(null, stepOf(), { runStartedAt: 100000, mailOptions: { guard: false }, mailOpener: other.opener, now: tick, pollMs: 1 }), (err) => {
    assert.equal(err.message, 'No email arrived within 10 seconds: the step waited for an email to qa+k3@shop.test with “Your code” in its subject. 1 other email arrived since the run started: “Welcome to Linen Shop” to qa+k3@shop.test.');
    assert.deepEqual([err.details.kind, err.details.arrived, err.details.others], ['email', false, 1]);
    return true;
  });
  assert.equal(other.calls.closed, 1, 'the mailbox is closed when the step fails too');
  clock.now = 100000;
  const none = fakeBox([], clock);
  await assert.rejects(handleEmail(null, stepOf(), { runStartedAt: 100000, mailOptions: { guard: false }, mailOpener: none.opener, now: tick, pollMs: 1 }), /No email at all arrived in that mailbox since the run started\.$/);

  clock.now = 100000;
  const arrived = fakeBox([{ ...listed({ uid: 3, receivedAt: 100100 }), source: source('Your code', 'Your code is 482913') }], clock);
  await assert.rejects(handleEmail(null, stepOf({ checks: [{ kind: 'body', op: 'contains', value: 'Welcome, Ana' }] }), { runStartedAt: 100000, mailOptions: { guard: false }, mailOpener: arrived.opener, now: tick, pollMs: 1 }), (err) => {
    assert.equal(err.message, 'The email: its text should contain “Welcome, Ana” (its text is not shown here)');
    assert.deepEqual([err.details.arrived, err.details.results[0].passed], [true, false]);
    return true;
  });
  // A mailbox that refuses, with a server that repeats the password in what it says.
  await assert.rejects(handleEmail(null, stepOf(), { runStartedAt: 100000, mailOptions: { guard: false }, mailOpener: async () => { throw Object.assign(new Error('LOGIN qa@shop.test hunter22 failed'), { authenticationFailed: true, responseText: 'LOGIN qa@shop.test hunter22 failed' }); } }), (err) => {
    assert.match(err.message, /refused the user name or password/);
    assert.equal(err.message.includes('hunter22'), false);
    return true;
  });
  await assert.rejects(handleEmail(null, stepOf(), { runStartedAt: 100000, mailOptions: { guard: false }, mailOpener: async () => { throw new Error('Unexpected close while sending hunter22'); } }), (err) => err.message.includes('«password»') && !err.message.includes('hunter22'));
  await assert.rejects(handleEmail(null, stepOf({ mailbox: 'imap://qa:p%40ss%3Aword@127.0.0.1:3143?tls=off' }), { runStartedAt: 100000, mailOptions: { guard: false }, mailOpener: async () => { throw new Error('bad login p%40ss%3Aword / p@ss:word'); } }), (err) => !err.message.includes('p@ss:word') && !err.message.includes('p%40ss%3Aword'));
  // From the cloud, a mailbox on this computer is not read at all.
  await assert.rejects(handleEmail(null, stepOf(), { runStartedAt: 100000, mailOptions: { guard: true }, mailOpener: async () => { throw new Error('must not be opened'); } }), /only reads a mailbox over an encrypted connection/);
});

test('text made to be slow is read in one pass: long header lines, tags that never close, links by the thousand', () => {
  const timed = (fn) => { const t = Date.now(); const out = fn(); return [out, Date.now() - t]; };
  // A delivery header with tens of thousands of @ signs (a pattern looking for one address went quadratic on it).
  const [none, t1] = timed(() => addressesOfHeaders(`Delivered-To: ${'@'.repeat(30000)}<\r\nX-Original-To: <qa+k3@shop.test>\r\nEnvelope-To: two words@shop.test`));
  assert.deepEqual(none, ['qa+k3@shop.test']);
  const hostile = ['<style '.repeat(60000), '<'.repeat(400000), '<a '.repeat(120000), '<script>'.repeat(50000), `<a href="${'x'.repeat(300000)}`, '&'.repeat(300000), '&#'.repeat(150000)];
  const [, t2] = timed(() => hostile.map(h => [textOfHtml(h), linksOf({ html: h, text: h })]));
  assert.equal(t1 < 500 && t2 < 2000, true, `read in one pass (${t1} ms, ${t2} ms)`);
  // Only so much of a message is looked through, and what is found is bounded.
  const many = Array.from({ length: 5000 }, (_, i) => `<a href="https://shop.test/l/${i}">l</a>`).join('');
  assert.equal(linksOf({ html: many }).length, 200);
  assert.equal(textOfHtml(`<p>start</p>${'<p>x</p>'.repeat(EMAIL_SCAN_MAX)}<p>the end</p>`).includes('the end'), false);
  // And ordinary HTML still reads as before.
  assert.equal(textOfHtml('<HEAD><title>t</title></HEAD><p>One</p><p>Two <b>bold</b><br>Three</p><script>var a = "<p>no</p>";</script> Four <unclosed'), 'One Two bold Three Four');
  assert.deepEqual(linksOf({ html: '<A CLASS=x HREF=https://shop.test/a>a</A><a data-href="https://shop.test/no" href = \'https://shop.test/b\'>b</a><a nohref="https://shop.test/no2">c</a>' }), ['https://shop.test/a', 'https://shop.test/b']);
});

test('a run is not a way to try passwords: a mailbox that refused twice ends it, and a run reads a few mailboxes', async () => {
  const refuse = async () => { throw Object.assign(new Error('Invalid credentials'), { authenticationFailed: true }); };
  const mailRun = { boxes: new Set(), refusals: 0, opens: 0 };
  let opened = 0;
  const opener = async (...a) => { opened++; return refuse(...a); };
  for (let i = 0; i < RUN_REFUSALS_MAX; i++) await assert.rejects(handleEmail(null, stepOf(), { mailRun, mailOptions: { guard: false }, mailOpener: opener }), /refused the user name or password/);
  await assert.rejects(handleEmail(null, stepOf(), { mailRun, mailOptions: { guard: false }, mailOpener: opener }), /refused the user name or password twice in this run, so no mailbox is asked again in it/);
  assert.equal(opened, RUN_REFUSALS_MAX, 'the third step did not connect at all');
  const wide = { boxes: new Set(), refusals: 0, opens: 0 };
  const empty = async () => ({ recent: async () => [], read: async () => Buffer.alloc(0), close: async () => {} });
  let t = 0;
  for (let i = 0; i < RUN_MAILBOXES_MAX; i++) await assert.rejects(handleEmail(null, stepOf({ mailbox: `imap://qa${i}:hunter22@127.0.0.1:3143?tls=off`, withinSeconds: 1 }), { mailRun: wide, mailOptions: { guard: false }, mailOpener: empty, now: () => (t += 600), pollMs: 1 }), /No email at all arrived/);
  await assert.rejects(handleEmail(null, stepOf({ mailbox: 'imap://another:hunter22@127.0.0.1:3143?tls=off' }), { mailRun: wide, mailOptions: { guard: false }, mailOpener: empty }), /already read 5 different mailboxes/);
  await assert.rejects(handleEmail(null, stepOf({ mailbox: 'imap://qa0:hunter22@127.0.0.1:3143?tls=off', withinSeconds: 1 }), { mailRun: wide, mailOptions: { guard: false }, mailOpener: empty, now: () => (t += 600), pollMs: 1 }), /No email at all arrived/, 'a mailbox the run already read is read again');
});

test('a mail server that never finishes does not hold the run: the step ends after its wait and a grace, and when the run is stopped; the connection is ended at once', async () => {
  let ended = 0;
  // Opens, then never answers a question.
  const stuck = async (_conn, _address, { onClient }) => { onClient(() => { ended++; }); return { recent: () => new Promise(() => {}), read: async () => Buffer.alloc(0), close: () => new Promise(() => {}) }; };
  const t0 = Date.now();
  await assert.rejects(handleEmail(null, stepOf({ withinSeconds: 1 }), { mailOptions: { guard: false }, mailOpener: stuck, graceMs: 300 }), /^Error: The mail server \(qa@shop\.test at 127\.0\.0\.1:3143\) did not answer in time$/);
  assert.equal(Date.now() - t0 < 5000 && ended === 1, true, `ended after ${Date.now() - t0} ms, the connection ended at once`);
  // Never even opens (a login that never comes back).
  const neverOpens = async (_c, _a, { onClient }) => { onClient(() => { ended++; }); return new Promise(() => {}); };
  await assert.rejects(handleEmail(null, stepOf({ withinSeconds: 1 }), { mailOptions: { guard: false }, mailOpener: neverOpens, graceMs: 200 }), /did not answer in time/);
  assert.equal(ended, 2);
  // The run is stopped while the step waits.
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 150);
  await assert.rejects(handleEmail(null, stepOf({ withinSeconds: 60 }), { mailOptions: { guard: false }, mailOpener: stuck, signal: stop.signal }), /The run was stopped while this step waited for an email/);
  assert.equal(ended, 3);
});

// ── A real IMAP server, when one is named ──
const HOST = process.env.QA_TEST_MAIL, USER = process.env.QA_TEST_MAIL_USER, PASS = process.env.QA_TEST_MAIL_PASSWORD;
function smtp({ rcpt, data }) {
  return new Promise((resolve, reject) => {
    const s = net.connect(Number(process.env.QA_TEST_SMTP_PORT || 3025), HOST);
    const lines = ['HELO test', 'MAIL FROM:<no-reply@shop.test>', `RCPT TO:<${rcpt}>`, 'DATA', `${data.replace(/\r?\n/g, '\r\n')}\r\n.`, 'QUIT'];
    let i = 0, buf = '';
    s.on('data', (d) => { buf += d; if (!/\r\n$/.test(buf)) return; const code = Number(buf.slice(0, 3)); buf = ''; if (code >= 400) { s.destroy(); reject(new Error(`SMTP ${code}`)); return; } if (i < lines.length) s.write(`${lines[i++]}\r\n`); else { s.end(); resolve(); } });
    s.on('error', reject);
  });
}
test('against a real mail server: an email sent after the run started is found, read without being marked, and its code and link kept', { skip: !(HOST && USER && PASS) && 'no test mail server named (QA_TEST_MAIL, QA_TEST_MAIL_USER, QA_TEST_MAIL_PASSWORD)' }, async () => {
  const unique = `qa+${Math.random().toString(36).slice(2, 8)}@shop.test`;
  const mailbox = `imap://${USER}:${PASS}@${HOST}:3143?tls=off`;
  const runStartedAt = Date.now();
  // The envelope's recipient is the mailbox; the To line keeps the address the form was given,
  // as a mail server leaves it when it delivers you+anything@ to you@.
  setTimeout(() => smtp({ rcpt: USER, data: `From: Linen Shop <no-reply@shop.test>\nTo: ${unique}\nSubject: Your code for Linen Shop\nMIME-Version: 1.0\nContent-Type: text/html; charset=utf-8\n\n<p>Your code is <b>482913</b>. <a href="http://shop.test/verify?t=abc&amp;u=1">Confirm</a></p>` }).catch(() => {}), 1200);
  const spec = { mailbox, to: unique, subject: 'Your code', withinSeconds: 20, checks: [{ kind: 'from', op: 'contains', value: 'no-reply@shop.test' }, { kind: 'body', op: 'contains', value: 'Your code is' }], remember: [{ name: 'CODE', from: 'body', pattern: '\\b\\d{6}\\b' }, { name: 'LINK', from: 'link', contains: '/verify' }] };
  const out = await handleEmail(null, { value: JSON.stringify(spec) }, { runStartedAt, mailOptions: { guard: false }, pollMs: 400 });
  assert.deepEqual(out.remembered, { CODE: '482913', LINK: 'http://shop.test/verify?t=abc&u=1' });
  assert.equal(out.visualComparison.waitedMs >= 1000, true, 'it waited for the email to arrive');
  // Read again: still there and still unread (the mailbox was opened read only).
  const { ImapFlow } = await import('imapflow');
  const c = new ImapFlow({ host: HOST, port: 3143, secure: false, doSTARTTLS: false, auth: { user: USER, pass: PASS }, logger: false });
  await c.connect(); await c.mailboxOpen('INBOX', { readOnly: true });
  const unread = await c.search({ seen: false, to: unique }, { uid: true });
  await c.logout();
  assert.equal(unread.length, 1, 'the email the step read is still marked unread');
  // An email from before "the run started" is not the answer, even to the same address.
  await assert.rejects(handleEmail(null, { value: JSON.stringify({ ...spec, withinSeconds: 2 }) }, { runStartedAt: Date.now() + 60000, mailOptions: { guard: false }, pollMs: 400 }), /^Error: No email arrived within 2 seconds/);
  // The same mailbox over TLS, its certificate (the test server's own) not checked; checked, it is refused in words.
  const tls = await handleEmail(null, { value: JSON.stringify({ ...spec, mailbox: `imaps://${USER}:${PASS}@${HOST}:3993?tls=noverify` }) }, { runStartedAt, mailOptions: { guard: false }, pollMs: 400 });
  assert.equal(tls.remembered.CODE, '482913');
  await assert.rejects(handleEmail(null, { value: JSON.stringify({ ...spec, mailbox: `imaps://${USER}:${PASS}@${HOST}:3993` }) }, { runStartedAt, mailOptions: { guard: false } }), /certificate .* could not be checked.*tls=noverify|could not be read/);
  // A wrong password, a folder that is not there, a port nothing listens on.
  await assert.rejects(handleEmail(null, { value: JSON.stringify({ ...spec, mailbox: `imap://${USER}:not-the-password@${HOST}:3143?tls=off` }) }, { runStartedAt, mailOptions: { guard: false } }), (err) => /refused the user name or password/.test(err.message) && !err.message.includes('not-the-password'));
  await assert.rejects(handleEmail(null, { value: JSON.stringify({ ...spec, mailbox: `imap://${USER}:${PASS}@${HOST}:3143/NoSuchFolder?tls=off` }) }, { runStartedAt, mailOptions: { guard: false } }), /has no folder “NoSuchFolder”/);
  await assert.rejects(handleEmail(null, { value: JSON.stringify({ ...spec, mailbox: `imap://${USER}:${PASS}@${HOST}:3199?tls=off` }) }, { runStartedAt, mailOptions: { guard: false } }), /refused the connection/);
});

// "Wait for an email" (`email` step). The test signs up, asks for a code or a password link, and then needs
// the email the application sent: this step reads it from a mailbox the CUSTOMER owns (over
// IMAP), checks what it says, and keeps a code or a link from it for the steps after.
// Added on the test page.
//
// Spec (JSON in action.value):
//   { mailbox: '{{MAILBOX}}',           imaps://user:password@imap.example.com[:993][/Folder]   (a secret variable of the environment)
//                                       imap:// = the connection is encrypted after it opens (STARTTLS)
//                                       ?tls=noverify: encrypted, the certificate not checked; ?tls=off: not encrypted (never from the cloud)
//     to: '{{UNIQUE_EMAIL}}',           the address it was sent to (so a run reads its own email and no other's)
//     from: 'no-reply@', subject: 'Your code',      contained in the sender / the subject
//     withinSeconds: 60,
//     checks: [ { kind: 'subject' | 'from' | 'body', op: <a value comparison>, value } ],
//     remember: [ { name: 'CODE', from: 'body' | 'subject', pattern: '\\b\\d{6}\\b' },
//                 { name: 'LINK', from: 'link', says: 'Confirm', contains: '/verify' } ] }
//                 a link is chosen by its WORDS (`says`: what a person reads and clicks), by
//                 words of its address (`contains`), or both; neither: the first link
//
// Decided here and not left to whoever writes a step:
//   - Only an email that arrived SINCE THE RUN STARTED counts (the mail server's own time
//     of arrival), so last week's code is never the answer. With `to` set to an address
//     the run made up, nothing else can be either.
//   - The mailbox is opened READ ONLY: a check never marks a message read, moves or
//     removes it.
//   - From the cloud the mail server must be on a public address (egressGuard.js, and the
//     connection goes to the address that was checked), on a mail port, encrypted.
//   - What is reported: who sent it, its subject, when it arrived, which rules held.
//     Never its text: that is where the code and the link are.
import dns from 'node:dns/promises';
import { emptiedReason, unmarked, compareValue, opWords, opShould, clipText, collapse, execPattern, VALUE_OPS } from './valueCompare.js';
import { egressGuardEnabled } from './egressGuard.js';
import { addressToConnect } from './dbQuery.js';

export const EMAIL_WAIT_DEFAULT_S = 60;
export const EMAIL_WAIT_MAX_S = 300;
export const EMAIL_POLL_MS = 2500;
// The mail server's clock and this computer's are not the same clock: an email counts
// when the server says it arrived no more than this before the run started.
export const EMAIL_CLOCK_SLACK_MS = 5000;
export const EMAIL_MAX_BYTES = 2 * 1024 * 1024;   // of one message that is read
export const EMAIL_LOOK_AT = 50;                  // the newest messages looked at in one pass
// Everything a mail server says is somebody else's text, and on the cloud runner it is read
// by a process every customer shares. So: what one answer may weigh (the library refuses
// more and ends the connection), how much of a message's HTML and text is looked through,
// how long one header line or one name may be, and how long the whole step may take
// beyond its own wait. Nothing below scans such text with a pattern that can go slow on it.
export const IMAP_LIMITS = { maxLiteralSize: 3 * 1024 * 1024, maxResponseSize: 4 * 1024 * 1024, maxLineLength: 256 * 1024, maxResponseTokens: 50000 };
export const EMAIL_SCAN_MAX = 200 * 1024;         // characters of HTML, and of text, that are looked through
export const EMAIL_GRACE_MS = 30000;              // the step ends this long after its wait at the latest
const LINE_MAX = 998, FIELD_MAX = 500;
// A run reads a few mailboxes, not many, and a mailbox that refused the password is not
// asked again and again: a test is not a way to try passwords from the cloud's addresses.
export const RUN_MAILBOXES_MAX = 5;
export const RUN_REFUSALS_MAX = 2;
export const RUN_OPENS_MAX = 100;
const NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const KINDS = ['subject', 'from', 'body'];
const MAIL_PORTS = new Set([143, 993]);

export function parseEmailSpec(value) {
  let spec = value;
  if (typeof value === 'string') {
    try { spec = JSON.parse(value); } catch { throw new Error('The settings of this email step cannot be read (its value is not valid JSON)'); }
  }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) throw new Error('This email step does not say which mailbox to read');
  const mailbox = String(spec.mailbox == null ? '' : spec.mailbox).trim();
  if (!mailbox) throw new Error('This email step has no mailbox: name the variable that holds the mailbox\'s address, such as {{MAILBOX}}');
  const checks = Array.isArray(spec.checks) ? spec.checks : [];
  for (const c of checks) {
    if (!(c && KINDS.includes(c.kind) && VALUE_OPS.includes(c.op))) throw new Error('This email step has a rule this version cannot check');
  }
  const within = Number(spec.withinSeconds);
  const text = (v) => String(v == null ? '' : v).trim();
  return {
    mailbox, to: text(spec.to), from: text(spec.from), subject: text(spec.subject), checks,
    withinSeconds: Number.isFinite(within) && within >= 1 ? Math.min(EMAIL_WAIT_MAX_S, Math.round(within)) : EMAIL_WAIT_DEFAULT_S,
    remember: Array.isArray(spec.remember) ? spec.remember.filter(r => r && NAME.test(String(r.name || '')) && ['body', 'subject', 'link'].includes(r.from)).map(r => ({ name: String(r.name), from: r.from, pattern: text(r.pattern), contains: text(r.contains), says: text(r.says).slice(0, 200) })) : [],
  };
}

// imaps://user:password@host:port/Folder?tls=…  A user name is usually an email address:
// the LAST @ before the host ends it, so qa@shop.com:password@imap.shop.com reads as meant.
export function readMailbox(address) {
  const m = String(address == null ? '' : address).trim().slice(0, 2000).match(/^([a-z][a-z0-9+.-]{0,20}):\/\/(.*)$/i);
  const EXAMPLE = 'it looks like imaps://user:password@imap.example.com';
  if (!m) throw new Error(`The mailbox's address is not one: ${EXAMPLE}`);
  const scheme = m[1].toLowerCase();
  if (scheme !== 'imaps' && scheme !== 'imap') throw new Error(`A mailbox of the kind “${scheme}” cannot be read: one that offers IMAP can (imaps://…)`);
  let rest = m[2], query = '';
  const q = rest.indexOf('?');
  if (q >= 0) { query = rest.slice(q + 1); rest = rest.slice(0, q); }
  const at = rest.lastIndexOf('@');
  if (at < 0) throw new Error(`The mailbox's address names no user: ${EXAMPLE}`);
  const creds = rest.slice(0, at);
  let where = rest.slice(at + 1), folder = 'INBOX';
  const slash = where.indexOf('/');
  if (slash >= 0) { folder = where.slice(slash + 1) || 'INBOX'; where = where.slice(0, slash); }
  const hp = where.match(/^(\[[0-9a-f:.]+\]|[^:]*)(?::(\d{1,5}))?$/i);
  if (!hp || !hp[1]) throw new Error(`The mailbox's address names no mail server: ${EXAMPLE}`);
  const decode = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const colon = creds.indexOf(':');
  const user = decode(colon >= 0 ? creds.slice(0, colon) : creds), password = colon >= 0 ? decode(creds.slice(colon + 1)) : '';
  if (!user) throw new Error(`The mailbox's address names no user: ${EXAMPLE}`);
  const host = hp[1].replace(/^\[|\]$/g, '');
  const rawPassword = colon >= 0 ? creds.slice(colon + 1) : '';
  const tlsWord = (new URLSearchParams(query).get('tls') || '').toLowerCase();
  // 'on': encrypted from the start; 'starttls': encrypted after the greeting; 'off': not at all.
  const tls = tlsWord === 'off' ? 'off' : scheme === 'imaps' ? 'on' : 'starttls';
  const port = Number(hp[2]) || (scheme === 'imaps' ? 993 : 143);
  return {
    host, port, user, password, rawPassword, folder: decode(folder), tls, verify: tlsWord !== 'noverify' && tls !== 'off',
    shown: `${user} at ${host}${hp[2] ? `:${port}` : ''}${folder !== 'INBOX' ? `, folder ${decode(folder)}` : ''}`,
  };
}

// From the cloud: a mailbox with a password, on a mail port, encrypted, on a public address.
export async function mailAddressToConnect(conn, { guard = egressGuardEnabled(), lookup = (h) => dns.lookup(h, { all: true }) } = {}) {
  if (!guard) return conn.host;
  if (!conn.password) throw new Error('The mailbox\'s address has no password. A run in the cloud only reads a mailbox that has one.');
  if (conn.tls === 'off') throw new Error('The mailbox\'s address turns encryption off. A run in the cloud only reads a mailbox over an encrypted connection.');
  if (!MAIL_PORTS.has(conn.port)) throw new Error(`Port ${conn.port} is not a mail port. A run in the cloud reads a mailbox on port 993 or 143.`);
  return addressToConnect(conn.host, { guard, lookup, password: null, what: 'The mail server' });
}

// ── The mailbox, as { recent(sinceMs) → [{ uid, from, to[], subject, receivedAt }], read(uid) → Buffer, close() } ──
// `onClient(end)`: handed a way to end the connection AT ONCE, before anything is awaited,
// so a step that ran out of time (or a run that was stopped) is not held by a server that
// answers one byte a minute.
async function openImap(conn, address, { timeoutMs = 20000, onClient = null } = {}, load = () => import('imapflow')) {
  const { ImapFlow } = await load();
  const client = new ImapFlow({
    host: address, port: conn.port, secure: conn.tls === 'on',
    // The certificate is checked against the NAME the step gave, not the address connected to.
    servername: conn.host,
    ...(conn.tls === 'starttls' ? { doSTARTTLS: true } : conn.tls === 'off' ? { doSTARTTLS: false } : {}),
    tls: { rejectUnauthorized: conn.verify, servername: conn.host },
    auth: { user: conn.user, pass: conn.password },
    logger: false, emitLogs: false, disableAutoIdle: true,
    connectionTimeout: timeoutMs, greetingTimeout: timeoutMs, socketTimeout: Math.max(timeoutMs, 60000),
    ...IMAP_LIMITS,
  });
  onClient?.(() => { try { client.close(); } catch { /* gone */ } });
  // A connection that ends by itself must not end the process that runs the engine.
  client.on('error', () => {});
  await client.connect();
  try { await client.mailboxOpen(conn.folder, { readOnly: true }); }
  catch (err) { await client.logout().catch(() => {}); throw Object.assign(new Error(`no folder “${conn.folder}”`), { noFolder: true, cause: err }); }
  const short = (v) => String(v == null ? '' : v).slice(0, FIELD_MAX);
  const addresses = (list) => (Array.isArray(list) ? list.slice(0, 50).map(a => short(a?.address).toLowerCase()).filter(Boolean) : []);
  return {
    async recent(sinceMs) {
      // SINCE counts in whole days on the server's own calendar: ask from the day before,
      // and judge the exact time of arrival here.
      const uids = await client.search({ since: new Date(sinceMs - 24 * 3600 * 1000) }, { uid: true });
      const newest = (Array.isArray(uids) ? uids : []).sort((a, b) => b - a).slice(0, EMAIL_LOOK_AT);
      if (!newest.length) return [];
      const out = [];
      for await (const msg of client.fetch(newest.join(','), { uid: true, envelope: true, internalDate: true, headers: ['delivered-to', 'x-original-to', 'envelope-to'] }, { uid: true })) {
        const env = msg.envelope || {};
        const extra = addressesOfHeaders(msg.headers);
        out.push({
          uid: msg.uid, subject: short(env.subject),
          from: [short((env.from || [])[0]?.name), short((env.from || [])[0]?.address)].filter(Boolean).join(' ').trim(), fromAddress: addresses(env.from)[0] || '',
          to: [...new Set([...addresses(env.to), ...addresses(env.cc), ...addresses(env.bcc), ...extra])],
          receivedAt: new Date(msg.internalDate || env.date || 0).getTime(),
        });
      }
      return out.filter(m => m.receivedAt >= sinceMs).sort((a, b) => b.receivedAt - a.receivedAt || b.uid - a.uid);
    },
    async read(uid) {
      const msg = await client.fetchOne(String(uid), { uid: true, source: { maxLength: EMAIL_MAX_BYTES } }, { uid: true });
      return msg && msg.source ? msg.source.subarray(0, EMAIL_MAX_BYTES) : Buffer.alloc(0);
    },
    async close() { await client.logout().catch(() => { try { client.close(); } catch { /* gone */ } }); },
  };
}
export { openImap };

// The address a delivery header names ("Delivered-To: <qa+k3@shop.com>"), read without a
// pattern: a mail server can make a header line as long and as odd as it likes.
export function addressesOfHeaders(headers) {
  const out = [];
  for (const raw of String(headers == null ? '' : headers).slice(0, 64 * 1024).split('\n')) {
    const line = raw.slice(0, LINE_MAX);
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    let v = line.slice(colon + 1).trim();
    if (v.startsWith('<') && v.endsWith('>')) v = v.slice(1, -1);
    if (v && v.length <= 320 && v.indexOf('@') > 0 && !/\s/.test(v) && !v.includes('<') && !v.includes('>')) out.push(v.toLowerCase());
  }
  return out;
}

// ── A message, read ──
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ' };
const decodeEntities = (s) => String(s).replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{1,10});/gi, (whole, e) => {
  if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : whole; }
  return Object.prototype.hasOwnProperty.call(ENTITIES, e.toLowerCase()) ? ENTITIES[e.toLowerCase()] : whole;
});
// The tags of a piece of HTML, one after another: { name, closing, inner (what is between
// < and >), start, end }. Walked from left to right, once: a message is somebody else's
// text, and a pattern that looks for a tag's end from every "<" goes slow on text made for it.
function* tagsOf(src) {
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    if (lt < 0) return;
    const gt = src.indexOf('>', lt + 1);
    if (gt < 0) return;
    let k = lt + 1;
    const closing = src[k] === '/';
    if (closing) k++;
    let e = k;
    while (e < gt && e - k < 12 && /[a-z0-9]/i.test(src[e])) e++;
    yield { name: src.slice(k, e).toLowerCase(), closing, inner: src.slice(lt + 1, gt), start: lt, end: gt + 1 };
    i = gt + 1;
  }
}
const BREAKS = new Set(['br', 'p', 'div', 'tr', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const NOT_TEXT = new Set(['style', 'script', 'head']);
export function textOfHtml(html) {
  const src = String(html || '').slice(0, EMAIL_SCAN_MAX);
  const lower = src.toLowerCase();
  const parts = [];
  let at = 0, skipUntil = -1;
  for (const tag of tagsOf(src)) {
    if (tag.start < skipUntil) continue;                 // inside a style or a script: not text
    parts.push(src.slice(at, tag.start));
    at = tag.end;
    if (!tag.closing && NOT_TEXT.has(tag.name)) {
      const close = lower.indexOf(`</${tag.name}`, tag.end);
      const closeEnd = close < 0 ? -1 : src.indexOf('>', close);
      if (closeEnd < 0) { at = src.length; break; }      // never closed: the rest is not text
      skipUntil = closeEnd + 1; at = closeEnd + 1;
      parts.push(' ');
      continue;
    }
    parts.push(BREAKS.has(tag.name) ? '\n' : ' ');
  }
  // What follows the last whole tag, unless it is the start of one that never ends.
  const tail = src.slice(at);
  const open = tail.indexOf('<');
  parts.push(open < 0 ? tail : tail.slice(0, open));
  return collapse(decodeEntities(parts.join('')));
}
// The value of an attribute inside one tag ("a class=b href='…'"), read by walking it.
function attributeOf(inner, name) {
  const lower = inner.toLowerCase();
  let from = 0;
  for (;;) {
    const i = lower.indexOf(name, from);
    if (i < 0) return '';
    from = i + name.length;
    if (i > 0 && !/\s|["']/.test(inner[i - 1])) continue;
    let k = from;
    while (k < inner.length && /\s/.test(inner[k])) k++;
    if (inner[k] !== '=') continue;
    k++;
    while (k < inner.length && /\s/.test(inner[k])) k++;
    const quote = inner[k] === '"' || inner[k] === '\'' ? inner[k] : '';
    if (quote) { const end = inner.indexOf(quote, k + 1); return end < 0 ? '' : inner.slice(k + 1, end); }
    let end = k;
    while (end < inner.length && !/\s/.test(inner[end])) end++;
    return inner.slice(k, end);
  }
}
// The links of a message, in the order a reader meets them: those of its HTML, then those
// written out in its text. http and https only.
export function linksOf({ html = '', text = '' } = {}) {
  const found = [];
  const seen = new Set();
  const add = (u) => {
    if (found.length >= 200) return;
    const url = decodeEntities(String(u || '').trim().slice(0, 4000));
    if (/^https?:\/\/[^\s"'<>]+$/i.test(url) && !seen.has(url)) { seen.add(url); found.push(url); }
  };
  for (const tag of tagsOf(String(html).slice(0, EMAIL_SCAN_MAX))) if (tag.name === 'a' && !tag.closing) add(attributeOf(tag.inner, 'href'));
  for (const m of String(text).slice(0, EMAIL_SCAN_MAX).matchAll(/https?:\/\/[^\s"'<>)\]]+/gi)) add(m[0].replace(/[.,;:!?]+$/, ''));
  return found;
}
// The links of a message's HTML with the WORDS each one shows ("Confirm your address"):
// what a person reads and clicks. [{ url, says }], in a reader's order, the same links as
// linksOf gives for the HTML. Walked once, like the rest.
export function linkWordsOf(html) {
  const src = String(html || '').slice(0, EMAIL_SCAN_MAX);
  const lower = src.toLowerCase();
  const out = [];
  for (const tag of tagsOf(src)) {
    if (out.length >= 200) break;
    if (tag.name !== 'a' || tag.closing) continue;
    const url = decodeEntities(String(attributeOf(tag.inner, 'href') || '').trim().slice(0, 4000));
    if (!/^https?:\/\/[^\s"'<>]+$/i.test(url)) continue;
    const close = lower.indexOf('</a', tag.end);
    out.push({ url, says: textOfHtml(src.slice(tag.end, close < 0 ? Math.min(src.length, tag.end + 300) : Math.min(close, tag.end + 2000))).slice(0, 200) });
  }
  return out;
}
export async function readMessage(source, load = () => import('postal-mime')) {
  const mod = await load();
  const PostalMime = mod.default || mod.PostalMime || mod;
  const mail = await PostalMime.parse(source);
  const html = typeof mail.html === 'string' ? mail.html.slice(0, EMAIL_SCAN_MAX) : '';
  const text = (typeof mail.text === 'string' && mail.text.trim() ? mail.text : textOfHtml(html)).slice(0, EMAIL_SCAN_MAX);
  const short = (v) => String(v == null ? '' : v).slice(0, FIELD_MAX);
  return { subject: short(mail.subject), from: [short(mail.from?.name), short(mail.from?.address)].filter(Boolean).join(' ').trim(), text, html, links: linksOf({ html, text }), linkWords: linkWordsOf(html) };
}

// ── Which message, and what is judged ──
const sameAddress = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const holds = (have, want) => String(have || '').toLowerCase().includes(String(want || '').toLowerCase());
// Does a message (as the mailbox lists it) answer what the step waits for?
export function isWanted(spec, listed) {
  if (spec.to && !listed.to.some(a => sameAddress(a, spec.to))) return false;
  if (spec.from && !(holds(listed.from, spec.from) || holds(listed.fromAddress, spec.from))) return false;
  if (spec.subject && !holds(listed.subject, spec.subject)) return false;
  return true;
}
// "an email to qa+k3@shop.com with “Your code” in its subject"
export function emailWaitWords(spec) {
  const parts = [spec.to ? `to ${clipText(spec.to, 60)}` : '', spec.from ? `from ${clipText(spec.from, 40)}` : '', spec.subject ? `with “${clipText(spec.subject, 60)}” in its subject` : ''].filter(Boolean);
  return `an email${parts.length ? ` ${parts.join(' ')}` : ''}`;
}
const PART = { subject: 'its subject', from: 'its sender', body: 'its text' };
export function emailRuleWords(rule) { return `${PART[rule.kind]} ${opWords(rule.op, rule.value)}`; }
export function evaluateEmailRule(rule, message) {
  const have = rule.kind === 'subject' ? message.subject : rule.kind === 'from' ? message.from : message.text;
  const unsaid = emptiedReason(rule);
  const c = unsaid ? { passed: false, note: unsaid } : compareValue(rule.op, have, rule.value);
  // The text of an email is not repeated in a result: it is where the code is.
  const actual = c.note || (rule.kind === 'body' ? 'its text is not shown here' : `it is “${clipText(have, 80)}”`);
  return { rule: unmarked(rule), words: emailRuleWords(rule), passed: c.passed, actual };
}
export function emailFailureMessage(results) {
  const failed = (results || []).filter(r => !r.passed);
  if (!failed.length) return '';
  return `The email: ${failed.map(r => `${PART[r.rule.kind]} ${opShould(r.rule.op, r.rule.value)} (${r.actual})`).join('; ')}`;
}
// → { NAME: value }. A pattern's first group is the value when it has one, else all it matched.
export function rememberFromEmail(spec, message) {
  const remembered = {};
  for (const r of spec.remember) {
    let value = '';
    if (r.from === 'link') {
      const inAddress = (url) => !r.contains || url.toLowerCase().includes(r.contains.toLowerCase());
      if (r.says) {
        // By its words: the link a person would click. Words of its address narrow it further.
        const hit = (message.linkWords || []).find(l => l.says.toLowerCase().includes(r.says.toLowerCase()) && inAddress(l.url));
        value = hit ? hit.url : '';
        if (!value) throw new Error(`Nothing to remember as ${r.name}: the email has ${message.links.length ? `no link that says “${clipText(r.says, 60)}”${r.contains ? ` with “${clipText(r.contains, 40)}” in its address` : ''} (its links say ${(message.linkWords || []).slice(0, 4).map(l => `“${clipText(l.says || '(nothing)', 30)}”`).join(', ') || 'nothing'})` : 'no links'}`);
      } else {
        value = message.links.find(inAddress) || '';
        if (!value) throw new Error(`Nothing to remember as ${r.name}: the email has ${message.links.length ? `no link with “${clipText(r.contains, 60)}” in its address (it has ${message.links.length})` : 'no links'}`);
      }
    } else {
      const text = collapse(r.from === 'subject' ? message.subject : message.text);
      if (!r.pattern) value = text.slice(0, 2000);
      else {
        const run = execPattern(r.pattern, text);
        if (!run.ok) throw new Error(`Nothing to remember as ${r.name}: the pattern ${run.reason}`);
        value = run.match ? (run.match[1] != null ? run.match[1] : run.match[0]) : '';
      }
      if (!value) throw new Error(`Nothing to remember as ${r.name}: ${r.pattern ? `nothing in the email's ${r.from === 'subject' ? 'subject' : 'text'} fits the pattern ${clipText(r.pattern, 60)}` : `the email has no ${r.from === 'subject' ? 'subject' : 'text'}`}`);
    }
    remembered[r.name] = value;
  }
  return remembered;
}

// What went wrong with the mailbox itself, in words; never the password.
export function mailboxErrorMessage(err, conn) {
  const text = String(err?.responseText || err?.message || err || '').slice(0, 500);
  const code = String(err?.code || '');
  if (['LiteralTooLarge', 'ResponseTooLarge', 'LineTooLarge', 'TooManyTokens'].includes(code)) return `The mailbox (${conn.shown}) answered with more than this step reads at once. Use a mailbox made for tests, with few emails a day.`;
  if (err?.noFolder) return `The mailbox (${conn.shown}) has ${err.message}`;
  if (err?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|authentication failed|LOGIN failed/i.test(text)) return `The mailbox (${conn.shown}) refused the user name or password. Many providers want an app password here, not the account's own.`;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return `The mail server ${conn.host} could not be found`;
  if (code === 'ECONNREFUSED') return `The mail server (${conn.shown}) refused the connection`;
  if (code === 'ETIMEDOUT' || code === 'ETIMEOUT' || /timeout|timed out/i.test(text)) return `The mail server (${conn.shown}) did not answer in time`;
  if (/certificate|self.signed|CERT_|ERR_TLS/i.test(`${text} ${code}`)) return `The mail server's certificate (${conn.shown}) could not be checked: ${clipText(text, 120)}. Add ?tls=noverify to the mailbox's address to read it anyway.`;
  if (/STARTTLS|wrong version number|SSL routines/i.test(text)) return `The mail server (${conn.shown}) and the address do not agree on encryption: imaps:// is encrypted from the start (port 993), imap:// after it opens (port 143)`;
  return `The mailbox (${conn.shown}) could not be read: ${clipText(text, 160) || 'the connection ended'}`;
}

const sleep = (ms, signal) => new Promise(r => { const t = setTimeout(r, ms); signal?.addEventListener?.('abort', () => { clearTimeout(t); r(); }, { once: true }); });

// `context`: runStartedAt (ms), signal, mailRun (what this run has done with mailboxes so
// far: testExecutor makes one per run); for tests: mailOptions ({ guard, lookup }),
// mailOpener(conn, address, { onClient }) → mailbox, now(), pollMs, graceMs.
export async function handleEmail(_page, action, context = {}) {
  const spec = parseEmailSpec(action.value);
  const conn = readMailbox(spec.mailbox);
  const now = context.now || Date.now;
  const started = now();
  const since = (Number(context.runStartedAt) || started) - EMAIL_CLOCK_SLACK_MS;
  const base = { kind: 'email', mailbox: conn.shown, waitedFor: emailWaitWords(spec), withinSeconds: spec.withinSeconds };
  const own = (message, details) => Object.assign(new Error(message), { own: true, ...(details ? { details } : {}) });
  // Whatever a mail server or a library put into a message, the password is not said:
  // neither as it is nor as it was written in the address.
  const safe = (text) => [conn.password, conn.rawPassword].filter(p => p && p.length >= 4).reduce((t, p) => t.split(p).join('«password»'), String(text));
  const fail = (err) => Object.assign(new Error(safe(err?.own ? err.message : mailboxErrorMessage(err, conn))), { details: (err?.own && err.details) || base });

  // What this run may still do with mailboxes.
  const mine = context.mailRun || { boxes: new Set(), refusals: 0, opens: 0 };
  const key = `${conn.user.toLowerCase()}@@${conn.host.toLowerCase()}:${conn.port}`;
  if (mine.refusals >= RUN_REFUSALS_MAX) throw fail(own('A mailbox refused the user name or password twice in this run, so no mailbox is asked again in it. Correct the mailbox\'s address in the environment and run the test again.'));
  if (!mine.boxes.has(key) && mine.boxes.size >= RUN_MAILBOXES_MAX) throw fail(own(`This run already read ${RUN_MAILBOXES_MAX} different mailboxes, which is the most one run reads`));
  if (mine.opens >= RUN_OPENS_MAX) throw fail(own(`This run already waited for ${RUN_OPENS_MAX} emails, which is the most one run waits for`));
  mine.boxes.add(key); mine.opens++;

  let box = null, endNow = null, timer = null, onAbort = null;
  const work = async () => {
    let address;
    try { address = await mailAddressToConnect(conn, context.mailOptions || {}); }
    catch (err) { throw own(err.message); }
    try { box = await (context.mailOpener || openImap)(conn, address, { onClient: (end) => { endNow = end; } }); }
    catch (err) {
      if (err?.authenticationFailed || /refused the user name or password/.test(mailboxErrorMessage(err, conn))) mine.refusals++;
      throw own(mailboxErrorMessage(err, conn));
    }

    const deadline = started + spec.withinSeconds * 1000;
    let listed = null, others = [];
    for (;;) {
      let recent;
      try { recent = await box.recent(since); }
      catch (err) { throw own(mailboxErrorMessage(err, conn)); }
      listed = recent.find(m => isWanted(spec, m)) || null;
      others = recent.filter(m => !isWanted(spec, m));
      if (listed || now() >= deadline || context.signal?.aborted) break;
      await sleep(Math.min(context.pollMs || EMAIL_POLL_MS, Math.max(50, deadline - now())), context.signal);
    }
    if (!listed) {
      const seen = others.length ? ` ${others.length === 1 ? '1 other email' : `${others.length} other emails`} arrived since the run started: ${others.slice(0, 3).map(m => `“${clipText(m.subject || '(no subject)', 60)}”${m.to[0] ? ` to ${clipText(m.to[0], 50)}` : ''}`).join(', ')}${others.length > 3 ? ', …' : ''}.` : ' No email at all arrived in that mailbox since the run started.';
      throw own(`No email arrived within ${spec.withinSeconds} seconds: the step waited for ${emailWaitWords(spec)}.${seen}`, { ...base, arrived: false, waitedMs: now() - started, others: others.length });
    }

    let message;
    try { message = await readMessage(await box.read(listed.uid)); }
    catch (err) { throw own(`The email “${clipText(listed.subject, 60)}” could not be read: ${clipText(err?.message || err, 120)}`); }
    // The mailbox's own listing is the truth for who and when; the message for what it says.
    const facts = { from: listed.from || message.from, subject: listed.subject || message.subject, receivedAt: new Date(listed.receivedAt).toISOString(), links: message.links.length };
    const results = spec.checks.map(c => evaluateEmailRule(c, { ...message, subject: facts.subject, from: facts.from }));
    const details = { ...base, arrived: true, waitedMs: now() - started, ...facts, results };
    if (!results.every(r => r.passed)) throw own(emailFailureMessage(results), details);
    let remembered;
    try { remembered = rememberFromEmail(spec, message); }
    catch (err) { throw own(err.message, details); }
    const names = Object.keys(remembered);
    return { selectorUsed: null, ...(names.length ? { remembered } : {}), visualComparison: { ...details, ...(names.length ? { rememberedNames: names } : {}) } };
  };
  // The step ends when its work does, when its own wait plus a grace is over (a server
  // that answers a byte a minute does not hold a run), or when the run is stopped.
  const gaveUp = new Promise((_, reject) => {
    timer = setTimeout(() => reject(own(`The mail server (${conn.shown}) did not answer in time`)), spec.withinSeconds * 1000 + (context.graceMs ?? EMAIL_GRACE_MS));
    onAbort = () => reject(own('The run was stopped while this step waited for an email'));
    if (context.signal?.aborted) onAbort(); else context.signal?.addEventListener?.('abort', onAbort, { once: true });
  });
  const working = work();
  working.catch(() => {});   // when the step has already ended, what the connection then says is nobody's
  try { return await Promise.race([working, gaveUp]); }
  catch (err) { throw fail(err); }
  finally {
    clearTimeout(timer);
    context.signal?.removeEventListener?.('abort', onAbort);
    // A mailbox that was opened is closed politely, with a moment to do it; anything
    // still in the way after that (or never opened) is ended at once.
    await Promise.race([Promise.resolve(box?.close?.()).catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
    try { endNow?.(); } catch { /* gone */ }
  }
}

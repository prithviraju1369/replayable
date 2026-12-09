// What became of a message, against the real database and a stand-in for the provider.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query } from '../db/connection.js';
import { refreshDeliveries, deliveryOf, deps } from './emailDelivery.js';
import * as mail from './emailService.js';

const stamp = Date.now().toString(36), to = (n) => `ed-${n}-${stamp}@example.test`, cfg = { provider: 'resend', resendKey: 'k', real: true, from: 'a@b.c', dashboardUrl: 'http://x', productName: 'Replayable' };
after(async () => { await query('DELETE FROM email_outbox WHERE to_email LIKE $1', [`ed-%-${stamp}@example.test`]); });
const row = async (n) => (await query('SELECT delivery, provider_id, status FROM email_outbox WHERE to_email = $1', [to(n)])).rows[0];
const answer = (pages) => { const asked = []; deps.pause = async () => {}; deps.fetch = async (url, o) => { asked.push([url, o.headers.Authorization]); const p = pages[asked.length - 1]; return typeof p === 'number' ? { ok: false, status: p } : { ok: true, json: async () => p }; }; return asked; };
const item = (n, id, last_event, over = {}) => ({ id: `${id}-${stamp}`, to: [to(n)], subject: 'Reset your Replayable password', last_event, created_at: new Date().toISOString(), ...over });

test('the id the provider gave is kept, and what became of the message is read by it', async () => {
  mail.deps.fetch = async () => ({ ok: true, json: async () => ({ id: `one-${stamp}` }) });
  assert.equal((await mail.sendEmail('reset', to('one'), { url: 'u' }, { cfg })).status, 'sent');
  assert.deepEqual(await row('one'), { delivery: null, provider_id: `one-${stamp}`, status: 'sent' });
  const asked = answer([{ data: [item('one', 'one', 'bounced')], has_more: false }]);
  assert.equal(await refreshDeliveries({ cfg }), 1);
  assert.deepEqual(asked, [['https://api.resend.com/emails?limit=100', 'Bearer k']]);
  assert.equal((await row('one')).delivery, 'bounced');
  answer([{ data: [item('one', 'one', 'bounced')], has_more: false }]);
  assert.equal(await refreshDeliveries({ cfg }), 0, 'nothing new, nothing written');
  answer([{ data: [item('one', 'one', 'opened')], has_more: false }]); await refreshDeliveries({ cfg });
  assert.equal((await row('one')).delivery, 'delivered');
});

test('a message from before ids were kept is found by who, what and when, and only once', async () => {
  const ins = (n, subject) => query(`INSERT INTO email_outbox (to_email, kind, subject, provider, status) VALUES ($1, 'reset', $2, 'resend', 'sent')`, [to(n), subject]);
  await ins('old', 'Reset your Replayable password'); await ins('old2', 'Another subject');
  answer([{ data: [item('old', 'o1', 'suppressed'), item('old', 'o2', 'delivered'), item('old2', 'o3', 'bounced')], has_more: false }]);
  await refreshDeliveries({ cfg });
  assert.equal((await row('old')).delivery, 'suppressed'); assert.equal((await row('old')).provider_id, `o1-${stamp}`);
  assert.equal((await row('old2')).delivery, null);
});

test('pages are followed, strange answers change nothing, and a provider that fails is not a fault here', async () => {
  await query(`INSERT INTO email_outbox (to_email, kind, subject, provider, status, provider_id) VALUES ($1, 'reset', 's', 'resend', 'sent', $2)`, [to('p'), `p-${stamp}`]);
  const asked = answer([{ data: [item('x', 'x', 'delivered')], has_more: true }, { data: [item('p', 'p', 'bounced')], has_more: false }]);
  await refreshDeliveries({ cfg });
  assert.match(asked[1][0], /after=x-/); assert.equal((await row('p')).delivery, 'bounced');
  answer([{ data: [null, {}, { id: 5 }, item('p', 'p', '<script>'), item('p', 'p', 'delivered', { created_at: 'x' }), item('p', 'p', 'delivered', { to: 'x' })] }]);
  assert.equal(await refreshDeliveries({ cfg }), 0);
  for (const bad of [500, 429, 401]) { answer([bad]); assert.equal(await refreshDeliveries({ cfg }), 0); }
  deps.fetch = async () => { throw new Error('no network'); }; assert.equal(await refreshDeliveries({ cfg }), 0);
  const none = answer([]); assert.equal(await refreshDeliveries({ cfg: { provider: 'log' } }), 0); assert.equal(none.length, 0);
  assert.deepEqual(['opened', 'bounced', 'nonsense'].map(deliveryOf), ['delivered', 'bounced', null]);
});

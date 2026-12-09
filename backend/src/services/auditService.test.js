import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import * as audit from './auditService.js';

const real = { ...audit.deps };
afterEach(() => { Object.assign(audit.deps, real); });

function fake({ fail = false, rows = [] } = {}) {
  const calls = [], errors = [];
  audit.deps.query = async (sql, params) => { calls.push({ sql, params }); if (fail) throw new Error('database is down'); return { rows, rowCount: rows.length }; };
  audit.deps.logger = { error: (msg, meta) => errors.push({ msg, meta }) };
  return { calls, errors };
}

test('record writes one row: organization, actor, action, target, declared details, address', async () => {
  const { calls } = fake();
  const req = { orgId: 'org-1', ip: '203.0.113.9', auth: { type: 'user', userId: 'u1', email: 'ana@x.test', role: 'owner' } };
  const ok = await audit.record(req, { action: 'environment.variable_set', target: { type: 'environment', id: 'e1', name: 'Staging' }, details: { variable: 'API_TOKEN', isSecret: true, value: 'hunter2' } });
  assert.equal(ok, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /^INSERT INTO audit_events/);
  const p = calls[0].params;
  assert.deepEqual(p.slice(0, 10), ['org-1', 'user', 'u1', 'ana@x.test', null, null, 'environment.variable_set', 'environment', 'e1', 'Staging']);
  assert.deepEqual(JSON.parse(p[10]), { variable: 'API_TOKEN', isSecret: true });
  assert.equal(p[11], '203.0.113.9');
  assert.equal(JSON.stringify(p).includes('hunter2'), false);
});

test('a failed write never throws: it is logged and the caller goes on', async () => {
  const { errors } = fake({ fail: true });
  const ok = await audit.record({ orgId: 'org-1', auth: { type: 'user', userId: 'u1', email: 'a@x.test' } }, { action: 'project.created', target: { type: 'project', id: 'p', name: 'P' } });
  assert.equal(ok, false);
  assert.equal(errors.length, 1); assert.equal(errors[0].msg, 'audit event not written'); assert.equal(errors[0].meta.action, 'project.created');
  assert.equal(await audit.recordSignInFailure({ ip: '1.1.1.1' }, 'a@x.test'), 0);
});

test('an unknown action is refused (and logged), never written', async () => {
  const { calls, errors } = fake();
  assert.equal(await audit.record({ orgId: 'org-1', auth: { type: 'user', userId: 'u1', email: 'a@x.test' } }, { action: 'made.up' }), false);
  assert.equal(calls.length, 0); assert.equal(errors.length, 1);
});

test('no organization (the system key): nothing is written', async () => {
  const { calls } = fake();
  assert.equal(await audit.record({ auth: { type: 'system' }, orgId: null }, { action: 'project.created' }), false);
  assert.equal(calls.length, 0);
});

test('a key is named by its name, an explicit actor is used as given', async () => {
  const { calls } = fake({ rows: [{ name: 'Office laptop' }] });
  await audit.record({ orgId: 'org-1', auth: { type: 'apikey', kind: 'org', keyId: 'k1' } }, { action: 'project.created', target: { type: 'project', id: 'p', name: 'P' } });
  assert.match(calls[0].sql, /FROM api_keys/);
  assert.deepEqual(calls[1].params.slice(1, 6), ['api_key', null, null, 'Office laptop', 'org']);
  await audit.record(null, { orgId: 'org-2', action: 'project.deleted', actor: { type: 'system', label: 'Retention' }, details: { tests: 1 } });
  assert.deepEqual(calls[2].params.slice(0, 6), ['org-2', 'system', null, null, 'Retention', null]);
  assert.equal(calls[2].params[11], null);
});

test('list always filters on the organization and asks for one row more than the page', async () => {
  const { calls } = fake({ rows: [] });
  const page = await audit.list('org-1', { action: 'member' }, { limit: 500 });
  assert.deepEqual(page, { events: [], next: null });
  assert.match(calls[0].sql, /WHERE org_id = \$1 AND action LIKE \$2 ORDER BY created_at DESC, id DESC LIMIT 201$/);
  assert.deepEqual(calls[0].params, ['org-1', 'member.%']);
  await assert.rejects(() => audit.list(null), /orgId is required/);
});

test('sweepOrg: nothing while results are kept, at least a year once KEEP_RESULTS_DAYS is set', async () => {
  const before = process.env.KEEP_RESULTS_DAYS;
  try {
    delete process.env.KEEP_RESULTS_DAYS;
    const { calls } = fake();
    assert.equal(await audit.sweepOrg({ id: 'o' }), 0);
    assert.equal(calls.length, 0);
    process.env.KEEP_RESULTS_DAYS = '30';
    await audit.sweepOrg({ id: 'o' });
    assert.match(calls[0].sql, /^DELETE FROM audit_events WHERE org_id = \$1/); assert.deepEqual(calls[0].params, ['o', 365]);
  } finally { if (before === undefined) delete process.env.KEEP_RESULTS_DAYS; else process.env.KEEP_RESULTS_DAYS = before; }
});

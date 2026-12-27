import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIONS, ACTION_NAMES, FORBIDDEN_FIELD, cleanDetails, cleanTarget, actorOf, actorName, describe, toEvent, actionCatalog, buildFilter, csvCell, csvRow, CSV_COLUMNS, auditKeepDays } from './audit.js';
import { capabilities } from './capabilities.js';
import { keyMayCall } from '../middleware/keyScope.js';
import { viewerMayCall } from '../middleware/viewOnly.js';
import { OPERATIONS } from './apiReference.js';

test('every action has a stable dotted name, a group, a label and a sentence', () => {
  assert.ok(ACTION_NAMES.length >= 30);
  for (const [name, a] of Object.entries(ACTIONS)) {
    assert.match(name, /^[a-z_]+\.[a-z_]+$/, name);
    assert.ok(a.group && a.label, name);
    assert.equal(a.label, a.label.charAt(0).toUpperCase() + a.label.slice(1), `${name}: sentence case`);
    const said = describe({ action: name, details: {}, target: {} });
    assert.ok(typeof said === 'string' && said.length > 3 && !/undefined|null|\[object/.test(said), `${name}: "${said}"`);
  }
});

test('no action declares a field that could hold a secret value', () => {
  for (const [name, a] of Object.entries(ACTIONS)) for (const field of Object.keys(a.fields)) assert.doesNotMatch(field, FORBIDDEN_FIELD, `${name}.${field}`);
  for (const bad of ['value', 'openaiApiKey', 'accessKey', 'webhookUrl', 'slackWebhookUrl', 'password', 'token', 'secret', 'key']) assert.match(bad, FORBIDDEN_FIELD, bad);
});

test('cleanDetails keeps only the declared fields of the action, each cut to its type', () => {
  assert.deepEqual(cleanDetails('settings.ai_key_saved', { openaiApiKey: 'sk-live-1234567890abcdef', key: 'sk-x', anything: 1 }), {}, 'a saved key keeps nothing');
  assert.deepEqual(cleanDetails('environment.variable_set', { variable: 'API_TOKEN', isSecret: true, isNew: false, value: 'hunter2' }), { variable: 'API_TOKEN', isSecret: true, isNew: false });
  assert.deepEqual(cleanDetails('settings.slack_changed', { webhook: 'https://hooks.slack.com/services/T0/B0/xyz', notify: 'all' }), { notify: 'all' }, 'the webhook field holds a word, never an address');
  assert.deepEqual(cleanDetails('settings.slack_changed', { webhook: 'saved' }), { webhook: 'saved' });
  assert.deepEqual(cleanDetails('member.role_changed', { from: 'member', to: { $ne: 1 } }), { from: 'member' }, 'an object is not a text');
  assert.deepEqual(cleanDetails('project.deleted', { tests: '12' }), { tests: 12 });
  assert.deepEqual(cleanDetails('project.deleted', { tests: 'many' }), {});
  assert.deepEqual(cleanDetails('environment.deleted', { variables: ['A', 2, null, 'B'.repeat(300)] }), { variables: ['A', 'B'.repeat(100)] });
  assert.equal(cleanDetails('organization.renamed', { from: 'x'.repeat(500), to: 'y' }).from.length, 200);
  assert.deepEqual(cleanDetails('no.such_action', { a: 1 }), {});
  assert.deepEqual(cleanDetails('member.invited', null), {});
});

test('cleanTarget: short texts, control characters removed', () => {
  assert.deepEqual(cleanTarget({ type: 'project', id: 'abc', name: 'Shop\u0000\nfront', extra: 'x' }), { type: 'project', id: 'abc', name: 'Shop  front' });
  assert.deepEqual(cleanTarget(null), { type: null, id: null, name: null });
});

test('actorOf: a person, a key by its name and kind, a connected app, the legacy key, the system', () => {
  assert.deepEqual(actorOf({ type: 'user', userId: 'u1', email: 'ana@x.test', role: 'owner' }), { type: 'user', userId: 'u1', email: 'ana@x.test', label: null, kind: null });
  assert.deepEqual(actorOf({ type: 'apikey', kind: 'org', keyId: 'k1' }, { keyName: 'Office laptop' }), { type: 'api_key', userId: null, email: null, label: 'Office laptop', kind: 'org' });
  assert.deepEqual(actorOf({ type: 'apikey', kind: 'mcp', forUserId: 'u2', grantId: 'g1' }, { appName: 'Claude', email: 'bo@x.test' }), { type: 'app', userId: 'u2', email: 'bo@x.test', label: 'Claude', kind: null });
  assert.equal(actorOf({ type: 'legacy' }).kind, 'legacy');
  assert.equal(actorOf({ type: 'system' }).type, 'system');
  assert.equal(actorOf(null).type, 'system');
  assert.equal(actorName({ type: 'api_key', label: 'Office laptop' }), 'API key "Office laptop"');
  assert.equal(actorName({ type: 'app', label: 'Claude', email: 'bo@x.test' }), 'Claude (for bo@x.test)');
  assert.equal(actorName({ type: 'anonymous' }), 'Somebody not signed in');
  assert.equal(actorName({ type: 'system', label: 'Billing' }), 'Billing');
});

test('describe: plain words', () => {
  const say = (action, details = {}, target = {}) => describe({ action, details, target });
  assert.equal(say('member.invited', { role: 'viewer' }, { name: 'bo@x.test' }), 'Invited bo@x.test as Viewer');
  assert.equal(say('member.role_changed', { from: 'member', to: 'admin' }, { name: 'bo@x.test' }), 'Changed the role of bo@x.test from Member to Admin');
  assert.equal(say('api_key.created', { kind: 'ci' }, { name: 'Pipeline' }), 'Created the API key "Pipeline" (pipeline key)');
  assert.equal(say('settings.slack_changed', { webhook: 'saved', notify: 'all' }), 'Saved the Slack webhook and set Slack messages to every finished run');
  assert.equal(say('settings.slack_changed', { webhook: 'removed' }), 'Removed the Slack webhook');
  assert.equal(say('project.deleted', { tests: 3 }, { name: 'Web shop' }), 'Deleted the project "Web shop" with 3 tests');
  assert.equal(say('environment.variable_set', { variable: 'API_TOKEN', isSecret: true, isNew: true }, { name: 'Staging' }), 'Added the secret variable API_TOKEN on the environment "Staging"');
  assert.equal(say('environment.variable_changed', { variable: 'A', renamedTo: 'B', madeSecret: true }, { name: 'Staging' }), 'Renamed the variable A to B and made it secret on the environment "Staging"');
  assert.equal(say('auth.signed_in', { method: 'google' }), 'Signed in with Google');
  assert.equal(say('data.exported', { projects: 1, tests: 4 }), 'Exported 1 project, 4 tests');
  assert.equal(say('account.deletion_withdrawn'), 'Withdrew their request to delete their account. Nothing was deleted by the app');
  assert.equal(say('something.new'), 'something.new', 'an action this version does not know reads as its name');
});

test('toEvent: the row as the API returns it', () => {
  const e = toEvent({ id: 7n, created_at: new Date('2026-11-14T10:00:00.000Z'), actor_type: 'user', actor_user_id: 'u1', actor_email: 'ana@x.test', actor_label: null, actor_kind: null,
    action: 'project.created', target_type: 'project', target_id: 'p1', target_name: 'Web shop', details: {}, ip: '10.0.0.1' });
  assert.equal(e.id, '7'); assert.equal(e.at, '2026-11-14T10:00:00.000Z'); assert.equal(e.who, 'ana@x.test');
  assert.equal(e.summary, 'Created the project "Web shop"'); assert.equal(e.actionLabel, 'Project created'); assert.equal(e.group, 'Projects and tests');
});

test('actionCatalog: every action once, grouped, with the group prefix the filter takes', () => {
  const groups = actionCatalog();
  assert.deepEqual(groups.flatMap(g => g.actions.map(a => a.name)).sort(), [...ACTION_NAMES].sort());
  assert.ok(groups.find(g => g.group === 'People' && g.prefix === 'member'));
});

test('buildFilter: cursor, actor, action, range; a bad filter is a 400', () => {
  assert.deepEqual(buildFilter({}), { where: [], params: [] });
  const cur = buildFilter({ before: '2026-11-14T10:00:00.123456Z~42' });
  assert.deepEqual(cur.where, ['(created_at, id) < ($2::timestamptz, $3::bigint)']); assert.deepEqual(cur.params, ['2026-11-14T10:00:00.123456Z', '42']);
  assert.deepEqual(buildFilter({ before: '2026-11-14T10:00:00Z' }).params, ['2026-11-14T10:00:00.000Z']);
  const byEmail = buildFilter({ actor: 'ana_%' });
  assert.equal(byEmail.where[0], '(actor_email ILIKE $2 OR actor_label ILIKE $2)'); assert.deepEqual(byEmail.params, ['%ana\\_\\%%'], 'wildcards in the text are literal');
  assert.equal(buildFilter({ actor: '0b0e7c0a-1111-4222-8333-444455556666' }).where[0], 'actor_user_id = $2::uuid');
  assert.deepEqual(buildFilter({ action: 'member.invited' }), { where: ['action = $2'], params: ['member.invited'] });
  assert.deepEqual(buildFilter({ action: 'member' }), { where: ['action LIKE $2'], params: ['member.%'] });
  const range = buildFilter({ from: '2026-11-01', to: '2026-11-14' });
  assert.deepEqual(range.where, ['created_at >= $2::timestamptz', 'created_at < $3::timestamptz']);
  assert.deepEqual(range.params, ['2026-11-01T00:00:00.000Z', '2026-11-15T00:00:00.000Z'], 'a day given as `to` includes that whole day');
  assert.deepEqual(buildFilter({ to: '2026-11-14T12:00:00Z' }).where, ['created_at <= $2::timestamptz']);
  const all = buildFilter({ before: '2026-11-14T10:00:00.123456Z~42', actor: 'ana', action: 'member', from: '2026-11-01', to: '2026-11-14' });
  assert.equal(all.params.length, 6); assert.match(all.where[4], /\$7/);
  for (const bad of [{ action: "x'; DROP" }, { action: 'A.B' }, { from: 'yesterday' }, { to: '14/11/2026' }, { before: 'abc' }]) {
    assert.throws(() => buildFilter(bad), (e) => e.status === 400 && e.code === 'BAD_FILTER', JSON.stringify(bad));
  }
});

test('CSV: quoting, and a cell a spreadsheet would run is made text', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(csvCell('+1'), "'+1"); assert.equal(csvCell('@x'), "'@x"); assert.equal(csvCell('-2'), "'-2");
  assert.equal(csvCell(null), '');
  const line = csvRow(toEvent({ id: 1, created_at: '2026-11-14T10:00:00.000Z', actor_type: 'user', actor_email: 'ana@x.test', action: 'project.deleted', target_type: 'project', target_id: 'p1', target_name: '=cmd, "x"', details: { tests: 2 }, ip: null }));
  assert.equal(line.split(',')[0], '2026-11-14T10:00:00.000Z');
  assert.ok(line.includes('"\'=cmd, ""x"""'), line);
  assert.ok(line.includes('"{""tests"":2}"'), line);
  assert.equal(CSV_COLUMNS.length, 10);
});

test('how long entries are kept: as long as results, never under a year; kept when results are', () => {
  assert.equal(auditKeepDays(capabilities({ KEEP_RESULTS_DAYS: '30' })), 365);
  assert.equal(auditKeepDays(capabilities({})), null);
  assert.equal(auditKeepDays({ keep: { results: 730 } }), 730);
});

test('no machine key reads the audit log, and it is not in the published API', () => {
  for (const path of ['/orgs/current/audit-log', '/orgs/current/audit-log/export.csv', '/orgs/current/Audit-Log']) {
    for (const kind of ['worker', 'ci', 'mcp']) assert.equal(keyMayCall(kind, 'GET', path), false, `${kind} ${path}`);
  }
  // An organization key and a viewer pass these two guards (they do for every read): the
  // route itself refuses them (routes/auditLog.js, covered end to end in auditLog.e2e.js).
  assert.equal(keyMayCall('org', 'GET', '/orgs/current/audit-log'), true);
  assert.equal(viewerMayCall('GET', '/orgs/current/audit-log'), true);
  assert.equal(JSON.stringify(OPERATIONS).includes('audit'), false);
});

test('single sign-on: every change has a line, and none can keep a secret', () => {
  assert.deepEqual(ACTION_NAMES.filter(n => n.startsWith('sso.')).sort(), ['sso.domain_added', 'sso.domain_removed', 'sso.domain_verified', 'sso.provider_removed', 'sso.provider_saved', 'sso.required_off', 'sso.required_on']);
  assert.deepEqual(cleanDetails('sso.provider_saved', { issuer: 'https://id.example.com', secretReplaced: true, clientSecret: 's3cr3t', clientId: 'abc' }), { issuer: 'https://id.example.com', secretReplaced: true });
  assert.equal(describe({ action: 'sso.provider_saved', details: { issuer: 'https://id.example.com', secretReplaced: true } }), 'Saved the identity provider https://id.example.com for single sign-on, with a new client secret');
  assert.equal(describe({ action: 'sso.domain_verified', target: { name: 'example.com' } }), 'Verified the email domain example.com');
});

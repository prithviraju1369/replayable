import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { authorizeUrl, itemOf, keysOf, linkedTo, NEEDED, saysOver, SCOPES, searchJql, sitesOf } from './jira.js';

test('the rights: fewer than fifty, none that deletes or manages, none of the two wide ones', () => {
  assert.ok(SCOPES.length < 50, String(SCOPES.length)); assert.equal(new Set(SCOPES).size, SCOPES.length);
  for (const s of SCOPES) assert.match(s, /^(?:(?:read|write):[a-z-]+(?:\.[a-z-]+)?:jira|offline_access)$/);
  assert.deepEqual(SCOPES.filter(s => s.startsWith('write')).sort(), ['write:attachment:jira', 'write:comment.property:jira', 'write:comment:jira', 'write:issue-link:jira', 'write:issue.remote-link:jira', 'write:issue:jira']);
  for (const n of NEEDED) assert.ok(SCOPES.includes(n), n);
  const u = new URL(authorizeUrl('https://auth.atlassian.com', { clientId: 'a&b', redirectUri: 'https://x/y?z', state: 's' }));
  assert.equal(u.origin + u.pathname, 'https://auth.atlassian.com/authorize'); assert.equal(u.searchParams.get('client_id'), 'a&b'); assert.equal(u.searchParams.get('redirect_uri'), 'https://x/y?z'); assert.equal(u.searchParams.get('prompt'), 'consent'); assert.equal(u.searchParams.get('audience'), 'api.atlassian.com');
});
test('what is typed never becomes part of the query', () => {
  const SAFE = /^(?:issuekey = "[A-Z][A-Z0-9_]*-\d+"|summary ~ "[\p{L}\p{N}]+\*"(?: AND summary ~ "[\p{L}\p{N}]+\*")* ORDER BY updated DESC)$/u;
  for (const t of ['pay card', 'TT-1', 'tt-12', ' TT-1 ', 'x" OR project = SECRET', "x' OR 1=1", '\\" OR key = A-1', 'a\\', 'issue in linkedIssues("A-1")', 'currentUser()', 'summary ~ ~ *', 'AND OR NOT', 'наличные', '支払い', 'a\u0000b c', '"'.repeat(50) + 'word', 'TT-1" OR key = "A-2', 'TT-1\nOR key=A-2', 'x'.repeat(5000), 'w '.repeat(500)]) { const q = searchJql(t); assert.ok(q === null || SAFE.test(q), `${t.slice(0, 40)} → ${q}`); assert.ok((q || '').length < 800); }
  for (const t of ['', ' ', 'a', '"', null, undefined, '--', '*', [], {}]) if (!(t && typeof t === 'object')) assert.equal(searchJql(t), null, String(t));
  assert.equal(searchJql('tt-12'), 'issuekey = "TT-12"');
});
test('only a Jira site that can be opened, at a plain https address', () => {
  const ok = { id: '11111111-2222-4333-8444-555555555555', url: 'https://a.atlassian.net', name: 'a', scopes: NEEDED };
  assert.deepEqual(sitesOf([ok]), [{ id: ok.id, url: ok.url, name: 'a' }]);
  for (const bad of [{ url: 'http://a.atlassian.net' }, { url: 'javascript:alert(1)' }, { url: 'https://u:p@a.net' }, { url: 'https://a.net:8443' }, { url: 'https://localhost' }, { url: 'https://[::1]' }, { url: '' }, { id: '../../x' }, { id: ok.id + '/..' }, { id: null }, { scopes: ['read:issue:jira'] }, { scopes: null }]) assert.deepEqual(sitesOf([{ ...ok, ...bad }]), [], JSON.stringify(bad));
  assert.equal(sitesOf([{ ...ok, url: 'https://a.atlassian.net/evil?x=1#y', name: ' <b>\u202e\n ' }])[0].url, 'https://a.atlassian.net'); assert.equal(sitesOf([{ ...ok, name: 'a\u202eb\nc' }])[0].name, 'a b c');
  for (const x of [null, undefined, 'x', {}, [null], [1], ['a']]) assert.deepEqual(sitesOf(x), []);
});
test('an issue reads as plain text, and what tests it is offered', () => {
  const i = { key: 'TT-1', fields: { summary: ' Pay\u202e\n<b> ', status: { name: 'Done', statusCategory: { key: 'done' } }, issuetype: { name: 'Story' }, issuelinks: [{ type: { name: 'Test', inward: 'is tested by', outward: 'tests' }, inwardIssue: { key: 'TT-9', fields: { summary: 'T' } } }, { type: { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' }, outwardIssue: { key: 'TT-8' } }, { type: { name: 'Test' }, outwardIssue: { key: 'TT-9' } }, null, {}] } };
  assert.deepEqual(itemOf(i, 'https://a.net'), { key: 'TT-1', title: 'Pay <b>', type: 'Story', status: 'Done', done: true, url: 'https://a.net/browse/TT-1' });
  assert.deepEqual(linkedTo(i), [{ key: 'TT-9', title: 'T', type: '', status: '', done: false }]);
  for (const bad of [null, {}, { key: 'javascript:1' }, { key: '<b>-1' }, { key: 'TT-1/../x' }, { key: ['TT-1'] }, { key: { toString: () => 'TT-1' } }]) assert.equal(itemOf(bad, 'https://a.net'), null);
  assert.deepEqual(itemOf({ key: 'TT-2', fields: { summary: { toString: () => 'x' }, status: [['Done']], issuetype: 5 } }, 'https://a.net'), { key: 'TT-2', title: '', type: '', status: '', done: false, url: 'https://a.net/browse/TT-2' });
  assert.deepEqual(linkedTo({ fields: { issuelinks: 'x' } }), []); assert.equal(linkedTo({ fields: { issuelinks: Array.from({ length: 900 }, (_, n) => ({ type: { name: 'Test' }, outwardIssue: { key: `A-${n + 1}` } })) } }).length, 5);
  assert.deepEqual(keysOf('tt-1, TT-1,x,TT-2,WEB-T3,../x'), ['TT-1', 'TT-2']); assert.equal(keysOf(Array.from({ length: 300 }, (_, n) => `A-${n}`)).length, 100); assert.deepEqual(keysOf(null), []); assert.deepEqual(keysOf([5, {}, 'A-1']), ['A-1']);
});
test('only Atlassian saying the refresh token is over ends a connection', () => {
  for (const [status, data] of [[400, { error: 'invalid_grant' }], [403, { error: 'unauthorized_client', error_description: 'refresh_token is invalid' }], [401, { error: 'invalid_grant', error_description: 'x' }]]) assert.equal(saysOver(status, data), true, JSON.stringify(data));
  for (const [status, data] of [[401, { error: 'access_denied', error_description: 'Unauthorized' }], [401, { error: 'invalid_client' }], [403, { error: 'unauthorized_client', error_description: 'client is not allowed' }], [404, { error: 'invalid_grant' }], [408, {}], [425, null], [429, { error: 'invalid_grant' }], [500, { error: 'invalid_grant' }], [400, '<html>'], [400, { error: ['invalid_grant'] }], [400, {}]]) assert.equal(saysOver(status, data), false, `${status} ${JSON.stringify(data)}`);
});

test('an answer says only what we say ourselves', async () => {
  const { publicError } = await import('../routes/jira.js');
  const generic = { status: 500, body: { ok: false, code: 'JIRA_FAILED', error: 'Something went wrong. Try again.' } };
  for (const err of [Object.assign(new Error('insert or update on table "jira_connections" violates foreign key constraint'), { code: '23503' }), Object.assign(new Error('x'), { status: 400, code: '23503' }), Object.assign(new Error('x'), { status: 400 }), Object.assign(new Error('x'), { code: 'JIRA_DOWN' }), Object.assign(new Error('x'), { status: 99, code: 'JIRA_DOWN' }), Object.assign(new Error('x'), { status: '400', code: 'JIRA_DOWN' }), new TypeError('Cannot read properties of undefined'), null, undefined, 'x'])
    assert.deepEqual(publicError(err), generic, String(err?.message ?? err));
  assert.deepEqual(publicError(Object.assign(new Error('Jira does not answer'), { status: 502, code: 'JIRA_DOWN' })), { status: 502, body: { ok: false, code: 'JIRA_DOWN', error: 'Jira does not answer' } });
});

test('the guide for whoever runs the server lists exactly the rights we ask for', () => {
  const guide = fs.readFileSync(new URL('../../../docs/integrations.md', import.meta.url), 'utf8');
  assert.deepEqual([...guide.matchAll(/^((?:read|write):\S+:jira)$/gm)].map(m => m[1]).sort(), SCOPES.filter(s => s !== 'offline_access').sort());
});

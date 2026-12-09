import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchBugWords, choicesFor, enterTakes, isCaseKey, isIssueKey, isWholeKey, jiraUrl, leavingTakes, offered, seenAs, spaceOfKey, type JiraSeen } from './jiraWords.ts';
import { stashJiraReturn, takeJiraReturn } from './jiraReturn.ts';
import { notRunWhy } from './traceability.ts';

test('a key of Jira is told from a test case of Zephyr and from words', () => {
  for (const k of ['TT-1', 'tt-12', ' A_B2-9 ']) assert.ok(isIssueKey(k), k);
  for (const k of ['WEB-T3', 'TT', 'TT-', '1-1', 'TT-1 TT-2', '', null, undefined, 'TT-1/../x', 'pay-card']) assert.ok(!isIssueKey(k as any), String(k));
});
test('only an address of an issue becomes a link', () => {
  assert.equal(jiraUrl('https://a.atlassian.net/browse/TT-1'), 'https://a.atlassian.net/browse/TT-1');
  for (const u of ['javascript:alert(1)', 'http://a.atlassian.net/browse/TT-1', 'https://a.net/browse/TT-1?x=1', 'https://u:p@a.net/browse/TT-1', '//a.net/browse/TT-1', 'https://a.net/login', '', undefined]) assert.equal(jiraUrl(u), undefined, String(u));
});
test('a story is offered when Jira links it to the test case and the test does not have it', () => {
  const linked = (key: string) => ({ key, title: key, type: 'Story', status: '', done: false });
  const seen = new Map<string, JiraSeen>([['TC-1', { found: true, ...linked('TC-1'), url: '', linked: [linked('TT-1'), linked('TT-2')] }], ['TC-2', { found: false, key: 'TC-2' }]]);
  assert.deepEqual(offered(seen, 'tc-1', ['tt-1']).map(l => l.key), ['TT-2']); assert.deepEqual(offered(seen, 'TC-2', []), []); assert.deepEqual(offered(seen, null, []), []); assert.deepEqual(offered(new Map(), 'TC-1', []), []); assert.equal(seenAs(seen, ' tc-2 ')?.found, false);
});
test('why a run from before does not count is said with the day, and only of those', () => {
  const run = (at: string) => ({ run: { id: 'r', at }, results: [{ outcome: 'passed', runId: 'r', at, before: true, outdated: true } as any] });
  assert.equal(notRunWhy(run('2026-11-30T10:00:00Z'), 30), "Run it again: runs from before 2 December don't count"); assert.equal(notRunWhy(run('2026-12-05T10:00:00Z'), 30), 'Run it again: its last run did not note its steps'); assert.equal(notRunWhy({ run: null, results: [] }, 30), 'Not run yet');
});

test('words are never linked by themselves; a whole key is, and what is marked is what Enter takes', () => {
  const item = (key: string) => ({ key, title: key, type: '', status: '', done: false, url: '' });
  const none = choicesFor('salry page', []), some = choicesFor('pay', [item('TT-1'), item('TT-2')]);
  assert.deepEqual(none.map(c => c.key), ['salry page']); assert.equal(enterTakes('salry page', none, -1), null, 'nothing is marked when nothing was found'); assert.equal(enterTakes('salry page', none, 0), 'salry page', 'unless that line is chosen'); assert.equal(enterTakes('pay', null, 0), null, 'the answer is not there yet');
  assert.equal(enterTakes('pay', some, 0), 'TT-1'); assert.equal(enterTakes('pay', some, 1), 'TT-2'); assert.equal(enterTakes('pay', some, 2), 'pay');
  for (const k of ['TT-9', 'tt-9', 'WEB-T3', 'web-t12']) { assert.ok(isWholeKey(k)); assert.equal(enterTakes(k, null, -1), k); assert.equal(enterTakes(k, choicesFor(k, []), -1), k); assert.equal(leavingTakes(k, null), k); assert.deepEqual(choicesFor(k, []), []); }
  assert.equal(enterTakes('OLD-1', choicesFor('OLD-1', [item('NEW-5')]), 0), 'NEW-5', 'an issue that was moved: what is marked'); assert.equal(leavingTakes('OLD-1', choicesFor('OLD-1', [item('NEW-5')])), 'NEW-5');
  for (const q of ['pay', 'salry page', '', 'TT', 'C123']) assert.equal(leavingTakes(q, choicesFor(q, [item('TT-1')])), null, q); assert.deepEqual(choicesFor('x'.repeat(61), []), []);
});
test('what Atlassian sends back leaves the address at once and is taken once', () => {
  const box = new Map<string, string>(), store = { setItem: (k: string, v: string) => { box.set(k, v); }, getItem: (k: string) => box.get(k) ?? null, removeItem: (k: string) => { box.delete(k); } };
  const shown: string[] = [], history = { state: null, replaceState: (_s: any, _t: string, url?: any) => { shown.push(String(url)); } } as any;
  stashJiraReturn({ pathname: '/jira/connected', search: '?code=C1&state=S1' }, history, store); assert.deepEqual(shown, ['/jira/connected']); assert.deepEqual(takeJiraReturn(store), { state: 'S1', code: 'C1', error: null }); assert.equal(takeJiraReturn(store), null); assert.equal(box.size, 0);
  stashJiraReturn({ pathname: '/jira/connected/', search: '?error=access_denied&state=S2' }, history, store); assert.deepEqual(takeJiraReturn(store), { state: 'S2', code: null, error: 'access_denied' });
  stashJiraReturn({ pathname: '/jira/connected', search: '?code=C3' }, history, store); assert.equal(shown.length, 3, 'also a code without a state leaves the address'); assert.equal(takeJiraReturn(store), null);
  stashJiraReturn({ pathname: '/settings', search: '?code=C4&state=S4' }, history, store); assert.equal(shown.length, 3); assert.equal(takeJiraReturn(store), null);
  box.set('jira_back', JSON.stringify({ state: 'S5', code: 'C5', at: Date.now() - 16 * 60_000 })); assert.equal(takeJiraReturn(store), null, 'too old'); box.set('jira_back', '{'); assert.equal(takeJiraReturn(store), null); assert.equal(takeJiraReturn(null), null);
});

test('the space of a key: Jira keys only', () => {
  assert.deepEqual(['tt-12', ' AB_C-1 ', 'WEB-T3', 'x', null, undefined].map(k => spaceOfKey(k as string)), ['TT', 'AB_C', null, null, null, null]);
});

test('a Zephyr key typed in full is taken as it is, whatever Jira found by its words', () => {
  const item = (key: string) => ({ key, title: 'TT 1', type: 'Story', status: 'To Do', done: false, url: `https://x.atlassian.net/browse/${key}` });
  for (const k of ['TT-T1', 'tt-t1', ' TT-T12 ']) {
    assert.ok(isCaseKey(k));
    assert.equal(enterTakes(k, [{ key: 'TT-1', item: item('TT-1') }], 0), k.trim(), 'not the story Jira found');
    assert.equal(leavingTakes(k, [{ key: 'TT-1', item: item('TT-1') }]), k.trim());
    assert.deepEqual(choicesFor(k, [item('TT-1')]), []);
  }
  assert.ok(!isCaseKey('TT-1') && !isCaseKey('TT-T') && !isCaseKey('pay'));
  // A Jira key still takes the issue it moved to.
  assert.equal(enterTakes('OLD-1', choicesFor('OLD-1', [item('NEW-5')]), 0), 'NEW-5');
});

test('a failed run of a batch that asked for Jira bugs says its bug, the bug of the same failure, or why none', () => {
  assert.deepEqual(batchBugWords('MADE:TT-6'), { text: 'Jira bug', key: 'TT-6' });
  assert.deepEqual(batchBugWords('SAME_AS:TT-6'), { text: 'Same cause as Jira bug', key: 'TT-6' });
  assert.deepEqual(batchBugWords('DUPLICATE:TT-6'), { text: 'Same failure as Jira bug', key: 'TT-6' });
  assert.deepEqual(batchBugWords('STILL_OPEN:TT-3'), { text: 'Already reported, still open in Jira:', key: 'TT-3' });
  assert.match(batchBugWords('NOT_A_FAILURE')!.text, /^No Jira bug: not a real failure/);
  assert.match(batchBugWords('NOT_MADE:JIRA_REFUSED')!.text, /^No Jira bug: Jira did not take it/);
  assert.match(batchBugWords('BATCH_FULL')!.text, /at most 10/);
  for (const m of [null, undefined, '', 'MADE:', 'MADE:<script>', 'TEST_SETUP', 'SOMETHING_NEW']) assert.equal(batchBugWords(m), null, String(m));
});

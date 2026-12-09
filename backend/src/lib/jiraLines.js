// The line on a story, and on a test case, in Jira: what it says and how it is sent. Pure. Every
// word of it is ours: counts, outcomes, browsers and devices, and the names the team gave its
// environments; never a test's name, a step, a data row or anything a site wrote. No date either:
// a line changes only when what it says changes, and the link shows it as it is now. Jira shows the
// lines under the heading "Replayable", so they do not say it again.
import crypto from 'crypto';
import { isIssueKey } from './jira.js';

/** The space of a key ("TT" of "TT-12"), or null. */
export const spaceOf = (key) => (isIssueKey(key) ? key.slice(0, key.lastIndexOf('-')).toUpperCase() : null);
export const isSpace = (s) => typeof s === 'string' && /^[A-Z][A-Z0-9_]{0,19}$/.test(s);

// The same id every time for one story of one workspace: sent again, Jira changes the line it has
// instead of adding one. The workspace's id itself is none of Jira's business.
export const KINDS = ['story', 'case'];
export const globalIdOf = (orgId, key, kind = 'story') => `replayable:${kind}:${crypto.createHash('sha256').update(`${orgId}`).digest('hex').slice(0, 20)}:${key}`;

const n = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * What the line says about a story of the traceability page (lib/traceability.js), or about a
 * story that no test is linked to any more (`story` null), or once the lines stopped (`closed`).
 * → { title, summary, final }: `final` lines are said once and never asked about again.
 */
export function lineOf(story, { days = 30, closed = false, kind = 'story' } = {}) {
  const what = kind === 'case' ? 'test case' : 'story';
  if (closed) return { title: 'Results are no longer sent here', summary: `The results of the tests of this ${what} are in Replayable.`, final: true };
  if (!story || !story.total) return { title: `No tests are linked to this ${what} any more`, summary: `When a test is linked to this ${what} in Replayable, its results show here again.`, final: true };
  const count = (o) => story.testCases.filter(c => c.outcome === o).length;
  const parts = [];
  if (story.ready) parts.push(`Ready, ${story.total === 1 ? 'its test case passed' : `all ${story.total} test cases passed`}`);
  else parts.push(`${story.passed} of ${n(story.total, 'test case')} passed`);
  for (const [o, words] of [['failed', 'failed'], ['blocked', 'could not be run'], ['notChecked', 'checked nothing'], ['knownFault', 'known issue'], ['notRun', `not run in the last ${days} days`], ['running', 'running']]) {
    const c = count(o); if (c) parts.push(`${c} ${words}`);
  }
  // Bugs are Jira's own: the line says only what the tests came to.
  return {
    title: parts.join(' · ').slice(0, 250),
    summary: `The newest result of each environment, browser, device and data row in the last ${days} days counts.`,
    final: false,
  };
}

// A result that is `notRun` here is one of steps the test does not have any more.
const WORD = { failed: 'Failed', blocked: 'Could not be run', notChecked: 'Checked nothing', knownFault: 'Known issue', notRun: 'Not run since the test changed', running: 'Running', passed: 'Passed' };
// A name the team typed, as one plain line.
const named = (v) => String(v ?? '').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
const ORDER = ['failed', 'blocked', 'notChecked', 'knownFault', 'notRun', 'running', 'passed'];
/**
 * What the line on a test case says. `tests`: the tests linked to it, as the traceability page has
 * them ({ outcome, results: [{ outcome, browser, environment, device }], moreResults, bugs }).
 * Where it ran is said by browser, environment and device; data rows are counted, never named.
 */
export function caseLineOf(tests, { days = 30 } = {}) {
  if (!tests?.length) return lineOf(null, { kind: 'case' });
  // Each place (browser, environment, device): the worst of what ran there, and of how many. Several
  // results of one test there are its data rows; of several tests, tests.
  const places = new Map(); let unrun = 0, more = 0;
  for (const [i, t] of tests.entries()) {
    more += Number(t.moreResults) || 0;
    // Still being recorded: not run, as the traceability page says, whatever ran before.
    if (t.recording || !t.results?.length) { unrun += 1; continue; }
    for (const r of t.results) {
      const name = [named(r.browser) || 'Chromium', named(r.environment) ? `on ${named(r.environment)}` : null, named(r.device) ? `(${named(r.device)})` : null].filter(Boolean).join(' ');
      const p = places.get(name) || []; p.push({ test: i, outcome: r.outcome }); places.set(name, p);
    }
  }
  const groups = new Map();
  for (const [name, p] of places) {
    const outcomes = p.map(x => x.outcome), o = ORDER.find(x => outcomes.includes(x)) || 'notRun', n = outcomes.filter(x => x === o).length;
    const byTest = new Set(p.map(x => x.test)).size, of = byTest === 1 ? 'data rows' : byTest === p.length ? 'tests' : 'results';
    const said = p.length > 1 && n < p.length ? `${name} (${n} of ${p.length} ${of})` : name;
    if (!groups.has(o)) groups.set(o, []); groups.get(o).push(said);
  }
  const parts = ORDER.filter(o => groups.has(o)).map(o => `${WORD[o]}: ${groups.get(o).sort().join(', ')}`);
  if (unrun) parts.push(unrun === tests.length ? `Not run in the last ${days} days` : `${n(unrun, 'test')} not run in the last ${days} days`);
  if (more) parts.push(n(more, 'more result'));
  const bugs = new Set(tests.flatMap(t => (t.bugs || []).filter(b => b.status === 'open').map(b => b.key)));
  if (bugs.size) parts.push(n(bugs.size, 'open bug'));
  return { title: parts.join(' · ').slice(0, 250), summary: `The newest result of each browser, environment, device and data row in the last ${days} days.${tests.length > 1 ? ` ${tests.length} tests are linked to this test case.` : ''}`, final: false };
}

/**
 * The remote link Jira keeps on the story. `url`: the story on the traceability page. Never marked
 * resolved: Jira strikes a resolved link through, and "ready" would look cancelled.
 */
export function remoteLink({ orgId, key, line, url, kind = 'story' }) {
  return {
    globalId: globalIdOf(orgId, key, kind),
    application: { type: 'com.replayable', name: 'Replayable' },
    relationship: 'tested by',
    object: { url, title: line.title, summary: line.summary },
  };
}
/** What is compared with what was sent last: a line is written again only when this changes. */
export const sentText = (body) => JSON.stringify([body.object.url, body.object.title, body.object.summary]);

/**
 * Which stories and test cases get which line. `stories`: those of the traceability page; `tests`:
 * its tests (each with `testCase`); `sent`: [{ kind, key }] that have a line of ours; `spaces`: where
 * lines may be written; `on`: false once they were turned off.
 * → [{ kind, key, line }] for each that should have a line now.
 */
export function wanted({ stories, tests = [], sent, spaces, on, days = 30, partial = false }) {
  const allowed = new Set(on ? spaces : []), out = new Map(), id = (kind, key) => `${kind} ${key}`;
  const mine = (key) => isIssueKey(key) && allowed.has(spaceOf(key));
  for (const s of stories) if (mine(s.key)) out.set(id('story', s.key.toUpperCase()), { kind: 'story', key: s.key.toUpperCase(), line: lineOf(s, { days }) });
  const cases = new Map();
  for (const t of tests) { const k = typeof t.testCase === 'string' ? t.testCase.toUpperCase() : null; if (mine(k)) { if (!cases.has(k)) cases.set(k, []); cases.get(k).push(t); } }
  // `partial`: not every test was looked at. A test case's line would leave some of its tests out:
  // test cases are not written at all, neither their lines nor their goodbyes.
  if (!partial) for (const [key, list] of cases) out.set(id('case', key), { kind: 'case', key, line: caseLineOf(list, { days }), testIds: list.map(t => t.id) });
  // One that had a line and is not one of ours any more: the line says so, once.
  for (const { kind, key } of sent) if (!(partial && kind === 'case') && !out.has(id(kind, key))) out.set(id(kind, key), { kind, key, line: allowed.has(spaceOf(key)) ? lineOf(null, { kind }) : lineOf(null, { closed: true, kind }) });
  return [...out.values()];
}

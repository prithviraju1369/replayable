// Every story with the tests behind it, what they came to and the open bugs (backend
// services/traceabilityService.js). The rule, in one sentence, stands on the page: a story is
// verified when everything that counts passed (whether a bug is done is Jira's to say). The
// API's field stays `ready`; the page says "Verified".
import { Picker } from '../ui/Picker';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { ChevronRight, Download, ListTree } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiFetch, fetchEnvironments, fetchTrace } from '../lib/api';
import { notRunWhy, NOT_RUN_YET, OUTCOME, showsTestCaseTile, STORY_BECAUSE, testsById, traceCsv, whereOf, type Outcome, type Trace, type TraceStory, type TraceTest } from '../lib/traceability';
import { useJiraItems, type JiraSeen } from '../lib/jira';
import { JiraName, JiraProblem } from '../components/JiraPick';
import { ZephyrToRecord } from '../components/ZephyrToRecord';
import type { Environment } from '../types';
import { DateTime } from '../ui/format';
import { Badge, Button, Callout, Card, cx, EmptyState, ListToolbar, Page, PageHeader, Pager, Segmented, Select, usePageTitle, usePaging } from '../ui';

type Show = 'all' | 'notReady' | 'ready';
const LINKED_CASE_HINT = 'The key of this test in Zephyr, Xray or TestRail (tools some teams keep their list of test cases in)';
// A test says "Last run passed"; a story's badge, which already says whose it is, the short word.
const OutcomeBadge = ({ outcome, title, short = false }: { outcome: Outcome; title?: string; short?: boolean }) => <Badge tone={OUTCOME[outcome].tone} title={title || OUTCOME[outcome].why}>{short ? OUTCOME[outcome].short : OUTCOME[outcome].label}</Badge>;

function TestLine({ t, days }: { t: TraceTest; days: number }) {
  const bad = t.results.filter(r => r.outcome !== 'passed'), open = t.bugs.filter(b => b.status === 'open');
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm" data-testid="trace-test">
      <Link to={`/tests/${t.id}`} className="text-brand-700 hover:underline min-w-0 break-words">{t.title}</Link>
      <OutcomeBadge outcome={t.outcome} title={t.outcome === 'notRun' ? notRunWhy(t, days) : undefined} />
      {bad.filter(r => !r.outdated).map(r => <Link key={r.runId} to={`/runs/${r.runId}/results`} className="text-xs text-muted underline underline-offset-2 hover:text-ink">{whereOf(r) ? `${OUTCOME[r.outcome].short.toLowerCase()} on ${whereOf(r)}` : 'open the run'}</Link>)}
      {t.results.filter(r => r.outcome === 'passed' && r.notMade).map(r => <span key={`n${r.runId}`} className="text-xs text-muted">{r.notMade} {r.notMade === 1 ? 'check' : 'checks'} not made{whereOf(r) ? ` in ${whereOf(r)}` : ''}</span>)}
      {t.outcome === 'notRun' && notRunWhy(t, days) !== NOT_RUN_YET && <span className="text-xs text-muted">{notRunWhy(t, days)}</span>}
      {open.map(b => <Badge key={b.key} tone="neutral" title="An open bug">{b.key}</Badge>)}
      {t.run && <span className="text-xs text-subtle">Last run <DateTime value={t.run.at} /></span>}
      <span className="text-xs text-subtle">{t.project}</span>
    </div>
  );
}

function StoryCard({ s, of, days, where, open, onToggle, seen }: { seen: Map<string, JiraSeen>; s: TraceStory; of: (ids: string[]) => TraceTest[]; days: number; /** the environment asked for: ready is said of it alone */ where: string | null; open: boolean; onToggle: () => void }) {
  // Each entry is one linked test case, or one test that has none.
  const everyOne = s.testCases.every(c => c.testIds.length === 1);
  return (
    <li data-testid="trace-story" data-story={s.key}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="w-full text-left flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-raised">
        <ChevronRight className={cx('w-4 h-4 shrink-0 text-subtle transition-transform', open && 'rotate-90')} aria-hidden />
        <span className="font-mono text-sm font-medium text-ink">{s.key}</span>
        <Badge tone={s.ready ? 'success' : 'neutral'} title="A story is verified when all its tests passed">{s.ready ? 'Verified' : 'Not verified'}{where ? ` on ${where}` : ''}</Badge>
        {/* The story's own word first, then why, as one sentence: "Not verified" "because a test failed". */}
        {!s.ready && s.outcome !== 'passed' && <Badge tone={OUTCOME[s.outcome].tone} title={OUTCOME[s.outcome].why}>{STORY_BECAUSE[s.outcome]}</Badge>}
        <span className="text-xs text-muted">{s.passed} of {s.total} {everyOne ? (s.total === 1 ? 'test' : 'tests') : (s.total === 1 ? 'linked test case' : 'linked test cases')} passed</span>
        {s.openBugs.map(k => <Badge key={k} tone="neutral" title="An open bug">{k}</Badge>)}
      </button>
      <div className="px-4 pl-11 -mt-2 pb-2 empty:hidden"><JiraName jiraKey={s.key} seen={seen} /></div>
      {open && (
        <div className="px-4 pb-4 pl-11 space-y-3">
          {s.testCases.map(c => (
            <div key={c.key ?? c.testIds[0]} className="border-l-2 border-line pl-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted mb-1">{c.key ? <><span title={LINKED_CASE_HINT}>Linked test case</span><span className="font-mono font-medium text-ink" title={LINKED_CASE_HINT}>{c.key}</span><JiraName jiraKey={c.key} seen={seen} /></> : <span title={LINKED_CASE_HINT}>Not linked to a test case</span>}{c.testIds.length > 1 && <span>{c.testIds.length} tests share it: it passed only when all of them passed</span>}</div>
              <div className="space-y-1">{of(c.testIds).map(t => <TestLine key={t.id} t={t} days={days} />)}</div>
            </div>
          ))}
        </div>
      )}
    </li>
  );
}

export function Traceability() {
  usePageTitle('Traceability');
  const { projects } = useApp();
  const [params, setParams] = useSearchParams();
  const projectId = params.get('project') || '', environmentId = params.get('environment') || '', asked = params.get('story') || '';
  const [trace, setTrace] = useState<Trace | null>(null);
  const [error, setError] = useState('');
  const [environments, setEnvironments] = useState<Environment[]>([]);
  const [search, setSearch] = useState(asked);
  const [show, setShow] = useState<Show>('all');
  const [open, setOpen] = useState<Set<string>>(new Set(asked ? [asked] : []));
  const newest = useRef(0);
  const choose = (k: string, v: string) => setParams(p => { const n = new URLSearchParams(p); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  useEffect(() => { fetchEnvironments().then(d => setEnvironments(d.environments)).catch(() => {}); }, []);
  // Whether results go to a test management tool (Zephyr): only then, or when a test already carries a key,
  // does the page count the tests without a linked test case. A person without such a tool never meets the words.
  const [toolConnected, setToolConnected] = useState(false);
  useEffect(() => { let live = true; apiFetch<{ zephyr: { on?: boolean } }>('/zephyr').then(d => { if (live) setToolConnected(!!d.zephyr?.on); }).catch(() => {}); return () => { live = false; }; }, []);
  useEffect(() => {
    const mine = ++newest.current;
    // Never the answer to another question while this one is being asked.
    setError(''); setTrace(null);
    fetchTrace({ projectId, environmentId }).then(t => { if (mine === newest.current) setTrace(t); }).catch(err => { if (mine === newest.current) { setTrace(null); setError(err.message || 'It could not be read'); } });
  }, [projectId, environmentId]);
  const q = search.trim().toLowerCase();
  const hit = (t: TraceTest) => [t.title, t.testCase, t.project, ...t.bugs.map(b => b.key)].some(x => (x || '').toLowerCase().includes(q));
  const of = useMemo(() => testsById(trace || { tests: [] }), [trace]);
  const stories = useMemo(() => (trace?.stories || []).filter(s => (show === 'all' || s.ready === (show === 'ready')) && (!q || s.key.toLowerCase().includes(q) || s.testCases.some(c => of(c.testIds).some(hit)))), [trace, of, show, q]);
  const loose = useMemo(() => of(trace?.noStory || []).filter(t => !q || hit(t)), [trace, of, q]);
  const paging = usePaging(stories, `${q}|${show}|${projectId}|${environmentId}`), loosePaging = usePaging(loose, `${q}|${projectId}|${environmentId}`);
  // Names of what stands on the page now: what is open, and the bugs of it.
  const { seen, problem: noNames } = useJiraItems(paging.rows.flatMap(x => [x.key, ...(open.has(x.key) ? x.testCases.map(c => c.key) : [])]));
  const csv = () => {
    if (!trace) return;
    const url = URL.createObjectURL(new Blob(['\ufeff', traceCsv(trace)], { type: 'text/csv;charset=utf-8' })), a = document.createElement('a');
    a.href = url; a.download = `traceability-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const s = trace?.summary;
  return (
    <Page>
      <PageHeader title="Traceability" meta="Which of your stories (tickets) are tested, by which tests, and which bugs were found. You link a test to its story on the test's own page."
        actions={<Button variant="secondary" onClick={csv} disabled={!trace || !(trace.stories.length || trace.noStory.length)}><Download className="w-4 h-4" aria-hidden /> Download as spreadsheet</Button>} />
      {error && <Callout tone="danger" title="This could not be read"><p>{error}</p></Callout>}
      {trace?.truncated && <Callout tone="warning" title={`Only the first ${trace.truncated} tests are here`}><p>Not every test was looked at, so no story is called verified.</p></Callout>}
      {s && s.tests > 0 && (
        <div className={cx('grid grid-cols-2 gap-3 mb-4', showsTestCaseTile(s, toolConnected) ? 'lg:grid-cols-4' : 'lg:grid-cols-3')} data-testid="trace-summary">
          {[[`${s.ready} of ${s.stories}`, s.stories === 1 ? 'story verified' : 'stories verified', 'A story is verified when all its tests passed'], [String(s.openBugs), s.openBugs === 1 ? 'open bug' : 'open bugs', 'Bugs found by these tests that are not closed yet'], [String(s.withoutStory), s.withoutStory === 1 ? 'test not linked to a story' : 'tests not linked to a story', 'Link a test to its story on the test\'s own page'], [String(s.withoutTestCase), s.withoutTestCase === 1 ? 'test not linked to a test case in your tool' : 'tests not linked to a test case in your tool', LINKED_CASE_HINT]].slice(0, showsTestCaseTile(s, toolConnected) ? 4 : 3).map(([n, l, hint]) => <Card key={l} className="px-4 py-3"><div title={hint}><div className="text-xl font-semibold text-ink tabular-nums">{n}</div><div className="text-xs text-muted">{l}</div></div></Card>)}
        </div>
      )}
      <ListToolbar search={search} onSearch={setSearch} placeholder="Story, linked test case, test or bug">
        <Picker value={projectId} onChange={v => choose('project', v)} label="Project" className="!w-44" searchPlaceholder="Find a project" recentKey="project" items={[{ value: '', label: 'Every project' }, ...projects.map(p => ({ value: p.id, label: p.name }))]} />
        <Select value={environmentId} onChange={e => choose('environment', e.target.value)} aria-label="Environment" className="w-44"><option value="">Every environment</option>{environments.map(e => <option key={e.id} value={e.id}>{e.name}</option>)}</Select>
        <Segmented<Show> value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'notReady', label: 'Not verified' }, { value: 'ready', label: 'Verified' }]} />
      </ListToolbar>
      <p className="text-xs text-muted mb-3">A story is verified when all its tests passed. What counts is each test's newest result on every environment, browser, screen size and data row in the last {trace?.days ?? 30} days. A test that was changed has to run again.</p>
      {!trace && !error ? <div className="h-40 rounded-xl bg-raised animate-pulse" aria-busy="true" aria-label="Loading" /> : trace && !trace.stories.length ? (
        <EmptyState icon={<ListTree />} title="No test is linked to a story yet" hint="Open a test and add its story under “Tags and links”. If you keep test cases in Zephyr, Xray or TestRail, add that key as the linked test case too. Keys that stand in the test's title are offered there." action={<Link to="/projects" className="text-brand-600 hover:underline">Go to your projects</Link>} />
      ) : trace && (
        <Card className="overflow-hidden">
          {stories.length ? <ul className="divide-y divide-line">{paging.rows.map(x => <StoryCard key={x.key} s={x} seen={seen} of={of} days={trace.days} where={environments.find(e => e.id === environmentId)?.name ?? null} open={open.has(x.key)} onToggle={() => setOpen(o => { const n = new Set(o); if (!n.delete(x.key)) n.add(x.key); return n; })} />)}</ul> : <p className="px-4 py-6 text-sm text-muted">No story matches.</p>}
          <Pager paging={paging} noun="stories" className="border-t border-line px-4 py-2" />
        </Card>
      )}
      <JiraProblem problem={noNames} />
      {loose.length > 0 && show !== 'ready' && (
        <section className="mt-6" aria-label="Tests not linked to a story">
          <h2 className="text-sm font-semibold text-ink mb-2">Tests not linked to a story ({loose.length})</h2>
          <Card className="overflow-hidden"><ul className="divide-y divide-line">{loosePaging.rows.map(t => <li key={t.id} className="px-4 py-2.5">{t.testCase && <span className="font-mono text-xs text-ink mr-2" title={LINKED_CASE_HINT}>{t.testCase}</span>}<TestLine t={t} days={trace!.days} /></li>)}</ul><Pager paging={loosePaging} noun="tests" className="border-t border-line px-4 py-2" /></Card>
        </section>
      )}
      {show !== 'ready' && <ZephyrToRecord q={q} />}
    </Page>
  );
}

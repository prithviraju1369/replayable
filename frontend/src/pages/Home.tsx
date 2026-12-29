// Home: the workspace at a glance. What is failing, what ran lately, and the one next step.
import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { Sparkles, ArrowRight, ChevronRight, CheckCircle2, FolderPlus, Circle, FolderOpen, Chrome, Plug, Check, Info } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { useWorkspaceStats, passRate, failingTests, uncheckedTests, testsThatRan, runTime, DAY, runOrder, stoppedTests } from '../lib/workspaceStats';
import { PASS_RATE_RULE, passRateLine, NO_CHECKS, NO_CHECKS_WHY, passedWithoutChecks } from '../lib/passRate';
import { NO_CHECKS_MEANS } from '../lib/runWords';
import { fixedIssue } from '../lib/knownFault';
import type { Run } from '../types';
import { GettingStarted } from '../components/GettingStarted';
import { RecordMenu } from '../components/RecordMenu';
import { RanOnBadge } from '../components/RanOnBadge';
import { PassFailChart, ChartLegend, RunDot, RunStrip, ProjectMark, triggerLabel, runDurationMs } from '../ui/RunViz';
import { DateTime, Duration } from '../ui/format';
import { Button, Page, usePageTitle, runLabel, shownRunStatus, cx } from '../ui';
import { useRecorderStatus } from '../lib/useRecorderStatus';
import { AddToChromeLink, ConnectRecorderButton, RecorderNextStep, RecorderStatusLine } from '../components/ConnectRecorder';

type ProjectRun = Run & { project_id: string; project_name: string };

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Kpi({ label, value, sub, tone, rule }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'danger' | 'success'; /** how the number is counted, said in a tooltip beside the label */ rule?: string }) {
  return (
    <div className="px-5 py-4 min-w-0">
      <div className="text-xs font-medium text-muted inline-flex items-center gap-1">{label}{rule && <span tabIndex={0} role="img" aria-label={rule} title={rule} data-testid="pass-rate-rule" className="inline-flex text-subtle hover:text-ink cursor-help"><Info className="w-3.5 h-3.5" aria-hidden /></span>}</div>
      <div className={cx('mt-1 text-[28px] leading-8 font-semibold tracking-tight tabular-nums', tone === 'danger' ? 'text-danger-fg' : 'text-ink')}>{value}</div>
      {sub && <div className="mt-1 text-xs text-subtle truncate">{sub}</div>}
    </div>
  );
}

function Panel({ title, meta, action, children, className, bodyClass }: { title: ReactNode; meta?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; bodyClass?: string }) {
  return (
    <section className={cx('rounded-xl border border-line bg-card shadow-sm flex flex-col min-w-0', className)}>
      <header className="flex items-center justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          {meta && <div className="text-xs text-muted mt-0.5">{meta}</div>}
        </div>
        {action}
      </header>
      <div className={cx('flex-1 min-h-0', bodyClass)}>{children}</div>
    </section>
  );
}

// A workspace with no project yet (a fresh sign-up lands here): the way in is the recorder,
// so the first action follows its state in this browser. The first recording creates the
// project; "Create a project" stays as the quieter way.
function EmptyWorkspace({ name, onNew }: { name: string; onNew: () => void }) {
  const status = useRecorderStatus();
  const s = status.state;
  const steps = [
    { icon: <Chrome />, title: 'Add the recorder', hint: 'A small free add-on for Chrome, Edge or Brave. It turns what you click and type into the steps of a test.', done: s === 'signedOut' || s === 'connected' || s === 'legacy' },
    { icon: <Plug />, title: 'Connect it', hint: `One click signs it in to ${name}. Nothing to copy or type.`, done: s === 'connected' },
    { icon: <Circle className="fill-current text-recording" />, title: 'Record a test', hint: 'Open your site, click the Replayable icon and press Record. Then run it anywhere.', done: false },
  ];
  return (
    <Page className="qa-fade-up">
      <div className="rounded-2xl border border-line bg-card shadow-sm overflow-hidden">
        <div className="px-6 sm:px-10 pt-10 pb-8 qa-auth-bg">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="text-xs font-medium text-brand-700">Welcome to {name}</div>
            <RecorderStatusLine status={status} />
          </div>
          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold tracking-tight text-ink max-w-xl">Catch broken flows before your customers do.</h1>
          <p className="mt-2 text-sm text-muted max-w-xl">To make a test you add a small Chrome add-on (the recorder) and use your site once. To run tests you use your own computer or the cloud.</p>
          <div className="mt-6 flex flex-wrap items-start gap-2">
            <RecorderNextStep status={status} className={s === 'unsupported' ? 'w-full max-w-xl' : undefined} />
            {s !== 'unsupported' && s !== 'checking' && <Button variant="secondary" onClick={onNew}><FolderPlus /> Create a project</Button>}
          </div>
          {s === 'unsupported' && <div className="mt-3"><Button variant="secondary" onClick={onNew}><FolderPlus /> Create a project</Button></div>}
          {s !== 'unsupported' && <a href="/welcome" className="mt-4 inline-block text-xs text-muted hover:text-ink underline-offset-2 hover:underline">Walk me through it step by step</a>}
        </div>
        <ol className="grid grid-cols-1 md:grid-cols-3 border-t border-line divide-y md:divide-y-0 md:divide-x divide-line">
          {steps.map((st, i) => (
            <li key={st.title} className="p-6">
              <div className="flex items-center gap-2.5">
                <span className={cx('grid place-items-center w-8 h-8 rounded-lg ring-1 [&>svg]:w-4 [&>svg]:h-4', st.done ? 'bg-success-bg ring-success-border text-success-fg' : 'bg-raised ring-line text-muted')}>{st.done ? <Check /> : st.icon}</span>
                <span className="text-xs font-medium text-subtle">{st.done ? 'Done' : `Step ${i + 1}`}</span>
              </div>
              <div className="mt-3 text-sm font-semibold text-ink">{st.title}</div>
              <p className="mt-1 text-[13px] text-muted leading-snug">{st.hint}</p>
            </li>
          ))}
        </ol>
      </div>
      <p className="mt-4 text-center text-xs text-subtle">Rather describe a test in words? <Link to="/agent" className="text-muted hover:text-ink hover:underline">Use Ask Replayable</Link></p>
      <p className="mt-1.5 text-center text-xs text-subtle">Already have tests in Playwright, Selenium, Cypress or another framework? <Link to="/from-code" className="text-muted hover:text-ink hover:underline">Bring tests from code</Link></p>
    </Page>
  );
}

// On a workspace that has tests: a slim strip only when the recorder here needs connecting.
const STRIP_HIDDEN = 'qa_recorder_strip_hidden';
function RecorderStrip() {
  const status = useRecorderStatus();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(STRIP_HIDDEN) === '1'; } catch { return false; } });
  if (status.state === 'missing' && !hidden) {
    return (
      <section aria-label="Chrome recorder" className="rounded-xl border border-brand-200 bg-brand-50 px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <span className="grid place-items-center w-9 h-9 shrink-0 rounded-lg bg-card text-brand-600 ring-1 ring-brand-200"><Chrome className="w-4 h-4" aria-hidden /></span>
        <div className="min-w-0 flex-1 basis-52">
          <div className="text-sm font-medium text-ink">Record tests in your own browser with the Replayable Recorder (free)</div>
          <div className="text-xs text-muted">A small add-on for Chrome. Use your site once; every click and typed word becomes a step you can replay here.</div>
        </div>
        <AddToChromeLink />
        <button type="button" className="text-xs text-muted hover:text-ink" onClick={() => { try { localStorage.setItem(STRIP_HIDDEN, '1'); } catch { /* private window */ } setHidden(true); }}>Not now</button>
      </section>
    );
  }
  if (status.state !== 'signedOut') return null;
  return (
    <section aria-label="Recorder" className="rounded-xl border border-line bg-card shadow-sm px-5 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-ink">The recorder in this browser is not connected</div>
        <div className="text-xs text-muted">Connect it so what you record is saved to this workspace.</div>
      </div>
      <ConnectRecorderButton status={status} size="sm" />
    </section>
  );
}

export function Home() {
  usePageTitle('Home');
  const navigate = useNavigate();
  const { projects, isLoading } = useApp();
  const { user, org, viewOnly } = useAuth();
  const { stats, loading } = useWorkspaceStats(projects);

  const allRuns: ProjectRun[] = useMemo(() => projects.flatMap(p => (stats[p.id]?.runs || []).map(r => ({ ...r, project_id: p.id, project_name: p.name }))), [projects, stats]);
  const now = Date.now();
  const testCount = projects.reduce((n, p) => n + (stats[p.id]?.sessions.length || 0), 0);
  const week = allRuns.filter(r => runTime(r) >= now - 7 * DAY);
  const prevWeek = allRuns.filter(r => runTime(r) >= now - 14 * DAY && runTime(r) < now - 7 * DAY);
  const rate = passRate(allRuns, now - 7 * DAY);
  const prevRate = passRate(allRuns, now - 14 * DAY, now - 7 * DAY);
  const failing = useMemo(() => projects.flatMap(p => failingTests(stats[p.id]?.runs || []).map(f => ({ ...f, project: p }))).sort((a, b) => runTime(b.run) - runTime(a.run)), [projects, stats]);
  // Tests whose last run did every step and checked nothing: not failing, and not "all clear" either.
  const unchecked = useMemo(() => projects.flatMap(p => uncheckedTests(stats[p.id]?.runs || []).map(f => ({ ...f, project: p }))).sort((a, b) => runTime(b.run) - runTime(a.run)), [projects, stats]);
  // Stopped by a person in their newest run this week: not failed, and not said to have passed.
  const stopped = useMemo(() => projects.reduce((n, p) => n + stoppedTests(stats[p.id]?.runs || []).filter(f => runTime(f.run) >= Date.now() - 7 * DAY).length, 0), [projects, stats]);
  const ran = useMemo(() => projects.reduce((n, p) => n + testsThatRan(stats[p.id]?.runs || []), 0), [projects, stats]);
  const recent = useMemo(() => [...allRuns].sort((a, b) => runOrder(b) - runOrder(a)).slice(0, 8), [allRuns]);
  const running = allRuns.filter(r => r.status === 'running').length;
  const queuedNow = allRuns.filter(r => r.status === 'queued').length;

  const first = (user?.name || '').trim().split(/\s+/)[0];
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

  if (isLoading) return <Page><div className="h-8 w-64 rounded bg-raised animate-pulse" /><div className="mt-6 h-28 rounded-xl bg-raised animate-pulse" /></Page>;
  if (projects.length === 0) return <EmptyWorkspace name={org?.name || 'your workspace'} onNew={() => navigate('/projects?new=1')} />;

  const delta = rate != null && prevRate != null ? rate - prevRate : null;
  const pending = loading && allRuns.length === 0;
  const rateLine = passRateLine(week, rate);

  return (
    <Page className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4 qa-fade-up">
        <div className="min-w-0">
          <div className="text-xs font-medium text-subtle">{today}</div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-ink">{greeting()}{first ? `, ${first}` : ''}</h1>
          <p className="mt-1 text-sm text-muted">
            {pending ? 'Gathering the latest runs…' : failing.length > 0 ? `The last run of ${failing.length} ${failing.length === 1 ? 'test' : 'tests'} failed in ${org?.name || 'the workspace'}.${unchecked.length ? ` ${unchecked.length} more ${unchecked.length === 1 ? 'checks' : 'check'} nothing yet.` : ''}`
              : unchecked.length > 0 ? <span data-testid="home-no-checks">{ran} {ran === 1 ? 'test' : 'tests'} ran. {ran === 1 ? 'It checks' : `${unchecked.length} of them ${unchecked.length === 1 ? 'checks' : 'check'}`} nothing yet.</span>
              : stopped > 0 ? <span data-testid="home-stopped">No test’s last result is a failure. {stopped} {stopped === 1 ? 'test was' : 'tests were'} stopped before {stopped === 1 ? 'it' : 'they'} finished.</span>
              : week.length > 0 ? 'Every test that ran this week passed in its last run.' : 'Nothing has run this week yet.'}
            {!pending && stopped > 0 && (failing.length > 0 || unchecked.length > 0) && ` ${stopped} ${stopped === 1 ? 'test was' : 'tests were'} stopped before ${stopped === 1 ? 'it' : 'they'} finished.`}
            {running > 0 && <span className="ml-1 text-info-fg">{running} running now.</span>}
            {queuedNow > 0 && <span className="ml-1 text-info-fg">{queuedNow} waiting to run.</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!viewOnly && <Button variant="ghost" onClick={() => navigate('/agent')} title="Describe a test in words and Ask Replayable builds its steps"><Sparkles /> Ask Replayable</Button>}
          <RecordMenu />
        </div>
      </header>

      <RecorderStrip />
      <GettingStarted onNewProject={() => navigate('/projects?new=1')} />

      <section aria-label="Key numbers" className="grid grid-cols-2 lg:grid-cols-4 rounded-xl border border-line bg-card shadow-sm divide-line [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0 [&>*:nth-child(even)]:border-l lg:[&>*:not(:first-child)]:border-l">
        <Kpi label="Tests" value={pending ? '–' : testCount} sub={`in ${projects.length} ${projects.length === 1 ? 'project' : 'projects'}`} />
        <Kpi label="Runs, last 7 days" value={pending ? '–' : week.length} sub={prevWeek.length || week.length ? `${prevWeek.length} the week before` : 'None yet'} />
        <Kpi label="Pass rate, 7 days" rule={PASS_RATE_RULE} value={rate == null ? '–' : `${rate}%`} sub={rate == null && rateLine ? 'No run had a check yet' : delta == null ? 'Of finished runs' : delta === 0 ? 'Same as the week before' : `${delta > 0 ? '+' : ''}${delta} points on the week before`} />
        <Kpi label="Last run failed" value={pending ? '–' : failing.length} tone={failing.length ? 'danger' : undefined} sub={failing.length ? (failing.length === 1 ? 'Test that needs attention' : 'Tests that need attention') : 'No test’s last run failed'} />
      </section>
      {/* How the pass rate is counted, printed (a tooltip is not seen on a phone or by keyboard). */}
      {rateLine && <p className="!mt-2 px-1 text-xs text-muted" data-testid="pass-rate-line">{rateLine.text}{rateLine.addCheck && <> <Link to="/guide#checks" className="underline hover:text-ink">How to add a check</Link></>}</p>}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Panel className="lg:col-span-2" title="Runs per day" meta="Finished runs in the last 14 days, all projects" action={<ChartLegend runs={allRuns} days={14} />} bodyClass="px-3 pb-4">
          <div className="relative">
            <PassFailChart runs={allRuns} days={14} height={220} />
            {!pending && allRuns.filter(r => runTime(r) >= now - 14 * DAY).length === 0 && (
              <div className="absolute inset-0 grid place-items-center text-center"><div className="rounded-lg bg-card/90 px-4 py-3 text-sm text-muted">No runs in the last 14 days. Open a test and press Run test.</div></div>
            )}
          </div>
        </Panel>

        <Panel title="Needs attention" meta={[failing.length ? `Last run failed: ${failing.length} ${failing.length === 1 ? 'test' : 'tests'}` : '', unchecked.length ? `${failing.length ? 'check' : 'Check'} nothing yet: ${unchecked.length}` : ''].filter(Boolean).join(' · ') || undefined} bodyClass="pb-2">
          {failing.length === 0 && unchecked.length === 0 ? (
            <div className="h-full grid place-items-center px-5 pb-6 text-center">
              <div>
                <CheckCircle2 className="w-8 h-8 mx-auto text-success-fg" aria-hidden />
                <div className="mt-2 text-sm font-medium text-ink">{pending ? 'Checking…' : stopped ? 'Nothing failed' : 'All clear'}</div>
                <div className="text-xs text-muted">{pending ? '' : stopped ? `The last run of ${stopped} ${stopped === 1 ? 'test' : 'tests'} was stopped, so it has no result.` : 'No test’s last run failed.'}</div>
              </div>
            </div>
          ) : (
            <ul className="max-h-[236px] overflow-y-auto">
              {failing.slice(0, 20).map(f => (
                <li key={f.session.id}>
                  <Link to={`/runs/${f.run.id}/results`} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-raised/60 focus-visible:outline-none focus-visible:bg-raised">
                    <RunDot status="failed" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-ink truncate">{f.session.title}</div>
                      <div className="text-xs text-muted truncate">{f.project.name} · {/* the same step number as the run's page ("Failed at step 7"): never worked out from counts */}{f.run.first_failed_step ? `failed at step ${f.run.first_failed_step}` : fixedIssue(f.run)?.why || 'failed'} · <DateTime value={f.run.completed_at || f.run.started_at} /></div>
                      {/* The run page's own headline in one sentence: the first cause, the same on every screen. */}
                      {f.run.failure_line && <div className="text-xs text-danger-fg line-clamp-2" data-testid="home-failure-line">{f.run.failure_line}</div>}
                    </div>
                    <ChevronRight className="w-4 h-4 text-subtle group-hover:text-ink shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
              {/* Then the tests that passed and check nothing: they cannot fail when the page is wrong. */}
              {unchecked.length > 0 && (
                <li className="px-5 pt-2.5 pb-1 text-xs text-warning-fg" data-testid="home-unchecked-why">{NO_CHECKS_MEANS} <Link to="/guide#checks" className="underline hover:text-ink">How to add a check</Link></li>
              )}
              {unchecked.slice(0, 20).map(f => (
                <li key={f.session.id} data-testid="home-unchecked">
                  <Link to={`/tests/${f.session.id}`} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-raised/60 focus-visible:outline-none focus-visible:bg-raised">
                    <RunDot status="warned" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-ink truncate">{f.session.title}</div>
                      <div className="text-xs text-muted truncate">{f.project.name} · <span className="text-warning-fg">checks nothing yet</span> · last run <DateTime value={f.run.completed_at || f.run.started_at} /></div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-subtle group-hover:text-ink shrink-0" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Panel className="lg:col-span-2" title="Recent runs" meta="Across every project" bodyClass="pb-2">
          {recent.length === 0 ? (
            <div className="px-5 pb-6 text-sm text-muted">{pending ? 'Loading…' : 'No runs yet. Open a test and press Run test, or start a batch.'}</div>
          ) : (
            <ul>
              {recent.map(r => (
                <li key={r.id} className="border-t border-line first:border-t-0">
                  <Link to={`/runs/${r.id}/results`} className="group flex items-center gap-3 px-5 py-2.5 hover:bg-raised/60 focus-visible:outline-none focus-visible:bg-raised">
                    <RunDot status={shownRunStatus(r)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[13px] font-medium text-ink truncate">{r.session_title || 'Untitled test'}</span>
                        {r.label && <span className="text-xs text-muted truncate">{r.label}</span>}
                        <span className="hidden sm:inline text-xs text-subtle truncate">{r.project_name}</span>
                      </div>
                      <div className="text-xs text-muted truncate" data-testid="recent-run-verdict">{fixedIssue(r)?.title || runLabel(r)}{passedWithoutChecks(r) && !r.no_checks && <span className="text-warning-fg" title={NO_CHECKS_WHY}> ({NO_CHECKS})</span>} · {triggerLabel(r.triggered_by)}{r.passed_count != null && r.result_count ? ` · ${r.passed_count}/${r.expected_steps ?? r.result_count} steps` : ''}</div>
                      {/* Red while every step passed: how to clear it is said with it (lib/knownFault.ts). */}
                      {fixedIssue(r) && <div className="text-xs text-muted truncate" title={fixedIssue(r)!.clear} data-testid="recent-run-fixed-issue">{fixedIssue(r)!.clear}</div>}
                    </div>
                    <RanOnBadge execution={r.execution} short className="hidden md:inline-flex" />
                    <div className="text-right shrink-0 w-20">
                      <div className="text-xs text-ink"><DateTime value={r.started_at || r.stopped_at || null} /></div>
                      <Duration ms={runDurationMs(r)} className="text-[11px] text-subtle tabular-nums" />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title="Projects" action={<Link to="/projects" className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline">All projects <ArrowRight className="w-3 h-3" /></Link>} bodyClass="pb-2">
          <ul>
            {projects.slice(0, 6).map(p => {
              const s = stats[p.id];
              return (
                <li key={p.id} className="border-t border-line first:border-t-0">
                  <Link to={`/projects/${p.id}/tests`} className="flex items-center gap-3 px-5 py-2.5 hover:bg-raised/60 focus-visible:outline-none focus-visible:bg-raised">
                    <ProjectMark name={p.name} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium text-ink truncate" title={p.name}>{p.name}</div>
                      <div className="text-xs text-muted">{s ? `${s.sessions.length} ${s.sessions.length === 1 ? 'test' : 'tests'}${s.passRate7 != null ? ` · ${s.passRate7}% passed` : ''}` : '…'}</div>
                    </div>
                    {s && <RunStrip runs={s.runs} slots={10} />}
                  </Link>
                </li>
              );
            })}
          </ul>
          {projects.length === 0 && <div className="px-5 pb-4 text-sm text-muted flex items-center gap-2"><FolderOpen className="w-4 h-4" /> No projects</div>}
        </Panel>
      </div>
    </Page>
  );
}

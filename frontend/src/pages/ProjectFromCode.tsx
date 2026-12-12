// The "From code" tab of a project: try the tests that came over, see which failed, give
// what happened back to the agent, and what did not come over. (backend
// services/codeImportService.js status / forAgent.)
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Play, RotateCw, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { fetchCodeForAgent, fetchCodeImport, saveCodeValues, triggerRun } from '../lib/api';
import { Badge, Button, Callout, EmptyState, Input, Section, usePageTitle, cx, NOTHING_CHECKED_WHY, KNOWN_FAULT, knownFaultWhy } from '../ui';
import { DateTime } from '../ui/format';
import { useConfirm } from '../ui/confirm';
import { fetchRunRoute } from '../lib/useRunRoute';
import { AccountLine, CopyButton, NotBrought, Opens, count } from '../components/fromCode/parts';
import type { CodeImportStatus } from '../types';

type Test = CodeImportStatus['tests'][number];
type State = 'running' | 'waiting' | 'failed' | 'knownFault' | 'nothing' | 'passed' | 'changed' | 'never';
const stateOf = (t: Test): State => t.waiting ? 'waiting' : t.running ? 'running' : !t.lastRun ? 'never' : t.lastRun.outdated ? 'changed' : t.lastRun.status === 'failed' ? 'failed' : t.lastRun.knownFault ? 'knownFault' : t.lastRun.noChecks ? 'nothing' : 'passed';
const SHOWN: Record<State, { label: string; tone: 'info' | 'danger' | 'warning' | 'success' | 'neutral' }> = {
  running: { label: 'Running', tone: 'info' }, waiting: { label: 'Waiting', tone: 'neutral' }, changed: { label: 'Changed, not run yet', tone: 'neutral' }, failed: { label: 'Failed', tone: 'danger' }, knownFault: { label: KNOWN_FAULT, tone: 'warning' }, nothing: { label: 'Nothing checked', tone: 'warning' }, passed: { label: 'Passed', tone: 'success' }, never: { label: 'Not run yet', tone: 'neutral' },
};
const ORDER: State[] = ['failed', 'knownFault', 'nothing', 'running', 'waiting', 'changed', 'never', 'passed'];

export function ProjectFromCode() {
  const { projectId = '' } = useParams();
  usePageTitle('From code');
  const { viewOnly } = useAuth();
  const confirm = useConfirm();
  const [data, setData] = useState<CodeImportStatus | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState('');
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const alive = useRef(true);

  const load = useCallback(() => fetchCodeImport(projectId).then(r => { if (alive.current) { setData(r.codeImport); setError(''); } }).catch(err => { if (alive.current) setError(err.message || 'This page could not be loaded'); }), [projectId]);
  useEffect(() => { alive.current = true; load(); return () => { alive.current = false; }; }, [load]);
  const going = (data?.tests || []).some(t => t.running) || starting;
  // The numbers above the tabs follow while runs start and end.
  const states = (data?.tests || []).map(t => `${t.running}${t.waiting}${t.lastRun?.id || ''}`).join();
  const before = useRef('');
  useEffect(() => { if (before.current && before.current !== states) window.dispatchEvent(new Event('qa:tests-changed')); before.current = states; }, [states]);
  useEffect(() => { if (!going) return; const id = setInterval(load, 4000); return () => clearInterval(id); }, [going, load]);

  if (error && !data) return <Callout tone="danger">{error}</Callout>;
  if (data === undefined) return <div className="space-y-2" aria-busy="true" aria-label="Loading">{[0, 1, 2].map(i => <div key={i} className="h-20 rounded-lg bg-raised animate-pulse" />)}</div>;
  if (data === null) return <EmptyState title="No tests of this project came from code" hint="Your coding agent can read your Playwright, Selenium, Cypress or other tests and write a file that Replayable makes tests of." action={viewOnly ? undefined : <Link to={`/from-code?project=${projectId}`} className="text-brand-600 hover:underline">Bring tests from code</Link>} />;

  const tests = data.tests.filter(t => !t.shared), shared = data.tests.filter(t => t.shared);
  const by = (s: State) => tests.filter(t => stateOf(t) === s);
  const failed = by('failed'), passed = by('passed'), nothing = by('nothing'), changed = by('changed'), never = [...changed, ...by('never')], running = [...by('running'), ...by('waiting')];
  const tried = failed.length + passed.length + nothing.length;
  const lost = data.tests.filter(t => t.lost.length);
  const left = data.parts.flatMap(p => p.notConverted);
  const notBrought = left.length + lost.reduce((n, t) => n + t.lost.length, 0);
  const gone = data.parts.flatMap(p => p.gone || []);

  // A few at a time: each one is a request, and the first refusal (nothing to run on, a value
  // that is missing) is everybody's.
  async function tryThem(which: Test[]) {
    const route = await fetchRunRoute({ sessionId: which[0].id }).catch(() => null);
    const place = route?.place === 'computer' && route.computer ? `They run on ${route.computer.name}${which.length > 1 ? ', one after another' : ''}.` : route?.place === 'cloud' ? 'They run in the cloud.' : route?.place === 'none' ? 'Nothing can run them right now: see “Where tests run”.' : '';
    if (!(await confirm({ title: `Run ${which.length === 1 ? 'this test' : `${which.length} tests`} once?`, message: `${place.replace('They run', which.length === 1 ? 'It runs' : 'They run').replace('run them', which.length === 1 ? 'run it' : 'run them')} The first run finds every element on your site.`.trim(), confirmLabel: `Run ${count(which.length, 'test')}` }))) return;
    setStarting(true); setRefused('');
    const queue = [...which];
    let stop = '';
    let started = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let t = queue.shift(); t && !stop; t = queue.shift()) {
        try { await triggerRun(t.id); started++; } catch (err: any) { if (!stop) stop = `“${t.title}” could not be started: ${err.message || 'the run was refused'}`; }
      }
    }));
    if (stop) setRefused(stop);
    if (started) toast.success(`${count(started, 'run')} started`);
    await load();
    setStarting(false);
  }

  async function saveValues() {
    const given = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== ''));
    if (!Object.keys(given).length) return;
    setSaving(true);
    try { await saveCodeValues(projectId, given); toast.success(Object.keys(given).length === 1 ? 'The value is saved' : 'The values are saved'); setValues({}); setChanging(false); await load(); }
    catch (err: any) { toast.error(err.message || 'The values could not be saved'); }
    finally { setSaving(false); }
  }
  const missing = data.missing;
  const asked = changing ? [...new Set([...missing.map(m => m.name), ...data.names])] : missing.map(m => m.name);

  // What the last upload did: said where it is seen, not only in a notice that goes away.
  const last = [...data.parts].sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
  const did = last?.result && last.result.updated + last.result.kept + last.result.same > 0 ? last.result : null;

  return (
    <div className="space-y-4">
      {did && (
        <div className="rounded-lg border border-line bg-card px-4 py-3 text-sm shadow-sm" data-testid="last-upload">
          <p className="text-ink"><span className="font-medium">Last upload</span> <span className="text-muted"><DateTime value={last.at} />:</span> {[did.added ? `${did.added} added` : '', did.updated ? `${did.updated} updated` : '', did.kept ? `${did.kept} left as you changed ${did.kept === 1 ? 'it' : 'them'}` : '', did.same ? `${did.same} the same as before` : ''].filter(Boolean).join(', ')}.{did.shared ? ' Steps that several tests start with have changed too.' : ''}</p>
          {(did.names.updated.length + did.names.kept.length) > 0 && (
            <ul className="mt-1 text-muted space-y-0.5">
              {did.names.updated.slice(0, 10).map(t => <li key={t.id}>Updated: <Link to={`/tests/${t.id}`} className="text-brand-700 hover:underline">{t.title}</Link></li>)}
              {did.names.kept.slice(0, 10).map(t => <li key={t.id}>Left as you changed it: <Link to={`/tests/${t.id}`} className="text-brand-700 hover:underline">{t.title}</Link></li>)}
              {(did.fewer || []).slice(0, 10).map(t => <li key={`f-${t.id}`} className="text-warning-fg">Fewer checks than before: <Link to={`/tests/${t.id}`} className="underline">{t.title}</Link> ({t.before} before, {t.now} now)</li>)}
              {did.names.updated.length > 10 && <li>And {did.names.updated.length - 10} more were updated.</li>}
            </ul>
          )}
        </div>
      )}
      {!viewOnly && missing.length > 0 && (
        <Callout tone="warning" title={missing.length === 1 ? 'One value is missing' : `${missing.length} values are missing`}>
          Your tests use {missing.map(m => m.name).join(', ')}. Enter {missing.length === 1 ? 'it' : 'them'} below before you run them{missing.some(m => m.name === 'BASE_URL') ? ' (the address of your site is asked for when the file is uploaded)' : ', or give them in an environment'}.
        </Callout>
      )}
      <Section title="Try them" description={tried + running.length === 0 ? 'Each test runs once on your site. The first run finds every element with your code’s own way of finding it.' : undefined}
        actions={viewOnly ? undefined : (
          <div className="flex flex-wrap gap-2">
            {never.length > 5 && tried + running.length === 0 && <Button onClick={() => tryThem(never.slice(0, 5))} disabled={starting}><Play className="w-4 h-4" aria-hidden /> Run five first</Button>}
            {never.length > 0 && <Button variant={never.length > 5 && tried + running.length === 0 ? 'secondary' : 'primary'} onClick={() => tryThem(never)} disabled={starting}><Play className="w-4 h-4" aria-hidden /> {starting ? 'Starting…' : tried + running.length ? (changed.length === never.length ? changed.length === 1 ? 'Run the changed one' : `Run the ${changed.length} changed` : `Run the other ${never.length}`) : `Run ${never.length === 1 ? 'it' : `all ${never.length}`} once`}</Button>}
            {never.length === 0 && failed.length > 0 && <Button variant="secondary" onClick={() => tryThem(failed)} disabled={starting}><RotateCw className="w-4 h-4" aria-hidden /> Run the {failed.length === 1 ? 'failed one' : `${failed.length} failed`} again</Button>}
          </div>)}>
        <div className="space-y-4">
          <dl className="flex flex-wrap gap-x-8 gap-y-2" data-testid="try-counts">
            {([['passed', passed.length], ['failed', failed.length], ['nothing', nothing.length], ['running', by('running').length], ['waiting', by('waiting').length], ['changed', changed.length], ['never', by('never').length]] as [State, number][]).filter(([s, n]) => n > 0 || s === 'passed' || s === 'failed').map(([s, n]) => (
              <div key={s}><dt className="text-xs text-muted">{SHOWN[s].label}</dt><dd className={cx('text-2xl font-semibold tabular-nums', s === 'passed' && n > 0 ? 'text-success-fg' : s === 'failed' && n > 0 ? 'text-danger-fg' : s === 'nothing' || s === 'knownFault' ? 'text-warning-fg' : 'text-ink')}>{n}</dd></div>
            ))}
          </dl>
          {refused && <Callout tone="danger" title="Not every test could be started">{refused} {/no computer|desktop app/i.test(refused) ? <Link to="/workers" className="underline">Where tests run</Link> : null}</Callout>}
          {tried > 0 && failed.length > 0 && !running.length && (
            <Callout tone="info" title={`What to do about the ${failed.length === 1 ? 'one that failed' : `${failed.length} that failed`}`}>
              <p>Open {failed.length === 1 ? 'it' : 'one'} to see the step and the page at that moment. Either your site does something else than the test expects, or the file says something else than your code. For the second, copy this for your agent: it corrects the file, and you upload it again.</p>
              {!viewOnly && <div className="mt-2.5 flex flex-wrap gap-2"><CopyButton text={async () => (await fetchCodeForAgent(projectId)).text} label="Copy for your agent" /></div>}
            </Callout>
          )}
          <ul className="divide-y divide-line rounded-lg border border-line" data-testid="from-code-tests">
            {[...tests].sort((a, b) => ORDER.indexOf(stateOf(a)) - ORDER.indexOf(stateOf(b))).slice(0, 300).map(t => {
              const s = stateOf(t);
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 text-sm">
                  <span className="min-w-0 flex-1 basis-64">
                    <Link to={`/tests/${t.id}`} className="font-medium text-ink hover:text-brand-700 break-words">{t.title}</Link>
                    {t.from[0] && <span className="block text-xs text-subtle font-mono break-all">{t.from[0].file}</span>}
                    {t.dataset && <span className="block text-xs text-muted">Runs once for each row of <Link to={`/datasets?id=${t.dataset.id}`} className="underline">{t.dataset.name}</Link> ({count(t.dataset.rows, 'row')})</span>}
                  </span>
                  <span className="text-xs text-muted tabular-nums whitespace-nowrap">{count(t.checks, 'check')}</span>
                  {t.lastRun && !t.running ? <Link to={`/runs/${t.lastRun.id}/results`} className="hover:underline text-xs whitespace-nowrap"><Badge tone={SHOWN[s].tone} title={s === 'nothing' ? NOTHING_CHECKED_WHY : s === 'knownFault' ? knownFaultWhy({ known_fault: t.lastRun.knownFault }) : undefined}>{SHOWN[s].label}</Badge>{s !== 'changed' && <span className="text-subtle"> <DateTime value={t.lastRun.at} /></span>}</Link> : <Badge tone={SHOWN[s].tone}>{SHOWN[s].label}</Badge>}
                </li>
              );
            })}
          </ul>
          {tests.length > 300 && <p className="text-sm text-muted">And {tests.length - 300} more on the <Link to={`/projects/${projectId}/tests`} className="underline">Tests</Link> page.</p>}
          {shared.length > 0 && <p className="text-sm text-muted">Steps that several tests start with are kept in one place: {shared.map((s, i) => <span key={s.id}>{i ? ', ' : ''}<Link to={`/tests/${s.id}`} className="text-brand-700 hover:underline">{s.title}</Link></span>)}.</p>}
        </div>
      </Section>

      {!viewOnly && (asked.length > 0 || data.names.length > 0) && (
        <Section title="Values your tests use" description="Passwords and other secret values, kept encrypted. A value is used by every test of this project that came from code." actions={!changing && data.names.length > 0 ? <Button variant="secondary" size="sm" onClick={() => setChanging(true)}>Change a value</Button> : undefined}>
          <div className="space-y-3">
            {data.environment ? <p className="text-sm text-muted break-words">The other values are in the environment <Link to={`/environments?id=${data.environment.id}`} className="underline">{data.environment.name}</Link>, the default of these tests: change them there.{data.values.some(v => v.name === 'BASE_URL') ? ' The address of your site is also written into the steps, so that they show it; the environment\'s address is the one a run goes to.' : ''}</p>
              : data.values.length > 0 && <p className="text-sm text-muted break-words">Written into the steps: {data.values.map(v => `${v.name} ${v.value ?? ''}`).join(' · ')}. Change {data.values.length === 1 ? 'it' : 'them'} when you upload the file again.</p>}
            {asked.filter(n => n !== 'BASE_URL').map(n => (
              <div key={n} className="grid gap-x-3 gap-y-1 sm:grid-cols-[14rem_minmax(0,1fr)] sm:items-center">
                <label htmlFor={`value-${n}`} className="font-mono text-[13px] break-all">{n}</label>
                <Input id={`value-${n}`} type="password" autoComplete="new-password" value={values[n] ?? ''} onChange={e => setValues(v => ({ ...v, [n]: e.target.value }))} placeholder={data.names.includes(n) ? 'Kept; type to replace it' : 'Not entered yet'} maxLength={4000} />
              </div>
            ))}
            {asked.length > 0 && <div className="flex gap-2"><Button size="sm" onClick={saveValues} disabled={saving || !Object.values(values).some(v => v !== '')}>{saving ? 'Saving…' : 'Save'}</Button>{changing && <Button size="sm" variant="ghost" onClick={() => { setChanging(false); setValues({}); }}>Cancel</Button>}</div>}
            {asked.length === 0 && <p className="text-sm">{data.names.join(', ')}</p>}
          </div>
        </Section>
      )}

      <Section title="What came over" actions={viewOnly ? undefined : <Link to={`/from-code?project=${projectId}`} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-line bg-card text-ink text-sm font-medium hover:bg-raised shadow-sm"><Upload className="w-4 h-4" aria-hidden /> Upload the file again</Link>}>
        <div className="space-y-3 text-sm">
          {data.parts.map(p => (
            <div key={p.name || ''}>
              <p className="text-ink">{count(p.tests, 'test')}{p.framework ? ` from ${p.framework.charAt(0).toUpperCase()}${p.framework.slice(1)}` : ''}{p.name ? ` (${p.name})` : ''}, uploaded <DateTime value={p.at} /></p>
              <AccountLine account={p.account} />
            </div>
          ))}
          {notBrought > 0 && <Opens tone="warning" title={`${count(notBrought, 'thing')} of your code did not come over`}><NotBrought list={left} lost={lost} /></Opens>}
          {gone.length > 0 && <Opens title={`${count(gone.length, 'test')} ${gone.length === 1 ? 'is' : 'are'} no longer in your code`}><ul className="list-disc pl-5">{gone.map(g => <li key={g.id}><Link to={`/tests/${g.id}`} className="text-brand-700 hover:underline">{g.title}</Link></li>)}</ul></Opens>}
          <p className="text-muted">Changed your code? Let your agent write the file again and upload it: changed tests are updated, tests you edited here stay as you made them unless you say otherwise, and none is ever deleted.</p>
        </div>
      </Section>
    </div>
  );
}

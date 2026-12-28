import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { fetchRunBatch, listRunBatches, stopBatch } from '../lib/api';
import type { RunBatchSummary } from '../lib/api';
import { DateTime, Duration } from '../ui/format';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../ui/confirm';
import { hadEnded, stopBatchConfirm } from '../lib/runWords';
import { StopBatchCount, overOf } from '../components/StopBatchCount';
import { jiraScopeLabel } from '../lib/jira';
import { engineNames } from '../lib/browserNames';
import { Button, StatusBadge, Page, PageHeader, Select, usePageTitle, Table, THead, TH, TR, TD, ListToolbar, Pager, usePaging } from '../ui';

import { RunPlans } from '../components/RunPlans';
type BatchStatusFilter = 'all' | 'running' | 'completed' | 'unchecked' | 'failed' | 'stopped';
// A finished batch in which some tests ran and check nothing: amber, with the sentence of its own page, never "Passed" (round three, D2).
const checksNothing = (b: RunBatchSummary) => b.status === 'completed' && (b.unchecked_count ?? 0) > 0;

// Batches: the batch plans (the one way to run several tests, owner 2026-12-14: "if we can create plans
// correctly there is no batch separately required") and, under them, the result of every run.
const PHONE_LINE = 'max-sm:block max-sm:py-0.5!';
export function Batches() {
  usePageTitle('Batches');
  const [batches, setBatches] = useState<RunBatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const { viewOnly } = useAuth();
  const confirm = useConfirm();
  const [stopping, setStopping] = useState<string | null>(null);
  const [error, setError] = useState('');
  // /batches?tag=smoke (the search opens a tag this way): that tag's plan opens, or making one is offered.
  const [params] = useSearchParams();
  const tagAsked = params.get('tag') || '';
  // Past batches arrive a page at a time, newest first (`next` = there are older ones);
  // search, filter and sort work on the ones loaded so far.
  const [next, setNext] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<BatchStatusFilter>('all');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');

  useEffect(() => {
    listRunBatches().then(d => { setBatches(d.batches); setNext(d.next ?? null); })
      .catch((err: any) => setError(err.message || 'Failed to load batches'))
      .finally(() => setLoading(false));
  }, []);

  // Stop from the list: the same question and the same words as on the batch's own page.
  async function stop(b: RunBatchSummary) {
    const of = b.run_count ?? 0, done = (b.passed_count ?? 0) + (b.failed_count ?? 0) + (b.unchecked_count ?? 0) + (b.known_issue_count ?? 0);
    if (stopping || !(await confirm({ ...stopBatchConfirm(done, of), message: <StopBatchCount done={done} of={of} read={() => fetchRunBatch(b.id).then(d => overOf(d.runs))} /> }))) return;
    setStopping(b.id);
    try {
      const out = await stopBatch(b.id);
      if (out.already) toast.info(hadEnded('batch')); else toast.success('The batch is stopped');
      const page = await listRunBatches();
      setBatches(prev => prev.map(x => page.batches.find(n => n.id === x.id) || x));
    } catch (err: any) { toast.error(err.message || 'The batch could not be stopped', { duration: 8000 }); }
    finally { setStopping(null); }
  }

  async function loadOlder() {
    if (!next || loadingOlder) return;
    setLoadingOlder(true);
    try {
      const page = await listRunBatches(next);
      setBatches(prev => [...prev, ...page.batches.filter(b => !prev.some(p => p.id === b.id))]);
      setNext(page.next ?? null);
    } catch (err: any) {
      setError(err.message || 'Failed to load older batches');
    } finally {
      setLoadingOlder(false);
    }
  }

  function projectLabel(batch: RunBatchSummary) {
    if (!batch.project_ids || batch.project_ids.length === 0) return 'All projects';
    if (batch.project_names && batch.project_names.length > 0) return batch.project_names.join(', ');
    return `${batch.project_ids.length} project(s)`;
  }

  // What ran: the plan by its name; a batch from before plans, or of a selection without one, by what it selected.
  function matchLabel(batch: RunBatchSummary) {
    return `${batch.saved_batch_name ? (batch.tag && batch.saved_batch_name.toLowerCase() !== batch.tag.toLowerCase() ? `${batch.saved_batch_name} (tag: ${batch.tag})` : batch.saved_batch_name) : batch.jira_scope ? jiraScopeLabel(batch.jira_scope) : batch.story ? `Story: ${batch.story}` : batch.tag ? `Tag: ${batch.tag}` : 'All tests'}${batch.triggered_by === 'rerun' ? (batch.saved_batch_name ? ' (again)' : ' (the failed ones again)') : ''}`;
  }

  const visibleBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    const rows = batches.filter(b => (statusFilter === 'all' || (statusFilter === 'unchecked' ? checksNothing(b) : statusFilter === 'completed' ? b.status === 'completed' && !checksNothing(b) : statusFilter === 'stopped' ? !!b.stopped_at : b.status === statusFilter && !b.stopped_at))
      && (!q || [b.saved_batch_name, b.tag, b.story, b.environment_name, !b.tag && !b.story && !b.jira_scope ? 'All tests' : '', ...(b.project_names || []), ...(b.jira_scope?.stories || [])].some(v => (v || '').toLowerCase().includes(q))));
    const time = (b: RunBatchSummary) => new Date(b.created_at).getTime() || 0;
    rows.sort((x, y) => sort === 'newest' ? time(y) - time(x) : time(x) - time(y));
    return rows;
  }, [batches, search, statusFilter, sort]);
  const paging = usePaging(visibleBatches, `${search}|${statusFilter}|${sort}`);

  return (
    <Page width="narrow">
      <PageHeader title="Batches" meta="Run several tests together and get one result for all of them." />

      <RunPlans askedTag={tagAsked} />

      {error && <div className="text-danger-fg text-sm mb-4">{error}</div>}

      {loading ? (
        <div className="text-sm text-subtle">Loading…</div>
      ) : batches.length === 0 ? (
        <section aria-label="Past batches"><h2 className="text-sm font-semibold text-ink mb-2">Past batches</h2><p className="text-sm text-muted" data-testid="batches-none">Nothing has run yet. The result of every run of a plan is listed here.</p></section>
      ) : (
        <>
          <h2 className="text-sm font-semibold text-ink">Past batches</h2>
          <p className="text-sm text-muted mt-1 mb-3">The result of every run of a plan, newest first.</p>
          <ListToolbar search={search} onSearch={setSearch} placeholder="Search by plan, tag, story, project or environment">
            <Select value={statusFilter} onChange={e => setStatusFilter(e.target.value as BatchStatusFilter)} aria-label="Filter by status" className="w-52">
              <option value="all">All statuses</option>
              <option value="running">Running</option>
              <option value="completed">Passed</option>
              {(statusFilter === 'unchecked' || batches.some(checksNothing)) && <option value="unchecked">Some tests check nothing</option>}
              <option value="failed">Failed</option>
              {(statusFilter === 'stopped' || batches.some(b => b.stopped_at)) && <option value="stopped">Stopped</option>}
            </Select>
            <Select value={sort} onChange={e => setSort(e.target.value as 'newest' | 'oldest')} aria-label="Sort batches" className="w-40">
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
            </Select>
          </ListToolbar>
          {/* On a phone each batch is a block of lines, so that Stop and View need no sideways scrolling. */}
          <Table>
            <THead className="max-sm:hidden">
              <tr>
                <TH>What ran</TH>
                <TH>Environment</TH>
                <TH>Projects</TH>
                <TH>Status</TH>
                <TH>Started</TH>
                <TH>Time taken</TH>
                <TH></TH>
              </tr>
            </THead>
            <tbody>
              {paging.rows.map(b => (
                <TR key={b.id} className="max-sm:block max-sm:py-2">
                  <TD className={PHONE_LINE}>{b.saved_batch_id ? <Link to={`/batches/plans/${b.saved_batch_id}`} className="hover:underline" title="Open the batch plan">{matchLabel(b)}</Link> : matchLabel(b)}
                    {(!!b.browsers?.length || b.triggered_by === 'schedule') && <span className="block text-xs text-muted mt-0.5" data-testid="batch-row-how">{[b.browsers?.length ? engineNames(b.browsers) : '', b.triggered_by === 'schedule' ? 'started by a schedule' : ''].filter(Boolean).join(' · ')}</span>}
                  </TD>
                  <TD className={`text-muted ${b.environment_name ? PHONE_LINE : 'max-sm:hidden'}`}>{b.environment_name}</TD>
                  <TD className={`text-muted ${PHONE_LINE}`}>{projectLabel(b)}</TD>
                  <TD className={`sm:max-w-xs ${PHONE_LINE}`}>
                    {/* A batch that started no run did not fail a test: it says why it did not run. */}
                    {b.stopped_at
                      ? <><StatusBadge status="skipped" label="Stopped" />{b.verdict_line && <span className="block text-xs text-muted mt-1 whitespace-normal" data-testid="batch-row-verdict">{b.verdict_line}</span>}</>
                      : b.status === 'failed' && b.failure_reason
                      ? <><StatusBadge status="not-run" label="Did not run" /><span className="block text-xs text-muted mt-1 whitespace-normal" data-testid="batch-reason">{b.failure_reason}</span></>
                      : checksNothing(b)
                      ? <span className="block text-xs font-medium text-warning-fg whitespace-normal" data-testid="batch-row-verdict" title="A test without a check passes whenever its steps can be done, even when the page is wrong.">{b.verdict_line}</span>
                      : <><StatusBadge status={b.status === 'completed' && (b.known_issue_count ?? 0) > 0 ? 'warned' : b.status} label={b.status === 'completed' && (b.known_issue_count ?? 0) > 0 ? 'Passed with a known issue' : undefined} />{b.verdict_line && <span className="block text-xs text-muted mt-1 whitespace-normal" data-testid="batch-row-verdict">{b.verdict_line}</span>}</>}
                  </TD>
                  <TD className={`text-muted whitespace-nowrap ${PHONE_LINE}`}><DateTime value={b.created_at} /></TD>
                  <TD className={`text-muted whitespace-nowrap ${b.took_ms != null ? PHONE_LINE : 'max-sm:hidden'}`}>{b.took_ms != null && <span data-testid="batch-row-took"><Duration ms={b.took_ms} className="tabular-nums" /></span>}</TD>
                  <TD align="right" className={`max-sm:text-left! ${PHONE_LINE}`}>{b.status === 'running' && !viewOnly && <Button size="sm" variant="ghost" className="mr-2" data-testid="stop-batch-row" disabled={stopping === b.id} onClick={() => stop(b)} aria-label={`Stop batch ${matchLabel(b)}`}>{stopping === b.id ? 'Stopping…' : 'Stop'}</Button>}<Link to={`/batches/${b.id}`} className="text-brand-600 hover:underline whitespace-nowrap" aria-label={`View batch ${matchLabel(b)}`}>View →</Link></TD>
                </TR>
              ))}
            </tbody>
          </Table>
          {visibleBatches.length === 0 && <p className="text-sm text-muted text-center py-8">No batches match the search and filter.</p>}
          <Pager paging={paging} noun="batches" />
          {next && (
            <div className="flex flex-wrap items-center gap-3 mt-3 text-xs text-muted">
              <Button size="sm" variant="secondary" disabled={loadingOlder} onClick={loadOlder}>{loadingOlder ? 'Loading…' : 'Older'}</Button>
              <span>Showing the newest {batches.length} batches. Search and filters look at these; Older loads the next ones.</span>
            </div>
          )}
        </>
      )}
    </Page>
  );
}

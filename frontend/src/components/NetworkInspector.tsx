import { useEffect, useMemo, useState, Fragment } from 'react';
import { requestSentence, answerWords } from '../lib/stepWords.js';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import { fetchRunNetworkLog } from '../lib/api';
import { downloadText } from '../lib/locatorLog';
import { fileMessageName, messagesLine, filterEntries, groupByTriggerStep, isTriggerType, isCall, isOtherSite, isProblem, networkLogAsJson, OTHER_SITE_LABEL, prettyBody, sitesOfRun, splitUrl, statusText, statusTone, triggerStepOf, type NetworkEntry, type NetworkKind, type NetworkLog } from '../lib/networkLog';
import { ordinal } from '../lib/stepWords.js';
import { plainStep } from '../lib/stepLabels';
import type { RunResult } from '../types';
import type { NetworkLogSource } from '../lib/useRunNetworkLog';
import { Badge, Input, Segmented, Select } from '../ui';

const PAGE = 300;
const KINDS: { value: NetworkKind; label: string }[] = [
  { value: 'calls', label: 'Data' },
  { value: 'document', label: 'Pages' },
  { value: 'other', label: 'Other' },
  { value: 'all', label: 'Everything' },
];

function Headers({ title, headers }: { title: string; headers: Record<string, string> }) {
  const names = Object.keys(headers || {});
  return (
    <div>
      <div className="text-xs font-medium text-muted uppercase tracking-wide mb-1">{title}</div>
      {names.length === 0 ? <div className="text-xs text-subtle">None recorded</div> : (
        <table className="w-full text-xs">
          <tbody>
            {names.map(n => (
              <tr key={n} className="align-top">
                <td className="py-0.5 pr-3 font-mono text-muted whitespace-nowrap">{n}</td>
                <td className="py-0.5 font-mono text-ink break-all">{headers[n]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Body({ title, text, truncated, omitted, none }: { title: string; text?: string; truncated?: boolean; omitted?: boolean; none: string }) {
  return (
    <div>
      <div className="text-xs font-medium text-muted uppercase tracking-wide mb-1">{title}</div>
      {text ? (
        <pre className="text-xs font-mono text-ink bg-card border rounded p-2 max-h-80 overflow-auto whitespace-pre-wrap break-all">{prettyBody(text)}</pre>
      ) : <div className="text-xs text-subtle">{omitted ? 'Not kept: this run had too much data to keep all of it.' : none}</div>}
      {truncated && <div className="text-xs text-warning-fg mt-1">Cut short: only the beginning was kept.</div>}
    </div>
  );
}

export function NetworkEntryDetails({ e, startedAt }: { e: NetworkEntry; startedAt: number | null }) {
  const call = isCall(e);
  return (
    <div className="space-y-4">
      <div className="text-xs space-y-0.5">
        <div><span className="text-muted">Address</span> <span className="font-mono text-ink break-all">{e.url}</span></div>
        {e.finalUrl && <div><span className="text-muted">Redirected to</span> <span className="font-mono text-ink break-all">{e.finalUrl}</span></div>}
        {e.redirectedFrom && <div><span className="text-muted">Redirected from</span> <span className="font-mono text-ink break-all">{e.redirectedFrom}</span></div>}
        {e.error && <div className="text-danger-fg"><span>Failed:</span> <span className="font-mono">{e.error}</span></div>}
        {e.status == null && !e.error && <div className="text-warning-fg">The server had not answered when the run ended.</div>}
        <div className="text-muted">
          {e.ts != null && startedAt != null && <>Started {((e.ts - startedAt) / 1000).toFixed(2)} s into the run</>}
          {e.duration != null && <>{e.ts != null && startedAt != null ? ' · ' : ''}answered in {Math.round(e.duration)} ms</>}
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-4 min-w-0">
          <Headers title="Labels the page sent (request headers)" headers={e.requestHeaders} />
          {call && <Body title={e.type === 'websocket' ? 'Message sent' : 'What was sent'} text={e.requestBody} truncated={e.requestBodyTruncated} omitted={e.bodyOmitted && !e.requestBody} none="Nothing was sent along." />}
        </div>
        <div className="space-y-4 min-w-0">
          <Headers title="Labels on the answer (response headers)" headers={e.responseHeaders} />
          {call
            ? <Body title={e.type === 'websocket' ? 'Message received' : 'What came back'} text={e.responseBody} truncated={e.responseBodyTruncated} omitted={e.bodyOmitted && !e.responseBody} none="The answer was empty." />
            : <div className="text-xs text-subtle">Only data is kept here, not pictures, scripts or pages.</div>}
        </div>
      </div>
      <div className="text-xs text-subtle">Passwords and sign-in details are taken out before this is saved.</div>
    </div>
  );
}

// Every request the run's browser made, grouped under the step that caused it (a request
// seen during a check or a wait belongs to the interaction before it, the way a network
// check is scoped at replay and the recorder's panel groups them): what a browser's own
// Network panel would have shown during the run, cut into the test's steps.
// `source`: the log when the page has loaded it already (shared with the step pane);
// `initialStep`: open on one step's requests (from a step's "Open in the network log").
export function NetworkInspector({ runId, results, finished, execution, source, initialStep = 'all' }: { runId: string; results: RunResult[]; finished: boolean; execution: string | null; source?: NetworkLogSource; initialStep?: number | 'all' }) {
  const [own, setOwn] = useState<NetworkLog | null>(null);
  const [ownState, setOwnState] = useState<'loading' | 'ready' | 'error'>('loading');
  const log = source ? source.log : own;
  const state = source ? source.state : ownState;
  const [text, setText] = useState('');
  const [kind, setKind] = useState<NetworkKind>('calls');
  // Whether the person chose the kind: until then the page opens on the kind that shows something.
  const [kindChosen, setKindChosen] = useState(false);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [step, setStep] = useState<number | 'all'>(initialStep);
  useEffect(() => { setStep(initialStep); }, [initialStep]);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [limit, setLimit] = useState(PAGE);
  // Messages to other sites (analytics, tracking): not part of the test, folded until asked for.
  const [others, setOthers] = useState(false);
  const sites = useMemo(() => sitesOfRun(results), [results]);

  useEffect(() => {
    if (source) return;
    let live = true;
    setOwnState('loading');
    fetchRunNetworkLog(runId)
      .then(d => { if (live) { setOwn(d.log as NetworkLog | null); setOwnState('ready'); } })
      .catch(() => { if (live) setOwnState('error'); });
    return () => { live = false; };
    // Asked again when the run ends: the log is saved just before the final status.
  }, [runId, finished, !!source]);

  const entries = log?.entries ?? [];
  const otherCount = useMemo(() => entries.filter(e => isOtherSite(e, sites)).length, [entries, sites]);
  const indexed = useMemo(() => entries.map((e, i) => ({ e, i })), [entries]);
  const bySequence = useMemo(() => new Map(results.map(r => [r.sequence, r])), [results]);
  const typeOf = (n: number) => bySequence.get(n)?.action_type;
  // The step filter is by the step a request is listed under, so choosing a step (or
  // arriving from a check's "Open in the network log") shows exactly one group.
  const wanted = step === 'all' ? 'all' : triggerStepOf(step, typeOf);
  const shownAll = useMemo(() => {
    const keep = new Set(filterEntries(entries, { text, kind, onlyProblems, step: 'all' }));
    return indexed.filter(x => keep.has(x.e) && (others || !isOtherSite(x.e, sites)) && (wanted === 'all' || triggerStepOf(x.e.step, typeOf) === wanted));
  }, [entries, indexed, text, kind, onlyProblems, wanted, bySequence, others, sites]);
  const steps = useMemo(() => [...new Set(entries.map(e => triggerStepOf(e.step, typeOf)).filter((s): s is number => s != null))].sort((a, b) => a - b), [entries, bySequence]);
  // A step reads as it did in the recorder ("Click “Add to cart”", stepWords.js); two
  // steps that read the same get "(1st)", "(2nd)", counted over the run's steps that can
  // cause requests, so the numbers agree with the recorder's panel and never change with
  // a filter.
  const stepWords = useMemo(() => {
    const words = new Map<number, string>();
    const seen = new Map<string, number[]>();
    for (const r of [...results].sort((a, b) => a.sequence - b.sequence)) {
      const sentence = plainStep(r);  // as the steps list names it (the name kept at capture)
      words.set(r.sequence, sentence);
      if (isTriggerType(r.action_type)) seen.set(sentence, [...(seen.get(sentence) || []), r.sequence]);
    }
    for (const [sentence, seqs] of seen) if (seqs.length > 1) seqs.forEach((n, i) => words.set(n, `${sentence} (${ordinal(i + 1)})`));
    return words;
  }, [results]);
  const stepName = (n: number) => { const w = stepWords.get(n); return w ? `${n} · ${w}` : String(n); };
  // Each group's count is over every request the filters keep, not only the rows loaded so
  // far: past the first page the last group would otherwise under-report until "Show more".
  const totals = useMemo(() => { const m = new Map<number | null, number>(); for (const x of shownAll) { const k = triggerStepOf(x.e.step, typeOf); m.set(k, (m.get(k) || 0) + 1); } return m; }, [shownAll, bySequence]);
  // "Went wrong" counts the site under test only: a tracking company that refuses an automated browser is not the test's failure.
  const problems = useMemo(() => entries.filter(e => isProblem(e) && !isOtherSite(e, sites)).length, [entries, sites]);
  const ownCount = entries.length - otherCount;
  // The table never opens empty while messages exist (review 2026-12-07: "10 messages" over "Nothing
  // matches"): a run whose messages are all pages and files opens on "Everything".
  const ownData = useMemo(() => filterEntries(entries, { text: '', kind: 'calls', onlyProblems: false, step: 'all' }).filter(e => !isOtherSite(e, sites)).length, [entries, sites]);
  useEffect(() => { if (!kindChosen && kind === 'calls' && ownCount > 0 && ownData === 0) setKind('all'); }, [kindChosen, kind, ownCount, ownData]);
  const toggle = (i: number) => setOpen(prev => { const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n; });

  if (state === 'loading') return <div className="px-6 py-8 text-sm text-muted">Loading what the page sent and received…</div>;
  if (state === 'error') return <div className="px-6 py-8 text-sm text-danger-fg">This could not be loaded. Reload the page to try again.</div>;
  if (!log) {
    return (
      <div className="px-6 py-8 text-sm text-muted">
        {!finished ? 'What the page sent and received is saved when the run ends.'
          : execution === 'browser' ? 'Runs in your own browser do not keep what the page sent and received. Run the test on a computer or in the cloud to get it.'
          : 'Nothing was saved for this run. Runs made before this was built, and runs on a desktop app or command-line runner that has not been updated, do not have it.'}
      </div>
    );
  }

  const shown = shownAll.slice(0, limit);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b bg-raised">
        <div className="text-sm text-muted">
          {/* The same number as the tab, and how it divides (review 2026-12-07, N8: the tab said 18, the heading 10). */}
          <span className="font-medium text-ink" data-testid="network-messages-line">{messagesLine(entries.length, otherCount)}</span>
          {' · '}<span className={problems ? 'text-danger-fg font-medium' : ''} data-testid="network-went-wrong">{problems} went wrong</span>
          {shownAll.length !== (others ? entries.length : ownCount) && <>{' · '}{shownAll.length} shown</>}
          {otherCount > 0 && (
            <div className="mt-1 text-xs text-muted" data-testid="network-other-sites">
              The {otherCount} to other sites (analytics, tracking and the like) {otherCount === 1 ? 'is' : 'are'} not part of the test, and never counted as gone wrong.{' '}
              <button type="button" aria-expanded={others} onClick={() => { setOthers(v => !v); setLimit(PAGE); }} className="text-brand-600 hover:underline no-print">{others ? 'Hide them' : 'Show them'}</button>
            </div>
          )}
        </div>
        <button onClick={() => downloadText(`run-${runId}-network.json`, networkLogAsJson(runId, log), 'application/json')} className="inline-flex items-center gap-1 text-xs text-brand-600 hover:text-brand-800 no-print"><Download className="w-3.5 h-3.5" /> JSON</button>
      </div>
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b no-print">
        <Input value={text} onChange={e => { setText(e.target.value); setLimit(PAGE); }} placeholder="Search, for example: orders" aria-label="Search what was sent and received" className="w-full sm:w-72" />
        <Segmented value={kind} options={KINDS} onChange={v => { setKind(v); setKindChosen(true); setLimit(PAGE); }} />
        <Select value={String(wanted)} onChange={e => { setStep(e.target.value === 'all' ? 'all' : Number(e.target.value)); setLimit(PAGE); }} aria-label="Step" className="w-auto">
          <option value="all">Every step</option>
          {steps.map(n => <option key={n} value={n}>Step {stepName(n)}</option>)}
        </Select>
        <label className="flex items-center gap-1.5 text-xs text-muted cursor-pointer">
          <input type="checkbox" checked={onlyProblems} onChange={e => { setOnlyProblems(e.target.checked); setLimit(PAGE); }} /> Only what went wrong
        </label>
      </div>
      {(log.dropped > 0 || log.bodiesOmitted > 0) && (
        <div className="px-4 py-2 border-b text-xs text-warning-fg bg-warning-bg">
          {log.dropped > 0 && <>This run had more messages than can be kept: {log.dropped} (images, scripts and the like first) are not listed. </>}
          {log.bodiesOmitted > 0 && <>{log.bodiesOmitted} late {log.bodiesOmitted === 1 ? 'one is' : 'ones are'} listed without what they said.</>}
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b bg-raised">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-muted w-24">Result</th>
              <th className="text-left px-4 py-3 font-medium text-muted w-64">What happened</th>
              <th className="text-left px-4 py-3 font-medium text-muted">Address</th>
              <th className="text-left px-4 py-3 font-medium text-muted w-24">Type</th>
              <th className="text-right px-4 py-3 font-medium text-muted w-20">Time</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-muted">{kind === 'calls' && !text && !onlyProblems && wanted === 'all' && ownData === 0 && ownCount > 0
                ? <span data-testid="network-all-files">{ownCount === 1 ? 'The 1 message is a page or a file' : `The ${ownCount} messages are pages and files`}: press “Everything” to see {ownCount === 1 ? 'it' : 'them'}.</span>
                : <>Nothing matches.{kind === 'calls' && entries.length > 0 ? ' Press “Everything” to see pages, scripts and images too.' : ''}</>}</td></tr>
            )}
            {groupByTriggerStep(shown, typeOf).map(group => {
              const words = group.step != null ? stepWords.get(group.step) : undefined;
              const total = totals.get(group.step) ?? group.rows.length;
              return (
                <Fragment key={group.step ?? 'before'}>
                  <tr className="border-b bg-raised">
                    <td colSpan={5} className="px-4 py-2">
                      <div className="flex items-center gap-2 min-w-0 text-xs" role="heading" aria-level={3}>
                        <span className="text-muted whitespace-nowrap">{group.step != null ? `Step ${group.step}` : 'Before the first step'}</span>
                        {words && <span className="font-medium text-ink truncate min-w-0" title={words}>{words}</span>}
                        <span className="ml-auto text-subtle whitespace-nowrap">{total} {total === 1 ? 'message' : 'messages'}{total > group.rows.length ? `, ${group.rows.length} shown` : ''}</span>
                      </div>
                    </td>
                  </tr>
                  {group.rows.map(({ e, i }) => {
                    const isOpen = open.has(i);
                    const { host, path } = splitUrl(e.url);
                    const other = isOtherSite(e, sites);
                    return (
                      <Fragment key={i}>
                        <tr onClick={() => toggle(i)} className={`border-b last:border-0 cursor-pointer hover:bg-raised ${isProblem(e) && !other ? 'bg-danger-bg' : ''}`}>
                          <td className="px-4 py-2 w-24"><span title={statusText(e)}><Badge tone={other ? 'neutral' : statusTone(e)}>{e.status ? answerWords(e.status) : statusText(e)}</Badge></span></td>
                          <td className="px-4 py-2 text-xs text-ink" title={e.method}>{fileMessageName(e) || requestSentence(e.method, e.url)}{other && <span className="block text-[11px] text-subtle">{OTHER_SITE_LABEL}</span>}</td>
                          <td className="px-4 py-2 max-w-0 w-full">
                            <div className="flex items-center gap-1 min-w-0" title={e.url}>
                              {isOpen ? <ChevronDown className="w-3 h-3 shrink-0 text-muted" /> : <ChevronRight className="w-3 h-3 shrink-0 text-muted" />}
                              <span className="font-mono text-xs text-ink truncate">{path}</span>
                              {host && <span className="text-xs text-subtle whitespace-nowrap shrink-0">{host}</span>}
                            </div>
                          </td>
                          <td className="px-4 py-2 text-xs text-muted">{e.type}</td>
                          <td className="px-4 py-2 text-xs text-muted text-right whitespace-nowrap">{e.duration != null && e.type !== 'websocket' ? `${Math.round(e.duration)} ms` : '—'}</td>
                        </tr>
                        {isOpen && (
                          <tr className="border-b last:border-0">
                            <td colSpan={5} className="px-6 py-4 bg-raised"><NetworkEntryDetails e={e} startedAt={log.startedAt} /></td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {shownAll.length > shown.length && (
        <div className="px-4 py-3 border-t text-center no-print">
          <button onClick={() => setLimit(l => l + PAGE)} className="text-sm text-brand-600 hover:text-brand-800">Show {Math.min(PAGE, shownAll.length - shown.length)} more of {shownAll.length - shown.length}</button>
        </div>
      )}
    </div>
  );
}

import { useState, Fragment } from 'react';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import type { RunResult } from '../types';
import { attemptsShown, locatorLogOf, locatorPosition, locatorSummary, usesLocators, locatorLogAsJson, locatorLogAsCsv, downloadText, type LocatorAttempt } from '../lib/locatorLog';

export const OUTCOME_LABEL: Record<LocatorAttempt['outcome'], string> = {
  used: 'found it, used',
  agree: 'found the same thing',
  mismatch: 'found something DIFFERENT',
  'not-found': 'not on the page',
  hidden: 'on the page but hidden',
  invalid: 'could not be read',
  skipped: 'not needed (an earlier way found it)',
};

function PositionBadge({ r }: { r: RunResult }) {
  const p = locatorPosition(r);
  if (p.kind === 'n/a') return <span className="text-subtle">—</span>;
  const cls = p.kind === 'primary' ? 'bg-success-bg text-success-fg' : p.kind === 'kind' ? 'bg-raised text-muted' : p.kind === 'fallback' ? 'bg-warning-bg text-warning-fg' : 'bg-danger-bg text-danger-fg';
  return <span title={p.title} className={`inline-block px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${cls}`}>{p.label}</span>;
}

export { PositionBadge as LocatorPositionBadge };

// Every step of a run that located an element: which locator of its chain matched, and
// what happened to the others. Steps that needed a fallback are the ones whose recording
// is drifting from the page.
export function LocatorLogTable({ runId, results }: { runId: string; results: RunResult[] }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [onlyHealed, setOnlyHealed] = useState(false);
  const toggle = (id: string) => setOpen(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const steps = results.filter(usesLocators);
  const summary = locatorSummary(results);
  const shown = onlyHealed ? steps.filter(r => locatorPosition(r).kind !== 'primary') : steps;

  if (steps.length === 0) {
    return <div className="px-6 py-8 text-sm text-muted">No step in this run had to find something on the page, so there is nothing to show here.</div>;
  }

  return (
    <div>
      {/* The first line says what this is, in plain words (review 2026-12-06, C12); the technical words follow. */}
      <p className="px-4 pt-3 text-sm text-ink" data-testid="locator-log-first-line">How each step found what it acts on. A step keeps several ways of finding the same thing, each called a <span className="underline decoration-dotted" title="Also called a selector">locator</span>. When the first one stops working, a spare one (a fallback) is used: a sign that the page has changed since the test was recorded.</p>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b bg-raised">
        <div className="text-sm text-muted">
          <span className="font-medium text-ink">{summary.steps}</span> step{summary.steps === 1 ? '' : 's'} had to find something
          {' · '}<span className={summary.healed ? 'text-warning-fg font-medium' : ''}>{summary.healed} used a fallback locator</span>
          {' · '}<span className={summary.unmatched ? 'text-danger-fg font-medium' : ''}>{summary.unmatched} matched nothing</span>
          {summary.disputed > 0 && <>{' · '}<span className="text-warning-fg font-medium" title="Some of the step's locators pointed at a different thing than the one chosen: the page has changed since the test was recorded">{summary.disputed} with disagreeing locators</span></>}
        </div>
        <div className="flex items-center gap-3 no-print">
          <label className="flex items-center gap-1.5 text-xs text-muted cursor-pointer">
            <input type="checkbox" checked={onlyHealed} onChange={e => setOnlyHealed(e.target.checked)} /> Only steps that did not use their first locator
          </label>
          <button onClick={() => downloadText(`run-${runId}-locators.json`, locatorLogAsJson(runId, results), 'application/json')} className="inline-flex items-center gap-1 text-xs text-brand-600 hover:text-brand-800"><Download className="w-3.5 h-3.5" /> JSON</button>
          <button onClick={() => downloadText(`run-${runId}-locators.csv`, locatorLogAsCsv(results), 'text/csv')} className="inline-flex items-center gap-1 text-xs text-brand-600 hover:text-brand-800"><Download className="w-3.5 h-3.5" /> CSV</button>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b bg-raised">
            <tr>
              <th className="text-left px-4 py-3 font-medium text-muted w-12">#</th>
              <th className="text-left px-4 py-3 font-medium text-muted">Step</th>
              <th className="text-left px-4 py-3 font-medium text-muted">Result</th>
              <th className="text-left px-4 py-3 font-medium text-muted" title="Also called a selector">Locator used</th>
              <th className="text-left px-4 py-3 font-medium text-muted" title="The first locator of the step, or a spare one (a fallback)">Which one worked</th>
              <th className="text-left px-4 py-3 font-medium text-muted w-28" title="Every locator the step keeps, in the order they are tried (the chain)">All its locators</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr><td colSpan={6} className="px-4 py-6 text-center text-sm text-muted">Every step used its first locator.</td></tr>
            )}
            {shown.map(r => {
              const log = locatorLogOf(r)!;
              const isOpen = open.has(r.id);
              const recorded = !!r.locator_log;
              return (
                <Fragment key={r.id}>
                  <tr className={`border-b last:border-0 ${r.status === 'failed' ? 'bg-danger-bg' : ''}`}>
                    <td className="px-4 py-3 text-subtle">{r.sequence}</td>
                    <td className="px-4 py-3"><span className="inline-block px-2 py-0.5 rounded text-xs font-medium bg-brand-50 text-brand-700">{r.action_type}</span></td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded text-xs font-medium ${r.status === 'passed' ? 'bg-success-bg text-success-fg' : r.status === 'warned' ? 'bg-warning-bg text-warning-fg' : 'bg-danger-bg text-danger-fg'}`}>{r.status}</span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-ink break-all max-w-md">{log.used ?? <span className="text-subtle">none</span>}</td>
                    <td className="px-4 py-3"><PositionBadge r={r} /></td>
                    <td className="px-4 py-3">
                      <button onClick={() => toggle(r.id)} className="inline-flex items-center gap-0.5 text-xs text-brand-600 hover:text-brand-800" title="Show every recorded locator and what happened to it">
                        {isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />} {log.total} locator{log.total === 1 ? '' : 's'}
                      </button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-b last:border-0">
                      <td colSpan={6} className="px-6 py-3 bg-raised">
                        {!recorded && <div className="text-xs text-muted mb-2">This run is from before each locator's outcome was kept: only the one that worked is known.</div>}
                        <table className="w-full text-xs">
                          <tbody>
                            {attemptsShown(log).map(a => (
                              <tr key={a.index} className={a.outcome === 'used' || a.outcome === 'agree' ? 'text-success-fg' : a.outcome === 'mismatch' ? 'text-danger-fg' : a.outcome === 'skipped' ? 'text-subtle' : 'text-muted'}>
                                <td className="py-0.5 pr-3 w-6">{a.index}</td>
                                <td className="py-0.5 pr-3 font-mono break-all">{a.selector}</td>
                                <td className="py-0.5 pr-3 whitespace-nowrap">{a.label ? a.label : recorded ? OUTCOME_LABEL[a.outcome] : a.outcome === 'used' ? OUTCOME_LABEL.used : a.outcome === 'skipped' ? OUTCOME_LABEL.skipped : 'did not match'}{a.matches != null && a.outcome !== 'used' && a.matches > 0 ? ` (${a.matches} ${a.matches === 1 ? 'thing' : 'things'} on the page)` : ''}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <div className="text-xs text-subtle mt-2">
                          {log.durationMs != null && <>Found in {log.durationMs} ms</>}
                          {log.consensus && <>{log.durationMs != null ? ' · ' : ''}chosen because most locators agreed{log.consensus.dissent > 0 ? <span className="text-warning-fg">, {log.consensus.dissent} locator{log.consensus.dissent === 1 ? '' : 's'} disagreed</span> : ', every matching locator agreed'}</>}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

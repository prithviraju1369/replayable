import { useState, useEffect, Fragment } from 'react';
import { requestName, requestSentence, answerWords, callRuleWords } from '../lib/stepWords.js';
import * as stepWords from '../lib/stepWords.js';

// The rows under one request: each rule with its verdict. "It works" is saved as two rules (an answer
// came: at least 200; a success: less than 300) and is ONE row with one verdict (review round three,
// D13: a run in which nobody answered read "An answer came ✗" and "It works ✓"). The words library
// says which rules are one row (`callRuleRows`, the recorder's stepWords.js); a copy of the library
// from before that says each rule on its own row, as until now.
type RuleRow = { words: string; passed: boolean | null; warned: boolean; actual: unknown; message: string | null };
export function ruleRows(results: any[]): RuleRow[] {
  const rows = (stepWords as { callRuleRows?: (results: any[]) => RuleRow[] }).callRuleRows;
  if (typeof rows === 'function') return rows(results);
  return results.map(r => ({ words: callRuleWords(r), passed: typeof r.passed === 'boolean' ? r.passed : null, warned: r.warned === true, actual: r.actual ?? null, message: r.message || null }));
}
import { Image, ChevronDown, ChevronRight } from 'lucide-react';
import type { RunResult } from '../types';
import { screenshotRef, DEVICE_EVIDENCE_TITLE, isDeviceSrc, STORAGE_FULL_MESSAGE } from '../lib/screenshots';
import { DeviceScreenshotNote } from './DeviceScreenshotNote';
import { LocatorPositionBadge } from './LocatorLogTable';
import { usesLocators } from '../lib/locatorLog';
import { humanizeStepError } from '../lib/stepErrors';
import { Duration } from '../ui/format';
import { StatusBadge } from '../ui';
import { StepBadge } from './StepBadge';
import { describeStep } from '../lib/stepLabels';
import { isNotShown, NOT_SHOWN_LABEL, isLeftOut, LEFT_OUT_LABEL } from '../lib/runTrace';

function ScreenshotModal({ src, onClose }: { src: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-8" onClick={onClose}>
      <div className="relative max-w-5xl max-h-full" onClick={e => e.stopPropagation()}>
        <button onClick={onClose} className="absolute -top-3 -right-3 w-8 h-8 bg-card rounded-full shadow flex items-center justify-center text-muted hover:text-ink text-lg font-bold">×</button>
        <img src={src} alt="Screenshot" className="max-w-full max-h-[85vh] rounded-lg shadow-2xl"
          onError={e => { const el = e.currentTarget; el.style.display = 'none'; const msg = el.nextElementSibling as HTMLElement | null; if (msg) msg.style.display = 'block'; }} />
        <div style={{ display: 'none' }} className="bg-card rounded-lg p-6 text-sm text-ink max-w-md">{isDeviceSrc(src) ? <DeviceScreenshotNote /> : 'The screenshot could not be loaded. Reload the page to try again.'}</div>
      </div>
    </div>
  );
}

// Details a network check stored: the rules with pass/fail and actual values, and the
// request that was matched (or every candidate that was seen when nothing matched).
export function NetworkDetails({ data }: { data: any }) {
  const [openBody, setOpenBody] = useState<string | null>(null);
  const candidates: any[] = data.matched || data.candidates || [];
  const pretty = (t: string | null) => { if (!t) return ''; try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } };
  return (
    <div className="px-6 py-3 bg-raised border-b border-line text-xs space-y-3">
      {data.window && <div className="text-muted">Looked for <span title={data.urlPattern}>“{requestName(data.urlPattern)}”</span> {String(data.window).replace(/ \([^)]*\)$/, '')}.</div>}
      {data.notCalled && <div className="text-muted">This must never happen. {data.passed ? 'It did not.' : 'It did:'}</div>}
      {data.expectedCalls && <div className="text-muted">Expected {data.expectedCalls.op === 'gte' ? 'at least' : data.expectedCalls.op === 'lte' ? 'at most' : 'exactly'} {data.expectedCalls.value} time(s); it happened {data.callCount} time(s).</div>}
      {Array.isArray(data.warnings) && data.warnings.length > 0 && (
        <div className="bg-warning-bg border border-warning-border text-warning-fg rounded-md p-2 space-y-0.5">
          <div className="font-semibold">Passed with warnings</div>
          {data.warnings.map((w: string, i: number) => <div key={i}>{w}</div>)}
        </div>
      )}
      {candidates.length === 0 && Array.isArray(data.seen) && (
        <div>
          <div className="font-semibold text-ink mb-1">What the page did instead ({data.seen.length})</div>
          <ul className="text-muted space-y-0.5">{data.seen.map((e: any, i: number) => <li key={i} title={`${e.method} ${e.url}`}>{requestSentence(e.method, e.url)}: {answerWords(e.status).toLowerCase()}</li>)}</ul>
        </div>
      )}
      {Array.isArray(data.others) && data.others.length > 0 && <div className="text-muted">It happened more than once. The times that did not fit are listed after the one that did.</div>}
      {[...candidates, ...(Array.isArray(data.others) ? data.others : [])].map((c: any, i: number) => (
        <div key={i} className="bg-card border border-line rounded-md p-3 space-y-2">
          <div className="text-ink break-words" title={`${c.method} ${c.status ?? ''} ${c.url}`}><span className="font-semibold">{requestSentence(c.method, c.url)}</span> <span className={c.status && c.status < 400 ? 'text-success-fg' : 'text-danger-fg'}>{answerWords(c.status)}{c.status ? ` (code ${c.status})` : ''}</span>{c.duration != null ? <span className="text-muted"> · {Math.round(c.duration)} ms</span> : null}</div>
          {Array.isArray(c.checkResults) && c.checkResults.length > 0 && (
            <table className="w-full text-xs"><tbody>
              {ruleRows(c.checkResults).map((r, k: number) => (
                <tr key={k} data-testid="call-rule-row" className={r.warned ? 'text-warning-fg' : r.passed === false ? 'text-danger-fg' : r.passed === null ? 'text-muted' : ''}>
                  <td className="py-0.5 pr-2 w-5" title={r.warned ? 'Not true, but it only warns' : r.passed === null ? 'Not looked at in this run' : undefined}>{r.warned ? '!' : r.passed === null ? '·' : r.passed ? '✓' : '✗'}</td>
                  <td className="py-0.5 pr-3 break-words">{(w => w.charAt(0).toUpperCase() + w.slice(1))(r.words)}</td>
                  <td className="py-0.5 break-all text-muted">{r.actual != null ? `it was “${String(r.actual).slice(0, 120)}”` : ''}{r.message ? <span className="text-muted"> · {r.message}</span> : null}</td>
                </tr>
              ))}
            </tbody></table>
          )}
          <div className="flex gap-3">
            {['requestBody', 'responseBody'].map(k => c[k] ? (
              <button key={k} onClick={() => setOpenBody(openBody === `${i}:${k}` ? null : `${i}:${k}`)} className="text-brand-600 hover:text-brand-800">{openBody === `${i}:${k}` ? 'Hide' : 'Show'} {k === 'requestBody' ? 'what was sent' : 'what came back'}</button>
            ) : null)}
          </div>
          {openBody?.startsWith(`${i}:`) && (
            <pre className="bg-inverse text-neutral-200 rounded p-2 overflow-auto max-h-64 whitespace-pre-wrap break-all">{pretty(c[openBody.split(':')[1]])}</pre>
          )}
        </div>
      ))}
    </div>
  );
}

// `execution`: where the run happened ('browser' = the person's own Chrome), to explain a missing picture.
export function FunctionalResultsTable({ results, execution = null }: { results: RunResult[]; execution?: string | null }) {
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });

  // A link to `#step-7` (the comparison page's cells) lands on that step's row once the
  // results are there: the rows arrive after the page, so the browser's own jump misses them.
  const jumped = useState({ done: false })[0];
  useEffect(() => {
    const m = /^#step-(\d+)$/.exec(window.location.hash);
    if (!m || jumped.done || !results.some(r => String(r.sequence) === m[1])) return;
    jumped.done = true;
    document.getElementById(`step-${m[1]}`)?.scrollIntoView({ block: 'center' });
  }, [results, jumped]);

  function getScreenshotUrl(_path: string | null, r?: RunResult) {
    return r ? screenshotRef(r)?.src ?? null : null;
  }

  return (
    <>
      {previewSrc && <ScreenshotModal src={previewSrc} onClose={() => setPreviewSrc(null)} />}
      <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b bg-raised">
          <tr>
            <th className="text-left px-4 py-3 font-medium text-muted w-12">#</th>
            <th className="text-left px-4 py-3 font-medium text-muted">Step</th>
            <th className="text-left px-4 py-3 font-medium text-muted">Result</th>
            <th className="text-left px-4 py-3 font-medium text-muted" title="The locator that found it (also called a selector)">Locator</th>
            <th className="text-left px-4 py-3 font-medium text-muted">Value</th>
            <th className="text-left px-4 py-3 font-medium text-muted">Time</th>
            <th className="text-left px-4 py-3 font-medium text-muted">What happened</th>
            <th className="text-left px-4 py-3 font-medium text-muted w-20">Screenshot</th>
          </tr>
        </thead>
        <tbody>
          {results.map(r => {
            const screenshotUrl = getScreenshotUrl(r.screenshot_path, r);
            // A browser run embeds its screenshots (data URLs), so there is nothing "on device" to start.
            const isDevice = r.screenshot_storage === 'device' && !String(r.screenshot_url || '').startsWith('data:');
            const hasNetwork = r.visual_comparison?.kind === 'network';
            const isOpen = open.has(r.id);
            return (
              <Fragment key={r.id}>
              <tr id={`step-${r.sequence}`} className={`scroll-mt-20 border-b last:border-0 ${r.status === 'failed' ? 'bg-danger-bg' : r.status === 'warned' ? 'bg-warning-bg' : ''}`}>
                <td className="px-4 py-3 text-subtle">{r.sequence}</td>
                <td className="px-4 py-3">
                  <StepBadge actionType={r.action_type} />
                  {hasNetwork && (
                    <button onClick={() => toggle(r.id)} className="ml-2 inline-flex items-center gap-0.5 text-xs text-brand-600 hover:text-brand-800 align-middle" title="Show the request this check matched and each rule's result">
                      {isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />} details
                    </button>
                  )}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={r.status} label={isNotShown(r) ? NOT_SHOWN_LABEL : isLeftOut(r) ? LEFT_OUT_LABEL : undefined} title={r.status === 'skipped' ? (r.error_message || 'Not checked') : r.status === 'warned' ? 'A warn-only rule missed; the step still passed' : undefined} />
                </td>
                <td className="px-4 py-3 text-xs text-muted max-w-xs">
                  <div className="font-mono truncate" title={r.selector_used || ''}>{r.selector_used || '-'}</div>
                  {usesLocators(r) && <div className="mt-0.5"><LocatorPositionBadge r={r} /></div>}
                </td>
                <td className="px-4 py-3 text-xs text-muted max-w-xs">
                  {(() => { const d = describeStep(r); return <div className="truncate" title={r.value || ''}>{d || r.value || '-'}</div>; })()}
                  {r.step_deleted && <div className="text-subtle mt-0.5" title="The run shows the step as it was when it ran">Step since removed from the test</div>}
                  {r.visual_comparison?.actualText && (
                    <div className="truncate text-subtle mt-0.5" title={r.visual_comparison.actualText}>
                      Actual: {r.visual_comparison.actualText}
                    </div>
                  )}
                </td>
                <td className="px-4 py-3 text-muted whitespace-nowrap"><Duration ms={r.execution_time_ms || null} /></td>
                <td className="px-4 py-3 text-danger-fg text-xs max-w-xs">
                  {(() => { const h = humanizeStepError(r.error_message, r); return h ? <span className={`block truncate ${r.status === 'warned' ? 'text-warning-fg' : ''}`} title={h.detail}>{h.summary}</span> : ''; })()}
                </td>
                <td className="px-4 py-3">
                  {screenshotUrl ? (
                    <button
                      onClick={() => setPreviewSrc(screenshotUrl)}
                      className="flex items-center gap-1 text-xs text-brand-600 hover:text-brand-800"
                      title={isDevice ? DEVICE_EVIDENCE_TITLE : undefined}
                    >
                      <Image className="w-3.5 h-3.5" /> View{isDevice ? ' (on device)' : ''}
                    </button>
                  ) : r.screenshot_storage === 'expired' ? (
                    <span className="text-subtle text-xs" title="Screenshots are kept for a limited time.">No longer kept</span>
                  ) : r.screenshot_storage === 'full' ? (
                    <span className="text-subtle text-xs" title={STORAGE_FULL_MESSAGE}>Not kept: storage full</span>
                  ) : execution === 'browser' ? (
                    <span className="text-subtle text-xs" title="A run in your own browser can only take a picture while the test's tab is in front. This step ran while another tab or window was in front.">No picture: tab not in front</span>
                  ) : (
                    <span className="text-subtle text-xs">-</span>
                  )}
                </td>
              </tr>
              {hasNetwork && isOpen && (
                <tr><td colSpan={8} className="p-0"><NetworkDetails data={r.visual_comparison} /></td></tr>
              )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
    </>
  );
}

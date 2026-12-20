import { useState } from 'react';
import type { RunResult } from '../types';
import { screenshotRef } from '../lib/screenshots';
import { tokens } from '../design/tokens';
import { ComparedGroupsNote } from './CheckOptions';
import { DesignReportCard } from './runResults/DesignReport';

function getScreenshotUrl(result: RunResult) {
  return screenshotRef(result)?.src ?? null;
}

function getFigmaImageUrl(vcd: any) {
  if (!vcd?.figmaFileKey || !vcd?.figmaNodeId) return null;
  return `https://www.figma.com/design/${vcd.figmaFileKey}?node-id=${vcd.figmaNodeId.replace(/:/g, '-')}`;
}

// The name a person gave or saw for a design check: the check's own label, the Figma
// layer's name, or the element's. The node id and the locator are technical details.
export function designCheckLabel(vcd: any): string | null {
  const text = [vcd?.label, vcd?.figmaNodeName, vcd?.elementLabel].find(v => typeof v === 'string' && v.trim());
  return text ? String(text).trim() : null;
}

function matchColor(score: number) {
  if (score >= 90) return { bg: tokens.status.success.bg, text: tokens.status.success.fg, bar: tokens.status.success.solid, label: 'Excellent' };
  if (score >= 70) return { bg: tokens.status.warning.bg, text: tokens.status.warning.fg, bar: tokens.status.warning.solid, label: 'Acceptable' };
  return { bg: tokens.status.danger.bg, text: tokens.status.danger.fg, bar: tokens.status.danger.solid, label: 'Needs fix' };
}

function PropertyRow({ prop, expected, actual, diff, ignored }: { prop: string; expected: string; actual: string; diff?: string; ignored?: boolean }) {
  const isMatch = !diff || diff === '0';
  return (
    <tr className={isMatch ? '' : ignored ? 'bg-raised' : 'bg-danger-bg'}>
      <td className="px-3 py-1.5 text-xs font-medium text-ink capitalize">
        {prop.replace(/([A-Z])/g, ' $1').trim()}
        {ignored && <span className="ml-1 text-[9px] text-subtle">(info)</span>}
      </td>
      <td className="px-3 py-1.5 text-xs text-brand-700 font-mono">{expected}</td>
      <td className="px-3 py-1.5 text-xs text-brand-700 font-mono">{actual}</td>
      <td className="px-3 py-1.5 text-xs text-center">
        {isMatch ? (
          <span className="text-success-fg font-bold">&#10003;</span>
        ) : ignored ? (
          <span className="text-subtle font-medium">&Delta; {diff}</span>
        ) : (
          <span className="text-danger-fg font-medium">&Delta; {diff}</span>
        )}
      </td>
    </tr>
  );
}

// A design check's result: the design report for a result with `kind: 'design'`, today's card for the older ones.
export function VisualComparisonCard({ result }: { result: RunResult }) {
  return result.visual_comparison?.kind === 'design' ? <DesignReportCard result={result} /> : <ComparisonCardOf result={result} />;
}

function ComparisonCardOf({ result }: { result: RunResult }) {
  const vc = result.visual_comparison;
  const vcd = result.visual_check_data;
  const [imgOpen, setImgOpen] = useState(false);
  const screenshotUrl = getScreenshotUrl(result);
  const figmaUrl = getFigmaImageUrl(vcd);
  const nodeId = vcd?.figmaNodeId || '';
  const selector = vcd?.elementSelector || result.selector_used || '';

  const score = vc?.matchScore ?? null;
  const colors = score !== null ? matchColor(score) : null;
  const totalProps = vc?.propertiesCompared?.length || 0;
  const matchedProps = totalProps - (vc?.mismatches?.length || 0);
  const mismatches = vc?.mismatches || [];
  const elementNotFound = mismatches.length === 1 && mismatches[0]?.property === 'element';

  return (
    <div className="bg-card border rounded-xl overflow-hidden shadow-sm print:break-inside-avoid">
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-3 border-b bg-raised">
        <div className="flex items-center gap-3">
          <span className={`text-lg ${result.status === 'passed' ? 'text-success-fg' : 'text-danger-fg'}`}>
            {result.status === 'passed' ? '\u2705' : '\u274C'}
          </span>
          <div>
            <div className="text-sm font-semibold text-ink" title={nodeId ? `Figma node ${nodeId}` : undefined}>
              Step {result.sequence}
              <span className="ml-2 font-normal text-ink">{designCheckLabel(vcd) || 'Design check'}</span>
            </div>
            <details className="text-xs text-muted">
              <summary className="cursor-pointer select-none hover:text-ink">Technical details</summary>
              <div className="mt-1 space-y-0.5">
                <div className="break-all max-w-md">Found by <code className="font-mono">{selector || 'nothing recorded'}</code></div>
                {nodeId && <div>Figma node <code className="font-mono">{nodeId}</code></div>}
              </div>
            </details>
          </div>
        </div>

        {/* Score donut */}
        {score !== null && colors && (
          <div className="flex items-center gap-3 flex-shrink-0">
            <div className="relative w-14 h-14">
              <svg viewBox="0 0 36 36" className="w-14 h-14">
                <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none" stroke={tokens.neutral[200]} strokeWidth="3" />
                <path d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                  fill="none" stroke={colors.bar} strokeWidth="3"
                  strokeDasharray={`${score}, 100`} strokeLinecap="round" />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-xs font-bold" style={{ color: colors.text }}>{score}%</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs text-muted">{matchedProps}/{totalProps} props</div>
              <div className="text-xs font-medium" style={{ color: colors.text }}>{colors.label}</div>
            </div>
          </div>
        )}
      </div>

      {/* What was compared and what the person left out (a check with a choice only) */}
      <ComparedGroupsNote comparison={vc} />

      {/* Body */}
      {elementNotFound ? (
        /* Element not found state */
        <div className="p-5">
          <div className="flex gap-4">
            {/* Screenshot of what the page looked like */}
            {screenshotUrl && (
              <div className="w-48 flex-shrink-0">
                <div className="text-[10px] font-medium text-muted mb-1 uppercase">Page screenshot</div>
                <img src={screenshotUrl} alt={`Step ${result.sequence}`}
                  className="w-full rounded border cursor-pointer hover:shadow-lg transition-shadow"
                  onClick={() => setImgOpen(true)} />
              </div>
            )}
            <div className="flex-1">
              <div className="bg-danger-bg border border-danger-border rounded-lg p-4">
                <div className="text-sm font-semibold text-danger-fg mb-2">It was not found on the page</div>
                <div className="text-xs text-danger-fg mb-2">
                  The element was not on the page when the run reached this step.
                </div>
                <div className="bg-card rounded p-2 border border-danger-border">
                  <div className="text-[10px] text-muted mb-1">Found by</div>
                  <code className="text-xs text-danger-fg break-all">{mismatches[0]?.expected || selector}</code>
                </div>
                {figmaUrl && (
                  <a href={figmaUrl} target="_blank" rel="noopener noreferrer"
                    className="inline-block mt-3 text-xs text-brand-700 hover:text-brand-700 underline">
                    Open in Figma &rarr;
                  </a>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : vc ? (
        /* Comparison data exists */
        <div className="flex">
          {/* Screenshot */}
          {screenshotUrl && (
            <div className="w-56 flex-shrink-0 border-r bg-raised p-3 flex flex-col items-center justify-center">
              <div className="text-[10px] font-medium text-muted mb-1 uppercase">Web (Actual)</div>
              <img src={screenshotUrl} alt={`Step ${result.sequence}`}
                className="max-w-full max-h-40 rounded cursor-pointer border hover:shadow-lg transition-shadow"
                onClick={() => setImgOpen(true)} />
              <div className="text-[10px] text-subtle mt-1">Click to enlarge</div>
            </div>
          )}

          {/* Property comparison table */}
          <div className="flex-1 overflow-x-auto">
            {mismatches.length > 0 ? (
              <table className="w-full text-left">
                <thead>
                  <tr className="border-b bg-raised">
                    <th className="px-3 py-2 text-xs font-medium text-muted">Property</th>
                    <th className="px-3 py-2 text-xs font-medium text-brand-700">Figma (Expected)</th>
                    <th className="px-3 py-2 text-xs font-medium text-brand-600">Actual (Web)</th>
                    <th className="px-3 py-2 text-xs font-medium text-muted text-center">Match</th>
                  </tr>
                </thead>
                <tbody>
                  {mismatches.filter((m: any) => !m.ignored).map((m: any, i: number) => (
                    <PropertyRow key={i} prop={m.property} expected={m.expected} actual={m.actual} diff={m.difference} />
                  ))}
                  {mismatches.filter((m: any) => m.ignored).length > 0 && (
                    <tr><td colSpan={4} className="px-3 py-1 text-[10px] text-subtle uppercase tracking-wide bg-raised border-t">Layout (informational)</td></tr>
                  )}
                  {mismatches.filter((m: any) => m.ignored).map((m: any, i: number) => (
                    <PropertyRow key={`ig-${i}`} prop={m.property} expected={m.expected} actual={m.actual} diff={m.difference} ignored />
                  ))}
                  {vc.propertiesCompared?.filter((p: string) => !mismatches.some((m: any) => m.property === p)).map((p: string, i: number) => (
                    <PropertyRow key={`m-${i}`} prop={p} expected="match" actual="match" diff="0" />
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="flex items-center justify-center h-full p-8">
                <div className="text-center">
                  <div className="text-3xl mb-2">&#10003;</div>
                  <div className="text-sm font-medium text-success-fg">All {totalProps} properties match</div>
                  <div className="text-xs text-subtle mt-1">Within tolerance thresholds</div>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* No comparison data at all */
        <div className="p-4 text-center text-sm text-muted">
          {result.error_message || 'No comparison data available'}
          {figmaUrl && (
            <a href={figmaUrl} target="_blank" rel="noopener noreferrer"
              className="block mt-2 text-xs text-brand-700 hover:text-brand-700 underline">
              Open in Figma &rarr;
            </a>
          )}
        </div>
      )}

      {/* Error row */}
      {result.error_message && !elementNotFound && (
        <div className="px-5 py-2 bg-danger-bg border-t text-xs text-danger-fg">
          <span className="font-medium">Error:</span> {result.error_message}
        </div>
      )}

      {/* Figma link footer */}
      {figmaUrl && !elementNotFound && (
        <div className="px-5 py-1.5 border-t bg-raised flex items-center gap-2">
          <a href={figmaUrl} target="_blank" rel="noopener noreferrer" title={nodeId ? `Figma node ${nodeId}` : undefined}
            className="text-[10px] text-brand-700 hover:text-brand-700 underline truncate">Open in Figma</a>
        </div>
      )}

      {/* Screenshot modal */}
      {imgOpen && screenshotUrl && (
        <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-8" onClick={() => setImgOpen(false)}>
          <div className="relative max-w-5xl max-h-full" onClick={e => e.stopPropagation()}>
            <button onClick={() => setImgOpen(false)} className="absolute -top-3 -right-3 w-8 h-8 bg-card rounded-full shadow flex items-center justify-center text-muted hover:text-ink text-lg font-bold">&times;</button>
            <img src={screenshotUrl} alt="Screenshot" className="max-w-full max-h-[85vh] rounded-lg shadow-2xl" />
          </div>
        </div>
      )}
    </div>
  );
}

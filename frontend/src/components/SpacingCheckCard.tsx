import { Ruler } from 'lucide-react';
import type { RunResult, SpacingComparison } from '../types';
import { spacingSentence } from '../lib/stepLabels';
import { useTechnicalDetails } from '../lib/technicalDetails';

interface Props {
  result: RunResult;
}

// What a spacing check measures, in the words the test page uses for it ("Across", "Down"; a padding
// check: the side of the box).
const MEASURED: Record<string, string> = { horizontal: 'Across', vertical: 'Down', top: 'Above it', right: 'To its right', bottom: 'Below it', left: 'To its left' };

// A spacing check of a run: named as on the test page ("The space between “Remove” and “Add to cart”"),
// "Passed" or "Failed" in a word, what was measured against what was expected. How each part was found
// (its locator) shows only with "Technical details" (review 2026-12-07).
export function SpacingCheckCard({ result }: Props) {
  const scd = result.visual_check_data as any;
  const comparison = result.visual_comparison as SpacingComparison | null;
  const [technical] = useTechnicalDetails();

  const passed = result.status === 'passed';
  // A padding check: the first part sits inside the second (its box) and the rows are its sides.
  const padding = scd?.mode === 'padding' || comparison?.mode === 'padding';
  const name = spacingSentence(padding ? { ...scd, mode: 'padding' } : scd).replace(/^Check the space/, 'The space');

  return (
    <div className={`border rounded-lg overflow-hidden ${passed ? 'border-success-border' : 'border-danger-border'}`} data-testid="spacing-card">
      <div className={`px-4 py-3 flex items-center justify-between gap-3 ${passed ? 'bg-success-bg' : 'bg-danger-bg'}`}>
        <div className="flex items-start gap-2 min-w-0">
          <Ruler className="w-4 h-4 mt-0.5 text-muted shrink-0" aria-hidden />
          <div className="min-w-0">
            <div className="text-sm font-semibold text-ink break-words" data-testid="spacing-name">{name}</div>
            {technical && (
              <div className="text-xs text-muted font-mono mt-0.5 break-all">
                {scd?.element1Selector} · {scd?.element2Selector}
              </div>
            )}
          </div>
        </div>
        <span className={`shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full ${passed ? 'bg-success-bg text-success-fg' : 'bg-danger-bg text-danger-fg'}`}>
          {passed ? 'Passed' : 'Failed'}
        </span>
      </div>

      {/* Which part of the page each one was found as: its words; the locator with "Technical details". */}
      {comparison?.matched && (technical || comparison.matched.element1.text || comparison.matched.element2.text) && (
        <div className="px-4 py-2 border-t border-line text-xs text-muted space-y-0.5">
          {([['1', comparison.matched.element1], ['2', comparison.matched.element2]] as const).filter(([, m]) => technical || m.text).map(([n, m]) => (
            <div key={n} className="flex items-baseline gap-2 min-w-0">
              <span className="shrink-0">{padding ? (n === '1' ? 'The part measured' : 'The box around it') : n === '1' ? 'First part' : 'Second part'}</span>
              {m.text && <span className="text-ink truncate">“{m.text}”</span>}
              {technical && <span className="font-mono truncate" title={m.selectorUsed}>{m.selectorUsed}</span>}
            </div>
          ))}
        </div>
      )}

      {comparison?.errorMessage && (
        <div className="px-4 py-3 bg-danger-bg border-t border-danger-border text-sm text-danger-fg">
          {comparison.errorMessage}
        </div>
      )}

      {comparison?.details && comparison.details.length > 0 && (
        <div className="overflow-x-auto">
        <table className="w-full text-sm border-t">
          <thead className="bg-raised">
            <tr>
              <th className="px-4 py-2 text-left text-xs font-medium text-muted">{padding ? 'Space' : 'Measured'}</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-muted">Expected</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-muted">What it was</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-muted">Difference</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-muted">Allowed</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-muted">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {comparison.details.map((d, i) => {
              const diff = d.actual !== null ? Math.round(Math.abs(d.actual - d.expected) * 10) / 10 : null;
              return (
                <tr key={i} className={d.passed ? '' : 'bg-danger-bg'}>
                  <td className="px-4 py-2 font-medium text-ink">{MEASURED[d.direction] || d.direction}</td>
                  <td className="px-4 py-2 tabular-nums text-ink">{d.expected} px</td>
                  <td className="px-4 py-2 tabular-nums text-ink">{d.actual != null ? `${d.actual} px` : 'Could not be measured'}</td>
                  <td className={`px-4 py-2 tabular-nums ${d.passed ? 'text-success-fg' : 'text-danger-fg'}`}>
                    {diff !== null ? `${diff} px` : ''}
                  </td>
                  <td className="px-4 py-2 text-subtle tabular-nums">{d.tolerance} px either way</td>
                  <td className={`px-4 py-2 font-medium ${d.passed ? 'text-success-fg' : 'text-danger-fg'}`}>{d.passed ? 'Passed' : 'Failed'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      )}
    </div>
  );
}

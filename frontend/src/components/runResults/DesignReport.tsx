import { useState } from 'react';
import { ChevronDown, ChevronRight, Figma } from 'lucide-react';
import type { RunResult } from '../../types';
import { Callout, Segmented, Table, THead, TH, TR, TD, cx, type Tone } from '../../ui';
import { designName, designReportSummary, groupLikeParts, figmaLinkOf, formatDesignValue, partOutcome, partState, propertyLabel, readColour, reportHeaderLine } from '../../lib/designThings';

const TONE_TEXT: Record<'warning' | 'success' | 'danger' | 'neutral', string> = { warning: 'text-warning-fg', success: 'text-success-fg', danger: 'text-danger-fg', neutral: 'text-muted' };

function Value({ value, property }: { value: unknown; property?: string }) {
  const colour = readColour(value);
  return (
    <span className="inline-flex items-center gap-1.5 break-words">
      {colour && !colour.none && <span aria-hidden className="w-3.5 h-3.5 rounded-sm border border-line-strong shrink-0" style={{ background: colour.hex }} />}
      <span>{formatDesignValue(value, property)}</span>
    </span>
  );
}

type Show = 'differences' | 'all';

function PartBlock({ part, thingsCompared, show, also = [] }: { part: any; thingsCompared: number; show: Show; /** Other parts that differ in exactly the same way. */ also?: any[] }) {
  const state = partState(part);
  const outcome = partOutcome(part, thingsCompared);
  const [open, setOpen] = useState(state === 'different');
  const rows: any[] = Array.isArray(part.rows) ? part.rows : [];
  const shown = show === 'differences' ? rows.filter(r => r.match === false) : rows;
  const canOpen = state === 'different' || state === 'same';
  return (
    <div className="border-t border-line" data-testid="design-report-part">
      <button type="button" disabled={!canOpen} aria-expanded={canOpen ? open : undefined} onClick={() => setOpen(o => !o)}
        className="w-full flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3.5 py-2.5 bg-raised text-left disabled:cursor-default">
        <span className="min-w-0 flex items-center gap-1.5 text-[13px] font-semibold text-ink">
          {canOpen && (open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" aria-hidden /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" aria-hidden />)}
          <span className="break-words">{also.length ? `${also.length + 1} parts with the same ${Number(part.differences) === 1 ? 'difference' : 'differences'}` : part.label || 'A part of the page'}</span>
        </span>
        <span className={cx('text-xs font-semibold', TONE_TEXT[outcome.tone])}>{also.length ? `${outcome.text} each` : outcome.text}</span>
      </button>
      {also.length > 0 && <p className="px-3.5 py-2 text-xs text-muted break-words" data-testid="design-report-alike">{[part, ...also].map(p => p.label || 'a part of the page').join(' · ')}</p>}
      {state === 'missing' && part.reason && <p className="px-3.5 py-2 text-xs text-muted">{part.reason}</p>}
      {canOpen && open && (
        shown.length ? (
          <Table className="rounded-none border-0 border-t shadow-none">
            {/* On a phone the last column does not fit; a row that differs is tinted, which says the same. */}
            <THead><tr><TH>What</TH><TH>In Figma</TH><TH>On the page</TH><TH className="hidden sm:table-cell">Result</TH></tr></THead>
            <tbody>
              {shown.map((r, i) => (
                <TR key={`${r.property}-${i}`} tone={r.match === false ? 'warning' : undefined}>
                  <TD className="font-medium">{propertyLabel(r.property || r.thing)}</TD>
                  <TD><Value value={r.expected} property={r.property} /></TD>
                  <TD><Value value={r.actual} property={r.property} /></TD>
                  <TD className={cx('hidden sm:table-cell font-semibold whitespace-nowrap', r.match === false ? 'text-warning-fg' : 'text-success-fg')}>{r.match === false ? 'Different' : 'Same'}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        ) : <p className="px-3.5 py-2.5 text-xs text-muted">{rows.length ? 'Nothing differs here.' : 'No values were kept for this part.'}</p>
      )}
    </div>
  );
}

// A design check's result in a run (`visual_comparison.kind === 'design'`): the design, then each part of the
// page it was compared with and what differs. A run only reports a difference; it does not fail for it.
export function DesignReportCard({ result }: { result: RunResult }) {
  const vc = result.visual_comparison;
  const [show, setShow] = useState<Show>(Number(vc?.differences) > 0 ? 'differences' : 'all');
  const parts: any[] = Array.isArray(vc?.parts) ? vc.parts : [];
  const notCompared = vc?.verdict === 'not-compared';
  const things = Array.isArray(vc?.things) ? vc.things.length : 0;
  const link = figmaLinkOf({ figmaFileKey: vc?.design?.fileKey, figmaNodeId: vc?.design?.nodeId });
  const name = designName({ figmaNodeName: vc?.design?.nodeName, label: result.visual_check_data?.label });
  return (
    <div className="rounded-xl border border-line bg-card overflow-hidden" data-testid="design-report" id={`design-step-${result.sequence}`}>
      <div className="p-3.5 flex flex-wrap items-center gap-3">
        <span aria-hidden className="grid place-items-center w-11 h-9 rounded-md border border-line bg-raised text-subtle shrink-0"><Figma className="w-4 h-4" /></span>
        <div className="min-w-0 flex-1 basis-48">
          <div className="text-[15px] font-semibold text-ink break-words">{name}</div>
          <div className="text-xs text-muted break-words">{reportHeaderLine(vc)}</div>
        </div>
        {link && <a href={link} target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium text-brand-700 hover:underline whitespace-nowrap no-print">Open in Figma</a>}
      </div>
      {notCompared ? (
        <div className="px-3.5 pb-3.5">
          <Callout tone="warning" title="Not compared">{vc?.notCompared?.message || 'Figma could not be read, so nothing was compared.'}</Callout>
        </div>
      ) : (
        <>
          {parts.some(p => partState(p) !== 'off') && rowsExist(parts) && (
            <div className="px-3.5 pb-3 no-print">
              <Segmented<Show> value={show} onChange={setShow} options={[{ value: 'differences', label: 'Only differences' }, { value: 'all', label: 'Everything compared' }]} />
            </div>
          )}
          {/* Six prices with the one same difference are one block, while only differences are shown. */}
          {show === 'differences'
            ? groupLikeParts(parts).map((g, i) => <PartBlock key={g.parts[0].key || i} part={g.parts[0]} also={g.parts.slice(1)} thingsCompared={things} show={show} />)
            : parts.map((p, i) => <PartBlock key={p.key || i} part={p} thingsCompared={things} show={show} />)}
        </>
      )}
    </div>
  );
}
function rowsExist(parts: any[]): boolean { return parts.some(p => Array.isArray(p.rows) && p.rows.length > 0); }

// Over the run's steps: what the design checks found, in one line, with a way to the first design that differs.
export function DesignReportSummary({ results, onSelect }: { results: RunResult[]; onSelect: (sequence: number) => void }) {
  const designs = results.filter(r => r.action_type === 'visual-check' && r.visual_comparison?.kind === 'design');
  const summary = designReportSummary(designs.map(r => r.visual_comparison));
  if (!summary) return null;
  const first = designs.find(r => r.visual_comparison.verdict !== 'same');
  const tone: Tone = summary.hasDifferences ? 'warning' : 'success';
  return (
    <div className="rounded-lg border border-line bg-card px-4 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 no-print" data-testid="design-report-summary">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-ink">Design report</h2>
        <p className="text-[13px] text-muted">{summary.lead} <span className={cx('font-semibold', summary.hasDifferences ? 'text-warning-fg' : tone === 'success' ? 'text-success-fg' : '')}>{summary.outcome}</span>{summary.tail}</p>
      </div>
      {first && <button type="button" onClick={() => onSelect(first.sequence)} className="text-[13px] font-medium text-brand-700 hover:underline">{first.visual_comparison.verdict === 'not-compared' ? 'Show the design not compared' : 'Show the first design with a difference'}</button>}
    </div>
  );
}

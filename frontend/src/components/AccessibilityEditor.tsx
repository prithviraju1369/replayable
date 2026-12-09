// "Page is accessible" (`assert-accessible`) on the test page: the standard, what fails the
// test, "Also best practices", the parts left out of the scan, and the problems accepted as known
// when the check was added (they never fail or warn; a new place with the same problem still does).
// The value is JSON { standard, failOn, target?, known, bestPractice?, frames?, ignore?, partNames? }
// (runner a11yCheck.js; lib/scanValue.ts and lib/partsLeftOut.ts write it, the new keys only when
// given). A part left out is not scanned at all; most are left out from a run's page, beside the
// problem (APP-SIDE.md feature 15).
import { useState } from 'react';
import { Button, Select } from '../ui';
import { scanValue } from '../lib/scanValue';
import { readParts, withParts } from '../lib/partsLeftOut';
import { PartsLeftOut } from './PartsLeftOut';
import { SaveStep } from './SaveStep';

const STANDARDS: [string, string][] = [['wcag2a', 'WCAG 2.0 A'], ['wcag2aa', 'WCAG 2.0 AA'], ['wcag21aa', 'WCAG 2.1 AA'], ['wcag22aa', 'WCAG 2.2 AA']];
const FAIL_ON: [string, string][] = [['critical', 'Critical only'], ['serious', 'Critical and serious'], ['all', 'Every problem']];

interface Spec { standard?: string; failOn?: string; target?: string | null; known?: string[]; ignore?: string[]; bestPractice?: boolean; frames?: boolean; partNames?: Record<string, string> }

export function AccessibilityEditor({ value, onSave }: { value: string | null; onSave: (value: string) => void }) {
  const parsed: Spec = (() => { try { const v = JSON.parse(value || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } })();
  const [standard, setStandard] = useState(parsed.standard || 'wcag21aa');
  const [failOn, setFailOn] = useState(parsed.failOn || 'serious');
  const [known, setKnown] = useState<string[]>(Array.isArray(parsed.known) ? parsed.known : []);
  const [bestPractice, setBestPractice] = useState(parsed.bestPractice === true);
  const [frames, setFrames] = useState(parsed.frames === true);
  const initial = readParts(parsed as Record<string, unknown>);
  const [parts, setParts] = useState<string[]>(initial.parts);
  const [names, setNames] = useState<Record<string, string>>(initial.names);
  const [dirty, setDirty] = useState(false);
  const save = () => { onSave(JSON.stringify(withParts(scanValue(parsed as Record<string, unknown>, { standard, failOn, known, bestPractice, frames }), parts, names))); setDirty(false); };

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="accessibility-editor">
      <div className="text-muted">Scans <span className="text-ink font-medium">{parsed.target || 'the whole page'}</span> at this point in the test.</div>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-muted whitespace-nowrap">Standard
          <Select value={standard} onChange={e => { setStandard(e.target.value); setDirty(true); }} className="!w-auto text-xs">
            {STANDARDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </label>
        <label className="flex items-center gap-1.5 text-muted whitespace-nowrap">Fail the test on
          <Select value={failOn} onChange={e => { setFailOn(e.target.value); setDirty(true); }} className="!w-auto text-xs">
            {FAIL_ON.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </label>
      </div>
      <label className="flex items-start gap-1.5 text-muted">
        <input type="checkbox" className="mt-0.5" checked={bestPractice} onChange={e => { setBestPractice(e.target.checked); setDirty(true); }} />
        <span><span className="text-ink">Also best practices</span> (rules beyond the standard, such as one main heading on a page)</span>
      </label>
      <label className="flex items-start gap-1.5 text-muted">
        <input type="checkbox" className="mt-0.5" data-testid="scan-frames" checked={frames} onChange={e => { setFrames(e.target.checked); setDirty(true); }} />
        <span><span className="text-ink">Also inside frames</span> (a chat window or a payment form that sits in a frame of the page)</span>
      </label>
      <PartsLeftOut kind="scan" parts={parts} names={names} onChange={(p, n) => { setParts(p); setNames(n); setDirty(true); }} />
      <div className="flex flex-wrap items-center gap-2 text-muted">
        {known.length === 0
          ? 'No problems are accepted as known: every problem counts.'
          : <>{known.length} known {known.length === 1 ? 'place is' : 'places are'} accepted and will not fail or warn. <button type="button" className="text-brand-600 hover:underline" onClick={() => { setKnown([]); setDirty(true); }}>Count them again</button></>}
      </div>
      <div className="text-muted">A known problem stays accepted at its place; a part left out is not scanned at all.</div>
      <div className="text-subtle">Automated checks find about a third to a half of accessibility problems; a full audit also needs manual testing.</div>
      <SaveStep dirty={dirty} onSave={save} />
    </div>
  );
}

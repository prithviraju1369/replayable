// "Looks the same as last time" (`assert-looks-same`) on the test page: what the picture is of,
// how strict the comparison is, and which parts are left out of the picture. WHICH part the
// picture is of is the step's element (chosen in the recorder; edited as the step's target above),
// or the page when the step has none: as the window shows it, or the whole page from top to bottom
// (APP-SIDE.md feature 13). The value is JSON { target, ignore: [css selectors], strictness,
// whole?, mayDiffer?: { share }, partNames? } (runner looksSame.js; lib/looksValue.ts and
// lib/partsLeftOut.ts write it). A step from code that says how much may differ shows its own
// number under "Up to a percentage I choose".
import { useState } from 'react';
import { Button, Input, Select } from '../ui';
import { lookValue, percentOf, percentRefusal, SHARE, LEVELS } from '../lib/looksValue';
import { readParts, withParts } from '../lib/partsLeftOut';
import { PartsLeftOut } from './PartsLeftOut';
import { SaveStep } from './SaveStep';

const STRICT: { value: string; label: string; hint: string }[] = [
  { value: 'normal', label: 'Normal', hint: '0.1% of the screenshot may differ.' },
  { value: 'exact', label: 'Exact', hint: 'Not one pixel may differ.' },
  { value: 'loose', label: 'Loose', hint: '1% of the screenshot may differ.' },
  { value: SHARE, label: 'Up to a percentage I choose', hint: '' },
];

export function LooksSameEditor({ value, onSave, wholePage }: { value: string | null; onSave: (value: string) => void; /** the step has no element: the picture is of the page */ wholePage: boolean }) {
  const parsed: Record<string, unknown> & { strictness?: string; whole?: boolean } = (() => { try { const v = JSON.parse(value || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } })();
  const ownPercent = percentOf(parsed);
  const [strictness, setStrictness] = useState(ownPercent != null ? SHARE : LEVELS.includes(String(parsed.strictness)) ? String(parsed.strictness) : 'normal');
  const [percent, setPercent] = useState(ownPercent != null ? String(ownPercent) : '2');
  const [whole, setWhole] = useState(parsed.whole === true);
  const initial = readParts(parsed);
  const [parts, setParts] = useState<string[]>(initial.parts);
  const [names, setNames] = useState<Record<string, string>>(initial.names);
  const [dirty, setDirty] = useState(false);
  // What the picture is OF: the accepted one is set aside when it changes (backend lookService.subjectOf).
  const pictureChanged = whole !== (parsed.whole === true) || JSON.stringify(parts) !== JSON.stringify(initial.parts);
  const refusal = strictness === SHARE ? percentRefusal(percent, { allowZero: ownPercent === 0 }) : null;
  const ofWhat = !wholePage ? 'this part of the page' : whole ? 'the whole page, top to bottom,' : 'the page as the window shows it';
  const save = () => {
    if (refusal) return;
    onSave(JSON.stringify(withParts(lookValue(parsed, { strictness, percent, whole }), parts, names, { keepEmptyIgnore: true })));
    setDirty(false);
  };

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2.5" data-testid="looks-same-editor">
      <p className="text-muted">
        Takes a screenshot of {ofWhat} and compares it with the <span className="underline decoration-dotted" title="Also called the baseline">accepted screenshot</span>.
        The first run takes the screenshot to compare with, once for each place it runs in (the cloud, a Mac, Windows; with the browser's window shown or not). When a later run looks different, its page shows both screenshots and you say whether the new one is right.
      </p>
      {wholePage && (
        <div>
          <label className="flex items-start gap-1.5 text-muted">
            <input type="checkbox" className="mt-0.5" checked={whole} onChange={e => { setWhole(e.target.checked); setDirty(true); }} />
            <span><span className="text-ink">The whole page, top to bottom</span> (also what lies below the window)</span>
          </label>
          {whole && <p className="ml-5 text-subtle">A screenshot of the whole page counts toward the storage kept.</p>}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5 text-muted">
        <label className="flex items-center gap-1.5">
          How strict
          <Select value={strictness} onChange={e => { setStrictness(e.target.value); setDirty(true); }} aria-label="How strict the comparison is" className="!w-auto text-xs">
            {STRICT.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </label>
        {strictness === SHARE
          ? (
            <>
              <Input type="number" min={0.01} max={49} step="any" value={percent} invalid={!!refusal} onChange={e => { setPercent(e.target.value); setDirty(true); }} aria-label="How much of the screenshot may differ, in percent" className="!w-20 text-xs" />
              <span className="text-subtle">% of the screenshot may differ</span>
              {refusal && <span className="text-danger-fg" role="alert">{refusal}</span>}
            </>
          )
          : <span className="text-subtle">{(STRICT.find(s => s.value === strictness) || STRICT[0]).hint}</span>}
      </div>
      <PartsLeftOut kind="picture" parts={parts} names={names} onChange={(p, n) => { setParts(p); setNames(n); setDirty(true); }} />
      {dirty && pictureChanged && <p className="text-muted">The screenshot changes, so the accepted one is set aside: the next run takes a new screenshot to compare with.</p>}
      <SaveStep dirty={dirty} onSave={save} disabled={!!refusal} />
    </div>
  );
}

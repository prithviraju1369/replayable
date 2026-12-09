// "Page is healthy…" (`assert-page-health`) on the test page: the rules the check holds,
// each in words, with what can be changed in place. None of them points at an element, so
// every rule can be added here too. The value is JSON { rules } (runner pageHealth.js).
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import { healthRuleWords, type HealthRule } from '../lib/stepWords.js';
import { SaveStep } from './SaveStep';

const NEW_RULES: { kind: HealthRule['kind']; label: string; make: () => HealthRule }[] = [
  { kind: 'errors', label: 'No errors on the page', make: () => ({ kind: 'errors' }) },
  { kind: 'images', label: 'Every image loaded', make: () => ({ kind: 'images' }) },
  { kind: 'links', label: 'No broken links', make: () => ({ kind: 'links' }) },
  { kind: 'loadTime', label: 'Loads within…', make: () => ({ kind: 'loadTime', maxMs: 3000 }) },
  { kind: 'shownTime', label: 'Main content shown within…', make: () => ({ kind: 'shownTime', maxMs: 2500 }) },
];
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const HINTS: Record<string, string> = {
  errors: 'An exception nothing caught, a rejected promise nothing handled, or what the page\'s scripts wrote with console.error, since the page loaded. The browser\'s own lines (a resource that did not load) do not count.',
  images: 'An image the browser gave up on. One that is still loading is not broken.',
  links: 'Each link of the page to the same site is asked for with a HEAD request; none is opened. Links that sign out or remove something are left out.',
  loadTime: 'From the start of the page\'s load to its load event.',
  shownTime: 'When the largest part of the page was painted (largest contentful paint).',
};

export function PageHealthEditor({ value, onSave }: { value: string | null; onSave: (value: string) => void }) {
  const parsed: { rules?: HealthRule[] } = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [rules, setRules] = useState<HealthRule[]>(Array.isArray(parsed.rules) ? parsed.rules : []);
  const [dirty, setDirty] = useState(false);
  const [knownDraft, setKnownDraft] = useState('');

  const change = (i: number, patch: Partial<HealthRule>) => { setRules(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); setDirty(true); };
  const remove = (i: number) => { setRules(rs => rs.filter((_, k) => k !== i)); setDirty(true); };
  const add = (kind: string) => { const n = NEW_RULES.find(x => x.kind === kind); if (n) { setRules(rs => [...rs, n.make()]); setDirty(true); } };
  const missing = NEW_RULES.filter(n => !rules.some(r => r.kind === n.kind));
  const seconds = (ms: number | undefined) => String(Math.round(Number(ms || 0) / 100) / 10);
  const setSeconds = (i: number, text: string) => { const n = Number(text.replace(',', '.')); change(i, { maxMs: Number.isFinite(n) && n > 0 ? Math.round(n * 1000) : 0 }); };
  const addKnown = (i: number) => {
    const text = knownDraft.trim();
    if (!text) return;
    const known = [...(rules[i].known || [])];
    if (!known.includes(text)) known.push(text);
    change(i, { known });
    setKnownDraft('');
  };
  const dropKnown = (i: number, text: string) => { const known = (rules[i].known || []).filter(k => k !== text); const next = { ...rules[i] }; if (known.length) next.known = known; else delete next.known; setRules(rs => rs.map((r, k) => (k === i ? next : r))); setDirty(true); };
  const valid = rules.length > 0 && rules.every(r => (r.kind !== 'loadTime' && r.kind !== 'shownTime') || Number(r.maxMs) > 0);

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="page-health-editor">
      <div className="text-muted">Checks the page as it is at this step:</div>
      {rules.length === 0 && <div className="text-danger-fg">No rules left: add one below, or delete this step.</div>}
      <ul className="space-y-2.5">
        {rules.map((r, i) => (
          <li key={`${r.kind}-${i}`} className="space-y-1 border-t border-line pt-2 first:border-t-0 first:pt-0" data-testid="health-rule">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 break-words text-ink font-medium">{cap(healthRuleWords(r))}</span>
              <IconButton size="sm" tone="danger" label={`Remove: ${healthRuleWords(r)}`} onClick={() => remove(i)}><X /></IconButton>
            </div>
            <p className="text-subtle">{HINTS[r.kind]}</p>
            {r.kind === 'errors' && (
              <div className="space-y-1">
                {(r.known || []).length > 0 && (
                  <ul className="flex flex-wrap gap-1" aria-label="Errors set aside as known">
                    {(r.known || []).map(k => (
                      <li key={k} className="inline-flex items-center gap-1 font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink">
                        <span className="break-all">{k}</span>
                        <button type="button" onClick={() => dropKnown(i, k)} aria-label={`Count it as an error again: ${k}`} className="text-subtle hover:text-danger-fg">×</button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Input value={knownDraft} onChange={e => setKnownDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addKnown(i); } }} placeholder="A known error to set aside: some words of it" aria-label="Words of a known error" className="!w-72 max-w-full text-xs" />
                  <Button size="sm" variant="secondary" onClick={() => addKnown(i)} disabled={!knownDraft.trim()}>Set aside</Button>
                </div>
              </div>
            )}
            {r.kind === 'links' && (
              <label className="flex items-center gap-1.5 text-muted">
                Ask for at most
                <Input type="number" min={1} max={100} value={String(r.max ?? 40)} onChange={e => change(i, { max: Math.max(1, Math.min(100, Math.floor(Number(e.target.value)) || 40)) })} aria-label="Links asked at most" className="!w-16 text-xs" />
                links
              </label>
            )}
            {(r.kind === 'loadTime' || r.kind === 'shownTime') && (
              <div className="flex flex-wrap items-center gap-1.5 text-muted">
                within
                <Input type="number" min={0.1} step={0.1} value={seconds(r.maxMs)} onChange={e => setSeconds(i, e.target.value)} aria-label="Seconds" className="!w-20 text-xs" />
                seconds; when it takes longer:
                <Select value={r.warnOnly === false ? 'fail' : 'warn'} onChange={e => { const next = { ...r }; if (e.target.value === 'fail') next.warnOnly = false; else delete next.warnOnly; setRules(rs => rs.map((x, k) => (k === i ? next : x))); setDirty(true); }} aria-label="What a slow page does to the test" className="!w-auto text-xs">
                  <option value="warn">warn only</option>
                  <option value="fail">fail the test</option>
                </Select>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        {missing.length > 0 && (
          <Select value="" onChange={e => { add(e.target.value); e.target.value = ''; }} aria-label="Add a rule" className="!w-auto text-xs">
            <option value="">Add a rule…</option>
            {missing.map(n => <option key={n.kind} value={n.kind}>{n.label}</option>)}
          </Select>
        )}
        <SaveStep dirty={dirty} onSave={() => { onSave(JSON.stringify({ ...parsed, rules })); setDirty(false); }} disabled={!valid} />
      </div>
    </div>
  );
}

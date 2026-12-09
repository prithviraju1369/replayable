// "A file is downloaded" (`download`) on the test page: the step is recorded by itself when
// a click downloads a file; here the person says what should be true of the file. The
// value is JSON { fileName, rules } (runner downloadCheck.js).
import { useState } from 'react';
import { X } from 'lucide-react';
import { Button, IconButton, Input, Select } from '../ui';
import { downloadRuleWords, type DownloadRule } from '../lib/stepWords.js';
import { namePatternFor } from './downloadName';
import { SaveStep } from './SaveStep';

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const NAME_OPS = [{ op: 'equals', label: 'is exactly' }, { op: 'contains', label: 'contains' }, { op: 'matches', label: 'looks like (a pattern)' }];
const TEXT_OPS = [{ op: 'contains', label: 'contains' }, { op: 'notContains', label: 'does not contain' }, { op: 'matches', label: 'looks like (a pattern)' }];
export function DownloadEditor({ value, onSave, variables = [] }: { value: string | null; onSave: (value: string) => void; variables?: string[] }) {
  const parsed: { fileName?: string; rules?: DownloadRule[]; timeoutMs?: number } = (() => { try { return JSON.parse(value || '{}') || {}; } catch { return {}; } })();
  const [rules, setRules] = useState<DownloadRule[]>(Array.isArray(parsed.rules) ? parsed.rules : []);
  const [dirty, setDirty] = useState(false);
  const recorded = parsed.fileName && parsed.fileName !== 'download' ? parsed.fileName : '';

  const change = (i: number, patch: Partial<DownloadRule>) => { setRules(rs => rs.map((r, k) => (k === i ? { ...r, ...patch } : r))); setDirty(true); };
  const remove = (i: number) => { setRules(rs => rs.filter((_, k) => k !== i)); setDirty(true); };
  const add = (kind: string) => {
    const made: DownloadRule | null = kind === 'name' ? (recorded && /\d/.test(recorded) ? { kind: 'name', op: 'matches', value: namePatternFor(recorded) } : { kind: 'name', op: 'equals', value: recorded })
      : kind === 'notEmpty' ? { kind: 'size', op: 'notEmpty' }
      : kind === 'atLeast' ? { kind: 'size', op: 'atLeast', bytes: 1024 }
      : kind === 'text' ? { kind: 'text', op: 'contains', value: '' } : null;
    if (made) { setRules(rs => [...rs, made]); setDirty(true); }
  };
  const has = (kind: string, op?: string) => rules.some(r => r.kind === kind && (!op || r.op === op));
  const valid = rules.every(r => (r.kind === 'size' ? (r.op === 'notEmpty' || Number(r.bytes) > 0) : String(r.value ?? '').trim() !== ''));

  return (
    <div className="rounded-md border border-line bg-raised p-3 text-xs space-y-2" data-testid="download-editor">
      <div className="text-muted">
        Checks the file the step before this one made the browser download{recorded ? <> (<span className="font-mono text-ink">{recorded}</span> when it was recorded)</> : null}. The step fails when no file comes within 15 s.
      </div>
      {rules.length === 0 && <div className="text-subtle">Nothing more is checked about the file. Add a rule below.</div>}
      <ul className="space-y-2.5">
        {rules.map((r, i) => (
          <li key={`${r.kind}-${i}`} className="space-y-1 border-t border-line pt-2 first:border-t-0 first:pt-0" data-testid="download-rule">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 break-words text-ink font-medium">{cap(downloadRuleWords(r))}</span>
              <IconButton size="sm" tone="danger" label={`Remove: ${downloadRuleWords(r)}`} onClick={() => remove(i)}><X /></IconButton>
            </div>
            {(r.kind === 'name' || r.kind === 'text') && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-muted">{r.kind === 'name' ? 'Its name' : 'Its text'}</span>
                <Select value={r.op} onChange={e => change(i, { op: e.target.value })} aria-label="How it should compare" className="!w-auto text-xs">
                  {(r.kind === 'name' ? NAME_OPS : TEXT_OPS).map(c => <option key={c.op} value={c.op}>{c.label}</option>)}
                </Select>
                <Input value={String(r.value ?? '')} onChange={e => change(i, { value: e.target.value })} aria-label="What you expect"
                  placeholder={r.op === 'matches' ? (r.kind === 'name' ? '^orders-\\d+\\.csv$' : '/^\\d+,\\d+\\.\\d\\d$/m') : r.kind === 'name' ? 'orders.csv' : 'Order,Total'} className={`!w-64 max-w-full text-xs ${r.op === 'matches' || r.kind === 'name' ? 'font-mono' : ''}`} />
                {r.kind === 'name' && r.op !== 'matches' && recorded && /\d/.test(recorded) && (
                  <button type="button" onClick={() => change(i, { op: 'matches', value: namePatternFor(recorded) })} className="text-brand-700 hover:underline">Use a pattern for the numbers</button>
                )}
              </div>
            )}
            {r.kind === 'size' && r.op === 'atLeast' && (
              <label className="flex items-center gap-1.5 text-muted">
                At least
                <Input type="number" min={1} value={String(Math.max(1, Math.round(Number(r.bytes || 0) / 1024)))} onChange={e => change(i, { bytes: Math.max(1, Math.floor(Number(e.target.value)) || 1) * 1024 })} aria-label="Kilobytes" className="!w-20 text-xs" />
                KB
              </label>
            )}
            {r.kind === 'text' && rules.findIndex(x => x.kind === 'text') === i && <p className="text-subtle">For files that are text (CSV, JSON, TXT, XML…). "Contains" ignores capital letters; a pattern sees the file line by line with /…/m. A PDF, a spreadsheet or a zip cannot be read as text: this rule fails on them.</p>}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Select value="" onChange={e => { add(e.target.value); e.target.value = ''; }} aria-label="Add a rule" className="!w-auto text-xs">
          <option value="">Add a rule…</option>
          {!has('name') && <option value="name">Its name…</option>}
          {!has('size', 'notEmpty') && <option value="notEmpty">It is not empty</option>}
          {!has('size', 'atLeast') && <option value="atLeast">It is at least a size…</option>}
          <option value="text">Its text…</option>
        </Select>
        <SaveStep dirty={dirty} onSave={() => { onSave(JSON.stringify({ ...parsed, rules })); setDirty(false); }} disabled={!valid} />
      </div>
      {variables.length > 0 && rules.some(r => r.kind !== 'size') && (
        <p className="text-muted">A value can use a variable of the run, such as <span className="font-mono">{`{{${variables[0]}}}`}</span>.</p>
      )}
      <p className="text-subtle">A run in your own browser sees that a file is downloaded and its name; its size and content are checked in the cloud, on a computer and from the command line.</p>
    </div>
  );
}

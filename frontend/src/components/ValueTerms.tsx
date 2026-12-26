// "What it should be", made by pointing: the values the test remembered as chips, each added
// or taken away, and plain numbers ("+ A number"). Nothing is typed as {{NAME}}. Used by
// "Compare it with another value" and by "Only if… a remembered value" (lib/valueTerms.ts).
import { Plus, X } from 'lucide-react';
import { IconButton, Input, Select } from '../ui';
import type { Term } from '../lib/valueTerms';

export function ValueTerms({ terms, names, sums, onChange }: {
  terms: Term[];
  /** the remembered names that may be put in */
  names: string[];
  /** numbers and names added up (otherwise one text, or one name) */
  sums: boolean;
  onChange: (next: Term[]) => void;
}) {
  const set = (i: number, patch: Partial<Term>) => onChange(terms.map((t, k) => (k === i ? ({ ...t, ...patch } as Term) : t)));
  const free = names.filter(n => !terms.some(t => t.kind === 'name' && t.name === n));
  // A box nobody wrote in yet: a remembered value chosen now takes its place.
  const last = terms[terms.length - 1], emptyLast = !!last && last.kind !== 'name' && !String(last.value).trim();
  const room = sums || terms.length === 0 || (terms.length === 1 && emptyLast && free.length > 0);
  return (
    <div className="space-y-1.5" data-testid="value-terms">
      {terms.length > 0 && (
        <ul className="space-y-1.5">
          {terms.map((t, i) => (
            <li key={i} className="flex flex-wrap items-center gap-1.5" data-testid="value-term">
              {sums && i > 0 && (
                <Select value={t.sign} onChange={e => set(i, { sign: e.target.value as '+' | '-' })} aria-label="Added or taken away" className="!w-auto text-xs">
                  <option value="+">plus</option>
                  <option value="-">minus</option>
                </Select>
              )}
              {t.kind === 'name'
                ? <span className="font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink" title="A value the test remembered">{t.name}</span>
                : <Input value={t.value} onChange={e => set(i, { value: e.target.value })} placeholder={sums ? 'a number' : 'a text'} aria-label={sums ? 'A number' : 'What it should be'} className={`${sums ? '!w-24' : '!w-48'} text-xs`} />}
              {(terms.length > 1 || t.kind === 'name') && <IconButton size="sm" tone="danger" label="Leave this value out" onClick={() => onChange(terms.filter((_, k) => k !== i).map((x, k) => (k === 0 ? { ...x, sign: '+' } : x)))}><X /></IconButton>}
            </li>
          ))}
        </ul>
      )}
      {room && (
        <div className="flex flex-wrap items-center gap-1.5">
          {sums && !emptyLast && terms.length > 0 && <span className="text-xs text-muted">Add to it, if you like:</span>}
          {emptyLast && free.length > 0 && <span className="text-xs text-muted">Or a value remembered in this test:</span>}
          {free.map(n => (
            <button key={n} type="button" className="inline-flex items-center gap-1 font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-brand-700 hover:border-brand-300"
              onClick={() => onChange([...(emptyLast ? terms.slice(0, -1) : terms), { kind: 'name', name: n, sign: emptyLast ? terms[terms.length - 1].sign : '+' }])}><Plus className="w-3 h-3" aria-hidden />{n}</button>
          ))}
          {!emptyLast && <button type="button" className="text-brand-700 hover:underline inline-flex items-center gap-1 text-xs"
            onClick={() => onChange([...terms, sums ? { kind: 'number', value: '', sign: '+' } : { kind: 'text', value: '', sign: '+' }])}><Plus className="w-3 h-3" aria-hidden /> {sums ? 'A number' : 'A text'}</button>}
        </div>
      )}
    </div>
  );
}

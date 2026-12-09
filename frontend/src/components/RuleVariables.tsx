// The names a check may use in what it expects, each standing for a value a run fills in (TODAY: the date
// of the run; a name a step before remembered: what it remembered). Folded away under one plain line: the
// bare row "Use in what you expect: TODAY TOMORROW YESTERDAY" under every check explained nothing
// (review 2026-12-07, N16).
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ownPlaceholders } from '../lib/placeholderData';

const DATE_WORDS = new Set(['TODAY', 'TOMORROW', 'YESTERDAY', 'NOW']);

export function RuleVariables({ names, onPick, intoLastRule = false }: { names: string[]; onPick: (name: string) => void; /** the press goes into the rule edited last (a check with several rules) */ intoLastRule?: boolean }) {
  // The workspace's own dynamic placeholders, after the built-in names (one request for the page; none when it fails).
  const [own, setOwn] = useState<string[]>([]);
  useEffect(() => { let live = true; ownPlaceholders().then(l => { if (live) setOwn(l.map(p => p.name)); }); return () => { live = false; }; }, []);
  if (!names.length) return null;
  const ownOnly = own.filter(n => !names.includes(n));
  const dates = names.some(n => DATE_WORDS.has(n)), others = names.some(n => !DATE_WORDS.has(n));
  const what = dates && others ? 'the date of the run, or a value an earlier step remembered' : dates ? 'the date of the run' : 'a value an earlier step remembered';
  const whatAll = ownOnly.length ? `${what}, or one of your own placeholders` : what;
  return (
    <details className="pt-1 text-xs" data-testid="rule-variables">
      <summary className="cursor-pointer select-none text-muted hover:text-ink w-fit">Expect a value that changes with each run ({whatAll})</summary>
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        <span className="text-muted mr-1">Press one to put it into {intoLastRule ? 'the rule you edited last' : 'what you expect'}. The run fills it in{dates ? ': TODAY becomes the date on the day of the run' : ''}.</span>
        {names.map(name => (
          <button key={name} type="button" onClick={() => onPick(name)}
            className="font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink hover:border-brand-300 hover:text-brand-700">{name}</button>
        ))}
        {ownOnly.map(name => (
          <button key={`own-${name}`} type="button" onClick={() => onPick(name)} data-testid="own-placeholder"
            className="font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-ink hover:border-brand-300 hover:text-brand-700">{name}</button>
        ))}
        <Link to="/dynamic-placeholders" className="text-[11px] text-muted underline hover:text-ink ml-1">More placeholders</Link>
      </div>
    </details>
  );
}

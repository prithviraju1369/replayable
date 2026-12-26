// Values the test remembered before a step, to put into what a check expects without typing {{NAME}}.
import { Plus } from 'lucide-react';

export function RememberedChips({ names, onPick }: { names: string[]; onPick: (name: string) => void }) {
  if (!names.length) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted" data-testid="remembered-chips">
      Or a value remembered earlier:
      {names.map(n => <button key={n} type="button" onClick={() => onPick(n)} className="inline-flex items-center gap-1 font-mono text-[11px] bg-card border border-line rounded px-1.5 py-0.5 text-brand-700 hover:border-brand-300"><Plus className="w-3 h-3" aria-hidden />{n}</button>)}
    </div>
  );
}

// The AI assistant's checklist in the run view: what it took the instruction to mean, which items
// the page has shown to be done, and what the page said. Compact: one line per item.
// While the run goes on, a ticked item can be sent back ("Not done", with an optional
// reason): the AI assistant then keeps working on it.
import { useState } from 'react';
import { Check, Circle, X, RotateCcw, Loader2 } from 'lucide-react';
import { Section, Badge, Button, Input } from '../ui';
import { checklistCount, type ChecklistItem } from '../lib/agentChecklist';

/** Sends an item back to open; resolves to the refusal, or null when it was taken. */
export type Reopen = (id: number, reason: string) => Promise<string | null>;

function ReopenForm({ item, onReopen, onDone }: { item: ChecklistItem; onReopen: Reopen; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setRefused(null);
    const err = await onReopen(item.id, reason.trim());
    setBusy(false);
    if (err) setRefused(err); else onDone();
  }
  return (
    <form onSubmit={submit} className="mt-1.5 space-y-1.5" data-testid={`reopen-form-${item.id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[12rem]"><Input autoFocus value={reason} maxLength={500} onChange={e => setReason(e.target.value)} placeholder="What is not done yet (optional)" aria-label={`Why “${item.text}” is not done`} className="h-8" /></div>
        <Button type="submit" size="sm" disabled={busy}>{busy ? 'Sending…' : 'Mark not done'}</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
      <p className="text-xs text-subtle">The AI assistant is told and keeps working on it.</p>
      {refused && <p role="alert" className="text-xs text-danger-fg">{refused}</p>}
    </form>
  );
}

/** `pending`: the run has started and the list is still being made. The section is shown at
    once, saying so, instead of appearing out of nowhere half a minute into the run. */
export function AgentChecklist({ items, review = false, pending = false, onReopen, className }: { items: ChecklistItem[]; review?: boolean; pending?: boolean; onReopen?: Reopen | null; className?: string }) {
  const [reopening, setReopening] = useState<number | null>(null);
  if (items.length === 0) {
    if (!pending) return null;
    return (
      <Section className={className} title="Checklist" description="Made from your instruction. An item is ticked only when the page shows it.">
        <p className="flex items-center gap-2 text-sm text-muted" role="status" data-testid="agent-checklist-pending">
          <Loader2 className="w-4 h-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          The AI assistant is reading the page and your instruction. The items appear here in a few seconds.
        </p>
        <div className="mt-3 space-y-2" aria-hidden="true">
          {['w-3/4', 'w-2/3', 'w-1/2'].map(w => <div key={w} className="flex items-center gap-2"><span className="w-4 h-4 rounded-full border border-line shrink-0" /><span className={`h-2.5 rounded-full bg-raised motion-safe:animate-pulse ${w}`} /></div>)}
        </div>
      </Section>
    );
  }
  const { done, failed, total } = checklistCount(items);
  const current = review ? undefined : items.find(i => i.state === 'open');
  return (
    <Section className={className} title="Checklist" description={review ? 'An item is ticked only when the page showed it. Look at the unticked ones before you save.' : 'Made from your instruction. An item is ticked only when the page shows it.'}
      actions={<Badge tone={done === total ? 'success' : failed > 0 || review ? 'warning' : 'info'}>{done} of {total} done</Badge>}>
      <div className="mb-3 flex gap-1" aria-hidden="true" data-testid="agent-checklist-bar">
        {items.map(i => <span key={i.id} className={`h-1.5 flex-1 rounded-full ${i.state === 'done' ? 'bg-success-fg' : i.state === 'failed' ? 'bg-danger-fg' : current?.id === i.id ? 'bg-brand-400 motion-safe:animate-pulse' : 'bg-line'}`} />)}
      </div>
      <ul className="space-y-1">
        {items.map(i => {
          const now = current?.id === i.id;
          return (
            <li key={i.id} className={`flex items-start gap-2 text-sm rounded-md px-2 py-1.5 -mx-2 ${now ? 'bg-brand-50' : ''}`} data-state={now ? 'now' : i.state}>
              <span className="mt-0.5 shrink-0" aria-hidden="true">
                {i.state === 'done' ? <span className="grid place-items-center w-4 h-4 rounded-full bg-success-bg"><Check className="w-3 h-3 text-success-fg" /></span>
                  : i.state === 'failed' ? <span className="grid place-items-center w-4 h-4 rounded-full bg-danger-bg"><X className="w-3 h-3 text-danger-fg" /></span>
                    : now ? <Loader2 className="w-4 h-4 text-brand-600 motion-safe:animate-spin" /> : <Circle className="w-4 h-4 text-subtle" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-start justify-between gap-x-2">
                  <span className="min-w-0">
                    <span className={`break-words ${i.state === 'done' ? 'text-muted' : now ? 'font-medium text-ink' : 'text-ink'}`}>{i.text}</span>
                    <span className="sr-only"> ({i.state === 'done' ? 'done' : i.state === 'failed' ? 'could not be done' : now ? 'working on this now' : 'not done'})</span>
                  </span>
                  {onReopen && i.state === 'done' && reopening !== i.id && (
                    <button type="button" className="shrink-0 inline-flex items-center gap-1 text-xs text-subtle hover:text-ink" onClick={() => setReopening(i.id)} aria-label={`Not done: ${i.text}`} title="If this is not really done, send it back: the AI assistant keeps working on it.">
                      <RotateCcw className="w-3 h-3" aria-hidden="true" /> Mark as not done
                    </button>
                  )}
                </span>
                {i.evidence && <span className="block text-xs text-subtle break-words">{i.state === 'failed' ? 'Could not be done: ' : i.state === 'done' ? 'Confirmed: ' : 'So far: '}{i.evidence}</span>}
                {i.assumed && <span className="block text-xs text-muted break-words">Assumed: {i.assumed}</span>}
                {onReopen && reopening === i.id && <ReopenForm item={i} onReopen={onReopen} onDone={() => setReopening(null)} />}
              </span>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

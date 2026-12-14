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
export function AgentChecklist({ items, review = false, pending = false, onReopen }: { items: ChecklistItem[]; review?: boolean; pending?: boolean; onReopen?: Reopen | null }) {
  const [reopening, setReopening] = useState<number | null>(null);
  if (items.length === 0) {
    if (!pending) return null;
    return (
      <Section title="What the AI assistant is doing" description="A checklist made from your instruction. An item is ticked only when the page shows it.">
        <p className="flex items-center gap-2 text-sm text-muted" role="status" data-testid="agent-checklist-pending">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Opening the page and reading your instruction. The checklist appears here in a few seconds.
        </p>
      </Section>
    );
  }
  const { done, failed, total } = checklistCount(items);
  const current = items.find(i => i.state === 'open');
  return (
    <Section title="What the AI assistant is doing" description={review ? 'Each item is ticked only when the page showed it. Check the ones that are not before you save.' : 'Made from your instruction. An item is ticked only when the page shows it.'}
      actions={<Badge tone={done === total ? 'success' : failed > 0 || review ? 'warning' : 'info'}>{done} of {total} done</Badge>}>
      <ul className="space-y-1">
        {items.map(i => (
          <li key={i.id} className="flex items-start gap-2 text-sm">
            <span className="mt-0.5 shrink-0" aria-hidden="true">
              {i.state === 'done' ? <Check className="w-4 h-4 text-success-fg" /> : i.state === 'failed' ? <X className="w-4 h-4 text-danger-fg" /> : <Circle className={`w-4 h-4 ${!review && current?.id === i.id ? 'text-brand-600' : 'text-subtle'}`} />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-start justify-between gap-x-2">
                <span className="min-w-0">
                  <span className={`break-words ${i.state === 'open' ? 'text-ink' : 'text-muted'}`}>{i.text}</span>
                  <span className="sr-only"> ({i.state === 'done' ? 'done' : i.state === 'failed' ? 'could not be done' : 'not done'})</span>
                  {!review && current?.id === i.id && <Badge tone="info" className="ml-2">now</Badge>}
                </span>
                {onReopen && i.state === 'done' && reopening !== i.id && (
                  <button type="button" className="shrink-0 inline-flex items-center gap-1 text-xs text-muted hover:text-ink" onClick={() => setReopening(i.id)} aria-label={`Not done: ${i.text}`}>
                    <RotateCcw className="w-3 h-3" aria-hidden="true" /> Not done
                  </button>
                )}
              </span>
              {i.evidence && <span className="block text-xs text-subtle break-words">{i.state === 'failed' ? 'Could not be done: ' : i.state === 'done' ? 'The page: ' : 'So far: '}{i.evidence}</span>}
              {i.assumed && <span className="block text-xs text-warning-fg break-words">{i.assumed}</span>}
              {onReopen && reopening === i.id && <ReopenForm item={i} onReopen={onReopen} onDone={() => setReopening(null)} />}
            </span>
          </li>
        ))}
      </ul>
    </Section>
  );
}

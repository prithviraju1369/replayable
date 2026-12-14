// The recorded steps of an AI agent run, live and in the review. Each step reads in plain
// words (lib/agentRun.ts describeRecorded) with its selectors behind "Details". The person
// corrects the recording from here: undo the latest step, "Fix this step…" (the browser is
// put back to before it and the AI assistant redoes it), and in the review untick steps (the
// redundant ones start unticked), look at each step's picture and see the replay's verdict.
import { useState } from 'react';
import { Undo2, Wrench, ImageIcon, CheckCircle2, XCircle, User } from 'lucide-react';
import { Button, Badge, Textarea, useDialog } from '../ui';
import { StepBadge } from './StepBadge';
import { describeRecorded, type RecordedStep, type ReplayResult } from '../lib/agentRun';
import { REDUNDANT_TEXT, type Redundant } from '../lib/agentReview';

/** A command from a step; resolves to the refusal, or null when it was taken. */
type Send = () => Promise<string | null>;

export function ShotDialog({ title, src, onClose }: { title: string; src: string; onClose: () => void }) {
  const ref = useDialog(onClose);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center qa-backdrop p-4" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} onClick={e => e.stopPropagation()}
        className="max-h-full w-full max-w-5xl overflow-auto rounded-lg border border-line bg-card p-3 shadow-lg focus:outline-none">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-sm font-medium text-ink">{title}</p>
          <Button size="sm" variant="secondary" onClick={onClose}>Close</Button>
        </div>
        <img src={src} alt={title} className="block h-auto w-full rounded-sm border border-line" />
      </div>
    </div>
  );
}

function FixForm({ position, later, onRewind, onDone }: { position: number; later: number; onRewind: (note: string) => Promise<string | null>; onDone: () => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setRefused(null);
    const err = await onRewind(note.trim());
    setBusy(false);
    if (err) setRefused(err); else onDone();
  }
  return (
    <form onSubmit={submit} className="mt-2 space-y-2 rounded-md border border-line bg-raised p-2.5" data-testid="fix-form">
      <label className="block text-xs font-medium text-ink" htmlFor={`fix-${position}`}>What is wrong with step {position}?</label>
      <Textarea id={`fix-${position}`} autoFocus rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="For example: it typed into the wrong field, use the one under “Shipping”" />
      <p className="text-xs text-muted">
        Step {position}{later > 0 ? ` and the ${later} after it` : ''} {later > 0 ? 'are' : 'is'} taken out. The steps before it are replayed in a fresh browser, so the page is exactly as it was before step {position}; then the AI assistant redoes it from there with your note.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy}>{busy ? 'Sending…' : 'Put the page back and redo'}</Button>
        <Button size="sm" variant="ghost" onClick={onDone}>Cancel</Button>
      </div>
      {refused && <p role="alert" className="text-xs text-danger-fg">{refused}</p>}
    </form>
  );
}

function Verdict({ result }: { result: ReplayResult }) {
  return result.status === 'passed'
    ? <span className="inline-flex items-center gap-1 text-xs text-success-fg"><CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Worked in the replay</span>
    : <span className="block text-xs text-danger-fg break-words"><XCircle className="mr-1 inline w-3.5 h-3.5 align-[-2px]" aria-hidden="true" />Failed in the replay{result.error ? `: ${result.error}` : ''}</span>;
}

export function AgentStepList({ steps, review, excluded, redundant, onToggle, replay, onUndo, onRewind, onPicture, busyStep }: {
  steps: RecordedStep[];
  review: boolean;
  excluded: Set<string>;
  redundant: Map<string, Redundant>;
  onToggle: (clientId: string) => void;
  replay: Record<string, ReplayResult> | null;
  onUndo?: Send | null;
  onRewind?: ((clientId: string, note: string) => Promise<string | null>) | null;
  /** Shows a step's picture large: its own, or else the picture of the turn that made it. */
  onPicture: (step: RecordedStep, position: number, src: string | null) => void;
  /** The step being rewound to (drawn as being taken out). */
  busyStep?: string | null;
}) {
  const [fixing, setFixing] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [undoRefused, setUndoRefused] = useState<string | null>(null);
  if (steps.length === 0) return <p className="text-sm text-subtle">Nothing recorded yet.</p>;
  const last = steps[steps.length - 1];
  const busyAt = busyStep ? steps.findIndex(s => s.clientId === busyStep) : -1;

  async function undo() {
    if (!onUndo) return;
    setUndoing(true); setUndoRefused(null);
    const err = await onUndo();
    setUndoing(false);
    if (err) setUndoRefused(err);
  }

  return (
    <ul className="space-y-1" data-testid="agent-steps">
      {steps.map((s, i) => {
        const first = i === 0;
        const out = excluded.has(s.clientId);
        const why = redundant.get(s.clientId);
        const verdict = replay?.[s.clientId] || null;
        const picture = verdict?.shot || s.shot || null;
        const said = describeRecorded(s);
        const going = busyAt >= 0 && i >= busyAt;
        return (
          <li key={s.clientId} data-step={i + 1} data-out={out || undefined} className={`group/step rounded-sm px-1.5 py-1.5 text-sm ${verdict?.status === 'failed' ? 'bg-danger-bg' : ''} ${going ? 'opacity-50 line-through decoration-subtle' : ''}`}>
            <div className="flex items-start gap-2">
              {review && <input type="checkbox" className="mt-1 shrink-0" checked={!out} disabled={first} aria-label={`Keep step ${i + 1}: ${said}`} title={first ? (s.actionType === 'run-test' ? 'The first step runs the test this one starts after and cannot be left out' : 'The first step opens the page and cannot be left out') : undefined} onChange={() => onToggle(s.clientId)} />}
              <span className="text-subtle tabular-nums w-5 text-right shrink-0 mt-0.5">{i + 1}</span>
              <span className={`min-w-0 flex-1 ${out ? 'opacity-60' : ''}`}>
                <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                  <StepBadge actionType={s.actionType} />
                  {s.byPerson && <Badge tone="brand" className="gap-1"><User className="w-3 h-3" aria-hidden="true" /> You</Badge>}
                  <span className="min-w-0 text-ink break-words">{said}</span>
                </span>
                {first && s.actionType === 'run-test' && <span className="block text-xs text-subtle" data-testid="agent-step-start-after">Always kept: the test starts where that test ends. Its own steps are not copied into this test.</span>}
                {why && out && <span className="block text-xs text-subtle">{REDUNDANT_TEXT[why.reason]}: left out</span>}
                {verdict && <span className="mt-0.5 block"><Verdict result={verdict} /></span>}
                {s.selectors && s.selectors.length > 0 && (
                  <details className="mt-0.5 group">
                    <summary className="cursor-pointer text-xs text-subtle hover:text-ink w-fit">Details</summary>
                    <ul className="mt-1 space-y-0.5">
                      {s.selectors.map((sel, k) => <li key={k} className="font-mono text-[11px] text-subtle break-all">{sel}</li>)}
                      {s.url && s.actionType !== 'navigate' && <li className="text-[11px] text-subtle break-all">On {s.url}</li>}
                    </ul>
                  </details>
                )}
                {(onRewind || (onUndo && s === last)) && !going && (
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                    {onUndo && s === last && !first && (
                      <button type="button" disabled={undoing} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink disabled:opacity-50" onClick={undo} aria-label={`Undo step ${i + 1}: ${said}`}>
                        <Undo2 className="w-3 h-3" aria-hidden="true" /> {undoing ? 'Undoing…' : 'Undo'}
                      </button>
                    )}
                    {onRewind && !first && fixing !== s.clientId && (
                      // Shown on hover or focus where there is a pointer (calm lists), always on touch screens
                      // and on a step that failed in the replay.
                      <button type="button" className={`inline-flex items-center gap-1 text-xs text-muted hover:text-ink ${verdict?.status === 'failed' ? '' : '[@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/step:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100'}`} onClick={() => setFixing(s.clientId)} aria-label={`Fix step ${i + 1}: ${said}`}>
                        <Wrench className="w-3 h-3" aria-hidden="true" /> Fix this step…
                      </button>
                    )}
                  </span>
                )}
                {undoRefused && s === last && <span role="alert" className="mt-1 block text-xs text-danger-fg">{undoRefused}</span>}
                {onRewind && fixing === s.clientId && <FixForm position={i + 1} later={steps.length - 1 - i} onRewind={note => onRewind(s.clientId, note)} onDone={() => setFixing(null)} />}
              </span>
              {picture
                ? <button type="button" className="shrink-0 overflow-hidden rounded-sm border border-line hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300" onClick={() => onPicture(s, i + 1, picture)} aria-label={`Show the page after step ${i + 1} larger`}>
                    <img src={picture} alt="" className="block h-10 w-16 object-cover object-top" loading="lazy" />
                  </button>
                : review && s.turn != null && (
                  <button type="button" className="shrink-0 inline-flex h-10 w-16 items-center justify-center rounded-sm border border-dashed border-line text-subtle hover:text-ink hover:border-line-strong" onClick={() => onPicture(s, i + 1, null)} aria-label={`Show the page at step ${i + 1}`} title="Show the page at this step">
                    <ImageIcon className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// The top of a run on "Create a test with AI". Three things, in the order the eye asks for
// them: where the run is in its four stages, what the person asked for, and ONE large line
// saying what is happening this moment, with its seconds. Everything else on the page (the
// picture, the checklist, the activity) is detail under this line.
import { useEffect, useState, type ReactNode } from 'react';
import { Check, Hand, Loader2 } from 'lucide-react';
import { Badge, cx, type Tone } from '../ui';
import type { Caption } from '../lib/agentRun';

export type Stage = 'open' | 'plan' | 'work' | 'review' | 'saved';
const STAGES: { id: Exclude<Stage, 'saved'>; label: string; hint: string }[] = [
  { id: 'open', label: 'Open the page', hint: 'A browser opens the address.' },
  { id: 'plan', label: 'Make a checklist', hint: 'Ask Replayable reads the page and turns your instruction into items to get done.' },
  { id: 'work', label: 'Do it in the browser', hint: 'It clicks and types, one action at a time. Each one is recorded as a step.' },
  { id: 'review', label: 'Review and save', hint: 'You look at the recorded steps and save them as a test.' },
];

function useNow(on: boolean, restartOn: unknown) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [on, restartOn]);
  return now;
}

const clock = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function Stages({ stage }: { stage: Stage }) {
  const at = stage === 'saved' ? STAGES.length : STAGES.findIndex(s => s.id === stage);
  return (
    <ol className="flex items-center gap-2" aria-label="Where this run is" data-testid="agent-stages" data-stage={stage}>
      {STAGES.map((s, i) => {
        const state = i < at ? 'done' : i === at ? 'now' : 'next';
        return (
          <li key={s.id} className={cx('flex items-center gap-2 min-w-0', i < STAGES.length - 1 && 'flex-1')} title={s.hint} aria-current={state === 'now' ? 'step' : undefined}>
            <span aria-hidden="true" className={cx('grid place-items-center shrink-0 w-6 h-6 rounded-full text-xs font-semibold border',
              state === 'done' && 'bg-success-bg text-success-fg border-success-border',
              state === 'now' && 'bg-brand-600 text-white border-brand-600',
              state === 'next' && 'bg-card text-subtle border-line')}>
              {state === 'done' ? <Check className="w-3.5 h-3.5" /> : i + 1}
            </span>
            <span className={cx('text-sm truncate', state === 'now' ? 'font-semibold text-ink' : state === 'done' ? 'text-muted' : 'text-subtle', state !== 'now' && 'hidden md:inline')}>
              {s.label}<span className="sr-only">{state === 'done' ? ' (done)' : state === 'now' ? ' (now)' : ' (not yet)'}</span>
            </span>
            {i < STAGES.length - 1 && <span aria-hidden="true" className={cx('flex-1 h-px min-w-3', i < at ? 'bg-success-border' : 'bg-line')} />}
          </li>
        );
      })}
    </ol>
  );
}

export interface RunStatusProps {
  /** null: the run ended without a review (an error, discarded): no stages are shown. */
  stage: Stage | null;
  badge: { tone: Tone; label: string };
  instruction: string;
  privateNames: string[];
  /** What Ask Replayable is doing this moment; null when it is not working. */
  caption: Caption | null;
  live: boolean;
  /** The run waits for the person: 'control' they are driving its browser, 'paused' it asked for them. */
  waiting: 'control' | 'paused' | null;
  /** How many actions Ask Replayable has begun, and after how many the run stops by itself. */
  action: number;
  limit: number | null;
  /** The checklist's count; null while there is no list. */
  checklist: { done: number; total: number } | null;
  recorded: number;
  startedAt: string | null;
  actions?: ReactNode;
  alert?: string | null;
}

export function AgentRunStatus({ stage, badge, instruction, privateNames, caption, live, waiting, action, limit, checklist, recorded, startedAt, actions, alert }: RunStatusProps) {
  const working = live && !waiting && !!caption;
  const now = useNow(live, caption?.since);
  const seconds = caption ? Math.max(0, Math.floor((now - caption.since) / 1000)) : 0;
  const started = startedAt ? new Date(startedAt).getTime() : NaN;
  // A model call on a large page can last a long while: say that it is the wait, not a fault.
  const left = limit != null && action > 0 ? Math.max(0, limit - action) : null;
  const slow = working && caption?.kind === 'thinking' && seconds >= 15;
  return (
    <div className="bg-card border border-line rounded-md shadow-sm">
      {stage && <div className="px-4 py-3 border-b border-line"><Stages stage={stage} /></div>}
      <div className="px-4 py-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs font-medium text-subtle">Your instruction <Badge tone={badge.tone} pill>{badge.label}</Badge></p>
          <p className="mt-1 text-base font-medium text-ink break-words">{instruction}</p>
          {privateNames.length > 0 && <p className="text-xs text-subtle mt-0.5">Private values given: {privateNames.map(n => `{{${n}}}`).join(', ')}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {live && (
        <div className="px-4 pb-4">
          <div role="status" aria-live="polite" data-testid="agent-now" data-kind={waiting || caption?.kind || 'starting'}
            className={cx('rounded-md border px-4 py-3', waiting ? 'bg-warning-bg border-warning-border' : 'bg-brand-50 border-brand-200')}>
            <div className="flex items-center gap-3">
              {waiting
                ? <Hand className="w-5 h-5 shrink-0 text-warning-fg" aria-hidden="true" />
                : <Loader2 className="w-5 h-5 shrink-0 text-brand-600 motion-safe:animate-spin" aria-hidden="true" />}
              <p className={cx('min-w-0 flex-1 text-base font-semibold break-words', waiting ? 'text-warning-fg' : 'text-ink')}>
                {waiting === 'control' ? 'You are in control of the browser' : waiting === 'paused' ? 'Waiting for you' : (caption?.text || 'Starting…').replace(/…$/, '')}
              </p>
              {working && seconds >= 1 && <span className="shrink-0 rounded-full bg-card border border-brand-200 px-2.5 py-0.5 text-sm font-medium text-brand-700 tabular-nums" data-testid="agent-now-seconds">{seconds} s</span>}
            </div>
            <p className="mt-1.5 pl-8 text-xs text-muted tabular-nums">
              {waiting === 'control' ? 'Ask Replayable goes on when you hand back. '
                : waiting === 'paused' ? 'Ask Replayable goes on when you answer below. ' : ''}
              {/* One measure of how far it is: the checklist. The count of actions is only said
                  when the run is close to the number at which it stops by itself. */}
              {checklist && <>{checklist.done === checklist.total ? `All ${checklist.total} checklist items done, finishing` : `${checklist.done} of ${checklist.total} checklist items done`} · </>}
              {recorded} step{recorded === 1 ? '' : 's'} recorded
              {Number.isFinite(started) && <> · {clock(now - started)} since the start</>}
              {left != null && left <= 5 && <> · it stops by itself after {left} more action{left === 1 ? '' : 's'}</>}
            </p>
            {working && <p className="mt-1 pl-8 text-xs text-subtle">Nothing is needed from you unless it asks. You can work in another window: it calls you when it does.</p>}
            {slow && <p className="mt-1 pl-8 text-xs text-muted" data-testid="agent-now-slow">Still waiting for the AI model’s answer. A large page takes longer to read.</p>}
          </div>
        </div>
      )}
      {alert && <p role="alert" className="px-4 pb-3 text-xs text-danger-fg">{alert}</p>}
    </div>
  );
}

// First-run checklist on Home. Ticks come from the backend (/orgs/current/onboarding) so
// they reflect the organization, not this browser; the card disappears once everything is
// done or the user dismisses it (remembered per browser).
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { apiFetch } from '../lib/api';
import { Check, X, ArrowRight } from 'lucide-react';
import { cx } from '../ui';

type Onboarding = { hasProject: boolean; hasSession: boolean; hasCheck: boolean; hasRun: boolean; hasWorker: boolean };
const DISMISS_KEY = 'qa_getting_started_dismissed';

const LINK = 'inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline underline-offset-2 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300';

export function GettingStarted({ onNewProject, className }: { onNewProject: () => void; className?: string }) {
  const [state, setState] = useState<Onboarding | null>(null);
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });

  useEffect(() => {
    apiFetch<{ onboarding: Onboarding }>('/orgs/current/onboarding').then(r => setState(r.onboarding)).catch(() => setState(null));
  }, []);

  if (!state || dismissed) return null;
  const steps: { done: boolean; label: string; hint: ReactNode; action: ReactNode }[] = [
    { done: state.hasProject, label: 'Create a project', hint: 'One per website or app you test.', action: <button type="button" className={LINK} onClick={onNewProject}>New project <ArrowRight className="w-3 h-3" /></button> },
    { done: state.hasSession, label: 'Record a test', hint: 'Open your site, click the Replayable icon, pick the project and press Record this site. Use the site, then press Stop. It is ticked once the test has a step after opening the page.', action: <a href="/welcome" className={LINK}>Show me how <ArrowRight className="w-3 h-3" /></a> },
    { done: state.hasCheck, label: 'Add a check', hint: 'While recording, press Add check and click what must be right: a text, a price, a picture, or the whole page.', action: null },
    { done: state.hasRun, label: 'Run it', hint: 'Open the test and press Run test. Every step gets a screenshot.', action: null },
    { done: state.hasWorker, label: 'Connect a computer', hint: 'The free desktop app runs your tests on your own computer, as many as you like.', action: <Link to="/workers" className={LINK}>Set up <ArrowRight className="w-3 h-3" /></Link> },
  ];
  const done = steps.filter(s => s.done).length;
  if (done === steps.length) return null;
  const next = steps.findIndex(s => !s.done);

  const upNext = steps[next];
  return (
    <section aria-label="Getting started" className={cx('rounded-xl border border-line bg-card shadow-sm overflow-hidden', className)}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
        <div className="flex items-center gap-3 min-w-0">
          <h2 className="text-sm font-semibold text-ink">Set up your workspace</h2>
          <span className="text-xs text-muted tabular-nums">{done} of {steps.length}</span>
          <div className="w-24 h-1.5 rounded-full bg-raised overflow-hidden" aria-hidden>
            <div className="h-full rounded-full bg-brand-600 transition-[width] duration-300" style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
        </div>
        <ol className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
          {steps.map((s, i) => (
            <li key={s.label} className={cx('inline-flex items-center gap-1.5 h-6 pl-1 pr-2 rounded-full text-xs border',
              s.done ? 'border-transparent text-subtle' : i === next ? 'border-brand-200 bg-brand-50 text-brand-700 font-medium' : 'border-line text-muted')}>
              <span className={cx('grid place-items-center w-4 h-4 rounded-full text-[9px] font-semibold', s.done ? 'bg-success-solid text-white' : i === next ? 'bg-brand-600 text-white' : 'bg-raised text-muted')}>
                {s.done ? <Check className="w-2.5 h-2.5" aria-label="Done" /> : i + 1}
              </span>
              <span className={s.done ? 'line-through decoration-line-strong' : ''}>{s.label}</span>
            </li>
          ))}
        </ol>
        <button className="p-1 rounded text-subtle hover:text-ink hover:bg-raised" title="Hide" aria-label="Hide getting started" onClick={() => { setDismissed(true); try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* private window */ } }}><X className="w-4 h-4" /></button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 border-t border-line bg-raised/40 text-[13px]">
        <span className="text-xs font-medium text-brand-700">Next</span>
        <span className="font-medium text-ink">{upNext.label}</span>
        <span className="text-muted flex-1 min-w-48">{upNext.hint}</span>
        {upNext.action}
      </div>
    </section>
  );
}

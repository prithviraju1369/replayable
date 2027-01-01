// The Chrome recorder in the sidebar, on every page: the way tests are made, so a person who
// signed in (instead of installing it from the site) still finds it. Adapts to its state in
// this browser: add it, connect it, or nothing at all once it is connected.
import { Chrome } from 'lucide-react';
import { onPhone, useRecorderStatus } from '../../lib/useRecorderStatus';
import { EXTENSION_INSTALL_URL } from '../../lib/links';
import { cx } from '../../ui';

export function SidebarRecorder({ rail }: { rail: boolean }) {
  const status = useRecorderStatus({ poll: 'focus' });
  const s = status.state;
  if (s === 'checking') return null;

  if (rail) {
    const dot = s === 'signedOut' ? 'bg-warning-solid' : 'bg-brand-600';
    const label = s === 'signedOut' ? 'Chrome recorder: not connected. Click to connect it' : s === 'unsupported' ? 'The Chrome recorder runs in Chrome, Edge or Brave' : 'Recorder for Chrome: add to Chrome';
    if (s === 'connected' || s === 'legacy') return null;
    const href = s === 'missing' ? EXTENSION_INSTALL_URL : '/welcome';
    return (
      <a href={href} target={s === 'missing' ? '_blank' : undefined} rel="noopener noreferrer" title={label} aria-label={label}
        className="relative mx-auto grid place-items-center w-9 h-8 rounded-md text-muted hover:bg-raised hover:text-ink">
        <Chrome className="w-4 h-4" aria-hidden />
        <span className={cx('absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full ring-2 ring-surface', dot)} aria-hidden />
      </a>
    );
  }

  // Connected: nothing to do here, so nothing is shown (the Record a test button and the search
  // still lead to recording). The menu keeps its room for the pages.
  if (s === 'connected' || s === 'legacy') return null;

  if (s === 'unsupported') {
    return (
      <div className="flex items-center gap-2 px-2.5 py-1 text-[12px] text-subtle">
        <Chrome className="w-4 h-4 shrink-0" aria-hidden />
        <span>{onPhone() ? 'Recording needs a computer' : 'Recording needs Chrome, Edge or Brave'}</span>
      </div>
    );
  }

  // Not added, or added and not connected: one small line that scrolls with the menu, never a
  // card pinned over it (on a laptop-height window the card hid the entries below it).
  const missing = s === 'missing';
  return (
    <a href={missing ? EXTENSION_INSTALL_URL : '/welcome'} target={missing ? '_blank' : undefined} rel="noopener noreferrer" data-testid="sidebar-recorder"
      title={missing ? 'The Replayable Recorder: click through your site once in Chrome and every step becomes a test. Opens the page that says how to get it.' : 'The recorder is in this browser but not signed in to this workspace.'}
      className="flex items-center gap-2.5 h-8 [@media(max-height:920px)]:h-7 px-2.5 rounded-md border border-brand-200 bg-brand-50 text-[13px] font-medium text-brand-700 hover:border-brand-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300">
      <Chrome className="w-4 h-4 shrink-0 text-brand-600" aria-hidden />
      {missing
        ? <span className="flex-1 truncate text-[12px]"><span className="text-ink">Recorder</span> <span aria-hidden className="text-subtle">·</span> Get it</span>
        : <span className="flex-1 truncate text-[12px]"><span className="text-ink">Recorder</span> <span aria-hidden className="text-subtle">·</span> Connect it</span>}
    </a>
  );
}

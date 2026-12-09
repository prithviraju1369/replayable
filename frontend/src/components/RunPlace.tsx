import { Link } from 'react-router';
import { Cloud, Globe, Laptop, CircleAlert, Loader2 } from 'lucide-react';
import { cx } from '../ui';
import type { RouteAction, RouteSaying } from '../lib/runRoute';
import { DESKTOP_DOWNLOAD_URL, EXTENSION_INSTALL_URL } from '../lib/links';

// Where a run goes, said instead of asked (lib/runRoute.ts): the place, why, and what to
// do when nothing can run. `replayable://open` only brings the installed desktop app to
// the front (desktop/src/navigation.js).
const DOWNLOAD_URL = DESKTOP_DOWNLOAD_URL;

const ICON = { computer: Laptop, cloud: Cloud, browser: Globe, none: CircleAlert, unknown: Loader2 } as const;
const BOX = {
  ok: 'bg-info-bg border-info-border text-info-fg',
  wait: 'bg-raised border-line text-ink',
  stop: 'bg-warning-bg border-warning-border text-warning-fg',
} as const;

/** `beside`: the other links shown with it, so that two about the app say which is for whom. */
export function RouteActionLink({ action, onNavigate, beside = [] }: { action: RouteAction; onNavigate?: () => void; beside?: RouteAction[] }) {
  const cls = 'font-medium underline underline-offset-2';
  switch (action) {
    case 'open-app': return <a href="replayable://open" className={cls}>{beside.includes('get-app') ? 'I have it: open the app' : 'Open the app'}</a>;
    case 'get-app': return <a href={DOWNLOAD_URL} target="_blank" rel="noreferrer" className={cls}>Download the app</a>;
    case 'where-tests-run': return <Link to="/workers" className={cls} onClick={onNavigate}>Where tests run</Link>;
    case 'get-extension': return <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noreferrer" className={cls}>Run in this browser instead: Add to Chrome</a>;
    default: return null;
  }
}

export function RunPlace({ saying, heading = 'Where it runs', preferBrowser = false, onPreferBrowser, onNavigate, children, className }: {
  saying: RouteSaying; heading?: string | null;
  /** the person chose this browser; `onPreferBrowser(false)` gives the choice back */
  preferBrowser?: boolean; onPreferBrowser?: (on: boolean) => void;
  /** called when a link leaves the page (to close a dialog) */
  onNavigate?: () => void;
  children?: React.ReactNode; className?: string;
}) {
  const Icon = ICON[saying.place];
  return (
    <div className={cx('rounded-lg border p-4', BOX[saying.tone], className)} data-testid="run-place" data-place={saying.place} role="status">
      {heading && <div className="text-xs font-medium opacity-80 mb-1.5">{heading}</div>}
      <div className="flex items-start gap-2.5">
        <Icon className={cx('w-4 h-4 mt-0.5 shrink-0', saying.place === 'unknown' && !saying.canRun && 'animate-spin')} aria-hidden />
        <div className="min-w-0">
          <div className="text-sm font-semibold">{saying.title}</div>
          {saying.detail && <p className="text-xs mt-1 leading-snug">{saying.detail}</p>}
          {saying.actions.length > 0 && (
            <p className="text-xs mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {saying.actions.map(a => <RouteActionLink key={a} action={a} onNavigate={onNavigate} beside={saying.actions} />)}
            </p>
          )}
          {onPreferBrowser && saying.browserOffered && (
            <button type="button" className="text-xs mt-2 underline underline-offset-2" onClick={() => onPreferBrowser(true)} data-testid="prefer-browser">Run it in this browser instead</button>
          )}
          {onPreferBrowser && preferBrowser && saying.place === 'browser' && (
            <button type="button" className="text-xs mt-2 underline underline-offset-2" onClick={() => onPreferBrowser(false)}>Let Replayable choose where it runs</button>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

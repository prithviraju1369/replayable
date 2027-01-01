// The recorder's next step, wherever the dashboard asks for one (Home, the Record menu,
// /welcome): get it, connect it in one click, or go and record. Status comes from
// lib/useRecorderStatus.ts; the connect itself is useConnectRecorder there.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Chrome, ExternalLink, Loader2, Pin, Puzzle, Circle, ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { EXTENSION_INSTALL_URL } from '../lib/links';
import { openSiteWithRecorder } from '../lib/extensionBridge';
import { onPhone, useConnectRecorder, rememberedSite, rememberSite, siteUrl, type RecorderStatus } from '../lib/useRecorderStatus';
import { BrandMark } from '../ui/Brand';
import { Button, Callout, Input, cx } from '../ui';

const LINK_BTN = 'inline-flex items-center justify-center gap-2 h-9 px-3.5 rounded-md text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300 [&>svg]:w-4 [&>svg]:h-4';
export const LINK_PRIMARY = cx(LINK_BTN, 'bg-brand-600 text-white hover:bg-brand-hover qa-btn-primary');
export const LINK_SECONDARY = cx(LINK_BTN, 'bg-card text-ink border border-line hover:bg-raised hover:border-line-strong shadow-sm');

export function AddToChromeLink({ className, children = 'Get the recorder' }: { className?: string; children?: ReactNode }) {
  return <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer" className={cx(LINK_PRIMARY, className)}><Chrome aria-hidden /> {children}</a>;
}

/** Safari, Firefox and phones cannot run Chrome extensions. */
export function ChromeOnlyNote({ className }: { className?: string }) {
  if (onPhone()) return (
    <Callout tone="info" title="Recording needs a computer" className={className}>
      Tests are recorded in Chrome, Edge or Brave on a computer. Open {window.location.host} there and sign in with the same account. On this phone you can look at your tests and their results.
    </Callout>
  );
  return (
    <Callout tone="info" title="The recorder needs Chrome, Edge or Brave" className={className}>
      Recording happens in a desktop Chromium browser. Open this page there to add it. In this browser you can still run, review and manage your tests.
    </Callout>
  );
}

/** One click: "Connect the recorder to <workspace>", then what happened. */
export function ConnectRecorderButton({ status, className, size = 'md', onConnected }: { status: RecorderStatus; className?: string; size?: 'sm' | 'md'; onConnected?: () => void }) {
  const { org, type } = useAuth();
  const { phase, error, busy, connect } = useConnectRecorder({ orgId: org?.id, isUser: type === 'user', onConnected: () => { status.recheck(); onConnected?.(); } });
  const workspace = org?.name || 'this workspace';
  if (phase === 'done' || phase === 'already') {
    return (
      <div className={cx('space-y-1', className)} role="status">
        <div className="inline-flex items-center gap-2 text-sm font-medium text-success-fg"><Check className="w-4 h-4" aria-hidden /> {phase === 'done' ? `Recorder connected to ${workspace}` : 'The recorder is already connected'}</div>
        {phase === 'already' && <p className="text-xs text-muted">It keeps the workspace it was connected with. To record into another one, sign out in the recorder’s window and connect again from here.</p>}
      </div>
    );
  }
  return (
    <div className={cx('space-y-2', className)}>
      <Button size={size} onClick={connect} disabled={busy} className={cx('max-w-full !whitespace-normal text-left !h-auto py-2', size === 'sm' ? 'min-h-7' : 'min-h-9')}>
        {busy ? <Loader2 className="animate-spin" aria-hidden /> : <BrandMark size={size === 'sm' ? 14 : 16} />}
        <span>{phase === 'starting' ? 'Asking the recorder…' : phase === 'approving' ? 'Approving…' : phase === 'waiting' ? 'Signing the recorder in…' : `Connect the recorder to ${workspace}`}</span>
      </Button>
      {error && (
        <div role="alert" className="text-[13px] leading-snug text-danger-fg bg-danger-bg border border-danger-border rounded-md px-3 py-2 space-y-1">
          <div>{error.message}</div>
          {error.kind === 'missing' && <a href={EXTENSION_INSTALL_URL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium underline">Get the recorder <ExternalLink className="w-3 h-3" aria-hidden /></a>}
        </div>
      )}
    </div>
  );
}

/** The primary recorder action for the current state. `record` is shown once it is connected. */
export function RecorderNextStep({ status, record, className }: { status: RecorderStatus; record?: ReactNode; className?: string }) {
  switch (status.state) {
    case 'checking': return <div className={cx('h-9 w-56 rounded-md bg-raised animate-pulse', className)} aria-label="Checking for the recorder" />;
    case 'unsupported': return <ChromeOnlyNote className={className} />;
    case 'missing': return <div className={className}><AddToChromeLink /></div>;
    case 'signedOut': return <ConnectRecorderButton status={status} className={className} />;
    case 'legacy': return <p className={cx('text-sm text-muted', className)}>The recorder is added. Open it from the toolbar and sign in if it asks, then press Record on your site.</p>;
    case 'connected': return <div className={className}>{record ?? <a href="/welcome?step=record" className={LINK_PRIMARY}><Circle className="!w-3 !h-3 fill-current text-white" aria-hidden /> Open your site and press Record</a>}</div>;
  }
}

/** One line on what the recorder is doing in this browser. */
export function RecorderStatusLine({ status, className }: { status: RecorderStatus; className?: string }) {
  const text: Record<RecorderStatus['state'], string> = {
    checking: 'Looking for the recorder…',
    unsupported: onPhone() ? 'Recording needs a computer' : 'The recorder runs in Chrome, Edge or Brave',
    missing: 'The recorder is not in this browser yet',
    signedOut: 'Recorder added, not connected yet',
    legacy: 'Recorder added',
    connected: 'Recorder connected',
  };
  const dot = status.state === 'connected' ? 'bg-success-solid' : status.state === 'signedOut' || status.state === 'legacy' ? 'bg-warning-solid' : 'bg-line-strong';
  return <span className={cx('inline-flex items-center gap-1.5 text-xs text-muted', className)}><span className={cx('w-1.5 h-1.5 rounded-full', dot)} aria-hidden />{text[status.state]}</span>;
}

// ---------- Small pictures, drawn in HTML so they follow the theme ----------

/** Chrome's toolbar: the puzzle menu with the recorder pinned next to it. */
export function PinIllustration({ connected = false, className }: { connected?: boolean; className?: string }) {
  return (
    <div aria-hidden className={cx('rounded-xl border border-line bg-raised p-3 select-none', className)}>
      <div className="flex items-center gap-2">
        <div className="flex gap-1"><span className="w-2 h-2 rounded-full bg-line-strong" /><span className="w-2 h-2 rounded-full bg-line-strong" /><span className="w-2 h-2 rounded-full bg-line-strong" /></div>
        <div className="flex-1 h-6 rounded-full bg-card border border-line px-2.5 flex items-center text-[10px] text-subtle truncate">your-site.com</div>
        <span className="relative grid place-items-center w-7 h-7 rounded-md bg-card ring-2 ring-brand-500">
          <BrandMark size={16} />
          {connected && <span className="absolute -right-1 -bottom-1 grid place-items-center w-3.5 h-3.5 rounded-full bg-success-solid text-white ring-2 ring-raised"><Check className="w-2.5 h-2.5" strokeWidth={3} /></span>}
        </span>
        <span className="grid place-items-center w-7 h-7 rounded-md text-muted"><Puzzle className="w-4 h-4" /></span>
      </div>
      <div className="mt-2 ml-auto w-48 max-w-full rounded-lg border border-line bg-card shadow-md p-1.5">
        <div className="px-1.5 pb-1 text-[10px] font-medium text-subtle">Extensions</div>
        <div className="flex items-center gap-2 rounded-md bg-raised px-1.5 py-1">
          <BrandMark size={14} />
          <span className="flex-1 text-[11px] text-ink truncate">Replayable Recorder</span>
          <Pin className="w-3.5 h-3.5 text-brand-600 fill-current" />
        </div>
      </div>
    </div>
  );
}

/** The recorder's window with its Record button. */
export function PopupIllustration({ site = 'your-site.com', className }: { site?: string; className?: string }) {
  return (
    <div aria-hidden className={cx('w-56 max-w-full rounded-xl border border-line bg-card shadow-lg overflow-hidden select-none', className)}>
      <div className="flex items-center gap-2 px-3 py-2 border-b border-line">
        <BrandMark size={16} /><span className="text-[11px] font-semibold text-ink">Replayable Recorder</span>
        <span className="ml-auto w-1.5 h-1.5 rounded-full bg-success-solid" />
      </div>
      <div className="p-3 space-y-2">
        <div className="text-[10px] text-subtle truncate">{site}</div>
        <div className="flex items-center justify-center gap-1.5 h-8 rounded-md bg-brand-600 text-white text-[12px] font-medium ring-4 ring-brand-glow">
          <Circle className="w-2.5 h-2.5 fill-current text-recording" /> Record
        </div>
        <div className="h-1.5 w-3/4 rounded-full bg-raised" />
        <div className="h-1.5 w-1/2 rounded-full bg-raised" />
      </div>
    </div>
  );
}

export function GoLink({ href, children }: { href: string; children: ReactNode }) {
  return <a href={href} className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 hover:underline underline-offset-2">{children} <ArrowRight className="w-3.5 h-3.5" aria-hidden /></a>;
}

/** "Your site's address" + "Open my site": opens it in a new tab, where the recorder records. */
export function OpenSiteForm({ initial = '', onOpened, size = 'md', className }: { initial?: string; onOpened?: (url: string) => void; size?: 'sm' | 'md'; className?: string }) {
  const [value, setValue] = useState(() => rememberedSite() || initial);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { if (!value && initial) setValue(initial); }, [initial]);
  async function open(e: React.FormEvent) {
    e.preventDefault();
    const url = siteUrl(value);
    if (!url) { setInvalid(true); return; }
    setInvalid(false); rememberSite(value.trim());
    if (!(await openSiteWithRecorder(url))) window.open(url, '_blank', 'noopener');
    onOpened?.(url);
  }
  return (
    <form onSubmit={open} className={cx('space-y-1.5', className)} noValidate>
      <label className="block text-xs font-medium text-muted" htmlFor="qa-site-address">Your site’s address</label>
      <div className="flex flex-col sm:flex-row gap-2">
        <Input id="qa-site-address" inputMode="url" autoComplete="url" placeholder="shop.example.com" value={value} invalid={invalid}
          onChange={e => { setValue(e.target.value); setInvalid(false); }} className={cx('sm:flex-1', size === 'sm' && '!h-8')} aria-invalid={invalid} aria-describedby={invalid ? 'qa-site-error' : undefined} />
        <Button type="submit" size={size} className="shrink-0">Open my site <ExternalLink className={size === 'sm' ? 'w-3.5 h-3.5' : undefined} aria-hidden /></Button>
      </div>
      {invalid && <p id="qa-site-error" className="text-xs text-danger-fg">Enter a web address, like shop.example.com</p>}
    </form>
  );
}

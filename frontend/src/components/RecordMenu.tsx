// "Record a test": tests are recorded with the Replayable Recorder in Chrome, so the
// button opens the next step for this browser instead of pretending to record here: add the
// recorder, connect it in one click, or open the site to record.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '../context/AuthContext';
import { Circle } from 'lucide-react';
import { useRecorderStatus } from '../lib/useRecorderStatus';
import { AddToChromeLink, ChromeOnlyNote, ConnectRecorderButton, OpenSiteForm, RecorderStatusLine } from './ConnectRecorder';
import { Button } from '../ui';

export function RecordMenu({ projectName, variant = 'primary', align = 'right', label = 'Record a test' }: { projectName?: string; variant?: 'primary' | 'secondary'; align?: 'left' | 'right'; label?: string }) {
  const { viewOnly } = useAuth();
  const [open, setOpen] = useState(false);
  // Asked once on mount, then kept fresh only while the menu is open.
  const status = useRecorderStatus({ poll: open });
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // The pop-up is drawn on top of the whole page (a portal on <body>, placed under the button), not
  // inside the page header: a header that fades in is a layer of its own, and the buttons of the
  // page below it used to show through the pop-up's text.
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!open) { setPlace(null); return; }
    const at = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const width = Math.min(320, window.innerWidth - 32);
      const left = align === 'right' ? r.right - width : r.left;
      setPlace({ top: r.bottom + 8, left: Math.max(16, Math.min(left, window.innerWidth - width - 16)) });
    };
    at();
    window.addEventListener('resize', at);
    window.addEventListener('scroll', at, true);
    return () => { window.removeEventListener('resize', at); window.removeEventListener('scroll', at, true); };
  }, [open, align]);
  useEffect(() => { if (open) status.recheck(); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !panel.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);
  if (viewOnly) return null;   // a viewer changes nothing
  const withWindow = !!status.info?.features.includes('open-site');   // the recorder opens its own window on the site (1.0.61)
  return (
    <div ref={box} className="relative">
      <Button variant={variant} onClick={() => setOpen(o => !o)} aria-expanded={open} aria-haspopup="dialog">
        <Circle className="!w-3 !h-3 fill-current text-recording" aria-hidden /> {label}
      </Button>
      {open && place && createPortal(
        <div ref={panel} role="dialog" aria-label="How to record a test" data-testid="record-menu" style={{ top: place.top, left: place.left }}
          className="fixed z-50 w-80 max-w-[calc(100vw-2rem)] max-h-[calc(100vh-6rem)] overflow-y-auto rounded-xl border border-line bg-card shadow-lg p-4">
          <div className="text-sm font-semibold text-ink">Record a test in your own browser</div>
          <RecorderStatusLine status={status} className="mt-1" />
          {status.state === 'unsupported' ? (
            <ChromeOnlyNote className="mt-3" />
          ) : status.state === 'missing' || status.state === 'checking' ? (
            <>
              <p className="text-xs text-muted mt-0.5">The Replayable Recorder for Chrome turns what you click and type into a test.</p>
              <Steps items={['Get the recorder: the button below says how.', 'Connect it to this workspace in one click.', 'Type your site’s address here, open it and press Record.']} />
              <AddToChromeLink className="mt-4 w-full" />
            </>
          ) : status.state === 'signedOut' ? (
            <>
              <p className="text-xs text-muted mt-0.5">The recorder is in this browser but not connected yet. Connect it so what you record is saved here.</p>
              <ConnectRecorderButton status={status} size="sm" className="mt-3 [&>button]:w-full" />
            </>
          ) : (
            <>
              <OpenSiteForm size="sm" className="mt-3" />
              <Steps items={[
                withWindow ? 'Your site opens in a new tab, with the recorder’s window on it.' : 'Your site opens in a new tab.',
                `${withWindow ? 'In that window' : 'Click the puzzle piece at the top right of Chrome, then Replayable Recorder. There'}${projectName ? ` pick “${projectName}”, then` : ''} press Record.`,
                'Use the site, add checks, then press Stop. The test appears here.']} />
            </>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="mt-3 space-y-2.5">
      {items.map((t, i) => (
        <li key={i} className="flex gap-2.5 text-[13px] text-ink leading-snug">
          <span className="grid place-items-center w-5 h-5 shrink-0 rounded-full bg-raised ring-1 ring-line text-[10px] font-semibold text-muted">{i + 1}</span>{t}
        </li>
      ))}
    </ol>
  );
}

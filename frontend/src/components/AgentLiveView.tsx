// The picture of the AI assistant's browser on "Create a test with AI": the latest still picture,
// the live stream laid over it while there is one (lib/agentLive.ts), and a caption saying
// what the AI assistant is doing this moment. The caption and the "Live" mark are drawn by this
// page, on top of the picture: they are in no still, no stream and no recorded test.
import { useEffect, useRef, useState } from 'react';
import { Badge, StatusDot } from '../ui';
import type { Caption } from '../lib/agentRun';
import type { LiveStream } from '../lib/agentLive';
import type { AgentShot } from '../lib/desktop';

// The caption counts the seconds: a model call, the first look at a large page or a click the
// page is slow to take can last a long while, and nothing on the picture moves meanwhile. A
// count that goes up says the run is alive. Thinking shows it from the first second, anything
// else once it has lasted three (most steps are over before).
export function CaptionText({ caption }: { caption: Caption }) {
  const [now, setNow] = useState(() => Date.now());
  const counting = caption.kind !== 'waiting';
  useEffect(() => {
    if (!counting) return;
    setNow(Date.now());
    const t = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [counting, caption.since]);
  const seconds = Math.max(0, Math.floor((now - caption.since) / 1000));
  return <>{caption.text}{counting && seconds >= (caption.kind === 'thinking' ? 1 : 3) && <span className="tabular-nums opacity-80"> {seconds} s</span>}</>;
}

/** The picture taking clicks: `control` while the person has taken control, `show` for one
    "Show it" click during a pause. x, y are fractions 0–1 of the page in the picture. */
export interface LivePointer { mode: 'control' | 'show'; onPoint: (x: number, y: number) => void; disabled?: boolean }

// Where in the page a click on the picture fell, as fractions of the page shown. The stream
// is drawn "contain" over the still's box, so its own proportions decide where the page is.
function pointIn(img: HTMLImageElement | null, box: DOMRect, clientX: number, clientY: number): { x: number; y: number } | null {
  let left = box.left, top = box.top, width = box.width, height = box.height;
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const scale = Math.min(box.width / img.naturalWidth, box.height / img.naturalHeight);
    width = img.naturalWidth * scale; height = img.naturalHeight * scale;
    left = box.left + (box.width - width) / 2; top = box.top + (box.height - height) / 2;
  }
  const x = (clientX - left) / width, y = (clientY - top) / height;
  if (!(width > 0 && height > 0) || x < 0 || x > 1 || y < 0 || y > 1) return null;
  return { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 };
}

export function AgentLiveView({ still, stream, caption, waitingText, pointer }: { still: AgentShot | null; stream: LiveStream | null; caption: Caption | null; waitingText: string; pointer?: LivePointer | null }) {
  const playing = !!stream?.src && stream.playing;
  const streamRef = useRef<HTMLImageElement>(null);
  const stillRef = useRef<HTMLImageElement>(null);
  // Where the last click went, drawn for a moment so the person sees it was taken.
  const [mark, setMark] = useState<{ left: number; top: number; key: number } | null>(null);
  useEffect(() => { if (!mark) return; const t = window.setTimeout(() => setMark(null), 900); return () => window.clearTimeout(t); }, [mark]);
  function click(e: React.MouseEvent<HTMLDivElement>) {
    if (!pointer || pointer.disabled) return;
    const box = e.currentTarget.getBoundingClientRect();
    const at = pointIn(playing ? streamRef.current : stillRef.current, box, e.clientX, e.clientY);
    if (!at) return;
    setMark({ left: e.clientX - box.left, top: e.clientY - box.top, key: Date.now() });
    pointer.onPoint(at.x, at.y);
  }
  return (
    <div className={`relative overflow-hidden rounded-sm border bg-raised ${pointer ? 'border-brand-500 ring-2 ring-brand-300' : 'border-line'}`} data-live={playing ? 'stream' : 'stills'} data-pointer={pointer?.mode || undefined}>
      {still
        ? <img ref={stillRef} src={still.data_url} alt="What the AI assistant’s browser shows now" className="block w-full h-auto" data-testid="agent-still" />
        : <div className="aspect-[16/10] flex items-center justify-center text-sm text-subtle">{waitingText}</div>}
      {stream?.src && (
        <img ref={streamRef} src={stream.src} onLoad={stream.onLoad} onError={stream.onError} alt="" aria-hidden={!playing} data-testid="agent-stream"
          className={`absolute inset-0 w-full h-full object-contain bg-raised ${playing ? '' : 'invisible'}`} />
      )}
      {/* While the AI assistant reads the page and decides what to do (a model call can take many
          seconds and nothing in the browser moves meanwhile), the picture says so by moving:
          a band sweeps down it and its edge glows. Drawn by this page only. */}
      {caption && (caption.kind === 'thinking' || caption.kind === 'looking' || caption.kind === 'checking') && (
        <div aria-hidden="true" data-testid="agent-scanning" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="qa-agent-pulse absolute inset-0 rounded-sm ring-2 ring-inset ring-brand-400" />
          <div className="qa-agent-scan absolute inset-x-0 top-0 h-full">
            <div className="h-24 bg-gradient-to-b from-transparent via-brand-400/25 to-transparent" />
            <div className="h-px bg-brand-500/70" />
          </div>
        </div>
      )}
      {pointer && (still || playing) && (
        // Pointer only: the keys and typing have their own controls beside the picture.
        <div data-testid="agent-pointer" onClick={click} title={pointer.mode === 'show' ? 'Click the right element' : 'Click to click here in the AI assistant’s browser'}
          className={`absolute inset-0 ${pointer.disabled ? 'cursor-wait' : 'cursor-crosshair'}`}>
          {mark && <span key={mark.key} aria-hidden="true" className="qa-agent-click pointer-events-none absolute -ml-3 -mt-3 h-6 w-6 rounded-full border-2 border-brand-500 bg-brand-400/30" style={{ left: mark.left, top: mark.top }} />}
        </div>
      )}
      {pointer && <Badge tone="brand" pill className="absolute top-2 left-2 pointer-events-none">{pointer.mode === 'show' ? 'Click the right element' : 'You’re in control'}</Badge>}
      {playing && <Badge tone="success" pill className="absolute top-2 right-2 gap-1.5"><StatusDot state="running" /> Live</Badge>}
      {caption && (
        <div role="status" aria-live="polite" data-testid="agent-caption" data-kind={caption.kind}
          className="pointer-events-none absolute left-2 bottom-2 max-w-[calc(100%-1rem)] truncate rounded-md border border-line bg-card/95 px-2.5 py-1 text-xs font-medium text-ink shadow-sm">
          <CaptionText caption={caption} />
        </div>
      )}
    </div>
  );
}

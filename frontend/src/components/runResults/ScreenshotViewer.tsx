// A step's screenshot full screen: fit to the window or zoomed (buttons, + / -, Ctrl or
// Cmd + wheel), dragged around when larger than the window, and the previous or next
// step's picture with the arrow keys.
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Maximize2, X, ZoomIn, ZoomOut } from 'lucide-react';
import { IconButton, useDialog } from '../../ui';
import { isDeviceSrc } from '../../lib/screenshots';
import { DeviceScreenshotNote } from '../DeviceScreenshotNote';

const STEPS = [0.25, 0.5, 0.75, 1, 1.5, 2, 3];

export function ScreenshotViewer({ src, title, onClose, onPrev, onNext, computer = null }: { src: string; title: string; onClose: () => void; onPrev?: () => void; onNext?: () => void; computer?: string | null }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  const box = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState<number | 'fit'>('fit');
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [broken, setBroken] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);

  useEffect(() => { setBroken(false); setNatural(null); }, [src]);

  const fitScale = () => {
    const el = box.current;
    if (!el || !natural) return 1;
    return Math.min(1, (el.clientWidth - 32) / natural.w, (el.clientHeight - 32) / natural.h);
  };
  const current = scale === 'fit' ? fitScale() : scale;
  const zoom = (dir: 1 | -1) => {
    const now = current;
    const next = dir > 0 ? STEPS.find(s => s > now + 0.01) : [...STEPS].reverse().find(s => s < now - 0.01);
    if (next) setScale(next);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '+' || e.key === '=') { e.preventDefault(); zoom(1); }
      else if (e.key === '-') { e.preventDefault(); zoom(-1); }
      else if (e.key === '0') { e.preventDefault(); setScale('fit'); }
      else if (e.key === 'ArrowLeft' && onPrev) { e.preventDefault(); onPrev(); }
      else if (e.key === 'ArrowRight' && onNext) { e.preventDefault(); onNext(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="fixed inset-0 z-50 qa-backdrop flex flex-col" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="flex flex-col h-full outline-none" onClick={e => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-3 sm:px-5 h-14 bg-card border-b border-line shrink-0">
          <div className="min-w-0 flex-1 text-sm font-medium text-ink truncate">{title}</div>
          {onPrev && <IconButton label="Previous step (Left arrow)" onClick={onPrev}><ChevronLeft /></IconButton>}
          {onNext && <IconButton label="Next step (Right arrow)" onClick={onNext}><ChevronRight /></IconButton>}
          <span className="mx-1 h-5 w-px bg-line hidden sm:block" aria-hidden />
          <IconButton label="Zoom out (-)" onClick={() => zoom(-1)}><ZoomOut /></IconButton>
          <button type="button" onClick={() => setScale(scale === 'fit' ? 1 : 'fit')} className="hidden sm:inline-flex h-7 min-w-14 items-center justify-center rounded-md border border-line px-2 text-xs font-medium tabular-nums text-muted hover:text-ink hover:bg-raised" title={scale === 'fit' ? 'Show at actual size' : 'Fit to the window (0)'}>
            {Math.round(current * 100)}%
          </button>
          <IconButton label="Zoom in (+)" onClick={() => zoom(1)}><ZoomIn /></IconButton>
          <IconButton label="Fit to the window (0)" onClick={() => setScale('fit')} className="hidden sm:inline-flex"><Maximize2 /></IconButton>
          <a href={src} target="_blank" rel="noopener noreferrer" aria-label="Open the picture in a new tab" title="Open the picture in a new tab" className="hidden sm:inline-flex w-9 h-9 items-center justify-center rounded-md text-muted hover:text-ink hover:bg-raised"><ExternalLink className="w-4 h-4" /></a>
          <IconButton label="Close (Escape)" onClick={onClose}><X /></IconButton>
        </div>
        <div
          ref={box}
          className={`relative flex-1 overflow-auto ${scale !== 'fit' ? 'cursor-grab active:cursor-grabbing' : ''}`}
          onWheel={e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1 : -1); } }}
          onPointerDown={e => { const el = box.current; if (!el || scale === 'fit') return; drag.current = { x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop }; el.setPointerCapture(e.pointerId); }}
          onPointerMove={e => { const el = box.current; const d = drag.current; if (!el || !d) return; el.scrollLeft = d.left - (e.clientX - d.x); el.scrollTop = d.top - (e.clientY - d.y); }}
          onPointerUp={() => { drag.current = null; }}
        >
          <div className="min-h-full min-w-full flex items-center justify-center p-4">
            {broken ? (
              <div className="max-w-md rounded-lg bg-card p-6 text-sm text-ink">
                {isDeviceSrc(src) ? <DeviceScreenshotNote computer={computer} onRetry={() => { setBroken(false); setAttempt(n => n + 1); }} /> : 'The screenshot could not be loaded. Reload the page to try again.'}
              </div>
            ) : (
              <img
                key={attempt}
                src={src}
                alt={title}
                draggable={false}
                onLoad={e => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                onError={() => setBroken(true)}
                style={natural ? { width: Math.round(natural.w * current), maxWidth: 'none' } : { maxWidth: '100%', maxHeight: '100%' }}
                className="rounded-md shadow-lg select-none bg-card"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

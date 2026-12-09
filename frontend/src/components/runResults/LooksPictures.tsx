// "Looks the same as last time" on a run's page: the picture this run took beside the
// accepted one, and, when they differ, the one thing a person decides: whether the new
// picture is how the step should look from now on. Both pictures are kept with the test
// (backend services/lookService.js), not with the run's screenshots. A picture of the whole page,
// top to bottom, is several windows tall: the two pictures scroll together, so the same place of
// the page is beside itself (APP-SIDE.md feature 13).
import { useEffect, useRef, useState, type RefObject } from 'react';
import { toast } from 'sonner';
import { Button, Callout, cx } from '../../ui';
import { useConfirm } from '../../ui/confirm';
import { acceptRunLook, fetchRunLooks, type RunLooks } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDate } from '../../lib/utils';

const PLATFORM: Record<string, string> = { darwin: 'a Mac', linux: 'Linux', win32: 'Windows' };
const ENGINE: Record<string, string> = { chromium: 'Chrome', chrome: 'Chrome', firefox: 'Firefox', webkit: 'Safari', safari: 'Safari', edge: 'Edge' };
// "Chrome on a Mac, window shown": where a picture was taken, which is what an accepted
// picture belongs to. A BrowserStack browser's system comes as "browserstack-windows-11".
export function whereWords(w: { device?: string; engine?: string; platform?: string; headed?: boolean }): string {
  const platform = String(w.platform || '');
  const grid = platform.startsWith('browserstack-');
  const system = grid ? `BrowserStack (${platform.slice('browserstack-'.length).replace(/-/g, ' ')})` : PLATFORM[platform] || platform || 'a computer';
  const window = grid ? '' : w.headed ? ', window shown' : ', no window';
  return `${ENGINE[String(w.engine)] || w.engine || 'a browser'} on ${system}${window}${w.device && w.device !== 'desktop' ? `, as ${w.device}` : ''}`;
}

function Picture({ title, note, src, width, height, tone, box, onScroll }: { title: string; note?: string; src: string; width: number; height: number; tone?: 'danger'; box?: RefObject<HTMLDivElement>; onScroll?: () => void }) {
  return (
    <figure className="min-w-0 space-y-1.5">
      <figcaption className="text-xs">
        <div className="font-semibold text-ink">{title}</div>
        <div className="text-subtle">{width} × {height}{note ? ` · ${note}` : ''}</div>
      </figcaption>
      <div ref={box} onScroll={onScroll} className={cx('rounded-lg border bg-raised p-2 overflow-auto max-h-[28rem]', tone === 'danger' ? 'border-danger-border' : 'border-line')}>
        <img src={src} alt={title} width={width} height={height} className="max-w-full h-auto" />
      </div>
    </figure>
  );
}

export function LooksPictures({ runId, sequence, comparison, failed }: { runId: string; sequence: number; comparison: Record<string, any>; failed: boolean }) {
  const [looks, setLooks] = useState<RunLooks | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const confirm = useConfirm();
  const { viewOnly } = useAuth();
  // The two pictures scroll together (a whole page is taller than the box that shows it).
  const left = useRef<HTMLDivElement>(null), right = useRef<HTMLDivElement>(null);
  const follow = (from: RefObject<HTMLDivElement>, to: RefObject<HTMLDivElement>) => () => {
    const f = from.current, t = to.current;
    if (!f || !t) return;
    if (Math.abs(t.scrollTop - f.scrollTop) > 1) t.scrollTop = f.scrollTop;
    if (Math.abs(t.scrollLeft - f.scrollLeft) > 1) t.scrollLeft = f.scrollLeft;
  };
  const load = () => fetchRunLooks(runId, sequence).then(d => { setLooks(d.looks); setState('ready'); }).catch(() => setState('error'));
  useEffect(() => { setState('loading'); load(); }, [runId, sequence]); // eslint-disable-line react-hooks/exhaustive-deps

  if (comparison.notCompared) return null;
  // A picture of the whole page is not kept while the storage is full (it counts toward it).
  if (comparison.notKept === 'full') return <p className="-mt-2 text-sm text-ink" data-testid="looks-not-kept">The screenshot this run took is not kept: the storage is full, and a screenshot of the whole page counts toward it.</p>;
  const where = comparison.where ? whereWords({ ...comparison.where, device: looks?.where.device }) : null;
  const EACH = 'Each engine, kind of computer, and the browser with or without its window has its own accepted screenshot, because each draws a page a little differently.';
  // A run that looked the same hands in no picture: there is nothing to show but the fact.
  if (!comparison.offered) {
    return <p className="-mt-2 text-sm text-ink" data-testid="looks-same">The same as the <span className="underline decoration-dotted" title="Also called the baseline">accepted screenshot</span>{where ? ` for ${where}` : ''}.</p>;
  }
  if (state === 'loading') return <p className="-mt-2 text-sm text-muted">Loading the screenshots…</p>;
  if (state === 'error' || !looks) return <p className="-mt-2 text-sm text-muted">The screenshots of this step are no longer kept.</p>;

  const accept = async () => {
    const ok = await confirm({
      title: 'Accept this as the new look?',
      message: `From now on, runs in ${whereWords(looks.where)} compare this step with the screenshot this run took. The screenshot accepted before is replaced.`,
      confirmLabel: 'Accept the new look',
    });
    if (!ok) return;
    setBusy(true);
    try { await acceptRunLook(runId, sequence); toast.success('Accepted: later runs compare with this screenshot'); await load(); }
    catch (err: any) { toast.error(err?.message || 'Could not accept the screenshot'); }
    finally { setBusy(false); }
  };
  const first = !!comparison.first;
  const showBoth = !!looks.accepted && !looks.same;
  const tall = looks.taken.height > looks.taken.width * 1.2;

  return (
    <section className="space-y-3" data-testid="looks-pictures" aria-label="The screenshots this check compared">
      {first && <Callout tone="info">This was the first screenshot of this step in {whereWords(looks.where)}, so it was kept as how the step should look. If it is wrong, fix the page and accept the screenshot of a later run.</Callout>}
      {!first && looks.same && <Callout tone="success">The screenshot this run took is the accepted screenshot now.</Callout>}
      <div className={cx('grid gap-4', showBoth ? 'md:grid-cols-2' : '')}>
        {showBoth && looks.accepted && <Picture title="Accepted screenshot" note={`since ${formatDate(looks.accepted.at)}`} src={looks.accepted.dataUrl} width={looks.accepted.width} height={looks.accepted.height} box={left} onScroll={follow(left, right)} />}
        <Picture title={showBoth ? 'This run' : first ? 'The screenshot kept' : 'This run, now the accepted screenshot'} note={showBoth ? 'what it looks like now' : undefined} src={looks.taken.dataUrl} width={looks.taken.width} height={looks.taken.height} tone={showBoth && failed ? 'danger' : undefined} box={right} onScroll={showBoth ? follow(right, left) : undefined} />
      </div>
      {tall && <p className="text-xs text-subtle">The screenshot is taller than its box: scroll it to see the rest of the page.{showBoth ? ' Both screenshots scroll together.' : ''}</p>}
      {showBoth && (
        <div className="flex flex-wrap items-center gap-3">
          {!viewOnly && <Button size="sm" onClick={accept} disabled={busy}>{busy ? 'Accepting…' : 'Accept this as the new look'}</Button>}
          <span className="text-xs text-muted">{comparison.sizeChanged ? `The size changed from ${comparison.sizeChanged.from} to ${comparison.sizeChanged.to}. ` : ''}Compared in {whereWords(looks.where)}. {EACH}</span>
        </div>
      )}
    </section>
  );
}

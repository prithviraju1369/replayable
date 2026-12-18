// Adding steps to an existing test from elsewhere, on the test page only (never on the
// Create with AI page):
// - PasteStepsDialog: steps copied in the Replayable Recorder (lib/stepClipboard.ts), shown
//   in plain words with an "Only if shown" choice each, then inserted at the gap.
// - PasteFromRecordingDrawer: steps picked from another recorded test, no clipboard needed.
// - RecordIntoDialog: the recorder records in a tab and inserts each step at the gap
//   (QA_RECORD_INTO on the page bridge), or the way to install / connect it first.
import { Picker, FindBox, matches } from '../ui/Picker';
import { useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, History, X, Loader2, CircleDot, ArrowLeft, Info } from 'lucide-react';
import { decodeSteps, clipboardLabel, canBeOnlyIfShown, rowToInsertAction, ClipboardError, type DecodedSteps, type ClipboardStep } from '../lib/stepClipboard';
import { stepLabel, stepSummary } from '../lib/stepLabels';
import { fetchProjects, fetchSessions, fetchSession } from '../lib/api';
import { recordInto, extensionFeatures } from '../lib/extensionBridge';
import { useRecorderStatus } from '../lib/useRecorderStatus';
import { AddToChromeLink, ChromeOnlyNote, ConnectRecorderButton } from './ConnectRecorder';
import { StepIcon } from '../ui/TestsKit';
import { DateTime } from '../ui/format';
import { Button, Callout, Field, Input, Select, Textarea, useDialog, cx } from '../ui';
import type { Action, Session } from '../types';

export const ONLY_IF_SHOWN_HINT = 'Left out without failing when it does not appear, for example a cookie banner on the first visit';

/** "after step 3", "at the start". */
export function positionText(afterSequence: number): string {
  return afterSequence <= 0 ? 'at the start' : `after step ${afterSequence}`;
}

function valueText(v: unknown): string | null {
  if (v == null || v === '') return null;
  return typeof v === 'string' ? v : JSON.stringify(v);
}

function Shell({ titleId, title, icon, description, onClose, children, footer, wide }: { titleId: string; title: string; icon: React.ReactNode; description?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  const ref = useDialog(onClose);
  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex items-center justify-center p-4" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className={cx('bg-card rounded-xl shadow-2xl w-full max-h-[90vh] flex flex-col outline-none', wide ? 'max-w-2xl' : 'max-w-lg')} onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-line bg-raised rounded-t-xl flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id={titleId} className="text-lg font-semibold text-ink flex items-center gap-2">{icon}{title}</h3>
            {description && <p className="text-sm text-muted mt-1">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-subtle hover:text-ink shrink-0"><X className="w-5 h-5" /></button>
        </div>
        <div className="px-6 py-5 space-y-4 overflow-y-auto">{children}</div>
        {footer && <div className="px-6 py-4 border-t border-line flex flex-wrap justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

// ---------- Paste ----------

function StepPreview({ step, label, index, onlyIfShown, onToggle }: { step: ClipboardStep; label: string | null; index: number; onlyIfShown: boolean; onToggle: (v: boolean) => void }) {
  const target = step.locatorValues[0] || null;
  const value = valueText(step.value);
  const flaggable = canBeOnlyIfShown(step);
  const id = `paste-step-${index}`;
  return (
    <li className="rounded-lg border border-line bg-card px-4 py-3">
      <div className="flex items-start gap-2">
        <StepIcon type={step.actionType} className="w-4 h-4 mt-0.5 text-muted shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-ink break-words">{label || clipboardLabel(step)}</div>
          <div className="text-xs text-subtle">{stepLabel(step.actionType)}{step.inLayer ? ' · in a dialog or banner on the page' : ''}</div>
        </div>
      </div>
      <dl className="mt-2 grid grid-cols-[56px_minmax(0,1fr)] gap-x-3 gap-y-1 text-[13px]">
        {target && <><dt className="text-xs text-subtle pt-0.5">Target</dt><dd className="min-w-0 font-mono text-xs text-ink break-all">{target}{step.locatorValues.length > 1 && <span className="text-subtle font-sans"> (+{step.locatorValues.length - 1} fallback{step.locatorValues.length > 2 ? 's' : ''})</span>}</dd></>}
        {value && <><dt className="text-xs text-subtle pt-0.5">Value</dt><dd className="min-w-0 text-ink break-all">{value}</dd></>}
        {step.url && <><dt className="text-xs text-subtle pt-0.5">Page</dt><dd className="min-w-0 text-muted break-all">{step.url}</dd></>}
        {step.frameChain && <><dt className="text-xs text-subtle pt-0.5">Frame</dt><dd className="min-w-0 text-muted">Inside a frame of the page</dd></>}
      </dl>
      {flaggable && (
        <label htmlFor={id} className="mt-2 flex items-start gap-2 cursor-pointer">
          <input id={id} type="checkbox" checked={onlyIfShown} onChange={e => onToggle(e.target.checked)} className="mt-0.5 rounded border-line-strong text-brand-600 focus:ring-brand-300" />
          <span className="text-sm text-ink">Only if shown<span className="block text-xs text-muted">{ONLY_IF_SHOWN_HINT}</span></span>
        </label>
      )}
    </li>
  );
}

/** `initialText`: what a Cmd/Ctrl+V on the step list pasted. Without it the dialog reads the
 *  clipboard itself, and falls back to a box to paste into when the browser refuses. */
export function PasteStepsDialog({ initialText, afterSequence, onInsert, onClose }: {
  initialText?: string | null; afterSequence: number;
  onInsert: (steps: ClipboardStep[], onlyIfShown: boolean[]) => Promise<void>; onClose: () => void;
}) {
  const [decoded, setDecoded] = useState<DecodedSteps | null>(null);
  const [error, setError] = useState('');
  const [manual, setManual] = useState(false);
  const [reading, setReading] = useState(initialText == null);
  const [flags, setFlags] = useState<boolean[]>([]);
  const [saving, setSaving] = useState(false);

  function take(text: string) {
    try {
      const d = decodeSteps(text);
      setDecoded(d); setError('');
      setFlags(d.steps.map(s => s.inLayer === true && canBeOnlyIfShown(s)));
    } catch (e) {
      setDecoded(null);
      setError(e instanceof ClipboardError ? e.message : 'The pasted text could not be read');
      setManual(true);
    }
  }

  useEffect(() => {
    if (initialText != null) { take(initialText); return; }
    let alive = true;
    const read = navigator.clipboard?.readText?.bind(navigator.clipboard);
    if (!read) { setReading(false); setManual(true); return; }
    read().then(t => { if (alive) take(t); }).catch(() => { if (alive) setManual(true); }).finally(() => { if (alive) setReading(false); });
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function insert() {
    if (!decoded) return;
    setSaving(true);
    try { await onInsert(decoded.steps, flags); onClose(); }
    catch (e: any) { setError(e?.message || 'The steps could not be added'); setSaving(false); }
  }

  const n = decoded?.steps.length ?? 0;
  const from = decoded?.from;
  return (
    <Shell titleId="paste-steps-title" icon={<ClipboardPaste className="w-5 h-5 text-brand-600" aria-hidden />}
      title={n > 1 ? `Paste ${n} steps` : 'Paste a step'}
      description={<>Steps copied in the Replayable Recorder go into this test {positionText(afterSequence)}.</>}
      onClose={onClose} wide
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button onClick={insert} disabled={!decoded || saving}>{saving ? <Loader2 className="animate-spin" aria-hidden /> : null}{n > 1 ? `Insert ${n} steps` : 'Insert step'}</Button>
      </>}>
      {reading && <p className="text-sm text-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Reading the clipboard…</p>}
      {error && <div role="alert" className="bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>}
      {manual && !decoded && (
        <Field label="Paste here" hint="Press Cmd+V (Ctrl+V on Windows) in this box. In the recorder, use Copy on a step to put it on the clipboard.">
          <Textarea autoFocus rows={4} placeholder={'Replayable step: …\nreplayable-steps:v1:…'} className="w-full font-mono text-xs"
            onPaste={e => { const t = e.clipboardData.getData('text/plain'); if (t) { e.preventDefault(); take(t); } }}
            onChange={e => { if (e.target.value.includes('replayable-steps:')) take(e.target.value); }} />
        </Field>
      )}
      {decoded && (
        <>
          {from && (from.title || from.url) && (
            <p className="text-xs text-muted">Copied from <span className="font-medium text-ink">{from.title || from.url}</span>{from.title && from.url ? <span className="break-all"> · {from.url}</span> : null}</p>
          )}
          <ol className="space-y-2">
            {decoded.steps.map((s, i) => (
              <StepPreview key={i} index={i} step={s} label={decoded.labels[i]} onlyIfShown={flags[i]} onToggle={v => setFlags(f => f.map((x, j) => (j === i ? v : x)))} />
            ))}
          </ol>
        </>
      )}
    </Shell>
  );
}

// ---------- From another recording ----------

export function PasteFromRecordingDrawer({ projectId, currentSessionId, afterSequence, onInsert, onClose }: {
  projectId: string; currentSessionId: string; afterSequence: number;
  onInsert: (actions: Record<string, any>[]) => Promise<void>; onClose: () => void;
}) {
  const ref = useDialog(onClose);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  const [project, setProject] = useState(projectId);
  const [tests, setTests] = useState<Session[] | null>(null);
  const [findTest, setFindTest] = useState('');
  const [picked, setPicked] = useState<Session | null>(null);
  const [steps, setSteps] = useState<Action[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { fetchProjects().then(d => setProjects(d.projects)).catch(() => {}); }, []);
  useEffect(() => {
    let alive = true;
    setTests(null);
    fetchSessions(project).then(d => {
      if (!alive) return;
      const when = (s: any) => new Date(s.completed_at || s.created_at || 0).getTime();
      setTests((d.sessions || []).filter((s: any) => s.id !== currentSessionId && s.status === 'completed' && (s.action_count ?? 1) > 0).sort((a: any, b: any) => when(b) - when(a)));
    }).catch(e => { if (alive) { setTests([]); setError(e?.message || 'Could not load the tests'); } });
    return () => { alive = false; };
  }, [project, currentSessionId]);

  async function open(s: Session) {
    setPicked(s); setSteps(null); setSelected(new Set()); setError('');
    try {
      const d = await fetchSession(s.id);
      setSteps((d.actions || []).filter((a: Action) => a.action_type !== 'visual-check' && a.action_type !== 'spacing-check'));
    } catch (e: any) { setError(e?.message || 'Could not load the steps'); setSteps([]); }
  }

  async function insert() {
    if (!steps) return;
    const chosen = steps.filter(a => selected.has(a.id));
    setSaving(true);
    try { await onInsert(chosen.map(rowToInsertAction)); onClose(); }
    catch (e: any) { setError(e?.message || 'The steps could not be added'); setSaving(false); }
  }

  const allOn = !!steps && steps.length > 0 && steps.every(a => selected.has(a.id));
  return (
    <div className="fixed inset-0 qa-backdrop z-50 flex justify-end" onClick={onClose}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="from-recording-title"
        className="bg-card w-full max-w-lg h-full shadow-2xl flex flex-col outline-none" onClick={e => e.stopPropagation()}>
        <div className="px-6 py-4 border-b border-line bg-raised flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="from-recording-title" className="text-lg font-semibold text-ink flex items-center gap-2"><History className="w-5 h-5 text-brand-600" aria-hidden /> Paste from a recording</h3>
            <p className="text-sm text-muted mt-1">Pick steps from another recorded test. They go into this test {positionText(afterSequence)}, in their order.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-subtle hover:text-ink shrink-0"><X className="w-5 h-5" /></button>
        </div>
        {error && <div role="alert" className="mx-6 mt-4 bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>}
        {!picked ? (
          <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
            {projects.length > 1 && (
              <Field label="Project">
                <Picker value={project} onChange={setProject} label="Project" items={projects.map(p => ({ value: p.id, label: p.name }))} searchPlaceholder="Find a project" recentKey="project" />
              </Field>
            )}
            <div className="flex items-center gap-2"><span className="text-xs font-medium text-muted">Recently recorded</span>
              <FindBox value={findTest} onChange={setFindTest} count={tests?.length || 0} placeholder="Find a test" className="ml-auto w-52 max-w-full" /></div>
            {tests === null ? <p className="text-sm text-muted">Loading…</p>
              : tests.length === 0 ? <p className="text-sm text-muted">No other recorded test in this project yet.</p>
              : (
                <ul className="space-y-1">
                  {!tests.some(s => matches({ value: s.id, label: s.title || '' }, findTest)) && <li className="text-sm text-muted">Nothing matches what you typed.</li>}
                  {tests.filter(s => matches({ value: s.id, label: s.title || '' }, findTest)).slice(0, 25).map(s => (
                    <li key={s.id}>
                      <button type="button" onClick={() => open(s)} className="w-full text-left rounded-md border border-line px-3 py-2 hover:bg-raised hover:border-line-strong focus-visible:ring-2 focus-visible:ring-brand-300 outline-none">
                        <div className="text-sm font-medium text-ink truncate">{s.title}</div>
                        <div className="text-xs text-muted">{(s as any).action_count ?? '?'} steps · <DateTime value={(s as any).completed_at || s.created_at} /></div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </div>
        ) : (
          <>
            <div className="px-6 pt-4 flex items-center justify-between gap-2">
              <button type="button" onClick={() => { setPicked(null); setSteps(null); }} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><ArrowLeft className="w-3.5 h-3.5" aria-hidden /> All tests</button>
              {steps && steps.length > 0 && (
                <label className="inline-flex items-center gap-2 text-xs text-muted cursor-pointer">
                  <input type="checkbox" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(steps.map(a => a.id)))} className="rounded border-line-strong text-brand-600 focus:ring-brand-300" /> Select all
                </label>
              )}
            </div>
            <div className="px-6 pt-2 text-sm font-medium text-ink truncate">{picked.title}</div>
            <div className="flex-1 overflow-y-auto px-6 py-3 space-y-0.5">
              {steps === null ? <p className="text-sm text-muted">Loading steps…</p> : steps.map(a => (
                <label key={a.id} className="flex items-start gap-3 py-2 px-3 rounded-md hover:bg-raised cursor-pointer">
                  <input type="checkbox" checked={selected.has(a.id)} onChange={() => setSelected(prev => { const s = new Set(prev); s.has(a.id) ? s.delete(a.id) : s.add(a.id); return s; })} className="mt-0.5 rounded border-line-strong text-brand-600 focus:ring-brand-300" />
                  <span className="text-xs text-subtle w-6 text-right shrink-0 pt-0.5 tabular-nums">{a.sequence}</span>
                  <StepIcon type={a.action_type} className="w-4 h-4 mt-0.5 text-muted shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-ink">{stepLabel(a.action_type)}</span>
                    <span className="block text-xs text-muted font-mono truncate">{stepSummary(a)}</span>
                  </span>
                </label>
              ))}
            </div>
          </>
        )}
        <div className="px-6 py-4 border-t border-line flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={insert} disabled={!picked || selected.size === 0 || saving}>{saving ? <Loader2 className="animate-spin" aria-hidden /> : null}{selected.size > 1 ? `Insert ${selected.size} steps` : 'Insert step'}</Button>
        </div>
      </div>
    </div>
  );
}

// ---------- Record into this test ----------

export function RecordIntoDialog({ session, orgId, afterSequence, suggestedUrl, onStarted, onClose }: {
  session: Session; orgId?: string | null; afterSequence: number; suggestedUrl: string | null;
  onStarted: () => void; onClose: () => void;
}) {
  const status = useRecorderStatus({ poll: true });
  const [url, setUrl] = useState(suggestedUrl || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canRecordInto = useMemo(() => (status.info?.features || extensionFeatures()).includes('record-into'), [status.info]);
  const validUrl = !url.trim() || /^https?:\/\/\S+$/i.test(url.trim());

  async function start() {
    setBusy(true); setError('');
    try {
      await recordInto({ sessionId: session.id, afterSequence, startUrl: url.trim() || null, testName: session.title, orgId: orgId || null });
      onStarted();
      onClose();
    } catch (e: any) { setError(e?.message || 'The recorder could not start'); setBusy(false); }
  }

  const ready = status.state === 'connected' && canRecordInto;
  return (
    <Shell titleId="record-into-title" icon={<CircleDot className="w-5 h-5 text-danger-fg" aria-hidden />} title="Record steps here"
      description={<>Do the steps in a browser tab; the recorder adds each one to this test {positionText(afterSequence)}, in order.</>}
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        {ready && <Button onClick={start} disabled={busy || !validUrl}>{busy ? <Loader2 className="animate-spin" aria-hidden /> : <CircleDot aria-hidden />} Start recording</Button>}
      </>}>
      {status.state === 'checking' && <p className="text-sm text-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Looking for the Replayable Recorder…</p>}
      {status.state === 'unsupported' && <ChromeOnlyNote />}
      {status.state === 'missing' && (
        <div className="space-y-3">
          <p className="text-sm text-muted">Recording needs the Replayable Recorder in this browser. Add it, then come back to this page: it notices by itself.</p>
          <AddToChromeLink />
          <p className="text-xs text-subtle">No extension? Copy steps from another test with Paste from a recording, or add one by hand with Add step.</p>
        </div>
      )}
      {(status.state === 'signedOut' || status.state === 'legacy') && (
        <div className="space-y-3">
          <p className="text-sm text-muted">{status.state === 'legacy' ? 'This version of the recorder is too old to record into a test. Update it in chrome://extensions, then reload this page.' : 'The recorder is installed but not signed in. Connect it to record into this test.'}</p>
          {status.state === 'signedOut' && <ConnectRecorderButton status={status} />}
        </div>
      )}
      {status.state === 'connected' && !canRecordInto && (
        <Callout tone="warning" title="Update the recorder">This version of the Replayable Recorder cannot add steps to an existing test. Update it in chrome://extensions (or reinstall it from the Chrome Web Store), then reload this page.</Callout>
      )}
      {ready && (
        <>
          <ol className="text-sm text-muted space-y-1.5 list-decimal pl-5">
            <li>The recorder opens the page below in a new tab (leave it empty to record in the tab you switch to).</li>
            <li>Do what the test is missing there, e.g. accept the cookie banner.</li>
            <li>Press <span className="font-medium text-ink">Stop</span> in the recorder. This page shows the new steps.</li>
          </ol>
          <Field label="Start page" hint="The page of the step before this place, when it has one.">
            <Input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://your-site.com/" invalid={!validUrl} />
          </Field>
          <p className="text-xs text-subtle flex items-start gap-1.5"><Info className="w-3.5 h-3.5 mt-px shrink-0" aria-hidden />Steps go into “{session.title}”. Recording uses the workspace the recorder is signed in to; it refuses a test of another one.</p>
        </>
      )}
      {error && <div role="alert" className="bg-danger-bg border border-danger-border text-danger-fg text-sm rounded-lg px-4 py-2">{error}</div>}
    </Shell>
  );
}

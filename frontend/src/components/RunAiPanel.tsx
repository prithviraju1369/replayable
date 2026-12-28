import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { ChevronDown, Loader2, MessageSquare, RefreshCw, Send, Sparkles, ThumbsDown, ThumbsUp } from 'lucide-react';
import { askRunAi, fetchRunAi, sendRunAiFeedback } from '../lib/api';
import { CATEGORY_LABEL, SUGGESTIONS, fixedInSettings, reasonText, requestSummary, type AiFailureSummary, type AiPassNote, type RunAiOverview } from '../lib/runAi';
import { useAuth } from '../context/AuthContext';
import { Badge, Button } from '../ui';

function Bullets({ title, items, tone }: { title: string; items: string[]; tone?: 'warning' }) {
  if (!items?.length) return null;
  return (
    <div>
      <div className="text-xs font-medium text-muted uppercase tracking-wide mb-1">{title}</div>
      <ul className={`list-disc ml-5 space-y-0.5 text-sm ${tone === 'warning' ? 'text-warning-fg' : 'text-ink'}`}>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  );
}

function Pass({ s }: { s: AiPassNote }) {
  return (
    <div className="space-y-3">
      <Bullets title="What this test covers" items={s.tested} />
      <Bullets title="Worth a look" items={s.notes} tone="warning" />
    </div>
  );
}

// Where the key and the budget are changed, said to the person who is reading: an owner or
// admin gets the link, a member is told whom to ask (members do not see that section).
function SettingsPointer({ canManage, action }: { canManage: boolean; action: string }) {
  return canManage
    ? <Link to="/settings" className="text-brand-600 hover:underline">{action} under Settings → AI</Link>
    : <span>Ask an owner or admin of this workspace: they can {action.charAt(0).toLowerCase() + action.slice(1)} under Settings → AI.</span>;
}

// The AI summary of a finished run and the chat about it. Shows nothing while the run is
// going. AI runs on the workspace's own Claude, OpenAI or Gemini key: without one it says who can add it.
// "Summarize with AI" and the chat about a run.
export function RunAiPanel({ runId, finished, status }: { runId: string; finished: boolean; status: string }) {
  const { canManage, viewOnly } = useAuth(); // a viewer reads what is there; the server refuses the rest
  const [data, setData] = useState<RunAiOverview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const pending = data?.summary?.status === 'queued' || data?.summary?.status === 'working';
  useEffect(() => {
    if (!finished) return;
    let live = true;
    const load = () => fetchRunAi(runId).then(d => { if (live) setData(d as RunAiOverview); }).catch(() => {});
    load();
    // The summary is written in the background, a moment after the run ends.
    const fast = setTimeout(load, 1500);
    const timer = pending ? setInterval(load, 2500) : null;
    return () => { live = false; clearTimeout(fast); if (timer) clearInterval(timer); };
  }, [runId, finished, pending]);
  useEffect(() => { if (data?.messages.length) { setChatOpen(true); endRef.current?.scrollIntoView({ block: 'nearest' }); } }, [data?.messages.length]);

  if (!finished || !data) return null;
  const { summary, available, messages } = data;
  // While a new analysis is being written the old one is not shown as current.
  const ready = summary?.status === 'ready' ? summary : null;
  const outcome: 'passed' | 'failed' = status === 'failed' ? 'failed' : 'passed';

  async function summarize(fresh = false) {
    setBusy(true); setError('');
    try { const r = await requestSummary(runId, fresh); setData(d => (d ? { ...d, summary: r.summary } : d)); }
    catch (e: any) { setError(e.message || 'Could not start the summary'); }
    finally { setBusy(false); }
  }
  async function ask(text: string) {
    const q = text.trim(); if (!q || asking) return;
    setAsking(true); setError(''); setChatOpen(true);
    try { const r = await askRunAi(runId, q); setData(d => (d ? { ...d, messages: r.messages as any } : d)); setQuestion(''); }
    catch (e: any) { setError(e.message || 'The question could not be answered'); }
    finally { setAsking(false); }
  }
  async function feedback(value: 1 | -1) {
    const next = summary?.feedback === value ? 0 : value;
    setData(d => (d && d.summary ? { ...d, summary: { ...d.summary, feedback: next || null } } : d));
    sendRunAiFeedback(runId, next as 1 | -1 | 0).catch(() => {});
  }

  if (!available && !ready) {
    return (
      <div className="bg-card border border-line rounded-lg px-4 py-2.5 text-sm text-muted flex flex-wrap items-center gap-2 no-print">
        <Sparkles className="w-4 h-4 text-brand-600" aria-hidden />
        <span>AI summaries of a run use your workspace's own Claude, OpenAI or Gemini key, and none is saved yet.</span>
        <SettingsPointer canManage={canManage} action="Add the key" />
      </div>
    );
  }

  const failure = ready?.outcome === 'failed' ? (ready.summary as AiFailureSummary) : null;
  const pass = ready && ready.outcome !== 'failed' ? (ready.summary as AiPassNote) : null;
  // One line of the summary is always shown; the rest opens on demand.
  const lead = failure ? failure.whatHappened : pass?.tested?.length ? `Covers ${pass.tested.slice(0, 3).join('; ')}${pass.tested.length > 3 ? '…' : ''}` : null;
  const showChat = chatOpen || messages.length > 0;

  return (
    <div className="bg-card border border-line rounded-lg shadow-sm overflow-hidden">
      <div className="flex flex-wrap sm:flex-nowrap items-start gap-3 px-4 py-3">
        <span className="mt-0.5 grid place-items-center w-7 h-7 rounded-md bg-brand-50 text-brand-600 ring-1 ring-brand-100 shrink-0" aria-hidden><Sparkles className="w-3.5 h-3.5" /></span>
        <div className="min-w-0 flex-1 basis-[calc(100%-2.5rem)] sm:basis-auto">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-semibold text-ink">{ready ? ready.headline : 'AI summary'}</span>
            {failure && <Badge tone={failure.category === 'unknown' ? 'neutral' : 'danger'}>{CATEGORY_LABEL[failure.category] || failure.category}</Badge>}
            {failure && <span className="text-xs text-subtle" title="How sure the analysis is, from what the run recorded">{failure.confidence === 'high' ? 'High' : failure.confidence === 'medium' ? 'Medium' : 'Low'} confidence</span>}
          </div>
          {ready && lead && <p className={`mt-0.5 text-sm text-muted ${expanded ? '' : 'line-clamp-1'}`}>{lead}</p>}
          {pending && <div className="mt-0.5 text-sm text-muted flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Writing the summary…</div>}
          {!summary && <p className="mt-0.5 text-sm text-muted">{viewOnly ? 'No summary was written for this run.' : outcome === 'failed' ? 'Get a short explanation of why this run failed and what to do.' : 'Get a short note of what this run checked.'}</p>}
          {summary && (summary.status === 'failed' || summary.status === 'skipped') && (
            <p className="mt-0.5 text-sm text-muted">{reasonText(summary.reason)}{fixedInSettings(summary.reason) ? <> <SettingsPointer canManage={canManage} action="Change this" /></> : null}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1 shrink-0 no-print pl-10 sm:pl-0">
          {!summary && !viewOnly && <Button size="sm" onClick={() => summarize()} disabled={busy}>{busy ? 'Starting…' : 'Summarize with AI'}</Button>}
          {summary && (summary.status === 'failed' || summary.status === 'skipped') && available && !viewOnly && <Button size="sm" variant="secondary" onClick={() => summarize()} disabled={busy}>Try again</Button>}
          {ready && !viewOnly && (
            <>
              <button onClick={() => feedback(1)} aria-label="This summary was useful" title="Useful" className={`p-1.5 rounded hover:bg-raised ${summary?.feedback === 1 ? 'text-success-fg' : 'text-subtle'}`}><ThumbsUp className="w-3.5 h-3.5" /></button>
              <button onClick={() => feedback(-1)} aria-label="This summary was wrong or not useful" title="Wrong or not useful" className={`p-1.5 rounded hover:bg-raised ${summary?.feedback === -1 ? 'text-danger-fg' : 'text-subtle'}`}><ThumbsDown className="w-3.5 h-3.5" /></button>
            </>
          )}
          {available && (!viewOnly || messages.length > 0) && (
            <Button size="sm" variant={showChat ? 'secondary' : 'ghost'} onClick={() => setChatOpen(o => !o || messages.length > 0)} aria-expanded={showChat}><MessageSquare className="w-3.5 h-3.5" /> Ask about this run</Button>
          )}
          {ready && (
            <button onClick={() => setExpanded(e => !e)} aria-expanded={expanded} className="inline-flex items-center gap-0.5 h-7 px-2 rounded-md text-xs font-medium text-muted hover:text-ink hover:bg-raised">
              {expanded ? 'Less' : 'More'} <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>
      </div>

      {ready && expanded && (
        <div className="px-4 pb-4 sm:pl-14 space-y-3 qa-fade-up">
          {failure ? (
            <>
              {failure.failedStep != null && <div className="text-xs text-muted">First failed at step {failure.failedStep}</div>}
              {failure.likelyCause && <div><div className="text-xs font-medium text-muted uppercase tracking-wide mb-1">Likely cause</div><p className="text-sm text-ink">{failure.likelyCause}</p></div>}
              <div className="grid gap-3 md:grid-cols-2">
                <Bullets title="What the run shows" items={failure.evidence} />
                <Bullets title="What to do next" items={failure.nextSteps} />
              </div>
            </>
          ) : pass ? <Pass s={pass} /> : null}
          {ready.reused_from && (
            <p className="text-xs text-muted">This run failed the same way as <Link to={`/runs/${ready.reused_from}/results`} className="text-brand-600 hover:underline">an earlier run of this test</Link>, so its analysis is shown here.</p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-1">
            <p className="text-xs text-subtle">Written by AI from what this run recorded. Check it against the steps before acting on it.</p>
            {/* The way out of a wrong explanation: the model is asked again for THIS run,
                nothing is reused, and the new analysis replaces this one. */}
            {available && !viewOnly && (
              <button onClick={() => summarize(true)} disabled={busy} title="Asks the model again for this run. Nothing is reused, and the new analysis replaces this one." className="no-print inline-flex items-center gap-1 text-xs text-brand-600 hover:underline disabled:opacity-50">
                <RefreshCw className="w-3 h-3" /> {busy ? 'Starting…' : summary?.feedback === -1 ? 'Not right? Write a new analysis' : 'Write a new analysis'}
              </button>
            )}
          </div>
        </div>
      )}
      {error && !(available && showChat) && <div className="px-4 pb-3 text-xs text-danger-fg">{error}</div>}

      {available && showChat && (
        <div className="border-t border-line px-4 py-3 bg-raised/40 no-print">
          {messages.length > 0 && (
            <div className="space-y-2 mb-3 max-h-80 overflow-y-auto">
              {messages.map(m => (
                <div key={m.id} className={m.role === 'user' ? 'flex justify-end' : 'flex'}>
                  <div className={`max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap ${m.role === 'user' ? 'bg-brand-50 text-ink' : 'bg-card border border-line text-ink'}`}>
                    {m.role === 'user' && m.author && <div className="text-[11px] text-muted mb-0.5">{m.author}</div>}
                    {m.content}
                  </div>
                </div>
              ))}
              {asking && <div className="text-sm text-muted flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Looking at the run…</div>}
              <div ref={endRef} />
            </div>
          )}
          {messages.length === 0 && !asking && (
            <div className="flex flex-wrap gap-2 mb-3">
              {SUGGESTIONS[outcome].map(q => <button key={q} onClick={() => ask(q)} className="text-xs px-2.5 py-1 rounded-full border border-line bg-card text-ink hover:bg-brand-50">{q}</button>)}
            </div>
          )}
          {messages.length === 0 && asking && <div className="text-sm text-muted flex items-center gap-2 mb-3"><Loader2 className="w-4 h-4 animate-spin" /> Looking at the run…</div>}
          {!viewOnly && <form onSubmit={e => { e.preventDefault(); ask(question); }} className="flex gap-2">
            <input value={question} onChange={e => setQuestion(e.target.value)} maxLength={1000} aria-label="Question about this run" placeholder="Ask in your own words, or name a step or an address: what did step 4 send to /api/login?" className="flex-1 min-w-0 h-9 px-3 rounded-md border border-line-strong bg-card text-sm text-ink placeholder:text-subtle focus:outline-none focus:border-brand-500 focus:ring-[3px] focus:ring-brand-glow" />
            <Button type="submit" size="sm" className="h-9" disabled={asking || !question.trim()}><Send className="w-3.5 h-3.5" /> Ask</Button>
          </form>}
          {error && <div className="text-xs text-danger-fg mt-2">{error}</div>}
        </div>
      )}
    </div>
  );
}

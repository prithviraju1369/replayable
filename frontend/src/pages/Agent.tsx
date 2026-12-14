// "Create a test with AI": describe what to test in words, and the AI assistant does it in a real
// browser on this computer, recording each step as a normal Replayable test. It runs in the
// desktop app (the browser must be on the person's own machine and network); on the web
// this page explains that. Four rules of this screen:
//   1. what the AI assistant is doing, and why, is always visible;
//   2. the person can step in at any moment (stop, tell it something, continue, undo or
//      fix a step, send a checklist item back, take control of a cloud browser);
//   3. nothing is saved unseen: every recorded step is listed and can be left out;
//   4. a run outlives the page: reload and it is still here.
import { CloudAddressNote } from '../components/CloudAddressNote';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Sparkles, Square, Send, Plus, X, Undo2, MousePointerClick, Crosshair, Loader2, Play, RotateCw, CheckCircle2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { apiFetch, fetchProjects, fetchSession, deleteSession } from '../lib/api';
import { desktop, useDesktopStatus, type AgentBridge, type AgentCommand, type AgentEvent, type AgentShot, type AgentRunSnapshot } from '../lib/desktop';
import { createCloudAgent } from '../lib/agentCloud';
import { loopbackSource, useLiveStream } from '../lib/agentLive';
import { AgentLiveView, type LivePointer } from '../components/AgentLiveView';
import { AgentStepList, ShotDialog } from '../components/AgentStepList';
import { AgentTakeControl } from '../components/AgentTakeControl';
import { findRedundant, excludedSteps, replayVerdict, REDUNDANT_TEXT } from '../lib/agentReview';
import { applyEvent, emptyRun, describeIntent, describeRecorded, PHASE_LABEL, type AgentRunState, type Phase, type RecordedStep } from '../lib/agentRun';
import { stepLabel } from '../lib/stepLabels';
import { isVariableName, VARIABLE_NAME_HELP } from '../lib/agentRules';
import { AgentChecklist } from '../components/AgentChecklist';      // [agent-guide]
import { useAuth } from '../context/AuthContext';
import { useConfirm } from '../ui/confirm';
import { DESKTOP_DOWNLOAD_URL } from '../lib/links';
import { Page, PageHeader, Section, Callout, Badge, Button, IconButton, Input, Select, Textarea, Field, Segmented, EmptyState, usePageTitle, type Tone } from '../ui';
import { Duration } from '../ui/format';

// Read from the browser itself: a desktop app old enough to need this message reports no platform.
const ON_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent || '');
const PHASE_TONE: Record<Phase, Tone> = { starting: 'info', working: 'info', paused: 'warning', review: 'brand', saving: 'info', saved: 'success', discarded: 'neutral', error: 'danger' };
const ENDED: Record<string, string> = { done: 'The AI assistant finished what you asked.', stopped: 'You stopped the run.', step_limit: 'The AI assistant used all the turns a run may take.', time: 'The run reached its time limit.' };

type Action = { type: 'reset'; state?: AgentRunState } | { type: 'event'; event: AgentEvent; at: number };
const reducer = (s: AgentRunState, a: Action): AgentRunState => (a.type === 'reset' ? a.state || emptyRun() : applyEvent(s, a.event, a.at));

// A desktop app too old for this: the two
// things that are needed, in order, each with its one way forward.
function NotHere({ outdated }: { outdated: boolean }) {
  const { canManage } = useAuth();
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  useEffect(() => { apiFetch<{ byok: boolean }>('/orgs/current/settings/agent').then(r => setHasKey(r.byok)).catch(() => {}); }, []);
  const link = 'font-medium text-brand-700 hover:underline';
  return (
    <Page width="narrow">
      <PageHeader title="Create a test with AI" meta="Describe what to test in plain words. The AI assistant does it in a real browser and records each step as a normal test." />
      {outdated ? (
        <Callout tone="info" title="Update the desktop app to use this">
          <p>{ON_WINDOWS ? 'Your desktop app is an older version. On Windows it does not update itself yet: download the current version and install it over this one. Your sign-in and schedules are kept.' : 'Your desktop app is an older version. Quit it from its menu bar icon and open it again: it updates itself when a newer version has been downloaded. If it still says this, download the current version.'}</p>
          <p className="mt-2"><a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={link}>Download the current version</a></p>
        </Callout>
      ) : (
        <Callout tone="info" title={hasKey ? 'One thing left to do' : 'Two things to do first'}>
          <ol className="list-decimal pl-5 space-y-2">
            <li>
              <b>Add your own Claude, OpenAI or Gemini key</b> {hasKey ? <Badge tone="success">Done</Badge> : null}{' '}
              {hasKey ? 'Your workspace has one.' : canManage
                ? <>in <Link to="/settings#ai" className={link}>Settings → AI assistant</Link>. The AI assistant runs on your workspace’s own Claude, OpenAI or Gemini key: you pay Anthropic, OpenAI or Google for what a run uses.</>
                : <>Ask an owner or admin of this workspace to add it under Settings → AI assistant. The AI assistant runs on your workspace’s own Claude, OpenAI or Gemini key: you pay Anthropic, OpenAI or Google for what a run uses.</>}
            </li>
            <li>
              <b>Run it on your computer with the desktop app</b>, a small free program that opens the browser the AI assistant works in, so it can reach every site you can, also ones only your company can open.{' '}
              <a href={DESKTOP_DOWNLOAD_URL} target="_blank" rel="noreferrer" className={link}>Download the desktop app</a>, sign in, and open this page there. Already installed? <a href="replayable://open" className={link}>Open the desktop app</a>.
            </li>
          </ol>
        </Callout>
      )}
      <Section className="mt-4" title="How it works">
        <ol className="list-decimal pl-5 space-y-1.5 text-sm text-muted">
          <li>You write what to test in plain words: “Sign in, add a backpack to the cart, check it is in the cart.”</li>
          <li>The AI assistant opens a browser, works through it step by step, and shows you each step and why.</li>
          <li>You can stop it or tell it something at any moment. When it finishes you choose which steps to keep.</li>
          <li>It is saved as an ordinary test: run it, schedule it and edit it like one you recorded yourself.</li>
        </ol>
      </Section>
    </Page>
  );
}

// A run that ended in an error after it had recorded steps: they are in a test in the project already (the
// run fills it as it works, so a crash loses nothing). The person is asked what to do with it, instead of
// finding a half test in the project later (third look of 2026-12-07). The answer is remembered in this
// browser, so a reload does not ask again; a test that is gone (deleted here or in the project) says so.
const KEPT_KEY = (id: string) => `replayable.agent.kept.${id}`;
function KeepOrDelete({ sessionId, steps }: { sessionId: string; steps: number }) {
  const [answer, setAnswer] = useState<'ask' | 'kept' | 'deleted' | null>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const count = `${steps} recorded ${steps === 1 ? 'step' : 'steps'}`;
  useEffect(() => {
    let kept = false; try { kept = window.localStorage.getItem(KEPT_KEY(sessionId)) === '1'; } catch { /* asked again */ }
    fetchSession(sessionId).then(() => setAnswer(kept ? 'kept' : 'ask')).catch(() => setAnswer('deleted'));
  }, [sessionId]);
  function keep() { try { window.localStorage.setItem(KEPT_KEY(sessionId), '1'); } catch { /* asked again after a reload */ } setAnswer('kept'); }
  async function remove() {
    setBusy(true); setRefused(null);
    try { await deleteSession(sessionId); setAnswer('deleted'); }
    catch (e: any) { setRefused(e?.message || 'The test could not be deleted.'); }
    finally { setBusy(false); }
  }
  if (answer == null) return null;
  if (answer === 'kept') return <Callout tone="success" title={`The ${count} ${steps === 1 ? 'is' : 'are'} kept as a test`}><Link to={`/tests/${sessionId}`} className="font-medium text-brand-700 hover:underline">Open the test</Link>: you can add steps to it, run it or delete it there.</Callout>;
  if (answer === 'deleted') return <Callout tone="info" title="Nothing was kept">The steps recorded before the run stopped are deleted. No test was left in the project.</Callout>;
  return (
    <div data-testid="agent-keep-or-delete">
      <Callout tone="warning" title={`Keep the ${count} as a test?`}>
        <p>The AI assistant recorded {steps === 1 ? 'it' : 'them'} before the run stopped. Kept, {steps === 1 ? 'it is' : 'they are'} an ordinary test in the project that you can finish by hand. Deleted, nothing of this run is left.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" disabled={busy} onClick={keep}>Keep as a test</Button>
          <Button size="sm" variant="secondary" disabled={busy} onClick={remove}>{busy ? 'Deleting…' : `Delete the ${steps === 1 ? 'step' : 'steps'}`}</Button>
        </div>
        {refused && <p role="alert" className="mt-2 text-xs text-danger-fg">{refused}</p>}
      </Callout>
    </div>
  );
}

interface Pair { name: string; value: string }

// "Start after a test" (the server's services/agentStartAfterService.js): a test the project already
// has runs first in the assistant's browser, and the assistant goes on from the page it ends on.
interface StartTest { id: string; title: string; helper: boolean; steps: number; endsAt: string | null }
interface StartOptions { tests: StartTest[]; suggestion: { sessionId: string | null; why: string } | null; notAsked: string | null }
const startOptions = (body: { projectId: string; instruction?: string; targetUrl?: string; suggest?: boolean }) =>
  apiFetch<StartOptions>('/agent/start-after/options', { method: 'POST', body: JSON.stringify(body) });
// The desktop app that runs a test first (older ones would start on a blank page).
const START_AFTER_APP = '1.1.45';
const atLeast = (version: string | null | undefined, min: string) => {
  const a = String(version || '').split('.').map(Number), b = min.split('.').map(Number);
  for (let i = 0; i < 3; i++) { if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); }
  return !!version;
};
const pagePath = (url: string | null) => { try { const u = new URL(String(url)); return `${u.host}${u.pathname === '/' ? '' : u.pathname}`; } catch { return null; } };

// What a model costs next to the others, said beside its name on the form.
const MODEL_NOTE: Record<string, string> = { 'claude-opus-5-5': ' (about twice the cost)', 'gpt-6.2-astra': ' (about three times the cost, slower)' };

function StartForm({ agent, remote, inApp, onStarted }: { agent: AgentBridge; remote: boolean; inApp: boolean; onStarted: () => void }) {
  const { canManage } = useAuth();
  const [projects, setProjects] = useState<{ id: string; name: string; base_url?: string | null }[]>([]);
  const [projectId, setProjectId] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [instruction, setInstruction] = useState('');
  const [pairs, setPairs] = useState<Pair[]>([]);
  const [busy, setBusy] = useState(false);
  // Where the run starts: 'recommend' (Replayable names a test when Start is pressed, the person
  // confirms), 'address', or the id of a test of the project that runs first.
  const desktopStatus = useDesktopStatus();
  const canStartAfter = remote || atLeast(desktopStatus?.version, START_AFTER_APP);
  const [tests, setTests] = useState<StartTest[]>([]);
  const [startAt, setStartAt] = useState<string>('address');
  const [advice, setAdvice] = useState<{ sessionId: string | null; why: string; notAsked: string | null } | null>(null);
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    setTests([]); setAdvice(null); setStartAt('address');
    // An address is where a run starts unless the person chooses a test.
    startOptions({ projectId }).then(r => { if (live) setTests(r.tests); }).catch(() => {});
    return () => { live = false; };
  }, [projectId, canStartAfter]);
  const startTest = tests.find(t => t.id === startAt) || null;
  // Has the WORKSPACE saved its own OpenAI key (`byok`)? Asked before Start can be pressed: the AI
  // assistant runs on the workspace's own key and on no other, and learning that only after pressing
  // Start wastes the instruction a person just wrote. Never `aiAvailable`: that is also true where the
  // server has a key in its environment (local development), and the page then started a run and ended
  // on "OpenAI refused the API key" for a key the person never added (third look of 2026-12-07).
  // null = not known yet (Start still checks).
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  // The models this workspace's keys allow, and the one this person chose last (remembered on
  // the server; a run keeps the model it started with).
  const [models, setModels] = useState<{ id: string; provider: string; label?: string }[]>([]);
  const [model, setModel] = useState('');

  async function chooseModel(id: string) {
    const before = model;
    setModel(id);
    try { await apiFetch('/orgs/current/settings/agent/model', { method: 'PUT', body: JSON.stringify({ model: id }) }); }
    catch (err: any) { setModel(before); toast.error(err.message || 'Could not choose that model'); }
  }

  useEffect(() => {
    fetchProjects().then(r => { setProjects(r.projects); if (r.projects[0]) { setProjectId(r.projects[0].id); setTargetUrl(u => u || r.projects[0].base_url || ''); } }).catch(() => {});
    apiFetch<{ byok: boolean; models?: { id: string; provider: string; label?: string }[]; myModel?: string | null }>('/orgs/current/settings/agent').then(r => { setHasKey(r.byok); setModels(r.models || []); setModel(r.myModel || ''); }).catch(() => {});
  }, []);

  const badName = pairs.find(p => p.name && !isVariableName(p.name));
  const unused = pairs.filter(p => p.name && isVariableName(p.name) && !instruction.includes(`{{${p.name}}}`));

  async function start(e: React.FormEvent) {
    e.preventDefault();
    if (badName) return;
    setBusy(true);
    // Replayable names the test to start after; nothing starts until the person has seen it and
    // pressed Start again (with that test, another, or the address).
    if (startAt === 'recommend') {
      try {
        const r = await startOptions({ projectId, instruction: instruction.trim(), targetUrl: targetUrl.trim(), suggest: true });
        setTests(r.tests);
        const found = r.suggestion?.sessionId && r.tests.some(t => t.id === r.suggestion!.sessionId) ? r.suggestion.sessionId : null;
        setAdvice({ sessionId: found, why: r.suggestion?.why || '', notAsked: r.notAsked });
        setStartAt(found || 'address');
      } catch (err: any) { setAdvice({ sessionId: null, why: '', notAsked: 'FAILED' }); setStartAt('address'); toast.error(err.message || 'Could not ask for a recommendation'); }
      setBusy(false);
      return;
    }
    const variables = Object.fromEntries(pairs.filter(p => p.name && p.value).map(p => [p.name, p.value]));
    const r = await agent.start(startTest ? { instruction: instruction.trim(), projectId, variables, startAfter: startTest.id } : { instruction: instruction.trim(), targetUrl: targetUrl.trim(), projectId, variables });
    setBusy(false);
    if (!r.ok) { toast.error(r.error || 'Could not start'); return; }
    onStarted();
  }

  if (projects.length === 0) {
    return <EmptyState icon={<Sparkles className="w-6 h-6" />} title="Create a project first" hint="A test the AI assistant creates is saved into a project." action={<Link to="/projects?new=1" className="text-sm font-medium text-brand-700 hover:underline">Go to projects</Link>} />;
  }
  const noKey = hasKey === false;
  const startWhy = busy || noKey ? null
    : !projectId ? 'Choose the project to save the test in first.'
    : startAt === 'address' && !targetUrl.trim() && !instruction.trim() ? 'To start, type the address to start at and an instruction: what to do and what to check.'
    : startAt === 'address' && !targetUrl.trim() ? (advice ? 'Type the address to start at, or choose a test to start after.' : 'To start, type the address to start at, such as https://your-site.example/login.')
    : !instruction.trim() ? 'To start, type an instruction: what to do and what to check.'
    : badName ? 'Correct the name of the private value first.' : null;
  return (
    <form onSubmit={start} className="space-y-4">
      <Section title="What should the AI assistant test?">
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Save the test in"><Select value={projectId} onChange={e => { setProjectId(e.target.value); const p = projects.find(x => x.id === e.target.value); if (p?.base_url && !targetUrl) setTargetUrl(p.base_url); }}>{projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            {tests.length > 0 && canStartAfter ? (
              <Field label="Where it starts" hint={startAt === 'recommend' ? 'Replayable names the test of this project to run first, and why. Nothing starts until you have seen it: you confirm it, choose another, or start at an address.' : startAt === 'address' ? 'Or start after a test this project already has, for example one that signs in: choose it here.' : undefined}>
                <Select value={startAt} onChange={e => { setStartAt(e.target.value); if (e.target.value === 'recommend') setAdvice(null); }} disabled={busy} data-testid="agent-start-at" aria-label="Where it starts">
                  <option value="address">At an address</option>
                  <option value="recommend">After the test Replayable recommends</option>
                  <optgroup label="After a test of this project">
                    {tests.map(t => <option key={t.id} value={t.id}>After “{t.title.length > 70 ? `${t.title.slice(0, 70)}…` : t.title}”{t.helper ? ' (helper)' : ''}</option>)}
                  </optgroup>
                </Select>
              </Field>
            ) : (
              <Field label="Start at this address"><Input type="url" required value={targetUrl} onChange={e => setTargetUrl(e.target.value)} placeholder="https://your-site.example/login" /></Field>
            )}
          </div>
          {tests.length > 0 && canStartAfter && startAt === 'address' && (
            <Field label="Start at this address"><Input type="url" required value={targetUrl} onChange={e => setTargetUrl(e.target.value)} placeholder="https://your-site.example/login" /></Field>
          )}
          {tests.length > 0 && !canStartAfter && (
            <p className="text-xs text-muted" data-testid="agent-start-after-update">To start after a test this project already has (for example one that signs in), update the desktop app to {START_AFTER_APP} or later.</p>
          )}
          {advice && (advice.sessionId ? startAt === advice.sessionId : startAt === 'address') && (
            <Callout tone={advice.sessionId || !advice.notAsked ? 'info' : 'warning'} title={advice.sessionId ? `Replayable recommends starting after “${tests.find(t => t.id === advice.sessionId)?.title || 'a test'}”` : advice.notAsked ? 'Replayable could not recommend a test' : 'Replayable recommends starting at an address: no test is needed first'}>
              <span data-testid="agent-start-advice">
                {advice.why || (advice.notAsked === 'LLM_NOT_CONFIGURED' ? 'No AI key is saved for this workspace.' : advice.notAsked === 'BUDGET_REACHED' ? 'This month’s AI token budget is used up.' : advice.sessionId ? '' : 'The AI could not be asked just now.')}
                {' '}{advice.sessionId ? 'Press the button below to start after it, or choose another start above.' : advice.notAsked ? 'Choose a test above yourself, or type the address to start at.' : 'Type the address to start at below. To start after a test anyway, choose it above.'}
              </span>
            </Callout>
          )}
          {startTest && (
            <p className="text-xs text-muted" data-testid="agent-start-after-says">
              “{startTest.title}” runs first in the AI assistant’s browser ({startTest.steps} {startTest.steps === 1 ? 'step' : 'steps'}{pagePath(startTest.endsAt) ? `, ends on ${pagePath(startTest.endsAt)}` : ''}). The new test keeps it as one step, “Run the steps of {startTest.title}”, and records only what comes after it.
            </p>
          )}
          {models.length > 1 && (
            <Field label="AI model" hint="Starts on the workspace default (Settings → AI). Your choice is remembered for your next runs; a run keeps the model it started with.">
              <Select value={model} onChange={e => chooseModel(e.target.value)} disabled={busy} data-testid="agent-model">
                {models.map(m => <option key={m.id} value={m.id}>{(m.label || m.id) + (MODEL_NOTE[m.id] || '')}</option>)}
              </Select>
            </Field>
          )}
          <Field label="Instruction" hint="Say what to do and what to check, in the order it should happen.">
            <Textarea rows={5} required maxLength={4000} value={instruction} onChange={e => setInstruction(e.target.value)} placeholder={'Sign in with {{LOGIN_EMAIL}} and {{LOGIN_PASSWORD}}. Add the first product to the cart, open the cart and check that the product is listed there.'} />
          </Field>
        </div>
      </Section>

      <Section title="Sign-in details and other private values" description="Give each a name and use the name in the instruction, like {{LOGIN_PASSWORD}}. The AI assistant types the real value into the page; the AI model is told only the name, and the saved test keeps the value encrypted. One limit: the model sees pictures of the page, so a value typed into an ordinary box (a user name) is visible to it there. A password box hides what is typed."
        actions={<Button variant="secondary" size="sm" onClick={() => setPairs([...pairs, { name: pairs.length === 0 ? 'LOGIN_EMAIL' : pairs.length === 1 ? 'LOGIN_PASSWORD' : '', value: '' }])}><Plus className="w-3.5 h-3.5" /> Add a value</Button>}>
        {pairs.length === 0 ? <p className="text-sm text-subtle">None. Add one if the site needs a login, a card number or a code.</p> : (
          <div className="space-y-2">
            {pairs.map((p, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2">
                <div className="w-56 max-w-full"><Input value={p.name} aria-label={`Name of value ${i + 1}`} placeholder="NAME" invalid={!!p.name && !isVariableName(p.name)} onChange={e => setPairs(pairs.map((x, j) => (j === i ? { ...x, name: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') } : x)))} className="font-mono" /></div>
                <div className="flex-1 min-w-[12rem]"><Input type={/PASS|SECRET|CARD|CVV|CODE|TOKEN|PIN/.test(p.name) ? 'password' : 'text'} autoComplete="off" value={p.value} aria-label={`Value of ${p.name || `value ${i + 1}`}`} placeholder="Value" onChange={e => setPairs(pairs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} /></div>
                <IconButton label="Remove this value" onClick={() => setPairs(pairs.filter((_, j) => j !== i))}><X className="w-4 h-4" /></IconButton>
              </div>
            ))}
            {badName && <p className="text-xs text-danger-fg">For a name, {VARIABLE_NAME_HELP}.</p>}
            {unused.length > 0 && <p className="text-xs text-warning-fg">Not mentioned in the instruction yet: {unused.map(p => `{{${p.name}}}`).join(', ')}. The AI assistant only uses a value when the instruction names it.</p>}
          </div>
        )}
      </Section>

      {/* Why Start is grey, in sight: what to type first (the second review of 2026-12-06, section 4). */}
      {startWhy && <p id="agent-start-why" className="text-xs text-muted" data-testid="agent-start-why">{startWhy}</p>}
      {/* No key of the workspace's own: Start stays grey and says where to add it (third look of 2026-12-07). */}
      {noKey && (
        <p id="agent-start-why" className="text-sm text-warning-fg" data-testid="agent-no-key">
          {canManage
            ? <><Link to="/settings#ai" className="font-medium underline hover:no-underline">Add a Claude, OpenAI or Gemini key first</Link> under Settings → AI assistant.</>
            : <>Add a Claude, OpenAI or Gemini key first: ask an owner or admin of this workspace to add it under Settings → AI assistant.</>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={busy || noKey || !!startWhy} aria-describedby={startWhy || noKey ? 'agent-start-why' : undefined}><Sparkles className="w-4 h-4" /> {busy ? (startAt === 'recommend' ? 'Looking for a test to start after…' : remote ? 'Starting…' : 'Preparing the browser…') : startAt === 'recommend' ? 'Find the test to start after' : startTest ? `Start after “${startTest.title.length > 30 ? `${startTest.title.slice(0, 30)}…` : startTest.title}”` : 'Start'}</Button>
        <p className="text-xs text-subtle">
          {remote ? 'The AI assistant works in a browser in our cloud and you watch it here. It cannot reach a site that only your company’s network can open: use the desktop app for those.' : inApp ? 'The AI assistant works in a browser on this computer and you watch it here.' : 'A browser window opens on this computer.'} Nothing is saved until you review the steps.{' '}
          {/* The one sentence about cost on this page. */}
          The AI assistant runs on your workspace’s own Claude, OpenAI or Gemini key: you pay Anthropic, OpenAI or Google for what a run uses.
        </p>
      </div>
    </form>
  );
}

// A refusal as the person reads it. A desktop app from before a command says "Unknown command".
const refusalText = (error: string | undefined) => (/^unknown command$/i.test(error || '') ? 'This desktop app does not do that yet: update it to use it.' : error || 'The AI assistant did not take that');

function RunView({ agent, remote, inApp, meta, state, shot, active, onClear }: { agent: AgentBridge; remote: boolean; inApp: boolean; meta: AgentRunSnapshot; state: AgentRunState; shot: AgentShot | null; active: boolean; onClear: () => void }) {
  const confirm = useConfirm();
  const [tab, setTab] = useState<'activity' | 'steps'>('activity');
  const [note, setNote] = useState('');
  // What is left out of the test: the steps the person unticked, plus the redundant ones
  // (lib/agentReview.ts) they have not ticked again.
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [retained, setRetained] = useState<Set<string>>(new Set());
  const [showCleaned, setShowCleaned] = useState(false);
  const [looking, setLooking] = useState<{ step: number; shot: AgentShot } | null>(null);
  const [picture, setPicture] = useState<{ title: string; src: string } | null>(null);
  const [why, setWhy] = useState<number | null>(null);
  // Stop was pressed and the run has not reached review yet: say so, the press must be seen.
  const [stopping, setStopping] = useState(false);
  // Refusals, said next to the control that asked.
  const [headRefused, setHeadRefused] = useState<string | null>(null);
  const [pauseRefused, setPauseRefused] = useState<string | null>(null);
  const [reviewRefused, setReviewRefused] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [taking, setTaking] = useState(false);
  const [showing, setShowing] = useState(false);       // "Show it": the next click on the picture points at the element
  const [continuing, setContinuing] = useState<string | null>(null);      // the note, while the form is open
  const [replayedWith, setReplayedWith] = useState<string | null>(null);  // which steps the replay ran with
  const endRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<HTMLDivElement>(null);
  const { phase } = state;
  const live = phase === 'working' || phase === 'paused' || phase === 'starting';
  const turn = state.turns.length;
  const inControl = phase === 'paused' && state.pause?.kind === 'takeover';
  const rewinding = state.rewind?.status === 'rewinding';

  useEffect(() => { if (phase === 'review') setTab('steps'); }, [phase]);
  useEffect(() => { if (!live) setStopping(false); }, [live]);
  useEffect(() => { if (phase !== 'paused' || inControl) setShowing(false); }, [phase, inControl]);
  // Taking control (or "Show it") puts the picture in front of the person: on a phone it is below the checklist.
  useEffect(() => { if (inControl) setLooking(null); if (inControl || showing) viewRef.current?.scrollIntoView({ block: 'nearest' }); }, [inControl, showing]);
  useEffect(() => { if (live && tab === 'activity' && !looking) endRef.current?.scrollIntoView({ block: 'nearest' }); }, [state.turns.length, state.steps.length, live, tab, looking]);
  // The tab title says so while the AI assistant waits for a person.
  useEffect(() => {
    if (phase !== 'paused' && phase !== 'review') return;
    const prev = document.title; document.title = `(Needs you) ${prev}`;
    return () => { document.title = prev; };
  }, [phase]);

  // → the refusal, or null when the run took it.
  const ask = async (cmd: AgentCommand): Promise<string | null> => { const r = await agent.command(cmd); return r.ok ? null : refusalText(r.error); };
  const send = async (cmd: AgentCommand) => { const err = await ask(cmd); if (err) toast.error(err); return !err; };
  async function sendNote(e: React.FormEvent) {
    e.preventDefault();
    const text = note.trim(); if (!text) return;
    if (await send(phase === 'paused' ? { cmd: 'resume', note: text } : { cmd: 'note', text })) setNote('');
  }
  async function lookAt(step: number) {
    const r = await agent.shot(step);
    if (r.shot) setLooking({ step, shot: r.shot }); else toast('No picture was kept for that turn');
  }
  async function showPicture(step: RecordedStep, position: number, src: string | null) {
    if (src) { setPicture({ title: `After step ${position}: ${describeRecorded(step)}`, src }); return; }
    const r = step.turn != null ? await agent.shot(step.turn) : null;
    if (r?.shot) setPicture({ title: `The page at step ${position} (turn ${step.turn})`, src: r.shot.data_url }); else toast('No picture was kept for that step');
  }
  async function discard() {
    if (!(await confirm({ title: 'Discard this run?', message: 'None of the recorded steps will be saved.', confirmLabel: 'Discard', danger: true }))) return;
    await send({ cmd: 'reject' });
  }
  async function undoLast() {
    setUndoing(true); setHeadRefused(null);
    const err = await ask({ cmd: 'undo' });
    setUndoing(false); setHeadRefused(err);
    return err;
  }
  async function takeControl() {
    setTaking(true); setHeadRefused(null); setPauseRefused(null);
    const err = await ask({ cmd: 'takeover' });
    setTaking(false);
    if (err) { if (phase === 'paused') setPauseRefused(err); else setHeadRefused(err); }
  }
  async function showIt(x: number, y: number) {
    setPauseRefused(null);
    const err = await ask({ cmd: 'input', kind: 'click', x, y, show: true });
    if (err) setPauseRefused(err); else { setShowing(false); toast.success('Shown to the AI assistant'); }
  }

  // The review: redundant steps start unticked, the person decides.
  const redundant = useMemo(() => (phase === 'review' ? findRedundant(state.steps) : []), [phase, state.steps]);
  const redundantById = useMemo(() => new Map(redundant.map(r => [r.clientId, r])), [redundant]);
  const excluded = useMemo(() => (phase === 'review' ? excludedSteps(state.steps, unticked, retained, redundant) : new Set<string>()), [phase, state.steps, unticked, retained, redundant]);
  const cleaned = redundant.filter(r => excluded.has(r.clientId));
  function toggle(id: string) {
    const auto = redundantById.has(id);
    if (excluded.has(id)) {
      setUnticked(prev => { const n = new Set(prev); n.delete(id); return n; });
      if (auto) setRetained(prev => new Set(prev).add(id));
    } else if (auto && retained.has(id)) setRetained(prev => { const n = new Set(prev); n.delete(id); return n; });
    else setUnticked(prev => new Set(prev).add(id));
  }
  const kept = state.steps.filter(s => !excluded.has(s.clientId)).length;
  const exclusionKey = [...excluded].sort().join(',');
  const replay = state.replay || null;
  // Numbered as the list shows them (every recorded step), not among the kept ones only.
  const verdict = replay ? replayVerdict(state.steps, replay.results) : null;
  const replayStale = !!replay && replay.status !== 'running' && replayedWith != null && replayedWith !== exclusionKey;
  async function startReplay() {
    setReviewRefused(null);
    const err = await ask({ cmd: 'replay', exclude: [...excluded] });
    if (err) setReviewRefused(err); else setReplayedWith(exclusionKey);
  }
  async function continueRun(e: React.FormEvent) {
    e.preventDefault();
    setReviewRefused(null);
    const text = (continuing || '').trim();
    const err = await ask({ cmd: 'continue', ...(text ? { note: text } : {}) });
    if (err) setReviewRefused(err); else setContinuing(null);
  }
  // A refusal the run sent back as an event (it took the command, then could not do it),
  // said where the person asked.
  const late = state.refused || null;
  const lateFor = (...cmds: string[]) => (late && cmds.includes(late.cmd) ? late.message : null);
  const lateHead = lateFor('undo', 'stop', 'note', 'rewind', 'reopen') || (phase !== 'paused' ? lateFor('takeover') : null);
  const latePause = phase === 'paused' ? lateFor('takeover', 'resume') : null;
  const lateReview = lateFor('replay', 'continue', 'confirm', 'reject');
  const lateControl = lateFor('handback');
  const position = (id: string | null | undefined) => { const i = state.steps.findIndex(s => s.clientId === id); return i < 0 ? null : i + 1; };

  // The live view: a stream of the AI assistant's browser over the latest still picture, for as
  // long as that browser is open (the review included). Where there is none (an older
  // desktop app or runner, a stream that stopped) the still pictures show, as they always did.
  const source = useMemo(() => (agent.live ? agent.live(meta.id) : state.liveUrl ? loopbackSource(state.liveUrl) : null), [agent, meta.id, state.liveUrl]);
  const stream = useLiveStream(source, active && (live || phase === 'review'));
  const pointer: LivePointer | null = !active || !inApp ? null
    : inControl ? { mode: 'control', onPoint: (x, y) => { void ask({ cmd: 'input', kind: 'click', x, y }).then(err => err && toast.error(err)); } }
    : showing ? { mode: 'show', onPoint: (x, y) => { void showIt(x, y); } } : null;
  const canUndo = live && active && !rewinding && state.steps.length > 1;
  const canTake = inApp && live && active && !inControl && !rewinding && phase !== 'starting';

  return (
    <div className="space-y-4">
      <div className="bg-card border border-line rounded-md px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={stopping && live ? 'warning' : inControl ? 'brand' : PHASE_TONE[phase]} pill>{stopping && live ? 'Stopping' : inControl ? 'You’re in control' : PHASE_LABEL[phase]}</Badge>
              {live && state.stepLimit != null && <span className="text-sm text-muted tabular-nums">Turn {Math.max(1, turn)} of {state.stepLimit}</span>}
              <span className="text-sm text-muted tabular-nums">{state.steps.length} step{state.steps.length === 1 ? '' : 's'} recorded</span>
            </div>
            <p className="text-sm text-ink mt-1 break-words">{meta.instruction}</p>
            {meta.variableNames.length > 0 && <p className="text-xs text-subtle mt-0.5">Private values given: {meta.variableNames.map(n => `{{${n}}}`).join(', ')}</p>}
          </div>
          {live && active && (
            <div className="flex flex-wrap items-center gap-2">
              {canUndo && <Button variant="secondary" disabled={undoing} onClick={undoLast} title="Takes the last recorded step out of the test. The AI assistant is told and continues from the page as it is."><Undo2 className="w-3.5 h-3.5" /> {undoing ? 'Undoing…' : 'Undo last step'}</Button>}
              {canTake && phase !== 'paused' && <Button variant="secondary" disabled={taking} onClick={takeControl} title="Pause the AI assistant and click and type in its browser yourself. What you do is recorded as steps."><MousePointerClick className="w-3.5 h-3.5" /> {taking ? 'Taking control…' : 'Take control'}</Button>}
              <Button variant="secondary" disabled={stopping} onClick={async () => { setStopping(true); if (!(await send({ cmd: 'stop' }))) setStopping(false); }} title="The run ends now and goes to review. Nothing is saved yet."><Square className="w-3.5 h-3.5" /> {stopping ? 'Stopping…' : 'Stop'}</Button>
            </div>
          )}
        </div>
        {(headRefused || lateHead) && <p role="alert" className="mt-2 text-xs text-danger-fg">{headRefused || lateHead}</p>}
      </div>

      {state.notices.map((n, i) => <Callout key={i} tone="info">{n}</Callout>)}

      {state.rewind && (
        <div role="status" aria-live="polite">
          {state.rewind.status === 'rewinding' && (
            <Callout tone="info" title={`Putting the page back to before step ${state.rewind.position ?? ''}`.trim()}>
              <p className="flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" /> Replaying {state.rewind.kept != null ? `the ${state.rewind.kept} step${state.rewind.kept === 1 ? '' : 's'}` : 'the steps'} before it in a fresh browser. The AI assistant then redoes it from there.</p>
            </Callout>
          )}
          {state.rewind.status === 'rewound' && <Callout tone="success" title={`Back to before step ${state.rewind.position ?? ''}`.trim()}>The page is as it was then, and the step and the ones after it are out of the test. The AI assistant is redoing it with your note.</Callout>}
          {state.rewind.status === 'failed' && <Callout tone="danger" title="The page could not be put back">{(state.rewind.error || '').replace(/^the browser could not be put back:\s*/i, '').replace(/\s*the steps are as they were\.?$/i, '')} Nothing changed: the steps are as they were{phase === 'paused' ? ' and the AI assistant is waiting for you' : ''}.</Callout>}
        </div>
      )}

      {phase === 'paused' && state.pause && !inControl && (
        <Callout tone="warning" title={state.pause.kind === 'site_blocked' ? 'The site is blocking the automated browser' : state.pause.kind === 'check' ? 'A check is not true right now' : state.pause.kind === 'step_failed' ? 'A step did not work' : 'The AI assistant needs you'}>
          <p className="break-words">{state.pause.reason}</p>
          {state.pause.kind === 'site_blocked' && remote && <CloudAddressNote />}
          <p className="mt-1 text-xs">{inApp ? 'Tell the AI assistant what to do below, then continue. Or show it: point at the right element in the picture, or take control and click and type in its browser yourself. If it needs something only you have (a code sent to your phone), take control for that.' + (remote ? ' A pause nobody answers for 10 minutes ends the run.' : '') : 'You can fix it in the AI assistant’s browser window yourself (solve the captcha, close the pop-up), or tell the AI assistant what to do below, then continue.'}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => send({ cmd: 'resume', ...(note.trim() ? { note: note.trim() } : {}) }).then(ok => ok && setNote(''))}>Continue</Button>
            {inApp && active && <Button size="sm" variant="secondary" aria-pressed={showing} onClick={() => { setShowing(!showing); setPauseRefused(null); }}><Crosshair className="w-3.5 h-3.5" /> {showing ? 'Cancel showing' : 'Show it'}</Button>}
            {inApp && active && <Button size="sm" variant="secondary" disabled={taking} onClick={takeControl}><MousePointerClick className="w-3.5 h-3.5" /> {taking ? 'Taking control…' : 'Take control'}</Button>}
            <Button size="sm" variant="secondary" disabled={stopping} onClick={async () => { setStopping(true); if (!(await send({ cmd: 'stop' }))) setStopping(false); }}>{stopping ? 'Stopping…' : 'Stop and review'}</Button>
          </div>
          {showing && <p className="mt-2 text-xs font-medium">Click the right element in the picture of the browser. It is recorded as a step and the AI assistant is told it is the right one.</p>}
          {[...new Set([pauseRefused, latePause, state.inputError].filter(Boolean))].map(m => <p key={m} role="alert" className="mt-2 text-xs text-danger-fg">{m}</p>)}
        </Callout>
      )}
      {state.siteBlock && !(phase === 'paused' && state.pause?.kind === 'site_blocked') && (
        <Callout tone="info" title={state.siteBlock.kind === 'refused' ? `The site refused the automated browser${state.siteBlock.vendor ? ` (${state.siteBlock.vendor})` : ''}` : 'The site hid its page from the automated browser'}>
          <p>Steps on this site may not work {remote ? 'in the cloud' : 'here'} until its security team lets these runs in{remote ? ', or run it from the desktop app on your own connection' : ''}.</p>
          {remote && <CloudAddressNote />}
        </Callout>
      )}
      {phase === 'error' && <Callout tone="danger" title="The run stopped">{state.error}</Callout>}
      {/* What became of the steps it had recorded: asked when a test holds them, said when the run removed it. */}
      {phase === 'error' && state.sessionId && state.steps.length > 0 && <KeepOrDelete key={state.sessionId} sessionId={state.sessionId} steps={state.steps.length} />}
      {phase === 'error' && state.sessionId === null && state.steps.length > 0 && <Callout tone="info" title="Nothing was kept">The run stopped before the AI assistant had done anything on the page, so no test was left in the project.</Callout>}
      {phase === 'error' && state.sessionId === undefined && state.steps.length > 1 && <Callout tone="info">The steps recorded before that may have been kept as a test in the project. You can delete it there.</Callout>}
      {phase === 'saved' && state.result && (
        <Callout tone="success" title="Saved as a test">
          {state.result.saved_steps} step{state.result.saved_steps === 1 ? '' : 's'} saved{state.result.removed_steps > 0 && `, ${state.result.removed_steps} left out`}.
          <div className="mt-2 flex flex-wrap gap-2"><Link to={`/tests/${state.result.session_id}`} className="inline-flex items-center px-3 py-1.5 rounded-md text-sm font-medium bg-brand-600 text-white hover:bg-brand-hover">Open the test</Link><Button variant="secondary" size="sm" onClick={onClear}>Create another</Button></div>
        </Callout>
      )}
      {phase === 'discarded' && <Callout tone="info" title="Discarded">Nothing was saved. <button type="button" className="font-medium text-brand-700 hover:underline" onClick={onClear}>Create another</button></Callout>}
      {phase === 'review' && state.summary && (
        <Callout tone="info" title="Review what was recorded">
          {ENDED[state.summary.ended] || ''} {state.summary.step_count} turn{state.summary.step_count === 1 ? '' : 's'} in <Duration ms={state.summary.elapsed_ms} />. Untick any step you do not want in the test, then save.
          {redundant.length > 0 && (
            <p className="mt-1.5" data-testid="cleaned-line">
              {cleaned.length > 0 ? `Cleaned up ${cleaned.length} step${cleaned.length === 1 ? '' : 's'} the AI assistant redid` : `You kept the ${redundant.length} step${redundant.length === 1 ? '' : 's'} the AI assistant redid`}
              {' · '}<button type="button" className="font-medium text-brand-700 hover:underline" aria-expanded={showCleaned} onClick={() => setShowCleaned(!showCleaned)}>{showCleaned ? 'Hide' : 'Show'}</button>
            </p>
          )}
          {showCleaned && (
            <ul className="mt-1 space-y-1 border-l-2 border-line pl-2.5">
              {redundant.map(r => {
                const s = state.steps.find(x => x.clientId === r.clientId);
                if (!s) return null;
                const out = excluded.has(r.clientId);
                return (
                  <li key={r.clientId} className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                    <span className="min-w-0"><span className="tabular-nums text-subtle">{position(r.clientId)}.</span> {describeRecorded(s)} <span className="text-subtle">· {REDUNDANT_TEXT[r.reason]}{out ? '' : ' (kept)'}</span></span>
                    <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => toggle(r.clientId)}>{out ? 'Keep it' : 'Leave it out'}</button>
                  </li>
                );
              })}
            </ul>
          )}
          {replay && (
            <div className="mt-2" role="status" aria-live="polite" data-testid="replay-banner">
              {replay.status === 'running' && <p className="flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 shrink-0 motion-safe:animate-spin" aria-hidden="true" /> Replaying the kept steps in a fresh browser… {replay.passed + replay.failed}{replay.total != null ? ` of ${replay.total}` : ''} done</p>}
              {replay.status === 'done' && verdict?.passed && <p className="flex items-center gap-1.5 font-medium text-success-fg"><CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Replay passed: {replay.passed} step{replay.passed === 1 ? '' : 's'} worked in a fresh browser.</p>}
              {replay.status === 'done' && verdict && !verdict.passed && <p className="flex items-start gap-1.5 font-medium text-danger-fg"><XCircle className="w-4 h-4 mt-px shrink-0" aria-hidden="true" /> Replay failed at step {verdict.failedAt}. You can still save; fix or untick that step if it should not be in the test.</p>}
              {replay.status === 'cancelled' && <p className="text-muted">The replay was stopped.</p>}
              {replay.status === 'failed' && <p className="text-danger-fg">{/^the replay/i.test(replay.error || '') ? replay.error : `The replay could not run: ${replay.error}`}</p>}
              {replayStale && <p className="mt-0.5 text-xs text-muted">You changed which steps are kept since this replay.</p>}
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={kept === 0} onClick={() => send({ cmd: 'confirm', exclude: [...excluded] })}>Save {kept} step{kept === 1 ? '' : 's'} as a test</Button>
            {active && <Button size="sm" variant="secondary" disabled={replay?.status === 'running' || kept === 0} onClick={startReplay} title="Plays the kept steps in a fresh browser, as a saved test would run, and shows which work."><Play className="w-3.5 h-3.5" /> {replay?.status === 'running' ? 'Replaying…' : replay ? 'Replay again' : 'Replay before saving'}</Button>}
            {active && continuing == null && <Button size="sm" variant="secondary" onClick={() => setContinuing('')} title="The AI assistant goes on from here with the steps recorded so far."><RotateCw className="w-3.5 h-3.5" /> Continue the run</Button>}
            <Button size="sm" variant="secondary" onClick={discard}>Discard</Button>
          </div>
          {continuing != null && (
            <form onSubmit={continueRun} className="mt-2 flex flex-wrap items-center gap-2" data-testid="continue-form">
              <div className="flex-1 min-w-[12rem]"><Input autoFocus value={continuing} onChange={e => setContinuing(e.target.value)} maxLength={1000} placeholder="What the AI assistant should do next (optional)" aria-label="Note for the AI assistant when it continues" /></div>
              <Button type="submit" size="sm">Continue</Button>
              <Button size="sm" variant="ghost" onClick={() => setContinuing(null)}>Cancel</Button>
            </form>
          )}
          {(reviewRefused || lateReview) && <p role="alert" className="mt-2 text-xs text-danger-fg">{reviewRefused || lateReview}</p>}
        </Callout>
      )}

      {/* [agent-guide] the checklist: live while it works, and beside the recorded steps in the review */}
      <AgentChecklist items={state.checklist} review={!live} onReopen={live && active && !rewinding ? (item, reason) => ask({ cmd: 'reopen', item, ...(reason ? { reason } : {}) }) : null} />

      <div className="grid gap-4 xl:grid-cols-5">
        <Section className="xl:col-span-3" title={looking ? `The browser at turn ${looking.step}` : remote ? 'The AI assistant’s browser, in the cloud' : 'The AI assistant’s browser'} description={(looking?.shot || shot)?.url || undefined}
          actions={looking ? <Button variant="secondary" size="sm" onClick={() => setLooking(null)}>Back to live</Button> : undefined}>
          {looking && <img src={looking.shot.data_url} alt={`The page at turn ${looking.step}`} className="w-full h-auto rounded-sm border border-line" />}
          {/* Kept in the page while a past turn is looked at, so "Back to live" is at once. */}
          <div ref={viewRef} className={looking ? 'hidden' : undefined}>
            <AgentLiveView still={shot} stream={stream} caption={live && !inControl ? state.caption : null} pointer={pointer} waitingText={remote && state.phase === 'starting' ? 'Waiting for a computer in the cloud…' : 'Opening the browser…'} />
          </div>
          {/* Beside the picture it acts on, so the two are seen together (on a phone too). */}
          {inControl && active && inApp && (
            <AgentTakeControl inputError={state.inputError || lateControl || null}
              onInput={input => ask({ cmd: 'input', ...input })}
              onHandBack={note => ask({ cmd: 'handback', ...(note ? { note } : {}) })} />
          )}
          {!inApp && live && active && <p className="mt-2 text-xs text-subtle">The AI assistant’s browser is the window it opened on your screen: to do something in it yourself, click and type in that window while the AI assistant is waiting for you.</p>}
        </Section>

        <Section className="xl:col-span-2" title={<Segmented value={tab} onChange={setTab} options={[{ value: 'activity', label: 'Activity' }, { value: 'steps', label: `Recorded steps (${state.steps.length})` }]} />}>
          {tab === 'activity' ? (
            <div className="space-y-2 max-h-[34rem] overflow-y-auto pr-1">
              {state.startAfter && (
                <div className="border border-line rounded-md p-3 bg-raised" data-testid="agent-start-after">
                  <p className="text-sm font-medium text-ink">{state.startAfter.status === 'done' ? `Started after “${state.startAfter.title}”` : `Running “${state.startAfter.title}” first`}</p>
                  <p className="text-xs text-muted mt-1">
                    {state.startAfter.status === 'done'
                      ? `Its ${state.startAfter.steps} ${state.startAfter.steps === 1 ? 'step' : 'steps'} ran in this browser before the AI assistant began. The test keeps them as one step and records only what comes after.`
                      : `Step ${Math.min(state.startAfter.done + 1, state.startAfter.steps)} of ${state.startAfter.steps}. The AI assistant begins when it has finished.`}
                  </p>
                </div>
              )}
              {state.turns.length === 0 && !(state.startAfter && state.startAfter.status !== 'done') && <p className="text-sm text-subtle">The AI assistant is looking at the page…</p>}
              {state.turns.map(t => (
                <div key={t.step} className="border border-line rounded-md p-3">
                  <div className="flex items-start justify-between gap-2">
                    <button type="button" className="text-left text-sm font-medium text-ink hover:text-brand-700" onClick={() => lookAt(t.step)} title="Show the browser as it was at this turn">
                      <span className="text-subtle tabular-nums mr-1.5">{t.step}.</span>{describeIntent(t.doing)}
                    </button>
                    {!t.done && live && <Badge tone="info">now</Badge>}
                  </div>
                  {t.plan && <p className="text-xs text-muted mt-1 break-words">{t.plan}</p>}
                  {t.reasoning && <button type="button" className="text-xs text-brand-700 hover:underline mt-1" aria-expanded={why === t.step} onClick={() => setWhy(why === t.step ? null : t.step)}>{why === t.step ? 'Hide why' : 'Why'}</button>}
                  {why === t.step && <p className="text-xs text-muted mt-1 break-words whitespace-pre-wrap">{t.reasoning}</p>}
                  {t.recorded.length > 0 && <p className="text-xs text-subtle mt-1.5">Recorded: {t.recorded.map(r => stepLabel(r.actionType)).join(', ')}</p>}
                  {t.done && t.recorded.length === 0 && <p className="text-xs text-subtle mt-1.5">Nothing recorded this turn</p>}
                </div>
              ))}
              {state.notes.length > 0 && <div className="text-xs text-muted border-t border-line pt-2">You told the AI assistant: {state.notes.map((n, i) => <span key={i} className="block mt-0.5 text-ink">“{n}”</span>)}</div>}
              <div ref={endRef} />
            </div>
          ) : (
            <div className="max-h-[34rem] overflow-y-auto pr-1">
              <AgentStepList steps={state.steps} review={phase === 'review'} excluded={excluded} redundant={redundantById} onToggle={toggle}
                replay={replay?.results || null}
                onUndo={canUndo ? undoLast : null}
                onRewind={active && (live || phase === 'review') && !rewinding ? (to, note) => ask({ cmd: 'rewind', to, ...(note ? { note } : {}) }) : null}
                onPicture={showPicture} busyStep={rewinding ? state.rewind?.to : null} />
            </div>
          )}
        </Section>
      </div>

      {live && active && !inControl && (
        <form onSubmit={sendNote} className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[14rem]"><Input value={note} onChange={e => setNote(e.target.value)} maxLength={1000} placeholder={phase === 'paused' ? 'Tell the AI assistant what to do, then continue' : 'Tell the AI assistant something (it reads it on its next turn)'} aria-label="Message to the AI assistant" /></div>
          <Button type="submit" variant="secondary" disabled={!note.trim()}><Send className="w-3.5 h-3.5" /> {phase === 'paused' ? 'Send and continue' : 'Send'}</Button>
        </form>
      )}
      {!active && live && <Callout tone="danger">The AI assistant is no longer running. <button type="button" className="font-medium text-brand-700 hover:underline" onClick={onClear}>Start again</button></Callout>}
      {phase === 'error' && <Button variant="secondary" onClick={onClear}>Start again</Button>}
      {picture && <ShotDialog title={picture.title} src={picture.src} onClose={() => setPicture(null)} />}
    </div>
  );
}

export function Agent() {
  usePageTitle('Create a test with AI');
  const d = desktop();
  const { org } = useAuth();
  // In the desktop app the AI assistant runs on this computer. In a browser tab it runs in the
  // cloud.
  const cloudAllowed = !d && !!org;
  const cloud = useMemo(() => (cloudAllowed ? createCloudAgent() : null), [cloudAllowed]);
  const agent = d?.agent || cloud;
  const remote = !d?.agent && !!cloud;
  // The AI assistant's browser is only in this page (the cloud, a desktop app that runs it headless).
  const inApp = remote || !!d?.agent?.inApp;
  const [state, dispatch] = useReducer(reducer, undefined, emptyRun);
  const [meta, setMeta] = useState<AgentRunSnapshot | null>(null);
  const [shot, setShot] = useState<AgentShot | null>(null);
  const [active, setActive] = useState(false);
  const [loaded, setLoaded] = useState(false);

  // Everything so far first (the run may have started before this page loaded), then live.
  const load = useMemo(() => async () => {
    if (!agent) return;
    const r = await agent.state();
    if (r.run) {
      dispatch({ type: 'reset', state: r.run.history.reduce((s, e) => applyEvent(s, e), emptyRun()) });
      setMeta(r.run); setShot(r.run.lastShot); setActive(r.run.active);
    } else { dispatch({ type: 'reset' }); setMeta(null); setShot(null); setActive(false); }
    setLoaded(true);
  }, [agent]);

  useEffect(() => {
    if (!agent) return;
    const off = agent.onEvent((e) => {
      if (e.type === 'SCREENSHOT') { setShot({ data_url: e.payload.data_url, step: e.payload.step ?? null, url: e.payload.url ?? null }); return; }
      if (e.type === 'CLOSED') { setActive(false); return; }
      if (e.type === 'HITL_MID' && e.payload.screenshot) setShot({ data_url: e.payload.screenshot, step: e.payload.step ?? null, url: null });
      dispatch({ type: 'event', event: e, at: Date.now() });
    });
    load();
    return off;
  }, [agent, load]);

  if (!agent) return <NotHere outdated={!!d} />;
  if (!loaded) return <Page><PageHeader title="Create a test with AI" /><p className="text-sm text-subtle">Loading…</p></Page>;
  return (
    <Page>
      <PageHeader title="Create a test with AI" meta={remote ? 'Describe what to test. The AI assistant does it in a browser in the cloud and records each step as a normal test.' : 'Describe what to test. The AI assistant does it in a browser on this computer and records each step as a normal test.'} />
      {meta
        ? <RunView agent={agent} remote={remote} inApp={inApp} meta={meta} state={state} shot={shot} active={active} onClear={async () => { const r = await agent.clear(); if (!r.ok) { toast.error(r.error || 'The run is still going'); return; } await load(); }} />
        : <StartForm agent={agent} remote={remote} inApp={inApp} onStarted={load} />}
    </Page>
  );
}

// /welcome: the guided start, public. The Replayable Recorder opens it right after it is
// installed; Home and the site link to it too. Four steps that tick themselves off as the
// state changes: the recorder is in this browser (page bridge), there is an account
// (inline sign-up or sign-in), the recorder is connected to it (one click, no code to
// compare), and the first recording. ?step=record opens the last step directly.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Loader2, ArrowRight, LogOut, Puzzle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Login } from './Login';
import { NOT_CONFIRMED_YET, useWaitForConfirm } from './AccountEmail';
import { apiFetch, clearAuthToken, fetchProjects } from '../lib/api';
import { fetchAuthConfig, resendVerification, storeSession, switchOrg as apiSwitchOrg } from '../lib/auth';
import { onPhone, useRecorderStatus, siteUrl } from '../lib/useRecorderStatus';
import { AddToChromeLink, ChromeOnlyNote, ConnectRecorderButton, OpenSiteForm, PinIllustration, PopupIllustration, RecorderStatusLine, LINK_SECONDARY } from '../components/ConnectRecorder';
import { BrandLockup } from '../ui/Brand';
import { Button, Select, cx, usePageTitle } from '../ui';

type StepState = 'done' | 'active' | 'todo' | 'skipped';
// Each step says what to do, and says "done" in words only once it is true.
const STEPS = ['recorder', 'account', 'connect', 'record'];

function StepCard({ n, title, state, summary, children }: { n: number; title: string; state: StepState; summary?: ReactNode; children?: ReactNode }) {
  const active = state === 'active';
  return (
    <li aria-current={active ? 'step' : undefined}
      className={cx('rounded-2xl border transition-[background-color,border-color,box-shadow] duration-200',
        active ? 'bg-card border-line shadow-lg' : 'bg-card/60 border-line/80')}>
      <div className={cx('flex items-center gap-3 px-4 sm:px-6', active ? 'pt-5 pb-1' : 'py-3.5')}>
        <span className={cx('grid place-items-center w-7 h-7 shrink-0 rounded-full text-xs font-semibold transition-colors',
          state === 'done' ? 'bg-success-solid text-white' : active ? 'bg-brand-600 text-white ring-4 ring-brand-glow' : 'bg-raised text-subtle ring-1 ring-line')}>
          {state === 'done' ? <Check className="w-4 h-4" strokeWidth={3} aria-label="Done" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <h2 className={cx('font-semibold tracking-tight', active ? 'text-lg text-ink' : state === 'todo' ? 'text-sm text-subtle' : 'text-sm text-ink')}>{title}</h2>
          {!active && summary && <div className="text-xs text-muted truncate">{summary}</div>}
        </div>
        {state === 'skipped' && <span className="text-xs text-subtle">Skipped</span>}
      </div>
      {active && <div className="px-4 sm:px-6 pb-6 pt-3 pl-4 sm:pl-16 qa-fade-up">{children}</div>}
    </li>
  );
}

export function Welcome() {
  usePageTitle('Get started');
  const params = new URLSearchParams(window.location.search);
  const { ready, authed, refresh, user, org, orgs, type } = useAuth();
  const status = useRecorderStatus();
  const [skipRecorder, setSkipRecorder] = useState(false);
  const [legacyConfirmed, setLegacyConfirmed] = useState(false);
  const [forceRecord, setForceRecord] = useState(params.get('step') === 'record');
  const [verification, setVerification] = useState<'required' | 'optional' | 'off'>('off');
  const [siteGuess, setSiteGuess] = useState('');
  const [opened, setOpened] = useState<string | null>(null);
  const [firstTest, setFirstTest] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [inviteOnly, setInviteOnly] = useState(false);

  useEffect(() => { fetchAuthConfig().then(c => { setVerification(c.emailVerification || 'off'); setInviteOnly(c.access === 'invite'); }).catch(() => {}); }, []);
  // A site to suggest: the recorder names a new project after its site, so a project called
  // like a web address is one.
  useEffect(() => {
    if (!authed) return;
    fetchProjects().then(r => { const p = (r.projects || []).find((p: any) => /^[^\s/]+\.[a-z]{2,}$/i.test(p.name) && siteUrl(p.name)); if (p) setSiteGuess(p.name); }).catch(() => {});
  }, [authed, org?.id]);
  // After "Open my site": notice the first recorded test arriving.
  useEffect(() => {
    if (!opened || firstTest || !authed) return;
    const t = setInterval(() => {
      apiFetch<{ onboarding: { hasSession: boolean } }>('/orgs/current/onboarding').then(r => { if (r.onboarding.hasSession) setFirstTest(true); }).catch(() => {});
    }, 4000);
    return () => clearInterval(t);
  }, [opened, firstTest, authed]);
  // Coming back from confirming the address in another tab.
  useEffect(() => {
    const onFocus = () => { if (authed && user?.email_verified === false) refresh(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [authed, user?.email_verified]);

  const rs = status.state;
  const unsupported = rs === 'unsupported';
  // This recorder opens its own window on the site "Open my site" opens (extensionBridge openSiteWithRecorder).
  const startsWithWindow = !!status.info?.features.includes('open-site') && rs === 'connected';
  const installed = rs === 'signedOut' || rs === 'connected' || rs === 'legacy';
  const phone = onPhone();
  const mustVerify = authed && type === 'user' && user?.email_verified === false && verification === 'required';
  const done = [
    installed,
    authed && !mustVerify,
    rs === 'connected' || (rs === 'legacy' && legacyConfirmed),
    !!firstTest,
  ];
  // In Safari or Firefox the recorder cannot be added: the account comes first, the note says why.
  const skipping = skipRecorder || unsupported;
  // On a phone nothing was skipped: those steps wait for the computer.
  const skipped = [skipping && !installed && !phone, false, skipping && !done[2] && !phone, false];
  let active = phone ? (done[1] ? -1 : 1) : forceRecord ? 3 : [0, 1, 2, 3].find(i => !done[i] && !skipped[i]) ?? 3;
  if (rs === 'checking' && active === 0) active = -1;
  const stateOf = (i: number): StepState => i === active ? 'active' : done[i] ? 'done' : skipped[i] ? 'skipped' : 'todo';
  const progress = done.filter(Boolean).length;
  const left = skipped.filter((s, i) => s && !done[i]).length;
  const titles = [
    installed ? 'Recorder added' : 'Add the recorder',
    done[1] ? 'Account ready' : mustVerify ? 'Confirm your email address' : inviteOnly ? 'Ask for a free account' : 'Create your free account',
    done[2] ? 'Recorder connected' : 'Connect the recorder',
    firstTest ? 'First test recorded' : 'Record your first test',
  ];
  // The sentence under the title, for a person who has an account: what is left NOW. After "Continue without it"
  // it no longer says two things are left (the second review of 2026-12-06, N8): they were skipped, and it says so.
  const whatIsLeft = phone ? 'Your account is ready. The rest is done on a computer.'
    : unsupported ? 'You have an account. Tests are recorded in Chrome, Edge or Brave: open this page there to go on. In this browser you can still run your tests and read their results.'
    : left > 0 ? `You skipped the recorder for now. You can add it any time: the ${left === 1 ? 'step' : 'steps'} marked “Skipped” below take you back.`
    : done[0] && done[2] ? (done[3] ? 'The recorder is added and connected, and your first test is recorded.' : 'The recorder is added and connected. One thing is left: record your first test.')
    : done[0] ? 'You have an account and the recorder, so one thing is left before you record: connect the two.'
    : 'You have an account, so two things are left before you record: add the recorder and connect it.';
  // Back to the step that was skipped: the recorder first when it is not in this browser, else connecting it.
  function backToRecorder() { setSkipRecorder(false); setForceRecord(false); }

  async function chooseOrg(id: string) {
    setSwitching(true);
    try { storeSession(await apiSwitchOrg(id)); await refresh(); } finally { setSwitching(false); }
  }
  function signOutHere() { clearAuthToken(); refresh(); }

  if (!ready) return <div className="h-screen flex items-center justify-center text-sm text-subtle">Loading…</div>;

  return (
    <div className="min-h-screen qa-auth-bg">
      <header className="mx-auto max-w-2xl px-4 sm:px-6 pt-5 flex items-center justify-between gap-3">
        <a href="/" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-300"><BrandLockup size={28} /></a>
        <RecorderStatusLine status={status} className="text-right" />
      </header>

      <main className="mx-auto max-w-2xl px-4 sm:px-6 pt-10 pb-16">
        <div className="qa-fade-up">
          <div className="text-xs font-medium text-brand-700">Get started</div>
          <h1 className="mt-1.5 text-2xl sm:text-3xl font-semibold tracking-tight text-ink">Your first test in a few minutes</h1>
          <p className="mt-2 text-sm text-muted max-w-lg">To make a test you add a small Chrome add-on (the recorder) and use your site as you normally would: every click and typed word becomes a step. To run tests you use your own computer (free) or our cloud (paid).</p>
          <p className="mt-1.5 text-sm text-muted max-w-lg" data-testid="welcome-what-is-left">{authed ? whatIsLeft : `Four short steps: add the recorder, ${inviteOnly ? 'ask for' : 'create'} a free account, connect the two, record.`}</p>
        </div>

        <div className="mt-7 flex items-center gap-3" aria-label={`${progress} of 4 steps done${left ? `, ${left} skipped` : ''}`}>
          <div className="flex-1 grid grid-cols-4 gap-1.5" aria-hidden>
            {STEPS.map((s, i) => <span key={s} data-state={stateOf(i)} className={cx('h-1.5 rounded-full transition-colors duration-300', done[i] ? 'bg-success-solid' : i === active ? 'bg-brand-600' : skipped[i] ? 'border border-dashed border-subtle' : 'bg-line')} />)}
          </div>
          <span className="text-xs text-muted tabular-nums whitespace-nowrap">{progress} of 4 done{left > 0 && `, ${left} skipped`}</span>
        </div>

        {unsupported && <ChromeOnlyNote className="mt-5" />}
        <ol className="mt-5 space-y-3">
          {/* 1. The recorder in this browser */}
          <StepCard n={1} title={titles[0]} state={rs === 'checking' ? 'todo' : stateOf(0)}
            summary={rs === 'checking' ? <span className="inline-flex items-center gap-1.5"><Loader2 className="w-3 h-3 animate-spin" aria-hidden /> Looking for the recorder…</span> : phone ? 'On your computer' : installed ? `Replayable Recorder ${status.info?.version && status.info.version !== 'installed' ? status.info.version : ''} is in this browser` : unsupported ? 'Needs Chrome, Edge or Brave' : skipped[0] ? <button type="button" className="underline hover:text-ink" onClick={backToRecorder}>Not added yet. Add it now</button> : 'Not added yet'}>
            {unsupported ? (
              <div className="space-y-4">
                <ChromeOnlyNote />
                <Button variant="secondary" onClick={() => setSkipRecorder(true)}>Continue without the recorder</Button>
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_13rem] items-start">
                <div className="space-y-4">
                  <p className="text-sm text-muted">The Replayable Recorder is a small free add-on for Chrome. It watches what you do on your site and turns it into a test. Press Add to Chrome; the Chrome Web Store opens in a new tab.</p>
                  <AddToChromeLink />
                  <div className="flex items-center gap-2 text-xs text-muted" role="status"><Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden /> This step ticks itself off when the recorder is added.</div>
                  <p className="text-xs text-subtle">Added already? Reload this page.</p>
                  <button type="button" className="text-xs text-subtle hover:text-ink underline-offset-2 hover:underline" onClick={() => setSkipRecorder(true)}>Continue without it for now</button>
                </div>
                <div>
                  <PinIllustration />
                  <p className="mt-2 text-[11px] text-subtle leading-snug">Then pin it: open the puzzle menu in Chrome’s toolbar and click the pin next to Replayable Recorder.</p>
                </div>
              </div>
            )}
          </StepCard>

          {/* 2. An account */}
          <StepCard n={2} title={titles[1]} state={stateOf(1)}
            summary={authed ? <>Signed in as {user?.email || 'API key'}{org ? <> · {org.name}</> : null}</> : inviteOnly ? 'Free, no card needed. New accounts are approved by us first.' : 'Free, no card needed'}>
            {!authed ? (
              <div className="max-w-sm">
                <p className="text-sm text-muted mb-4">Free, no card needed. {inviteOnly && 'Replayable is invite only for now: we approve each new account and email you when you can start. '}Already have an account? Pick Sign in.</p>
                <Login onAuthed={refresh} initialMode={params.get('mode') === 'signin' ? 'signin' : 'signup'} embedded />
              </div>
            ) : mustVerify ? (
              <VerifyStep email={user!.email} onVerified={refresh} />
            ) : (
              <SignedInAs email={user?.email} workspace={org?.name} onSignOut={signOutHere} />
            )}
          </StepCard>

          {/* 3. Connect the recorder to the account */}
          <StepCard n={3} title={titles[2]} state={stateOf(2)}
            summary={phone ? 'On your computer' : done[2] ? `Records into ${org?.name || 'your workspace'}` : skipped[2] ? <>Without the recorder you can still run and manage tests here. <button type="button" className="underline hover:text-ink" onClick={backToRecorder}>Do this step now</button></> : 'One click, nothing to type'}>
            <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_13rem] items-start">
              <div className="space-y-4 min-w-0">
                {type !== 'user' ? (
                  <p className="text-sm text-muted">This page is signed in with an API key. <button type="button" className="font-medium text-brand-700 hover:underline" onClick={signOutHere}>Sign in with your account</button> to connect the recorder.</p>
                ) : rs === 'missing' ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted">The recorder is not in this browser yet, or it is switched off. Press Add to Chrome (or switch it back on under Extensions in Chrome's menu); this step continues by itself.</p>
                    <AddToChromeLink />
                  </div>
                ) : rs === 'legacy' ? (
                  <div className="space-y-3">
                    <p className="text-sm text-muted">This version of the recorder signs in from its own window. Click the Replayable icon in your toolbar and press Sign in; it brings you back here to approve. Updating the recorder in chrome://extensions makes this one click.</p>
                    <Button variant="secondary" onClick={() => setLegacyConfirmed(true)}>It’s signed in, continue</Button>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-muted">The recorder saves what you record into your workspace. Connecting signs it in as <strong className="text-ink font-medium">{user?.email}</strong>; there is no code to compare.</p>
                    {orgs.length > 1 && (
                      <label className="block text-sm max-w-xs">
                        <span className="block text-xs font-medium text-muted mb-1">Workspace</span>
                        <Select value={org?.id || ''} disabled={switching} onChange={e => chooseOrg(e.target.value)} className="w-full">
                          {orgs.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
                        </Select>
                      </label>
                    )}
                    <ConnectRecorderButton status={status} />
                  </>
                )}
              </div>
              <div>
                <PinIllustration connected={rs === 'connected'} />
                <p className="mt-2 text-[11px] text-subtle leading-snug">{rs === 'connected' ? 'Connected. Keep it pinned so recording is one click away.' : 'Pin the recorder so it is one click away. Its icon shows a check for a few seconds once it is connected.'}</p>
              </div>
            </div>
          </StepCard>

          {/* 4. The first recording */}
          <StepCard n={4} title={titles[3]} state={stateOf(3)} summary={phone ? 'On your computer' : firstTest ? 'Your first test is saved' : 'Open your site and press Record'}>
            {firstTest ? (
              <div className="space-y-3" role="status">
                <p className="text-sm text-success-fg inline-flex items-center gap-2 font-medium"><Check className="w-4 h-4" aria-hidden /> Your first test is saved.</p>
                <p className="text-sm text-muted">Open it in the dashboard and press Run test. It runs on your own computer or in the cloud.</p>
                <a href="/projects" className={LINK_SECONDARY}>Open your tests <ArrowRight aria-hidden /></a>
              </div>
            ) : (
              <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_13rem] items-start">
                <div className="space-y-4 min-w-0">
                  <OpenSiteForm initial={siteGuess} onOpened={setOpened} />
                  <ol className="space-y-2 text-sm text-ink">
                    <li className="flex gap-2.5"><Num>1</Num><span>{opened ? 'Your site is open in a new tab' : 'Your site opens in a new tab'}{startsWithWindow ? ', with the recorder’s window on it.' : '.'}</span></li>
                    <li className="flex gap-2.5"><Num>2</Num><span>{startsWithWindow ? <>In that window press <strong className="font-medium">Record</strong>. Not there? Click</> : <>Click</>} the <strong className="font-medium">puzzle piece</strong> <Puzzle className="inline w-4 h-4 -mt-0.5 text-muted" aria-hidden /> at the top right of Chrome, then <strong className="font-medium">Replayable Recorder</strong>{startsWithWindow ? '.' : <>, and press <strong className="font-medium">Record</strong>.</>}</span></li>
                    <li className="flex gap-2.5"><Num>3</Num><span>Use the site as a customer would, add checks, then press <strong className="font-medium">Stop</strong>. The test appears in your dashboard.</span></li>
                  </ol>
                  {!authed && <p className="text-xs text-warning-fg">Create your account first (step 2) so the recording has somewhere to go.</p>}
                  {authed && rs === 'missing' && <p className="text-xs text-warning-fg">Recording needs the recorder, and it is not in this browser yet: <button type="button" className="underline" onClick={backToRecorder}>go back to step 1 and add it</button>.</p>}
                  {authed && (rs === 'signedOut' || (rs === 'legacy' && !legacyConfirmed)) && <p className="text-xs text-warning-fg">The recorder is added but not connected to your account yet: <button type="button" className="underline" onClick={backToRecorder}>go back to step 3 and connect it</button>.</p>}
                  {opened && authed && <p className="text-xs text-muted inline-flex items-center gap-1.5" role="status"><Loader2 className="w-3 h-3 animate-spin" aria-hidden /> This page notices when your first test arrives.</p>}
                  <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <a href="/" className={LINK_SECONDARY}>Go to your dashboard</a>
                  </div>
                </div>
                <PopupIllustration site={opened ? new URL(opened).host : siteGuess || undefined} className="mx-auto sm:mx-0" />
              </div>
            )}
          </StepCard>
        </ol>

        {active !== 3 && <p className="mt-8 text-center text-xs text-subtle">
          {authed ? <a href="/" className="hover:text-ink">Skip to the dashboard</a> : <>Prefer to start without the recorder? <a href="/signup" className="font-medium text-brand-700 hover:underline">Start in the web app</a></>}
        </p>}
      </main>
    </div>
  );
}

function Num({ children }: { children: ReactNode }) {
  return <span className="grid place-items-center w-5 h-5 mt-px shrink-0 rounded-full bg-raised ring-1 ring-line text-[10px] font-semibold text-muted">{children}</span>;
}

function SignedInAs({ email, workspace, onSignOut }: { email?: string; workspace?: string; onSignOut: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p className="text-sm text-muted">Signed in as <strong className="text-ink font-medium">{email}</strong>{workspace && <> in <strong className="text-ink font-medium">{workspace}</strong></>}.</p>
      <button type="button" onClick={onSignOut} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><LogOut className="w-3 h-3" aria-hidden /> Not you? Sign out</button>
    </div>
  );
}

function VerifyStep({ email, onVerified }: { email: string; onVerified: () => void | Promise<void> }) {
  const { early, asking, pressed } = useWaitForConfirm(onVerified);
  const [note, setNote] = useState('');
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">We sent a link to <strong className="text-ink font-medium">{email}</strong>. Open it to confirm your address; this step then goes on by itself. Nothing there? Look in the spam folder.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={async () => { try { const r = await resendVerification(); if (r.alreadyVerified) { onVerified(); return; } setNote(r.throttled ? 'We sent one a moment ago.' : r.sent ? 'A new link is on its way.' : 'Could not send it. Try again shortly.'); } catch (e: any) { setNote(e.message); } }}>Send the link again</Button>
        <Button variant="ghost" disabled={asking} onClick={() => { setNote(''); pressed(); }}>{asking ? 'Checking…' : 'I’ve confirmed it'}</Button>
      </div>
      {(early || note) && <p className="text-xs text-ink" role="status">{early ? NOT_CONFIRMED_YET : note}</p>}
    </div>
  );
}

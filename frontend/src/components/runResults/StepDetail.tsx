// The selected step of a run: what it expected and what happened in plain words, the page
// as it looked, how the step found its element, the requests made during it, and the
// result of a design, spacing or network check when the step is one.
import { requestSentence, answerWords } from '../../lib/stepWords.js';
import { withUnit } from '../../lib/rememberStep';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Link } from 'react-router';
import { ChevronDown, ChevronRight, ChevronUp, Expand, ImageOff, Network, ScanSearch } from 'lucide-react';
import type { RunResult } from '../../types';
import { leaveOutOfScan, type ProtectionRefusal } from '../../lib/api';
import { useConfirm } from '../../ui/confirm';
import { useAuth } from '../../context/AuthContext';
import { partOfPlace, leavesWholePage } from '../../lib/partsLeftOut';
import { framesWords } from '../../lib/scanValue';
import { Badge, Callout, IconButton, StatusBadge, cx } from '../../ui';
import { designStepLabel } from '../../lib/designThings';
import { stepLabel, plainStep, nothingChecked } from '../../lib/stepLabels';
import { stepExpectation, stepOutcome, stepSeconds, isNotShown, NOT_SHOWN_LABEL, isLeftOut, LEFT_OUT_LABEL } from '../../lib/runTrace';
import { screenshotRef, DEVICE_EVIDENCE_TITLE, screenshotNotKept, STORAGE_FULL_MESSAGE, SCREENSHOT_EXPIRED_MESSAGE } from '../../lib/screenshots';
import { DeviceScreenshotNote } from '../DeviceScreenshotNote';
import { attemptsShown, FOUND_ANOTHER_WAY, foundAnotherWay, locatorLogOf, locatorPosition, usesLocators } from '../../lib/locatorLog';
import { anotherItemLine, tookAnother } from '../../lib/anotherItem';
import { isCall, isProblem, isSiteRequest, namesOtherSite, OTHER_SITE_CHECK_LINE, splitUrl, statusText, statusTone, type NetworkEntry } from '../../lib/networkLog';
import type { NetworkLogSource } from '../../lib/useRunNetworkLog';
import { formatDuration, formatDateTime } from '../../lib/utils';
import { NOT_THERE_NEXT } from '../../lib/stepErrors';
import { LocatorPositionBadge, OUTCOME_LABEL } from '../LocatorLogTable';
import { NetworkDetails } from '../FunctionalResultsTable';
import { NetworkEntryDetails } from '../NetworkInspector';
import { VisualComparisonCard } from '../VisualComparisonCard';
import { SpacingCheckCard } from '../SpacingCheckCard';
import { faultOf, FAILED_KNOWN_LABEL } from '../../lib/knownFault';
import { CloudAddressNote } from '../CloudAddressNote';
import { LooksPictures } from './LooksPictures';
import { onAnotherPage, pictureBoxFor } from '../../lib/pageAddress';
import { madeLines, type MadeValues } from '../../lib/madeValues';
import { errorPageBeforeOf, errorPageBeforeLine, failWhenSettingHref, OPEN_THAT_SETTING, type FailWhen, pageWentWrongOf, ownSettingLine } from '../../lib/failWhen';

export interface BlockedInfo { vendor: string; atStep: number; reference?: string | null }

function SectionTitle({ icon, children, aside }: { icon?: React.ReactNode; children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 mb-2">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-subtle [&>svg]:w-3.5 [&>svg]:h-3.5">{icon}{children}</h3>
      {aside}
    </div>
  );
}

// A request made while the step ran, opened in place for its headers and bodies.
function StepRequests({ entries, startedAt, refusedHere, current }: { entries: NetworkEntry[]; startedAt: number | null; refusedHere: Set<string>; current: number }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <ul className="divide-y divide-line border border-line rounded-lg overflow-hidden">
      {entries.map((e, i) => {
        const { host, path } = splitUrl(e.url);
        const refused = refusedHere.has(`${e.method} ${e.url}`);
        return (
          <li key={i} className={cx(isProblem(e) || refused ? 'bg-danger-bg/50' : 'bg-card')}>
            <button type="button" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i} className="w-full flex items-center gap-2 px-3 py-2 text-left hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300">
              {open === i ? <ChevronDown className="w-3 h-3 shrink-0 text-muted" /> : <ChevronRight className="w-3 h-3 shrink-0 text-muted" />}
              <span className={cx('w-16 shrink-0 whitespace-nowrap text-[11px] tabular-nums', e.step === current ? 'text-ink font-medium' : 'text-subtle')} title={e.step === current ? 'During this step' : `During step ${e.step}, just before`}>{e.step === current ? 'This step' : `Step ${e.step}`}</span>
              <Badge tone={statusTone(e)}>{statusText(e)}</Badge>
              <span className="font-mono text-xs text-ink w-10 shrink-0">{e.method}</span>
              <span className="font-mono text-xs text-ink truncate min-w-0" title={e.url}>{path}</span>
              {host && <span className="hidden sm:inline text-xs text-subtle truncate shrink-[2]">{host}</span>}
              {refused && <Badge tone="danger">Refused by bot protection</Badge>}
              <span className="ml-auto shrink-0 text-xs text-muted tabular-nums">{e.duration != null && e.type !== 'websocket' ? `${Math.round(e.duration)} ms` : '—'}</span>
            </button>
            {open === i && <div className="px-4 py-3 border-t border-line bg-raised"><NetworkEntryDetails e={e} startedAt={startedAt} /></div>}
          </li>
        );
      })}
    </ul>
  );
}

// The unit of a remembered value, from the step that kept it.
const unitOf = (r: { value?: string | null; visual_comparison?: any }) => { try { return withUnit(JSON.parse(r.value || '{}'), String(r.visual_comparison?.value)); } catch { return { unit: '' } as ReturnType<typeof withUnit>; } };

export function StepDetail({
  result: r, prevSequence, index, count, lastStep, startMs, execution, network, sites, refusedCalls, blocked, sessionId, workerAddress, computer = null, made = null,
  onPrev, onNext, onOpenViewer, onOpenNetwork, onOpenLocators, technical = false, failWhen = null, cause = null, didNotMoveOn = false, onSelectStep,
}: {
  /** The page did not move on after THIS step (the run's first cause): its row is no green "As expected". */
  didNotMoveOn?: boolean;
  /** The step before this failed one after which the page did not move on (lib/runTrace.ts stepBeforeWrongPage): where to look first. */
  cause?: RunResult | null;
  /** Shows another step of the run (the one named by `cause`). */
  onSelectStep?: (sequence: number) => void;
  result: RunResult; prevSequence: number | null; index: number; count: number; /** Set when some steps are not listed (a helper its group ran already): the numbers then have a gap, so "of N" is not said. */ lastStep?: number; startMs: number; execution: string | null;
  network: NetworkLogSource; /** The sites the run tested (lib/networkLog testedSites). */ sites: string[]; refusedCalls: ProtectionRefusal[]; blocked: BlockedInfo | null; sessionId: string | null; workerAddress: string | null;
  /** the computer of the organization that ran it, by name */
  computer?: string | null;
  /** the values the run made up for itself (runs.made): said under the step when it used one */
  made?: MadeValues | null;
  onPrev?: () => void; onNext?: () => void; onOpenViewer: () => void; onOpenNetwork: (step: number) => void; onOpenLocators: () => void;
  /** "Technical details" is on: the selector, the engine's message, how the element was found and the requests show too. */
  technical?: boolean;
  /** The test's "Fail a step when the page…" as it is now (lib/failWhen.ts). */
  failWhen?: FailWhen;
}) {
  const outcome = stepOutcome(r, { didNotMoveOn });
  const shot = screenshotRef(r);
  const [broken, setBroken] = useState(false);
  const [allTypes, setAllTypes] = useState(false);
  // Asked for again by the person (a browser that asks before a page may reach this computer).
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { setBroken(false); }, [shot?.src]);
  const isDevice = r.screenshot_storage === 'device' && !String(r.screenshot_url || '').startsWith('data:');
  const log = usesLocators(r) ? locatorLogOf(r) : null;
  const pos = locatorPosition(r);
  // Requests of this step and of the one before it: what a step waits for was often asked
  // for by the click or the page load just before it.
  const stepEntries = useMemo(() => (network.log?.entries || []).filter(e => e.step === r.sequence || (prevSequence != null && e.step === prevSequence)), [network.log, r.sequence, prevSequence]);
  // The step failed because the test's own "Fail a step when the page…" says so (the step itself did what
  // it should): that sentence is the whole story, so no guess about another page, and no second telling
  // of the error page as a request.
  const wentWrong = r.status === 'failed' ? pageWentWrongOf(r.error_message) : null;
  // Said beside the failure: only failed requests to the tested site itself (isSiteRequest says why).
  const failedNearby = (r.status === 'failed' || r.status === 'warned') && wentWrong !== 'errorPage' ? stepEntries.filter(e => isProblem(e) && isSiteRequest(e, sites)) : [];
  const shownEntries = allTypes ? stepEntries : stepEntries.filter(e => isCall(e) || e.type === 'document' || isProblem(e));
  const refusedHere = refusedCalls.filter(c => c.step === r.sequence);
  const refusedKeys = useMemo(() => new Set(refusedHere.map(c => `${c.method} ${c.address}`)), [refusedHere]);
  const isNetworkCheck = r.visual_comparison?.kind === 'network';
  // What the page had: the text of a "validate" check, the address or title of a page check.
  const actual = r.visual_comparison?.actualText ?? (r.visual_comparison?.kind === 'page' && !['present', 'absent'].includes(String(r.visual_comparison.op)) && !(r.visual_comparison.what === 'tag' && !r.visual_comparison.actual) ? r.visual_comparison.actual : undefined);
  // A step that failed on another page than it was recorded on: the likeliest reason, said in words.
  const elsewhere = !wentWrong && onAnotherPage(r);
  const blockedHere = blocked && blocked.atStep === r.sequence ? blocked : null;
  // A check of a message to another site that never happened in this run: said in plain words why that usually is.
  const otherSiteMiss = r.status === 'failed' && isNetworkCheck && /^Expected network:[\s\S]+? — /.test(r.error_message || '')
    && namesOtherSite(r.visual_comparison?.urlPattern || (() => { try { return JSON.parse(r.value || '{}').urlPattern; } catch { return ''; } })(), sites);
  // "Made new for this run": the made-up values this step used, so a failure can be repeated with them.
  const madeHere = useMemo(() => madeLines(r, made), [r, made]);
  // The page before this failed step came as an error page, and the test does not fail a step for that.
  const errorPageBefore = errorPageBeforeOf(r, failWhen);

  return (
    <article className="min-w-0 qa-fade-up" key={r.id} aria-label={`Step ${r.sequence}`}>
      {/* Step header */}
      <header className="flex items-start gap-3 pb-4 border-b border-line">
        <div className="min-w-0 flex-1">
          <div className="text-xs text-muted tabular-nums">Step {r.sequence}{lastStep ? '' : ` of ${count}`}{technical ? ` · at ${formatDuration(startMs)} · ${stepLabel(r.action_type)}` : ''}</div>
          {/* A step of a block: which round this is. */}
          {r.in_block && (
            <div className="mt-0.5 text-xs text-muted" data-testid="in-block">
              Round {r.in_block.n} of {r.in_block.kind === 'while' ? `at most ${r.in_block.of}` : r.in_block.of}{r.in_block.at != null ? ` of the block that starts at step ${r.in_block.at} of the test` : ''}.
            </div>
          )}
          {/* A step another test brought into this run: whose it is, so a failure is fixed in the right test. */}
          {r.from_test?.title && (
            <div className="mt-0.5 text-xs text-muted" data-testid="from-test">
              From the test <Link to={`/tests/${r.from_test.id}`} className="text-brand-700 hover:underline">“{r.from_test.title}”</Link>, which this test runs{r.from_test.at != null ? ` at its step ${r.from_test.at}` : ''}.
            </div>
          )}
          {/* The step as it reads on the test page. */}
          <h2 className="mt-1 text-lg font-semibold text-ink break-words" data-testid="run-step-sentence">{plainStep(r)}</h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {(r.from_test?.id || (sessionId && r.action_id)) && <Link to={r.from_test?.id ? `/tests/${r.from_test.id}` : `/tests/${sessionId}?step=${r.action_id}`} data-testid="edit-step" className="order-last text-sm text-brand-600 hover:underline no-print">Change this step</Link>}
            <StatusBadge status={r.status === 'failed' && faultOf(r) ? 'warned' : r.status} label={r.status === 'failed' && faultOf(r) ? FAILED_KNOWN_LABEL : isNotShown(r) ? NOT_SHOWN_LABEL : isLeftOut(r) ? LEFT_OUT_LABEL : nothingChecked(r) ? 'Read, nothing checked' : (r.status === 'warned' && designStepLabel(r.visual_comparison)) || undefined} title={r.status === 'failed' && faultOf(r) ? 'This step failed, as its known issue says it would. The run passes while it fails.' : r.status === 'warned' && designStepLabel(r.visual_comparison) ? 'A design check reports what differs from Figma; it does not fail the test' : r.status === 'warned' ? 'A warn-only rule missed; the step still passed' : undefined} />
            {r.execution_time_ms != null && <span className="text-sm text-muted tabular-nums" title={`${r.execution_time_ms} ms`}>{stepSeconds(r.execution_time_ms)}</span>}
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0 no-print">
          <IconButton label="Previous step (Up arrow or K)" onClick={onPrev} disabled={!onPrev}><ChevronUp /></IconButton>
          <span className="text-xs text-subtle tabular-nums w-10 text-center">{index + 1}/{count}</span>
          <IconButton label="Next step (Down arrow or J)" onClick={onNext} disabled={!onNext}><ChevronDown /></IconButton>
        </div>
      </header>

      <div className="space-y-6 pt-5">
        {/* Expected and what happened */}
        <div className={cx('grid sm:grid-cols-2 rounded-lg border overflow-hidden', outcome.tone === 'danger' ? 'border-danger-border' : outcome.tone === 'warning' ? 'border-warning-border' : 'border-line')}>
          <div className="px-4 py-3 bg-card">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-subtle">Expected</div>
            <p className="mt-1 text-sm text-ink break-words">{stepExpectation(r)}</p>
          </div>
          <div className={cx('px-4 py-3 border-t sm:border-t-0 sm:border-l', outcome.tone === 'danger' ? 'bg-danger-bg border-danger-border' : outcome.tone === 'warning' ? 'bg-warning-bg border-warning-border' : outcome.tone === 'success' ? 'bg-success-bg/60 border-line' : 'bg-raised border-line')}>
            <div className={cx('text-[11px] font-semibold uppercase tracking-wide', outcome.tone === 'danger' ? 'text-danger-fg' : outcome.tone === 'warning' ? 'text-warning-fg' : outcome.tone === 'success' ? 'text-success-fg' : 'text-subtle')}>What happened</div>
            <p className={cx('mt-1 text-sm font-medium break-words', outcome.tone === 'danger' ? 'text-danger-fg' : outcome.tone === 'warning' ? 'text-warning-fg' : 'text-ink')}>
              {technical && outcome.tone === 'success' && r.selector_used ? <>{tookAnother(r) ? 'Passed, with another item' : 'As expected'}, on <span className="font-mono font-normal text-xs">{r.selector_used}</span></> : tookAnother(r) && outcome.tone === 'success' ? 'Passed, with another item' : foundAnotherWay(r) ? 'Passed, but the page has changed' : outcome.summary}
            </p>
            {foundAnotherWay(r) && <p className="mt-1 text-sm text-warning-fg" data-testid="found-another-way">{FOUND_ANOTHER_WAY}</p>}
            {anotherItemLine(r) && (
              <p data-testid="another-item" className="mt-1 text-sm text-ink break-words">
                {anotherItemLine(r)}{r.status === 'passed' && tookAnother(r) && <span className="text-muted"> If only the recorded one is right, turn on “Only accept…” in this step’s menu on the test’s page.</span>}
              </p>
            )}
            {elsewhere && (
              <p data-testid="elsewhere" className="mt-1 text-sm text-ink break-words">
                The run was on a different page: <span className="font-medium">{r.page_url}</span>. This step was recorded on {r.url}.{' '}
                {cause
                  ? <>The page did not move on after step {cause.sequence}, {plainStep(cause)}. Look at its screenshot: the site may have shown an error.{onSelectStep && <>{' '}<button type="button" onClick={() => onSelectStep(cause.sequence)} className="font-medium text-brand-600 hover:underline no-print" data-testid="show-cause-step">Show step {cause.sequence}</button></>}</>
                  : <>An earlier step may not have done what it should: look at the screenshot.</>}
              </p>
            )}
            {/* The person's own browser remembers them: the usual reason a sign-in button is missing there, so it is said first. */}
            {execution === 'browser' && outcome.next === NOT_THERE_NEXT && !elsewhere && !otherSiteMiss && <p data-testid="still-signed-in" className="mt-2 text-xs text-ink"><span className="font-medium">Still signed in?</span> This ran in your own browser, which remembers your last visit. On the test’s page press “Run test” and tick “Sign me out of … first”.</p>}
            {/* What a person can do about it, when the failure says so. On another page the cause is the earlier step, not this one. */}
            {outcome.next && !elsewhere && !otherSiteMiss && !(r as { known_fault?: unknown }).known_fault && <p data-testid="what-to-do" className="mt-2 text-xs text-ink break-words">{outcome.next}</p>}
            {otherSiteMiss && <p data-testid="other-site-check" className="mt-2 text-xs text-ink break-words">{OTHER_SITE_CHECK_LINE}</p>}
            {actual && <p className="mt-1 text-xs text-muted break-words">The page showed: <span className="text-ink">{actual}</span></p>}
            {failedNearby.length > 0 && (
              <p className="mt-2 text-xs text-ink break-words">
                {failedNearby.length === 1 ? 'Something the page asked its server for went wrong' : `${failedNearby.length} things the page asked its server for went wrong`} {failedNearby.every(e => e.step === r.sequence) ? 'during this step' : 'just before it'}:{' '}
                <span title={`${failedNearby[0].method} ${failedNearby[0].url}`}>{requestSentence(failedNearby[0].method, failedNearby[0].url)}: {failedNearby[0].status ? `${answerWords(failedNearby[0].status).toLowerCase()} (code ${failedNearby[0].status})` : statusText(failedNearby[0])}</span>{failedNearby.length > 1 ? ' and more below' : ''}.
              </p>
            )}
            {wentWrong && (
              <p data-testid="own-setting" className="mt-2 text-xs text-ink break-words">
                {ownSettingLine(wentWrong)}{sessionId && <>{' '}<Link to={failWhenSettingHref(sessionId)} className="text-brand-600 hover:underline no-print">{OPEN_THAT_SETTING}</Link></>}
              </p>
            )}
            {errorPageBefore != null && (
              <p data-testid="error-page-before" className="mt-2 text-xs text-ink break-words">
                {errorPageBeforeLine(errorPageBefore)}{sessionId && <>{' '}<Link to={failWhenSettingHref(sessionId)} className="text-brand-600 hover:underline no-print">{OPEN_THAT_SETTING}</Link></>}
              </p>
            )}
          </div>
          {technical && outcome.detail && (
            <details className="sm:col-span-2 border-t border-line bg-card group">
              <summary className="cursor-pointer select-none px-4 py-2 text-xs text-muted hover:text-ink" title="The exact words of the program that ran the step (the engine), for a developer">The message of the program that ran it</summary>
              <pre className="px-4 pb-3 text-xs font-mono text-ink whitespace-pre-wrap break-all">{outcome.detail}</pre>
            </details>
          )}
        </div>
        {/* "Page is accessible": the problems found, worst first, each with where and how to fix */}
        {r.visual_comparison?.kind === 'accessibility' && <AccessibilityFindings data={r.visual_comparison} actionId={r.action_id ?? null} technical={technical} />}

        {/* "Element has…": every rule, whether it held, and what was there instead */}
        {(r.visual_comparison?.kind === 'element' || r.visual_comparison?.kind === 'list' || r.visual_comparison?.kind === 'pageHealth' || r.visual_comparison?.kind === 'download' || r.visual_comparison?.kind === 'db' || r.visual_comparison?.kind === 'email') && Array.isArray(r.visual_comparison.results) && r.visual_comparison.results.length > 0 && (
          <ul className="-mt-2 space-y-1 text-sm" aria-label="The rules this check verified">
            {r.visual_comparison.results.map((x: { words?: string; passed?: boolean; actual?: string }, i: number) => (
              <li key={i} className="flex items-start gap-2">
                <span className={x.passed ? 'text-success-fg' : 'text-danger-fg'} aria-label={x.passed ? 'Held' : 'Did not hold'}>{x.passed ? '✓' : '✗'}</span>
                <span className="min-w-0 break-words text-ink">{x.words ? x.words.charAt(0).toUpperCase() + x.words.slice(1) : ''}{!x.passed && x.actual ? <span className="text-muted">: {x.actual}</span> : null}</span>
              </li>
            ))}
          </ul>
        )}
        {/* "Looks the same as last time": the picture this run took beside the accepted one */}
        {r.visual_comparison?.kind === 'looks' && <LooksPictures runId={r.run_id} sequence={r.sequence} comparison={r.visual_comparison} failed={r.status === 'failed'} />}
        {/* "Compare values…": what each value read, and what the other side came to */}
        {r.visual_comparison?.kind === 'compare' && (
          <div className="-mt-2 space-y-1 text-sm" data-testid="compare-values">
            <p className="text-ink">{String(r.visual_comparison.left?.label || 'The value')}: <span className="font-mono">{String(r.visual_comparison.left?.shown ?? 'not read')}</span></p>
            <ul className="space-y-0.5 text-muted">
              {(Array.isArray(r.visual_comparison.terms) ? r.visual_comparison.terms as { label?: string; sign?: string; shown?: string | null }[] : []).map((t, i) => (
                t.label === t.shown && (r.visual_comparison.terms as unknown[]).length === 1 ? null : <li key={i}>{t.sign === '-' ? '− ' : i ? '+ ' : ''}{t.label}: <span className="font-mono text-ink">{t.shown ?? 'not read'}</span></li>
              ))}
            </ul>
            {r.visual_comparison.total != null && Array.isArray(r.visual_comparison.terms) && r.visual_comparison.terms.length > 1 && <p className="text-muted">Together: <span className="font-mono text-ink">{String(r.visual_comparison.total)}</span></p>}
          </div>
        )}
        {/* A condition: what was found on the page, and what that means for its block */}
        {r.visual_comparison?.kind === 'condition' && typeof r.visual_comparison.words === 'string' && (
          <p className="-mt-2 text-sm text-ink" data-testid="condition-words">{r.visual_comparison.words}.</p>
        )}
        {/* An email: which one arrived, from whom and when. Never its text: the code is in it. */}
        {r.visual_comparison?.kind === 'email' && (
          <div className="-mt-2 space-y-1 text-xs" data-testid="email-facts">
            {r.visual_comparison.arrived ? (
              <p className="text-ink">
                “{String(r.visual_comparison.subject || '(no subject)')}” from {String(r.visual_comparison.from || 'an unnamed sender')}
                <span className="text-muted">, arrived {formatDateTime(r.visual_comparison.receivedAt)}{typeof r.visual_comparison.waitedMs === 'number' ? `, after a wait of ${Math.round(r.visual_comparison.waitedMs / 100) / 10} s` : ''}.</span>
              </p>
            ) : <p className="text-muted">Waited for {String(r.visual_comparison.waitedFor || 'an email')}.</p>}
            <p className="text-subtle">Read from the mailbox {String(r.visual_comparison.mailbox || '')}. The email's text is not kept with the run{Array.isArray(r.visual_comparison.rememberedNames) && r.visual_comparison.rememberedNames.length ? `; remembered from it: ${r.visual_comparison.rememberedNames.join(', ')}` : ''}.</p>
          </div>
        )}
        {/* A database's answer: where it was asked, how much came back, and its first rows */}
        {r.visual_comparison?.kind === 'db' && (
          <div className="-mt-2 space-y-1.5 text-xs" data-testid="db-answer">
            <p className="text-muted">
              {String(r.visual_comparison.database || 'The database')}
              {typeof r.visual_comparison.changed === 'number' ? <> changed {r.visual_comparison.changed} {r.visual_comparison.changed === 1 ? 'row' : 'rows'}</> : typeof r.visual_comparison.rowCount === 'number' ? <> gave {r.visual_comparison.rowCount === 0 ? 'no rows' : `${r.visual_comparison.rowCount} ${r.visual_comparison.rowCount === 1 ? 'row' : 'rows'}`}</> : null}
              {typeof r.visual_comparison.durationMs === 'number' ? <> in {Math.round(r.visual_comparison.durationMs / 100) / 10} s</> : null}.
            </p>
            {Array.isArray(r.visual_comparison.preview?.columns) && r.visual_comparison.preview.columns.length > 0 && r.visual_comparison.preview.rows.length > 0 && (
              <div className="overflow-x-auto rounded-md border border-line">
                <table className="min-w-full text-[11px]">
                  <thead className="bg-raised text-muted"><tr>{(r.visual_comparison.preview.columns as string[]).map((c, i) => <th key={i} className="px-2 py-1 text-left font-medium font-mono">{c}</th>)}</tr></thead>
                  <tbody>{(r.visual_comparison.preview.rows as string[][]).map((row, i) => <tr key={i} className="border-t border-line">{row.map((cell, k) => <td key={k} className="px-2 py-1 font-mono text-ink break-all">{cell === '' ? <span className="text-subtle">empty</span> : cell}</td>)}</tr>)}</tbody>
                </table>
              </div>
            )}
            {(r.visual_comparison.preview?.moreRows > 0 || r.visual_comparison.preview?.moreColumns > 0) && <p className="text-subtle">The first rows and columns of the answer are shown.</p>}
          </div>
        )}
        {/* A downloaded file: which file it was */}
        {r.visual_comparison?.kind === 'download' && r.visual_comparison.fileName && (
          <p className="-mt-2 text-xs text-muted" data-testid="download-file">
            The file: <span className="font-mono text-ink break-all">{String(r.visual_comparison.fileName)}</span>
            {typeof r.visual_comparison.size === 'number' && <> · {r.visual_comparison.size < 1024 ? `${r.visual_comparison.size} bytes` : r.visual_comparison.size < 1048576 ? `${Math.round(r.visual_comparison.size / 102.4) / 10} KB` : `${Math.round(r.visual_comparison.size / 104857.6) / 10} MB`}</>}
            {r.visual_comparison.isText === false && <> · not a text file</>}
          </p>
        )}
        {/* "Page is healthy…": what was found, rule by rule (the errors, the images, the links) */}
        {r.visual_comparison?.kind === 'pageHealth' && Array.isArray(r.visual_comparison.results) && (r.visual_comparison.results as { rule?: { kind?: string }; findings?: any[] }[]).some(x => (x.findings || []).length > 0) && (
          <div className="-mt-2 space-y-2 text-xs" data-testid="page-health-findings">
            {(r.visual_comparison.results as { rule?: { kind?: string }; findings?: any[] }[]).filter(x => (x.findings || []).length > 0).map((x, i) => (
              <div key={i}>
                <div className="text-muted">{x.rule?.kind === 'errors' ? 'Errors the page\'s scripts logged' : x.rule?.kind === 'images' ? 'Images that did not load' : 'Links that are broken'}</div>
                <ul className="mt-0.5 space-y-0.5">
                  {(x.findings || []).map((f, k) => (
                    <li key={k} className="font-mono text-[11px] text-ink break-all">
                      {x.rule?.kind === 'errors' ? <>{String(f.text)}{Number(f.count) > 1 ? <span className="text-muted">  ×{f.count}</span> : null}</>
                        : x.rule?.kind === 'images' ? <>{String(f.src)}{f.alt ? <span className="text-muted">  ({String(f.alt)})</span> : null}</>
                        : <>{String(f.url)} <span className="text-muted">{f.status ? `answered ${f.status}` : String(f.reason || 'no answer')}{f.text ? ` · “${String(f.text)}”` : ''}</span></>}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
        {r.visual_comparison?.kind === 'pageHealth' && (r.visual_comparison.times?.loadMs != null || r.visual_comparison.linksChecked != null) && (
          <p className="-mt-2 text-xs text-muted">
            {r.visual_comparison.times?.loadMs != null && <>The page loaded in {Math.round(r.visual_comparison.times.loadMs / 100) / 10} s. </>}
            {r.visual_comparison.times?.shownMs != null && <>Its main content was shown after {Math.round(r.visual_comparison.times.shownMs / 100) / 10} s. </>}
            {r.visual_comparison.linksChecked != null && <>{r.visual_comparison.linksChecked} {r.visual_comparison.linksChecked === 1 ? 'link was' : 'links were'} asked for{r.visual_comparison.linksLeftOut ? `, ${r.visual_comparison.linksLeftOut} left out` : ''}.</>}
          </p>
        )}
        {/* "List or table…": how much was looked at, and how the list began */}
        {r.visual_comparison?.kind === 'list' && typeof r.visual_comparison.count === 'number' && (
          <p className="-mt-3 text-xs text-muted break-words" data-testid="list-looked-at">
            Looked at {r.visual_comparison.count} {r.visual_comparison.count === 1 ? 'item' : 'items'}{Number(r.visual_comparison.pages) > 1 ? ` on ${r.visual_comparison.pages} pages` : ''}
            {Array.isArray(r.visual_comparison.sample) && r.visual_comparison.sample.length > 0 && <>: <span className="text-ink">{(r.visual_comparison.sample as string[]).map(t => `“${t}”`).join(', ')}{r.visual_comparison.count > r.visual_comparison.sample.length ? ', …' : ''}</span></>}
          </p>
        )}
        {/* "Remember a value": what this run kept, and under which name */}
        {r.visual_comparison?.kind === 'remember' && r.visual_comparison.value != null && (
          <p className="-mt-2 text-sm text-ink break-words" data-testid="remembered-value">
            Remembered <span className="font-mono text-xs bg-raised border border-line rounded px-1 py-0.5">{String(r.visual_comparison.name || '')}</span> = <span className="font-medium">“{String(r.visual_comparison.value)}”</span>{unitOf(r).unit}
            <span className="text-muted"> for the steps after this one.{unitOf(r).more ? ` ${unitOf(r).more}` : ''}</span>
            {/* A value of several alike: which ones were read, so a wrong one is seen */}
            {Array.isArray(r.visual_comparison.of) && r.visual_comparison.of.length > 0 && <span className="block mt-0.5 text-xs text-muted" data-testid="read-of-many">Read from {r.visual_comparison.count} like it: {(r.visual_comparison.of as string[]).map(t => `“${t}”`).join(', ')}{Number(r.visual_comparison.count) > r.visual_comparison.of.length ? ', …' : ''}{r.visual_comparison.numbers != null && r.visual_comparison.numbers < r.visual_comparison.count ? `. ${r.visual_comparison.numbers} of them have a number.` : ''}</span>}
            {r.visual_comparison.changing === true && <span className="block mt-0.5 text-xs text-warning-fg">It was still changing when the wait ended.</span>}
          </p>
        )}
        {/* A network check that kept values of the call it passed on */}
        {r.visual_comparison?.kind === 'network' && r.visual_comparison.remembered && typeof r.visual_comparison.remembered === 'object' && (
          <ul className="-mt-2 space-y-0.5 text-sm text-ink" aria-label="Values this check remembered">
            {Object.entries(r.visual_comparison.remembered as Record<string, unknown>).map(([name, value]) => (
              <li key={name} className="break-words">Remembered <span className="font-mono text-xs bg-raised border border-line rounded px-1 py-0.5">{name}</span> = <span className="font-medium">“{String(value)}”</span></li>
            ))}
          </ul>
        )}
        {/* The values the run made up for itself that this step used: the one it typed, or why it is not shown */}
        {madeHere.length > 0 && (
          <ul className="-mt-2 space-y-0.5 text-sm text-ink" aria-label="Values made new for this run" data-testid="made-values">
            {madeHere.map(l => (
              <li key={l.name} className="break-words">
                {l.why === undefined
                  ? <>Made new for this run: <span className="font-mono text-xs bg-raised border border-line rounded px-1 py-0.5">{l.name}</span> = <span className="font-medium">“{l.value}”</span></>
                  : <><span className="font-mono text-xs bg-raised border border-line rounded px-1 py-0.5">{l.name}</span> was made new for this run. <span className="text-muted">{l.why}</span></>}
              </li>
            ))}
          </ul>
        )}
        {r.step_deleted && <p className="-mt-3 text-xs text-subtle">This step has since been removed from the test; it is shown as it was when it ran.</p>}

        {/* The site's bot protection stopped the run at this step */}
        {blockedHere && (
          <Callout tone="danger" title={`This site blocked the automated browser (${blockedHere.vendor})`} className="no-print">
            <p>
              The step landed on an access-denied notice{blockedHere.reference ? <>, reference <span className="font-mono">{blockedHere.reference}</span></> : null}, so later steps were not attempted.
              Playwright-driven Chrome is recognised by this protection whether it runs on your computer or in the cloud.
            </p>
            <ul className="list-disc ml-5 mt-1 space-y-0.5">
              <li>{sessionId ? <Link to={`/tests/${sessionId}`} className="underline">Run it in your own browser</Link> : 'Run it in your own browser'} with the Replayable Recorder extension: the site sees your real Chrome.</li>
              <li>If this is your own site, ask its security team for a bot-manager bypass header and add it under <Link to="/environments" className="underline">Environments → the environment → Advanced → Request headers</Link>. Every run then sends it.</li>
              {execution === 'hosted'
                ? <li>Or ask them to allow Replayable's cloud address, below. Until then, run it on your own computer with the desktop app: a site that refuses a data centre often lets an ordinary connection in.</li>
                : <li>Or ask them to allow the address your computer leaves from{workerAddress ? ', below' : ''}.</li>}
            </ul>
            {refusedCalls.length > 1 && <p className="mt-2">It also refused {refusedCalls.length - 1} other {refusedCalls.length - 1 === 1 ? 'thing' : 'things'} the page asked the site for during the run (see “Sent and received”, under “Technical details”).</p>}
            {execution === 'hosted' ? <CloudAddressNote /> : workerAddress ? <CloudAddressNote own={workerAddress} /> : null}
          </Callout>
        )}

        {/* The page as the step left it (none for a step that did not look at it: lib/pageAddress.ts pictureBoxFor) */}
        {pictureBoxFor(r, !!shot) && <section aria-label="Screenshot">
          <div className="rounded-xl border border-line bg-raised overflow-hidden shadow-sm">
            <div className="flex items-center gap-2 h-9 px-3 border-b border-line bg-card">
              <span className="flex gap-1.5" aria-hidden><span className="w-2.5 h-2.5 rounded-full bg-line-strong" /><span className="w-2.5 h-2.5 rounded-full bg-line-strong" /><span className="w-2.5 h-2.5 rounded-full bg-line-strong" /></span>
              <div className="flex-1 min-w-0 mx-2 h-6 rounded-md bg-raised border border-line px-2.5 flex items-center text-xs text-muted font-mono truncate" title={r.page_url ? `Where the page was when this step ended: ${r.page_url}${elsewhere ? `. It was recorded on ${r.url}` : ''}` : r.url ? `The page this step was recorded on: ${r.url}. The picture shows where the run was.` : undefined}>{r.page_url || (r.url ? `Recorded on ${r.url}` : 'Page address not recorded')}</div>
              {shot && !broken && (
                <button type="button" onClick={onOpenViewer} className="no-print inline-flex items-center gap-1 text-xs text-muted hover:text-ink" title="Open full screen and zoom">
                  <Expand className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Zoom</span>
                </button>
              )}
            </div>
            {shot && !broken ? (
              <button type="button" onClick={onOpenViewer} className="block w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-300" aria-label={`Open the screenshot of step ${r.sequence} full screen`} title={isDevice ? DEVICE_EVIDENCE_TITLE : undefined}>
                <img key={attempt} src={shot.src} alt={`The page after step ${r.sequence}`} onError={() => setBroken(true)} className="block w-full max-h-[560px] object-contain object-top bg-card" />
              </button>
            ) : (
              <div className="flex flex-col items-center justify-center text-center gap-2 py-14 px-6 text-sm text-muted">
                <ImageOff className="w-6 h-6 text-subtle" aria-hidden />
                {broken ? (isDevice ? <DeviceScreenshotNote className="max-w-md" computer={computer} onRetry={() => { setBroken(false); setAttempt(n => n + 1); }} /> : <span className="max-w-sm">The screenshot could not be loaded. Reload the page to try again.</span>)
                  : r.screenshot_storage === 'expired' ? <span className="max-w-sm">{SCREENSHOT_EXPIRED_MESSAGE}</span>
                  : screenshotNotKept(r) ? <span className="max-w-sm" data-testid="screenshot-not-kept">{STORAGE_FULL_MESSAGE}</span>
                  : execution === 'browser' ? <span className="max-w-sm">No screenshot: a run in your own browser can only take one while the test's tab is in front, and this step ran while another tab or window was.</span>
                  : <span>No screenshot for this step.</span>}
              </div>
            )}
          </div>
        </section>}

        {/* A check's own result */}
        {isNetworkCheck && (
          <section>
            <SectionTitle icon={<Network />}>{r.visual_comparison?.api ? 'The call and its answer' : 'What the page sent or received'}</SectionTitle>
            <div className="rounded-lg border border-line overflow-hidden [&>div]:border-b-0"><NetworkDetails data={r.visual_comparison} /></div>
          </section>
        )}
        {r.action_type === 'visual-check' && <section><SectionTitle>Design check</SectionTitle><VisualComparisonCard result={r} /></section>}
        {r.action_type === 'spacing-check' && <section><SectionTitle>Spacing check</SectionTitle><SpacingCheckCard result={r} /></section>}

        {/* How the step found its element */}
        {technical && log && (
          <section>
            <SectionTitle icon={<ScanSearch />} aside={<button type="button" onClick={onOpenLocators} className="text-xs text-brand-600 hover:underline no-print">How all steps were found</button>}>How it was found (locators)</SectionTitle>
            <div className="rounded-lg border border-line overflow-hidden">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-raised border-b border-line text-xs text-muted">
                <LocatorPositionBadge r={r} />
                <span>{pos.title}</span>
                {log.durationMs != null && <span className="ml-auto tabular-nums">Found in {log.durationMs} ms</span>}
              </div>
              <ul className="divide-y divide-line">
                {attemptsShown(log).map(a => {
                  const recorded = !!r.locator_log;
                  const label = a.label ? a.label : recorded ? OUTCOME_LABEL[a.outcome] : a.outcome === 'used' ? OUTCOME_LABEL.used : a.outcome === 'skipped' ? OUTCOME_LABEL.skipped : 'did not match';
                  return (
                    <li key={a.index} className={cx('flex items-baseline gap-3 px-3 py-1.5 text-xs', a.outcome === 'used' && 'bg-success-bg/50')}>
                      <span className="w-4 shrink-0 tabular-nums text-subtle">{a.index}</span>
                      <code className={cx('font-mono break-all min-w-0 flex-1', a.outcome === 'used' ? 'text-ink font-medium' : a.outcome === 'skipped' ? 'text-subtle' : 'text-muted')}>{a.selector}</code>
                      <span className={cx('shrink-0 text-right', a.outcome === 'used' || a.outcome === 'agree' ? 'text-success-fg' : a.outcome === 'mismatch' ? 'text-danger-fg' : 'text-subtle')}>
                        {label}{a.matches != null && a.outcome !== 'used' && a.matches > 0 ? ` (${a.matches})` : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {!r.locator_log && <div className="px-3 py-2 text-xs text-muted border-t border-line">This run predates per-locator logging: the position is derived from the locator that was reported.</div>}
              {log.consensus && log.consensus.dissent > 0 && <div className="px-3 py-2 text-xs text-warning-fg border-t border-line bg-warning-bg">{log.consensus.dissent} locator{log.consensus.dissent === 1 ? '' : 's'} pointed at something else on the page: the page has changed since the test was recorded.</div>}
            </div>
          </section>
        )}

        {/* A site's bot protection refusing a request is said whatever is shown. */}
        {refusedHere.length > 0 && !blockedHere && (
            <Callout tone="danger">The site's bot protection refused {refusedHere.length === 1 ? 'something the page asked for' : `${refusedHere.length} things the page asked for`} at this step ({refusedHere[0].vendor}); what depends on {refusedHere.length === 1 ? 'it' : 'them'} did not happen.</Callout>
          )}
        {/* Requests made while the step ran */}
        {technical && <section>
          <SectionTitle
            icon={<Network />}
            aside={network.log && stepEntries.length > 0 ? (
              <span className="flex items-center gap-3 no-print">
                {stepEntries.length !== shownEntries.length || allTypes ? (
                  <button type="button" onClick={() => setAllTypes(v => !v)} className="text-xs text-muted hover:text-ink">{allTypes ? 'Calls and pages only' : `Show all ${stepEntries.length}`}</button>
                ) : null}
                <button type="button" onClick={() => onOpenNetwork(r.sequence)} className="text-xs text-brand-600 hover:underline">See all of it</button>
              </span>
            ) : undefined}
          >
            What the page sent and received around this step
          </SectionTitle>
          {network.state === 'loading' ? <p className="text-sm text-muted">Loading…</p>
            : network.state === 'error' ? <p className="text-sm text-danger-fg">This could not be loaded.</p>
            : !network.log ? <p className="text-sm text-muted">{execution === 'browser' ? 'Runs in your own browser do not keep this.' : 'Nothing was saved for this run.'}</p>
            : shownEntries.length === 0 ? <p className="text-sm text-muted">{stepEntries.length ? `${stepEntries.length} request${stepEntries.length === 1 ? '' : 's'} for scripts, images and the like. ` : 'No request was made during this step or the one before it.'}{stepEntries.length > 0 && <button type="button" onClick={() => setAllTypes(true)} className="text-brand-600 hover:underline">Show them</button>}</p>
            : <StepRequests entries={shownEntries} startedAt={network.log.startedAt} refusedHere={refusedKeys} current={r.sequence} />}
        </section>}
      </div>
    </article>
  );
}

// The result of an accessibility scan: what failed the step, what only warned, how many
// known places were set aside, how many parts were left out, and what a person should check.
// Beside each place a problem was found at: "Leave this part out of the scan" (APP-SIDE.md
// feature 15), which changes the check itself, so every later run of it leaves that part out. Each
// place reads by a plain name; the page's own code of it only with "Technical details".
interface A11yProblem { rule: string; impact: string; words: string; criteria?: string[]; helpUrl?: string | null; count: number; nodes: { where: string; html: string; detail?: string | null }[] }
function AccessibilityFindings({ data, actionId, technical }: { data: { failing?: A11yProblem[]; warnings?: A11yProblem[]; review?: A11yProblem[]; knownCount?: number; leftOut?: number; frames?: boolean; framesNotScanned?: number }; actionId: string | null; technical: boolean }) {
  const confirm = useConfirm();
  const { viewOnly } = useAuth();
  const [leftNow, setLeftNow] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const groups: [string, A11yProblem[], 'danger' | 'warning' | 'neutral'][] = [
    ['Failed the check', data.failing || [], 'danger'],
    ['Less serious (warnings)', data.warnings || [], 'warning'],
    ['A person should check', data.review || [], 'neutral'],
  ];
  const none = groups.every(([, list]) => list.length === 0);
  const leftOut = Number(data.leftOut) || 0;
  const framesLine = framesWords(data);
  const mayLeaveOut = !!actionId && !viewOnly;
  const leaveOut = async (part: { selector: string; name: string }) => {
    const ok = await confirm({ title: `Leave “${part.name}” out of this scan?`, message: 'Its problems will no longer be looked for, in every run of this check.', confirmLabel: 'Leave it out' });
    if (!ok || !actionId) return;
    setBusy(true);
    try {
      await leaveOutOfScan(actionId, part);
      setLeftNow(list => [...list, part.selector]);
      toast.success(`From the next run, this check leaves “${part.name}” out`);
    } catch (err: any) { toast.error(err?.message || 'It could not be left out. Try again.'); }
    finally { setBusy(false); }
  };
  return (
    <div className="-mt-2 space-y-3 text-sm" aria-label="Accessibility findings">
      {none && <p className="text-success-fg">No accessibility problems of the checked kinds were found.</p>}
      {leftOut > 0 && <p className="text-xs text-muted" data-testid="a11y-left-out">{leftOut} {leftOut === 1 ? 'part was' : 'parts were'} left out of this scan.</p>}
      {framesLine && <p className="text-xs text-muted" data-testid="a11y-frames">{framesLine}</p>}
      {groups.map(([title, list, tone]) => list.length > 0 && (
        <div key={title}>
          <div className={cx('text-[11px] font-semibold uppercase tracking-wide mb-1', tone === 'danger' ? 'text-danger-fg' : tone === 'warning' ? 'text-warning-fg' : 'text-subtle')}>{title} ({list.length})</div>
          <ul className="space-y-1.5">
            {list.map(p => (
              <li key={p.rule}>
                <details className="group">
                  <summary className="cursor-pointer select-none flex flex-wrap items-center gap-2">
                    <span className="text-ink">{p.words.charAt(0).toUpperCase() + p.words.slice(1)}</span>
                    <Badge tone={p.impact === 'critical' || p.impact === 'serious' ? 'danger' : p.impact === 'moderate' ? 'warning' : 'neutral'}>{p.impact}</Badge>
                    {p.criteria && p.criteria.length > 0 && <span className="text-xs text-subtle">WCAG {p.criteria.join(', ')}</span>}
                    {p.helpUrl && /^https:\/\//i.test(p.helpUrl) && <a href={p.helpUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-600 hover:underline" onClick={e => e.stopPropagation()}>How to fix</a>}
                  </summary>
                  <ul className="mt-1 ml-4 space-y-1">
                    {p.nodes.map((n, i) => {
                      const part = partOfPlace(n);
                      return (
                        <li key={i} className="text-xs flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-ink">{part ? part.name.charAt(0).toUpperCase() + part.name.slice(1) : 'A place on the page'}</span>
                          {technical && <code className="font-mono text-muted break-all">{n.html}</code>}
                          {n.detail && <span className="text-warning-fg">{n.detail}</span>}
                          {mayLeaveOut && part && !leavesWholePage(part.selector) && (leftNow.includes(part.selector)
                            ? <span className="text-subtle">Left out from the next run</span>
                            : <button type="button" disabled={busy} onClick={() => leaveOut(part)} className="text-brand-600 hover:underline disabled:opacity-50 no-print">Leave this part out of the scan</button>)}
                        </li>
                      );
                    })}
                    {p.count > p.nodes.length && <li className="text-xs text-subtle">and {p.count - p.nodes.length} more</li>}
                  </ul>
                </details>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {(data.knownCount || 0) > 0 && <p className="text-xs text-subtle">{data.knownCount} known {data.knownCount === 1 ? 'place was' : 'places were'} set aside, as accepted when the check was added.</p>}
    </div>
  );
}

// The locator log a step result carries (`run_results.locator_log`): which locator of the
// self-healing chain matched and what happened to the others. Older results have none; for
// those the position is derived from `selector_used` against the recorded chain.
import type { RunResult } from '../types';

export type LocatorOutcome = 'used' | 'agree' | 'mismatch' | 'not-found' | 'hidden' | 'invalid' | 'skipped';
export interface LocatorAttempt { index: number; selector: string; outcome: LocatorOutcome; matches?: number; label?: string }
export interface LocatorLog { used: string | null; index: number | null; total: number; healed: boolean; attempts: LocatorAttempt[]; durationMs?: number; consensus?: { votes: number; dissent: number }; byKind?: { recorded: string | null; found: string | null } }

export function recordedChain(r: RunResult): string[] {
  return [r.locator_value_1, r.locator_value_2, r.locator_value_3, r.locator_value_4, r.locator_value_5, r.locator_value_6, r.locator_value_7].filter((v): v is string => !!v);
}

// True for steps that locate an element (clicks, fills, element assertions…), false for
// navigation, waits, text/URL/network checks.
export function usesLocators(r: RunResult): boolean {
  return !!r.locator_log || recordedChain(r).length > 0;
}

export function locatorLogOf(r: RunResult): LocatorLog | null {
  if (r.locator_log && typeof r.locator_log === 'object') return r.locator_log as LocatorLog;
  const chain = recordedChain(r);
  if (chain.length === 0) return null;
  const idx = r.selector_used ? chain.indexOf(r.selector_used) : -1;
  return {
    used: r.selector_used && idx >= 0 ? r.selector_used : null,
    index: idx >= 0 ? idx + 1 : null,
    total: chain.length,
    healed: idx > 0,
    attempts: chain.map((selector, i) => ({ index: i + 1, selector, outcome: i === idx ? 'used' : idx >= 0 && i > idx ? 'skipped' : 'not-found' })),
  };
}

// What a person reads of the ways a step tried. A step that used another item of the same kind
// found it by none of the recorded ways: the one it did use is shown as well, as the last.
export function attemptsShown(log: LocatorLog): LocatorAttempt[] {
  // Nothing worked, so none was "not needed": these were left out because they do not say which item is meant.
  if (!log.used) return log.attempts.map(a => (a.outcome === 'skipped' ? { ...a, label: 'not used: it does not say which item' } : a));
  if (!log.byKind) return log.attempts;
  return [
    ...log.attempts.map(a => (a.outcome === 'skipped' ? { ...a, label: 'not used: it does not say which item' } : a)),
    { index: log.attempts.length + 1, selector: log.used, outcome: 'used', label: log.byKind.found && log.byKind.found !== log.byKind.recorded ? 'found another item of the same kind, used' : 'found it in another place, used' },
  ];
}

export type LocatorPosition = { kind: 'primary' | 'fallback' | 'kind' | 'none' | 'n/a'; label: string; title: string };

export function locatorPosition(r: RunResult): LocatorPosition {
  const log = locatorLogOf(r);
  if (!log) return { kind: 'n/a', label: '', title: 'This step does not have to find anything on the page' };
  if (log.byKind) return { kind: 'kind', label: 'same kind', title: 'The recorded item was not on the page, so another one of the same kind was used' };
  if (log.index == null) return { kind: 'none', label: 'none worked', title: `None of the ${log.total} recorded locator(s) found something that can be seen on the page` };
  if (log.index === 1) return { kind: 'primary', label: 'first locator', title: 'The first recorded locator found it' };
  return { kind: 'fallback', label: `fallback #${log.index} of ${log.total}`, title: `The first recorded locator did not find it; locator ${log.index} of ${log.total} was used. The page may have changed: recording the step again makes it steady.` };
}

// A step that passed although its first recorded way no longer led to the element: said to everybody, in
// words without selectors ("Technical details" says which ways were tried).
export const FOUND_ANOTHER_WAY_TAG = 'Page changed, still found';
export const FOUND_ANOTHER_WAY = 'The page seems to have changed since this step was recorded. It was still found, in another way. Look at the picture: if it is the right one, use “Change this step” to point at it again, so that it is found at once next time.';
export const foundAnotherWay = (r: RunResult) => r.status === 'passed' && locatorPosition(r).kind === 'fallback';

export function locatorSummary(results: RunResult[]) {
  const steps = results.filter(usesLocators);
  const healed = steps.filter(r => locatorPosition(r).kind === 'fallback').length;
  const unmatched = steps.filter(r => locatorPosition(r).kind === 'none').length;
  const disputed = steps.filter(r => (locatorLogOf(r)?.consensus?.dissent ?? 0) > 0).length;
  return { steps: steps.length, healed, unmatched, disputed };
}

export function locatorLogAsJson(runId: string, results: RunResult[]): string {
  return JSON.stringify({
    runId,
    exportedAt: new Date().toISOString(),
    steps: results.filter(usesLocators).map(r => ({ sequence: r.sequence, actionType: r.action_type, status: r.status, selectorUsed: r.selector_used, locatorLog: locatorLogOf(r) })),
  }, null, 2);
}

export function locatorLogAsCsv(results: RunResult[]): string {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['step', 'action', 'status', 'used_locator', 'position', 'total_locators', 'attempt', 'attempt_locator', 'attempt_outcome', 'matches']];
  for (const r of results.filter(usesLocators)) {
    const log = locatorLogOf(r)!;
    for (const a of attemptsShown(log)) rows.push([r.sequence, r.action_type, r.status, log.used ?? '', log.index ?? '', log.total, a.index, a.selector, a.outcome, a.matches ?? ''].map(String));
  }
  return rows.map(row => row.map(esc).join(',')).join('\n');
}

export function downloadText(filename: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

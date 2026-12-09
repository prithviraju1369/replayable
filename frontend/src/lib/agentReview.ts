// The review of an AI agent run before it is saved: which recorded steps the agent made
// redundant by redoing them, so they start unticked. Pure and product-agnostic: the rules
// look only at step types, the field a step acts on and the control's name, never at a
// site. The person can tick any of them again. Tested in frontend/scripts/agentReview.test.mjs
// (node --experimental-strip-types), so this file has no runtime imports.
import type { RecordedStep } from './agentRun';

export type ReviewStep = Pick<RecordedStep, 'clientId' | 'actionType' | 'value' | 'url' | 'selector'> & { selectors?: string[]; label?: string | null };
export type RedundantReason = 'refilled' | 'cleared' | 'same-page';
export interface Redundant { clientId: string; reason: RedundantReason; /** The step that made it redundant. */ by: string }

export const REDUNDANT_TEXT: Record<RedundantReason, string> = {
  refilled: 'The agent typed into this field again later',
  cleared: 'The agent cleared the field and typed it again',
  'same-page': 'The same page was opened twice in a row',
};

// Steps that are infrastructure, not something the agent did: never dropped, and invisible
// to "immediately followed by" / "consecutive".
const INFRASTRUCTURE = new Set(['storage-snapshot']);
// A control whose name says it empties a field. Words, plus the usual clear-button glyphs.
const CLEARS = /(^|[^a-z])(clear|reset|remove|delete|erase|empty)([^a-z]|$)|^[×✕✖x]$/i;

// The field a step acts on: its selectors (one shared selector is the same field).
const fieldOf = (s: ReviewStep): string[] => (s.selectors && s.selectors.length ? s.selectors : s.selector ? [s.selector] : []);
const sameField = (a: ReviewStep, b: ReviewStep) => { const x = fieldOf(a); const y = new Set(fieldOf(b)); return x.length > 0 && x.some(v => y.has(v)); };
const pageOf = (url: string | null) => (url || '').replace(/#.*$/, '');
// Typing that is sent off (Enter in it) or a new page: what was typed before mattered.
const commits = (s: ReviewStep) => s.actionType === 'navigate' || (s.actionType === 'press' && /^enter$/i.test(String(s.value || '').trim()));
// The name of the control a step acts on: its label, else the name its selector carries.
function nameOf(s: ReviewStep): string {
  if (s.label) return s.label.trim();
  for (const sel of fieldOf(s)) {
    const m = /(?:aria-label|title|name|data-testid|data-test)\s*[*^$~|]?=\s*["']?([^"'\]]+)/i.exec(sel) || /^text=["']?(.+?)["']?$/i.exec(sel) || /:has-text\(["'](.+?)["']\)/i.exec(sel);
    if (m) return m[1].trim();
  }
  return '';
}

/**
 * The steps to leave out by default, with why. Rules:
 *   1. a fill followed later by another fill of the same field (on the same page, with no
 *      Enter in it or new page between) – the earlier one;
 *   2. a click on a control named clear/reset/remove… immediately followed by a fill of a
 *      field filled earlier – the click and that earlier fill;
 *   3. a navigation to exactly the address the step just before opened – the second one.
 * The first step (it opens the page) and storage snapshots are never left out.
 */
export function findRedundant(steps: ReviewStep[]): Redundant[] {
  const out = new Map<string, Redundant>();
  const add = (s: ReviewStep, reason: RedundantReason, by: ReviewStep) => { if (s !== steps[0] && !INFRASTRUCTURE.has(s.actionType) && !out.has(s.clientId)) out.set(s.clientId, { clientId: s.clientId, reason, by: by.clientId }); };
  const acting = steps.filter(s => !INFRASTRUCTURE.has(s.actionType));

  acting.forEach((s, i) => {
    if (s.actionType === 'fill') {
      for (let j = i + 1; j < acting.length; j++) {
        const later = acting[j];
        if (commits(later)) break;
        if (later.actionType === 'fill' && sameField(s, later)) { if (pageOf(later.url) === pageOf(s.url)) add(s, 'refilled', later); break; }
      }
    }
    const next = acting[i + 1];
    if (s.actionType === 'click' && next?.actionType === 'fill' && CLEARS.test(nameOf(s))) {
      const earlier = acting.slice(0, i).reverse().find(p => p.actionType === 'fill' && sameField(p, next));
      if (earlier) { add(s, 'cleared', next); add(earlier, 'cleared', next); }
    }
    if (s.actionType === 'navigate' && next?.actionType === 'navigate' && (next.url || next.value) && (next.url || next.value) === (s.url || s.value)) add(next, 'same-page', s);
  });
  return steps.filter(s => out.has(s.clientId)).map(s => out.get(s.clientId)!);
}

/** What is left out: what the person unticked, plus the redundant steps they did not tick again. */
export function excludedSteps(steps: ReviewStep[], unticked: Set<string>, retained: Set<string>, redundant: Redundant[]): Set<string> {
  const ids = new Set(steps.map(s => s.clientId));
  const out = new Set([...unticked].filter(id => ids.has(id)));
  for (const r of redundant) if (!retained.has(r.clientId)) out.add(r.clientId);
  out.delete(steps[0]?.clientId ?? '');
  return out;
}

/** The replay's verdict in one line: passed, or the position of the first failed step. */
export function replayVerdict(steps: { clientId: string }[], results: Record<string, { status: 'passed' | 'failed' }>): { passed: boolean; failedAt: number | null } {
  const at = steps.findIndex(s => results[s.clientId]?.status === 'failed');
  return { passed: at < 0, failedAt: at < 0 ? null : at + 1 };
}

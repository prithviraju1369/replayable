// A class name or an attribute a person writes for a check ("Something on the page" of Add step,
// "Also check" of a check on the test's page). The engine compares names letter for letter
// (runner elementFacts.js), so a name written in another form would never be found: a "has" check
// would always fail and, worse, a "does not have" check would always pass. Such a name is put right
// here (".is-active" → "is-active") or refused in words, never saved as it is.
import type { ElementRule } from './stepWords.js';
import { capturedName } from './stepWords.js';
import { plainTarget } from './stepLabels.js';

/** How an attribute may be checked. The engine's list is runner elementFacts.js ATTRIBUTE_OPS. */
export const ATTRIBUTE_CHOICES: { op: string; label: string }[] = [
  { op: 'exists', label: 'is there (any value)' },
  { op: 'notExists', label: 'is not there' },
  { op: 'equals', label: 'is exactly' },
  { op: 'notEquals', label: 'is not' },
  { op: 'contains', label: 'contains' },
  { op: 'notContains', label: 'does not contain' },
  { op: 'matches', label: 'looks like (a pattern)' },
];
export const ATTRIBUTE_OPS_WITHOUT_VALUE = new Set(['exists', 'notExists']);

/** A class name as the page has it: without the dot a CSS selector puts before it. */
export const cleanClassName = (typed: string) => typed.trim().replace(/^\./, '');
export function classNameProblem(name: unknown): string | null {
  const n = String(name ?? '').trim();
  if (!n) return 'Write the class name, such as is-active';
  // What stands in square brackets is part of a name some sites use (`w-[50%]`, `data-[state=open]:flex`).
  const bare = cleanClassName(n).replace(/\[[^\]]*\]/g, '');
  // The page's code or a selector instead of the name (`class="btn"` was
  // taken, and "does not have it" then passed on a button that had it).
  if (/["'“”#=<>]/.test(bare)) return 'Write only the class name, such as is-active, without quotes, “class=” or #';
  // `.btn.primary` is two; the point of `py-1.5` is part of one.
  if (/[\s,]/.test(bare) || /\.[a-z_-]/i.test(bare)) return 'One class name at a time. Add another check for the next one';
  return null;
}

/** An attribute's name as the page has it: HTML keeps the names in small letters. */
export const cleanAttributeName = (typed: string) => typed.trim().toLowerCase();
export function attributeNameProblem(name: unknown): string | null {
  const n = String(name ?? '').trim();
  if (!n) return 'Write the attribute’s name, such as data-state';
  if (/[\s"'<>/=[\]]/.test(n)) return 'Write only the attribute’s name, such as data-state. Its value has a box of its own';
  if (n.toLowerCase() === 'class') return 'For a class, choose “a class name” instead';
  return null;
}

/** What is missing in a class or attribute rule, or null (also for every other kind of rule). */
export function classAttributeProblem(rule: ElementRule): string | null {
  if (rule.kind === 'class') return classNameProblem(rule.name);
  if (rule.kind !== 'attribute') return null;
  const named = attributeNameProblem(rule.name);
  if (named) return named;
  // Contains nothing, or matches nothing: true of every value, so it would check nothing.
  if ((rule.op === 'contains' || rule.op === 'notContains' || rule.op === 'matches') && String(rule.value ?? '') === '') return 'Write the value to look for';
  // Copied with its quotes: no page has them in the value.
  if (rule.op !== 'matches' && /^(["'“]).*["'”]$/.test(String(rule.value ?? '').trim())) return 'Write the value without quotes around it';
  // data-test="x", copied whole: the name has its own box.
  if (rule.op !== 'matches' && /^[\w:.-]+\s*=\s*(["'“]).*["'”]$/.test(String(rule.value ?? '').trim())) return 'Write only the value, without its name and the quotes';
  return null;
}

/** The rules of a check as they are saved: a class or attribute name typed now as the page has it. A name
 *  the check already had stays letter for letter (a drawing's `viewBox`, brought over from code). */
export function withCleanNames(rules: ElementRule[], before: ElementRule[]): ElementRule[] {
  const had = new Set(before.map(r => `${r.kind} ${r.name}`));
  return rules.map(r => (had.has(`${r.kind} ${r.name}`) ? r
    : r.kind === 'class' ? { ...r, name: cleanClassName(String(r.name ?? '')) }
      : r.kind === 'attribute' ? { ...r, name: cleanAttributeName(String(r.name ?? '')) } : r));
}

/** The rule as it is saved: no value where none is compared. */
export function savedAttributeRule(name: string, op: string, value: string): ElementRule {
  return ATTRIBUTE_OPS_WITHOUT_VALUE.has(op) ? { kind: 'attribute', name: cleanAttributeName(name), op } : { kind: 'attribute', name: cleanAttributeName(name), op, value };
}

type StepRow = { id: string; sequence: number; action_type: string; value?: string | null; [key: string]: any };
const NOT_AN_ELEMENT = new Set(['block-start', 'block-end', 'condition', 'navigate', 'wait-for-url', 'assert-list', 'visual-check', 'spacing-check', 'assert-any', 'drag', 'drag-offset']);

/** What a step finds, for a new check of the same thing: every way it is found, the frame it is in,
 *  the locator of the code it came from. null for a step that is about no single element. */
export function elementOfStep(step: StepRow): { target: string; locatorType: string | null; locatorValues: string[]; frameChain?: unknown[]; code?: Record<string, unknown> } | null {
  if (NOT_AN_ELEMENT.has(step.action_type)) return null;
  const locatorValues = [1, 2, 3, 4, 5, 6, 7].map(i => step[`locator_value_${i}`]).filter((v): v is string => typeof v === 'string' && v.trim() !== '');
  const c = step.code && typeof step.code === 'object' ? step.code as Record<string, unknown> : null;
  if (!locatorValues.length && !c?.locator) return null;
  let target = '';
  if (['assert-element-has', 'remember', 'assert-accessible', 'assert-looks-same'].includes(step.action_type)) { try { target = String(JSON.parse(step.value || '{}').target || ''); } catch { target = ''; } }
  if (!target) target = capturedName(step) || '';
  if (!target) { const name = plainTarget(step); target = name ? `“${name}”` : `the element of step ${step.sequence}`; }
  return {
    target, locatorType: step.locator_type ?? null, locatorValues,
    ...(Array.isArray(step.frame_chain) && step.frame_chain.length ? { frameChain: step.frame_chain } : {}),
    // Only how it is found: what else the code said is about that step, not about this one.
    ...(c?.locator ? { code: { locator: c.locator, ...(c.learned ? { learned: c.learned } : {}), ...(c.always === true ? { always: true } : {}) } } : {}),
  };
}

/** The things a test already finds, one line each, to choose one instead of describing it again. */
export function elementsOfTest(steps: StepRow[]): { id: string; label: string }[] {
  const seen = new Set<string>();
  const out: { id: string; label: string }[] = [];
  for (const s of steps) {
    const el = elementOfStep(s);
    if (!el) continue;
    const key = JSON.stringify([el.locatorValues[0] ?? el.code, el.frameChain ?? null]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: s.id, label: `${el.target.charAt(0).toUpperCase()}${el.target.slice(1)} (used in step ${s.sequence})` });
  }
  return out;
}

/** The elements of a test to compare another one with, by the step that finds each (`not`: the step of the one compared). */
export function othersOfTest(steps: StepRow[], not?: string | null) {
  const own = steps.find(s => s.id === not), at = own ? elementOfStep(own) : null, first = JSON.stringify(at?.locatorValues[0] ?? at?.code);
  return {
    choices: elementsOfTest(steps).filter(k => { const el = elementOfStep(steps.find(s => s.id === k.id)!); return !at || JSON.stringify(el?.locatorValues[0] ?? el?.code) !== first; }),
    find: (id: string) => { const s = steps.find(x => x.id === id); return s ? elementOfStep(s) : null; },
  };
}
/** Whether a step says a name of its own for its element (kept when it was recorded), so that changing the
 *  selector alone would leave the old name standing (backend lib/pageElements.js saidOf). */
export function keepsItsWords(step: StepRow): boolean {
  if (capturedName(step)) return true;
  if (step.action_type === 'assert-element-visible' || step.action_type === 'assert-element-not-visible') return step.input_type !== 'validate' && !!String(step.value ?? '').trim();
  if (!['assert-element-has', 'remember', 'assert-accessible', 'assert-looks-same'].includes(step.action_type)) return false;
  try { return !!String(JSON.parse(step.value || '{}').target || '').trim(); } catch { return false; }
}

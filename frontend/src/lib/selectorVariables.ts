// What the test page says about {{NAME}} in a step: a variable that is not written right, and the
// locators a run leaves out. The rule itself is the engine's (runner src/engine/selectorVariables.js
// writtenWrong and heldBack); selectorVariables.test.ts holds both to the same answers.
export interface WrittenWrong { text: string; name: string; doubled: boolean }

export function writtenWrong(text: unknown): WrittenWrong | null {
  if (typeof text !== 'string' || !text.includes('{{')) return null;
  const twice = /\{\{\s*\{\{\s*([A-Z][A-Z0-9_]*)\s*\}\}(?:\s*\}\})?/.exec(text);
  if (twice) return { text: twice[0], name: twice[1], doubled: true };
  for (const m of text.matchAll(/\{\{\s*([A-Z][A-Z0-9_]*)(?![A-Za-z0-9_])/g)) {
    const after = /^\s*(?:$|\}(?!\})[)\]>]?|[)\]>]+)/.exec(text.slice(m.index! + m[0].length));
    if (after) return { text: m[0] + after[0], name: m[1], doubled: false };
  }
  return null;
}

const usesVariable = (s: string) => /\{\{\s*[A-Z][A-Z0-9_]*\s*\}\}/.test(s);
/** Which of a step's locators a run leaves out: those without a variable, once the first has one. */
export function heldBack(locators: (string | null | undefined)[]): boolean[] {
  const list = locators.map(s => (typeof s === 'string' && s.trim() ? s : null));
  const first = list.find(Boolean);
  if (!first || !usesVariable(first)) return list.map(() => false);
  return list.map(s => !!s && !usesVariable(s));
}

export const LOCATOR_FIELDS = ['locator_value_1', 'locator_value_2', 'locator_value_3', 'locator_value_4', 'locator_value_5', 'locator_value_6', 'locator_value_7'] as const;
export type LocatorField = (typeof LOCATOR_FIELDS)[number];

/** The first variable of a step that is not written right, wherever it stands; null when all are. */
export function wrongInStep(step: { action_type?: string | null; value?: string | null; url?: string | null; extra_headers?: Record<string, string> | null } & { [K in LocatorField]?: string | null }): WrittenWrong | null {
  // What a page said (a dialog) and the words of a remembered value are not the person's.
  const value = step.action_type === 'dialog' || step.action_type === 'remember' ? null : step.value;
  for (const text of [step.url, value, ...LOCATOR_FIELDS.map(f => step[f]), ...Object.values(step.extra_headers || {})]) {
    const wrong = writtenWrong(text);
    if (wrong) return wrong;
  }
  return null;
}

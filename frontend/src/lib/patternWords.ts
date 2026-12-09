// A pattern the recorder wrote for a value that changes (a price: ^\$[\d,]+\.\d{2}$, kept with what it
// reads like: "$…"), said for a person: "reads like “$…” (an amount with 2 digits after the point)".
// The raw pattern is small print for those who know them (review 2026-12-07, N16). Pure.

/** What the pattern asks of the value, in half a sentence; '' when this file does not know its shape. */
export function patternMeaning(pattern: string | null | undefined): string {
  const p = String(pattern ?? '');
  const decimals = /\\[.,]\\d\{(\d)\}\$?$/.exec(p);
  if (decimals) return `an amount with ${decimals[1]} ${decimals[1] === '1' ? 'digit' : 'digits'} after the point`;
  if (/\[\\d[.,]{1,2}\]\+\$?$/.test(p)) return 'an amount';
  if (/\\d\+\$?$/.test(p) && !/[a-zA-Z]{3}/.test(p.replace(/\\[dswb]/g, ''))) return 'a whole number';
  return '';
}

/** "reads like “$…” (an amount with 2 digits after the point)" · "reads like “$…”" */
export function patternWords(like: string, pattern: string | null | undefined): string {
  const meaning = patternMeaning(pattern);
  return `reads like “${like}”${meaning ? ` (${meaning})` : ''}`;
}

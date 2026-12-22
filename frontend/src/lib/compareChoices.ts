// How a shown text or a field's value may be compared, in the order a person looks for
// them. The engines' list is runner/src/engine/valueCompare.js VALUE_OPS (frontend
// compareChoices.test.ts checks this one against it).
export const COMPARE_CHOICES: { op: string; label: string; hint?: string }[] = [
  { op: 'equals', label: 'is exactly' },
  { op: 'notEquals', label: 'is not' },
  { op: 'contains', label: 'contains' },
  { op: 'notContains', label: 'does not contain' },
  { op: 'matches', label: 'looks like (a pattern)', hint: 'a pattern, e.g. ^\\d+ items$' },
  { op: 'numEquals', label: 'is the number', hint: 'a number, or a sum: {{SUBTOTAL}} + {{TAX}}' },
  { op: 'gt', label: 'is more than', hint: 'a number' },
  { op: 'gte', label: 'is at least', hint: 'a number' },
  { op: 'lt', label: 'is less than', hint: 'a number' },
  { op: 'lte', label: 'is at most', hint: 'a number' },
  { op: 'dateEquals', label: 'is the date', hint: 'a date, e.g. 2026-11-27 or {{TODAY}}' },
  { op: 'dateBefore', label: 'is before', hint: 'a date, or {{TODAY}}' },
  { op: 'dateAfter', label: 'is after', hint: 'a date, or {{TODAY}}' },
  { op: 'notEmpty', label: 'is not empty' },
  { op: 'empty', label: 'is empty' },
];
export const OPS_WITHOUT_EXPECTED = new Set(['empty', 'notEmpty']);
export const DATE_OPS = new Set(['dateEquals', 'dateBefore', 'dateAfter']);
export const NUMBER_OPS = new Set(['numEquals', 'gt', 'gte', 'lt', 'lte']);

/** The ways a page's address or title may be checked (`assert-page`). */
export const PAGE_CHOICES: { op: string; label: string }[] = [
  { op: 'contains', label: 'contains' },
  { op: 'equals', label: 'is exactly' },
  { op: 'notContains', label: 'does not contain' },
  { op: 'notEquals', label: 'is not' },
  { op: 'matches', label: 'looks like (a pattern)' },
  { op: 'notMatches', label: 'does not match the pattern' },
  { op: 'notEmpty', label: 'is not empty' },
  { op: 'empty', label: 'is empty' },
];
/** What a check of the page's text may ask: a pattern, or whether a plain text is there at all, shown or hidden. */
export const TEXT_CHOICES: { op: string; label: string }[] = [
  { op: 'present', label: 'is on the page (shown or hidden)' },
  { op: 'absent', label: 'is not on the page at all' },
  ...PAGE_CHOICES.filter(c => /atches$/.test(c.op)),
];
/** The parts of an address a check may be about (runner valueCompare.js PAGE_PARTS). */
export const PART_CHOICES: { part: string; label: string }[] = [
  { part: '', label: 'whole address' }, { part: 'path', label: 'path' }, { part: 'host', label: 'site (host)' }, { part: 'search', label: 'part after ?' }, { part: 'hash', label: 'part after #' }, { part: 'origin', label: 'origin' }, { part: 'hostname', label: 'site without port' }, { part: 'port', label: 'port' }, { part: 'protocol', label: 'protocol' },
];

/** The computed styles a style rule may name (runner elementFacts.js STYLE_NAMES). */
export const STYLE_CHOICES: { name: string; label: string }[] = [
  { name: 'color', label: 'Text colour' },
  { name: 'background-color', label: 'Background colour' },
  { name: 'border-top-color', label: 'Border colour' },
  { name: 'font-size', label: 'Text size' },
  { name: 'font-weight', label: 'Text weight' },
  { name: 'font-style', label: 'Text style' },
  { name: 'text-decoration-line', label: 'Text line' },
  { name: 'text-align', label: 'Text alignment' },
  { name: 'opacity', label: 'Opacity' },
];

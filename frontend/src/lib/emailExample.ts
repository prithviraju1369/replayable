// "Show it by example" for the email step: the person pastes one of the emails, selects
// the code in it, and the pattern that finds such a code again is made from that: the
// words just before it, then something shaped like what was selected. The pasted text is
// never saved; only the pattern is.
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

// What the selected part is shaped like, as a group that keeps it.
function shapeOf(part: string): string {
  if (/^\d+$/.test(part)) return `(\\d{${part.length}})`;
  if (/^[A-Za-z0-9]+$/.test(part)) return `([A-Za-z0-9]{${part.length}})`;
  if (/^[A-Za-z0-9-]+$/.test(part)) return `([A-Za-z0-9-]{${part.length}})`;
  return '(\\S+)';
}

/** The pattern for the part of `sample` from `start` to `end`, or null when nothing is selected. */
export function patternForSelection(sample: string, start: number, end: number): string | null {
  const part = sample.slice(start, end).trim();
  if (!part || /\s/.test(part) || part.length > 64) return null;
  // The words before it on the same line: at most three, and not too long.
  const line = sample.slice(0, start).split(/\r?\n/).pop() || '';
  const words = collapse(line).split(' ').filter(Boolean).slice(-3);
  while (words.join(' ').length > 40 && words.length > 1) words.shift();
  const before = words.join(' ');
  const group = shapeOf(part);
  return before ? `${before.split(' ').map(esc).join('\\s+')}\\s*${group}` : `(?:^|[^A-Za-z0-9])${group}(?![A-Za-z0-9])`;
}

/** What `pattern` keeps from `sample` (its first group, else all it matched), as a run would: line breaks are spaces. */
export function keptFrom(sample: string, pattern: string): string | null {
  try {
    const m = new RegExp(pattern).exec(collapse(sample));
    return m ? (m[1] != null ? m[1] : m[0]) : null;
  } catch { return null; }
}

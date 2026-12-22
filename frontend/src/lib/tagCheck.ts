// "A tag in the page's code" of Add step and of the test's page: a script, a meta tag, a link tag, an
// iframe or any other, by what it holds. The step is `assert-page` { what: 'tag', tag, which?, read?, op,
// value } (runner valueCompare.js); lib/stepWords.js tagSentence says how it reads.
import type { PageSpec } from './stepWords.js';

export type TagSpec = PageSpec & { what: 'tag' };
/** What can be looked at. `read`: an attribute's name, ':text' what is inside, '' the tag itself, null an attribute the person names. */
export interface TagLook { read: string | null; label: string }
export interface TagKind { tag: string; label: string; looks: TagLook[]; example: string; which?: { label: string; example: string; known: string[]; needed: boolean; note?: string } }
const ITSELF: TagLook = { read: '', label: 'The tag itself' };
const ANOTHER: TagLook = { read: null, label: 'Another attribute…' };
export const TAG_KINDS: TagKind[] = [
  { tag: 'script', label: 'Script', example: 'analytics.js', looks: [{ read: 'src', label: 'Its address (src)' }, { read: ':text', label: 'The code inside it' }, { read: ':data', label: 'Its structured data (JSON-LD)' }, ANOTHER, ITSELF] },
  { tag: 'meta', label: 'Meta (description…)', example: 'Book a room', which: { label: 'Which meta tag', example: 'description', known: ['description', 'robots', 'viewport', 'og:title', 'og:description', 'og:image', 'og:url', 'twitter:card'], needed: true }, looks: [{ read: 'content', label: 'Its content' }, ANOTHER, ITSELF] },
  { tag: 'link', label: 'Link (canonical…)', example: '/rooms', which: { label: 'Which link tag (its rel)', example: 'canonical', known: ['canonical', 'alternate', 'stylesheet', 'icon', 'preload', 'manifest'], needed: false, note: 'For other languages write alternate. Empty: every link tag.' }, looks: [{ read: 'href', label: 'Its address (href)' }, ANOTHER, ITSELF] },
  { tag: 'iframe', label: 'Iframe', example: '/chat', looks: [{ read: 'src', label: 'Its address (src)' }, ANOTHER, ITSELF] },
  { tag: 'html', label: 'Html (language)', example: 'en', looks: [{ read: 'lang', label: 'Its language (lang)' }, ANOTHER] },
];
/** Any other tag, by its name. */
export const OTHER_TAG: TagKind = { tag: '', label: 'Another tag…', example: '', looks: [{ read: ':text', label: 'The text inside it' }, ANOTHER, ITSELF] };
export const tagKindOf = (tag: unknown): TagKind => TAG_KINDS.find(k => k.tag === String(tag ?? '').toLowerCase()) ?? OTHER_TAG;

const COMPARES = [
  { op: 'contains', label: 'contains' },
  { op: 'notContains', label: 'does not contain' },
  { op: 'equals', label: 'is exactly' },
  { op: 'notEquals', label: 'is not' },
  { op: 'matches', label: 'matches a regular expression' },
  { op: 'notMatches', label: 'does not match a regular expression' },
];
/** The matches offered for what is looked at. */
export function tagOps(read: string | null | undefined, named = false): { op: string; label: string }[] {
  if (read === '') return [{ op: 'present', label: 'is on the page' }, { op: 'absent', label: 'is not on the page' }];
  return named ? [...COMPARES, { op: 'exists', label: 'is there (any value)' }, { op: 'notExists', label: 'is not there' }] : COMPARES;
}
export const TAG_OPS_WITHOUT_VALUE = new Set(['present', 'absent', 'exists', 'notExists']);
export const tagNeverOp = (op: unknown) => ['absent', 'notExists', 'notContains', 'notEquals', 'notMatches'].includes(String(op));

/** The start of a new check, and what a check becomes when its tag is changed. */
export const startTag = (kind: TagKind): TagSpec => ({ what: 'tag', tag: kind.tag, read: kind.looks[0].read ?? '', op: 'contains', value: '' });
/** As it is saved: nothing kept that the check does not use. A name copied with its brackets ("<script>") is the name. */
export function savedTag(s: TagSpec): TagSpec {
  const tag = String(s.tag ?? '').trim().replace(/^<\/?\s*|\s*\/?>$/g, '').toLowerCase();
  const itself = s.op === 'present' || s.op === 'absent';
  const which = tagKindOf(tag).which ? String(s.which ?? '').trim() : '';
  const read = String(s.read ?? '').trim();
  return { what: 'tag', tag, ...(which ? { which } : {}), ...(itself ? {} : { read: /^:/.test(read) ? read : read.toLowerCase() }), op: s.op, ...(TAG_OPS_WITHOUT_VALUE.has(String(s.op)) ? {} : { value: String(s.value ?? '').trim() }) };
}
/** What is still missing or cannot be right, in words, or null. */
export function tagProblem(spec: TagSpec): string | null {
  const s = savedTag(spec), kind = tagKindOf(s.tag), itself = s.op === 'present' || s.op === 'absent';
  if (!s.tag) return 'Write the tag’s name, such as video';
  if (!/^[a-z][a-z0-9-]{0,60}$/.test(s.tag)) return 'Write only the tag’s name, such as video, without what stands inside it';
  if (kind.which?.needed && !s.which && (itself || s.read === 'content')) return `Write which ${s.tag} tag, such as ${kind.which.example}`;
  if (s.which && /[<>="'“”]/.test(s.which)) return `Write only its name, without quotes or brackets, such as ${kind.which?.example}`;
  if (!itself && s.read !== ':text' && s.read !== ':data') { if (!s.read) return 'Write the attribute’s name, such as title'; if (!/^[a-z_@:][a-z0-9_.:@-]{0,80}$/.test(s.read)) return 'Write only the attribute’s name, such as title. Its value has a box of its own'; }
  if (TAG_OPS_WITHOUT_VALUE.has(String(s.op))) return null;
  if (!s.value) return 'Write what to look for';
  if (/atches$/.test(String(s.op))) return null;
  if (s.read === ':text' || s.read === ':data') return null;
  if (/^\s*</.test(s.value)) return 'Write only the value to look for, not the whole tag';
  if (/^(["'“]).*["'”]$/.test(s.value)) return 'Write the value without quotes around it';
  return null;
}
/** What a run does with it, for the line under the fields. */
export function tagExplained(spec: TagSpec): string {
  if (!/^[a-z][a-z0-9-]{0,60}$/.test(savedTag(spec).tag ?? '')) return 'Write the tag’s name first.';
  const s = savedTag(spec), one = `<${s.tag || 'tag'}>`;
  const address = s.read === 'src' || s.read === 'href';
  const letters = TAG_OPS_WITHOUT_VALUE.has(String(s.op)) || /atches$/.test(String(s.op)) ? '' : address || /quals$/.test(String(s.op)) ? ' Capital and small letters count.' : ' Capital and small letters do not count.';
  if (!tagNeverOp(s.op) && /^(?:canonical|description)$/i.test(String(s.which ?? ''))) return `The check waits up to 10 s for it. When the page has more than one, all of them must fit.${letters}`;
  // One tag is meant (a named meta tag, the page's html tag): nothing about "every".
  const which = s.tag === 'html' || (s.tag === 'meta' && !!s.which);
  if (which) return tagNeverOp(s.op) ? `Passes also when the page has no such tag.${letters}` : `The check waits up to 10 s for it.${letters}`;
  return tagNeverOp(s.op)
    ? `Every ${one} tag of the page is looked at: the check fails when any of them ${s.op === 'absent' ? 'is there' : 'has it'}, and passes when there is no such tag.${letters} For a tag the page adds late, put a Wait step before this check.`
    : `Every ${one} tag of the page is looked at: one that fits is enough. The check waits up to 10 s for it.${letters}`;
}

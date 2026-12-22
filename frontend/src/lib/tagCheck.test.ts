import test from 'node:test';
import assert from 'node:assert/strict';
import { TAG_KINDS, OTHER_TAG, savedTag, startTag, tagExplained, tagKindOf, tagOps, tagProblem, type TagSpec } from './tagCheck.ts';
import { pageSentence, tagSentence } from './stepWords.js';
import { TAG_OPS, pageWords, parsePageSpec } from './engine/valueCompare.js';
import { plainStep } from './stepLabels.js';
import { humanizeStepError } from './stepErrors.js';

const spec = (s: Partial<TagSpec>): TagSpec => ({ what: 'tag', ...s });
test('every choice of the form is a check the engine takes, and both word it the same', () => {
  const offered = new Set<string>();
  for (const kind of [...TAG_KINDS, OTHER_TAG]) for (const look of kind.looks) for (const o of tagOps(look.read, look.read === null)) {
    offered.add(o.op);
    const s = savedTag(spec({ tag: kind.tag || 'video', which: kind.which?.example, read: look.read ?? 'title', op: o.op, value: 'x1' }));
    assert.equal(tagProblem(s), null, JSON.stringify(s)); assert.ok(parsePageSpec(JSON.stringify(s)));
    assert.equal(tagSentence(s), pageWords(s)); assert.ok(tagExplained(s).length > 20);
  }
  assert.deepEqual([...offered].sort(), [...TAG_OPS].sort());
  for (const s of [{ tag: 'iframe', op: 'present' }, { tag: 'h1', op: 'present' }, { tag: 'link', which: 'stylesheet', read: 'href', op: 'notEquals', value: 'x' }, { tag: 'link', which: 'Canonical', op: 'absent' }]) assert.equal(pageSentence(spec(s)), pageWords(spec(s)));
});
test('what is saved holds nothing the check does not use', () => {
  assert.deepEqual(savedTag(spec({ tag: ' <Script> ', which: 'left over', read: 'SRC', op: 'contains', value: ' a.js ' })), { what: 'tag', tag: 'script', read: 'src', op: 'contains', value: 'a.js' });
  assert.deepEqual(savedTag(spec({ tag: 'meta', which: ' robots ', read: 'content', op: 'absent', value: 'x' })), { what: 'tag', tag: 'meta', which: 'robots', op: 'absent' });
  assert.equal(startTag(TAG_KINDS[0]).read, 'src'); assert.equal(tagKindOf('video'), OTHER_TAG);
});
test('what is missing is said', () => {
  const says = (s: Partial<TagSpec>) => tagProblem(spec(s));
  assert.equal(says({ tag: '', op: 'present' }), 'Write the tag’s name, such as video');
  assert.match(says({ tag: 'script src=x', op: 'present' })!, /only the tag’s name/);
  assert.equal(says({ tag: 'meta', read: 'content', op: 'contains', value: 'x' }), 'Write which meta tag, such as description');
  assert.equal(says({ tag: 'meta', read: 'charset', op: 'exists' }), null);
  assert.equal(says({ tag: 'script', read: 'src', op: 'contains', value: ' ' }), 'Write what to look for');
  assert.match(says({ tag: 'script', read: 'src', op: 'contains', value: '<script src="a.js">' })!, /not the whole tag/);
  assert.match(says({ tag: 'script', read: 'src', op: 'equals', value: '"a.js"' })!, /without quotes/);
  assert.equal(says({ tag: 'script', read: ':text', op: 'contains', value: '"Hotel"' }), null, 'code has quotes of its own');
  assert.match(says({ tag: 'meta', which: 'my "x"', read: 'content', op: 'contains', value: 'a' })!, /without quotes/); assert.equal(tagExplained(spec({ tag: '', op: 'present' })), 'Write the tag’s name first.');
  assert.match(says({ tag: 'script', read: 'data-x="1"', op: 'exists' })!, /attribute’s name/);
});
test('the step and its failure read as sentences', () => {
  const step = (s: Partial<TagSpec>) => plainStep({ action_type: 'assert-page', value: JSON.stringify(spec(s)) } as any);
  assert.equal(step({ tag: 'script', read: 'src', op: 'contains', value: 'a.js' }), 'Check that a script tag has an address that contains “a.js”');
  assert.equal(step({ tag: 'meta', which: 'robots', read: 'content', op: 'notContains', value: 'noindex' }), 'Check that the meta tag “robots” does not have content that contains “noindex”');
  assert.equal(plainStep({ action_type: 'assert-page', value: '{"what":"title","op":"equals","value":"Cart"}' } as any), 'Check that the page title is “Cart”');
  const said = 'A script tag should have an address that contains “gtm.js” (none of the 2 fits: “/a.js”, “https://www.googletagmanager.com/gtag/js?id=G-ABC1234567”)';
  assert.equal(humanizeStepError(said)?.summary, said, 'not cut off');
  assert.equal(humanizeStepError('The meta tag “robots” should not have content that contains “noindex” (it has: “NOINDEX”)')?.summary.endsWith('(it has: “NOINDEX”)'), true);
  const long = `The page title should be “Cart” (it is “${'Blue mug '.repeat(20).trim()}”)`; assert.equal(humanizeStepError(long)?.summary, long);
});

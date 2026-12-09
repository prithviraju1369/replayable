import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lookValue, percentOf, percentRefusal, SHARE, HALF_WORDS } from './looksValue.ts';
import { withParts } from './partsLeftOut.ts';

// As the editor saves (components/LooksSameEditor.tsx): the choice, then the parts left out.
const save = (parsed: Record<string, unknown>, choice: { strictness: string; percent?: string; whole: boolean }, parts: string[], names: Record<string, string> = {}) =>
  JSON.stringify(withParts(lookValue(parsed, choice), parts, names, { keepEmptyIgnore: true }));

test('a step as recorded saves as it always did: the same text, key for key', () => {
  const recorded = { target: 'the card', ignore: [], strictness: 'normal' };
  assert.equal(save(recorded, { strictness: 'exact', whole: false }, ['#clock']), JSON.stringify({ ...recorded, ignore: ['#clock'], strictness: 'exact' }));
  assert.equal(save(recorded, { strictness: 'normal', whole: false }, []), JSON.stringify(recorded));
});

test('"Up to a percentage I choose": the share at normal\'s sensitivity; a level chosen in its place decides alone', () => {
  const page = { target: '', ignore: ['.clock'], strictness: 'loose' };
  assert.deepEqual(JSON.parse(save(page, { strictness: SHARE, percent: '2', whole: false }, ['.clock'])), { target: '', ignore: ['.clock'], strictness: 'normal', mayDiffer: { share: 0.02 } });
  assert.deepEqual(JSON.parse(save(page, { strictness: SHARE, percent: '0,5', whole: false }, ['.clock'])).mayDiffer, { share: 0.005 });
  assert.deepEqual(JSON.parse(save(page, { strictness: SHARE, percent: '33.33', whole: false }, ['.clock'])).mayDiffer, { share: 0.3333 });
  // A step from code shows its own number under the same choice, and keeps it when saved so.
  const fromCode = { target: '', ignore: ['.clock'], strictness: 'normal', whole: true, mayDiffer: { share: 0.02 } };
  assert.equal(percentOf(fromCode), 2);
  assert.equal(save(fromCode, { strictness: SHARE, percent: String(percentOf(fromCode)), whole: true }, ['.clock']), JSON.stringify(fromCode));
  assert.deepEqual(JSON.parse(save(fromCode, { strictness: 'loose', whole: true }, ['.clock'])), { target: '', ignore: ['.clock'], strictness: 'loose', whole: true });
  assert.equal(percentOf({ mayDiffer: { share: 0.7 } }), null, 'half or more is no share (the engine drops it)');
  assert.equal(percentOf({ strictness: 'normal' }), null);
});

test('the whole page, top to bottom, is written only when ticked', () => {
  const page = { target: '', ignore: [], strictness: 'normal' };
  assert.equal(JSON.parse(save(page, { strictness: 'normal', whole: true }, [])).whole, true);
  assert.equal('whole' in JSON.parse(save({ ...page, whole: true }, { strictness: 'normal', whole: false }, [])), false);
});

test('a percentage outside 0.01 to 49 is refused in words; half or more could never fail', () => {
  for (const ok of ['0.01', '2', '49', '1,5']) assert.equal(percentRefusal(ok), null, ok);
  for (const bad of ['', 'two', '0', '0.001', '49.5']) assert.equal(percentRefusal(bad), 'Write a number from 0.01 to 49.', bad);
  for (const half of ['50', '75', '100']) assert.equal(percentRefusal(half), HALF_WORDS, half);
  assert.equal(HALF_WORDS, 'Half the picture or more could change: the check could not fail');
  // A step from code whose code lets nothing differ keeps its 0.
  assert.equal(percentRefusal('0', { allowZero: true }), null);
});

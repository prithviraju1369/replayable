import test from 'node:test';
import assert from 'node:assert/strict';
import { patternForSelection, keptFrom } from './emailExample.ts';

const email = 'Hello Ana,\n\nYour code is 482913. It lasts ten minutes.\nOrder ref: AB-12-9X\n\nThanks,\nLinen Shop';
const select = (text: string) => { const at = email.indexOf(text); return [at, at + text.length] as const; };

test('a code selected in a pasted email becomes a pattern that finds the next code too', () => {
  const pattern = patternForSelection(email, ...select('482913'))!;
  assert.equal(pattern, 'Your\\s+code\\s+is\\s*(\\d{6})');
  assert.equal(keptFrom(email, pattern), '482913');
  assert.equal(keptFrom('Hi Bo, your order 111111 shipped. Your code\nis 905512.', pattern), '905512', 'the words before it tell it from other numbers; a line break is a space');
  assert.equal(keptFrom('No code here', pattern), null);
  const ref = patternForSelection(email, ...select('AB-12-9X'))!;
  assert.equal(ref, 'Order\\s+ref:\\s*([A-Za-z0-9-]{8})');
  assert.equal(keptFrom(email, ref), 'AB-12-9X');
});

test('with no words before it, the code stands alone; nothing or several words selected gives no pattern', () => {
  const alone = patternForSelection('482913\nis your code', 0, 6)!;
  assert.equal(keptFrom('Use 771204 to sign in', alone), '771204');
  assert.equal(keptFrom('ref1234567890', alone), null, 'not the middle of a longer code');
  assert.equal(patternForSelection(email, 5, 5), null);
  assert.equal(patternForSelection(email, ...select('code is 482913')), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { withPartLeftOut, leavesWholePage, cleanPartName, WHOLE_PAGE_WORDS, MAX_PARTS } from './partsLeftOut.js';

const scan = JSON.stringify({ standard: 'wcag21aa', failOn: 'serious', known: ['image-alt #logo'] });

test('a place a run found a problem at becomes a part left out, with the words it is read by; the rest of the scan stays', () => {
  const v = JSON.parse(withPartLeftOut(scan, ' #chat ', 'the chat window'));
  assert.deepEqual(v, { standard: 'wcag21aa', failOn: 'serious', known: ['image-alt #logo'], ignore: ['#chat'], partNames: { '#chat': 'the chat window' } });
  // Twice the same part: once, and its first words stay.
  const again = JSON.parse(withPartLeftOut(JSON.stringify(v), '#chat', 'another name'));
  assert.deepEqual(again.ignore, ['#chat']);
  assert.deepEqual(again.partNames, { '#chat': 'the chat window' });
  // A part from code (no words) keeps none; a new one is added after it.
  const fromCode = JSON.parse(withPartLeftOut(JSON.stringify({ ignore: ['.toast'] }), 'iframe#ads', ''));
  assert.deepEqual(fromCode, { ignore: ['.toast', 'iframe#ads'] });
});

test('the whole page is refused in words, also inside a list; an empty or unreadable step or selector is refused', () => {
  for (const sel of ['html', 'BODY', ':root', '*', '#chat, body']) {
    assert.equal(leavesWholePage(sel), true, sel);
    assert.throws(() => withPartLeftOut(scan, sel, 'x'), (e) => e.code === 'BAD_INPUT' && e.message === WHOLE_PAGE_WORDS, sel);
  }
  assert.equal(leavesWholePage('body > #chat'), false);
  assert.equal(leavesWholePage('.html'), false);
  for (const sel of ['', '   ', 'a\nb', 'x'.repeat(501)]) assert.throws(() => withPartLeftOut(scan, sel, ''), (e) => e.code === 'BAD_INPUT', JSON.stringify(sel).slice(0, 20));
  assert.throws(() => withPartLeftOut('{oops', '#chat', ''), (e) => e.code === 'BAD_INPUT' && /cannot be read/.test(e.message));
});

// "html > body", "body *" and "body > *" were once taken as a part: the first failed the step only when
// it ran, the other two passed a scan that had looked at nothing in the page. The cases are read by
// the dashboard's test of its own copy as well (frontend/src/lib/partsLeftOut.test.ts).
test('the whole page under another spelling is the whole page; what only names it in a text or looks like it is a part', () => {
  const cases = JSON.parse(fs.readFileSync(new URL('./partsLeftOut.cases.json', import.meta.url), 'utf8'));
  assert.ok(cases.wholePage.length >= 20 && cases.aPart.length >= 20);
  for (const sel of cases.wholePage) {
    assert.equal(leavesWholePage(sel), true, sel);
    assert.throws(() => withPartLeftOut(scan, sel, 'x'), (e) => e.code === 'BAD_INPUT' && e.message === WHOLE_PAGE_WORDS, sel);
  }
  for (const sel of cases.aPart) {
    assert.equal(leavesWholePage(sel), false, sel);
    assert.deepEqual(JSON.parse(withPartLeftOut(scan, sel, '')).ignore, [sel], sel);
  }
  // Text that is no selector at all is read without an error (the engine names it when the scan runs).
  for (const sel of ['#a[', '((', '"', '\\', ',,', '> >', ')', '+', null, undefined]) assert.equal(leavesWholePage(sel), false, String(sel));
});

test('at most as many parts as the engine reads', () => {
  const full = JSON.stringify({ ignore: Array.from({ length: MAX_PARTS }, (_, i) => `#p${i}`) });
  assert.throws(() => withPartLeftOut(full, '#one-more', ''), (e) => e.code === 'BAD_INPUT' && /at most 20 parts/.test(e.message));
  // One already there is no new part.
  assert.equal(JSON.parse(withPartLeftOut(full, '#p3', '')).ignore.length, MAX_PARTS);
});

test('the words of a part are one plain line, cut short', () => {
  assert.equal(cleanPartName('  the\nchat\u0000 window '), 'the chat window');
  assert.equal(cleanPartName('x'.repeat(80)).length, 60);
  assert.equal(cleanPartName(null), '');
});

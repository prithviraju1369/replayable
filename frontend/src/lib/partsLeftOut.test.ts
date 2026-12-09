import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { partNameOf, partOfPlace, shownNames, readParts, withParts, partRefusal, leavesWholePage, WHOLE_PAGE_WORDS, WHOLE_PICTURE_WORDS, TOO_MANY_WORDS, MAX_PARTS } from './partsLeftOut.ts';
import { scanValue } from './scanValue.ts';

test('a part reads by a plain name, never by its selector', () => {
  assert.equal(partNameOf('#chat-window'), 'the chat window');
  assert.equal(partNameOf('.toast.toast-success'), 'the toast');
  assert.equal(partNameOf('[data-testid="filterButton"]'), 'the filter button');
  assert.equal(partNameOf('iframe[title="Chat with us"]'), 'the frame “Chat with us”');
  assert.equal(partNameOf('main > section:nth-child(2) > img'), 'the image');
  assert.equal(partNameOf('div.css-1x2y3z'), 'a part of the page', 'a class a tool made is no name');
  assert.equal(partNameOf('#ad > .banner'), 'the banner', 'the element itself, not what it sits in');
});

test('where a run found a problem → the part to leave out, named by the page\'s own words for it', () => {
  assert.deepEqual(partOfPlace({ where: '#chat', html: '<div id="chat" aria-label="Chat with us">' }), { selector: '#chat', name: 'the part “Chat with us”' });
  assert.deepEqual(partOfPlace({ where: '.price', html: '<span class="price">$9</span>' }), { selector: '.price', name: 'the price' });
  assert.deepEqual(partOfPlace({ where: '#logo', html: '<img id="logo" src="a.png">' }), { selector: '#logo', name: 'the logo' });
  // Inside a frame: the frame is the part (a chain is no selector a page reads).
  assert.deepEqual(partOfPlace({ where: 'iframe#support >> .send', html: '<button class="send">' }), { selector: 'iframe#support', name: 'the support' });
  assert.equal(partOfPlace({ where: '', html: '<p>' }), null);
});

test('the same words twice are told apart; a part\'s own words win over a name from its selector', () => {
  assert.deepEqual(shownNames(['#a', '.toast', '.cookie-banner'], { '#a': 'the chat window' }), ['the chat window', 'the toast', 'the cookie banner']);
  assert.deepEqual(shownNames(['.col-6'], {}), ['a part of the page'], 'a class with a number in it is a layout\'s, no name');
  assert.deepEqual(shownNames(['.toast', 'div.toast'], {}), ['the toast (1)', 'the toast (2)']);
});

test('the whole page is refused in words; so is a part past the most a step leaves out', () => {
  for (const sel of ['html', 'body', ':root', '*', ' BODY ', '#a, html']) assert.equal(leavesWholePage(sel), true, sel);
  assert.equal(leavesWholePage('body > #chat'), false);
  assert.equal(partRefusal('body', []), WHOLE_PAGE_WORDS);
  assert.equal(WHOLE_PAGE_WORDS, 'That leaves the whole page out: nothing would be scanned.');
  assert.equal(partRefusal('html', [], 'picture'), WHOLE_PICTURE_WORDS);
  assert.equal(partRefusal('#chat', []), null);
  const full = Array.from({ length: MAX_PARTS }, (_, i) => `#p${i}`);
  assert.equal(partRefusal('#one-more', full), TOO_MANY_WORDS);
  assert.equal(partRefusal('#p1', full), null, 'already there');
});

// "html > body", "body *" and "body > *" were once taken by the dialog: the first failed the step only
// when it ran, the other two passed a scan that had looked at nothing in the page. The cases are the
// server's (it checks the same when a part is left out from a run's page), so the two cannot come apart.
test('the whole page under another spelling is refused too, for a scan and for a picture; what only looks like it is a part', () => {
  const cases = JSON.parse(fs.readFileSync(new URL('../../../backend/src/lib/partsLeftOut.cases.json', import.meta.url), 'utf8')) as { wholePage: string[]; aPart: string[] };
  assert.ok(cases.wholePage.length >= 20 && cases.aPart.length >= 20);
  for (const sel of cases.wholePage) {
    assert.equal(leavesWholePage(sel), true, sel);
    assert.equal(partRefusal(sel, []), WHOLE_PAGE_WORDS, sel);
    assert.equal(partRefusal(sel, [], 'picture'), WHOLE_PICTURE_WORDS, sel);
  }
  for (const sel of cases.aPart) {
    assert.equal(leavesWholePage(sel), false, sel);
    assert.equal(partRefusal(sel, []), null, sel);
  }
  // Text that is no selector at all is read without an error (the engine names it when the scan runs).
  for (const sel of ['#a[', '((', '"', '\\', ',,', '> >', ')', '+']) assert.equal(leavesWholePage(sel), false, sel);
});

test('parts and their words are written only when there are some; a value saved unchanged keeps its text', () => {
  const read = readParts({ ignore: [' #chat ', '', 3, '.toast'], partNames: { '#chat': 'the chat window', '#gone': 'x' } });
  assert.deepEqual(read, { parts: ['#chat', '.toast'], names: { '#chat': 'the chat window' } });
  const scan = { standard: 'wcag21aa', failOn: 'serious', known: ['image-alt #logo'] };
  // A scan of today: nothing new is written.
  assert.equal(JSON.stringify(withParts(scanValue(scan, { standard: 'wcag21aa', failOn: 'serious', known: ['image-alt #logo'], bestPractice: false }), [], {})), JSON.stringify(scan));
  assert.deepEqual(withParts(scanValue(scan, { standard: 'wcag22aa', failOn: 'all', known: [], bestPractice: true }), ['#chat'], { '#chat': 'the chat window', '#old': 'gone' }),
    { standard: 'wcag22aa', failOn: 'all', known: [], bestPractice: true, ignore: ['#chat'], partNames: { '#chat': 'the chat window' } });
  // Unticked, taken out: the keys go.
  assert.deepEqual(withParts(scanValue({ ...scan, bestPractice: true, ignore: ['#chat'], partNames: { '#chat': 'x' } }, { ...scan, bestPractice: false }), [], {}), scan);
  // A picture step always says `ignore`, in its own place.
  assert.equal(JSON.stringify(withParts({ target: '', ignore: ['#a'], strictness: 'normal' }, [], {}, { keepEmptyIgnore: true })), JSON.stringify({ target: '', ignore: [], strictness: 'normal' }));
});

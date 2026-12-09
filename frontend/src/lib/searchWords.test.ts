import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { searchEntries, searchAnswer, SEARCH_ANSWERS, SETTINGS_SECTIONS, matches, tagEntry, goToRows, placeName } from './searchWords.ts';
import { FEATURE_GUIDE, FIRST_TESTS, QA_WORDS } from './featureGuide.ts';

const SEARCH_ENTRIES = searchEntries({ FEATURE_GUIDE, FIRST_TESTS, QA_WORDS });

const here = path.dirname(fileURLToPath(import.meta.url));
const find = (typed: string) => SEARCH_ENTRIES.filter(e => matches(e, typed));

test('a QA word finds the thing it is called here, and where it opens', () => {
  const want: [string, string, string][] = [
    ['assertion', 'a check', '/guide#checks'], ['test case', 'a test', '/projects'], ['test suite', 'a batch', '/batches'], ['test cycle', 'a batch', '/batches'],
    ['regression', 'a tag', '/batches'], ['smoke', 'a tag', '/batches'], ['defect', 'a bug', '/traceability'], ['requirement', 'a story', '/traceability'],
    ['retry', 'Try again', '/guide#edit'], ['data-driven', 'dataset', '/datasets'], ['mock', 'Pretend the server answers something', '/guide#advanced-steps'],
    ['stub', 'Pretend the server answers something', '/guide#advanced-steps'], ['selector', 'Technical details', '/guide#steps'], ['locator', 'Technical details', '/guide#steps'],
    ['baseline', 'accepted screenshot', '/guide#checks'], ['test plan', 'a batch', '/batches'], ['runner', 'computer', '/workers'],
  ];
  for (const [typed, here_, to] of want) {
    const hit = find(typed).find(e => e.group === 'Words a tester may know');
    assert.ok(hit, typed);
    assert.ok(hit!.label.includes(here_), `${typed}: ${hit!.label}`);
    assert.equal(hit!.to, to, typed);
  }
});

test('the search answers a tester\'s word in plain words: no word that needs another word', () => {
  // The second review of 2026-12-06 (N5): "Assertion: here called Check (one line inside a check is a rule)" brought in "rule".
  assert.equal(searchAnswer(QA_WORDS.find(w => w.term === 'Assertion')!), 'Assertion: here a check (what must be true on the page)');
  assert.equal(searchAnswer(QA_WORDS.find(w => w.term === 'Regression, smoke')!), 'Regression, smoke: here a tag, such as smoke');
  assert.equal(searchAnswer(QA_WORDS.find(w => w.term === 'Test suite, test cycle')!), 'Test suite, test cycle: here a batch');
  for (const w of QA_WORDS) {
    assert.ok(SEARCH_ANSWERS[w.term], `no plain answer for “${w.term}”`);
    assert.ok(!/here called|\brule\b|share a tag/.test(searchAnswer(w)), searchAnswer(w));
    assert.ok(searchAnswer(w).length <= 68, `too long for one line of the search box: ${searchAnswer(w)}`);
  }
  assert.deepEqual(Object.keys(SEARCH_ANSWERS).filter(t => !QA_WORDS.some(w => w.term === t)), [], 'an answer for a word the guide no longer lists');
});

test('validation, flaky and skipped are found too, and say what Replayable shows', () => {
  const word = (typed: string) => find(typed).find(e => e.group === 'Words a tester may know');
  assert.deepEqual([word('validation')!.label, word('validation')!.to], ['Validation: here a check (what must be true on the page)', '/guide#checks']);
  assert.deepEqual([word('flaky')!.label, word('flaky')!.to], ['Flaky test: here “Try again when a run fails” (retry)', '/guide#edit']);
  assert.equal(word('skipped')!.label, 'Skipped: here a step says “Not checked” or “Not shown, left out”');
  for (const e of SEARCH_ENTRIES.filter(e => e.group === 'Words a tester may know')) assert.ok(e.label.length <= 68, `too long for one line of the search box: ${e.label}`);
  assert.equal(word('skipped')!.to, '/guide#run');
});

test('the guide\'s parts and the sections of Settings are found by what a person types', () => {
  assert.equal(find('first five')[0].to, '/guide#first-tests');
  assert.ok(find('checkout').some(e => e.to === '/guide#first-tests'));
  assert.ok(find('database').some(e => e.to === '/guide#advanced-steps'));
  assert.ok(find('slack').some(e => e.to === '/settings#notifications'));
  assert.ok(find('invite').some(e => e.to === '/settings#members'));
  assert.ok(find('password').some(e => e.to === '/settings#profile'));
  assert.ok(find('schedule').some(e => e.to === '/workers'));
  assert.deepEqual(find('zzzz'), []);
  // several words in any order
  assert.ok(matches({ label: 'Settings: API keys', group: 'Settings', keywords: 'token' }, 'keys settings'));
});

test('every Settings section the search opens exists on the page under that id', () => {
  const dir = path.join(here, '..');
  const text = ['pages/Settings.tsx', ...fs.readdirSync(path.join(dir, 'components')).filter(f => /Section\.tsx$/.test(f)).map(f => `components/${f}`)].map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const s of SETTINGS_SECTIONS) assert.ok(text.includes(`id="${s.id}"`), `no section with id="${s.id}"`);
  const menu = /const SECTIONS[^=]*= \[([\s\S]*?)\n\];/.exec(text);
  assert.ok(menu, 'the page has its own menu of sections');
  for (const s of SETTINGS_SECTIONS) assert.ok(menu![1].includes(`['${s.id}', '${s.label}']`), `the page calls it differently: ${s.id}`);
});

test('a tag opens Batches on that tag', () => {
  assert.deepEqual([tagEntry('smoke test').label, tagEntry('smoke test').to], ['Tag: smoke test', '/batches?tag=smoke%20test']);
});

// The third look of 2026-12-07 (finding 10): "flaky", "validation" and "delete account" gave one line and no place to go.
test('a tester\'s word and a section of Settings come with a "Go to" row that names the place', () => {
  const guide = { FEATURE_GUIDE, FIRST_TESTS, QA_WORDS };
  const rows = (typed: string, already: string[] = []) => goToRows(find(typed), guide, already).map(e => [e.label, e.to]);
  assert.deepEqual(rows('flaky'), [['The guide, “Changing a recorded test”', '/guide#edit']]);
  assert.deepEqual(rows('validation'), [[placeName('/guide#checks', guide), '/guide#checks']]);
  assert.match(placeName('/guide#checks', guide), /^The guide, “.+”$/);
  assert.deepEqual(rows('delete account'), [['Settings, “Delete my account”', '/settings#delete-account']]);
  assert.deepEqual(rows('test suite'), [['Batches', '/batches']]);
  // a place the "Go to" group lists anyway is not said twice; two words that open one place give one row
  assert.deepEqual(rows('test suite', ['/batches']), []);
  assert.equal(rows('smoke').filter(r => r[1] === '/batches').length, 1);
  // every word and every section has a place with a name
  for (const e of SEARCH_ENTRIES.filter(e => e.group === 'Words a tester may know' || e.group === 'Settings')) assert.ok(placeName(e.to, guide), `no name for ${e.to}`);
  assert.deepEqual(goToRows(find('first five'), guide), [], 'a part of the guide is its own destination');
});

test('dynamic, placeholder, variable, date, today and random all find the Dynamic placeholders page', () => {
  for (const typed of ['dynamic', 'placeholder', 'variable', 'date', 'today', 'random']) {
    const hit = find(typed).find(e => e.to === '/dynamic-placeholders');
    assert.ok(hit, typed);
  }
  assert.equal(placeName('/dynamic-placeholders', { FEATURE_GUIDE, FIRST_TESTS, QA_WORDS }), 'Dynamic placeholders');
});

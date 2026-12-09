import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FEATURE_GUIDE, FIRST_TESTS, QA_WORDS, GUIDE_SCHEDULES_WHERE, guideNames } from './featureGuide.ts';
import { saysForm, sentAsForm } from './apiCallEdit.ts';

const here = path.dirname(fileURLToPath(import.meta.url));

test('the guide names every step of "Add step" as the dialog names it', () => {
  const dialog = fs.readFileSync(path.join(here, '../components/AddStepDialog.tsx'), 'utf8');
  const block = dialog.slice(dialog.indexOf('const ACTION_TYPES'), dialog.indexOf('];', dialog.indexOf('const ACTION_TYPES')));
  const labels = Array.from(block.matchAll(/label: (?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g)).map(m => (m[1] ?? m[2]).replace(/\\'/g, "'"));
  assert.ok(labels.length >= 15, `read ${labels.length} labels`);
  assert.deepEqual(guideNames('steps'), labels);
});

test('the guide names every entry of the recorder\'s "+ Add check" menu as the menu names it', (t) => {
  // The menu's list lives in checkMenu.js since recorder 1.0.32 (in RecordingToolbar.jsx before that).
  const dir = path.join(here, '../../../../replayable-recorder/src/overlay/components');
  const toolbar = [path.join(dir, 'checkMenu.js'), path.join(dir, 'RecordingToolbar.jsx')].find(f => fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('export const CHECK_MENU'));
  if (!toolbar) { t.skip('the recorder\'s repository is not beside this one'); return; }
  const src = fs.readFileSync(toolbar, 'utf8');
  const block = src.slice(src.indexOf('export const CHECK_MENU'), src.indexOf('];', src.indexOf('export const CHECK_MENU')));
  const labels = Array.from(block.matchAll(/label: '((?:[^'\\]|\\.)*)'/g)).map(m => m[1]);
  assert.equal(labels.length, 5, 'two ways to check and three tools');
  // Every entry of the menu is explained under its own name (the guide also explains what a card offers beyond that).
  for (const label of labels) assert.ok(guideNames('checks').includes(label), label);
});

test('every entry says what it does and how', () => {
  for (const s of FEATURE_GUIDE) {
    assert.ok(s.title && s.where && s.intro && s.items.length > 0, s.id);
    for (const i of s.items) assert.ok(i.name && i.does.length > 10 && i.how.length > 0 && i.how.every(h => h.length > 3), `${s.id}: ${i.name}`);
  }
});

const item = (name: string) => FEATURE_GUIDE.flatMap(s => s.items).find(i => i.name === name)!;

test('the rules said to be added on the test\'s page are in its "Add a rule…" list, under the same words', () => {
  const editor = fs.readFileSync(path.join(here, '../components/ListCheckEditor.tsx'), 'utf8');
  const block = editor.slice(editor.indexOf('const NEW_RULES'), editor.indexOf('\n  ];', editor.indexOf('const NEW_RULES')));
  const labels = Array.from(block.matchAll(/label: (?:'((?:[^'\\]|\\.)*)'|`([^`]*)`)/g)).map(m => (m[1] ?? m[2]).toLowerCase());
  const said = /Rules that are needed less often \(([^)]*)\) are added on the test’s page/.exec(item('Several values together').more || '');
  assert.ok(said, 'the guide says which rules');
  const rules = said![1].split(', ');
  assert.deepEqual(rules, ['in sequence', 'at least one', 'none of them', 'exactly these']);
  for (const r of rules) assert.ok(labels.some(l => l.startsWith(r)), r);
});

test('the guide\'s words for form fields are what the API editor sends as form fields', () => {
  const more = item('Ask a server directly (API)').more || '';
  const header = /the header (Content-Type): ([^\s]+) and the fields written as (\{ "name": "value" \})/.exec(more);
  assert.ok(header, more);
  assert.equal(saysForm([[header![1], header![2]]]), true);
  assert.equal(sentAsForm({ stored: undefined, headers: [[header![1], header![2]]], text: header![3], hasBody: true, changed: true }), true);
});

test('the block says how to act once for each thing found', () => {
  assert.match(item('A block: repeat steps, or run them only if…').does, /repeats them while something is shown: for example once for each row shown, acting on the first one each time\.$/);
});

test('the guide says the known fault, the comparison and "Fail a step when the page…" as the test page says them', async () => {
  const { MARK_LABEL, removeLabel } = await import('./knownFault.js');
  const { FAIL_WHEN_HEADING } = await import('./failWhen.ts');
  const page = fs.readFileSync(path.join(here, '../pages/SessionDetail.tsx'), 'utf8');
  assert.ok(item('A known issue').how[0].includes(`“${MARK_LABEL}”`));
  assert.ok(item('A known issue').how[1].includes(`“${removeLabel([], { why: 'x' }).label}”`));
  assert.ok(page.includes('>Compare it with another value</MenuItem>') && item('Compare it with another value').how[0].includes('“Compare it with another value”'));
  assert.ok(item(FAIL_WHEN_HEADING).how[0].includes(`“${FAIL_WHEN_HEADING}”`));
  // The warn-only line is named as the step's menu names it now.
  const { WARN_ONLY_LABEL } = await import('./knownFault.js');
  assert.ok(item('A step that may or may not be there').how[0].includes(`“${WARN_ONLY_LABEL}”`));
});

test('the first five tests come before the tables, each with what to record and what to check', () => {
  assert.deepEqual(FIRST_TESTS.map(t => t.title), ['Sign in', 'Search', 'Add to basket', 'Checkout', 'Contact form']);
  for (const t of FIRST_TESTS) assert.ok(t.record.length > 0 && t.check.length > 0, t.title);
  const page = fs.readFileSync(path.join(here, '../pages/Guide.tsx'), 'utf8');
  assert.ok(page.indexOf('Your first five tests') > 0 && page.indexOf('Your first five tests') < page.indexOf('FEATURE_GUIDE.map(s => {'), 'the first tests are above the tables');
  // the recorder's own words, not older ones
  const all = JSON.stringify(FIRST_TESTS);
  assert.match(all, /Record this site/); assert.match(all, /\+ Add check/); assert.doesNotMatch(all, /selector|assertion|validation/i);
});

test('the steps the dialog lists under "Advanced" are the guide\'s "Advanced steps", and no other', () => {
  const dialog = fs.readFileSync(path.join(here, '../components/AddStepDialog.tsx'), 'utf8');
  const block = dialog.slice(dialog.indexOf('const ACTION_TYPES'), dialog.indexOf('];', dialog.indexOf('const ACTION_TYPES')));
  // an entry with an `example` line is one the dialog puts under "Advanced"
  const advancedThere = block.split('\n').filter(l => /label: /.test(l) && /example: /.test(l)).map(l => /label: (?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/.exec(l)!).map(m => (m[1] ?? m[2]).replace(/\\'/g, "'"));
  assert.ok(advancedThere.length >= 5, `read ${advancedThere.length}`);
  const advancedHere = FEATURE_GUIDE.flatMap(s => s.items.filter(i => i.advanced).map(i => i.name));
  assert.deepEqual(advancedHere, advancedThere);
  for (const name of ['Check something on the page', 'Click', 'Type into a field', 'Wait']) assert.ok(!advancedHere.includes(name), name);
});

test('the words a tester may know: each has the word used here and a place the search can open', () => {
  const want = ['assertion', 'test case', 'test suite', 'test cycle', 'regression', 'smoke', 'defect', 'requirement', 'retry', 'data-driven', 'mock', 'stub', 'locator', 'selector', 'baseline', 'test plan'];
  const terms = QA_WORDS.map(w => w.term.toLowerCase()).join(' | ');
  for (const w of want) assert.ok(terms.includes(w), w);
  const anchors = new Set(['first-tests', 'advanced-steps', 'words', ...FEATURE_GUIDE.map(s => s.id)]);
  for (const w of QA_WORDS) {
    assert.ok(w.here && w.where && w.to.startsWith('/'), w.term);
    if (w.to.startsWith('/guide#')) assert.ok(anchors.has(w.to.slice(7)), `${w.term} opens ${w.to}`);
  }
});

test('schedules: the guide says where they are set, in the sentence every page uses', () => {
  const links = fs.readFileSync(path.join(here, 'links.ts'), 'utf8');
  assert.ok(links.includes(`'${GUIDE_SCHEDULES_WHERE}'`), 'links.ts SCHEDULES_WHERE is the same sentence');
  assert.deepEqual(item('Schedules').how, [GUIDE_SCHEDULES_WHERE]);
  assert.equal(item('Schedules').link?.to, 'download');
});

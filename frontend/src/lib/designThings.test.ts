// The things a design check compares and the small rules of the test page and the run's design report.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { THING_GROUPS, THING_IDS, DEFAULT_THINGS, THING_LABELS, GROUP_LABELS, propertyLabel, choiceSaid, groupLikeParts, designStepLabel, toggleThing, partsOfCheck, setPartOff, setFirstSelector, effectiveThings, withOwnThings, withoutOwnThings, thingsLine, designsIntro, formatDesignValue, readColour, lastRunLine, partOutcome, reportHeaderLine, designReportText, figmaLinkOf, partState, groupCount } from './designThings.ts';

test('19 things in five groups, the standard set is colour, typography and border', () => {
  assert.deepEqual(Object.keys(THING_GROUPS), ['color', 'typography', 'border', 'size', 'spacing']);
  assert.equal(THING_IDS.length, 19);
  assert.equal(new Set(THING_IDS).size, 19);
  assert.equal(DEFAULT_THINGS.length, 15);
  assert.ok(THING_IDS.every(id => THING_LABELS[id]));
  assert.deepEqual(Object.values(GROUP_LABELS), ['Colour', 'Typography', 'Border', 'Size', 'Spacing']);
  assert.deepEqual(groupCount(['fontSize', 'color'], 'typography'), { on: 1, of: 9 });
});

test('THING_GROUPS is a plain literal the server can read as text', () => {
  const src = fs.readFileSync(new URL('./designThings.ts', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('export const THING_GROUPS = {'), src.indexOf('};', src.indexOf('export const THING_GROUPS')));
  assert.match(block, /color: \['color', 'backgroundColor', 'opacity'\],\n\s+typography: \['fontFamily'/);
});

test('a row\'s property reads as the thing or its side', () => {
  assert.equal(propertyLabel('fontSize'), 'Font size');
  assert.equal(propertyLabel('paddingLeft'), 'Left padding');
  assert.equal(propertyLabel('borderTopLeftRadius'), 'Top left corner');
  assert.equal(propertyLabel('boxShadow'), 'Box shadow');
});

test('ticks keep the order and the last one stays', () => {
  assert.deepEqual(toggleThing(['fontSize'], 'color'), ['color', 'fontSize']);
  assert.equal(toggleThing(['fontSize'], 'fontSize'), null);
  assert.deepEqual(toggleThing(['color', 'fontSize'], 'color'), ['fontSize']);
});

const OLD = { elementSelector: '#a', elementSelectors: ['#a', '.b'], elementText: 'Add', elementLabel: 'the button “Add”', figmaFileKey: 'KEY', figmaNodeId: '1:50' };

test('an older check has one part made of its top-level fields', () => {
  assert.deepEqual(partsOfCheck(OLD), [{ key: 'p1', elementSelector: '#a', elementSelectors: ['#a', '.b'], elementText: 'Add', elementLabel: 'the button “Add”', off: false }]);
  const two = { ...OLD, parts: [{ key: 'p1', elementSelector: '#a' }, { key: 'p2', elementSelector: '#b', off: true }] };
  assert.deepEqual(partsOfCheck(two).map(p => [p.key, p.off, p.elementSelectors]), [['p1', false, ['#a']], ['p2', true, ['#b']]]);
});

test('switching a part off writes a parts list and keeps the top level equal to the first part', () => {
  const next = setPartOff(OLD, 'p1', true);
  assert.equal(next.parts[0].off, true);
  assert.equal(next.elementSelector, '#a');
  assert.equal(setPartOff(next, 'p1', false).parts[0].off, undefined);
  const selected = setFirstSelector({ ...OLD, parts: [{ key: 'p1', elementSelector: '#a' }, { key: 'p2', elementSelector: '#b' }] }, '#z');
  assert.equal(selected.elementSelector, '#z');
  assert.equal(selected.parts[0].elementSelector, '#z');
  assert.equal(selected.parts[1].elementSelector, '#b');
});

test('what a design compares: its own, the old groups, the test\'s, the standard set', () => {
  assert.deepEqual(effectiveThings({ compareThings: ['height', 'color'] }, ['padding']), { things: ['color', 'height'], choice: 'design' });
  const groups = effectiveThings({ compareGroups: ['size'] }, null);
  assert.deepEqual(groups, { things: ['width', 'height'], choice: 'design' });
  assert.deepEqual(effectiveThings({}, ['padding']), { things: ['padding'], choice: 'test' });
  assert.equal(effectiveThings({}, null).choice, 'default');
  assert.equal(effectiveThings({}, null).things.length, 15);
  const own = withOwnThings({ compareGroups: ['size'] }, ['color']);
  assert.deepEqual([own.compareThings, 'compareGroups' in own], [['color'], false]);
  const back = withoutOwnThings({ compareGroups: ['size'], compareThings: ['color'], x: 1 });
  assert.deepEqual(back, { x: 1 });
});

test('the lines of the test page', () => {
  assert.equal(thingsLine(7, 'design'), '7 things, chosen for this design');
  assert.equal(thingsLine(13, 'test'), '13 things, the test’s choice');
  assert.equal(thingsLine(1, 'default'), '1 thing, the standard set');
  assert.equal(designsIntro(3, 5), '3 designs, 5 parts of the page. Switch a part off to leave it out.');
  assert.equal(designsIntro(1, 1), '1 design, 1 part of the page. Switch a part off to leave it out.');
  assert.equal(figmaLinkOf({ figmaFileKey: 'K', figmaNodeId: '1:50' }), 'https://www.figma.com/design/K?node-id=1-50');
});

test('values: colours as hex, numbers without a tail of zeros', () => {
  assert.equal(formatDesignValue('rgba(79, 70, 229, 1.00)'), '#4F46E5');
  assert.equal(formatDesignValue('rgba(0, 0, 0, 0.5)'), '#000000 at 50%');
  assert.equal(formatDesignValue('rgba(10, 10, 10, 0)'), 'no colour');
  assert.equal(formatDesignValue('rgb(255, 255, 255)'), '#FFFFFF');
  assert.equal(formatDesignValue('16.00'), '16');
  assert.equal(formatDesignValue(16.5), '16.5');
  assert.equal(formatDesignValue('Inter'), 'Inter');
  assert.equal(formatDesignValue(null), '—');
  assert.equal(readColour('Inter'), null);
});

const RESULT = {
  kind: 'design', verdict: 'different', choice: 'design', things: ['a', 'b', 'c'], design: { fileName: 'Practice shop' }, differences: 2, partsCompared: 1,
  parts: [
    { key: 'p1', label: 'x', found: true, differences: 2, rows: [{ match: false }, { match: false }, { match: true }] },
    { key: 'p2', label: 'y', off: true },
    { key: 'p3', label: 'z', found: false },
  ],
};

test('a design result: outcome of a part, header, last run', () => {
  assert.deepEqual(RESULT.parts.map(partState), ['different', 'off', 'missing']);
  assert.deepEqual(partOutcome(RESULT.parts[0], 3), { text: '2 differences', tone: 'warning' });
  assert.deepEqual(partOutcome(RESULT.parts[1], 3), { text: 'Switched off, not compared', tone: 'neutral' });
  assert.deepEqual(partOutcome(RESULT.parts[2], 3), { text: 'Not found on the page', tone: 'danger' });
  assert.deepEqual(partOutcome({ found: true, differences: 0, rows: new Array(7).fill({ match: true }) }, 7), { text: 'All 7 values the same', tone: 'success' });
  assert.deepEqual(partOutcome({ found: true, differences: 0, rows: new Array(11).fill({ match: true }) }, 15), { text: 'All 11 values this design sets are the same', tone: 'success' });
  assert.equal(reportHeaderLine(RESULT), 'Figma: Practice shop · compared: 3 things, chosen for this design');
  // Few things are named, so "1 thing" never hides which one; the standard set says what it holds.
  assert.equal(reportHeaderLine({ ...RESULT, things: ['fontSize'] }), 'Figma: Practice shop · compared: Font size only, chosen for this design');
  assert.equal(choiceSaid(['fontSize', 'color'], 'test'), 'Font size and Text colour, the test’s choice');
  assert.equal(choiceSaid(['fontSize', 'color', 'gap', 'width'], 'design'), '4 things, chosen for this design');
  assert.equal(choiceSaid(DEFAULT_THINGS, 'default'), '15 things: colour, typography and border (the standard set)');
  // A length has its unit, a weight has none.
  assert.equal(formatDesignValue(20, 'fontSize'), '20 px');
  assert.equal(formatDesignValue('8.00', 'borderTopLeftRadius'), '8 px');
  assert.equal(formatDesignValue('12', 'paddingLeft'), '12 px');
  assert.equal(formatDesignValue(600, 'fontWeight'), '600');
  assert.equal(formatDesignValue('normal', 'lineHeight'), 'normal');
  assert.equal(lastRunLine(RESULT), 'Last run: a part was not found');
  assert.equal(lastRunLine({ ...RESULT, parts: [RESULT.parts[0]] }), 'Last run: 2 differences');
  assert.equal(lastRunLine({ kind: 'design', verdict: 'same', parts: [] }), 'Last run: all the same');
  assert.equal(lastRunLine({ kind: 'design', verdict: 'not-compared' }), 'Last run: not compared (Figma could not be read)');
  assert.equal(lastRunLine({ kind: 'design', verdict: 'not-compared', notCompared: { code: 'window-size', message: 'The window could not be made 390 × 844 in your own browser.' } }), 'Last run: not compared (the browser window could not be made that narrow)');
  assert.equal(lastRunLine({ matchScore: 90 }), null);
});

test('the design report\'s line over a run', () => {
  const same = { kind: 'design', verdict: 'same', partsCompared: 2, parts: [{ found: true, differences: 0 }, { found: true, differences: 0 }] };
  const notCompared = { kind: 'design', verdict: 'not-compared' };
  assert.equal(designReportText([RESULT, same]), '2 designs, 3 parts of the page compared. 2 differences in 1 part, 1 part not found.');
  assert.equal(designReportText([same]), '1 design, 2 parts of the page compared. No differences.');
  assert.equal(designReportText([same, notCompared]), '2 designs, 2 parts of the page compared. No differences, 1 design not compared.');
  assert.equal(designReportText([{ matchScore: 1 }]), '');
});

test('parts that differ the same way are one block; the rest stay by themselves', () => {
  const diff = (key: string, actual: number) => ({ key, label: key, found: true, differences: 1, rows: [{ property: 'fontSize', expected: 20, actual, match: false }, { property: 'color', expected: 'a', actual: 'a', match: true }] });
  const groups = groupLikeParts([diff('p1', 18), { key: 'p2', label: 'same', found: true, differences: 0, rows: [{ match: true }] }, diff('p3', 18), diff('p4', 16), { key: 'p5', off: true }]);
  assert.deepEqual(groups.map(g => g.parts.map(p => p.key)), [['p1', 'p3'], ['p2'], ['p4'], ['p5']]);
  assert.deepEqual(groups.map(g => g.alike), [true, false, false, false]);
  assert.equal(designStepLabel({ kind: 'design', verdict: 'different' }), 'Differs from the design');
  assert.equal(designStepLabel({ kind: 'design', verdict: 'not-compared' }), 'Not compared');
  assert.equal(designStepLabel({ kind: 'spacing' }), null);
});


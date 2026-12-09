import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LINES, looksLikeLines, notShown, readCodeLines, sortChosen } from './codeLines.ts';

const f = (name: string, text: string) => ({ name, text });
const lines = JSON.stringify({ format: LINES, of: 'abc', lines: { 'a.spec.ts:4': "expect(x).toBe('1')" } }), main = JSON.stringify({ format: 'replayable-migration/1', tests: [] });

test('the file of code lines is told from the one that is uploaded, also when it is broken, renamed or of another version', () => {
  for (const [name, text] of [['lines.json', lines], ['lines (1).json', lines], ['x.json', lines], ['lines.json', '{ broken'], ['LINES.JSON', 'anything'], ['x.json', lines.slice(0, 60)], ['x.json', lines.replace('lines/1', 'lines/2')], ['x.json', JSON.stringify(JSON.parse(lines), null, 1)], ['x.json', lines.replace('migration-lines/', 'migration-lines\\/')], ['x.json', lines.replace('replayable-migration-lines', '\\u0072eplayable-migration-lines')], ['x.json', `${' '.repeat(9000)}${lines}`], ['x.json', `{"pad":"${'x'.repeat(9000)}",${lines.slice(1)}`], ['x.json', `${'{'.repeat(3)} ${'y'.repeat(9000)} replayable-migration-lines/1`], ['my-lines (2).json', '{ broken'], ['x.json', `\uFEFF${lines}`]]) {
    assert.equal(looksLikeLines(name, text), true, `${name} ${text.slice(0, 30)}`);
    assert.equal(sortChosen([f(name, text)]).main, null, 'never the one that is sent');
  }
  for (const [name, text] of [['replayable-migration.json', main], ['x.json', main], ['deadlines.json', main], ['lines.json', main], ['x.json', '{ broken'], ['x.json', JSON.stringify({ format: 'replayable-migration/1', tests: [{ note: 'replayable-migration-lines' }] })]]) assert.equal(looksLikeLines(name, text), false, name);
});
test('both chosen at once, in any order; two of a kind are asked about', () => {
  for (const all of [[f('replayable-migration.json', main), f('lines.json', lines)], [f('lines.json', lines), f('replayable-migration.json', main)]]) { const s = sortChosen(all); assert.deepEqual([s.main?.name, s.lines?.name, s.wrong], ['replayable-migration.json', 'lines.json', null]); }
  assert.match(sortChosen([f('a.json', main), f('b.json', main)]).wrong!, /Choose one/); assert.match(sortChosen([f('lines.json', lines), f('lines 2.json', lines)]).wrong!, /Choose one/);
});
test('what it holds, or nothing', () => {
  assert.deepEqual(readCodeLines(lines), { of: 'abc', lines: { 'a.spec.ts:4': "expect(x).toBe('1')" } });
  for (const bad of ['', '{', main, JSON.stringify({ format: LINES, lines: [] }), JSON.stringify({ format: LINES }), 'null']) assert.equal(readCodeLines(bad), null, bad);
});
test('“And N more” under a list of eight counts what the list does not show, and only under a list', () => {
  assert.equal(notShown(9, 9), 1, 'nine listed, eight shown');
  assert.equal(notShown(60, 50), 52, 'more than the platform keeps');
  assert.equal(notShown(5, 5), 0); assert.equal(notShown(8, 8), 0);
  assert.equal(notShown(3, 2), 1, 'one of them has no place to list');
  assert.equal(notShown(1, 0), 0, 'no list (the checker found no assertion): nothing more to count');
});

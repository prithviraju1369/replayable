import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseFigmaLink, parseFigmaFile, cleanNodeId, verifyFigmaToken, verifyFigmaAccess, THING_GROUPS, THING_IDS, DEFAULT_THINGS, cleanThings, withDesignChoice, withCheckFile } from './figma.js';
import { COMPARE_THINGS, THING_IDS as RUNNER_THINGS, DEFAULT_THINGS as RUNNER_DEFAULT } from '../../../runner/src/services/comparisonService.js';

test('a pasted Figma link: the file, and the frame or page when the link names one', () => {
  assert.deepEqual(parseFigmaLink('https://www.figma.com/design/AbCdEf123456/Practice-shop?node-id=3-2&t=xyz'), { fileKey: 'AbCdEf123456', nodeId: '3:2', name: 'Practice shop' });
  assert.deepEqual(parseFigmaLink('https://www.figma.com/file/AbCdEf123456/Shop'), { fileKey: 'AbCdEf123456', nodeId: null, name: 'Shop' });
  assert.deepEqual(parseFigmaLink('figma.com/design/AbCdEf123456'), { fileKey: 'AbCdEf123456', nodeId: null, name: null });
  // A branch is its own file.
  assert.equal(parseFigmaLink('https://www.figma.com/design/AbCdEf123456/branch/Zz99Yy88Xx77/Shop?node-id=1-2').fileKey, 'Zz99Yy88Xx77');
  // An instance's layer.
  assert.equal(parseFigmaLink('https://www.figma.com/design/AbCdEf123456/S?node-id=I12-34%3B56-78').nodeId, 'I12:34;56:78');
  assert.deepEqual(parseFigmaLink('AbCdEf123456'), { fileKey: 'AbCdEf123456', nodeId: null, name: null });
  for (const bad of ['', null, 'https://example.test/design/AbCdEf123456/x', 'https://figma.com.evil.test/design/AbCdEf123456/x', 'https://www.figma.com/community/plugin/1', 'not a link'])
    assert.equal(parseFigmaLink(bad), null, String(bad));
  assert.equal(parseFigmaFile('https://www.figma.com/design/AbCdEf123456/Shop?node-id=3-2'), 'AbCdEf123456');
  assert.equal(cleanNodeId('12-34'), '12:34'); assert.equal(cleanNodeId('12:34'), '12:34');
  for (const bad of ['', 'abc', '12', '12:34/../x', '1:2,3:4']) assert.equal(cleanNodeId(bad), null, bad);
});

const answers = (status, body = {}) => async () => new Response(JSON.stringify(body), { status });

test('a token is checked without a file: known, unknown, and "may not say who it is"', async () => {
  assert.deepEqual(await verifyFigmaToken({ token: 't', fetchImpl: answers(200, { id: '1' }) }), { ok: true, sure: true });
  const refused = await verifyFigmaToken({ token: 't', fetchImpl: answers(403, { status: 403, err: 'Invalid token' }) });
  assert.equal(refused.ok, false); assert.equal(refused.code, 'FIGMA_TOKEN_REFUSED');
  // A token made only for reading files: Figma speaks of the permission, not of the token.
  assert.deepEqual(await verifyFigmaToken({ token: 't', fetchImpl: answers(403, { status: 403, err: 'Invalid scope(s): file_content:read. This endpoint requires the current_user:read scope' }) }), { ok: true, sure: false });
  // As Figma answered on 2026-12-29: the reason stands in `message`.
  assert.deepEqual(await verifyFigmaToken({ token: 't', fetchImpl: answers(403, { error: true, status: 403, message: 'Invalid scope: ["file_content:read"]. This endpoint requires the file_read or files:read or current_user:read scope.', i18n: null }) }), { ok: true, sure: false });
  assert.equal((await verifyFigmaToken({ token: 't', fetchImpl: answers(403, { error: true, status: 403, message: 'Invalid token' }) })).code, 'FIGMA_TOKEN_REFUSED');
  assert.equal((await verifyFigmaToken({ token: 't', fetchImpl: answers(429) })).code, 'FIGMA_UNAVAILABLE');
  assert.equal((await verifyFigmaToken({ token: 't', fetchImpl: async () => { throw new Error('offline'); } })).code, 'FIGMA_UNAVAILABLE');
  // The address asked, and where the token travels.
  const calls = [];
  await verifyFigmaToken({ token: 'figd_x', env: {}, fetchImpl: async (url, init) => { calls.push([String(url), init.headers['X-Figma-Token']]); return new Response('{}', { status: 200 }); } });
  assert.deepEqual(calls, [['https://api.figma.com/v1/me', 'figd_x']]);
});

test('a token tried with a link: the file opens, is not there, or is refused', async () => {
  assert.deepEqual(await verifyFigmaAccess({ token: 't', fileKey: 'F', fetchImpl: answers(200, { name: 'Shop' }) }), { ok: true, fileName: 'Shop' });
  assert.equal((await verifyFigmaAccess({ token: 't', fileKey: 'F', fetchImpl: answers(404) })).code, 'FIGMA_FILE_NOT_FOUND');
  assert.equal((await verifyFigmaAccess({ token: 't', fileKey: 'F', fetchImpl: answers(403) })).code, 'FIGMA_TOKEN_REFUSED');
});

// PINNED: the engine (runner comparisonService), the recorder (PropertyComparator) and the
// dashboard (frontend/src/lib/designThings.ts) tick the same things in the same order.
test('the things a test can tick are the engine\'s, in its order', () => {
  assert.deepEqual(THING_IDS, RUNNER_THINGS);
  assert.deepEqual(DEFAULT_THINGS, RUNNER_DEFAULT);
  assert.deepEqual(THING_IDS, Object.keys(COMPARE_THINGS));
  const dashboard = fs.readFileSync(new URL('../../../frontend/src/lib/designThings.ts', import.meta.url), 'utf8');
  const literal = dashboard.match(/export const THING_GROUPS[^=]*=\s*(\{[\s\S]*?\n\})/)?.[1];
  assert.ok(literal, 'the dashboard has the list');
  // The literal read as data: keys and values quoted, no closing commas.
  const asJson = literal.replace(/\/\/[^\n]*/g, '').replace(/(\w+)\s*:/g, '"$1":').replace(/'/g, '"').replace(/,(\s*[\]}])/g, '$1');
  assert.deepEqual(JSON.parse(asJson), THING_GROUPS);
});

test('a stored choice: the known things in the fixed order, or none', () => {
  assert.deepEqual(cleanThings(['gap', 'color', 'shadow', 'color']), ['color', 'gap']);
  for (const none of [null, undefined, 'color', {}, [], ['shadow']]) assert.equal(cleanThings(none), null);
});

const check = (data) => ({ action_type: 'visual-check', visual_check_data: { figmaNodeId: '1:2', ...data } });
test('when a run starts, each design check is told what to compare and whose choice it is', () => {
  const steps = [
    { action_type: 'click', visual_check_data: null },
    check({}),
    check({ compareThings: ['height', 'color', 'nonsense'] }),
    check({ compareGroups: ['typography'] }),
    { action_type: 'spacing-check', visual_check_data: { mode: 'gap' } },
  ];
  const ofTest = withDesignChoice(steps, ['fontSize', 'color']);
  assert.equal(ofTest[0], steps[0]); assert.equal(ofTest[4], steps[4]);
  assert.deepEqual([ofTest[1].visual_check_data.compareThings, ofTest[1].visual_check_data.compareChoice], [['color', 'fontSize'], 'test']);
  assert.deepEqual([ofTest[2].visual_check_data.compareThings, ofTest[2].visual_check_data.compareChoice], [['color', 'height'], 'design']);
  assert.equal(ofTest[3], steps[3], 'a check from before single things keeps its groups');
  const none = withDesignChoice(steps, null);
  assert.deepEqual([none[1].visual_check_data.compareThings, none[1].visual_check_data.compareChoice], [DEFAULT_THINGS, 'default']);
  assert.equal(steps[1].visual_check_data.compareThings, undefined, 'the stored step is not changed');
  assert.equal(withDesignChoice(null, null), null);
});

test('an older desktop app compares with one file: a project without one gets the file its checks use most', () => {
  const steps = [check({ figmaFileKey: 'AAAAAA' }), check({ figmaFileKey: 'BBBBBB' }), check({ figmaFileKey: 'BBBBBB' }), check({})];
  assert.deepEqual(withCheckFile({ fileKey: null, token: 't' }, steps), { fileKey: 'BBBBBB', token: 't' });
  assert.deepEqual(withCheckFile({ fileKey: 'OLDONE', token: 't' }, steps), { fileKey: 'OLDONE', token: 't' });
  assert.deepEqual(withCheckFile({ fileKey: null, token: 't' }, [check({})]), { fileKey: null, token: 't' });
  assert.equal(withCheckFile(null, steps), null, 'no token, nothing to send');
});

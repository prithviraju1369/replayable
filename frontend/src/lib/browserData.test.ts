import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserData } from './browserData.ts';

const row = (identifier: string) => ({ datasetId: 'd1', datasetName: 'prod users', identifier });

test('one row is used, several refuse this browser, and data no step uses is left alone', () => {
  assert.deepEqual(browserData([], []), { refused: null, note: null });
  assert.deepEqual(browserData([row('ann')], ['d1']), { refused: null, note: 'Runs with the row “ann” of prod users.' });
  assert.match(browserData([row('ann'), row('bob')], ['d1']).refused!, /each of its 2 rows of data, and this browser runs one test at a time/);
  for (const rows of [[row('ann')], [row('ann'), row('bob')]]) {
    assert.deepEqual(browserData(rows, []), { refused: null, note: 'No step that is turned on uses this test’s data, so it runs once.' });
  }
});

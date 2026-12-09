import test from 'node:test';
import assert from 'node:assert/strict';
import { placeEarly, stepsForFirstPage } from './firstPageService.js';

// A stand-in for a database client: the steps of one test, and the writes it was asked for.
function fakeDb(rows) {
  const writes = [], reads = [];
  return {
    writes, reads,
    async query(sql, params) {
      if (/^SELECT/.test(sql)) { reads.push({ sql, params }); return { rows: rows.map(r => ({ id: r.id, action_type: r.action_type, value: r.action_type === 'browser' ? r.value : null })) }; }
      writes.push(params);
      return { rows: [] };
    },
  };
}
const store = (id, more = {}) => ({ id, action_type: 'browser', value: JSON.stringify({ do: 'setStorage', key: 'k', value: 'v', ...more }) });
const open = (id) => ({ id, action_type: 'navigate', value: 'https://shop.test/' });

test('the steps are read in their order with only a browser step\'s value', async () => {
  const db = fakeDb([open('1')]);
  const rows = await stepsForFirstPage(db, 'sess');
  assert.deepEqual(rows, [{ id: '1', action_type: 'navigate', value: null }]);
  assert.match(db.reads[0].sql, /ORDER BY sequence ASC/); assert.deepEqual(db.reads[0].params, ['sess']);
});

test('only the steps whose mark changes are written, and the new values are answered', async () => {
  const db = fakeDb([store('a'), store('b', { early: true }), open('c'), store('d', { early: true })]);
  const now = await placeEarly(db, 'sess', ['a', 'b', 'd']);
  assert.deepEqual(db.writes, [['a', JSON.stringify({ do: 'setStorage', key: 'k', value: 'v', early: true })], ['d', JSON.stringify({ do: 'setStorage', key: 'k', value: 'v' })]]);
  assert.deepEqual([...now.keys()], ['a', 'd']);
  // Nothing touched: nothing written.
  const quiet = fakeDb([store('a'), open('c')]);
  assert.equal((await placeEarly(quiet, 'sess', [])).size, 0);
  assert.deepEqual(quiet.writes, []);
});

test('the steps as they were before an insert: a page added before a marked step takes the mark away', async () => {
  const before = [store('s', { early: true }), open('n')];
  const db = fakeDb([open('new'), ...before]);
  await placeEarly(db, 'sess', ['new'], { before });
  assert.deepEqual(db.writes, [['s', JSON.stringify({ do: 'setStorage', key: 'k', value: 'v' })]]);
});

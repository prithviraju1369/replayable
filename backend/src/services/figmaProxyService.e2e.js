// The server's reads of Figma for a project: the token is the project's, the FILE is the
// one the caller names (a pasted link, or the file a design check holds). Figma is stood
// in for at the network boundary.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { query, closePool } from '../db/connection.js';
import { getNodeData, getNodes, getNodeImages, listDesigns, forgetFigmaReads } from './figmaProxyService.js';

let withToken, withOldFile, withoutToken;
const calls = [];
const realFetch = globalThis.fetch;
const text = (id, name, characters) => ({ id, name, type: 'TEXT', characters, absoluteBoundingBox: { width: 80, height: 20 }, style: { fontSize: 16 } });
const frame = (id, name, children = [], more = {}) => ({ id, name, type: 'FRAME', absoluteBoundingBox: { width: 1440, height: 900 }, children, ...more });
const TREE = {
  '0:1': { id: '0:1', name: 'Shop', type: 'CANVAS', children: [frame('3:2', 'Products · Desktop 1440', [frame('3:5', 'Header', [text('3:6', 'Title', 'Products')]), frame('3:9', 'Card', [], { visible: false })]), frame('1:2', 'Products · Mobile 390')] },
};
TREE['3:2'] = TREE['0:1'].children[0]; TREE['1:2'] = TREE['0:1'].children[1]; TREE['3:5'] = TREE['3:2'].children[0]; TREE['3:6'] = TREE['3:5'].children[0];
let limited = false;

before(async () => {
  globalThis.fetch = async (url, init) => {
    const u = new URL(String(url));
    if (u.hostname !== 'api.figma.com') return realFetch(url, init);
    calls.push({ path: u.pathname + u.search, token: init?.headers?.['X-Figma-Token'] });
    const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });
    if (limited) return json({ status: 429 }, 429, { 'retry-after': '600' });
    if (init?.headers?.['X-Figma-Token'] !== 'tok123') return json({ status: 403, err: 'Invalid token' }, 403);
    const m = u.pathname.match(/^\/v1\/files\/([A-Za-z0-9]+)(\/nodes)?$/);
    if (!m || m[1] === 'missing99') return json({ status: 404 }, 404);
    if (!m[2]) return json({ name: 'Practice shop', document: { id: '0:0', type: 'DOCUMENT', children: [{ id: '0:9', name: 'Empty', type: 'CANVAS', children: [] }, TREE['0:1']] } });
    const ids = u.searchParams.get('ids').split(',');
    return json({ name: 'Practice shop', nodes: Object.fromEntries(ids.map(id => [id, TREE[id] ? { document: TREE[id] } : null])) });
  };
  const insert = async (name, file, token) => (await query('INSERT INTO projects (name, figma_file_key, figma_token) VALUES ($1, $2, $3) RETURNING id', [name, file, token])).rows[0].id;
  withToken = await insert('Proxy test: a token, no file', null, 'tok123');
  withOldFile = await insert('Proxy test: a token and the old file', 'oldfile123', 'tok123');
  withoutToken = await insert('Proxy test: no token', 'oldfile123', null);
});
beforeEach(() => { calls.length = 0; limited = false; forgetFigmaReads(); });
after(async () => {
  globalThis.fetch = realFetch;
  await query('DELETE FROM projects WHERE id = ANY($1)', [[withToken, withOldFile, withoutToken]]);
  await closePool();
});

test('no project, no token, no file: each is said, and Figma is not asked', async () => {
  await assert.rejects(getNodeData('00000000-0000-0000-0000-000000000000', '1:2', { file: 'AbCdEf123456' }), (err) => err.code === 'PROJECT_NOT_FOUND');
  await assert.rejects(getNodeData(withoutToken, '1:2', { file: 'AbCdEf123456' }), (err) => err.code === 'FIGMA_NOT_CONFIGURED' && /no Figma token/.test(err.message));
  await assert.rejects(getNodeData(withToken, '1:2'), (err) => err.code === 'FIGMA_NO_FILE');
  await assert.rejects(getNodeData(withToken, '1:2', { file: 'https://example.test/x' }), (err) => err.code === 'BAD_LINK');
  await assert.rejects(getNodeData(withToken, 'not-a-design', { file: 'AbCdEf123456' }), (err) => err.code === 'BAD_NODE');
  await assert.rejects(listDesigns(withToken, { link: 'https://example.test/design/x' }), (err) => err.code === 'BAD_LINK');
  assert.deepEqual(await getNodeImages(withoutToken, []), {});
  assert.equal(calls.length, 0);
});

test('the file is the one the caller names; without one, the file the project had before', async () => {
  assert.equal((await getNodeData(withToken, '3-2', { file: 'https://www.figma.com/design/AbCdEf123456/Shop?node-id=9-9' })).name, 'Products · Desktop 1440');
  assert.equal((await getNodeData(withOldFile, '3:2')).name, 'Products · Desktop 1440');
  assert.equal((await getNodeData(withOldFile, '3:2', { file: 'OtherFile77' })).id, '3:2');
  assert.deepEqual(calls.map(c => c.path.split('?')[0]), ['/v1/files/AbCdEf123456/nodes', '/v1/files/oldfile123/nodes', '/v1/files/OtherFile77/nodes']);
  assert.ok(calls.every(c => c.token === 'tok123'));
});

test('several designs of one file are one request; a read is remembered for a moment, a run reads again', async () => {
  const nodes = await getNodes(withToken, ['3:2', '1-2', '77:1', 'nonsense', '3:2'], { file: 'AbCdEf123456' });
  assert.deepEqual(Object.keys(nodes), ['3:2', '1:2', '77:1']);
  assert.equal(nodes['1:2'].name, 'Products · Mobile 390'); assert.equal(nodes['77:1'], null);
  assert.equal(calls.length, 1); assert.match(calls[0].path, /ids=3%3A2%2C1%3A2%2C77%3A1$/);
  await getNodes(withToken, ['3:2', '1:2'], { file: 'AbCdEf123456' });
  // What was read whole also answers for what is inside it.
  assert.equal((await getNodeData(withToken, '3:6', { file: 'AbCdEf123456' })).characters, 'Products');
  assert.equal(calls.length, 1, 'answered from what was just read');
  await getNodes(withToken, ['3:2'], { file: 'AbCdEf123456', fresh: true });
  assert.equal(calls.length, 2, 'a run reads again');
  // Another project never reads this one's memory.
  await getNodes(withOldFile, ['3:2'], { file: 'AbCdEf123456' });
  assert.equal(calls.length, 3);
  await assert.rejects(getNodeData(withToken, '77:1', { file: 'AbCdEf123456' }), (err) => err.code === 'FIGMA_NODE_NOT_FOUND');
});

test('a link to a file lists its pages and the frames of the first page that has any', async () => {
  const found = await listDesigns(withToken, { link: 'https://www.figma.com/design/AbCdEf123456/Shop' });
  assert.deepEqual(found.file, { key: 'AbCdEf123456', name: 'Practice shop' });
  assert.equal(found.from, 'file');
  assert.deepEqual(found.pages, [{ id: '0:9', name: 'Empty' }, { id: '0:1', name: 'Shop' }]);
  assert.deepEqual(found.page, { id: '0:1', name: 'Shop' });
  assert.deepEqual(found.designs.map(d => [d.id, d.name, d.type, d.width, d.height]), [['3:2', 'Products · Desktop 1440', 'FRAME', 1440, 900], ['1:2', 'Products · Mobile 390', 'FRAME', 1440, 900]]);
  assert.match(calls[0].path, /^\/v1\/files\/AbCdEf123456\?depth=2$/);
});

test('a link to a frame is that design with what is inside it; to a page, the page\'s frames', async () => {
  const one = await listDesigns(withToken, { link: 'https://www.figma.com/design/AbCdEf123456/Shop?node-id=3-2' });
  assert.equal(one.from, 'design'); assert.equal(one.designs.length, 1);
  const top = one.designs[0];
  assert.equal(top.id, '3:2');
  assert.deepEqual(top.children.map(c => c.name), ['Header'], 'a hidden layer is not offered');
  assert.deepEqual(top.children[0].children.map(c => [c.name, c.type, c.text]), [['Title', 'TEXT', 'Products']]);
  // The values of each row are known from the same read.
  assert.equal((await getNodeData(withToken, '3:5', { file: 'AbCdEf123456' })).name, 'Header');
  assert.equal(calls.length, 1);
  const page = await listDesigns(withToken, { file: 'AbCdEf123456', node: '0:1' });
  assert.equal(page.from, 'page'); assert.deepEqual(page.page, { id: '0:1', name: 'Shop' });
  assert.deepEqual(page.designs.map(d => d.id), ['3:2', '1:2']);
  await assert.rejects(listDesigns(withToken, { link: 'https://www.figma.com/design/AbCdEf123456/Shop?node-id=88-1' }), (err) => err.code === 'FIGMA_NODE_NOT_FOUND');
});

test('what Figma refuses is said in words with a code', async () => {
  await assert.rejects(listDesigns(withToken, { link: 'https://www.figma.com/design/missing99/Gone' }), (err) => err.code === 'FIGMA_FILE_NOT_FOUND' && err.status === 404);
  await query(`UPDATE projects SET figma_token = 'expired-token-1' WHERE id = $1`, [withOldFile]);
  await assert.rejects(getNodeData(withOldFile, '3:2'), (err) => err.code === 'FIGMA_TOKEN_REFUSED' && /Save a new token/.test(err.message));
  limited = true;
  await assert.rejects(getNodes(withToken, ['3:2'], { file: 'AbCdEf123456' }), (err) => err.code === 'FIGMA_LIMIT' && err.status === 429 && /wait 10 minutes/.test(err.message));
});

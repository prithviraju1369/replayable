import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layerSources, refusalReason, refusal, isOwnerOrAdmin, SOURCE, SECRETS_BROWSER_RUN } from './browserRunSecrets.js';
import { parseFigmaFile, withoutStepToken, stepsWithoutTokens, cleanToken, verifyFigmaAccess, STEP_TOKEN_FIELDS } from './figma.js';
import { prepareRun, deps } from '../services/runVariables.js';

const person = (role, userId = 'u1') => ({ type: 'user', userId, role });

test('layerSources: recorded lowest, the environment over it, the dataset row over both', () => {
  const s = layerSources({ recordedNames: ['PASSWORD', 'OTP'], environment: [{ key: 'PASSWORD', secret: true }, { key: 'HOST', secret: false }], rowNames: ['HOST', 'CARD'], rowSecretNames: ['CARD'] });
  assert.deepEqual(s, { PASSWORD: SOURCE.ENVIRONMENT_SECRET, OTP: SOURCE.RECORDED, HOST: SOURCE.DATASET, CARD: SOURCE.DATASET_SECRET });
});

test('refusalReason: only what the run would send counts', () => {
  const sources = { API_TOKEN: SOURCE.ENVIRONMENT_SECRET, HOST: SOURCE.ENVIRONMENT };
  assert.equal(refusalReason({ sources, names: ['HOST'], auth: person('member') }), null);
  assert.equal(refusalReason({ sources, names: ['HOST', 'API_TOKEN'], auth: person('member') }), 'secrets');
  assert.equal(refusalReason({ sources, names: ['UNKNOWN'], auth: { type: 'apikey', kind: 'org', role: 'member' } }), null);
});

test('refusalReason: environment and dataset secrets are for an owner or admin signed in as a person', () => {
  for (const source of [SOURCE.ENVIRONMENT_SECRET, SOURCE.DATASET_SECRET]) {
    const args = { sources: { X: source }, names: ['X'], createdBy: 'u1' };
    assert.equal(refusalReason({ ...args, auth: person('owner') }), null);
    assert.equal(refusalReason({ ...args, auth: person('admin') }), null);
    assert.equal(refusalReason({ ...args, auth: person('member', 'u1') }), 'secrets', 'not even the recorder');
    assert.equal(refusalReason({ ...args, auth: person('viewer') }), 'secrets');
    assert.equal(refusalReason({ ...args, auth: { type: 'apikey', kind: 'org', role: 'member' } }), 'secrets');
    assert.equal(refusalReason({ ...args, auth: { type: 'apikey', kind: 'mcp', forUserId: 'u1', role: 'member', personRole: 'owner' } }), 'secrets');
    assert.equal(refusalReason({ ...args, auth: { type: 'legacy', role: 'owner' } }), 'secrets');
    assert.equal(refusalReason({ ...args, auth: { type: 'system', role: 'system' } }), 'secrets');
    assert.equal(refusalReason({ ...args, auth: { ...person('owner'), scope: 'agent-run' } }), 'secrets', 'a scoped session is not a person');
    assert.equal(refusalReason({ ...args, auth: null }), 'secrets');
  }
});

test('refusalReason: a recorded secret is also for the person who recorded the test', () => {
  const args = { sources: { PASSWORD: SOURCE.RECORDED }, names: ['PASSWORD'] };
  assert.equal(refusalReason({ ...args, auth: person('member', 'u1'), createdBy: 'u1' }), null);
  assert.equal(refusalReason({ ...args, auth: person('member', 'u2'), createdBy: 'u1' }), 'recorded');
  assert.equal(refusalReason({ ...args, auth: person('member', 'u1'), createdBy: null }), 'recorded', 'no recorded creator: owners and admins only');
  assert.equal(refusalReason({ ...args, auth: person('admin', 'u9'), createdBy: null }), null);
  assert.equal(refusalReason({ ...args, auth: person('viewer', 'u1'), createdBy: 'u1' }), 'recorded');
  assert.equal(refusalReason({ ...args, auth: { type: 'apikey', kind: 'mcp', forUserId: 'u1', role: 'member' }, createdBy: 'u1' }), 'recorded');
  assert.equal(refusalReason({ ...args, auth: { ...person('member', 'u1'), scope: 'agent-run' }, createdBy: 'u1' }), 'recorded');
  // With an environment secret beside it, the recorder is refused for that one.
  assert.equal(refusalReason({ sources: { PASSWORD: SOURCE.RECORDED, T: SOURCE.ENVIRONMENT_SECRET }, names: ['PASSWORD', 'T'], auth: person('member', 'u1'), createdBy: 'u1' }), 'secrets');
});

test('refusal: a stable code and a plain sentence; isOwnerOrAdmin', () => {
  assert.equal(refusal(null), null);
  const r = refusal('secrets');
  assert.equal(r.code, SECRETS_BROWSER_RUN);
  assert.match(r.error, /^This test uses private values, so a run in your own browser is for owners and admins\. Run it on a computer with the desktop app or in the cloud instead\.$/);
  assert.match(refusal('recorded').error, /the person who recorded it, owners and admins/);
  assert.equal(isOwnerOrAdmin(person('admin')), true);
  assert.equal(isOwnerOrAdmin(person('member')), false);
});

test('prepareRun reports where each value comes from, so the route can decide', async () => {
  deps.resolveSessionSecrets = async () => ({ values: { PASSWORD: 'recorded', OTP: '1' }, failed: [] });
  deps.resolveEnvironment = async () => ({ variables: { PASSWORD: 'env', HOST: 'h' }, undecryptable: [], secretKeys: ['PASSWORD'] });
  deps.query = async () => ({ rows: [{ dataset_row_id: 'row1' }] });
  deps.resolveDatasetRow = async () => ({ CARD: '4111', HOST: 'row-host', EMPTY: '' });
  deps.datasetRowSecretNames = async () => ['CARD'];
  const out = await prepareRun({ environmentId: 'e1', sessionId: 's1', actions: [{ value: '{{PASSWORD}} {{HOST}} {{CARD}} {{OTP}}' }] });
  assert.deepEqual(out.sources, { PASSWORD: 'environment_secret', OTP: 'recorded', HOST: 'dataset', CARD: 'dataset_secret' });
});

test('parseFigmaFile: a link or a key, nothing else', () => {
  assert.equal(parseFigmaFile('https://www.figma.com/design/AbC123xyz9/Name?node-id=1-2'), 'AbC123xyz9');
  assert.equal(parseFigmaFile('figma.com/file/AbC123xyz9'), 'AbC123xyz9');
  assert.equal(parseFigmaFile(' AbC123xyz9 '), 'AbC123xyz9');
  for (const bad of ['', null, 'https://example.test/design/AbC123xyz9', 'https://figma.com.evil.test/design/AbC123xyz9', 'https://www.figma.com/community/x', 'has spaces']) assert.equal(parseFigmaFile(bad), null, String(bad));
});

test('a step never keeps a token; other design data is untouched', () => {
  const data = { figmaNodeId: '1:2', figmaFileKey: 'k', elementSelector: '#a' };
  assert.equal(withoutStepToken(data), data, 'the same object when there is nothing to remove');
  for (const f of STEP_TOKEN_FIELDS) assert.deepEqual(withoutStepToken({ ...data, [f]: 'figd_x' }), data);
  assert.equal(withoutStepToken(null), null);
  const steps = [{ action_type: 'click', visual_check_data: null }, { action_type: 'visual-check', visual_check_data: { ...data, figmaToken: 't' } }, { actionType: 'visual-check', visualCheckData: { ...data, figmaToken: 't' } }];
  const out = stepsWithoutTokens(steps);
  assert.equal(out[0], steps[0]);
  assert.ok(!JSON.stringify(out).includes('figmaToken'));
  assert.equal(steps[1].visual_check_data.figmaToken, 't', 'the input is not changed');
});

test('cleanToken and verifyFigmaAccess: Figma is asked by opening the file', async () => {
  assert.equal(cleanToken('  figd_abcdefghij  '), 'figd_abcdefghij');
  assert.equal(cleanToken('short'), null);
  assert.equal(cleanToken('figd_with space_inside'), null);
  const seen = [];
  const answer = (status, body = '{}') => async (url, init) => { seen.push({ url, token: init.headers['X-Figma-Token'] }); return new Response(body, { status }); };
  const env = { FIGMA_API_URL: 'http://figma.stand-in/' };
  assert.deepEqual(await verifyFigmaAccess({ token: 'tok', fileKey: 'FILE1', fetchImpl: answer(200, '{"name":"Shop"}'), env }), { ok: true, fileName: 'Shop' });
  assert.deepEqual(seen[0], { url: 'http://figma.stand-in/v1/files/FILE1?depth=1', token: 'tok' });
  assert.equal((await verifyFigmaAccess({ token: 'tok', fileKey: 'F', fetchImpl: answer(403), env })).code, 'FIGMA_TOKEN_REFUSED');
  assert.equal((await verifyFigmaAccess({ token: 'tok', fileKey: 'F', fetchImpl: answer(404), env })).code, 'FIGMA_FILE_NOT_FOUND');
  assert.equal((await verifyFigmaAccess({ token: 'tok', fileKey: 'F', fetchImpl: answer(500), env })).code, 'FIGMA_UNAVAILABLE');
  assert.equal((await verifyFigmaAccess({ token: 'tok', fileKey: 'F', fetchImpl: async () => { throw new Error('offline'); }, env })).code, 'FIGMA_UNAVAILABLE');
});

test('a recorded secret that comes from a test this one uses belongs to whoever recorded THAT test', () => {
  const member = { type: 'user', userId: 'u-member', role: 'member' };
  const admin = { type: 'user', userId: 'u-admin', role: 'admin' };
  const sources = { PASSWORD: SOURCE.RECORDED, NOTE: SOURCE.RECORDED };
  // The member made the test being run; the admin recorded the test it uses, with PASSWORD in it.
  assert.equal(refusalReason({ sources, names: ['PASSWORD'], auth: member, createdBy: 'u-member', recordedBy: { PASSWORD: 'u-admin' } }), 'recorded', 'making a test that uses another gives nobody the other\'s recorded secrets');
  assert.equal(refusalReason({ sources, names: ['PASSWORD'], auth: admin, createdBy: 'u-member', recordedBy: { PASSWORD: 'u-admin' } }), null);
  assert.equal(refusalReason({ sources, names: ['PASSWORD', 'NOTE'], auth: member, createdBy: 'u-member', recordedBy: { PASSWORD: 'u-member' } }), null, 'both recordings are the member\'s own');
  assert.equal(refusalReason({ sources, names: ['NOTE'], auth: member, createdBy: 'u-member', recordedBy: { PASSWORD: 'u-admin' } }), null, 'only what the run would really carry counts');
  assert.equal(refusalReason({ sources, names: ['PASSWORD'], auth: member, createdBy: 'u-member', recordedBy: { PASSWORD: null } }), 'recorded', 'a used test with no recorded creator has no recorder');
  assert.equal(refusalReason({ sources, names: ['PASSWORD'], auth: member, createdBy: 'u-member' }), null, 'a test that uses no other test is as it always was');
});

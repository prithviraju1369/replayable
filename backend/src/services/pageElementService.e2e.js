// Page elements against the real database: every case the owner was told of on 2026-12-16.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { query, closePool } from '../db/connection.js';
import * as el from './pageElementService.js';
import { updateAction, insertAction } from './sessionService.js';
import { reorderSessionActions } from './reorderService.js';

const orgs = [];
after(async () => { await query('DELETE FROM projects WHERE org_id = ANY($1)', [orgs]); await query('DELETE FROM organizations WHERE id = ANY($1)', [orgs]); await closePool(); });

async function workspace() {
  const { rows: [o] } = await query(`INSERT INTO organizations (name, slug) VALUES ('Elements', 'el-' || gen_random_uuid()) RETURNING id`);
  orgs.push(o.id);
  const project = async (name) => (await query('INSERT INTO projects (name, org_id) VALUES ($1, $2) RETURNING id', [name, o.id])).rows[0].id;
  const testOf = async (projectId, title, steps) => {
    const { rows: [s] } = await query(`INSERT INTO sessions (project_id, title, status) VALUES ($1, $2, 'completed') RETURNING id`, [projectId, title]);
    const ids = [];
    for (const [i, st] of steps.entries()) {
      const l = st.l || [];
      ids.push((await query(`INSERT INTO actions (session_id, sequence, action_type, url, value, locator_value_1, locator_value_2, locator_value_3, code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [s.id, i + 1, st.type || 'click', st.url ?? 'https://www.shop.test/a', st.value ?? null, l[0] ?? null, l[1] ?? null, l[2] ?? null, st.code ? JSON.stringify(st.code) : null])).rows[0].id);
    }
    return { id: s.id, steps: ids };
  };
  return { org: o.id, project, testOf };
}
const locatorsOf = async (id) => { const { rows: [a] } = await query('SELECT * FROM actions WHERE id = $1', [id]); return [1, 2, 3, 4, 5, 6, 7].map((i) => a[`locator_value_${i}`]).filter((v) => v !== null); };
const elementOf = async (id) => (await query('SELECT element_id FROM actions WHERE id = $1', [id])).rows[0].element_id;
const SIGN = { l: ["//button[normalize-space(.)='Sign in']", '#signin'] };

test('the move: steps with the same selectors share an element across projects and websites; nothing about a step changes', async () => {
  const w = await workspace(), p1 = await w.project('One'), p2 = await w.project('Two');
  const a = await w.testOf(p1, 'A', [SIGN, { l: ['#same', null, '#third'] }]);
  const b = await w.testOf(p2, 'B', [{ ...SIGN, url: 'https://staging.shop.test/b' }, { ...SIGN, url: 'https://other.test/' }]);
  const before = (await query('SELECT * FROM actions WHERE session_id = ANY($1) ORDER BY id', [[a.id, b.id]])).rows.map(({ element_id, ...r }) => r);
  const list = await el.list(w.org);
  const after = (await query('SELECT * FROM actions WHERE session_id = ANY($1) ORDER BY id', [[a.id, b.id]])).rows.map(({ element_id, ...r }) => r);
  assert.deepEqual(after, before, 'no step changed, a gap between its selectors included');
  const shared = list.find((e) => e.site === 'shop.test' && e.name === 'Sign in button');
  assert.deepEqual([shared.steps, shared.tests, shared.projects], [3, 2, 2]);
  assert.deepEqual(shared.sites, ['other.test', 'shop.test']);
  assert.equal(list.filter((e) => e.name === 'Sign in button').length, 1, 'one on every website');
  assert.equal(await el.linkSteps(w.org), 0, 'a second time there is nothing to do');
});

test('everywhere: all its steps change, the old ones are kept to go back to, and going back works', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN]), b = await w.testOf(p, 'B', [SIGN]);
  const [e] = await el.list(w.org);
  const out = await el.change(w.org, e.id, { locators: ['#new', ...e.locators], version: e.version });
  assert.deepEqual([out.changedSteps, out.changedTests, out.separate], [2, 2, false]);
  for (const id of [a.steps[0], b.steps[0]]) assert.deepEqual(await locatorsOf(id), ['#new', ...SIGN.l]);
  const full = await el.get(w.org, e.id);
  assert.equal(full.uses.length, 2); assert.equal(full.earlier.length, 1);
  assert.match(full.uses[0].words, /^Click .*Sign in/, 'a step as a sentence');
  await el.restore(w.org, e.id, full.earlier[0].id, { version: full.version });
  assert.deepEqual(await locatorsOf(b.steps[0]), SIGN.l);
  // Fewer selectors than before: the places left over are emptied.
  await el.change(w.org, e.id, { locators: ['#one'] });
  assert.deepEqual(await locatorsOf(a.steps[0]), ['#one']);
});

test('only this test, only this step: an element of their own; the others keep theirs, and it is not asked whether the two are the same', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN, SIGN]), b = await w.testOf(p, 'B', [SIGN]);
  const [e] = await el.list(w.org);
  await el.rename(w.org, e.id, 'Top sign in');
  const out = await el.change(w.org, e.id, { locators: [SIGN.l[0], '#mine'], scope: 'tests', sessionIds: [a.id] });
  assert.equal(out.separate, true); assert.equal(out.changedSteps, 2); assert.equal(out.element.name, 'Top sign in');
  assert.deepEqual(await locatorsOf(b.steps[0]), SIGN.l);
  assert.deepEqual((await el.list(w.org)).map((x) => x.alike.length), [0, 0]);
  const one = await el.change(w.org, out.element.id, { locators: ['#only'], scope: 'step', actionId: a.steps[1] });
  assert.equal(one.changedSteps, 1);
  assert.deepEqual(await locatorsOf(a.steps[0]), [SIGN.l[0], '#mine']);
  // Where the chosen test is all there is, the element itself changes.
  const same = await el.change(w.org, e.id, { locators: ['#b'], scope: 'tests', sessionIds: [b.id] });
  assert.equal(same.separate, false); assert.equal(same.element.id, e.id);
});

test('only on one website: the steps there get their own, the other website keeps what it had', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN, { ...SIGN, url: 'https://other.test/' }]), b = await w.testOf(p, 'B', [{ ...SIGN, url: 'https://staging.other.test/x' }]);
  const [e] = await el.list(w.org);
  assert.deepEqual((await el.get(w.org, e.id)).uses.map((u) => u.site), ['shop.test', 'other.test', 'other.test']);
  const out = await el.change(w.org, e.id, { locators: ['#theirs'], scope: 'site', site: 'other.test' });
  assert.deepEqual([out.changedSteps, out.changedTests, out.separate, out.element.sites], [2, 2, true, ['other.test']]);
  assert.deepEqual(await locatorsOf(a.steps[0]), SIGN.l); assert.deepEqual(await locatorsOf(b.steps[0]), ['#theirs']);
  await assert.rejects(el.change(w.org, e.id, { locators: ['#q'], scope: 'site', site: 'none.test' }), (err) => err.status === 400);
});

test('versions: each change is kept, also through a split, and any of the earlier ones can be gone back to', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN]), b = await w.testOf(p, 'B', [SIGN]);
  const [e] = await el.list(w.org);
  for (let i = 1; i <= 6; i++) await el.change(w.org, e.id, { locators: [`#v${i}`] });
  assert.deepEqual((await el.get(w.org, e.id)).earlier.map((v) => v.locators[0]), ['#v5', '#v4', '#v3', '#v2', '#v1', SIGN.l[0]]);
  const own = await el.change(w.org, e.id, { locators: ['#mine'], scope: 'tests', sessionIds: [b.id] });
  const earlier = (await el.get(w.org, own.element.id)).earlier;
  assert.deepEqual(earlier.map((v) => v.locators[0]), ['#v6', '#v5', '#v4', '#v3', '#v2', '#v1', SIGN.l[0]]);
  await el.restore(w.org, own.element.id, earlier.at(-1).id, { version: own.element.version });
  assert.deepEqual(await locatorsOf(b.steps[0]), SIGN.l); assert.deepEqual(await locatorsOf(a.steps[0]), ['#v6']);
});

test('a copy stays with the step it came from, and a new recording joins by itself', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN]);
  const [e] = await el.list(w.org);
  const later = await w.testOf(p, 'Later', [SIGN]);
  await el.linkSteps(w.org, [later.id]);
  assert.equal(await elementOf(later.steps[0]), e.id);
  const added = await insertAction(a.id, 1, { actionType: 'click', url: 'https://www.shop.test/z', locatorValues: SIGN.l });
  await el.ofTest(w.org, a.id);
  assert.equal(await elementOf(added.id), e.id);
});

test('a step whose selectors were changed on their own leaves its element, which is untouched', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN]), b = await w.testOf(p, 'B', [SIGN]);
  const [e] = await el.list(w.org);
  await updateAction(a.steps[0], { locator_value_1: '#x' });
  const of = await el.ofTest(w.org, a.id);
  assert.notEqual(of[a.steps[0]].id, e.id);
  assert.deepEqual((await el.get(w.org, e.id)).locators, SIGN.l);
  assert.deepEqual(await locatorsOf(b.steps[0]), SIGN.l);
  // Its first selector taken away: no element.
  await updateAction(a.steps[0], { locator_value_1: '' });
  assert.deepEqual(await el.ofTest(w.org, a.id), {});
});

test('alike: offered to be joined; joined, the steps of both get the selectors of both; or kept apart for good', async () => {
  const w = await workspace(), p = await w.project('P');
  await w.testOf(p, 'A', [SIGN]);
  const b = await w.testOf(p, 'B', [{ l: [SIGN.l[0], '.else'] }]);
  const list = await el.list(w.org);
  assert.equal(list.length, 2); assert.ok(list.every((x) => x.alike.length === 1));
  assert.deepEqual(list.map((x) => x.alike[0].inTest).sort(), ['A', 'B']);
  const mine = list.find((x) => x.locators[1] === '#signin'), other = list.find((x) => x !== mine);
  await el.keepApart(w.org, other.id, mine.id);
  assert.ok((await el.list(w.org)).every((x) => x.alike.length === 0));
  const out = await el.join(w.org, mine.id, other.id);
  assert.equal(out.changedSteps, 2); assert.equal(out.element.steps, 2);
  assert.deepEqual(await locatorsOf(b.steps[0]), [...SIGN.l, '.else'], 'nothing that found it is lost');
  const kept = (await el.get(w.org, mine.id)).earlier;
  assert.deepEqual(kept.map((v) => v.locators), [SIGN.l, [SIGN.l[0], '.else']], 'what the other one was is there to go back to');
});

test('two people at once: the second is told, and nothing is lost', async () => {
  const w = await workspace(), p = await w.project('P');
  await w.testOf(p, 'A', [SIGN]);
  const [e] = await el.list(w.org);
  await el.change(w.org, e.id, { locators: ['#first'], version: e.version });
  await assert.rejects(el.change(w.org, e.id, { locators: ['#second'], version: e.version }), (err) => err.code === 'ELEMENT_CHANGED' && err.status === 409);
  assert.deepEqual((await el.get(w.org, e.id)).locators, ['#first']);
});

test('a variable the new selector names: the tests with no value for it are said', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [{ type: 'remember', value: JSON.stringify({ name: 'DAY', from: 'text' }) }, SIGN]);
  const b = await w.testOf(p, 'B', [SIGN]);
  const [e] = await el.list(w.org);
  const seen = await el.preview(w.org, { pageElementId: e.id, locators: ["[aria-label='{{DAY}}']"] });
  assert.equal(seen.uses.length, 2);
  assert.deepEqual(seen.withoutValue, [{ sessionId: b.id, test: 'B', names: ['DAY'] }]);
  assert.deepEqual((await el.preview(w.org, { pageElementId: e.id, locators: ["[aria-label='{{TODAY}}']"] })).withoutValue, [], 'a value every run makes');
  assert.ok(a);
});

test('deleting: never one in use; one nobody named goes by itself when its last test does, a named one stays', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN, { l: ['#plain'] }]);
  const list = await el.list(w.org);
  const named = list.find((e) => e.locators.length === 2);
  await assert.rejects(el.remove(w.org, named.id), (err) => err.code === 'ELEMENT_IN_USE');
  await el.rename(w.org, named.id, 'Kept');
  await query('DELETE FROM sessions WHERE id = $1', [a.id]);
  assert.deepEqual((await el.list(w.org)).map((e) => [e.name, e.steps]), [['Kept', 0]]);
  await el.remove(w.org, named.id);
  assert.equal((await el.list(w.org)).length, 0);
});

test('a step from code: what a run learns never changes a shared element; a change here makes the step look here', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN]);
  const c = await w.testOf(p, 'C', [{ ...SIGN, code: { key: 'k', locator: { by: 'x' }, learned: SIGN.l } }]);
  const [e] = await el.list(w.org);
  assert.equal(e.steps, 2);
  await query(`UPDATE actions SET locator_value_1 = '#learned' WHERE id = $1`, [c.steps[0]]);
  assert.deepEqual((await el.get(w.org, e.id)).locators, SIGN.l); assert.deepEqual(await locatorsOf(a.steps[0]), SIGN.l);
  const own = (await el.ofTest(w.org, c.id))[c.steps[0]];
  await el.change(w.org, own.id, { locators: ['#said'] });
  assert.deepEqual((await query('SELECT code FROM actions WHERE id = $1', [c.steps[0]])).rows[0].code.learned, ['edited']);
});

test('a check of several values and a comparison are not shared: they keep their selectors in their own settings', async () => {
  const w = await workspace(), p = await w.project('P');
  await w.testOf(p, 'A', [{ ...SIGN, type: 'assert-compare', value: '{}' }, { ...SIGN, type: 'assert-list', value: JSON.stringify({ each: [{ locators: SIGN.l }] }) }, { ...SIGN, type: 'assert-list', value: '{"items":{}}' }]);
  const list = await el.list(w.org);
  assert.equal(list.length, 1); assert.equal(list[0].steps, 1);
});

test('another workspace sees and changes nothing', async () => {
  const w = await workspace(), x = await workspace(), p = await w.project('P');
  await w.testOf(p, 'A', [SIGN]);
  const [e] = await el.list(w.org);
  for (const f of [() => el.get(x.org, e.id), () => el.change(x.org, e.id, { locators: ['#x'] }), () => el.rename(x.org, e.id, 'n'), () => el.join(x.org, e.id, e.id.replace(/.$/, (c) => (c === '0' ? '1' : '0'))), () => el.remove(x.org, e.id), () => el.preview(x.org, { pageElementId: e.id })]) await assert.rejects(f, (err) => err.status === 404);
  assert.equal((await el.list(x.org)).length, 0);
});

test('undo takes back what the person did, never what someone else did since; without saying which version it is refused', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN]);
  const [e] = await el.list(w.org);
  const first = await el.change(w.org, e.id, { locators: ['#first'] });
  await el.change(w.org, e.id, { locators: ['#theirs'] });
  await assert.rejects(el.restore(w.org, e.id, first.before, { version: first.element.version }), (err) => err.code === 'ELEMENT_CHANGED' && /Nothing was changed back/.test(err.message));
  await assert.rejects(el.restore(w.org, e.id, first.before), (err) => err.status === 400);
  await assert.rejects(el.restore(w.org, e.id, 'nonsense', { version: 3 }), (err) => err.status === 404);
  assert.deepEqual(await locatorsOf(a.steps[0]), ['#theirs']);
});

test('undo of "only in this test": the steps are back in the element they came from', async () => {
  const w = await workspace(), p = await w.project('P');
  await w.testOf(p, 'A', [SIGN]); const b = await w.testOf(p, 'B', [SIGN]);
  const [e] = await el.list(w.org);
  const own = await el.change(w.org, e.id, { locators: ['#mine'], scope: 'tests', sessionIds: [b.id] });
  const back = await el.restore(w.org, own.element.id, own.before, { version: own.element.version });
  assert.equal(back.element.id, e.id); assert.deepEqual(await locatorsOf(b.steps[0]), SIGN.l);
  assert.deepEqual((await el.list(w.org)).map((x) => x.steps), [2]);
});

// A click said “Add to cart” and looked at “Remove”.
test('changed into another thing: the steps say its new name, the others keep theirs, and undo brings the old one back', async () => {
  const w = await workspace(), p = await w.project('P');
  const BUY = { l: ["//button[normalize-space(.)='Add to cart']"] };
  const has = JSON.stringify({ target: 'button “Add to cart”', rules: [{ kind: 'class', name: 'on', present: true }] });
  const a = await w.testOf(p, 'A', [BUY, { ...BUY, type: 'assert-element-has', value: has }, { ...BUY, type: 'fill', value: 'x' }, { ...BUY, type: 'assert-element-visible', value: 'Add to cart' }]);
  await query('UPDATE actions SET visual_check_data = $2 WHERE id = $1', [a.steps[0], JSON.stringify({ label: 'Add to cart', within: 'Backpack', kept: 1 })]);
  const all = async () => (await query('SELECT * FROM actions WHERE session_id = $1 ORDER BY sequence', [a.id])).rows;
  const before = await all(), nameNow = async (id) => (await query('SELECT name FROM page_elements WHERE id = $1', [id])).rows[0].name;
  let [e] = await el.list(w.org); const was = e.name;
  // Only the check: the click keeps its words and its element its name.
  const one = await el.change(w.org, e.id, { locators: ['#remove'], scope: 'step', actionId: a.steps[1], name: 'Remove button' });
  assert.equal(one.element.name, 'Remove button');
  assert.deepEqual(JSON.parse((await all())[1].value), { target: '“Remove”', rules: JSON.parse(has).rules });
  assert.deepEqual((await all())[0].visual_check_data, before[0].visual_check_data);
  assert.equal(await nameNow(e.id), was);
  await el.restore(w.org, one.element.id, one.before, { version: one.element.version });
  assert.deepEqual((await all()).map(({ element_id, value, ...r }) => ({ ...r, value: r.action_type === 'assert-element-has' ? JSON.parse(value) : value })), before.map(({ element_id, value, ...r }) => ({ ...r, value: r.action_type === 'assert-element-has' ? JSON.parse(value) : value })));
  // Everywhere: all of them, and the element itself. A selector whose tag is known: “Remove”, not “Remove button”.
  [e] = await el.list(w.org);
  const out = await el.change(w.org, e.id, { locators: ['button#remove'], name: 'Remove' });
  assert.deepEqual((await all())[0].visual_check_data, { label: 'Remove', kept: 1 });
  assert.equal((await all())[2].value, 'x', 'what is typed is no name');
  assert.equal((await all())[3].value, 'Remove');
  assert.equal(await nameNow(e.id), 'Remove');
  const back = await el.restore(w.org, e.id, out.before, { version: out.element.version });
  assert.equal(await nameNow(e.id), was);
  assert.deepEqual((await all())[0].visual_check_data, before[0].visual_check_data);
  // And forward again from the undo.
  await el.restore(w.org, e.id, back.before, { version: back.element.version });
  assert.equal(await nameNow(e.id), 'Remove'); assert.equal((await all())[0].visual_check_data.label, 'Remove');
  // Without a name nothing is renamed: a repaired selector.
  const [now] = await el.list(w.org);
  await el.change(w.org, now.id, { locators: ['#repaired'] });
  assert.equal((await all())[0].visual_check_data.label, 'Remove');
});

test('changed on its own into an element that is there already: said beforehand, the step says its name, and undo moves only that step back', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN, SIGN, { l: ['#out'] }]);
  await query('UPDATE actions SET visual_check_data = $2 WHERE id = $1', [a.steps[1], JSON.stringify({ label: 'Sign in', within: 'Header' })]);
  const list = await el.list(w.org), e = list.find((x) => x.locators[0] === SIGN.l[0]), out = list.find((x) => x.locators[0] === '#out');
  await el.rename(w.org, out.id, 'Sign out');
  const pre = await el.preview(w.org, { pageElementId: e.id, locators: ['#out'] });
  assert.deepEqual(pre.already, { id: out.id, name: 'Sign out', steps: 1, tests: 1 });
  assert.equal((await el.preview(w.org, { pageElementId: e.id, locators: e.locators })).already, null, 'not itself');
  const rows = async () => (await query('SELECT * FROM actions WHERE session_id = $1 ORDER BY sequence', [a.id])).rows, before = await rows();
  const r = await el.change(w.org, e.id, { locators: ['#out'], scope: 'step', actionId: a.steps[1], name: 'Sign out' });
  assert.equal(r.element.id, out.id); assert.equal(r.element.steps, 2); assert.ok(r.before);
  assert.deepEqual((await rows())[1].visual_check_data, { label: 'Sign out' });
  assert.equal((await el.get(w.org, out.id)).earlier.length, 0, 'the element itself was never anything else');
  const back = await el.restore(w.org, out.id, r.before, { version: r.element.version });
  assert.equal(back.element.id, e.id);
  assert.deepEqual(await rows(), before);
  // The step was changed again since: nothing to take back.
  const again = await el.change(w.org, e.id, { locators: ['#out'], scope: 'step', actionId: a.steps[1] });
  await updateAction(a.steps[1], { locator_value_1: '#else' });
  await assert.rejects(el.restore(w.org, out.id, again.before, { version: again.element.version }), (err) => err.code === 'ELEMENT_CHANGED');
});

test('undo gives a step back as it was: the gap between its selectors, their kind, and how its code finds it', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [{ l: ['Sign in', null, '#signin'] }, { l: ['Sign in', '#signin'], code: { key: 'k', locator: { by: 'x' }, always: true } }]);
  await query(`UPDATE actions SET locator_type = 'text' WHERE session_id = $1`, [a.id]);
  const all = async () => (await query('SELECT * FROM actions WHERE session_id = $1 ORDER BY sequence', [a.id])).rows;
  const [e] = await el.list(w.org); const before = await all();
  assert.equal(e.steps, 2);
  const out = await el.change(w.org, e.id, { locators: ['#new'] });
  assert.deepEqual((await all())[1].code.learned, ['edited']);
  await el.restore(w.org, e.id, out.before, { version: out.element.version });
  assert.deepEqual(await all(), before);
});

test('a step edited by hand a moment before a change or a join keeps what was typed', async () => {
  const w = await workspace(), p = await w.project('P');
  const a = await w.testOf(p, 'A', [SIGN]), b = await w.testOf(p, 'B', [SIGN]), c = await w.testOf(p, 'C', [{ l: [SIGN.l[0], '.c'] }]);
  const list = await el.list(w.org), e = list.find((x) => x.steps === 2), o = list.find((x) => x.steps === 1);
  await updateAction(a.steps[0], { locator_value_1: '#by-hand' });
  assert.equal((await el.change(w.org, e.id, { locators: ['#new'] })).changedSteps, 1);
  assert.equal((await locatorsOf(a.steps[0]))[0], '#by-hand'); assert.deepEqual(await locatorsOf(b.steps[0]), ['#new']);
  const now = await el.get(w.org, e.id);
  await el.join(w.org, e.id, o.id, { version: now.version, otherVersion: o.version });
  assert.deepEqual(await locatorsOf(c.steps[0]), ['#new', SIGN.l[0], '.c']);
  await assert.rejects(el.change(w.org, e.id, { locators: ['#late'], version: now.version }), (err) => err.code === 'ELEMENT_CHANGED', 'joined meanwhile');
});

test('people moving steps while everything is linked and changed: nobody gets an error, every step ends up linked', async () => {
  const w = await workspace(), p = await w.project('P');
  const L = ['#a', '#b', '#c', '#d', '#e', '#f'], tests = [];
  for (let i = 0; i < 60; i++) tests.push(await w.testOf(p, `T${i}`, L.map((_, n) => ({ l: [L[(n * (i % 5 + 1) + i) % 6], '.x'] }))));
  let stop = false, moves = 0;
  const mover = async (k) => { while (!stop) { const t = tests[(k * 17 + moves) % tests.length]; await reorderSessionActions(t.id, [...t.steps].sort(() => Math.random() - 0.5)); moves++; } };
  const movers = Promise.all([1, 2, 3, 4].map(mover)).catch((err) => err);
  try {
    // One step at a time: a statement of this test's own that wrote six steps at once waited in a circle with a
    // mover now and then and was ended by the database itself, which said nothing about the product.
    for (let i = 0; i < 4; i++) { for (const id of tests[i].steps) await query('UPDATE actions SET element_id = NULL WHERE id = $1', [id]); await el.linkSteps(w.org); }
    const e = (await el.list(w.org)).find((x) => x.locators[0] === '#a');
    for (let i = 0; i < 3; i++) await el.change(w.org, e.id, { locators: [`#a${i}`, '.x'] });
  } finally { stop = true; }
  assert.equal((await movers) instanceof Error ? (await movers).message : '', '', 'nobody who moved a step got an error');
  assert.ok(moves > 20, `${moves} moves`);
  await el.linkSteps(w.org);
  assert.equal((await query('SELECT count(*)::int AS n FROM actions WHERE session_id = ANY($1) AND element_id IS NULL', [tests.map((t) => t.id)])).rows[0].n, 0);
});

test('a check against another element, and a gap to one, find it the new way when its selectors change', async () => {
  const w = await workspace(), p = await w.project('P'), other = (l) => ({ target: 'the pop-up', locatorType: 'css', locatorValues: l });
  const steps = [{ l: ['#pop', '.pop'] }, { type: 'assert-element-has', l: ['#list'], value: JSON.stringify({ rules: [{ kind: 'size', name: 'height', op: 'lt', against: 'element', other: other(['#pop', '.pop']) }] }) },
    { type: 'remember', l: ['#list'], value: JSON.stringify({ name: 'GAP', from: 'gap', other: other(['#else']) }) }];
  const a = await w.testOf(p, 'A', steps), b = await w.testOf(p, 'B', [...steps, steps[0]]);
  const held = async (id) => { const v = JSON.parse((await query('SELECT value FROM actions WHERE id = $1', [id])).rows[0].value); return (v.other || v.rules[0].other).locatorValues; };
  const pop = (await el.list(w.org)).find((e) => e.locators[0] === '#pop');
  // One of B's two steps alone: its other step still finds the pop-up the old way, and so does the check.
  await el.change(w.org, pop.id, { locators: ['#only'], scope: 'step', actionId: b.steps[3] });
  assert.deepEqual(await held(b.steps[1]), ['#pop', '.pop']);
  const out = await el.change(w.org, pop.id, { locators: ["//div[@id='deals']"] });
  assert.deepEqual([await held(a.steps[1]), await held(b.steps[1])], [["//div[@id='deals']"], ["//div[@id='deals']"]]);
  assert.deepEqual(await held(a.steps[2]), ['#else'], 'another element is left alone');
  await el.restore(w.org, pop.id, out.before, { version: out.element.version });
  assert.deepEqual(await held(a.steps[1]), ['#pop', '.pop'], 'undone with the change');
});

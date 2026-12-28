import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDialogManager, dialogLookahead, parseDialogSpec, defaultDialogAccepted, noDialogMessage } from './dialogs.js';

const dlg = (o) => ({ action_type: 'dialog', value: JSON.stringify({ accepted: true, promptText: null, message: '', ...o }) });
function fakePage() {
  const listeners = [];
  return { on: (ev, fn) => { if (ev === 'dialog') listeners.push(fn); }, listeners, open: async (type, message = '', dflt = '') => {
    const d = { type: () => type, message: () => message, defaultValue: () => dflt, answer: null, accept: async (t) => { d.answer = ['accept', t]; }, dismiss: async () => { d.answer = ['dismiss']; } };
    for (const fn of listeners) await fn(d);
    return d.answer;
  } };
}

test('dialogLookahead: only the dialog steps immediately after the step, in order', () => {
  const actions = [{ action_type: 'click' }, dlg({ type: 'confirm', accepted: false }), dlg({ type: 'prompt', promptText: 'Ada' }), { action_type: 'click' }, dlg({ type: 'alert' })];
  assert.deepEqual(dialogLookahead(actions, 0).map(d => [d.type, d.accepted, d.promptText]), [['confirm', false, null], ['prompt', true, 'Ada']]);
  assert.deepEqual(dialogLookahead(actions, 2), []);
  assert.equal(dialogLookahead(actions, 3).length, 1);
  // Inside an "only if" right after the step that asks (a block starts with a `condition` step in a run).
  assert.deepEqual(dialogLookahead([{ action_type: 'click' }, { action_type: 'condition' }, dlg({ type: 'confirm' }), { action_type: 'click' }], 0).map(d => d.type), ['confirm']);
  assert.throws(() => parseDialogSpec({ value: '{"type":"toast"}' }), /This dialog step does not say which kind of dialog it answers/);
});

test('armed answers are used in order; an un-armed alert is accepted, confirm and prompt dismissed', async () => {
  const m = createDialogManager(); const page = fakePage(); m.attach(page); m.attach(page);
  assert.equal(page.listeners.length, 1, 'attached once');
  m.arm([{ type: 'confirm', accepted: true }, { type: 'prompt', accepted: true, promptText: 'Ada' }, { type: 'confirm', accepted: false }]);
  assert.deepEqual(await page.open('confirm', 'Sure?'), ['accept', undefined]);
  assert.deepEqual(await page.open('prompt', 'Name?'), ['accept', 'Ada']);
  assert.deepEqual(await page.open('confirm'), ['dismiss']);
  assert.deepEqual(await page.open('confirm'), ['dismiss']);          // nothing armed any more
  assert.deepEqual(await page.open('alert'), ['accept', undefined]);
  assert.deepEqual(await page.open('prompt'), ['dismiss']);
  assert.deepEqual(await page.open('beforeunload'), ['accept', undefined]);
  assert.equal(m.seen().length, 6, 'beforeunload is not a recorded dialog');
  assert.equal(defaultDialogAccepted('confirm'), false);
});

test('a run that accepts what its steps say nothing about: a confirm too, a prompt not, and an armed answer before it', async () => {
  const m = createDialogManager({ accept: true }); const page = fakePage(); m.attach(page);
  m.arm([{ type: 'confirm', accepted: false }, { type: 'alert', accepted: false }]);
  assert.deepEqual([await page.open('confirm'), await page.open('alert')], [['dismiss'], ['dismiss']], 'what a dialog step says');
  assert.deepEqual([await page.open('confirm'), await page.open('alert'), await page.open('prompt'), await page.open('beforeunload')], [['accept', undefined], ['accept', undefined], ['dismiss'], ['accept', undefined]]);
  assert.deepEqual([defaultDialogAccepted('confirm', true), defaultDialogAccepted('prompt', true), defaultDialogAccepted('confirm')], [true, false, false]);
  // Any step of the run may say it.
  const { acceptsDialogs } = await import('./dialogs.js');
  assert.deepEqual([acceptsDialogs([{ code: null }, {}, { code: { dialogs: 'accept' } }]), acceptsDialogs([{ code: { dialogs: 'dismiss' } }, { code: { src: [] } }]), acceptsDialogs(null)], [true, false, false]);
});

test('the dialog step passes when that dialog was seen, fails with the contract message when not, and on a different type', async () => {
  const m = createDialogManager(); const page = fakePage(); m.attach(page);
  m.arm([{ type: 'confirm', accepted: true }]);
  await page.open('confirm', 'Delete?');
  assert.deepEqual(await m.expect({ type: 'confirm', message: 'Remove?' }), { kind: 'dialog', type: 'confirm', message: 'Delete?', accepted: true, recordedMessage: 'Remove?' });
  await assert.rejects(m.expect({ type: 'confirm' }, { timeoutMs: 60 }), { message: 'Expected a confirm dialog after the previous step, but none appeared' });
  assert.equal(noDialogMessage('alert'), 'Expected an alert dialog after the previous step, but none appeared');
  await page.open('alert', 'hi');
  await assert.rejects(m.expect({ type: 'confirm' }), /Expected a confirm dialog after the previous step, but an alert dialog appeared/);
  // a dialog arriving a moment after the triggering step returned is still seen
  setTimeout(() => page.open('alert', 'late'), 80);
  assert.equal((await m.expect({ type: 'alert' }, { timeoutMs: 1000 })).message, 'late');
  // arming for the next step forgets dialogs nobody claimed
  await page.open('alert'); m.arm([]); assert.equal(m.seen().length, 0);
});

test('attachContext covers pages opened later', () => {
  const m = createDialogManager(); const first = fakePage(); let onPage;
  m.attachContext({ pages: () => [first], on: (ev, fn) => { onPage = fn; } });
  const popup = fakePage(); onPage(popup);
  assert.equal(first.listeners.length, 1); assert.equal(popup.listeners.length, 1);
});

test('a dialog of any kind, and one that has to say something', async () => {
  const { parseDialogSpec, saysEnough, wrongWordsMessage, noDialogMessage } = await import('./dialogs.js');
  assert.deepEqual(parseDialogSpec({ value: '{"type":"any","accepted":false,"says":"Sure?"}' }), { type: 'any', accepted: false, promptText: null, message: '', says: 'Sure?' });
  assert.equal('says' in parseDialogSpec({ value: '{"type":"alert"}' }), false); assert.throws(() => parseDialogSpec({ value: '{"type":"window"}' }));
  assert.deepEqual([saysEnough({}, 'x'), saysEnough({ says: 'Delete  the' }, 'Delete the order?'), saysEnough({ says: 'delete' }, 'Delete')], [true, true, false]);
  assert.equal(noDialogMessage('any'), 'Expected a dialog after the previous step, but none appeared'); assert.match(wrongWordsMessage({ says: 'a' }, 'b'), /should say “a”, but it says “b”/);
});

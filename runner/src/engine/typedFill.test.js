import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { handleFill, typeText, TYPE_KEYS_MAX } from './actionHandlers.js';

// The sign-in form of a real shop (2026-11-24), reduced to what mattered: its script turns
// the button on when a key is RELEASED in either field, and looks at nothing else. A fill
// that sets the text without a key left the button disabled and the click on it failed.
const PAGE = `<form id="login_form">
  <input id="login_email" type="email" data-testid="input-modal-email">
  <input id="login_pass" type="password" maxlength="12">
  <button type="button" id="btn-primary" disabled>Sign In</button>
  <input id="when" type="date">
  <input id="has" type="text" value="old text">
  <textarea id="note"></textarea>
  <div id="rich" contenteditable="true"></div>
  <input id="ro" type="text" readonly>
</form>
<script>(() => {
  window.seen = [];
  const note = (e) => window.seen.push(e.type + (e.key ? ':' + e.key : '') + (e.isTrusted ? '' : ' (script)'));
  for (const t of ['keydown', 'keypress', 'input', 'keyup']) document.addEventListener(t, note, true);
  const check = () => { document.querySelector('#btn-primary').disabled = !(/^\\S+@\\S+\\.\\S+$/.test(login_email.value) && login_pass.value !== ''); };
  login_email.addEventListener('keyup', check); login_pass.addEventListener('keyup', check);
})();</script>`;
const step = (o) => ({ id: 'a', sequence: 1, action_type: 'fill', locator_value_1: '#login_email', ...o });
const disabled = (page) => page.evaluate(() => document.querySelector('#btn-primary').disabled);
const seen = (page) => page.evaluate(() => { const s = window.seen; window.seen = []; return s; });

test('a fill recorded as typed presses the keys, so a page that listens for keys sees them; one that was not is set in one go as before', async () => {
  const browser = await chromium.launch(); const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    // As recorded before the recorder noted how text was entered: no key, the button stays off.
    await handleFill(page, step({ value: 'a@b.co' }));
    await handleFill(page, step({ locator_value_1: '#login_pass', value: 'secret' }));
    assert.equal(await disabled(page), true, 'the failure of the real run');
    assert.equal((await seen(page)).some(e => e.startsWith('key')), false, 'a fill in one go presses no key');

    // The same two steps, recorded as typed.
    await page.setContent(PAGE);
    const r = await handleFill(page, step({ value: 'a@b.co', typed: true }));
    assert.equal(r.selectorUsed, '#login_email'); assert.equal(r.locatorLog.used, '#login_email');
    const email = await seen(page);
    assert.deepEqual(email.slice(0, 4), ['keydown:a', 'keypress:a', 'input', 'keyup:a'], 'each character is a real key: down, press, the text, up');
    assert.equal(email.filter(e => e.startsWith('keyup')).length, 6);
    assert.equal(email.some(e => e.includes('(script)')), false, 'the keys are the browser\'s own, not events a script made');
    await handleFill(page, step({ locator_value_1: '#login_pass', value: 'secret', typed: true }));
    assert.equal(await page.inputValue('#login_email'), 'a@b.co'); assert.equal(await page.inputValue('#login_pass'), 'secret');
    assert.equal(await disabled(page), false, 'the page turned its button on, as it did for the person');
  } finally { await browser.close(); }
});

test('typed text replaces what the field holds, and fields the keyboard does not spell into are set in one go', async () => {
  const browser = await chromium.launch(); const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    await handleFill(page, step({ locator_value_1: '#has', value: 'new', typed: true }));
    assert.equal(await page.inputValue('#has'), 'new', 'not "old textnew"');
    // An empty field is not touched before the first key.
    await seen(page);
    await handleFill(page, step({ locator_value_1: '#login_email', value: 'x', typed: true }));
    assert.deepEqual(await seen(page), ['keydown:x', 'keypress:x', 'input', 'keyup:x']);
    // A date control: its keys do not spell "2026-11-24".
    await handleFill(page, step({ locator_value_1: '#when', value: '2026-11-24', typed: true }));
    assert.equal(await page.inputValue('#when'), '2026-11-24');
    // A text area takes Enter as a new line; a rich text box is typed into as well.
    await handleFill(page, step({ locator_value_1: '#note', value: 'one\ntwo', typed: true }));
    assert.equal(await page.inputValue('#note'), 'one\ntwo');
    await handleFill(page, step({ locator_value_1: '#rich', value: 'hello', typed: true }));
    assert.equal(await page.textContent('#rich'), 'hello');
    // A line break anywhere else is not pressed as Enter (it could send a message or submit a form).
    await seen(page);
    await handleFill(page, step({ locator_value_1: '#rich', value: 'a\nb', typed: true }));
    assert.equal((await seen(page)).some(e => e === 'keydown:Enter'), false);
    // Empty text empties the field and presses nothing more.
    await handleFill(page, step({ locator_value_1: '#has', value: '', typed: true }));
    assert.equal(await page.inputValue('#has'), '');
    // A long text: the end is typed, what comes before it is set first, and the whole text is there.
    const long = 'x'.repeat(TYPE_KEYS_MAX + 37) + 'END';
    await seen(page);
    await handleFill(page, step({ locator_value_1: '#note', value: long, typed: true }));
    assert.equal(await page.inputValue('#note'), long);
    const longKeys = await seen(page);
    assert.equal(longKeys[0], 'keydown:Delete', 'what the field held ("one", "two") is selected and deleted first, with the Delete key');
    assert.equal(longKeys.filter(e => e.startsWith('keyup') && e !== 'keyup:Delete').length, TYPE_KEYS_MAX);
    // typeText also takes a locator (a lookup that gave no handle).
    await typeText(page.locator('#login_pass'), 'abc');
    assert.equal(await page.inputValue('#login_pass'), 'abc');
  } finally { await browser.close(); }
});

test('typing waits for the field like a fill does: a read-only field fails the step instead of being typed at', async () => {
  const browser = await chromium.launch(); const page = await browser.newPage();
  try {
    await page.setContent(PAGE);
    const el = await page.$('#ro');
    const short = { waitForElementState: (state) => el.waitForElementState(state, { timeout: 300 }), evaluate: (...a) => el.evaluate(...a), fill: (...a) => el.fill(...a), type: (...a) => el.type(...a) };
    await assert.rejects(typeText(short, 'x'), /Timeout|editable/i);
    assert.equal(await page.inputValue('#ro'), '');
  } finally { await browser.close(); }
});

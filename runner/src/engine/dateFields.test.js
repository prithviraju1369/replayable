// A date or time field takes its value only in its own form (APP-SIDE.md feature 8): a step whose
// text is written another way fails with one plain sentence per kind of field, saying what to
// do, whether the step is typed key by key or set in one go. Other failures keep their words.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { handleFill, dateFieldWords } from './actionHandlers.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });
async function onPage(html, work) {
  const page = await browser.newPage();
  try { await page.setContent(html); return await work(page); } finally { await page.close(); }
}
const FIELDS = `<input id="date" type="date"><input id="time" type="time"><input id="datetime-local" type="datetime-local">
<input id="month" type="month"><input id="week" type="week"><input id="color" type="color"><input id="text" type="text">`;
const fill = (css, value, more = {}) => ({ id: 'a', sequence: 1, action_type: 'fill', value, locator_value_1: css, ...more });

test('one sentence per kind of field: what it takes, and what to do', () => {
  assert.equal(dateFieldWords('date'), 'This date field takes a date written 2026-12-05 (year, month, day); the text of this step is written another way. Write it 2026-12-05, or in “Use a variable” choose Dates: 2026-11-27.');
  assert.equal(dateFieldWords('time'), 'This time field takes a time written 09:30 (hours, minutes); the text of this step is written another way. Write it 09:30.');
  assert.match(dateFieldWords('datetime-local'), /^This date and time field takes a date and time written 2026-12-05T09:30 .* Write it 2026-12-05T09:30\.$/);
  assert.match(dateFieldWords('month'), /^This month field takes a month written 2026-12 .* Write it 2026-12\.$/);
  assert.match(dateFieldWords('week'), /^This week field takes a week written 2026-W49 .* Write it 2026-W49\.$/);
  for (const kind of ['text', 'color', 'range', null, undefined, 'toString', '__proto__']) assert.equal(dateFieldWords(kind), null, String(kind));
});

test('set in one go or typed key by key, a date written another way fails with the sentence of its field, and the text is not repeated', async () => {
  await onPage(FIELDS, async (page) => {
    const wrong = { date: '12/05/2026', time: '9.30 am', 'datetime-local': '12/05/2026 09:30', month: 'Dec 2026', week: 'week 49' };
    for (const typed of [false, true]) {
      for (const [kind, value] of Object.entries(wrong)) {
        const err = await handleFill(page, fill(`#${kind}`, value, { typed })).then(() => null, e => e);
        assert.ok(err, `${kind} (${typed ? 'typed' : 'in one go'}) should fail`);
        assert.equal(err.message, dateFieldWords(kind), `${kind} (${typed ? 'typed' : 'in one go'})`);
        assert.ok(!err.message.includes(value), 'the step’s text is not in the sentence');
        assert.ok(err.locatorLog, 'the run still keeps how the field was found');
        assert.equal(await page.inputValue(`#${kind}`), '');
      }
    }
  });
});

test('a date in the field’s own form is set as before, and other failures keep their words', async () => {
  await onPage(FIELDS, async (page) => {
    for (const typed of [false, true]) {
      for (const [kind, value] of [['date', '2026-12-05'], ['time', '09:30'], ['datetime-local', '2026-12-05T09:30'], ['month', '2026-12'], ['week', '2026-W49']]) {
        await handleFill(page, fill(`#${kind}`, value, { typed }));
        assert.equal(await page.inputValue(`#${kind}`), value);
      }
    }
    // A colour written another way is no date: Playwright's own words stay.
    await assert.rejects(handleFill(page, fill('#color', 'not a colour')), /Malformed value/);
    await handleFill(page, fill('#text', '12/05/2026'));
    assert.equal(await page.inputValue('#text'), '12/05/2026');
  });
});

// A text written the field's way that names a date or time that does not exist (review 2026-12-06,
// AE-4): the sentence says that. It used to say "written another way. Write it 2026-12-05" of a text
// that was written exactly that way.
test('a date or time written the field’s way that does not exist is said so, never as written another way', async () => {
  await onPage(FIELDS, async (page) => {
    const none = { date: '2026-02-31', time: '25:00', 'datetime-local': '2026-02-31T09:30', month: '2026-13', week: '2026-W60' };
    for (const typed of [false, true]) {
      for (const [kind, value] of Object.entries(none)) {
        const err = await handleFill(page, fill(`#${kind}`, value, { typed })).then(() => null, e => e);
        assert.ok(err, `${kind} (${typed ? 'typed' : 'in one go'}) should fail`);
        assert.match(err.message, /^This (?:date|time|date and time|month|week) field takes only a .+ that exists?; the text of this step is written the right way \(/, kind);
        assert.ok(!/written another way|Write it /.test(err.message), `${kind}: the form was right`);
        assert.equal(err.message, dateFieldWords(kind, value), kind);
        assert.ok(!err.message.includes(value), 'the step’s text is not in the sentence');
        assert.ok(err.locatorLog, 'the run still keeps how the field was found');
        assert.equal(await page.inputValue(`#${kind}`), '');
      }
    }
    // Spaces around the text do not count, as a fill leaves them out.
    const spaced = await handleFill(page, fill('#date', ' 2026-02-31 ')).then(() => null, e => e);
    assert.equal(spaced.message, dateFieldWords('date', '2026-02-31'));
    // The field's way, with seconds the field itself leaves out: the form is what is off, not the day.
    const seconds = await handleFill(page, fill('#datetime-local', '2026-12-05T09:30:00')).then(() => null, e => e);
    assert.equal(seconds.message, dateFieldWords('datetime-local'));
    // What exists is taken as before: the last day of February in a leap year, a year's 53rd week.
    for (const [kind, value] of [['date', '2024-02-29'], ['week', '2026-W53'], ['time', '23:59']]) {
      await handleFill(page, fill(`#${kind}`, value));
      assert.equal(await page.inputValue(`#${kind}`), value);
    }
  });
});

test('the words: what does not exist, by kind of field; a text in another form keeps the sentence it had', () => {
  assert.equal(dateFieldWords('date', '2026-02-31'), 'This date field takes only a date that exists; the text of this step is written the right way (year, month, day), but there is no such date. Check its month and its day.');
  assert.equal(dateFieldWords('time', '25:00'), 'This time field takes only a time that exists; the text of this step is written the right way (hours, minutes), but there is no such time. Hours go from 00 to 23 and minutes from 00 to 59.');
  assert.match(dateFieldWords('datetime-local', '2026-02-31T09:30'), /^This date and time field takes only a date and time that exist; .*but there is no such date or no such time\. /);
  assert.match(dateFieldWords('month', '2026-13'), /but there is no such month\. Months go from 01 to 12\.$/);
  assert.match(dateFieldWords('week', '2026-W60'), /but that year has no such week\. Weeks go from W01 to W52, and to W53 in some years\.$/);
  // Another form, or a form the field changed while keeping it: written another way, as without a text.
  for (const [kind, text, kept] of [['date', '12/05/2026', ''], ['date', '2026-12-5', ''], ['time', '9.30 am', ''], ['week', '2026-w49', ''], ['month', 'Dec 2026', ''], ['datetime-local', '2026-12-05 09:30', '2026-12-05T09:30'], ['datetime-local', '2026-12-05T09:30:00', '2026-12-05T09:30']]) {
    assert.equal(dateFieldWords(kind, text, kept), dateFieldWords(kind), `${kind} ${text}`);
  }
  assert.equal(dateFieldWords('text', '2026-02-31'), null);
  // Every sentence starts the way the run page knows its own words by (frontend lib/stepErrors.ts).
  for (const [kind, text] of [['date', '2026-02-31'], ['time', '25:00'], ['datetime-local', '2026-02-31T09:30'], ['month', '2026-13'], ['week', '2026-W60']]) {
    assert.match(dateFieldWords(kind, text), /^This (?:date|time|date and time|month|week) field takes /);
  }
});

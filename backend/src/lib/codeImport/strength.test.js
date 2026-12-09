// A check beside the line of code it stands for: what is plain from the two is said, what is
// not is let pass.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLine, differsFrom, literalsOf } from './strength.js';

const on = { css: '#a' };
const C = (check, more = {}) => ({ check, on, ...more });

test('what a line says is read in the frameworks people use', () => {
  const says = (line) => { const r = readLine(line); return r && [r.want, r.not, ...r.literals].join(' '); };
  for (const [line, want] of [
    ["await expect(page.getByTestId('x')).toHaveText('Saved');", 'exact false saved'], ["await expect(a).not.toContainText('Old')", 'contains true old'], ['await expect(page).toHaveURL(/cart/)', 'pattern false cart'], ['await expect(a).toHaveCount(6)', 'count false 6'],
    ['await expect(a).toBeVisible()', 'shown false'], ['await expect(a).not.toBeVisible()', 'hidden false'], ['await expect(a).toBeHidden()', 'hidden false'], ['expect(total).toBe(42)', 'equal false 42'], ['expect(await a.count()).toBeGreaterThan(1)', 'number false 1'],
    ["expect(page.locator('#a')).to_have_text('x')", 'exact false x'], ['expect(x).not_to_be_visible()', 'hidden false'], ["cy.get('#a').should('have.text', 'Saved')", 'exact false saved'], [".and('contain', 'x')", 'contains false x'], ["cy.url().should('eq', 'https://x.test/cart')", 'exact false https://x.test/cart'],
    [".should('be.visible')", 'shown false'], [".should('exist')", 'there false'], [".should('not.exist')", 'hidden false'], [".should('have.length', 3)", 'count false 3'], [".should('have.attr', 'href', '/cart')", 'attribute false /cart'], [".should('not.contain', 'x')", 'contains true x'],
    ["expect($el.text()).to.equal('A')", 'equal false a'], ["expect(x).to.not.include('y')", 'contains true y'], ['assertEquals(page.title(), "Cart");', 'equal false cart'], ['Assert.assertTrue(msg.getText().contains("Saved"));', 'contains false saved'], ['assertTrue(banner.isDisplayed());', 'shown false'], ['assertFalse(banner.isDisplayed());', 'hidden false'],
    ['assertThat(a.getText()).isEqualTo("x");', 'equal false x'], ['Assert.That(title, Is.EqualTo("Cart"));', 'equal false cart'], ['Assert.AreEqual("Cart", title);', 'equal false cart'], ['assert page.title == "Cart", "wrong title"', 'equal false cart'], ['assert "cart" in driver.current_url', 'contains false cart'], ['assert not "cart" in driver.current_url', 'contains true cart'],
    ['assert "x" not in y', 'contains true x'], ['assert el.is_displayed()', 'shown false'], ['self.assertEqual(a, "b")', 'equal false b'], ['Element Should Contain    id=a    Saved', 'contains false saved'], ['Element Text Should Be    id=a    Saved', 'equal false saved'], ['Page Should Not Contain Element    id=a', 'hidden false'],
  ]) assert.equal(says(line), want, line);
  // Which attribute a line names is read beside its value, so that a check of another one differs (review of 2026-12-06).
  assert.deepEqual([readLine(".should('have.attr', 'href', '/cart')").name, readLine(".should('have.css', 'color', 'rgb(0, 0, 0)')").name], ['href', 'color']);
  for (const line of ['expect(x).toMatchSnapshot()', 'cy.wait(500)', 'softly.assertAll();', 'const a = 1;', '.should(($el) => {']) assert.equal(readLine(line), null, line);
  assert.deepEqual(literalsOf("f('a', \"b\", `c ${x} d`, 42, /^e\\d/)"), ['a', 'b', 'c', 'd', '^e\\d', '42']);
  assert.deepEqual(literalsOf('errors["locked"] + cfg.get("user") + "x"'), ['x']);
});

test('a weaker check, another value and the opposite are said', () => {
  for (const [line, step, re] of [
    ["expect(a).toHaveText('Saved')", C('text', { contains: 'Saved' }), /compares exactly, the check with "contains"/], ["expect(a).toHaveText('Saved')", C('text', { matches: 'Saved' }), /with "matches"/], ["expect(a).toHaveText('Saved')", C('shown'), /only says that it is shown/], ["cy.get('#a').should('have.text', 'Saved')", { check: 'textOnPage', text: 'Saved' }, /anywhere on the page/],
    ["expect(a).toContainText('Saved')", C('shown'), /only says/], ['expect(total).toBe(42)', C('text', { contains: '42' }), /exactly/], ['assert page.title == "Cart"', { check: 'title', contains: 'Cart' }, /exactly/], ["cy.url().should('eq', 'https://x.test/cart')", { check: 'address', contains: '/cart' }, /exactly/],
    ["expect(a).toHaveText('Saved')", C('text', { is: 'Stored' }), /names “saved”, the check “stored”/], ["cy.get('#a').should('contain', 'Saved')", C('text', { contains: 'zzz' }), /names “saved”/], ['expect(a).toHaveCount(6)', C('count', { atLeast: 1 }), /says how many/], ['expect(a).toHaveCount(6)', C('count', { is: 5 }), /names “6”/],
    ['expect(a).toBeHidden()', C('shown'), /not there, the check says that it is/], ['expect(a).toBeVisible()', C('notShown'), /says that it is not/], ["expect(a).not.toHaveText('Old')", C('text', { is: 'Old' }), /the code says "not"/], ["expect(a).toHaveText('Old')", C('text', { isNot: 'Old' }), /the check says "not"/],
    [".should('be.visible')", { check: 'list', items: on, every: { empty: false } }, /"each": true/], [".should('be.visible')", C('count', { atLeast: 1 }), /"each": true/], ['expect(box).toBeEnabled()', C('disabled'), /enabled, the check is "disabled"/],
    ['expect(a).toBeVisible()', C('text', { is: 'x' }), /shown, the check is "text"/], ['expect(a).toBeVisible()', C('looksSame'), /the check is "looksSame"/], ["cy.get('#a').should('contain', 'Saved')", C('text', { is: 'Saved' }), /looks for a part of it/], ["cy.get('#a').should('contain', 'Saved')", C('text', { contains: 'Sav' }), /names “saved”, the check “sav”/], [".should('have.value', '')", C('value', { is: 'x' }), /says that it is empty/],
    ["expect(page).toHaveURL('https://x.test/cart')", { check: 'address', is: '{{BASE_URL}}/' }, /names “https:\/\/x\.test\/cart”/], ["cy.url().should('eq', 'https://x.test/')", { check: 'address', is: '{{BASE_URL}}/cart' }, /names/], ['assertEquals(page.title(), "Cart");', C('text', { is: 'Cart' }), /the page's title/],
  ]) assert.match(String(differsFrom(line, step)), re, `${line} / ${JSON.stringify(step)}`);
});

test('the same thing, said in the words of the file, is let pass; so is what cannot be read', () => {
  for (const [line, step] of [
    ["expect(a).toHaveText('Saved')", C('text', { is: 'Saved' })], ["expect(a).toContainText('Saved')", C('text', { contains: 'Saved' })], ['expect(a).toHaveText(/^Saved/)', C('text', { matches: '^Saved' })], ['expect(a).toHaveCount(6)', C('count', { is: 6 })], ["expect(a).toHaveText('Saved')", C('text', { is: '${name}' })],
    ["expect(page.getByText('Saved')).toBeVisible()", { check: 'shown', on: { text: 'Saved' } }], ["cy.contains('Saved').should('be.visible')", { check: 'shown', on: { text: 'Saved' } }], [".should('exist')", C('count', { atLeast: 1 })], ["cy.get('#a').should('contain', 'Saved')", { check: 'shown', on: { css: '#a', hasText: 'Saved' } }],
    [".should('have.value', '')", C('value', { is: '' })], ["expect(page).toHaveURL('https://x.test/cart')", { check: 'address', is: '{{BASE_URL}}/cart' }], ["cy.url().should('eq', 'https://x.test/')", { check: 'address', is: '{{BASE_URL}}/' }], ["page.waitForURL('**/cart')", { check: 'address', contains: '/cart' }], ['expect(total).toBe(42)', C('text', { equalsNumber: 42 })], ['expect(isOpen).toBe(true)', C('shown')], ['assertTrue(banner.isDisplayed());', C('shown')], ['assertFalse(banner.isDisplayed());', C('notShown')], ['expect(await a.count()).toBe(0)', C('count', { is: 0 })],
    ['assert error["locked"] in text', C('text', { contains: 'Sorry, locked' })], ['expect(text).toEqual(expected)', C('text', { is: 'x' })], ["expect(a).toHaveAttribute('href', '/cart')", C('attribute', { name: 'href', is: '/cart' })], ['expect(page).toHaveURL(`${base}/cart`)', { check: 'address', is: '{{BASE_URL}}/cart' }],
    ["cy.get('#a').should('match', /^[\\€|\\$]\\d+$/)", { check: 'list', items: on, every: { matches: '^[€|$]\\d+$' } }], ["expect(a).toHaveText('It\\'s fine')", C('text', { is: "It's fine" })], ['expect(x).toMatchSnapshot()', { check: 'looksSame', on }], ["expect(rows).toEqual(['A', 'B'])", { check: 'list', items: on, exactly: ['A', 'B'] }],
  ]) assert.equal(differsFrom(line, step), null, `${line} / ${JSON.stringify(step)}`);
});

test('a text of the code is not swapped for a value the run makes up', () => {
  // A letter or a number by chance passes now and then; the code's own text never is one.
  for (const [line, step] of [
    ["await expect(page.locator('#w')).toContainText('Welcome back')", C('text', { contains: '{{RANDOM_LETTERS_1}}' })], ['expect(await rows.count()).toBe(3)', C('count', { is: '{{RANDOM_NUMBER_0_TO_1}}' })],
    ["await expect(a).not.toContainText('Error')", C('text', { notContains: '{{UNIQUE_TEXT}}' })], ["await expect(a).toHaveText('Saved')", C('text', { is: '{{TODAY_MINUS_18_YEARS}}' })],
    ["cy.get('#a').should('have.value', '50')", C('value', { is: '{{RANDOM_NUMBER_0_TO_100}} ' })],
  ]) assert.match(String(differsFrom(line, step)), /the code names “[^”]+”, the check a value the run makes up/, `${line} / ${JSON.stringify(step)}`);
  // A value the code makes itself, a fixed word beside the made-up one, and a value of a setting or a parameter, are not that.
  for (const [line, step] of [
    ['await expect(slider).toHaveValue(newValue)', C('value', { is: '{{RANDOM_NUMBER_0_TO_100}}' })], ["await expect(a).toHaveText('Hello ' + name)", C('text', { is: 'Hello {{UNIQUE_TEXT}}' })],
    ["await expect(a).toHaveText('Saved')", C('text', { is: '{{SAVED_TEXT}}' })], ["await expect(a).toHaveText('Saved')", C('text', { is: '${word}' })], ["await expect(a).toHaveText('Saved')", C('text', { is: '{{RANDOM_NUMBER_28_TO_1}}' })],
  ]) assert.equal(differsFrom(line, step), null, `${line} / ${JSON.stringify(step)}`);
  // One the file gives a value of its own is that value.
  const env = { values: (name, setting) => (setting && name === 'RANDOM_LETTERS_5' ? ['Saved'] : null), names: () => null, member: () => null };
  assert.equal(differsFrom("await expect(a).toHaveText('Saved')", C('text', { is: '{{RANDOM_LETTERS_5}}' }), env), null);
});

test('a long line is read once', () => {
  const t = Date.now();
  differsFrom(`expect(${'a('.repeat(5000)}).toHaveText('${'x'.repeat(20000)}')`, C('text', { is: 'y' })); readLine(`assert ${'a '.repeat(10000)}`); literalsOf('"'.repeat(20001)); literalsOf('/'.repeat(5000));
  assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
});

test('a list check says "not" with none, or with what its items are not', () => {
  const L = (more) => ({ check: 'list', items: { css: '.nav-link' }, ...more }), says = 'cy.get(".nav-link").should("contain.text", "alice")', saysNot = 'cy.get(".nav-link").should("not.contain.text", "alice")';
  for (const [line, step, re] of [
    [says, L({ none: { contains: 'alice' } }), /the check says "not"/], [says, L({ every: { notContains: 'alice' } }), /the check says "not"/], [says, L({ some: { isNot: 'alice' } }), /the check says "not"/], ["cy.get('li').should('contain', 'alice')", L({ none: { contains: 'alice' } }), /the check says "not"/],
    [saysNot, L({ some: { contains: 'alice' } }), /the code says "not"/], [saysNot, L({ every: { contains: 'alice' } }), /the code says "not"/], [saysNot, L({ none: { notContains: 'alice' } }), /the code says "not"/],
  ]) assert.match(String(differsFrom(line, step)), re, `${line} / ${JSON.stringify(step)}`);
  for (const [line, step] of [[says, L({ some: { contains: 'alice' } })], [says, L({ every: { contains: 'alice' } })], [saysNot, L({ none: { contains: 'alice' } })], [saysNot, L({ every: { notContains: 'alice' } })], [".should('not.be.empty')", L({ every: { empty: false } })],
    ["cy.get('.name').each(($n) => expect($n.text().trim()).to.have.length.greaterThan(0))", L({ every: { empty: false } })], ["cy.get('.name').each(($n) => expect($n.text().trim()).to.have.length.greaterThan(0))", L({ some: { empty: false } })]])
    assert.equal(differsFrom(line, step), null, `${line} / ${JSON.stringify(step)}`);
});

test('WebdriverIO\'s …Containing matchers compare a part', () => {
  const says = (line) => { const r = readLine(line); return r && [r.want, ...r.literals].join(' '); };
  assert.deepEqual(['await expect(el).toHaveTextContaining("Hat")', 'await expect(el).toHaveValueContaining("x")', 'await expect(browser).toHaveUrlContaining("/cart")', 'await expect(browser).toHaveTitleContaining("Shop")', 'await expect(el).toHaveText("Hat")'].map(says),
    ['contains hat', 'contains x', 'contains /cart', 'contains shop', 'exact hat']);
});

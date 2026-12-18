import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leads, whereText, sitesText, usedIn, dateIn, withBackup, putVariablesBack, variablesIn, matches, inFilter } from './pageElements.ts';

test('used in: said as a person counts', () => {
  assert.equal(usedIn({ steps: 8, tests: 5 }), '8 steps in 5 tests');
  assert.equal(usedIn({ steps: 1, tests: 1 }), '1 step in 1 test');
  assert.equal(usedIn({ steps: 0, tests: 0 }), 'no test');
});

test('a date written in a selector is found; other numbers are not dates', () => {
  assert.equal(dateIn(['#a', "//div[@aria-label='Wed Dec 23 2026']//span"]), 'Wed Dec 23 2026');
  assert.equal(dateIn(["[aria-label='December 23, 2026']"]), 'December 23, 2026');
  assert.equal(dateIn(["[data-day='2026-12-23']"]), '2026-12-23');
  for (const no of ['#item-20261', "//a[.='Example 12 rooms']", '.col-12:nth-child(5)', "[aria-label='{{FORMAT_DATE}}']", "//a[.='Maybe 5 left']"]) assert.equal(dateIn([no]), null, no);
});

test('old selectors as backup: the new ones stay first, at least three old ones fit, seven in all', () => {
  assert.deepEqual(withBackup(['n1', 'n2'], ['o1', 'n2']), ['n1', 'n2', 'o1']);
  const full = withBackup(['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'], ['o1', 'o2', 'o3', 'o4']);
  assert.deepEqual(full, ['n1', 'n2', 'n3', 'n4', 'o1', 'o2', 'o3']);
  assert.deepEqual(withBackup(['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'n7'], ['o1']), ['n1', 'n2', 'n3', 'n4', 'n5', 'n6', 'o1']);
});

test('old as backup: a new selector that is only a place on the page is left out, since the old page has something else there', () => {
  assert.deepEqual(withBackup(['#n', "//button[.='Go']", '//body/button[1]', '/html/body[1]/div[2]/button[1]', 'iframe'], ['#o', '/html/body/a']), ['#n', "//button[.='Go']", '#o', '/html/body/a']);
  assert.deepEqual(withBackup(['//body/button[1]'], ['#o']), ['//body/button[1]', '#o'], 'when there is nothing else');
});
test('two of one name are told apart by a test', () => {
  assert.equal(whereText({ inTest: 'A', tests: 1 }), 'in “A”'); assert.equal(whereText({ inTest: 'A', tests: 2 }), 'in “A” and 1 more test'); assert.equal(whereText({ inTest: 'A', tests: 4 }), 'in “A” and 3 more tests'); assert.equal(whereText({ inTest: null, tests: 0 }), 'in no test');
});

test('a variable is put back where the copied element shows the day', () => {
  const r = putVariablesBack(["//div[@data-new='x']//div[@aria-label='Mon Dec 21 2026']", '[aria-label="Mon Dec 21 2026"] .v', '.k'], ["//div[@aria-label='{{FORMAT_DATE}}']//span"]);
  assert.deepEqual(r.locators, ["//div[@data-new='x']//div[@aria-label='{{FORMAT_DATE}}']", '[aria-label="{{FORMAT_DATE}}"] .v', "//div[@aria-label='{{FORMAT_DATE}}']//span"], 'the old one stays behind them; one without the day would find another day');
  assert.deepEqual(r.put, [{ name: 'FORMAT_DATE', text: 'Mon Dec 21 2026' }]); assert.deepEqual(r.left, []);
});
test('the same selector with other values takes every variable back; a short text is not replaced elsewhere', () => {
  const old = ["//div[@aria-label='{{FORMAT_DATE}}']//span[normalize-space(.)='{{MY_TODAY}}']"];
  const r = putVariablesBack(["//div[@aria-label='Mon Dec 21 2026']//span[normalize-space(.)='21']", '#row21'], old);
  assert.deepEqual(r.locators, old); assert.deepEqual(r.left, []);
});
test('no place for the variable: it is said, and nothing is changed', () => {
  const r = putVariablesBack(['#signin'], ["[aria-label='{{DAY}}']"]);
  assert.deepEqual(r, { locators: ['#signin'], put: [], left: ['DAY'] });
  assert.deepEqual(putVariablesBack(['#a'], ['#b']), { locators: ['#a'], put: [], left: [] });
  assert.deepEqual(variablesIn(['{{A}} {{A}}', '{{b}}']), ['A']);
});

test('the list: searched by name, website and selector, and filtered', () => {
  const e: any = { name: 'Sign in button', sites: ['shop.test', 'pay.test'], page: '/a', locators: ['#go'], steps: 0, alike: [] };
  assert.ok(matches(e, 'sign shop')); assert.ok(matches(e, '#GO')); assert.ok(matches(e, 'pay.test')); assert.ok(!matches(e, 'sign out'));
  assert.ok(inFilter(e, 'unused')); assert.ok(!inFilter(e, 'alike')); assert.ok(!inFilter(e, 'date'));
});

test('a day copied from a calendar: the plain number goes, and once it is put back nothing more is asked', () => {
  const old = ["//div[@aria-label='{{FORMAT_DATE}}']//span"];
  const fresh = ["//div[@aria-label='Mon Dec 21 2026']//b[normalize-space(.)='21']", "//b[normalize-space(.)='21']", "//div[@aria-label='Mon Dec 21 2026']//b", '.v'];
  const r = putVariablesBack(fresh, old);
  assert.deepEqual(r.locators, ["//div[@aria-label='{{FORMAT_DATE}}']//b", ...old]);
  assert.deepEqual(putVariablesBack(r.locators, old), { locators: r.locators, put: [], left: [] });
  const kept = putVariablesBack([...fresh, ...old], old);
  assert.equal(kept.put.length, 1, 'asked with the old ones kept as backup too'); assert.deepEqual(kept.locators, ["//div[@aria-label='{{FORMAT_DATE}}']//b", ...old]);
});

test('websites: one, two, or two and how many more', () => {
  assert.equal(sitesText([]), 'Website not known'); assert.equal(sitesText(['a.com']), 'a.com'); assert.equal(sitesText(['a.com', 'b.com']), 'a.com and b.com');
  assert.equal(sitesText(['a.com', 'b.com', 'c.com', 'd.com']), 'a.com, b.com and 2 more');
});

test('two become one: the one changed last leads, else the one more tests use', () => {
  const e = (tests: number, changedAt: string | null = null) => ({ tests, changedAt });
  assert.ok(leads(e(1, '2026-12-16T10:00:00Z'), e(9))); assert.ok(!leads(e(9, '2026-12-01T10:00:00Z'), e(1, '2026-12-16T10:00:00Z'))); assert.ok(leads(e(5), e(2))); assert.ok(!leads(e(2), e(5)));
});

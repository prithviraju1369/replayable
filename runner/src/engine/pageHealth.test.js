import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knownTextFor, parseHealthSpec, healthReadOptions, needsErrors, needsLoad, isKnownError, groupErrors, healthRuleWords, evaluateHealthRule, evaluateHealthRules, healthFailureMessage, healthWarningMessage, HEALTH_MAX_LINKS, HEALTH_LINKS_LIMIT } from './pageHealth.js';

test('the spec must hold rules; what is read in the page follows from them', () => {
  assert.throws(() => parseHealthSpec('{bad'), /its value is not valid JSON/);
  assert.throws(() => parseHealthSpec(JSON.stringify({ rules: [] })), /no rules/);
  assert.deepEqual(healthReadOptions({ rules: [{ kind: 'errors' }] }), { images: false, links: false, maxLinks: 0, times: false });
  assert.deepEqual(healthReadOptions({ rules: [{ kind: 'images' }, { kind: 'links' }, { kind: 'loadTime', maxMs: 3000 }] }), { images: true, links: true, maxLinks: HEALTH_MAX_LINKS, times: true });
  assert.equal(healthReadOptions({ rules: [{ kind: 'links', max: 5 }] }).maxLinks, 5);
  assert.equal(healthReadOptions({ rules: [{ kind: 'links', max: 9999 }] }).maxLinks, HEALTH_LINKS_LIMIT);
  assert.equal(needsErrors({ rules: [{ kind: 'images' }] }), false);
  assert.equal(needsErrors({ rules: [{ kind: 'errors' }] }), true);
  assert.equal(needsLoad({ rules: [{ kind: 'shownTime', maxMs: 1 }] }), false);
  assert.equal(needsLoad({ rules: [{ kind: 'loadTime', maxMs: 1 }] }), true);
});

test('errors: the same one logged again is one finding; a known one is set aside', () => {
  const errors = [{ kind: 'exception', text: 'TypeError: cart is undefined' }, { kind: 'console', text: 'Widget  failed to load' }, { kind: 'console', text: 'Widget failed to load' }, { kind: 'rejection', text: 'Unhandled: 500' }];
  assert.deepEqual(groupErrors(errors).map(e => [e.text, e.count]), [['TypeError: cart is undefined', 1], ['Widget failed to load', 2], ['Unhandled: 500', 1]]);
  assert.equal(isKnownError({ text: 'Widget FAILED to   load' }, ['widget failed']), true);
  assert.equal(isKnownError({ text: 'TypeError' }, ['']), false);
  const all = evaluateHealthRule({ kind: 'errors' }, { errors });
  assert.equal(all.passed, false);
  assert.equal(all.actual, '4 errors were logged: “TypeError: cart is undefined”, and 2 more');
  assert.equal(all.findings.length, 3);
  const known = evaluateHealthRule({ kind: 'errors', known: ['widget failed', 'unhandled: 500'] }, { errors });
  assert.equal(known.actual, '1 error was logged: “TypeError: cart is undefined”');
  assert.deepEqual(evaluateHealthRule({ kind: 'errors', known: ['widget failed', 'unhandled', 'typeerror'] }, { errors }), { passed: true, actual: 'only 3 known errors', findings: [] });
  assert.deepEqual(evaluateHealthRule({ kind: 'errors' }, { errors: [] }), { passed: true, actual: 'none were logged', findings: [] });
});

test('images and links: what did not load, what leads nowhere', () => {
  assert.deepEqual(evaluateHealthRule({ kind: 'images' }, { images: [] }), { passed: true, actual: 'all of them loaded', findings: [] });
  const img = evaluateHealthRule({ kind: 'images' }, { images: [{ src: 'https://shop.test/img/hero.png?v=2', alt: 'Hero' }, { src: 'https://shop.test/img/b.png', alt: '' }] });
  assert.equal(img.actual, '2 images did not load: /img/hero.png?v=2, and 1 more');
  assert.equal(img.findings.length, 2);
  assert.deepEqual(evaluateHealthRule({ kind: 'links' }, { links: [], linksChecked: 12, linksLeftOut: 2 }), { passed: true, actual: '12 links asked, 2 left out', findings: [] });
  const links = evaluateHealthRule({ kind: 'links' }, { links: [{ url: 'https://shop.test/old-page', text: 'Old', status: 404 }, { url: 'https://shop.test/slow', text: 'Slow', status: 0, reason: 'no answer in 6 s' }], linksChecked: 9 });
  assert.equal(links.actual, '2 links are broken: /old-page (404), and 1 more');
  assert.equal(evaluateHealthRule({ kind: 'links' }, { links: [{ url: 'https://shop.test/slow', text: 'Slow', status: 0, reason: 'no answer in 6 s' }], linksChecked: 1 }).actual, '1 link is broken: /slow (no answer in 6 s)');
});

test('times: a miss warns unless the rule says it fails; a time that is not known is said', () => {
  assert.deepEqual(evaluateHealthRule({ kind: 'loadTime', maxMs: 3000 }, { times: { loadMs: 1240 } }), { passed: true, actual: 'it took 1.2 s', findings: [] });
  assert.deepEqual(evaluateHealthRule({ kind: 'loadTime', maxMs: 3000 }, { times: { loadMs: 4210 } }), { passed: true, warned: true, actual: 'it took 4.2 s', findings: [] });
  assert.deepEqual(evaluateHealthRule({ kind: 'loadTime', maxMs: 3000, warnOnly: false }, { times: { loadMs: 4210 } }), { passed: false, actual: 'it took 4.2 s', findings: [] });
  assert.deepEqual(evaluateHealthRule({ kind: 'shownTime', maxMs: 2500, warnOnly: false }, { times: { shownMs: 900 } }), { passed: true, actual: 'it took 0.9 s', findings: [] });
  assert.equal(evaluateHealthRule({ kind: 'loadTime', maxMs: 3000, warnOnly: false }, { times: { loadMs: null } }).actual, 'the page had not finished loading');
  assert.equal(evaluateHealthRule({ kind: 'loadTime', maxMs: 3000, warnOnly: false }, { times: { loadMs: null } }).passed, false);
  assert.equal(evaluateHealthRule({ kind: 'shownTime', maxMs: 2500 }, { times: { shownMs: null } }).warned, true);
});

test('rules in words, the failure sentence and the warning of a check that only warned', () => {
  assert.equal(healthRuleWords({ kind: 'errors' }), 'no errors on the page');
  assert.equal(healthRuleWords({ kind: 'errors', known: ['x'] }), 'no errors on the page (1 known one set aside)');
  assert.equal(healthRuleWords({ kind: 'images' }), 'every image loaded');
  assert.equal(healthRuleWords({ kind: 'links' }), 'no broken links');
  assert.equal(healthRuleWords({ kind: 'loadTime', maxMs: 3000 }), 'loaded within 3 s');
  assert.equal(healthRuleWords({ kind: 'shownTime', maxMs: 2500 }), 'main content shown within 2.5 s');
  const spec = { rules: [{ kind: 'errors' }, { kind: 'images' }, { kind: 'links' }, { kind: 'loadTime', maxMs: 3000, warnOnly: false }, { kind: 'shownTime', maxMs: 2500 }] };
  const results = evaluateHealthRules(spec, { errors: [{ kind: 'exception', text: 'TypeError: cart is undefined' }], images: [{ src: 'https://shop.test/a.png', alt: '' }], links: [{ url: 'https://shop.test/old', status: 404 }], linksChecked: 3, times: { loadMs: 4200, shownMs: 3100 } });
  assert.deepEqual(results.map(r => r.passed), [false, false, false, false, true]);
  assert.equal(healthFailureMessage(results), 'The page: 1 error was logged: “TypeError: cart is undefined”; 1 image did not load: /a.png; 1 link is broken: /old (404); it should load within 3 s (it took 4.2 s)');
  assert.equal(healthWarningMessage(results), 'The page: its main content should be shown within 2.5 s (it took 3.1 s) (warn only)');
  assert.equal(healthWarningMessage(evaluateHealthRules({ rules: [{ kind: 'images' }] }, { images: [] })), null);
});

test('a known error is kept by its words, not by how a value after them is printed', () => {
  assert.equal(knownTextFor('Widget failed to load {code: 7}'), 'Widget failed to load');
  assert.equal(knownTextFor('Widget failed to load {"code":7}'), 'Widget failed to load');
  assert.equal(knownTextFor('TypeError: cart is undefined'), 'TypeError: cart is undefined');
  assert.equal(knownTextFor('[vite] failed'), '[vite] failed', 'a bracket at the very start is part of the words');
  assert.equal(knownTextFor('x'.repeat(300)).length, 100);
  // What it is for: accepted in the page, recognised in the runner.
  const known = [knownTextFor('Widget failed to load {"code":7}')];
  assert.equal(isKnownError({ text: 'Widget failed to load {code: 7}' }, known), true);
});

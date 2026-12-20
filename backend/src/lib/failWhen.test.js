// "Fail a step when the page…" (the test page's More settings; APP-SIDE.md feature 9): what is kept,
// what a change may say, and what an upload of the code does to a setting a person changed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { keptFailWhen, failWhenChange, failWhenAfter, sameFailWhen, FAIL_WHEN_KEYS } from './failWhen.js';

test('only ticked boxes are kept, and nothing at all when none is (NULL: every test of today)', () => {
  assert.deepEqual(FAIL_WHEN_KEYS, ['errorPage', 'scriptError', 'question']);
  assert.deepEqual(keptFailWhen({ errorPage: true, scriptError: false, question: true, other: true }), { errorPage: true, question: true });
  for (const v of [undefined, null, {}, { errorPage: false }, { errorPage: 'true' }, { errorPage: 1 }, [true], 'errorPage', 7]) assert.equal(keptFailWhen(v), null, JSON.stringify(v));
  assert.ok(sameFailWhen(null, {})); assert.ok(sameFailWhen({ question: true, errorPage: true }, { errorPage: true, question: true, scriptError: false }));
  assert.ok(!sameFailWhen({ errorPage: true }, null));
});

test('a change names boxes by key, true or false; null unticks all; anything else is refused', () => {
  assert.deepEqual(failWhenChange({ errorPage: true, question: false }), { on: ['errorPage'], off: ['question'] });
  assert.deepEqual(failWhenChange({}), { on: [], off: [] });
  assert.deepEqual(failWhenChange(null), { all: false });
  for (const bad of [[], 'errorPage', true, 3]) assert.match(failWhenChange(bad).error, /^fail_when is an object/, JSON.stringify(bad));
  assert.equal(failWhenChange({ errorPages: true }).error, 'fail_when knows errorPage, scriptError, question');
  assert.equal(failWhenChange({ errorPage: 'yes' }).error, 'fail_when.errorPage is true or false');
});

test('a later upload: a box is what the code says, unless a person ticked or unticked it since the code said otherwise', () => {
  const after = (said, before, current) => failWhenAfter({ said, before, current });
  // New from the code, or never changed: what the code says now.
  assert.deepEqual(after({ scriptError: true }, null, null), { scriptError: true });
  assert.deepEqual(after(null, { scriptError: true }, { scriptError: true }), null);
  assert.deepEqual(after({ question: true }, { scriptError: true }, { scriptError: true }), { question: true });
  // Unticked by a person: stays off, while the code still says it.
  assert.equal(after({ scriptError: true }, { scriptError: true }, null), null);
  // Ticked by a person: stays on, whatever the code says.
  assert.deepEqual(after(null, null, { errorPage: true }), { errorPage: true });
  assert.deepEqual(after({ scriptError: true }, { scriptError: true }, { scriptError: true, errorPage: true }), { scriptError: true, errorPage: true });
  // A test imported before the setting existed (the code said nothing of it): the code fills it.
  assert.deepEqual(after({ question: true }, undefined, null), { question: true });
});

test('the setting is stored by key, so two tabs that tick different boxes do not undo each other', () => {
  const src = fs.readFileSync(new URL('../services/sessionService.js', import.meta.url), 'utf8');
  assert.ok(src.includes("fail_when = NULLIF((COALESCE(fail_when, '{}'::jsonb) - $${params.length - 1}::text[]) || $${params.length}::jsonb, '{}'::jsonb)"));
});

// Where the setting is written in SQL (an e2e against the database says the rest: codeImport.e2e.js).
test('a copy of a test, an upload of code and a run carry the setting', () => {
  const src = (f) => fs.readFileSync(new URL(`../services/${f}`, import.meta.url), 'utf8');
  // A copy for a dataset row, and a new test made of copied steps.
  assert.match(src('datasetService.js'), /INSERT INTO sessions \(project_id, title, status, dataset_row_id, default_environment_id, tags, meta, fail_when, retries, viewport, design_compare\)[\s\S]{0,600}keptFailWhen\(template\.fail_when\) \? JSON\.stringify\(keptFailWhen\(template\.fail_when\)\) : null, retriesOf\(template\.retries\) \|\| 0, templateSessionId\]/);
  assert.match(src('copyStepsService.js'), /fail_when, retries, viewport, design_compare\)\s+VALUES \(\$1, \$2, 'completed', NOW\(\), \(SELECT fail_when FROM sessions WHERE id = \$3\), COALESCE\(\(SELECT retries FROM sessions WHERE id = \$3\), 0\), /);
  // The import: a new test gets what the code says; a later upload goes box by box (failWhenAfter, above).
  const imp = src('codeImportService.js');
  assert.match(imp, /code_key, code, retries, fail_when\)[\s\S]{0,400}failSaid \? JSON\.stringify\(failSaid\) : null\]/);
  assert.match(imp, /const next = failWhenAfter\(\{ said: failSaid, before: was\.code\.failWhen, current: was\.failWhen \}\);/);
  // An upload that writes the steps takes the code's setting, and so does one whose steps are the same as
  // before (as its retries; the preview says which boxes change). One left as somebody changed it keeps
  // what the code said before.
  assert.match(imp, /const takesSetting = takeIt \|\| \(!!was && was\.code\.hash === hash\);\s+const failSaid = t\.shared \? null : takesSetting \? keptFailWhen\(t\.failWhen\) : keptFailWhen\(was\?\.code\.failWhen\);/);
});

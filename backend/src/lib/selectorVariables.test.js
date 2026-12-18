import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { fillSelector, heldBack, writtenWrong } from './selectorVariables.js';
import { substituteVariables, unresolvedVariables, variablesWrittenWrong } from './variables.js';
import { neededAppFor, SELECTOR_VARIABLES_APP } from './stepVersions.js';
import { scopeVariables } from '../services/runService.js';
import { browserRefusal, RECORDER_7 } from './codeImport/stepCode.js';

const read = (rel) => fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

test('the rule is one text in the runner, the backend, the command line and the recorder', () => {
  const own = read('./selectorVariables.js');
  assert.equal(read('../../../runner/src/engine/selectorVariables.js'), own);
  assert.equal(read('../../../cli/src/mirror/selectorVariables.js'), own);
  const recorder = fileURLToPath(new URL('../../../../qa-automation-extension-main/src/replay/selectorVariables.js', import.meta.url));
  if (fs.existsSync(recorder)) assert.equal(fs.readFileSync(recorder, 'utf8'), own);
});

test('a value is written the way its selector writes it', () => {
  const v = { NAME: "O'Brien", SIZE: '12"', BOTH: `5' 2"`, ROW: '3', WHOLE: "//a[@id='x']", BACK: 'a\\b' };
  assert.equal(fillSelector("//div[@aria-label='{{NAME}}']", v), `//div[@aria-label="O'Brien"]`);
  assert.equal(fillSelector(`//div[@t='{{BOTH}}']`, v), `//div[@t=concat('5', "'", ' 2"')]`);
  assert.equal(fillSelector('//li[{{ROW}}]', v), '//li[3]');
  assert.equal(fillSelector('{{WHOLE}}', v), "//a[@id='x']");
  assert.equal(fillSelector(`[aria-label="Size {{SIZE}}"] > b`, v), `[aria-label="Size 12\\""] > b`);
  assert.equal(fillSelector(`[t='{{BACK}}']`, v), `[t='a\\\\b']`);
  assert.equal(fillSelector(`#host >> text="{{SIZE}}"`, v), `#host >> text="12\\""`);
  assert.equal(fillSelector("//p[.='{{first_name}} {{GONE}}']", v), "//p[.='{{first_name}} {{GONE}}']");
  assert.equal(fillSelector("//p[.='it is'][@x='{{ ROW }}']", v), "//p[.='it is'][@x='3']");
});

test('selectors recorded for one value do not outvote the one with a variable', () => {
  assert.deepEqual(heldBack(["//d[.='{{DAY}}']", "//d[.='23']", "//d[@n='{{DAY}}']", null]), [false, true, false, false]);
  assert.deepEqual(heldBack(["//d[.='23']", "//d[.='{{DAY}}']"]), [false, false]);
  const [out] = substituteVariables([{ action_type: 'click', locator_value_1: "//d[.='{{DAY}}']", locator_value_2: "//d[.='23']", locator_value_3: "#d{{DAY}}" }], { DAY: '21' });
  assert.deepEqual([out.locator_value_1, out.locator_value_2, out.locator_value_3], ["//d[.='21']", null, '#d21']);
});

test('every place of a step is filled in, asked for and sent', () => {
  const steps = [
    { sequence: 1, action_type: 'navigate', url: '{{A_URL}}/x', extra_headers: { 'X-Run': '{{B_HEAD}}' } },
    { sequence: 2, action_type: 'click', locator_value_1: "//a[.='{{C_ONE}}']", locator_value_7: '#x{{D_SEVEN}}', frame_chain: [{ selectors: ["//iframe[@title='{{E_FRAME}}']"], url: 'https://x/{{F_PATH}}', name: null }] },
    { sequence: 3, action_type: 'drag', locator_value_1: '#a', value: "//li[.='{{G_DROP}}']" },
    { sequence: 4, action_type: 'spacing-check', visual_check_data: { element1Selector: "[t='{{H_EL}}']", element2Selector: '#b', element1Text: '{{NOT_A_PLACE}}' } },
    { sequence: 5, action_type: 'assert-list', locator_value_1: '#l', value: JSON.stringify({ items: { selector: "li[t='{{I_ITEM}}']" }, rules: [{ kind: 'some', value: 'say "{{J_TEXT}}"' }] }) },
    { sequence: 6, action_type: 'dialog', value: JSON.stringify({ type: 'prompt', promptText: '{{K_ANSWER}}', message: 'the page said {{NOT_OURS}}' }) },
    { sequence: 7, action_type: 'assert-looks-same', value: JSON.stringify({ ignore: ["//p[.='{{L_IGNORE}}']"] }) },
    { sequence: 8, action_type: 'remember', locator_value_1: '#n', value: JSON.stringify({ name: 'KEPT', from: 'attribute', attribute: 'id', target: '“{{LABEL}}”' }) },
  ];
  const names = ['A_URL', 'B_HEAD', 'C_ONE', 'D_SEVEN', 'E_FRAME', 'F_PATH', 'G_DROP', 'H_EL', 'I_ITEM', 'J_TEXT', 'K_ANSWER', 'L_IGNORE'];
  assert.deepEqual(unresolvedVariables(steps).map(u => u.name).sort(), names);
  const values = Object.fromEntries(names.map(n => [n, `it's "${n}"`]));
  for (const n of names) assert.ok(n in scopeVariables(steps, values), `${n} is sent with the job`);
  const out = substituteVariables(steps, values);
  const text = JSON.stringify(out);
  for (const n of names) assert.ok(!text.includes(`{{${n}}}`), `${n} is filled in`);
  assert.ok(text.includes('{{NOT_A_PLACE}}'));
  for (const i of [4, 5, 6, 7]) assert.doesNotThrow(() => JSON.parse(out[i].value));
  assert.equal(out[0].extra_headers['X-Run'], `it's "B_HEAD"`);
  assert.equal(steps[1].locator_value_1, "//a[.='{{C_ONE}}']", 'the test itself is left alone');
});

test('a value the run picks up on the way goes into a selector when its step starts', () => {
  const steps = [{ action_type: 'click', locator_value_1: "//a[.='{{ORDER}} {{DAY}}']", locator_value_2: '#old' }];
  const [first] = substituteVariables(steps, { DAY: '21' });
  assert.equal(first.locator_value_1, "//a[.='{{ORDER}} 21']");
  const [second] = substituteVariables([first], { ORDER: 'A-1' });
  assert.deepEqual([second.locator_value_1, second.locator_value_2], ["//a[.='A-1 21']", null]);
});

test('a variable written wrong is noticed, and ordinary braces are not', () => {
  for (const [text, name] of [['{{USERNAME})', 'USERNAME'], ['{{USERNAME}', 'USERNAME'], ['{{USERNAME', 'USERNAME'], ['{{USERNAME))', 'USERNAME'], ["//a[.='{{{{DAY}}}}']", 'DAY']]) assert.equal(writtenWrong(text)?.name, name, text);
  for (const text of ['{{USERNAME}}', '{{ USERNAME }}', '{"a":{{N}}}', '{"a":{"b":{{N}}}}', '{{first_name', '{{Name}}', '{{USER.NAME}}', 'a { b }', null]) assert.equal(writtenWrong(text), null, String(text));
  assert.deepEqual(variablesWrittenWrong([{ sequence: 3, action_type: 'fill', value: '{{USERNAME})' }, { sequence: 4, action_type: 'dialog', value: JSON.stringify({ message: '{{X', promptText: 'ok' }) }]).map(w => w.step), [3]);
});

test('only a test that needs it asks for the newer app or recorder', () => {
  const written = [{ sequence: 1, action_type: 'click', locator_value_1: "//a[.='{{DAY}}']" }];
  assert.equal(neededAppFor(substituteVariables(written, { DAY: '1' }), { filled: true, written }), SELECTOR_VARIABLES_APP);
  assert.equal(neededAppFor([{ action_type: 'fill', value: '{{DAY}}', locator_value_1: '#a' }], { written: [{ action_type: 'fill', value: '{{DAY}}', locator_value_1: '#a' }] }), null);
  assert.equal(browserRefusal(written, { recorder: '1.0.33' }), null);
  const later = [{ sequence: 1, action_type: 'remember', locator_value_1: '#n', value: JSON.stringify({ name: 'DAY', from: 'text' }) }, { ...written[0], sequence: 2 }];
  assert.equal(browserRefusal(later, { recorder: '1.0.33' })?.needs, RECORDER_7);
  assert.equal(browserRefusal(later, { recorder: '1.0.34' }), null);
});

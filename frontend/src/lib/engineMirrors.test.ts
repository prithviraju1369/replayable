// The rule files of the replay engine, copied here whole so the test page can show whether
// a validation holds for the values as they were recorded, by the engine's own judgment.
// They must stay the runner's files, byte for byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

for (const name of ['valueCompare.js', 'listCheck.js', 'compareCheck.js']) {
  test(`${name} is the engine's own file`, () => {
    const here = fs.readFileSync(new URL(`./engine/${name}`, import.meta.url), 'utf8');
    const engine = fs.readFileSync(new URL(`../../../runner/src/engine/${name}`, import.meta.url), 'utf8');
    assert.equal(here, engine, `frontend/src/lib/engine/${name} differs from runner/src/engine/${name}: copy the engine's file over it`);
  });
}

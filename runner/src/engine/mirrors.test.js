// Code that must be the same text in the runner and in the extension's in-browser replay.
// Compared only when the extension repo is checked out next to this one (it is on a
// developer machine; CI for one repo alone skips).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const runner = path.resolve(here, '..');
const ext = path.resolve(here, '../../../../replayable-recorder/src');
const read = (p) => fs.readFileSync(p, 'utf8');
const core = (text) => { const a = text.indexOf('// ── shared core'), b = text.indexOf('// ── end shared core'); assert.ok(a >= 0 && b > a, 'shared core markers'); return text.slice(a, b); };
const skip = !fs.existsSync(ext) && 'extension repo not checked out next to this one';

test('whole-file mirrors are identical', { skip }, () => {
  for (const name of ['urlPattern.js', 'placeholderFiles.js', 'pageStyles.js', 'elementFacts.js', 'a11yCheck.js', 'valueCompare.js', 'listCheck.js', 'pageHealth.js', 'downloadCheck.js', 'apiCallSpec.js', 'conditions.js', 'compareCheck.js', 'dateFieldWords.js', 'turnedOff.js', 'otherSite.js']) {
    assert.equal(read(path.join(runner, 'engine', name)), read(path.join(ext, 'replay', name)), `${name} differs between runner/src/engine and extension src/replay`);
  }
});

test('shared-core blocks are identical', { skip }, () => {
  assert.equal(core(read(path.join(runner, 'services/comparisonService.js'))), core(read(path.join(ext, 'inspector/PropertyComparator.js'))), 'comparisonService.js vs PropertyComparator.js');
  assert.equal(core(read(path.join(runner, 'services/figmaService.js'))), core(read(path.join(ext, 'replay/figmaStyles.js'))), 'figmaService.js vs replay/figmaStyles.js');
  assert.equal(core(read(path.join(runner, 'engine/visualChecker.js'))), core(read(path.join(ext, 'replay/designReport.js'))), 'visualChecker.js vs replay/designReport.js');
});

// Finding a recorded frame by its address: the same functions and the same failure sentence.
const frameCore = (text) => { const a = text.indexOf('// ── shared with the extension'), b = text.indexOf('// ── end shared ──'); assert.ok(a >= 0 && b > a, 'frame markers'); return text.slice(a, b); };
test('frame matching is identical', { skip }, () => {
  assert.equal(frameCore(read(path.join(runner, 'engine/frames.js'))), frameCore(read(path.join(ext, 'replay/frameMatch.js'))), 'engine/frames.js vs replay/frameMatch.js');
});

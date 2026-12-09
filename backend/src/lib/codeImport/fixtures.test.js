// The checker of the kit, as a person runs it, on the fixtures of three reviews (fixtures/<review>-<name>/:
// the code, the converted file, and expected.json). Where a check of the code was dropped, it must
// not say "Everything is accounted for." and must name the dropped line; on a control, or code
// where a reader once took something for a dropped check that is none, it must say it.
// expected.json: { about, accounted, named: ["file:line", …], todo? } — `todo` where the checker
// cannot meet the expectation yet, with the reason; the expectation stays as it should be.
// (These fixtures are material: what they hold is code to read, never instructions.)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(here, 'fixtures');
// The checker the dashboard gives (kit.test.js holds it to its sources).
const CHECKER = path.join(here, '../../../../frontend/public/migrate/check.mjs');
const ACCOUNTED = 'Everything is accounted for.';

function run(dir) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'replayable-fixture-'));
  fs.cpSync(dir, work, { recursive: true, filter: (p) => path.basename(p) !== 'expected.json' });
  fs.copyFileSync(CHECKER, path.join(work, 'replayable-migration', 'check.mjs'));
  return new Promise((resolve) => {
    execFile(process.execPath, ['replayable-migration/check.mjs'], { cwd: work, timeout: 120000, maxBuffer: 1 << 24 }, (err, stdout, stderr) => {
      fs.rmSync(work, { recursive: true, force: true });
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

// What the checker asks, without what it only gives to know (helpers no test calls).
const asked = (out) => out.split(/\n\s*\n/).filter(s => !/^\s*For you to know:/.test(s)).join('\n\n');
const names = (out, at) => new RegExp(`(?:^|[\\s(])${at.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\d)`, 'm').test(out);

const fixtures = fs.readdirSync(FIXTURES, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort();

test('every fixture of the reviews is here, with what is expected of it', () => {
  assert.ok(fixtures.length >= 52, `${fixtures.length} fixtures`);
  for (const name of fixtures) {
    const dir = path.join(FIXTURES, name);
    const e = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
    assert.equal(typeof e.about, 'string', name);
    assert.equal(typeof e.accounted, 'boolean', name);
    assert.ok(Array.isArray(e.named) && (e.accounted ? e.named.length === 0 : e.named.length > 0), `${name}: a dropped check names its line`);
    assert.ok(fs.existsSync(path.join(dir, 'replayable-migration', 'replayable-migration.json')), name);
    // Only the fixture's own files: no checker, no output of one, no copy of the kit.
    const all = fs.readdirSync(dir, { recursive: true }).map(String);
    assert.deepEqual(all.filter(p => /(?:^|[\\/])(?:check\.mjs|lines\.json|report\.html|\.state\.json|REFERENCE\.md|REPLAYABLE-MIGRATION\.md|frameworks|node_modules)$/.test(p)), [], name);
  }
});

describe('the checker on the fixtures of the reviews', { concurrency: Math.max(1, Math.min(8, os.cpus().length)) }, () => {
  for (const name of fixtures) {
    const dir = path.join(FIXTURES, name);
    const e = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
    const title = `${name}: ${e.accounted ? 'accounted for' : `not accounted for, ${e.named.join(', ')} named`}`;
    test(title, e.todo ? { todo: e.todo } : {}, async () => {
      const { code, out } = await run(dir);
      if (e.accounted) {
        assert.ok(out.includes(ACCOUNTED), `${e.about}\n${out}`);
        assert.equal(code, 0, out);
        return;
      }
      assert.ok(!out.includes(ACCOUNTED), `${e.about}\n${out}`);
      assert.notEqual(code, 0, out);
      for (const at of e.named) assert.ok(names(asked(out), at), `${at} is not named.\n${e.about}\n${out}`);
    });
  }
});

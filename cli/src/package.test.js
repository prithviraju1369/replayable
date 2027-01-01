// The installable package (scripts/build-runner-package.mjs): it builds, holds no test files and no
// workspace import, starts from a folder of its own, and is never offered under somebody else's name.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NAME = 'replayable-runner';

test('the package builds into one file and its command answers', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-package-'));
  try {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'build-runner-package.mjs'), '--out', out], { stdio: 'pipe' });
    const dir = path.join(out, NAME), pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    assert.ok(fs.existsSync(path.join(out, `${NAME}-${pkg.version}.tgz`)));
    assert.equal(pkg.private, true, 'it cannot be published by accident');
    assert.equal(pkg.license, 'AGPL-3.0-only'); assert.ok(fs.existsSync(path.join(dir, 'LICENSE')));
    const engine = JSON.parse(fs.readFileSync(path.join(root, 'runner', 'package.json'), 'utf8'));
    assert.deepEqual(pkg.dependencies, engine.dependencies, 'the engine’s own dependencies, at its versions');
    const files = fs.readdirSync(dir, { recursive: true }).map(String);
    assert.ok(files.length > 100); assert.deepEqual(files.filter(f => /\.(test|e2e)\.js$/.test(f)), []);
    const help = spawnSync(process.execPath, [path.join(dir, 'bin', `${NAME}.js`), '--help'], { encoding: 'utf8' });
    assert.equal(help.status, 0, help.stderr); assert.match(help.stdout, /^replayable-runner: run Replayable tests/);
  } finally { fs.rmSync(out, { recursive: true, force: true }); }
});

test('no page and no guide sends a person to npm for a package that is not there', () => {
  for (const file of ['cli/README.md', 'README.md', 'cli/examples/github-actions.yml', 'cli/src/args.js', 'frontend/src/lib/commandLine.ts', 'frontend/src/lib/featureGuide.ts', 'frontend/src/pages/Workers.tsx', 'frontend/src/pages/RunPlan.tsx']) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    assert.doesNotMatch(text, /npx (--yes |-y )?(qa-runner|replayable)/, file);
    assert.doesNotMatch(text, /npm (install|i) (-g )?replayable-runner\b/, file);
  }
});

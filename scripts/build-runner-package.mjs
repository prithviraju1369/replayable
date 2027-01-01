#!/usr/bin/env node
// Builds the command-line runner as ONE installable package, `replayable-runner`, and packs it
// into a file you can copy to any computer or keep in the repository of your pipeline:
//
//   npm run build:runner                                       → dist/npm/replayable-runner-<version>.tgz
//   npm install -g ./dist/npm/replayable-runner-1.0.0.tgz      (there: replayable-runner --help)
//
// It is NOT published on npm: install it from the file, never by its name alone.
//
// In the repository the runner is two workspaces, @replayable/cli and @replayable/runner (the
// engine, shared with the desktop app and the server's own runner). The package is one: the CLI's
// files in src/, the engine's in runner/src/, the CLI's imports of the engine made relative, and the
// engine's dependencies its own. Tests and the build-only inputs of the agent's page bundle are left out.
//
//   node scripts/build-runner-package.mjs [--version 1.2.0] [--out <folder>]
//
// The package's version is cli/package.json's unless --version says otherwise.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : null; };
const NAME = 'replayable-runner';
const folder = path.resolve(arg('--out') || path.join(root, 'dist', 'npm'));
const out = path.join(folder, NAME);
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const cliPkg = read('cli/package.json'), runnerPkg = read('runner/package.json');
const version = arg('--version') || cliPkg.version;
if (!/^\d+\.\d+\.\d+$/.test(version || '')) throw new Error(`Not a version: ${version}`);

// Build-time only: the sources of runner/src/agent/vendor/*_page.js, which import the recorder's repository.
const BUILD_ONLY = new Set(['runner/src/agent/vendor/entry.js', 'runner/src/agent/vendor/selectorsEntry.js', 'runner/src/agent/vendor/extension_page.meta.json']);
const skip = (rel) => /\.(test|e2e)\.js$/.test(rel) || BUILD_ONLY.has(rel) || rel.split('/').includes('__fixtures__');

fs.rmSync(out, { recursive: true, force: true });
function copyTree(fromRel, toRel, transform = null) {
  for (const entry of fs.readdirSync(path.join(root, fromRel), { withFileTypes: true })) {
    const rel = `${fromRel}/${entry.name}`, dest = `${toRel}/${entry.name}`;
    if (skip(rel)) continue;
    if (entry.isDirectory()) { copyTree(rel, dest, transform); continue; }
    fs.mkdirSync(path.join(out, toRel), { recursive: true });
    let text = fs.readFileSync(path.join(root, rel));
    if (transform && /\.(m?js)$/.test(entry.name)) text = Buffer.from(transform(text.toString('utf8'), dest));
    fs.writeFileSync(path.join(out, dest), text);
  }
}

copyTree('runner/src', 'runner/src');
// The CLI's `@replayable/runner/src/…` becomes a path relative to the file that imports it.
let rewritten = 0;
copyTree('cli/src', 'src', (text, dest) => text.replace(/(['"])@replayable\/runner\/src\//g, (_m, q) => {
  rewritten++;
  const rel = path.posix.relative(path.posix.dirname(dest), 'runner/src') || '.';
  return `${q}${rel.startsWith('.') ? rel : `./${rel}`}/`;
}));
if (!rewritten) throw new Error('No engine import was found in cli/src: has the CLI changed how it imports the engine?');
const left = [];
(function scan(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) scan(p); else if (/\.m?js$/.test(e.name) && /@replayable\//.test(fs.readFileSync(p, 'utf8').replace(/\/\/.*$/gm, ''))) left.push(path.relative(out, p)); } })(out);
if (left.length) throw new Error(`Still importing a workspace package: ${left.join(', ')}`);

fs.mkdirSync(path.join(out, 'bin'), { recursive: true });
fs.writeFileSync(path.join(out, 'bin', `${NAME}.js`), `#!/usr/bin/env node
import '../src/index.js';
`, { mode: 0o755 });

const pkg = {
  name: NAME,
  version,
  private: true,            // never published by accident: it is installed from its file
  description: 'Run your recorded Replayable tests on your own computer or in a build pipeline (Jenkins, GitHub Actions, GitLab, Harness, Azure DevOps, CircleCI)',
  type: 'module',
  license: cliPkg.license,
  bin: { [NAME]: `bin/${NAME}.js` },
  engines: cliPkg.engines,
  files: ['bin', 'src', 'runner', 'README.md', 'LICENSE'],
  // The engine's own, at the versions the platform runs (runner/package.json).
  dependencies: Object.fromEntries(Object.entries(runnerPkg.dependencies).filter(([name]) => !name.startsWith('@replayable/'))),
};
fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
for (const [from, to] of [['cli/README.md', 'README.md'], ['LICENSE', 'LICENSE']]) fs.copyFileSync(path.join(root, from), path.join(out, to));

const file = `${NAME}-${version}.tgz`;
// npm is a .cmd on Windows, which needs a shell there.
execFileSync('npm', ['pack', '--silent', '--pack-destination', folder], { cwd: out, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
if (!fs.existsSync(path.join(folder, file))) throw new Error(`npm pack did not write ${file}`);
console.log(`Built ${path.relative(process.cwd(), path.join(folder, file))} (${rewritten} engine imports made relative).
Install it with: npm install -g ${path.join(folder, file)}`);

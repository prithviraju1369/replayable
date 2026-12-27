import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { resolve, getArg, apiUrlFrom, helpFor, DEFAULT_API_URL, EXIT, COMMANDS } from './args.js';

test('the server is the hosted service unless --api-url or QA_API_URL says otherwise', () => {
  assert.equal(DEFAULT_API_URL, 'http://localhost:5001');
  assert.equal(apiUrlFrom([], {}), DEFAULT_API_URL);
  assert.equal(apiUrlFrom([], { QA_API_URL: 'http://localhost:5001/' }), 'http://localhost:5001');
  assert.equal(apiUrlFrom(['--api-url', 'https://qa.example.com'], { QA_API_URL: 'http://localhost:5001' }), 'https://qa.example.com', 'the argument wins');
  assert.equal(apiUrlFrom(['--api-url=https://qa.example.com/'], {}), 'https://qa.example.com');
});

test('an option value is never another option', () => {
  assert.equal(getArg(['run', '--env', 'Staging'], '--env'), 'Staging');
  assert.equal(getArg(['run', '--env=Staging'], '--env'), 'Staging');
  assert.equal(getArg(['run', '--env', '--headed'], '--env'), null);
  assert.equal(getArg(['run', '--env'], '--env'), null);
  assert.equal(getArg(['run'], '--env'), null);
});

test('--help and -h answer with help and exit code 0, for the tool and for each command', () => {
  for (const argv of [['--help'], ['-h'], ['help']]) {
    const r = resolve(argv);
    assert.equal(r.kind, 'help'); assert.equal(r.exitCode, 0);
    assert.match(r.text, /Commands/);
    for (const c of COMMANDS) assert.match(r.text, new RegExp(`\\n  ${c}\\b`));
  }
  for (const c of COMMANDS) {
    for (const argv of [[c, '--help'], [c, '-h'], ['help', c], ['--help', c]]) {
      const r = resolve(argv);
      assert.equal(r.kind, 'help', argv.join(' ')); assert.equal(r.exitCode, 0);
    }
    assert.match(resolve([c, '--help']).text, new RegExp(`^qa-runner ${c}:`));
    // `browsers` is about this computer only and never contacts a server.
    if (c !== 'browsers') assert.match(helpFor(c), /--api-url/);
  }
  // Help wins over everything else on the line, missing key included.
  assert.equal(resolve(['run', 'abc', '--help']).kind, 'help');
});

test('help names the real default server and the exit codes', () => {
  assert.match(helpFor(), /http:\/\/localhost:5001/);
  assert.match(helpFor(), /Exit codes/);
  assert.match(helpFor('run'), /Exit codes[\s\S]*\b0\b[\s\S]*\b1\b[\s\S]*\b2\b/);
});

test('an unknown command and no command are usage errors: exit code 2', () => {
  const unknown = resolve(['deploy']);
  assert.equal(unknown.kind, 'usage'); assert.equal(unknown.exitCode, EXIT.usage); assert.equal(unknown.exitCode, 2);
  assert.match(unknown.message, /Unknown command "deploy"/);
  assert.match(unknown.text, /Commands/);
  const none = resolve([]);
  assert.equal(none.kind, 'usage'); assert.equal(none.exitCode, 2);
});

test('--version', () => {
  assert.equal(resolve(['--version']).kind, 'version');
  assert.equal(resolve(['-v']).kind, 'version');
});

test('worker: needs a key, takes its options from arguments then the environment', () => {
  const missing = resolve(['worker'], {});
  assert.equal(missing.kind, 'usage'); assert.equal(missing.exitCode, 2); assert.match(missing.message, /--worker-key/);

  const r = resolve(['worker', '--worker-key', 'qa_worker_x'], {});
  assert.equal(r.kind, 'command'); assert.equal(r.command, 'worker');
  assert.deepEqual(r.options, { apiUrl: DEFAULT_API_URL, workerKey: 'qa_worker_x', name: null, kind: 'local', evidence: 'device', servePort: 4711, headed: false, installBrowsers: false, proxyUrl: null });

  const full = resolve(['worker', '--worker-key', 'k', '--api-url', 'http://localhost:5001', '--name', 'Build box', '--kind', 'desktop', '--evidence', 'cloud', '--serve-port', '4800', '--headed', '--proxy', 'http://p:1'], { QA_WORKER_KEY: 'ignored', QA_EVIDENCE: 'device' });
  assert.deepEqual(full.options, { apiUrl: 'http://localhost:5001', workerKey: 'k', name: 'Build box', kind: 'desktop', evidence: 'cloud', servePort: 4800, headed: true, installBrowsers: false, proxyUrl: 'http://p:1' });

  const env = resolve(['worker'], { QA_WORKER_KEY: 'from-env', QA_EVIDENCE: 'cloud', QA_EVIDENCE_PORT: '5000', QA_PROXY_URL: 'http://p:2', QA_API_URL: 'https://qa.example.com' });
  assert.equal(env.options.workerKey, 'from-env'); assert.equal(env.options.evidence, 'cloud'); assert.equal(env.options.servePort, 5000);
  assert.equal(env.options.proxyUrl, 'http://p:2'); assert.equal(env.options.apiUrl, 'https://qa.example.com');

  assert.equal(resolve(['worker', '--worker-key', 'k', '--evidence', 'nowhere']).kind, 'usage');
  assert.equal(resolve(['worker', '--worker-key', 'k', '--serve-port', 'abc']).kind, 'usage');
});

test('run: a test id with a key, or a file with nothing else', () => {
  const r = resolve(['run', 'sess-1', '--worker-key', 'k', '--env', 'Staging', '--headed'], {});
  assert.equal(r.command, 'run-session');
  assert.deepEqual(r.options, { sessionId: 'sess-1', apiUrl: DEFAULT_API_URL, key: 'k', envName: 'Staging', evidence: 'cloud', headed: true });
  assert.equal(resolve(['run', 'sess-1'], { QA_CI_KEY: 'ci' }).options.key, 'ci');
  assert.equal(resolve(['run', 'sess-1', '--api-key', 'a'], {}).options.key, 'a');
  assert.equal(resolve(['run', 'sess-1', '--worker-key', 'k', '--evidence', 'device'], {}).options.evidence, 'device');

  const file = resolve(['run', '--file', 'test.json', '--output', 'out'], {});
  assert.equal(file.command, 'run-file');
  assert.deepEqual(file.options, { file: 'test.json', headed: false, output: 'out', test: null, set: {} });
  const some = resolve(['run', '--file', 'e.json', '--test', 'Sign in', '--set', 'PASSWORD=a=b', '--set', 'USER=x'], {});
  assert.deepEqual([some.options.test, some.options.set], ['Sign in', { PASSWORD: 'a=b', USER: 'x' }]);
  assert.equal(resolve(['run', '--file', 'e.json', '--set', 'PASSWORD'], {}).kind, 'usage');

  for (const argv of [['run'], ['run', '--headed'], ['run', 'sess-1']]) {
    const bad = resolve(argv, {});
    assert.equal(bad.kind, 'usage', argv.join(' ')); assert.equal(bad.exitCode, 2);
    assert.match(bad.text, /^qa-runner run:/);
  }
});

test('run-batch: a key, a tag or a story (not both) and an environment', () => {
  const r = resolve(['run-batch', '--tag', 'smoke', '--env', 'Staging', '--api-key', 'ci', '--project-ids', 'a, b', '--timeout', '15'], {});
  assert.equal(r.command, 'run-batch');
  assert.deepEqual(r.options, { apiUrl: DEFAULT_API_URL, apiKey: 'ci', tag: 'smoke', story: null, environmentName: 'Staging', pollIntervalMs: 2000, timeoutMinutes: 15, projectIds: ['a', 'b'] });
  assert.equal(resolve(['run-batch', '--story', 'S-1', '--env', 'Staging'], { QA_CI_KEY: 'ci', QA_BATCH_TIMEOUT_MINUTES: '5' }).options.timeoutMinutes, 5);
  assert.equal(resolve(['run-batch', '--tag', 't', '--env', 'e', '--api-key', 'k'], {}).options.timeoutMinutes, null);
  for (const argv of [
    ['run-batch', '--tag', 'smoke', '--env', 'Staging'],                              // no key
    ['run-batch', '--tag', 'a', '--story', 'b', '--env', 'Staging', '--api-key', 'k'],
    ['run-batch', '--env', 'Staging', '--api-key', 'k'],
    ['run-batch', '--tag', 'smoke', '--api-key', 'k'],
  ]) {
    const bad = resolve(argv, {});
    assert.equal(bad.kind, 'usage', argv.join(' ')); assert.equal(bad.exitCode, 2);
  }
});

test('the agent command is the desktop app\'s and takes nothing from the command line', () => {
  assert.deepEqual(resolve(['agent'], {}), { kind: 'command', command: 'agent', options: {} });
});

// The program itself, for the paths that never load the engine or touch the network.
test('the program: help on stdout with 0, a wrong command line on stderr with 2', () => {
  const entry = fileURLToPath(new URL('./index.js', import.meta.url));
  const run = (...argv) => spawnSync(process.execPath, [entry, ...argv], { encoding: 'utf8', env: { ...process.env, QA_WORKER_KEY: '', QA_CI_KEY: '', QA_API_URL: '' } });
  const help = run('--help');
  assert.equal(help.status, 0); assert.match(help.stdout, /Usage/); assert.equal(help.stderr, '');
  const sub = run('run-batch', '-h');
  assert.equal(sub.status, 0); assert.match(sub.stdout, /^qa-runner run-batch:/);
  const unknown = run('nonsense');
  assert.equal(unknown.status, 2); assert.match(unknown.stderr, /Unknown command "nonsense"/); assert.match(unknown.stderr, /Usage/); assert.equal(unknown.stdout, '');
  assert.equal(run().status, 2);
  assert.equal(run('worker').status, 2);
  const version = run('--version');
  assert.equal(version.status, 0); assert.match(version.stdout, /^\d+\.\d+\.\d+/);
});

test('run-batch --here: runs on this computer, screenshots online unless told otherwise', () => {
  const r = resolve(['run-batch', '--tag', 'smoke', '--env', 'Staging', '--api-key', 'k', '--here'], {});
  assert.deepEqual(r.options.here, { evidence: 'cloud', headed: false, proxyUrl: null, parallel: 2 });
  assert.equal(resolve(['run-batch', '--tag', 's', '--env', 'S', '--api-key', 'k', '--here', '--parallel', '4'], {}).options.here.parallel, 4);
  assert.equal(resolve(['run-batch', '--tag', 's', '--env', 'S', '--api-key', 'k', '--here', '--parallel', '9'], {}).kind, 'usage');
  assert.equal(resolve(['run-batch', '--tag', 'smoke', '--env', 'Staging', '--api-key', 'k'], {}).options.here, undefined);
  assert.equal(resolve(['run-batch', '--tag', 'smoke', '--env', 'Staging', '--api-key', 'k', '--here', '--evidence', 'disk'], {}).kind, 'usage');
});

test('run-batch --plan: a batch plan by name, in its own environment or the one given; --saved still works', () => {
  const ask = (...a) => resolve(['run-batch', '--api-key', 'k', ...a], {});
  assert.equal(ask('--plan', 'Checkout').options.savedBatch, 'Checkout');
  assert.equal(ask('--plan', 'Checkout').options.environmentName, null);
  const uat = ask('--saved', 'Checkout', '--env', 'UAT03').options;
  assert.deepEqual([uat.savedBatch, uat.environmentName], ['Checkout', 'UAT03']);
  assert.equal(ask('--plan', 'Checkout', '--tag', 'smoke').exitCode, EXIT.usage);
  assert.equal(ask('--plan').exitCode, EXIT.usage);
  assert.match(ask('--plan', '--env', 'UAT03').message, /name of the batch plan/);
});

test('every place that says how to get the browser names the version the engine runs', () => {
  // Without a version npx fetches the newest Playwright, whose browser the engine cannot start.
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const version = JSON.parse(readFileSync(`${root}runner/package.json`, 'utf8')).dependencies.playwright;
  for (const file of ['cli/README.md', 'cli/src/args.js', 'frontend/src/pages/Workers.tsx', 'frontend/src/pages/RunPlan.tsx']) {
    const said = readFileSync(root + file, 'utf8').match(/npx playwright(@[\d.]+)? install /g) || [];
    assert.ok(said.length, file);
    for (const words of said) assert.equal(words, `npx playwright@${version} install `, file);
  }
});

test('an option nobody knows, or one without its value, is refused before anything runs', () => {
  for (const [argv, says] of [
    [['run', 'sess-1', '--worker-key', 'k', '--enviroment', 'eng'], /Unknown option "--enviroment"/],
    [['run', 'sess-1', '--worker-key', 'k', '--env', ''], /--env was given without a value/],
    [['run', 'sess-1', '--worker-key', 'k', '--env='], /--env was given without a value/],
    [['run', 'sess-1', '--worker-key', 'k', '--env', '--headed'], /--env was given without a value/],
    [['run', 'sess-1', '--worker-key', 'k', '--env'], /--env was given without a value/],
    [['run-batch', '--tag', 't', '--env', 'e', '--api-key', 'k', '--project-ids', ' '], /--project-ids was given without a value/],
    [['run-batch', '--tag', 't', '--env', 'e', '--api-key', 'k', '--here=yes'], /--here takes no value/],
    [['worker', '--worker-key', 'k', '--headless'], /Unknown option "--headless"/],
  ]) {
    const r = resolve(argv, { QA_WORKER_KEY: '' });
    assert.deepEqual([r.kind, r.exitCode], ['usage', 2], argv.join(' ')); assert.match(r.message, says);
  }
  // Every option the help names is known.
  for (const c of COMMANDS) for (const [option] of helpFor(c).matchAll(/--[a-z][a-z-]+/g)) {
    if (['--help', '--version', '--with-deps'].includes(option)) continue;   // the last is Playwright's own
    const r = resolve([c, option, 'x'], {});
    assert.doesNotMatch(r.message || '', /Unknown option/, `${c} ${option}`);
  }
});

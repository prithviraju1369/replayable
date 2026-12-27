// The command line of `qa-runner`: what was asked for, the help texts and the exit codes.
// Pure (no network, no process.exit), so it tests; index.js does what `resolve` answers.
//
// Exit codes, the contract with build pipelines:
//   0  the command did what was asked (every step passed; warnings are listed, not failures)
//   1  the tests or the platform said no: a failed step, missing results, a failed or
//      timed-out batch, a key the platform refused, a network error
//   2  the command line itself was wrong: unknown command, a required argument or key missing,
//      an unknown option or one without its value
//   130  `run` was stopped (Ctrl+C, a cancelled pipeline)
export const EXIT = { ok: 0, failed: 1, usage: 2 };

// The local server. `--api-url` or QA_API_URL point the runner at another server.
export const DEFAULT_API_URL = 'http://localhost:5001';

// The command's name as people type it: `replayable` from the npm package (bin/replayable.js says so),
// `qa-runner` inside the Replayable repository and the desktop app.
export const NAME = /^[a-z][a-z0-9-]{0,30}$/.test(process.env.QA_CLI_NAME || '') ? process.env.QA_CLI_NAME : 'qa-runner';
export const COMMANDS = ['worker', 'run', 'run-batch', 'browsers'];

// The browser engines `qa-runner browsers install` knows.
export const BROWSERS = ['chromium', 'firefox', 'webkit'];

const GENERAL = `${NAME}: run Replayable tests on this computer or in a build pipeline.

Usage
  ${NAME} <command> [options]

Commands
  worker      Stay connected and run the tests your organization sends to this computer
  run         Run one test here and exit with its verdict (for build pipelines)
  run-batch   Start a batch by tag or story, wait for it and exit with its verdict
  browsers    Show or install the browsers tests can run in here (Chromium, Firefox, WebKit)

Options for every command
  --api-url <url>   The Replayable server (default ${DEFAULT_API_URL}, or QA_API_URL)
  -h, --help        Show help; "${NAME} <command> --help" for one command
  -v, --version     Show the version

Exit codes
  0  done, everything passed      1  a test failed or the platform refused
  2  the command line was wrong

Keys are created in the dashboard under Settings → API keys.`;

const HELP = {
  worker: `${NAME} worker: stay connected and run the tests your organization sends to this computer.

Usage
  ${NAME} worker --worker-key <key> [options]

It registers this computer under "Where tests run" in the dashboard and takes the
organization's test runs until you stop it (Ctrl+C).

Options
  --worker-key <key>      A key of kind "worker" (or QA_WORKER_KEY)              required
  --name <name>           The name shown in the dashboard (default: this computer's name)
  --evidence device|cloud Where screenshots are kept (default device, or QA_EVIDENCE)
                          device: on this computer, shown in reports while the runner is on
                          cloud:  uploaded and kept with the report (part of Pro)
  --serve-port <port>     Local port the dashboard loads device screenshots from
                          (default 4711, or QA_EVIDENCE_PORT)
  --headed                Show the browser window while tests run
  --install-browsers      Download Firefox or WebKit the first time a test needs one
                          (a few hundred MB each on disk; or QA_INSTALL_BROWSERS=1).
                          Without it such a test is refused until you run
                          "${NAME} browsers install"
  --proxy <url>           Send the browser's traffic through a proxy, for example
                          http://user:password@host:8080 (or QA_PROXY_URL)
  --kind local|ci         How this runner is labelled in the dashboard (default local)
  --api-url <url>         The Replayable server (default ${DEFAULT_API_URL}, or QA_API_URL)`,

  run: `${NAME} run: run one test on this computer and exit with its verdict.

Usage
  ${NAME} run <test id> --worker-key <key> [options]
  ${NAME} run --file <exported.json> [--test <title or number>] [--set NAME=value] [--headed] [--output <folder>]

The test id is in the address of the test's page in the dashboard (/sessions/<test id>).
A test with a dataset runs once for each of its rows; the command fails when any of them fails.
With --file, the tests of an exported file run without contacting the server at all: every
test of the file one after another, or the one --test names.

Options
  --worker-key <key>      A key of kind "worker" or "ci" (or QA_WORKER_KEY, QA_CI_KEY)  required
  --env <name>            Run with the variables of this environment
  --evidence cloud|device Where screenshots are kept (default cloud, or QA_EVIDENCE):
                          a pipeline's computer is gone when someone opens the report
  --headed                Show the browser window
  --test <title|number>   With --file: run only this test of the file
  --set NAME=value        With --file: the value of {{NAME}} in the steps (may be repeated)
  --output <folder>       With --file: write results.json and screenshots here
  --api-url <url>         The Replayable server (default ${DEFAULT_API_URL}, or QA_API_URL)

Exit codes
  0  every step passed (steps that only warned are listed), or the only steps
     that failed have a known issue
  1  a step failed, a step reported nothing, the run could not be made, or
     every step with a known issue passed (the issue looks fixed)
  2  the command line was wrong`,

  'run-batch': `${NAME} run-batch: start a batch of tests, wait for it and exit with its verdict.

Usage
  ${NAME} run-batch (--tag <tag> | --story <story>) --env <environment name> --api-key <key> [options]
  ${NAME} run-batch --plan <name> [--env <environment name>] --api-key <key> [options]

Without --here the tests run where your organization's runs normally go (a connected
computer, or the cloud on plans that include it); this command only starts the batch and
waits. With --here they run on this computer, two at a time (--parallel), and nowhere else: the
build machine of your pipeline (it needs Chromium: npx playwright@1.62.1 install --with-deps chromium).

Options
  --api-key <key>         A key of kind "ci" (or QA_CI_KEY)                       required
  --tag <tag>             Every finished test with this tag                       one of the three
  --story <story>         Every finished test of this story                       is required
  --plan <name>           A batch plan: its own tests, order and data               (also: --saved)
  --env <name>            The environment to run in. Required with --tag and --story; with --plan
                          the plan's own unless given (the plan's tab for that environment runs)
  --project-ids <a,b>     Only tests of these projects
  --here                  Run the tests on this computer only (never another computer or the cloud)
  --parallel <n>          With --here: tests at once on this computer, 1 to 8 (default 2, or QA_PARALLEL);
                          a batch plan's group takes one and runs its tests in order
  --evidence cloud|device With --here: keep screenshots online (default) or on this computer
  --junit <file>          Write the results there as JUnit XML (Zephyr, Xray, TestRail, CI servers)
  --timeout <minutes>     Give up after this long (default 60, or QA_BATCH_TIMEOUT_MINUTES)
  --api-url <url>         The Replayable server (default ${DEFAULT_API_URL}, or QA_API_URL)

Exit codes
  0  the batch finished and no run failed
  1  a run failed, nothing was started, or the batch did not finish in time
  2  the command line was wrong`,

  browsers: `${NAME} browsers: show or install the browsers tests can run in on this computer.

Usage
  ${NAME} browsers                             Show which browsers are installed
  ${NAME} browsers install <browser> [...]     Download one or more: chromium, firefox, webkit

Tests run in Chromium unless a run asks for Firefox or WebKit. Those two are downloaded
only when you ask: each takes a few hundred MB on disk. They are Playwright's own builds,
the same ones Replayable's cloud uses, on Mac, Windows and Linux alike. WebKit is the engine
Safari is built on, not Safari itself.

A running "${NAME} worker" notices a newly installed browser by itself; the dashboard
then offers it for runs on this computer.

Examples
  ${NAME} browsers install firefox webkit
  ${NAME} browsers install chromium

Exit codes
  0  done      1  a download failed      2  the command line was wrong`,
};

export function helpFor(command) {
  return HELP[command] || GENERAL;
}

// The value of `--flag value` or `--flag=value`; null when absent or when what follows is
// another option (so `--env --headed` is a missing value, not an environment called "--headed").
export function getArg(args, flag) {
  const joined = args.find(a => typeof a === 'string' && a.startsWith(`${flag}=`));
  if (joined) return joined.slice(flag.length + 1) || null;
  const i = args.indexOf(flag);
  if (i === -1 || i + 1 >= args.length) return null;
  const value = args[i + 1];
  return typeof value === 'string' && !value.startsWith('--') ? value : null;
}

// Every value of an option that may be given several times.
export function getAll(args, flag) {
  return args.flatMap((a, i) => (a === flag && typeof args[i + 1] === 'string' ? [args[i + 1]] : []));
}

export function hasFlag(args, ...flags) {
  return flags.some(f => args.includes(f));
}

const clean = (url) => String(url || '').trim().replace(/\/+$/, '');

export function apiUrlFrom(args, env = {}) {
  return clean(getArg(args, '--api-url')) || clean(env.QA_API_URL) || DEFAULT_API_URL;
}

const usage = (command, message) => ({ kind: 'usage', command, message, text: helpFor(command), exitCode: EXIT.usage });

// What the command line asks for:
//   { kind: 'help', text, exitCode: 0 }
//   { kind: 'version', exitCode: 0 }
//   { kind: 'usage', message, text, exitCode: 2 }      the command line was wrong
//   { kind: 'command', command, options }              worker | run-session | run-file | run-batch | browsers-list | browsers-install | agent
// What each command takes. An option it does not know, or one without its value (a variable of the pipeline
// that is not set), is refused: left out silently, the tests ran against the wrong site and the build was green.
const OPTIONS = {
  worker: { value: ['--worker-key', '--name', '--evidence', '--serve-port', '--proxy', '--kind', '--api-url'], flag: ['--headed', '--install-browsers'] },
  run: { value: ['--worker-key', '--api-key', '--env', '--evidence', '--file', '--test', '--set', '--output', '--api-url'], flag: ['--headed'] },
  'run-batch': { value: ['--api-key', '--tag', '--story', '--plan', '--saved', '--env', '--project-ids', '--parallel', '--evidence', '--junit', '--timeout', '--poll-interval', '--api-url'], flag: ['--here', '--headed'] },
  browsers: { value: [], flag: ['--json'] },
};
function wrongOption(cmd, args) {
  const known = OPTIONS[cmd];
  if (!known) return null;
  for (let i = 1; i < args.length; i++) {
    const a = String(args[i]);
    if (!a.startsWith('--')) continue;
    const at = a.indexOf('='), name = at < 0 ? a : a.slice(0, at);
    if (known.flag.includes(name)) { if (at >= 0) return `${name} takes no value.`; continue; }
    if (!known.value.includes(name)) return `Unknown option "${name}".`;
    const value = at < 0 ? args[i + 1] : a.slice(at + 1);
    // The value of --set starts with a name; every other value may not look like the next option.
    // (these say it in their own words below)
    if (['--plan', '--saved', '--junit'].includes(name)) { if (at < 0 && typeof value === 'string' && !value.startsWith('--')) i++; continue; }
    if (typeof value !== 'string' || !value.trim() || (at < 0 && value.startsWith('--'))) return `${name} was given without a value. If it comes from a variable of your pipeline, that variable is empty; leave ${name} out if you do not need it.`;
    if (at < 0) i++;
  }
  return null;
}

export function resolve(argv, env = {}) {
  const args = Array.isArray(argv) ? argv : [];
  const cmd = args[0];
  const wantsHelp = hasFlag(args, '--help', '-h');

  if (cmd === 'help') return { kind: 'help', command: COMMANDS.includes(args[1]) ? args[1] : null, text: helpFor(args[1]), exitCode: EXIT.ok };
  if (wantsHelp) return { kind: 'help', command: COMMANDS.includes(cmd) ? cmd : null, text: helpFor(cmd), exitCode: EXIT.ok };
  if (cmd === '--version' || cmd === '-v' || (!COMMANDS.includes(cmd) && hasFlag(args, '--version'))) return { kind: 'version', exitCode: EXIT.ok };
  if (!cmd) return usage(null, 'No command given.');

  const wrong = wrongOption(cmd, args);
  if (wrong) return usage(cmd, wrong);

  const apiUrl = apiUrlFrom(args, env);
  const headed = hasFlag(args, '--headed');

  if (cmd === 'worker') {
    const workerKey = getArg(args, '--worker-key') || env.QA_WORKER_KEY || env.QA_CI_KEY || null;
    if (!workerKey) return usage('worker', 'No key given: pass --worker-key or set QA_WORKER_KEY. Create a key of kind "worker" in the dashboard under Settings → API keys.');
    const evidence = getArg(args, '--evidence') || env.QA_EVIDENCE || 'device';
    if (!['device', 'cloud'].includes(evidence)) return usage('worker', `--evidence must be device or cloud, not "${evidence}".`);
    const servePort = parseInt(getArg(args, '--serve-port') || env.QA_EVIDENCE_PORT || '4711', 10);
    if (!(servePort > 0 && servePort < 65536)) return usage('worker', '--serve-port must be a port number.');
    const installBrowsers = hasFlag(args, '--install-browsers') || /^(1|true|yes|on)$/i.test(String(env.QA_INSTALL_BROWSERS || ''));
    return { kind: 'command', command: 'worker', options: { apiUrl, workerKey, name: getArg(args, '--name'), kind: getArg(args, '--kind') || 'local', evidence, servePort, headed, installBrowsers, proxyUrl: getArg(args, '--proxy') || env.QA_PROXY_URL || null } };
  }

  if (cmd === 'browsers') {
    const rest = args.slice(1).filter(a => typeof a === 'string' && !a.startsWith('-'));
    // --json: one line `{"installed":[…]}` for the desktop app, which asks this way.
    if (rest.length === 0) return { kind: 'command', command: 'browsers-list', options: { json: hasFlag(args, '--json') } };
    if (rest[0] !== 'install') return usage('browsers', `Unknown action "${rest[0]}": use "${NAME} browsers" or "${NAME} browsers install <browser>".`);
    const asked = [...new Set(rest.slice(1).map(b => b.toLowerCase()))];
    if (asked.length === 0) return usage('browsers', `Say which browser to install: ${BROWSERS.join(', ')}.`);
    if (asked.includes('safari')) return usage('browsers', `Safari itself cannot be installed. "webkit" is the engine Safari is built on: ${NAME} browsers install webkit`);
    const unknown = asked.filter(b => !BROWSERS.includes(b));
    if (unknown.length) return usage('browsers', `Unknown browser "${unknown[0]}". Known: ${BROWSERS.join(', ')}.`);
    return { kind: 'command', command: 'browsers-install', options: { engines: asked } };
  }

  // The AI agent, started and driven by the desktop app over stdin / stdout. Not for people to type.
  if (cmd === 'agent') return { kind: 'command', command: 'agent', options: {} };

  if (cmd === 'run') {
    const file = getArg(args, '--file');
    if (file) {
      const set = {};
      for (const pair of getAll(args, '--set')) {
        const at = pair.indexOf('=');
        if (at < 1) return usage('run', `--set takes NAME=value, not "${pair}".`);
        set[pair.slice(0, at).trim()] = pair.slice(at + 1);
      }
      return { kind: 'command', command: 'run-file', options: { file, headed, output: getArg(args, '--output'), test: getArg(args, '--test'), set } };
    }
    const sessionId = args[1] && !args[1].startsWith('-') ? args[1] : null;
    if (!sessionId) return usage('run', 'No test given: pass the test id, or --file with an exported test.');
    const key = getArg(args, '--worker-key') || getArg(args, '--api-key') || env.QA_WORKER_KEY || env.QA_CI_KEY || null;
    if (!key) return usage('run', 'No key given: pass --worker-key or set QA_WORKER_KEY (or QA_CI_KEY).');
    const evidence = getArg(args, '--evidence') || env.QA_EVIDENCE || 'cloud';
    if (!['device', 'cloud'].includes(evidence)) return usage('run', `--evidence must be device or cloud, not "${evidence}".`);
    return { kind: 'command', command: 'run-session', options: { sessionId, apiUrl, key, envName: getArg(args, '--env'), evidence, headed } };
  }

  if (cmd === 'run-batch') {
    const apiKey = getArg(args, '--api-key') || env.QA_CI_KEY || null;
    if (!apiKey) return usage('run-batch', 'No key given: pass --api-key or set QA_CI_KEY.');
    const tag = getArg(args, '--tag'), story = getArg(args, '--story'), environmentName = getArg(args, '--env');
    const savedBatch = getArg(args, '--plan') || getArg(args, '--saved');
    if (!savedBatch && args.some(a => /^--(plan|saved)(=|$)/.test(a))) return usage('run-batch', 'Give --plan the name of the batch plan, for example --plan "Checkout flow".');
    if (savedBatch && (tag || story || getArg(args, '--project-ids'))) return usage('run-batch', 'A batch plan names its own tests: give --plan without --tag, --story or --project-ids.');
    if (!savedBatch && tag && story) return usage('run-batch', 'Give --tag or --story, not both.');
    if (!savedBatch && !tag && !story) return usage('run-batch', 'Give --tag, --story or --plan to say which tests to run.');
    if (!savedBatch && !environmentName) return usage('run-batch', 'Give --env with the name of the environment to run against.');
    // Asked for and without a name: never left out silently, a build would be green without its results.
    const asksJunit = args.some(a => a === '--junit' || a.startsWith('--junit=')), junit = getArg(args, '--junit');
    if (asksJunit && (!junit || !junit.trim() || junit.startsWith('--'))) return usage('run-batch', 'Give --junit the name of the file to write, for example --junit results.xml.');
    const projectIdsArg = getArg(args, '--project-ids');
    const timeoutMinutes = Number(getArg(args, '--timeout') || env.QA_BATCH_TIMEOUT_MINUTES) || null;
    const here = hasFlag(args, '--here');
    const parallelArg = getArg(args, '--parallel') ?? env.QA_PARALLEL;
    const parallel = parallelArg == null || parallelArg === '' ? 2 : Number(parallelArg);
    if (!Number.isInteger(parallel) || parallel < 1 || parallel > 8) return usage('run-batch', `--parallel must be a whole number from 1 to 8, not "${parallelArg}".`);
    const evidence = getArg(args, '--evidence') || env.QA_EVIDENCE || 'cloud';
    if (!['device', 'cloud'].includes(evidence)) return usage('run-batch', `--evidence must be device or cloud, not "${evidence}".`);
    return { kind: 'command', command: 'run-batch', options: {
      apiUrl, apiKey, tag, story, environmentName, ...(savedBatch ? { savedBatch } : {}),
      ...(here ? { here: { evidence, headed, proxyUrl: env.QA_PROXY_URL || null, parallel } } : {}),
      pollIntervalMs: Number(getArg(args, '--poll-interval')) || 2000,
      timeoutMinutes,
      ...(junit ? { junit } : {}),
      projectIds: projectIdsArg ? projectIdsArg.split(',').map(s => s.trim()).filter(Boolean) : undefined,
    } };
  }

  return usage(null, `Unknown command "${cmd}".`);
}
